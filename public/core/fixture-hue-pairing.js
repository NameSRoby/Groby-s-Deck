/** Hue bridge discovery and inventory are separate from direct LAN pairing. */
globalThis.initFixtureHuePairing = ({
  byId,
  request,
  showResult,
  redactDisplayString,
  fixtures,
  fixturePairing,
  loadFixtures,
  setUnavailable,
}) => {
  function showHueDiscovery(result) {
    const output = byId("fixtureActionResult");
    byId("fixtureActionResultDeveloperDetails")?.remove();
    output.hidden = false;
    output.style.color = "#c9d8ff";
    const targets = result.targets || [];
    const heading = document.createElement("strong");
    heading.textContent = targets.length
      ? targets.length + (targets.length === 1 ? " Hue bridge found" : " Hue bridges found")
      : "No Hue bridge found. Check that the bridge is powered and on this network.";
    output.replaceChildren(heading);
    if (targets.length === 1) return void selectDiscoveredHue(targets[0]);
    for (const target of targets) {
      const row = document.createElement("div");
      row.className = "discoveryRow";
      const name = document.createElement("span");
      name.textContent = redactDisplayString(target.label + " " + target.addressHint);
      const select = document.createElement("button");
      select.type = "button";
      select.textContent = "Select bridge";
      select.onclick = () => {
        select.disabled = true;
        select.textContent = "Selecting...";
        void selectDiscoveredHue(target);
      };
      row.append(name, select);
      output.append(row);
    }
  }

  async function selectDiscoveredHue(target) {
    try {
      const selected = await request("/hardware/discovery/select", {
        method: "POST",
        body: JSON.stringify({ selectionToken: target.selectionToken }),
      });
      if (byId("fixtureBrand").value !== "hue") return;
      byId("fixtureBridgeIp").value = selected.address || "";
      syncHuePairButton();
      const output = byId("fixtureActionResult");
      const heading = document.createElement("strong");
      heading.textContent = "HUE BRIDGE SELECTED";
      const next = document.createElement("p");
      next.textContent =
        "NEXT: PRESS THE PHYSICAL BUTTON ON THE HUE BRIDGE, THEN SELECT 2 // PAIR SELECTED BRIDGE";
      output.replaceChildren(heading, next);
    } catch (error) {
      showResult("fixtureActionResult", error.message, true);
    }
  }

  async function connectHuePair(prepared) {
    const output = byId("fixtureActionResult");
    output.hidden = false;
    const status = document.createElement("p");
    status.textContent = "CONNECTING TO HUE BRIDGE";
    output.replaceChildren(status);
    const response = await fetch("/hue/pair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pairingToken: prepared.pairingToken }),
    });
    const result = await response.json();
    if (response.ok && result.ok) return showHueSetup(result);
    status.textContent =
      result.error === "link_button_timeout"
        ? "LINK BUTTON NOT DETECTED // PRESS THE PHYSICAL BUTTON, THEN SELECT 2 // PAIR SELECTED BRIDGE AGAIN"
        : result.paired
          ? "BRIDGE PAIRED, BUT LIGHT INVENTORY IS UNAVAILABLE // SELECT PAIR AGAIN TO RETRY"
          : redactDisplayString(result.error || "HUE CONNECTION FAILED");
  }

  function syncHuePairButton() {
    setUnavailable(
      byId("pairHueManual"),
      !byId("fixtureBridgeIp").value.trim(),
      "Discover a Hue bridge or enter its address first.",
    );
  }

  function showHueSetup(result) {
    const output = byId("fixtureActionResult");
    output.hidden = false;
    output.replaceChildren();
    const heading = document.createElement("strong");
    heading.textContent = `${result.lights.length} Hue light${result.lights.length === 1 ? "" : "s"} ready`;
    const list = document.createElement("div");
    list.className = "hueLightList";
    for (const light of result.lights) {
      const row = document.createElement("div");
      row.className = "discoveryRow";
      const label = document.createElement("label");
      label.className = "hueLightRow";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = true;
      checkbox.value = String(light.lightId);
      const name = document.createElement("span");
      name.textContent = `${light.name}${light.productName ? `  ${light.productName}` : ""}`;
      label.append(checkbox, name);
      row.append(label);
      const identifyStatus = document.createElement("span");
      identifyStatus.setAttribute("role", "status");
      const incoming = { setupToken: result.setupToken, lightId: light.lightId };
      row.append(
        fixturePairing.identifyButton("Identify light", incoming, identifyStatus),
        identifyStatus,
      );
      if (fixtures().some((fixture) => fixture.brand === "hue")) {
        const replace = document.createElement("button");
        replace.type = "button";
        replace.textContent = "Replace";
        replace.onclick = () =>
          fixturePairing.chooseReplacement({
            kind: "hue",
            label: light.name,
            incoming,
            resume: () => list.scrollIntoView({ block: "nearest" }),
            save: (id) => saveLights("selected", [light.lightId], id),
          });
        row.append(replace);
      }
      list.append(row);
    }
    const actions = document.createElement("div");
    actions.className = "discoveryActions";
    const area = document.createElement("select");
    area.setAttribute("aria-label", "Entertainment area");
    area.add(new Option("STANDARD LIGHT CONTROL", ""));
    for (const item of result.entertainmentAreas || []) area.add(new Option(item.name, item.id));
    const setupOptions = document.createElement("div");
    setupOptions.className = "hueSetupOptions";
    const zoneLabel = document.createElement("label");
    zoneLabel.textContent = "ZONE";
    const zone = document.createElement("input");
    zone.placeholder = "desk";
    zone.value = byId("fixtureZone").value;
    zoneLabel.append(zone);
    const twitchLabel = document.createElement("label");
    twitchLabel.className = "checkLabel";
    twitchLabel.title = "Allow Twitch color commands to control the selected Hue lights.";
    const twitch = document.createElement("input");
    twitch.type = "checkbox";
    twitch.checked = byId("fixtureTwitch").checked;
    twitchLabel.append(twitch, document.createTextNode(" TWITCH CONTROL"));
    setupOptions.append(zoneLabel, twitchLabel);
    const saveStatus = document.createElement("p");
    saveStatus.setAttribute("role", "status");
    async function saveLights(mode, lightIds, replaceFixtureId) {
      const saved = await request("/hue/onboarding/commit", {
        method: "POST",
        body: JSON.stringify({
          setupToken: result.setupToken,
          mode,
          lightIds,
          replaceFixtureId,
          entertainmentAreaId: area.value,
          zone: zone.value,
          twitchEnabled: twitch.checked,
        }),
      });
      try {
        await loadFixtures(saved.installed.map((fixture) => fixture.id));
      } catch (error) {
        saveStatus.textContent = "Hue fixtures saved. Refresh the saved list to see the changes.";
        return;
      }
      for (const installed of saved.installed) {
        const checkbox = list.querySelector(`input[value="${installed.lightId}"]`);
        if (!checkbox) continue;
        checkbox.checked = false;
        checkbox.closest("label").title = `Saved as ${installed.name}`;
      }
      saveStatus.textContent = replaceFixtureId
        ? `Replaced hardware for ${saved.installed[0].name}. You can continue with the other lights.`
        : `Saved ${saved.installed.length} Hue light${saved.installed.length === 1 ? "" : "s"}. You can continue with the other lights.`;
      showResult("fixtureActionResult", saved, false, true);
    }
    const install = async (mode) => {
      const lightIds = [...list.querySelectorAll('input[type="checkbox"]:checked')].map((input) =>
        Number(input.value),
      );
      if (mode === "selected" && lightIds.length === 0) {
        saveStatus.textContent = "Select at least one Hue light.";
        return;
      }
      const controls = [...output.querySelectorAll("button, input, select")];
      controls.forEach((element) => {
        element.disabled = true;
      });
      saveStatus.textContent = "Saving Hue fixtures…";
      try {
        await saveLights(mode, lightIds);
      } catch (error) {
        saveStatus.textContent = fixturePairing.message(error);
      } finally {
        controls.forEach((element) => {
          element.disabled = false;
        });
      }
    };
    const selected = document.createElement("button");
    selected.type = "button";
    selected.textContent = "SAVE SELECTED";
    selected.onclick = () => install("selected");
    const all = document.createElement("button");
    all.type = "button";
    all.textContent = "SAVE WHOLE BRIDGE";
    all.onclick = () => install("all");
    actions.append(selected, all);
    output.append(heading, list, area, setupOptions, actions, saveStatus);
  }

  byId("discoverHue").onclick = async () => {
    byId("discoverHue").disabled = true;
    byId("discoverHue").textContent = "SEARCHING FOR HUE BRIDGE";
    try {
      const result = await request("/hue/discover");
      if (byId("fixtureBrand").value === "hue") showHueDiscovery(result);
    } catch (error) {
      showResult("fixtureActionResult", error.message, true);
    } finally {
      byId("discoverHue").disabled = false;
      byId("discoverHue").textContent = "1 // DISCOVER HUE";
    }
  };
  byId("pairHueManual").onclick = async () => {
    const bridgeIp = byId("fixtureBridgeIp").value;
    if (!bridgeIp)
      return showResult(
        "fixtureActionResult",
        "Enter a Hue bridge address or use discovery.",
        true,
      );
    try {
      byId("pairHueManual").disabled = true;
      byId("pairHueManual").textContent = "PAIRING";
      await connectHuePair(
        await request("/hue/pair/prepare", {
          method: "POST",
          body: JSON.stringify({ bridgeIp }),
        }),
      );
    } catch (error) {
      showResult("fixtureActionResult", error.message, true);
    } finally {
      byId("pairHueManual").textContent = "2 // PAIR SELECTED BRIDGE";
      syncHuePairButton();
    }
  };
  byId("fixtureBridgeIp").addEventListener("input", syncHuePairButton);
  syncHuePairButton();

  return { syncHuePairButton };
};
