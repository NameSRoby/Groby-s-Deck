const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  express = require("express");
const createProvider = require("../integrations/spotify-desktop/provider.cjs");
const createWorker = require("../integrations/spotify-desktop/connection-worker.cjs");
const createFacade = require("../integrations/spotify-desktop/native-facade.cjs");
const {
  installRequestSecurityMiddleware,
} = require("../src/app/runtime/request-security.middleware");
const { createSongQueue } = require("../features/song-request/dist/domain");
const createPlayer = require("../features/song-request/dist/spotify-player");
const URI = "spotify:track:AAAAAAAAAAAAAAAAAAAAAA";

test("Spotify launch returns immediately, deduplicates pending launches and exposes a later failure", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "spotify-launch-"));
  fs.mkdirSync(path.join(root, "spotify-desktop"));
  fs.writeFileSync(
    path.join(root, "spotify-desktop/installation.json"),
    JSON.stringify({ id: "fixture" }),
  );
  let rejectLaunch,
    launches = 0;
  const provider = createProvider({
    runtimeDir: root,
    verifyInstallation: () => ({ ok: true }),
    launch: () => {
      launches++;
      return new Promise((resolve, reject) => {
        rejectLaunch = reject;
      });
    },
  });
  t.after(() => {
    provider.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const response = await provider.handle("setup", { action: "launch" });
  assert.deepEqual(response, { ok: true, launching: true });
  assert.equal(provider.status().launching, true);
  await provider.handle("setup", { action: "launch" });
  assert.equal(launches, 1);
  rejectLaunch(Error("spotify_close_client_required"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(provider.status().launching, false);
  assert.equal(provider.status().launchError, "spotify_close_client_required");
});

test("Spotify refuses saved installations with missing files, and waits for pairing after process launch", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "spotify-launch-ready-"));
  fs.mkdirSync(path.join(root, "spotify-desktop"));
  fs.writeFileSync(
    path.join(root, "spotify-desktop/installation.json"),
    JSON.stringify({ id: "sidecar-" + "a".repeat(24) }),
  );
  let launches = 0,
    now = 1000;
  const launch = async () => {
    launches++;
    return { ok: true };
  };
  const missing = createProvider({ runtimeDir: root, launch });
  const provider = createProvider({
    runtimeDir: root,
    launch,
    now: () => now,
    verifyInstallation: () => ({ ok: true }),
  });
  t.after(() => {
    missing.close();
    provider.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  assert.equal(missing.status().installation.prepared, false);
  assert.equal(
    (await missing.handle("setup", { action: "launch" })).error,
    "spotify_setup_required",
  );
  assert.equal(launches, 0);
  await provider.handle("setup", { action: "launch" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    provider.status().launching,
    true,
    "process acceptance is not a companion connection",
  );
  await provider.handle("setup", { action: "launch" });
  assert.equal(launches, 1);
  now += 45001;
  assert.equal(provider.status().launching, false);
  assert.equal(provider.status().launchError, "spotify_connection_timeout");
});

async function setup(t, history = [], overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "spotify-host-"));
  if (history.length) {
    fs.mkdirSync(path.join(root, "spotify-desktop"), { recursive: true });
    fs.writeFileSync(path.join(root, "spotify-desktop/requests.json"), JSON.stringify(history));
  }
  const provider = createProvider({ runtimeDir: root, discover: () => [] });
  const app = express();
  installRequestSecurityMiddleware(app, { express });
  app.use("/api/spotify/bridge", provider.router());
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const coreUrl = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    provider.close();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const token = JSON.parse(fs.readFileSync(path.join(root, "spotify-desktop/pairing.json"))).token;
  const queue = [];
  let localDevice = true,
    retryable = false,
    current = {
      uri: "spotify:track:BBBBBBBBBBBBBBBBBBBBBB",
      uid: "personal-current",
      durationMs: 200000,
      positionMs: 20000,
      paused: true,
    },
    count = 0;
  const client = {
    snapshot: () => ({
      ok: true,
      complete: true,
      localDevice,
      deviceId: "desktop-a",
      queue: [...queue],
      current,
    }),
    search: async () => ({
      ok: true,
      candidates: [
        {
          uri: URI,
          providerItemId: URI.slice(14),
          title: "One More Time",
          artists: ["Daft Punk"],
          durationMs: 300000,
        },
      ],
    }),
    lookup: async () => client.search(),
    append: async (uri) => {
      if (retryable)
        return { ok: false, error: "spotify_local_device_unverified", safeToRetry: true };
      const uid = "native-" + ++count;
      queue.push({ uri, uid, origin: "manual" });
      return { ok: true, delivery: "confirmed", uri, uid };
    },
    remove: async (item) => {
      const index = queue.findIndex((row) => row.uid === item.uid);
      if (index >= 0) queue.splice(index, 1);
      return { ok: true, removed: true };
    },
    control: async () => ({ ok: true, accepted: true }),
  };
  Object.assign(client, overrides);
  const worker = createWorker(client, {
    coreUrl,
    token,
    clientId: "desktop",
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        headers: { ...init.headers, origin: "https://xpui.app.spotify.com" },
      }),
  });
  await worker.step();
  async function complete(operation) {
    let finished = false;
    operation.finally(() => {
      finished = true;
    });
    for (let i = 0; i < 30 && !finished; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await worker.step();
    }
    return operation;
  }
  return {
    root,
    provider,
    worker,
    queue,
    complete,
    remote: () => {
      localDevice = false;
    },
    toggleRetry: () => {
      retryable = !retryable;
    },
    advance: () => {
      current = {
        ...queue.shift(),
        title: "One More Time",
        artists: ["Daft Punk"],
        durationMs: 300000,
        positionMs: 1000,
        paused: false,
      };
    },
  };
}

