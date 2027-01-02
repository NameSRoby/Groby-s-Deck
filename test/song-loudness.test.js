const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const meter = require("../src/capabilities/feature-platform/providers/song-loudness");
const create = require("../features/song-request/dist/track-volume");
const { createSongQueue } = require("../features/song-request/dist/domain");
function source(pid) {
  return { kind: "application", active: true, pid, id: "process:" + pid + ":3" };
}
function processRow(pid, name, parent = 1) {
  return { pid, parent, created: "3", image: name + ".exe" };
}
test("isolated app selection excludes other WebViews, shared browsers and ambiguous native sources", () => {
  const catalog = {
    sources: [source(2), source(3), source(4)],
    processes: [
      processRow(2, "msedgewebview2", 99),
      processRow(3, "msedgewebview2", 88),
      processRow(4, "Spotify"),
    ],
  };
  assert.equal(meter.selectSource(catalog, "youtube", 99), source(2).id);
  assert.equal(meter.selectSource(catalog, "soundcloud", 11), null);
  assert.equal(meter.selectSource(catalog, "spotify", 99), source(4).id);
  catalog.sources.push(source(5));
  catalog.processes.push(processRow(5, "spotify"));
  assert.equal(meter.selectSource(catalog, "spotify", 99), null);
  assert.equal(meter.selectSource(catalog, "tidal", 99), null);
});
test("TIDAL desktop may render through its separate player, never guess between sessions", () => {
  const catalog = {
    sources: [source(8), source(9)],
    processes: [
      processRow(7, "D:/Apps/Music/TIDAL"),
      processRow(8, "D:/Apps/Music/lib/Renderer", 7),
      processRow(9, "D:/Other/Renderer", 7),
    ],
  };
  assert.equal(meter.selectSource(catalog, "tidal"), source(8).id);
  assert.equal(meter.selectSource(catalog, "spotify"), null);
  catalog.sources.push(source(7));
  assert.equal(meter.selectSource(catalog, "tidal"), null);
  catalog.sources[0].active = false;
  assert.equal(meter.selectSource(catalog, "tidal"), source(7).id);
});
test("gated estimate ignores silence and very quiet passages, averages energy", () => {
  assert.equal(meter.integrated([-80, null]), null);
  assert.equal(meter.integrated([-20, -60, -85]), -20);
  assert.ok(Math.abs(meter.integrated([-20, -14]) + 16.037) < 0.01);
});
test("meter consumes verified blocks and stops capture after a single estimate", async () => {
  const events = new EventEmitter(),
    closed = Promise.withResolvers();
  let stopped = false;
  const api = meter({
    native: {
      applicationCatalog: async () => ({
        sources: [source(2)],
        processes: [processRow(2, "TIDAL")],
      }),
      capture(id, opts) {
        assert.equal(id, source(2).id);
        assert.ok(opts.songMeter);
        return {
          events,
          done: closed.promise,
          stop() {
            stopped = true;
            closed.resolve();
          },
        };
      },
    },
  });
  const input = { provider: "tidal", token: "f".repeat(64) };
  assert.ok(api.sample(input).pending);
  await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < 420; i++)
    events.emit("update", {
      type: "level",
      peak: 0.25,
      lufsBlock: -20,
      discontinuities: 0,
      freshness: { verified: true, maxAgeMs: 1 },
    });
  assert.ok(stopped);
  assert.ok(Math.abs(api.sample(input).lufs + 20) < 0.01);
});
for (const provider of ["spotify", "tidal", "youtube", "soundcloud"]) {
  test(
    "Combined " +
      provider +
      " applies bounded changes and manual volume wins during a delayed sample",
    async (t) => {
      t.mock.timers.enable({ apis: ["Date"], now: 1000 });
      const queue = createSongQueue(),
        pending = Promise.withResolvers(),
        started = Promise.withResolvers();
      queue.configure({ normalization: { enabled: true, target: -14 } });
      queue.moderate({ action: "volume", value: 50 });
      const restored = createSongQueue();
      restored.importSnapshot(queue.exportSnapshot());
      assert.deepEqual(restored.status().normalization, { enabled: true, target: -14 });
      const writes = [];
      const levels = create({
        queue: {
          ...queue,
          playbackStatus: () => ({
            managed: { candidate: { provider, providerItemId: "sample" } },
          }),
        },
        context: {
          async callCapability(cap, method, payload) {
            if (method === "get") return { ok: true };
            if (method === "status")
              return {
                ok: true,
                connected: true,
                volumeAvailable: true,
                current: { trackId: "sample" },
              };
            if (method === "sample") {
              if (payload.stop) return { ok: true };
              started.resolve();
              return pending.promise;
            }
            writes.push(payload);
            return { ok: true };
          },
        },
      });
      const ack = (leaseId, code) =>
        levels.observe(
          {
            method: "acknowledge",
            capability: "song.playback.driver.v1",
            payload: { leaseId, state: code },
          },
          { ok: true, code },
        );
      await ack("first", "started");
      const task = ack("first", "progress");
      await started.promise;
      const manual = {
        capability: "song.queue.admin.v1",
        method: "moderate",
        payload: { action: "volume", value: 65 },
      };
      const wait = levels.before(manual);
      pending.resolve({ ok: true, lufs: -24, peak: 0.2 });
      await wait;
      await task;
      queue.moderate(manual.payload);
      await ack("first", "progress");
      assert.equal(queue.status().volume.control, 65);
      assert.equal(writes.length, 0);
      await ack("second", "started");
      await ack("second", "progress");
      assert.ok(
        queue.status().volume.outputPercent > 26 && queue.status().volume.outputPercent <= 31,
      );
      assert.equal(writes.length, ["spotify", "tidal"].includes(provider) ? 1 : 0);
      await levels.before(manual);
      queue.moderate(manual.payload);
      t.mock.timers.tick(2000);
      await ack("second", "progress");
      assert.equal(queue.status().volume.control, 65);
    },
  );
}

