/** A track lookup is read-only and can retry once inside the original request deadline. */
const retryable = new Set([
  "tidal_metadata_timeout",
  "tidal_metadata_failed",
  "tidal_companion_timeout",
]);

module.exports = ({ now, commandTimeoutMs, request }) => {
  return async (trackId, deadlineAt, signal) => {
    const remaining = () => Math.min(commandTimeoutMs, deadlineAt - now());
    if (signal?.aborted || remaining() <= 0) return { ok: false, error: "tidal_companion_timeout" };

    const result = await request(trackId, remaining());
    if (!retryable.has(result.error) || signal?.aborted || remaining() < 4000) return result;
    return request(trackId, remaining());
  };
};