test("old unknown Spotify deliveries stay reviewable without consuming player slots", async (t) => {
  const stale = Array.from({ length: 10 }, (_, index) => ({
    entryId: "old-" + index,
    uri: "spotify:track:" + "C".repeat(22),
    uid: "held-" + index,
    phase: "unknown",
    createdAt: Date.now() - 30000,
  }));
  const f = await setup(t, stale);
  const status = f.provider.status();
  assert.equal(status.handoffs.filter((row) => row.reviewOnly).length, 10);
  assert.equal(status.capacity.available, 10);
  const candidate = (await f.complete(f.provider.handle("resolve", { query: "One More Time" })))
    .candidate;
  assert.equal(
    (await f.complete(f.provider.handle("enqueue", { entryId: "new", candidate }))).appended,
    true,
  );
  await f.worker.step();
  assert.deepEqual(f.provider.status().queueOrder, ["new"]);
  f.queue.push({ ...stale[0], uid: "needs-review", origin: "manual" });
  await f.worker.step();
  assert.equal(f.provider.status().handoffs[0].reviewOnly, undefined);
  assert.equal(f.queue.length, 2, "reconciling ambiguous history never retries a delivery");
});

test("Spotify host admits ten native requests, keeps ownership, refills after advancement and removes one exact occurrence", async (t) => {
  const f = await setup(t);
  const resolved = await f.complete(
    f.provider.handle("resolve", { query: "Daft Punk One More Time" }),
  );
  assert.equal(resolved.ok, true);
  for (let index = 0; index < 10; index++) {
    const result = await f.complete(
      f.provider.handle("enqueue", {
        entryId: "request-" + index,
        candidate: resolved.candidate,
        requesterKey: "viewer-" + index,
        requesterLabel: "Viewer " + index,
      }),
    );
    assert.equal(result.appended, true);
  }
  assert.equal(f.provider.status().capacity.available, 0);
  await f.worker.step();
  assert.deepEqual(
    f.provider.status().queueOrder,
    Array.from({ length: 10 }, (_, i) => "request-" + i),
  );
  f.queue.reverse();
  await f.worker.step();
  assert.deepEqual(
    f.provider.status().queueOrder,
    Array.from({ length: 10 }, (_, i) => "request-" + (9 - i)),
  );
  f.queue.reverse();
  await f.worker.step();
  const full = await f.provider.handle("enqueue", {
    entryId: "eleven",
    candidate: resolved.candidate,
  });
  assert.equal(full.error, "spotify_native_queue_full");
  assert.equal(f.queue.length, 10);
  assert.equal(
    (
      await f.provider.handle("enqueue", {
        entryId: "request-0",
        candidate: resolved.candidate,
      })
    ).appended,
    true,
  );
  assert.equal(f.queue.length, 10);
  f.advance();
  await f.worker.step();
  assert.equal(f.provider.status().capacity.available, 1);
  assert.equal(f.provider.status().current.requesterLabel, "Viewer 0");
  assert.equal(
    (await f.provider.handle("remove", { entryId: "request-0", queuedOnly: true })).error,
    "request_already_playing",
  );
  assert.equal(f.provider.status().current.requesterLabel, "Viewer 0");
  await f.complete(
    f.provider.handle("enqueue", {
      entryId: "eleven",
      candidate: resolved.candidate,
    }),
  );
  assert.equal(f.queue.length, 10);
  const removed = await f.complete(f.provider.handle("remove", { entryId: "request-5" }));
  assert.equal(removed.removed, 1);
  assert.equal(
    f.queue.some((row) => row.uid === "native-6"),
    false,
  );
  assert.equal(
    f.queue.some((row) => row.uid === "native-7"),
    true,
  );
  assert.equal(JSON.stringify(f.provider.status()).includes("token"), false);
  f.remote();
  await f.worker.step();
  assert.equal(f.provider.status().ready, false);
  assert.equal(
    (
      await f.provider.handle("enqueue", {
        entryId: "remote",
        candidate: resolved.candidate,
      })
    ).error,
    "spotify_local_device_unverified",
  );
});

