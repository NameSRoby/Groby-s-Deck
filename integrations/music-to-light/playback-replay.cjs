/** Detect a repeat from consecutive media-clock observations. Ordinary seeks
 * and missing clocks must keep the same playback instance. */
module.exports = function isReplay(previous, current) {
  if (!previous || current.status !== "playing") return false;
  const { positionMs: from, durationMs: duration } = previous;
  const { positionMs: to, durationMs: nextDuration } = current;
  if (
    !Number.isFinite(duration) ||
    duration <= 5500 ||
    !Number.isFinite(nextDuration) ||
    Math.abs(nextDuration - duration) > 1000 ||
    !Number.isFinite(from) ||
    from < duration - 2500 ||
    from > duration + 1000 ||
    !Number.isFinite(to) ||
    to < 0 ||
    to >= 3000 ||
    from - to < 2500
  )
    return false;
  const elapsed = current.observedAt - previous.observedAt;
  if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed > 5000) return false;
  if (previous.status === "ended") return true;
  return (
    previous.status === "playing" && Math.abs(Math.max(0, duration - from) + to - elapsed) <= 750
  );
};
