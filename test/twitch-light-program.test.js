const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const createColors = require("../src/domains/colors/color-library.service");
const createParser = require("../src/domains/twitch/twitch-color-directive");
const createRouting = require("../src/domains/twitch/twitch-light-routing");
const createServer = require("../src/app/core/create-core-server");
const rewardEvent = (id, rewardId, input) => ({
  detail: {
    listener: "redemption-latest",
    event: {
      redemption: {
        id,
        user_input: input,
        user_name: "viewer",
        reward: { id: rewardId },
      },
    },
  },
});
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "twitch-light-program-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const colorLibrary = createColors({
    storePath: path.join(root, "colors.json"),
    seedCustomColors: { red: "#123456" },
    fuzzyMinScore: 180,
  });
  const storePath = path.join(root, "routing.json");
  const routing = createRouting({ storePath, colorLibrary });
  const parser = createParser({
    colorLibrary,
    getParserOptions: routing.parserOptions,
  });
  return { root, colorLibrary, routing, parser, storePath };
}
const rule = (id, prefix, fixtureIds, enabled = true) => ({
  id,
  name: id,
  prefix,
  fixtureIds,
  enabled,
});
test("descriptors and brightness are deterministic and request-local, with canonical bare base colors", (t) => {
  const { parser } = setup(t);
  const parse = (text) => parser.parseTwitchColorDirective(text);
  const red = parse("red");
  assert.equal(red.hex, "#ff0000");
  assert.equal(parse("light red").hex, "#ff5959");
  assert.equal(parse("pastel red").hex, "#ff9999");
  assert.equal(parse("dark blue").hex, "#00008c");
  assert.equal(parse("dark blue").brightnessPercent, 55);
  assert.equal(parse("blue 25%").wizState.dimming, 25);
  assert.equal(parse("25%").type, "brightness_only");
  assert.equal(parse("muted blue").hex, "#2222bb");
  assert.deepEqual(parse("red"), red);
  assert.deepEqual(parse("bright red").modifiers, {});
  assert.equal(parse("red").brightnessPercent, 100);
  assert.equal(parse("LIGHT BLEU").ok, true);
  assert.equal(parse("LIGHT BLEU").modifiers.tone, "light");
  for (const input of [
    "light dark red",
    "muted vivid blue",
    "warm cool white",
    "red 101%",
    "red 0%",
    "red 20% 60%",
    "dark",
    "x".repeat(97),
  ])
    assert.equal(parse(input).ok, false, input);
  assert.doesNotThrow(() => parse("constructor red"));
});
test("routing enforces exclusive fixture ownership, persists edits, and avoids startup writes", (t) => {
  const { routing, storePath, colorLibrary } = setup(t);
  assert.equal(fs.existsSync(storePath), false);
  assert.equal(
    routing.save({
      ...routing.snapshot(),
      mode: "assignments",
      rules: [rule("a", "", ["left"]), rule("b", "desk", ["left"])],
    }).error,
    "fixture_has_multiple_twitch_owners",
  );
  assert.equal(
    routing.save({
      ...routing.snapshot(),
      mode: "assignments",
      rules: [rule("a", "", ["left"]), rule("b", "", ["right"])],
    }).error,
    "multiple_active_fixture_rules",
  );
  const state = routing.save({
    ...routing.snapshot(),
    mode: "assignments",
    rules: [
      rule("active-fixtures", "", ["left", "right"]),
      rule("c", "desk", ["desk"]),
      rule("empty", "stage", []),
    ],
  });
  assert.equal(state.ok, true);
  assert.deepEqual(routing.resolve("red").fixtureIds, ["left", "right"]);
  assert.deepEqual(routing.resolve("DESK: light red").fixtureIds, ["desk"]);
  assert.deepEqual(routing.resolveAll().fixtureIds, ["left", "right", "desk"]);
  assert.deepEqual(routing.resolveGroup("c").fixtureIds, ["desk"]);
  assert.equal(routing.resolve("DESK: light red").text, "light red");
  assert.equal(
    routing.save({ ...state, rules: [rule("a", "red", ["left"])] }).error,
    "prefix_conflicts_with_color_language",
  );
  assert.equal(routing.save({ ...state, revision: 0 }).error, "twitch_routing_conflict");
  assert.deepEqual(createRouting({ storePath, colorLibrary }).resolve("red").fixtureIds, [
    "left",
    "right",
  ]);
  assert.equal(routing.save({ ...state, mode: "off" }).ok, true);
  assert.equal(routing.resolve("red").error, "channel_point_lighting_disabled");
  assert.equal(routing.resolveAll().error, "channel_point_lighting_disabled");
});
test("parser switches take effect without retaining the preceding command modifiers", (t) => {
  const { parser, routing } = setup(t);
  routing.save({
    ...routing.snapshot(),
    parser: {
      allowFuzzy: false,
      allowDescriptors: false,
      defaultBrightness: 80,
    },
  });
  assert.equal(parser.parseTwitchColorDirective("bleu").ok, false);
  assert.equal(parser.parseTwitchColorDirective("light blue").error, "color_descriptors_disabled");
  assert.equal(parser.parseTwitchColorDirective("red 30%").brightnessPercent, 30);
  assert.equal(parser.parseTwitchColorDirective("red").brightnessPercent, 80);
});
test("StreamElements reward input normalizes color and routes active versus prefixed fixtures", async (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "twitch-widget-program-"));
  // A local bulb provides the pre-animation state that must be restorable.
  const bulb = require("node:dgram").createSocket("udp4");
  await new Promise((resolve) => bulb.bind(0, "127.0.0.1", resolve));
  t.after(() => bulb.close());
  bulb.on("message", (data, remote) => {
    const { method } = JSON.parse(data);
    bulb.send(
      JSON.stringify({ method, result: { state: true, dimming: 60, temp: 3200 } }),
      remote.port,
      remote.address,
    );
  });
  let intake;
  const settlements = [];
  const { app, services } = createServer({
    runtimeDir,
    dryRun: true,
    extend(context) {
      intake = context;
      return {
        registry: {
          async request(feature, contract, action, payload) {
            if (
              feature === "twitch-integration" &&
              contract === "twitch.redemptions.v1" &&
              action === "settle"
            )
              settlements.push(payload);
            return { ok: true, value: { ok: true, status: payload.status } };
          },
        },
      };
    },
    wizPort: bulb.address().port,
    widgetIntakeToken: "test-intake-token",
  });
  const core = services.lightingCore;
  for (const [i, id] of ["left", "right", "private"].entries())
    core.fixtureRegistry.upsertFixture({
      id,
      brand: "wiz",
      ip: id === "right" ? "127.0.0.1" : `192.0.2.${10 + i}`,
      twitchEnabled: id !== "private",
      engineEnabled: true,
    });
  core.twitchLightRouting.save({
    ...core.twitchLightRouting.snapshot(),
    mode: "assignments",
    rules: [rule("active-fixtures", "", ["left", "private"]), rule("desk-rule", "desk", ["right"])],
  });
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(async () => {
    await services.lifecycle.stopAll();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(runtimeDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = async (id, input) => {
    const response = await fetch(`${base}/widget/events`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer test-intake-token",
      },
      body: JSON.stringify({
        contract: "widget.events.v2",
        source: "streamelements",
        widgetConfig: { colorRewardId: "lights" },
        eventEnvelope: {
          detail: {
            listener: "redemption-latest",
            event: {
              redemption: { id, user_input: input, reward: { id: "lights" } },
            },
          },
        },
      }),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const active = await send("one", "light red 70%");
  const prefixed = await send("two", "desk LIGHT BLEU 65%");
  const last = await send("three", "red");
  assert.deepEqual(active.result.targets, ["left"]);
  assert.equal(active.result.skippedTargets, 1);
  assert.equal(active.result.hex, "#ff5959");
  assert.equal(active.result.brightnessPercent, 70);
  assert.deepEqual(active.result.modifiers, { tone: "light" });
  assert.deepEqual(active.result.wizDelivery.command, {
    method: "setPilot",
    params: { state: true, dimming: 70, r: 255, g: 89, b: 89 },
  });
  assert.deepEqual(prefixed.result.targets, ["right"]);
  assert.equal(prefixed.result.hex, "#5959ff");
  assert.equal(prefixed.result.brightnessPercent, 65);
  assert.equal(prefixed.result.colorMatch, "blue");
  assert.equal(Boolean(prefixed.result.fuzzy), true);
  assert.equal(last.result.hex, "#ff0000");
  assert.equal(last.result.brightnessPercent, 100);
  assert.deepEqual(last.result.modifiers, {});
  assert.equal((await send("two", "desk LIGHT BLEU 65%")).duplicate, true);
  const preview = await fetch(`${base}/twitch/lights/preview`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "light red" }),
  }).then((response) => response.json());
  const powerPreview = await fetch(base + "/twitch/lights/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "desk off" }),
  }).then((response) => response.json());
  assert.equal(powerPreview.power, false);
  assert.equal(powerPreview.sent, 0);
  assert.deepEqual(powerPreview.targets, ["right"]);
  assert.equal(preview.preview, true);
  assert.equal(preview.sent, 0);
  assert.equal(preview.ok, true);
  const direct = await fetch(`${base}/color`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ groupId: "desk-rule", text: "blue" }),
  }).then((response) => response.json());
  assert.deepEqual(direct.targets, ["right"]);
  assert.equal((await fetch(`${base}/light-groups`)).status, 404);
  for (const [id, input, power, targets] of [
    ["power-one", "off", false, ["left"]],
    ["power-two", "desk: ON", true, ["right"]],
    ["power-three", "all lights off", false, ["left", "right"]],
    ["power-four", "turn on", true, ["left"]],
    ["power-five", "!lights off", false, ["left"]],
  ]) {
    const reply = await send(id, input);
    assert.equal(reply.desiredStatus, "FULFILLED", id + " " + JSON.stringify(reply.result));
    assert.deepEqual(reply.result.targets, targets);
    assert.equal(reply.result.wizDelivery.command.params.state, power);
    assert.equal(reply.result.power, power);
  }
  assert.equal((await send("white", "off white")).result.directiveType, "color");
  assert.equal((await send("conflicting", "turn on off")).desiredStatus, "CANCELED");
  const raveStarts = [];
  let raveIds = [];
  core.twitchLightEffects.save({ revision: 0, enabled: true, fixtureIds: ["left", "right"] });
  core.twitchLightEffects.setMusicHandler({
    check: async () => {},
    start: async (request) => {
      raveStarts.push(request);
      raveIds = request.fixtureIds;
      return { ok: true, targets: raveIds, seconds: 30 };
    },
    ids: () => raveIds,
    stop: async () => {
      raveIds = [];
    },
  });
  const rave = await send("rave-one", "rave red, blue aggressive");
  assert.equal(rave.result.ok, true);
  assert.equal(rave.result.effect, "rave");
  assert.deepEqual(rave.result.targets, ["left", "right"]);
  assert.equal(raveStarts[0].feel, "aggressive");
  assert.deepEqual(raveStarts[0].palette, ["#ff0000", "#0000ff"]);
  assert.equal((await send("rave-one", "rave red, blue aggressive")).duplicate, true);
  assert.equal(raveStarts.length, 1);
  const stoppedRave = await send("rave-stop", "rave stop");
  assert.equal(stoppedRave.result.ok, true);
  assert.deepEqual(raveIds, []);
  const holiday = "animation:preset:holiday";
  assert.equal((await send("disabled", "holiday")).result.error, "dynamic_effect_type_disabled");
  const settings = core.twitchLightEffects.snapshot();
  assert.ok(
    core.twitchLightEffects.save({
      ...settings,
      fixtureIds: ["right"],
      enabledEffects: [...settings.enabledEffects, holiday],
      prefixes: { right: "desk" },
    }).ok,
  );
  for (const [id, text, targets] of [
    ["holiday", "holiday", ["right"]],
    ["prefix", "desk holiday", ["right"]],
    ["typo", "animate holidya", ["right"]],
  ]) {
    const reply = await send(id, text);
    assert.equal(reply.desiredStatus, "FULFILLED", id + " " + JSON.stringify(reply.result));
    assert.equal(reply.result.animationName.toLowerCase(), "holiday lights");
    assert.deepEqual(reply.result.targets, targets);
  }
  assert.equal(core.twitchLightEffects.resolveChat("holiday", true), "animate holiday lights");
  assert.equal((await send("holiday", "holiday")).duplicate, true);
  intake.twitchIntakeGate.setMode("native");
  const redeemNative =
    require("../src/capabilities/feature-platform/providers/twitch-redemption-router")({
      widgetController: intake.widgetController,
      chatCommands: { profileFor: () => ({ role: "viewer" }) },
      twitchProvider: () => ({
        resolveRequesterRole: async () => ({ ok: true, role: "viewer" }),
        status: () => ({ monitorConfig: {} }),
      }),
    });
  for (const input of ["off", "holiday", "desk off", "holiday lights"]) {
    const id = "eventsub-" + input;
    const event = await redeemNative(
      {
        id,
        broadcaster_user_id: "123",
        user_id: "456",
        user_name: "Viewer",
        user_input: input,
        reward: { id: "lights", title: "Change My Lights" },
      },
      { lights: { rewardId: "lights" } },
    );
    assert.equal(event.body.status, "FULFILLED", JSON.stringify(event.body));
    assert.equal(settlements.at(-1)?.redemptionId, id);
    assert.equal(settlements.at(-1)?.status, "FULFILLED");
  }
  intake.twitchIntakeGate.setMode("streamelements");
  const routing = core.twitchLightRouting.snapshot();
  core.twitchLightRouting.save({
    ...routing,
    mode: "off",
    parser: { ...routing.parser, allowFuzzy: false },
  });
  assert.equal((await send("disabled-power", "off")).desiredStatus, "CANCELED");
  assert.equal(core.twitchLightEffects.resolveChat("holiday", true), "");
  assert.equal(
    core.twitchLightEffects.resolveChat("holiday lights", true),
    "animate holiday lights",
  );
});
test("a taught color is immediately usable by the next redemption and cannot be overwritten", async (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "twitch-teach-color-"));
  const { app, services } = createServer({
    runtimeDir,
    dryRun: true,
    widgetIntakeToken: "teach-token",
  });
  const core = services.lightingCore;
  core.fixtureRegistry.upsertFixture({
    id: "desk",
    brand: "wiz",
    ip: "192.0.2.80",
    twitchEnabled: true,
    engineEnabled: true,
  });
  core.twitchLightRouting.save({
    ...core.twitchLightRouting.snapshot(),
    teaching: { preview: false, chatSuccess: false, chatFailure: false },
    rules: [rule("active-fixtures", "", ["desk"])],
  });
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(async () => {
    await services.lifecycle.stopAll();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(runtimeDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const redeem = async (id, rewardId, input) =>
    fetch(`${base}/widget/events`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer teach-token",
      },
      body: JSON.stringify({
        contract: "widget.events.v2",
        source: "streamelements",
        widgetConfig: { colorRewardId: "lights", teachRewardId: "teach" },
        eventEnvelope: rewardEvent(id, rewardId, input),
      }),
    }).then((response) => response.json());
  const taught = await redeem("teach-1", "teach", "ocean glow #12abef");
  assert.equal(taught.result.changed, true);
  const used = await redeem("color-1", "lights", "ocean glow");
  assert.equal(used.result.hex, "#12abef");
  const duplicate = await redeem("teach-2", "teach", "ocean glow #654321");
  assert.equal(duplicate.result.changed, false);
  assert.equal(duplicate.result.reason, "name_exists_custom");
  assert.equal(duplicate.desiredStatus, "CANCELED");
});
test("legacy lighting groups migrate once into canonical fixture rules", (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "fixture-group-migration-"));
  t.after(() => fs.rmSync(runtimeDir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(runtimeDir, "fixtures"), { recursive: true });
  fs.writeFileSync(
    path.join(runtimeDir, "fixtures", "light-groups.json"),
    JSON.stringify({
      version: 1,
      revision: 1,
      groups: [{ id: "old-desk", name: "Desk Pair", fixtureIds: ["left", "right"] }],
    }),
  );
  const first = createServer({ runtimeDir, dryRun: true });
  const migrated = first.services.lightingCore.twitchLightRouting.snapshot();
  assert.deepEqual(migrated.rules[0], {
    id: "old-desk",
    name: "Desk Pair",
    prefix: "group_desk_pair",
    enabled: true,
    fixtureIds: ["left", "right"],
  });
  assert.equal(migrated.mode, "assignments");
  assert.equal(fs.existsSync(path.join(runtimeDir, "fixtures", "light-groups.json")), false);
  assert.equal(
    fs.existsSync(path.join(runtimeDir, "fixtures", "light-groups.json.migrated")),
    true,
  );
  first.services.lightingCore.twitchLightRouting.save({
    ...migrated,
    rules: [],
  });
  const second = createServer({ runtimeDir, dryRun: true });
  assert.deepEqual(second.services.lightingCore.twitchLightRouting.snapshot().rules, []);
});

