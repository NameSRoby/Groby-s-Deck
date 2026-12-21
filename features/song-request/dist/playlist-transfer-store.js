// Generated from scripts/lib/playlist-transfer-store.ts. Run node scripts/build-transfer-store.js.
"use strict";
const INDEX = "playlist-transfer-v1";
const invalid = () => Error("transfer_storage_invalid");
function pageKey(id, page, slot) {
  return "transfer-" + id + "-" + page + (slot === "1" ? "-b" : "");
}
// Reserve depth and node headroom for the broker envelope. A page that
// cannot share a frame keeps the original single-key transport.
function complexity(value, depth) {
  if (depth > 11) return Infinity;
  let count = 1;
  if (value && typeof value === "object")
    for (const child of Object.values(value)) count += complexity(child, depth + 1);
  return count;
}
module.exports = function transferStore(context) {
  let recovery = { kind: "ready" };
  let batched = false;
  const dirty = new Map();
  // Leave room for chat and playback in the worker's shared 120-frame,
  // 2 MiB per-second budget. Carry usage across operations and cleanup.
  let started = 0,
    calls = 0,
    bytes = 0;
  async function send(method, payload) {
    const size = Buffer.byteLength(JSON.stringify(payload)) + 512;
    if (calls >= 48 || bytes + size > 720000) {
      const remaining = 1000 - (Date.now() - started);
      if (remaining > 0)
        await new Promise((resolve) => setTimeout(resolve, Math.min(1000, remaining)));
      calls = bytes = 0;
    }
    if (!calls || Date.now() - started >= 1000) {
      started = Date.now();
      calls = bytes = 0;
    }
    calls++;
    bytes += size;
    const reply = await context.callCapability("ravelink.storage.v1", method, payload, {
      timeoutMs: 5000,
    });
    if (!reply || reply.ok === false) throw Error("transfer_storage_failed");
    return reply;
  }
  const pages = (request) => send("pages", request);
  let rowVersion = 0;
  function call(method, key, value) {
    return send(method, { key, ...(value === undefined ? {} : { value }) });
  }
  async function cleanup(keys) {
    // Cleanup cannot undo a commit. Future edits reuse the two bounded slots.
    for (let i = 0; i < keys.length; i += batched ? 32 : 1) {
      try {
        if (batched) await pages({ operation: "remove", entries: keys.slice(i, i + 32) });
        else await call("remove", keys[i]);
      } catch {
        return;
      }
    }
  }
  async function load() {
    recovery = { kind: "loading" };
    try {
      const restored = await restore();
      recovery = { kind: "ready" };
      return restored;
    } catch (error) {
      recovery = { kind: "failed" };
      throw error;
    }
  }
  async function restore() {
    dirty.clear();
    const index = await call("get", INDEX);
    batched = index.pageBatch === 1;
    if (index.found === false) return null;
    const job = index.value;
    if (
      !index.found ||
      job?.version !== 1 ||
      !Number.isInteger(job.count) ||
      job.count < 0 ||
      job.count > 10000 ||
      typeof job.id !== "string" ||
      !/^[a-f0-9-]{36}$/.test(job.id) ||
      (job.revision !== undefined && (!Number.isSafeInteger(job.revision) || job.revision < 0))
    )
      throw invalid();
    const length = Math.ceil(job.count / 5);
    if (job.pageSlots === undefined) job.pageSlots = "0".repeat(length);
    if (
      typeof job.pageSlots !== "string" ||
      job.pageSlots.length !== length ||
      /[^01]/.test(job.pageSlots)
    )
      throw invalid();
    const rows = [];
    const slots = job.pageSlots;
    for (let i = 0; i < length;) {
      const keys = Array.from({ length: Math.min(batched ? 32 : 1, length - i) }, (_, n) =>
        pageKey(job.id, i + n, slots[i + n]),
      );
      let values = [];
      if (batched && keys.length > 1) {
        const result = await pages({ operation: "read", entries: keys });
        if (!Array.isArray(result.pages) || result.pages.length > keys.length) throw invalid();
        values = result.pages;
      }
      if (!values.length) {
        const single = await call("get", keys[0]);
        if (!single.found) throw invalid();
        values = [single.value];
      }
      for (const value of values) {
        if (
          !Array.isArray(value) ||
          value.length !== Math.min(5, job.count - i * 5) ||
          value.some((row) => !row || typeof row !== "object" || Array.isArray(row))
        )
          throw invalid();
        rows.push(...value);
        i++;
      }
    }
    return { job, rows };
  }
  function page(job, rows, offset) {
    // Invalidate review reads immediately, even while the commit is pending.
    rowVersion++;
    const i = Math.floor(offset / 5);
    dirty.set(i, rows.slice(i * 5, i * 5 + 5));
  }
  async function index(job) {
    if (recovery.kind !== "ready") throw Error("transfer_recovery_required");
    const slots = Array.from(job.pageSlots || "");
    const obsolete = [],
      staged = [];
    let publishing = false;
    try {
      let batch = [],
        length = 0,
        nodes = 0;
      const flush = async () => {
        if (!batch.length) return;
        if (batch.length === 1) await call("set", batch[0].key, batch[0].value);
        else await pages({ operation: "stage", entries: batch });
        batch = [];
        length = nodes = 0;
      };
      for (const [i, rows] of dirty) {
        const previous = slots[i];
        if (previous !== undefined) obsolete.push(pageKey(job.id, i, previous));
        slots[i] = previous === "0" ? "1" : "0";
        const key = pageKey(job.id, i, slots[i]);
        staged.push(key);
        if (!batched || dirty.size === 1) {
          await call("set", key, rows);
          continue;
        }
        const entry = { key, value: rows };
        const size = Buffer.byteLength(JSON.stringify(entry)) + 1;
        const count = complexity(rows, 0) + 2;
        if (batch.length === 32 || length + size > 56000 || nodes + count > 4400) await flush();
        batch.push(entry);
        length += size;
        nodes += count;
      }
      await flush();
      const pageSlots = slots.join("");
      if (pageSlots.length !== Math.ceil(job.count / 5)) throw invalid();
      const revision = (job.revision || 0) + 1;
      publishing = true;
      await call("set", INDEX, { ...job, pageSlots, revision });
      Object.assign(job, { pageSlots, revision });
    } catch {
      recovery = { kind: "failed" };
      if (!publishing) await cleanup(staged);
      throw Error("transfer_recovery_required");
    } finally {
      dirty.clear();
    }
    await cleanup(obsolete);
  }
  return {
    load,
    index,
    page,
    get rowVersion() {
      return rowVersion;
    },
    get failed() {
      return recovery.kind === "failed";
    },
    async save(job, rows) {
      if (rows.length !== job.count) throw invalid();
      for (let offset = 0; offset < rows.length; offset += 5) page(job, rows, offset);
      await index(job);
    },
    async remove(job) {
      if (!job) return;
      await cleanup(Array.from(job.pageSlots ?? "", (slot, i) => pageKey(job.id, i, slot)));
    },
  };
};
