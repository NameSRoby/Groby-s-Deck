function clipTimes(length, span, settings, edge, offset, free) {
  const { start, end } = span;
  const minimum = Math.min(end - start, 0.1);
  const snap = (value) => {
    if (free || !settings.snap) return value;
    const nearest = settings.points.reduce(
      (best, point) => (Math.abs(point - value) < Math.abs(best - value) ? point : best),
      Infinity,
    );
    if (Math.abs(nearest - value) <= settings.tolerance) return nearest;
    return Math.round(value * 10) / 10;
  };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  if (edge === "start") return [clamp(snap(start + offset), 0, end - minimum), end];
  if (edge === "end") return [start, clamp(snap(end + offset), start + minimum, length)];
  const startSnap = snap(start + offset) - start;
  const endSnap = snap(end + offset) - end;
  const delta = clamp(
    Math.abs(startSnap - offset) <= Math.abs(endSnap - offset) ? startSnap : endSnap,
    -start,
    length - end,
  );
  return [start + delta, end + delta];
}

export function bindClipEdit(
  clip,
  { width, length, span, settings, select, place, commit, dragging },
) {
  clip.onpointerdown = (event) => {
    if (event.button !== 0 || event.target.closest(".roomTrackKeyframe")) return;
    const pixels = width();
    if (pixels <= 0) return;
    if (event.shiftKey && !event.target.dataset.edge) {
      select(true);
      return;
    }
    event.stopPropagation();
    const edge = event.target.dataset.edge;
    const origin = event.clientX;
    const range = length();
    const bounds = span();
    let next = [bounds.start, bounds.end];
    let moved = false;
    dragging(true);
    clip.setPointerCapture(event.pointerId);
    clip.onpointermove = (event) => {
      if (!moved && Math.abs(event.clientX - origin) < 3) return;
      moved = true;
      const snap = settings();
      next = clipTimes(
        range,
        bounds,
        { ...snap, tolerance: (8 * range) / pixels },
        edge,
        ((event.clientX - origin) * range) / pixels,
        event.altKey,
      );
      place(...next);
    };
    clip.onpointercancel = () => {
      moved = false;
      place(bounds.start, bounds.end);
    };
    clip.onlostpointercapture = () => {
      dragging(false);
      clip.onpointermove = null;
      if (moved) commit(...next, edge);
      else select(false);
    };
  };
}
