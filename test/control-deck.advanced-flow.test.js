const test = require("node:test");
const assert = require("node:assert/strict");
const flowRunner = require("../src/domains/control-deck/deck-flow-runner");
const { steps, fault } = require("../src/domains/control-deck/control-deck-config");
const step = (actionId) => ({ actionId, params: {}, delayMs: 0 });
const rule = (actionId) => ({ actionId, field: "active", operator: "equals", value: true });

function harness({ sample = () => true, random = () => 0, subscribe, delay } = {}) {
  let time = 0;
  const calls = [],
    trace = [];
  const perform = flowRunner({
    actions: {
      subscribe,
      conditionState: (rule) => ({ available: true, state: sample(rule.actionId, time) }),
      execute: (actionId) => calls.push(actionId),
    },
    describe() {},
    changed() {},
    delay: delay || (async (ms) => (time += ms)),
    now: () => time,
    isClosed: () => false,
    fault,
    random,
  });
  let index = 0;
  return {
    calls,
    trace,
    run(plan, controller = new AbortController()) {
      return perform(
        {
          controller,
          runId: "run" + ++index,
          buttonId: "button",
          trigger: "press",
          repeats: 1,
          context: { trace: (entry) => trace.push(entry) },
        },
        steps(plan),
      );
    },
  };
}
test("nested all and any use a decisive match when other checks are unknown", async () => {
  const { run, calls } = harness({
    sample: (id) => ({ unknown: null, active: true, inactive: false })[id],
  });
  await run([
    {
      type: "if",
      condition: {
        match: "all",
        conditions: [
          rule("active"),
          { match: "any", conditions: [rule("unknown"), rule("active")] },
        ],
      },
      then: [step("then")],
      else: [step("else")],
    },
    {
      type: "if",
      condition: { match: "all", conditions: [rule("unknown"), rule("inactive")] },
      then: [step("then")],
      else: [step("else")],
    },
  ]);
  assert.deepEqual(calls, ["then", "else"]);
});

test("weighted choices honor relative weights and shuffle rotates across runs", async () => {
  const { run, calls, trace } = harness({ random: () => 0.6 });
  const choices = ["one", "two", "three"].map(step);
  const random = { type: "random", steps: choices };
  await run([{ ...random, mode: "weighted", weights: [1, 8, 1] }]);
  assert.equal(trace.find((row) => row.phase === "choice").choice, 2);
  assert.deepEqual(calls.splice(0), ["two"]);
  for (let count = 0; count < 9; count++) await run([{ ...random, mode: "shuffle" }]);
  for (let i = 0; i < calls.length; i += 3)
    assert.deepEqual(calls.slice(i, i + 3).sort(), ["one", "three", "two"]);
  assert.ok(calls.every((name, index) => name !== calls[index - 1]));
  for (const weights of [
    [0, 1, 1],
    [1, 1],
    [1, 1, Infinity],
    [1.5, 1, 1],
  ])
    assert.throws(() => steps([{ ...random, mode: "weighted", weights }]), /steps_invalid/);
});

test("wait current succeeds immediately, next requires a false state, and timeout uses fallback", async () => {
  const wait = {
    type: "wait-until",
    condition: rule("owner"),
    timeoutMs: 2000,
    otherwise: [step("fallback")],
  };
  const current = harness();
  await current.run([wait, step("next")]);
  assert.deepEqual(current.calls, ["next"]);
  const changes = harness({ sample: (_, time) => time !== 500 });
  await changes.run([{ ...wait, mode: "next" }, step("next")]);
  assert.deepEqual(changes.calls, ["next"]);
  const timeout = harness();
  await timeout.run([{ ...wait, mode: "next" }, step("next")]);
  assert.deepEqual(timeout.calls, ["fallback", "next"]);
});

test("wait unsubscribes on cancellation and skips fallback", async () => {
  let listener;
  const controller = new AbortController();
  const { run, calls } = harness({
    sample: () => false,
    subscribe(fn) {
      listener = fn;
      return () => (listener = undefined);
    },
    delay: () => new Promise(() => {}),
  });
  const completion = run(
    [
      {
        type: "wait-until",
        condition: rule("owner"),
        timeoutMs: 2000,
        otherwise: [step("fallback")],
      },
    ],
    controller,
  );
  assert.equal(typeof listener, "function");
  controller.abort();
  await assert.rejects(completion, /control_deck_cancelled/);
  assert.equal(listener, undefined);
  assert.deepEqual(calls, []);
});

test("script round-trips nested conditions, weighted choices, and timeout branches", async () => {
  const { readFile } = require("node:fs/promises");
  const code = await readFile("public/core/control-deck-script.js", "utf8");
  const { parseSteps, writeSteps } = await import(
    "data:text/javascript;base64," + Buffer.from(code).toString("base64")
  );
  const condition = { match: "any", conditions: [rule("owner"), rule("second")] };
  const advanced = steps([
    {
      type: "if",
      condition,
      then: [
        {
          type: "wait-until",
          mode: "next",
          condition,
          timeoutMs: 500,
          otherwise: [
            { type: "random", mode: "weighted", weights: [1, 3], steps: [step("a"), step("b")] },
          ],
        },
      ],
    },
  ]);
  const catalog = ["a", "b", "owner", "second"].map((id) => ({ id }));
  assert.deepEqual(parseSteps(writeSteps(advanced), catalog), advanced);
});
