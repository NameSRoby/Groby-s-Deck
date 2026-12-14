import { motionEditor } from "./room-motion-editor.js";
import { keyframeEditor } from "./room-keyframe-editor.js";
export function initStudioPreview({
  session,
  model,
  $,
  studio,
  rows,
  primary,
  fixtures,
  displayed,
  geometry,
  steps,
  getTimeline,
  seek,
  redraw,
  mark,
}) {
  let inspectClip = false;
  const views = { tracks: "roomViewTracks", motion: "roomViewMotion", curves: "roomViewCurves" };
  const visualInspector = $("roomVisualInspector");
  function curveTiming(item) {
    const { start, end } = rows().find((row) => row.item === item);
    if (!item.progressWindow) return { start, end };
    const [from, to] = item.progressWindow;
    const duration = (end - start) / (to - from);
    const origin = start - duration * from;
    return { start: origin, end: origin + duration, window: item.progressWindow };
  }
  function nodeCurveSelection(node) {
    const item = primary();
    return {
      item,
      id: node.id,
      value: {
        name: node.name || "Keyframe curve",
        ...curveTiming(item),
        interpolation: node.interpolation,
        frames: node.frames.map((frame) => ({ ...frame, color: "#b4d8ff" })),
      },
    };
  }
  const graphEditor = motionEditor({
    workspace: $("roomMotionWorkspace"),
    inspector: visualInspector,
    status: $("roomVisualStatus"),
    controls: $("roomMotionTools"),
    formulas: model.patterns.formulas,
    changed: mark,
    selectionChanged: () => setInspector(false),
    editCurve(node) {
      session.nodeCurve = nodeCurveSelection(node);
      showEditor("curves");
    },
  });
  const curves = keyframeEditor({
    workspace: $("roomCurveWorkspace"),
    inspector: visualInspector,
    model,
    changed: mark,
    seek,
    time: () => session.time,
    snap: () => $("roomClipSnap").checked,
    selectionChanged: () => setInspector(false),
  });
  function setInspector(clipSettings) {
    inspectClip = clipSettings;
    const visual = session.editorView !== "tracks";
    const selection = visual && !inspectClip;
    $("roomVisualInspectorTabs").hidden = !visual || session.editingPlacement;
    $("roomInspectSelection").setAttribute("aria-pressed", String(selection));
    $("roomInspectClip").setAttribute("aria-pressed", String(inspectClip));
    visualInspector.hidden = !selection || session.editingPlacement;
    $("roomLayersPanel").hidden =
      selection || session.selectedTrack !== "layer" || session.editingPlacement;
    $("roomSequencePanel").hidden =
      selection || session.selectedTrack !== "step" || session.editingPlacement;
  }
  $("roomInspectSelection").onclick = () => setInspector(false);
  $("roomInspectClip").onclick = () => setInspector(true);
  function showEditor(view) {
    session.editorView = view;
    inspectClip = false;
    $("roomVisualStatus").textContent = "";
    refreshVisual();
    redraw();
  }
  for (const [view, button] of Object.entries(views)) $(button).onclick = () => showEditor(view);
  function refreshVisual() {
    if (!session.animation) return;
    const item = primary();
    const layer =
      session.selectedTrack === "layer" && model.activeLayers(session.animation).includes(item);
    const color = session.selectedTrack === "step" && Boolean(item);
    if (
      session.nodeCurve &&
      (session.nodeCurve.item !== item ||
        !item.graph?.some(({ id, op }) => id === session.nodeCurve.id && op === "curve"))
    )
      session.nodeCurve = undefined;
    const keyframeClip = layer && item.type === "keyframes";
    const canCurve = keyframeClip || Boolean(session.nodeCurve);
    const canMotion = (layer && !keyframeClip) || color;
    $("roomViewMotion").disabled = !canMotion;
    $("roomViewCurves").disabled = !canCurve;
    if (
      (session.editorView === "motion" && !canMotion) ||
      (session.editorView === "curves" && !canCurve)
    )
      session.editorView = "tracks";
    for (const [view, button] of Object.entries(views))
      $(button).setAttribute("aria-pressed", String(session.editorView === view));
    const motion = session.editorView === "motion";
    const curve = session.editorView === "curves";
    const visual = motion || curve;
    studio.classList.toggle("editingMotion", visual);
    $("roomLayerTimeline").hidden = visual;
    $("roomMotionWorkspace").hidden = !motion;
    $("roomMotionTools").hidden = !motion;
    $("roomCurveWorkspace").hidden = !curve;
    $("roomVisualStatus").hidden = !visual;
    $("roomVisualClipName").textContent = visual
      ? curve && session.nodeCurve
        ? session.nodeCurve.value.name
        : item.name || (color ? "Color clip" : model.types[item.type])
      : "";
    setInspector(inspectClip);
    if (motion || (curve && session.nodeCurve)) {
      const type = color ? item.motion : item.type;
      const standard = model.formulaFor(type);
      const formula = item.formula || standard;
      graphEditor.show(
        item,
        formula,
        formula === standard ? model.patterns.graphs[type] : undefined,
      );
    }
    if (curve) {
      if (!session.nodeCurve) curves.show(item);
      else {
        Object.assign(session.nodeCurve.value, curveTiming(item));
        curves.show(session.nodeCurve.value, () =>
          graphEditor.saveCurve(session.nodeCurve.id, session.nodeCurve.value),
        );
      }
    }
  }
  function draw(timestamp = performance.now()) {
    if (!displayed()) return;
    if (!session.animation) {
      geometry.draw({ lightTargets: [], sample: () => null });
      return;
    }
    if (session.liveClock) {
      const { elapsed, speed, length, loop, received } = session.liveClock;
      const position = elapsed + ((performance.now() - received) * speed) / 100000;
      session.time = loop ? position % length : Math.min(position, length);
    } else if (session.previewStart !== null) {
      session.time =
        ((performance.now() - session.previewStart) *
          model.tuning(session.animation.playback).speed) /
        100000;
      if (session.animation.loop) session.time %= session.animation.length;
      else if (session.time >= session.animation.length) {
        session.time = session.animation.length;
        session.previewStart = null;
        $("roomPreviewToggle").textContent = "Play preview";
      }
    }
    $("roomAnimationScrub").value = session.time;
    $("roomAnimationTime").value = session.time.toFixed(1) + " s";
    getTimeline().setTime(session.time);
    curves.follow(session.time);
    steps.followTime(session.time);
    session.render ||= model.prepare(session.animation);
    const playing = session.previewStart !== null || Boolean(session.liveClock);
    const trace = graphEditor.needsSample(timestamp, playing);
    const fixtureId = trace && geometry.fixtureId();
    const segment = trace && geometry.segment();
    let subject;
    geometry.draw({
      lightTargets: session.animation.targets,
      useStripGroups: !model.activeSteps(session.animation).length,
      sample(point) {
        if (
          trace &&
          point.id === fixtureId &&
          (!subject ||
            Math.abs(point.segmentIndex - segment) < Math.abs(subject.segmentIndex - segment))
        )
          subject = point;
        const frame = session.render(session.time, point);
        return {
          ...frame,
          brightness: frame.brightness * ((session.animation.playback?.brightness ?? 100) / 100),
        };
      },
    });
    if (trace) updateGraphMonitor(subject, fixtureId, timestamp, playing);
    if (session.previewStart !== null || session.liveClock)
      session.drawRequest = requestAnimationFrame(draw);
  }
  function updateGraphMonitor(point, fixtureId, timestamp, playing) {
    const row = rows().find(({ item }) => item === primary());
    if (!row) return;
    const target = fixtureId && fixtures().find(({ id }) => id === fixtureId);
    const mode = session.liveClock ? "Live" : playing ? "Preview" : "At playhead";
    const unit = point?.segmentIndex
      ? ` · ${geometry.unit(fixtureId) === "pixel" ? "Pixel" : "Segment"} ${point.segmentIndex}`
      : "";
    const subject = target ? (target.name || target.id) + unit : "Room center";
    const location = point || (!target && model.point("preview", { x: 0.5, y: 0.5, z: 0.5 }, 0, 1));
    const active =
      location &&
      (!target ||
        !session.animation.fixtureClips?.length ||
        session.animation.fixtureClips.some(
          ({ start, end, targets }) =>
            session.time >= start && session.time < end && targets.includes(fixtureId),
        ));
    const usable =
      active &&
      (row.kind === "step" ||
        (row.item.enabled &&
          (!target || !row.item.targets.length || row.item.targets.includes(fixtureId)) &&
          (location.segment === null ||
            (location.segment * 100 >= (row.item.segmentStart ?? 0) &&
              location.segment * 100 <= (row.item.segmentEnd ?? 100)))));
    const input =
      usable && model.motionInputs(row.item, row.kind, row.start, session.time, location);
    const label = input
      ? `${mode} · ${subject}`
      : session.time < row.start || session.time > row.end
        ? `Outside clip · ${subject}`
        : `No clip signal · ${subject}`;
    graphEditor.sample({ input, label }, timestamp, playing);
  }
  return { nodeCurveSelection, curves, showEditor, refreshVisual, draw };
}
