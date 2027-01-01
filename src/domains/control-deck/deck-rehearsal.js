/** A new runner per draft. Only descriptors cross this boundary, never owner callbacks. */
const { steps, fault, closed } = require("./control-deck-config");
const describeSteps = require("./deck-flow-describe");
module.exports = async function rehearse(input, descriptors) {
  if (
    !closed(input, ["steps", "scenario", "seed", "repeats", "slider"]) ||
    !["snapshot", "match", "miss", "unknown"].includes(input.scenario) ||
    !Number.isInteger(input.repeats) ||
    input.repeats < 1 ||
    input.repeats > 1000 ||
    !Number.isSafeInteger(input.seed) ||
    typeof input.slider !== "boolean"
  )
    throw fault("control_deck_request_invalid");
  const flow = steps(input.steps);
  if (!flow.length) throw fault("control_deck_trigger_empty");
  const items = new Map(descriptors.map((a) => [a.id, a]));
  if (
    input.slider &&
    (flow.length !== 1 || items.get(flow[0].actionId)?.control?.type !== "slider")
  )
    throw fault("control_deck_slider_invalid");
  const trace = [];
  let time = 0,
    count = 0,
    seed = input.seed,
    failedAction;
  function log(entry) {
    if (trace.length < 100) trace.push(entry);
    count++;
  }
  const runFlow = require("./deck-flow-runner")({
    actions: {
      conditionState: (rule) => items.get(rule.actionId),
      execute: () => ({ ok: true }),
    },
    describe: (nodes) => describeSteps(nodes, items, input.slider),
    now: () => time,
    changed: () => {},
    isClosed: () => false,
    fault,
    delay: async (ms) => {
      time += ms;
    },
    random: () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
    async simulateCondition(node, read) {
      const wait = node.type === "wait-until";
      let matches =
        input.scenario === "snapshot"
          ? await read()
          : input.scenario === "unknown"
            ? null
            : input.scenario === "match";
      if (wait) {
        if (input.scenario === "snapshot" && node.mode === "next") matches = false;
        if (!matches) time += node.timeoutMs;
      }
      return matches;
    },
  });
  let code = "completed",
    budget = 0;
  try {
    await runFlow(
      {
        buttonId: "draft",
        trigger: "press",
        runId: "preview",
        slider: input.slider,
        repeats: input.repeats,
        controller: new AbortController(),
        guard() {
          if (++budget > 4096) throw fault("control_deck_flow_budget");
        },
        trace(entry) {
          log({ ...entry, at: time });
        },
      },
      flow,
    );
  } catch (e) {
    failedAction = e.failedAction;
    code = e.code || "control_deck_action_failed";
  }
  return { code, trace, failedAction, duration: time, omitted: count - trace.length };
};
