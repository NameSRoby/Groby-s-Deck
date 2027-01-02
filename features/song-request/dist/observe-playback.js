const { text, integer } = require("./normalized-values");
const { PROVIDER_RE } = require("./queue-snapshot");
module.exports = function observe(observations, now, advance, payload = {}) {
  const provider = text(payload.provider, 40).toLowerCase();
  const sourceId = text(payload.sourceId, 120);
  if (!PROVIDER_RE.test(provider) || !sourceId) return { ok: false, code: "observation_invalid" };
  const key = `${provider}:${sourceId}`;
  if (payload.available === false) observations.delete(key);
  else {
    const title = text(payload.title, 200);
    if (!title) return { ok: false, code: "observation_invalid" };
    observations.set(key, {
      source: "observed",
      provider,
      sourceId,
      available: true,
      title,
      artists: Array.isArray(payload.artists)
        ? payload.artists
            .slice(0, 8)
            .map((value) => text(value, 100))
            .filter(Boolean)
        : [],
      artworkUrl:
        require("./player-artwork").observed(payload.artworkUrl) ||
        (provider === "spotify" ? require("./player-artwork").spotify(payload.artworkUrl) : ""),
      album: text(payload.album, 200),
      status: ["playing", "paused", "stopped"].includes(payload.status)
        ? payload.status
        : "stopped",
      positionMs: integer(payload.positionMs, 0, 86400000, 0),
      durationMs: integer(payload.durationMs, 0, 86400000, 0),
      observedAt: integer(payload.observedAt, 0, Number.MAX_SAFE_INTEGER, Number(now())),
    });
    while (observations.size > 4) observations.delete(observations.keys().next().value);
  }

  return { ok: true, code: "observed", revision: advance() };
};
