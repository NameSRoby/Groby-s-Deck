/* exported fitHierarchyParents, addHierarchyInspector, addHierarchyLayer, groupHierarchySelection, addGradientInspector, applyGradientPick, drawGradientMarkers */
/** Canvas frames stay in overlay coordinates so reparenting can preserve placement. */
const layerChildren = (id) =>
  designerLayers()
    .map(({ layer }) => layer)
    .filter((layer) => (layer.parent || "") === id);
const layerParent = (layer) =>
  layer.parent && designerLayers().find((entry) => entry.layer.id === layer.parent)?.layer;
function layerDescendants(id) {
  const found = new Set([id]),
    children = [];
  for (const parent of found) {
    for (const layer of layerChildren(parent)) {
      if (found.has(layer.id)) continue;
      found.add(layer.id);
      children.push(layer);
    }
  }
  return children;
}
function enableLayerHierarchy() {
  if (config.hierarchy) return;
  const legacy = new Set(
    designerLayers()
      .filter(({ layer, row }) => layer !== row && !layer.absolute)
      .map(({ layer }) => layer.id),
  );
  // Flow presets first need measured coordinates, which enableCanvas captures.
  enableCanvas();
  for (const { layer, row } of designerLayers()) {
    if (layer === row) {
      layer.frame ||= { x: 0, y: 0, width: config.width, height: config.height };
      continue;
    }
    if (legacy.has(layer.id)) layer.parent = row.id;
    if (!layer.absolute && layer.frame) {
      layer.frame.x += row.frame?.x || 0;
      layer.frame.y += row.frame?.y || 0;
    }
    layer.absolute = true;
    layer.frame ||= { x: row.frame?.x || 0, y: row.frame?.y || 0, width: 40, height: 20 };
  }
  config.hierarchy = true;
}
function keepInsideParent(layer, frame) {
  if (!config.hierarchy) return frame;
  const parent = layerParent(layer);
  if (!parent?.frame || parent.freeform || parent.fitChildren) return frame;
  const p = parent.frame;
  frame.width = Math.min(frame.width, p.width);
  frame.height = Math.min(frame.height, p.height);
  frame.x = bounded(frame.x, p.x, p.x + p.width - frame.width);
  frame.y = bounded(frame.y, p.y, p.y + p.height - frame.height);
  return frame;
}
function canNestDesignerLayer(layer, id) {
  if (!id) return true;
  const target = designerLayers().find((entry) => entry.layer.id === id);
  if (!target || id === layer.id) return false;
  // Flow presets still express parentage through their block lists until converted.
  if (!config.hierarchy && target.row === layer && !target.layer.absolute) return false;
  return !layerDescendants(layer.id).some((entry) => entry.id === id);
}
function reparentDesignerLayer(layer, id) {
  if (!canNestDesignerLayer(layer, id)) return;
  OverlayDesignerEditing.begin();
  enableLayerHierarchy();
  if (id) layer.parent = id;
  else delete layer.parent;
  changeHierarchyFrame(layer, { ...layer.frame });
  changed(true);
  OverlayDesignerEditing.finish();
}
function hierarchyBaseline(layer) {
  return {
    frame: { ...layer.frame },
    children: (config.hierarchy ? layerDescendants(layer.id) : []).map((child) => ({
      child,
      frame: { ...child.frame },
      contentScale: child.contentScale || 1,
    })),
  };
}
function changeHierarchyFrame(layer, next, baseline = hierarchyBaseline(layer), resize = false) {
  const start = baseline.frame;
  keepInsideParent(layer, next);
  Object.assign(layer.frame, next);
  const scale = resize && layer.scaleChildren,
    sx = scale ? next.width / start.width : 1,
    sy = scale ? next.height / start.height : 1;
  for (const { child, frame, contentScale } of baseline.children) {
    Object.assign(child.frame, {
      x: bounded(next.x + (frame.x - start.x) * sx, 0, 960),
      y: bounded(next.y + (frame.y - start.y) * sy, 0, 600),
      width: bounded(frame.width * sx, 1, 960),
      height: bounded(frame.height * sy, 1, 600),
    });
    if (scale && child.kind)
      child.contentScale = Math.min(20, Math.max(0.05, contentScale * Math.min(sx, sy)));
  }
}
function fitHierarchyParents() {
  if (!config.hierarchy) return;
  for (const { layer } of designerLayers()
    .filter(({ layer }) => layer.fitChildren)
    .sort((a, b) => layerDepth(b.layer) - layerDepth(a.layer))) {
    const children = layerChildren(layer.id).filter((child) => child.frame);
    if (!children.length || !layer.frame) continue;
    const left = Math.min(...children.map(({ frame }) => frame.x));
    const top = Math.min(...children.map(({ frame }) => frame.y));
    const right = Math.max(...children.map(({ frame }) => frame.x + frame.width));
    const bottom = Math.max(...children.map(({ frame }) => frame.y + frame.height));
    Object.assign(layer.frame, {
      x: left,
      y: top,
      width: bounded(right - left, 1, 960),
      height: bounded(bottom - top, 1, 600),
    });
  }
}
function layerDepth(layer) {
  let depth = 0;
  for (let parent = layerParent(layer); parent && depth < 40; parent = layerParent(parent)) depth++;
  return depth;
}
function addHierarchyInspector(panel, target) {
  const entries = designerLayers();
  const invalid = new Set([target.id, ...layerDescendants(target.id).map((child) => child.id)]);
  const parent = select(
    ["", ...entries.filter(({ layer }) => !invalid.has(layer.id)).map(({ layer }) => layer.id)],
    target.parent ||
      (!config.hierarchy && target.kind && !target.absolute
        ? entries.find(({ layer }) => layer === target)?.row.id
        : "") ||
      "",
    (id) => reparentDesignerLayer(target, id),
  );
  parent.options[0].textContent = "Canvas root";
  for (const option of [...parent.options].slice(1)) {
    const item = entries.find(({ layer }) => layer.id === option.value).layer;
    option.textContent = item.name || NAMES[item.kind] || "Shape";
  }
  panel.append(labeled("Parent layer", parent));
  for (const [key, title] of [
    ["freeform", "Allow freeform children"],
    ["scaleChildren", "Scale children on resize"],
    ["fitChildren", "Fit parent to children"],
    ...(!target.kind ? [["hideWhenEmpty", "Hide panel when empty"]] : []),
  ]) {
    const input = node("input");
    input.type = "checkbox";
    input.checked = target[key] === true;
    input.dataset.hierarchyOption = key;
    input.onchange = () => {
      enableLayerHierarchy();
      target[key] = input.checked;
      changed(true);
    };
    const label = node("label", "switchLabel");
    label.append(input, node("span", "", title));
    panel.append(label);
  }
}
function makeHierarchyShape(parent, group) {
  const shape = {
    id: "shape-" + Date.now().toString(36) + "-" + sequence++,
    name: group ? "Group" : config.segments.length ? "Shape" : "Track card",
    enabled: true,
    direction: "column",
    align: "left",
    size: "wide",
    shape: "rounded",
    frame: { x: 0, y: 0, width: Math.min(config.width, 340), height: Math.min(config.height, 80) },
    style: {
      surface: "",
      accent: "",
      opacity: group ? 0 : null,
      padding: 0,
      radius: 12,
      accentWidth: 0,
    },
    blocks: [],
    ...(group ? { scaleChildren: true } : {}),
  };
  if (parent) shape.parent = parent.id;
  return shape;
}

