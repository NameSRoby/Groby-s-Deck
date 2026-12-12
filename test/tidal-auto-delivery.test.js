const test = require("node:test");
const assert = require("node:assert/strict");
const createTidal = require("../features/song-request/dist/experimental-tidal");
const { createSongQueue } = require("../features/song-request/dist/domain");

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function idle(handle) {
  for (let i = 0; i < 100; i++) {
    if (!(await handle("status")).delivery.processing) return;
    await tick();
  }
  throw new Error("Delivery worker did not settle");
}
function fixture() {
  const queue = createSongQueue({ requestProviders: ["tidal"] });
  const native = {
    ready: true,
    count: 0,
    writes: [],
    receipts: [],
    concurrent: 0,
    peak: 0,
    version: "0.1.5",
    failure: "",
    changed: 0,
  };
  const context = {
    callCapability: async (_capability, method, payload) => {
      if (method === "status")
        return {
          ok: true,
          enabled: true,
          connected: native.ready,
          ready: native.ready,
          capacity: {
            reported: true,
            queued: native.count,
            available: Math.max(0, 10 - native.count),
            limit: 10,
          },
          handoffs: native.receipts,
        };
      if (method === "manage-companion")
        return { ok: true, installed: true, version: native.version };
      if (method === "resolve")
        return {
          ok: true,
          candidate: {
            provider: "tidal",
            providerItemId: payload.query,
            title: "Song " + payload.query,
            artists: ["Artist"],
            durationMs: 180000,
          },
        };
      if (method === "enqueue") {
        native.concurrent++;
        native.peak = Math.max(native.peak, native.concurrent);
        await tick();
        native.concurrent--;
        native.writes.push(payload);
        if (native.failure) {
          native.receipts.push({ entryId: payload.entryId, phase: "unknown" });
          return { ok: false, error: native.failure };
        }
        assert.ok(native.count < 10);
        native.count++;
        native.receipts.push({
          ...payload,
          phase: "appended",
          uid: "native-" + payload.trackId,
        });
        return { ok: true, appended: true, uid: "native-" + payload.trackId };
      }
      throw new Error("Unexpected method: " + method);
    },
  };
  const handle = createTidal({
    queue,
    context,
    changed: () => native.changed++,
  });
  return {
    queue,
    native,
    handle,
    submit: (id) => handle("submit", { query: String(id), requestId: "request-" + id }),
  };
}

test("idle UI flushes stay quiet while native queue changes notify the player", async (t) => {
  const { native, handle } = fixture();
  t.after(() => handle.stop());
  await handle("flush", {});
  assert.equal(native.changed, 0);
  await handle("flush", { nativeQueueChanged: true });
  assert.equal(native.changed, 1);
  await handle("flush", {});
  assert.equal(native.changed, 1);
});

test("the TIDAL waiting list exposes later requests and clamps removed pages", async (t) => {
  const { queue, native, handle } = fixture();
  t.after(() => handle.stop());
  native.ready = false;
  for (let i = 1; i <= 21; i++) {
    const id = String(i);
    assert.equal(
      queue.submit({
        query: "Song " + id,
        requestId: "request-" + id,
        requesterId: id,
        candidate: {
          provider: "tidal",
          providerItemId: id,
          title: "Song " + id,
          durationMs: 180000,
        },
      }).ok,
      true,
    );
  }
  const last = await handle("status", { offset: 20 });
  assert.equal(last.waiting, 21);
  assert.equal(last.queueOffset, 20);
  assert.deepEqual(
    last.queue.map((entry) => entry.candidate.providerItemId),
    ["21"],
  );
  queue.settle({ entryId: last.queue[0].id, outcome: "removed" });
  const clamped = await handle("status", { offset: 20 });
  assert.equal(clamped.queueOffset, 10);
  assert.equal(clamped.queue.length, 10);
});

test("automatic TIDAL delivery preserves FIFO, attribution and ten slots, then refills without waiting for the playlist", async () => {
  const { native, handle, submit } = fixture();
  for (let i = 1; i <= 12; i++) assert.equal((await submit(i)).ok, true);
  await idle(handle);
  assert.deepEqual(
    native.writes.map((row) => row.trackId),
    Array.from({ length: 10 }, (_, i) => String(i + 1)),
  );
  assert.equal(native.peak, 1);
  assert.equal(native.count, 10);
  assert.equal((await handle("status")).waiting, 2);
  for (const row of native.writes) {
    assert.equal(row.automatic, true);
    assert.equal(row.requesterLabel, "Local TIDAL operator");
    assert.match(row.requesterKey, /^req_[a-f0-9]{64}$/);
  }
  native.count = 8;
  await handle("flush", {});
  await idle(handle);
  assert.deepEqual(
    native.writes.slice(-2).map((row) => row.trackId),
    ["11", "12"],
  );
  assert.equal(native.count, 10);
  assert.equal((await handle("status")).waiting, 0);
  handle.stop();
});

test("requests wait while disconnected and resume together when the companion reconnects", async () => {
  const { native, handle, submit } = fixture();
  native.ready = false;
  await submit(1);
  await submit(2);
  await idle(handle);
  assert.equal(native.writes.length, 0);
  assert.equal((await handle("status")).waiting, 2);
  native.ready = true;
  await handle("flush", {});
  await idle(handle);
  assert.deepEqual(
    native.writes.map((row) => row.trackId),
    ["1", "2"],
  );
  handle.stop();
});

test("uncertain deliveries are held across flushes while later safe requests can proceed", async () => {
  const { native, handle, submit } = fixture();
  native.failure = "tidal_append_unconfirmed";
  await submit(1);
  await idle(handle);
  native.failure = "";
  await submit(2);
  await idle(handle);
  for (let i = 0; i < 3; i++) {
    await handle("flush", {});
    await idle(handle);
  }
  assert.deepEqual(
    native.writes.map((row) => row.trackId),
    ["1", "2"],
  );
  assert.equal((await handle("status")).queue[0].deliveryError, "tidal_append_unconfirmed");
  handle.stop();
});

test("old companions cannot start automatic delivery and shutdown prevents later sends", async () => {
  const { native, handle, submit } = fixture();
  native.version = "0.1.4";
  await submit(1);
  await idle(handle);
  assert.equal(native.writes.length, 0);
  assert.equal((await handle("status")).delivery.lastError, "tidal_companion_update_required");
  handle.stop();
  native.version = "0.1.5";
  await handle("flush", {});
  await idle(handle);
  assert.equal(native.writes.length, 0);
});
