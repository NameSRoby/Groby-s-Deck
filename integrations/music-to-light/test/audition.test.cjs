const test = require("node:test");
const assert = require("node:assert/strict");
const { settings } = require("../mapping-settings.cjs");
const base = settings(require("../profiles/accepted-color-led-v1.json"));
const audition = require("../audition.cjs");
const portable = require("../portable-look.cjs");
const sample = {
  a: "beat-relay",
  b: "bass-detail",
  count: 3,
  steady: true,
  kind: "journey",
  palette: "profile",
};
test("auditions replay identical features, keep desk steady and preserve the original design", () => {
  const original = structuredClone(base);
  const pair = audition(sample, base);
  assert.deepEqual(pair, audition(sample, base));
  assert.deepEqual(original, base);
  const [a, b] = pair;
  assert.deepEqual(
    a.frames.map((f) => f[0]),
    b.frames.map((f) => f[0]),
  );
  assert.notDeepEqual(a.frames, b.frames);
  assert.equal(new Set(a.frames.map((f) => f[1][3])).size, 1);
  assert(new Set(a.frames.map((f) => f[2][3])).size > 3);
  assert.throws(() => audition({ ...sample, count: 800 }, base));
});
test("portable looks replay in B and cannot carry bindings, calibration, permissions or output limits", () => {
  const file = { type: "groby-light-look", version: 1, look: portable.art(base) };
  const [a, b] = audition({ ...sample, a: "current", b: "file", file }, base);
  assert.deepEqual(a.frames, b.frames);
  for (const key of [
    "calibrationVolume",
    "minimumBrightness",
    "maximumBrightness",
    "fixtures",
    "permissions",
    "source",
    "raveEnabled",
  ]) {
    assert(!Object.hasOwn(file.look, key));
    assert.throws(() => portable.read({ ...file, look: { ...file.look, [key]: true } }, base));
  }
});
test("frequency focus drives palette energy independently from brightness", () => {
  const create = require("../mapper.cjs");
  const [bass, treble] = [1, 3].map((colorBand) =>
    create({ ...base, colorMode: "energy", behaviors: { ...base.behaviors, colorBand } }),
  );
  for (let i = 1; i <= 30; i++) {
    const event = {
      endFrame: i * 960,
      discontinuities: 0,
      invalidSamples: 0,
      rms: 0.1,
      signal: "signal",
      analysis: { valid: true, bandRms: [0.095, 0.02, 0.001], onset: null },
    };
    for (const m of [bass, treble]) m.update(event, i * 20);
    assert.equal(bass.render(i * 20).brightness, treble.render(i * 20).brightness);
  }
  assert.notDeepEqual(bass.render(600).rgb, treble.render(600).rgb);
});
