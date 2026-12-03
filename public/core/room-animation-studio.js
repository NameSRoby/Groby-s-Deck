import "./room-animation-sequence.js";
import "./wiz-segment-runs.js";
import "./room-animation-model.js";
import { fixtureChecks, renderInspector } from "./room-animation-inspector.js";
import { geometryEditor } from "./room-geometry-editor.js";
import { sequenceEditor } from "./room-sequence-editor.js";
import { initRoomStudioDivider } from "./room-studio-divider.js";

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
    seek(next) {
      previewStart = null;
      $("roomPreviewToggle").textContent = "Play preview";
      time = next;
      redraw();
    },
  });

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
    render ||= model.prepare(animation);
    geometry.draw({
      lightTargets: animation.targets,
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
    const buttons = animation.layers.map((item, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "roomTrack";
      button.setAttribute("aria-pressed", String(index === layerIndex));
      button.title = `${item.name}, ${item.start}s to ${item.end}s`;
      const name = document.createElement("span");
      name.textContent = item.name;
      const line = document.createElement("span");
      line.className = "roomTrackLine";
      const bar = document.createElement("i");
      bar.style.left = `${(100 * item.start) / animation.length}%`;
      bar.style.width = `${(100 * (item.end - item.start)) / animation.length}%`;
      bar.style.background = item.colors[0];
      bar.style.opacity = item.enabled ? String(Math.max(0.25, item.opacity / 100)) : "0.2";
      bar.title = "Drag to move this layer in time";
      bar.onpointerdown = (event) => {
        event.preventDefault();
        event.stopPropagation();
        const origin = event.clientX;
        const duration = item.end - item.start;
        const initial = item.start;
        const width = line.getBoundingClientRect().width;
        if (!width) return;
        const move = (event) => {
          const next = initial + ((event.clientX - origin) * animation.length) / width;
          item.start = Math.max(
            0,
            Math.min(animation.length - duration, Math.round(next * 10) / 10),
          );
          item.end = item.start + duration;
          bar.style.left = `${(100 * item.start) / animation.length}%`;
          redraw();
        };
        bar.setPointerCapture(event.pointerId);
        bar.onpointermove = move;
        bar.onlostpointercapture = () => {
          bar.onpointermove = null;
          layerIndex = index;
          if (item.start !== initial) mark();
          edit();
        };
      };
      line.append(bar);
      button.append(name, line);
      button.onclick = () => {
        layerIndex = index;
        edit();
      };
      return button;
    });
    $("roomAnimationTracks").replaceChildren(...buttons);
    const select = $("roomAnimationLayer");
    select.replaceChildren(...animation.layers.map((item, index) => new Option(item.name, index)));
    select.value = String(layerIndex);
  }
  function mark(updatePlaying = true) {
    render = null;
    if (animation.mode === "steps") {
      animation.length = model.sequence.duration(animation.steps);
      time = Math.min(time, animation.length);
      $("roomAnimationScrub").max = animation.length;
    } else trackList();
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
    redraw();
  }
  function edit() {
    if (animation.mode === "steps") return;
    trackList();
    renderInspector($("roomLayerFields"), {
      animation,
      layer: animation.layers[layerIndex],
      model,
      fixtures: fixtures(),
      change: mark,
      rebuild: edit,
    });
    $("roomLayerUp").disabled = layerIndex === 0;
    $("roomLayerDown").disabled = layerIndex >= animation.layers.length - 1;
    $("roomLayerRemove").disabled = animation.layers.length === 1;
    $("roomLayerAdd").disabled = animation.layers.length >= 12;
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
    redraw();
  }
  function modeUi(reset = false) {
    const simple = animation.mode === "steps";
    studio.dataset.editor = simple ? "steps" : "layers";
    studio.classList.toggle("editingPlacement", editingPlacement);
    $("roomStageHelp").textContent = editingPlacement
      ? "Drag a light to move it. Use its height handle or drag a strip end to resize it."
      : simple
        ? "Select a light or strip section to paint this step."
        : "";
    $("roomModeSteps").setAttribute("aria-pressed", String(simple));
    $("roomModeLayers").setAttribute("aria-pressed", String(!simple));
    $("roomPlacementPanel").hidden = !editingPlacement;
    $("roomEditPlacement").setAttribute("aria-pressed", String(editingPlacement));
    $("roomSequencePanel").hidden = !simple || editingPlacement;
    $("roomStepTimeline").hidden = !simple;
    $("roomLayersPanel").hidden = simple || editingPlacement;
    $("roomStudioLayerTargets").hidden = simple;
    $("roomAnimationTracks").hidden = simple;
    $("roomAnimationLength").closest("label").hidden = simple;
    $("roomAnimationLength").value = animation.length;
    $("roomAnimationScrub").max = animation.length;
    if (simple) steps.refresh(reset);
    else edit();
    redraw();
  }
  function switchMode(mode) {
    if (!animation) return;
    editingPlacement = false;
    if (animation.mode === mode) {
      modeUi();
      return;
    }
    if (mode === "steps") {
      animation.layerLength = animation.length;
      if (!animation.steps?.length) animation.steps = [model.sequence.defaults()];
    } else animation.length = animation.layerLength || 12;
    animation.mode = mode;
    time = 0;
    mark();
    modeUi();
  }
  $("roomModeSteps").onclick = () => switchMode("steps");
  $("roomModeLayers").onclick = () => switchMode("layers");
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
      mode: "steps",
      layerLength: value.length,
      length: 2,
      steps: [model.sequence.defaults()],
    };
  }
  function loadDraft(value, savedId = "", keepHistory = false) {
    if (!keepHistory) studioPlaybackId = null;
    animation = structuredClone(value);
    animation.mode ||= "layers";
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
    loadDraft(JSON.parse(snapshot), id, true);
    tuneDraft();
  }
  $("roomAnimationUndo").onclick = () => restoreEdit(history, future);
  $("roomAnimationRedo").onclick = () => restoreEdit(future, history);
  function showPlayback(playback) {
    if (!playback) return;
    state.playback = playback;
    $("roomAnimationPlay").disabled = busy || playback.active;
    $("roomAnimationStop").disabled = busy || !playback.active;
    $("roomAnimationDelete").disabled = busy || !id;
    $("roomAnimationPlayback").textContent = playback.active
      ? `${playback.starting ? "Connecting" : "Playing"} ${playback.name}${playback.fixtures.length ? ` on ${playback.fixtures.length} fixture${playback.fixtures.length === 1 ? "" : "s"}` : ""}.` +
        (playback.reason ? " " + message(playback.reason) : "")
      : playback.reason
        ? message(playback.reason)
        : "";
  }
  async function action(work) {
    if (!state || busy) return;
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
    if (!displayed()) return;
    try {
      if (state && !busy) {
        showPlayback((await ui.request(api + "/status")).playback);
        redraw();
      }
    } finally {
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
    const value =
      key === "blank"
        ? blank()
        : model.preset(
            key,
            fixtures().map(({ id }) => id),
          );
    loadDraft(value);
    $("roomStudioLibraryMenu").open = false;
  }
  async function selectAnimation(selection) {
    await open();
    if (!state || !canReplace()) return;
    if (selection.startsWith("preset:")) {
      const key = selection.slice(7);
      if (presets.some(([preset]) => preset === key)) loadPreset(key);
    } else {
      const selected = state.animations.find((entry) => entry.id === selection);
      if (selected) loadDraft(selected.animation, selected.id);
    }
  }
  for (const [key, name, color] of presets) {
    const button = Object.assign(document.createElement("button"), {
      type: "button",
      textContent: name,
    });
    button.style.setProperty("--preset-accent", color);
    button.onclick = () => {
      if (state && canReplace()) loadPreset(key);
    };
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
    $("roomAnimationSpeedValue").value = tuning.speed / 100 + "×";
  }
  const previewWallStart = () =>
    performance.now() - (time * 100000) / (animation.playback?.speed ?? 100);
  const tuning = globalThis.GrobyLiveInput(
    async ({ playbackId, options, animation }) => {
      if (state.playback?.playbackId !== playbackId) return;
      const { playback } = await post("/tuning", { playbackId, options, animation });
      if (state.playback?.playbackId === playbackId) showPlayback(playback);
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
    if (!target.validity.valid || length < 1) {
      target.value = previous;
      return;
    }
    animation.length = length;
    for (const key of animation.layers) {
      key.start = Math.round((key.start / previous) * length * 10) / 10;
      key.end = Math.min(
        length,
        Math.max(key.start + 0.1, Math.round((key.end / previous) * length * 10) / 10),
      );
      key.start = Math.min(key.start, Math.round((key.end - 0.1) * 10) / 10);
    }
    time = Math.min(time, length);
    $("roomAnimationScrub").max = length;
    mark();
    edit();
  };
  $("roomAnimationLayer").onchange = ({ target }) => {
    layerIndex = Number(target.value);
    edit();
  };
  $("roomLayerAdd").onclick = () => {
    animation.layers.push(model.layer("wave", animation.length));
    layerIndex = animation.layers.length - 1;
    mark();
    edit();
  };
  $("roomLayerRemove").onclick = () => {
    animation.layers.splice(layerIndex, 1);
    layerIndex = Math.min(layerIndex, animation.layers.length - 1);
    mark();
    edit();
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
  $("roomLayerUp").onclick = () => move(-1);
  $("roomLayerDown").onclick = () => move(1);
  $("roomAnimationScrub").oninput = ({ target }) => {
    time = Number(target.value);
    if (previewStart !== null) previewStart = previewWallStart();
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
    editPlacement,
  };
}
