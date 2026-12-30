/* exported orderPlayerQueue, renderYoutubeQueue */
function orderPlayerQueue(rows, queueOrder = []) {
  const positions = new Map(queueOrder.map((id, index) => [id, index]));
  const phaseOf = (row) => row.receipt?.phase || row.phase;
  const rank = (row) => {
    const phase = phaseOf(row);
    if (phase === "playing") return 0;
    if (phase === "appended") return 1;
    if (row.pending || phase === "waiting") return 2;
    return 3;
  };
  return [...rows].sort(
    (left, right) =>
      rank(left) - rank(right) ||
      (positions.get(left.id) ?? queueOrder.length) -
        (positions.get(right.id) ?? queueOrder.length),
  );
}

/** Keep expanded moderation controls when YouTube queue rows change. */
function renderYoutubeQueue(state, originalRenderQueue, moderate) {
  const body = $("queue"),
    rows = state.queue || [],
    signature = JSON.stringify([
      state.counts?.queued,
      rows.map(({ id, query, requesterKey, requesterLabel, requesterRole, candidate }) => [
        id,
        query,
        requesterKey,
        requesterLabel,
        requesterRole,
        candidate?.title,
        candidate?.provider,
        candidate?.providerItemId,
      ]),
    ]);
  if (body.dataset.youtubeSignature !== signature) {
    const expanded = new Set(
      [...body.querySelectorAll("[data-queue-moderation][open]")].map(
        (details) => details.dataset.queueModeration,
      ),
    );
    originalRenderQueue(state);
    compactQueueModeration(body, rows, moderate, expanded);
    body.dataset.youtubeSignature = signature;
  }
}
