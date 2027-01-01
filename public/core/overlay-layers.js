/** Editor-only layout choices. Each starter uses ordinary widgets in one undo step. */
/* global OverlayModel */
globalThis.setupOverlayLayers = (a, commands, inspector) => {
  const { $, select, change } = a;
  let dismissed = false;
  const panel = $("layersPanel"),
    heading = panel.querySelector(".panelHeading");
  new ResizeObserver(() => {
    panel.style.setProperty(
      "--layer-heading",
      Math.max(0, heading.offsetHeight + parseFloat(getComputedStyle(heading).top || 0)) + "px",
    );
  }).observe(heading);
  function syncStart() {
    const empty = !a.doc.widgets.length;
    $("emptyLayers").hidden = !empty;
    $("sceneStarters").hidden = !empty || dismissed || a.previewing;
    $("showStarters").hidden = !dismissed;
    $("layerSearch").parentElement.hidden = empty;
  }
  $("blankScene").onclick = () => {
    dismissed = true;
    syncStart();
    $("canvas").focus();
  };
  $("showStarters").onclick = () => {
    dismissed = false;
    syncStart();
    $("sceneStarters").querySelector("[data-start]").focus();
  };
  $("startBrowse").onclick = () => $("add").click();
  $("startSize").onclick = () => $("canvasOptions").click();
  $("resetLayerSearch").onclick = () => {
    $("layerSearch").value = "";
    $("layerSearch").oninput();
    $("layerSearch").focus();
  };
  a.revealLayer = (id) => {
    const list = $("layers");
    const row = [...list.children].find((el) => el.dataset.layerId === id);
    if (!row || !a.selection.has(id)) return;
    if (row.hidden) {
      $("layerSearch").value = "";
      $("layerSearch").oninput();
    }
    const bounds = list.getBoundingClientRect(),
      item = row.getBoundingClientRect();
    if (item.top < bounds.top) list.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
    if (bounds.bottom < $("layersPanel").getBoundingClientRect().top + 64)
      $("layersPanel").scrollTop = 0;
  };
  function start(kind) {
    const { width, height, widgets } = a.doc;
    if (widgets.length || a.previewing) return;
    const scale = Math.min(width / 1920, height / 1080);
    const piece = (name, text, x, y, w, h, fontSize, extra = {}) =>
      OverlayModel.widget({
        id: globalThis.GrobyRandomId(),
        name,
        text,
        type: "text",
        x: Math.round(width * x),
        y: Math.round(height * y),
        width: Math.round(width * w),
        height: Math.round(height * h),
        fontSize: Math.round(fontSize * scale),
        background: "#101929",
        backgroundOpacity: 94,
        color: "#f5f8ff",
        radius: Math.round(14 * scale),
        bold: true,
        ...extra,
      });
    const rows =
      kind === "break"
        ? [
            piece("Headline", "BE RIGHT BACK", 0.16, 0.33, 0.68, 0.15, 88, { align: "center" }),
            piece("Break timer", "", 0.36, 0.5, 0.28, 0.14, 80, {
              type: "countdown",
              align: "center",
              color: "#75e5cf",
              duration: 300,
            }),
          ]
        : kind === "name"
          ? [
              piece("Channel name", "Your channel", 0.055, 0.74, 0.43, 0.105, 58),
              piece("Subtitle", "Live now", 0.055, 0.85, 0.32, 0.073, 34, {
                background: "#622960",
                bold: false,
              }),
            ]
          : [
              piece("Stream goal", "Stream goal", 0.28, 0.08, 0.44, 0.17, 38, {
                type: "goal",
                goalBar: true,
                current: 35,
                target: 100,
                goalBarColor: "#75e5cf",
              }),
            ];
    $("layerSearch").value = "";
    inspector.show("content", false);
    change(() => {
      widgets.push(...rows);
      a.selection.clear();
      a.selection.add(rows[0].id);
    });
    a.showSelection();
    $("layersPanel").scrollTop = 0;
    const input = $("widgetFields").querySelector("textarea,input[type=text]");
    input?.focus({ preventScroll: true });
    input?.select();
    a.notice("Edit the selected layer or choose another. Undo removes the layout.");
  }
  for (const button of $("sceneStarters").querySelectorAll("[data-start]"))
    button.onclick = () => start(button.dataset.start);
  return function drawLayers() {
    const { doc, selection } = a;
    const oldRows = new Map([...$("layers").children].map((row) => [row.dataset.layerId, row]));
    const keep = new Set();
    let position = $("layers").firstElementChild;
    syncStart();
    for (const w of [...doc.widgets].reverse()) {
      const row = oldRows.get(w.id) || document.createElement("div");
      row.dataset.layerId = w.id;
      keep.add(w.id);
      row.className = "layerRow" + (selection.has(w.id) ? " selected" : "");
      const name = row.querySelector(".layerName") || document.createElement("button");
      name.className = "layerName";
      name.textContent = w.name;

      name.onclick = (event) => select(w.id, event.shiftKey || event.ctrlKey || event.metaKey);
      name.ondblclick = () => commands.rename(w.id);
      name.title = "Select " + w.name + ". Double-click to rename.";
      name.draggable = true;
      name.ondragstart = (event) => {
        event.dataTransfer.setData("application/x-groby-deck-layer", w.id);
        event.dataTransfer.effectAllowed = "move";
      };
      row.ondragover = (event) => {
        if (event.dataTransfer.types.includes("application/x-groby-deck-layer")) {
          event.preventDefault();
          row.dataset.dropSide =
            event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2
              ? "before"
              : "after";
          row.classList.add("dropTarget");
        }
      };
      row.ondragleave = () => row.classList.remove("dropTarget");
      row.ondrop = (event) => {
        event.preventDefault();
        row.classList.remove("dropTarget");
        const id = event.dataTransfer.getData("application/x-groby-deck-layer");
        if (id)
          commands.move(
            id,
            w.id,
            event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2,
          );
      };
      if (!name.parentElement) row.append(name);
      for (const [key, on, off] of [
        ["visible", "◉", "○"],
        ["locked", "▣", "◇"],
      ]) {
        const button =
          row.querySelector('[data-control="' + key + '"]') || document.createElement("button");
        button.dataset.control = key;
        button.textContent = w[key] ? on : off;
        button.setAttribute(
          "aria-label",
          (key === "visible" ? (w.visible ? "Hide " : "Show ") : w.locked ? "Unlock " : "Lock ") +
            w.name,
        );
        button.title = button.getAttribute("aria-label");
        button.setAttribute("aria-pressed", String(w[key]));
        button.onclick = () =>
          change(() => {
            w[key] = !w[key];
          });
        if (!button.parentElement) row.append(button);
      }
      const remove =
        row.querySelector('[data-control="delete"]') || document.createElement("button");
      remove.dataset.control = "delete";
      remove.textContent = "X";
      remove.setAttribute("aria-label", "Delete widget " + w.name);
      remove.title = w.locked
        ? "Unlock this widget before deleting it"
        : "Delete this widget. Undo restores it.";
      remove.disabled = w.locked;
      remove.onclick = () => commands.remove([w.id]);
      if (!remove.parentElement) row.append(remove);
      const query = $("layerSearch").value.trim().toLowerCase();
      row.hidden = !!query && !(w.name + " " + w.type).toLowerCase().includes(query);
      if (row === position) position = position.nextElementSibling;
      else $("layers").insertBefore(row, position);
    }
    for (const [id, row] of oldRows) if (!keep.has(id)) row.remove();
    $("noLayerMatches").hidden =
      !doc.widgets.length || !!$("layers").querySelector(".layerRow:not([hidden])");
  };
};
