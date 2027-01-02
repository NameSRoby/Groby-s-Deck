const test = require("node:test");
const assert = require("node:assert/strict");
const feature = require("../features/song-request/dist/main");
const { createFeatureRuntimeHarness } = require("./support/feature-runtime-harness");
async function setup(t, soundcloud) {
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
      "soundcloud.catalog.host.v1/resolve": soundcloud || resolve("soundcloud"),
      "spotify.desktop.host.v1/enqueue": async ({ entryId }) => {
        log.push("enqueue");
        if (native.uncertain) {
          native.handoffs.push({ entryId, phase: "unknown" });
          return { ok: false, error: "spotify_delivery_unconfirmed" };
        }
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
const forceClear = (h) =>
  h.request("song.queue.admin.v1", "moderate", { action: "clear", force: true });
test("Spotify-main Combined admits rewarded SoundCloud text, public and share links through host metadata", async (t) => {
  const { track, html } = require("./support/soundcloud-catalog-fixture.cjs");
  const catalog =
    require("../src/capabilities/feature-platform/providers/soundcloud-catalog-provider")({
      fetchImpl: async (url) => {
        if (url.hostname === "on.soundcloud.com")
          return new Response(null, {
            status: 302,
            headers: { location: "https://soundcloud.com/artist/shared" },
          });
        const query = url.searchParams.get("q");
        const id = query ? 1 : url.pathname.endsWith("/shared") ? 2 : 3;
        return new Response(
          html(query, [
            track(id, "Query Song", "Fixture Artist", {
              permalink_url: "https://soundcloud.com" + (query ? "/artist/text" : url.pathname),
            }),
          ]),
          { headers: { "content-type": "text/html" } },
        );
      },
    });
  const links = require("../src/capabilities/feature-platform/providers/song-link-input")({});
  const { submit, h } = await setup(t, async (input) => {
    const normalized = await links.normalize(input.query, "soundcloud");
    assert.ok(normalized.ok);
    return catalog.resolve({ ...input, query: normalized.query });
  });
  for (const q of [
    "sc Fixture Artist Query Song",
    "https://on.soundcloud.com/share",
    "https://soundcloud.com/artist/track.name?si=example",
  ]) {
    const result = await submit(q, true);
    assert.ok(result.ok, result.reason);
    assert.equal(result.entry.candidate.provider, "soundcloud");
  }
  assert.equal((await h.request("song.queue.read.v1", "status", {})).counts.queued, 3);
});
test("Combined cancels pending lookups, releases the current lease and allows immediate player switching", async (t) => {
  const { h, pref, tick, submit, ack, gate, native } = await setup(t);
  native.current.paused = true;
  assert.ok((await submit("sc first", true)).ok);
  const { action } = await tick();
  const slow = submit("sc slow", true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await forceClear(h)).removed, 1);
  assert.equal((await slow).ok, false);
  assert.equal((await tick()).ok, false);
  assert.equal((await ack(action.leaseId, "started")).ok, false);
  assert.ok((await pref("select", { player: "soundcloud" })).ok);
  gate.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await h.request("song.queue.read.v1", "status", {})).counts.queued, 0);
});
test("Unconfirmed Spotify delivery reconciles once without another enqueue and advances to SoundCloud", async (t) => {
  const { native, log, submit, tick } = await setup(t);
  native.uncertain = true;
  assert.ok((await submit("first", true)).ok);
  assert.equal((await tick()).state, "waiting");
  assert.ok((await submit("sc second", true)).ok);
  assert.equal((await tick()).state, "waiting");
  const row = native.handoffs[0];
  Object.assign(row, { phase: "playing", uid: "requested" });
  native.current = { uid: row.uid, paused: false };
  assert.equal((await tick()).state, "started");
  row.phase = "finished";
  native.current = { uid: "different", paused: true };
  assert.equal((await tick()).state, "ended");
  assert.equal((await tick()).action.candidate.provider, "soundcloud");
  assert.equal(log.filter((v) => v === "enqueue").length, 1);
});
test("A stuck native receipt cannot keep Combined locked after force clear", async (t) => {
  const { h, native, submit, tick, pref } = await setup(t);
  native.uncertain = true;
  await submit("first");
  await tick();
  native.connected = false;
  assert.equal((await tick()).ok, false);
  assert.equal((await forceClear(h)).removed, 1);
  assert.ok((await pref("select", { player: "soundcloud" })).ok);
});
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
test("Clearing upcoming requests keeps the paused song and its original lease", async (t) => {
  const { h, tick, submit, native, ack } = await setup(t);
  native.current.paused = true;
  await submit("sc current");
  const { action } = await tick();
  await ack(action.leaseId, "started");
  await ack(action.leaseId, "paused");
  await submit("next song");
  const read = () =>
    h.request("song.queue.read.v1", "status", { upcomingOnly: true, offset: 10, limit: 10 });
  const page = await read();
  assert.equal(page.page.offset, 0);
  assert.deepEqual(
    page.queue.map((row) => row.candidate.title),
    ["next song"],
  );
  const cleared = await h.request("song.queue.admin.v1", "moderate", {
    action: "clear",
    upcomingOnly: true,
  });
  assert.equal(cleared.removed, 1);
  assert.equal((await read()).counts.queued, 0);
  assert.equal((await tick()).action.leaseId, action.leaseId);
  assert.ok((await ack(action.leaseId, "ended")).ok);
});

