const test = require("node:test");
const assert = require("node:assert/strict");
const feature = require("../features/song-request/dist/main");
const { createFeatureRuntimeHarness } = require("./support/feature-runtime-harness");
async function setup(t) {
  const store = new Map(),
    log = [],
    native = {
      connected: true,
      ready: true,
      deviceId: "device",
      current: { uid: "previous", paused: false },
      handoffs: [],
    },
    gate = Promise.withResolvers();
  const resolve =
    (provider) =>
    async ({ query }) => {
      if (query === "slow") await gate.promise;
      return {
        ok: true,
        candidate: {
          provider,
          providerItemId: provider === "spotify" ? "a".repeat(22) : "1234",
          title: query,
          durationMs: 60000,
          artists: ["artist"],
        },
      };
    };
  const h = createFeatureRuntimeHarness(feature, {
    providers: {
      "ravelink.storage.v1/get": async ({ key }) => ({
        ok: true,
        value: store.get(key),
        found: store.has(key),
      }),
      "ravelink.storage.v1/set": async ({ key, value }) => {
        store.set(key, value);
        return { ok: true };
      },
      "spotify.desktop.host.v1/status": async () => structuredClone(native),
      "spotify.desktop.host.v1/control": async ({ action }) => {
        log.push(action);
        native.current.paused = action === "pause";
        return { ok: true };
      },
      "spotify.desktop.host.v1/resolve": resolve("spotify"),
      "soundcloud.catalog.host.v1/resolve": resolve("soundcloud"),
      "spotify.desktop.host.v1/enqueue": async ({ entryId }) => {
        log.push("enqueue");
        native.handoffs.push({ entryId, uid: "request", phase: "appended" });
        return { ok: true, appended: true };
      },
      "twitch.rewards.manage.v1/song-outcome": async (payload) => {
        log.push(payload.status);
        return { ok: true };
      },
    },
  });
  await h.start();
  t.after(() => h.stop());
  const pref = (method, payload) => h.request("song.player.preferences.v1", method, payload);
  const tick = (action = "tick", driverId = "owner") => pref("transport", { action, driverId });
  const submit = (query, rewardRedemption = false) =>
    h.request("song.queue.submit.v1", "submit", {
      query,
      requestId: query,
      requesterId: "viewer",
      rewardRedemption,
    });
  const ack = (leaseId, state) =>
    h.request("song.playback.driver.v1", "acknowledge", { driverId: "owner", leaseId, state });
  assert.ok(
    (
      await pref("combined", {
        action: "save",
        main: "spotify",
        enabled: ["spotify", "soundcloud"],
        background: "resume",
      })
    ).ok,
  );
  assert.ok((await pref("select", { player: "combined" })).ok);
  assert.ok((await tick("connect")).ok);
  return { h, pref, tick, submit, ack, gate, log, native };
}
test("live worker orders slow lookups, waits for pause, fulfills only on start and resumes after the last request", async (t) => {
  const { h, pref, tick, submit, ack, gate, log, native } = await setup(t);
  assert.equal((await tick("connect", "other")).ok, false);
  const first = submit("sc slow", true),
    second = submit("another");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await h.request("song.queue.read.v1", "status", {})).counts.queued, 0);
  gate.resolve();
  const results = await Promise.all([first, second]);
  assert.deepEqual(
    results.map((r) => r.position),
    [1, 2],
  );
  assert.equal((await pref("select", { player: "spotify" })).ok, false);
  assert.equal((await tick()).state, "waiting");
  assert.deepEqual(log, ["pause"]);
  const play = await tick();
  assert.equal(play.state, "embed");
  const id = play.action.leaseId;
  assert.equal((await ack(id, "started")).ok, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(log, ["pause", "FULFILLED"]);
  await ack(id, "ended");
  assert.equal((await tick()).state, "waiting");
  assert.deepEqual(log, ["pause", "FULFILLED", "enqueue", "resume"]);
  assert.equal((await tick()).state, "waiting");
  native.current = { uid: "request", entryId: native.handoffs[0].entryId, paused: false };
  native.handoffs[0].phase = "playing";
  assert.equal((await tick()).state, "started");
  native.current = { uid: "next", paused: false };
  native.handoffs[0].phase = "finished";
  assert.equal((await tick()).state, "ended");
  assert.equal((await tick()).state, "idle");
  assert.equal((await h.request("song.queue.read.v1", "status", {})).counts.queued, 0);
  assert.equal(log.filter((v) => v === "enqueue").length, 1);
});
test("SoundCloud returns to the main player only when Groby paused it", async (t) => {
  const { tick, submit, ack, log, native } = await setup(t);
  assert.equal((await submit("yt unavailable")).ok, false);
  await submit("soundcloud test");
  await tick();
  const entry = await tick();
  await ack(entry.action.leaseId, "started");
  await ack(entry.action.leaseId, "ended");
  await tick();
  assert.deepEqual(log, ["pause", "resume"]);
  assert.equal(native.current.paused, false);
});

test("Stop releases an embedded lease and leaves manually paused music alone", async (t) => {
  const { native, tick, submit, ack, log, pref } = await setup(t);
  native.current.paused = true;
  await submit("sc quiet");
  const row = await tick();
  await ack(row.action.leaseId, "started");
  assert.equal((await tick("stop")).state, "stopped");
  assert.equal((await ack(row.action.leaseId, "ended")).ok, false);
  assert.equal((await submit("sc new")).ok, false);
  assert.deepEqual(log, []);
  assert.ok((await pref("select", { player: "spotify" })).ok);
});
test("A delayed native skip is issued once and Stop prevents another pull", async (t) => {
  const { native, tick, submit, log } = await setup(t);
  await submit("first");
  await tick();
  native.current = { uid: "request", paused: false };
  native.handoffs[0].phase = "playing";
  assert.equal((await tick()).state, "started");
  await tick("stop");
  await tick("skip");
  await tick("skip");
  assert.deepEqual(log, ["enqueue", "skip"]);
  native.current = { uid: "next", paused: false };
  native.handoffs[0].phase = "finished";
  assert.equal((await tick()).state, "skipped");
  assert.equal((await tick()).state, "stopped");
});

test("Secondary desktop autoplay pauses before the next embedded track", async (t) => {
  const { native, pref, tick, submit, log } = await setup(t);
  await tick("stop");
  await pref("combined", {
    action: "save",
    main: "soundcloud",
    enabled: ["soundcloud", "spotify"],
    background: "resume",
  });
  assert.ok((await pref("select", { player: "combined" })).ok);
  await tick("connect");
  await submit("spotify first");
  await submit("next song");
  await tick();
  native.current = { uid: "request", paused: false };
  native.handoffs[0].phase = "playing";
  assert.equal((await tick()).state, "started");
  native.current = { uid: "autoplay", paused: false };
  native.handoffs[0].phase = "finished";
  assert.equal((await tick()).state, "ended");
  assert.equal((await tick()).state, "waiting");
  assert.deepEqual(log, ["enqueue", "pause"]);
  assert.equal((await tick()).state, "embed");
});
