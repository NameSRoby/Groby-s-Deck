import { button, element, field, numberInput, svgElement } from "./room-visual-controls.js";

const sources = {
  t: "Elapsed time",
  phase: "Cycle phase",
  axis: "Direction",
  x: "Room X",
  y: "Room Y",
  z: "Room Z",
  radius: "Distance from center",
  radial: "Room radius",
  strip: "Strip position mix",
  width: "Clip width",
  seed: "Fixture seed",
  colors: "Palette size",
  pi: "Pi",
  clip_progress: "Clip progress",
};
const outputs = { color: "Palette index", level: "Brightness", mix: "Palette blend" };
const tools = {
  value: ["Value", "Number"],
  curve: ["Keyframe curve"],
  "+": ["Add", "First", "Second"],
  "-": ["Subtract", "From", "Subtract"],
  "*": ["Multiply", "Value", "Multiplier"],
  "/": ["Divide", "Value", "Divisor"],
  "%": ["Remainder", "Value", "Divisor"],
  "^": ["Power", "Base", "Exponent"],
  negate: ["Reverse sign", "Value"],
  abs: ["Absolute value", "Value"],
  floor: ["Round down", "Value"],
  min: ["Minimum", "First", "Second"],
  max: ["Maximum", "First", "Second"],
  crest: ["Wave (0–1)", "Cycles"],
  sin: ["Sine", "Angle (radians)"],
  cos: ["Cosine", "Angle (radians)"],
  wrap: ["Repeat (0–1)", "Cycles"],
  clamp: ["Limit (0–1)", "Value"],
  ease: ["Smooth step", "Progress"],
  noise: ["Seeded random", "Seed"],
  choose: ["Switch", "Condition", "If true", "If false"],
  "<": ["Less than", "First", "Second"],
  ">": ["Greater than", "First", "Second"],
  "<=": ["At most", "First", "Second"],
  ">=": ["At least", "First", "Second"],
  "==": ["Equal", "First", "Second"],
};
const groups = {
  Sources: Object.keys(sources).map((name) => "input:" + name),
  Values: ["value", "+", "-", "*", "/", "%", "^", "negate", "abs", "floor", "min", "max"],
  Motion: ["curve", "crest", "sin", "cos", "wrap", "clamp", "ease", "noise"],
  Logic: ["choose", "<", ">", "<=", ">=", "=="],
};
const descriptions = {
  "output:color": "Use 0 for the first palette color, 1 for the second, and decimals to blend.",
  "output:level": "0 turns the lights off. 1 uses the clip’s full brightness.",
  "output:mix":
    "Automatic uses the fractional palette position. Connect a value to control the blend.",
  crest: "Repeats a smooth wave from 1 down to 0 and back across each cycle.",
  noise: "Returns a repeatable value from 0 to 1 for each seed.",
  ease: "Starts and ends smoothly as progress moves from 0 to 1.",
  curve: "Animates a value from 0 to 1 over the clip. Connect it to any input.",
  "input:t": "Seconds since the clip starts, affected by clip speed.",
  "input:axis": "Runs from 0 to 1 across fixtures in the clip’s chosen direction.",
  "input:phase": "Elapsed cycles. Clip speed controls how quickly they pass.",
  "input:seed": "A stable number for each fixture or strip segment.",
};
const isOutput = ({ op }) => op.startsWith("output:");
const isInput = ({ op }) => op.startsWith("input:");
const label = (op) =>
  sources[op.slice(6)] && op.startsWith("input:")
    ? sources[op.slice(6)]
    : op.startsWith("output:")
      ? outputs[op.slice(7)]
      : tools[op][0];
const title = ({ name, op }) => name || label(op);
const portLabel = (node, index) => tools[node.op]?.[index + 1] || "Value";
const from = (arg) => arg?.from;
const cardWidth = 132;
const column = 175;
const rowHeight = 107;

function arrange(graph, reset = false) {
  const nodes = new Map(graph.map((node) => [node.id, node]));
  const ranks = new Map();
  const counts = new Map();
  function rank(node) {
    if (!ranks.has(node.id))
      ranks.set(
        node.id,
        Math.max(-1, ...node.args.filter(from).map((arg) => rank(nodes.get(arg.from)))) + 1,
      );
    return ranks.get(node.id);
  }
  const last = Math.max(1, ...graph.filter(isOutput).map(rank));
  for (const node of graph) {
    const level =
      isOutput(node) && !graph.some((other) => other.args.some((arg) => from(arg) === node.id))
        ? last
        : rank(node);
    const row = counts.get(level) || 0;
    counts.set(level, row + 1);
    if (reset || node.x === undefined) {
      node.x = 14 + level * column;
      node.y = 14 + row * rowHeight;
    }
  }
}

