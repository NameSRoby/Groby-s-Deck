import { autoSaveSettings } from "./auto-save-settings.js";
/**
 * Lighting lab.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#lighting-and-dynamic-effects
 */
export function initLightingLab() {
  const ui = window.RaveLinkCoreUi;
  if (!ui) return null;
  const element = (id) => document.getElementById(id);
  const timingFields = element("viewerTimingFields"),
    timingSave = element("saveLightingLab"),
    timingReload = element("refreshLightingLab"),
    protectionSave = element("saveLightingProtection");
  let state = null,
    layout = null,
    loading = false,
    busy = false;
  const fixtureName = (id) => ui.fixtures().find((row) => row.id === id)?.name || id;

  function timingPayload() {
    return {
      playbackPriority: element("labPlaybackPriority").value,
      brightnessLimit: Number(element("labBrightnessLimit").value),
      durationSeconds: Number(element("labDurationSeconds").value),
      repeatCount: Number(element("labRepeatCount").value),
      cooldownSeconds: Number(element("labCooldownSeconds").value),
      restorePrevious: element("labRestorePrevious").checked,
      spatialDirection: element("labSpatialDirection").value,
      spatialOriginFixtureId: element("labSpatialOrigin").value,
      chaseGapMs: Number(element("labChaseGap").value),
    };
  }
  function notice(text, bad = false, id = "lightingDiagnosticsNotice") {
    element(id).textContent = text;
    element(id).className = `notice${bad ? " bad" : ""}`;
  }
  function updateButtons() {
    timingFields.disabled = loading || !state;
    timingSave.disabled = timingFields.disabled;
    timingReload.disabled = busy;
    protectionSave.disabled = busy || !state;
  }
  function renderFixtures(draft = new Map()) {
    const host = element("lightingLabFixtures");
    host.replaceChildren();
    for (const row of state.capabilities || []) {
      const card = document.createElement("article");
      const excluded = draft.get(row.id) ?? row.excluded;
      card.className = `labFixtureCard${excluded ? " excluded" : ""}`;
      card.innerHTML = `<div class="labFixtureHead"><div><strong></strong><span></span></div><button type="button" data-health-test>TEST</button></div>
        <div class="labCapabilityRow"><span>RGB ${row.rgb ? "YES" : "NO"}</span><span>WHITE ${row.tunableWhite ? "YES" : "NO"}</span><span>POSITION ${row.spatial ? "SET" : "MISSING"}</span><span>SEGMENTS ${row.segments ? "YES" : "NO"}</span></div>
        <label class="switchLabel"><input type="checkbox" data-lab-excluded="${row.id}" ${excluded ? "checked" : ""}><span class="toggleSwitch" aria-hidden="true"></span><span>TEMPORARILY EXCLUDE</span></label>
        <p class="effectHelp"></p>`;
      card.querySelector("strong").textContent = row.name;
      card.querySelector(".labFixtureHead span").textContent =
        `${String(row.brand).toUpperCase()} // ${String(row.connectivity).replaceAll("_", " ").toUpperCase()}`;
      card.querySelector(".effectHelp").textContent = row.segments
        ? "Independent segments available."
        : row.segmentReason;
      card.querySelector("[data-health-test]").onclick = async (event) => {
        const button = event.currentTarget,
          startedAt = performance.now();
        button.disabled = true;
        button.textContent = "TESTING";
        try {
          const result = await ui.request(`/fixtures/${encodeURIComponent(row.id)}/test`, {
            method: "POST",
            body: "{}",
          });
          const latency = Math.round(performance.now() - startedAt);
          button.textContent = result.reachable
            ? `REACHABLE // ${latency}MS`
            : `NO RESPONSE // ${latency}MS`;
        } catch {
          button.textContent = "FAILED";
        }
        button.disabled = false;
      };
      card.querySelector("[data-lab-excluded]").onchange = (event) =>
        card.classList.toggle("excluded", event.currentTarget.checked);
      host.append(card);
    }
  }
  function renderPresets() {
    const host = element("lightingLabPresets");
    host.replaceChildren();
    for (const preset of state.presets || []) {
      const card = document.createElement("article");
      card.innerHTML = `<div><strong></strong><code></code></div><div class="actions"><button type="button" data-load>LOAD</button><button type="button" data-run>RUN</button><button type="button" class="danger" data-remove>REMOVE</button></div>`;
      card.querySelector("strong").textContent = preset.name;
      card.querySelector("code").textContent = preset.command;
      card.querySelector("[data-load]").onclick = () => {
        element("labPreviewCommand").value = preset.command;
      };
      card.querySelector("[data-run]").onclick = async () => {
        try {
          const result = await ui.request("/twitch/lights/test", {
            method: "POST",
            body: JSON.stringify({ text: preset.command }),
          });
          notice(`${preset.name.toUpperCase()} RUN // ${result.targets?.length || 0} TARGETS`);
          const { history } = await ui.request("/lighting-lab");
          state.history = history;
          renderHistory();
        } catch (error) {
          notice(error.message, true);
        }
      };
      card.querySelector("[data-remove]").onclick = async () => {
        await save(
          { presets: state.presets.filter((row) => row.id !== preset.id) },
          {
            message: "Command preset removed.",
            render: renderPresets,
          },
        );
      };
      host.append(card);
    }
  }
  function renderHistory() {
    const body = element("lightingLabHistory");
    body.replaceChildren();
    if (!state.history?.length) {
      const row = body.insertRow();
      const cell = row.insertCell();
      cell.colSpan = 5;
      cell.textContent = "NO COMMANDS RECORDED";
      return;
    }
    for (const entry of state.history) {
      const row = body.insertRow();
      for (const value of [
        new Date(entry.at).toLocaleTimeString(),
        entry.source.toUpperCase(),
        entry.command,
        entry.targets.map(fixtureName).join(", ") || "NONE",
        `${entry.sent} SENT // ${entry.failed} FAILED`,
      ])
        row.insertCell().textContent = value;
    }
  }
  function renderMap(targets = []) {
    const map = element("lightingLabMap"),
      front = map.querySelector(".roomFrontLabel");
    map.replaceChildren(
      front ||
        Object.assign(document.createElement("span"), {
          className: "roomFrontLabel",
          textContent: "FRONT",
        }),
    );
    const selected = new Set(targets);
    for (const [id, place] of Object.entries(layout?.placements || {})) {
      const marker = document.createElement("span");
      marker.className = `layoutMarker ${place.kind}${selected.has(id) ? " previewTarget" : ""}`;
      marker.style.left = `${place.x * 100}%`;
      marker.style.top = `${place.y * 100}%`;
      marker.style.setProperty("--rotation", `${place.rotation}deg`);
      marker.textContent = fixtureName(id).slice(0, 3).toUpperCase();
      marker.title = fixtureName(id);
      map.append(marker);
    }
  }
  function renderTiming() {
    element("labPlaybackPriority").value = state.playbackPriority || "latest";
    element("labBrightnessLimit").value = state.brightnessLimit;
    element("labBrightnessLimitValue").value = `${state.brightnessLimit}%`;
    element("labDurationSeconds").value = state.durationSeconds;
    element("labRepeatCount").value = state.repeatCount;
    element("labCooldownSeconds").value = state.cooldownSeconds;
    element("labChaseGap").value = state.chaseGapMs;
    element("labRestorePrevious").checked = state.restorePrevious;
    element("labSpatialDirection").value = state.spatialDirection;
    renderOrigin(state.spatialOriginFixtureId);
  }
  function renderOrigin(previous) {
    const origin = element("labSpatialOrigin");
    origin.replaceChildren(
      new Option("Room center", ""),
      ...ui.fixtures().map((row) => new Option(row.name || row.id, row.id)),
    );
    origin.value = [...origin.options].some((option) => option.value === previous) ? previous : "";
  }
  async function load(force = false) {
    if (busy || (!force && timing.pending())) return;
    const firstLoad = !state;
    loading = true;
    busy = true;
    updateButtons();
    try {
      [state, layout] = await Promise.all([
        ui.request("/lighting-lab"),
        ui.request("/lighting-layout"),
      ]);
      timing.reset();
      renderTiming();
      if (firstLoad) {
        renderFixtures();
        renderPresets();
      }
      renderHistory();
      renderMap();
      notice(force ? "Saved effect settings loaded." : "", false, "lightingLabNotice");
    } catch (error) {
      timingReload.hidden = false;
      notice(error.message, true, "lightingLabNotice");
      if (firstLoad) notice(error.message, true);
    } finally {
      loading = false;
      busy = false;
      updateButtons();
    }
  }
  // Timing, exclusions and presets share one revision. Serialize their writes.
  let writes = Promise.resolve();
  function persist(values) {
    const next = writes.then(async () => {
      const saved = await ui.request("/lighting-lab", {
        method: "POST",
        body: JSON.stringify({ revision: state.revision, ...values }),
      });
      state = { ...state, ...saved };
    });
    writes = next.catch(() => {});
    return next;
  }
  async function save(values, { message, render, noticeId } = {}) {
    if (!state || busy) return false;
    busy = true;
    updateButtons();
    try {
      await persist(values);
      render?.();
      notice(message, false, noticeId);
      return true;
    } catch (error) {
      notice(
        error.message === "lighting_lab_conflict"
          ? "Settings changed in another window. Reload saved settings and try again."
          : error.message,
        true,
        noticeId,
      );
      return false;
    } finally {
      busy = false;
      updateButtons();
    }
  }

  element("labBrightnessLimit").oninput = () => {
    element("labBrightnessLimitValue").value = `${element("labBrightnessLimit").value}%`;
  };
  const timing = autoSaveSettings({
    form: element("viewerTimingForm"),
    retry: timingSave,
    reload: timingReload,
    report: (text, bad) => notice(text, bad, "lightingLabNotice"),
    saved: "Viewer effects and playback priority saved.",
    async persist() {
      const changes = Object.fromEntries(
        Object.entries(timingPayload()).filter(([id, value]) => value !== state[id]),
      );
      if (!Object.keys(changes).length) return;
      try {
        await persist(changes);
      } catch (error) {
        if (error.message === "lighting_lab_conflict")
          throw Error("Settings changed in another window. Reload saved settings and try again.");
        throw error;
      }
    },
  });
  protectionSave.onclick = () =>
    save(
      {
        excludedFixtureIds: [...document.querySelectorAll("[data-lab-excluded]:checked")].map(
          (row) => row.dataset.labExcluded,
        ),
      },
      { message: "Fixture protection saved." },
    );
  timingReload.onclick = () => {
    timing.reset();
    void load(true);
  };
  element("calibrateLightingLatency").onclick = async (event) => {
    if (!state) return;
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "TESTING";
    const measurements = await Promise.all(
      (state.capabilities || [])
        .filter((row) => row.enabled)
        .map(async (row) => {
          const startedAt = performance.now();
          try {
            const result = await ui.request(`/fixtures/${encodeURIComponent(row.id)}/test`, {
              method: "POST",
              body: "{}",
            });
            return result.reachable
              ? {
                  id: row.id,
                  milliseconds: Math.round(performance.now() - startedAt),
                }
              : null;
          } catch {
            return null;
          }
        }),
    );
    const reachable = measurements.filter(Boolean),
      times = reachable.map((row) => row.milliseconds);
    notice(
      reachable.length
        ? `CONNECTION TEST // ${reachable.length} REACHABLE // ROUND-TRIP ${Math.min(...times)}-${Math.max(...times)}MS // VISUAL TIMING UNCHANGED`
        : "NO FIXTURES ANSWERED THE CONNECTION TEST",
      !reachable.length,
    );
    button.disabled = false;
    button.textContent = "TEST ALL CONNECTIONS";
  };
  element("addLabPreset").onclick = async () => {
    if (!state) return;
    const name = element("labPresetName").value.trim(),
      command = element("labPresetCommand").value.trim();
    if (!name || !command) return notice("Enter both a preset name and command.", true);
    const presets = [...state.presets, { id: `preset-${Date.now()}`, name, command }];
    if (!(await save({ presets }, { message: "Command preset saved.", render: renderPresets })))
      return;
    element("labPresetName").value = "";
    element("labPresetCommand").value = "";
  };
  element("runLabPreview").onclick = async () => {
    const output = element("labPreviewResult");
    output.hidden = false;
    try {
      const result = await ui.request("/twitch/lights/preview", {
        method: "POST",
        body: JSON.stringify({ text: element("labPreviewCommand").value }),
      });
      const targets = result.targets || [];
      output.textContent = `${result.effect?.toUpperCase() || result.hex || result.directiveType} // ${targets.length} TARGETS\n${targets.map(fixtureName).join(", ") || "No active targets"}`;
      renderMap(targets);
    } catch (error) {
      output.textContent = error.message;
      renderMap();
    }
  };
  element("labPreviewCommand").onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      element("runLabPreview").click();
    }
  };
  element("clearLightingHistory").onclick = async () => {
    try {
      const { history } = await ui.request("/lighting-lab/history", { method: "DELETE" });
      if (state) {
        state.history = history;
        renderHistory();
      }
    } catch (error) {
      notice(error.message, true);
    }
  };
  let fixtureRefresh = 0;
  window.addEventListener("ravelink:fixtures-changed", async () => {
    if (!state) return;
    const sequence = ++fixtureRefresh;
    try {
      const latest = await ui.request("/lighting-lab");
      if (sequence !== fixtureRefresh) return;
      state.capabilities = latest.capabilities;
      const current = new Map(
        [...document.querySelectorAll("[data-lab-excluded]")].map((row) => [
          row.dataset.labExcluded,
          row.checked,
        ]),
      );
      renderFixtures(current);
      renderOrigin(element("labSpatialOrigin").value);
      renderMap();
    } catch (error) {
      notice(error.message, true);
    }
  });
  return { load };
}
