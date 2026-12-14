const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const create = require("../integrations/spotify-desktop/playback-provider.cjs");
const URI = "spotify:track:" + "A".repeat(22);
function fixture(t) {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "spotify-hybrid-")),
    root = path.join(runtimeDir, "spotify-desktop");
  fs.mkdirSync(root);
  fs.writeFileSync(
    path.join(root, "premium-device.json"),
    JSON.stringify({ deviceId: "device-a" }),
  );
  const calls = [],
    nativeRows = [],
    officialRows = [];
  let connected = true,
    nativeId = "device-a",
    authConnected = true,
    restoreRows,
    nativeCurrent,
    officialCurrent,
    officialVolume = true;
  const current = (uid) => ({
    uri: URI,
    uid,
    title: "Track",
    trackId: "A".repeat(22),
  });
  const native = {
    status: () => ({
      ok: true,
      connected,
      ready: connected,
      deviceId: nativeId,
      controlsAvailable: connected,
      volumeAvailable: connected,
      current: { ...current("native-current"), ...nativeCurrent },
      capacity: { reported: connected, available: 10 },
      handoffs: nativeRows,
      installation: { prepared: true },
    }),
    handle: async (method, input) => {
      calls.push({ route: "desktop", method, input });
      if (method === "enqueue") {
        nativeRows.push({
          entryId: input.entryId,
          uri: URI,
          uid: "native-entry",
          phase: "unknown",
          trackId: "A".repeat(22),
        });
        return { ok: false, error: "spotify_delivery_unconfirmed" };
      }
      return { ok: true };
    },
    router() {},
    close() {},
  };
  const official = {
    refresh: async () => {
      if (restoreRows) officialRows.push(...restoreRows);
      restoreRows = null;
    },
    status: () => ({
      ok: true,
      connected: true,
      ready: true,
      historyLoaded: !restoreRows,
      controlsAvailable: true,
      volumeAvailable: officialVolume,
      capacity: { reported: true, available: 10 },
      current: { ...current("api-current"), ...officialCurrent },
      handoffs: officialRows,
    }),
    handle: async (method, input) => {
      calls.push({ route: "official", method, input });
      if (method === "resolve")
        return {
          ok: true,
          candidate: { provider: "spotify", providerItemId: "A".repeat(22) },
        };
      if (method === "enqueue") {
        officialRows.push({
          entryId: input.entryId,
          uri: URI,
          uid: "api-entry",
          phase: "appended",
        });
        return { ok: true, appended: true };
      }
      return { ok: true, removed: 0 };
    },
    reset() {},
  };
  const auth = { status: () => ({ connected: authConnected }), close() {} };
  const options = {
    runtimeDir,
    createAuth: () => auth,
    createDesktop: () => native,
    createPremium: () => official,
    api: {},
  };
  const provider = create(options);
  t.after(() => {
    provider.close();
    fs.rmSync(runtimeDir, { recursive: true, force: true });
  });
  return {
    provider,
    options,
    calls,
    nativeRows,
    officialRows,
    disableOfficialVolume() {
      officialVolume = false;
    },
    playingRequests(native, official) {
      nativeRows.push({ ...native, phase: "playing" });
      officialRows.push({ ...official, phase: "playing" });
      nativeCurrent = native;
      officialCurrent = official;
    },
    restoreOfficial(rows) {
      restoreRows = rows;
    },
    offline() {
      connected = false;
    },
    mismatch() {
      nativeId = "other-device";
    },
    free() {
      authConnected = false;
    },
    reconnect() {
      connected = true;
    },
  };
}
test("hybrid preserves desktop occurrence ownership and can use desktop volume controls", async (t) => {
  const f = fixture(t);
  f.playingRequests(
    { entryId: "desktop", requesterKey: "desktop-owner" },
    { entryId: "official", requesterKey: "official-owner" },
  );
  f.disableOfficialVolume();
  const status = await f.provider.handle("status");
  assert.equal(status.current.entryId, "desktop");
  assert.equal(status.current.requesterKey, "desktop-owner");
  assert.equal(status.volumeAvailable, true);
  await f.provider.handle("control", { action: "skip", currentUid: "native-current" });
  assert.equal(f.calls.at(-1).route, "desktop");
  await f.provider.handle("control", { action: "volume", value: 25 });
  assert.equal(f.calls.at(-1).route, "desktop");
  f.mismatch();
  const writes = f.calls.length;
  assert.deepEqual(await f.provider.handle("control", { action: "volume", value: 25 }), {
    ok: false,
    error: "spotify_volume_unavailable",
  });
  assert.equal(f.calls.length, writes, "a volume command cannot fall back to a different device");
});
test("Spotify preserves invalid saved state while isolating the failure from Core startup", async (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "spotify-invalid-state-")),
    root = path.join(runtimeDir, "spotify-desktop"),
    journal = path.join(root, "requests.json");
  t.after(() => fs.rmSync(runtimeDir, { recursive: true, force: true }));
  fs.mkdirSync(root);
  fs.writeFileSync(journal, "[");
  const provider = create({ runtimeDir });
  t.after(() => provider.close());
  assert.equal((await provider.handle("status")).lastError, "spotify_state_invalid");
  assert.equal((await provider.handle("enqueue")).ok, false);
  assert.equal(fs.readFileSync(journal, "utf8"), "[");
});

