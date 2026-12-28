/**
 * Core.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#request-security-and-the-feature-ui-relay
 */
const byId = (id) => document.getElementById(id);
let fixtures = [];
let fixtureConnectivity = new Map();
let fixtureTestState = new Map();
let fixtureGroups = [];
let ledGroups = [];
let manualLightIds = null;
let fixtureRequest = 0;
let fixtureResponse = 0;
let lightCommandRevision = 0;
let editingFixture;
const fixtureAssignmentPending = new Set();
let twitchProgramUi;
let songRequestAvailable = false;
window.RaveLinkCoreUi = {
  request: (...args) => request(...args),
  fixtures: () => fixtures.slice(),
  fixtureGroups: () =>
    fixtureGroups.filter(({ enabled, fixtureIds }) => enabled !== false && fixtureIds?.length),
  setLedGroups: (groups) => {
    ledGroups = groups;
    renderLightTargets();
  },
  setLedSelection: (ids) => {
    manualLightIds = ids;
    ++lightCommandRevision;
    directLight.cancel();
    applyLightingReadiness();
  },
  refreshFixtures: () => loadFixtures(),
  showResult: (...args) => showResult(...args),
  viewerCommandError: (message) =>
    ({
      "unknown color":
        "Unknown viewer command. Try a color or choose an animation from the suggestions.",
      dynamic_light_effects_disabled:
        "Turn on dynamic commands in Viewer Controls → Animated effects.",
      dynamic_effect_type_disabled: "Enable Allow viewers for this look under Animated effects.",
      no_effect_enabled_fixtures_matched: "Choose fixtures for this route under Animated effects.",
      viewer_animation_not_found: "Animation not found. Choose an animation from the suggestions.",
    })[message] || message,
  applyLightTemperature: (kelvin) => queueDirectLight("white", kelvin),
};
async function request(path, options = {}) {
  const headers = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {}),
  };
  const response = await fetch(path, { ...options, headers });
  const body = await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }));
  if (!response.ok || body.ok === false) throw new Error(body.error || `HTTP ${response.status}`);
  if (options.method && options.method !== "GET") {
    window.dispatchEvent(new Event("ravelink:setup-changed"));
    if (["/teach", "/twitch/lights", "/twitch/light-effects"].includes(path))
      window.dispatchEvent(new Event("ravelink:light-commands-changed"));
  }
  return body;
}
const { showResult, redactDisplayString } = globalThis.initCoreResults(byId);
function setUnavailable(element, unavailable, reason = "") {
  if (!element) return;
  element.disabled = Boolean(unavailable);
  element.title = unavailable ? reason : "";
  if (unavailable && reason) {
    element.dataset.tooltip = reason;
    element.dataset.tooltipUnavailable = "true";
  } else if (element.dataset.tooltipUnavailable === "true") {
    delete element.dataset.tooltip;
    delete element.dataset.tooltipUnavailable;
  }
  element.setAttribute("aria-disabled", unavailable ? "true" : "false");
}
function setStatus(id, text, tone = "") {
  const element = byId(id);
  element.textContent = text;
  element.className = `statusLine${tone ? ` ${tone}` : ""}`;
}
function configuredLightFixtures() {
  return fixtures.filter((row) => {
    const connectivity = fixtureConnectivity.get(row.id);
    return row.enabled !== false && connectivity?.configured === true;
  });
}
function applyLightingReadiness() {
  const ready = configuredLightFixtures();
  const canControl =
    manualLightIds === null
      ? ready.length > 0
      : ready.some(({ id }) => manualLightIds.includes(id));
  const setupReason =
    "Pair a Hue bridge or add a discovered WiZ or Govee fixture before controlling lights.";
  const directReason =
    manualLightIds === null ? setupReason : "Select at least one configured light.";
  const twitchReady = ready.some((row) => row.twitchEnabled === true);
  const twitchReason =
    "Add and enable at least one Twitch-controlled fixture before programming channel-point routing.";
  for (const element of [
    byId("colorText"),
    byId("colorPicker"),
    byId("brightness"),
    byId("applyColor"),
    byId("ledPowerOn"),
    byId("ledPowerOff"),
    byId("ledHue"),
    byId("ledKelvin"),
    ...document.querySelectorAll("[data-led-kelvin]"),
  ]) {
    setUnavailable(element, !canControl, directReason);
  }
  setUnavailable(byId("lightTarget"), ready.length === 0, setupReason);
  setUnavailable(byId("twitchProgramControls"), !twitchReady, twitchReason);
  setStatus(
    "lightStatus",
    canControl ? "READY" : manualLightIds === null ? "FIXTURE SETUP REQUIRED" : "SELECT LIGHTS",
    canControl ? "ok" : "warn",
  );
  byId("lightStatus").title = canControl ? "" : directReason;
  widgetSetup.updateReadiness();
}

