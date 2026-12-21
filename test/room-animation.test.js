const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const model = require("../public/core/room-animation-model");

test("public presets cover every portable effect and survive animation normalization", () => {
  for (const effect of model.patterns.catalog) {
    const preset = model.normalize(model.preset("fx-" + effect.id, ["strip"]));
    assert.equal(preset.layers[0].type, "fx-" + effect.id);
    assert.match(preset.layers[0].formula, /level\s*=/);
    assert.deepEqual(preset.targets, ["strip"]);
  }
});

test("the editable graphs preserve 5,232 samples of the previous portable renderers", () => {
  const frames = [];
  for (const type of Object.keys(model.types).filter(
    (type) => !["formula", "keyframes"].includes(type),
  )) {
    for (const segment of [null, 0.53]) {
      const directions = model.effect(type) ? model.patterns.directions : model.directions;
      for (const direction of Object.keys(directions)) {
        const fixture = model.point("probe", { x: 0.41, y: 0.8, z: 0.29 }, 1, 4, segment);
        const layer = { ...model.layer(type, 12), direction, blend: "replace", brightness: 100 };
        const sample = model.prepare({
          name: "Parity",
          layers: [layer],
          targets: ["probe"],
          loop: false,
          length: 12,
        });
        for (const at of [0, 0.07, 0.13, 0.7, 1.3, 1.99, 2.4, 3.8, 4.9, 6.17, 8.35, 11.9])
          frames.push(sample(at, fixture));
      }
    }
  }
  assert.equal(frames.length, 5232);
  assert.equal(
    createHash("sha256").update(JSON.stringify(frames)).digest("hex"),
    "1fed47dd2828335ec24bdf2a402f35bcbfbe034301c6b5cd7e932e17346ad974",
  );
});

test("every shipped graph round-trips through the project editor and preserves each output", () => {
  const { formulas, graphs } = model.patterns;
  for (const [name, graph] of Object.entries(graphs)) {
    const source = formulas.graphSource(graph);
    const restored = formulas.savedGraph(
      JSON.parse(JSON.stringify(graph.map((node) => ({ ...node, x: 14, y: 121 })))),
      source,
    ).graph;
    assert.ok(restored, name);
    assert.equal(formulas.graphSource(restored), source, name);
    const reconstructed = formulas.graphSource(formulas.graphFromSource(source));
    const at = [2.41, 0.1, 0.27, 0.5, 0.6, 0.3, 0.2, 1, 0.48, 132, 4, 0.83, Math.PI, 0.45];
    const sampled = formulas.evaluator(source)([...at]);
    assert.deepEqual(formulas.evaluator(reconstructed)([...at]), sampled, name);
    const observed = formulas.monitorGraph(restored)(at);
    for (const [output, expected] of Object.entries(sampled)) {
      const { id } = restored.find(({ op }) => op === "output:" + output);
      const raw = observed.get(id);
      assert.equal(output === "color" ? raw : Math.max(0, Math.min(1, raw)), expected, name);
    }
  }
});

test("node keyframes drive motion at clip time and preserve it across a split", () => {
  const { formulas } = model.patterns;
  const graph = [
    { id: 1, op: "output:color", args: [0] },
    {
      id: 2,
      op: "curve",
      args: [],
      frames: [
        { time: 0, brightness: 0 },
        { time: 1, brightness: 100 },
      ],
      interpolation: "ease",
    },
    { id: 3, op: "output:level", args: [{ from: 2 }] },
  ];
  assert.throws(
    () => formulas.graphSource([...graph.slice(0, 2), { ...graph[2], args: [{ from: 3 }] }]),
    /create a loop/,
  );
  const formula = formulas.graphSource(graph);
  const draft = model.preset("clip-stars", ["light"]);
  const layer = { ...draft.layers[0], formula, graph, brightness: 100, speed: 10 };
  const light = model.point("light", { x: 0.4, y: 0.6 }, 0, 1, null);
  const midpoint = layer.end / 2;
  const original = model.prepare(model.normalize({ ...draft, layers: [layer] }));
  const split = model.prepare(
    model.normalize({
      ...draft,
      layers: [
        { ...layer, end: midpoint, progressWindow: [0, 0.5] },
        { ...layer, start: midpoint, progressWindow: [0.5, 1] },
      ],
    }),
  );
  assert.equal(original(midpoint, light).brightness, 50);
  for (const at of [0.1, midpoint - 0.1, midpoint, midpoint + 0.1, layer.end - 0.1])
    assert.deepEqual(split(at, light), original(at, light));
});

