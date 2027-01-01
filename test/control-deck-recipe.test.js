const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");

const source = fs.readFileSync(
  require("node:path").join(__dirname, "../public/core/control-deck-recipe-data.js"),
  "utf8",
);
const tools = Function(
  source.replace(/\bexport /g, "") +
    "\nreturn { exportButtonRecipe, parseButtonRecipe, buildButtonDraft };",
)();
test("button recipes export portable drafts and remove private local values", async () => {
  const text = tools.exportButtonRecipe({
    id: "local-button-id",
    title: "My button",
    kind: "macro",
    activationKey: "F13",
    steps: [
      {
        actionId: "local.action",
        params: { clipPath: "C:\\Users\\Roby\\secret.wav", level: 50, resource: "local-resource" },
        delayMs: 0,
      },
    ],
    alternateSteps: [],
    holdSteps: [],
    appearance: { symbol: "✦", imageId: "private-image.png", color: "#123456" },
  });
  assert.doesNotMatch(text, /local-button-id|Roby|secret\.wav|private-image|F13/);
  const recipe = tools.parseButtonRecipe(text);
  assert.deepEqual(recipe.requiredActions, ["recipe.action.1"]);
  const draft = tools.buildButtonDraft(recipe, { "recipe.action.1": "destination.action" });
  assert.equal(draft.id, undefined);
  assert.equal(draft.activationKey, "");
  assert.equal(draft.steps[0].actionId, "destination.action");
  assert.equal(draft.steps[0].params.level, 50);
});

test("button recipe import rejects invalid formats and unmapped actions", async () => {
  assert.throws(() => tools.parseButtonRecipe("{}"), /supported button recipe/);
  const recipe = tools.parseButtonRecipe(
    tools.exportButtonRecipe({
      title: "Go",
      kind: "macro",
      steps: [{ actionId: "a", params: {}, delayMs: 0 }],
      appearance: {},
    }),
  );
  assert.throws(() => tools.buildButtonDraft(recipe), /Map every action/);
});

test("resource and nested condition references are portable and remappable", () => {
  const text = tools.exportButtonRecipe({
    title: "Flow",
    kind: "macro",
    appearance: { profileBacklight: "auto" },
    steps: [
      {
        type: "if",
        condition: {
          match: "all",
          conditions: [
            {
              actionId: "twitch.automation.run-quietly:abc123",
              field: "available",
              operator: "equals",
              value: true,
            },
          ],
        },
        then: [
          { actionId: "lighting.profile:local-id", params: { profile: "Evening" }, delayMs: 0 },
        ],
        else: [],
      },
    ],
  });
  assert.doesNotMatch(text, /abc123|local-id/);
  assert.match(text, /profileBacklight/);
  const recipe = tools.parseButtonRecipe(text);
  assert.equal(recipe.requiredActions.length, 2);
  const draft = tools.buildButtonDraft(
    recipe,
    { "recipe.action.1": "lighting.profile:local", "recipe.action.2": "event.ready" },
    "",
    { "recipe.action.1:profile": "Day" },
  );
  assert.equal(draft.steps[0].condition.conditions[0].actionId, "event.ready");
  assert.equal(draft.steps[0].then[0].params.profile, "Day");
});

test("folder recipes require a local page mapping", async () => {
  const recipe = tools.parseButtonRecipe(
    tools.exportButtonRecipe({
      title: "Folder",
      kind: "folder",
      pageId: "private-page",
      steps: [],
      appearance: {},
    }),
  );
  assert.doesNotMatch(JSON.stringify(recipe), /private-page/);
  assert.throws(() => tools.buildButtonDraft(recipe), /local page/);
  assert.equal(tools.buildButtonDraft(recipe, {}, "destination-page").pageId, "destination-page");
});

test("single conditions and nested wait conditions remap each source exactly once", () => {
  const rule = { actionId: "old", field: "available", operator: "equals", value: true };
  const recipe = tools.exportButtonRecipe({
    title: "Conditions",
    kind: "macro",
    steps: [
      { type: "if", condition: rule, then: [], else: [] },
      {
        type: "wait-until",
        condition: { match: "all", conditions: [rule] },
        otherwise: [],
        mode: "next",
        timeoutMs: 1000,
      },
    ],
  });
  const button = tools.buildButtonDraft(recipe, { "recipe.action.1": "new" });
  assert.equal(button.steps[0].condition.actionId, "new");
  assert.equal(button.steps[1].condition.conditions[0].actionId, "new");
});
