/** Discovery results, save feedback and hardware replacement for the fixture setup page. */
globalThis.initFixturePairing = ({ byId, request, fixtures, refresh, reveal, redact }) => {
  const brands = { wiz: "WiZ", govee: "Govee" };
  const results = byId("fixtureLanDiscovery");
  const banner = byId("fixtureReplacement");
  const errorOutput = byId("fixtureReplacementError");
  const stateByBrand = new Map(
    Object.keys(brands).map((kind) => [kind, { zone: "", twitch: true, targets: [] }]),
  );
  const errors = {
    fixture_address_required: "Enter an IPv4 address for the new light.",
    fixture_light_id_required: "Enter a numeric light ID for the new Hue light.",
    hue_bridge_not_paired: "Pair this Hue bridge first, then choose its light from discovery.",
    fixture_operation_in_progress: "Wait for the current fixture save to finish, then retry.",
    discovery_selection_expired: "This scan has expired. Find lights again, then retry.",
    fixture_hardware_ambiguous:
      "More than one saved fixture matches this light. Review the saved list and scan again.",
    fixture_address_in_use:
      "That address is assigned to another fixture. Review the saved fixture before replacing it.",
    fixture_device_already_assigned:
      "This light is already assigned to another saved fixture. Choose a different light.",
    fixture_not_found:
      "That fixture is no longer saved. Refresh the list and choose another fixture.",
    fixture_id_already_saved:
      "That ID is already in use. Edit the existing fixture or choose a different ID.",
    missing_fixture_id: "Enter a fixture ID, such as desk-left.",
    invalid_fixture_id:
      "Use up to 64 letters, numbers, dots, underscores or hyphens. Start with a letter or number.",
    fixture_brand_mismatch: "Choose an existing fixture from the same brand.",
    fixture_write_failed:
      "The fixture could not be written to disk. Your saved fixtures were kept. Try again.",
    fixture_secret_vault_unavailable:
      "Windows could not unlock the light addresses. Choose Recover saved addresses under Saved fixtures.",
    fixture_secret_vault_write_failed: "The network address could not be saved. Try again.",
    fixture_storage_recovery_failed:
      "The fixture store could not be updated or restored. Restart Groby’s Deck and review the saved fixtures.",
    fixture_limit_reached:
      "The saved fixture list is full. Replace an existing fixture or remove one before adding more.",
    fixture_identify_unavailable:
      "The light could not be identified. Check its power and connection.",
    fixture_identify_busy: "This light is already being tested or is busy playing an effect.",
    fixture_identify_baseline_unavailable:
      "The light did not report its current state, so it was left alone.",
    fixture_identify_restore_failed: "The light could not restore its previous state.",
  };
  const message = (error) => errors[error.message] || redact(error.message.replaceAll("_", " "));
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  };
  const button = (label, action) => {
    const node = el("button", label);
    node.type = "button";
    node.onclick = action;
    return node;
  };
  const field = (label, input) => {
    const node = el("label");
    node.append(input, document.createTextNode(label));
    return node;
  };
  const active = (kind) => byId("fixtureBrand").value === kind;

  let replacement;
  const cancel = byId("fixtureReplacementCancel");
  const confirmReplacement = byId("fixtureReplacementConfirm");
  const identifyIncoming = byId("fixtureIdentifyIncoming");
  const heading = byId("fixtureReplacementTitle");
  const summary = byId("fixtureReplacementDescription");
  let identifying = false;
  async function identify(control, body, status, color) {
    if (identifying) return;
    identifying = true;
    control.disabled = true;
    status.textContent = `Look for the ${color} light…`;
    try {
      const result = await request("/hardware/identify", {
        method: "POST",
        body: JSON.stringify(body),
      });
      status.textContent = result.dryRun
        ? "Test mode. The light received no command."
        : `${color} test finished. The light was restored.`;
    } catch (error) {
      status.textContent = message(error);
    } finally {
      control.disabled = false;
      identifying = false;
    }
  }
  function identifyButton(label, body, status, color = "Cyan") {
    const node = button(label, () => identify(node, body, status, color));
    return node;
  }
  function canReplace(row) {
    return replacement && (!replacement.ownerId || replacement.ownerId === row.id);
  }
  function refreshReplacement() {
    banner.hidden = !replacement;
    const fixtureRows = byId("fixtureRows");
    const saved = replacement ? new Map(fixtures().map((row) => [row.id, row])) : null;
    if (replacement) {
      const brand = brands[replacement.kind] || "Hue";
      const selected = fixtures().find(({ id }) => id === replacement.selectedId);
      summary.textContent = selected
        ? `Replace ${redact(selected.name)} with ${redact(replacement.label)}? The saved name, groups and routing settings carry over.${selected.brand !== replacement.kind ? " Check strip calibration and device-specific effects after changing brands." : ""}`
        : fixtures().some(canReplace)
          ? `Choose which saved fixture should use ${redact(replacement.label)} (${brand}). Its name, zone and routing settings carry over.`
          : "There are no eligible fixtures in the saved list.";
    }
    for (const row of fixtureRows.querySelectorAll("[data-fixture-row]")) {
      const current = saved?.get(row.dataset.fixtureRow);
      const actions = row.querySelector("[data-fixture-actions]");
      actions.hidden = !!replacement;
      row.querySelector("[data-replacement-action]")?.remove();
      if (!current || !canReplace(current)) continue;
      const tools = el("div");
      tools.dataset.replacementAction = "";
      tools.className = "actions compact";
      const status = el("span");
      status.setAttribute("role", "status");
      const option = button(
        replacement.selectedId === current.id ? "Selected" : "Choose fixture",
        () => {
          replacement.selectedId = current.id;
          errorOutput.textContent = "";
          refreshReplacement();
          confirmReplacement.focus();
        },
      );
      option.setAttribute("aria-pressed", String(replacement.selectedId === current.id));
      const find = identifyButton("Identify saved", { fixtureId: current.id }, status, "Violet");
      option.disabled = find.disabled = replacement.busy;
      tools.append(find, option, status);
      actions.after(tools);
    }
    cancel.disabled = replacement?.busy === true;
    confirmReplacement.disabled = !replacement?.selectedId || replacement.busy;
    identifyIncoming.hidden = !replacement?.incoming;
    identifyIncoming.disabled = replacement?.busy === true;
  }
  function chooseReplacement({ kind, label, ownerId, save, incoming, resume }) {
    if (replacement?.busy) return;
    replacement = {
      kind,
      label,
      ownerId,
      save,
      incoming,
      resume,
      busy: false,
      invoker: document.activeElement,
    };
    errorOutput.textContent = "";
    refreshReplacement();
    banner.scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
  }
  identifyIncoming.onclick = () => {
    if (replacement?.incoming)
      void identify(identifyIncoming, replacement.incoming, errorOutput, "Cyan");
  };
  confirmReplacement.onclick = async () => {
    const row = fixtures().find(({ id }) => id === replacement?.selectedId);
    if (!row || !canReplace(row) || replacement.busy || identifying) return;
    replacement.busy = true;
    errorOutput.textContent = "";
    refreshReplacement();
    try {
      await replacement.save(row.id);
      const resume = replacement.resume || (() => replacement?.invoker?.focus());
      const invoker = replacement.invoker;
      replacement = null;
      refreshReplacement();
      if (invoker?.isConnected) invoker.focus({ preventScroll: true });
      resume();
    } catch (error) {
      replacement.busy = false;
      errorOutput.textContent = message(error);
      refreshReplacement();
    }
  };
  cancel.onclick = () => {
    const invoker = replacement?.invoker;
    replacement = null;
    refreshReplacement();
    invoker?.focus();
  };

  const actions = {
    new: ["Add", "Ready to add"],
    saved: ["", "Already paired"],
    link_available: ["Link device", "Saved address matches"],
    address_changed: ["Update address", "New address detected"],
    conflict: ["", "Address in use"],
    ambiguous: ["", "Multiple saved fixtures match"],
  };
  const outcomes = {
    added: "Added",
    already_saved: "Already paired",
    linked: "Linked",
    address_updated: "Address updated for",
    replaced: "Replaced hardware for",
  };

  async function commit(kind, state, selected, replaceFixtureId) {
    if (state.busy) {
      if (replaceFixtureId) throw Error("fixture_operation_in_progress");
      return;
    }
    state.busy = true;
    state.note = replaceFixtureId ? "Replacing fixture…" : "Saving fixtures…";
    state.failed = false;
    if (active(kind)) render(kind);
    try {
      const result = await request(`/${kind}/onboarding/commit`, {
        method: "POST",
        body: JSON.stringify({
          selectionTokens: selected.map((row) => row.selectionToken),
          replaceFixtureId,
          zone: state.zone,
          twitchEnabled: state.twitch,
        }),
      });
      const saved = result.installed || [];
      state.saved = saved;
      selected.forEach((target, index) => {
        target.status = "saved";
        target.fixtureId = saved[index]?.id;
        target.fixtureName = saved[index]?.name;
      });
      state.note =
        saved.length === 1
          ? `${outcomes[saved[0].action] || "Saved"} ${redact(saved[0].name)}.`
          : `${saved.length} lights paired or updated.`;
      try {
        await refresh(saved.filter((row) => row.action !== "already_saved").map((row) => row.id));
      } catch {
        state.note += " The list could not refresh. Use Refresh to see the changes.";
      }
    } catch (error) {
      state.note = message(error);
      state.failed = true;
      if (replaceFixtureId) throw error;
    } finally {
      state.busy = false;
      if (active(kind)) render(kind);
    }
  }

  function render(kind) {
    const state = stateByBrand.get(kind);
    results.hidden = !state?.started;
    if (results.hidden) return;
    const status = el("p", state.note);
    status.setAttribute("role", "status");
    status.className = state.failed ? "fixturePairError" : "fixturePairStatus";
    results.replaceChildren(status);
    if (state.scanning) return;
    if (state.saved?.length === 1)
      results.append(button("View saved fixture", () => reveal(state.saved[0].id)));
    if (!state.targets.length) return;
    const applyAll = state.targets.filter((row) => row.status === "new");
    if (applyAll.length) {
      const options = el("div");
      options.className = "fixtureDiscoveryOptions";
      const zone = el("input");
      Object.assign(zone, { value: state.zone, placeholder: kind, maxLength: 64 });
      zone.setAttribute("aria-label", "Zone for new fixtures");
      zone.oninput = () => {
        state.zone = zone.value;
      };
      const zoneLabel = el("label", "Zone for new fixtures");
      zoneLabel.append(zone);
      const twitch = el("input");
      Object.assign(twitch, { type: "checkbox", checked: state.twitch });
      twitch.onchange = () => {
        state.twitch = twitch.checked;
      };
      const enable = field("Allow Twitch control", twitch);
      enable.className = "checkLabel";
      options.append(zoneLabel, enable);
      results.append(options);
    }
    const labelCounts = new Map();
    for (const target of state.targets)
      labelCounts.set(target.label, (labelCounts.get(target.label) || 0) + 1);
    for (const [index, target] of state.targets.entries()) {
      const row = el("div");
      row.className = "discoveryRow";
      const [action, detail] = actions[target.status] || actions.new;
      const label =
        labelCounts.get(target.label) > 1 ? `${target.label} · Light ${index + 1}` : target.label;
      const description = el("div");
      description.append(
        el("strong", redact(label)),
        el(
          "div",
          redact(
            `${detail}${target.fixtureName || target.addressOwnerName ? ` · ${target.fixtureName || target.addressOwnerName}` : ""} · ${target.addressHint}`,
          ),
        ),
      );
      const controls = el("div");
      controls.className = "actions compact";
      const identifyStatus = el("div");
      identifyStatus.setAttribute("role", "status");
      description.append(identifyStatus);
      const incoming =
        target.status === "saved" && target.fixtureId
          ? { fixtureId: target.fixtureId }
          : { selectionToken: target.selectionToken };
      controls.append(
        identifyButton(
          "Identify light",
          incoming,
          identifyStatus,
          target.status === "saved" ? "Violet" : "Cyan",
        ),
      );
      if (target.fixtureId && target.status === "saved")
        controls.append(button("View fixture", () => reveal(target.fixtureId)));
      if (action) controls.append(button(action, () => commit(kind, state, [target])));
      if (["new", "conflict", "address_changed", "link_available"].includes(target.status)) {
        controls.append(
          button("Replace", () =>
            chooseReplacement({
              kind,
              label,
              ownerId: target.addressOwnerId || target.fixtureId,
              save: (id) => commit(kind, state, [target], id),
              incoming,
              resume: () =>
                results.querySelector(".fixturePairStatus")?.scrollIntoView({ block: "nearest" }),
            }),
          ),
        );
      }
      row.append(description, controls);
      results.append(row);
    }
    if (applyAll.length > 1)
      results.append(
        button(`Add all ${applyAll.length} new lights`, () => commit(kind, state, applyAll)),
      );
    if (state.busy)
      results.querySelectorAll("button, input").forEach((node) => {
        node.disabled = true;
      });
  }

  async function scan(kind) {
    const state = stateByBrand.get(kind);
    if (state.scanning || state.busy) return;
    Object.assign(state, {
      started: true,
      scanning: true,
      failed: false,
      note: `Searching for ${brands[kind]} lights…`,
    });
    const find = byId(kind === "wiz" ? "discoverWiz" : "discoverGovee");
    find.disabled = true;
    if (active(kind)) render(kind);
    try {
      const result = await request(`/${kind}/discover`);
      state.targets = result.targets || [];
      state.saved = [];
      state.note = state.targets.length
        ? `${state.targets.length} ${brands[kind]} ${state.targets.length === 1 ? "light" : "lights"} found.`
        : `No ${brands[kind]} lights found. Check that the lights are powered and on this network.`;
      if (result.count > state.targets.length)
        state.note += ` Showing the first ${state.targets.length} of ${result.count} results.`;
    } catch (error) {
      state.failed = true;
      state.note = message(error);
    } finally {
      find.disabled = false;
      state.scanning = false;
      if (active(kind)) render(kind);
    }
  }

  return {
    activate: render,
    scan,
    chooseReplacement,
    identifyButton,
    refreshReplacement,
    message,
  };
};