test("a blank formula clip can recreate Stars and a saved edit changes the output", () => {
  const stars = model.preset("clip-stars", ["light"]);
  const source = model.normalize(stars).layers[0];
  const formula = { ...model.layer("formula", stars.length), formula: source.formula };
  const recreated = model.normalize({ ...stars, layers: [formula] });
  const light = model.point("light", { x: 0.4, y: 0.6 }, 0, 1, null);
  for (const at of [0, 0.17, 0.25, 0.9, 1.6, 2.3, 5.1])
    assert.deepEqual(model.prepare(recreated)(at, light), model.prepare(stars)(at, light));
  const edited = model.normalize({
    ...stars,
    layers: [{ ...formula, formula: "color = 0\nlevel = 1" }],
  });
  assert.equal(model.prepare(edited)(0.17, light).brightness, 70);
  assert.throws(
    () =>
      model.normalize({
        ...stars,
        layers: [{ ...formula, formula: "color = window.alert(1)\nlevel = 1" }],
      }),
    { code: "invalid_room_animation" },
  );
});

test("fixture clips gate the shared effect clock to selected fixtures", () => {
  const draft = model.preset("fx-strip-rainbow", ["left", "right", "absent"]);
  const timeline = model.normalize({
    ...draft,
    fixtureClips: [
      { name: "Left window", track: 1, start: 3, end: 8, targets: ["left"], link: "group-one" },
      { name: "Right window", track: 2, start: 6, end: 9, targets: ["right"], link: "group-one" },
    ],
  });
  assert.deepEqual(model.targetPlan(timeline).targets, ["left", "right"]);
  const left = model.point("left", { x: 0.3, y: 0.45 }, 0, 3, 0.25);
  const right = model.point("right", { x: 0.6, y: 0.45 }, 1, 3, 0.25);
  const sample = model.prepare(timeline);
  assert.equal(sample(2.99, left).brightness, 0);
  assert.deepEqual(sample(5, left), model.prepare(draft)(5, left));
  assert.equal(sample(5, right).brightness, 0);
  assert.ok(sample(7, right).brightness > 0);
  assert.equal(sample(8, left).brightness, 0);
  assert.equal(timeline.fixtureClips[1].link, "group-one");
});
const createRoomAnimations = require("../src/domains/fixtures/room-animation.service");
const createOwnership = require("../src/domains/fixtures/fixture-output-ownership.service");
const { pack } = require("../public/core/wiz-segment-runs");
const { makeTarget } = require("../src/domains/fixtures/room-animation-output");
const createWledLanAdapter = require("../src/adapters/brands/wled-lan.adapter");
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
  let fuzzy = false;
  let denyWallFrame = false;
  const registry = {
    listConfigured: () => fixtures,
    listTwitchBy: () => fixtures.filter(({ twitchEnabled }) => twitchEnabled),
  };
  const lab = { settings: () => ({ brightnessLimit: 80 }), isExcluded: () => false };
  const broker = createOwnership({
    isEligible: () => true,
    playbackPriority: () => "latest",
    readState: async (id) => ({
      ok: true,
      state:
        id === "local-only"
          ? { on: true, bri: 80, ct: 350 }
          : { on: true, dimming: 40, temp: 3000 },
    }),
    writeState: async (id, value) => {
      if (id === "wall" && denyWallFrame) {
        denyWallFrame = false;
        return { sent: 0, failed: 1 };
      }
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
    viewerAnimations: createViewerAnimations({
      ledEffects: led,
      createPlayback: room.viewerPlayback,
      allowFuzzy: () => fuzzy,
    }),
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
  const wall = await commands.applyColorText("wall animate two-color fade");
  assert.equal(wall.ok, true);
  assert.deepEqual(new Set(viewer.snapshot().activeFixtureIds), new Set(["desk", "wall"]));
  denyWallFrame = true;
  const failedStart = await commands.applyColorText("wall animate two-color fade");
  assert.equal(failedStart.error, "room_animation_fixture_unavailable");
  assert.deepEqual(new Set(viewer.snapshot().activeFixtureIds), new Set(["desk", "wall"]));
  const { defaults, assignment } = model.sequence;
  const animation = {
    ...model.preset("blank", ["wall"]),
    name: "Segment test",
    mode: "steps",
    steps: [{ ...defaults(), lights: [assignment("wall", 2, "#ff0000", 70)] }],
  };
  const saved = room.save({ revision: 0, animation });
  room.save({
    revision: saved.revision,
    id: saved.id,
    animation: { ...animation, name: "Renamed look" },
  });
  settings = viewer.save({
    ...settings,
    enabledEffects: [...settings.enabledEffects, "animation:" + saved.id],
  });
  assert.ok(settings.ok);
  assert.equal(viewer.resolveChat("wall renamed look", true), "wall animate segment test");
  assert.deepEqual(viewer.resolve("wall animate segment test").fixtureIds, ["wall"]);
  assert.equal((await commands.applyColorText("wall segmant test")).error, "unknown color");
  fuzzy = true;
  const rejected = await commands.applyColorText("wall segmant test");
  assert.equal(rejected.error, "room_animation_segment_unavailable");
  assert.deepEqual(new Set(viewer.snapshot().activeFixtureIds), new Set(["desk", "wall"]));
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
      const target = makeTarget(fixture, null, localIndex, 3, null, null, {});
      const frames = Array.from({ length: 10 }, (_, index) =>
        program.frame(target, index / 2, 60, {}),
      );
      assert.ok(frames.every(({ on, __wizSegments }) => on && !__wizSegments));
      const distinct = new Set(frames.map((state) => JSON.stringify(state))).size;
      assert.equal(distinct > 1, effect.id !== "strip-gradient", effect.name);
    }
    const strip = makeTarget(fixtures[1], null, 1, 3, { segments: 18 }, null, {});
    const frame = program.frame(strip, 0.6, 60, {});
    assert.equal(
      frame.__wizSegments.zones.reduce((sum, { width }) => sum + width, 0),
      18,
    );
  }
});

