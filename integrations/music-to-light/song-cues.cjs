/** Resolve one look at an elapsed position. A seek never queues crossed cues. */
const invalid = () =>
  Object.assign(Error("invalid_music_song_cues"), { code: "invalid_music_song_cues" });
function validateCues(cues = []) {
  if (!Array.isArray(cues) || cues.length > 12) throw invalid();
  const positions = new Set();
  return cues
    .map((cue) => {
      if (
        !cue ||
        typeof cue !== "object" ||
        Object.keys(cue).some((key) => key !== "atMs" && key !== "effectId") ||
        !Number.isInteger(cue.atMs) ||
        cue.atMs < 0 ||
        cue.atMs > 86400000 ||
        positions.has(cue.atMs) ||
        typeof cue.effectId !== "string" ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(cue.effectId)
      )
        throw invalid();
      positions.add(cue.atMs);
      return { atMs: cue.atMs, effectId: cue.effectId };
    })
    .sort((a, b) => a.atMs - b.atMs);
}

function variationAt(cues, clock) {
  if (
    !clock ||
    !["playing", "paused"].includes(clock.status) ||
    !Number.isFinite(clock.duration) ||
    clock.duration <= 0 ||
    !Number.isFinite(clock.position) ||
    clock.position < 0
  )
    return null;
  const cue = cues.findLast(({ atMs }) => atMs <= clock.position && atMs < clock.duration);
  return cue?.effectId || null;
}

module.exports = { validateCues, variationAt };
