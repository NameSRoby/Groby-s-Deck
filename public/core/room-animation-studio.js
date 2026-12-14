import "./room-animation-sequence.js";
import "./wiz-segment-runs.js";
import "./room-effect-formulas.js";
import "./room-strip-color-recipes.js";
import "./room-strip-motion-recipes.js";
import "./room-effect-recipes.js";
import "./light-effect-patterns.js";
import "./room-effect-presets.js";
import "./room-animation-model.js";
import { fixtureChecks, renderInspector } from "./room-animation-inspector.js";
import { geometryEditor } from "./room-geometry-editor.js";
import { sequenceEditor } from "./room-sequence-editor.js";
import { initRoomStudioDivider } from "./room-studio-divider.js";
import { initStudioClips } from "./room-studio-clips.js";
import { initStudioPreview } from "./room-studio-preview.js";
import { initStudioPlayback } from "./room-studio-playback.js";
import { initStudioLayers } from "./room-studio-layers.js";
const model = globalThis.GrobyRoomAnimation;

export function initRoomAnimationStudio(ui) {
  const $ = (id) => document.getElementById(id);
  const studio = $("roomAnimationStudio");
  if (!studio) return {};
  const api = "/api/room-animations";
  const stage = $("roomEditorStage");
  const notice = $("roomAnimationStatus");
  // Each editor reads the current draft and playhead, including after undo or a library switch.
  const session = {
    state: null,
    animation: null,
    id: "",
    originalLibraryId: "",
    busy: false,
    layerIndex: 0,
    fixtureIndex: 0,
    selectedTrack: "step",
    editingPlacement: false,
    time: 0,
    previewStart: null,
    liveClock: null,
    studioPlaybackId: null,
    editorView: "tracks",
    nodeCurve: undefined,
    render: null,
    drawRequest: 0,
  };
  initRoomStudioDivider(studio, $("roomStudioDivider"));
  const history = [];
  const future = [];
  let draftSnapshot = "";
  let savedSnapshot = "";
  let dirty = false;
  const picked = new Set();
  const fixtureClips = () => session.animation.fixtureClips || [];
  const round = model.sequence.roundTime;
  const extent = () => Math.min(300, Math.max(8, Math.ceil(session.animation.length + 2)));
  const rows = () => [
    ...model.sequence
      .layout(model.activeSteps(session.animation))
      .map((row) => ({ ...row, item: row.step, kind: "step" })),
    ...model
      .activeLayers(session.animation)
      .map((item, index) => ({ item, index, kind: "layer", start: item.start, end: item.end })),
    ...fixtureClips().map((item, index) => ({
      item,
      index,
      kind: "fixture",
      start: item.start,
      end: item.end,
    })),
  ];
  const primary = () =>
    session.selectedTrack === "step"
      ? steps.selected()
      : session.selectedTrack === "fixture"
        ? fixtureClips()[session.fixtureIndex]
        : session.animation.layers[session.layerIndex];
  const isSelected = (item) =>
    picked.has(item) || Boolean(item.link && [...picked].some((clip) => clip.link === item.link));
  const settings = (item) => ({
    snap: $("roomClipSnap").checked,
    points: [
      session.time,
      ...rows()
        .filter((row) => row.item !== item && !(item.link && row.item.link === item.link))
        .flatMap(({ start, end }) => [start, end]),
    ],
  });
  function pick(item, extend = false) {
    if (!extend) picked.clear();
    if (item) {
      if (extend && picked.has(item)) picked.delete(item);
      else picked.add(item);
    }
  }
  const fixtures = () => ui.fixtures().filter((fixture) => fixture.enabled !== false);
  const displayed = () => !!stage.getClientRects().length && !document.hidden;
  const names = {
    room_animation_conflict:
      "The animation library changed in another window. Reopen the studio before saving.",
    room_animation_busy: "An animation is already playing. Stop it before playing another.",
    room_animation_superseded: "A newer playback request took over.",
    room_animation_targets_required: "Select at least one fixture and enable a layer.",
    room_animation_fixtures_unavailable: "No selected fixture reported a starting state.",
    room_animation_fixture_unavailable: "One or more selected fixtures were unavailable.",
    room_animation_wiz_state_unavailable:
      "WiZ did not provide its current light state. Use Detect to check the connection.",
    room_animation_strip_scene_in_use: "Choose an unused WiZ scene slot in Placement.",
    room_animation_strip_busy:
      "Another lighting effect is using this strip. Stop it to show the marker.",
    room_animation_segment_unavailable:
      "Check the selected strip's detected segment count and scene.",
    room_animation_output_failed: "The animation stopped after a fixture output error.",
    room_animation_restore_failed: "One or more fixtures could not be restored.",
    room_animation_failed: "The animation request failed.",
    room_animation_library_limit: "The library holds up to 48 animations.",
    room_animation_not_found: "That animation is no longer in the library.",
    invalid_room_animation: "Check the animation name, layer timings and keyframe values.",
  };
  const message = (error) => names[error?.message || error] || error?.message || String(error);
  const post = (suffix, body = {}) =>
    ui.request(api + suffix, { method: "POST", body: JSON.stringify(body) });
  const geometry = geometryEditor({
    ui,
    model,
    fixtures: ui.fixtures,
    redraw,
    selectionChanged: (selected) => steps.refreshTarget(selected),
    canMove: () => session.editingPlacement,
  });
  const steps = sequenceEditor({
    model,
    geometry,
    animation: () => session.animation,
    fixtures,
    changed: mark,
    seek,
    activate: () => activateTimeline("step"),
    extent,
    settings,
    isSelected,
    commitTiming: (...args) => commitTiming(...args),
    playhead: () => session.time,
    selectStep(item, extend) {
      if (item) pick(item, extend);
      session.selectedTrack = model.activeSteps(session.animation).length ? "step" : "layer";
      session.editingPlacement = false;
      modeUi();
    },
  });
  const { nodeCurveSelection, curves, showEditor, refreshVisual, draw } = initStudioPreview({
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
    getTimeline: () => timeline,
    seek,
    redraw,
    mark,
  });
  const {
    timeline,
    focusClip,
    commitTiming,
    element,
    syncClipTools,
    duplicateClip,
    renderFixtureTracks,
    editFixtureClip,
  } = initStudioClips({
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
  });
  function seek(next) {
    if (session.liveClock) return;
    session.previewStart = null;
    $("roomPreviewToggle").textContent = "Play preview";
    session.time = next;
    syncClipTools();
    redraw();
  }

  function redraw() {
    cancelAnimationFrame(session.drawRequest);
    session.drawRequest = requestAnimationFrame(draw);
  }
  window.addEventListener("groby:presentation-colors", redraw);
  function trackList() {
    timeline.render(
      { ...session.animation, layers: model.activeLayers(session.animation) },
      session.selectedTrack === "layer" ? session.layerIndex : -1,
      session.time,
      extent(),
      Number($("roomClipZoom").value),
    );
    steps.refreshSteps();
    renderFixtureTracks();
    syncClipTools();
  }
  function mark(updatePlaying = true) {
    session.render = null;
    const active = new Set(rows().map(({ item }) => item));
    for (const item of picked) if (!active.has(item)) picked.delete(item);
    const stepDuration = model.sequence.duration(model.activeSteps(session.animation));
    const clippedEnd = Math.max(stepDuration, 0.1, ...fixtureClips().map(({ end }) => end));
    session.animation.length =
      stepDuration && !model.activeLayers(session.animation).length
        ? clippedEnd
        : Math.max(
            session.animation.length,
            clippedEnd,
            ...model.activeLayers(session.animation).map(({ end }) => end),
          );
    session.time = Math.min(session.time, session.animation.length);
    $("roomAnimationScrub").max = session.animation.length;
    $("roomAnimationLength").value = session.animation.length;
    trackList();
    const snapshot = JSON.stringify(session.animation);
    if (snapshot !== draftSnapshot) {
      history.push(draftSnapshot);
      if (history.length > 40) history.shift();
      future.length = 0;
      draftSnapshot = snapshot;
      if (updatePlaying) tuneDraft();
    }
    updateHistory();
    $("roomAnimationTargetCount").textContent = `(${session.animation.targets.length} selected)`;
    refreshActions();
    refreshVisual();
    redraw();
  }
  function previewEdit() {
    session.render = null;
    tuneDraft();
    redraw();
  }
  function edit() {
    if (session.selectedTrack !== "layer" || !model.activeLayers(session.animation).length) return;
    trackList();
    renderInspector($("roomLayerFields"), {
      animation: session.animation,
      layer: session.animation.layers[session.layerIndex],
      model,
      fixtures: fixtures(),
      change: mark,
      rebuild: edit,
      previewEdit,
      openVisual: (type) => showEditor(type === "keyframes" ? "curves" : "motion"),
    });
    $("roomLayerUp").disabled = session.layerIndex >= session.animation.layers.length - 1;
    $("roomLayerDown").disabled = session.layerIndex === 0;
    $("roomLayerRemove").disabled =
      session.animation.layers.length === 1 && !model.activeSteps(session.animation).length;
    $("roomLayerCopy").disabled = $("roomLayerAdd").disabled =
      session.animation.layers.length >= 64;
  }
  function library() {
    const select = $("roomAnimationLibrary");
    select.replaceChildren(
      new Option("New draft", ""),
      ...session.state.animations.map((item) => new Option(item.animation.name, item.id)),
    );
    select.value = session.id;
    $("roomAnimationDelete").disabled = !session.id || session.busy;
  }
  function refreshFixtures() {
    geometry.refresh();
    if (!session.animation) return;
    $("roomAnimationTargetCount").textContent = `(${session.animation.targets.length} selected)`;
    fixtureChecks($("roomAnimationTargets"), fixtures(), session.animation.targets, (ids) => {
      session.animation.targets = ids;
      mark();
      edit();
    });
    edit();
    refreshActions();
    redraw();
  }
  function modeUi(reset = false) {
    const simple = session.selectedTrack === "step";
    studio.dataset.editor = simple ? "steps" : "layers";
    studio.classList.toggle("editingPlacement", session.editingPlacement);
    $("roomStageHelp").textContent = session.editingPlacement
      ? "Drag a light to move it. Use its height handle or drag a strip end to resize it."
      : "";
    $("roomPlacementPanel").hidden = !session.editingPlacement;
    $("roomEditPlacement").setAttribute("aria-pressed", String(session.editingPlacement));
    $("roomSequencePanel").hidden = !simple || session.editingPlacement;
    $("roomLayersPanel").hidden = session.selectedTrack !== "layer" || session.editingPlacement;
    $("roomFixtureClipPanel").hidden =
      session.selectedTrack !== "fixture" || session.editingPlacement;
    $("roomAnimationLength").closest("label").hidden = !model.activeLayers(session.animation)
      .length;
    $("roomAnimationLength").value = session.animation.length;
    $("roomAnimationScrub").max = session.animation.length;
    trackList();
    if (simple) steps.refresh(reset);
    else if (session.selectedTrack === "fixture") editFixtureClip();
    else edit();
    refreshVisual();
    refreshActions();
    redraw();
  }
  function activateTimeline(track) {
    if (
      session.animation.mode === "timeline" ||
      (track === "step" && session.animation.mode === "steps") ||
      (track === "layer" && session.animation.mode !== "steps")
    )
      return;
    const stepsTrack = model.activeSteps(session.animation);
    const effectTrack = model.activeLayers(session.animation);
    const inactive =
      session.animation.mode === "steps" ? session.animation.layers : session.animation.steps;
    session.originalLibraryId ||= inactive?.length ? session.id : "";
    session.id = session.originalLibraryId ? "" : session.id;
    session.animation.name = session.originalLibraryId
      ? session.animation.name.slice(0, 61).trimEnd() + " (timeline)"
      : session.animation.name;
    $("roomAnimationName").value = session.animation.name;
    Object.assign(session.animation, { mode: "timeline", steps: stepsTrack, layers: effectTrack });
    library();
  }
  $("roomEditPlacement").onclick = () => {
    session.editingPlacement = !session.editingPlacement;
    if (session.animation) modeUi();
  };
  function editPlacement(fixtureId) {
    if (fixtureId) geometry.select(fixtureId);
    session.editingPlacement = true;
    if (session.animation) modeUi();
    $("roomGeometrySettings").open = true;
  }
  $("roomOpenStripSettings").onclick = () => editPlacement();
  $("roomStripEnd").onclick = () => {
    const status = $("roomStripCalibrationStatus");
    const segments = $("roomStripSegments");
    const scene = $("roomStripScene");
    if (!segments.reportValidity() || !scene.reportValidity() || segments.valueAsNumber === 1)
      return;
    void action(async () => {
      status.textContent = "";
      try {
        showPlayback(
          await post("/strip-end", {
            id: $("roomGeometryFixture").value,
            stripSegments: segments.valueAsNumber,
            stripSceneId: scene.valueAsNumber,
          }),
        );
        status.textContent = "The strip will restore its previous state in six seconds.";
      } catch (error) {
        status.textContent = message(error);
      }
    });
  };
  function blank() {
    const value = model.preset(
      "blank",
      fixtures().map(({ id }) => id),
    );
    return {
      ...value,
      blendLoop: true,
      mode: "timeline",
      layers: [],
      length: 2,
      steps: [model.sequence.defaults()],
    };
  }
  function loadDraft(value, savedId = "", keepHistory = false) {
    const previous =
      keepHistory && session.editorView !== "tracks"
        ? rows().find(({ item }) => item === primary())
        : null;
    const previousCurve = previous && session.nodeCurve?.id;
    const previousTime = session.time;
    if (!keepHistory) {
      session.editorView = "tracks";
      session.studioPlaybackId = null;
      session.liveClock = null;
      $("roomAnimationScrub").disabled = false;
      $("roomAnimationClockLabel").textContent = "Playhead";
      session.originalLibraryId = "";
    }
    session.animation = structuredClone(value);
    session.animation.mode ||= "layers";
    session.nodeCurve = undefined;
    picked.clear();
    session.fixtureIndex = 0;
    session.selectedTrack = model.activeSteps(session.animation).length
      ? "step"
      : model.activeLayers(session.animation).length
        ? "layer"
        : "fixture";
    session.render = null;
    session.id = savedId;
    session.editingPlacement = false;
    draftSnapshot = JSON.stringify(session.animation);
    if (!keepHistory) {
      history.length = future.length = 0;
      savedSnapshot = draftSnapshot;
    }
    session.layerIndex = session.time = 0;
    if (previous) {
      const restored = rows().find(
        ({ kind, index }) => kind === previous.kind && index === previous.index,
      );
      if (restored) {
        focusClip(restored);
        pick(restored.item);
        session.time = Math.min(previousTime, session.animation.length);
        const node = restored.item.graph?.find(
          ({ id, op }) => id === previousCurve && op === "curve",
        );
        if (node) session.nodeCurve = nodeCurveSelection(node);
      }
    }
    session.previewStart = null;
    $("roomPreviewToggle").textContent = "Play preview";
    updateHistory();
    $("roomAnimationName").value = session.animation.name;
    $("roomAnimationLength").value = session.animation.length;
    $("roomAnimationLoop").checked = session.animation.loop;
    for (const [id, setting] of [
      ["roomAnimationBrightness", "brightness"],
      ["roomAnimationSpeed", "speed"],
    ])
      $(id).value = model.tuning(session.animation.playback)[setting];
    renderTuning();
    $("roomAnimationScrub").max = session.animation.length;
    library();
    refreshFixtures();
    modeUi(!previous);
  }
  function canReplace() {
    return !dirty || confirm("Replace the unsaved animation draft?");
  }
  function updateHistory() {
    dirty = draftSnapshot !== savedSnapshot;
    $("roomAnimationUndo").disabled = !history.length;
    $("roomAnimationRedo").disabled = !future.length;
    notice.textContent = dirty ? "Unsaved animation changes." : "";
  }
  function restoreEdit(from, to) {
    const snapshot = from.pop();
    if (!snapshot) return;
    to.push(draftSnapshot);
    const restored = JSON.parse(snapshot);
    const restoredId = session.originalLibraryId
      ? restored.mode === "timeline"
        ? ""
        : session.originalLibraryId
      : session.id;
    loadDraft(restored, restoredId, true);
    tuneDraft();
  }
  $("roomAnimationUndo").onclick = () => restoreEdit(history, future);
  $("roomAnimationRedo").onclick = () => restoreEdit(future, history);
  const {
    showPlayback,
    refreshActions,
    action,
    poll,
    open,
    selectAnimation,
    selectEffect,
    renderTuning,
    previewWallStart,
    tuneDraft,
    stopPolling,
  } = initStudioPlayback({
    session,
    model,
    ui,
    $,
    api,
    notice,
    primary,
    fixtures,
    displayed,
    message,
    post,
    geometry,
    showEditor,
    element,
    redraw,
    mark,
    library,
    refreshFixtures,
    blank,
    loadDraft,
    canReplace,
  });
  $("roomAnimationLibrary").onchange = ({ target }) => {
    const selected = session.state?.animations.find((item) => item.id === target.value);
    if (!session.state || !canReplace()) {
      target.value = session.id;
      return;
    }
    loadDraft(selected?.animation || blank(), selected?.id);
    $("roomStudioLibraryMenu").open = false;
  };
  $("roomAnimationName").oninput = ({ target }) => {
    session.animation.name = target.value;
    mark();
  };
  $("roomAnimationLoop").onchange = ({ target }) => {
    session.animation.loop = target.checked;
    mark();
  };
  initStudioLayers({
    session,
    model,
    $,
    round,
    pick,
    showEditor,
    timeline,
    duplicateClip,
    mark,
    edit,
    modeUi,
    activateTimeline,
  });
  $("roomAnimationScrub").oninput = ({ target }) => {
    session.time = Number(target.value);
    if (session.previewStart !== null) session.previewStart = previewWallStart();
    else if (!picked.size || (picked.size === 1 && !primary()?.link)) {
      picked.clear();
      steps.followTime(session.time, session.selectedTrack === "step");
    }
    syncClipTools();
    redraw();
  };
  $("roomPreviewToggle").onclick = () => {
    if (!session.animation) return;
    if (session.previewStart === null && session.time >= session.animation.length) session.time = 0;
    session.previewStart = session.previewStart === null ? previewWallStart() : null;
    $("roomPreviewToggle").textContent =
      session.previewStart === null ? "Play preview" : "Pause preview";
    redraw();
  };
  $("roomAnimationSave").onclick = () => void action(() => save(session.id));
  $("roomAnimationCopy").onclick = () => void action(() => save(""));
  $("roomAnimationDelete").onclick = () => {
    if (!session.id || !confirm("Delete this saved animation from the library?")) return;
    void action(async () => {
      session.state = await post("/delete", { revision: session.state.revision, id: session.id });
      loadDraft(blank());
      notice.textContent = "Animation deleted.";
    });
  };
  async function save(savingId) {
    const snapshot = draftSnapshot;
    const result = await post("/save", {
      revision: session.state.revision,
      animation: model.normalize(session.animation),
      id: savingId,
    });
    session.state = result;
    session.id = result.id;
    session.originalLibraryId = "";
    savedSnapshot = snapshot;
    updateHistory();
    $("roomStudioLibraryMenu").open = false;
    library();
    if (!dirty) notice.textContent = "Animation saved.";
  }
  $("roomAnimationPlay").onclick = () =>
    void action(async () => {
      const result = await post("/play", {
        animation: model.normalize(session.animation),
        placements: geometry.getPlacements(),
        liveDraft: true,
      });
      session.studioPlaybackId = result.playbackId;
      showPlayback(result);
      notice.textContent = "";
    });
  $("roomAnimationStop").onclick = () =>
    void action(async () => {
      showPlayback(await post("/stop"));
      notice.textContent = "Room playback stopped.";
    });
  function hide() {
    stopPolling();
    cancelAnimationFrame(session.drawRequest);
    session.previewStart = null;
    $("roomPreviewToggle").textContent = "Play preview";
  }
  document.addEventListener("visibilitychange", () => {
    if (displayed()) {
      redraw();
      if (session.state) void poll().catch(() => {});
    }
  });
  return {
    open,
    hide,
    refresh: refreshFixtures,
    selectFixture: geometry.select,
    selectAnimation,
    selectEffect,
    editPlacement,
  };
}
