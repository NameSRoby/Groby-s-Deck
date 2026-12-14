import { button, element, field, numberInput, svgElement } from "./room-visual-controls.js";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const rounded = (value) => Number(value.toFixed(5));
const styles = { ease: "Ease in and out", linear: "Linear", step: "Hold then jump" };

export function keyframeEditor({
  workspace,
  inspector,
  model,
  changed,
  seek,
  time,
  snap,
  selectionChanged,
}) {
  let clip,
    selection = new Set(),
    signature = "",
    scalar = false,
    change = changed;
  const duration = () => clip.end - clip.start;
  const seconds = (frame) => clip.start + frame.time * duration();
  const active = () => clip.window || [0, 1];
  const seekPoint = (at) => seek(clip.start + clamp(at, ...active()) * duration());
  const toolbar = element("div", { className: "roomVisualToolbar" });
  const add = button("Add keyframe at playhead", addFrame);
  const previous = button("Previous keyframe", () => jump(-1));
  const next = button("Next keyframe", () => jump(1));
  const interpolation = element("select");
  interpolation.append(...Object.entries(styles).map(([id, name]) => new Option(name, id)));
  interpolation.onchange = () => {
    clip.interpolation = interpolation.value;
    commit();
  };
  toolbar.append(add, previous, next, field("Interpolation", interpolation));
  const area = element("div", { className: "roomCurveArea" });
  const graph = element("div", { className: "roomCurveGraph" });
  graph.tabIndex = 0;
  graph.setAttribute("aria-label", "Brightness and color keyframes");
  const curve = svgElement("svg", {
    class: "roomCurveLine",
    viewBox: "0 0 1000 100",
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  const markerLine = element("span", { className: "roomCurvePlayhead" });
  markerLine.setAttribute("aria-hidden", "true");
  const before = element("span", { className: "roomCurveInactive before" });
  const after = element("span", { className: "roomCurveInactive after" });
  const points = element("div", { className: "roomCurvePoints" });
  const colorBand = element("div", { className: "roomCurveColorBand" });
  const ticks = element("div", { className: "roomCurveTicks" });
  graph.append(curve, before, after, markerLine, points);
  area.append(graph, colorBand, ticks);
  const hint = element("p", {
    className: "roomVisualHint",
  });
  workspace.append(toolbar, area, hint);
  const selectedFrames = () => clip.frames.filter((frame) => selection.has(frame));
  const edits = () =>
    JSON.stringify([clip.start, clip.end, clip.window, clip.interpolation, clip.frames]);
  function commit() {
    clip.frames.sort((a, b) => a.time - b.time);
    signature = edits();
    change();
    render();
  }
  function select(frame, extend = false) {
    selectionChanged();
    if (!extend) selection.clear();
    if (extend && selection.has(frame)) selection.delete(frame);
    else selection.add(frame);
    if (!extend) seekPoint(frame.time);
    reflectSelection();
    inspect();
  }
  function addFrame() {
    const at = rounded(clamp((time() - clip.start) / duration(), 0, 1));
    const existing = clip.frames.find((frame) => Math.abs(frame.time - at) < 0.00001);
    if (existing) return select(existing);
    if (clip.frames.length >= 24) return;
    selectionChanged();
    const { rgb, level } = model.keyframe(clip, at);
    const color =
      "#" + rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("");
    const frame = { time: at, brightness: Math.round(level * 100), color };
    clip.frames.push(frame);
    selection = new Set([frame]);
    commit();
    points.querySelector("[aria-pressed=true]")?.focus({ preventScroll: true });
  }
  function jump(direction) {
    const at = time();
    const frame =
      direction === -1
        ? clip.frames.findLast((frame) => seconds(frame) < at - 0.0001)
        : clip.frames.find((frame) => seconds(frame) > at + 0.0001);
    if (frame) select(frame);
  }
  function remove() {
    if (!selection.size || selection.size === clip.frames.length) return;
    clip.frames = clip.frames.filter((frame) => !selection.has(frame));
    selection.clear();
    commit();
  }
  function duplicate() {
    const frames = selectedFrames();
    if (!frames.length || clip.frames.length + frames.length > 24) return;
    const times = new Set(clip.frames.map(({ time }) => rounded(time)));
    const copy = [];
    for (const frame of frames) {
      const gap = Math.min(0.1 / duration(), 0.05);
      let at = rounded(clamp(frame.time + gap, 0, 1));
      if (times.has(at)) at = rounded(clamp(frame.time - gap, 0, 1));
      if (times.has(at)) {
        at = rounded(frame.time);
        while (times.has(at)) at = rounded(at + (frame.time > 0.5 ? -0.00001 : 0.00001));
      }
      times.add(at);
      copy.push({ ...frame, time: at });
    }
    clip.frames.push(...copy);
    selection = new Set(copy);
    commit();
  }
  function limits(frames) {
    let low = -frames[0].time;
    let high = 1 - frames.at(-1).time;
    for (const frame of frames) {
      const index = clip.frames.indexOf(frame);
      const before = clip.frames[index - 1];
      const after = clip.frames[index + 1];
      if (before && !frames.includes(before))
        low = Math.max(low, Math.min(0, before.time - frame.time + 0.00002));
      if (after && !frames.includes(after))
        high = Math.min(high, Math.max(0, after.time - frame.time - 0.00002));
    }
    return [low, high];
  }
  function shifted(frames, dx, dy) {
    const offset = clamp(dx, ...limits(frames));
    const level = clamp(
      dy,
      -Math.min(...frames.map((frame) => frame.brightness)),
      100 - Math.max(...frames.map((frame) => frame.brightness)),
    );
    return frames.map((frame) => ({
      ...frame,
      time: offset ? rounded(frame.time + offset) : frame.time,
      brightness: Math.round(frame.brightness + level),
    }));
  }
  function move(frames, dx, dy) {
    shifted(frames, dx, dy).forEach((value, index) => Object.assign(frames[index], value));
    commit();
  }
  function inspect() {
    inspector.dataset.editor = "curves";
    const frames = selectedFrames();
    inspector.replaceChildren(
      element("h3", {
        textContent:
          frames.length === 1
            ? `Keyframe ${clip.frames.indexOf(frames[0]) + 1}`
            : frames.length
              ? `${frames.length} keyframes selected`
              : "Keyframes",
      }),
    );
    if (!frames.length) {
      inspector.append(
        element("p", {
          textContent: scalar
            ? "Select a point to edit its time and value."
            : "Select a point to edit its time, color and brightness.",
        }),
      );
      return;
    }
    const grid = element("div", { className: "roomVisualGrid" });
    const color = element("input", { type: "color", value: frames[0].color });
    const setColor = () => {
      frames.forEach((frame) => {
        frame.color = color.value;
      });
      commit();
    };
    if (frames.length === 1) {
      const frame = frames[0];
      const input = numberInput(
        rounded(seconds(frame)),
        (at) => {
          const local = rounded(clamp((at - clip.start) / duration(), 0, 1));
          if (
            !clip.frames.some((other) => other !== frame && Math.abs(other.time - local) < 0.00001)
          ) {
            frame.time = local;
            seekPoint(frame.time);
          }
          commit();
        },
        clip.start,
        clip.end,
      );
      color.onchange = setColor;
      grid.append(field("Time (s)", input));
      if (!scalar) grid.append(field("Color", color));
      grid.append(
        field(
          scalar ? "Value (%)" : "Brightness (%)",
          numberInput(
            frame.brightness,
            (value) => {
              frame.brightness = value;
              commit();
            },
            0,
            100,
            1,
          ),
        ),
      );
    } else {
      const list = element("ul", { className: "roomVisualSelection roomFrameSelection" });
      list.replaceChildren(
        ...frames.map((frame) => {
          const item = element("li");
          const swatch = element("i");
          swatch.style.backgroundColor = frame.color;
          if (!scalar) item.append(swatch);
          item.append(`${seconds(frame).toFixed(2)} s · ${frame.brightness}%`);
          return item;
        }),
      );
      inspector.append(list);
      const dt = numberInput(0, () => {}, -300, 300);
      const dl = numberInput(0, () => {}, -100, 100, 1);
      grid.append(
        field("Shift time (s)", dt),
        field(scalar ? "Adjust value (%)" : "Adjust brightness (%)", dl),
        button("Apply offsets", () => {
          if (dt.validity.valid && dl.validity.valid)
            move(frames, dt.valueAsNumber / duration(), dl.valueAsNumber);
        }),
      );
      if (!scalar) grid.append(field("Shared color", color), button("Apply color", setColor));
    }
    const actions = element("div", { className: "roomVisualToolbar" });
    actions.append(
      button("Duplicate keyframes", duplicate, frames.length + clip.frames.length > 24),
      button("Delete keyframes", remove, frames.length === clip.frames.length),
    );
    inspector.append(grid, actions);
  }
  function reflectSelection() {
    for (const [index, point] of [...points.children].entries())
      point.setAttribute("aria-pressed", String(selection.has(clip.frames[index])));
  }
  function place(point, frame) {
    point.style.left = `${frame.time * 100}%`;
    point.style.top = `${100 - frame.brightness}%`;
  }
  function paint(frames) {
    const positions = [
      ...new Set([
        ...Array.from({ length: 81 }, (_, index) => index / 80),
        ...frames.flatMap(({ time }) => [Math.max(0, time - 0.000001), time]),
      ]),
    ].sort((a, b) => a - b);
    const sample = (value) => model.keyframe({ ...clip, frames }, value);
    curve.replaceChildren(
      svgElement("polyline", {
        points: positions
          .map((value) => `${1000 * value},${100 - sample(value).level * 100}`)
          .join(" "),
      }),
    );
    if (!scalar)
      colorBand.style.background = `linear-gradient(90deg, ${positions
        .map((value) => `rgb(${sample(value).rgb.map(Math.round).join(",")}) ${value * 100}%`)
        .join(", ")})`;
  }
  function drag(event, frame, point) {
    if (event.button !== 0 || event.shiftKey) return;
    const rect = graph.getBoundingClientRect();
    const { clientX, clientY, pointerId } = event;
    const originals = selectedFrames();
    const frames = selection.has(frame) ? originals : [frame];
    point.setPointerCapture(pointerId);
    let offset;
    point.onpointermove = (event) => {
      const dx = event.clientX - clientX;
      const dy = event.clientY - clientY;
      if (!offset && Math.hypot(dx, dy) < 4) return;
      const at = seconds(frame) + (dx / rect.width) * duration();
      offset = [
        (snap() ? Math.round(at * 10) / 10 - seconds(frame) : at - seconds(frame)) / duration(),
        (-100 * dy) / rect.height,
      ];
      const edits = shifted(frames, ...offset);
      const displayed = clip.frames.map((item, index) => {
        const next = edits[frames.indexOf(item)] || item;
        place(points.children[index], next);
        return next;
      });
      paint(displayed);
    };
    point.onpointercancel = () => render();
    point.onpointerup = () => {
      point.onpointermove = null;
      if (!offset) return;
      selectionChanged();
      selection = new Set(frames);
      move(frames, ...offset);
      seekPoint(frame.time);
      points.children[clip.frames.indexOf(frame)]?.focus({ preventScroll: true });
    };
  }
  function render() {
    add.disabled = clip.frames.length >= 24;
    colorBand.hidden = scalar;
    const [from, to] = active();
    before.style.width = `${100 * from}%`;
    after.style.width = `${100 * (1 - to)}%`;
    graph.setAttribute("aria-label", scalar ? "Value keyframes" : "Brightness and color keyframes");
    hint.textContent = `Drag to change time and ${scalar ? "value" : "brightness"}. Shift-click to select several keyframes.`;
    interpolation.value = clip.interpolation;
    ticks.replaceChildren(
      ...Array.from({ length: 5 }, (_, i) =>
        element("span", {
          textContent: `${Number((clip.start + (duration() * i) / 4).toFixed(2))} s`,
        }),
      ),
    );
    points.replaceChildren(
      ...clip.frames.map((frame, index) => {
        const point = button("", (event) => select(frame, event.shiftKey), false, "roomCurvePoint");
        point.style.setProperty("--frame-color", frame.color);
        point.setAttribute(
          "aria-label",
          `Curve keyframe ${index + 1}, ${seconds(frame).toFixed(2)} seconds, ${frame.brightness}% ${scalar ? "value" : "brightness"}`,
        );
        point.onpointerdown = (event) => drag(event, frame, point);
        point.onkeydown = (event) => {
          const horizontal = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          const vertical = { ArrowDown: -1, ArrowUp: 1 }[event.key];
          if (!horizontal && !vertical) return;
          event.preventDefault();
          event.stopPropagation();
          if (!selection.has(frame)) selection = new Set([frame]);
          const factor = event.shiftKey ? 5 : 1;
          move(
            selectedFrames(),
            ((horizontal || 0) * 0.1 * factor) / duration(),
            (vertical || 0) * factor,
          );
          points.children[clip.frames.indexOf(frame)]?.focus({ preventScroll: true });
        };
        place(point, frame);
        return point;
      }),
    );
    paint(clip.frames);
    reflectSelection();
    inspect();
    follow(time());
  }
  graph.onclick = (event) => {
    if (event.target.closest("button")) return;
    const rect = graph.getBoundingClientRect();
    seekPoint((event.clientX - rect.left) / rect.width);
    selection.clear();
    reflectSelection();
    inspect();
  };
  graph.onkeydown = (event) => {
    if (event.key === "Delete") {
      event.preventDefault();
      remove();
      graph.focus({ preventScroll: true });
    }
  };
  function follow(at) {
    if (!clip || workspace.closest("[hidden]")) return;
    const atCurve = (at - clip.start) / duration();
    const [from, to] = active();
    markerLine.hidden = atCurve < from || atCurve > to;
    markerLine.style.left = `${100 * clamp(atCurve, 0, 1)}%`;
  }
  return {
    show(item, update) {
      if (clip !== item) {
        clip = item;
        scalar = Boolean(update);
        change = update || changed;
        selection = new Set();
        signature = "";
      }
      if (signature !== edits()) {
        signature = edits();
        render();
      } else inspect();
    },
    focus(frameTime, extend = false) {
      const frame = clip.frames.find((item) => item.time === frameTime);
      if (frame) select(frame, extend);
    },
    follow,
  };
}
