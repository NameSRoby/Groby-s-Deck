/**
 * Lighting profiles.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#lighting-and-dynamic-effects
 */
(() => {
  const ui = window.RaveLinkCoreUi;
  if (!ui) return;
  const element = (id) => document.getElementById(id);
  let profiles = [];
  let selectedId = "";
  let labLoader = null;
  let editorDirty = false;
  let selectedFixture = "";
  const fixtureEditors = new Map();
  let quickId = "",
    quickFixture = "",
    quickScope,
    quickBusy = false;
  const quickChanges = new Map();
  const quickStatus = element("lightingProfileQuickStatus");
  let scopedApply = false;
  let quickRevision = 0;
  const liveProfile = globalThis.GrobyLiveInput(
    async ({ profile, fixtureIds, overrides, revision }) => {
      const result = await ui.request(
        `/lighting-profiles/${encodeURIComponent(profile.id)}/apply`,
        {
          method: "POST",
          body: JSON.stringify(scopedApply ? { fixtureIds, overrides } : {}),
        },
      );
      if (revision !== quickRevision) return;
      const missed = result.failed + result.skipped;
      quickStatus.textContent = `${profile.name} applied to ${result.sent} ${result.sent === 1 ? "light" : "lights"}${missed ? `. ${missed} unavailable` : ""}.`;
    },
    {
      interval: 125,
      merge(previous, next) {
        if (previous.profile.id !== next.profile.id) return next;
        return { ...next, fixtureIds: [...new Set([...previous.fixtureIds, ...next.fixtureIds])] };
      },
      onError(error, { revision }) {
        if (revision === quickRevision) quickStatus.textContent = quickError(error);
      },
    },
  );

  const blankTarget = () => ({
    on: true,
    brightness: 100,
    mode: "color",
    color: "#ffffff",
    temperatureKelvin: 3500,
  });
  const slug = (value) =>
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 56) || `profile-${Date.now()}`;

  function targetControls(target, range, prefix) {
    const root = document.createElement("div");
    root.className = "profileTargetControls";
    root.dataset.target = prefix;
    root.innerHTML = `
      <label class="checkLabel" title="Turn this light on when the profile is applied."><input data-field="on" type="checkbox" ${target.on !== false ? "checked" : ""}> Power on</label>
      <label>Output mode<select data-field="mode"><option value="color">Color</option><option value="temperature">White</option></select></label>
      <label data-color-field>Color<input data-field="color" type="color" value="${target.color || "#ffffff"}"></label>
      <label data-temperature-field>White temperature<input data-field="temperatureKelvin" type="range" min="${range.minimumKelvin}" max="${range.maximumKelvin}" step="1" value="${Math.min(range.maximumKelvin, Math.max(range.minimumKelvin, Number(target.temperatureKelvin || 3500)))}"><output data-temperature-output></output></label>
      <label>Brightness<input data-field="brightness" type="range" min="1" max="100" value="${Number(target.brightness || 100)}"><output data-brightness-output></output></label>
      <p class="profileTemperatureHelp">White mode: ${range.minimumKelvin}K warm to ${range.maximumKelvin}K cool. The device receives a dedicated color-temperature command.</p>`;
    const mode = root.querySelector('[data-field="mode"]');
    mode.value = target.mode === "temperature" ? "temperature" : "color";
    const sync = () => {
      const temperature = mode.value === "temperature";
      root.querySelector("[data-color-field]").hidden = temperature;
      root.querySelector("[data-temperature-field]").hidden = !temperature;
      root.querySelector("[data-temperature-output]").value =
        `${root.querySelector('[data-field="temperatureKelvin"]').value}K`;
      root.querySelector("[data-brightness-output]").value =
        `${root.querySelector('[data-field="brightness"]').value}%`;
    };
    root.addEventListener("input", sync);
    sync();
    return root;
  }

  function readTarget(root) {
    return {
      on: root.querySelector('[data-field="on"]').checked,
      mode: root.querySelector('[data-field="mode"]').value,
      color: root.querySelector('[data-field="color"]').value,
      temperatureKelvin: Number(root.querySelector('[data-field="temperatureKelvin"]').value),
      brightness: Number(root.querySelector('[data-field="brightness"]').value),
    };
  }

  function activeProfile() {
    return profiles.find((row) => row.id === selectedId) || null;
  }

  function setStrategyVisibility() {
    const shared = element("lightingProfileStrategy").value === "shared";
    const selected = fixtureEditors.get(selectedFixture);
    element("sharedLightingTarget").hidden = !shared || !selected?.route.checked;
    element("lightingProfileFixtureSettings").replaceChildren();
    if (selected?.route.checked) {
      element("lightingProfileFixtureTitle").textContent = shared
        ? "All profile fixtures"
        : selected.name;
      if (!shared) element("lightingProfileFixtureSettings").append(selected.controls);
    } else element("lightingProfileFixtureTitle").textContent = "Select a fixture to edit";
    element("lightingProfileFixtureHint").hidden = !!selected?.route.checked;
    for (const [id, row] of fixtureEditors)
      row.select.setAttribute("aria-pressed", String(id === selectedFixture));
  }

  function render() {
    const profile = activeProfile();
    element("lightingProfileName").value = profile?.name || "";
    element("lightingProfileDefault").checked = profile?.isDefault === true;
    element("lightingProfileStrategy").value = profile?.strategy || "individual";
    element("deleteLightingProfile").disabled = !profile || profile.public === true;
    element("applyLightingProfile").disabled = !profile;

    const sharedHost = element("sharedLightingTarget");
    sharedHost.replaceChildren(
      targetControls(
        profile?.sharedTarget || blankTarget(),
        { minimumKelvin: 2000, maximumKelvin: 6500 },
        "shared",
      ),
    );
    const grid = element("lightingProfileFixtures");
    grid.replaceChildren();
    const available = element("lightingProfileAvailableFixtures");
    available.replaceChildren();
    fixtureEditors.clear();
    selectedFixture = "";
    const currentFixtures = ui.fixtures();
    if (!currentFixtures.length) {
      const empty = document.createElement("p");
      empty.textContent = "Add a fixture first, then return here to route it into a profile.";
      available.append(empty);
    }
    for (const fixture of currentFixtures) {
      const target = profile?.fixtureTargets?.[fixture.id] || blankTarget();
      const card = document.createElement("article");
      card.className = `profileFixtureCard${profile?.fixtureTargets?.[fixture.id] ? " routed" : ""}`;
      card.dataset.fixtureId = fixture.id;
      const head = document.createElement("div");
      head.className = "profileFixtureHead";
      const name = document.createElement("button");
      name.type = "button";
      name.className = "profileFixtureSelect";
      name.setAttribute("aria-pressed", "false");
      const strong = document.createElement("strong");
      strong.textContent = fixture.name || fixture.id;
      const detail = document.createElement("span");
      detail.className = "sub";
      detail.textContent = `${String(fixture.brand).toUpperCase()} // ${fixture.zone || "NO ZONE"}`;
      name.append(strong, detail);
      const route = document.createElement("label");
      route.className = "checkLabel";
      route.title = "Include this fixture whenever this profile is applied.";
      route.innerHTML = `<input data-route type="checkbox" ${profile?.fixtureTargets?.[fixture.id] ? "checked" : ""}> Include`;
      const checkbox = route.querySelector("input");
      const controls = targetControls(
        target,
        fixture.temperatureRange || { minimumKelvin: 2000, maximumKelvin: 6500 },
        fixture.id,
      );
      fixtureEditors.set(fixture.id, {
        controls,
        route: checkbox,
        select: name,
        name: fixture.name || fixture.id,
      });
      name.onclick = () => {
        if (!checkbox.checked) {
          checkbox.checked = true;
          checkbox.dispatchEvent(new Event("change", { bubbles: true }));
        }
        selectedFixture = fixture.id;
        setStrategyVisibility();
      };
      checkbox.onchange = () => {
        card.classList.toggle("routed", checkbox.checked);
        (checkbox.checked ? grid : available).append(card);
        if (!checkbox.checked && selectedFixture === fixture.id) selectedFixture = "";
        setStrategyVisibility();
      };
      head.append(name, route);
      card.append(head);
      (checkbox.checked ? grid : available).append(card);
      if (checkbox.checked && !selectedFixture) selectedFixture = fixture.id;
    }
    setStrategyVisibility();
  }

  function populateSelect() {
    const select = element("lightingProfileSelect");
    select.replaceChildren(
      new Option("NEW PROFILE", ""),
      ...profiles.map(
        (row) =>
          new Option(
            `${row.name}${row.public ? " · Public preset" : row.isDefault ? " // DEFAULT" : ""}`,
            row.id,
          ),
      ),
    );
    select.value = selectedId;
    const cards = element("lightingProfileCards");
    cards.replaceChildren();
    for (const profile of profiles) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "lightingProfileCard";
      button.dataset.profileId = profile.id;
      button.setAttribute("aria-pressed", String(profile.id === selectedId));
      const title = document.createElement("strong"),
        detail = document.createElement("small"),
        swatches = document.createElement("span");
      title.textContent = profile.name;
      detail.textContent = profile.public
        ? "Public preset · Apply to configured lights"
        : `${Object.keys(profile.fixtureTargets || {}).length} fixtures${profile.isDefault ? " · Default" : ""}`;
      swatches.className = "profilePalettePreview";
      for (const target of (profile.public
        ? [profile.sharedTarget]
        : Object.values(profile.fixtureTargets || {})
      ).slice(0, 6)) {
        const dot = document.createElement("i");
        dot.style.background =
          target.on === false
            ? "#334155"
            : /^#[0-9a-f]{6}$/i.test(target.color)
              ? target.color
              : "#ffffff";
        swatches.append(dot);
      }
      button.append(swatches, title, detail);
      button.onclick = () => {
        selectedId = profile.id;
        editorDirty = false;
        populateSelect();
        render();
      };
      cards.append(button);
    }
  }

  function renderQuickBar() {
    const host = element("lightingProfileQuickBar");
    const active = document.activeElement?.dataset.quickProfile;
    host.replaceChildren();
    if (!profiles.some(({ id }) => id === quickId)) quickId = profiles[0]?.id || "";
    for (const profile of profiles) {
      const card = document.createElement("article");
      card.className = "ledLook ledProfileLook";
      card.classList.toggle("selected", profile.id === quickId);
      const targets =
        profile.strategy === "shared"
          ? [profile.sharedTarget]
          : Object.values(profile.fixtureTargets || {});
      const colors = [
        ...new Set(
          targets.map((target) =>
            !target.on
              ? "#3d4758"
              : target.mode === "temperature"
                ? target.temperatureKelvin < 3300
                  ? "#ffc281"
                  : target.temperatureKelvin < 4500
                    ? "#fff0d4"
                    : "#c8e4ff"
                : target.color,
          ),
        ),
      ].slice(0, 6);
      card.style.setProperty(
        "--look-color",
        colors.length > 1
          ? `linear-gradient(110deg, ${colors.join(", ")})`
          : colors[0] || "#3d4758",
      );
      const button = document.createElement("button");
      button.type = "button";
      button.className = "profileQuickButton ledLookName";
      button.dataset.quickProfile = profile.id;
      button.setAttribute("aria-pressed", String(profile.id === quickId));
      const title = document.createElement("strong");
      title.textContent = profile.name;
      const detail = document.createElement("small");
      detail.textContent = profile.public
        ? "Preset"
        : profile.isDefault
          ? "Default"
          : `${Object.keys(profile.fixtureTargets).length} lights`;
      button.append(title, detail);
      button.onclick = () => {
        if (quickBusy) return;
        if (quickId !== profile.id) {
          quickId = profile.id;
          quickFixture = "";
          renderQuickBar();
          renderQuickEditor();
        }
        applyQuickProfile(profile);
        if (matchMedia("(max-width: 760px)").matches)
          element("ledProfileTitle").scrollIntoView({ block: "nearest" });
      };
      card.append(button);
      host.append(card);
    }
    if (active)
      host
        .querySelector(`[data-quick-profile="${CSS.escape(active)}"]`)
        ?.focus({ preventScroll: true });
  }

  const quickProfile = () => profiles.find(({ id }) => id === quickId);
  const quickTarget = (profile) => {
    const routed = new Set(Object.keys(profile.fixtureTargets));
    return ui
      .fixtures()
      .filter(
        ({ enabled, id }) =>
          enabled !== false &&
          (profile.public || routed.has(id)) &&
          (!quickScope || quickScope.includes(id)),
      );
  };
  function quickDraft(profile) {
    return quickChanges.get(profile.id) || { fixtureTargets: {} };
  }
  function quickError(error) {
    return (
      {
        lighting_profile_has_no_fixtures: "No routed lights are available in this selection.",
        invalid_lighting_profile_targets: "Select up to 256 lights for this profile.",
      }[error.message] || error.message
    );
  }
  function applyQuickProfile(profile, fixtureId) {
    const revision = ++quickRevision;
    const fixtureIds = quickTarget(profile)
      .map(({ id }) => id)
      .filter((id) => !fixtureId || id === fixtureId);
    if (!fixtureIds.length) {
      liveProfile.cancel();
      quickStatus.textContent = "No routed lights are available in this selection.";
      return;
    }
    const { sharedTarget, fixtureTargets } = quickDraft(profile);
    const hasOverrides = sharedTarget || Object.keys(fixtureTargets).length;
    if (!scopedApply && (quickScope || fixtureId || hasOverrides)) {
      liveProfile.cancel();
      quickStatus.textContent = "Restart Groby’s Deck to apply profile changes to selected lights.";
      return;
    }
    liveProfile.push({
      profile,
      fixtureIds,
      revision,
      overrides: structuredClone({ sharedTarget, fixtureTargets }),
    });
  }
  function quickButtons(profile) {
    const edits = quickDraft(profile);
    const dirty = Boolean(edits.sharedTarget) || Object.keys(edits.fixtureTargets).length > 0;
    const hasTargets = quickTarget(profile).length > 0;
    element("ledProfileSave").disabled = quickBusy || (profile.public ? !hasTargets : !dirty);
    element("ledProfileReset").disabled = quickBusy || !dirty;
    const editor = element("ledProfileEditor");
    for (const control of editor.querySelectorAll("input, select"))
      control.disabled = quickBusy || (control.id !== "ledProfileCopyName" && !hasTargets);
  }
  function renderQuickEditor() {
    const profile = quickProfile();
    const editor = element("ledProfileEditor");
    editor.hidden = !profile;
    if (!profile) return;
    editor.dataset.profileId = profile.id;
    element("ledProfileTitle").textContent = profile.name;
    const scope = quickTarget(profile);
    element("ledProfileTargets").textContent =
      scope.length === 1
        ? `Applies to ${scope[0].name || scope[0].id}`
        : scope.length
          ? `Applies to ${scope.length} selected lights`
          : "No routed lights in this selection";
    const shared = profile.strategy === "shared";
    const routed = scope;
    const picker = element("ledProfileFixture");
    if (!routed.some(({ id }) => id === quickFixture))
      quickFixture = scope[0]?.id || routed[0]?.id || "";
    picker.replaceChildren(
      ...routed.map(({ id, name, brand }) => new Option(`${name || id} · ${brand}`, id)),
    );
    picker.value = quickFixture;
    element("ledProfileFixtureField").hidden = shared || !routed.length;
    element("ledProfileCopyField").hidden = !profile.public;
    element("ledProfileSave").textContent = profile.public ? "Save as profile" : "Save changes";
    const edits = quickDraft(profile);
    const suggestedName = `${profile.name} custom`.slice(0, 72);
    element("ledProfileCopyName").value = edits.name ?? suggestedName;
    const host = element("ledProfileControls");
    const base = shared ? profile.sharedTarget : profile.fixtureTargets[quickFixture];
    if (!base) host.replaceChildren();
    else {
      const id = quickFixture;
      const range = (shared ? null : routed.find((item) => item.id === id)?.temperatureRange) || {
        minimumKelvin: 2000,
        maximumKelvin: 6500,
      };
      const override = shared ? edits.sharedTarget : edits.fixtureTargets[id];
      const controls = targetControls({ ...base, ...override }, range, "quick");
      const update = ({ target }) => {
        const key = target.dataset.field;
        if (!key) return;
        const value = readTarget(controls)[key];
        const changes = { ...(shared ? edits.sharedTarget : edits.fixtureTargets[id]) };
        if (value === (changes[key] ?? base[key])) return;
        if (value === base[key]) delete changes[key];
        else changes[key] = value;
        if (shared) edits.sharedTarget = Object.keys(changes).length ? changes : undefined;
        else if (Object.keys(changes).length) edits.fixtureTargets[id] = changes;
        else delete edits.fixtureTargets[id];
        quickChanges.set(profile.id, edits);
        quickButtons(profile);
        applyQuickProfile(profile, shared ? undefined : id);
      };
      controls.addEventListener("input", update);
      controls.addEventListener("change", update);
      host.replaceChildren(controls);
    }
    quickButtons(profile);
  }
  element("ledProfileFixture").onchange = ({ target }) => {
    quickFixture = target.value;
    renderQuickEditor();
  };
  element("ledProfileCopyName").oninput = ({ target }) => {
    const profile = quickProfile();
    quickChanges.set(profile.id, { ...quickDraft(profile), name: target.value });
  };
  element("ledProfileReset").onclick = () => {
    quickChanges.delete(quickId);
    renderQuickEditor();
    const profile = quickProfile();
    if (profile) applyQuickProfile(profile);
  };
  async function quickAction(action) {
    const profile = quickProfile();
    if (!profile || quickBusy) return;
    quickBusy = true;
    quickButtons(profile);
    quickStatus.textContent = "";
    try {
      await action(profile, quickDraft(profile));
    } catch (error) {
      quickStatus.textContent = quickError(error);
    } finally {
      quickBusy = false;
      renderQuickEditor();
    }
  }
  element("ledProfileSave").onclick = () =>
    void quickAction(async (profile, changes) => {
      ++quickRevision;
      const name = profile.public ? element("ledProfileCopyName").value.trim() : profile.name;
      if (!name) throw new Error("Enter a name for the profile.");
      const sharedTarget = { ...profile.sharedTarget, ...changes.sharedTarget };
      const fixtureTargets = profile.public
        ? Object.fromEntries(quickTarget(profile).map(({ id }) => [id, sharedTarget]))
        : Object.fromEntries(
            Object.entries(profile.fixtureTargets).map(([id, target]) => [
              id,
              { ...target, ...changes.fixtureTargets[id] },
            ]),
          );
      const { profile: saved } = await ui.request("/lighting-profiles", {
        method: "POST",
        body: JSON.stringify({
          ...profile,
          id: profile.public ? "custom-" + globalThis.GrobyRandomId() : profile.id,
          name,
          sharedTarget,
          fixtureTargets,
        }),
      });
      quickChanges.delete(profile.id);
      quickId = saved.id;
      await load();
      quickStatus.textContent = `${saved.name} saved.`;
    });
  window.addEventListener("ravelink:led-target", ({ detail }) => {
    if (JSON.stringify(quickScope) !== JSON.stringify(detail.fixtureIds)) {
      ++quickRevision;
      liveProfile.cancel();
      quickStatus.textContent = "";
    }
    quickScope = detail.fixtureIds;
    if (
      quickScope?.length === 1 &&
      Object.hasOwn(quickProfile()?.fixtureTargets || {}, quickScope[0])
    )
      quickFixture = quickScope[0];
    renderQuickEditor();
  });
  window.addEventListener("ravelink:open-light-profile", ({ detail }) => {
    if (!profiles.some(({ id }) => id === detail)) return;
    selectedId = detail;
    editorDirty = false;
    populateSelect();
    render();
  });
  window.addEventListener("ravelink:open-quick-profiles", () => {
    load().catch((error) => {
      quickStatus.textContent = error.message;
    });
  });

  async function load() {
    const result = await ui.request("/lighting-profiles");
    scopedApply = result.capabilities?.scopedApply === true;
    profiles = result.profiles || [];
    if (selectedId && !profiles.some((row) => row.id === selectedId)) selectedId = "";
    populateSelect();
    renderQuickBar();
    renderQuickEditor();
    if (!editorDirty) render();
  }

  function draft() {
    const existing = activeProfile();
    const name = element("lightingProfileName").value.trim();
    const fixtureTargets = { ...existing?.fixtureTargets };
    for (const [id, row] of fixtureEditors) {
      if (row.route.checked) fixtureTargets[id] = readTarget(row.controls);
      else delete fixtureTargets[id];
    }
    return {
      id: existing?.public ? "custom-" + slug(name) : existing?.id || slug(name),
      name,
      isDefault: element("lightingProfileDefault").checked,
      strategy: element("lightingProfileStrategy").value,
      sharedTarget: readTarget(
        element("sharedLightingTarget").querySelector(".profileTargetControls"),
      ),
      fixtureTargets,
    };
  }

  element("lightingProfileSelect").onchange = (event) => {
    selectedId = event.target.value;
    editorDirty = false;
    render();
  };
  element("lightingProfileStrategy").onchange = setStrategyVisibility;
  element("newLightingProfile").onclick = () => {
    selectedId = "";
    editorDirty = false;
    populateSelect();
    render();
  };
  const profilePanel = element("lightingProfileName").closest('[data-studio-panel="profiles"]');
  window.addEventListener("ravelink:fixtures-changed", () => {
    renderQuickBar();
    renderQuickEditor();
    if (!editorDirty) render();
  });
  profilePanel.addEventListener("input", () => {
    editorDirty = true;
  });
  profilePanel.addEventListener("change", () => {
    editorDirty = true;
  });
  element("saveLightingProfile").onclick = async () => {
    try {
      const payload = draft();
      if (!payload.name) throw new Error("Give this profile a name first.");
      if (!Object.keys(payload.fixtureTargets).length)
        throw new Error("Add at least one fixture to this profile.");
      const result = await ui.request("/lighting-profiles", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      selectedId = result.profile.id;
      editorDirty = false;
      await load();
      ui.showResult(
        "lightingProfileResult",
        "Profile saved. Its routed fixtures and white/color modes are ready.",
      );
    } catch (error) {
      ui.showResult("lightingProfileResult", error.message, true);
    }
  };
  element("applyLightingProfile").onclick = async () => {
    try {
      if (!selectedId) throw new Error("Save or select a profile first.");
      const result = await ui.request(
        `/lighting-profiles/${encodeURIComponent(selectedId)}/apply`,
        { method: "POST", body: "{}" },
      );
      ui.showResult(
        "lightingProfileResult",
        `Applied ${activeProfile()?.name || "profile"}: ${result.sent} sent, ${result.skipped} skipped, ${result.failed} failed.`,
      );
    } catch (error) {
      ui.showResult("lightingProfileResult", error.message, true);
    }
  };
  element("applyDefaultLightingProfile").onclick = async () => {
    try {
      const result = await ui.request("/lighting-profiles/default/apply", {
        method: "POST",
        body: "{}",
      });
      ui.showResult(
        "lightingProfileResult",
        `Default profile applied to ${result.sent} fixture${result.sent === 1 ? "" : "s"}.`,
      );
    } catch (error) {
      ui.showResult("lightingProfileResult", error.message, true);
    }
  };
  element("deleteLightingProfile").onclick = async () => {
    const profile = activeProfile();
    if (!profile || !confirm(`Delete lighting profile ${profile.name}?`)) return;
    try {
      await ui.request(`/lighting-profiles/${encodeURIComponent(profile.id)}`, {
        method: "DELETE",
      });
      selectedId = "";
      await load();
      ui.showResult("lightingProfileResult", "Profile deleted.");
    } catch (error) {
      ui.showResult("lightingProfileResult", error.message, true);
    }
  };

  const lightTabs = [...document.querySelectorAll("[data-light-tab]")];
  const loadLab = (noticeId) => {
    labLoader ||= import("/lighting-lab.js").then((module) => module.initLightingLab());
    labLoader
      .then((lab) => lab.load())
      .catch((error) => {
        labLoader = null;
        element(noticeId).textContent = error.message;
      });
  };
  document.querySelector('[data-viewer-section="timing"]').addEventListener("click", () => {
    loadLab("lightingLabNotice");
  });
  const workspaceHelp = {
    control: "Choose a light or room, then set its power, color or brightness.",
    viewer:
      "Viewer controls: enable Rave, choose which lights viewers can use, and set command permissions. Connect the Channel Points reward through Twitch Integration.",
    music:
      "Choose a look in Play. Song triggers live in Automation; calibration and room setup are in Audio & lights.",
    commands:
      "Light commands: copy instructions for viewers based on your saved routes and permissions.",
  };
  lightTabs.forEach((button, index) => {
    const key = button.dataset.lightTab;
    button.id = "light-tab-" + key;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", "light-panel-" + key);
    button.setAttribute("aria-selected", String(index === 0));
    button.tabIndex = index === 0 ? 0 : -1;
    const panel = document.querySelector(`[data-light-panel="${key}"]`);
    panel.id = "light-panel-" + key;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", button.id);
    button.addEventListener("keydown", (event) => {
      const next = {
        ArrowRight: (index + 1) % lightTabs.length,
        ArrowLeft: (index + lightTabs.length - 1) % lightTabs.length,
        Home: 0,
        End: lightTabs.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      lightTabs[next].focus();
      lightTabs[next].click();
    });
    button.addEventListener("click", () => {
      const rail = button.parentElement;
      const railBounds = rail.getBoundingClientRect();
      const buttonBounds = button.getBoundingClientRect();
      if (buttonBounds.right > railBounds.right)
        rail.scrollLeft += buttonBounds.right - railBounds.right + 4;
      else if (buttonBounds.left < railBounds.left)
        rail.scrollLeft += buttonBounds.left - railBounds.left - 4;
      document.querySelectorAll("[data-light-tab]").forEach((row) => {
        row.classList.toggle("active", row === button);
        row.setAttribute("aria-selected", String(row === button));
        row.tabIndex = row === button ? 0 : -1;
      });
      element("lightWorkspaceHelp").textContent = workspaceHelp[key] || "";
      element("lightWorkspaceHelp").hidden = [
        "control",
        "music",
        "viewer",
        "profiles",
        "fixtures",
      ].includes(key);
      document.querySelectorAll("[data-light-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.lightPanel !== button.dataset.lightTab;
      });
      if (button.dataset.lightTab === "profiles")
        load().catch((error) => ui.showResult("lightingProfileResult", error.message, true));
      if (key === "commands") loadLab("lightingDiagnosticsNotice");
    });
  });
  populateSelect();
  render();
  void load().catch((error) => {
    element("lightingProfileQuickStatus").textContent = error.message;
  });
})();
