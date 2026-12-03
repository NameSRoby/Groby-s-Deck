export function initRoomStudioDivider(studio, divider) {
  const key = "ravelink.room.inspectorWidth";
  const grid = divider.parentElement;
  const defaultWidth = 340;
  let width = defaultWidth;
  try {
    width = Number(localStorage.getItem(key)) || defaultWidth;
  } catch {
    // Resizing still works when storage is disabled.
  }
  function resize(value, persist = false) {
    const min = 285;
    const max = Math.min(540, Math.max(min, grid.clientWidth - 360));
    const next = Math.max(min, Math.min(max, value));
    studio.style.setProperty("--room-inspector", `${next}px`);
    divider.setAttribute("aria-valuemin", min);
    divider.setAttribute("aria-valuemax", max);
    divider.setAttribute("aria-valuenow", next);
    if (!persist) return;
    width = next;
    try {
      localStorage.setItem(key, String(width));
    } catch {
      // The current width is already applied.
    }
  }
  divider.onpointerdown = (event) => {
    if (event.button !== 0) return;
    divider.setPointerCapture(event.pointerId);
  };
  divider.onpointermove = (event) => {
    if (divider.hasPointerCapture(event.pointerId))
      resize(Math.round(grid.getBoundingClientRect().right - event.clientX), true);
  };
  divider.onkeydown = (event) => {
    const changes = { ArrowLeft: 24, ArrowRight: -24 };
    if (event.key !== "Home" && !Object.hasOwn(changes, event.key)) return;
    event.preventDefault();
    resize(event.key === "Home" ? defaultWidth : width + changes[event.key], true);
  };
  divider.ondblclick = () => resize(defaultWidth, true);
  const observer = new ResizeObserver(() => {
    if (grid.clientWidth) resize(width);
  });
  observer.observe(grid);
}
