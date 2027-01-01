/** Observe the Song Request owner's validated, committed feature events. */
module.exports = ({ getOwner, emit }) => {
  let owner = "",
    queued,
    attempt,
    revision = -1;
  function reset() {
    queued = attempt = undefined;
    revision = -1;
  }
  function observe({ capability, payload }) {
    const currentOwner = getOwner();
    if (owner !== currentOwner) {
      owner = currentOwner;
      reset();
    }
    if (!owner) return;
    if (capability === "song.queue.events.v1") {
      const current = payload.counts?.queued;
      if (!Number.isInteger(current) || current < 0) return;
      const previous = queued;
      queued = current;
      if (
        previous > 0 &&
        current === 0 &&
        !["reward_sync", "ended", "failed", "skipped"].includes(payload.reason)
      )
        emit(owner, "local.song.drained", { previous, current });
      return;
    }
    if (capability !== "song.playback.events.v1") return;
    if (payload.revision < revision) reset();
    revision = payload.revision;
    const { reason, transition } = payload;
    if (reason === "load") {
      if (attempt?.id !== transition?.attempt_id)
        attempt = transition ? { id: transition.attempt_id, started: false } : undefined;
      return;
    }
    if (reason === "replacement_queued") {
      attempt = undefined;
      return;
    }
    if (!transition || attempt?.id !== transition.attempt_id) return;
    if (reason === "started" && !attempt.started) {
      attempt.started = true;
      emit(owner, "local.song.started", transition);
    }
    if (["failed", "ended", "skipped"].includes(reason)) {
      attempt = undefined;
      if (reason === "failed") emit(owner, "local.song.failed", transition);
      if (transition.drained) {
        queued = 0;
        emit(owner, "local.song.drained", { ...transition, previous: 1, current: 0 });
      }
    }
  }
  return { observe, reset };
};
