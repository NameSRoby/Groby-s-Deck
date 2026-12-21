const test = require("node:test");
const assert = require("node:assert/strict");
const createStore = require("../features/song-request/dist/playlist-transfer-store");
const createTransfers = require("../features/song-request/dist/playlist-transfers");

const id = "aaaaaaaa-1111-2222-3333-444444444444";
const index = "playlist-transfer-v1";
const rows = (value) =>
  Array.from({ length: 6 }, () => ({ selected: null, choices: [], label: value }));
function fixture() {
  const initial = rows("old");
  const files = new Map([
    [index, { version: 1, id, count: 6, state: "review", revision: 1 }],
    ["transfer-" + id + "-0", initial.slice(0, 5)],
    ["transfer-" + id + "-1", initial.slice(5)],
  ]);
  const context = {
    async callCapability(cap, method, { key, value }) {
      assert.equal(cap, "ravelink.storage.v1");
      if (method === "get")
        return { found: files.has(key), value: structuredClone(files.get(key)) };
      if (method === "remove") {
        files.delete(key);
        return { ok: true };
      }
      assert.equal(method, "set");
      if (context.reject === key) return { ok: false, error: "storage_quota_exceeded" };
      files.set(key, structuredClone(value));
      if (context.lose === key) throw Error("lost acknowledgement");
      return { ok: true };
    },
  };
  return { files, context };
}

test("transfer commit either restores the old pages or exposes the complete new revision", async () => {
  for (const failure of ["transfer-" + id + "-0-b", "transfer-" + id + "-1-b", index, "lost"]) {
    const { context } = fixture();
    const store = createStore(context),
      { job } = await store.load();
    if (failure === "lost") context.lose = index;
    else context.reject = failure;
    await assert.rejects(store.save(job, rows("new")), /transfer_recovery_required/);
    assert.equal(job.revision, 1);
    const restored = await createStore(context).load();
    assert.equal(restored.job.revision, failure === "lost" ? 2 : 1);
    assert.deepEqual(restored.rows, rows(failure === "lost" ? "new" : "old"));
  }
});

test("transfer pages switch slots independently and survive restart and another edit", async () => {
  const { context } = fixture();
  for (const label of ["first", "second"]) {
    const store = createStore(context),
      { job, rows: loaded } = await store.load();
    loaded[5].label = label;
    await store.page(job, loaded, 5);
    await store.index(job);
    const check = await createStore(context).load();
    assert.equal(check.rows[0].label, "old");
    assert.equal(check.rows[5].label, label);
  }
});

test("damaged transfer pages block replacement until an explicit retry and keep write intent uncertain", async (t) => {
  const { context, files } = fixture();
  const key = "transfer-" + id + "-1",
    page = files.get(key);
  files.get(index).intent = "append";
  files.delete(key);
  const transfer = createTransfers({ context, library: {} });
  t.after(() => transfer.stop());
  await transfer.load();
  for (const action of ["status", "upload_begin", "retry_load"]) {
    assert.deepEqual(await transfer.handle({ action }), {
      ok: false,
      code: "transfer_recovery_required",
    });
  }
  files.set(key, page);
  const recovered = await transfer.handle({ action: "retry_load" });
  assert.equal(recovered.job.id, id);
  assert.equal(recovered.job.state, "uncertain");
  assert.equal(recovered.job.intent, "append");
  assert.equal(recovered.job.pageSlots, undefined);
});

test("a failed row edit cannot be published by a later command", async (t) => {
  const { context } = fixture();
  const transfer = createTransfers({ context, library: {} });
  t.after(() => transfer.stop());
  await transfer.load();
  context.reject = index;
  assert.equal(
    (await transfer.handle({ action: "choose", jobId: id, index: 0, choice: -1 })).ok,
    false,
  );
  assert.equal((await transfer.handle({ action: "status" })).code, "transfer_recovery_required");
  const retry = await transfer.handle({ action: "retry_load" });
  assert.equal(retry.job.revision, 1);
  assert.equal(retry.rows[0].manuallyReviewed, undefined);
});

test("temporary read failures and malformed pages preserve the saved job for retry", async (t) => {
  for (const failure of ["timeout", "damaged", "wrong-size", "bad-slots"]) {
    const { context, files } = fixture();
    const call = context.callCapability,
      key = "transfer-" + id + "-0";
    context.callCapability = async (...args) => {
      const reply = await call(...args);
      if (args[1] === "get" && args[2].key === key) {
        if (failure === "timeout") throw Error("timeout");
        if (failure === "damaged") reply.value[0] = null;
        if (failure === "wrong-size") reply.value.pop();
      }
      if (args[2].key === index && failure === "bad-slots") reply.value.pageSlots = "0X";
      return reply;
    };
    const transfer = createTransfers({ context, library: {} });
    t.after(() => transfer.stop());
    await transfer.load();
    assert.equal((await transfer.handle({ action: "status" })).code, "transfer_recovery_required");
    assert.equal(files.get(index).id, id);
    context.callCapability = call;
    const result = await transfer.handle({ action: "retry_load" });
    assert.equal(result.job.id, id);
    assert.equal(result.job.revision, 1);
  }
});