test("a preflight rejection leaves a request retryable and a remote snapshot cannot retire it", async (t) => {
  const f = await setup(t),
    payload = { entryId: "recover", candidate: { providerItemId: URI } };
  f.toggleRetry();
  const result = await f.complete(f.provider.handle("enqueue", payload));
  assert.equal(result.safeToRetry, true);
  assert.deepEqual(f.provider.status().handoffs, []);
  f.toggleRetry();
  assert.equal((await f.complete(f.provider.handle("enqueue", payload))).appended, true);
  f.remote();
  f.queue.splice(0);
  await f.worker.step();
  assert.equal(f.provider.status().handoffs[0].phase, "appended");
  assert.equal(f.provider.status().capacity.queued, 1);
});

test("Spotify request journal holds interrupted deliveries across host restart without issuing another append", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "spotify-restart-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = createProvider({ runtimeDir: root });
  first.close();
  fs.writeFileSync(
    path.join(root, "spotify-desktop/requests.json"),
    JSON.stringify([{ entryId: "interrupted", uri: URI, phase: "pending" }]),
  );
  const second = createProvider({ runtimeDir: root });
  t.after(() => second.close());
  assert.equal(second.status().handoffs[0].phase, "unknown");
  assert.equal(second.status().capacity.queued, 1);
  assert.equal(
    (
      await second.handle("enqueue", {
        entryId: "interrupted",
        candidate: { providerItemId: URI.slice(14) },
      })
    ).error,
    "spotify_delivery_needs_review",
  );
});

test("Spotify feature drains requests in FIFO order, retains overflow locally and applies song-specific restrictions", async () => {
  const queue = createSongQueue({ requestProviders: ["spotify"] });
  let available = 2;
  const sent = [];
  const player = createPlayer({
    queue,
    changed: () => {},
    context: {
      callCapability: async (_cap, method, payload) => {
        if (method === "status") return { ready: true, capacity: { available }, handoffs: [] };
        if (method === "enqueue") {
          sent.push(payload.entryId);
          available--;
          return { ok: true, appended: true };
        }
        return { ok: true, removed: 0 };
      },
    },
  });
  for (let index = 0; index < 3; index++)
    queue.submit({
      requestId: "fifo-" + index,
      requesterId: "viewer",
      query: "Song " + index,
      candidate: {
        provider: "spotify",
        providerItemId: String(index).repeat(22),
        title: "Song " + index,
        artists: [],
        durationMs: 1000,
      },
    });
  const expected = queue.status().queue.map((row) => row.id);
  await player("flush");
  for (let i = 0; i < 20 && (await player("status")).delivery.processing; i++)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(sent, expected.slice(0, 2));
  assert.equal(queue.status().counts.queued, 1);
  const result = await player("moderate", {
    action: "block_song",
    provider: "spotify",
    providerItemId: "2".repeat(22),
  });
  assert.equal(result.ok, true);
  assert.equal(queue.status().counts.queued, 0);
  player.stop();
});

test("Spotify recovers a confirmed handoff while the companion queue is full", async () => {
  const queue = createSongQueue({ requestProviders: ["spotify"] });
  const { entry } = queue.submit({
    requestId: "interrupted",
    requesterId: "viewer",
    query: "Song",
    candidate: {
      provider: "spotify",
      providerItemId: URI,
      title: "Song",
      durationMs: 1000,
    },
  });
  let writes = 0;
  const player = createPlayer({
    queue,
    changed: () => {},
    context: {
      callCapability: async (_cap, method) => {
        if (method === "enqueue") writes++;
        return {
          ready: false,
          capacity: { available: 0 },
          handoffs: [{ entryId: entry.id, phase: "appended" }],
        };
      },
    },
  });
  await player("flush");
  for (let i = 0; i < 20 && (await player("status")).delivery.processing; i++)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(queue.status().counts.queued, 0);
  assert.equal(writes, 0);
  player.stop();
});

