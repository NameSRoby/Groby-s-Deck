const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const createWiz = require("../src/adapters/brands/wiz-bridge.adapter");
const createOutput = require("../src/domains/fixtures/fixture-output-runtime");
const createAmbient = require("../src/domains/music-to-light/wiz-strip-ambient");
const { isStrip, stripState } = require("../integrations/music-to-light/wiz-strip.cjs");
const { createResponse } = require("../integrations/music-to-light/wiz-response.cjs");
const createPreview = require("../src/domains/music-to-light/wiz-strip-preview");

const config = {
  palette: ["#ff0000", "#00ffff"],
  minimumBrightness: 10,
  maximumBrightness: 60,
  intensity: 1,
  behaviors: {},
};
const frame = { rgb: { r: 255, g: 0, b: 0 }, brightness: 30 };

test("WiZ holds a delivered peak and trough, preserves limits, and uses the next fresh beat", () => {
  const response = createResponse();
  const beat = { ...frame, wizBeat: { at: 100, strength: 0.8 } };
  const render = (frame, at, mode = "punch") =>
    response.render("strip", frame, config, { at, mode });
  const peak = render(beat, 120);
  assert.ok(peak.brightness > 55 && peak.brightness <= 60);
  response.delivered("strip", peak, 125);
  const nextBeat = { ...beat, wizBeat: { at: 280, strength: 0.9 }, rgb: { r: 0, g: 190, b: 45 } };
  const held = render(beat, 244);
  assert.equal(held.brightness, peak.brightness);
  assert.deepEqual(held.rgb, peak.rgb);
  response.delivered("strip", held, 244);
  const trough = render(beat, 250);
  assert.equal(trough.brightness, 14.5);
  response.delivered("strip", trough, 250);
  assert.equal(render(nextBeat, 354).brightness, 14.5);
  const next = render(nextBeat, 375);
  assert.ok(next.brightness > 55);
  assert.deepEqual(next.rgb, { r: 0, g: 255, b: 60 });
  response.delivered("strip", next, 375);
  assert.equal(render(nextBeat, 494).wizAccent.beatAt, 280);
  const quiet = { ...beat, quiet: true };
  assert.equal(render(quiet, 520), quiet);
  response.delivered("strip", quiet, 520);
  assert.ok(render(nextBeat, 540).brightness < 30);
  assert.equal(render(beat, 120, "balanced"), beat);
  const steady = { ...config, behaviors: { steadyBrightness: true } };
  assert.equal(response.render("strip", beat, steady, { at: 120 }).brightness, beat.brightness);
  const measuredRise = { ...frame, wizRise: { at: 500, strength: 0.62 } };
  assert.ok(render(measuredRise, 540, "impact").brightness > 55);
  assert.ok(render(measuredRise, 540).brightness < 30);
  assert.ok(render({ ...frame, wizRise: { at: 500, strength: 0.8 } }, 540).brightness > 55);
  const sharedHit = {
    ...beat,
    wizBeat: { at: 290, strength: 0.15 },
    wizRise: { at: 285, strength: 0.95 },
  };
  assert.equal(render(sharedHit, 350).wizAccent, undefined);
  const noAttacks = { ...config, behaviors: { attacksEnabled: false } };
  assert.equal(response.render("strip", beat, noAttacks, { at: 120 }).brightness, beat.brightness);
});

test("the strip preview uses the same color zones, spectrum and direction as the renderer", () => {
  const options = { shimmer: true, spectrum: true, segments: 18 };
  const normal = createPreview(config, options);
  assert.equal(normal.frames.length, 60);
  assert.ok(normal.frames.every((zones) => zones.reduce((sum, zone) => sum + zone[4], 0) === 18));
  assert.notDeepEqual(normal.frames[0], normal.frames[1]);
  const reversed = createPreview(config, { ...options, reverse: true });
  assert.notDeepEqual(reversed.frames[0], normal.frames[0]);
  const slower = createPreview(config, { ...options, speed: 50 });
  assert.notDeepEqual(slower.frames[6], normal.frames[6]);
  const light = createPreview(config, { ...options, depth: 0 });
  assert.ok(light.frames[0].every(([r, g, b, dimming]) => r === 255 && !g && !b && dimming === 35));
});

