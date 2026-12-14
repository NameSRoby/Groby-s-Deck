const $ = (id) => document.getElementById(id);
const make = (name, value) => Object.assign(document.createElement(name), value);
const api = "/api/led-groups";

export function lightBrowser(ui, selectionChanged) {
  const target = $("lightTarget"),
    editor = $("ledGroupEditor"),
    form = $("ledGroupForm");
  const groupSelect = $("ledGroupSelect"),
    notice = $("ledGroupNotice");
  const multiButton = $("ledSelectMultiple"),
    saveSelection = $("ledSaveSelectionGroup");
  const search = $("ledFixtureSearch");
  let state = { revision: 0, groups: [] },
    scope = "",
    busy = false,
    editorDirty = false,
    selection = null;
  const list = () => ui.fixtures();
  const group = (id) => state.groups.find((item) => item.id === id);
  const groupValue = (id) => (id ? "led-group:" + id : "all");
  const brandName = (brand) =>
    ({ wiz: "WiZ", hue: "Hue", govee: "Govee", wled: "WLED" })[brand] || brand || "";
  const visibleFixtures = () => {
    const active = group(scope);
    const query = search.value.trim().toLowerCase();
    return list().filter(
      (fixture) =>
        (!active || active.fixtureIds.includes(fixture.id)) &&
        [fixture.name, brandName(fixture.brand), fixture.zone]
          .join(" ")
          .toLowerCase()
          .includes(query),
    );
  };
  const selectedFixture = () => {
    const id = selection
      ? selection.size === 1 && [...selection][0]
      : target.value.startsWith("fixture:") && target.value.slice(8);
    return list().find((fixture) => fixture.id === id);
  };
  function updateSelection(next) {
    selection = next;
    ui.setLedSelection(next && [...next]);
    render();
    selectionChanged();
  }
  const select = (value) => {
    target.value = value;
    target.dispatchEvent(new Event("change"));
  };
  const messages = {
    invalid_led_group: "Enter a group name and select at least one light.",
    led_group_name_in_use: "There’s already a group with that name.",
    led_group_conflict:
      "The groups changed in another window. Reopen the group editor to load them.",
    led_group_fixture_unavailable: "A selected light is no longer saved.",
  };
  function fixtureCard(title, value, label, fixtureId) {
    const card = make("button", { type: "button", className: "ledFixtureCard" });
    card.dataset.ledTarget = value;
    card.dataset.lightShape = label.endsWith(" strip") ? "strip" : "light";
    card.setAttribute(
      "aria-pressed",
      String(selection ? selection.has(fixtureId) : value === target.value),
    );
    card.disabled = selection !== null && label === "Disabled";
    card.append(
      make("i", { className: "ledDeviceIcon" }),
      make("strong", { textContent: title }),
      make("span", { textContent: label }),
    );
    card.onclick = () => {
      if (selection) {
        const next = new Set(selection);
        if (next.has(fixtureId)) next.delete(fixtureId);
        else if (next.size < 256) next.add(fixtureId);
        updateSelection(next);
      } else select(value);
      $("ledFixtureCards")
        .querySelector(`[data-led-target="${CSS.escape(value)}"]`)
        ?.focus();
    };
    return card;
  }
  function render() {
    if (scope && !group(scope)) scope = "";
    const showGroups = selection !== null && state.groups.length > 0;
    $("ledRoomTabs").hidden = !showGroups;
    $("ledRoomTabs").replaceChildren(
      ...[{ id: "", name: "All lights" }, ...state.groups].map(({ id, name }) => {
        const chip = make("button", { type: "button", textContent: name });
        chip.dataset.ledScope = id;
        chip.setAttribute(
          "aria-pressed",
          String(selection ? scope === id : target.value === groupValue(id)),
        );
        chip.classList.toggle("current-scope", scope === id);
        chip.onclick = () => {
          scope = id;
          if (selection) render();
          else select(groupValue(id));
          $("ledRoomTabs")
            .querySelector(`[data-led-scope="${CSS.escape(id)}"]`)
            ?.focus();
        };
        return chip;
      }),
    );
    const visible = visibleFixtures();
    $("ledScopeName").textContent = `${visible.length} light${visible.length === 1 ? "" : "s"}`;
    const cards = visible.map((fixture) =>
      fixtureCard(
        fixture.name || fixture.id,
        "fixture:" + fixture.id,
        fixture.enabled === false
          ? "Disabled"
          : fixture.strip
            ? `${brandName(fixture.brand) || "LED"} strip`
            : brandName(fixture.brand),
        fixture.id,
      ),
    );
    $("ledFixtureCards").replaceChildren(...cards);
    if (!cards.length)
      $("ledFixtureCards").textContent = search.value
        ? "No matching lights."
        : "No lights in this group.";
    $("ledCurrentTitle").textContent = selection
      ? selection.size > 0
        ? `${selection.size} ${selection.size === 1 ? "light" : "lights"} selected`
        : "Select lights"
      : selectedFixture()?.name || target.selectedOptions[0]?.textContent || "All lights";
    multiButton.setAttribute("aria-pressed", String(selection !== null));
    saveSelection.hidden = !selection?.size;
    $("ledSelectionAll").hidden = $("ledSelectionClear").hidden = selection === null;
    $("ledSelectionAll").disabled = !visible.some(
      ({ id, enabled }) => enabled !== false && !selection?.has(id),
    );
    $("ledSelectionClear").disabled = !selection?.size;
    $("ledEditStrip").hidden = !selectedFixture()?.strip;
  }
  function fillEditor() {
    const active = group(groupSelect.value);
    $("ledGroupName").value = active?.name || "";
    $("ledGroupMembers").replaceChildren(
      ...list().map(({ id, name }) => {
        const label = make("label", {});
        const input = make("input", {
          type: "checkbox",
          value: id,
          checked: active?.fixtureIds.includes(id) === true,
        });
        label.append(input, document.createTextNode(name || id));
        return label;
      }),
    );
    $("ledGroupRemove").disabled = !active;
    editorDirty = false;
  }
  function use(updated, selectedId = groupSelect.value) {
    if (updated.revision < state.revision) return;
    state = updated;
    ui.setLedGroups(state.groups);
    groupSelect.replaceChildren(
      new Option("New group", ""),
      ...state.groups.map(({ id, name }) => new Option(name, id)),
    );
    groupSelect.value = group(selectedId) ? selectedId : "";
    if (!editorDirty) fillEditor();
    render();
  }
  async function load() {
    try {
      use(await ui.request(api));
    } catch (error) {
      notice.textContent = messages[error.message] || "Could not load light groups.";
    }
  }
  function refresh() {
    if (!editorDirty) fillEditor();
    if (selection) {
      const available = new Set(
        list()
          .filter(({ enabled }) => enabled !== false)
          .map(({ id }) => id),
      );
      const next = new Set([...selection].filter((id) => available.has(id)));
      if (next.size !== selection.size) {
        updateSelection(next);
        return;
      }
    }
    render();
  }
  multiButton.onclick = () => {
    const current = selectedFixture();
    updateSelection(
      selection ? null : new Set(current && current.enabled !== false ? [current.id] : []),
    );
  };
  search.oninput = render;
  search.onkeydown = (event) => {
    if (event.key !== "ArrowDown") return;
    const first = $("ledFixtureCards").querySelector("button:not(:disabled)");
    if (first) {
      event.preventDefault();
      first.focus();
    }
  };
  $("ledSelectionAll").onclick = () => {
    const next = new Set(selection);
    for (const { id, enabled } of visibleFixtures())
      if (enabled !== false && next.size < 256) next.add(id);
    updateSelection(next);
  };
  $("ledSelectionClear").onclick = () => updateSelection(new Set());
  saveSelection.onclick = () => {
    if (!selection?.size) return;
    groupSelect.value = "";
    fillEditor();
    for (const member of $("ledGroupMembers").querySelectorAll('input[type="checkbox"]'))
      member.checked = selection.has(member.value);
    notice.textContent = "";
    editorDirty = true;
    editor.hidden = false;
    editor.open = true;
    $("ledGroupName").focus();
  };
  $("ledManageGroups").onclick = () => {
    editor.open = !editor.open;
    editor.hidden = !editor.open;
    if (editor.open) void load();
  };
  editor.ontoggle = () => {
    editor.hidden = !editor.open;
    $("ledManageGroups").setAttribute("aria-expanded", String(editor.open));
  };
  $("ledAddLights").onclick = () => document.querySelector('[data-light-tab="fixtures"]').click();
  groupSelect.onchange = fillEditor;
  form.oninput = () => {
    editorDirty = true;
  };
  async function change(path, body) {
    if (busy) return;
    busy = true;
    try {
      const updated = await ui.request(api + path, {
        method: "POST",
        body: JSON.stringify({ ...body, revision: state.revision }),
      });
      editorDirty = false;
      use(updated, updated.id || "");
      if (updated.id) {
        scope = updated.id;
        select(groupValue(scope));
      }
      notice.textContent = updated.id ? "Group saved." : "Group deleted.";
    } catch (error) {
      notice.textContent = messages[error.message] || error.message;
    } finally {
      busy = false;
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    const fixtureIds = [...$("ledGroupMembers").querySelectorAll(":checked")].map(
      ({ value }) => value,
    );
    void change("/save", { id: groupSelect.value, name: $("ledGroupName").value, fixtureIds });
  };
  $("ledGroupRemove").onclick = () => {
    if (groupSelect.value && confirm("Delete this light group?"))
      void change("/delete", { id: groupSelect.value });
  };
  target.addEventListener("change", () => {
    if (target.value === "all" || target.value.startsWith("led-group:"))
      scope = target.value === "all" ? "" : target.value.slice(10);
    if (
      target.value.startsWith("fixture:") &&
      !group(scope)?.fixtureIds.includes(target.value.slice(8))
    )
      scope = "";
    if (selection) updateSelection(null);
    else render();
  });
  return {
    load,
    refresh,
    selectedFixture,
    isSelecting: () => selection !== null,
    effectTarget() {
      if (selection) return [...selection];
      const current = target.value;
      if (current.startsWith("fixture:")) return [current.slice(8)];
      if (current.startsWith("led-group:")) return group(current.slice(10))?.fixtureIds;
      if (current.startsWith("group:"))
        return ui.fixtureGroups().find(({ id }) => id === current.slice(6))?.fixtureIds || [];
      const [dimension, value] = current.split(":");
      if (["brand", "zone"].includes(dimension))
        return list()
          .filter((fixture) => fixture[dimension] === value)
          .map(({ id }) => id);
      return undefined;
    },
  };
}
