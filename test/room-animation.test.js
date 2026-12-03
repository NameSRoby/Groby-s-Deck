const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const model = require("../public/core/room-animation-model");
const createRoomAnimations = require("../src/domains/fixtures/room-animation.service");
const createOwnership = require("../src/domains/fixtures/fixture-output-ownership.service");
const { pack } = require("../public/core/wiz-segment-runs");
const createLedEffects = require("../src/domains/fixtures/led-effects.service");
const createTwitchEffects = require("../src/domains/twitch/twitch-light-effects.service");
const createViewerAnimations = require("../src/domains/twitch/viewer-room-animations");
const createColorCommands = require("../src/domains/twitch/color-command.service");
const createChatRouter = require("../src/capabilities/feature-platform/providers/twitch-chat-command-router");

test("packaged viewer animations use the current route and preserve independent lighting", async (t) => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "groby-viewer-animations-"));
  const fixtures = [
    { id: "desk", brand: "wiz", twitchEnabled: true },
    { id: "wall", brand: "govee", twitchEnabled: true },
    { id: "outside-route", brand: "wiz", twitchEnabled: true },
    { id: "local-only", brand: "hue", twitchEnabled: false },
  ];
  const writes = [];
  const registry = {
    listConfigured: () => fixtures,
    listTwitchBy: () => fixtures.filter(({ twitchEnabled }) => twitchEnabled),
  };
  const lab = { settings: () => ({ brightnessLimit: 80 }), isExcluded: () => false };
  const broker = createOwnership({
    isEligible: () => true,
    readState: async (id) => ({
      ok: true,
      state:
        id === "local-only"
          ? { on: true, bri: 80, ct: 350 }
          : { on: true, dimming: 40, temp: 3000 },
    }),
    writeState: async (id, value) => {
      writes.push({ id, value });
      return { sent: 1, failed: 0 };
    },
    restoreState: async (id) => {
      writes.push({ id, restored: true });
      return { sent: 1, failed: 0 };
    },
  });
  const room = createRoomAnimations({
    registry,
    ownership: broker,
    lab,
    layout: { snapshot: () => ({ placements: {} }) },
    storePath: path.join(temporary, "animations.json"),
  });
  const led = createLedEffects({
    registry,
    roomAnimations: room,
    lab,
    storePath: path.join(temporary, "led.json"),
  });
  const viewer = createTwitchEffects({
    storePath: path.join(temporary, "viewer.json"),
    fixtureRegistry: registry,
    directiveService: { parseTwitchColorDirective: () => ({ ok: false }) },
    outputOwnership: broker,
    lightingLab: lab,
    viewerAnimations: createViewerAnimations({ ledEffects: led, playback: room.viewerPlayback() }),
  });
  const commands = createColorCommands({
    fixtureRegistry: registry,
    twitchLightEffects: viewer,
    directiveService: { parseTwitchColorDirective: () => ({ ok: false, error: "unknown color" }) },
    twitchColorConfig: {
      getSnapshot: () => ({}),
      parseColorTarget: (value) => value || "both",
      splitPrefixedColorText: (text) => ({ text }),
    },
  });
  t.after(async () => {
    await viewer.shutdown();
    await room.shutdown();
    await broker.shutdown();
    fs.rmSync(temporary, { recursive: true, force: true });
  });
  let settings = viewer.save({
    revision: 0,
    enabled: true,
    fixtureIds: ["desk", "wall", "local-only"],
    prefixes: { desk: "desk", wall: "wall" },
  });
  assert.equal(
    (await commands.applyColorText("two-color fade")).error,
    "dynamic_effect_type_disabled",
  );
  settings = viewer.save({ ...settings, enabledEffects: ["animation:preset:two-color"] });
  assert.ok(settings.ok);
  assert.deepEqual(viewer.resolve("wall animate two-color fade").fixtureIds, ["wall"]);
  const aliasPreview = await commands.applyColorText("wall TWO-COLOR FADE", { preview: true });
  assert.deepEqual(aliasPreview.targets, ["wall"]);
  assert.equal(aliasPreview.sent, 0);
  assert.equal(writes.length, 0);
  assert.equal(viewer.resolveChat("cycle", true), "cycle red, green, blue");
  assert.equal(viewer.resolveChat("wall liquid-flow", true), "wall strip liquid");
  assert.equal(viewer.resolveChat("wall two-color fade", true), "wall animate two color fade");
  assert.equal(viewer.resolveChat("rave save custom", true), "");
  const lightingInput = { enabled: true, handler: "lights", trigger: { rewardId: "reward-id" } };
  const builtin = require("../src/domains/twitch/builtin-controls")({
    available: () => true,
    isClosed: () => false,
    isPaused: () => false,
    getConnection: () => ({ connected: true, userId: "channel" }),
    getRows: () => [lightingInput],
  });
  let chatTime = 0;
  const chat = createChatRouter({
    builtinPolicy: builtin.policy,
    now: () => (chatTime += 1500),
    resolveLightEffect: viewer.resolveChat,
    builtinCommand: ({ input }) => commands.applyColorText(input),
  });
  const message = (text, id) => ({ message_id: id, chatter_user_id: "viewer", message: { text } });
  assert.equal(
    (await chat.handle(message("!two-color fade", "reward-bound"))).code,
    "channel_points_only",
  );
  assert.equal(writes.length, 0);
  lightingInput.trigger.rewardId = "";
  lightingInput.enabled = false;
  assert.equal(
    (await chat.handle(message("!two-color fade", "chat-disabled"))).code,
    "builtin_unavailable",
  );
  lightingInput.enabled = true;
  assert.equal(
    (await chat.handle(message("!lights wall animate starry sky", "disabled"))).code,
    "dynamic_effect_type_disabled",
  );
  const manual = await led.playAnimation({ id: "preset:two-color", fixtureIds: ["local-only"] });
  const start = await chat.handle(message("!two-color fade", "enabled"), {
    commandPermissions: { lights: { viewer: true } },
  });
  assert.equal(start.accepted, true);
  assert.deepEqual(viewer.snapshot().activeFixtureIds, ["desk", "wall"]);
  const stopped = await viewer.handle("stop", viewer.resolve("wall stop"));
  assert.deepEqual(stopped.targets, ["wall"]);
  assert.deepEqual(viewer.snapshot().activeFixtureIds, ["desk"]);
  assert.equal(led.status().playbackId, manual.playbackId);
  assert.ok(writes.some(({ id, restored }) => id === "wall" && restored));
  assert.ok(
    writes.every(
      ({ id, restored }) => id !== "outside-route" && !(id === "local-only" && restored),
    ),
  );
  assert.equal(
    (
      await viewer.testEffect({
        effectId: "animation:preset:two-color",
        fixtureIds: ["outside-route", "local-only"],
      })
    ).ok,
    false,
  );
});

