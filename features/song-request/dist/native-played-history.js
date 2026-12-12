/** A queue receipt proves identity. The desktop timeline supplies evidence of completion. */
module.exports = function nativePlayedHistory(save) {
  const active = new Map();
  const completed = new Map();
  const titleKey = (value) =>
    String(value || "")
      .normalize("NFKC")
      .trim()
      .toLowerCase();
  return function observe(observation, status, receipt) {
    const { provider, positionMs, durationMs } = observation;
    const currentUid = status.current?.uid;
    const previous = active.get(provider);
    const at = Number(observation.observedAt) || Date.now();
    if (previous && at < previous.at) return;
    if (!status.connected) {
      active.delete(provider);
      completed.delete(provider);
      return;
    }
    if (previous && (previous.uid !== currentUid || observation.available === false)) {
      active.delete(provider);
      const elapsed = at - previous.at;
      const retired = status.handoffs?.find((row) => row.uid === previous.uid);
      if (
        previous.remaining <= 2000 &&
        elapsed >= previous.remaining &&
        elapsed <= 12000 &&
        retired?.phase === "finished" &&
        !retired.moderated
      ) {
        save(previous.entry, previous.at + previous.remaining);
        completed.set(provider, previous.uid);
      }
    }
    if (!currentUid || observation.available === false) return;
    if (completed.get(provider) === currentUid) return;
    completed.delete(provider);
    const track = receipt?.candidate || receipt;
    if (!track?.title || titleKey(observation.title) !== titleKey(track.title)) return;
    if (
      !["playing", "stopped"].includes(observation.status) ||
      !Number.isFinite(positionMs) ||
      !Number.isFinite(durationMs) ||
      durationMs <= 0 ||
      positionMs <= 0 ||
      positionMs > durationMs ||
      (track.durationMs && Math.abs(track.durationMs - durationMs) > 5000)
    ) {
      active.delete(provider);
      return;
    }
    const entry = {
      candidate: {
        provider,
        providerItemId: track.providerItemId || receipt.trackId,
        title: track.title,
        artists: track.artists || observation.artists,
        durationMs,
      },
    };
    if (observation.status === "stopped") {
      active.delete(provider);
      const elapsed = at - previous?.at;
      if (
        previous?.uid === currentUid &&
        positionMs === durationMs &&
        !receipt.moderated &&
        receipt.phase !== "removed" &&
        previous.remaining <= 2000 &&
        elapsed >= previous.remaining &&
        elapsed <= 12000
      ) {
        save(entry, previous.at + previous.remaining);
        completed.set(provider, currentUid);
      }
      return;
    }
    active.set(provider, { uid: currentUid, at, remaining: durationMs - positionMs, entry });
  };
};
