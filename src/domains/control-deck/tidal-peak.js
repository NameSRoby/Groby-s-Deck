/** Read only the active TIDAL app meter, never a microphone or the system mix. */
module.exports = function tidalPeak(
  status,
  probe = require("../../../integrations/music-to-light/probe.cjs"),
) {
  let next = 0;
  return async (input, caller) => {
    const unavailable = { ok: false };
    if (caller.featureId !== "song-request" || !input?.trackId || Date.now() < next)
      return unavailable;
    const valid = () => {
      const state = status();
      return (
        state?.connected &&
        state.volumeAvailable &&
        String(state.current?.trackId) === String(input.trackId)
      );
    };
    if (!valid()) return unavailable;
    next = Date.now() + 1400;
    try {
      const { sources } = await probe.applicationCatalog();
      const matches = sources.filter(
        (row) =>
          row.kind === "application" && row.active && /^tidal(?:player)?\.exe$/i.test(row.label),
      );
      if (matches.length !== 1 || !valid() || !Number.isFinite(matches[0].peak)) return unavailable;
      return { ok: true, peak: matches[0].peak };
    } catch {
      return unavailable;
    }
  };
};
