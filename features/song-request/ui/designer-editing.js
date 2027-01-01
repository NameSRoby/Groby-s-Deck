/** Local editing commands and bounded history. Never writes the published OBS
 * configuration; Save overlay remains the only apply operation.
 */
/* exported OverlayDesignerEditing, setupEditingWorkspace, addSelectionTools, rememberSelectionFocus */
const OverlayDesignerEditing = (() => {
  let states = [],
    index = -1,
    replaying = false,
    gesture = null,
    lastGroup = "",
    lastAt = 0;
  let serial = 0;
  const serialize = () => JSON.stringify(config);
  const snapshot = () => ({
    value: serialize(),
    shape: selectedShapeId,
    piece: selectedPreviewPiece,
    selection: [...designerSelection],
    chainId: designerChainId,
  });
  function buttons() {
    if (!$("edit-undo")) return;
    const blocked = document.querySelector("main").inert;
    $("edit-undo").disabled = blocked || index <= 0;
    $("edit-redo").disabled = blocked || index >= states.length - 1;
    const dirty = baseline !== null && serialize() !== baseline;
    const state = $("edit-state");
    state.textContent = [state.dataset.overlayName, dirty ? "Unsaved changes" : "Saved"]
      .filter(Boolean)
      .join(" / ");
    $("edit-state").dataset.dirty = String(dirty);
  }
  function record() {
    if (baseline === null || replaying || gesture) return;
    const value = serialize();
    if (states[index]?.value === value) {
      Object.assign(states[index], snapshot());
      return buttons();
    }
    const input = document.activeElement;
    const group = input?.matches('input[type="range"],input[type="number"]')
      ? input.id || input.dataset.geometry || ""
      : "";
    const at = performance.now();
    const coalesce =
      group && group === lastGroup && at - lastAt < 450 && index > 0 && index === states.length - 1;
    states = states.slice(0, index + 1);
    if (coalesce) states[index] = snapshot();
    else {
      states.push(snapshot());
      index++;
    }
    while (
      states.length > 40 ||
      (states.length > 1 && states.reduce((n, s) => n + s.value.length, 0) > 1048576)
    ) {
      states.shift();
      index--;
    }
    lastGroup = group;
    lastAt = at;
    buttons();
  }
  function apply(value) {
    replaying = true;
    try {
      config = JSON.parse(value.value);
      selectedShapeId = value.shape;
      selectedPreviewPiece = value.piece;
      designerSelection = new Set(value.selection);
      designerChainId = value.chainId;
      inspectedPiece = null;
      if (!config.segments.some((s) => s.id === selectedShapeId)) selectedShapeId = "";
      if (!config.segments.some((s) => s.blocks.some((b) => b.id === selectedPreviewPiece)))
        selectedPreviewPiece = "";
      sync();
    } finally {
      replaying = false;
      buttons();
    }
  }
  function travel(delta) {
    if (
      document.querySelector("main").inert ||
      gesture ||
      index + delta < 0 ||
      index + delta >= states.length
    )
      return;
    index += delta;
    lastGroup = "";
    apply(states[index]);
    status(
      delta < 0 ? "Edit undone. Save overlay to apply." : "Edit restored. Save overlay to apply.",
    );
  }
  function duplicate() {
    if (document.querySelector("main").inert) return;
    const target = canvasTarget();
    if (designerSelectedIds().length > 1 || (target && config.hierarchy))
      return duplicateDesignerChain();
    if (!target) return;
    const row = config.segments.find((s) => s.blocks.includes(target));
    const count = config.segments.reduce((n, s) => n + s.blocks.length, 0);
    const copies = row ? 1 : target.blocks.filter((block) => !block.absolute).length;
    if ((!row && config.segments.length >= 8) || count + copies > 32)
      return status("This design supports up to eight shapes and 32 information pieces.");
    begin();
    const copy = structuredClone(target);
    const id = () => "copy-" + Date.now().toString(36) + "-" + (++serial).toString(36);
    copy.id = id();
    if (copy.blocks) {
      copy.blocks = copy.blocks.filter((block) => !block.absolute);
      for (const b of copy.blocks) b.id = id();
    }
    if (config.layoutMode === "canvas") {
      const bounds = copy.absolute ? config : row?.frame || config;
      copy.frame.x = bounded(copy.frame.x + 12, 0, Math.max(0, bounds.width - copy.frame.width));
      copy.frame.y = bounded(copy.frame.y + 12, 0, Math.max(0, bounds.height - copy.frame.height));
    }
    if (row) {
      row.blocks.splice(row.blocks.indexOf(target) + 1, 0, copy);
    } else {
      copy.name = ((copy.name || "Shape") + " copy").slice(0, 40);
      config.segments.splice(config.segments.indexOf(target) + 1, 0, copy);
    }
    selectDesignerLayer(copy.id);
    changed(true);
    finish();
    status(
      config.layoutMode === "canvas"
        ? "Duplicated. Drag the copy into place, or use arrow keys."
        : "Duplicated in the current layout.",
    );
    focusCanvasTarget();
  }
  function begin() {
    if (!gesture) {
      record();
      gesture = snapshot();
    }
  }
  function finish(cancel = false) {
    const prior = gesture;
    gesture = null;
    lastGroup = "";
    if (cancel && prior) apply(prior);
    else record();
  }
  return {
    record,
    duplicate,
    begin,
    finish,
    refresh: buttons,
    reset() {
      states = [];
      index = -1;
      lastGroup = "";
    },
    undo: () => travel(-1),
    redo: () => travel(1),
    get zoom() {
      const input = $("edit-zoom");
      return input?.value === "fit" || !input ? null : Number(input.value);
    },
  };
})();
function addSelectionTools(panel, actions, row) {
  const duplicate = node("button", "", "Duplicate");
  duplicate.id = "canvas-duplicate";
  duplicate.title = "Duplicate the selection (Ctrl+D)";
  duplicate.onclick = () => OverlayDesignerEditing.duplicate();
  actions.append(duplicate);
  const identity = node("div", "layer-identity");
  panel.append(identity);
  if (!selectedPreviewPiece) {
    const name = node("input");
    name.value = row.name || "Shape";
    name.maxLength = 40;
    name.dataset.editName = "shape";
    name.onchange = () => {
      row.name = name.value.trim() || "Shape";
      changed(true);
    };
    identity.append(labeled("Shape name", name));
    const visible = node("input");
    visible.type = "checkbox";
    visible.checked = row.enabled;
    visible.onchange = () => {
      row.enabled = visible.checked;
      changed(true);
    };
    const show = node("label", "switchLabel");
    show.append(visible, node("span", "", "Show shape"));
    identity.append(show);
  } else {
    const widget = canvasTarget();
    const name = node("input");
    name.value = widget.name || NAMES[widget.kind];
    name.maxLength = 40;
    name.dataset.editName = "widget";
    name.onchange = () => {
      if (name.value.trim()) widget.name = name.value.trim();
      else delete widget.name;
      changed(true);
    };
    identity.append(labeled("Widget name", name));
    const visible = node("input");
    visible.type = "checkbox";
    visible.checked = widget.enabled !== false;
    visible.onchange = () => {
      if (visible.checked) delete widget.enabled;
      else widget.enabled = false;
      changed(true);
    };
    const show = node("label", "switchLabel");
    show.append(visible, node("span", "", "Show widget"));
    identity.append(show);
  }
}
function rememberSelectionFocus() {
  const active = document.activeElement;
  const key = [
    "geometry",
    "chainGeometry",
    "constraint",
    "editName",
    "crop",
    "hierarchyOption",
  ].find((k) => active?.dataset[k]);
  if (canvasGesture || !key || !active.closest("#canvas-inspector")) return () => {};
  const value = active.dataset[key];
  return () => {
    const replacement = [...$("canvas-inspector").querySelectorAll("input")].find(
      (el) => el.dataset[key] === value,
    );
    replacement?.focus({ preventScroll: true });
  };
}
function setupEditingWorkspace() {
  const toolbar = document.querySelector(".preview-heading");
  const history = node("div", "edit-history");
  for (const [id, label, title, run] of [
    ["edit-undo", "Undo", "Undo the last edit (Ctrl+Z)", OverlayDesignerEditing.undo],
    [
      "edit-redo",
      "Redo",
      "Restore the next edit (Ctrl+Shift+Z or Ctrl+Y)",
      OverlayDesignerEditing.redo,
    ],
  ]) {
    const button = node("button", "", label);
    button.id = id;
    button.title = title;
    button.onclick = run;
    history.append(button);
  }
  const state = node("span", "edit-state");
  state.id = "edit-state";
  state.dataset.overlayName = newOverlay
    ? "New overlay"
    : profiles.find((row) => row.id === selectedProfileId)?.name || "Default overlay";
  document.querySelector(".studio-title").append(state);
  $("discard").textContent = "Discard draft";
  $("discard").title = "Discard all local changes and load the latest saved overlay.";
  const left = document.querySelector(".left");
  const area = node("div", "designer-canvas-area");
  const objects = $("canvas-library");
  const dock = node("section", "selection-dock");
  dock.hidden = true;
  dock.id = "selection-dock";
  const sidebar = document.querySelector(".designer-sidebar");
  const profileBar = sidebar.querySelector(".profile-bar"),
    overlayLibrary = inspectorSection("Overlays", false);
  overlayLibrary.id = "designer-profiles";
  overlayLibrary.lastElementChild.append(...Array.from(profileBar.children).slice(1));
  profileBar.remove();
  overlayLibrary.classList.add("song-overlay-library");
  document.querySelector(".studio-title").before(overlayLibrary);
  document.addEventListener("pointerdown", (event) => {
    if (
      overlayLibrary.open &&
      !overlayLibrary.contains(event.target) &&
      !event.target.closest("dialog")
    )
      overlayLibrary.open = false;
  });
  dock.append($("selection-inspector"), $("canvas-inspector"));
  objects.append(dock);
  const canvas = inspectorSection("Canvas settings", false);
  canvas.id = "designer-canvas-settings";
  canvas.lastElementChild.append($("canvas-toolbar"));
  area.append(...left.children, $("status"));
  left.append(area);
  const layout = inspectorSection("Content & layout", false);
  layout.id = "designer-content-layout";
  layout.lastElementChild.append(sidebar.querySelector(".content-panel"));
  const overall = inspectorSection("Overlay settings", false);
  overall.id = "designer-overlay-settings";
  overall.lastElementChild.append(sidebar.querySelector(".appearance"));
  const shortcuts = inspectorSection("Keyboard shortcuts", false);
  shortcuts.lastElementChild.append(document.querySelector(".canvas-help"));
  const playback = $("designer-playback-settings");
  sidebar.replaceChildren(objects, dock);
  setupOverlayTools(overall, layout, canvas, playback, shortcuts);
  left.parentElement.prepend($("designer-settings"), $("designer-settings-resize"));
  setupDesignerSettingsPane();
  objects.setAttribute("aria-label", "Overlay objects");
  const zoom = select(["fit", "0.5", "0.75", "1", "1.5", "2"], "fit", () => renderPreview());
  zoom.id = "edit-zoom";
  for (const option of zoom.options)
    option.textContent = option.value === "fit" ? "Fit" : Number(option.value) * 100 + "%";
  const tools = [$("canvas-grid"), $("canvas-snap"), $("canvas-guides-enabled")].map((input) => {
    const label = input.closest("label");
    label.className = "canvas-flag";
    return label;
  });
  toolbar.prepend(history, labeled("Zoom", zoom), ...tools);
  document.addEventListener("keydown", (event) => {
    if ($("designer-tasks").hasAttribute("data-clean-preview")) {
      if (event.key === "Escape" && !event.defaultPrevented) $("clean-preview").click();
      return;
    }
    if (
      event.defaultPrevented ||
      document.querySelector("main").inert ||
      canvasGesture ||
      event.target.closest("dialog,#preset-library")
    )
      return;
    const key = event.key.toLowerCase(),
      command = event.ctrlKey || event.metaKey;
    if (command && key === "s") {
      event.preventDefault();
      $("save").click();
      return;
    }
    if (event.target.closest("input,select,textarea,[contenteditable=true]")) return;
    if (command && key === "a") {
      event.preventDefault();
      const ids = designerLayers()
        .filter(({ layer, row }) => layer.enabled !== false && (row.enabled || layer.absolute))
        .map(({ layer }) => layer.id);
      selectDesignerLayer(ids.at(-1));
      if (ids.length > 1) designerSelection = new Set(ids);
      updatePieceInspector();
    } else if (
      (command && key === "g") ||
      (!command && event.shiftKey && ["g", "u"].includes(key))
    ) {
      event.preventDefault();
      if (key === "u" || (command && event.shiftKey)) unchainDesignerLayers();
      else createDesignerChain();
    } else if (
      (!command && event.shiftKey && key === "d") ||
      (command && ["z", "y", "d"].includes(key))
    ) {
      event.preventDefault();
      if (key === "d") OverlayDesignerEditing.duplicate();
      else if (key === "y" || event.shiftKey) OverlayDesignerEditing.redo();
      else OverlayDesignerEditing.undo();
    } else if (key === "c" && !command && canvasTarget()) {
      event.preventDefault();
      const crop = document.querySelector(".layer-crop");
      if (crop) {
        crop.open = !crop.open;
        crop.querySelector("summary").focus();
      }
    } else if (!command && event.altKey && ["x", "f"].includes(key)) {
      event.preventDefault();
      $("edit-zoom").value = key === "x" ? "1" : "fit";
      renderPreview();
    } else if (event.key === "F2") {
      const name = $("selection-dock").querySelector("[data-edit-name]");
      if (name && !$("selection-dock").hidden) {
        event.preventDefault();
        revealDesignerControl(name);
        name.select();
      }
    } else if (event.key === "Escape") {
      if (cancelGradientPick()) renderPreview();
      else {
        clearDesignerSelection();
        updatePieceInspector();
      }
    } else if (["Delete", "Backspace"].includes(event.key) && canvasTarget()) {
      event.preventDefault();
      if (designerSelectedIds().length > 1) deleteDesignerLayers();
      else $("canvas-delete")?.click();
    } else if (
      event.key.startsWith("Arrow") &&
      canvasTarget() &&
      !event.target.closest("#preview")
    ) {
      $("preview").onkeydown(event);
    }
  });
  OverlayDesignerEditing.record();
  updatePieceInspector();
}
function inspectorSection(title, open = true) {
  const details = node("details", "inspector-section");
  details.open = open;
  details.append(node("summary", "", title), node("div", "inspector-fields"));
  return details;
}
function revealDesignerControl(control, focus = true) {
  const settings = document.querySelector(".designer-sidebar");
  const content = control.getBoundingClientRect(),
    viewport = settings.getBoundingClientRect();
  if (content.top < viewport.top) settings.scrollTop += content.top - viewport.top;
  else if (content.bottom > viewport.bottom) settings.scrollTop += content.bottom - viewport.bottom;
  if (focus) control.focus({ preventScroll: true });
}
function setupDesignerSettingsPane() {
  const settings = $("designer-settings"),
    divider = $("designer-settings-resize"),
    layout = divider.parentElement,
    expand = $("expand-designer-settings");
  const minimum = 300;
  const maximum = () => Math.min(740, Math.floor(layout.clientWidth * 0.6));
  const width = () => settings.offsetWidth;
  const savedWidth = () => parseInt(layout.style.getPropertyValue("--settings-width"), 10) || null;
  const save = () =>
    parent.postMessage(
      { channel: CHANNEL, type: "overlay-settings-width", width: savedWidth() },
      "*",
    );
  const sync = () => {
    if (!divider.offsetWidth) return;
    divider.setAttribute("aria-valuemin", String(minimum));
    divider.setAttribute("aria-valuemax", String(maximum()));
    divider.setAttribute("aria-valuenow", String(width()));
    divider.setAttribute("aria-valuetext", width() + " pixels");
  };
  let drag, priorWidth;
  const reportWidth = () => {
    const expanded = priorWidth !== undefined;
    expand.textContent = expanded ? "Restore width" : "Widen";
    expand.setAttribute("aria-pressed", String(expanded));
  };
  const setWidth = (value) => {
    if (value)
      layout.style.setProperty("--settings-width", bounded(value, minimum, maximum()) + "px");
    else layout.style.removeProperty("--settings-width");
    sync();
  };
  const reset = () => {
    priorWidth = undefined;
    setWidth();
    reportWidth();
    save();
  };
  window.addEventListener("message", (event) => {
    if (
      event.source !== parent ||
      event.data?.channel !== CHANNEL ||
      event.data.type !== "overlay-settings-width"
    )
      return;
    const saved = event.data.width;
    if (Number.isInteger(saved) && saved >= minimum && saved <= 740) {
      layout.style.setProperty("--settings-width", saved + "px");
      sync();
    }
  });
  parent.postMessage({ channel: CHANNEL, type: "overlay-settings-width" }, "*");
  expand.onclick = () => {
    if (priorWidth !== undefined) {
      setWidth(priorWidth);
      priorWidth = undefined;
    } else {
      priorWidth = savedWidth();
      setWidth(maximum());
    }
    reportWidth();
  };
  new ResizeObserver(sync).observe(settings);
  new ResizeObserver(() => {
    fitPreview();
    updateCanvasInspector();
  }).observe(document.querySelector(".preview-wrap"));
  divider.ondblclick = reset;
  divider.onpointerdown = (event) => {
    if (event.button !== 0 || drag) return;
    event.preventDefault();
    divider.focus({ preventScroll: true });
    drag = {
      id: event.pointerId,
      x: event.clientX,
      width: width(),
      previous: savedWidth(),
    };
    divider.setPointerCapture(event.pointerId);
    layout.classList.add("resizing-settings");
  };
  divider.onpointermove = (event) => {
    if (event.pointerId === drag?.id) setWidth(drag.width + event.clientX - drag.x);
  };
  divider.onpointerup =
    divider.onpointercancel =
    divider.onlostpointercapture =
      (event) => {
        if (event.pointerId !== drag?.id) return;
        if (event.type === "pointerup") {
          setWidth(drag.width + event.clientX - drag.x);
          priorWidth = undefined;
          reportWidth();
          save();
        } else setWidth(drag.previous);
        drag = null;
        layout.classList.remove("resizing-settings");
      };
  divider.onkeydown = (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Enter") return reset();
    const next = {
      ArrowLeft: width() - 16,
      ArrowRight: width() + 16,
      Home: minimum,
      End: maximum(),
    };
    priorWidth = undefined;
    setWidth(next[event.key]);
    reportWidth();
    save();
  };
}