test("source rows can be restored while invalid choices leave the review unchanged", async (t) => {
  const { context, files } = fixture();
  files.get(index).kind = "local";
  files.get("transfer-" + id + "-0")[0].track = {};
  const transfer = createTransfers({ context, library: {} });
  t.after(() => transfer.stop());
  await transfer.load();
  const choose = (choice) => transfer.handle({ action: "choose", jobId: id, index: 0, choice });
  assert.equal((await transfer.handle({ action: "status" })).job.valid, 1);
  assert.equal((await choose(-1)).job.valid, 0);
  assert.equal((await choose(0)).job.valid, 1);
  assert.equal((await choose(3)).code, "transfer_row_invalid");
  assert.equal((await transfer.handle({ action: "status" })).job.revision, 3);
});

test("ten thousand rows load through bounded frames and still reject a damaged batch", async () => {
  const send = require("../src/capabilities/feature-platform/host/transfer-pages");
  const manifest = { id: "song-request" };
  let calls = 0,
    broken = false;
  const storage = {
    get: async (_manifest, key) => {
      const first = Number(key.split("-").pop()) * 5;
      return {
        ok: true,
        found: true,
        value: Array.from({ length: 5 }, (_, i) =>
          broken && first === 125 ? null : { index: first + i, title: "Song", choices: [] },
        ),
      };
    },
  };
  const store = createStore({
    async callCapability(_cap, method, input) {
      calls++;
      if (input.key === index)
        return {
          found: true,
          pageBatch: 1,
          value: { version: 1, id, count: 10000, state: "review" },
        };
      assert.equal(method, "pages");
      const result = await send(storage, manifest, input);
      assert.ok(Buffer.byteLength(JSON.stringify(result)) < 60000);
      return result;
    },
  });
  const result = await store.load();
  assert.equal(result.rows.length, 10000);
  assert.ok(result.rows.every((row, i) => row.index === i));
  assert.equal(calls, 64);
  broken = true;
  await assert.rejects(store.load(), /transfer_storage_invalid/);
  assert.equal(store.failed, true);
});
test("batched page staging keeps committed slots intact across partial failures and lost replies", async (t) => {
  const fs = require("node:fs"),
    path = require("node:path"),
    os = require("node:os");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "groby-pages-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const storage = require("../src/shared/storage/quota-json-storage")({
    dataRoot: root,
    maximumKeys: 8192,
  });
  const send = require("../src/capabilities/feature-platform/host/transfer-pages");
  const manifest = {
    id: "song-request",
    permissions: { storage: true },
    resources: { storageBytes: 8388608 },
  };
  const keys = Array.from({ length: 4 }, (_, i) => "transfer-" + id + "-" + i);
  const job = { version: 1, id, count: 20, state: "review" };
  const tracks = (label) => Array.from({ length: 20 }, (_, i) => ({ label, number: i }));
  let failure = "";
  const context = {
    async callCapability(_cap, method, input) {
      if (method === "pages") {
        if (input.operation === "stage" && failure === "partial") {
          await storage.stage(manifest, input.entries.slice(0, 1));
          throw Error("disconnected");
        }
        return send(storage, manifest, input);
      }
      const result = await storage[method](manifest, input.key, input.value);
      if (method === "set" && input.key === index && failure === "lost") throw Error("lost reply");
      return { ...result, pageBatch: 1 };
    },
  };
  const store = createStore(context);
  assert.equal(await store.load(), null);
  await store.save(job, tracks("before"));
  failure = "partial";
  await assert.rejects(store.save(job, tracks("partial")), /recovery_required/);
  assert.deepEqual((await store.load()).rows, tracks("before"));
  failure = "lost";
  await assert.rejects(store.save(job, tracks("after")), /recovery_required/);
  assert.deepEqual((await store.load()).rows, tracks("after"));
  const duplicate = await send(storage, manifest, {
    operation: "remove",
    entries: [keys[0], keys[0]],
  });
  assert.equal(duplicate.ok, false);
  assert.equal(
    (await send(storage, manifest, { operation: "remove", entries: [index] })).ok,
    false,
  );
  assert.equal(
    (await send(storage, { ...manifest, id: "unrelated" }, { operation: "read", entries: keys }))
      .ok,
    false,
  );
});

test("batch negotiation respects the host limit and falls back for large legacy pages", async () => {
  const { dispatch } = require("../src/capabilities/feature-platform/host/transfer-pages");
  const manifest = { id: "song-request", resources: { ipcFrameBytes: 65536 } };
  const large = Array.from({ length: 5 }, () => ({ title: "x".repeat(11500) }));
  const small = Array.from({ length: 5 }, () => ({ title: "y" }));
  const storage = {
    get: async (_, key) => ({
      ok: true,
      found: true,
      value: key === index ? { version: 1, id, count: 10 } : key.endsWith("-0") ? large : small,
    }),
  };
  const smaller = { ...manifest, resources: { ipcFrameBytes: 32000 } };
  assert.equal((await dispatch(storage, smaller, "get", { key: index })).pageBatch, undefined);
  const calls = [];
  const store = createStore({
    callCapability(_, method, payload) {
      calls.push(method);
      return dispatch(storage, manifest, method, payload);
    },
  });
  assert.deepEqual((await store.load()).rows, [...large, ...small]);
  assert.deepEqual(calls, ["get", "pages", "get", "get"]);
});
