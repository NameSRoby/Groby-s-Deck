// Generated from scripts/lib/playlist-transfer-writer.ts. Run node scripts/build-transfer-store.js.
"use strict";
const plan = require("./playlist-transfer-plan");
module.exports = function writer({ provider, save, get }) {
  // Only locked jobs forbid further edits to groups and selected occurrences.
  // Cache IDs, never the source tracks or provider responses.
  const locked = new WeakMap();
  function groups(job, rows) {
    const cached = locked.get(job);
    if (cached) return cached;
    const result = plan(rows, job, false);
    if (job.targetLocked) locked.set(job, result);
    return result;
  }
  function current(job, rows) {
    const group = groups(job, rows)[job.groupIndex ?? 0];
    if (
      !group ||
      !Number.isSafeInteger(job.written) ||
      job.written < 0 ||
      job.written > group.ids.length ||
      (!job.destinationId && job.written !== 0)
    )
      throw Error("transfer_review_required");
    return group;
  }
  const marker = (job) =>
    "Created by Groby’s Deck transfer " +
    job.id +
    (job.groupBy && job.groupBy !== "single" ? " group " + (job.groupIndex || 0) : "");
  const key = (job) =>
    job.id + (job.groupBy && job.groupBy !== "single" ? "-g" + (job.groupIndex || 0) : "");
  const batchSize = (job) => (job.target === "spotify" ? 25 : 50);
  const error = (suffix) =>
    new Error((get().job.target === "spotify" ? "spotify" : "tidal") + "_playlist_" + suffix);
  function nextPage(cursor, seen, limit) {
    if (cursor === undefined || cursor === "") return "";
    if (typeof cursor !== "string" || seen.has(cursor) || seen.size >= limit - 1)
      throw error("reconcile_required");
    seen.add(cursor);
    return cursor;
  }
  async function verifyPrefix(id, expected) {
    const seen = new Set();
    let count = 0;
    let cursor = "",
      revision,
      total;
    do {
      const result = await provider({ action: "read", id, cursor });
      if (!result.ok) throw new Error(result.error);
      if (
        !Array.isArray(result.tracks) ||
        count + result.tracks.length > expected.length ||
        (result.cursor && (result.cursor === cursor || !result.tracks.length))
      )
        throw error("reconcile_required");
      if (seen.size > 0 && (result.total !== total || result.revision !== revision))
        throw error("changed");
      total = result.total;
      revision = result.revision;
      for (const row of result.tracks) {
        if (!row?.providerItemId || row.providerItemId !== expected[count])
          throw error("reconcile_required");
        count++;
      }
      cursor = nextPage(result.cursor, seen, 1000);
    } while (cursor);
    // TIDAL omits totals. When supplied, a missing final page is not proof
    // of a successful append, even if the partial prefix looks correct.
    if (total !== undefined && count !== total) throw error("reconcile_required");
    return count;
  }
  return {
    async step() {
      const { job, rows } = get(),
        group = current(job, rows),
        selected = group.ids;
      if (!job.destinationId) {
        job.intent = "create";
        await save();
        const reply = await provider({
          action: "create",
          name: group.name,
          description: marker(job),
          key: key(job) + "-create",
        });
        if (!reply.ok) {
          if (reply.safeToRetry) job.intent = "";
          throw new Error(reply.error);
        }
        if (typeof reply.id !== "string" || !reply.id.trim()) throw error("write_uncertain");
        job.destinationId = reply.id;
        job.intent = "";
        await save();
      }
      if (job.written < selected.length) {
        job.intent = "append";
        await save();
        const result = await provider({
          action: "append",
          id: job.destinationId,
          ids: selected.slice(job.written, job.written + batchSize(job)),
          key: key(job) + "-" + job.written,
        });
        if (!result.ok) {
          if (result.safeToRetry) job.intent = "";
          throw new Error(result.error);
        }
        job.written = Math.min(selected.length, job.written + batchSize(job));
        job.intent = "";
        await save();
      } else {
        const count = await verifyPrefix(job.destinationId, selected);
        if (count !== selected.length) throw error("reconcile_required");
        job.destinations = job.destinations || [];
        job.destinations.push({
          id: job.destinationId,
          name: group.name,
          count: selected.length,
        });
        if ((job.groupIndex || 0) + 1 < groups(job, rows).length) {
          job.completedWritten = (job.completedWritten || 0) + job.written;
          job.groupIndex = (job.groupIndex || 0) + 1;
          job.destinationId = "";
          job.written = 0;
        } else {
          job.state = "complete";
          job.verified = true;
        }
        await save();
      }
    },
    async reconcile(providedId = "") {
      const { job, rows } = get();
      if (!job.destinationId && job.target === "spotify" && !providedId)
        throw error("destination_required");
      if (!job.destinationId && job.target !== "spotify") {
        let cursor = "";
        const found = [],
          seen = new Set();
        do {
          const reply = await provider({ action: "list", cursor });
          if (!reply.ok) throw new Error(reply.error);
          found.push(...reply.playlists.filter((row) => row.description === marker(job)));
          cursor = nextPage(reply.cursor, seen, 100);
        } while (cursor);
        if (!found.length) {
          job.intent = "";
          job.state = "paused";
          job.resumeState = "writing";
          job.error = "";
          await save();
          return;
        }
        if (found.length !== 1 || typeof found[0].id !== "string" || !found[0].id.trim())
          throw new Error("tidal_playlist_create_review_required");
        job.destinationId = found[0].id;
      }
      const destinationId = job.destinationId || providedId;
      const expected = current(job, rows).ids;
      const count = await verifyPrefix(destinationId, expected);
      if (
        count !== job.written &&
        (job.intent !== "append" ||
          count !== Math.min(expected.length, job.written + batchSize(job)))
      )
        throw error("reconcile_required");
      job.destinationId = destinationId;
      job.written = count;
      job.intent = "";
      job.state = "paused";
      job.error = "";
      await save();
    },
  };
};
