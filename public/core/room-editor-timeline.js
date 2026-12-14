import { bindClipEdit } from "./room-clip-edit.js";

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function initLayerTimeline(
  root,
  {
    seek,
    select,
    commit,
    mute,
    moveKeyframe,
    sampleKeyframe,
    stepTrack,
    fixtureTrack,
    settings,
    isSelected,
  },
) {
  const ruler = element("div", "roomTrackRuler");
  const lanes = element("div", "roomTrackLanes");
  const playhead = element("div", "roomTrackPlayhead");
  const overlay = element("div", "roomTrackOverlay");
  const scroll = element("div", "roomTrackScroll");
  const surface = element("div", "roomTrackSurface");
  overlay.append(playhead);
  surface.append(ruler, stepTrack, lanes, fixtureTrack, overlay);
  scroll.append(surface);
  root.replaceChildren(scroll);
  let length = 1;
  let drag = null;
  let scrubbing = null;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const seekAt = (event) => {
    const bounds = ruler.getBoundingClientRect();
    if (bounds.width)
      seek(clamp(((event.clientX - bounds.left) / bounds.width) * length, 0, length));
  };
  surface.onpointerdown = (event) => {
    if (event.button !== 0 || event.target.closest("button, .roomTimelineClip")) return;
    seekAt(event);
    scrubbing = event.pointerId;
    surface.setPointerCapture(event.pointerId);
  };
  surface.onpointermove = (event) => {
    if (scrubbing === event.pointerId) seekAt(event);
  };
  surface.onlostpointercapture = () => {
    scrubbing = null;
  };
  function setTime(time) {
    playhead.style.left = `${(100 * time) / length}%`;
    for (const marker of lanes.querySelectorAll(".roomTrackKeyframe")) {
      const active = Math.abs(Number(marker.dataset.time) - time) < 0.015;
      if (marker.classList.contains("atPlayhead") !== active) {
        marker.classList.toggle("atPlayhead", active);
        marker.setAttribute("aria-pressed", String(active));
      }
    }
  }
  function render(animation, selected, time, extent, zoom) {
    if (drag) return;
    length = extent;
    surface.style.width = zoom === 1 ? "" : `${zoom * 100}%`;
    const tick = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60].find((step) => length / step <= 8);
    surface.style.setProperty("--timeline-grid-step", `${(100 * tick) / length}%`);
    ruler.replaceChildren();
    for (let at = 0; at < length; at += tick) {
      const mark = element("span", "roomTrackTick", at + "s");
      mark.style.left = `${(100 * at) / length}%`;
      ruler.append(mark);
    }
    ruler.append(element("span", "roomTrackEnd", length + "s"));
    if (animation.length < length) {
      const end = element("span", "roomTrackProjectEnd");
      end.style.left = `${(100 * animation.length) / length}%`;
      end.title = `Playback ends at ${animation.length} seconds`;
      ruler.append(end);
    }
    const effectLanes = animation.layers.map((item, index) => {
      const lane = element("div", "roomTimelineLane");
      lane.dataset.layer = index;
      const label = element("div", "roomTimelineLabel");
      const name = element("button", "roomLaneName", item.name);
      name.type = "button";
      name.title = item.name;
      name.setAttribute("aria-pressed", String(index === selected));
      name.onclick = () => select(index, true);
      const toggle = element("button", "roomLaneMute", item.enabled ? "On" : "Off");
      toggle.type = "button";
      toggle.setAttribute("aria-label", `Enable ${item.name}`);
      toggle.setAttribute("aria-pressed", String(item.enabled));
      toggle.onclick = () => mute(index);
      label.append(name, toggle);
      const body = element("div", "roomTimelineLaneBody");
      const clip = element("div", "roomTimelineClip");
      clip.dataset.effectClip = index;
      const button = element("button", "roomClipName", item.name);
      button.type = "button";
      button.setAttribute("aria-pressed", String(index === selected || isSelected(item)));
      button.title = `${item.name} · ${item.start}s to ${item.end}s`;
      button.onclick = (event) => {
        if (event.detail === 0) select(index, true);
      };
      clip.classList.toggle("selected", index === selected || isSelected(item));
      clip.classList.toggle("linked", Boolean(item.link));
      if (item.link) button.title += " · Linked";
      clip.classList.toggle("muted", !item.enabled);
      const keys = item.type === "keyframes";
      const expanded = keys && index === selected;
      if (expanded) {
        lane.classList.add("keyframesExpanded");
        const scale = element("div", "roomBrightnessScale");
        scale.setAttribute("aria-hidden", "true");
        scale.append(
          element("span", "", "100%"),
          element("span", "", "Brightness"),
          element("span", "", "0%"),
        );
        label.append(scale);
      }
      const colors = keys
        ? item.frames.map(({ color, time }) => `${color} ${100 * time}%`)
        : item.colors;
      clip.style.background =
        colors.length === 1 ? colors[0] : `linear-gradient(105deg, ${colors.join(",")})`;
      function place(start, end) {
        clip.style.left = `${(100 * start) / length}%`;
        clip.style.width = `${(100 * (end - start)) / length}%`;
      }
      place(item.start, item.end);
      clip.append(button);
      if (expanded) {
        const graph = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        graph.setAttribute("class", "roomBrightnessGraph");
        graph.setAttribute("viewBox", "0 0 1000 100");
        graph.setAttribute("preserveAspectRatio", "none");
        graph.setAttribute("aria-hidden", "true");
        const curve = document.createElementNS(graph.namespaceURI, "polyline");
        const positions = [
          ...new Set([
            ...Array.from({ length: 81 }, (_, i) => i / 80),
            ...item.frames.flatMap(({ time }) => [Math.max(0, time - 0.00001), time]),
          ]),
        ].sort((a, b) => a - b);
        curve.setAttribute(
          "points",
          positions
            .map((value) => `${1000 * value},${92 - sampleKeyframe(item, value).level * 84}`)
            .join(" "),
        );
        graph.append(curve);
        clip.append(graph);
      }
      if (keys)
        for (const [frameIndex, frame] of item.frames.entries()) {
          const marker = element("button", "roomTrackKeyframe");
          marker.type = "button";
          const placeKey = (time, brightness) => {
            marker.style.left = `${time * 100}%`;
            if (expanded)
              marker.style.top = `calc(29px + (100% - 35px) * ${0.92 - brightness * 0.0084})`;
          };
          placeKey(frame.time, frame.brightness);
          const at = item.start + frame.time * (item.end - item.start);
          marker.dataset.time = at;
          marker.style.setProperty("--key-color", frame.color);
          marker.setAttribute(
            "aria-label",
            `Keyframe ${frameIndex + 1}, ${at.toFixed(2)} seconds, ${frame.brightness}% brightness`,
          );
          marker.onclick = (event) => {
            seek(at);
            select(index, false, frame.time, event.shiftKey);
          };
          marker.setAttribute(
            "aria-description",
            "Left and right adjust time. Up and down adjust brightness.",
          );
          const position = (offset) => {
            const previous = item.frames[frameIndex - 1]?.time;
            const next = item.frames[frameIndex + 1]?.time;
            return clamp(
              frame.time + offset,
              previous === undefined ? 0 : previous + 0.00001,
              next === undefined ? 1 : next - 0.00001,
            );
          };
          const level = (offset) => clamp(frame.brightness + Math.round(offset), 0, 100);
          marker.onkeydown = (event) => {
            const horizontal = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            const vertical = { ArrowDown: -1, ArrowUp: 1 }[event.key];
            if (!horizontal && !vertical) return;
            event.preventDefault();
            const offset =
              ((horizontal || 0) * (event.shiftKey ? 0.5 : 0.1)) / (item.end - item.start);
            moveKeyframe(
              index,
              frameIndex,
              position(offset),
              level((vertical || 0) * (event.shiftKey ? 10 : 1)),
            );
          };
          marker.onpointerdown = (event) => {
            if (event.button !== 0) return;
            const { width, height } = clip.getBoundingClientRect();
            if (width <= 0) return;
            const { clientX, clientY } = event;
            const pointAt = (event) => [
              position((event.clientX - clientX) / width),
              level(expanded ? (clientY - event.clientY) / (Math.max(1, height - 35) * 0.0084) : 0),
            ];
            marker.setPointerCapture(event.pointerId);
            drag = marker;
            marker.onpointermove = (event) => {
              placeKey(...pointAt(event));
            };
            marker.onpointerup = (event) => {
              drag = null;
              marker.onpointermove = null;
              if (Math.hypot(event.clientX - clientX, event.clientY - clientY) > 3)
                moveKeyframe(index, frameIndex, ...pointAt(event));
            };
            marker.onpointercancel = () => {
              drag = null;
              placeKey(frame.time, frame.brightness);
            };
          };
          clip.append(marker);
        }
      for (const edge of ["start", "end"]) {
        const handle = element("span", "roomClipHandle");
        handle.dataset.edge = edge;
        handle.title = edge === "start" ? "Trim start" : "Trim end";
        clip.append(handle);
      }
      bindClipEdit(clip, {
        width: () => clip.parentElement.getBoundingClientRect().width,
        length: () => length,
        span: () => item,
        settings: () => settings(item),
        select: (extend) => select(index, true, undefined, extend),
        place,
        commit: (start, end, edge) => commit(index, start, end, edge),
        dragging: (active) => {
          drag = active ? clip : null;
        },
      });
      body.append(clip);
      lane.append(label, body);
      return lane;
    });
    const tracks = new Map();
    const visible = [];
    for (const [index, item] of animation.layers.entries()) {
      const number = item.track || index + 1;
      const lane = effectLanes[index];
      const group = tracks.get(number) || [];
      const shared =
        !lane.classList.contains("keyframesExpanded") &&
        group.find(
          ({ items, lane }) =>
            !lane.classList.contains("keyframesExpanded") &&
            items.every((other) => item.start >= other.end || item.end <= other.start),
        );
      if (shared) {
        shared.items.push(item);
        shared.lane.lastElementChild.append(lane.lastElementChild.firstElementChild);
        shared.lane.firstElementChild.querySelector(".roomLaneName").textContent =
          `Effects ${number}`;
      } else {
        group.push({ items: [item], lane });
        tracks.set(number, group);
        visible.push({ number, lane });
      }
    }
    lanes.replaceChildren(...visible.sort((a, b) => b.number - a.number).map(({ lane }) => lane));
    setTime(time);
  }
  return {
    render,
    setTime,
    focus: (index, frame) => {
      const clip = lanes.querySelector(`[data-effect-clip="${index}"]`);
      if (frame === undefined) clip?.querySelector(".roomClipName")?.focus({ preventScroll: true });
      else clip?.querySelectorAll(".roomTrackKeyframe")[frame]?.focus();
    },
  };
}