test("Spotify binds ordinary request IDs that share names with object properties", async (t) => {
  const f = fixture(t);
  await f.provider.handle("enqueue", { entryId: "__proto__", candidate: { providerItemId: URI } });
  assert.equal(f.calls.at(-1).route, "desktop");
  f.offline();
  await f.provider.handle("review", { entryId: "__proto__", decision: "absent" });
  assert.equal(f.calls.at(-1).route, "desktop");
});

test("a ready desktop loads outstanding Premium receipts before admitting a request after restart", async (t) => {
  const f = fixture(t);
  f.restoreOfficial(
    Array.from({ length: 10 }, (_, i) => ({ entryId: "official-" + i, phase: "appended" })),
  );
  assert.equal(
    (await f.provider.handle("enqueue", { entryId: "new", candidate: { providerItemId: URI } }))
      .error,
    "spotify_native_queue_full",
  );
  assert.equal(f.calls.length, 0);
});

test("one Spotify player combines official lookup/controls with verified native queue ownership", async (t) => {
  const f = fixture(t),
    status = await f.provider.handle("status");
  assert.equal(status.mode, "hybrid");
  assert.equal(status.sameDevice, true);
  assert.equal(status.queueRemoval, true);
  assert.equal((await f.provider.handle("resolve", { query: "Artist track" })).ok, true);
  assert.equal(f.calls.at(-1).route, "official");
  await f.provider.handle("control", {
    action: "skip",
    currentUid: "native-current",
  });
  assert.equal(f.calls.at(-1).route, "official");
  assert.equal(f.calls.at(-1).input.currentUid, "api-current");
  assert.equal(
    (
      await f.provider.handle("control", {
        action: "skip",
        currentUid: "stale",
      })
    ).error,
    "spotify_current_changed",
  );
  await f.provider.handle("enqueue", {
    entryId: "owned",
    candidate: { providerItemId: "A".repeat(22) },
  });
  assert.equal(f.calls.at(-1).route, "desktop");
  f.offline();
  await f.provider.handle("enqueue", {
    entryId: "owned",
    candidate: { providerItemId: "A".repeat(22) },
  });
  assert.equal(
    f.calls.at(-1).route,
    "desktop",
    "an uncertain native write cannot fall back to the official API",
  );
  await f.provider.handle("enqueue", {
    entryId: "new-request",
    candidate: { providerItemId: "B".repeat(22) },
  });
  assert.equal(f.calls.at(-1).route, "official");
  f.reconnect();
  const next = await f.provider.handle("status");
  assert.equal(next.capacity.queued, 2);
  assert.equal(next.handoffs.find((row) => row.entryId === "owned").nativeRemoval, true);
  assert.equal(next.handoffs.find((row) => row.entryId === "new-request").nativeRemoval, false);
  const restarted = create(f.options);
  t.after(() => restarted.close());
  f.offline();
  await restarted.handle("enqueue", {
    entryId: "owned",
    candidate: { providerItemId: "A".repeat(22) },
  });
  assert.equal(f.calls.at(-1).route, "desktop", "transport binding survives Core restart");
});
test("hybrid refuses to mix distinct devices, shares one ten-slot limit, and needs no OAuth for Free", async (t) => {
  const f = fixture(t);
  f.mismatch();
  let state = await f.provider.handle("status");
  assert.equal(state.mode, "official");
  assert.equal(state.sameDevice, false);
  assert.equal(state.queueRemoval, false);
  await f.provider.handle("enqueue", {
    entryId: "remote",
    candidate: { providerItemId: "A".repeat(22) },
  });
  assert.equal(f.calls.at(-1).route, "official");
  for (let index = 0; index < 9; index++)
    f.nativeRows.push({ entryId: "native-" + index, phase: "unknown" });
  assert.equal(
    (
      await f.provider.handle("enqueue", {
        entryId: "overflow",
        candidate: { providerItemId: "A".repeat(22) },
      })
    ).error,
    "spotify_native_queue_full",
  );
  f.free();
  state = await f.provider.handle("status");
  assert.equal(state.mode, "desktop");
  assert.equal(state.account.connected, false);
});

test("Premium queue ignores orphaned desktop history but retains the original transport and local reviews", async (t) => {
  const { options } = fixture(t);
  const old = {
    entryId: "old",
    phase: "unknown",
    lastError: "spotify_delivery_unconfirmed",
    uri: URI,
  };
  const journal = path.join(options.runtimeDir, "spotify-desktop/requests.json");
  fs.writeFileSync(
    journal,
    JSON.stringify([old, { ...old, entryId: "still-local", createdAt: Date.now() - 7200000 }]),
  );
  const provider = create({ ...options, createDesktop: undefined });
  t.after(() => provider.close());
  const state = await provider.handle("status");
  assert.equal(state.mode, "official");
  assert.equal(state.capacity.queued, 0);
  assert.equal(state.handoffs[0].transport, "desktop");
  const player = require("../features/song-request/dist/spotify-player")({
    queue: {
      status: () => ({
        counts: { queued: 1 },
        queue: [{ id: "still-local", candidate: { provider: "spotify" } }],
      }),
    },
    context: { callCapability: async () => state },
  });
  const result = await player("status");
  assert.deepEqual(
    result.handoffs.map((row) => row.entryId),
    ["still-local"],
  );
  assert.equal(result.handoffs[0].reviewOnly, true);
  assert.equal(JSON.parse(fs.readFileSync(journal, "utf8")).length, 2);
});