test("spatial strip effects render on Hue, WiZ and Govee lights in a mixed selection", async (t) => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "groby-led-effects-"));
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const fixtures = ["hue", "wiz", "govee"].map((brand) => ({ id: brand, name: brand, brand }));
  let program;
  const service = createLedEffects({
    storePath: path.join(temporary, "effects.json"),
    registry: { listConfigured: () => fixtures },
    lab: { isExcluded: () => false },
    roomAnimations: {
      snapshot: () => ({ animations: [] }),
      status: () => ({ active: false }),
      stop: async () => {},
      start: ({ animation }, effect) => {
        assert.deepEqual(
          animation.targets,
          fixtures.map(({ id }) => id),
        );
        program = effect;
      },
    },
  });
  for (const effect of service.snapshot().effects.filter(({ strip }) => strip)) {
    await service.play({ id: effect.id, fixtureIds: fixtures.map(({ id }) => id) });
    for (const [localIndex, fixture] of fixtures.entries()) {
      const target = { fixture, localIndex, localCount: 3, segments: 1, transportSegments: 1 };
      const frames = Array.from({ length: 10 }, (_, index) =>
        program.frame(target, index / 2, 60, {}),
      );
      assert.ok(frames.every(({ on, __wizSegments }) => on && !__wizSegments));
      assert.ok(new Set(frames.map((state) => JSON.stringify(state))).size > 1, effect.name);
    }
    const strip = {
      fixture: fixtures[1],
      localIndex: 1,
      localCount: 3,
      segments: 18,
      transportSegments: 18,
    };
    const frame = program.frame(strip, 0.6, 60, {});
    assert.equal(
      frame.__wizSegments.zones.reduce((sum, { width }) => sum + width, 0),
      18,
    );
  }
});

