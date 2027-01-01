const { text, count } = require("./twitch-event-snapshots");
const groups = [
  [
    ["local.obs.scene.*"],
    [
      ["obs.scene", "OBS scene"],
      ["obs.previous", "Previous OBS scene"],
      ["obs.next", "Next OBS scene"],
    ],
  ],
  [
    ["local.song.started", "local.song.failed"],
    [
      ["song.title", "Requested song"],
      ["song.requester", "Song requester"],
    ],
  ],
  [
    ["local.overlay.wheel-landed", "local.overlay.vote-closed"],
    [["overlay.winner", "Overlay winner"]],
  ],
  [
    ["local.overlay.vote-closed"],
    [
      ["overlay.result", "Vote result"],
      ["overlay.votes", "Total votes", "number"],
      ["overlay.tie", "Vote tied", "boolean"],
      ["overlay.challenge", "Viewer challenge", "boolean"],
    ],
  ],
  [["local.overlay.pair-matched"], [["overlay.pairs", "Pairs matched", "number"]]],
  [
    ["local.milestone.crossed"],
    [
      ["milestone.previous", "Previous milestone value", "number"],
      ["milestone.current", "Current milestone value", "number"],
      ["milestone.threshold", "Milestone threshold", "number"],
    ],
  ],
];
function values(type, event) {
  if (!type.startsWith("local.")) return {};
  switch (type.split(".")[1]) {
    case "obs":
      return {
        "obs.scene": text(event.scene),
        "obs.previous": text(event.previous_scene),
        "obs.next": text(event.next_scene),
      };
    case "song":
      return { "song.title": text(event.title, 200), "song.requester": text(event.requester) };
    case "overlay":
      return {
        "overlay.winner": text(event.winner),
        "overlay.result": text(event.status),
        "overlay.votes": count(event.votes),
        "overlay.tie": typeof event.tied === "boolean" ? event.tied : undefined,
        "overlay.challenge": typeof event.challenge === "boolean" ? event.challenge : undefined,
        "overlay.pairs": count(event.pairs),
      };
    case "milestone":
      return {
        "milestone.previous": Number.isFinite(event.previous) ? event.previous : undefined,
        "milestone.current": Number.isFinite(event.current) ? event.current : undefined,
        "milestone.threshold": Number.isFinite(event.threshold) ? event.threshold : undefined,
      };
    default:
      return {};
  }
}
module.exports = { groups, values };