export function motionEditor({
  workspace,
  inspector,
  status,
  controls,
  formulas,
  changed,
  editCurve,
  selectionChanged,
}) {
  let graph = [];
  let clip,
    source,
    pending,
    selected = new Set();
  let scale = 1;
  let narrow;
  let boardDimensions = "";
  let resizeRequest = 0;
  let wireNodes = new Map();
  let signalReader,
    signalValues,
    signalCards = new Map(),
    signalWires = [];
  let inspectedValue,
    monitorFrame = -Infinity;
  const viewport = element("div", { className: "roomGraphViewport" });
  viewport.tabIndex = 0;
  viewport.setAttribute("aria-label", "Motion graph canvas");
  const size = element("div", { className: "roomGraphSize" });
  const canvas = element("div", { className: "roomGraphCanvas" });
  const lines = svgElement("svg", { class: "roomGraphWires", "aria-hidden": "true" });
  viewport.append(size);
  size.append(canvas);
  const tool = element("select");
  tool.setAttribute("aria-label", "Add node");
  const prompt = new Option("+ Add node", "", true, true);
  prompt.disabled = true;
  tool.append(prompt);
  for (const [group, ops] of Object.entries(groups)) {
    const options = element("optgroup", { label: group });
    options.append(...ops.map((op) => new Option(label(op), op)));
    tool.append(options);
  }
  tool.onchange = () => {
    const op = tool.value;
    tool.value = "";
    if (!op) return;
    if (graph.length >= formulas.graphLimit)
      return feedback("This graph has reached its node limit.");
    const args = Array.from({ length: formulas.graphPorts(op) }, (_, index) =>
      index === 1 && ["*", "/", "%", "^"].includes(op) ? 1 : 0,
    );
    const id = Math.max(0, ...graph.map(({ id }) => id)) + 1;
    const x = Math.round(viewport.scrollLeft / scale) + 32;
    const y = Math.round(viewport.scrollTop / scale) + 42;
    const near = (candidateY) =>
      graph.some(
        (node) => Math.abs(node.x - x) < cardWidth && Math.abs(node.y - candidateY) < rowHeight - 8,
      );
    let freeY = y;
    while (near(freeY)) freeY += rowHeight;
    const node = { id, op, args, x: Math.min(x, 12000), y: Math.min(freeY, 12000) };
    if (op === "curve")
      Object.assign(node, {
        frames: [
          { time: 0, brightness: 0 },
          { time: 1, brightness: 100 },
        ],
        interpolation: "linear",
      });
    selectionChanged();
    commit([...graph, node], new Set([id]));
    canvas.querySelector(`[data-motion-node="${id}"] .roomGraphTitle`)?.focus();
  };
  const zoom = element("select");
  zoom.setAttribute("aria-label", "Graph zoom");
  zoom.replaceChildren(
    ...[
      ["Fit", 0],
      ["50%", 0.5],
      ["75%", 0.75],
      ["100%", 1],
      ["125%", 1.25],
    ].map(([text, value]) => new Option(text, value)),
  );
  zoom.value = "0";
  zoom.onchange = () => {
    resize();
    if (zoom.value === "0") viewport.scrollTo(0, 0);
  };
  const expand = button("Expand", () => {
    const expanded = workspace.classList.toggle("expandedGraph");
    expand.setAttribute("aria-pressed", String(expanded));
    expand.textContent = expanded ? "Reduce" : "Expand";
    if (expanded) controls.scrollIntoView({ block: "nearest" });
  });
  expand.setAttribute("aria-pressed", "false");
  expand.setAttribute("aria-label", "Expand graph");
  const toolbar = element("div", { className: "roomVisualToolbar" });
  toolbar.append(
    tool,
    zoom,
    button("Arrange nodes", () => {
      const next = structuredClone(graph);
      arrange(next, true);
      commit(next);
    }),
    expand,
  );
  controls.append(toolbar);
  const state = element("p", { className: "roomVisualHint" });
  const monitor = element("output", { className: "roomGraphMonitor" });
  monitor.setAttribute("aria-label", "Graph monitor");
  monitor.setAttribute("aria-live", "off");
  toolbar.prepend(monitor);
  workspace.append(viewport, state);
  new ResizeObserver(() => {
    if (resizeRequest || !graph.length) return;
    resizeRequest = requestAnimationFrame(() => {
      resizeRequest = 0;
      resize();
    });
  }).observe(viewport, { box: "border-box" });
  function feedback(message = "") {
    status.textContent = message;
  }
  function commit(next, chosen = selected) {
    let calculation;
    try {
      calculation = formulas.graphSource(next);
    } catch (error) {
      feedback(error.message);
      return false;
    }
    graph = next;
    selected = chosen;
    clip.formula = source = calculation;
    clip.graph = graph;
    feedback();
    changed();
    render();
    return true;
  }
  function changeNode(id, edit) {
    const next = structuredClone(graph);
    edit(next.find((node) => node.id === id));
    return commit(next);
  }
  function connect(id, port, value) {
    changeNode(id, (node) => {
      node.args[port] = value;
    });
  }
  function remove() {
    const ids = new Set(
      graph.filter((node) => !isOutput(node) && selected.has(node.id)).map(({ id }) => id),
    );
    const next = structuredClone(graph).filter((node) => !ids.has(node.id));
    for (const node of next)
      node.args = node.args.map((arg) =>
        ids.has(from(arg)) ? (node.op === "output:mix" ? null : 0) : arg,
      );
    if (ids.size) commit(next, new Set());
    if (ids.has(pending)) pending = undefined;
  }
  function duplicate() {
    const nodes = graph.filter((node) => !isOutput(node) && selected.has(node.id));
    if (!nodes.length) return;
    if (nodes.length + graph.length > formulas.graphLimit)
      return feedback("This graph has reached its node limit.");
    let id = Math.max(...graph.map((node) => node.id));
    const ids = new Map(nodes.map((node) => [node.id, ++id]));
    const copies = nodes.map((node) => ({
      ...node,
      id: ids.get(node.id),
      x: Math.min(12000, node.x + 24),
      y: Math.min(12000, node.y + 38),
      args: node.args.map((arg) => (ids.has(from(arg)) ? { from: ids.get(arg.from) } : arg)),
    }));
    commit([...graph, ...copies], new Set(ids.values()));
  }
  function sizeOfGraph() {
    return [
      Math.max(320, ...graph.map(({ x }) => x + cardWidth + 18)),
      Math.max(230, ...graph.map(({ y }) => y + rowHeight + 10)),
    ];
  }
  function resize() {
    if (!viewport.clientWidth) return;
    const compact = viewport.clientWidth < 640;
    if (compact !== narrow) {
      narrow = compact;
      zoom.value = compact ? "1" : "0";
      viewport.scrollTo(0, 0);
    }
    const [width, height] = sizeOfGraph();
    const fit = zoom.value === "0";
    scale = fit ? Math.min(1, (viewport.clientWidth - 4) / width) : Number(zoom.value);
    const dimensions = [width, height, scale, fit].join(":");
    if (dimensions === boardDimensions) return;
    boardDimensions = dimensions;
    viewport.dataset.fit = String(fit);
    viewport.classList.toggle("overview", scale < 0.72);
    canvas.style.setProperty("--graph-scale", scale);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.style.transform = `scale(${scale})`;
    size.style.width = `${Math.ceil(width * scale)}px`;
    size.style.height = `${Math.ceil(height * scale)}px`;
    lines.setAttribute("width", width);
    lines.setAttribute("height", height);
  }
  const centerY = (index) => 38 + 20 * index;
  function wires(positions = new Map()) {
    const lookup = new Map(graph.map((node) => [node.id, positions.get(node.id) || node]));
    const next = new Map();
    for (const node of graph) {
      const position = lookup.get(node.id);
      node.args.forEach((arg, index) => {
        const upstream = lookup.get(from(arg));
        if (!upstream) return;
        const start = upstream.x + cardWidth;
        const end = position.x;
        const sy = upstream.y + centerY(0);
        const ey = position.y + centerY(index);
        const bend = Math.max(24, Math.abs(end - start) * 0.4);
        const key = `${node.id}:${index}`;
        const path = wireNodes.get(key)?.path || svgElement("path", { "data-signal": "" });
        path.setAttribute(
          "d",
          `M${start} ${sy} C${start + bend} ${sy}, ${end - bend} ${ey}, ${end} ${ey}`,
        );
        path.classList.toggle("active", selected.has(node.id) || selected.has(arg.from));
        if (!path.parentNode) lines.append(path);
        next.set(key, { from: arg.from, path });
      });
    }
    for (const [key, { path }] of wireNodes) if (!next.has(key)) path.remove();
    wireNodes = next;
    signalWires = [...wireNodes.values()];
    if (!positions.size) paintSignals(signalValues);
  }
  function inspect() {
    if (workspace.hidden) return;
    inspector.dataset.editor = "motion";
    inspectedValue = undefined;
    const items = graph.filter((node) => selected.has(node.id));
    if (!items.length) {
      inspector.replaceChildren(
        element("h3", { textContent: "Motion graph" }),
        element("p", {
          textContent:
            "Select a node to tune it. Connect an output port to an input port to route motion.",
        }),
      );
      return;
    }
    const actions = element("div", { className: "roomVisualToolbar" });
    const canEdit = items.some((node) => !isOutput(node));
    actions.append(
      button("Duplicate nodes", duplicate, !canEdit),
      button("Delete nodes", remove, !canEdit),
    );
    const header = element("h3", {
      textContent: items.length === 1 ? title(items[0]) : `${items.length} nodes selected`,
    });
    const heading = element("div", { className: "roomGraphInspectorTitle" });
    heading.append(header);
    inspector.replaceChildren(heading);
    if (items.length > 1) {
      const list = element("ul", { className: "roomVisualSelection" });
      list.replaceChildren(...items.map((node) => element("li", { textContent: title(node) })));
      inspector.append(list, actions);
      return;
    }
    const node = items[0];
    inspectedValue = element("output", { className: "roomGraphReadout" });
    inspectedValue.setAttribute("aria-label", "Node value");
    inspectedValue.setAttribute("aria-live", "off");
    updateText(inspectedValue, `Value ${signalText(signalValues?.get(node.id))}`);
    heading.append(inspectedValue);
    if (descriptions[node.op])
      inspector.append(element("p", { textContent: descriptions[node.op] }));
    if (node.op === "curve") inspector.append(button("Edit curve", () => editCurve(node), false));
    if (node.op === "value" || node.op === "curve") {
      const name = element("input", {
        value: node.name || "",
        maxLength: 40,
        placeholder: label(node.op),
      });
      name.onchange = () =>
        changeNode(node.id, (next) => {
          next.name = name.value.trim();
        });
      inspector.append(field("Node name", name));
    }
    for (const [index, arg] of node.args.entries()) {
      const group = element("div", { className: "roomNodeSetting" });
      const choice = element("select");
      const name = portLabel(node, index);
      choice.append(new Option("Fixed value", "fixed"));
      if (node.op === "output:mix") choice.append(new Option("Automatic", "automatic"));
      choice.append(
        ...graph
          .filter(({ id, args }) => id !== node.id && !args.includes(null))
          .map((item) => new Option(title(item), item.id)),
      );
      choice.value = from(arg) || (arg === null ? "automatic" : "fixed");
      choice.onchange = () => {
        const value = choice.value;
        choice.value = from(arg) || (arg === null ? "automatic" : "fixed");
        connect(
          node.id,
          index,
          value === "automatic" ? null : value === "fixed" ? 0 : { from: Number(value) },
        );
      };
      group.append(field(name + " source", choice));
      if (typeof arg === "number") {
        const input = numberInput(arg, (value) => connect(node.id, index, value));
        group.append(field(name, input));
      } else if (from(arg)) {
        group.classList.add("connectedNodeSetting");
        const locate = button("Go to", () => {
          select(arg.from, false);
          canvas.querySelector(`[data-motion-node="${arg.from}"] .roomGraphTitle`)?.focus();
        });
        locate.setAttribute("aria-label", `Go to ${name.toLowerCase()} source`);
        group.append(locate);
      }
      inspector.append(group);
    }
    if (canEdit) inspector.append(actions);
  }
  function showSelection() {
    for (const card of canvas.querySelectorAll(".roomGraphCard")) {
      const id = Number(card.dataset.motionNode);
      card.querySelector(".roomGraphTitle").setAttribute("aria-pressed", String(selected.has(id)));
      card.classList.toggle("selected", selected.has(id));
      card.querySelector(".roomGraphOut")?.setAttribute("aria-pressed", String(pending === id));
    }
    wires();
    inspect();
    state.textContent = pending
      ? `Connect ${title(graph.find((node) => node.id === pending))} to an input port. Esc cancels.`
      : "Connect ports to route motion. Drag nodes to arrange them or Shift-click to select several.";
  }
  function select(id, extend) {
    selectionChanged();
    if (!extend) selected.clear();
    if (extend && selected.has(id)) selected.delete(id);
    else selected.add(id);
    showSelection();
  }
  function dragNode(event, card, node) {
    if (event.button !== 0 || event.shiftKey) return;
    const dragging = graph.filter(
      (item) => item.id === node.id || (selected.has(node.id) && selected.has(item.id)),
    );
    const { clientX, clientY, pointerId, currentTarget: handle } = event;
    handle.setPointerCapture(pointerId);
    let positions = new Map();
    handle.onpointermove = (move) => {
      const dx = (move.clientX - clientX) / scale;
      const dy = (move.clientY - clientY) / scale;
      if (!positions.size && Math.hypot(dx, dy) < 4) return;
      const offsetX = Math.max(12 - Math.min(...dragging.map(({ x }) => x)), Math.round(dx));
      const offsetY = Math.max(12 - Math.min(...dragging.map(({ y }) => y)), Math.round(dy));
      positions = new Map(
        dragging.map(({ id, x, y }) => [
          id,
          {
            x: Math.min(12000, x + offsetX),
            y: Math.min(12000, y + offsetY),
          },
        ]),
      );
      for (const [id, { x, y }] of positions) {
        const moving = id === node.id ? card : canvas.querySelector(`[data-motion-node="${id}"]`);
        moving.style.left = `${x}px`;
        moving.style.top = `${y}px`;
      }
      wires(positions);
    };
    const cleanup = () => {
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
    };
    handle.onpointercancel = () => {
      cleanup();
      render();
    };
    handle.onpointerup = () => {
      cleanup();
      if (!positions.size) return;
      commit(
        graph.map((item) => ({ ...item, ...positions.get(item.id) })),
        selected.has(node.id) ? selected : new Set([node.id]),
      );
      canvas
        .querySelector(`[data-motion-node="${node.id}"] .roomGraphTitle`)
        ?.focus({ preventScroll: true });
    };
  }
  function dragWire(event, node) {
    if (event.button !== 0) return;
    const port = event.currentTarget;
    const startX = event.clientX;
    const startY = event.clientY;
    port.setPointerCapture(event.pointerId);
    let active = false;
    const wire = svgElement("path", { class: "active" });
    port.onpointermove = (move) => {
      if (!active && Math.hypot(move.clientX - startX, move.clientY - startY) < 5) return;
      active = true;
      if (!wire.isConnected) lines.append(wire);
      const bounds = canvas.getBoundingClientRect();
      const x = (move.clientX - bounds.left) / scale;
      const y = (move.clientY - bounds.top) / scale;
      const sy = node.y + centerY(0);
      const sx = node.x + cardWidth;
      const bend = Math.max(24, Math.abs(x - sx) * 0.4);
      wire.setAttribute("d", `M${sx} ${sy} C${sx + bend} ${sy}, ${x - bend} ${y}, ${x} ${y}`);
    };
    const cleanup = () => {
      wire.remove();
      port.onpointermove = port.onpointerup = port.onpointercancel = null;
    };
    port.onpointercancel = cleanup;
    port.onpointerup = (up) => {
      cleanup();
      if (!active) return;
      port.dataset.dragged = "true";
      // Suppress the synthetic click following pointer capture, then allow future clicks.
      setTimeout(() => {
        delete port.dataset.dragged;
      }, 0);
      const target = document.elementFromPoint(up.clientX, up.clientY)?.closest(".roomGraphIn");
      if (!target || !canvas.contains(target)) return;
      pending = undefined;
      const id = Number(target.closest(".roomGraphCard").dataset.motionNode);
      selectionChanged();
      selected = new Set([id]);
      connect(id, Number(target.dataset.port), { from: node.id });
      showSelection();
    };
  }
  function render() {
    signalReader = formulas.monitorGraph(graph);
    signalValues = undefined;
    monitorFrame = -Infinity;
    signalCards = new Map();
    if (pending && !graph.some(({ id }) => id === pending)) pending = undefined;
    canvas.replaceChildren(
      lines,
      ...graph.map((node) => {
        const card = element("div", { className: "roomGraphCard" });
        card.dataset.motionNode = node.id;
        card.dataset.tool = node.op;
        card.dataset.kind = isOutput(node) ? "output" : isInput(node) ? "source" : "tool";
        const signal = element("span", { className: "roomGraphSignal" });
        signal.setAttribute("aria-hidden", "true");
        card.append(signal);
        signalCards.set(node.id, card);
        card.style.left = `${node.x}px`;
        card.style.top = `${node.y}px`;
        const heading = button(
          title(node),
          (event) => select(node.id, event.shiftKey),
          false,
          "roomGraphTitle",
        );
        heading.onpointerdown = (event) => dragNode(event, card, node);
        heading.title = title(node);
        card.append(heading);
        node.args.forEach((arg, index) => {
          const text = portLabel(node, index);
          const port = button(
            "",
            () => {
              if (pending !== undefined) {
                const upstream = pending;
                pending = undefined;
                selected = new Set([node.id]);
                connect(node.id, index, { from: upstream });
                showSelection();
              } else select(node.id, false);
            },
            false,
            "roomGraphIn",
          );
          port.setAttribute("aria-label", `Connect ${title(node)}: ${text}`);
          port.dataset.port = index;
          port.dataset.connected = String(Boolean(from(arg)));
          const line = element("div", { className: "roomGraphPortLabel" });
          const value = from(arg) ? "" : arg === null ? "Auto" : Number(arg.toPrecision(4));
          line.append(
            port,
            element("span", { textContent: text }),
            element("span", { textContent: value }),
          );
          card.append(line);
        });
        if (node.args[0] !== null && (!isOutput(node) || node.op !== "output:mix")) {
          const port = button(
            "",
            () => {
              if (port.dataset.dragged) return;
              pending = pending === node.id ? undefined : node.id;
              selected = new Set([node.id]);
              selectionChanged();
              feedback();
              showSelection();
            },
            false,
            "roomGraphOut",
          );
          port.onpointerdown = (event) => dragWire(event, node);
          port.setAttribute("aria-label", `Connect from ${title(node)}`);
          card.append(port);
        }
        return card;
      }),
    );
    resize();
    showSelection();
  }
  function updateText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }
  const signalText = (value) =>
    Number.isFinite(value) ? Number(value.toPrecision(4)).toString() : "—";
  function paintSignals(values, previous) {
    const level = (value) =>
      Number.isFinite(value) ? Math.min(1, Math.abs(value)).toFixed(2) : "0";
    for (const [id, card] of signalCards) {
      const current = values?.get(id);
      const prior = previous?.get(id);
      if (!previous || level(current) !== level(prior))
        card.style.setProperty("--signal", level(current));
      card.classList.toggle(
        "signal-changing",
        Boolean(values) && signalText(current) !== signalText(prior),
      );
    }
    for (const { from, path } of signalWires) {
      const signal = level(values?.get(from));
      if (!previous || signal !== level(previous.get(from)))
        path.style.setProperty("--signal", signal);
    }
    if (inspectedValue) {
      const value = values?.get([...selected][0]);
      updateText(inspectedValue, `Value ${signalText(value)}`);
    }
  }
  viewport.onkeydown = (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      pending = undefined;
      selected.clear();
      feedback();
      showSelection();
    }
    if (event.key === "Delete") {
      event.preventDefault();
      remove();
      viewport.focus({ preventScroll: true });
    }
  };
  return {
    needsSample(timestamp, playing) {
      return !workspace.hidden && (!playing || timestamp - monitorFrame >= 90);
    },
    sample(context, timestamp, playing) {
      if (workspace.hidden || !signalReader || (playing && timestamp - monitorFrame < 90)) return;
      monitorFrame = timestamp;
      if (!context?.input) {
        if (signalValues) paintSignals(undefined, signalValues);
        signalValues = undefined;
        viewport.classList.remove("showSignals");
        updateText(monitor, context?.label || "Outside clip");
        return;
      }
      const values = signalReader(context.input);
      viewport.classList.add("showSignals");
      paintSignals(values, signalValues);
      signalValues = values;
      updateText(monitor, context.label);
    },
    saveCurve(id, curve) {
      return changeNode(id, (node) => {
        node.interpolation = curve.interpolation;
        node.frames = curve.frames.map(({ time, brightness }) => ({ time, brightness }));
      });
    },
    show(item, calculation, recipe) {
      if (clip !== item || source !== calculation) {
        clip = item;
        source = calculation;
        const saved = item.graph || recipe;
        graph = saved ? structuredClone(saved) : formulas.graphFromSource(calculation);
        selected = new Set();
        pending = undefined;
        arrange(graph);
        render();
        viewport.scrollTo(0, 0);
      } else {
        resize();
        if (inspector.dataset.editor !== "motion") inspect();
      }
    },
  };
}
