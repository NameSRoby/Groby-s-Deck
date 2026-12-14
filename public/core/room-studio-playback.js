export function initStudioPlayback({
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
}) {
  let playbackRevision = 0,
    polling = false,
    pollTimer = 0,
    opening = null;
  function stopPolling() {
    clearTimeout(pollTimer);
  }
  function showPlayback(playback) {
    if (!playback) return;
    if (playback !== session.state.playback || !session.liveClock) {
      if (
        session.studioPlaybackId &&
        playback.playbackId === session.studioPlaybackId &&
        playback.timeline
      ) {
        session.liveClock = { ...playback.timeline, received: performance.now() };
        session.previewStart = null;
        $("roomPreviewToggle").textContent = "Play preview";
      } else session.liveClock = null;
      $("roomAnimationScrub").disabled = !!session.liveClock;
      $("roomAnimationClockLabel").textContent = session.liveClock ? "Live playhead" : "Playhead";
      redraw();
    }
    session.state.playback = playback;
    refreshActions();
    $("roomAnimationStop").disabled = session.busy || !playback.active;
    $("roomAnimationDelete").disabled = session.busy || !session.id;
    $("roomAnimationPlayback").textContent = playback.active
      ? `${playback.starting ? "Connecting" : "Playing"} ${playback.name}${playback.fixtures.length ? ` on ${playback.fixtures.length} fixture${playback.fixtures.length === 1 ? "" : "s"}` : ""}.` +
        (playback.reason ? " " + message(playback.reason) : "")
      : playback.reason
        ? message(playback.reason)
        : "";
  }
  function refreshActions() {
    const { targets } = model.targetPlan(session.animation);
    const ready =
      model.activeSteps(session.animation).some(({ lights }) => lights.length) ||
      model.activeLayers(session.animation).some(({ enabled, opacity }) => enabled && opacity);
    const hasTargets = fixtures().some(({ id }) => targets.includes(id));
    $("roomPreviewToggle").disabled =
      !!session.liveClock || (!ready && session.previewStart === null);
    $("roomAnimationPlay").disabled = session.busy || !ready || !hasTargets;
    $("roomAnimationPlay").textContent = session.state?.playback?.active
      ? "Replace playback"
      : "Play on lights";
    $("roomAnimationSave").disabled = session.busy;
    $("roomAuthorHint").textContent = !fixtures().length
      ? "Add a light in Fixtures to see your animation in the room."
      : session.originalLibraryId && !session.id
        ? "Save this timeline as a new animation. The original, including its inactive edits, is still in Library."
        : ready
          ? ""
          : "Choose a light and color for the first step, or add an effect.";
    $("roomLayerAdd").disabled = model.activeLayers(session.animation).length >= 64;
  }
  async function action(work) {
    if (!session.state || session.busy) return;
    ++playbackRevision;
    session.busy = true;
    showPlayback(session.state.playback);
    try {
      await work();
    } catch (error) {
      notice.textContent = message(error);
    } finally {
      session.busy = false;
      showPlayback(session.state.playback);
    }
  }
  async function poll() {
    clearTimeout(pollTimer);
    if (!displayed() || polling) return;
    polling = true;
    const revision = playbackRevision;
    try {
      if (session.state && !session.busy) {
        const { playback } = await ui.request(api + "/status");
        if (revision !== playbackRevision || session.busy || !displayed()) return;
        if (JSON.stringify(playback) !== JSON.stringify(session.state.playback))
          showPlayback(playback);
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
    if (!session.state) {
      try {
        session.state = await ui.request(api);
        loadDraft(blank());
        showPlayback(session.state.playback);
      } catch {
        notice.textContent =
          "The animation service could not be loaded. Restart the server and reopen Animation Studio.";
        return;
      }
    } else {
      try {
        session.state = await ui.request(api);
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
  const publicEffects = element("select");
  publicEffects.setAttribute("aria-label", "Public effect");
  publicEffects.append(
    ...Object.entries(model.presets)
      .filter(([id]) => /^(fx|clip)-/.test(id))
      .map(([id, preset]) => new Option(preset.name, id)),
  );
  const openPublic = element("button", { type: "button", textContent: "Open public effect" });
  openPublic.onclick = () => {
    if (choosePreset(publicEffects.value) && session.selectedTrack === "layer")
      showEditor(primary().type === "keyframes" ? "curves" : "motion");
  };
  const transfer = element("div", { className: "roomClipToolbar" });
  const importFile = element("input", {
    type: "file",
    accept: ".json,application/json",
    hidden: true,
  });
  const importButton = element("button", { type: "button", textContent: "Import animation" });
  const exportButton = element("button", { type: "button", textContent: "Export animation" });
  importButton.onclick = () => importFile.click();
  importFile.onchange = async () => {
    const [file] = importFile.files;
    importFile.value = "";
    if (!file || !session.state) return;
    try {
      if (file.size > 256000) throw Error("This animation file is too large.");
      const draft = model.normalize(JSON.parse(await file.text()));
      if (!canReplace()) return;
      loadDraft(draft);
      $("roomStudioLibraryMenu").open = false;
    } catch (error) {
      notice.textContent = message(error);
    }
  };
  exportButton.onclick = () => {
    if (!session.animation) return;
    try {
      const draft = model.normalize(session.animation);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(draft, null, 2) + "\n"], { type: "application/json" }),
      );
      const file = draft.name.replace(/[^\p{L}\p{N} -]/gu, "").trim() || "animation";
      element("a", { href: url, download: file + ".json" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      notice.textContent = message(error);
    }
  };
  transfer.append(publicEffects, openPublic, importButton, exportButton, importFile);
  $("roomAnimationPresets").after(transfer);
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
    if (!session.state || !canReplace()) return false;
    loadPreset(key);
    return true;
  }
  $("roomNewSequence").onclick = () => choosePreset("blank");
  async function selectAnimation(selection, playback) {
    await open();
    if (!session.state || !canReplace()) return;
    if (selection.startsWith("preset:")) {
      const key = selection.slice(7);
      if (!presets.some(([preset]) => preset === key)) return;
      loadPreset(key);
    } else {
      const selected = session.state.animations.find((entry) => entry.id === selection);
      if (!selected) return;
      loadDraft(selected.animation, selected.id);
    }
    if (playback) {
      const current = model.tuning(session.animation.playback);
      if (current.brightness === playback.brightness && current.speed === playback.speed) return;
      session.animation.playback = model.tuning(playback);
      $("roomAnimationBrightness").value = session.animation.playback.brightness;
      $("roomAnimationSpeed").value = session.animation.playback.speed;
      renderTuning();
      mark();
    }
  }
  async function selectEffect(effectId, options, targets) {
    await open();
    if (!session.state || !canReplace()) return;
    const pattern = model.patterns.byId[effectId];
    if (!pattern) return;
    const draft = model.preset("fx-" + effectId, targets ?? fixtures().map(({ id }) => id));
    const clip = draft.layers[0];
    if (options.seconds) {
      draft.length = options.seconds;
      clip.end = options.seconds;
      draft.loop = draft.blendLoop = false;
    }
    if (options.palette) clip.colors = [...options.palette];
    if (options.brightness != null) clip.brightness = options.brightness;
    if (options.speed != null)
      clip.speed = model.patterns.speedPercent(options.speed, pattern.strip);
    if (options.direction) clip.direction = options.direction;
    loadDraft(draft);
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
  function renderTuning() {
    const tuning = model.tuning(session.animation.playback);
    $("roomAnimationBrightnessValue").value = tuning.brightness + "%";
    $("roomAnimationSpeedValue").value = tuning.speed + "%";
  }
  const previewWallStart = () =>
    performance.now() - (session.time * 100000) / (session.animation.playback?.speed ?? 100);
  const tuning = globalThis.GrobyLiveInput(
    async ({ playbackId, options, animation }) => {
      if (session.state.playback?.playbackId !== playbackId) return;
      ++playbackRevision;
      const { playback } = await post("/tuning", { playbackId, options, animation });
      if (session.state.playback?.playbackId === playbackId) {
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
    const playbackId = session.studioPlaybackId;
    if (!playbackId || session.state?.playback?.playbackId !== playbackId) return;
    let draft;
    try {
      if (includeContent) draft = model.normalize(session.animation);
    } catch {
      return;
    }
    tuning.push({
      playbackId,
      options: model.tuning(session.animation.playback),
      animation: draft,
    });
  }
  for (const [id, setting] of [
    ["roomAnimationBrightness", "brightness"],
    ["roomAnimationSpeed", "speed"],
  ]) {
    $(id).oninput = ({ target }) => {
      session.animation.playback = {
        ...model.tuning(session.animation.playback),
        [setting]: target.valueAsNumber,
      };
      if (session.previewStart !== null) session.previewStart = previewWallStart();
      renderTuning();
      redraw();
      tuneDraft(false);
    };
    $(id).onchange = () => mark(false);
  }
  return {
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
  };
}
