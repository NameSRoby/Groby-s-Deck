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

export function renderInspector(root, { animation, layer, model, fixtures, change, rebuild }) {
  const grid = node("div", { className: "roomLayerGrid" });
  const update = (key) => (value) => {
    layer[key] = value;
    change();
  };
  const name = node("input", { value: layer.name, maxLength: 48 });
  name.onchange = () => {
    name.value = name.value.trim() || layer.name;
    update("name")(name.value);
  };
  grid.append(
    label("Layer name", name),
    choose("Effect", layer.type, model.types, (type) => {
      if (layer.name === model.types[layer.type]) layer.name = model.types[type];
      update("type")(type);
      rebuild();
    }),
    label("Blend", chooseInput(layer.blend, model.blends, update("blend"))),
    toggle("Layer enabled", layer.enabled, update("enabled")),
    number("Start (s)", layer.start, 0, Math.max(0, layer.end - 0.1), 0.1, (value) => {
      update("start")(value);
      rebuild();
    }),
    number("End (s)", layer.end, layer.start + 0.1, animation.length, 0.1, (value) => {
      update("end")(value);
      rebuild();
    }),
    number("Opacity (%)", layer.opacity, 0, 100, 1, update("opacity")),
  );
  if (layer.type !== "keyframes")
    grid.append(number("Brightness (%)", layer.brightness, 0, 100, 1, update("brightness")));
  if (layer.type !== "keyframes") {
    grid.append(number("Speed (%)", layer.speed, 10, 300, 1, update("speed")));
    if (["wave", "chase", "burst"].includes(layer.type)) {
      grid.append(choose("Direction", layer.direction, model.directions, update("direction")));
      grid.append(number("Width (%)", layer.width, 5, 100, 1, update("width")));
    }
    if (layer.type === "stars" || layer.type === "confetti")
      grid.append(number("Density (%)", layer.width, 5, 100, 1, update("width")));
  }
  root.replaceChildren(grid);
  if (layer.type === "keyframes") renderKeyframes(root, layer, change, rebuild);
  else renderPalette(root, layer, change, rebuild);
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
function renderPalette(root, layer, change, rebuild) {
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
  const add = node("button", {
    type: "button",
    textContent: "Add color",
    disabled: layer.colors.length >= 6,
  });
  add.onclick = () => {
    layer.colors.push("#ffffff");
    change();
    rebuild();
  };
  area.append(add);
  root.append(node("h4", { textContent: "Palette" }), area);
}
function renderKeyframes(root, layer, change, rebuild) {
  root.append(
    node("h4", { textContent: "Keyframes" }),
    choose(
      "Interpolation",
      layer.interpolation,
      { linear: "Smooth", step: "Hold then jump" },
      (value) => {
        layer.interpolation = value;
        change();
      },
    ),
  );
  for (const [index, frame] of layer.frames.entries()) {
    const row = node("div", { className: "roomKeyframe" });
    const color = node("input", { type: "color", value: frame.color });
    color.setAttribute("aria-label", `Keyframe ${index + 1} color`);
    color.oninput = () => {
      frame.color = color.value;
      change();
    };
    const remove = node("button", {
      type: "button",
      textContent: "×",
      disabled: layer.frames.length === 1,
    });
    remove.setAttribute("aria-label", `Remove keyframe ${index + 1}`);
    remove.onclick = () => {
      layer.frames.splice(index, 1);
      change();
      rebuild();
    };
    row.append(
      number("At (%)", Math.round(frame.time * 100), 0, 100, 1, (value) => {
        if (!layer.frames.some((item) => item !== frame && item.time === value / 100))
          frame.time = value / 100;
        layer.frames.sort((a, b) => a.time - b.time);
        change();
        rebuild();
      }),
      color,
      number("Light (%)", frame.brightness, 0, 100, 1, (value) => {
        frame.brightness = value;
        change();
      }),
      remove,
    );
    root.append(row);
  }
  const add = node("button", {
    type: "button",
    textContent: "Add keyframe",
    disabled: layer.frames.length >= 24,
  });
  add.onclick = () => {
    const cuts = [...new Set([0, ...layer.frames.map((frame) => frame.time), 1])].sort(
      (a, b) => a - b,
    );
    const gaps = cuts.slice(1).map((value, i) => ({
      span: value - cuts[i],
      time: Math.round(50 * (value + cuts[i])) / 100,
    }));
    const gap = gaps
      .filter(({ time }) => !layer.frames.some((frame) => frame.time === time))
      .sort((a, b) => b.span - a.span)[0];
    if (!gap) return;
    layer.frames.push({ time: gap.time, color: layer.frames.at(-1).color, brightness: 70 });
    layer.frames.sort((a, b) => a.time - b.time);
    change();
    rebuild();
  };
  root.append(add);
}