test("numbered steps address all physical segments and pack runs within the WiZ frame limit", () => {
  const { defaults, assignment } = model.sequence;
  const animation = model.normalize({
    ...model.preset("blank", ["strip"]),
    mode: "steps",
    steps: [
      { ...defaults(), lights: [assignment("strip", 0, "#0000ff", 70)] },
      {
        ...defaults(),
        transition: "fade",
        fadeSeconds: 0.5,
        lights: [assignment("strip", 20, "#ff0000", 70)],
      },
    ],
  });
  const render = model.prepare(animation);
  const segment = (index) => model.point("strip", null, 0, 1, (index - 0.5) / 20, index - 1);
  assert.deepEqual(render(2.25, segment(20)).rgb, [128, 0, 128]);
  assert.deepEqual(render(2.51, segment(20)).rgb, [255, 0, 0]);
  assert.deepEqual(render(2.51, segment(19)).rgb, [0, 0, 255]);
  for (let hit = 0; hit < 20; hit++) {
    const zones = pack(
      Array.from({ length: 20 }, (_, i) => ({
        r: i === hit ? 255 : 0,
        g: 0,
        b: i === hit ? 0 : 255,
        dimming: 75,
        width: 1,
      })),
    );
    assert.ok(zones.length <= 3);
    const pixels = zones.flatMap((run) => Array(run.width).fill(run.r));
    assert.deepEqual(
      pixels,
      Array.from({ length: 20 }, (_, i) => (i === hit ? 255 : 0)),
    );
  }
  const many = pack(
    Array.from({ length: 20 }, (_, i) => ({
      r: i * 7,
      g: (19 - i) * 11,
      b: 0,
      dimming: 55,
      width: 1,
    })),
  );
  assert.equal(many.length, 12);
  assert.equal(
    many.reduce((sum, { width }) => sum + width, 0),
    20,
  );
});

test("the built-in animation presets join their loop without a color or brightness cut", () => {
  for (const preset of ["sky", "holiday", "celebration", "winter", "fireworks"]) {
    const scene = model.normalize(model.preset(preset, ["light"]));
    const render = model.prepare(scene);
    for (const segment of [null, 0.1, 0.4, 0.9]) {
      const location = model.point("light", null, 0, 1, segment);
      const end = render(scene.length - 0.0001, location);
      const next = render(scene.length + 0.0001, location);
      assert.ok(Math.abs(end.brightness - next.brightness) <= 1, preset);
      assert.ok(
        end.rgb.every((channel, i) => Math.abs(channel - next.rgb[i]) <= 1),
        preset,
      );
    }
  }
});

