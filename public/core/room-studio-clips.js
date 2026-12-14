import { initLayerTimeline } from "./room-editor-timeline.js";
import { bindClipEdit } from "./room-clip-edit.js";
import { fixtureChecks } from "./room-animation-inspector.js";
export function initStudioClips({
  session,
  model,
  ui,
  $,
  studio,
  notice,
  picked,
  fixtureClips,
  round,
  extent,
  rows,
  primary,
  isSelected,
  settings,
  pick,
  fixtures,
  geometry,
  steps,
  curves,
  showEditor,
  seek,
  trackList,
  mark,
  modeUi,
  activateTimeline,
}) {
  const timeline = initLayerTimeline($("roomAnimationTracks"), {
    seek(next) {
      seek(next);
    },
    stepTrack: $("roomStepTrack"),
    fixtureTrack: $("roomFixtureTracks"),
    settings,
    isSelected,
    select(index, focus, keyframe, extend) {
      session.layerIndex = index;
      pick(session.animation.layers[index], extend);
      session.selectedTrack = "layer";
      session.editingPlacement = false;
      const { start, end } = session.animation.layers[index];
      if (!extend && session.previewStart === null && (session.time < start || session.time > end))
        seek(start);
      modeUi();
      if (focus) timeline.focus(index);
      if (keyframe !== undefined) {
        showEditor("curves");
        curves.focus(keyframe, extend);
      }
    },
    commit(index, start, end, edge) {
      commitTiming(session.animation.layers[index], start, end, edge);
    },
    mute(index) {
      const item = session.animation.layers[index];
      item.enabled = !item.enabled;
      session.layerIndex = index;
      session.selectedTrack = "layer";
      mark();
      modeUi();
      timeline.focus(index);
    },
    moveKeyframe(index, frame, position, brightness) {
      session.layerIndex = index;
      session.selectedTrack = "layer";
      const item = session.animation.layers[index];
      item.frames[frame].time = position;
      item.frames[frame].brightness = brightness;
      seek(item.start + position * (item.end - item.start));
      mark();
      modeUi();
      timeline.focus(index, frame);
    },
    sampleKeyframe: model.keyframe,
  });
  function focusClip(row) {
    session.selectedTrack = row.kind;
    session.editingPlacement = false;
    if (row.kind === "step") steps.select(row.index);
    if (row.kind === "layer") session.layerIndex = row.index;
    if (row.kind === "fixture") session.fixtureIndex = row.index;
  }
  function commitTiming(item, start, end, edge) {
    if (!item) return;
    const all = rows();
    const original = all.find((row) => row.item === item);
    if (!original) return;
    if (!isSelected(item)) pick(item);
    const moved = new Map();
    const group = edge ? [original] : all.filter((row) => row === original || isSelected(row.item));
    const delta = Math.min(
      300 - Math.max(...group.map((row) => row.end)),
      Math.max(-Math.min(...group.map((row) => row.start)), start - original.start),
    );
    for (const row of group)
      moved.set(
        row.item,
        edge ? [round(start), round(end)] : [round(row.start + delta), round(row.end + delta)],
      );
    const positioned = all.map((row) => ({
      ...row,
      range: moved.get(row.item) || [row.start, row.end],
    }));
    const overlaps = positioned.some(
      (row) =>
        row.kind === "step" &&
        moved.has(row.item) &&
        positioned.some(
          (other) =>
            other !== row &&
            other.kind === "step" &&
            (row.item.track || 1) === (other.item.track || 1) &&
            row.range[0] < other.range[1] - 0.00001 &&
            other.range[0] < row.range[1] - 0.00001,
        ),
    );
    focusClip(original);
    if (
      overlaps ||
      [...moved.values()].some(([left, right]) => left < 0 || right > 300 || right <= left)
    ) {
      modeUi();
      notice.textContent = overlaps
        ? "That color track is occupied. Move into a gap or choose another track."
        : "Choose a clip position inside the timeline.";
      return;
    }
    for (const row of positioned) {
      const [left, right] = row.range;
      if (row.kind === "step") {
        row.item.start = left;
        row.item.duration = round(right - left);
        row.item.fadeSeconds = Math.min(row.item.fadeSeconds, row.item.duration);
      } else if (moved.has(row.item)) {
        row.item.start = left;
        row.item.end = right;
        if (row.kind === "layer") model.fitLayerFades(row.item);
      }
    }
    session.time = positionInside(original, moved.get(item)[0]);
    mark();
    modeUi();
  }
  function positionInside(row, start) {
    return session.time >= start && session.time < start + row.end - row.start
      ? session.time
      : start;
  }
  const element = (tag, properties) => Object.assign(document.createElement(tag), properties);
  let clipboard = [];
  function selectedRows() {
    const all = rows();
    return all.filter(({ item }) => (picked.size ? isSelected(item) : item === primary()));
  }
  function syncClipTools() {
    const selected = selectedRows();
    const current = rows().find(({ item }) => item === primary());
    $("roomClipSplit").disabled =
      !current || session.time < current.start + 0.1 || session.time > current.end - 0.1;
    for (const id of ["roomClipCopy", "roomClipDuplicate"]) $(id).disabled = !selected.length;
    $("roomClipCut").disabled = $("roomClipDelete").disabled =
      !selected.length || selected.length >= rows().length;
    $("roomClipPaste").disabled = !clipboard.length;
    $("roomClipLink").disabled = selected.length < 2;
    $("roomClipUnlink").disabled = !selected.some(({ item }) => item.link);
  }
  const listFor = (kind) =>
    kind === "step"
      ? session.animation.steps
      : kind === "fixture"
        ? (session.animation.fixtureClips ||= [])
        : session.animation.layers;
  function materializeSteps() {
    for (const { step, start } of model.sequence.layout(model.activeSteps(session.animation)))
      step.start = start;
  }
  function clipSelectionChanged() {
    const first = rows().find(({ item }) => picked.has(item)) || rows()[0];
    if (first) focusClip(first);
    mark();
    modeUi();
  }
  function removeClips() {
    const selected = selectedRows();
    if (!selected.length || selected.length >= rows().length) return;
    materializeSteps();
    for (const { kind, item } of selected) {
      const list = listFor(kind);
      list.splice(list.indexOf(item), 1);
    }
    picked.clear();
    clipSelectionChanged();
  }
  function copyClips() {
    clipboard = selectedRows().map(({ item, kind, start, end }) => ({
      item: structuredClone(item),
      kind,
      start,
      end,
    }));
    syncClipTools();
  }
  function pasteClips(at, source = clipboard, useExistingTracks = false) {
    if (!source.length) return;
    const current = rows();
    const stepAssignments = [...current, ...source].reduce(
      (total, { kind, item }) => total + (kind === "step" ? item.lights.length : 0),
      0,
    );
    if (
      stepAssignments > model.sequence.limits.assignments ||
      ["step", "layer", "fixture"].some(
        (kind) => [...current, ...source].filter((row) => row.kind === kind).length > 64,
      )
    ) {
      notice.textContent = "This animation reached its clip or assignment limit.";
      return;
    }
    const delta = round(Math.min(at, 300) - Math.min(...source.map(({ start }) => start)));
    if (source.some(({ end }) => end + delta > 300)) {
      notice.textContent = "Choose a paste position before the five-minute limit.";
      return;
    }
    // Allocate all replacement links before changing the selection or timeline.
    const links = new Map();
    for (const { item } of source) {
      if (item.link && !links.has(item.link)) links.set(item.link, globalThis.GrobyRandomId());
    }
    activateTimeline(source.some(({ kind }) => kind !== "step") ? "layer" : "step");
    materializeSteps();
    picked.clear();
    for (const { kind, item, start, end } of source) {
      const copy = structuredClone(item);
      copy.start = round(start + delta);
      if (kind !== "step") copy.end = round(end + delta);
      if (copy.link) copy.link = links.get(copy.link);
      if (kind === "step") {
        while (
          copy.track !== 64 &&
          model.sequence
            .layout(session.animation.steps)
            .some(
              (other) =>
                (other.step.track || 1) === (copy.track || 1) &&
                copy.start < other.end &&
                other.start < copy.start + copy.duration,
            )
        )
          copy.track = (copy.track || 1) + 1;
      } else if (kind === "layer" && !useExistingTracks) {
        copy.track = item.track || 1;
      }
      const targets =
        kind === "step" ? copy.lights.map(({ fixtureId }) => fixtureId) : copy.targets;
      session.animation.targets = [...new Set([...session.animation.targets, ...targets])];
      listFor(kind).push(copy);
      picked.add(copy);
    }
    clipSelectionChanged();
  }
  function duplicateClip(item) {
    const source = item ? rows().filter((row) => row.item === item) : selectedRows();
    if (source.length) pasteClips(Math.max(...source.map(({ end }) => end)), source, true);
  }
  function splitClip() {
    const row = rows().find(({ item }) => item === primary());
    if (!row || $("roomClipSplit").disabled) return;
    const cut = round(session.time);
    if (
      listFor(row.kind).length >= 64 ||
      (row.kind === "step" &&
        session.animation.steps.reduce(
          (sum, item) => sum + item.lights.length,
          row.item.lights.length,
        ) > model.sequence.limits.assignments)
    ) {
      notice.textContent = "This animation reached its clip or assignment limit.";
      return;
    }
    materializeSteps();
    const right = structuredClone(row.item);
    right.start = cut;
    delete right.link;
    if (row.item.formula && /\bclip_progress\b/.test(row.item.formula)) {
      const [from, to] = row.item.progressWindow || [0, 1];
      const seam = from + ((to - from) * (cut - row.start)) / (row.end - row.start);
      row.item.progressWindow = [from, seam];
      right.progressWindow = [seam, to];
    }
    if (row.kind === "step") {
      row.item.duration = round(cut - row.start);
      row.item.fadeSeconds = Math.min(row.item.duration, row.item.fadeSeconds);
      right.duration = round(row.end - cut);
      right.fadeSeconds = 0;
      right.transition = "cut";
    } else {
      row.item.end = cut;
      if (row.kind === "layer") {
        if (right.type === "keyframes") {
          const ratio = (cut - row.start) / (row.end - row.start);
          const sample = model.keyframe(right, ratio);
          const color =
            "#" +
            sample.rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("");
          const seam = { color, brightness: sample.level * 100 };
          row.item.frames = right.frames
            .filter(({ time }) => time < ratio)
            .map((frame) => ({ ...frame, time: frame.time / ratio }))
            .concat({ ...seam, time: 1 });
          right.frames = [
            { ...seam, time: 0 },
            ...right.frames
              .filter(({ time }) => time > ratio)
              .map((frame) => ({ ...frame, time: (frame.time - ratio) / (1 - ratio) })),
          ];
        } else right.offset = round((right.offset || 0) + cut - row.start);
        row.item.fadeOut = 0;
        right.fadeIn = 0;
        model.fitLayerFades(row.item);
        model.fitLayerFades(right);
      }
    }
    listFor(row.kind).splice(row.index + 1, 0, right);
    pick(right);
    clipSelectionChanged();
  }
  $("roomClipSplit").onclick = splitClip;
  $("roomClipCopy").onclick = copyClips;
  $("roomClipCut").onclick = () => {
    copyClips();
    removeClips();
  };
  $("roomClipPaste").onclick = () => pasteClips(session.time);
  $("roomClipDuplicate").onclick = () => duplicateClip();
  $("roomClipDelete").onclick = removeClips;
  $("roomClipZoom").onchange = trackList;
  $("roomClipLink").onclick = () => {
    const selection = selectedRows();
    if (selection.length < 2) return;
    const link = globalThis.GrobyRandomId();
    for (const { item } of selection) item.link = link;
    mark();
  };
  $("roomClipUnlink").onclick = () => {
    for (const { item } of selectedRows()) delete item.link;
    mark();
  };
  $("roomLayerTimeline").onkeydown = (event) => {
    if (!session.animation || event.target.matches("input, select, textarea")) return;
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const button = command
      ? {
          x: "roomClipCut",
          c: "roomClipCopy",
          v: "roomClipPaste",
          d: "roomClipDuplicate",
          z: event.shiftKey ? "roomAnimationRedo" : "roomAnimationUndo",
        }[key]
      : { delete: "roomClipDelete", b: "roomClipSplit" }[key];
    if (
      !button &&
      !command &&
      ["arrowleft", "arrowright"].includes(key) &&
      event.target.closest(".roomStepCard, .roomClipName")
    ) {
      const current = rows().find(({ item }) => item === primary());
      if (!current) return;
      event.preventDefault();
      const offset = (key === "arrowleft" ? -1 : 1) * (event.shiftKey ? 0.5 : 0.1);
      commitTiming(current.item, current.start + offset, current.end + offset);
      const clip =
        current.kind === "step"
          ? `[data-step="${current.index}"]`
          : current.kind === "fixture"
            ? `[data-fixture-clip="${current.index}"] button`
            : `[data-effect-clip="${current.index}"] .roomClipName`;
      studio.querySelector(clip)?.focus({ preventScroll: true });
      return;
    }
    if (!button || $(button).disabled) return;
    event.preventDefault();
    $(button).click();
  };

  function renderFixtureTracks() {
    const root = $("roomFixtureTracks");
    const tracks = new Map();
    for (const [index, item] of fixtureClips().entries()) {
      const track = item.track || 1;
      if (!tracks.has(track)) tracks.set(track, []);
      tracks.get(track).push({ item, index });
    }
    root.replaceChildren();
    for (const [track, items] of [...tracks].sort(([a], [b]) => a - b)) {
      const lane = element("div", { className: "roomTimelineLane" });
      const label = element("span", {
        className: "roomBaseTrackLabel",
        textContent: `Fixtures ${track}`,
      });
      const body = element("div", { className: "roomTimelineLaneBody" });
      for (const { item, index } of items) {
        const clip = element("div", { className: "roomTimelineClip roomFixtureClip" });
        const label =
          item.name ||
          (item.targets.length === 1
            ? fixtures().find(({ id }) => id === item.targets[0])?.name || "Fixture"
            : `${item.targets.length} lights`);
        const button = element("button", {
          className: "roomClipName",
          type: "button",
          textContent: label,
        });
        clip.classList.toggle(
          "selected",
          isSelected(item) ||
            (session.selectedTrack === "fixture" && index === session.fixtureIndex),
        );
        clip.classList.toggle("linked", Boolean(item.link));
        clip.dataset.fixtureClip = index;
        button.setAttribute("aria-pressed", String(clip.classList.contains("selected")));
        const select = (extend) => {
          pick(item, extend);
          focusClip({ kind: "fixture", index });
          if (!extend && (session.time < item.start || session.time > item.end)) seek(item.start);
          modeUi();
          root
            .querySelector(`[data-fixture-clip="${index}"] button`)
            ?.focus({ preventScroll: true });
        };
        button.onclick = (event) => {
          if (!event.detail) select(event.shiftKey);
        };
        const place = (left, right) => {
          clip.style.left = `${(100 * left) / extent()}%`;
          clip.style.width = `${(100 * (right - left)) / extent()}%`;
        };
        place(item.start, item.end);
        clip.append(button);
        for (const edge of ["start", "end"]) {
          const handle = element("span", {
            className: "roomClipHandle",
            title: edge === "start" ? "Trim start" : "Trim end",
          });
          handle.dataset.edge = edge;
          clip.append(handle);
        }
        bindClipEdit(clip, {
          width: () => body.getBoundingClientRect().width,
          length: extent,
          span: () => item,
          settings: () => settings(item),
          select,
          place,
          commit: (start, end, edge) => commitTiming(item, start, end, edge),
          dragging() {},
        });
        body.append(clip);
      }
      lane.append(label, body);
      root.append(lane);
    }
  }
  function editFixtureClip() {
    const item = fixtureClips()[session.fixtureIndex];
    const root = $("roomFixtureClipPanel");
    if (!item) {
      root.replaceChildren();
      return;
    }
    const heading = element("h3", { textContent: "Fixture clip" });
    const fields = element("div", { className: "roomLayerGrid" });
    function field(title, input, change) {
      const label = element("label", { textContent: title });
      label.append(input);
      input.onchange = () => {
        if (input.validity.valid) change(input);
      };
      fields.append(label);
    }
    field("Name", element("input", { value: item.name, maxLength: 48 }), (input) => {
      item.name = input.value;
      mark();
    });
    field(
      "Fixture track",
      element("input", { type: "number", min: 1, max: 64, value: item.track || 1 }),
      (input) => {
        item.track = input.valueAsNumber || 1;
        mark();
      },
    );
    field(
      "Start (s)",
      element("input", { type: "number", min: 0, max: 299.9, step: "any", value: item.start }),
      (input) =>
        commitTiming(item, input.valueAsNumber, input.valueAsNumber + item.end - item.start),
    );
    field(
      "Duration (s)",
      element("input", {
        type: "number",
        min: 0.1,
        max: 300 - item.start,
        step: "any",
        value: round(item.end - item.start),
      }),
      (input) => commitTiming(item, item.start, item.start + input.valueAsNumber, "end"),
    );
    const targets = element("div", { className: "roomFixtureChecks" });
    const updateTargets = (ids) => {
      item.targets = ids;
      session.animation.targets = [...new Set([...session.animation.targets, ...ids])];
      mark();
    };
    fixtureChecks(targets, fixtures(), item.targets, updateTargets);
    const groups = ui.fixtureGroups?.() || [];
    if (groups.length) {
      const chooser = element("select");
      chooser.append(
        new Option("Choose a group", ""),
        ...groups.map(({ id, name }) => new Option(name, id)),
      );
      const label = element("label", { textContent: "Fixture group" });
      label.append(chooser);
      chooser.onchange = () => {
        const group = groups.find(({ id }) => id === chooser.value);
        if (!group) return;
        const available = new Set(fixtures().map(({ id }) => id));
        updateTargets(group.fixtureIds.filter((id) => available.has(id)));
        editFixtureClip();
      };
      fields.append(label);
    }
    const note = element("p", {
      className: "roomTimelineHelp",
      textContent:
        "These lights receive the animation during this clip. Add more fixture clips for other time ranges.",
    });
    root.replaceChildren(heading, fields, note, targets);
  }
  $("roomFixtureClipAdd").onclick = () => {
    if (fixtureClips().length >= 64) return;
    activateTimeline("layer");
    const start = Math.min(299.9, round(session.time));
    const end = Math.min(300, round(start + 2));
    const clips = listFor("fixture");
    let track = 1;
    while (
      clips.some((item) => (item.track || 1) === track && start < item.end && item.start < end)
    )
      track++;
    const id = geometry.fixtureId() || fixtures()[0]?.id;
    const item = { name: "", start, end, track, targets: id ? [id] : [] };
    if (id && !session.animation.targets.includes(id)) session.animation.targets.push(id);
    clips.push(item);
    pick(item);
    clipSelectionChanged();
  };
  return {
    timeline,
    focusClip,
    commitTiming,
    element,
    syncClipTools,
    duplicateClip,
    renderFixtureTracks,
    editFixtureClip,
  };
}
