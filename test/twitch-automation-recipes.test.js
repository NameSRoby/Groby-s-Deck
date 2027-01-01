const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  exportRecipe,
  importRecipe,
} = require("../features/twitch-integration/ui/automation-recipe-data");
const { normalize } = require("../src/domains/twitch/twitch-automation-config");

const row = {
  id: "0123456789abcdef01234567",
  accountId: "123456789",
  name: "Celebration",
  enabled: true,
  handler: "flow",
  role: "moderator",
  cooldownSeconds: 30,
  userCooldownSeconds: 15,
};
const chat = (message) => ({ actionId: "twitch.action.chat", params: { message }, delayMs: 0 });
const step = (actionId, params = {}) => ({ actionId, params, delayMs: 0 });
const validate = (draft) => normalize({ ...draft, id: row.id }, row.accountId);

test("recipes remove source identity and rebind local actions and resource parameters", () => {
  const source = exportRecipe({
    ...row,
    trigger: { type: "reward", rewardId: "source-reward" },
    steps: [
      step("obs:source-scene"),
      step("lighting.profile:source-lighting"),
      step("native.soundboard.play", {
        clip: "source-clip",
        outputs: ["default", "source-output"],
        volume: 35,
        mode: "overlap",
        path: "C:\\private\\voice.wav",
      }),
      chat("Bearer hidden-token"),
    ],
  });
  assert.doesNotMatch(source, /source-|private|hidden-token|0123456789abcdef|123456789/);
  const catalog = [
    { id: "obs:destination-scene" },
    { id: "lighting.profile:destination-lighting" },
    {
      id: "native.soundboard.play",
      parameters: {
        properties: {
          clip: { enum: ["destination-clip"] },
          outputs: { items: { enum: ["default", "destination-output"] } },
        },
      },
    },
  ];
  const draft = importRecipe(
    source,
    {
      0: catalog[0].id,
      1: catalog[1].id,
      2: "destination-clip",
      3: "destination-output",
    },
    catalog,
  );
  assert.equal(draft.enabled, false);
  assert.equal(draft.id, undefined);
  assert.equal(draft.accountId, undefined);
  assert.deepEqual(draft.trigger, { type: "reward", rewardId: "" });
  assert.deepEqual(draft.steps, [
    step(catalog[0].id),
    step(catalog[1].id),
    step(catalog[2].id, {
      clip: "destination-clip",
      outputs: ["default", "destination-output"],
      volume: 35,
      mode: "overlap",
    }),
    chat("[Review this text]"),
  ]);
  assert.equal(validate(draft).enabled, false);
  assert.equal(importRecipe(source).steps[0].actionId, "recipe.unmapped.0");
  assert.throws(() => importRecipe(source, { 0: catalog[1].id }, catalog), /action destination/);
});

test("recipes round trip reusable inputs, weekly schedules, and advanced event flow structure", () => {
  const check = {
    actionId: "twitch.event.poll.result",
    field: "status",
    operator: "equals",
    value: "winner",
  };
  const steps = [
    { type: "remember" },
    {
      type: "wait-until",
      condition: check,
      mode: "next",
      timeoutMs: 3000,
      otherwise: [
        {
          type: "random",
          mode: "weighted",
          weights: [1, 10],
          steps: [chat("One"), chat("Two")],
        },
      ],
    },
    { type: "restore" },
  ];
  const event = importRecipe(
    exportRecipe({
      ...row,
      trigger: { type: "event", event: "channel.poll.end", pollMode: "lifecycle" },
      busyMode: "latest",
      steps,
    }),
  );
  assert.equal(validate(event).busyMode, "latest");
  assert.deepEqual(event.steps, steps);
  assert.equal(event.trigger.pollMode, "lifecycle");

  const group = importRecipe(
    exportRecipe({
      ...row,
      trigger: { type: "group", inputs: ["team"] },
      steps: [chat("Good work, [[team]]!")],
    }),
  );
  assert.deepEqual(validate(group).trigger, { type: "group", inputs: ["team"] });
  assert.deepEqual(group.steps, [chat("Good work, [[team]]!")]);

  const timer = importRecipe(
    exportRecipe({
      ...row,
      trigger: {
        type: "timer",
        weekdays: [5, 6],
        localTime: "19:15",
        repeatLimit: 0,
        onlyLive: true,
        minMessages: 2,
        nextAt: 1234,
      },
      steps: [step("deck.wait", { durationMs: 3000 })],
    }),
  );
  assert.deepEqual(timer.trigger.weekdays, [5, 6]);
  assert.equal(timer.trigger.localTime, "19:15");
  assert.equal(timer.trigger.nextAt, undefined);
  assert.equal(validate(timer).steps[0].params.durationMs, 3000);
});

test("a recipe requires declared bindings and ignores raw IDs and credentials in unknown fields", () => {
  const source = JSON.parse(
    exportRecipe({
      ...row,
      trigger: { type: "event", event: "local.obs.scene.entered", localKey: "Private scene name" },
      steps: [step("obs:private")],
    }),
  );
  assert.doesNotMatch(JSON.stringify(source), /private/i);
  assert.deepEqual(importRecipe(JSON.stringify(source), { 0: "Local scene" }).trigger, {
    type: "event",
    event: "local.obs.scene.entered",
    localKey: "Local scene",
  });
  source.recipe.trigger.localKey = "Raw scene name";
  assert.throws(() => importRecipe(JSON.stringify(source)), /binding/);
  source.recipe.trigger.localKey = { ref: 0 };
  source.recipe.steps[0].delayMs = { secret: "data" };
  assert.throws(() => importRecipe(JSON.stringify(source)), /recipe number/);
});
