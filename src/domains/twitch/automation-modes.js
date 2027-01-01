/** A mode holds the runner's restoration scope until another mode takes over. */
const { fault } = require("../control-deck/control-deck-config");
const clearId = "twitch.automation.mode-clear";
const obsKinds = [
  "preview",
  "source-show",
  "source-hide",
  "filter-enable",
  "filter-disable",
  "mute",
  "unmute",
  "volume",
];
const isMode = (row) => row?.trigger?.type === "group" && row.trigger.streamMode === true;
const allowedCaller = (context) =>
  !context || ["local.obs.scene.entered", "local.obs.scene.left"].includes(context.event);

function modeSteps(steps, allowGroups) {
  const leaves = steps.flatMap((step) => {
    if (step.type === "sequence") return modeSteps(step.steps, allowGroups);
    if (
      !step.type &&
      !step.delayMs &&
      (/^obs:[a-f0-9]{32}$/.test(step.actionId) ||
        (allowGroups && /^twitch\.automation\.group:[a-f0-9]{24}$/.test(step.actionId)))
    )
      return [step];
    throw fault("automation_mode_steps_invalid");
  });
  return leaves;
}

function verifyPlan(steps, describe, restorationTarget) {
  const leaves = modeSteps(steps, false);
  const descriptors = describe(leaves);
  for (const [index, step] of leaves.entries()) {
    if (
      !obsKinds.includes(descriptors[index].obsKind) ||
      !restorationTarget?.(step.actionId, step.params)?.verifyCurrent
    )
      throw fault("automation_mode_steps_invalid");
  }
}

function createModes({ account, getRows, launch }) {
  let current = null;
  let switching = false;
  const failure = (error) => ({ ok: false, error });

  function reset() {
    if (current) {
      current.phase = "restoring";
      current.controller.abort();
      current.release();
    }
  }
  function snapshot(owner) {
    if (current && current.owner !== owner) reset();
    return current && current.owner === owner
      ? { id: current.id, name: current.name, phase: current.phase }
      : null;
  }
  async function request(id, params, signal, context) {
    if (!allowedCaller(context)) return failure("automation_mode_operator_required");
    if (signal?.aborted) return failure("control_deck_cancelled");
    const owner = account();
    snapshot(owner);
    const row = id ? getRows(owner).find((candidate) => candidate.id === id) : null;
    if (
      id &&
      (!isMode(row) || !row.enabled || !row.steps.length || Object.keys(params || {}).length)
    )
      return failure("automation_mode_unavailable");
    if (switching) return failure("automation_mode_busy");
    if (current?.id === id && current.phase === "active") return { ok: true };
    switching = true;
    try {
      if (current) {
        const previous = current;
        const cancelled = previous.controller.signal.aborted;
        previous.phase = "restoring";
        previous.release();
        const result = await previous.completion;
        if (!result.ok && !(cancelled && result.code === "control_deck_cancelled"))
          return failure(result.code || result.error || "automation_mode_restore_failed");
      }
      if (!id) return { ok: true };
      if (account() !== owner) return failure("twitch_automation_account_changed");
      if (signal?.aborted) return failure("control_deck_cancelled");

      const applied = Promise.withResolvers();
      const released = Promise.withResolvers();
      const controller = new AbortController();
      const entry = {
        id,
        owner,
        name: row.name,
        phase: "applying",
        controller,
        release: released.resolve,
      };
      const cancel = () => controller.abort();
      signal?.addEventListener("abort", cancel, { once: true });
      current = entry;
      entry.completion = Promise.resolve()
        .then(() =>
          launch(row, controller.signal, async (runSignal) => {
            if (controller.signal.aborted || runSignal.aborted)
              throw fault("control_deck_cancelled");
            entry.phase = "active";
            signal?.removeEventListener("abort", cancel);
            applied.resolve({ ok: true });
            const stop = () => {
              entry.phase = "restoring";
              released.resolve();
            };
            runSignal.addEventListener("abort", stop, { once: true });
            const watchOwner = setInterval(() => {
              let connectedOwner;
              try {
                connectedOwner = account();
              } catch {
                connectedOwner = "";
              }
              snapshot(connectedOwner);
            }, 1000);
            watchOwner.unref();
            try {
              await released.promise;
            } finally {
              clearInterval(watchOwner);
              runSignal.removeEventListener("abort", stop);
            }
          }),
        )
        .catch((error) => failure(error.code || "twitch_automation_failed"))
        .then((result) => {
          signal?.removeEventListener("abort", cancel);
          if (current === entry) current = null;
          applied.resolve(failure(result.code || result.error || "twitch_automation_failed"));
          return result;
        });
      return await applied.promise;
    } finally {
      switching = false;
    }
  }
  return { request, reset, snapshot };
}

module.exports = Object.assign(createModes, { clearId, isMode, modeSteps, verifyPlan });
