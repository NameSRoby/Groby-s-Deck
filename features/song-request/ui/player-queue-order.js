/* exported orderPlayerQueue */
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