test("Spotify force clear removes only app Spotify requests without depending on companion receipts", async () => {
  const queue = createSongQueue({ requestProviders: ["spotify", "youtube"] });
  const make = (provider, id) => ({
    requestId: "clear-" + id,
    requesterId: "viewer",
    query: "Song " + id,
    candidate: {
      provider,
      providerItemId: id,
      title: "Song " + id,
      durationMs: 1000,
    },
  });
  const spotifyIds = [
    queue.submit(make("spotify", "A".repeat(22))).entry.id,
    queue.submit(make("spotify", "B".repeat(22))).entry.id,
  ];
  const otherId = queue.submit(make("youtube", "C".repeat(11))).entry.id;
  const nativeRemovals = [];
  const player = createPlayer({
    queue,
    changed: () => {},
    context: {
      callCapability: async (_cap, method, payload) => {
        if (method === "status") throw Error("companion unavailable");
        if (method === "remove") {
          nativeRemovals.push(payload.entryId);
          throw Error("companion unavailable");
        }
        return { ok: true };
      },
    },
  });
  const result = await player("moderate", { action: "clear", force: true });
  assert.equal(result.ok, true);
  assert.equal(result.removed, 2);
  assert.equal(result.nativeCleanup, "pending");
  assert.equal(queue.status().counts.queued, 1);
  assert.equal(queue.status().queue[0].id, otherId);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(nativeRemovals, spotifyIds);
  player.stop();
});

test("Spotify force clear invalidates unresolved searches and cleans only waiting native receipts", async () => {
  const queue = createSongQueue({ requestProviders: ["spotify"] });
  const lookup = Promise.withResolvers(),
    started = Promise.withResolvers(),
    removals = [];
  const player = createPlayer({
    queue,
    changed: () => {},
    context: {
      callCapability: async (_cap, method, payload) => {
        if (method === "status")
          return {
            handoffs: [
              { entryId: "waiting", phase: "appended" },
              { entryId: "playing", phase: "playing" },
            ],
          };
        if (method === "resolve") {
          started.resolve();
          return lookup.promise;
        }
        if (method === "remove") removals.push(payload);
        return { ok: true };
      },
    },
  });
  await player("status");
  const pending = player("submit", { requestId: "late", query: "request" });
  await started.promise;
  await player("moderate", { action: "clear", force: true });
  lookup.resolve({
    ok: true,
    candidate: { provider: "spotify", providerItemId: "A".repeat(22), title: "song" },
  });
  assert.equal((await pending).reason, "player_control_busy");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(removals, [{ entryId: "waiting", queuedOnly: true }]);
  assert.equal(queue.status().counts.queued, 0);
  player.stop();
});
test("Spotify force clear invalidates an admission already awaiting native state", async () => {
  const queue = createSongQueue({ requestProviders: ["spotify"] });
  let releaseStatus;
  const player = createPlayer({
    queue,
    changed: () => {},
    context: {
      callCapability: async (_cap, method) => {
        if (method === "resolve")
          return {
            ok: true,
            candidate: {
              provider: "spotify",
              providerItemId: "D".repeat(22),
              title: "Late song",
              durationMs: 1000,
            },
          };
        if (method === "status")
          return new Promise((resolve) => {
            releaseStatus = resolve;
          });
        return { ok: true, removed: 0 };
      },
    },
  });
  const submitting = player("submit", { query: "Late song", requestId: "late" });
  while (!releaseStatus) await new Promise((resolve) => setImmediate(resolve));
  const cleared = await player("moderate", { action: "clear", force: true });
  assert.equal(cleared.removed, 0);
  releaseStatus({ ready: true, capacity: { available: 10 }, handoffs: [] });
  const result = await submitting;
  assert.equal(result.ok, false);
  assert.equal(result.reason, "player_control_busy");
  assert.equal(queue.status().counts.queued, 0);
  player.stop();
});

