/** Pointer reordering previews the complete layout without saving until drop. */
export function createDeckReorder({ host, enabled, moveButton, note, suppressClick }) {
  let dragCleanup;
  function start(event, button) {
    if (
      !enabled() ||
      event.button !== 0 ||
      event.isPrimary === false ||
      event.target.closest(".deckRemoveButton")
    )
      return;
    dragCleanup?.();
    const capture = event.currentTarget;
    try {
      capture.setPointerCapture(event.pointerId);
    } catch {
      /* Synthetic tests may not own a native pointer. */
    }
    const x = event.clientX,
      y = event.clientY;
    const grid = host.querySelector(".deckGrid");
    const slots = [...grid.children].map((el) => ({
      el,
      rect: el.getBoundingClientRect(),
    }));
    const origin = grid.getBoundingClientRect();
    const tile = capture.closest(".deckTile");
    const from = slots.findIndex((slot) => slot.el === tile);
    if (from < 0) return;
    const restore = () => {
      if (tile.parentElement === grid && tile.nextElementSibling !== slots[from + 1]?.el)
        grid.insertBefore(tile, slots[from + 1]?.el || null);
    };
    let lastIndex = from;
    let moved = false,
      targetId,
      ghost,
      scrollFrame = 0,
      lastX = x,
      lastY = y,
      source = host.querySelector(`[data-deck-button="${CSS.escape(button.id)}"]`);
    let scroller = source?.parentElement;
    while (
      scroller &&
      !(
        scroller.scrollHeight > scroller.clientHeight + 1 &&
        /auto|scroll/.test(getComputedStyle(scroller).overflowY)
      )
    )
      scroller = scroller.parentElement;
    scroller ||= document.scrollingElement;
    const clearMarks = () =>
      host.querySelectorAll("[data-drop]").forEach((el) => {
        delete el.dataset.drop;
        delete el.dataset.dropSide;
      });
    const preview = () => {
      if (!ghost && source) {
        ghost = source.cloneNode(true);
        ghost.classList.add("deckDragGhost");
        ghost.removeAttribute("data-deck-button");
        ghost.style.width = source.offsetWidth + "px";
        ghost.style.height = source.offsetHeight + "px";
        ghost.setAttribute("aria-hidden", "true");
        grid.append(ghost);
        source.dataset.dragging = "true";
        note("Moving “" + button.title + "”. Release to place it or press Escape to cancel.");
      }
      if (ghost) {
        ghost.style.left = Math.min(lastX + 14, innerWidth - ghost.offsetWidth - 8) + "px";
        ghost.style.top = Math.min(lastY + 14, innerHeight - ghost.offsetHeight - 8) + "px";
      }
      const box = grid.getBoundingClientRect();
      const px = lastX - box.left + origin.left,
        py = lastY - box.top + origin.top;
      // Hit-test the original slots in grid coordinates. Moving the preview must not move its own hit targets.
      const index = slots.findIndex(
        ({ rect }) =>
          px >= rect.left - 5 &&
          px <= rect.right + 5 &&
          py >= rect.top - 5 &&
          py <= rect.bottom + 5,
      );
      if (index === lastIndex) return;
      lastIndex = index;
      clearMarks();
      targetId = undefined;
      if (index < 0 || index === from) {
        restore();
        return;
      }
      const over = slots[index].el;
      const grip = over.querySelector(".deckDragHandle");
      if (!grip && over.id !== "deckAddButton") {
        restore();
        return;
      }
      const after = index > from && !!grip;
      const anchor = after ? slots[index + 1]?.el : over;
      targetId = anchor?.querySelector(".deckDragHandle")?.dataset.buttonId || "";
      const marker = over.querySelector("[data-deck-button]") || over;
      marker.dataset.drop = "true";
      marker.dataset.dropSide = after ? "after" : "before";
      grid.insertBefore(tile, anchor || ghost);
    };
    const scroll = () => {
      scrollFrame = 0;
      const bounds =
        scroller === document.scrollingElement
          ? { top: 0, bottom: innerHeight }
          : scroller.getBoundingClientRect();
      const top = Math.max(0, bounds.top),
        bottom = Math.min(innerHeight, bounds.bottom);
      const delta =
        lastY < top + 56
          ? -Math.min(12, (top + 56 - lastY) / 4)
          : lastY > bottom - 56
            ? Math.min(12, (lastY - bottom + 56) / 4)
            : 0;
      const before = scroller.scrollTop;
      if (delta) scroller.scrollTop += delta;
      if (scroller.scrollTop !== before) {
        preview();
        scrollFrame = requestAnimationFrame(scroll);
      }
    };
    const move = (e) => {
      if (e.pointerId !== event.pointerId) return;
      if (!moved && Math.hypot(e.clientX - x, e.clientY - y) < 8) return;
      moved = true;
      e.preventDefault();
      lastX = e.clientX;
      lastY = e.clientY;
      preview();
      if (!scrollFrame) scrollFrame = requestAnimationFrame(scroll);
    };
    const cleanup = () => {
      cancelAnimationFrame(scrollFrame);
      try {
        capture.releasePointerCapture(event.pointerId);
      } catch {
        /* Pointer may already have ended. */
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("resize", cancel);
      clearMarks();
      if (moved && tile.isConnected) restore();
      ghost?.remove();
      if (source) delete source.dataset.dragging;
      dragCleanup = null;
    };
    const end = (e) => {
      if (e.pointerId !== event.pointerId) return;
      if (moved) {
        lastX = e.clientX;
        lastY = e.clientY;
        preview();
      }
      cleanup();
      if (moved) {
        suppressClick();
        if (targetId !== undefined) moveButton(button.id, targetId);
        else note("Position unchanged.");
      }
    };
    const cancel = (e) => {
      if (e?.pointerId != null && e.pointerId !== event.pointerId) return;
      cleanup();
      if (moved) {
        suppressClick();
        note("Move cancelled.");
      }
    };
    const escape = (e) => {
      if (e.key === "Escape" && moved) {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }
    };
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("resize", cancel);
    dragCleanup = cancel;
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
  }
  return { start, cancel: () => dragCleanup?.() };
}

export function createButtonMover({ state, profileView, save, note, host, explain }) {
  let moveQueue = Promise.resolve();
  return function moveButton(buttonId, destination) {
    const keyboard = typeof destination === "number";
    const move = () => {
      const { pageId, snapshot } = state();
      const config = structuredClone(snapshot.config),
        page = config.pages.find((p) => p.id === pageId),
        from = page?.buttons.findIndex((b) => b.id === buttonId);
      if (!page) return;
      const shown = profileView(config.pages, page.id).buttons;
      if (!shown.some((b) => b.id === buttonId && page.buttons.includes(b))) return;
      let targetId = destination;
      if (keyboard) {
        const index = shown.findIndex((b) => b.id === buttonId);
        if (!shown[index + destination]) return;
        targetId = shown[index + (destination > 0 ? 2 : -1)]?.id || "";
      }
      if (targetId && !page.buttons.some((b) => b.id === targetId)) return;
      if (from < 0 || buttonId === targetId) return;
      const [button] = page.buttons.splice(from, 1),
        at = page.buttons.findIndex((b) => b.id === targetId);
      if ((at < 0 ? page.buttons.length : at) === from) {
        note("Position unchanged.");
        return;
      }
      page.buttons.splice(at < 0 ? page.buttons.length : at, 0, button);
      return save(config)
        .then(() => {
          note("Button moved. Undo is available.");
          if (keyboard)
            Array.from(host.querySelectorAll(".deckDragHandle"))
              .find((el) => el.dataset.buttonId === buttonId)
              ?.focus();
        })
        .catch((e) => note(explain(e), true));
    };
    // Keyboard repeats can arrive while a save is in flight. Build each next
    // move from the state committed by the previous save so no key press is lost.
    const pending = moveQueue.then(move, move);
    moveQueue = pending.catch(() => {});
    return pending;
  };
}
