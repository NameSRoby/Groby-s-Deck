/**
 * Playlist transfer plan.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#playlist-transfers-and-uncertain-writes
 */
const { text } = require("./portable-track");
module.exports = function plan(rows, options = {}, includeTracks = true) {
  const mode = options.groupBy || "single",
    size = Math.max(1, Math.min(10000, Number(options.splitSize) || 500));
  if (mode === "favorites") {
    const selected = rows.filter((row) => row.selected).map((row) => row.selected);
    const provider = selected[0]?.provider;
    if (
      !["tidal", "spotify"].includes(provider) ||
      selected.some((track) => track.provider !== provider || !track.providerItemId)
    )
      throw Error("transfer_review_required");
    return [
      {
        name: provider === "spotify" ? "Liked Songs" : "My Tracks",
        ids: [...new Set(selected.map((track) => track.providerItemId))],
      },
    ];
  }
  if (!["single", "playlist", "size", "artist", "album", "genre"].includes(mode))
    throw new Error("transfer_grouping_invalid");
  const groups = new Map();
  let count = 0;
  for (const row of rows) {
    const selected = row.selected;
    if (!selected) continue;
    const source = row.track?.candidate || selected;
    let label = "";
    if (mode === "artist") label = source.artists?.[0] || "Unknown artist";
    if (mode === "album")
      label = source.album
        ? [source.artists?.[0], source.album].filter(Boolean).join(" - ")
        : "Unknown album";
    if (mode === "genre") label = source.genres?.[0] || "Unknown genre";
    if (mode === "size") label = "Part " + (Math.floor(count / size) + 1);
    if (mode === "playlist")
      label = row.sourcePlaylist?.name || options.name || "Transferred playlist";
    label = text(label, 200);
    const key = mode === "playlist" ? row.sourcePlaylist?.id || label : label;
    if (!groups.has(key))
      groups.set(key, {
        name: text(
          mode === "playlist"
            ? label
            : [options.name || "Transferred playlist", label].filter(Boolean).join(" - "),
          250,
        ),
        ids: [],
        ...(includeTracks && { tracks: [] }),
      });
    const group = groups.get(key);
    group.ids.push(selected.providerItemId);
    count++;
    if (includeTracks) group.tracks.push({ candidate: selected });
    if (groups.size > 100) throw new Error("transfer_group_limit");
  }
  return [...groups.values()];
};