function addHierarchyLayer(kind, parentId) {
  const isShape = kind === "shape" || kind === "group";
  const count = config.segments.reduce((sum, row) => sum + row.blocks.length, 0);
  if (
    isShape
      ? config.segments.filter((row) => !row.internal || row.blocks.length).length >= 8
      : count >= 32
  ) {
    status(
      isShape
        ? "This overlay supports up to eight shapes."
        : "This overlay supports up to 32 widgets.",
    );
    return false;
  }
  OverlayDesignerEditing.begin();
  enableLayerHierarchy();
  const parent = designerLayers().find(({ layer }) => layer.id === parentId)?.layer;
  if (!isShape && !config.segments.length) {
    const holder = makeHierarchyShape(null, true);
    holder.enabled = false;
    holder.internal = true;
    config.segments.push(holder);
  }
  const layer = isShape ? makeHierarchyShape(parent, kind === "group") : addBlock(kind, 0);
  if (isShape) {
    config.segments = config.segments.filter((row) => !row.internal || row.blocks.length);
    config.segments.push(layer);
  }
  if (parent?.frame) {
    layer.parent = parent.id;
    placeHierarchyChild(layer, parent);
  }
  selectDesignerLayer(layer.id);
  changed(true);
  OverlayDesignerEditing.finish();
  return true;
}

