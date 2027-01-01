/** Decisions read current owner feedback; unknown state never silently takes Else. */
const { WAIT } = require("./deck-sequence");
const waitForCondition = require("./deck-flow-wait");
module.exports = function flowRunner({
  actions,
  describe,
  delay,
  changed,
  now,
  isClosed,
  fault,
  random = Math.random,
  simulateCondition,
}) {
  const restoration = require("./deck-flow-restore")(actions, fault);
  const pick = require("./deck-flow-choice")(random);
  function condition(rule, item) {
    if (rule.field === "available") return compare(item?.available === true, rule);
    const state = item?.state;
    if (
      !item?.available ||
      state === null ||
      state === undefined ||
      (typeof state === "object" &&
        ["unknown", "unconfirmed", "unavailable", "disconnected", "error", "failed"].includes(
          state.tone || state.status || state.state,
        ))
    )
      throw fault("control_deck_condition_unavailable");
    const value =
      rule.field === "active"
        ? typeof state === "boolean"
          ? state
          : state.active
        : rule.field === "muted"
          ? state.muted
          : rule.field === "value"
            ? typeof state === "number"
              ? state
              : (state.value ?? state.level)
            : typeof state === "string"
              ? state
              : (state.status ?? state.state ?? state.tone);
    if (
      !["boolean", "number", "string"].includes(typeof value) ||
      (typeof value === "number" && !Number.isFinite(value))
    )
      throw fault("control_deck_condition_unavailable");
    return compare(value, rule);
  }
  function compare(value, rule) {
    if (typeof value !== typeof rule.value) throw fault("control_deck_condition_unavailable");
    if (rule.operator === "equals") return value === rule.value;
    if (rule.operator === "not-equals") return value !== rule.value;
    if (typeof value !== "number") throw fault("control_deck_condition_unavailable");
    return rule.operator === "greater" ? value > rule.value : value < rule.value;
  }
  return async function perform(run, steps) {
    const saved = restoration(run.runId);
    let processed = 0;
    const check = (signal) => {
      if (isClosed() || signal.aborted) throw fault("control_deck_cancelled");
      run.guard?.();
    };
    const progress = (index, phase, detail, waitUntil = null, extra = {}) => {
      const status = { step: index + 1, phase, detail, waitUntil };
      Object.assign(run, status);
      changed();
      run.trace?.({ ...status, iteration: run.iteration, ...extra });
      run.context?.trace?.({ ...status, iteration: run.iteration, ...extra });
    };
    async function evaluate(rule, signal) {
      check(signal);
      if (rule.match) {
        let unknown = false;
        const decisive = rule.match === "any";
        for (const child of rule.conditions) {
          const result = await evaluate(child, signal);
          if (result === decisive) return decisive;
          if (result === null) unknown = true;
        }
        return unknown ? null : !decisive;
      }
      try {
        let item;
        if (rule.actionId.startsWith("twitch.event."))
          item = require("../twitch/twitch-event-conditions").read(rule, run.context);
        else if (actions.conditionState) item = await actions.conditionState(rule);
        else {
          await (actions.refresh?.() || actions.refreshLive?.());
          item = actions.catalog().find((row) => row.id === rule.actionId);
        }
        check(signal);
        return condition(rule, item);
      } catch (error) {
        if (error.code === "control_deck_condition_unavailable") return null;
        throw error;
      }
    }
    async function walk(nodes, signal, outerIndex, path = "", parent = "") {
      check(signal);
      describe(nodes, run.slider);
      for (const [index, node] of nodes.entries()) {
        if (++processed > 100000) throw fault("control_deck_flow_budget");
        if (processed % 32 === 0) await new Promise(setImmediate);
        check(signal);
        const at = outerIndex ?? index;
        const nodePath = parent + "/" + index;
        const waiting = async (ms) => {
          if (!ms) return;
          progress(at, "waiting", path, now() + ms, { path: nodePath });
          await delay(ms, signal);
          check(signal);
        };
        if (node.type === "remember") saved.remember();
        else if (node.type === "restore") {
          progress(at, "restore", "Restoring previous values", null, { path: nodePath });
          await saved.restore();
          check(signal);
        } else if (node.type === "if") {
          progress(at, "condition", "Checking condition", null, { path: nodePath });
          const branch = simulateCondition
            ? await simulateCondition(node, () => evaluate(node.condition, signal))
            : await evaluate(node.condition, signal);
          if (branch === null) throw fault("control_deck_condition_unavailable");
          progress(at, "condition", branch ? "Then" : "Otherwise", null, {
            path: nodePath,
            matched: branch,
          });
          await walk(
            branch ? node.then : node.else,
            signal,
            at,
            branch ? "Then" : "Otherwise",
            nodePath + (branch ? "/then" : "/else"),
          );
        } else if (node.type === "wait-until") {
          const matched = simulateCondition
            ? await simulateCondition(node, () => evaluate(node.condition, signal))
            : await waitForCondition({
                delay,
                now,
                subscribe: actions.subscribe?.bind(actions),
                evaluate: () => evaluate(node.condition, signal),
                timeoutMs: node.timeoutMs,
                mode: node.mode,
                signal,
                check,
                onWaiting: (deadline) =>
                  progress(at, "waiting", "Waiting for condition", deadline, { path: nodePath }),
              });
          progress(at, "condition", matched ? "Condition met" : "Wait timed out", null, {
            path: nodePath,
            matched,
          });
          if (!matched) {
            if (!node.otherwise.length) throw fault("control_deck_condition_timeout");
            await walk(node.otherwise, signal, at, "On timeout", nodePath + "/otherwise");
          }
        } else if (node.type === "random") {
          const index = pick(node, JSON.stringify([run.buttonId, run.trigger, nodePath]));
          const detail = "Choice " + (index + 1) + " of " + node.steps.length;
          progress(at, "choice", detail, null, { path: nodePath, choice: index + 1 });
          await walk([node.steps[index]], signal, at, detail, nodePath + "/choice/" + index);
        } else if (node.type === "sequence") {
          await walk(node.steps, signal, at, "In order", nodePath + "/steps");
        } else if (node.type === "repeat") {
          for (let count = 0; count < node.count; count++) {
            check(signal);
            await walk(
              node.steps,
              signal,
              at,
              `Repeat ${count + 1}/${node.count}`,
              nodePath + "/steps",
            );
          }
        } else if (node.type === "parallel") {
          describe(node.steps);
          const controller = new AbortController(),
            combined = AbortSignal.any([signal, controller.signal]);
          let failure;
          progress(at, "parallel", "Do together", null, { path: nodePath });
          await Promise.allSettled(
            node.steps.map((child, childIndex) =>
              walk([child], combined, at, "Together", nodePath + "/parallel/" + childIndex).catch(
                (error) => {
                  failure ||= error;
                  controller.abort();
                },
              ),
            ),
          );
          if (failure) throw failure;
          check(signal);
        } else {
          await waiting(node.delayMs);
          check(signal);
          describe([node], run.slider);
          if (node.actionId === WAIT) {
            await waiting(node.params.durationMs);
            continue;
          }
          progress(at, "action", path, null, { path: nodePath, actionId: node.actionId });
          const confirmRestoreTarget = await saved.capture(
            node.actionId,
            node.params,
            signal,
            Boolean(run.context?.holdStreamMode),
          );
          const params = await require("../twitch/twitch-automation-context").parameters(
            node.actionId,
            structuredClone(node.params),
            run.context,
            signal,
          );
          check(signal);
          const result = await actions.execute(
            node.actionId,
            params,
            signal,
            run.slider,
            run.context,
          );
          if (result?.ok === false || result?.value?.ok === false) {
            const detail = result.value || result,
              code = detail.reason || detail.code || detail.error?.code || detail.error;
            throw fault(
              typeof code === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(code)
                ? code
                : "control_deck_action_failed",
            );
          }
          await confirmRestoreTarget?.();
        }
      }
    }
    try {
      if (run.context?.holdStreamMode) {
        require("../twitch/automation-modes").verifyPlan(
          steps,
          describe,
          actions.restorationTarget,
        );
        saved.remember();
      }
      for (let iteration = 1; iteration <= run.repeats; iteration++) {
        run.iteration = iteration;
        await walk(steps, run.controller.signal);
      }
      check(run.controller.signal);
      if (run.context?.holdStreamMode) {
        await run.context.holdStreamMode(run.controller.signal);
        check(run.controller.signal);
      }
    } finally {
      await saved.finish();
    }
  };
};