test("rejected and oversized legacy lighting groups stay available for correction", (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "fixture-group-retry-"));
  t.after(() => fs.rmSync(runtimeDir, { recursive: true, force: true }));
  const file = path.join(runtimeDir, "fixtures", "light-groups.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const group = { id: "one", name: "One", fixtureIds: ["shared"] };
  for (const groups of [
    [group, { ...group, id: "two" }],
    [group, { ...group, id: "two", fixtureIds: [] }],
    Array.from({ length: 33 }, (_, i) => ({ ...group, id: String(i), fixtureIds: [String(i)] })),
  ]) {
    const body = JSON.stringify({ version: 1, groups });
    fs.writeFileSync(file, body);
    const app = createServer({ runtimeDir, dryRun: true });
    assert.equal(fs.existsSync(file + ".migrated"), false);
    assert.equal(fs.readFileSync(file, "utf8"), body);
    assert.deepEqual(app.services.lightingCore.twitchLightRouting.snapshot().rules, []);
  }
  const routing = createServer({ runtimeDir, dryRun: true }).services.lightingCore
    .twitchLightRouting;
  assert.equal(routing.save({ ...routing.snapshot(), mode: "off" }).ok, true);
  fs.writeFileSync(file, JSON.stringify({ version: 1, groups: [group] }));
  const fixed = createServer({ runtimeDir, dryRun: true }).services.lightingCore.twitchLightRouting;
  assert.equal(fixed.snapshot().mode, "off");
  assert.equal(fixed.snapshot().rules[0].id, "one");
  assert.equal(fs.existsSync(file + ".migrated"), true);
});
