/** Saved Twitch triggers use the deck's Core-owned, cancellable flow runner. */
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { normalize, HANDLERS } = require("./twitch-automation-config");
const counterWorkflows = require("./counter-workflows");
const { fault } = require("../control-deck/control-deck-config");
const {
  roleFromEvent,
} = require("../../capabilities/feature-platform/providers/twitch-chat-command-router");
module.exports = ({
  file,
  getProvider,
  deck,
  legacy,
  getShoutouts = () => null,
  getGoals = () => null,
  builtinAvailable = null,
  intakePaused = () => false,
  songQueueOpen = async () => true,
  now = Date.now,
}) => {
  let data = { version: 1, revision: 0, rows: [], detached: [], receipts: [] },
    closed = false,
    mutation = Promise.resolve();
  const community = require("./community-commands")({
    file: file.replace(/\.json$/, ".community.json"),
    getProvider,
    manageCommand: require("./chat-command-management")({ status, save, remove }),
    now,
  });
  const liveRewards = require("./live-reward-policy")({
    file: file.replace(/\.json$/, ".live-rewards.json"),
    getProvider,
    getRows: () => rows(account()),
    getCatalog: () => deck.catalog().actions || [],
    now,
    isLive: (owner) => commandLive(owner),
    observeLive: (owner, live) => commandLive.setLive(owner, live),
  });
  const commandLive = require("./command-live-policy")({ getProvider, now });
  const cooldowns = new Map(),
    history = require("./automation-history")(now),
    record = history.record,
    runs = new Map();
  const eventBacklog = require("./event-flow-backlog")({
    isBusy: (id) => runs.has(id),
    getRows: () => data.rows,
    getOwner: () => account(),
    launch: (row, context) => launch(row, null, context),
    record,
    now,
  });
  let playerMigrationError = "";
  try {
    require("./command-player-migration")(file);
  } catch (error) {
    playerMigrationError = error.message;
  }
  const counterOwner = require("./command-counters")(
    file.replace(/\.json$/, ".counters.json"),
    (owner, change) => localEvents.observeMilestone(owner, change),
  );
  let counterCatalogCache;
  function counterCatalog() {
    let owner;
    try {
      owner = account();
    } catch {
      return [];
    }
    if (closed) return [];
    if (
      counterCatalogCache?.owner === owner &&
      counterCatalogCache.revision === data.revision &&
      now() - counterCatalogCache.at < 10000
    )
      return counterCatalogCache.rows;
    const result = counterWorkflows.references(data.rows.filter((row) => row.accountId === owner));
    if (result.length < 80) {
      try {
        const known = new Set(result.map((row) => row.key));
        for (const key of counterOwner(owner, true).names(80)) {
          if (!counterWorkflows.keyPattern.test(key) || key.startsWith("player ") || known.has(key))
            continue;
          result.push({ key, label: key, command: "" });
          if (result.length === 80) break;
        }
      } catch {
        // Keep choices from saved recipes available if the value store cannot be read.
      }
    }
    counterCatalogCache = { owner, revision: data.revision, at: now(), rows: result };
    return result;
  }
  const templateContext = require("./automation-templates")({
    getProvider,
    account: () => account(),
    counterOwner,
    getGoals,
    now,
    playerMigrationError,
  });
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2000000) throw Error();
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    if (
      saved.version !== 1 ||
      !Array.isArray(saved.rows) ||
      saved.rows.length > 128 ||
      !Array.isArray(saved.detached) ||
      saved.detached.length > 512 ||
      !Array.isArray(saved.receipts) ||
      saved.receipts.length > 8192 ||
      !Number.isSafeInteger(saved.revision) ||
      saved.revision < 0 ||
      saved.rows.some((row) => typeof row?.accountId !== "string" || row.accountId.length > 80) ||
      saved.detached.some(
        (row) =>
          typeof row?.accountId !== "string" ||
          typeof row?.rewardId !== "string" ||
          row.rewardId.length > 160,
      ) ||
      saved.receipts.some(
        (row) => !/^([a-f0-9]{64})$/.test(row?.hash || "") || !Number.isFinite(row.at),
      )
    )
      throw Error();
    data = {
      ...saved,
      rows: saved.rows.map((row) =>
        normalize(
          Object.fromEntries(Object.entries(row).filter(([key]) => key !== "accountId")),
          row.accountId,
          { canonicalize: false },
        ),
      ),
    };
  } catch (error) {
    if (error.code !== "ENOENT") closed = true;
  }
  const account = () => {
    const status = getProvider().status();
    if (!status.connected || !status.userId) throw fault("twitch_connection_required");
    return status.userId;
  };
  const triggers = require("./twitch-automation-triggers")({
    rows: () => (closed ? [] : data.rows),
    account,
    getProvider,
    launch,
    receipt,
    record,
    now,
    advanceCalendar: (row, nextAt) =>
      serial(() => {
        if (
          closed ||
          !data.rows.includes(row) ||
          (!row.trigger.calendarMonths && !row.trigger.weekdays)
        )
          return;
        row.trigger = { ...row.trigger, nextAt };
        data.revision++;
        persist();
      }),
  });
  const localEvents = require("./local-automation-events").createLocalAutomationEvents({
    milestoneFile: file.replace(/\.json$/, ".milestones.json"),
    getOwner: account,
    getRows: () => rows(account()),
    getStream: () => getProvider().dashboardStream(),
    dispatch: (owner, type, event) =>
      owner === account() &&
      triggers.event(type, event, {
        message_id:
          type.startsWith("local.music.") && event.origin_id
            ? `${type}:${event.origin_id}`
            : crypto.randomUUID(),
      }),
    now,
  });
  const groups = require("./automation-groups");
  const controlActions = require("./twitch-automation-controls");
  const modes = require("./automation-modes")({
    account,
    getRows: rows,
    launch: (row, signal, holdStreamMode) => runQuietly(row.id, {}, signal, true, holdStreamMode),
  });
  const controls = controlActions({ getRows: rows, account, control, runQuietly, modes });
  function persist() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + ".tmp", JSON.stringify(data) + "\n", { mode: 0o600 });
      fs.renameSync(file + ".tmp", file);
    } catch {
      closed = true;
      throw fault("twitch_automation_store_unavailable");
    }
  }
  if (!closed) {
    try {
      const imported = require("./command-pending-import").apply(file, data);
      if (imported.changed) {
        data = imported.data;
        persist();
        imported.finish();
      }
      const migrated = data.rows.map((row) => {
        const steps = require("../../shared/fs/migrate-action-references")(row.steps);
        try {
          return { ...row, steps: require("./command-source-fields").messages(steps) };
        } catch {
          // An unsupported old template must remain editable, without disabling other flows.
          return { ...row, steps };
        }
      });
      if (JSON.stringify(migrated) !== JSON.stringify(data.rows)) {
        require("./command-source-fields").backup(file, data);
        data = { ...data, rows: migrated, revision: data.revision + 1 };
        persist();
      }
    } catch {
      closed = true;
    }
  }
  const legacyId = (owner, reward) =>
    crypto
      .createHash("sha256")
      .update(owner + ":" + reward)
      .digest("hex")
      .slice(0, 24);
  const builtins = require("./builtin-controls")({
    available: builtinAvailable,
    getRows: rows,
    getConnection: () => getProvider().status(),
    isPaused: intakePaused,
    isClosed: () => closed,
    identity: legacyId,
  });
  const builtinPolicy = builtins.policy;
  function rows(owner, includeUnavailable = false) {
    const own = data.rows.filter((row) => row.accountId === owner),
      detached = new Set(
        data.detached.filter((row) => row.accountId === owner).map((row) => row.rewardId),
      );
    const result = [
      ...own,
      ...(owner ? getProvider().status().managedRewards : [])
        .filter(
          (row) =>
            HANDLERS.includes(row.purpose) &&
            row.purpose !== "flow" &&
            !detached.has(row.rewardId) &&
            !own.some((flow) => flow.trigger.rewardId === row.rewardId),
        )
        .map((row) => ({
          id: legacyId(owner, row.rewardId),
          accountId: owner,
          name: row.title,
          enabled: true,
          trigger: { type: "reward", rewardId: row.rewardId },
          handler: row.purpose,
          steps: [],
          cooldownSeconds: 0,
          role: "viewer",
          legacy: true,
        })),
    ];
    return builtins.addRows(owner, result, includeUnavailable);
  }
  function status() {
    const connection = getProvider().status();
    const owner = connection.connected && connection.userId ? connection.userId : "";
    return {
      ok: !closed,
      error: closed ? "twitch_automation_store_unavailable" : "",
      revision: data.revision,
      connected: Boolean(owner),
      ...(builtinAvailable
        ? {
            builtinPolicies: Object.fromEntries(
              require("./builtin-presets").map((preset) => [
                preset.handler,
                builtinPolicy(preset.handler),
              ]),
            ),
          }
        : {}),
      shoutouts: owner ? getShoutouts()?.snapshot() : undefined,
      livePausedRewardIds: owner ? liveRewards.pausedIds() : [],
      rows: rows(owner, true).map(({ accountId, ...row }) => row),
      timers: triggers
        .snapshot()
        .filter((timer) => data.rows.some((row) => row.id === timer.id && row.accountId === owner)),
      streamMode: modes.snapshot(owner),
      history: history.list(owner),
      queued: eventBacklog.snapshot(owner),
      running: [...runs.values()]
        .filter((row) => row.accountId === owner)
        .map(({ accountId, ...row }) => row),
    };
  }
  const check = (revision) => {
    if (closed) throw fault("twitch_automation_store_unavailable");
    if (revision !== data.revision) throw fault("twitch_automation_revision_conflict");
    return account();
  };
  function serial(operation) {
    const task = mutation.then(operation);
    mutation = task.catch(() => {});
    return task;
  }
  function counterWorkflow(input) {
    return serial(() => {
      const owner = check(input.revision);
      const plan = counterWorkflows.plan(owner, input, rows(owner, true));
      const entries = plan.rows.map(({ row, existing, conflict }) => ({
        row: existing ? row : normalize(row, owner),
        existing,
        conflict,
      }));
      const reviewToken = crypto
        .createHash("sha256")
        .update(JSON.stringify([owner, data.revision, plan]))
        .digest("hex");
      if (input.apply === true && input.reviewToken !== reviewToken)
        throw fault("twitch_counter_workflow_review_required");
      if (input.apply === true && entries.some((entry) => entry.conflict))
        throw fault("twitch_counter_workflow_conflict");
      const added = entries.filter((entry) => !entry.existing).map((entry) => entry.row);
      if (input.apply === true && added.length) {
        const next = [...data.rows, ...added];
        if (next.length > 128 || JSON.stringify(next).length > 200000)
          throw fault("twitch_automation_limit");
        const previous = data;
        data = { ...data, rows: next, revision: data.revision + 1 };
        try {
          persist();
        } catch (error) {
          data = previous;
          throw error;
        }
        triggers.sync();
      }
      return {
        ok: true,
        revision: data.revision,
        applied: input.apply === true,
        reviewToken,
        counters: plan.counters,
        actions: entries.map(({ row, existing, conflict }) => ({
          id: row.id,
          name: row.name,
          trigger: row.trigger,
          role: row.role,
          existing,
          conflict,
        })),
      };
    });
  }
  function save(input) {
    return serial(async () => {
      const owner = check(input.revision),
        row = normalize(input.automation, owner),
        current = rows(owner, true),
        existing = current.find((other) => other.id === row.id);
      builtins.prepareEdit(existing, row, current);
      if (JSON.stringify(row.steps).includes(groups.prefix))
        groups.expand(row.steps, [row, ...current.filter((r) => r.id !== row.id)], {
          allowPaused: true,
        });
      if (data.rows.some((other) => other.id === row.id && other.accountId !== owner))
        throw fault("twitch_automation_account_changed");
      if (runs.has(row.id)) throw fault("control_deck_busy");
      if (
        JSON.stringify([...data.rows.filter((other) => other.id !== row.id), row]).length > 200000
      )
        throw fault("twitch_automation_limit");
      if (
        rows(owner).some(
          (other) =>
            other.id !== row.id &&
            other.trigger.type === row.trigger.type &&
            (row.trigger.type === "reward"
              ? row.trigger.rewardId && other.trigger.rewardId === row.trigger.rewardId
              : row.trigger.type === "command" &&
                require("./command-triggers").overlaps(other.trigger, row.trigger)),
        )
      )
        throw fault("twitch_automation_trigger_exists");
      if (row.trigger.rewardId && row.trigger.rewardId !== existing?.trigger.rewardId) {
        const bound = await getProvider().bindReward({
          purpose: row.handler === "flow" ? "automation:" + row.id : row.handler,
          rewardId: row.trigger.rewardId,
        });
        if (!bound.ok) throw fault(bound.error);
        if (account() !== owner) throw fault("twitch_automation_account_changed");
      }
      if (data.rows.length >= 128 && !data.rows.some((other) => other.id === row.id))
        throw fault("twitch_automation_limit");
      if (existing?.trigger.rewardId && existing.trigger.rewardId !== row.trigger.rewardId)
        detach(owner, existing.trigger.rewardId);
      data.rows = data.rows.filter((other) => other.id !== row.id);
      data.rows.push(row);
      data.revision++;
      persist();
      triggers.sync();
      getProvider().refreshSubscriptions?.();
      return status();
    });
  }
  function detach(owner, rewardId) {
    if (!data.detached.some((row) => row.accountId === owner && row.rewardId === rewardId)) {
      if (data.detached.length >= 512) throw fault("twitch_automation_detached_limit");
      data.detached.push({ accountId: owner, rewardId });
    }
  }
  function remove(input) {
    return serial(() => {
      const owner = check(input.revision),
        row = rows(owner).find((row) => row.id === input.id);
      if (!row) throw fault("twitch_automation_missing");
      builtins.assertRemovable(row);
      if (runs.has(row.id)) throw fault("control_deck_busy");
      if (row.trigger.rewardId) detach(owner, row.trigger.rewardId);
      data.rows = data.rows.filter((other) => other.id !== row.id);
      data.revision++;
      persist();
      triggers.sync();
      getProvider().refreshSubscriptions?.();
      return status();
    });
  }
  const reward = require("./automation-rewards")({
    getData: () => data,
    serial,
    check,
    rows,
    runs,
    intakePaused,
    songQueueOpen,
    getProvider,
    account,
    detach,
    persist,
    liveRewards,
    status,
  });
  function receipt(owner, id, release = false) {
    const hash = crypto
      .createHash("sha256")
      .update(owner + ":" + id)
      .digest("hex");
    data.receipts = data.receipts.filter((row) => now() - row.at < 7 * 86400000);
    if (release) {
      data.receipts = data.receipts.filter((row) => row.hash !== hash);
      persist();
      return true;
    }
    if (data.receipts.some((row) => row.hash === hash)) return false;
    if (data.receipts.length >= 8192) throw fault("twitch_automation_receipts_full");
    data.receipts.push({ hash, at: now() });
    persist();
    return true;
  }
  function launch(row, event, context) {
    return eventBacklog.start(row, context, () => launchNow(row, event, context));
  }
  function runQuietly(id, params, signal, group = false, holdStreamMode) {
    const owner = account();
    const row = !closed && data.rows.find((entry) => entry.id === id && entry.accountId === owner);
    if (
      !row ||
      row.handler !== "flow" ||
      !row.steps.length ||
      (row.trigger.streamMode && !holdStreamMode) ||
      (group && (row.trigger.type !== "group" || !row.enabled))
    )
      return { ok: false, error: "twitch_automation_missing" };
    if (signal?.aborted) return { ok: false, error: "control_deck_cancelled" };
    if (runs.has(id)) return { ok: false, error: "control_deck_busy" };
    const { login } = getProvider().status();
    const context = require("./twitch-automation-context").fromEvent("manual", {
      broadcaster_user_login: login,
      chatter_user_login: login,
    });
    const started = launchNow(
      row,
      null,
      {
        ...context,
        holdStreamMode,
        role: group ? "viewer" : "broadcaster",
        command: row.trigger.command || "",
        argv: String(params?.arguments || "")
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 20),
      },
      { quiet: !group, signal, groupParams: group ? params : undefined },
    );
    return started.accepted ? started.completion : started.result;
  }
  function launchNow(row, event, context, { quiet = false, signal, groupParams } = {}) {
    context = templateContext(
      context ||
        require("./twitch-automation-context").fromEvent(event ? "reward" : "manual", event),
      row.accountId,
    );
    context.isCurrent = () => !closed && (quiet || row.enabled) && data.rows.includes(row);
    const trace = history.attach(context);
    let run;
    try {
      const plan =
        groupParams || JSON.stringify(row.steps).includes(groups.prefix)
          ? groups.expand(row.steps, rows(row.accountId), {
              root: groupParams ? row : null,
              params: groupParams,
            })
          : row.steps;
      run = deck.runAutomation(
        row.id,
        quiet ? controlActions.quietSteps(plan) : plan,
        () => {
          if (account() !== row.accountId) throw fault("twitch_automation_account_changed");
        },
        context ||
          require("./twitch-automation-context").fromEvent(event ? "reward" : "manual", event),
      );
    } catch (error) {
      const result = { ok: false, code: error.code || "twitch_automation_failed" };
      record(row, result, trace);
      return { accepted: false, result };
    }
    runs.set(row.id, { id: row.id, accountId: row.accountId, runId: run.runId, name: row.name });
    const cancelManual = () => deck.cancel(run.runId);
    signal?.addEventListener("abort", cancelManual, { once: true });
    if (signal?.aborted) cancelManual();
    const completion = run.completion
      .then(async (result) => {
        runs.delete(row.id);
        record(row, result, trace);
        await require("./command-feedback").notify(result, context, row.accountId, getProvider);
        if (event && result.ok && getProvider().status().userId === row.accountId)
          await getProvider().settle({
            broadcasterId: row.accountId,
            rewardId: event.reward.id,
            redemptionId: event.id,
            status: "FULFILLED",
          });
        return result;
      })
      .catch(() => {
        runs.delete(row.id);
        const result = { ok: false, code: "twitch_automation_outcome_unknown" };
        record(row, result, trace);
        return result;
      })
      .finally(() => {
        signal?.removeEventListener("abort", cancelManual);
        eventBacklog.ready();
      });
    return { accepted: true, completion };
  }
  async function redemption(event, managed) {
    const owner = account();
    if (closed)
      return { handled: true, body: { ok: false, code: "twitch_automation_store_unavailable" } };
    if (event?.broadcaster_user_id !== owner) return { handled: false };
    const row = rows(owner).find(
        (row) => row.trigger.type === "reward" && row.trigger.rewardId === event.reward?.id,
      ),
      detached = data.detached.some(
        (row) => row.accountId === owner && row.rewardId === event.reward?.id,
      );
    if (!row && !detached) return { handled: false };
    const missingText =
      builtinAvailable && row && row.handler !== "flow" && !String(event.user_input || "").trim();
    const chatOnly = row && row.handler !== "flow" && builtinPolicy(row.handler).commandPreferred;
    const liveAllowed = !row || (await liveRewards.allowRedemption(row, owner));
    if (
      missingText ||
      chatOnly ||
      !row?.enabled ||
      (builtinAvailable && row.handler !== "flow" && !builtinAvailable(row.handler)) ||
      !liveAllowed ||
      intakePaused(row?.handler || "all")
    ) {
      if (!row?.builtinLinked)
        await getProvider().settle({
          broadcasterId: owner,
          rewardId: event.reward.id,
          redemptionId: event.id,
          status: "CANCELED",
        });
      return {
        handled: true,
        body: {
          ok: false,
          code: missingText
            ? "twitch_reward_text_required"
            : chatOnly
              ? "twitch_chat_only"
              : intakePaused(row?.handler || "all")
                ? "twitch_intake_paused"
                : liveAllowed
                  ? "twitch_automation_disabled"
                  : "twitch_automation_live_required",
        },
      };
    }
    if (row.handler !== "flow")
      return {
        handled: true,
        ...(await legacy(
          event,
          { [row.handler]: { rewardId: event.reward.id } },
          row.builtinLinked === true,
        )),
      };
    const started = launch(row, event);
    if (!started.accepted)
      await getProvider().settle({
        broadcasterId: owner,
        rewardId: event.reward.id,
        redemptionId: event.id,
        status: "CANCELED",
      });
    return {
      handled: true,
      body: {
        ok: started.accepted,
        settlement: { pending: started.accepted, reason: "automation_running" },
      },
    };
  }
  async function chat(event) {
    triggers.chat(event);
    const owner = account();
    if (
      closed ||
      event?.broadcaster_user_id !== owner ||
      !event.chatter_user_id ||
      !event.message_id
    )
      return { handled: false };
    if (/^!command(?:\s|$)/i.test(String(event.message?.text || "").trim()))
      return community.chat(event);
    const matched = require("./command-triggers").match(
        rows(owner),
        String(event.message?.text || "")
          .slice(0, 500)
          .trim(),
      ),
      row = matched?.row;
    if (!row) return community.chat(event);
    community.observeChat(event);
    if (!row.enabled) return history.reject(row, "twitch_automation_disabled");
    if (!receipt(owner, event.message_id))
      return { handled: true, accepted: false, code: "duplicate" };
    const role =
      event.chatter_user_id === owner
        ? "broadcaster"
        : roleFromEvent(event) === "moderator"
          ? "moderator"
          : roleFromEvent(event) === "vip"
            ? "vip"
            : event.badges?.some((b) => ["subscriber", "founder"].includes(b.set_id))
              ? "subscriber"
              : "viewer";
    const roles = { viewer: 0, subscriber: 1, vip: 2, moderator: 3, broadcaster: 4 };
    if (roles[role] < roles[row.role])
      return history.reject(row, "twitch_automation_role_required");
    if ((cooldowns.get(row.id) || 0) > now())
      return history.reject(row, "twitch_automation_cooldown", cooldowns.get(row.id) - now());
    const userKey = row.id + ":" + event.chatter_user_id;
    if ((cooldowns.get(userKey) || 0) > now())
      return history.reject(row, "twitch_automation_user_cooldown", cooldowns.get(userKey) - now());
    if (row.trigger.onlyLive && !(await commandLive(owner)))
      return history.reject(row, "twitch_automation_live_required");
    const result = launch(row, null, {
      ...require("./twitch-automation-context").fromEvent("command", event),
      argv: matched.argv,
      command: row.trigger.command,
      role,
    });
    if (result.accepted) {
      cooldowns.set(row.id, now() + row.cooldownSeconds * 1000);
      cooldowns.set(userKey, now() + (row.userCooldownSeconds ?? 15) * 1000);
      while (cooldowns.size > 2048) cooldowns.delete(cooldowns.keys().next().value);
    }
    return { handled: true, accepted: result.accepted };
  }
  function control(input) {
    if (["activate-mode", "clear-mode"].includes(input.operation))
      return modes
        .request(input.operation === "activate-mode" ? input.id : null, {})
        .then((result) => (result.ok ? status() : result));
    return serial(() => {
      const owner = account(),
        row =
          data.rows.find((row) => row.id === input.id && row.accountId === owner) ||
          rows(owner, true).find((row) => row.id === input.id);
      const trigger = require("./twitch-automation-controls").prepare(
        row,
        input.operation,
        closed,
        now(),
      );
      if (row.legacy) {
        delete row.legacy;
        data.rows.push(row);
      }
      row.trigger = trigger;
      builtins.toggled(row, input.operation);
      if (!row.enabled) {
        eventBacklog.cancel(owner, row.id);
        if (modes.snapshot(owner)?.id === row.id) modes.reset();
      }
      if (
        input.operation === "restart" ||
        (row.enabled &&
          row.trigger.type === "timer" &&
          triggers.snapshot().find((timer) => timer.id === row.id)?.phase === "completed")
      )
        triggers.reset(row.id);
      data.revision++;
      persist();
      triggers.sync();
      getProvider().refreshSubscriptions?.();
      return { ok: true, enabled: row.enabled, ...status() };
    });
  }
  function communityImport(input, apply = false) {
    return community.store.import(
      {
        owner: account(),
        quotes: input.quotes.map((row) => (typeof row === "string" ? { text: row } : row)),
        watchtime: [],
        points: [],
      },
      apply,
    );
  }
  function overlayTimers() {
    let owner;
    try {
      owner = account();
    } catch {
      return [];
    }
    if (closed) return [];
    return data.rows
      .filter((row) => row.accountId === owner && row.trigger.type === "timer")
      .map(({ id, name }) => ({ id, name }));
  }
  return {
    counterCatalog,
    readCounterCondition(key) {
      try {
        if (closed) return { available: false };
        const value = counterOwner(account(), true).readMany([key]).get(key);
        return Number.isSafeInteger(value)
          ? { available: true, state: { value } }
          : { available: false };
      } catch {
        return { available: false };
      }
    },
    readTimerCondition(id) {
      try {
        const owner = account();
        const row =
          !closed &&
          data.rows.find(
            (entry) =>
              entry.id === id && entry.accountId === owner && entry.trigger.type === "timer",
          );
        const state = row && triggers.snapshot().find((timer) => timer.id === row.id);
        if (!state) return { available: false };
        return {
          available: true,
          state: {
            active: row.enabled,
            status: row.enabled ? state.phase : "paused",
            value: Math.ceil(Math.max(0, state.remaining) / 1000),
          },
        };
      } catch {
        return { available: false };
      }
    },
    counterWorkflow,
    overlayTimers,
    overlayRecords(widgets) {
      const owner = account();
      const result = require("./overlay-command-records")({
        widgets,
        owner,
        counterOwner,
        community: community.store,
      });
      if (!widgets.some((widget) => widget.type === "automation-timer" && widget.visible))
        return result;
      const timers = new Map(overlayTimers().map((row) => [row.id, row.name]));
      const states = new Map(
        triggers
          .snapshot()
          .filter((row) => timers.has(row.id))
          .map((row) => [row.id, row]),
      );
      const { recordKey } = require("../../../public/core/overlay-model");
      for (const widget of widgets) {
        if (widget.type !== "automation-timer" || !widget.visible) continue;
        const timer = states.get(widget.automationTimerId);
        if (timer)
          result[recordKey(widget)] = {
            name: timers.get(timer.id),
            phase: timer.phase,
            remaining: timer.remaining,
            sampledAt: now(),
          };
      }
      return result;
    },
    localEvents,
    communityPreview: (input) => ({ ok: true, ...communityImport(input) }),
    communityImport: (input) => ({ ok: true, ...communityImport(input, true) }),
    communityQuotes: (input) => community.store.manageQuotes(account(), input),
    communityTracking: (input) => community.tracking(input),
    status,
    save,
    builtinPolicy,
    remove,
    reward,
    redemption,
    chat,
    catalog: () => ({
      counterPresets: counterWorkflows.presets,
      counters: counterCatalog(),
      supportsOfflinePolicy: true,
      supportsCommunityCommands: true,
      supportsChatCommandManagement: true,
      supportsRichQuoteImport: true,
      supportsQuoteManagement: true,
      supportsPlayerComparison: true,
      supportsShoutoutQueue: true,
      presets: require("./command-presets"),
      templates: require("./command-variable-guide"),
      ok: true,
      ...deck.catalog(),
      events: [
        ...require("../../capabilities/feature-platform/providers/twitch-automation-events").EVENTS,
        ...require("./local-automation-events").LOCAL_AUTOMATION_EVENTS,
      ].map(([type, label, scope]) => ({
        type,
        label,
        available: !scope || getProvider().status().scopes.includes(scope),
      })),
    }),
    control,
    renderMessage(source, signal) {
      return templateContext({ event: "button" }, account()).render(source, signal);
    },
    preview(input) {
      if (input.simulation) {
        const owner = account();
        return require("./automation-rehearsal")(input.simulation, {
          rows: rows(owner),
          now,
          counter: counterOwner(owner, true, true),
          goals: getGoals()?.transaction(owner, true),
          renderContext: (ctx, sample) => templateContext(ctx, owner, true, sample),
        });
      }
      const owner = account(),
        context = templateContext(
          {
            user: "sample_viewer",
            sender: "sample_viewer",
            raider: "sample_raider",
            argv: String(input.arguments ?? "sample_target")
              .trim()
              .split(/\s+/)
              .slice(0, 20),
            role: "viewer",
            event: "preview",
            bits: "100",
            months: "3",
            gifts: "5",
            viewers: "25",
          },
          owner,
          true,
        );
      return context
        .render(input.template)
        .then((text) => ({ ok: true, text }))
        .catch((error) => ({
          ok: true,
          text: "",
          validationError: String(error.message).slice(0, 250),
        }));
    },
    actions: controls,
    async tick() {
      await triggers.tick();
      await liveRewards.sync();
    },
    event(type, ...args) {
      eventBacklog.event(type);
      community.observeEvent(type, args[0]);
      liveRewards.observe(type, args[0]);
      return triggers.event(type, ...args);
    },
    events(owner) {
      const configured = data.rows
        .filter((row) => row.accountId === owner && row.enabled)
        .flatMap((row) =>
          row.trigger.type === "event"
            ? row.trigger.event.startsWith("local.")
              ? row.trigger.event === "local.chat.first-observed"
                ? ["channel.chat.message", "stream.online", "stream.offline"]
                : row.trigger.reset === "stream"
                  ? ["stream.online", "stream.offline"]
                  : []
              : [row.trigger.event]
            : (row.trigger.type === "timer" && row.trigger.onlyLive) ||
                liveRewards.requiresLive(row)
              ? ["stream.online", "stream.offline"]
              : [],
        );
      return [...new Set([...community.events(), ...configured])];
    },
    setActive(value) {
      liveRewards.setActive(!closed && value);
      void liveRewards.sync(true).catch(() => {});
      community.setActive(!closed && value);
      triggers.setActive(!closed && value);
      localEvents.setActive(!closed && value);
      if (!value) {
        modes.reset();
        eventBacklog.clear();
        for (const run of runs.values()) deck.cancel(run.runId);
      }
    },
    cancel(input) {
      const owner = account(),
        run = [...runs.values()].find(
          (row) => row.runId === input.runId && row.accountId === owner,
        );
      if (!run) throw fault("control_deck_run_invalid");
      return { ok: true, ...deck.cancel(run.runId) };
    },
    shutdown() {
      modes.reset();
      liveRewards.setActive(false);
      eventBacklog.clear();
      community.shutdown();
      localEvents.setActive(false);
      triggers.close();
      closed = true;
      for (const run of runs.values()) deck.cancel(run.runId);
    },
  };
};