test("source choice is scoped to the provider and cannot follow a recycled PID", async () => {
  const catalog = { sources: [source(2)], processes: [processRow(2, "C:/Private/Audio")] };
  const api = meter({ native: { applicationCatalog: async () => catalog } });
  const ask = (provider, action, choice) => api.setup({ provider, action, choice });
  const list = await ask("spotify", "list");
  assert.equal(list.reason, "source");
  assert.ok(!JSON.stringify(list).includes("Private"));
  const key = list.apps[0].key;
  assert.equal((await ask("spotify", "select", key)).detected, list.apps[0].label);
  assert.equal((await ask("tidal", "list")).choice, "");
  catalog.processes[0].created = "4";
  catalog.sources[0].id = "process:2:4";
  assert.equal((await ask("spotify", "list")).reason, "expired");
  assert.equal((await ask("spotify", "select", key)).ok, false);
  assert.equal((await ask("spotify", "select", "")).choice, "");
});
test("target range survives restore and rejects values outside the controls", () => {
  const queue = createSongQueue();
  for (const target of [-40, -5]) {
    queue.configure({ normalization: { enabled: true, target } });
    const restored = createSongQueue();
    restored.importSnapshot(queue.exportSnapshot());
    assert.equal(restored.status().normalization.target, target);
  }
  for (const target of [-41, -4])
    assert.equal(queue.configure({ normalization: { enabled: true, target } }).ok, false);
});

test("low integer output advances one tick only within boost and peak limits", async () => {
  for (const [peak, expected] of [
    [0.04, 3],
    [0.8, 2],
  ]) {
    const queue = createSongQueue();
    queue.configure({ normalization: { enabled: true, target: -14 } });
    queue.moderate({ action: "volume", value: 5 });
    assert.equal(queue.status().volume.outputPercent, 2);
    const match = require("../features/song-request/dist/loudness")({
      queue,
      nativeHosts: {},
      context: { callCapability: async () => ({ ok: true, lufs: -35, peak }) },
      output: async () => {},
    });
    const row = { provider: "soundcloud", revision: queue.volumeRevision(), saved: null };
    await match.measure(row);
    assert.equal(queue.status().volume.outputPercent, expected);
  }
});
