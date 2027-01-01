import { actionSearch } from "./control-deck-action-presentation.js";
import { deckNode as node } from "./control-deck-dom.js";

// Starters act on the same draft as the library, script and preset editors.
export function guideButton({
  form,
  library,
  press,
  alternate,
  hold,
  trigger,
  sequenceOptions,
  behavior,
  actionTarget,
  search,
  catalog,
  choose,
  targetPage,
  title,
  redrawPreview,
  editors,
  current,
}) {
  const start = node("section", "deckStart"),
    grid = node("div", "deckStartGrid");
  const heading = node("h3", "", "What should this button do?");
  heading.tabIndex = -1;
  start.append(heading, grid);
  form.prepend(start);
  const hint = node("p", "deckGuideHint");
  press.before(hint);
  const destination = node("strong", "deckDestination");
  search.before(destination);
  const options = node("details", "deckExtraOptions");
  options.append(node("summary", "", "Repeat & stop settings"), sequenceOptions.element);
  options.open = !!(current?.repeatCount > 1 || current?.cancelOnPress === false);
  form.append(options, trigger.field);
  const filters = library.querySelector(".deckLibraryFilters");
  const quick = library.querySelector(".deckEditorQuickActions");
  const sliderIds = new Set(catalog.filter((a) => a.control?.type === "slider").map((a) => a.id));
  const pane = form.closest(".deckEditorTabPanel");

  const make = (label, css, fn) => {
    const b = node("button", css, label);
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  const script = quick.querySelector("#deckScriptOpen");
  const starters = node("section", "deckStarterShortcuts");
  starters.append(node("h4", "", "Quick actions"), quick);
  start.append(starters);
  const toolbar = node("div", "deckFlowBar");
  const browseAll = make("Browse actions", "deckBrowse", () => {
    reset();
    browse();
  });
  const backToFlow = make("← Back", "deckBackFlow", () => closePicker(true));
  const header = node("div", "deckPickerHead");
  header.append(backToFlow, destination);
  library.querySelector("h3").remove();
  library.prepend(header);
  const settings = node("details", "deckExtraOptions deckKeys");
  settings.open = !!current?.activationKey;
  settings.append(node("summary", "", "Keyboard trigger"), trigger.field);
  form.append(settings);
  const preset = form.querySelector(".deckPresetField");
  if (preset) start.append(preset);
  const editType = behavior.parentElement;
  const scriptHome = node("div", "deckScriptHome");
  actionTarget.parentElement.firstChild.textContent = "Edit script for";
  scriptHome.append(actionTarget.parentElement);
  toolbar.append(editType, browseAll, scriptHome);
  start.after(toolbar);
  const group = node("select");
  group.setAttribute("aria-label", "Action category");
  group.add(new Option("All categories", ""));
  for (const name of [
    ...new Set(
      catalog
        .filter((a) => a.kind !== "condition")
        .map((a) => a.group)
        .filter(Boolean),
    ),
  ].sort())
    group.add(new Option(name, name));
  search.after(group);
  group.onchange = () => {
    const name = group.value,
      q = search.value;
    filters.firstElementChild.click();
    group.value = name;
    search.value = q;
    search.oninput();
  };
  const keys = ["first", "second", "hold"];
  const hosts = [press, alternate, hold];
  const mode = () => behavior.value;
  function reset() {
    editors.forEach((e) => e.resetTarget());
    form.querySelectorAll("[data-flow-selected]").forEach((el) => delete el.dataset.flowSelected);
    destination.textContent = "";
    actionTarget.value = "first";
  }
  let lastFocus,
    returnScroll = 0;
  function closePicker(focus = false) {
    if (library.hidden) return;
    library.hidden = true;
    form.hidden = false;
    pane.scrollTop = returnScroll;
    update();
    if (focus) {
      reset();
      lastFocus?.focus({ preventScroll: true });
    }
  }
  pane.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !library.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closePicker(true);
    }
  });
  library.hidden = true;
  function browse() {
    lastFocus = document.activeElement;
    returnScroll = pane.scrollTop;
    destination.textContent ||= mode() === "slider" ? "Choose a slider" : "Choose an action";
    search.deckTopic = null;
    group.value = "";
    filters.firstElementChild.click();
    form.hidden = true;
    library.hidden = false;
    pane.scrollTop = 0;
    quick.hidden = mode() === "slider";
    script.hidden = true;
    header.after(quick);
    search.focus();
    search.select();
    search.scrollIntoView({ block: "nearest" });
  }
  function card(icon, label, description, run) {
    const b = node("button", "deckStartChoice");
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.append(node("span", "", icon), node("strong", "", label), node("small", "", description));
    b.onclick = run;
    grid.append(b);
  }
  const topics = node("div", "deckTopics");
  topics.setAttribute("role", "group");
  topics.setAttribute("aria-label", "Find actions by task");
  const featured = [
    ["Lighting", (a) => a.id.startsWith("lighting.profile:")],
    ["Playback", (a) => a.id.startsWith("native.player.") || a.id.startsWith("song.")],
    ["OBS scenes", (a) => a.group === "OBS" && a.label.startsWith("Scene: ")],
    ["Stream modes", (a) => a.group === "Stream modes"],
    [
      "Reusable steps",
      (a) => a.group !== "Stream modes" && a.id.startsWith("twitch.automation.group:"),
    ],
  ];
  for (const [label, matches] of featured) {
    if (!catalog.some(matches)) continue;
    topics.append(
      make(label, "", () => {
        reset();
        browse();
        search.deckTopic = { label, matches };
        destination.textContent = label + " · Choose an action";
        search.oninput();
      }),
    );
  }
  if (topics.childElementCount) heading.after(topics);
  let building = false;
  function switchTo(value) {
    building = false;
    behavior.value = value;
    behavior.onchange();
    if (value === "toggle") {
      press.querySelector(".deckFlowSelectTarget").focus();
      return;
    }
    if (value === "folder") {
      targetPage.focus();
      return;
    }
    filters.firstElementChild.click();
    browse();
  }
  card("→", "Run an action", "Find any app, device or mod action.", () => switchTo("action"));
  card("⇄", "Create a toggle", "Alternate between two actions, like mute and unmute.", () =>
    switchTo("toggle"),
  );
  if (catalog.some((a) => a.control?.type === "slider"))
    card("≡", "Adjust a value", "Drag to change volume or another level.", () =>
      switchTo("slider"),
    );
  card("◉", "Press and hold", "Give a tap and a long press different actions.", () => {
    building = true;
    hold.open = true;
    update();
    press.querySelector(".deckFlowSelectTarget").focus();
  });
  card("↗", "Open a page", "Jump to another set of buttons.", () => switchTo("folder"));
  for (const [id, icon, label, description] of [
    ["native.soundboard.play", "♫", "Play a sound", "Choose a clip from your soundboard."],
    ["twitch.action.chat", "#", "Send a chat message", "Write a line for your Twitch bot."],
  ]) {
    const action = catalog.find((a) => a.id === id);
    if (action)
      card(
        icon,
        label,
        action.available === false ? "Setup needed · " + description : description,
        () => choose(action),
      );
  }
  card("◷", "Build a sequence", "Combine actions, waits and branches in any order.", () => {
    building = true;
    update();
    press.querySelector(".deckFlowSelectTarget").focus();
  });
  card("⑂", "If / otherwise", "Check a state and choose what happens either way.", () => {
    press.querySelector("[data-flow-condition]").click();
    press.querySelector(".deckFlowCondition select")?.focus();
  });
  for (const [kind, icon, label, help] of [
    ["random", "⚄", "Pick one", "Rotate choices or make some more likely."],
    [
      "wait-until",
      "◴",
      "Wait for a state",
      "Continue when a condition is met or handle a timeout.",
    ],
  ]) {
    card(icon, label, help, () => {
      press.querySelector('[data-flow-kind="' + kind + '"]').click();
      const group = press.querySelector('[data-step-kind="' + kind + '"]');
      group?.querySelector(".deckFlowCondition select, .deckFlowSelectTarget, select")?.focus();
    });
  }
  const back = node("button", "deckStartBack", "Change starting point");
  back.type = "button";
  back.onclick = () => {
    behavior.value = "action";
    behavior.onchange();
    building = false;
    update();
    hold.open = false;
    heading.focus();
  };
  start.after(back);
  targetPage.addEventListener("change", () => {
    if (!current && title.value === "New button") {
      title.value = targetPage.selectedOptions[0].textContent;
      redrawPreview();
    }
  });
  function update() {
    const slider = mode() === "slider",
      folder = mode() === "folder",
      toggle = mode() === "toggle";
    const empty =
      !press.querySelector(".deckStep") &&
      !hold.querySelector(".deckStep") &&
      !alternate.querySelector(".deckStep");
    start.hidden = !!current || building || mode() !== "action" || !empty;
    back.hidden = !!current || !empty || !start.hidden;
    form.classList.toggle("deckStarting", !start.hidden);
    actionTarget.parentElement.hidden =
      !start.hidden || slider || folder || (!toggle && !hold.open);

    if (!empty) building = false;
    if (library.hidden) {
      script.hidden = slider || folder;
      if (!start.hidden) {
        starters.append(quick);
        quick.append(script);
      } else {
        scriptHome.append(script);
        library.append(quick);
      }
    }
    browseAll.hidden = folder;
    browseAll.textContent = slider ? "Choose slider" : "Browse actions";
    if (preset) {
      const active = preset.querySelector("select").value;
      if (!start.hidden) start.append(preset);
      else if (active) toolbar.after(preset);
      preset.hidden = start.hidden && !active;
    }
    library.parentElement.classList.toggle("deckFolderLayout", folder);
    filters.hidden = slider;
    for (const select of press.querySelectorAll(
      slider ? ".deckStepHeading select" : ".deckStepHeading select[data-filtered]",
    )) {
      select.toggleAttribute("data-filtered", slider);
      for (const option of select.options)
        option.hidden = slider && option.value !== select.value && !sliderIds.has(option.value);
    }
    quick.hidden = slider;
    options.hidden = folder || slider;
    press.classList.toggle("deckSliderFlow", slider);
    press.querySelector(":scope > .deckFlowTrigger").textContent = slider
      ? "Adjust slider"
      : toggle
        ? "First press"
        : "Button pressed";
    alternate.querySelector(":scope > .deckFlowTrigger").textContent = "Second press";
    hold.querySelector(":scope > .deckFlowTrigger").textContent = "Button held";
    hint.textContent =
      !slider && !toggle && !folder && hold.open
        ? "Add a tap action under Button pressed. Add the long press under Button held."
        : toggle
          ? "Choose a first press action, then use Add action under Second press. Customize both states in Appearance."
          : slider
            ? "Choose one slider from the library. Selecting another replaces the current control."
            : folder
              ? "Choose the page this button should open."
              : "";
    hint.hidden = !hint.textContent;
    search.placeholder = slider ? "Search sliders…" : "Search actions…";
  }
  hold.addEventListener("toggle", update);
  actionTarget.onchange = () => {
    const key = actionTarget.value;
    reset();
    actionTarget.value = key;
    if (key === "hold") hold.open = true;
  };
  form.addEventListener("deck-pick-action", (event) => {
    const index = hosts.findIndex((h) => h.contains(event.target));
    if (index < 0) return;
    actionTarget.value = keys[index];
    destination.textContent =
      "Adding to " +
      (hosts[index] === event.target ? actionTarget.selectedOptions[0].textContent : event.detail);
    browse();
  });
  form.addEventListener("ravelink-sequence-change", () => {
    if (!form.querySelector("[data-flow-selected]")) destination.textContent = "";
    update();
  });
  return {
    update,
    reset,
    focus: () => heading.focus({ preventScroll: true }),
    reveal(host) {
      closePicker();
      const branch = host.querySelector("[data-flow-selected]") || host;
      const last = branch.querySelector(":scope > .deckStepList > :last-child");
      last?.querySelector(".deckStepHeading select")?.focus({ preventScroll: true });
      last?.scrollIntoView({ block: "nearest" });
      reset();
    },
  };
}

