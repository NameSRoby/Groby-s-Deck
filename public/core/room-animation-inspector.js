function node(tag, options = {}) {
  return Object.assign(document.createElement(tag), options);
}
function label(text, input) {
  const element = node("label");
  if (text) input.setAttribute("aria-label", text);
  element.append(text, input);
  return element;
}
function number(text, value, min, max, step, update) {
  const input = node("input", { type: "number", min, max, step, value });
  input.onchange = () => {
    if (!input.value || !input.validity.valid) input.value = value;
    else {
      value = Number(input.value);
      update(value);
    }
  };
  return label(text, input);
}
function slider(text, value, min, max, update, commit) {
  const input = node("input", { type: "range", min, max, value });
  input.setAttribute("aria-label", text);
  const output = node("output", { value: value + "%" });
  const header = node("span");
  header.append(text, output);
  const field = node("label", { className: "roomInspectorSlider" });
  field.append(header, input);
  input.oninput = () => {
    output.value = input.value + "%";
    update(input.valueAsNumber);
  };
  input.onchange = commit;
  return field;
}
function choose(text, value, options, update) {
  return label(text, chooseInput(value, options, update));
}
function toggle(text, checked, update) {
  const input = node("input", { type: "checkbox", checked });
  input.onchange = () => update(input.checked);
  const result = label("", input);
  result.append(text);
  return result;
}
export function fixtureChecks(root, fixtures, checked, onChange, keepOne = false) {
  const selected = new Set(checked);
  const items = fixtures.map(({ id, name }) =>
    toggle(name || id, selected.has(id), (enabled) => {
      if (enabled) selected.add(id);
      else selected.delete(id);
      sync();
      onChange(fixtures.filter((fixture) => selected.has(fixture.id)).map((fixture) => fixture.id));
    }),
  );
  function sync() {
    for (const item of items) {
      const input = item.querySelector("input");
      input.disabled = keepOne && selected.size === 1 && input.checked;
    }
  }
  root.replaceChildren(...items);
  sync();
}

