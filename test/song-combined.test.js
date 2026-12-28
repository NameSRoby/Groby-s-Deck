const test = require("node:test");
const assert = require("node:assert/strict");
const { route, validProfile } = require("../features/song-request/dist/combined-routing");
const session = require("../features/song-request/dist/combined-session");
const preview = require("../features/song-request/dist/combined-preview");
const profile = { main: "spotify", enabled: ["spotify", "soundcloud"], background: "resume" };
const track = "https://open.spotify.com/track/" + "a".repeat(22);
test("Combined resolves selected sources only and rejects ambiguous or invalid links", () => {
  assert.equal(validProfile({ ...profile, enabled: ["spotify", "spotify"] }), false);
  for (const [input, provider] of [
    ["BFG Division", "spotify"],
    ["SC Uppercuts", "soundcloud"],
    ["SpOtIfY title", "spotify"],
    [track, "spotify"],
    ["https://soundcloud.com/artist/song", "soundcloud"],
    ["https://youtu.be/0123456789A", "youtube"],
    ["https://tidal.com/browse/track/123", "tidal"],
  ])
    assert.equal(
      route({ ...profile, enabled: [...profile.enabled, "youtube", "tidal"] }, input).provider,
      provider,
    );
  for (const input of [
    "sc",
    "yt song",
    "sc " + track,
    "https://open.spotify.com.bad/track/abc",
    "https://user@soundcloud.com/a/b",
    "https://soundcloud.com/a/sets/playlist",
    "https://tidal.com/track/123",
    "http://soundcloud.com/a/b",
    "https://example.com/song",
  ])
    assert.ok(route(profile, input).error, input);
});
function fixture(overrides = {}) {
  const log = [];
  const driver = {
    capture: () => ({ playing: true, position: 134 }),
    pause: () => {
      log.push("pause");
      return true;
    },
    start: (lease) => {
      log.push(lease.position);
      return true;
    },
    release: () => true,
    restore: (saved) => {
      log.push(saved.position);
      return true;
    },
    ...overrides,
  };
  return { drivers: { spotify: driver, soundcloud: driver }, profile, resolve: (r) => r, log };
}
test("100 alternating requests retain arrival order with a slow first lookup and restore once", async () => {
  const gate = Promise.withResolvers(),
    setup = fixture();
  const s = session({
    ...setup,
    resolve: async (r) => {
      if (r.query === "1") await gate.promise;
      return r;
    },
  });
  for (let i = 1; i <= 100; i++) s.submit((i % 2 ? "sc " : "sp ") + i);
  const first = s.next();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(setup.log, []);
  gate.resolve();
  let previous;
  for (let i = 1; i <= 100; i++) {
    const lease = await (i === 1 ? first : s.next());
    assert.equal(lease.position, i);
    assert.equal(lease.provider, i % 2 ? "soundcloud" : "spotify");
    assert.deepEqual(await s.next(), lease);
    if (previous) assert.equal(await s.finish(previous), false);
    assert.equal(await s.finish({ ...lease, sessionId: "old" }), false);
    assert.equal(await s.finish(lease), true);
    previous = lease;
  }
  assert.equal((await s.next()).state, "restored");
  assert.deepEqual(setup.log, ["pause", ...Array.from({ length: 100 }, (_, i) => i + 1), 134]);
});
test("uncertain handovers stop scheduling and never retry automatically", async () => {
  for (const method of ["pause", "start", "release", "restore"]) {
    const s = session(fixture({ [method]: () => false }));
    s.submit("sc one");
    const lease = await s.next();
    if (lease.state === "playing") await s.finish(lease);
    assert.equal((await s.next()).state, "review");
    assert.equal((await s.next()).state, "review");
  }
});
test("a failed lookup cannot strand later requests or restart a paused main player", async () => {
  const setup = fixture({ capture: () => ({ playing: false }) });
  const s = session({
    ...setup,
    timeoutMs: 25,
    resolve: (r) => (r.query === "slow" ? new Promise(() => {}) : r),
  });
  s.submit("slow");
  s.submit("sc two");
  assert.equal((await s.next()).state, "rejected");
  await s.finish(await s.next());
  assert.equal((await s.next()).state, "idle");
  assert.deepEqual(setup.log, [2]);
});
test("preview respects playlist occurrences, excludes disabled providers and stores choices only", async () => {
  const rows = ["tidal", "soundcloud", "spotify"].map((provider, i) => ({
    id: String(i),
    candidate: { provider, providerItemId: String(i), title: provider },
  }));
  const storage = [];
  const handle = preview(
    {
      callCapability: async (cap, method, payload) => {
        storage.push(payload);
        return { ok: true };
      },
    },
    () => ({ get: () => ({ tracks: rows }) }),
  );
  const settings = { ...profile, background: "playlist", collectionId: "abc" };
  const payload = { ...settings, requests: ["sc song", "yt test", "other"] };
  const outcome = await handle({ ...payload, action: "preview" });
  assert.equal(outcome.after.provider, "soundcloud");
  assert.ok(outcome.results[1].error);
  assert.equal(storage.length, 0);
  await handle({ ...payload, action: "save" });
  assert.deepEqual(storage[0].value, settings);
  const s = session({ ...fixture(), profile: settings, playlist: rows });
  for (const id of ["1", "2", "1"]) {
    const lease = await s.next();
    assert.equal(lease.occurrence, id);
    await s.finish(lease);
  }
});
