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
  { animation, layer, model, fixtures, change, rebuild, getTime, previewEdit, seek },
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
      if (layer.name === model.types[layer.type]) layer.name = model.types[type];
      if (effect) {
        Object.assign(layer, { type, colors: [...effect.colors], direction: "left-right" });
      } else {
        layer.type = type;
        layer.colors = layer.colors.slice(0, 6);
        if (!(layer.direction in model.directions)) layer.direction = "right";
      }
      change();
      rebuild();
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
  }
  root.replaceChildren(grid);
  if (layer.type === "keyframes")
    renderKeyframes(root, layer, change, rebuild, getTime, seek, model.keyframe);
  else
    renderPalette(root, layer, change, rebuild, pattern ? (pattern.id === "breathe" ? 1 : 8) : 6);
  timingGrid.append(
    number("Start (s)", layer.start, 0, layer.end - 0.01, "any", editTiming("start")),
    number("End (s)", layer.end, layer.start + 0.01, animation.length, "any", editTiming("end")),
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
function renderKeyframes(root, layer, change, rebuild, getTime, seek, sample) {
  const duration = layer.end - layer.start;
  const actions = node("div", { className: "roomKeyframeTools" });
  const add = node("button", {
    type: "button",
    textContent: "Add keyframe at playhead",
  });
  const focusAt = (time) =>
    root.querySelector(`[data-keyframe="${time}"] input[type=color]`)?.focus();
  for (const [direction, name] of [
    [-1, "Previous"],
    [1, "Next"],
  ]) {
    const button = node("button", { type: "button", textContent: name });
    button.setAttribute("aria-label", `${name} keyframe`);
    button.onclick = () => {
      const at = (getTime() - layer.start) / duration;
      const frame =
        direction === -1
          ? layer.frames.findLast(({ time }) => time < at - 0.0005)
          : layer.frames.find(({ time }) => time > at + 0.0005);
      if (!frame) return;
      seek(layer.start + frame.time * duration);
      focusAt(frame.time);
    };
    actions.append(button);
  }
  actions.append(add);
  root.append(
    node("h4", { textContent: "Keyframes" }),
    actions,
    choose(
      "Interpolation",
      layer.interpolation,
      { ease: "Ease in and out", linear: "Linear", step: "Hold then jump" },
      (value) => {
        layer.interpolation = value;
        change();
      },
    ),
  );
  for (const [index, frame] of layer.frames.entries()) {
    const row = node("div", { className: "roomKeyframe" });
    row.dataset.keyframe = frame.time;
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", `Keyframe ${index + 1}`);
    const jump = node("button", {
      type: "button",
      className: "roomKeyframeJump",
      textContent: "◆",
    });
    jump.setAttribute("aria-label", `Go to keyframe ${index + 1}`);
    jump.onclick = () => seek(layer.start + frame.time * duration);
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
      jump,
      number(
        "At (s)",
        Number((layer.start + frame.time * (layer.end - layer.start)).toFixed(3)),
        layer.start,
        layer.end,
        "any",
        (value) => {
          const time = (value - layer.start) / (layer.end - layer.start);
          if (!layer.frames.some((item) => item !== frame && item.time === time)) frame.time = time;
          layer.frames.sort((a, b) => a.time - b.time);
          change();
          rebuild();
        },
      ),
      color,
      number("Light (%)", frame.brightness, 0, 100, 1, (value) => {
        frame.brightness = value;
        change();
      }),
      remove,
    );
    root.append(row);
  }
  add.onclick = () => {
    const time = Math.max(0, Math.min(1, (getTime() - layer.start) / (layer.end - layer.start)));
    const existing = layer.frames.find((frame) => Math.abs(frame.time - time) < 0.0005);
    if (existing) {
      focusAt(existing.time);
      return;
    }
    if (layer.frames.length >= 24) return;
    const { rgb, level } = sample(layer, time);
    const color =
      "#" + rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("");
    layer.frames.push({ color, brightness: Math.round(level * 100), time });
    layer.frames.sort((a, b) => a.time - b.time);
    change();
    rebuild();
    focusAt(time);
  };
}
