/**
 * Stable-identity playlist review pages.
 * Sorted/filtered views display original row indices so edits target the correct
 * occurrence. Ordinary pages must not clone the full source; only the five returned
 * rows need copies. Automatic acceptance preserves explicit manual review decisions.
 */
const score = (row) => row.selected?.score ?? row.choices?.[0]?.score ?? 0;
function order(rows, input) {
  // Keep the ordinary page O(page size): polling must not clone every track in
  // a 10,000-row transfer. Filtered views carry indices, preserving edit identity
  // even when scores reorder the displayed rows. Only returned rows are copied.
  let indices = null;
  const threshold = input.threshold ?? 95;
  if (["needs_review", "unmatched", "weakest"].includes(input.review)) {
    indices = [];
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      if (input.review === "needs_review" && row.selected && score(row) >= threshold) continue;
      if (input.review === "unmatched" && row.choices?.length) continue;
      indices.push(index);
    }
    if (input.review !== "unmatched")
      indices.sort((a, b) => score(rows[a]) - score(rows[b]) || a - b);
  }
  return indices;
}
function page(rows, input, indices) {
  const total = indices ? indices.length : rows.length;
  const offset = Math.max(0, Math.min(total, Math.trunc(Number(input.offset) || 0)));
  const pageRows = [];
  for (let cursor = offset; cursor < Math.min(total, offset + 5); cursor++) {
    const index = indices ? indices[cursor] : cursor;
    pageRows.push({ ...rows[index], index });
  }
  return {
    rows: pageRows,
    page: { offset, total, hasMore: offset + 5 < total },
  };
}
exports.page = (rows, input = {}) => page(rows, input, order(rows, input));

// One summary and at most one sorted index per current row set. Original
// occurrence IDs stay stable. New offsets only copy the five displayed rows.
exports.createView = () => {
  const views = new WeakMap();
  return (rows, version, input) => {
    let view = views.get(rows);
    if (!view || version !== view.version) {
      let selected = 0,
        valid = 0;
      for (const row of rows) {
        if (row.selected) selected++;
        if (row.track && row.include !== false) valid++;
      }
      view = { version, selected, valid, indices: null };
      views.set(rows, view);
    }
    const threshold = input.review === "needs_review" ? (input.threshold ?? 95) : null;
    if (view.review !== input.review || view.threshold !== threshold) {
      view.indices = order(rows, input);
      view.review = input.review;
      view.threshold = threshold;
    }
    return { selected: view.selected, valid: view.valid, ...page(rows, input, view.indices) };
  };
};
exports.accept = (rows, threshold = 95) => {
  if (!Number.isInteger(threshold) || threshold < 50 || threshold > 100)
    throw new Error("transfer_threshold_invalid");
  for (const row of rows)
    if (!row.manuallyReviewed && row.include !== false)
      row.selected =
        row.choices[0]?.score >= threshold && row.choices[0]?.autoSelectable !== false
          ? row.choices[0]
          : null;
};
