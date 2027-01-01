/** Core-owned reward controls; exact IDs must still belong to a managed purpose. */
const { rateLimit } = require("express-rate-limit");
const { requireLocalOperator } = require("../../../app/runtime/local-operator.middleware");
const purposes = new Set(["lights", "teach", "song_request", "add_to_playlist"]);
const fault = (code, status = 409) => Object.assign(Error(code), { code, status });
module.exports = function registerDashboardRewards(
  app,
  { getProvider, registry, intakePause = null, getBuiltinRows = () => [], builtinPolicy },
) {
  let busy = false,
    changes = [];
  const active = (id) =>
    registry.list().features.some((row) => row.id === id && row.lifecycle === "active");
  function managedBindings(status, features) {
    // Replacing a built-in link leaves the old Twitch reward intact.
    return new Map(
      status.managedRewards
        .filter(
          (managed) =>
            !features.some(
              (feature) =>
                feature.handler === managed.purpose &&
                feature.trigger.rewardId !== managed.rewardId,
            ),
        )
        .map((row) => [row.rewardId, { purpose: row.purpose, managementPurpose: row.purpose }]),
    );
  }
  async function snapshot(force = false) {
    if (!active("twitch-integration"))
      return { ok: true, available: false, reason: "twitch_integration_inactive", rewards: [] };
    const provider = getProvider(),
      status = provider.status();
    if (!status.connected)
      return { ok: true, available: false, reason: "twitch_disconnected", rewards: [] };
    const catalog = await provider.listRewards({ force });
    if (provider.status().userId !== status.userId)
      return { ok: true, available: false, reason: "dashboard_reward_owner_changed", rewards: [] };
    const features = getBuiltinRows();
    const builtins = features.filter((row) => purposes.has(row.handler) && row.trigger?.rewardId);
    const admission = intakePause
      ? {
          chatControlsAvailable: true,
          intakePaused: intakePause.paused(status.userId, "all"),
          managedSongReward:
            status.managedRewards.some((row) => row.purpose === "song_request") ||
            builtins.some((row) => row.handler === "song_request"),
        }
      : {};
    if (!catalog.ok)
      return {
        ok: true,
        available: false,
        reason:
          catalog.error === "twitch_scope_missing"
            ? "twitch_scope_missing"
            : "reward_status_unavailable",
        rewards: [],
        ...admission,
      };
    const known = managedBindings(status, features);
    for (const row of builtins) {
      const binding = known.get(row.trigger.rewardId);
      if (binding) binding.purpose = row.handler;
    }
    return {
      ok: true,
      available: true,
      ...admission,
      rewards: catalog.rewards
        .filter((row) => known.has(row.id) && purposes.has(known.get(row.id).purpose))
        .map((row) => {
          const binding = known.get(row.id);
          const chatMode = builtinPolicy?.(binding.purpose).mode === "chat";
          const intakeHeld = intakePause?.paused(status.userId, binding.purpose) === true;
          return {
            id: row.id,
            ...known.get(row.id),
            title: row.title,
            cost: row.cost,
            paused: builtinPolicy ? intakeHeld || (!chatMode && row.paused) : row.paused,
            ...(builtinPolicy ? { chatMode, twitchPaused: row.paused } : {}),
            enabled: row.enabled,
            manageable: row.manageable,
          };
        }),
    };
  }
  const limit = rateLimit({
    windowMs: 60000,
    limit: 20,
    keyGenerator: () => "dashboard-rewards",
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });
  app.get("/api/dashboard/rewards", requireLocalOperator, async (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      res.json(await snapshot());
    } catch (error) {
      next(error);
    }
  });
  async function update(body, toggle = false, controlsAdmission = true, signal) {
    if (
      !body ||
      Object.keys(body).some((key) => !["purpose", "paused", "rewardId"].includes(key)) ||
      typeof body.paused !== "boolean" ||
      (body.rewardId !== undefined &&
        (typeof body.rewardId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(body.rewardId))) ||
      (body.purpose !== "all" && !purposes.has(body.purpose))
    )
      throw fault("dashboard_reward_request_invalid", 400);
    if (busy) throw fault("dashboard_rewards_busy");
    changes = changes.filter((at) => Date.now() - at < 60000);
    if (changes.length >= 20) throw fault("dashboard_rewards_rate_limited", 429);
    changes.push(Date.now());
    busy = true;
    try {
      const provider = getProvider();
      const ownerStatus = provider.status();
      const ownerId = ownerStatus.userId;
      const before = await snapshot(true);
      if (signal?.aborted) throw fault("control_deck_cancelled");
      if (provider.status().userId !== ownerId) throw fault("dashboard_reward_owner_changed");
      if (!before.available && !before.chatControlsAvailable) throw fault(before.reason);
      const selected = before.rewards.filter(
        (row) =>
          row.manageable &&
          (body.purpose === "all" || row.purpose === body.purpose) &&
          (!body.rewardId || row.id === body.rewardId),
      );
      if (!selected.length && (!intakePause || !controlsAdmission || body.rewardId))
        throw fault("managed_rewards_unavailable");
      const togglesAdmission = toggle && intakePause && body.purpose === "all" && !body.rewardId;
      if (toggle && !togglesAdmission && selected.some((row) => typeof row.paused !== "boolean"))
        throw fault("managed_rewards_state_unknown");
      const paused = toggle
        ? togglesAdmission
          ? !before.intakePaused
          : selected.some((row) => row.paused === false)
        : body.paused;
      if (intakePause && controlsAdmission) {
        const purpose = body.rewardId ? selected[0].purpose : body.purpose;
        intakePause.set(ownerId, purpose, paused);
      }
      // Intake admission owns song rewards. Never reopen a paused or unavailable queue.
      let songOpen = false;
      if (
        !paused &&
        selected.some((r) => ["song_request", "add_to_playlist"].includes(r.purpose)) &&
        active("song-request")
      ) {
        try {
          const queue = await registry.request(
            "song-request",
            "song.queue.read.v1",
            "status",
            { limit: 1, playlistLimit: 1, moderationLimit: 1 },
            { timeoutMs: 2000 },
          );
          songOpen = queue.ok && queue.value?.paused === false;
        } catch {
          /* Unverified intake remains closed. */
        }
      }
      const results = await Promise.all(
        selected.map(async (row) => {
          if (provider.status().userId !== ownerId)
            return {
              id: row.id,
              purpose: row.purpose,
              ok: false,
              error: "dashboard_reward_owner_changed",
            };
          if (!paused && intakePause?.paused(ownerId, row.purpose)) {
            return {
              id: row.id,
              purpose: row.purpose,
              ok: false,
              held: true,
              error: "twitch_intake_paused",
            };
          }
          if (!paused && builtinPolicy?.(row.purpose).mode === "chat") {
            return { id: row.id, purpose: row.purpose, ok: true, held: true };
          }
          if (!paused && !songOpen && ["song_request", "add_to_playlist"].includes(row.purpose)) {
            return {
              id: row.id,
              purpose: row.purpose,
              ok: false,
              held: true,
              error: "song_intake_paused_or_unavailable",
            };
          }
          try {
            const result = await provider.setManagedRewardPaused({
              purpose: row.managementPurpose || row.purpose,
              rewardId: row.id,
              paused,
            });
            return {
              id: row.id,
              purpose: row.purpose,
              ok: result?.ok === true,
              ...(result?.ok ? {} : { error: "reward_update_failed" }),
            };
          } catch {
            return {
              id: row.id,
              purpose: row.purpose,
              ok: false,
              error: "reward_update_failed",
            };
          }
        }),
      );
      if (!before.available) {
        for (const [id, row] of managedBindings(ownerStatus, getBuiltinRows())) {
          if (purposes.has(row.purpose) && (body.purpose === "all" || row.purpose === body.purpose))
            results.push({ id, purpose: row.purpose, ok: false, error: before.reason });
        }
      }
      return {
        ok: true,
        results,
        partial: results.some((row) => !row.ok),
        state: await snapshot(true),
      };
    } finally {
      busy = false;
    }
  }
  app.post("/api/dashboard/rewards", requireLocalOperator, limit, async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      res.json(await update(req.body));
    } catch (error) {
      if (error.code) res.status(error.status || 409).json({ ok: false, error: error.code });
      else next(error);
    }
  });
  return Object.freeze({
    snapshot,
    update,
    updateChannelPoints: (body) => update(body, false, false),
    toggle: (purpose = "all", signal) => update({ purpose, paused: false }, true, true, signal),
    toggleReward: async (rewardId, signal) => {
      if (typeof rewardId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(rewardId))
        throw fault("dashboard_reward_request_invalid", 400);
      return update({ purpose: "all", paused: false, rewardId }, true, true, signal);
    },
  });
};