test("room layers render per segment and preserve legacy temperature animations as color washes", () => {
  const legacy = model.preset("blank", ["strip"]);
  legacy.layers[0] = {
    ...legacy.layers[0],
    type: "temperature",
    colors: ["#246bff", "#ef312c"],
    segmentStart: 50,
  };
  const scene = model.normalize(legacy);
  const point = model.point("strip", { x: 0.6, y: 0.5, z: 0.55 }, 0, 1, 0.3);
  assert.equal(scene.layers[0].type, "wash");
  assert.deepEqual(scene.layers[0].colors, ["#246bff", "#ef312c"]);
  assert.equal(model.render(scene, 2, point).brightness, 0);
  assert.ok(model.render(scene, 2, { ...point, segment: 0.7 }).brightness);
  const keyframes = model.preset("blank", ["strip"]);
  keyframes.layers[0].start = 2;
  keyframes.layers[0].end = 6;
  assert.equal(model.render(model.normalize(keyframes), 1, point).brightness, 0);
  assert.equal(model.render(model.normalize(keyframes), 4, point).brightness, 50);
  keyframes.layers[0].interpolation = "step";
  assert.equal(model.render(model.normalize(keyframes), 4, point).brightness, 30);
  assert.equal(model.stripZones(20).length, 20);
  assert.equal(
    model.stripZones(20).reduce((sum, zone) => sum + zone.width, 0),
    20,
  );
});

test("room playback writes segment frames behind viewer effects and restores the original strip state", async (t) => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "groby-room-test-"));
  const fixture = { id: "strip", name: "LED STRIP", brand: "wiz" };
  const baseline = { on: false, temp: 3000, dimming: 24 };
  const writes = [];
  const broker = createOwnership({
    isEligible: (id) => id === fixture.id,
    readState: async () => ({ ok: true, state: baseline }),
    writeState: async (_id, state) => {
      writes.push(state);
      return { sent: 1, failed: 0 };
    },
    restoreState: async (_id, state) => {
      writes.push(state);
      return { sent: 1, failed: 0 };
    },
  });
  const dependencies = {
    storePath: path.join(temporary, "animations.json"),
    registry: { listConfigured: () => [fixture] },
    ownership: broker,
    wiz: { probeSegments: async () => ({ segments: 20 }) },
    layout: { snapshot: () => ({ placements: {} }) },
    lab: { settings: () => ({ brightnessLimit: 60 }), isExcluded: () => false },
  };
  const service = createRoomAnimations(dependencies);
  service.setStripGeometry(() => ({ segments: 17 }));
  t.after(async () => {
    await service.shutdown();
    await broker.shutdown();
    if (path.basename(temporary).startsWith("groby-room-test-"))
      fs.rmSync(temporary, { recursive: true, force: true });
  });
  const animation = model.preset("holiday", [fixture.id]);
  const saved = service.save({ revision: 0, animation });
  assert.equal(createRoomAnimations(dependencies).snapshot().animations[0].id, saved.id);
  const status = await service.start({ animation });
  assert.deepEqual(status.fixtures, [{ id: "strip", segments: 17 }]);
  const deadline = Date.now() + 2000;
  while (writes.length === 0 && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(writes[0].dimming, 60);
  assert.equal(
    writes[0].__wizSegments.zones.reduce((sum, zone) => sum + zone.width, 0),
    17,
  );
  const overlay = await broker.acquire({ fixtureId: fixture.id, owner: "viewer", kind: "effect" });
  const effect = { on: true, dimming: 50, r: 0, g: 255, b: 0 };
  await broker.write(overlay.token, effect);
  await new Promise((resolve) => setTimeout(resolve, 230));
  assert.deepEqual(writes.at(-1), effect);
  await broker.release(overlay.token, { restore: false });
  assert.ok(writes.at(-1).__wizSegments);
  await service.stop();
  assert.deepEqual(writes.at(-1), baseline);
  const active = await broker.acquire({ fixtureId: fixture.id, owner: "viewer", kind: "effect" });
  await broker.write(active.token, effect);
  await assert.rejects(
    service.showStripEnd({ id: fixture.id, stripSegments: 17, stripSceneId: 258 }),
    {
      code: "room_animation_strip_busy",
    },
  );
  assert.deepEqual(writes.at(-1), effect);
  await broker.release(active.token);
});