test("Spotify modern registry resolves only named services and checks the active local device", () => {
  let active = { isLocal: true, isActive: true },
    sent;
  const player = {
    _state: {
      isPaused: false,
      duration: 1000,
      positionAsOfTimestamp: 100,
      timestamp: Date.now(),
    },
    _queue: {
      getInternalQueue: () => ({
        nextTracks: [
          {
            contextTrack: { uri: URI, metadata: { duration: "123000" } },
            uid: "native",
            provider: "queue",
          },
        ],
        track: { contextTrack: { uri: URI }, uid: "current-native" },
      }),
    },
    setVolume() {},
  };
  const services = new Map([
    [Symbol.for("PlayerAPI"), player],
    [Symbol.for("ConnectDevicesAPI"), { getActiveDevice: () => active }],
    [
      Symbol.for("RequestBuilder"),
      {
        build() {
          const request = {
            withHost(value) {
              sent = value;
              return request;
            },
            withPath() {
              return request;
            },
            withQueryParameters() {
              return request;
            },
            withMethod() {
              return request;
            },
            send: async () => ({ body: { tracks: { items: [] } } }),
          };
          return request;
        },
      },
    ],
  ]);
  const facade = createFacade({
    getRegistry: () => ({ resolve: (symbol) => services.get(symbol) }),
  });
  assert.equal(facade.localDevice(), true);
  assert.equal(facade.snapshot().queue[0].uid, "native");
  assert.equal(facade.snapshot().queue[0].durationMs, 123000);
  assert.equal(facade.snapshot().current.uid, "current-native");
  assert.equal(facade.snapshot().volumeAvailable, true);
  player._state.item = { uri: "spotify:track:" + "B".repeat(22), uid: "current-player" };
  assert.equal(facade.snapshot().current.uid, "current-player");
  assert.equal(facade.snapshot().current.uri, player._state.item.uri);
  active = { isLocal: false, isActive: true };
  assert.equal(facade.localDevice(), false);
  return facade.CosmosAsync.get(
    "https://api.spotify.com/v1/search?q=artist&type=track&limit=10",
  ).then(() => assert.equal(sent, "https://api.spotify.com"));
});

test("late Spotify desktop confirmation restores the ETA even when history contains the same track", async (t) => {
  let writes = 0;
  const f = await setup(t, [{ entryId: "old", phase: "unknown", uri: URI, uid: "old-uid" }], {
    append: async () => {
      writes++;
      return { ok: false, error: "spotify_delivery_unconfirmed", acknowledgedUid: "late" };
    },
  });
  const queue = {
    status: () => ({ queue: [], counts: { queued: 0 } }),
    playbackStatus: () => ({}),
  };
  const spotify = createPlayer({
    queue,
    context: {
      callCapability: async (_, method) => {
        assert.equal(method, "status");
        return f.provider.status();
      },
    },
  });
  const query = async () =>
    (
      await require("../features/song-request/dist/chat-information")(
        {
          queue,
          spotify,
          preferences: async () => ({ ok: true, player: "spotify" }),
        },
        { command: "songqueue" },
      )
    ).message;
  assert.match(await query(), /no pending/);
  const request = {
    entryId: "new",
    candidate: {
      provider: "spotify",
      providerItemId: URI,
      title: "Requested song",
      durationMs: 180000,
    },
  };
  assert.equal(
    (await f.complete(f.provider.handle("enqueue", request))).error,
    "spotify_delivery_unconfirmed",
  );
  assert.match(await query(), /awaiting player confirmation/);
  f.queue.push(
    { uri: "spotify:track:" + "C".repeat(22), uid: "before", origin: "manual", durationMs: 15000 },
    { uri: URI, uid: "late", origin: "manual" },
    { uri: "spotify:track:" + "D".repeat(22), uid: "after", origin: "manual" },
  );
  await f.worker.step();
  const status = f.provider.status();
  assert.deepEqual(status.queueOrder, ["new"]);
  assert.deepEqual(status.queueGapsMs, [15000, null]);
  assert.equal(status.capacity.queued, 1);
  assert.deepEqual(status.handoffs[0].possibleMatches, []);
  assert.equal(status.handoffs[1].lastError, "");
  const reply = await query();
  assert.match(reply, /1\. Requested song.*~3:15 after resume/);
  assert.doesNotMatch(reply, /review|unavailable|before|after-uid/);
  assert.equal((await f.provider.handle("enqueue", request)).appended, true);
  assert.equal(writes, 1);
});

test("reconnecting desktop times unique Premium requests on the selected device without adopting them", async (t) => {
  const f = await setup(t);
  const remote = {
    deviceId: "desktop-a",
    ready: true,
    queueOrder: ["premium"],
    handoffs: [{ phase: "appended", entryId: "premium", uri: URI }],
  };
  f.queue.push({ uri: URI, uid: "native-copy", origin: "manual", durationMs: 120000 });
  await f.worker.step();
  assert.deepEqual(f.provider.status(remote).queueOrder, ["premium"]);
  assert.deepEqual(f.provider.status(remote).handoffs, []);
  assert.deepEqual(f.provider.status({ ...remote, deviceId: "elsewhere" }).queueOrder, []);
  assert.deepEqual(f.provider.status({ ...remote, ready: false }).queueOrder, []);
  f.queue.push({ uri: URI, uid: "personal", origin: "manual", durationMs: 120000 });
  await f.worker.step();
  assert.deepEqual(f.provider.status(remote).queueOrder, []);
});
