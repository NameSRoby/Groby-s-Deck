/** Validate native receipts before completing the pending command. */
module.exports = function completeCommand({ input, command, finish, fail, candidateFrom }) {
  const reasons = [
    "tidal_track_not_playable",
    "tidal_duration_invalid",
    "tidal_local_queue_required",
    "tidal_initialized_queue_required",
    "tidal_already_in_native_queue",
    "tidal_append_unconfirmed",
    "tidal_command_expired",
    "tidal_hooks_unavailable",
    "tidal_metadata_timeout",
    "tidal_metadata_failed",
    "tidal_cloud_queue_required",
    "tidal_native_queue_full",
    "tidal_remove_invalid",
    "tidal_remove_unavailable",
    "tidal_remove_unconfirmed",
    "tidal_block_unavailable",
    "tidal_current_changed",
    "tidal_volume_invalid",
    "tidal_volume_unavailable",
    "tidal_volume_unconfirmed",
  ];
  let result = fail(reasons.includes(input.error) ? input.error : "tidal_companion_rejected");
  if (input.ok !== true && input.writeAttempted === false) result.writeAttempted = false;
  if (input.ok === true && command.kind === "dislike") {
    if (input.blocked === true && input.trackId === command.trackId)
      result = { ok: true, blocked: true };
  } else if (input.ok === true && command.kind === "volume") {
    if (input.percent !== command.percent) return fail("tidal_volume_unconfirmed");
    result = { ok: true, percent: command.percent };
  } else if (input.ok === true && command.kind === "resolve") {
    const candidate = candidateFrom(input.candidate, command.trackId);
    if (!candidate) return finish(input.id, fail("tidal_metadata_invalid"));
    result = { ok: true, candidate };
  } else if (input.ok === true && command.kind === "append") {
    if (input.appended !== true || !/^[A-Za-z0-9_-]{1,160}$/.test(input.uid || ""))
      return fail("tidal_append_unconfirmed");
    result = { ok: true, appended: true, uid: input.uid };
  } else if (input.ok === true && command.kind === "remove") {
    if (
      input.removed !== true ||
      !Array.isArray(input.uids) ||
      input.uids.length !== command.targets.length ||
      command.targets.some((row) => !input.uids.includes(row.uid))
    )
      return fail("tidal_remove_unconfirmed");
    result = { ok: true, removed: command.targets.length };
  }
  return finish(input.id, result);
};