test("a pixel controller uses its reported port and groups every LED, including the final partial group", async () => {
  const calls = [],
    packets = [];
  const fixture = { id: "pixel-strip", brand: "wled", ip: "127.0.0.1" };
  const adapter = createWledLanAdapter({
    fetchJson: async (url, options) => {
      if (options.body) calls.push(JSON.parse(options.body));
      const data = options.body
        ? { success: true }
        : url.endsWith("/info")
          ? { ver: "0.15.0", leds: { count: 7 }, udpport: 21325 }
          : { on: true, bri: 180, mainseg: 0, seg: [{ id: 0, col: [[45, 70, 90, 12]], fx: 5 }] };
      return { ok: true, json: async () => data };
    },
    createSocket: () => ({
      send: (bytes, port, address, callback) => {
        packets.push({ bytes, port, address });
        callback();
      },
      close() {},
    }),
  });
  const capability = await adapter.probeAddressable(fixture);
  assert.equal(capability.kind, "pixel");
  assert.equal(capability.units, 7);
  const { state: baseline } = await adapter.readState(fixture);
  const target = makeTarget(
    fixture,
    { x: 0.5, y: 0.5, z: 0.5, unitsPerColor: 3 },
    0,
    1,
    capability,
    null,
    { baseline },
  );
  assert.deepEqual(
    target.groupedZones.map(({ width }) => width),
    [3, 3, 1],
  );
  const layer = model.effectLayer("strip-rainbow", 12);
  const animation = { mode: "layers", layers: [layer], length: 12, loop: true };
  const { frameState } = require("../src/domains/fixtures/room-animation-output");
  const output = frameState({ animation, render: model.prepare(animation) }, target, 1, 100);
  assert.equal(output.__addressable.length, 3);
  assert.deepEqual(
    output.__addressable.map(({ width }) => width),
    [3, 3, 1],
  );
  const normalize = require("../src/domains/fixtures/fixture-output-state");
  await adapter.sendState([fixture], normalize(output));
  assert.equal(packets[0].port, 21325);
  assert.equal(packets[0].address, fixture.ip);
  const packet = packets[0].bytes;
  assert.deepEqual([...packet.subarray(0, 2)], [2, 2]);
  assert.equal(packet.length, 23);
  assert.deepEqual(packet.subarray(2, 5), packet.subarray(8, 11));
  assert.notDeepEqual(packet.subarray(2, 5), packet.subarray(11, 14));
  await adapter.restoreState([fixture], baseline);
  assert.deepEqual(calls, [{ live: false }]);
  const steps = frameState(
    { animation: { mode: "steps" }, render: model.prepare(animation) },
    target,
    1,
    100,
  );
  assert.equal(steps.__addressable.length, 7);
  adapter.shutdown();
});