export function libraryChoices(catalog, choose, search, behavior, list, getCategory) {
  const libraryEntries = catalog
    .filter((action) => action.kind !== "condition")
    .map((action) => {
      const button = node("button", "deckActionChoice");
      button.type = "button";
      button.dataset.deckAction = action.id;
      button.append(
        node("span", "deckActionSymbol", action.symbol || "◆"),
        node("strong", "", action.label),
        node("small", "", `${action.group}${action.available === false ? " · Unavailable" : ""}`),
      );
      button.title = action.description || action.label;
      button.onclick = () => choose(action);
      return {
        button,
        action,
        score: actionSearch(action),
      };
    });
  let libraryQuery;
  return function drawLibrary() {
    const category = getCategory();
    const query = search.value.trim().toLowerCase();
    const slider = behavior.value === "slider";
    const group = search.nextElementSibling.value;
    const topic = search.deckTopic;
    const key = JSON.stringify([slider, category, group, query, topic?.label]);
    if (key === libraryQuery) return;
    libraryQuery = key;
    const buttons = libraryEntries
      .filter(
        ({ action }) =>
          (!topic || topic.matches(action)) &&
          (!group || action.group === group) &&
          (!slider || action.control?.type === "slider"),
      )
      .filter(
        ({ action }) =>
          category === "All" ||
          (action.group === "OBS" &&
            (category === "OBS" ||
              action.label.startsWith(category === "Scenes" ? "Scene: " : "Scene collection: "))),
      )
      .map((entry) => ({
        button: entry.button,
        rank: entry.score(query),
        unavailable: entry.action.available === false,
      }))
      .filter((item) => item.rank >= 0)
      .sort((a, b) => b.rank - a.rank || Number(a.unavailable) - Number(b.unavailable))
      .map((entry) => entry.button);
    const empty = topic
      ? "No matches in this task. Choose All to search the full library."
      : slider && !query
        ? "No sliders available. Connect a mixer or enable a feature with volume controls."
        : category !== "All" && !query
          ? "Connect OBS to load its scenes and collections."
          : "No matching actions.";
    list.replaceChildren(...(buttons.length ? buttons : [node("p", "", empty)]));
    list.scrollTop = 0;
  };
}

