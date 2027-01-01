const test = require("node:test");
const assert = require("node:assert/strict");
const createModes = require("../src/domains/twitch/automation-modes");
const { fault } = require("../src/domains/control-deck/control-deck-config");
const buildRunner = require("../src/domains/control-deck/deck-flow-runner");
const { normalize } = require("../src/domains/twitch/twitch-automation-config");
const integrationFixture = require("./support/twitch-automation-fixture.cjs");

const camera = "obs:" + "a".repeat(32);
const scene = "obs:" + "b".repeat(32);
const step = (actionId, level) => ({ actionId, delayMs: 0, params: { level } });
const row = (id, steps) => ({
  id: id.repeat(24),
  name: id,
  enabled: true,
  handler: "flow",
  trigger: { type: "group", streamMode: true },
  steps,
});
const live = row("a", [step(camera, 40)]);
const brb = row("b", [step(camera, 0)]);
const invalid = row("c", [step(camera, 70), step(scene, 0)]);

function fixture() {
  let owner = "100";
  let level = 100;
  const writes = [];
  const target = {
    key: "camera",
    verifyCurrent: true,
    capture: async () => level,
    async restore(prior, signal, expected) {
      if (level !== expected) return;
      writes.push(["restore", prior]);
      level = prior;
    },
  };
  const perform = buildRunner({
    actions: {
      restorationTarget: () => target,
      async execute(id, params) {
        writes.push(["apply", params.level]);
        level = params.level;
        return { ok: true };
      },
    },
    describe: (steps) =>
      steps.map(({ actionId }) => ({
        obsKind: actionId === camera ? "volume" : "scene",
      })),
    delay: async () => {},
    changed() {},
    now: Date.now,
    isClosed: () => false,
    fault,
  });
  let started;
  const modes = createModes({
    account: () => owner,
    getRows: () => [live, brb, invalid],
    launch: (mode, signal, holdStreamMode) => {
      const controller = new AbortController();
      const cancel = () => controller.abort();
      signal.addEventListener("abort", cancel, { once: true });
      if (signal.aborted) cancel();
      started = perform(
        { runId: mode.id, controller, repeats: 1, context: { holdStreamMode } },
        mode.steps,
      )
        .then(
          () => ({ ok: true }),
          ({ code }) => ({ ok: false, code }),
        )
        .finally(() => signal.removeEventListener("abort", cancel));
      return started;
    },
  });
  return {
    modes,
    writes,
    read: () => level,
    external: (value) => {
      level = value;
    },
    changedOwner: () => {
      owner = "200";
    },
    completion: () => started,
  };
}

test("modes activate once, restore in order, and leave manually changed values alone", async () => {
  const { modes, writes, read, external } = fixture();
  const first = modes.request(live.id);
  assert.deepEqual(await modes.request(brb.id), { ok: false, error: "automation_mode_busy" });
  assert.deepEqual(await first, { ok: true });
  assert.equal(modes.snapshot("100").phase, "active");
  assert.deepEqual(await modes.request(live.id), { ok: true });
  assert.deepEqual(
    await modes.request(brb.id, {}, undefined, { event: "local.obs.scene.entered" }),
    { ok: true },
  );
  assert.deepEqual(writes, [
    ["apply", 40],
    ["restore", 100],
    ["apply", 0],
  ]);
  external(30);
  assert.deepEqual(await modes.request(null), { ok: true });
  assert.equal(read(), 30);
  assert.equal(modes.snapshot("100"), null);
});

test("a mode rejects program scene writes before applying any changes", async () => {
  const { modes, writes } = fixture();
  assert.deepEqual(await modes.request(invalid.id), {
    ok: false,
    error: "automation_mode_steps_invalid",
  });
  assert.deepEqual(writes, []);
});

test("viewer workflows cannot activate modes and an account change releases the previous mode", async () => {
  const { modes, read, changedOwner, completion } = fixture();
  assert.deepEqual(await modes.request(live.id, {}, undefined, { event: "chat" }), {
    ok: false,
    error: "automation_mode_operator_required",
  });
  const signal = new AbortController();
  assert.deepEqual(await modes.request(live.id, {}, signal.signal), { ok: true });
  signal.abort();
  assert.equal(read(), 40);
  changedOwner();
  assert.equal(modes.snapshot("200"), null);
  await completion();
  assert.equal(read(), 100);
});

test("group config persists the mode flag and rejects inputs or nonrestorable step types", () => {
  assert.deepEqual(normalize(live, "100").trigger, { type: "group", inputs: [], streamMode: true });
  assert.throws(
    () =>
      normalize(
        {
          ...live,
          trigger: { ...live.trigger, inputs: ["team"] },
        },
        "100",
      ),
    { code: "twitch_automation_trigger_invalid" },
  );
  assert.throws(
    () =>
      normalize(
        {
          ...live,
          steps: [{ actionId: "lighting.color", params: { text: "blue" } }],
        },
        "100",
      ),
    { code: "automation_mode_steps_invalid" },
  );
});

test("saved mode activation works through deck actions and OBS scene events", async (t) => {
  const { actions, automations, deck, twitchActions } = integrationFixture(t);
  const { catalog, execute, restorationTarget } = actions;
  let audio = 100;
  actions.catalog = () => [
    ...catalog(),
    {
      id: camera,
      label: "Audio level",
      obsKind: "volume",
      available: true,
      parameters: {
        type: "object",
        properties: { level: { type: "number" } },
        required: ["level"],
      },
    },
  ];
  actions.execute = (id, params, signal, slider, context) => {
    if (id.startsWith("twitch.")) return twitchActions.execute(id, params, signal, context);
    if (id !== camera) return execute(id, params, signal, slider, context);
    audio = params.level;
    return { ok: true };
  };
  actions.restorationTarget = (id) =>
    id !== camera
      ? restorationTarget(id)
      : {
          key: camera,
          verifyCurrent: true,
          capture: async () => audio,
          restore: async (before, signal, expected) => {
            if (audio === expected) audio = before;
          },
        };
  const groupAction = (mode) => ({ actionId: "twitch.automation.group:" + mode.id, params: {} });
  const save = (automation) =>
    automations.save({ revision: automations.status().revision, automation });
  await save(live);
  await save(brb);
  await save({
    ...invalid,
    trigger: { type: "event", event: "local.obs.scene.entered", localKey: "BRB" },
    steps: [groupAction(brb)],
  });
  automations.setActive(true);
  const button = deck.runAutomation("1".repeat(24), [groupAction(live)]);
  assert.equal((await button.completion).ok, true);
  assert.equal(audio, 40);
  assert.equal(automations.status().streamMode.id, live.id);
  await automations.event("local.obs.scene.entered", { broadcaster_user_id: "123", scene: "BRB" });
  await integrationFixture.until(
    () =>
      automations.status().streamMode?.phase === "active" &&
      automations.status().streamMode?.id === brb.id,
  );
  assert.equal(audio, 0);
  const cleared = await automations.control({ operation: "clear-mode", id: brb.id });
  assert.equal(cleared.streamMode, null);
  assert.equal(audio, 100);
});
