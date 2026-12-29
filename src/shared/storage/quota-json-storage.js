/**
 * Quota-bound JSON storage shared by features and mods.
 * Mutations serialize per workload; otherwise concurrent writes could both admit
 * the same free bytes. Re-inspect filesystem entries for quota and link safety.
 * Host-selected key ceilings and manifest byte grants are independent limits.
 * An atomic rename commits one key; multi-key consistency belongs to its caller.
 */
// [TITLE] Module: capabilities/mod-platform/host/mod-storage-service.js
// [TITLE] Purpose: provide isolated quota-bound JSON state without filesystem access
// [TITLE] Functionality Index:
// [TITLE] - map normalized keys only inside one workload-owned directory
// [TITLE] - reject links and enforce exact serialized-byte quotas
// [TITLE] - serialize atomic mutations and return bounded status metadata

const applicationRoot = require("../fs/application-root");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const KEY_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const DEFAULT_IDENTITY_RE = /^[a-z0-9][a-z0-9.-]{1,63}$/;
const MAX_KEYS = 250;

async function exists(target) {
  try {
    return await fs.promises.lstat(target);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

module.exports = function createQuotaJsonStorage(options = {}) {
  // This is a host policy, never a permission a workload can grant itself.
  // Third-party mods keep the original 250-key ceiling. First-party playlists
  // need more small pages to stay below the IPC frame limit; their total disk
  // bytes remain constrained by the same per-feature storageBytes permission.
  const maximumKeys =
    Number.isInteger(options.maximumKeys) && options.maximumKeys > 0 && options.maximumKeys <= 8192
      ? options.maximumKeys
      : MAX_KEYS;
  const dataRoot = path.resolve(
    String(options.dataRoot || path.join(applicationRoot, "runtime", "mods", "data")),
  );
  const identityPattern =
    options.identityPattern instanceof RegExp ? options.identityPattern : DEFAULT_IDENTITY_RE;
  const invalidIdentityError = String(options.invalidIdentityError || "invalid_workload_id");
  const operations = new Map();

  function serialize(workloadId, task) {
    const previous = operations.get(workloadId) || Promise.resolve();
    const next = previous.then(task, task);
    const tracked = next.catch(() => {});
    operations.set(workloadId, tracked);
    return next.finally(() => {
      if (operations.get(workloadId) === tracked) operations.delete(workloadId);
    });
  }

  function context(manifest) {
    const workloadId = String(manifest?.id || "");
    if (!identityPattern.test(workloadId)) return { ok: false, error: invalidIdentityError };
    if (manifest?.permissions?.storage !== true)
      return { ok: false, error: "storage_permission_denied" };
    const quotaBytes = Math.min(
      8 * 1024 * 1024,
      Math.max(0, Number(manifest?.resources?.storageBytes) || 0),
    );
    if (!quotaBytes) return { ok: false, error: "storage_quota_disabled" };
    return {
      ok: true,
      workloadId,
      root: path.join(dataRoot, workloadId),
      quotaBytes,
    };
  }

  async function inspectRoot(root) {
    const stat = await exists(root);
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink()))
      return { ok: false, error: "storage_root_invalid" };
    return { ok: true, present: Boolean(stat) };
  }

  async function inventory(root, replacing) {
    const checked = await inspectRoot(root);
    if (!checked.ok) return checked;
    // Only status needs an ordered key list. Writes still check every entry.
    const keys = replacing === undefined ? [] : null;
    const result = { ok: true, keys, count: 0, usedBytes: 0 };
    if (!checked.present) return result;
    for (const entry of await fs.promises.readdir(root, {
      withFileTypes: true,
    })) {
      if (entry.isFile() && /^\.[a-z0-9._-]+-\d+-[a-f0-9]+\.tmp$/.test(entry.name)) {
        await fs.promises.rm(path.join(root, entry.name), { force: true });
        continue;
      }
      if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith(".json"))
        return { ok: false, error: "storage_entry_invalid" };
      const stat = await fs.promises.lstat(path.join(root, entry.name));
      if (!stat.isFile() || stat.isSymbolicLink())
        return { ok: false, error: "storage_entry_invalid" };
      result.usedBytes += stat.size;
      const key = entry.name.slice(0, -5);
      if (replacing?.has(key)) replacing.get(key).prior = stat.size;
      if (keys) keys.push(key);
      if (++result.count > maximumKeys) return { ok: false, error: "storage_key_limit" };
    }
    keys?.sort((a, b) => a.localeCompare(b));
    return result;
  }

  async function get(manifest, key) {
    const ctx = context(manifest);
    if (!ctx.ok) return ctx;
    if (!KEY_RE.test(String(key || ""))) return { ok: false, error: "invalid_storage_key" };
    const checked = await inspectRoot(ctx.root);
    if (!checked.ok) return checked;
    const target = path.join(ctx.root, `${key}.json`);
    const stat = await exists(target);
    if (!stat) return { ok: true, found: false, value: null };
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > ctx.quotaBytes)
      return { ok: false, error: "storage_entry_invalid" };
    try {
      return {
        ok: true,
        found: true,
        value: JSON.parse(await fs.promises.readFile(target, "utf8")),
      };
    } catch {
      return { ok: false, error: "storage_value_invalid" };
    }
  }

  function set(manifest, key, value) {
    return stage(manifest, [{ key, value }]);
  }

  // Batches are for inactive playlist slots only. Each rename commits one
  // key. A failed batch must never advance the caller's separate index.
  async function stage(manifest, entries) {
    const ctx = context(manifest);
    if (!ctx.ok) return ctx;
    if (!Array.isArray(entries) || !entries.length || entries.length > 32)
      return { ok: false, error: "storage_batch_invalid" };
    const changes = new Map();
    let size = 0;
    for (const entry of entries) {
      const key = entry?.key;
      if (typeof key !== "string" || !KEY_RE.test(key) || changes.has(key))
        return { ok: false, error: "invalid_storage_key" };
      let bytes;
      try {
        bytes = Buffer.from(JSON.stringify(entry.value), "utf8");
      } catch {
        return { ok: false, error: "storage_value_invalid" };
      }
      size += bytes.length;
      if (size > ctx.quotaBytes) return { ok: false, error: "storage_quota_exceeded" };
      changes.set(key, { bytes, prior: null });
    }
    return serialize(ctx.workloadId, async () => {
      const current = await inventory(ctx.root, changes);
      if (!current.ok) return current;
      let usedBytes = current.usedBytes,
        count = current.count;
      // Apply shrinking replacements first so intermediate states also fit.
      const writes = [...changes].sort(
        ([, a], [, b]) => a.bytes.length - (a.prior ?? 0) - (b.bytes.length - (b.prior ?? 0)),
      );
      for (const [, { bytes, prior }] of writes) {
        usedBytes += bytes.length - (prior ?? 0);
        if (usedBytes > ctx.quotaBytes) return { ok: false, error: "storage_quota_exceeded" };
        if (prior === null && ++count > maximumKeys)
          return { ok: false, error: "storage_key_limit" };
      }
      await fs.promises.mkdir(ctx.root, { recursive: true });
      for (const [key, { bytes }] of writes) {
        const temp = path.join(
          ctx.root,
          "." + key + "-" + process.pid + "-" + crypto.randomBytes(5).toString("hex") + ".tmp",
        );
        try {
          await fs.promises.writeFile(temp, bytes, { flag: "wx", mode: 0o600 });
          await fs.promises.rename(temp, path.join(ctx.root, key + ".json"));
        } catch (error) {
          await fs.promises.rm(temp, { force: true }).catch(() => {});
          throw error;
        }
      }
      return {
        ok: true,
        ...(writes.length === 1 ? { key: writes[0][0] } : {}),
        bytes: size,
        usedBytes,
        quotaBytes: ctx.quotaBytes,
      };
    });
  }

  function remove(manifest, key) {
    const ctx = context(manifest);
    if (!ctx.ok) return Promise.resolve(ctx);
    if (!KEY_RE.test(String(key || "")))
      return Promise.resolve({ ok: false, error: "invalid_storage_key" });
    return serialize(ctx.workloadId, async () => {
      const checked = await inspectRoot(ctx.root);
      if (!checked.ok) return checked;
      const target = path.join(ctx.root, `${key}.json`);
      const stat = await exists(target);
      if (stat && (!stat.isFile() || stat.isSymbolicLink()))
        return { ok: false, error: "storage_entry_invalid" };
      if (stat) await fs.promises.rm(target, { force: true });
      return { ok: true, removed: Boolean(stat) };
    });
  }

  async function status(manifest, input = {}) {
    const ctx = context(manifest);
    if (!ctx.ok) return ctx;
    // Inventory removes abandoned temporary files. Never run it during a commit.
    const current = await serialize(ctx.workloadId, () => inventory(ctx.root));
    // A larger first-party key allowance must not produce an oversized IPC
    // response. Keep the original mod status shape, and page extended inventories.
    const paged = maximumKeys > MAX_KEYS;
    const offset = paged
      ? Math.max(0, Math.min(current.count || 0, Math.trunc(Number(input.offset) || 0)))
      : 0;
    return current.ok
      ? {
          ok: true,
          keys: current.keys.slice(offset, offset + MAX_KEYS),
          ...(paged
            ? {
                page: {
                  offset,
                  total: current.count,
                  hasMore: offset + MAX_KEYS < current.count,
                },
              }
            : {}),
          usedBytes: current.usedBytes,
          quotaBytes: ctx.quotaBytes,
        }
      : current;
  }

  return Object.freeze({ get, remove, set, stage, status });
};