function placeHierarchyChild(layer, parent) {
  const box = parent.frame,
    frame = layer.frame;
  const inset = Math.min(8, Math.floor(Math.min(box.width, box.height) / 4));
  const left = box.x + inset,
    top = box.y + inset;
  if (!layer.kind) {
    frame.width = Math.min(frame.width, Math.max(1, box.width - inset * 2));
    frame.height = Math.min(frame.height, Math.max(1, box.height - inset * 2));
  }
  const glyphAtBottom = layer.kind === "progress" || layer.kind === "remaining";
  const first = {
    x: left,
    y: glyphAtBottom ? Math.max(top, box.y + box.height - inset - frame.height) : top,
  };
  const siblings = layerChildren(parent.id).filter(
    (child) => child !== layer && child.frame && child.enabled !== false,
  );
  const candidates = [
    first,
    ...siblings.flatMap(({ frame: f }) => [
      { x: f.x + f.width + inset, y: first.y },
      { x: left, y: f.y + f.height + inset },
    ]),
  ];
  const fits = ({ x, y }) =>
    x + frame.width <= box.x + box.width - inset &&
    y + frame.height <= box.y + box.height - inset &&
    !siblings.some(
      ({ frame: f }) =>
        x < f.x + f.width && x + frame.width > f.x && y < f.y + f.height && y + frame.height > f.y,
    );
  Object.assign(frame, candidates.find(fits) || first);
  keepInsideParent(layer, frame);
}

function groupHierarchySelection() {
  const selected = new Set(designerSelectedIds());
  const entries = designerLayers().map(({ layer }) => layer);
  const roots = entries.filter(
    (layer) =>
      selected.has(layer.id) &&
      !entries.some(
        (ancestor) =>
          ancestor !== layer &&
          selected.has(ancestor.id) &&
          layerDescendants(ancestor.id).includes(layer),
      ),
  );
  if (roots.length < 2) return status("Select two or more sibling layers to group.");
  if (config.segments.length >= 8) return status("This overlay supports up to eight shapes.");
  OverlayDesignerEditing.begin();
  enableLayerHierarchy();
  const parent = roots.every((layer) => layer.parent === roots[0].parent)
    ? layerParent(roots[0])
    : null;
  const group = makeHierarchyShape(parent, true);
  group.fitChildren = true;
  config.segments.push(group);
  for (const layer of roots) layer.parent = group.id;
  selectDesignerLayer(group.id);
  changed(true);
  OverlayDesignerEditing.finish();
}

let gradientPick = null;
const openLayerSections = new Set();
function layerInspectorSection(title, layer, defaultOpen = false) {
  const key = layer.id + ":" + title;
  const section = inspectorSection(title, defaultOpen !== openLayerSections.has(key));
  const remember = () => {
    if (section.open !== defaultOpen) openLayerSections.add(key);
    else openLayerSections.delete(key);
  };
  section.firstElementChild.onclick = (event) => {
    event.preventDefault();
    section.open = !section.open;
    remember();
  };
  section.ontoggle = () => {
    if (section.isConnected) remember();
  };
  return section;
}

