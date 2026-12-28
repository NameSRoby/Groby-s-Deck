/**
 * Workspace navigation.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#request-security-and-the-feature-ui-relay
 */
(() => {
  const menu = document.getElementById("moreNav");
  if (!menu) return;
  function sync() {
    const current = menu.querySelector("[data-tab].active");
    const selected = Boolean(current);
    const summary = menu.querySelector("summary");
    if (summary)
      summary.title = current
        ? (current.querySelector("strong") || current).textContent.trim()
        : "More tabs and tools";
    menu.classList.toggle("active", selected);
    menu.querySelector("summary")?.setAttribute("aria-current", selected ? "page" : "false");
  }
  document.addEventListener("click", (event) => {
    if (event.target.closest("#moreNav [data-tab]")) {
      menu.open = false;
      if (event.detail === 0) menu.querySelector("summary").focus();
    }
    if (event.target.closest("[data-tab]")) sync();
    else if (!event.target.closest("#moreNav")) menu.open = false;
  });
  window.addEventListener("ravelink:main-tab", sync);
  window.addEventListener("groby:tabs-arranged", sync);
  // Move focus without loading another workspace until Enter or Space.
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    const target = event.target;
    if (
      !target.matches(
        "#tabs > [data-tab],#moreNav summary,.moreNavMenu button,.featureSubtabs button,[data-maintenance]",
      )
    )
      return;
    const popup = target.closest(".moreNavMenu");
    const trigger = target.matches("#moreNav summary");
    const keys = popup ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
    const opens = trigger && ["ArrowUp", "ArrowDown"].includes(event.key);
    if (!opens && !keys.includes(event.key) && !["Home", "End"].includes(event.key)) return;
    if (opens) menu.open = true;
    const group = opens
      ? menu.querySelector(".moreNavMenu")
      : popup || target.closest("nav,[role=tablist]");
    if (!group) return;
    const controls = [
      ...group.querySelectorAll(":scope > button,:scope > details > summary"),
    ].filter((button) => !button.disabled && button.getClientRects().length);
    if (!controls.length) return;
    event.preventDefault();
    const current = controls.indexOf(target);
    const index = opens
      ? event.key === "ArrowDown"
        ? 0
        : controls.length - 1
      : event.key === "Home"
        ? 0
        : event.key === "End"
          ? controls.length - 1
          : (current + (event.key === keys[0] ? -1 : 1) + controls.length) % controls.length;
    controls[index].focus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && (menu.open || menu.contains(event.target))) {
      menu.open = false;
      menu.querySelector("summary")?.focus();
    }
  });
  sync();
})();
