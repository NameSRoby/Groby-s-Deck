/**
 * The index is the commit point. Each five-row page has two slots. Write
 * changed pages to the inactive slots before publishing their new selectors.
 * Legacy indexes point to the original (zero) slots. Never overwrite a
 * committed page or delete a possibly committed page after a lost reply.
 */
const INDEX = "playlist-transfer-v1";
const invalid = () => Error("transfer_storage_invalid");
const pause = () => new Promise((resolve) => setTimeout(resolve, 1000));
function pageKey(id, page, slot) {
  return "transfer-" + id + "-" + page + (slot === "1" ? "-b" : "");
}

module.exports = function transferStore(context) {
  let failed = false;
  const dirty = new Map();
  async function call(method, key, value) {
    const reply = await context.callCapability(
      "ravelink.storage.v1",
      method,
      { key, ...(value === undefined ? {} : { value }) },
      { timeoutMs: 5000 },
    );
    if (!reply || reply.ok === false) throw Error("transfer_storage_failed");
    return reply;
  }
  async function cleanup(keys) {
    // Cleanup cannot undo a commit. Future edits reuse the two bounded slots.
    for (let i = 0; i < keys.length; i++) {
      try {
        await call("remove", keys[i]);
      } catch {
        return;
      }
      if (i % 40 === 39) await pause();
    }
  }
  async function load() {
    dirty.clear();
    failed = true;
    const index = await call("get", INDEX);
    if (index.found === false) {
      failed = false;
      return null;
    }
    const job = index.value;
    if (
      !index.found ||
      job?.version !== 1 ||
      !Number.isInteger(job.count) ||
      job.count < 0 ||
      job.count > 10000 ||
      !/^[a-f0-9-]{36}$/.test(job.id)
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
    for (let i = 0; i < length; i++) {
      const stored = await call("get", pageKey(job.id, i, job.pageSlots[i]));
      if (
        !stored.found ||
        !Array.isArray(stored.value) ||
        stored.value.length !== Math.min(5, job.count - i * 5) ||
        stored.value.some((row) => !row || typeof row !== "object" || Array.isArray(row))
      )
        throw invalid();
      rows.push(...stored.value);
      if (i % 80 === 79) await pause();
    }
    failed = false;
    return { job, rows };
  }
  function page(job, rows, offset) {
    const i = Math.floor(offset / 5);
    dirty.set(i, rows.slice(i * 5, i * 5 + 5));
  }
  async function index(job) {
    if (failed) throw Error("transfer_recovery_required");
    const slots = Array.from(job.pageSlots || "");
    const obsolete = [],
      staged = [];
    let publishing = false;
    try {
      for (const [i, rows] of dirty) {
        const previous = slots[i];
        if (previous !== undefined) obsolete.push(pageKey(job.id, i, previous));
        slots[i] = previous === "0" ? "1" : "0";
        const key = pageKey(job.id, i, slots[i]);
        staged.push(key);
        await call("set", key, rows);
        if (staged.length % 80 === 0) await pause();
      }
      const pageSlots = slots.join("");
      if (pageSlots.length !== Math.ceil(job.count / 5)) throw invalid();
      const revision = (job.revision || 0) + 1;
      publishing = true;
      await call("set", INDEX, { ...job, pageSlots, revision });
      Object.assign(job, { pageSlots, revision });
    } catch {
      failed = true;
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
    get failed() {
      return failed;
    },
    async save(job, rows) {
      if (rows.length !== job.count) throw invalid();
      for (let offset = 0; offset < rows.length; offset += 5) page(job, rows, offset);
      await index(job);
    },
    async remove(job) {
      if (!job) return;
      await cleanup(Array.from(job.pageSlots, (slot, i) => pageKey(job.id, i, slot)));
    },
  };
};
