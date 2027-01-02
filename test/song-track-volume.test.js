const test = require("node:test");
const assert = require("node:assert/strict");
const create = require("../features/song-request/dist/track-volume");
const { createSongQueue } = require("../features/song-request/dist/domain");
for (const provider of ["spotify", "tidal", "youtube", "soundcloud"]) {
  test(
    provider + " saves explicitly, applies once, survives restart and respects overrides",
    async () => {
      const saved = new Map(),
        outputs = [];
      let song;
      const context = {
        async callCapability(cap, method, payload) {
          if (method === "get") return { ok: true, value: saved.get(payload.key) };
          if (method === "set") {
            saved.set(payload.key, payload.value);
            return { ok: true };
          }
          if (method === "status")
            return { ok: true, connected: true, volumeAvailable: true, current: song };
          outputs.push(payload.value ?? payload.percent);
          return { ok: true };
        },
      };
      const queue = createSongQueue();
      const native = ["spotify", "tidal"].includes(provider);
      const start = () =>
        create({ queue, context, preferences: async () => ({ player: provider }) });
      let levels = start();
      const play = async (uid, id = "123") => {
        song = { uid, trackId: id };
        if (provider === "spotify") song.uri = "spotify:track:" + id;
        if (native)
          return levels.observe(
            {
              method: "status",
              capability:
                provider === "spotify" ? "song.spotify.player.v1" : "song.tidal.experimental.v1",
            },
            { ok: true, connected: true, current: song, volumeAvailable: true },
          );
        const wrapper = {
          ...queue,
          playbackStatus: () => ({ managed: { candidate: { provider, providerItemId: id } } }),
        };
        if (!levels.status() || uid !== last) levels = create({ queue: wrapper, context });
        last = uid;
        return levels.observe(
          {
            method: "acknowledge",
            capability: "song.playback.driver.v1",
            payload: { leaseId: uid },
          },
          { ok: true, code: "started" },
        );
      };
      let last = "";
      await play("one");
      const first = levels.status().token;
      assert.equal(saved.size, 0);
      await levels.save({ token: first, action: "save", level: 35 });
      levels = start();
      await play("two");
      assert.equal(queue.status().volume.control, 35);
      assert.equal(queue.exportSnapshot().volume, 100);
      queue.moderate({ action: "volume", value: 67 });
      await play("two");
      assert.equal(queue.status().volume.control, 67);
      if (native) assert.deepEqual(outputs, [14]);
      await play("three", "456");
      assert.equal(queue.status().volume.control, 67);
      assert.equal((await levels.save({ action: "save", token: first, level: 99 })).ok, false);
      await play("four");
      assert.equal(queue.status().volume.control, 35);
      await levels.save({ action: "forget", token: levels.status().token });
      await play("five");
      assert.equal(queue.status().volume.control, 67);
    },
  );
}

