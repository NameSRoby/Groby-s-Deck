/** Clear app owned Spotify requests immediately and clean up their native copies. */
module.exports = function createSpotifyClear({
  queue,
  provider,
  changed,
  entries,
  waitForDelivery,
  holdAdmissions,
}) {
  return function clear(nativeWaiting) {
    // Holding invalidates any submit already waiting on provider status. The
    // local reset can happen now; an in-flight append is cleaned up afterward.
    const release = holdAdmissions();
    try {
      const targets = entries().map((row) => row.id);
      const removed = [];
      for (const entryId of targets) {
        const result = queue.moderate({ action: "remove", entryId });
        if (result.ok) {
          removed.push(entryId);
          changed(result);
        }
      }
      const pending = new Set([...removed, ...nativeWaiting]);
      if (pending.size === 0) return { ok: true, code: "removed", removed: 0 };
      // Do not flood the desktop bridge. Its individual calls are time limited.
      const deadline = Date.now() + 20000;
      void Promise.resolve()
        .then(waitForDelivery)
        .then(async () => {
          for (const entryId of pending) {
            if (Date.now() >= deadline) break;
            try {
              await provider("remove", { entryId, queuedOnly: true });
            } catch {}
          }
        })
        .catch(() => {});
      return { ok: true, code: "removed", removed: removed.length, nativeCleanup: "pending" };
    } finally {
      release();
    }
  };
};
