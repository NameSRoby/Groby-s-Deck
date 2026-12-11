/** Reserve a handoff before sending it. Only confirmed, off-queue history can be retired. */
const HANDOFF_LIMIT = 250;

function reserveHandoff(receipts, row, nativeQueue, persist) {
  const next = new Map(receipts);
  let retired;
  if (!next.has(row.entryId) && next.size >= HANDOFF_LIMIT) {
    const queued = new Set([nativeQueue.currentUid, ...nativeQueue.uids]);
    retired = [...next.values()].find(
      (receipt) => receipt.phase === "finished" && !queued.has(receipt.uid),
    );
    if (!retired) return "tidal_handoff_history_full";
    next.delete(retired.entryId);
  }
  next.set(row.entryId, row);
  try {
    persist(next);
  } catch {
    return "tidal_journal_write_failed";
  }
  if (retired) receipts.delete(retired.entryId);
  receipts.set(row.entryId, row);
  return "";
}

module.exports = { HANDOFF_LIMIT, reserveHandoff };
