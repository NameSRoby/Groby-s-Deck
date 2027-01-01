const { createHash } = require("node:crypto");
exports.PLAYBACK_SOURCES = Object.freeze([
  "auto",
  "youtube",
  "soundcloud",
  "tidal",
  "spotify",
  "apple-music",
]);
exports.clonePlayback = (value) => {
  if (!value) return null;
  const out = { ...value };
  out.candidate &&= { ...out.candidate, artists: [...out.candidate.artists] };
  delete out.leaseId;
  return out;
};

function transition(playback, terminal) {
  if (playback.origin !== "queue") return {};
  return {
    automationTransition: {
      request_id: playback.requestId || playback.entryId,
      attempt_id: createHash("sha256").update(playback.leaseId).digest("hex").slice(0, 32),
      title: playback.candidate.title,
      requester: playback.requesterLabel,
      ...(terminal === undefined ? {} : { drained: terminal }),
    },
  };
}

exports.transition = transition;
exports.playbackLoad = (playback, revision) => ({
  ok: true,
  code: "load",
  ...transition(playback),
  action: {
    leaseId: playback.leaseId,
    entryId: playback.entryId,
    origin: playback.origin,
    candidate: exports.clonePlayback(playback).candidate,
  },
  revision,
});
