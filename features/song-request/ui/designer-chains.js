/* exported startDesignerMarquee, detachDesignerLayers, startDesignerChainGesture, nudgeDesignerChain, renderDesignerChainInspector */
/** Chains are editor-only relationships between existing canvas layers. */
let designerSelection = new Set(),
  designerChainId = "";

function designerLayers() {
  return config.segments.flatMap((row) => [
    ...(row.internal ? [] : [{ layer: row, row }]),
    ...row.blocks.map((layer) => ({ layer, row })),
  ]);
}
function activeDesignerChain() {
  return config.chains?.find((chain) => chain.id === designerChainId);
}
function designerSelectedIds() {
  const primary = selectedPreviewPiece || selectedShapeId;
  return (
    activeDesignerChain()?.members ||
    (designerSelection.size ? [...designerSelection] : primary ? [primary] : [])
  );
}
function clearDesignerSelection() {
  cancelGradientPick();
  designerSelection.clear();
  designerChainId = "";
  selectedShapeId = selectedPreviewPiece = "";
}
function selectDesignerLayer(id, event = {}) {
  const entry = designerLayers().find(({ layer }) => layer.id === id);
  if (!entry) {
    clearDesignerSelection();
    return;
  }
  if (event.shiftKey || event.ctrlKey || event.metaKey) {
    designerSelection = new Set(designerSelectedIds());
    designerChainId = "";
    if (designerSelection.has(id)) designerSelection.delete(id);
    else designerSelection.add(id);
    if (!designerSelection.has(id)) {
      const last = [...designerSelection].at(-1);
      if (!last) return clearDesignerSelection();
      const remaining = new Set(designerSelection);
      selectDesignerLayer(last, { altKey: true });
      designerSelection = remaining;
      return;
    }
  } else {
    designerSelection.clear();
    designerChainId = "";
  }
  selectedShapeId = entry.row.id;
  selectedPreviewPiece = entry.layer === entry.row ? "" : id;
}
function startDesignerMarquee(event) {
  const stage = $("preview"),
    viewport = event.currentTarget;
  if (
    event.button !== 0 ||
    gradientPick ||
    event.target.closest("[data-block-id],[data-segment-id],[data-corner],[data-move-chain],button")
  )
    return;
  const prior = event.shiftKey ? designerSelectedIds() : [];
  const bounds = viewport.getBoundingClientRect();
  const box = node("div", "designer-marquee");
  let matches = [];
  const move = (pointer) => {
    if (pointer.pointerId !== event.pointerId) return;
    if (
      !canvasGesture &&
      Math.hypot(pointer.clientX - event.clientX, pointer.clientY - event.clientY) < 4
    )
      return;
    canvasGesture = true;
    if (!box.isConnected) viewport.append(box);
    const left = Math.max(bounds.left, Math.min(event.clientX, pointer.clientX));
    const top = Math.max(bounds.top, Math.min(event.clientY, pointer.clientY));
    const right = Math.min(bounds.right, Math.max(event.clientX, pointer.clientX));
    const bottom = Math.min(bounds.bottom, Math.max(event.clientY, pointer.clientY));
    Object.assign(box.style, {
      left: left - bounds.left + "px",
      top: top - bounds.top + "px",
      width: right - left + "px",
      height: bottom - top + "px",
    });
    matches = [...stage.querySelectorAll("[data-segment-id],[data-block-id]")]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.left >= left && rect.right <= right && rect.top >= top && rect.bottom <= bottom;
      })
      .map((element) => element.dataset.blockId || element.dataset.segmentId);
  };
  const finish = (reason) => {
    if (reason.pointerId !== undefined && reason.pointerId !== event.pointerId) return;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    window.removeEventListener("keydown", cancel);
    if (!box.isConnected) return;
    box.remove();
    if (reason.type === "pointerup") {
      const ids = [...new Set([...prior, ...matches])];
      selectDesignerLayer(ids.at(-1));
      if (ids.length > 1) designerSelection = new Set(ids);
      updatePieceInspector();
      focusCanvasTarget();
    }
    setTimeout(() => (canvasGesture = null), 0);
  };
  const cancel = (keyboard) => {
    if (keyboard.key === "Escape") finish(keyboard);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
  window.addEventListener("keydown", cancel);
}
function detachDesignerLayers() {
  let detached = false;
  for (const { layer, row } of designerLayers()) {
    if (layer === row || layer.absolute || !row.enabled || !layer.frame || !row.frame) continue;
    const element = $("preview").querySelector('[data-block-id="' + layer.id + '"]');
    layer.frame.x += row.frame.x + (element?.parentElement.clientLeft || 0);
    layer.frame.y += row.frame.y + (element?.parentElement.clientTop || 0);
    layer.absolute = true;
    detached = true;
  }
  return detached;
}
function removeDesignerChainMembers(ids) {
  if (!config.chains) return;
  config.chains = config.chains
    .map((chain) => ({ ...chain, members: chain.members.filter((id) => !ids.has(id)) }))
    .filter((chain) => chain.members.length >= 2);
}
function createDesignerChain() {
  const ids = designerSelectedIds();
  if (ids.length < 2) return status("Shift-click two or more layers to chain them.");
  if (activeDesignerChain()) return;
  OverlayDesignerEditing.begin();
  enableCanvas();
  if (
    designerLayers().filter(({ layer }) => ids.includes(layer.id) && layer.frame).length !==
    ids.length
  ) {
    OverlayDesignerEditing.finish(true);
    return status("Show these layers before chaining them.");
  }
  removeDesignerChainMembers(new Set(ids));
  const chain = {
    id: "chain-" + Date.now().toString(36) + "-" + sequence++,
    name: "Chain " + ((config.chains?.length || 0) + 1),
    members: ids,
  };
  (config.chains ||= []).push(chain);
  designerSelection.clear();
  designerChainId = chain.id;
  changed(true);
  OverlayDesignerEditing.finish();
  revealDesignerSelection();
}
function unchainDesignerLayers() {
  const ids = new Set(designerSelectedIds());
  if (!config.chains?.some((chain) => chain.members.some((id) => ids.has(id)))) return;
  removeDesignerChainMembers(ids);
  designerChainId = "";
  designerSelection = ids;
  changed(true);
}
function deleteDesignerLayers() {
  const ids = new Set(designerSelectedIds());
  const remaining = config.segments.filter((row) => !ids.has(row.id));
  if (config.hierarchy) {
    const removed = new Map(
      designerLayers()
        .filter(({ layer }) => ids.has(layer.id))
        .map(({ layer }) => [layer.id, layer]),
    );
    for (const { layer } of designerLayers()) {
      if (ids.has(layer.id)) continue;
      let id = layer.parent;
      while (removed.has(id)) id = removed.get(id).parent;
      if (id) layer.parent = id;
      else delete layer.parent;
    }
    if (!remaining.length) {
      const holder = makeHierarchyShape(null, true);
      holder.enabled = false;
      holder.internal = true;
      remaining.push(holder);
    }
  } else if (!remaining.length)
    return status("Keep one shape to hold the overlay. You can hide it.");
  for (const row of config.segments) {
    if (ids.has(row.id)) {
      for (const layer of row.blocks) {
        if (layer.absolute && !ids.has(layer.id)) remaining[0].blocks.push(layer);
        else ids.add(layer.id);
      }
    }
    row.blocks = row.blocks.filter((layer) => !ids.has(layer.id));
  }
  config.segments = remaining;
  removeDesignerChainMembers(ids);
  clearDesignerSelection();
  changed(true);
}
function duplicateDesignerChain() {
  const ids = new Set(designerSelectedIds());
  if (config.hierarchy)
    for (const id of [...ids]) for (const child of layerDescendants(id)) ids.add(child.id);
  const selected = designerLayers().filter(({ layer }) => ids.has(layer.id));
  const shapeCount = selected.filter(({ layer, row }) => layer === row).length;
  const widgetCount = designerLayers().length - config.segments.length;
  if (config.segments.length + shapeCount > 8 || widgetCount + selected.length - shapeCount > 32)
    return status("This design supports up to eight shapes and 32 widgets.");
  const chain = activeDesignerChain();
  OverlayDesignerEditing.begin();
  enableCanvas();
  if (!config.hierarchy && !chainGeometry()) {
    OverlayDesignerEditing.finish(true);
    return status("Show these layers before duplicating them.");
  }
  const copies = new Map(),
    owners = new Map();
  for (const { layer, row } of selected) {
    const copy = structuredClone(layer);
    copy.id = "copy-" + Date.now().toString(36) + "-" + sequence++;
    copy.frame.x = bounded(copy.frame.x + 12, 0, 960);
    copy.frame.y = bounded(copy.frame.y + 12, 0, 600);
    copies.set(layer.id, copy.id);
    if (layer === row) {
      copy.name = ((copy.name || "Shape") + " copy").slice(0, 40);
      copy.blocks = [];
      owners.set(row.id, copy);
      config.segments.push(copy);
    } else {
      (owners.get(row.id) || row).blocks.push(copy);
    }
  }
  if (config.hierarchy) {
    for (const { layer } of designerLayers()) {
      if (![...copies.values()].includes(layer.id)) continue;
      if (copies.has(layer.parent)) layer.parent = copies.get(layer.parent);
      keepInsideParent(layer, layer.frame);
    }
  }
  const members = designerSelectedIds().map((id) => copies.get(id));
  selectDesignerLayer(members[0]);
  if (chain) {
    designerChainId = "chain-" + Date.now().toString(36) + "-" + sequence++;
    config.chains.push({ id: designerChainId, name: (chain.name + " copy").slice(0, 40), members });
  } else if (members.length > 1) designerSelection = new Set(members);
  changed(true);
  OverlayDesignerEditing.finish();
  focusCanvasTarget();
}
function chainGeometry() {
  const ids = designerSelectedIds();
  if (ids.length < 2 || config.layoutMode !== "canvas") return null;
  const rows = designerLayers()
    .filter(
      ({ layer, row }) =>
        ids.includes(layer.id) && layer.frame && (row === layer || layer.absolute),
    )
    .map(({ layer }) => ({ layer, before: structuredClone(layer) }));
  if (rows.length !== ids.length) return null;
  if (config.hierarchy) {
    const ancestry = new Map(rows.map(({ layer }) => [layer.id, hierarchyBaseline(layer)]));
    for (const entry of rows) {
      entry.nested = rows.some(
        ({ layer }) =>
          layer !== entry.layer &&
          ancestry.get(layer.id).children.some(({ child }) => child.id === entry.layer.id),
      );
      entry.hierarchy = ancestry.get(entry.layer.id);
      if (entry.nested) entry.hierarchy.children = [];
    }
  }
  const frames = rows.map(({ before }) => before.frame);
  const x = Math.min(...frames.map((frame) => frame.x)),
    y = Math.min(...frames.map((frame) => frame.y));
  return {
    rows,
    start: {
      x,
      y,
      width: Math.max(...frames.map((frame) => frame.x + frame.width)) - x,
      height: Math.max(...frames.map((frame) => frame.y + frame.height)) - y,
    },
  };
}
function applyDesignerChain({ rows, start }, next) {
  const sx = next.width / start.width,
    sy = next.height / start.height;
  for (const { layer, before, hierarchy } of [...rows].sort(
    (a, b) => Number(a.nested || false) - Number(b.nested || false),
  )) {
    const frame = {
      x: bounded(next.x + (before.frame.x - start.x) * sx, 0, 960),
      y: bounded(next.y + (before.frame.y - start.y) * sy, 0, 600),
      width: bounded(before.frame.width * sx, 1, 960),
      height: bounded(before.frame.height * sy, 1, 600),
    };
    if (before.crop) {
      layer.crop = {
        left: Math.round(before.crop.left * sx),
        right: Math.round(before.crop.right * sx),
        top: Math.round(before.crop.top * sy),
        bottom: Math.round(before.crop.bottom * sy),
      };
    }
    if (hierarchy) changeHierarchyFrame(layer, frame, hierarchy, true);
    else Object.assign(layer.frame, frame);
    if (layer.blocks) {
      if (before.style?.radius != null)
        layer.style.radius = bounded(before.style.radius * Math.min(sx, sy), 0, 48);
    } else {
      layer.contentScale = Math.max(
        0.05,
        Math.min(20, (before.contentScale || 1) * Math.min(sx, sy)),
      );
    }
  }
}
function snapChainPosition(frame, excluded, tolerance, corner) {
  const guides = [];
  for (const [axis, size, oppositeSize] of [
    ["x", "width", "height"],
    ["y", "height", "width"],
  ]) {
    const near = corner?.includes(axis === "x" ? "w" : "n");
    const far = corner?.includes(axis === "x" ? "e" : "s");
    if (corner && !near && !far) continue;
    const anchors = (start, width) => [start, start + width / 2, start + width];
    const room = config[size];
    const targets = [
      ...anchors(0, room),
      ...designerLayers().flatMap(({ layer, row }) => {
        if (
          excluded.has(layer.id) ||
          (!row.enabled && !layer.absolute) ||
          layer.enabled === false ||
          !layer.frame ||
          (layer !== row && !layer.absolute)
        )
          return [];
        return anchors(layer.frame[axis], layer.frame[size]);
      }),
    ];
    let best;
    const sources = near
      ? [frame[axis]]
      : far
        ? [frame[axis] + frame[size]]
        : anchors(frame[axis], frame[size]);
    for (const target of targets)
      for (const origin of sources) {
        const delta = target - origin;
        if (
          (near && (frame[axis] + delta < 0 || frame[size] - delta < 1)) ||
          (far && frame[size] + delta < 1)
        )
          continue;
        if (Math.abs(delta) <= tolerance && (!best || Math.abs(delta) < Math.abs(best.delta)))
          best = { target, delta };
      }
    if (!best) continue;
    if (!far) frame[axis] += best.delta;
    if (corner) frame[size] += near ? -best.delta : best.delta;
    guides.push({ axis, value: best.target, start: 0, length: config[oppositeSize] });
  }
  return guides;
}
function startDesignerChainGesture(event, corner, initialMove) {
  const geometry = chainGeometry();
  if (!geometry || (corner && geometry.rows.some(({ layer }) => layer.lockSize))) return;
  const { start } = geometry;
  const stage = $("preview");
  const scale = stage.getBoundingClientRect().width / stage.offsetWidth;
  const ids = new Set(designerSelectedIds());
  event.preventDefault();
  OverlayDesignerEditing.begin();
  canvasGesture = true;
  const move = (pointer) => {
    const dx = (pointer.clientX - event.clientX) / scale,
      dy = (pointer.clientY - event.clientY) / scale,
      next = { ...start };
    canvasGuides = [];
    if (!corner) {
      next.x = bounded(start.x + dx, 0, Math.max(0, 960 - start.width));
      next.y = bounded(start.y + dy, 0, Math.max(0, 600 - start.height));
      if (canvasSnap && !pointer.altKey) canvasGuides = snapChainPosition(next, ids, 6 / scale);
      next.x = bounded(next.x, 0, Math.max(0, 960 - start.width));
      next.y = bounded(next.y, 0, Math.max(0, 600 - start.height));
    } else {
      const west = corner.includes("w"),
        north = corner.includes("n");
      if (/[we]/.test(corner)) next.width += west ? -dx : dx;
      if (/[ns]/.test(corner)) next.height += north ? -dy : dy;
      const maxWidth = west ? start.x + start.width : 960 - start.x;
      const maxHeight = north ? start.y + start.height : 600 - start.y;
      if (pointer.shiftKey) {
        const sx = next.width / start.width,
          sy = next.height / start.height;
        const ratio = Math.max(
          0.01,
          Math.min(
            maxWidth / start.width,
            maxHeight / start.height,
            Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy,
          ),
        );
        next.width = start.width * ratio;
        next.height = start.height * ratio;
      }
      next.width = bounded(next.width, 1, Math.max(1, maxWidth));
      next.height = bounded(next.height, 1, Math.max(1, maxHeight));
      if (west) next.x = start.x + start.width - next.width;
      if (north) next.y = start.y + start.height - next.height;
      if (canvasSnap && !pointer.altKey && !pointer.shiftKey) {
        canvasGuides = snapChainPosition(next, ids, 6 / scale, corner);
      }
    }
    applyDesignerChain(geometry, next);
    config.preset = "custom";
    renderPreview();
  };
  const end = (reason) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    window.removeEventListener("keydown", cancel);
    canvasGuides = [];
    OverlayDesignerEditing.finish(reason.type === "pointercancel" || reason.key === "Escape");
    sync();
    focusCanvasTarget();
    setTimeout(() => (canvasGesture = null), 0);
  };
  const cancel = (keyboard) => {
    if (keyboard.key !== "Escape") return;
    keyboard.preventDefault();
    end(keyboard);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  window.addEventListener("keydown", cancel);
  if (initialMove) move(initialMove);
}
function nudgeDesignerChain(dx, dy) {
  const geometry = chainGeometry();
  if (!geometry) return false;
  const { start } = geometry;
  applyDesignerChain(geometry, {
    ...start,
    x: bounded(start.x + dx, 0, Math.max(0, 960 - start.width)),
    y: bounded(start.y + dy, 0, Math.max(0, 600 - start.height)),
  });
  changed();
  return true;
}
function renderDesignerChainInspector(panel) {
  const ids = designerSelectedIds(),
    chain = activeDesignerChain(),
    geometry = chainGeometry();
  panel.replaceChildren(node("p", "", ids.length + " layers"));
  if (chain) {
    const name = node("input");
    name.maxLength = 40;
    name.dataset.editName = "chain";
    name.value = chain.name;
    name.onchange = () => {
      chain.name = name.value.trim() || chain.name;
      changed(true);
    };
    panel.append(labeled("Chain name", name));
  }
  const controls = node("div", "canvas-actions");
  const action = node("button", "", chain ? "Unchain layers" : "Chain layers");
  action.type = "button";
  action.id = chain ? "designer-unchain" : "designer-chain";
  action.onclick = chain ? unchainDesignerLayers : createDesignerChain;
  const clear = node("button", "", "Deselect");
  clear.onclick = () => {
    clearDesignerSelection();
    updatePieceInspector();
  };
  const duplicate = node("button", "", "Duplicate");
  duplicate.onclick = duplicateDesignerChain;
  const remove = node("button", "", "Delete selected");
  remove.onclick = deleteDesignerLayers;
  const group = node("button", "", "Group selected layers");
  group.onclick = groupHierarchySelection;
  controls.append(group, action, duplicate, remove, clear);
  panel.append(controls);
  if (!geometry) return;
  const locked = geometry.rows.some(({ layer }) => layer.lockSize);
  const fields = node("div", "canvas-fields");
  for (const key of ["x", "y", "width", "height"]) {
    const size = key === "width" || key === "height";
    const input = node("input");
    input.type = "number";
    input.min = size ? 1 : 0;
    const limit = key === "width" || key === "x" ? 960 : 600;
    input.max = Math.max(
      Number(input.min),
      limit - geometry.start[{ width: "x", height: "y", x: "width", y: "height" }[key]],
    );
    input.value = geometry.start[key];
    input.dataset.chainGeometry = key;
    input.disabled = size && locked;
    input.onchange = () => {
      if (!input.reportValidity()) return;
      const now = chainGeometry();
      if (now) applyDesignerChain(now, { ...now.start, [key]: Number(input.value) });
      changed(true);
    };
    fields.append(labeled(key.toUpperCase(), input));
  }
  panel.append(fields);
  drawDesignerSelection(geometry.start, locked, true);
}
