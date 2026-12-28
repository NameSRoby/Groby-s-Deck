const { text, integer } = require("./normalized-values");
const { requesterKey, requesterRole } = require("./requester-identity");
const PROVIDER_RE = /^[a-z][a-z0-9-]{1,39}$/;
const MAX_YOUTUBE_REPLACEMENTS = 2;
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function stableId(value) {
  let hash = 2166136261;
  for (const codePoint of String(value)) {
    hash ^= codePoint.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function candidateFrom(input, query) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const title = text(source.title || query, 200);
  const artists = Array.isArray(source.artists)
    ? source.artists
        .slice(0, 8)
        .map((value) => text(value, 100))
        .filter(Boolean)
    : [];
  const durationMs = integer(source.durationMs, 0, 86400000, 0);
  const providerItemId = text(
    source.providerItemId || stableId(`${title}\0${artists.join("\0")}`),
    160,
  );
  if (!title || !providerItemId) return null;
  const requestedProvider = text(source.provider || "manual", 40).toLowerCase();
  const provider = PROVIDER_RE.test(requestedProvider) ? requestedProvider : "manual";
  const album = text(source.album, 200);
  const artworkUrl =
    provider === "youtube" && /^[A-Za-z0-9_-]{11}$/.test(providerItemId)
      ? `https://i.ytimg.com/vi/${providerItemId}/hqdefault.jpg`
      : provider === "soundcloud"
        ? require("./player-artwork").soundcloud(source.artworkUrl)
        : provider === "spotify"
          ? require("./player-artwork").spotify(source.artworkUrl)
          : "";
  return Object.freeze({
    provider,
    providerItemId,
    title,
    artists,
    album,
    artworkUrl,
    durationMs,
  });
}

function restoreEntries(snapshot, requestProviders, now, maxQueue) {
  const restored = [];
  for (const row of snapshot.queue.slice(0, maxQueue)) {
    const candidate = candidateFrom(row?.candidate, row?.query);
    const requestId = text(row?.requestId, 160);
    const storedRequester = text(row?.requesterKey || row?.requesterId, 160);
    if (!candidate || !requestId || !storedRequester) continue;
    if (
      requestProviders &&
      (!requestProviders.has(candidate.provider) ||
        (candidate.provider === "youtube" && !/^[A-Za-z0-9_-]{11}$/.test(candidate.providerItemId)))
    )
      continue;
    restored.push({
      id: text(row.id, 160) || `restored_${restored.length + 1}`,
      requestId,
      ...(row.combined === true ? { combined: true } : {}),
      requesterKey: storedRequester.startsWith("req_")
        ? storedRequester
        : requesterKey(storedRequester),
      requesterLabel: text(row.requesterLabel, 80) || "Twitch user",
      requesterRole: requesterRole(row.requesterRole),
      chatNotify: row.chatNotify === true,
      ...(candidate.provider === "youtube" && Array.isArray(row.youtubeFallbackIds)
        ? {
            youtubeFallbackIds: row.youtubeFallbackIds
              .filter((id) => typeof id === "string" && YOUTUBE_ID.test(id))
              .slice(0, MAX_YOUTUBE_REPLACEMENTS),
          }
        : {}),
      query: text(row.query, 500),
      identity: `${candidate.provider}:${candidate.providerItemId}`,
      candidate,
      requestedAt: Number.isFinite(row.requestedAt) ? row.requestedAt : Number(now()),
    });
  }
  return restored;
}
function legacyPlaylist(restored) {
  const playlist = [];
  for (const row of restored)
    if (!playlist.some((item) => item.identity === row.identity)) {
      playlist.push({
        id: `pl_${stableId(row.identity)}`,
        identity: row.identity,
        candidate: row.candidate,
        addedAt: row.requestedAt,
      });
    }
  return playlist;
}
function normalizePlaylist(rows, now) {
  if (!Array.isArray(rows)) return null;
  const seen = new Set();
  return rows
    .map((row, index) => {
      const candidate = candidateFrom(row?.candidate, row?.candidate?.title);
      if (
        !candidate ||
        !(candidate.provider === "youtube"
          ? /^[A-Za-z0-9_-]{11}$/.test(candidate.providerItemId)
          : candidate.provider === "soundcloud" && /^[1-9]\d{0,19}$/.test(candidate.providerItemId))
      )
        return null;
      const identity = `${candidate.provider}:${candidate.providerItemId}`;
      const id =
        /^pl_[A-Za-z0-9_-]{1,64}$/.test(row.id || "") && !seen.has(row.id)
          ? row.id
          : `pl_${stableId(identity + ":" + index)}`;
      seen.add(id);
      return {
        id,
        identity,
        candidate,
        addedAt: Number(row.addedAt) || Number(now()),
      };
    })
    .filter(Boolean);
}
module.exports = {
  normalizePlaylist,
  stableId,
  candidateFrom,
  PROVIDER_RE,
  MAX_YOUTUBE_REPLACEMENTS,
  YOUTUBE_ID,
  restoreEntries,
  legacyPlaylist,
};