export function renderInspector(
  root,
  { animation, layer, model, fixtures, change, rebuild, previewEdit, openVisual },
) {
  const grid = node("div", { className: "roomLayerGrid" });
  const update = (key) => (value) => {
    layer[key] = value;
    change();
  };
  const control = (label, key, min, max) =>
    slider(
      label,
      layer[key],
      min,
      max,
      (value) => {
        layer[key] = value;
        previewEdit();
      },
      () => change(false),
    );
  const name = node("input", { value: layer.name, maxLength: 48 });
  const pattern = model.effect(layer.type);
  const timing = node("details", { className: "roomClipTiming" });
  const timingGrid = node("div", { className: "roomLayerGrid" });
  timing.open = root.querySelector(".roomClipTiming")?.open ?? false;
  const duration = layer.end - layer.start;
  const editTiming = (key) => (value) => {
    layer[key] = value;
    model.fitLayerFades(layer);
    change();
    rebuild();
  };
  name.onchange = () => {
    name.value = name.value.trim() || layer.name;
    update("name")(name.value);
  };
  grid.append(
    label("Layer name", name),
    choose("Effect", layer.type, model.types, (type) => {
      const effect = model.effect(type);
      layer.formula = model.formulaFor(type);
      delete layer.graph;
      delete layer.progressWindow;
      delete layer.offset;
      if (layer.name === model.types[layer.type]) layer.name = model.types[type];
      if (effect) {
        Object.assign(layer, { type, colors: [...effect.colors], direction: "left-right" });
      } else {
        layer.type = type;
        layer.colors = layer.colors.slice(0, 6);
        if (!(layer.direction in model.directionsFor(type))) layer.direction = "right";
      }
      change();
      rebuild();
      if (type === "keyframes" || type === "formula") openVisual(type);
    }),
  );
  if (layer.type !== "keyframes") grid.append(control("Brightness", "brightness", 0, 100));
  if (layer.type !== "keyframes") {
    grid.append(control("Speed", "speed", 10, 300));
    if (pattern?.directional) {
      grid.append(
        choose("Direction", layer.direction, model.patterns.directions, update("direction")),
      );
      if (pattern.variableWidth) grid.append(control("Width", "width", 5, 100));
    }
    if (["wave", "chase", "burst"].includes(layer.type)) {
      grid.append(choose("Direction", layer.direction, model.directions, update("direction")));
      grid.append(control("Width", "width", 5, 100));
    }
    if (layer.type === "stars" || layer.type === "confetti")
      grid.append(control("Density", "width", 5, 100));
    if (layer.type === "formula")
      grid.append(
        choose("Direction", layer.direction, model.directionsFor(layer.type), update("direction")),
        control("Width", "width", 5, 100),
      );
  }
  root.replaceChildren(grid);
  if (layer.type !== "keyframes")
    renderPalette(root, layer, change, rebuild, pattern ? (pattern.id === "breathe" ? 1 : 8) : 6);
  timingGrid.append(
    number(
      "Effect track",
      layer.track || animation.layers.indexOf(layer) + 1,
      1,
      64,
      1,
      editTiming("track"),
    ),
    number("Start (s)", layer.start, 0, layer.end - 0.01, "any", editTiming("start")),
    number("End (s)", layer.end, layer.start + 0.01, 300, "any", editTiming("end")),
    number("Fade in (s)", layer.fadeIn || 0, 0, duration, "any", editTiming("fadeIn")),
    number("Fade out (s)", layer.fadeOut || 0, 0, duration, "any", editTiming("fadeOut")),
    choose("Blend", layer.blend, model.blends, update("blend")),
    control("Opacity", "opacity", 0, 100),
    toggle("Layer enabled", layer.enabled, update("enabled")),
  );
  timing.append(node("summary", { textContent: "Timing & blend" }), timingGrid);
  root.append(timing);
  const selected = fixtures.filter((fixture) => animation.targets.includes(fixture.id));
  const targets = node("details");
  targets.append(node("summary", { textContent: "Layer fixtures" }));
  const checks = node("div", { className: "roomFixtureChecks" });
  const filtered = layer.targets.filter((id) => animation.targets.includes(id));
  fixtureChecks(
    checks,
    selected,
    filtered.length ? filtered : animation.targets,
    (ids) => {
      update("targets")(ids.length === selected.length ? [] : ids);
    },
    true,
  );
  if (!selected.length) checks.textContent = "Select animation fixtures first.";
  targets.append(checks);
  if (selected.some((fixture) => fixture.strip)) {
    const range = node("div", { className: "roomLayerGrid roomStripRange" });
    range.append(
      number(
        "Strip from (%)",
        layer.segmentStart ?? 0,
        0,
        (layer.segmentEnd ?? 100) - 1,
        1,
        (value) => {
          update("segmentStart")(value);
          rebuild();
        },
      ),
      number(
        "Strip to (%)",
        layer.segmentEnd ?? 100,
        (layer.segmentStart ?? 0) + 1,
        100,
        1,
        (value) => {
          update("segmentEnd")(value);
          rebuild();
        },
      ),
    );
    targets.append(range);
  }
  root.append(targets);
}

function chooseInput(value, options, update) {
  const input = node("select");
  for (const [key, name] of Object.entries(options)) input.add(new Option(name, key));
  input.value = value;
  input.onchange = () => update(input.value);
  return input;
}
function renderPalette(root, layer, change, rebuild, maxColors) {
  const area = node("div", { className: "roomPalette" });
  for (const [index, color] of layer.colors.entries()) {
    const swatch = node("input", { type: "color", value: color });
    swatch.setAttribute("aria-label", `Palette color ${index + 1}`);
    swatch.oninput = () => {
      layer.colors[index] = swatch.value;
      change();
    };
    const remove = node("button", {
      type: "button",
      textContent: "×",
      disabled: layer.colors.length === 1,
    });
    remove.setAttribute("aria-label", `Remove palette color ${index + 1}`);
    remove.onclick = () => {
      layer.colors.splice(index, 1);
      change();
      rebuild();
    };
    const row = node("span");
    row.append(swatch, remove);
    area.append(row);
  }
  if (maxColors > 1) {
    const add = node("button", {
      type: "button",
      textContent: "Add color",
      disabled: layer.colors.length >= maxColors,
    });
    add.onclick = () => {
      layer.colors.push("#ffffff");
      change();
      rebuild();
    };
    area.append(add);
  }
  root.append(node("h4", { textContent: "Palette" }), area);
}
