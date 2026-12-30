/** One non-interactive prompt per document. Observe real actions without triggering them. */
function createSetupPointer(doc, reportAnchor) {
  const view = doc.defaultView;
  let lastAnchor = "",
    nodes = [],
    caption,
    step = "",
    update;
  const seen = new Set();
  const visible = (el) =>
    el &&
    !el.matches(":disabled,[aria-disabled=true]") &&
    !el.closest("[hidden],[inert],.setupPeripheral") &&
    el.getClientRects().length;
  const find = (selector) => Array.from(doc.querySelectorAll(selector)).find(visible);
  function position() {
    const target = nodes[0];
    if (!target || !caption) return;
    const r = target.getBoundingClientRect();
    const key = [Math.round(r.top), view.innerWidth].join("/");
    if (reportAnchor && lastAnchor !== key) {
      lastAnchor = key;
      reportAnchor(Math.round(r.top));
    }
    const top = r.top - caption.offsetHeight - 7;
    caption.style.left =
      Math.max(5, Math.min(view.innerWidth - caption.offsetWidth - 5, r.left)) + "px";
    caption.style.top = (top >= 0 ? top : r.bottom + 7) + "px";
  }
  function reset() {
    for (const node of nodes) node.removeAttribute("data-setup-next");
    nodes = [];
    lastAnchor = "";
    caption?.remove();
    caption = null;
  }
  function point(selector, text) {
    const next = selector
      ? (typeof selector === "string"
          ? Array.from(doc.querySelectorAll(selector))
          : [selector]
        ).filter(visible)
      : [];
    if (
      next.length === nodes.length &&
      next.every((el, i) => nodes[i] === el) &&
      caption?.isConnected &&
      caption.textContent === text
    ) {
      position();
      return;
    }
    reset();
    if (!next.length) return;
    nodes = next;
    for (const node of nodes) node.setAttribute("data-setup-next", "");
    caption = doc.createElement("div");
    caption.setAttribute("role", "status");
    caption.className = "setupPointer";
    caption.textContent = text;
    caption.setAttribute("popover", "manual");
    (nodes[0].closest("dialog[open]") || doc.body).append(caption);
    caption.showPopover?.();
    const r = nodes[0].getBoundingClientRect();
    const pane = nodes[0].closest(".deckEditorTabPanel")?.getBoundingClientRect();
    const footer =
      !nodes[0].closest("dialog[open]") &&
      doc.querySelector(".setupWalk:not([hidden])")?.getBoundingClientRect();
    const bottom = footer?.height ? footer.top : (pane?.bottom ?? view.innerHeight);
    if (
      nodes[0].matches(".preset-card") ||
      (!reportAnchor && (r.top < (pane?.top ?? 0) + 36 || r.bottom > bottom - 6))
    ) {
      nodes[0].scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      const box = nodes[0].getBoundingClientRect();
      if (footer?.height && box.bottom > bottom - 12)
        view.scrollBy({ top: box.top + box.height / 2 - bottom / 2, behavior: "instant" });
    }
    position();
  }
  function record(e) {
    if (e.target.closest("#setupGuide")) return;
    for (const el of e.composedPath()) {
      if (!el?.matches) continue;
      if (el.matches("input,textarea,select,.builtinModes button")) seen.delete("save");
      if (el.matches("#transferBackToSource,#transferStartNew,#transferAgain")) seen.clear();
      if (el.matches("#transferSourceChoices button")) {
        seen.clear();
        seen.add("source");
      }
      if (el.matches("#transferTargetChoices button")) {
        seen.add("destination");
        seen.delete("transferBatchMode");
        seen.delete("transferBatchLayout");
      }

      if (el.matches("[data-preset]")) seen.add("preset");
      if (el.id) seen.add(el.id);
      if (el.matches("#deckQuickAdd,#newAutomation,.triggerCard,#discardDraft")) seen.clear();
      if (el.matches("#fixtureLanDiscovery button,#fixtureActionResult button")) seen.add("device");
      if (el.matches("[data-fixture-brand]")) {
        seen.clear();
        seen.add("brand");
      }
      if (el.matches("[data-choice-value]") && el.closest(".playerProviderPicker")) {
        seen.clear();
        seen.add("provider");
      }
      if (el.matches("#chatCommandSettings [data-command]")) {
        seen.add("grants");
        seen.delete("savedGrants");
      }
      if (el.matches("#chatCommandSettings [data-save]")) seen.add("savedGrants");
      if (el.matches("#permissionGroups input")) seen.add("permissions");
      if (el.matches("#widgetCatalog button")) seen.add("widget");
      if (el.matches("#add")) seen.clear();
    }
    view.requestAnimationFrame(() => update?.());
  }
  function clear() {
    step = "";
    seen.clear();
    update = null;
    reset();
    doc.removeEventListener("click", record, true);
    doc.removeEventListener("change", record, true);
    doc.removeEventListener("input", onInput, true);
    view.removeEventListener("scroll", position, true);
    view.removeEventListener("resize", position);
  }
  let frame;
  function onInput() {
    if (!frame)
      frame = view.requestAnimationFrame(() => {
        frame = 0;
        update?.();
      });
  }
  function show(key, fn) {
    if (step !== key) {
      clear();
      step = key;
      doc.addEventListener("click", record, true);
      doc.addEventListener("change", record, true);
      doc.addEventListener("input", onInput, true);
      view.addEventListener("scroll", position, true);
      view.addEventListener("resize", position);
    }
    update = () => {
      const cue = fn(find, seen);
      point(...(cue || ["", ""]));
    };
    update();
  }
  return { show, clear };
}
if (typeof module !== "undefined" && module.exports) module.exports = createSetupPointer;
else window.createSetupPointer = createSetupPointer;