const fixturePairing = globalThis.initFixturePairing({
  byId,
  request,
  fixtures: () => fixtures,
  refresh: loadFixtures,
  reveal: revealFixture,
  redact: redactDisplayString,
});

const huePairing = globalThis.initFixtureHuePairing({
  byId,
  request,
  showResult,
  redactDisplayString,
  fixtures: () => fixtures,
  fixturePairing,
  loadFixtures,
  setUnavailable,
});

function escapeHtml(value) {
  const entities = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return String(value ?? "").replace(/[&<>"']/g, (character) => entities[character]);
}

const themes = window.GrobyPresentationProfiles;

let themeEditRevision = 0;
const saveSharedTheme = createSharedThemeSaver(() => {
  byId("glowValue").title = "App colors are local; overlay theme sync could not be saved.";
});
function applyTheme(theme, persist = true) {
  const { accent, bg, surface, text, glow } = themes.twilight;
  const defaults = { accent, bg, surface, text, glow };
  const input = { ...defaults, ...(theme || {}) };
  input.surface = window.GrobyPresentationColors(input).surface;
  const value = persist ? input : window.GrobyRestorePresentationProfile(input);
  const fields = ["accent", "bg", "surface", "text", "glow"];
  const presetMatch = Object.values(themes).find((preset) =>
    fields.every((key) => preset[key] === value[key]),
  );
  value.secondary = window.GrobyPresentationColors({
    ...value,
    secondary: value.secondary ?? presetMatch?.secondary,
  }).secondary;
  const root = document.documentElement.style;
  for (const [key, color] of Object.entries(window.GrobyPresentationColors(value)))
    root.setProperty("--" + key, color);
  const chromeColor = document.querySelector('meta[name="theme-color"]');
  if (chromeColor) chromeColor.content = value.bg;
  window.dispatchEvent(new Event("groby:presentation-colors"));
  root.setProperty("--glow", String(value.glow / 100));
  byId("themeAccent").value = value.accent;
  byId("themeSecondary").value = value.secondary;
  byId("themeBg").value = value.bg;
  byId("themeSurface").value = value.surface;
  byId("themeText").value = value.text;
  byId("themeGlow").value = value.glow;
  byId("glowValue").value = `${value.glow}%`;
  document.querySelectorAll("[data-theme]").forEach((button) => {
    const preset = themes[button.dataset.theme];
    button.setAttribute(
      "aria-pressed",
      String([...fields, "secondary"].every((key) => preset[key] === value[key])),
    );
  });
  if (persist) {
    themeEditRevision++;
    localStorage.setItem("ravelink.hud.theme", JSON.stringify(value));
    saveSharedTheme(value);
  }
}

function customTheme() {
  return {
    accent: byId("themeAccent").value,
    secondary: byId("themeSecondary").value,
    bg: byId("themeBg").value,
    surface: byId("themeSurface").value,
    text: byId("themeText").value,
    glow: Number(byId("themeGlow").value),
  };
}

byId("themeButton").onclick = () => {
  byId("themePanel").hidden = !byId("themePanel").hidden;
};
byId("closeTheme").onclick = () => {
  byId("themePanel").hidden = true;
};
byId("resetTheme").onclick = () => applyTheme(themes.twilight);
document.querySelectorAll("[data-theme]").forEach((button) => {
  button.style.setProperty("--preset-accent", themes[button.dataset.theme].accent);
  button.style.setProperty("--preset-secondary", themes[button.dataset.theme].secondary);
  button.onclick = () => applyTheme(themes[button.dataset.theme]);
});
for (const id of [
  "themeAccent",
  "themeSecondary",
  "themeBg",
  "themeSurface",
  "themeText",
  "themeGlow",
])
  byId(id).oninput = () => applyTheme(customTheme());
try {
  applyTheme(JSON.parse(localStorage.getItem("ravelink.hud.theme")), false);
} catch {
  applyTheme(themes.twilight, false);
}
void (async () => {
  const started = themeEditRevision;
  try {
    const response = await fetch("/api/presentation/theme", {
        cache: "no-store",
      }),
      body = await response.json();
    if (!body.ok || started !== themeEditRevision) return;
    if (body.revision > 0) {
      applyTheme(body.theme, false);
      localStorage.setItem("ravelink.hud.theme", JSON.stringify(body.theme));
    } else saveSharedTheme(customTheme());
  } catch {}
})();
const developerMode = byId("developerMode");
developerMode.checked = localStorage.getItem("ravelink.hud.developerMode") === "true";
document.documentElement.dataset.developerMode = String(developerMode.checked);
developerMode.onchange = () => {
  localStorage.setItem("ravelink.hud.developerMode", String(developerMode.checked));
  document.documentElement.dataset.developerMode = String(developerMode.checked);
};

function clearFixtureForm() {
  window.RaveLinkHueSetup?.load();
  editingFixture = null;
  byId("fixtureEditorTitle").textContent = "Manual fixture setup";
  byId("fixtureId").readOnly = false;
  byId("fixtureId").value = "";
  byId("fixtureName").value = "";
  byId("fixtureZone").value = "";
  byId("fixtureLightId").value = "1";
  byId("fixtureIp").value = "";
  byId("fixtureBridgeIp").value = "";
  huePairing.syncHuePairButton();
  byId("fixtureEnabled").checked = true;
  byId("fixtureTwitch").checked = true;
  byId("showFixtureAddresses").checked = false;
  byId("fixtureIp").type = "password";
  byId("fixtureBridgeIp").type = "password";
  syncFixtureBrandUi();
}

function syncFixtureBrandUi() {
  const brand = byId("fixtureBrand").value;
  document
    .querySelectorAll("[data-fixture-brand]")
    .forEach((button) =>
      button.setAttribute("aria-pressed", String(button.dataset.fixtureBrand === brand)),
    );
  document.querySelectorAll("[data-fixture-brands]").forEach((field) => {
    field.hidden = !field.dataset.fixtureBrands.split(" ").includes(brand);
  });
  byId("fixtureActionResult").hidden = brand !== "hue" || !byId("fixtureActionResult").textContent;
  fixturePairing.activate(brand);
}
byId("fixtureBrand").addEventListener("change", syncFixtureBrandUi);
document.querySelectorAll("[data-fixture-brand]").forEach((button) =>
  button.addEventListener("click", () => {
    Object.assign(byId("fixtureBrand"), {
      value: button.dataset.fixtureBrand,
    }).dispatchEvent(new Event("change", { bubbles: true }));
  }),
);
syncFixtureBrandUi();
byId("showFixtureAddresses").onchange = () => {
  const type = byId("showFixtureAddresses").checked ? "text" : "password";
  byId("fixtureIp").type = type;
  byId("fixtureBridgeIp").type = type;
};

function renderFixtures() {
  byId("hueCount").textContent = String(fixtures.filter((row) => row.brand === "hue").length);
  byId("wizCount").textContent = String(fixtures.filter((row) => row.brand === "wiz").length);
  byId("fixtureRows").innerHTML = fixtures.length
    ? fixtures
        .map((row) => {
          const connectivity = fixtureConnectivity.get(row.id);
          const state = !row.enabled
            ? "DISABLED"
            : fixtureTestState.get(row.id)?.status ||
              String(
                connectivity?.status ||
                  (row.credentialsConfigured || row.deviceIpConfigured
                    ? "untested"
                    : "not_configured"),
              )
                .replaceAll("_", " ")
                .toUpperCase();
          const id = escapeHtml(row.id);
          const assignment = (key, label) =>
            `<label class="checkLabel"><input type="checkbox" data-fixture-assignment="${key}" ${row[key] ? "checked" : ""} ${fixtureAssignmentPending.has(row.id) ? "disabled" : ""}> ${label}</label>`;
          return `<tr data-fixture-row="${id}" tabindex="-1"><td><strong>${escapeHtml(row.name || row.id)}</strong><br><span class="sub">${id}</span></td><td>${escapeHtml(row.brand).toUpperCase()}${row.brand === "hue" ? `<br><span class="sub">${row.entertainmentConfigured ? "ENTERTAINMENT CONFIGURED" : "STANDARD CONTROL"}</span>` : ""}</td><td>${escapeHtml(row.zone || "-")}</td><td>${assignment("twitchEnabled", "Twitch control")}</td><td>${assignment("enabled", "Enabled")}<span class="sub">${escapeHtml(state)}</span></td><td><div class="actions compact" data-fixture-actions><button data-fixture-test="${id}">TEST</button><button data-fixture-edit="${id}">EDIT</button><button class="danger" data-fixture-delete="${id}">DELETE</button></div></td></tr>`;
        })
        .join("")
    : '<tr><td colspan="6">NO FIXTURES CONFIGURED</td></tr>';
  renderLightTargets();
  applyLightingReadiness();
  fixturePairing.refreshReplacement();
}

function fixtureTestFailure(error) {
  const messages = {
    hue_light_unreachable:
      "The bridge lists this light as unreachable. Check the light's power and test again.",
    hue_light_not_found:
      "The bridge responded, but this light ID no longer exists. Reconnect the Hue bridge to refresh its lights.",
    hue_lights_query_failed:
      "The Hue bridge did not return its light inventory. Check bridge power and network access, then test again.",
    hue_lights_transport_unavailable:
      "Hue networking is unavailable. Restart Groby’s Deck and check the local network connection.",
    wiz_probe_timeout:
      "The WiZ light did not answer. Confirm it is powered and on the same local network, then rediscover WiZ.",
    wiz_probe_failed:
      "The WiZ light could not be reached. Rediscover WiZ to refresh its saved address.",
    wiz_probe_transport_unavailable: "WiZ network probing is unavailable on this system.",
    govee_probe_timeout:
      "The Govee light did not answer. Enable LAN Control in Govee Home, confirm it is powered and on this network, then rediscover it.",
    govee_probe_failed: "The Govee light could not be reached over its local LAN API.",
    govee_probe_transport_unavailable: "Govee LAN probing is unavailable on this system.",
    fixture_secret_vault_unavailable:
      "Windows could not unlock this light’s address. Choose Recover saved addresses under Saved fixtures.",
    fixture_not_found: "This fixture is no longer saved. Refresh the fixture list.",
  };
  return (
    messages[error] ||
    `The fixture test failed (${String(error || "unknown error").replaceAll("_", " ")}). Check its pairing and network settings.`
  );
}

function renderLightTargets() {
  const select = byId("lightTarget");
  const current = select.value || "all";
  const brands = [
    ["brand:hue", "All Hue"],
    ["brand:wiz", "All WiZ"],
    ["brand:govee", "All Govee"],
    ...(fixtures.some(({ brand }) => brand === "wled") ? [["brand:wled", "All WLED"]] : []),
  ];
  const groups = [
    ...ledGroups.map(({ id, name }) => [`led-group:${id}`, name]),
    ...fixtureGroups
      .filter((row) => row.enabled !== false && row.fixtureIds?.length)
      .map((row) => [`group:${row.id}`, `Group: ${row.name}`]),
  ];
  const zones = [...new Set(fixtures.map((row) => row.zone).filter(Boolean))]
    .sort()
    .map((zone) => [`zone:${zone}`, zone]);
  const individual = fixtures.map((row) => [
    `fixture:${row.id}`,
    `${row.name || row.id} (${{ hue: "Hue", wiz: "WiZ", govee: "Govee", wled: "WLED" }[row.brand] || row.brand})`,
  ]);
  if (current.startsWith("group:") && !groups.some(([value]) => value === current))
    groups.push([current, "Group unavailable"]);
  select.replaceChildren(
    new Option("All lights", "all"),
    ...[
      ["Groups", groups],
      ["Zones", zones],
      ["Brands", brands],
      ["Lights", individual],
    ]
      .filter(([, entries]) => entries.length)
      .map(([label, entries]) => {
        const group = document.createElement("optgroup");
        group.label = label;
        group.append(...entries.map(([value, title]) => new Option(title, value)));
        return group;
      }),
  );
  select.value = current;
  if (!select.value) select.value = "all";
  twitchProgramUi?.refreshFixtures();
}

function revealFixture(id) {
  const row = byId("fixtureRows").querySelector(`[data-fixture-row="${CSS.escape(id)}"]`);
  if (!row) return;
  row.scrollIntoView({ block: "nearest" });
  row.focus({ preventScroll: true });
}

async function loadFixtures(changedIds = []) {
  for (const id of changedIds) fixtureTestState.delete(id);
  if (editingFixture && changedIds.includes(editingFixture.id)) clearFixtureForm();
  const sequence = ++fixtureRequest;
  const result = await request("/fixtures");
  if (sequence < fixtureResponse) return;
  fixtureResponse = sequence;
  byId("fixtureVaultWarning").hidden = !result.vaultUnavailable;
  acceptFixtureInventory(result.fixtures, result.connectivity);
}

byId("recoverFixtureVault").onclick = async function () {
  if (
    !confirm(
      "Retry both encrypted copies? If neither opens, Deck will archive them and start a new address vault. You will need to pair each light again and replace its saved fixture.",
    )
  )
    return;
  this.disabled = true;
  try {
    const result = await request("/fixtures/vault/recover", {
      method: "POST",
      body: JSON.stringify({ reset: true }),
    });
    await loadFixtures();
    showResult(
      "fixtureListResult",
      result.reset
        ? "Encrypted copies archived. Pair your lights and choose Replace saved fixture for each one."
        : "Recovered saved addresses. Test your lights.",
    );
  } catch (error) {
    showResult("fixtureListResult", fixturePairing.message(error), true);
  } finally {
    this.disabled = false;
  }
};

function acceptFixtureInventory(items = [], connectivity) {
  const changed = JSON.stringify(fixtures) !== JSON.stringify(items);
  fixtures = items;
  if (connectivity)
    fixtureConnectivity = new Map((connectivity.rows || []).map((row) => [row.id, row]));
  renderFixtures();
  if (changed) window.dispatchEvent(new Event("ravelink:fixtures-changed"));
}

byId("fixtureRows").onchange = async (event) => {
  const control = event.target.closest("[data-fixture-assignment]");
  if (!control) return;
  const row = control.closest("[data-fixture-row]");
  const id = row.dataset.fixtureRow;
  if (fixtureAssignmentPending.has(id)) return;
  fixtureAssignmentPending.add(id);
  const key = control.dataset.fixtureAssignment;
  const value = control.checked;
  row.querySelectorAll("[data-fixture-assignment]").forEach((input) => {
    input.disabled = true;
  });
  showResult("fixtureListResult", "Saving fixture setting…");
  try {
    const result = await request(`/fixtures/${encodeURIComponent(id)}/assignments`, {
      method: "PATCH",
      body: JSON.stringify({ [key]: value }),
    });
    fixtureAssignmentPending.delete(id);
    fixtureResponse = ++fixtureRequest;
    acceptFixtureInventory(fixtures.map((item) => (item.id === id ? result.fixture : item)));
    showResult(
      "fixtureListResult",
      `${result.fixture.name}: ${key === "enabled" ? "fixture" : "Twitch control"} ${value ? "enabled" : "disabled"}.`,
    );
    void loadFixtures().catch(() => {});
  } catch (error) {
    fixtureAssignmentPending.delete(id);
    renderFixtures();
    showResult("fixtureListResult", fixturePairing.message(error), true);
  }
};

byId("fixtureRows").onclick = async (event) => {
  const edit = event.target.closest("[data-fixture-edit]");
  const test = event.target.closest("[data-fixture-test]");
  const remove = event.target.closest("[data-fixture-delete]");
  if (test) {
    const id = test.dataset.fixtureTest;
    const tested = fixtures.find((row) => row.id === id);
    const isCurrent = () => fixtures.some((row) => row === tested);
    test.disabled = true;
    test.textContent = "TESTING";
    try {
      const result = await request(`/fixtures/${encodeURIComponent(id)}/test`, {
        method: "POST",
        body: "{}",
      });
      if (!isCurrent()) return;
      fixtureTestState.set(id, { status: "REACHABLE" });
      showResult(
        "fixtureListResult",
        `${result.fixture?.name || "Fixture"} responded successfully.`,
      );
    } catch (error) {
      if (!isCurrent()) return;
      fixtureTestState.set(id, {
        status: error.message === "fixture_secret_vault_unavailable" ? "LOCKED" : "UNREACHABLE",
      });
      showResult("fixtureListResult", fixtureTestFailure(error.message), true);
    } finally {
      test.disabled = false;
      test.textContent = "TEST";
    }
    renderFixtures();
  }
  if (edit) {
    const row = fixtures.find((item) => item.id === edit.dataset.fixtureEdit);
    if (!row) return;
    try {
      const detail = (await request(`/fixtures/${encodeURIComponent(row.id)}/edit`)).fixture;
      editingFixture = { id: detail.id, brand: detail.brand };
      byId("fixtureEditorTitle").textContent = `Edit ${redactDisplayString(detail.name)}`;
      window.RaveLinkHueSetup?.load(detail);
      byId("fixtureBrand").value = detail.brand;
      syncFixtureBrandUi();
      byId("fixtureId").value = detail.id;
      byId("fixtureId").readOnly = true;
      byId("fixtureName").value = detail.name || detail.id;
      byId("fixtureZone").value = detail.zone || "";
      byId("fixtureLightId").value = detail.lightId || 1;
      byId("fixtureIp").value = detail.ip || "";
      byId("fixtureBridgeIp").value = detail.bridgeIp || "";
      huePairing.syncHuePairButton();
      byId("fixtureEnabled").checked = detail.enabled !== false;
      byId("fixtureTwitch").checked = detail.twitchEnabled === true;
      byId("showFixtureAddresses").checked = false;
      byId("fixtureIp").type = "password";
      byId("fixtureBridgeIp").type = "password";
      byId("fixtureEditor").scrollIntoView({ block: "start" });
      byId("fixtureName").focus({ preventScroll: true });
    } catch (error) {
      showResult("fixtureListResult", error.message, true);
    }
  }
  if (remove && confirm(`Delete fixture ${remove.dataset.fixtureDelete}?`)) {
    try {
      await request(`/fixtures/${encodeURIComponent(remove.dataset.fixtureDelete)}`, {
        method: "DELETE",
      });
      await loadFixtures([remove.dataset.fixtureDelete]);
    } catch (error) {
      showResult("fixtureListResult", error.message, true);
    }
  }
};

byId("saveFixture").onclick = async () => {
  const brand = byId("fixtureBrand").value;
  if (editingFixture && editingFixture.brand !== brand) {
    showResult(
      "fixtureEditResult",
      "Select the fixture’s brand again to save, or clear the form to add a new fixture.",
      true,
    );
    return;
  }
  const save = byId("saveFixture");
  save.disabled = true;
  try {
    const result = await request("/fixtures", {
      method: "POST",
      body: JSON.stringify({
        id: byId("fixtureId").value,
        name: byId("fixtureName").value,
        brand,
        saveMode: editingFixture ? "edit" : "add",
        zone: byId("fixtureZone").value,
        lightId: Number(byId("fixtureLightId").value),
        ip: byId("fixtureIp").value,
        bridgeIp: byId("fixtureBridgeIp").value,
        enabled: byId("fixtureEnabled").checked,
        twitchEnabled: byId("fixtureTwitch").checked,
      }),
    });
    showResult("fixtureEditResult", `Saved ${result.fixture.name}.`);
    clearFixtureForm();
    try {
      await loadFixtures([result.fixture.id]);
      revealFixture(result.fixture.id);
    } catch {
      showResult("fixtureEditResult", "Fixture saved. Refresh the list to see the changes.");
    }
  } catch (error) {
    showResult("fixtureEditResult", fixturePairing.message(error), true);
  } finally {
    save.disabled = false;
  }
};
byId("clearFixture").onclick = clearFixtureForm;
byId("replaceFixtureFromForm").onclick = () => {
  const brand = byId("fixtureBrand").value;
  const hue = brand === "hue";
  const address = byId(hue ? "fixtureBridgeIp" : "fixtureIp");
  const ip = address.value.trim();
  const octets = ip.split(".");
  if (
    octets.length !== 4 ||
    octets.some((part) => !/^(?:0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255)
  ) {
    showResult(
      "fixtureEditResult",
      hue ? "Enter the paired Hue bridge’s IPv4 address." : "Enter the new light’s IPv4 address.",
      true,
    );
    address.focus();
    return;
  }
  const lightId = byId("fixtureLightId").valueAsNumber;
  if (hue && !(Number.isInteger(lightId) && lightId > 0)) {
    showResult("fixtureEditResult", "Enter the new Hue light’s numeric light ID.", true);
    byId("fixtureLightId").focus();
    return;
  }
  fixturePairing.chooseReplacement({
    kind: brand,
    label: hue ? `Hue light ${lightId} on the entered bridge` : "the device address you entered",
    async save(id) {
      const { fixture } = await request(`/fixtures/${encodeURIComponent(id)}/replace`, {
        method: "POST",
        body: JSON.stringify(hue ? { brand, bridgeIp: ip, lightId } : { brand, ip }),
      });
      clearFixtureForm();
      try {
        await loadFixtures([id]);
        showResult("fixtureListResult", `Replaced hardware for ${fixture.name}.`);
      } catch {
        showResult("fixtureListResult", "Hardware replaced. Refresh the list to see the changes.");
      }
    },
  });
};
byId("refreshFixtures").onclick = () =>
  loadFixtures().catch((error) => showResult("fixtureListResult", error.message, true));
byId("discoverWiz").onclick = () => fixturePairing.scan("wiz");
byId("discoverGovee").onclick = () => fixturePairing.scan("govee");
const directLight = globalThis.GrobyLiveInput(
  async (commands) => {
    for (const command of commands)
      if (command.selection === byId("lightTarget").value) await applyDirectLight(command);
  },
  {
    interval: 125,
    merge(previous, [next]) {
      if (previous[0].selection !== next.selection || ["on", "off", "color"].includes(next.mode))
        return [next];
      return [...previous.filter((command) => command.channel !== next.channel), next];
    },
  },
);
function queueDirectLight(mode = "color", kelvin) {
  if (manualLightIds?.length === 0) return;
  const channel =
    mode === "brightness"
      ? "brightness"
      : mode === "white" || mode === "liveColor"
        ? "color"
        : mode;
  directLight.push([
    {
      mode,
      channel,
      kelvin,
      selection: byId("lightTarget").value,
      fixtureIds: manualLightIds,
      text: byId("colorText").value || byId("colorPicker").value,
      level: `${byId("brightness").value}%`,
    },
  ]);
}
byId("lightTarget").addEventListener("change", directLight.cancel);
async function applyDirectLight({ mode, kelvin, selection, fixtureIds, text, level }) {
  const revision = ++lightCommandRevision;
  setStatus("lightStatus", "APPLYING", "warn");
  const power = mode === "on" || mode === "off";
  const directive = /(?:^|\s)(?:dim|bright|\d{1,3}%)(?:\s|$)/i.test(text)
    ? text
    : `${text} ${level}`;
  const body = power
    ? { on: mode === "on" }
    : mode === "white"
      ? { kelvin }
      : mode === "liveColor"
        ? { text, preserveBrightness: true }
        : { text: mode === "brightness" ? level : directive };
  if (fixtureIds) {
    body.target = "both";
    body.fixtureIds = fixtureIds;
  } else if (selection.startsWith("brand:")) body.target = selection.slice(6);
  else if (selection.startsWith("zone:")) {
    body.target = "both";
    body.zone = selection.slice(5);
  } else if (selection.startsWith("fixture:")) body.fixtureId = selection.slice(8);
  else if (selection.startsWith("group:")) body.groupId = selection.slice(6);
  else if (selection.startsWith("led-group:")) body.ledGroupId = selection.slice(10);
  else body.target = "both";
  try {
    const result = await request(power ? "/api/led-power" : "/api/led-color", {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (revision !== lightCommandRevision) return;
    if (
      mode === "color" &&
      byId("colorText").value === text &&
      /^#[0-9a-f]{6}$/i.test(result.hex)
    ) {
      const picker = byId("colorPicker");
      picker.value = result.hex;
      picker.dispatchEvent(new Event("change"));
    }
    const dryRun =
      result.hueDelivery?.dryRun || result.wizDelivery?.dryRun || result.goveeDelivery?.dryRun;
    const destination =
      Array.isArray(result.targets) && result.targets.length
        ? result.targets.join(", ")
        : "no fixtures";
    const command = power
      ? `Power ${mode}`
      : mode === "white"
        ? `${kelvin} K white`
        : `${result.hex || "Brightness"}${result.brightnessPercent ? ` at ${result.brightnessPercent}%` : ""}`;
    const summary = dryRun
      ? `Dry run: ${command} matched ${destination}. No hardware command sent.`
      : `${command} sent to ${destination}. ${result.sent || 0} dispatched, ${result.failed || 0} failed (${result.skippedTargets || 0} missing or disabled).`;
    showResult("colorResult", summary);
    setStatus(
      "lightStatus",
      dryRun ? "DRY RUN" : result.partial ? "PARTIAL" : "APPLIED",
      dryRun || result.partial ? "warn" : "ok",
    );
  } catch (error) {
    if (revision !== lightCommandRevision) return;
    showResult("colorResult", error.message, true);
    setStatus("lightStatus", "FAILED", "bad");
  }
}
byId("applyColor").onclick = () => queueDirectLight();
byId("ledPowerOn").onclick = () => queueDirectLight("on");
byId("ledPowerOff").onclick = () => queueDirectLight("off");
byId("colorText").onkeydown = (event) => {
  if (event.key === "Enter") byId("applyColor").click();
};
byId("colorPicker").oninput = () => {
  byId("colorText").value = byId("colorPicker").value;
  queueDirectLight("liveColor");
};
byId("brightness").oninput = () => {
  byId("brightnessValue").value = `${byId("brightness").value}%`;
  queueDirectLight("brightness");
};

async function runControlRoutingTest(text) {
  const output = byId("controlRoutingTestResult");
  output.hidden = false;
  output.style.color = "#c9d8ff";
  output.textContent = "ROUTING COMMAND...";
  try {
    const result = await request("/twitch/lights/test", {
      method: "POST",
      body: JSON.stringify({ text }),
    });
    const targets = Array.isArray(result.targets) ? result.targets : [];
    output.textContent = result.effect
      ? `${result.animationName || String(result.effect).toUpperCase()} // ${targets.length} TARGETS${result.synchronized ? " // SYNCHRONIZED" : ""}\n${targets.join(", ") || "No active targets"}`
      : `${result.hex || result.directiveType || "COLOR"} // ${Number(result.sent || 0)} SENT // ${Number(result.failed || 0)} FAILED\n${targets.join(", ") || "No active targets"}`;
  } catch (error) {
    output.textContent = window.RaveLinkCoreUi.viewerCommandError(error.message);
    output.style.color = "var(--bad)";
  }
}
byId("runControlRoutingTest").onclick = () =>
  runControlRoutingTest(byId("controlRoutingTestInput").value);
byId("stopControlRoutingTest").onclick = () => runControlRoutingTest("stop");
byId("controlRoutingTestInput").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    void runControlRoutingTest(event.currentTarget.value);
  }
});

const widgetSetup = globalThis.initWidgetSetup({
  byId,
  request,
  setStatus,
  setUnavailable,
  hasFixtures: () => configuredLightFixtures().length > 0,
  hasSongRequest: () => songRequestAvailable,
});
const loadUpdateStatus = globalThis.initCoreUpdates({ byId, request });

async function boot() {
  const sequence = ++fixtureRequest;
  try {
    const status = await request("/system/status");
    byId("health").textContent = "Online";
    byId("health").className = "badge ok";
    byId("network").className = "badge ok";
    songRequestAvailable = status.capabilities?.songRequest === true;
    void loadUpdateStatus();
    if (sequence >= fixtureResponse) {
      fixtureResponse = sequence;
      byId("fixtureVaultWarning").hidden = !status.fixtures?.vaultUnavailable;
      acceptFixtureInventory(status.fixtures?.items, status.fixtures?.connectivity);
    }
    widgetSetup.applySecurity(status.widgetSecurity);
    twitchProgramUi = await import("/twitch-light-program.js").then((module) =>
      module.initTwitchLightProgram({
        request,
        initialState: status.twitchLightRouting,
        initialEffectState: status.twitchLightEffects,
        getFixtures: () => fixtures,
        changed: (groups) => {
          fixtureGroups = groups;
          renderLightTargets();
        },
      }),
    );
    if (status.capabilities?.features === true) {
      byId("featuresTab").hidden = false;
      await import("/features.js").then((module) => module.initFeaturePlatform());
    }
    if (status.capabilities?.mods === true) {
      byId("modsSectionTab").hidden = false;
      byId("featuresTab").hidden = false;
      await import("/mods.js").then((module) => module.initModPlatform());
    }
  } catch (error) {
    byId("health").textContent = "Offline";
    byId("health").className = "badge bad";
    byId("network").className = "badge bad";
  }
}

globalThis.coreStartup = boot();
