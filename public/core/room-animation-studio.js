import "./room-animation-sequence.js";
import "./wiz-segment-runs.js";
import "./light-effect-patterns.js";
import "./room-animation-model.js";
import { fixtureChecks, renderInspector } from "./room-animation-inspector.js";
import { geometryEditor } from "./room-geometry-editor.js";
import { sequenceEditor } from "./room-sequence-editor.js";
import { initRoomStudioDivider } from "./room-studio-divider.js";
import { initLayerTimeline } from "./room-editor-timeline.js";

const model = globalThis.GrobyRoomAnimation;

export function initRoomAnimationStudio(ui) {
  const $ = (id) => document.getElementById(id);
  const studio = $("roomAnimationStudio");
  if (!studio) return {};
  const api = "/api/room-animations";
  const stage = $("roomEditorStage");
  const notice = $("roomAnimationStatus");
  let studioPlaybackId;
  initRoomStudioDivider(studio, $("roomStudioDivider"));
  const history = [];
  const future = [];
  let draftSnapshot = "";
  let savedSnapshot = "";
  let state,
    animation,
    render,
    id = "",
    layerIndex = 0,
    dirty = false,
    busy = false;
  let editingPlacement = false;
  let playbackRevision = 0;
  let polling = false;
  let selectedTrack = "step";
  let originalLibraryId = "";
  let time = 0,
    previewStart = null,
    drawRequest = 0,
    pollTimer = 0,
    opening = null;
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
    canMove: () => editingPlacement,
  });
  const steps = sequenceEditor({
    model,
    geometry,
    animation: () => animation,
    fixtures,
    changed: mark,
    seek,
    activate: () => activateTimeline("step"),
    selectStep() {
      selectedTrack = model.activeSteps(animation).length ? "step" : "layer";
      editingPlacement = false;
      modeUi();
    },
  });
  const timeline = initLayerTimeline($("roomAnimationTracks"), {
    seek(next) {
      seek(next);
      steps.followTime(next, selectedTrack === "step");
    },
    stepTrack: $("roomStepTrack"),
    select(index, focus, keyframe) {
      layerIndex = index;
      selectedTrack = "layer";
      editingPlacement = false;
      const { start, end } = animation.layers[index];
      if (previewStart === null && (time < start || time > end)) seek(start);
      modeUi();
      if (focus) timeline.focus(index);
      if (keyframe !== undefined)
        $("roomLayerFields")
          .querySelector(`[data-keyframe="${keyframe}"] input[type=color]`)
          ?.focus({ preventScroll: true });
    },
    commit(index, start, end) {
      const item = animation.layers[index];
      item.start = start;
      item.end = end;
      model.fitLayerFades(item);
      layerIndex = index;
      selectedTrack = "layer";
      mark();
      modeUi();
    },
    mute(index) {
      const item = animation.layers[index];
      item.enabled = !item.enabled;
      layerIndex = index;
      selectedTrack = "layer";
      mark();
      modeUi();
      timeline.focus(index);
    },
    moveKeyframe(index, frame, position, brightness) {
      layerIndex = index;
      selectedTrack = "layer";
      const item = animation.layers[index];
      item.frames[frame].time = position;
      item.frames[frame].brightness = brightness;
      seek(item.start + position * (item.end - item.start));
      mark();
      modeUi();
      timeline.focus(index, frame);
    },
    sampleKeyframe: model.keyframe,
  });
  function seek(next) {
    previewStart = null;
    $("roomPreviewToggle").textContent = "Play preview";
    time = next;
    redraw();
  }

  function draw() {
    if (!displayed()) return;
    if (!animation) {
      geometry.draw({ lightTargets: [], sample: () => null });
      return;
    }
    if (previewStart !== null) {
      time = ((performance.now() - previewStart) * model.tuning(animation.playback).speed) / 100000;
      if (animation.loop) time %= animation.length;
      else if (time >= animation.length) {
        time = animation.length;
        previewStart = null;
        $("roomPreviewToggle").textContent = "Play preview";
      }
    }
    $("roomAnimationScrub").value = time;
    $("roomAnimationTime").value = time.toFixed(1) + " s";
    timeline.setTime(time);
    steps.followTime(time);
    render ||= model.prepare(animation);
    geometry.draw({
      lightTargets: animation.targets,
      useStripGroups: !model.activeSteps(animation).length,
      sample(point) {
        const frame = render(time, point);
        return {
          ...frame,
          brightness: frame.brightness * ((animation.playback?.brightness ?? 100) / 100),
        };
      },
    });
    if (previewStart !== null) drawRequest = requestAnimationFrame(draw);
  }
  function redraw() {
    cancelAnimationFrame(drawRequest);
    drawRequest = requestAnimationFrame(draw);
  }
  function trackList() {
    timeline.render(
      { ...animation, layers: model.activeLayers(animation) },
      selectedTrack === "layer" ? layerIndex : -1,
      time,
    );
    steps.refreshSteps();
  }
  function mark(updatePlaying = true) {
    render = null;
    const stepDuration = model.sequence.duration(model.activeSteps(animation));
    animation.length =
      stepDuration && !model.activeLayers(animation).length
        ? stepDuration
        : Math.max(animation.length, stepDuration);
    time = Math.min(time, animation.length);
    $("roomAnimationScrub").max = animation.length;
    $("roomAnimationLength").value = animation.length;
    trackList();
    const snapshot = JSON.stringify(animation);
    if (snapshot !== draftSnapshot) {
      history.push(draftSnapshot);
      if (history.length > 40) history.shift();
      future.length = 0;
      draftSnapshot = snapshot;
      if (updatePlaying) tuneDraft();
    }
    updateHistory();
    $("roomAnimationTargetCount").textContent = `(${animation.targets.length} selected)`;
    refreshActions();
    redraw();
  }
  function previewEdit() {
    render = null;
    tuneDraft();
    redraw();
  }
  function edit() {
    if (selectedTrack !== "layer" || !model.activeLayers(animation).length) return;
    trackList();
    renderInspector($("roomLayerFields"), {
      animation,
      layer: animation.layers[layerIndex],
      model,
      fixtures: fixtures(),
      change: mark,
      rebuild: edit,
      getTime: () => time,
      previewEdit,
      seek,
    });
    $("roomLayerUp").disabled = layerIndex >= animation.layers.length - 1;
    $("roomLayerDown").disabled = layerIndex === 0;
    $("roomLayerRemove").disabled =
      animation.layers.length === 1 && !model.activeSteps(animation).length;
    $("roomLayerCopy").disabled = $("roomLayerAdd").disabled = animation.layers.length >= 12;
  }
  function library() {
    const select = $("roomAnimationLibrary");
    select.replaceChildren(
      new Option("New draft", ""),
      ...state.animations.map((item) => new Option(item.animation.name, item.id)),
    );
    select.value = id;
    $("roomAnimationDelete").disabled = !id || busy;
  }
  function refreshFixtures() {
    geometry.refresh();
    if (!animation) return;
    $("roomAnimationTargetCount").textContent = `(${animation.targets.length} selected)`;
    fixtureChecks($("roomAnimationTargets"), fixtures(), animation.targets, (ids) => {
      animation.targets = ids;
      mark();
      edit();
    });
    edit();
    refreshActions();
    redraw();
  }
  function modeUi(reset = false) {
    const simple = selectedTrack === "step";
    studio.dataset.editor = simple ? "steps" : "layers";
    studio.classList.toggle("editingPlacement", editingPlacement);
    $("roomStageHelp").textContent = editingPlacement
      ? "Drag a light to move it. Use its height handle or drag a strip end to resize it."
      : "";
    $("roomPlacementPanel").hidden = !editingPlacement;
    $("roomEditPlacement").setAttribute("aria-pressed", String(editingPlacement));
    $("roomSequencePanel").hidden = !simple || editingPlacement;
    $("roomLayersPanel").hidden = simple || editingPlacement;
    $("roomAnimationLength").closest("label").hidden = !model.activeLayers(animation).length;
    $("roomAnimationLength").value = animation.length;
    $("roomAnimationScrub").max = animation.length;
    trackList();
    if (simple) steps.refresh(reset);
    else edit();
    refreshActions();
    redraw();
  }
  function activateTimeline(track) {
    if (
      animation.mode === "timeline" ||
      (track === "step" && animation.mode === "steps") ||
      (track === "layer" && animation.mode !== "steps")
    )
      return;
    const stepsTrack = model.activeSteps(animation);
    const effectTrack = model.activeLayers(animation);
    const inactive = animation.mode === "steps" ? animation.layers : animation.steps;
    originalLibraryId ||= inactive?.length ? id : "";
    id = originalLibraryId ? "" : id;
    animation.name = originalLibraryId
      ? animation.name.slice(0, 61).trimEnd() + " (timeline)"
      : animation.name;
    $("roomAnimationName").value = animation.name;
    Object.assign(animation, { mode: "timeline", steps: stepsTrack, layers: effectTrack });
    library();
  }
  $("roomEditPlacement").onclick = () => {
    editingPlacement = !editingPlacement;
    if (animation) modeUi();
  };
  function editPlacement(fixtureId) {
    if (fixtureId) geometry.select(fixtureId);
    editingPlacement = true;
    if (animation) modeUi();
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
    if (!keepHistory) {
      studioPlaybackId = null;
      originalLibraryId = "";
    }
    animation = structuredClone(value);
    animation.mode ||= "layers";
    selectedTrack = model.activeSteps(animation).length ? "step" : "layer";
    render = null;
    id = savedId;
    editingPlacement = false;
    draftSnapshot = JSON.stringify(animation);
    if (!keepHistory) {
      history.length = future.length = 0;
      savedSnapshot = draftSnapshot;
    }
    layerIndex = time = 0;
    previewStart = null;
    $("roomPreviewToggle").textContent = "Play preview";
    updateHistory();
    $("roomAnimationName").value = animation.name;
    $("roomAnimationLength").value = animation.length;
    $("roomAnimationLoop").checked = animation.loop;
    for (const [id, setting] of [
      ["roomAnimationBrightness", "brightness"],
      ["roomAnimationSpeed", "speed"],
    ])
      $(id).value = model.tuning(animation.playback)[setting];
    renderTuning();
    $("roomAnimationScrub").max = animation.length;
    library();
    refreshFixtures();
    modeUi(true);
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
    const restoredId = originalLibraryId
      ? restored.mode === "timeline"
        ? ""
        : originalLibraryId
      : id;
    loadDraft(restored, restoredId, true);
    tuneDraft();
  }
  $("roomAnimationUndo").onclick = () => restoreEdit(history, future);
  $("roomAnimationRedo").onclick = () => restoreEdit(future, history);
  function showPlayback(playback) {
    if (!playback) return;
    state.playback = playback;
    refreshActions();
    $("roomAnimationStop").disabled = busy || !playback.active;
    $("roomAnimationDelete").disabled = busy || !id;
    $("roomAnimationPlayback").textContent = playback.active
      ? `${playback.starting ? "Connecting" : "Playing"} ${playback.name}${playback.fixtures.length ? ` on ${playback.fixtures.length} fixture${playback.fixtures.length === 1 ? "" : "s"}` : ""}.` +
        (playback.reason ? " " + message(playback.reason) : "")
      : playback.reason
        ? message(playback.reason)
        : "";
  }
  function refreshActions() {
    const { targets } = model.targetPlan(animation);
    const ready =
      model.activeSteps(animation).some(({ lights }) => lights.length) ||
      model.activeLayers(animation).some(({ enabled, opacity }) => enabled && opacity);
    const hasTargets = fixtures().some(({ id }) => targets.includes(id));
    $("roomPreviewToggle").disabled = !ready && previewStart === null;
    $("roomAnimationPlay").disabled = busy || !ready || !hasTargets;
    $("roomAnimationPlay").textContent = state?.playback?.active
      ? "Replace playback"
      : "Play on lights";
    $("roomAnimationSave").disabled = busy;
    $("roomAuthorHint").textContent = !fixtures().length
      ? "Add a light in Fixtures to see your animation in the room."
      : originalLibraryId && !id
        ? "Save this timeline as a new animation. The original, including its inactive edits, is still in Library."
        : ready
          ? ""
          : "Choose a light and color for the first step, or add an effect.";
    $("roomLayerAdd").disabled = model.activeLayers(animation).length >= 12;
  }
  async function action(work) {
    if (!state || busy) return;
    ++playbackRevision;
    busy = true;
    showPlayback(state.playback);
    try {
      await work();
    } catch (error) {
      notice.textContent = message(error);
    } finally {
      busy = false;
      showPlayback(state.playback);
    }
  }
  async function poll() {
    clearTimeout(pollTimer);
    if (!displayed() || polling) return;
    polling = true;
    const revision = playbackRevision;
    try {
      if (state && !busy) {
        const { playback } = await ui.request(api + "/status");
        if (revision !== playbackRevision || busy || !displayed()) return;
        if (JSON.stringify(playback) !== JSON.stringify(state.playback)) showPlayback(playback);
      }
    } finally {
      polling = false;
      if (displayed()) pollTimer = setTimeout(() => void poll().catch(() => {}), 1250);
    }
  }
  function open() {
    opening ||= load().finally(() => {
      opening = null;
    });
    return opening;
  }
  async function load() {
    ++playbackRevision;
    if (!state) {
      try {
        state = await ui.request(api);
        loadDraft(blank());
        showPlayback(state.playback);
      } catch {
        notice.textContent =
          "The animation service could not be loaded. Restart the server and reopen Animation Studio.";
        return;
      }
    } else {
      try {
        state = await ui.request(api);
        library();
      } catch {
        // Keep the draft and the last known library available during a connection interruption.
      }
      refreshFixtures();
    }
    await geometry.open();
    void poll().catch(() => {});
  }
  const presets = [
    ["two-color", "Two-color fade", "#7d80ff"],
    ["sky", "Starry Sky", "#88a6ff"],
    ["holiday", "Holiday Lights", "#ee4057"],
    ["celebration", "Celebration", "#f7ab4c"],
    ["winter", "Winter Glow", "#9deaff"],
    ["fireworks", "Fireworks", "#ff5188"],
    ["blank", "Blank", "#a176de"],
  ];
  function loadPreset(key) {
    loadDraft(
      key === "blank"
        ? blank()
        : model.preset(
            key,
            fixtures().map(({ id }) => id),
          ),
    );
    $("roomStudioLibraryMenu").open = false;
  }
  function choosePreset(key) {
    if (state && canReplace()) loadPreset(key);
  }
  $("roomNewSequence").onclick = () => choosePreset("blank");
  async function selectAnimation(selection, playback) {
    await open();
    if (!state || !canReplace()) return;
    if (selection.startsWith("preset:")) {
      const key = selection.slice(7);
      if (!presets.some(([preset]) => preset === key)) return;
      loadPreset(key);
    } else {
      const selected = state.animations.find((entry) => entry.id === selection);
      if (!selected) return;
      loadDraft(selected.animation, selected.id);
    }
    if (playback) {
      const current = model.tuning(animation.playback);
      if (current.brightness === playback.brightness && current.speed === playback.speed) return;
      animation.playback = model.tuning(playback);
      $("roomAnimationBrightness").value = animation.playback.brightness;
      $("roomAnimationSpeed").value = animation.playback.speed;
      renderTuning();
      mark();
    }
  }
  async function selectEffect(effectId, options, targets) {
    await open();
    if (!state || !canReplace()) return;
    const pattern = model.patterns.byId[effectId];
    if (!pattern) return;
    const length = options.seconds || 12;
    loadDraft({
      name: pattern.name,
      mode: "layers",
      length,
      loop: !options.seconds,
      blendLoop: !options.seconds,
      targets: targets ?? fixtures().map(({ id }) => id),
      layers: [model.effectLayer(effectId, length, options)],
    });
  }
  for (const [key, name, color] of presets) {
    const button = Object.assign(document.createElement("button"), {
      type: "button",
      textContent: name,
    });
    button.style.setProperty("--preset-accent", color);
    button.onclick = () => choosePreset(key);
    $("roomAnimationPresets").append(button);
  }
  $("roomAnimationLibrary").onchange = ({ target }) => {
    const selected = state?.animations.find((item) => item.id === target.value);
    if (!state || !canReplace()) {
      target.value = id;
      return;
    }
    loadDraft(selected?.animation || blank(), selected?.id);
    $("roomStudioLibraryMenu").open = false;
  };
  $("roomAnimationName").oninput = ({ target }) => {
    animation.name = target.value;
    mark();
  };
  $("roomAnimationLoop").onchange = ({ target }) => {
    animation.loop = target.checked;
    mark();
  };
  function renderTuning() {
    const tuning = model.tuning(animation.playback);
    $("roomAnimationBrightnessValue").value = tuning.brightness + "%";
    $("roomAnimationSpeedValue").value = tuning.speed + "%";
  }
  const previewWallStart = () =>
    performance.now() - (time * 100000) / (animation.playback?.speed ?? 100);
  const tuning = globalThis.GrobyLiveInput(
    async ({ playbackId, options, animation }) => {
      if (state.playback?.playbackId !== playbackId) return;
      ++playbackRevision;
      const { playback } = await post("/tuning", { playbackId, options, animation });
      if (state.playback?.playbackId === playbackId) {
        ++playbackRevision;
        showPlayback(playback);
      }
    },
    {
      merge: (previous, next) =>
        previous.playbackId === next.playbackId
          ? { ...next, animation: next.animation ?? previous.animation }
          : next,
      onError(error) {
        if (error.message !== "room_animation_playback_changed")
          notice.textContent = message(error);
      },
    },
  );
  function tuneDraft(includeContent = true) {
    const playbackId = studioPlaybackId;
    if (!playbackId || state?.playback?.playbackId !== playbackId) return;
    let draft;
    try {
      if (includeContent) draft = model.normalize(animation);
    } catch {
      return;
    }
    tuning.push({ playbackId, options: model.tuning(animation.playback), animation: draft });
  }
  for (const [id, setting] of [
    ["roomAnimationBrightness", "brightness"],
    ["roomAnimationSpeed", "speed"],
  ]) {
    $(id).oninput = ({ target }) => {
      animation.playback = { ...model.tuning(animation.playback), [setting]: target.valueAsNumber };
      if (previewStart !== null) previewStart = previewWallStart();
      renderTuning();
      redraw();
      tuneDraft(false);
    };
    $(id).onchange = () => mark(false);
  }
  $("roomAnimationLength").onchange = ({ target }) => {
    const previous = animation.length;
    const length = Number(target.value);
    const combined = model.activeSteps(animation).length > 0;
    const minimum = combined
      ? Math.max(
          model.sequence.duration(model.activeSteps(animation)),
          ...animation.layers.map(({ end }) => end),
        )
      : 1;
    if (!target.validity.valid || length < minimum) {
      target.value = previous;
      return;
    }
    animation.length = length;
    for (const key of combined ? [] : animation.layers) {
      key.start = Math.round((key.start / previous) * length * 10) / 10;
      key.end = Math.min(
        length,
        Math.max(key.start + 0.1, Math.round((key.end / previous) * length * 10) / 10),
      );
      key.start = Math.min(key.start, Math.round((key.end - 0.1) * 10) / 10);
      model.fitLayerFades(key);
    }
    time = Math.min(time, length);
    $("roomAnimationScrub").max = length;
    mark();
    edit();
  };
  function addLayer(item) {
    activateTimeline("layer");
    if (animation.layers.length >= 12) return;
    animation.layers.push(item);
    layerIndex = animation.layers.length - 1;
    selectedTrack = "layer";
    editingPlacement = false;
    mark();
    modeUi();
    timeline.focus(layerIndex);
  }
  const effectPicker = $("roomLayerPick");
  for (const [label, entries] of [
    ["Build a layer", Object.entries(model.types).filter(([id]) => !model.effect(id))],
    [
      "Room effects",
      model.patterns.catalog
        .filter(({ strip }) => !strip)
        .map(({ id, name }) => ["fx-" + id, name]),
    ],
    [
      "Strip patterns",
      model.patterns.catalog.filter(({ strip }) => strip).map(({ id, name }) => ["fx-" + id, name]),
    ],
  ]) {
    const group = Object.assign(document.createElement("optgroup"), { label });
    group.append(...entries.map(([value, name]) => new Option(name, value)));
    effectPicker.add(group);
  }
  $("roomLayerAdd").onclick = () => {
    const effect = model.effect(effectPicker.value);
    const item = effect
      ? model.effectLayer(effect.id, animation.length)
      : model.layer(effectPicker.value, animation.length);
    if (time < animation.length - 0.1) item.start = Math.floor(time * 10) / 10;
    addLayer(item);
  };
  $("roomLayerCopy").onclick = () => addLayer(structuredClone(animation.layers[layerIndex]));
  $("roomLayerRemove").onclick = () => {
    animation.layers.splice(layerIndex, 1);
    layerIndex = Math.min(layerIndex, animation.layers.length - 1);
    selectedTrack = animation.layers.length ? "layer" : "step";
    mark();
    modeUi();
  };
  function move(change) {
    const next = layerIndex + change;
    [animation.layers[next], animation.layers[layerIndex]] = [
      animation.layers[layerIndex],
      animation.layers[next],
    ];
    layerIndex = next;
    mark();
    edit();
  }
  $("roomLayerUp").onclick = () => move(1);
  $("roomLayerDown").onclick = () => move(-1);
  $("roomAnimationScrub").oninput = ({ target }) => {
    time = Number(target.value);
    if (previewStart !== null) previewStart = previewWallStart();
    else steps.followTime(time, selectedTrack === "step");
    redraw();
  };
  $("roomPreviewToggle").onclick = () => {
    if (!animation) return;
    if (previewStart === null && time >= animation.length) time = 0;
    previewStart = previewStart === null ? previewWallStart() : null;
    $("roomPreviewToggle").textContent = previewStart === null ? "Play preview" : "Pause preview";
    redraw();
  };
  $("roomAnimationSave").onclick = () => void action(() => save(id));
  $("roomAnimationCopy").onclick = () => void action(() => save(""));
  $("roomAnimationDelete").onclick = () => {
    if (!id || !confirm("Delete this saved animation from the library?")) return;
    void action(async () => {
      state = await post("/delete", { revision: state.revision, id });
      loadDraft(blank());
      notice.textContent = "Animation deleted.";
    });
  };
  async function save(savingId) {
    const snapshot = draftSnapshot;
    const result = await post("/save", {
      revision: state.revision,
      animation: model.normalize(animation),
      id: savingId,
    });
    state = result;
    id = result.id;
    originalLibraryId = "";
    savedSnapshot = snapshot;
    updateHistory();
    $("roomStudioLibraryMenu").open = false;
    library();
    if (!dirty) notice.textContent = "Animation saved.";
  }
  $("roomAnimationPlay").onclick = () =>
    void action(async () => {
      const result = await post("/play", {
        animation: model.normalize(animation),
        placements: geometry.getPlacements(),
        liveDraft: true,
      });
      studioPlaybackId = result.playbackId;
      showPlayback(result);
      notice.textContent = "";
    });
  $("roomAnimationStop").onclick = () =>
    void action(async () => {
      showPlayback(await post("/stop"));
      notice.textContent = "Room playback stopped.";
    });
  function hide() {
    clearTimeout(pollTimer);
    cancelAnimationFrame(drawRequest);
    previewStart = null;
    $("roomPreviewToggle").textContent = "Play preview";
  }
  document.addEventListener("visibilitychange", () => {
    if (displayed()) {
      redraw();
      if (state) void poll().catch(() => {});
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
