function normalized(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function artistName(channel) {
  return String(channel || "")
    .replace(/\s*[-–—]\s*topic\s*$/i, "")
    .replace(/vevo\s*$/i, "")
    .trim();
}

function recordingTitle(title, artist) {
  const withoutFormat = String(title || "")
    .replace(
      /\s*[([]\s*(?:official\s+(?:(?:hd|4k)\s+)?(?:music\s+)?video|official\s+audio|hd|4k)\s*[)\]]\s*$/i,
      "",
    )
    .trim();
  const parts = withoutFormat.split(/\s+[-–—]\s+/);
  if (parts.length > 1 && normalized(parts[0]).replace(/ /g, "") === artist) parts.shift();
  return parts.join(" - ");
}

function recordingQuery(source) {
  const artist = artistName(source?.channel);
  const artistKey = normalized(artist).replace(/ /g, "");
  const title = recordingTitle(source?.title, artistKey);
  const prefix = String(source?.title || "").split(/\s+[-–—]\s+/)[0];
  const searchArtist = normalized(prefix).replace(/ /g, "") === artistKey ? prefix : artist;
  return artist && title && source.durationMs > 0 ? `${searchArtist} ${title}` : "";
}

function recordingMatch(source, candidate) {
  if (candidate.id === source.id || !source.durationMs || !candidate.durationMs) return 0;
  const difference = Math.abs(source.durationMs - candidate.durationMs);
  if (difference > Math.min(8000, Math.max(3000, source.durationMs * 0.035))) return 0;
  const sourceArtist = normalized(artistName(source.channel)).replace(/ /g, "");
  const artist = normalized(artistName(candidate.channel)).replace(/ /g, "");
  const sameChannel = Boolean(source.channelId && source.channelId === candidate.channelId);
  if (!sameChannel && (!artist || sourceArtist !== artist || !candidate.trustedArtist)) return 0;
  const title = normalized(recordingTitle(source.title, sourceArtist));
  if (!title || title !== normalized(recordingTitle(candidate.title, artist))) return 0;
  return (sameChannel ? 3 : 2) - difference / 10000;
}

module.exports = { recordingMatch, recordingQuery };
