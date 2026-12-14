/** Resolve only a failed embed on its current queue lease. */
module.exports = async function resolveReplacement(request, queue, context) {
  let replacement;
  const source = queue.youtubeReplacementSource(request.payload);
  if (source) {
    try {
      const { catalogPolicy, limits } = queue.status();
      const resolved = await context.callCapability(
        "youtube.catalog.host.v1",
        "resolve",
        {
          query: source.title,
          videoId: source.videoId,
          excludeVideoIds: source.excludeVideoIds,
          replaceOriginal: true,
          policy: { ...catalogPolicy, maxDurationMs: limits.maxDurationMs },
        },
        { timeoutMs: 11000 },
      );
      if (resolved?.ok) replacement = resolved.candidate;
    } catch {
      // The current lease still receives its normal playback failure if catalog lookup fails.
    }
  }
  return replacement;
};
