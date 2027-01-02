/** Core-owned operator controls. Feature-contributed code never runs here.
 * Poll only the visible view, one request at a time; render authoritative mapped
 * frames instead of inventing a separate browser animation/audio model.
 */
(() => {
  const workspace = document.querySelector("[data-music-controls]");
  if (!workspace) return;
  const $ = (id) => document.getElementById("music-" + id);
  const workspaceUI = globalThis.RaveLinkMusicWorkspace.create(workspace, $);
  let view,
    busy = false,
    editGeneration = 0,
    timer,
    closed = false,
    polling = false,
    visible = false,
    initialized = false;
  let behaviorCatalog = null;
  let sourceChoices = [],
    sourceDraft = false,
    sourceConflict = false;
  const sourceSlots = ["source", "sourceFallback1", "sourceFallback2"];
  function syncSourceDraft() {
    if (!view) return;
    const saved = view.bindings.sources || [view.bindings.source, null, null];
    sourceDraft = sourceSlots.some((id, i) => $(id).value !== (saved[i]?.id || ""));
    if (!sourceDraft) sourceConflict = false;
    $("discardSources").hidden = !sourceDraft;
    if (sourceDraft)
      $("sourceStatus").textContent = sourceConflict
        ? "Sources changed in another window. Save to replace them or discard edits to reload."
        : "Unsaved sources · Save for the next start. Running sessions keep their player.";
    else workspaceUI.sourceStatus(view);
  }
  $("discardSources").onclick = () => {
    renderSourceChoices(undefined, true);
    syncSourceDraft();
    $("source").focus();
  };
  function renderSourceChoices(preferred, reset = false) {
    workspaceUI.sources(
      sourceChoices,
      view?.bindings.sources || [view?.bindings.source, null, null],
      preferred,
      reset,
    );
  }
  const editorFields = [
    "outputHz",
    "outputRateMode",
    "interpretation",
    "arrangement",
    "feel",
    "colorMode",
    "minimumBrightness",
    "maximumBrightness",
    "colorSeconds",
    "floorDb",
    "ceilingDb",
  ];
  const numeric = new Set([
    "outputHz",
    "minimumBrightness",
    "maximumBrightness",
    "colorSeconds",
    "floorDb",
    "ceilingDb",
  ]);
  const { labels, presetHelp, responseRanges: ranges } = workspaceUI;
  const histories = new Map();
  const fixturesUI = globalThis.RaveLinkMusicFixtures;
  const stripActions = fixturesUI.createStripActions({
    $,
    request,
    action,
    getView: () => view,
    renderView,
    controls,
    isVisible: () => visible && !document.hidden,
  });
  const { errors, notice } = workspaceUI;
  const calibrationUI = globalThis.RaveLinkMusicCalibration.create({
    $,
    request,
    notice,
    action,
    renderView: (...args) => renderView(...args),
  });
  const {
    calibrationReference,
    calibrationReview,
    retryCalibration,
    applyCalibration,
    discardCalibration,
    undoCalibration,
    resetCalibration,
    inputGuidance,
    measureCalibration,
  } = calibrationUI;
  async function request(url, method = "GET", body) {
    const response = await fetch(url, {
      method,
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      let code = result.error?.code || result.error || "music_request_failed";
      // The shared worker boundary deliberately uses a generic failure code.
      // Decode only our bounded symbolic errors, never arbitrary provider text.
      const message = result.error?.message;
      if (
        code === "workload_request_failed" &&
        typeof message === "string" &&
        /^(?:music_|invalid_music_|audio_probe_|source_query_|fullscreen_)[a-z_]{1,65}$/.test(
          message,
        )
      )
        code = message;
      throw Object.assign(Error(errors[code] || String(code).replaceAll("_", " ")), { code });
    }
    return result.value;
  }
  const savedEffectsUI = window.RaveLinkSavedEffects.create({ $, request });
  const { call, liveDesign, bindBehavior, bindResponse, setPaletteSource } =
    globalThis.RaveLinkMusicLiveSettings({
      request,
      getDesign: () => view?.design,
      notice,
      apply: (design) => {
        view.design = design;
      },
    });
  const libraryUI = globalThis.RaveLinkMusicLibrary.create({
    $,
    request,
    action,
    renderView,
    getView: () => view,
    savedEffectsUI,
    liveDesign,
  });
  $("addEffectSong").onclick = () =>
    void action(async () => {
      const id = $("savedEffectSingle").value;
      await libraryUI.refresh(true);
      if (!Array.from($("songEffect").options).some((o) => o.value === id))
        throw Error("Refresh saved effects and try again.");
      workspaceUI.show("library");
      $("songEffect").value = id;
      $("songEffect").dispatchEvent(new Event("change", { bubbles: true }));
      $("songTitle").focus();
      $("songForm").scrollIntoView({ block: "center" });
    });
  let focusedRoom = null;
  workspace.addEventListener("music-room-focus", ({ detail }) => {
    focusedRoom = detail;
    Array.from($("mappedPreview").children).forEach((card, i) =>
      card.toggleAttribute("data-music-room-highlight", i === detail.index),
    );
  });
  async function action(fn, immediate = false, success) {
    if (busy) return;
    busy = true;
    editGeneration++;
    controls();
    try {
      await fn();
      notice(
        success ??
          (!immediate && view?.pipeline?.recipeLocked
            ? "Saved for the next activation. Current recipe stays locked."
            : "Changes applied."),
      );
    } catch (error) {
      notice(error.message, true);
      if (view && behaviorCatalog) renderView(view, true);
    } finally {
      busy = false;
      controls();
    }
  }
  function controls() {
    const waiting = busy || !initialized || view?.installed === false;
    libraryUI.controls(waiting, !!behaviorCatalog);
    fixturesUI.roomControls?.($, waiting || !behaviorCatalog);
    $("discardSources").disabled = waiting;
    for (const id of ["retryRoom", "applyRoomMap", "roomFile", "exportRoom"])
      $(id).disabled = waiting;
    workspaceUI.controls(waiting, !!view && !!behaviorCatalog);
    $("catalogPanel")
      .querySelectorAll("input,select,button")
      .forEach((el) => {
        el.disabled = waiting || !behaviorCatalog;
      });
    const status = view?.status,
      running = status && !["idle", "closed", "inactive"].includes(status.state);
    const ready = status?.permissions.capture && status?.sourceSelected && view?.captureAvailable;
    $("preview").disabled = waiting || !ready || running || !behaviorCatalog;
    $("calibrate").disabled = waiting || !ready || running || !behaviorCatalog;
    const calibrationDisabled = waiting || running || !behaviorCatalog;
    retryCalibration.disabled = $("calibrate").disabled;
    applyCalibration.disabled = discardCalibration.disabled = calibrationDisabled;
    undoCalibration.hidden = !view?.calibration?.canUndo;
    undoCalibration.disabled = calibrationDisabled;
    resetCalibration.hidden = !view?.calibration?.canReset;
    resetCalibration.disabled = calibrationDisabled;
    $("autoAudioFollow").disabled = waiting || !behaviorCatalog;
    for (const id of ["calibrationSeconds", "calibrationHeadroom"])
      $(id).disabled = waiting || running || !behaviorCatalog;
    $("live").disabled =
      waiting ||
      !ready ||
      (running && view?.playbackPriority !== "latest") ||
      !behaviorCatalog ||
      !status?.permissions.output ||
      !status?.musicFixtureCount;
    $("stop").disabled = !running;
    $("recoverLive").disabled = $("live").disabled;
    $("recoverPreview").disabled = $("preview").disabled;
    $("refreshSources").disabled =
      waiting || !status?.permissions.capture || !view?.captureAvailable;
    $("selectSource").disabled = waiting || !status?.permissions.capture;
    for (const id of ["source", "sourceFallback1", "sourceFallback2"])
      $(id).disabled = waiting || !status?.permissions.capture;
    for (const id of [
      "capturePermission",
      "outputPermission",
      "preset",
      "paletteSource",
      "warmCoolColors",
      "outputCeiling",
      "outputHz",
      "outputRateMode",
      "look",
    ])
      $(id).disabled = waiting || !view;
    workspaceUI.paletteControls(view?.design, waiting, !!view);
    workspace
      .querySelectorAll(
        ".musicRecipeAxes input, .musicRecipeAxes select, .musicRecipeAxes button, #music-randomRanges input",
      )
      .forEach((input) => {
        input.disabled = waiting || !behaviorCatalog;
      });
    for (const id of [
      ...editorFields,
      "smoothing",
      "scenarioMode",
      "raveEnabled",
      "raveSeconds",
      "raveScenario",
      "raveLayerMode",
      "raveColorPlan",
      "raveDurationMode",
    ])
      $(id).disabled = waiting || !behaviorCatalog;
    globalThis.RaveLinkMusicRecipe.controls(waiting || !behaviorCatalog, view?.design);
    for (const row of $("fixtureChoices").querySelectorAll(".musicFixture")) {
      const selected = row.querySelector('input[type="checkbox"]');
      selected.disabled = waiting || !behaviorCatalog;
      for (const input of row.querySelectorAll("[data-route-field]"))
        input.disabled = selected.disabled || !selected.checked;
      fixturesUI.controls(
        row,
        view,
        selected.disabled || !selected.checked,
        stripActions.state(row.dataset.fixtureId),
      );
    }
    globalThis.RaveLinkMusicChoices.sync();
    workspaceUI.responseControls(view?.design, waiting, !!behaviorCatalog);
  }
  for (const [id, mode] of [
    ["recoverLive", "live"],
    ["recoverPreview", "preview"],
  ]) {
    $(id).onclick = () =>
      void action(async () => {
        renderStatus(
          await request("/api/music-to-light/source/retry", "POST", {
            mode,
            id: $("recoverSource").value,
          }),
        );
      });
  }
  const renderStatus = globalThis.RaveLinkMusicStatus.create({
    workspaceUI,
    errors,
    histories,
    labels,
    getView: () => view,
    getFocusedRoom: () => focusedRoom,
    calibrationReference,
    inputGuidance,
    controls,
    $,
  });
  function renderPalette(colors) {
    workspaceUI.palette(colors, () => void action(saveDesign));
  }
  function renderView(next, edit = false) {
    const fixturesChanged =
      !view ||
      JSON.stringify(view.fixtures) !== JSON.stringify(next.fixtures) ||
      JSON.stringify(view.bindings.fixtures) !== JSON.stringify(next.bindings.fixtures);
    if (view && !busy && JSON.stringify(view.design) !== JSON.stringify(next.design)) edit = true;
    const previousPipeline = view?.pipeline;
    const sourceChanged =
      !view ||
      JSON.stringify(view.bindings.sources) !== JSON.stringify(next.bindings.sources) ||
      view.bindings.source?.id !== next.bindings.source?.id;
    if (!view) $("setup").open = !(next.status.sourceSelected && next.status.musicFixtureCount);
    view = next;
    if (previousPipeline && !["idle", "inactive", "closed"].includes(next.status.state))
      view.pipeline = previousPipeline;
    if (sourceChanged && sourceDraft) sourceConflict = true;
    if (sourceChanged && !sourceDraft) renderSourceChoices(undefined, true);
    if (sourceChanged) {
      $("recoverSource").replaceChildren(
        ...(view.bindings.sources || [view.bindings.source])
          .filter(Boolean)
          .map(
            (row) =>
              new Option(
                row.label + (row.scope === "entire_endpoint" ? " · All output audio" : ""),
                row.id,
              ),
          ),
      );
      calibrationCandidate = null;
      calibrationReview.hidden = true;
    }
    $("capturePermission").checked = next.status.permissions.capture;
    $("outputPermission").checked = next.status.permissions.output;
    $("autoAudioFollow").checked = next.design.autoAudioFollow;
    syncSourceDraft();
    $("helperStatus").textContent = next.captureAvailable
      ? "Audio helper ready."
      : "Audio helper unavailable. In the developer checkout, run: node scripts/build-music-to-light-probe.js";
    if (edit) {
      renderBehaviorValues(next.design);
      $("responseRange").value =
        Object.keys(ranges).find(
          (key) =>
            ranges[key][0] === next.design.floorDb && ranges[key][1] === next.design.ceilingDb,
        ) || "custom";
      $("preset").value = next.design.preset;
      editorFields.forEach((id) => {
        if (liveDesign.active() && ["maximumBrightness", "interpretation"].includes(id)) return;
        $(id).value = next.design[id];
      });
      renderPalette(next.design.palette);
    }
    if (edit || fixturesChanged) fixturesUI.render({ view, $, labels, ...stripActions });
    $("presetHelp").textContent = presetHelp[next.design.preset];
    renderStatus(next.status);
    libraryUI.syncDesign();
    globalThis.RaveLinkMusicChoices.sync();
    workspaceUI.paletteControls(view?.design, busy, initialized);
  }
  async function saveDesign(changedField = null) {
    if (new Set([...$("palette").querySelectorAll("input")].map((input) => input.value)).size < 2)
      throw Error("Choose at least two different palette colors.");
    const design = {
      ...view.design,
      autoAudioFollow: $("autoAudioFollow").checked,
      preset: $("preset").value,
      palette: [...$("palette").querySelectorAll("input")].map((input) => input.value),
    };
    editorFields.forEach((id) => {
      if (numeric.has(id) && $(id).value === "")
        throw Error("Finish the empty response field before saving the full design.");
      design[id] = numeric.has(id) ? Number($(id).value) : $(id).value;
    });
    if (behaviorCatalog) {
      Object.assign(design, globalThis.RaveLinkMusicRecipe.read());
      design.scenarioMode = $("scenarioMode").value;
      design.raveEnabled = $("raveEnabled").checked;
      design.raveSeconds = Number($("raveSeconds").value);
      for (const id of ["raveScenario", "raveLayerMode", "raveDurationMode", "raveColorPlan"])
        design[id] = $(id).value;
      design.behaviors = {
        ...view.design.behaviors,
        ...Object.fromEntries(
          behaviorCatalog.behaviors.map((f) => [
            f.id,
            f.id === "smoothing"
              ? Number($("smoothing").value) / 100
              : f.type === "boolean"
                ? $("behavior-" + f.id).checked
                : Number($("behavior-" + f.id).value),
          ]),
        ),
      };
      design.scenarioWeights = Object.fromEntries(
        behaviorCatalog.scenarios.map((s) => [
          s.id,
          $("allow-" + s.id).checked ? Number($("weight-" + s.id).value) : 0,
        ]),
      );
    }
    view.design = await call(
      "music.styles.v1",
      "configure",
      design,
      ["floorDb", "ceilingDb", "responseRange"].includes(changedField),
    );
    renderBehaviorValues(view.design);
    histories.clear();
    lastSequence = null;
    $("presetHelp").textContent = presetHelp[view.design.preset];
  }
  function renderBehaviorValues(design) {
    $("outputCeiling").min = design.minimumBrightness;
    if (!liveDesign.active()) {
      $("outputCeiling").value = design.maximumBrightness;
      $("outputCeilingValue").value = design.maximumBrightness + "%";
      $("smoothing").value = Math.round(100 * (design.behaviors?.smoothing ?? 0.3));
      $("smoothingValue").value = $("smoothing").value + "%";
    }
    if (!behaviorCatalog) return;
    globalThis.RaveLinkMusicRecipe.render(design);
    $("scenarioMode").value = design.scenarioMode || "manual";
    $("raveEnabled").checked = design.raveEnabled === true;
    $("raveSeconds").value = design.raveSeconds || 30;
    $("raveScenario").value = design.raveScenario || "random";
    $("raveLayerMode").value = design.raveLayerMode || "random";
    $("raveColorPlan").value = design.raveColorPlan || "configured";
    $("raveDurationMode").value = design.raveDurationMode || "song";
    for (const f of behaviorCatalog.behaviors) {
      if (
        f.id === "smoothing" ||
        (liveDesign.active() && ["literalAttackMs", "literalReleaseMs"].includes(f.id))
      )
        continue;
      const el = $("behavior-" + f.id);
      if (f.type === "boolean") el.checked = design.behaviors?.[f.id] ?? f.value;
      else el.value = design.behaviors?.[f.id] ?? f.value;
      if (f.stage === "choreography") el.dispatchEvent(new Event("input"));
    }
    for (const s of behaviorCatalog.scenarios) {
      const weight = design.scenarioWeights?.[s.id] ?? 1;
      $("allow-" + s.id).checked = weight > 0;
      $("weight-" + s.id).value = weight || 1;
    }
  }
  function buildBehaviorControls(catalog) {
    behaviorCatalog = catalog;
    globalThis.RaveLinkMusicRecipe.build(catalog, () => void action(saveDesign));
    const stages = {
      choreography: "Your choreography",
      choice: "Recipe variety",
      response: "Brightness smoothing",
      color: "Color movement",
      output: "Output pacing",
    };
    for (const [id, label] of Object.entries(stages)) {
      const fields = catalog.behaviors.filter((f) => f.stage === id && f.id !== "smoothing");
      if (!fields.length) continue;
      const detail = document.createElement("details");
      detail.id = "music-stage-" + id;
      const summary = document.createElement("summary");
      summary.textContent = label;
      detail.append(summary);
      const group = document.createElement("div");
      group.className = "musicEditor";
      detail.append(group);
      $(id === "choreography" ? "profileControls" : "behaviorControls").append(detail);
      if (id === "choreography") detail.open = true;
      for (const f of fields) {
        const row = document.createElement("label");
        const title = document.createElement("span");
        title.textContent =
          f.label +
          (f.id.endsWith("Ms") ? " (ms)" : "") +
          (f.type === "boolean" ? " · " + stages[f.stage] : "");
        const input = workspaceUI.editorInput(f);
        const help = document.createElement("small");
        help.textContent = f.help;
        help.className = "muted";
        row.append(title, input, help);
        if (f.type === "boolean") {
          row.className = "musicLayerControl";
          row.dataset.behavior = f.id;
          const active = document.createElement("output");
          active.id = "music-active-" + f.id;
          active.textContent = "Allowed · waiting";
          row.append(active);
          input.onchange = () => void action(saveDesign);
          $("layerControls").append(row);
        } else {
          workspaceUI.placeEditor(f, row, group);
          bindBehavior(input, f.id, action, renderBehaviorValues);
        }
      }
      if (!group.children.length) detail.remove();
    }
    for (const s of catalog.scenarios) {
      const row = document.createElement("div");
      row.className = "musicScenario";
      const label = document.createElement("label");
      label.className = "musicCheck";
      const allow = document.createElement("input");
      allow.type = "checkbox";
      allow.id = "music-allow-" + s.id;
      allow.onchange = () => void action(saveDesign);
      label.append(allow, document.createTextNode(s.label));
      const help = document.createElement("p");
      help.textContent = s.help;
      help.className = "muted";
      const weightLabel = document.createElement("label");
      weightLabel.textContent = "Chance weight";
      const weight = document.createElement("input");
      weight.type = "number";
      weight.id = "music-weight-" + s.id;
      weight.min = 0;
      weight.max = 10;
      weight.step = 0.25;
      weight.onchange = () => void action(saveDesign);
      weightLabel.append(weight);
      const chance = document.createElement("output");
      chance.id = "music-chance-" + s.id;
      chance.textContent = "Waiting for audio";
      row.append(label, help, weightLabel, chance);
      $("scenarioChoices").append(row);
    }
    for (const [id, label] of [
      ["source", "Source"],
      ["analysis", "Analysis"],
      ["response", "Envelope"],
      ["scenario", "Color selection"],
      ["layers", "Color permissions"],
      ["shape", "Color layout"],
      ["color", "Color"],
      ["output", "Limits & ownership"],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.stage = id;
      const title = document.createElement("strong");
      title.textContent = String($("pipeline").children.length + 1) + ". " + label;
      const value = document.createElement("output");
      value.id = "music-pipe-" + id;
      value.textContent = "Waiting";
      const help = document.createElement("small");
      help.textContent = "Click to edit this stage";
      button.append(title, value, help);
      button.onclick = () => workspaceUI.editPipelineStage(id);
      $("pipeline").append(button);
    }
    renderBehaviorValues(view.design);
  }
  function renderPipeline(pipeline) {
    view.pipeline = pipeline;
    workspaceUI.randomPalette(pipeline);
    globalThis.RaveLinkMusicPipeline.render({ pipeline, view, behaviorCatalog, $ });
  }
  $("smoothing").oninput = () => {
    $("smoothingValue").value = $("smoothing").value + "%";
    liveDesign.push({ behaviors: { smoothing: $("smoothing").valueAsNumber / 100 } });
  };
  for (const id of [
    "scenarioMode",
    "raveEnabled",
    "raveSeconds",
    "raveScenario",
    "raveLayerMode",
    "raveColorPlan",
    "raveDurationMode",
  ])
    $(id).onchange = () => void action(saveDesign);
  $("behavior-randomProfileEnabled").onchange = () => void action(saveDesign);
  $("baseline").onclick = () =>
    void action(async () => {
      if (!behaviorCatalog) return;
      view.design = await call("music.styles.v1", "configure", (current) => ({
        ...current,
        ...behaviorCatalog.baseline,
      }));
      renderView({ ...view, design: view.design }, true);
      histories.clear();
      lastSequence = null;
    });
  for (const [id, key] of [
    ["capturePermission", "capture"],
    ["outputPermission", "output"],
  ]) {
    $(id).onchange = () =>
      void action(async () => {
        try {
          renderView(
            await request("/api/music-to-light/permissions", "PUT", {
              value: { ...view.status.permissions, [key]: $(id).checked },
            }),
          );
        } finally {
          $(id).checked = view.status.permissions[key];
        }
      });
  }
  $("refreshSources").onclick = () =>
    void action(async () => {
      const preferred = $("source").value;
      sourceChoices = await call("music.sources.v1", "list");
      renderSourceChoices(preferred);
      syncSourceDraft();
    });
  for (const id of sourceSlots)
    $(id).onchange = () => {
      syncSourceDraft();
      controls();
    };
  $("forgetSource").onclick = () =>
    void action(async () => {
      const cleared = await request("/api/music-to-light/source", "PUT", { value: null });
      sourceDraft = false;
      renderView(cleared);
      renderSourceChoices(undefined, true);
      syncSourceDraft();
    });
  $("selectSource").onclick = () =>
    void action(async () => {
      const ids = ["source", "sourceFallback1", "sourceFallback2"].map((id) => $(id).value || null);
      try {
        if (
          JSON.stringify(ids) ===
          JSON.stringify(
            (view.bindings.sources || [view.bindings.source, null, null]).map(
              (row) => row?.id || null,
            ),
          )
        ) {
          $("sourceStatus").textContent =
            "This app is already remembered. Start lights or Preview when ready.";
          return;
        }
        // Refresh the expiring discovery grant only for a different selection.
        await call("music.sources.v1", "list");
        const saved = await request("/api/music-to-light/sources", "PUT", { value: ids });
        sourceDraft = false;
        renderView(saved);
      } catch (error) {
        $("sourceStatus").textContent = error.message;
        throw error;
      }
    });
  $("fixtureChoices").onchange = ({ target }) => {
    if (target.type === "number" && !target.reportValidity()) return;
    if (target.matches('[data-strip-field], [data-route-field="wizResponse"]')) {
      stripActions.save(target.closest(".musicFixture"));
      return;
    }
    void action(() => saveRoom(fixturesUI.read($)));
  };
  let pendingRoom;
  async function saveRoom(selected) {
    $("retryRoom").hidden = true;
    $("roomSave").textContent = "Saving lights…";
    try {
      renderView(await request("/api/music-to-light/fixtures", "PUT", { value: selected }));
      pendingRoom = null;
      $("roomSave").textContent = "Lights saved";
    } catch (error) {
      pendingRoom = { selected, before: JSON.stringify(view.bindings.fixtures) };
      $("retryRoom").hidden = false;
      $("roomSave").textContent = "Couldn’t save lights. Check the selection or retry.";
      throw error;
    }
  }
  $("retryRoom").onclick = () =>
    void action(async () => {
      if (!pendingRoom || pendingRoom.before !== JSON.stringify(view.bindings.fixtures)) {
        $("retryRoom").hidden = true;
        $("roomSave").textContent =
          "Lights changed since the failed save. Review the current selection.";
        return;
      }
      await saveRoom(pendingRoom.selected);
    });
  globalThis.GrobyRoomTransfer({ $, getView: () => view, action, save: saveRoom, labels });
  $("outputCeiling").addEventListener("input", () => {
    liveDesign.push({ maximumBrightness: $("outputCeiling").valueAsNumber });
  });
  $("calibrate").onclick = () =>
    void action(measureCalibration, false, "Review the measured passage.");
  $("autoAudioFollow").onchange = () => void action(saveDesign);
  $("fixtureRandomization").onchange = () => {
    globalThis.RaveLinkMusicRecipe.quickAssignments($("fixtureRandomization").value);
    void action(saveDesign);
  };
  $("responseRange").onchange = () =>
    void action(async () => {
      const range = ranges[$("responseRange").value];
      if (range) {
        $("floorDb").value = range[0];
        $("ceilingDb").value = range[1];
        await saveDesign("responseRange");
      }
    });
  for (const id of ["floorDb", "ceilingDb"])
    $(id).onchange = () => void action(() => saveDesign(id));
  bindResponse($, action, (design) => {
    renderBehaviorValues(design);
    histories.clear();
    lastSequence = null;
  });
  $("warmCoolColors").onchange = () => {
    const enabled = $("warmCoolColors").checked;
    void action(async () => {
      await call("music.styles.v1", "configure", (current) => ({
        ...current,
        warmCoolColors: enabled,
      }));
      renderView(await request("/api/music-to-light/operator"), true);
    }, true);
  };
  $("paletteSource").onchange = () => {
    const source = $("paletteSource").value;
    void action(async () => {
      await setPaletteSource(source);
      renderView(await request("/api/music-to-light/operator"), true);
    });
  };
  $("addColor").onclick = () => {
    const colors = [...$("palette").querySelectorAll("input")].map((input) => input.value);
    const next = [
      "#ff075b",
      "#008cff",
      "#7024ff",
      "#00e6a8",
      "#ffae00",
      "#00e5ff",
      "#ff5c00",
      "#c2ff00",
    ].find((color) => !colors.includes(color));
    if (colors.length < 8 && next) {
      renderPalette([...colors, next]);
      void action(saveDesign);
    }
  };
  for (const mode of ["preview", "live"])
    $(mode).onclick = () =>
      void action(async () => {
        await saveDesign();
        lastSequence = null;
        renderStatus(await call("music.session.v1", "start", { mode }));
      });
  // Stop remains available during slow enumeration/operator requests.
  $("stop").onclick = async () => {
    try {
      const stopped = await call("music.session.v1", "stop");
      renderStatus(stopped);
      const failed = stopped.session?.state === "failed" || stopped.session?.failedOperations > 0;
      notice(
        failed
          ? "Stopped with an output or cleanup failure; check session status."
          : "Stopped; prior light state restored where still owned.",
        failed,
      );
    } catch (error) {
      notice(error.message, true);
    }
  };
  async function poll() {
    if (closed || !visible || document.hidden || polling) return;
    polling = true;
    try {
      if (!initialized) {
        if (!view) renderView(await request("/api/music-to-light/operator"), true);
        try {
          if (!behaviorCatalog) {
            const catalog = await request("/api/music-to-light/catalog");
            if (catalog.revision !== 33) throw Error("music_restart_required");
            for (const look of catalog.looks || []) {
              const option = document.createElement("option");
              option.value = look.id;
              option.textContent = look.label;
              $("look").append(option);
              workspaceUI.addLook(look);
            }
            $("look").onchange = () =>
              void action(async () => {
                const look = catalog.looks.find((l) => l.id === $("look").value);
                if (!look) return;
                await workspaceUI.applyLook(look, view.design, (payload) =>
                  call("music.styles.v1", "configure", payload),
                );
                $("lookHelp").textContent = look.help;
                renderView(await request("/api/music-to-light/operator"), true);
              });
            buildBehaviorControls(catalog);
            globalThis.GrobyAudition({
              $,
              request,
              catalog,
              action,
              call,
              renderView,
              getView: () => view,
            });
          }
          await savedEffectsUI.refresh();
          initialized = true;
          renderView(view, true);
        } catch (error) {
          workspaceUI.loadError(error);
          return;
        }
        notice("");
      } else {
        // A poll started before a save can arrive after it and undo the local
        // revision. Also discard polls overlapping a live slider update.
        if (busy) return;
        const generation = editGeneration,
          design = view.design;
        const next = await request("/api/music-to-light/operator");
        if (busy || generation !== editGeneration || design !== view.design) return;
        renderView(next);
        if (behaviorCatalog) renderPipeline(await request("/api/music-to-light/pipeline"));
      }
      workspaceUI.recovered();
      await libraryUI.refresh();
    } catch (error) {
      notice(error.message, true, "poll");
    } finally {
      polling = false;
      if (!closed && visible && !document.hidden) timer = setTimeout(poll, 500);
    }
  }
  function theme(value) {
    if (workspace !== document.body) return;
    for (const key of ["accent", "bg", "surface", "text"])
      if (/^#[0-9a-f]{6}$/i.test(value?.[key] || ""))
        document.documentElement.style.setProperty("--" + key, value[key]);
  }
  addEventListener("message", (event) => {
    if (
      event.source === parent &&
      event.origin === location.origin &&
      event.data?.channel === "ravelink-feature-ui-v1" &&
      event.data.type === "presentation"
    )
      theme(event.data.theme);
  });
  document.addEventListener("visibilitychange", () => {
    clearTimeout(timer);
    if (document.hidden) stripActions.stopPreview();
    else void poll();
  });
  // The native view starts hidden. Observe actual intersection before its first
  // request, so unrelated Core tabs do not initialize or poll this workspace.
  const visibility = new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting);
    clearTimeout(timer);
    if (visible) void poll();
    else stripActions.stopPreview();
  });
  visibility.observe(workspace);
  addEventListener("pagehide", () => {
    closed = true;
    clearTimeout(timer);
    stripActions.stopPreview();
    visibility.disconnect();
  });
  addEventListener("pageshow", () => {
    if (closed) {
      closed = false;
      visibility.observe(workspace);
      void poll();
    }
  });
  if (workspace === document.body)
    void fetch("/api/presentation/theme", { cache: "no-store" })
      .then((r) => r.json())
      .then((body) => theme(body.theme))
      .catch(() => {});
  controls();
  void poll();
})();