test("each built-in effect can be recreated as an editable layer at an exact percentage speed", () => {
  for (const effect of model.patterns.catalog) {
    const layer = model.effectLayer(effect.id, 12, { speed: 137, brightness: 76 });
    const animation = model.normalize({
      name: effect.name,
      targets: ["light"],
      length: 12,
      loop: false,
      layers: [layer],
    });
    const point = model.point("light", null, 0, 1, 0.4);
    const frame = model.patterns.sample(
      effect,
      2 * 1.37,
      point,
      layer.colors.map(model.patterns.rgb),
      layer.direction,
    );
    assert.deepEqual(
      model.render(animation, 2, point),
      {
        rgb: frame.rgb,
        brightness: Math.round(frame.level * 76),
      },
      effect.name,
    );
  }
  assert.equal(model.effectLayer("strip-liquid", 12, { speed: "fast" }).speed, 180);
  assert.equal(model.effectLayer("fade", 12, { speed: "slow" }).speed, 53);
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
  assert.deepEqual(render(2.25, segment(20)).rgb, [255, 0, 255]);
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
test("one timeline renders a timed effect over color steps and honors the selected fixture list", () => {
  const first = {
    ...model.sequence.defaults(),
    lights: [
      model.sequence.assignment("desk", 0, "#2877ff", 65),
      model.sequence.assignment("strip", 2, "#00ff00", 75),
      model.sequence.assignment("excluded", 0, "#ff00ff"),
    ],
  };
  const next = { ...first, lights: [model.sequence.assignment("desk", 0, "#ffc16b", 65)] };
  const effect = {
    ...model.layer("wash", 4),
    start: 1,
    end: 3,
    colors: ["#ff0000"],
    targets: ["strip"],
    brightness: 90,
  };
  const animation = model.normalize({
    name: "One timeline",
    mode: "timeline",
    length: 4,
    loop: false,
    steps: [first, next],
    layers: [effect],
    targets: ["desk", "strip"],
  });
  const plan = model.targetPlan(animation);
  assert.deepEqual(plan.targets, ["desk", "strip"]);
  assert.equal(plan.requiredIndex("strip"), 2);
  const render = model.prepare(animation);
  const strip = model.point("strip", null, 0, 2, 0.5, 1);
  const desk = model.point("desk", null, 1, 2);
  assert.deepEqual(render(0.5, strip).rgb, [0, 255, 0]);
  assert.deepEqual(render(1.5, strip).rgb, [255, 0, 0]);
  assert.deepEqual(render(3.5, strip).rgb, [0, 255, 0]);
  assert.deepEqual(render(1.5, desk).rgb, [40, 119, 255]);
  assert.deepEqual(render(3.5, desk).rgb, [255, 193, 107]);
});

test("viewer shortcuts require one clear leading name and preserve exact color priority", () => {
  const {
    shortCommand,
    createEffectResolution,
  } = require("../src/domains/twitch/effect-name-matching");
  const entries = [
    { name: "Holiday Lights", command: "animate holiday lights" },
    { name: "Winter glow", command: "animate winter glow" },
  ];
  assert.equal(shortCommand("holiday", entries), "animate holiday lights");
  assert.equal(shortCommand("holidya", entries), "animate holiday lights");
  assert.equal(shortCommand("lights", entries), "");
  assert.equal(shortCommand("hol", entries), "");
  const other = { name: "Holiday parade", command: "animate holiday parade" };
  assert.equal(shortCommand("holiday", [...entries, other]), "");
  const service = createEffectResolution({
    directiveService: { parseTwitchColorDirective: (text) => ({ ok: text === "holiday" }) },
    viewerAnimations: { catalog: () => entries, parseAlias: () => ({ matched: false }) },
    getConfig: () => ({ fixtureIds: ["desk"] }),
    allowFuzzy: () => true,
  });
  assert.equal(service.resolveAnimationAlias("holiday").matched, false);
  assert.equal(service.resolveAnimationAlias("winter").text, "animate winter glow");
  assert.equal(service.resolveAnimationAlias("liquid").text, "strip liquid");
  assert.equal(service.resolveAnimationAlias("strip").matched, false);
});

test("preview resolves forward references once and keeps each frame independent", () => {
  const { monitorGraph } = model.patterns.formulas;
  const graph = [
    { id: 1, op: "output:color", args: [{ from: 2 }] },
    { id: 2, op: "choose", args: [{ from: 3 }, { from: 3 }, 5] },
    { id: 3, op: "input:t", args: [] },
  ];
  const read = monitorGraph(graph);
  const first = read([2]);
  assert.equal(read([0]).get(1), 5);
  assert.equal(first.get(1), 2);
  assert.throws(() => monitorGraph([{ id: 1, op: "negate", args: [{ from: 1 }] }]), /connection/);
});