test("unsaved tracks never write gain, including a manual adjustment during a delayed lookup", async () => {
  const queue = createSongQueue(),
    outputs = [];
  let resolve;
  const levels = create({
    queue,
    preferences: async () => ({ player: "tidal" }),
    context: {
      callCapability: async (cap, method, payload) => {
        if (method === "get")
          return new Promise((done) => {
            resolve = () => done({ ok: true, value: new Proxy({}, { get: () => 75 }) });
          });
        outputs.push(payload);
      },
    },
  });
  const play = levels.observe(
    { method: "status", capability: "song.tidal.experimental.v1" },
    { ok: true, connected: true, volumeAvailable: true, current: { uid: "a", trackId: "12" } },
  );
  await new Promise((done) => setImmediate(done));
  queue.moderate({ action: "volume", value: 28 });
  resolve();
  await play;
  assert.deepEqual(outputs, []);
  assert.equal(queue.status().volume.control, 28);
});
test("TIDAL LUFS matching is opt-in, bounded and yields to the slider", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const queue = createSongQueue();
  queue.moderate({ action: "volume", value: 60 });
  const outputs = [];
  let current,
    peak = 0.25,
    reads = 0;
  const status = () => ({ ok: true, connected: true, volumeAvailable: true, current });
  const levels = create({
    queue,
    preferences: async () => ({ player: "tidal" }),
    context: {
      callCapability: async (cap, method, payload) => {
        if (method === "get") return { ok: true };
        if (method === "status") return status();
        if (method === "sample") {
          if (payload.stop) return { ok: true };
          reads++;
          return { ok: true, peak, lufs: peak === 0.25 ? -14 : -12 };
        }
        outputs.push(payload.percent);
        return { ok: true };
      },
    },
  });
  const play = async (id) => {
    current = { uid: id, trackId: id };
    for (let i = 0; i < 8; i++) {
      t.mock.timers.tick(1800);
      await levels.observe(
        { method: "status", capability: "song.tidal.experimental.v1" },
        status(),
      );
    }
  };
  await play("1");
  await play("2");
  assert.equal(reads, 0);
  assert.deepEqual(outputs, []);
  queue.configure({ normalization: { enabled: true, target: -14 } });
  await play("3");
  peak = 0.8;
  await play("4");
  assert.deepEqual(outputs, [20]);
  queue.moderate({ action: "volume", value: 40 });
  await play("4");
  assert.equal(queue.status().volume.control, 40);
  queue.configure({ normalization: { enabled: false, target: -14 } });
  await play("5");
  assert.equal(queue.status().volume.control, 40);
  assert.deepEqual(outputs, [20]);
});
test("only a unique active TIDAL meter can supply a peak", async () => {
  const sources = [{ kind: "application", active: true, label: "TIDALPlayer.exe", peak: 0.4 }];
  const sample = () =>
    require("../src/domains/control-deck/tidal-peak")(
      () => ({ connected: true, volumeAvailable: true, current: { trackId: "42" } }),
      { applicationCatalog: async () => ({ sources }) },
    )({ trackId: "42" }, { featureId: "song-request" });
  assert.deepEqual(await sample(), { ok: true, peak: 0.4 });
  sources.push({ ...sources[0] });
  assert.equal((await sample()).ok, false);
});

test("a confirmed TIDAL mixer change survives a temporary status gap and the next unsaved track", async () => {
  const queue = createSongQueue(),
    outputs = [];
  const levels = create({
    queue,
    preferences: async () => ({ player: "tidal" }),
    context: {
      callCapability: async (cap, method, payload) => {
        if (method === "get") return { ok: true };
        outputs.push(payload);
        return { ok: true };
      },
    },
  });
  const capability = "song.tidal.experimental.v1";
  const status = (uid) =>
    levels.observe(
      { capability, method: "status" },
      { ok: true, connected: !!uid, volumeAvailable: true, current: { uid, trackId: uid } },
    );
  await status("1");
  queue.volumeOverride(70);
  await levels.observe(
    { capability, method: "volume", payload: { percent: 12 } },
    { ok: true, percent: 12 },
  );
  await status(null);
  assert.equal(levels.status(), null);
  await status("1");
  await status("2");
  assert.equal(queue.status().volume.control, 30);
  assert.deepEqual(outputs, []);
});

test("TIDAL at 25 with a 40 percent ceiling leaves consecutive unsaved plays alone", async () => {
  const queue = createSongQueue(),
    outputs = [];
  queue.moderate({ action: "volume", value: 25 });
  const levels = create({
    queue,
    preferences: async () => ({ player: "tidal" }),
    context: {
      callCapability: async (cap, method, payload) => {
        if (method === "get") return { ok: true, value: {} };
        outputs.push({ method, payload });
        return { ok: true };
      },
    },
  });
  for (let n = 0; n < 12; n++) {
    await levels.observe(
      { method: "status", capability: "song.tidal.experimental.v1" },
      {
        ok: true,
        connected: true,
        volumeAvailable: true,
        current: { uid: "play-" + n, trackId: String(n + 1) },
      },
    );
    assert.equal(queue.status().volume.outputPercent, 10);
  }
  assert.deepEqual(outputs, []);
});
