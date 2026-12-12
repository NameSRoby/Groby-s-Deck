/**
 * Canvas geometry, selection, and direct manipulation.
 * Embedded after designer-controls.js: both share the editor configuration and
 * selection state. All measurements use overlay pixels, independent of zoom.
 */
/* exported setupCanvasControls, canvasSnap */
/* global setupLayerCrop, startCanvasGesture */
let selectedShapeId = "",
  canvasGesture = null,
  canvasSnap = true,
  canvasGuides = [],
  updatingCanvasInspector = false;
const bounded = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));
/** Resize from an immutable baseline, never the previous pointer event. Otherwise
 * rounding errors accumulate and a drag out and back changes the original design.
 * Frames stretch along both axes; typography and decoration scale uniformly so
 * letters and circles retain their shapes. Container-only resizing is opt-in.
 */
function resizeCanvasTarget(target, next, baseline = structuredClone(target)) {
  if (target.lockSize) return;
  const before = baseline.frame;
  if (target.lockRatio) {
    const factor = Math.min(next.width / before.width, 960 / before.width, 600 / before.height);
    next.width = bounded(before.width * factor, 1, 960);
    next.height = bounded(before.height * factor, 1, 600);
  }
  if (config.hierarchy) return changeHierarchyFrame(target, next, hierarchyBaseline(target), true);
  Object.assign(target.frame, next);
  if (!target.blocks || target.scaleContents === false) return;
  const sx = next.width / before.width,
    sy = next.height / before.height;
  for (const block of target.blocks) {
    const original = baseline.blocks.find((b) => b.id === block.id);
    if (!original?.frame || original.absolute) continue;
    block.frame = {
      x: bounded(original.frame.x * sx, 0, 960),
      y: bounded(original.frame.y * sy, 0, 600),
      width: bounded(original.frame.width * sx, 1, 960),
      height: bounded(original.frame.height * sy, 1, 600),
    };
    block.contentScale = Math.max(
      0.05,
      Math.min(20, (original.contentScale || 1) * Math.min(sx, sy)),
    );
  }
  if (baseline.style?.radius != null)
    target.style.radius = bounded(baseline.style.radius * Math.min(sx, sy), 0, 48);
}
function canvasTarget() {
  const row = selectedPreviewPiece
    ? config.segments.find((s) => s.blocks.some((b) => b.id === selectedPreviewPiece))
    : config.segments.find((s) => s.id === selectedShapeId);
  return selectedPreviewPiece ? row?.blocks.find((b) => b.id === selectedPreviewPiece) : row;
}
function enableCanvas() {
  if (config.layoutMode === "canvas") {
    if (!config.hierarchy && detachDesignerLayers()) changed(true);
    return;
  }
  const stage = $("preview"),
    ratio = stage.getBoundingClientRect().width / stage.offsetWidth;
  const origin = stage.getBoundingClientRect();
  for (const row of config.segments) {
    const el = [...stage.children].find((n) => n.dataset.segmentId === row.id);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    row.frame = {
      x: bounded((r.left - origin.left) / ratio - stage.clientLeft, 0, 960),
      y: bounded((r.top - origin.top) / ratio - stage.clientTop, 0, 600),
      width: bounded(r.width / ratio, 1, 960),
      height: bounded(r.height / ratio, 1, 600),
    };
    row.shape = "rounded";
    for (const b of row.blocks) {
      const n = [...el.children].find((n) => n.dataset.blockId === b.id);
      if (!n) continue;
      const br = n.getBoundingClientRect();
      b.frame = {
        x: bounded((br.left - r.left) / ratio - el.clientLeft, 0, 960),
        y: bounded((br.top - r.top) / ratio - el.clientTop, 0, 600),
        width: bounded(br.width / ratio, 1, 960),
        height: bounded(br.height / ratio, 1, 600),
      };
    }
  }
  config.height = bounded(stage.offsetHeight, 32, 600);
  config.autoHeight = false;
  config.layoutMode = "canvas";
  detachDesignerLayers();
  changed(true);
  status(
    "Canvas editing enabled. Drag objects to move; use corner handles to resize. Save overlay to apply.",
  );
}
function setupCanvasControls() {
  const toolbar = node("div", "canvas-toolbar");
  toolbar.id = "canvas-toolbar";
  const edit = node("button", "", "Edit on canvas");
  edit.id = "edit-canvas";
  edit.onclick = enableCanvas;
  const width = node("input"),
    height = node("input");
  for (const [input, key, min, max] of [
    [width, "width", 240, 960],
    [height, "height", 32, 600],
  ]) {
    input.type = "number";
    input.id = "canvas-" + key;
    input.min = min;
    input.max = max;
    input.onchange = () => {
      if (!input.reportValidity()) return;
      enableCanvas();
      config[key] = Number(input.value);
      config.autoHeight = false;
      changed(true);
    };
  }
  const trim = node("button", "", "Fit to objects");
  trim.onclick = () => {
    enableCanvas();
    const frames = designerLayers()
      .filter(({ layer, row }) => layer.frame && (layer.absolute || (layer === row && row.enabled)))
      .map(({ layer }) => layer.frame);
    config.width = bounded(
      Math.max(0, ...frames.map((frame) => frame.x + frame.width)) + config.borderWidth * 2,
      240,
      960,
    );
    config.height = bounded(
      Math.max(0, ...frames.map((frame) => frame.y + frame.height)) + config.borderWidth * 2,
      32,
      600,
    );
    changed(true);
  };
  const snap = node("input");
  snap.type = "checkbox";
  snap.id = "canvas-snap";
  snap.checked = true;
  snap.onchange = () => (canvasSnap = snap.checked);
  const snapLabel = node("label", "switchLabel");
  snapLabel.append(snap, node("span", "", "Snap"));
  const grid = node("input");
  grid.type = "checkbox";
  grid.id = "canvas-grid";
  grid.checked = true;
  grid.onchange = () => updateCanvasInspector();
  const gridLabel = node("label", "switchLabel");
  gridLabel.title =
    "Show the 24 px grid and shape labels while editing. These do not appear in OBS.";
  gridLabel.append(grid, node("span", "", "Grid"));
  const guides = node("input");
  guides.type = "checkbox";
  guides.id = "canvas-guides-enabled";
  guides.checked = true;
  guides.onchange = () => updateCanvasInspector();
  const guideLabel = node("label", "switchLabel");
  guideLabel.append(guides, node("span", "", "Guides"));
  toolbar.append(
    edit,
    labeled("Width", width),
    labeled("Height", height),
    trim,
    snapLabel,
    gridLabel,
    guideLabel,
  );
  document.querySelector(".preview-footer").after(toolbar);
  const help = node(
    "p",
    "canvas-help",
    "Shift-click layers to select several. Ctrl+G chains them; Ctrl+Shift+G unchains. Drag the chain label to move it. Drag handles to resize; hold Shift to keep proportions. Hold Alt while moving to bypass snapping. Alt+handle crops a single layer. Arrow keys move 1 px, Shift+arrows move 10 px. Ctrl+Z undoes; Ctrl+Shift+Z redoes. Esc clears the selection or cancels a drag.",
  );
  toolbar.after(help);
  const library = node("section", "canvas-library");
  library.id = "canvas-library";
  const heading = node("div", "layer-heading"),
    addLayer = node("button", "", "+ Add layer"),
    search = node("input"),
    list = node("div", "canvas-layer-list");
  addLayer.type = "button";
  addLayer.className = "primary";
  const addMenu = node("div", "layer-add-menu");
  addMenu.id = "designer-add-layer-menu";
  addMenu.hidden = true;
  addLayer.setAttribute("aria-expanded", "false");
  addLayer.setAttribute("aria-controls", addMenu.id);
  addLayer.onclick = () => {
    addMenu.hidden = !addMenu.hidden;
    addLayer.setAttribute("aria-expanded", String(!addMenu.hidden));
    if (!addMenu.hidden) {
      refreshAddTargets();
      parentChoice.focus();
    }
  };
  search.id = "designer-layer-search";
  search.type = "search";
  search.placeholder = "Find layers…";
  search.setAttribute("aria-label", "Find layers");
  search.oninput = updateCanvasInspector;
  list.id = "designer-layer-list";
  heading.append(node("h2", "", "Layers"), addLayer);
  const selectionHelp = node(
    "p",
    "designer-selection-help",
    "Click a layer to edit it. Shift-click to select several.",
  );
  library.append(heading, addMenu, search, list, selectionHelp);
  document.querySelector(".content-panel").append(library);
  const parentChoice = node("select");
  function refreshAddTargets() {
    parentChoice.replaceChildren(
      new Option("Canvas root", ""),
      ...designerLayers().map(
        ({ layer }) => new Option(layer.name || NAMES[layer.kind] || "Shape", layer.id),
      ),
    );
    const target = canvasTarget();
    parentChoice.value = target?.id || "";
  }
  const types = node("div", "layer-type-buttons");
  for (const [kind, name] of [
    ["shape", "Shape"],
    ["group", "Group"],
    ...KINDS.map((kind) => [kind, NAMES[kind]]),
  ]) {
    const button = node("button", "", name);
    button.onclick = () => {
      if (!addHierarchyLayer(kind, parentChoice.value)) return;
      addLayer.click();
      revealDesignerSelection();
      $("selection-dock").previousElementSibling?.focus({ preventScroll: true });
    };
    types.append(button);
  }
  addMenu.append(labeled("Add to", parentChoice), types);
  const inspector = node("section", "canvas-inspector");
  inspector.id = "canvas-inspector";
  inspector.hidden = true;
  document.querySelector(".left").append(inspector);
  const paletteClick = (event) => {
    const piece = event.target.closest(".piece");
    if (!piece || config.layoutMode !== "canvas") return;
    event.stopImmediatePropagation();
    const kind = KINDS.find((k) => NAMES[k] === piece.querySelector(".piece-name")?.textContent);
    if (!kind) return;
    addHierarchyLayer(kind, canvasTarget()?.id || "");
  };
  $("palette").addEventListener("click", paletteClick, true);
  const addFlowSegment = $("addSegment").onclick;
  $("addSegment").onclick = () => {
    if (config.layoutMode === "canvas") addHierarchyLayer("shape", canvasTarget()?.id || "");
    else addFlowSegment();
  };
  $("preview").onpointerdown = startCanvasGesture;
  const viewport = document.querySelector(".preview-wrap");
  viewport.addEventListener("pointerdown", startDesignerMarquee);
  viewport.addEventListener("click", (event) => {
    if (canvasGesture || event.composedPath().includes($("preview"))) return;
    clearDesignerSelection();
    updatePieceInspector();
  });
  $("preview").onclick = (event) => {
    if (canvasGesture || applyGradientPick(event)) return;
    const label = event.target.closest("[data-select-segment]");
    if (label) {
      selectDesignerLayer(label.dataset.selectSegment, event);
      if (!event.shiftKey && designerSelectedIds().length === 1) enableCanvas();
      updatePieceInspector();
      revealDesignerSelection();
      return;
    }
    const b = event.target.closest("[data-block-id]"),
      s = event.target.closest("[data-segment-id]");
    if (event.target.closest(".canvas-selection")) return;
    selectDesignerLayer(b?.dataset.blockId || s?.dataset.segmentId, event);
    updatePieceInspector();
    if (canvasTarget()) revealDesignerSelection();
  };
  $("preview").onkeydown = (event) => {
    if (["Enter", " "].includes(event.key)) {
      event.preventDefault();
      event.target.click();
      return;
    }
    const delta = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key];
    const target = canvasTarget();
    if (!delta || config.layoutMode !== "canvas") return;
    const distance = event.shiftKey ? 10 : 1;
    if (nudgeDesignerChain(delta[0] * distance, delta[1] * distance)) {
      event.preventDefault();
      focusCanvasTarget();
      return;
    }
    if (!target?.frame) return;
    event.preventDefault();
    const frame = {
      ...target.frame,
      x: bounded(target.frame.x + delta[0] * distance, 0, 960),
      y: bounded(target.frame.y + delta[1] * distance, 0, 600),
    };
    if (config.hierarchy) changeHierarchyFrame(target, frame);
    else Object.assign(target.frame, frame);
    changed();
    focusCanvasTarget();
  };
}
function renderDesignerLayerList(selection) {
  const library = $("designer-layer-list"),
    dock = $("selection-dock");
  if (!dock) return;
  const query = $("designer-layer-search").value.trim().toLowerCase();
  const matches = (name) => name.toLowerCase().includes(query);
  const items = (config.chains || [])
    .filter((chain) => matches(chain.name))
    .map((chain) => ({ id: chain.id, name: chain.name, type: "designerChain" }));
  if (config.hierarchy) {
    const tree = (id, depth) =>
      layerChildren(id)
        .sort((a, b) => (b.stack || 0) - (a.stack || 0))
        .flatMap((layer) => {
          const name = layer.name || NAMES[layer.kind] || "Shape";
          const children = tree(layer.id, depth + 1);
          return matches(name) || children.length
            ? [
                {
                  id: layer.id,
                  name,
                  depth,
                  child: depth > 0,
                  type: layer.kind ? "objectPiece" : "objectShape",
                  hidden: layer.enabled === false,
                },
                ...children,
              ]
            : [];
        });
    items.push(...tree("", 0));
  } else
    for (const row of [...config.segments].reverse()) {
      const name = row.name || "Shape";
      const pieces = [...row.blocks]
        .reverse()
        .filter((layer) => matches(name) || matches(layer.name || NAMES[layer.kind]));
      if (!matches(name) && !pieces.length) continue;
      items.push({ id: row.id, name, type: "objectShape", hidden: !row.enabled });
      for (const layer of pieces) {
        items.push({
          id: layer.id,
          name: layer.name || NAMES[layer.kind],
          type: "objectPiece",
          hidden: layer.enabled === false || (!row.enabled && !layer.absolute),
          child: !layer.absolute,
        });
      }
    }
  const signature = JSON.stringify(items);
  if (library.dataset.items !== signature) {
    library.dataset.items = signature;
    if (library.contains(dock)) library.after(dock);
    library.replaceChildren(
      ...items.map((item) => {
        const row = node("button", "canvas-object", item.name);
        row.type = "button";
        if (item.depth) row.style.paddingInlineStart = 12 + Math.min(item.depth, 6) * 14 + "px";
        if (item.type !== "designerChain") {
          row.draggable = true;
          row.ondragstart = (event) =>
            event.dataTransfer.setData("application/x-song-overlay-layer", item.id);
          row.ondragover = (event) => {
            if (event.dataTransfer.types.includes("application/x-song-overlay-layer"))
              event.preventDefault();
          };
          row.ondrop = (event) => {
            event.preventDefault();
            const id = event.dataTransfer.getData("application/x-song-overlay-layer");
            const source = designerLayers().find(({ layer }) => layer.id === id)?.layer;
            if (source) reparentDesignerLayer(source, item.id);
          };
        }
        row.id = "layer-" + item.type + "-" + item.id;
        row.dataset[item.type] = item.id;
        row.dataset.objectHidden = String(Boolean(item.hidden));
        row.classList.toggle("canvas-object-child", Boolean(item.child));
        row.classList.toggle("designer-chain-row", item.type === "designerChain");
        row.setAttribute("aria-controls", dock.id);
        row.onclick = (event) => {
          if (item.type === "designerChain") {
            if (designerChainId === item.id) clearDesignerSelection();
            else {
              const chain = config.chains?.find((entry) => entry.id === item.id);
              if (!chain) return;
              selectDesignerLayer(chain.members[0]);
              designerChainId = chain.id;
            }
          } else if (
            row.getAttribute("aria-expanded") === "true" &&
            designerSelectedIds().length === 1 &&
            !(event.shiftKey || event.ctrlKey || event.metaKey)
          )
            clearDesignerSelection();
          else selectDesignerLayer(item.id, event);
          updatePieceInspector();
          $(row.id)?.focus({ preventScroll: true });
          revealDesignerSelection();
        };
        return row;
      }),
    );
    if (!library.children.length)
      library.append(node("p", "empty-layer-list", "No matching layers"));
  }
  const primary = designerChainId || selectedPreviewPiece || selectedShapeId;
  const type = designerChainId
    ? "designerChain"
    : selectedPreviewPiece
      ? "objectPiece"
      : "objectShape";
  const active = $("layer-" + type + "-" + primary);
  for (const row of library.querySelectorAll(".canvas-object")) {
    const chain = row.dataset.designerChain;
    row.setAttribute("aria-expanded", String(row === active));
    row.classList.toggle(
      "layer-selected",
      chain
        ? chain === designerChainId
        : selection.includes(row.dataset.objectPiece || row.dataset.objectShape),
    );
  }
  dock.hidden = !active;
  if (!active) {
    if (library.contains(dock)) library.after(dock);
    dock.removeAttribute("aria-labelledby");
  } else {
    if (active.nextElementSibling !== dock) active.after(dock);
    dock.setAttribute("aria-labelledby", active.id);
  }
}
function revealDesignerSelection() {
  const dock = $("selection-dock");
  if (dock.hidden && designerSelectedIds().length && $("designer-layer-search").value) {
    $("designer-layer-search").value = "";
    updatePieceInspector();
  }
  if (!dock.hidden) revealDesignerControl(dock.previousElementSibling, false);
}
function updateCanvasInspector() {
  if (updatingCanvasInspector) return;
  const refocus = rememberSelectionFocus();
  updatingCanvasInspector = true;
  try {
    if (!$("canvas-toolbar")) return;
    document.body.dataset.canvasEditing = String(config.layoutMode === "canvas");
    const selection = designerSelectedIds();
    renderDesignerLayerList(selection);
    for (const key of ["width", "height"])
      if (document.activeElement !== $("canvas-" + key)) $("canvas-" + key).value = config[key];
    $("edit-canvas").textContent =
      config.layoutMode === "canvas" ? "Canvas editing active" : "Edit on canvas";
    $("edit-canvas").disabled = config.layoutMode === "canvas";
    $("preview")
      .querySelectorAll(".canvas-selection,.canvas-guide,.canvas-segment-label,.canvas-grid")
      .forEach((n) => n.remove());
    if ($("canvas-grid").checked) {
      if (config.layoutMode === "canvas") $("preview").append(node("div", "canvas-grid"));
      const stage = $("preview"),
        origin = stage.getBoundingClientRect(),
        scale = origin.width / stage.offsetWidth;
      for (const row of config.segments.filter((s) => s.enabled)) {
        const element = [...stage.children].find((n) => n.dataset.segmentId === row.id);
        if (!element) continue;
        const rect = element.getBoundingClientRect();
        const label = node("button", "canvas-segment-label", row.name || "Segment");
        label.type = "button";
        label.dataset.selectSegment = row.id;
        label.setAttribute("aria-label", "Select segment " + row.name);
        label.style.left = (rect.left - origin.left) / scale + "px";
        label.style.top = Math.max(0, (rect.top - origin.top) / scale - 20) + "px";
        stage.append(label);
      }
    }
    const target = canvasTarget(),
      panel = $("canvas-inspector");
    panel.hidden = !target && selection.length < 2;
    if (selection.length >= 2) {
      renderDesignerChainInspector(panel);
      return;
    }
    for (const el of $("preview").querySelectorAll("[data-segment-id]")) {
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute(
        "aria-label",
        "Select shape " + (config.segments.find((s) => s.id === el.dataset.segmentId)?.name || ""),
      );
    }
    if (!target) return;
    const row =
      config.segments.find((s) => s.id === selectedShapeId) ||
      config.segments.find((s) => s.blocks.includes(target));
    const heading = node("div", "canvas-actions layer-actions");
    heading.setAttribute("aria-label", "Layer actions");
    panel.replaceChildren(heading);
    addSelectionTools(panel, heading, row);
    const remove = node("button", "layer-delete", "Delete");
    remove.id = "canvas-delete";
    remove.title = "Delete selected layer";
    remove.onclick = deleteDesignerLayers;
    heading.append(remove);

    if (selectedPreviewPiece && !target.absolute) {
      const parent = node("button", "", "Select parent");
      parent.id = "select-parent-segment";
      parent.onclick = () => {
        selectDesignerLayer(row.id, { altKey: true });
        enableCanvas();
        updatePieceInspector();
      };
      heading.insertBefore(parent, remove);
    }
    if (!selectedPreviewPiece) {
      const tray = formatSegment(row);
      tray.hidden = false;
      panel.append(tray);
    }
    addGradientInspector(panel, target);
    const hierarchySection = layerInspectorSection("Layer hierarchy", target);
    addHierarchyInspector(hierarchySection.lastElementChild, target);
    panel.append(hierarchySection);
    setupLayerCrop(panel, target);
    if (config.layoutMode !== "canvas") {
      const edit = node("button", "", "Move and resize on canvas");
      edit.onclick = enableCanvas;
      panel.append(edit);
      return;
    }
    const geometry = layerInspectorSection("Position and size", target, true);
    panel.append(geometry);
    const body = geometry.lastElementChild;
    const fields = node("div", "canvas-fields");
    for (const key of ["x", "y", "width", "height"]) {
      const input = node("input");
      input.type = "number";
      input.min = ["width", "height"].includes(key) ? 1 : 0;
      input.max = ["x", "width"].includes(key) ? 960 : 600;
      input.value = target.frame?.[key] || 0;
      input.dataset.geometry = key;
      input.disabled =
        (target.lockSize ||
          (target.fitChildren && !target.scaleChildren && layerChildren(target.id).length > 0)) &&
        ["width", "height"].includes(key);
      input.onchange = () => {
        if (!input.reportValidity() || target.frame[key] === Number(input.value)) return;
        if (["width", "height"].includes(key)) {
          const next = { ...target.frame, [key]: Number(input.value) };
          if (key === "height" && target.lockRatio)
            next.width = (next.height * target.frame.width) / target.frame.height;
          resizeCanvasTarget(target, next);
        } else if (config.hierarchy)
          changeHierarchyFrame(target, { ...target.frame, [key]: Number(input.value) });
        else target.frame[key] = Number(input.value);
        queueMicrotask(() => changed());
      };
      fields.append(labeled(key[0].toUpperCase() + key.slice(1), input));
    }
    body.append(fields);
    const locks = node("div", "canvas-actions");
    for (const [key, label] of [
      ["lockSize", "Lock size"],
      ["lockRatio", "Lock aspect ratio"],
      ...(!selectedPreviewPiece && row.blocks.some((layer) => !layer.absolute)
        ? [["scaleContents", "Scale contents with segment"]]
        : []),
    ]) {
      const input = node("input");
      input.type = "checkbox";
      input.dataset.constraint = key;
      input.checked = key === "scaleContents" ? target[key] !== false : target[key] === true;
      input.onchange = () => {
        target[key] = input.checked;
        changed();
      };
      const control = node("label", "switchLabel");
      control.append(input, node("span", "", label));
      locks.append(control);
    }
    body.append(locks);
    if (!selectedPreviewPiece) {
      const shape = select(
        [
          "rectangle",
          "rounded",
          "ellipse",
          "triangle",
          "diamond",
          "hexagon",
          "chevron",
          "parallelogram",
          "star",
        ],
        row.shape || "rectangle",
        (v) => {
          row.shape = v;
          changed();
        },
      );
      panel.append(labeled("Shape", shape));
    }
    const alignment = node("div", "canvas-actions");
    alignment.setAttribute("aria-label", "Align selected object");
    for (const [label, axis, edge] of [
      ["Align left", "x", 0],
      ["Center horizontally", "x", 0.5],
      ["Align right", "x", 1],
      ["Align top", "y", 0],
      ["Center vertically", "y", 0.5],
      ["Align bottom", "y", 1],
    ]) {
      const button = node("button", "", label);
      button.onclick = () => {
        const parentFrame = config.hierarchy ? layerParent(target)?.frame : null;
        const limit =
            parentFrame || (selectedPreviewPiece && !target.absolute ? row.frame : config),
          size = axis === "x" ? "width" : "height";
        const value = bounded(
          (parentFrame?.[axis] || 0) + (limit[size] - target.frame[size]) * edge,
          0,
          axis === "x" ? 960 : 600,
        );
        if (config.hierarchy) changeHierarchyFrame(target, { ...target.frame, [axis]: value });
        else target.frame[axis] = value;
        changed();
      };
      alignment.append(button);
    }
    const arrange = layerInspectorSection("Align and order", target);
    arrange.lastElementChild.append(alignment);
    const actions = node("div", "canvas-actions");
    const layer = (label, delta) => {
      const button = node("button", "", label);
      button.onclick = () => {
        const list = designerLayers()
          .filter(({ layer, row: owner }) =>
            config.hierarchy
              ? (layer.parent || "") === (target.parent || "")
              : layer === owner || layer.absolute,
          )
          .map(({ layer }) => layer)
          .sort((a, b) => (a.stack || 0) - (b.stack || 0));
        const stack = list.includes(target);
        const order = stack ? list : row.blocks;
        const index = order.indexOf(target);
        const next = bounded(index + delta, 0, order.length - 1);
        if (index === next) return;
        order.splice(index, 1);
        order.splice(next, 0, target);
        if (stack) order.forEach((layer, position) => (layer.stack = position + 1));
        changed(true);
      };
      return button;
    };
    actions.append(layer("Send backward", -1), layer("Bring forward", 1));
    arrange.lastElementChild.append(actions);
    panel.append(arrange);
    if (selectedPreviewPiece && !target.absolute && config.segments.length > 1) {
      const move = select(
        config.segments.map((s) => s.id),
        row.id,
        (id) => {
          const next = config.segments.find((s) => s.id === id);
          row.blocks = row.blocks.filter((b) => b !== target);
          next.blocks.push(target);
          selectedShapeId = next.id;
          if (!target.absolute) {
            target.frame.x = 0;
            target.frame.y = 0;
          }
          changed(true);
        },
      );
      for (const option of move.options)
        option.textContent = config.segments.find((s) => s.id === option.value).name;
      panel.append(labeled("Move to shape", move));
    }
    $("preview").querySelector(".canvas-selection")?.remove();
    const el = selectedPreviewPiece
      ? [...$("preview").querySelectorAll("[data-block-id]")].find(
          (n) => n.dataset.blockId === selectedPreviewPiece,
        )
      : [...$("preview").children].find((n) => n.dataset.segmentId === row.id);
    if (!el && !config.hierarchy) return;
    if (!target.frame) return;
    const relative = selectedPreviewPiece && !target.absolute;
    drawDesignerSelection(
      {
        ...target.frame,
        x: target.frame.x + (relative ? (row.frame?.x || 0) + el.parentElement.clientLeft : 0),
        y: target.frame.y + (relative ? (row.frame?.y || 0) + el.parentElement.clientTop : 0),
      },
      target.lockSize ||
        (target.fitChildren && !target.scaleChildren && layerChildren(target.id).length > 0),
      false,
      target.frame,
    );
    drawGradientMarkers(target);
  } finally {
    updatingCanvasInspector = false;
    refocus();
  }
}
function drawDesignerSelection(frame, locked, chain, measurementFrame = frame) {
  const overlay = node(
    "div",
    chain ? "canvas-selection canvas-chain-selection" : "canvas-selection",
  );
  Object.assign(overlay.style, {
    left: frame.x + "px",
    top: frame.y + "px",
    width: frame.width + "px",
    height: frame.height + "px",
  });
  const measurement = node(
    "span",
    "canvas-measurement",
    frame.width + " \u00d7 " + frame.height + " px",
  );
  measurement.title = "X " + measurementFrame.x + ", Y " + measurementFrame.y;
  overlay.append(measurement);
  if (chain) {
    const move = node(
      "button",
      "canvas-chain-move",
      activeDesignerChain()?.name || "Selected layers",
    );
    move.type = "button";
    move.dataset.moveChain = "";
    move.title = "Drag to move these layers";
    overlay.append(move);
  }
  for (const corner of locked ? [] : ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
    const handle = node("span", "canvas-handle " + corner);
    handle.dataset.corner = corner;
    overlay.append(handle);
  }
  const stage = $("preview");
  stage.append(overlay);
  const scale = stage.getBoundingClientRect().width / stage.offsetWidth;
  overlay.classList.toggle("short-selection", frame.height * scale < 30);
  overlay.classList.toggle("narrow-selection", frame.width * scale < 30);
  measurement.style.left =
    Math.max(0, Math.min(frame.x, stage.clientWidth - measurement.offsetWidth)) - frame.x + "px";
  if (
    frame.y + frame.height + measurement.offsetHeight + 4 > stage.clientHeight &&
    frame.y > measurement.offsetHeight + 4
  )
    measurement.classList.add("above-selection");
  for (const guide of $("canvas-guides-enabled").checked ? canvasGuides : []) {
    const line = node("div", "canvas-guide " + guide.axis);
    Object.assign(
      line.style,
      guide.axis === "x"
        ? {
            left: guide.value + "px",
            top: guide.start + "px",
            height: guide.length + "px",
          }
        : {
            top: guide.value + "px",
            left: guide.start + "px",
            width: guide.length + "px",
          },
    );
    $("preview").append(line);
  }
}
function focusCanvasTarget() {
  const selector = selectedPreviewPiece ? "[data-block-id]" : "[data-segment-id]",
    id = selectedPreviewPiece || selectedShapeId;
  [...$("preview").querySelectorAll(selector)]
    .find((el) => (el.dataset.blockId || el.dataset.segmentId) === id)
    ?.focus({ preventScroll: true });
}