test("WiZ strip zones move over time and stay within the configured brightness range", () => {
  const input = {
    frame,
    config,
    capabilities: { segments: 20 },
    options: { liquid: true, segments: 17 },
    elapsed: 0,
    at: 0,
  };
  const start = stripState(input);
  const zones = start.__wizSegments.zones;
  assert.equal(zones.length, 12);
  assert.equal(
    zones.reduce((sum, zone) => sum + zone.width, 0),
    17,
  );
  assert.ok(zones.every((zone) => (zone.dimming * start.dimming) / 100 <= 60));
  assert.notDeepEqual(stripState({ ...input, elapsed: 400 }).__wizSegments.zones, zones);
  assert.equal(stripState({ ...input, options: { liquid: false } }), null);
  assert.equal(stripState({ ...input, capabilities: { segments: 1 } }).__wizSegments, undefined);
  assert.equal(stripState({ ...input, baseline: { sceneId: 258 } }).__wizSegments, undefined);
  const marker = stripState({
    ...input,
    options: { segments: 17 },
    ambient: true,
    calibrate: true,
  });
  assert.deepEqual(
    marker.__wizSegments.zones.map(({ r, width }) => ({ r, width })),
    [
      { r: 0, width: 16 },
      { r: 255, width: 1 },
    ],
  );
  assert.equal(stripState({ ...input, calibrate: true, capabilities: { segments: 1 } }), null);
  const beat = {
    ...input,
    options: { ripple: true, comets: true },
    frame: { ...frame, wizBeat: { at: 0, strength: 0.9, direction: 1 } },
  };
  assert.notDeepEqual(stripState({ ...beat, at: 370 }), stripState({ ...beat, at: 700 }));
  assert.equal(stripState({ ...beat, ambient: true }), null);
});

test("Standalone strip animation checks capability, sends only to the strip and restores its state", async (t) => {
  const strip = { id: "strip", name: "LED STRIP", brand: "wiz", ip: "192.0.2.10" };
  const bulb = { id: "bulb", name: "Desk", brand: "wiz", ip: "192.0.2.11" };
  const requests = [];
  assert.equal(isStrip(strip), true);
  assert.equal(isStrip(bulb), false);
  assert.equal(isStrip({ ...strip, brand: "hue" }), false);
  class Socket extends EventEmitter {
    bind(_port, ready) {
      ready();
    }
    setBroadcast() {}
    close() {}
    send(payload, _port, host) {
      const request = JSON.parse(String(payload));
      requests.push({ ...request, host });
      const { method } = request;
      if (method === "setPilot") return;
      const result =
        method === "getModelConfig"
          ? { swHead: 17, hasGradient: 1 }
          : { state: false, temp: 3000, dimming: 31 };
      this.emit("message", Buffer.from(JSON.stringify({ method, result })), { address: host });
    }
  }
  const adapter = createWiz({
    dryRun: false,
    dgramRef: { createSocket: () => new Socket() },
    sendRepeats: 1,
  });
  const runtime = createOutput({
    fixtureRegistry: { listConfigured: () => [strip, bulb], subscribe: () => () => {} },
    adapters: { wiz: adapter },
  });
  const ambient = createAmbient({
    ownership: runtime.ownership,
    isAllowed: (id) => id === strip.id,
    getDesign: () => config,
  });
  t.after(async () => {
    await ambient.shutdown();
    await runtime.shutdown();
    adapter.shutdown();
  });
  const started = await ambient.start(
    strip.id,
    () => ({ liquid: true }),
    () => adapter.probeSegments(strip),
  );
  assert.equal(started.segments, 17);
  const command = requests.find((request) => request.method === "setPilot").params;
  assert.equal(command.sceneId, 258);
  assert.equal(command.elm.modifier, 100);
  assert.equal(command.elm.support, 17);
  assert.equal(command.elm.steps.length, 12);
  assert.equal(
    command.elm.steps.reduce((sum, step) => sum + step[12], 0),
    17,
  );
  assert.ok(command.elm.steps.every((step) => step.length === 13));
  assert.equal((await ambient.stop()).fixtureId, null);
  assert.deepEqual(requests.at(-1).params, { state: false, temp: 3000, dimming: 31 });
  const calibrating = await ambient.start(
    strip.id,
    () => ({ segments: 16 }),
    () => adapter.probeSegments(strip),
    { calibrate: true },
  );
  assert.equal(calibrating.calibrating, true);
  assert.deepEqual(
    requests.at(-1).params.elm.steps.map((step) => step[12]),
    [15, 1],
  );
  await ambient.stop();
  assert.deepEqual(requests.at(-1).params, { state: false, temp: 3000, dimming: 31 });
  assert.ok(requests.every((request) => request.host === strip.ip));
});