export function presetPicker({
  publicPresets,
  initialPreset,
  form,
  field,
  busy,
  reset,
  behavior,
  pressEditor,
  alternateEditor,
  holdEditor,
  title,
  symbol,
  visibility,
  redrawPreview,
  status,
}) {
  let applyInitialPreset;
  if (publicPresets.length) {
    const presets = node("select");
    presets.setAttribute("aria-label", "Public button preset");
    presets.add(new Option("Choose a public button preset…", ""));
    const groups = new Map();
    for (const preset of publicPresets) {
      if (!groups.has(preset.group)) {
        const group = node("optgroup");
        group.label = preset.group;
        groups.set(preset.group, group);
        presets.append(group);
      }
      const option = new Option(
        preset.name +
          (preset.configurable
            ? preset.available
              ? ""
              : " · setup needed"
            : " · action setup needed"),
        preset.id,
      );
      groups.get(preset.group).append(option);
    }
    presets.onchange = () => {
      const preset = publicPresets.find((preset) => preset.id === presets.value);
      if (!preset || busy()) return;
      reset();
      behavior.value = "action";
      pressEditor.replace(structuredClone(preset.steps));
      alternateEditor.replace([]);
      holdEditor.replace([]);
      title.value = preset.name;
      symbol.value = preset.symbol;
      visibility();
      redrawPreview();
      status.textContent =
        "Public preset loaded as a draft. Save to add the button. Nothing has run." +
        (preset.available
          ? ""
          : preset.id === "clip"
            ? " Enable Twitch Integration and grant Create stream clips access in Twitch Connection."
            : " Complete the relevant feature setup before using it.");
    };
    const presetField = field("Public button presets", presets);
    presetField.classList.add("deckPresetField");
    form.prepend(presetField);
    if (initialPreset)
      applyInitialPreset = () => {
        presets.value = initialPreset;
        presets.onchange();
      };
  }
  return applyInitialPreset;
}
