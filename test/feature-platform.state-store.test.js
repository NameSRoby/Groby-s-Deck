const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const createFeatureStateStore = require("../src/capabilities/feature-platform/packages/feature-state-store");

test("feature state defaults installed packages on without startup writes", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-state-empty-"));
  const storePath = path.join(root, "state.json");
  const store = createFeatureStateStore({ storePath });
  assert.deepEqual(store.get("song-request"), {
    configured: false,
    enabled: true,
    updatedAt: 0,
    reason: "installed-default",
  });
  assert.equal(fs.existsSync(storePath), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("feature state persists explicit disable and avoids unchanged writes", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-state-write-"));
  const storePath = path.join(root, "state.json");
  const store = createFeatureStateStore({ storePath, now: () => 1234 });
  assert.equal(store.setEnabled("song-request", false, "operator").changed, true);
  const firstMtime = fs.statSync(storePath).mtimeMs;
  assert.equal(store.setEnabled("song-request", false, "operator").changed, false);
  assert.equal(fs.statSync(storePath).mtimeMs, firstMtime);
  const restored = createFeatureStateStore({ storePath });
  assert.deepEqual(restored.get("song-request"), {
    configured: true,
    enabled: false,
    updatedAt: 1234,
    reason: "operator",
  });
  fs.rmSync(root, { recursive: true, force: true });
});

test("a failed preference write keeps the previous state and allows a retry", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-state-retry-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const storePath = path.join(root, "prefs", "state.json");
  const store = createFeatureStateStore({ storePath });
  fs.writeFileSync(path.dirname(storePath), "simulate an unavailable settings directory");
  assert.throws(() => store.setEnabled("song-request", false, "operator"));
  assert.equal(store.get("song-request").configured, false);
  fs.unlinkSync(path.dirname(storePath));
  assert.equal(store.setEnabled("song-request", false, "operator").changed, true);
  assert.equal(createFeatureStateStore({ storePath }).get("song-request").enabled, false);
});