function addGradientInspector(panel, target) {
  if (["artwork", "progress"].includes(target.kind)) return;
  const section = layerInspectorSection(target.kind ? "Text fill" : "Fill", target);
  const body = section.lastElementChild;
  const mode = select(
    ["solid", "linear", "radial", "points"],
    target.gradient?.mode || "solid",
    (value) => {
      cancelGradientPick();
      if (value === "solid") delete target.gradient;
      else if (target.gradient) target.gradient.mode = value;
      else
        target.gradient = {
          mode: value,
          points: [
            {
              x: value === "radial" ? 50 : 0,
              y: 50,
              color:
                target.style?.color ||
                target.style?.surface ||
                (target.kind ? config.text : config.surface),
            },
            { x: 100, y: 50, color: config.accent },
          ],
        };
      changed(true);
    },
  );
  for (const [i, title] of [
    "Solid",
    "Linear gradient",
    "Radial gradient",
    "Freeform color points",
  ].entries())
    mode.options[i].textContent = title;
  body.append(labeled("Fill type", mode));
  if (target.gradient) {
    const place = (indices) => {
      enableLayerHierarchy();
      gradientPick = { id: target.id, indices };
      $("preview").classList.add("placing-gradient");
      status(
        "Click inside " +
          (target.name || NAMES[target.kind] || "the shape") +
          " to place the " +
          (indices.length > 1 ? "gradient start, then its end." : "color point."),
      );
    };
    if (target.gradient.mode !== "points") {
      const endpoints = node("button", "", "Place start and end on canvas");
      endpoints.onclick = () => place([0, target.gradient.points.length - 1]);
      body.append(endpoints);
    }
    target.gradient.points.forEach((point, index) => {
      const row = node("div", "gradient-point-controls");
      const color = node("input");
      color.type = "color";
      color.value = point.color;
      color.setAttribute("aria-label", "Color point " + (index + 1));
      color.onchange = () => {
        point.color = color.value;
        changed();
      };
      const move = node("button", "", "Place point " + (index + 1));
      move.onclick = () => place([index]);
      row.append(color, move);
      if (target.gradient.points.length > 2) {
        const remove = node("button", "", "Remove");
        remove.setAttribute("aria-label", "Remove point " + (index + 1));
        remove.onclick = () => {
          cancelGradientPick();
          target.gradient.points.splice(index, 1);
          changed(true);
        };
        row.append(remove);
      }
      body.append(row);
    });
    const add = node("button", "", "+ Color point");
    add.disabled = target.gradient.points.length >= 8;
    add.onclick = () => {
      const index = target.gradient.points.length;
      target.gradient.points.splice(target.gradient.mode === "points" ? index : index - 1, 0, {
        x: 50,
        y: 50,
        color: config.accent,
      });
      changed();
      place([target.gradient.mode === "points" ? index : index - 1]);
    };
    body.append(add);
  }
  panel.append(section);
}
function cancelGradientPick() {
  if (!gradientPick) return false;
  gradientPick = null;
  $("preview").classList.remove("placing-gradient");
  return true;
}
function applyGradientPick(event) {
  if (!gradientPick) return false;
  const target = canvasTarget();
  if (target?.id !== gradientPick.id || !target.gradient || !target.frame)
    return cancelGradientPick();
  const stage = $("preview"),
    bounds = stage.getBoundingClientRect(),
    f = target.frame;
  const x = ((event.clientX - bounds.left) * stage.offsetWidth) / bounds.width - f.x;
  const y = ((event.clientY - bounds.top) * stage.offsetHeight) / bounds.height - f.y;
  if (x < -3 || y < -3 || x > f.width + 3 || y > f.height + 3) {
    status("Click inside the selected layer to place the color point.");
    return true;
  }
  Object.assign(target.gradient.points[gradientPick.indices.shift()], {
    x: bounded((100 * x) / f.width, 0, 100),
    y: bounded((100 * y) / f.height, 0, 100),
  });
  const more = gradientPick.indices.length;
  if (!more) cancelGradientPick();
  changed();
  if (more) {
    stage.classList.add("placing-gradient");
    status("Click inside the layer to place the gradient end.");
  }
  return true;
}
function drawGradientMarkers(target) {
  $("preview").classList.toggle("placing-gradient", gradientPick?.id === target.id);
  if (!target.gradient) return;
  const selection = $("preview").querySelector(".canvas-selection");
  if (!selection) return;
  for (const [index, point] of target.gradient.points.entries()) {
    const marker = node("span", "canvas-gradient-marker", String(index + 1));
    marker.style.left = point.x + "%";
    marker.style.top = point.y + "%";
    marker.style.backgroundColor = point.color;
    selection.append(marker);
  }
}
