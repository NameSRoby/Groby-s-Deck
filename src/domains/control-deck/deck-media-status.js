/** Public music information only; never forward leases, requester keys or drivers. */
const text = (v, n = 200) =>
  typeof v === "string" ? v.replace(/[\x00-\x1f]/g, " ").slice(0, n) : "";
function track(row) {
  if (!row) return null;
  const item = row.candidate || row;
  if (!item.title) return null;
  const artwork = text(item.artworkUrl, 12288);
  return {
    title: text(item.title),
    artists: (item.artists || []).slice(0, 8).map((v) => text(v, 100)),
    provider: text(item.provider || row.provider, 40),
    artwork:
      /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(artwork) ||
      /^https:\/\/(?:i\.ytimg\.com|i\.scdn\.co|(?:[a-z0-9-]+\.)*sndcdn\.com|resources\.tidal\.com)\//.test(
        artwork,
      )
        ? artwork
        : "",
    requester: text(row.requesterLabel, 80),
    status: row.status,
    positionMs: Math.max(0, Number(row.positionMs) || 0),
    durationMs: Math.max(0, Number(row.durationMs || item.durationMs) || 0),
    observedAt: Number(row.observedAt) || 0,
  };
}
// Native queue admission can precede playback. Keep that request pending until takeover.
function currentRequest(playback) {
  const request = playback?.managed;
  if (request?.combined && request.status === "loading" && playback.primary?.status === "playing")
    return null;
  return request;
}
module.exports = function mediaStatus(state, { limit = 5 } = {}) {
  if (!state) return { available: false, current: null, next: [], queued: null };
  const playback = state.playback || {},
    managed = currentRequest(playback),
    primary = managed?.combined ? managed : playback.primary;
  const native = state.nativeStatus?.current,
    receipts = state.nativeStatus?.handoffs || [];
  let current = track(primary);
  // Attribute a request only when the current playback owner supplies it.
  const receipt = receipts.find((row) => row.entryId === native?.entryId);
  if (
    current &&
    !current.requester &&
    native?.requesterLabel &&
    state.selectedPlayer === current.provider &&
    receipt?.title === current.title
  )
    current.requester = text(native.requesterLabel, 80);
  const rows = state.queue?.queue || [];
  const queue = rows.filter(
    (row) => !row.id || (row.id !== managed?.entryId && row.id !== native?.entryId),
  );
  const nativeNext = (state.nativeStatus?.queueOrder || [])
    .filter((id) => id !== native?.entryId)
    .map((id) => receipts.find((row) => row.entryId === id))
    .filter(Boolean)
    .map((row) => ({ ...row, provider: state.selectedPlayer }));
  const reported = state.nativeStatus?.capacity?.queued,
    incomplete =
      Number.isInteger(reported) && reported > (state.nativeStatus?.queueOrder || []).length;
  return {
    available: true,
    current,
    next: [...nativeNext, ...queue]
      .slice(0, Math.max(1, Math.min(20, limit)))
      .map(track)
      .filter(Boolean),
    nativeQueueIncomplete: incomplete,
    queued:
      Math.max(0, (state.queue?.counts?.queued ?? rows.length) - (rows.length - queue.length)) +
      (Number.isInteger(reported) ? reported : nativeNext.length),
    paused: state.queue?.paused === true,
  };
};

module.exports.currentRequest = currentRequest;

// Fetch one extra row for the active track. Identical read parameters let intake
// controls and widgets share the same request during a refresh.
module.exports.queuePage = (limit = 5) => ({
  limit: Math.min(20, limit) + 1,
  playlistLimit: 1,
  moderationLimit: 1,
});
