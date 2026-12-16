import { renderViewerGroups } from "./viewer-fixture-groups.js";
import { initViewerRave } from "./viewer-rave.js";
import { initViewerMusicBehavior } from "./viewer-music-behavior.js";
import { initAnimatedEffectCards } from "./animated-effect-cards.js";
import { liveLightSettings } from "./live-light-settings.js";
import "./browser-random-id.js";
/**
 * Twitch light program.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#lighting-and-dynamic-effects
 */
export function initTwitchLightProgram({
  request,
  initialState,
  initialEffectState = null,
  getFixtures,
  changed = () => {},
}) {
  const $ = (id) => document.getElementById(id);
  const viewerRave = initViewerRave({ request, getFixtures });
  const viewerMusicBehavior = initViewerMusicBehavior(request);
  let section = "groups";
  for (const button of document.querySelectorAll("[data-viewer-section]")) {
    button.onclick = () => {
      section = button.dataset.viewerSection;
      $("saveTwitchProgram").hidden = section !== "groups";
      $("saveTwitchProgram").disabled = !state?.ok;
      $("refreshTwitchProgram").hidden = section === "timing";
      document
        .querySelectorAll("[data-viewer-section]")
        .forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
      document.querySelectorAll("[data-viewer-pane]").forEach((pane) => {
        pane.hidden = pane.dataset.viewerPane !== button.dataset.viewerSection;
      });
      if (section === "effects") void loadEffects();
      if (section === "timing") void viewerMusicBehavior.load();
    };
  }
  document.querySelector('[data-light-tab="viewer"]')?.addEventListener("click", () => {
    if (section === "effects") void loadEffects();
  });
  $("viewerColorsEnabled").onchange = () => {
    $("twitchRoutingMode").value = $("viewerColorsEnabled").checked ? "assignments" : "off";
    saveSetting("twitchRoutingMode");
  };
  $("parserDefaultBrightness").oninput = () => {
    $("viewerBrightnessValue").value = $("parserDefaultBrightness").value + "%";
  };
  let state = initialState,
    draftRules = [],
    busy = false,
    selectedGroup = "active-fixtures",
    effectState = initialEffectState;
  const notice = (text) => {
    $("twitchProgramNotice").textContent = text;
  };
  const markDirty = () => notice("Unsaved changes");
  const routing = liveLightSettings({
    request,
    path: "/twitch/lights",
    read: () => state,
    accept: (result) => {
      state = result;
      changed(structuredClone(state.rules));
    },
    report: notice,
    project: ({ revision, mode, parser, teaching, rules }) =>
      structuredClone({ revision, mode, parser, teaching, rules }),
    settled(value, error) {
      if (error && value?.ok) reflectSettings(value);
      notice(error ? `Could not save setting. ${error}` : "Setting saved.");
    },
  });
  const preferences = {
    twitchRoutingMode: [null, "mode"],
    parserFuzzy: ["parser", "allowFuzzy"],
    parserDescriptors: ["parser", "allowDescriptors"],
    parserDefaultBrightness: ["parser", "defaultBrightness"],
    teachColorPreview: ["teaching", "preview"],
    teachColorChatSuccess: ["teaching", "chatSuccess"],
    teachColorChatFailure: ["teaching", "chatFailure"],
  };
  function saveSetting(id) {
    const node = $(id);
    const [section, key] = preferences[id];
    const value =
      node.type === "checkbox"
        ? node.checked
        : id === "parserDefaultBrightness"
          ? Number(node.value)
          : node.value;
    void routing.update((draft) => {
      (section ? draft[section] : draft)[key] = value;
    });
  }
  const effectNotice = (message) => {
    $("twitchEffectsNotice").textContent = message;
  };
  const effects = liveLightSettings({
    request,
    path: "/twitch/light-effects",
    read: () => effectState,
    accept: (result) => {
      effectState = result;
      renderCommandSuggestions(result);
    },
    report: effectNotice,
    project: ({ revision, enabled, returnEffect, fixtureIds, prefixes, enabledEffects }) =>
      structuredClone({ revision, enabled, returnEffect, fixtureIds, prefixes, enabledEffects }),
    settled(value, error) {
      if (error) renderEffects(value);
      renderEffectRouteSummary();
      void viewerRave.refresh();
      effectNotice(error ? `Could not save setting. ${error}` : "Effect permissions saved.");
    },
  });
  const membership = (list, id, enabled) =>
    enabled ? [...new Set([...list, id])] : list.filter((value) => value !== id);
  const selectedEffectsFixtures = () =>
    [...$("twitchEffectFixtures").querySelectorAll("[data-effect-fixture-id]:checked")].map(
      (item) => item.dataset.effectFixtureId,
    );
  const effectCards = initAnimatedEffectCards({
    request,
    getFixtures,
    fixtureIds: selectedEffectsFixtures,
    flushPermissions: effects.idle,
    markDirty: (id, enabled) =>
      effects.update((draft) => {
        draft.enabledEffects = membership(draft.enabledEffects, id, enabled);
      }),
  });

  function normalizedRules(rules = []) {
    const claimed = new Set(),
      activeIds = [],
      groups = [];
    for (const row of rules) {
      const unique = row.fixtureIds.filter((id) => !claimed.has(id) && (claimed.add(id), true));
      if (!row.prefix) activeIds.push(...unique);
      else groups.push({ ...structuredClone(row), fixtureIds: unique });
    }
    const activeRules = rules.filter((row) => !row.prefix);
    return [
      {
        id: "active-fixtures",
        name: "Active Fixtures",
        prefix: "",
        enabled: !activeRules.length || activeRules.some((row) => row.enabled),
        fixtureIds: activeIds,
      },
      ...groups,
    ];
  }
  function allFixtures() {
    const fixtures = getFixtures(),
      known = new Set(fixtures.map((row) => row.id));
    const missing = draftRules
      .flatMap((row) => row.fixtureIds)
      .filter((id) => !known.has(id))
      .map((id) => ({ id, missing: true }));
    return [...fixtures, ...missing];
  }
  function renderEffectRouteSummary() {
    const output = $("twitchEffectRouteSummary");
    if (!output) return;
    const allowed = effectState?.fixtureIds || [],
      prefixes = effectState?.prefixes || {};
    const prefixed = allowed.filter((id) => prefixes[id]);
    output.textContent = `${allowed.length} IN DEFAULT ALL-FIXTURE ROUTE // ${prefixed.length} ALSO HAVE SUBSET PREFIXES // INDEPENDENT FROM NORMAL COLOR ROUTING.`;
    output.className = "notice";
  }
  function renderEffectFixtures() {
    const container = $("twitchEffectFixtures");
    if (!container) return;
    const selected = new Set(effectState?.fixtureIds || []),
      prefixes = effectState?.prefixes || {};
    const rows = getFixtures().filter(
      (row) =>
        row.enabled !== false &&
        row.twitchEnabled === true &&
        ["hue", "wiz", "govee", "wled"].includes(String(row.brand).toLowerCase()),
    );
    container.replaceChildren(
      ...rows.map((row) => {
        const card = document.createElement("article");
        card.className = "effectFixtureRoute";
        const label = document.createElement("label");
        label.className = "switchLabel";
        label.title = `Allow ${row.name || row.id} to run dynamic Twitch effects.`;
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = selected.has(row.id);
        input.dataset.effectFixtureId = row.id;
        const slider = document.createElement("span");
        slider.className = "toggleSwitch";
        slider.setAttribute("aria-hidden", "true");
        const text = document.createElement("span");
        text.textContent = `${row.name || row.id} // ${String(row.brand).toUpperCase()}`;
        label.append(input, slider, text);
        const prefixLabel = document.createElement("label");
        prefixLabel.className = "switchLabel effectPrefixSwitch";
        prefixLabel.title = "Require this prefix for dynamic commands targeting the fixture.";
        const prefixToggle = document.createElement("input");
        prefixToggle.type = "checkbox";
        prefixToggle.checked = Boolean(prefixes[row.id]);
        prefixToggle.dataset.effectPrefixToggle = row.id;
        const prefixSlider = document.createElement("span");
        prefixSlider.className = "toggleSwitch";
        prefixSlider.setAttribute("aria-hidden", "true");
        const prefixText = document.createElement("span");
        prefixText.textContent = "REQUIRE PREFIX";
        prefixLabel.append(prefixToggle, prefixSlider, prefixText);
        const prefixField = document.createElement("label");
        prefixField.className = "effectPrefixField";
        prefixField.append(document.createTextNode("PREFIX"));
        const prefixInput = document.createElement("input");
        prefixInput.value = prefixes[row.id] || "";
        prefixInput.maxLength = 32;
        prefixInput.placeholder = "desk";
        prefixInput.dataset.effectPrefixInput = row.id;
        prefixInput.setAttribute("aria-label", `${row.name || row.id} dynamic prefix`);
        prefixField.append(prefixInput);
        const sync = () => {
          prefixToggle.disabled = !input.checked;
          prefixField.hidden = !input.checked || !prefixToggle.checked;
          if (!prefixToggle.checked) prefixInput.value = "";
        };
        input.onchange = () => {
          if (!input.checked) prefixToggle.checked = false;
          sync();
          const enabled = input.checked;
          void effects.update((draft) => {
            draft.fixtureIds = membership(draft.fixtureIds, row.id, enabled);
            if (!enabled) delete draft.prefixes[row.id];
          });
          effectCards.refreshTargets?.();
        };
        prefixToggle.onchange = () => {
          sync();
          if (prefixToggle.checked) {
            const name = (row.name || row.id)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-+|-+$/g, "");
            prefixInput.value = (
              /^[a-z]/.test(name) && name !== "all" ? name : "light-" + name
            ).slice(0, 32);
            prefixInput.focus();
            prefixInput.select();
          }
          persistPrefix();
        };
        function persistPrefix() {
          const value = prefixToggle.checked ? prefixInput.value.trim().toLowerCase() : "";
          if (prefixToggle.checked && (value === "all" || !/^[a-z][a-z0-9_-]{0,31}$/.test(value))) {
            effectNotice(
              "Use a prefix starting with a letter. Letters, digits, underscores and hyphens are allowed.",
            );
            return;
          }
          void effects.update((draft) => {
            if (value && draft.fixtureIds.includes(row.id)) draft.prefixes[row.id] = value;
            else delete draft.prefixes[row.id];
          });
        }
        prefixInput.onchange = persistPrefix;
        prefixInput.onkeydown = (event) => {
          if (event.key === "Enter") prefixInput.blur();
        };
        sync();
        card.append(label, prefixLabel, prefixField);
        return card;
      }),
    );
    if (!rows.length) {
      const empty = document.createElement("span");
      empty.className = "emptyDropZone";
      empty.textContent = "NO TWITCH-ENABLED FIXTURES";
      container.append(empty);
    }
    renderEffectRouteSummary();
    effectCards.refreshTargets?.();
  }
  function renderCommandSuggestions(value) {
    const enabled = new Set(value.enabledEffects);
    $("viewerAnimationCommands").replaceChildren(
      ...(value.effects || [])
        .filter((entry) => value.enabled && entry.animation && enabled.has(entry.id))
        .map((entry) => new Option(entry.name, "!" + entry.command)),
    );
  }
  function renderEffects(value) {
    if (!value?.ok) return;
    effectState = value;
    $("twitchEffectsEnabled").checked = value.enabled === true;
    $("twitchEffectsReturn").checked = value.returnEffect === true;
    renderEffectFixtures();
    effectCards.render(value);
    renderCommandSuggestions(value);
  }
  async function loadEffects() {
    try {
      await effects.idle();
      const value = await request("/twitch/light-effects");
      if (!effects.pending() && value.revision >= (effectState?.revision ?? 0))
        renderEffects(value);
    } catch (error) {
      $("twitchEffectsNotice").textContent = error.message;
    }
  }
  function moveFixture(id, destination) {
    if (!id) return;
    draftRules.forEach((row) => {
      row.fixtureIds = row.fixtureIds.filter((value) => value !== id);
    });
    if (destination !== "available")
      draftRules.find((row) => row.id === destination)?.fixtureIds.push(id);
    selectedGroup ||= "active-fixtures";
    renderBoard();
    markDirty();
  }
  function groupControls(rule, active = false) {
    const controls = document.createElement("div");
    controls.className = "fixtureZoneSettings";
    const enabled = document.createElement("label"),
      check = document.createElement("input");
    enabled.className = "checkLabel";
    enabled.title = "Include this fixture group when Twitch color commands are routed.";
    check.type = "checkbox";
    check.checked = rule.enabled;
    check.onchange = () => {
      const checked = check.checked;
      const matches = (row) => row.id === rule.id || (active && !row.prefix);
      rule.enabled = checked;
      if (!state?.rules.some(matches)) {
        markDirty();
        return;
      }
      void routing
        .update((draft) => {
          for (const row of draft.rules.filter(matches)) row.enabled = checked;
        })
        .then((error) => {
          if (error && rule.enabled === checked) {
            rule.enabled = state.rules.some((row) => matches(row) && row.enabled);
            check.checked = rule.enabled;
          }
        });
    };
    enabled.append(check, document.createTextNode(" Enabled"));
    controls.append(enabled);
    if (!active) {
      const nameLabel = document.createElement("label");
      nameLabel.className = "fixtureZoneField";
      nameLabel.append(document.createTextNode("Name"));
      const name = document.createElement("input");
      name.value = rule.name;
      name.maxLength = 64;
      name.setAttribute("aria-label", "Group name");
      name.oninput = () => {
        rule.name = name.value;
        markDirty();
      };
      nameLabel.append(name);
      const prefixLabel = document.createElement("label");
      prefixLabel.className = "fixtureZoneField";
      prefixLabel.append(document.createTextNode("Command prefix"));
      const prefix = document.createElement("input");
      prefix.value = rule.prefix;
      prefix.maxLength = 32;
      prefix.placeholder = "prefix";
      prefix.setAttribute("aria-label", "Group prefix");
      prefix.oninput = () => {
        rule.prefix = prefix.value.trim().toLowerCase();
        markDirty();
      };
      prefixLabel.append(prefix);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "danger iconButton";
      remove.textContent = "×";
      remove.setAttribute("aria-label", "Delete group");
      remove.title = "Delete group";
      remove.onclick = (event) => {
        event.stopPropagation();
        if (!confirm(`Delete ${rule.name || "this group"}? Its fixtures will become available.`))
          return;
        draftRules = draftRules.filter((row) => row.id !== rule.id);
        renderBoard();
        markDirty();
      };
      controls.prepend(nameLabel, prefixLabel);
      controls.append(remove);
    }
    controls.onclick = (event) => event.stopPropagation();
    return controls;
  }
  function renderBoard() {
    renderViewerGroups({
      host: $("twitchFixtureBoard"),
      rules: draftRules,
      fixtures: allFixtures(),
      selected: selectedGroup,
      choose: (id) => {
        selectedGroup = id;
        renderBoard();
      },
      controls: groupControls,
      move: moveFixture,
    });
  }
  function reflectSettings(state) {
    $("twitchRoutingMode").value = state.mode === "off" ? "off" : "assignments";
    $("viewerColorsEnabled").checked = state.mode !== "off";
    $("parserFuzzy").checked = state.parser.allowFuzzy;
    $("parserDescriptors").checked = state.parser.allowDescriptors;
    $("parserDefaultBrightness").value = state.parser.defaultBrightness;
    $("viewerBrightnessValue").value = state.parser.defaultBrightness + "%";
    $("teachColorPreview").checked = state.teaching?.preview !== false;
    $("teachColorChatSuccess").checked = state.teaching?.chatSuccess === true;
    $("teachColorChatFailure").checked = state.teaching?.chatFailure === true;
  }
  function accept(value) {
    state = value;
    $("twitchProgramControls").disabled = false;
    $("saveTwitchProgram").disabled = busy;
    draftRules = normalizedRules(state.rules);
    reflectSettings(state);
    selectedGroup ||= "active-fixtures";
    renderBoard();
    changed(structuredClone(state.rules));
  }
  function payloadRules() {
    return draftRules
      .filter((row) => row.id !== "active-fixtures" || row.fixtureIds.length)
      .map((row) => ({
        ...row,
        name: row.id === "active-fixtures" ? "Active Fixtures" : row.name.trim(),
        prefix: row.id === "active-fixtures" ? "" : row.prefix.trim().toLowerCase(),
        fixtureIds: [...row.fixtureIds],
      }));
  }
  function dirty() {
    if (!state?.ok) return false;
    const original = normalizedRules(state.rules).filter(
      (row) => row.id !== "active-fixtures" || row.fixtureIds.length,
    );
    return (
      JSON.stringify(payloadRules()) !== JSON.stringify(original) ||
      $("twitchRoutingMode").value !== state.mode ||
      $("parserFuzzy").checked !== state.parser.allowFuzzy ||
      $("parserDescriptors").checked !== state.parser.allowDescriptors ||
      Number($("parserDefaultBrightness").value) !== state.parser.defaultBrightness ||
      $("teachColorPreview").checked !== (state.teaching?.preview !== false) ||
      $("teachColorChatSuccess").checked !== (state.teaching?.chatSuccess === true) ||
      $("teachColorChatFailure").checked !== (state.teaching?.chatFailure === true)
    );
  }
  async function save() {
    await routing.idle();
    if (!state?.ok) return;
    if (busy) return;
    const rules = payloadRules();
    if (rules.some((row) => !row.name || (row.id !== "active-fixtures" && !row.prefix))) {
      notice("Every created group needs a name and prefix.");
      return;
    }
    const payload = {
      revision: state.revision,
      mode: $("twitchRoutingMode").value,
      parser: {
        allowFuzzy: $("parserFuzzy").checked,
        allowDescriptors: $("parserDescriptors").checked,
        defaultBrightness: Number($("parserDefaultBrightness").value),
      },
      teaching: {
        preview: $("teachColorPreview").checked,
        chatSuccess: $("teachColorChatSuccess").checked,
        chatFailure: $("teachColorChatFailure").checked,
      },
      rules,
    };
    busy = true;
    $("saveTwitchProgram").disabled = true;
    $("twitchProgramControls").disabled = true;
    try {
      const result = await request("/twitch/lights", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      accept(result);
      notice(
        result.mode === "assignments"
          ? "Fixture assignments saved. Redemption colors will be sent only to these active fixtures and prefix groups."
          : "Channel-point lighting is off.",
      );
    } catch (error) {
      notice(
        error.message === "twitch_routing_conflict"
          ? "The program changed in another window. Refresh before saving."
          : error.message,
      );
    } finally {
      busy = false;
      $("saveTwitchProgram").disabled = false;
      $("twitchProgramControls").disabled = false;
    }
  }
  $("addTwitchFixtureGroup").onclick = () => {
    draftRules.push({
      id: globalThis.GrobyRandomId(),
      name: "New group",
      prefix: "",
      enabled: true,
      fixtureIds: [],
    });
    selectedGroup = draftRules.at(-1).id;
    renderBoard();
    markDirty();
  };
  for (const id of [
    "twitchRoutingMode",
    "parserFuzzy",
    "parserDescriptors",
    "parserDefaultBrightness",
    "teachColorPreview",
    "teachColorChatSuccess",
    "teachColorChatFailure",
  ])
    $(id).addEventListener("change", () => saveSetting(id));
  $("saveTwitchProgram").onclick = save;
  for (const [id, key] of [
    ["twitchEffectsEnabled", "enabled"],
    ["twitchEffectsReturn", "returnEffect"],
  ]) {
    $(id).onchange = ({ target }) => {
      const checked = target.checked;
      void effects.update((draft) => {
        draft[key] = checked;
      });
    };
  }
  $("refreshTwitchProgram").onclick = async () => {
    if (section === "rave") {
      await viewerRave.refresh();
      return;
    }
    if (section === "effects") {
      await loadEffects();
      return;
    }
    if (dirty() && !confirm("Discard unsaved Twitch fixture layout edits?")) return;
    try {
      await routing.idle();
      accept(await request("/twitch/lights"));
      notice("Program refreshed.");
    } catch (error) {
      notice(error.message);
    }
  };
  $("previewTwitchColor").onclick = async () => {
    try {
      const result = await request("/twitch/lights/preview", {
        method: "POST",
        body: JSON.stringify({ text: $("twitchColorExample").value }),
      });
      const swatch = $("twitchPreviewSwatch");
      swatch.hidden = !/^#[0-9a-f]{6}$/i.test(result.hex);
      swatch.style.backgroundColor = swatch.hidden ? "" : result.hex;
      const staticLabel =
        result.directiveType === "power"
          ? result.power
            ? "Power on"
            : "Power off"
          : `${result.hex || "Brightness only"} // ${result.brightnessPercent}%`;
      $("twitchPreviewResult").textContent = result.effect
        ? `${result.animationName || String(result.effect).toUpperCase()}${result.speed && !result.animationName ? ` // ${String(result.speed).toUpperCase()}` : ""} // ${result.targets.length} effect targets\n${result.targets.join(", ")}`
        : `${staticLabel} // ${result.targets.length} targets, ${result.skippedTargets} skipped\n${result.targets.join(", ")}${dirty() ? "\nSaved program preview; unsaved edits are not applied." : ""}`;
    } catch (error) {
      $("twitchPreviewSwatch").hidden = true;
      $("twitchPreviewResult").textContent = window.RaveLinkCoreUi.viewerCommandError(
        error.message,
      );
    }
  };
  if (state?.ok) accept(state);
  else {
    notice("Add a light and enable viewer access in Fixtures to configure color groups.");
    $("twitchProgramControls").disabled = true;
    $("saveTwitchProgram").disabled = true;
  }
  if (effectState?.ok) renderEffects(effectState);
  else void loadEffects();
  return {
    refreshFixtures: () => {
      renderBoard();
      if (!effects.pending()) renderEffectFixtures();
    },
  };
}
