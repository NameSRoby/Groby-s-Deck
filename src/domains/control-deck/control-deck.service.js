/** Private macro configuration and cancellable, single-flight button lifetimes. */
const path = require("node:path"),
  crypto = require("node:crypto");
const { validate, defaults, fault } = require("./control-deck-config");
const describeSteps = require("./deck-flow-describe");
const { waitAction } = require("./deck-sequence");
const {
  readValidatedJson,
  recoverJsonFile,
  writeJsonFile,
} = require("../../shared/fs/json-file-store");
module.exports = function createControlDeck({ runtimeDir, actions, widgets, now = Date.now }) {
  const file = path.join(runtimeDir, "system", "control-deck.json");
  const styles = require("./deck-style-profiles")(runtimeDir);
  let config = defaults(),
    revision = 0,
    closed = false,
    audioPageAdded = true;
  const running = new Map(),
    states = new Map();
  const live = require("./control-deck-live")({
    read: () => ({
      // Only the synchronous live serializer sees this reference. Public reads remain isolated.
      snapshot: readSnapshot(config),
      catalog: catalog(),
    }),
    refresh: refreshLive,
    subscribe: actions.subscribe,
  });
  const read = () =>
    readValidatedJson(
      file,
      (saved) => {
        if (!Number.isSafeInteger(saved?.revision) || saved.revision < 0)
          throw fault("control_deck_storage_invalid");
        return { ...saved, config: validate(saved.config) };
      },
      { maxBytes: 300000 },
    );
  const load = read();
  let storageInvalid = load.invalid;
  let recovered = load.recovered;
  if (load.value) {
    config = load.value.config;
    audioPageAdded = load.value.audioPageAdded === true;
    revision = load.value.revision;
  }
  let migrated = require("./retire-discord-controls")(config);
  try {
    const source = require("../twitch/command-source-fields"),
      next = source.messages(require("../../shared/fs/migrate-action-references")(migrated));
    if (JSON.stringify(next) !== JSON.stringify(migrated)) {
      source.backup(file, { version: 1, revision, audioPageAdded, config });
      migrated = next;
    }
  } catch {
    // Keep an invalid draft available for correction; it cannot pass Save validation.
  }
  if (!audioPageAdded) {
    migrated.pages = require("./audio-mixer-page").ensure(migrated.pages);
    audioPageAdded = true;
  }
  if (!storageInvalid && JSON.stringify(migrated) !== JSON.stringify(config))
    save(migrated, revision);
  else syncAudioPins();
  function syncAudioPins() {
    actions.setAudioPins?.(
      config.pages.flatMap((page) => page.buttons.filter((button) => button.kind === "slider")),
    );
  }
  function refreshLive() {
    void widgets?.refresh(config);
    return actions.refreshLive?.() || actions.refresh?.();
  }
  function snapshot() {
    return readSnapshot(structuredClone(config));
  }
  function readSnapshot(view) {
    return {
      ...(storageInvalid ? { storageError: "control_deck_storage_invalid" } : {}),
      revision,
      config: view,
      running: [...running.values()].map(
        ({
          runId,
          buttonId,
          step,
          total,
          startedAt,
          phase,
          waitUntil,
          iteration,
          repeats,
          detail,
        }) => ({
          runId,
          buttonId,
          step,
          total,
          startedAt,
          phase,
          waitUntil,
          iteration,
          repeats,
          detail,
        }),
      ),
      states: Object.fromEntries([...states].map(([id, state]) => [id, { ...state }])),
      actionStates: actions.feedback?.() || {},
      windowsAudio: actions.windowsAudio?.(),
      widgetData: widgets?.snapshot(),
    };
  }
  function save(value, expected) {
    if (closed) throw fault("control_deck_closed");
    if (storageInvalid) throw fault("control_deck_storage_invalid");
    if (expected !== revision) throw fault("control_deck_revision_conflict");
    const next = validate(
      require("../twitch/command-source-fields").messages(
        require("../../shared/fs/migrate-action-references")(value),
      ),
    );
    if (running.size) throw fault("control_deck_busy");
    if (JSON.stringify(styles.capture(config)) !== JSON.stringify(styles.capture(next)))
      styles.backup(config);
    writeJsonFile(
      file,
      { version: 1, revision: revision + 1, audioPageAdded, config: next },
      {
        mode: 0o600,
        backup: !recovered,
      },
    );
    recovered = false;
    const prior = new Map(
      config.pages.flatMap((page) =>
        page.buttons.map((button) => [
          button.id,
          JSON.stringify([
            button.kind,
            button.steps,
            button.alternateSteps,
            button.holdSteps,
            button.repeatCount,
          ]),
        ]),
      ),
    );
    for (const button of next.pages.flatMap((page) => page.buttons))
      if (
        prior.get(button.id) !==
        JSON.stringify([
          button.kind,
          button.steps,
          button.alternateSteps,
          button.holdSteps,
          button.repeatCount,
        ])
      )
        states.delete(button.id);
    config = next;
    syncAudioPins();
    revision++;
    live.changed();
    const ids = new Set(config.pages.flatMap((p) => p.buttons.map((b) => b.id)));
    for (const id of states.keys()) if (!ids.has(id)) states.delete(id);
    return snapshot();
  }
  function delay(ms, signal) {
    if (!ms) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const stop = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        reject(fault("control_deck_cancelled"));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", stop);
        resolve();
      }, ms);
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
    });
  }
  function describe(steps, slider = false) {
    const descriptors = new Map(catalog().actions.map((a) => [a.id, a]));
    return describeSteps(steps, descriptors, slider);
  }
  const runFlow = require("./deck-flow-runner")({
    actions,
    describe,
    delay,
    changed: live.changed,
    now,
    isClosed: () => closed,
    fault,
  });
  async function perform(run, button, steps) {
    let successful = false,
      code = "completed";
    try {
      await runFlow(run, steps);
      successful = true;
    } catch (error) {
      code = /^[a-z][a-z0-9_]{0,79}$/.test(error?.code || "")
        ? error.code
        : "control_deck_action_failed";
    } finally {
      run.finishTrace?.(code);
      const old = states.get(button.id) || { toggled: false };
      states.set(button.id, {
        toggled:
          successful && button.alternateSteps.length && run.trigger === "press"
            ? !old.toggled
            : old.toggled,
        lastResult: { ok: successful, code },
        lastRunAt: now(),
      });
      running.delete(run.runId);
      live.changed();
    }
    return { ok: successful, code };
  }
  const history = [];
  function record(buttonId, trigger, code, trace, startedAt, failedAction) {
    history.unshift({
      buttonId,
      trigger,
      code,
      trace,
      failedAction,
      at: now(),
      duration: Math.max(0, now() - startedAt),
    });
    if (history.length > 48) history.pop();
  }
  function execute(buttonId, trigger = "press", value) {
    try {
      return press(buttonId, trigger, value);
    } catch (error) {
      if (
        ["press", "hold"].includes(trigger) &&
        config.pages.some((p) => p.buttons.some((b) => b.id === buttonId))
      )
        record(
          buttonId,
          trigger,
          error.code || "control_deck_action_failed",
          [],
          now(),
          error.failedAction,
        );
      throw error;
    }
  }
  function press(buttonId, trigger = "press", value) {
    if (closed) throw fault("control_deck_closed");
    if (!["press", "hold"].includes(trigger)) throw fault("control_deck_trigger_invalid");
    const button = config.pages.flatMap((p) => p.buttons).find((b) => b.id === buttonId);
    if (!button || !["macro", "slider"].includes(button.kind))
      throw fault("control_deck_button_invalid");
    const active = [...running.values()].find((r) => r.buttonId === buttonId);
    if (active && button.cancelOnPress && trigger === "press") {
      active.controller.abort();
      return { runId: active.runId, buttonId, cancelled: true };
    }
    if (running.size >= 8 || active) throw fault("control_deck_busy");
    const steps = structuredClone(
      trigger === "hold"
        ? button.holdSteps
        : states.get(button.id)?.toggled && button.alternateSteps.length
          ? button.alternateSteps
          : button.steps,
    );
    if (button.kind === "slider") {
      if (trigger !== "press" || !steps.length) throw fault("control_deck_slider_invalid");
      const action = actions.catalog().find((a) => a.id === steps[0].actionId),
        control = action?.control;
      if (
        trigger !== "press" ||
        control?.type !== "slider" ||
        typeof control.parameter !== "string" ||
        !Number.isFinite(value) ||
        value < control.min ||
        value > control.max ||
        Math.abs(
          (value - control.min) / control.step - Math.round((value - control.min) / control.step),
        ) > 1e-6
      )
        throw fault("control_deck_slider_invalid");
      steps[0].params[control.parameter] = value;
    } else if (value !== undefined) throw fault("control_deck_slider_invalid");
    return start(button, steps, trigger);
  }
  function start(button, steps, trigger, completion = false, guard, context) {
    const buttonId = button.id;
    if (closed) throw fault("control_deck_closed");
    if (running.size >= 8 || [...running.values()].some((run) => run.buttonId === buttonId))
      throw fault("control_deck_busy");
    if (!steps.length) throw fault("control_deck_trigger_empty");
    const slider = button.kind === "slider";
    const descriptors = describe(steps, slider);
    const trace = [];
    const run = {
      ...(!completion
        ? {
            trace(entry) {
              if (trace.length === 32) trace.shift();
              trace.push(entry);
            },
            finishTrace(code) {
              record(
                button.id,
                trigger === "press" &&
                  states.get(button.id)?.toggled &&
                  button.alternateSteps.length
                  ? "second"
                  : trigger,
                code,
                trace,
                run.startedAt,
              );
            },
          }
        : {}),
      slider,
      runId: crypto.randomBytes(12).toString("hex"),
      buttonId,
      trigger,
      controller: new AbortController(),
      step: 0,
      total: steps.length,
      startedAt: now(),
      phase: "action",
      waitUntil: null,
      iteration: 1,
      repeats: button.repeatCount || 1,
      promise: null,
      guard,
      context,
    };
    running.set(run.runId, run);
    live.changed();
    run.promise = Promise.resolve().then(() =>
      perform(run, structuredClone(button), structuredClone(steps)),
    );
    return {
      runId: run.runId,
      buttonId,
      ...(completion ? { completion: run.promise } : {}),
      ...(steps.length === 1 && descriptors[0]?.navigation
        ? { navigation: descriptors[0].navigation }
        : {}),
    };
  }
  function cancel(runId) {
    if (runId !== undefined && (typeof runId !== "string" || !/^[a-f0-9]{24}$/.test(runId)))
      throw fault("control_deck_run_invalid");
    let cancelled = 0;
    for (const run of running.values())
      if (!runId || run.runId === runId) {
        run.controller.abort();
        cancelled++;
      }
    return { cancelled };
  }
  async function shutdown() {
    closed = true;
    live.close();
    cancel();
    await Promise.allSettled([...running.values()].map((r) => r.promise));
  }
  function catalog() {
    const descriptors = [...actions.catalog(), waitAction];
    return {
      actions: descriptors,
      presets: require("./public-button-presets")(descriptors),
      modGuidance: actions.guidance?.() || "",
    };
  }
  return Object.freeze({
    snapshot,
    reviewDraft(input) {
      const draft = validate({
        version: 1,
        mode: "deck",
        columns: config.columns,
        pages: config.pages.map(({ id, name }, index) => ({
          id,
          name,
          buttons: index ? [] : [{ ...input, id: "draft", activationKey: "" }],
        })),
      }).pages[0].buttons[0];
      return draft;
    },
    rehearse(input) {
      return require("./deck-rehearsal")(input, catalog().actions);
    },
    history(id) {
      return structuredClone(history.filter((row) => row.buttonId === id).slice(0, 6));
    },
    musicEffectUsers(id) {
      const depends = (value) =>
        value &&
        typeof value === "object" &&
        (value.actionId === "music.effect:" + id ||
          (value.actionId === "music.check:effect" && value.value === id) ||
          Object.values(value).some(depends));
      return config.pages.flatMap((page) =>
        page.buttons.filter(depends).map((button) => page.name + " / " + button.title),
      );
    },
    pageChoices: () => config.pages.map(({ id, name }) => ({ id, name })),
    save,
    recover(input) {
      if (closed) throw fault("control_deck_closed");
      if (!storageInvalid) return snapshot();
      if (running.size) throw fault("control_deck_busy");
      const { value, reset } = recoverJsonFile(
        file,
        read,
        {
          version: 1,
          revision: 1,
          audioPageAdded: true,
          config: defaults(),
        },
        input,
      );
      config = value.config;
      syncAudioPins();
      revision = value.revision;
      audioPageAdded = value.audioPageAdded === true;
      storageInvalid = false;
      recovered = false;
      history.length = 0;
      states.clear();
      live.changed();
      return { ...snapshot(), reset };
    },
    styleProfiles: styles.list,
    saveStyleProfile(input) {
      if (input.revision !== revision) throw fault("control_deck_revision_conflict");
      return styles.save(input, config);
    },
    restoreStyleProfile(input) {
      return save(styles.apply(input, config), input.revision);
    },
    deleteStyleProfile: styles.remove,
    execute,
    runAutomation(id, steps, guard, context) {
      if (
        typeof id !== "string" ||
        !/^[a-f0-9]{24}$/.test(id) ||
        JSON.stringify(steps).length > 120000
      )
        throw fault("control_deck_automation_invalid");
      const normalized = require("./control-deck-config").steps(steps);
      return start(
        { id: "twitch:" + id, alternateSteps: [], repeatCount: 1 },
        normalized,
        "press",
        true,
        guard,
        context,
      );
    },
    cancel,
    refresh: actions.refresh,
    refreshLive,
    live,
    catalog,
    shutdown,
  });
};