test("A queued native request reflects manual pause and accepts one explicit resume", async (t) => {
  const { tick, submit, native, log } = await setup(t);
  native.current.paused = true;
  await submit("waiting");
  assert.equal((await tick()).paused, true);
  assert.equal((await tick()).paused, true);
  assert.deepEqual(log, ["enqueue"]);
  assert.match((await tick("resume")).message, /Resuming/);
  assert.equal((await tick()).paused, false);
  assert.equal((await tick("pause")).paused, true);
  assert.equal((await tick()).paused, true);
  assert.deepEqual(log, ["enqueue", "resume", "pause"]);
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
  assert.equal(native.current.paused, true);
  assert.deepEqual(log, ["enqueue", "pause"]);
  assert.equal((await tick()).state, "embed");
});

test("Combined keeps Automatic selected and allows a pinned source again after leaving", async (t) => {
  const { h, pref, tick } = await setup(t);
  const pin = () =>
    h.request("song.observer.admin.v1", "control", { action: "select", source: "youtube" });
  assert.equal((await pin()).playbackSource, "auto");
  await tick("stop");
  await pref("select", { player: "spotify" });
  assert.equal((await pin()).playbackSource, "youtube");
  await pref("select", { player: "combined" });
  assert.equal((await h.request("song.playback.read.v1", "status", null)).playbackSource, "auto");
});

test("Skip racing an end acknowledgement cannot consume the next request", async (t) => {
  const { tick, submit, ack, native, log } = await setup(t);
  native.current.paused = true;
  await submit("sc first");
  await submit("next song");
  const item = await tick();
  await ack(item.action.leaseId, "started");
  await ack(item.action.leaseId, "ended");
  await tick("skip");
  assert.deepEqual(log, []);
  assert.equal((await tick()).state, "waiting");
  assert.deepEqual(log, ["enqueue"]);
});

test("Editing services preserves playback and refuses to orphan active or queued songs", async (t) => {
  const { tick, submit, pref, native, ack } = await setup(t);
  native.current.paused = true;
  await submit("sc music");
  const playing = await tick();
  await ack(playing.action.leaseId, "started");
  await submit("next song");
  const change = (main, enabled) =>
    pref("combined", { action: "apply", main, enabled, background: "resume" });
  assert.equal((await change("spotify", ["spotify", "youtube"])).ok, false);
  assert.equal((await change("soundcloud", ["soundcloud", "youtube"])).ok, false);
  assert.equal((await change("soundcloud", ["soundcloud", "spotify", "youtube"])).ok, true);
  assert.equal((await tick()).action.leaseId, playing.action.leaseId);
  assert.equal((await pref("combined", { action: "open" })).profile.main, "soundcloud");
  assert.equal((await ack(playing.action.leaseId, "ended")).ok, true);
});

test("Startup restores Automatic for Combined even when the previous overlay was pinned", async () => {
  const calls = [];
  const result = await require("../features/song-request/dist/restore-player")({
    preferences: async () => ({ ok: true, player: "combined" }),
    queue: {
      playbackStatus: () => ({ playbackSource: "youtube" }),
      configurePlaybackSource: (s) => calls.push(s),
    },
    context: {
      callCapability: async (_, method, data) => {
        calls.push(data);
        return { ok: true };
      },
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [
    { source: "auto", suspend: true },
    { action: "select", provider: "auto" },
    { action: "start" },
  ]);
});

test("TIDAL skip waits for Windows and a matching native receipt, then pauses autoplay once", async () => {
  const actions = [],
    observed = [];
  const state = {
    connected: true,
    ready: true,
    current: { uid: "one", entryId: "requested" },
    handoffs: [{ entryId: "requested", uid: "one", phase: "playing" }],
  };
  const transport = require("../features/song-request/dist/combined-native").createNative({
    queue: { playbackStatus: () => ({ observed }) },
    context: {
      callCapability: async (id, method, data) => {
        if (method === "status") return state;
        assert.equal(id, "media.windows.now-playing.v1");
        actions.push(data.action);
        return { ok: true };
      },
    },
  });
  const entry = { candidate: { provider: "tidal" }, nativeId: "requested" };
  await assert.rejects(transport.step(entry, "skip"), { awaitingMedia: true });
  observed.push({ provider: "tidal", available: true, status: "playing", observedAt: Date.now() });
  assert.equal((await transport.step(entry, "")).state, "started");
  await transport.step(entry, "skip");
  await transport.step(entry, "skip");
  assert.deepEqual(actions, ["next"]);
  state.current = { uid: "two" };
  state.handoffs[0].phase = "finished";
  assert.equal((await transport.step(entry, "")).state, "skipped");
  const quiet = () => transport.quiet({ enabled: ["tidal"] }, "soundcloud");
  assert.equal(await quiet(), false);
  assert.equal(await quiet(), false);
  observed[0].status = "paused";
  assert.equal(await quiet(), true);
  assert.deepEqual(actions, ["next", "pause"]);
});
