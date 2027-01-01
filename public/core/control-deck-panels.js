import { deckId } from "./control-deck-id.js";
import { createWindowsPanel } from "./control-deck-windows-panel.js";
import { sliderIncrement } from "./control-deck-slider.js";
import "./live-input.js";
/** Compact live controls reuse the same owners as the overview and direct lights. */
export function createDeckPanels({ request, save, getConfig, getPageId, refresh, explain }) {
  const dialog = document.createElement("dialog");
  dialog.id = "deckControlPanel";
  dialog.className = "deckEditor deckControlPanel";
  dialog.setAttribute("aria-labelledby", "deckControlPanelTitle");
  dialog.innerHTML =
    '<div class="deckEditorHeading"><h2 id="deckControlPanelTitle">Quick controls</h2><button id="deckControlPanelClose" type="button">Close</button></div><p class="deckEditorNotice" role="status" aria-live="polite"></p><div class="deckPanelActions"><button id="deckControlPanelRefresh" type="button">Refresh</button></div><div class="deckPanelContent"></div>';
  document.body.append(dialog);
  const content = dialog.querySelector(".deckPanelContent"),
    notice = dialog.querySelector(".deckEditorNotice");
  let kind,
    busy = false,
    timer,
    reading = false,
    revision = 0;
  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function button(text, action) {
    const el = node("button", text);
    el.type = "button";
    el.onclick = action;
    return el;
  }
  async function work(action, rewardUpdate = false) {
    if (busy) return;
    busy = true;
    revision++;
    clearTimeout(timer);
    const enabled = dialog.querySelectorAll("button:enabled,input:enabled,select:enabled");
    enabled.forEach((el) => (el.disabled = true));
    let updated;
    try {
      if (rewardUpdate) {
        notice.textContent = "Applying…";
        updated = await action();
        void Promise.resolve()
          .then(refresh)
          .catch(() => {});
      } else {
        await action();
        await refresh();
      }
    } catch (error) {
      notice.textContent = explain(error);
    } finally {
      busy = false;
      enabled.forEach((el) => (el.disabled = false));
      if (kind === "rewards" && dialog.open) {
        if (updated) {
          rewards(updated);
          clearTimeout(timer);
          timer = setTimeout(() => void read(), 2000);
        } else await read();
      }
    }
  }
  async function add(title, actionId, params, symbol, kind = "macro", appearance = {}) {
    const config = structuredClone(getConfig()),
      page = config.pages.find((p) => p.id === getPageId());
    if (!page || page.buttons.length >= 64)
      throw Error("This page is full. Add another page first.");
    page.buttons.push({
      id: deckId(),
      title,
      kind,
      steps: [{ actionId, params, delayMs: 0 }],
      appearance: { symbol, ...appearance },
    });
    await save(config);
    notice.textContent = "Button added to your deck. Use Edit to move or customize it.";
  }
  async function updateReward(purpose, paused, rewardId) {
    const result = await request("/api/dashboard/rewards", "POST", {
      purpose,
      paused,
      ...(rewardId ? { rewardId } : {}),
    });
    if (!result.partial) notice.textContent = paused ? "Rewards paused." : "Rewards resumed.";
    else if (result.results.some((r) => !r.ok && !r.held))
      notice.textContent = "Some rewards could not update. Check their current state below.";
    else if (result.results.some((r) => r.error === "twitch_intake_paused"))
      notice.textContent = "Resume all rewards before resuming individual rewards.";
    else notice.textContent = "Song rewards remain paused while request intake is closed.";
    return result.state;
  }
  function rewards(state) {
    content.replaceChildren();
    if (!state.available && !state.chatControlsAvailable) {
      content.append(
        node(
          "p",
          "Connect Twitch with Channel Points permission to control rewards here.",
          "deckEditorHint",
        ),
      );
      return;
    }
    const rows = state.rewards || [],
      manageable = rows.filter((row) => row.manageable);
    if (!rows.length && !state.chatControlsAvailable) {
      content.append(
        node(
          "p",
          "Create a Channel Points reward in Twitch Integration under Built-in features.",
          "deckEditorHint",
        ),
      );
      return;
    }
    const paused =
      state.intakePaused ??
      (manageable.length > 0 && manageable.every((row) => row.paused === true));
    const all = button(
      paused ? "Resume all rewards" : "Pause all rewards",
      () => void work(() => updateReward("all", !paused), true),
    );
    all.id = "deckRewardsToggleAll";
    all.setAttribute("aria-pressed", String(paused));
    all.disabled =
      !state.chatControlsAvailable &&
      (!manageable.length || manageable.some((row) => typeof row.paused !== "boolean"));
    content.append(
      all,
      node(
        "p",
        state.available
          ? "Pause or resume the selected request method for each feature. Song rewards follow queue availability."
          : "Built-in chat controls are available. Check Twitch permissions for Channel Points rewards.",
        "deckEditorHint",
      ),
    );
    for (const row of rows) {
      const line = node("div", undefined, "deckRewardControl"),
        copy = node("div");
      copy.append(
        node("strong", row.title),
        node(
          "small",
          `${row.chatMode ? "Chat" : row.cost + " points"} · ${row.paused === true ? "Paused" : row.paused === false ? "Available" : "State unknown"}`,
        ),
      );
      const toggle = button(
        row.paused ? "Resume" : "Pause",
        () => void work(() => updateReward(row.purpose, !row.paused, row.id), true),
      );
      toggle.setAttribute("aria-label", (row.paused ? "Resume " : "Pause ") + row.title);
      toggle.disabled = !row.manageable || typeof row.paused !== "boolean";
      const pin = button(
        "+",
        () => void work(() => add(row.title, "rewards.toggle:" + row.id, {}, "\u23ef")),
      );
      pin.title = "Add a toggle for " + row.title;
      pin.setAttribute("aria-label", pin.title);
      pin.disabled = !row.manageable || !row.id;
      line.append(copy, toggle, pin);
      content.append(line);
    }
  }
  function lights(state) {
    content.replaceChildren(
      node(
        "p",
        "Color and brightness update the selected lights as you adjust them.",
        "deckEditorHint",
      ),
    );
    const fixtures = (state.fixtures || []).filter((row) => row.enabled !== false);
    if (!fixtures.length) {
      content.append(node("p", "Add a fixture first under Fixtures.", "deckEditorHint"));
      return;
    }
    const scope = node("select"),
      color = node("input"),
      level = node("input"),
      output = node("output", "100%");
    scope.id = "deckLightScope";
    scope.add(new Option("All lights", "all"));
    fixtures.forEach((f) => scope.add(new Option(f.name || f.id, f.id)));
    color.id = "deckLightColor";
    color.type = "color";
    color.value = "#a90036";
    level.id = "deckLightLevel";
    level.type = "range";
    level.min = 10;
    level.max = 100;
    level.value = 100;
    for (const [title, input] of [
      ["Control", scope],
      ["Light color", color],
      ["Brightness", level],
    ]) {
      const label = node("label", title, "deckField");
      label.append(input);
      if (input === level) label.append(output);
      content.append(label);
    }
    const params = (brightness = Number(level.value)) => ({
      scope: scope.value === "all" ? "all" : "fixture",
      ...(scope.value === "all" ? {} : { fixtureId: scope.value }),
      color: color.value,
      brightness,
    });
    const live = globalThis.GrobyLiveInput(
      async (changes) => {
        for (const { id, channel, body } of changes) {
          if (!dialog.open || !scope.isConnected || scope.value !== id) return;
          const route = channel === "power" ? "/api/led-power" : "/api/led-color";
          const result = await request(route, "POST", {
            ...body,
            target: "both",
            ...(id === "all" ? {} : { fixtureId: id }),
          });
          if (result.ok === false || result.failed > 0)
            throw Error("Some lights could not update. Check their connection.");
        }
        notice.textContent = "Manual light command sent.";
      },
      {
        interval: 125,
        merge: (previous, [next]) =>
          next.channel === "power"
            ? [next]
            : [...previous.filter(({ channel }) => channel !== next.channel), next],
        onError: (error) => {
          notice.textContent = explain(error);
        },
      },
    );
    const send = (channel, body) => live.push([{ id: scope.value, channel, body }]);
    scope.onchange = live.cancel;
    color.oninput = () => send("color", { text: color.value, preserveBrightness: true });
    level.oninput = () => {
      output.textContent = `${level.value}%`;
      send("brightness", { text: output.textContent });
    };
    const actions = node("div", undefined, "deckPanelActions");
    actions.append(
      button("Turn on", () => send("power", { on: true })),
      button("Turn off", () => send("power", { on: false })),
      button(
        "+ Add this setting to deck",
        () =>
          void work(() =>
            add(
              scope.value === "all" ? "Set all lights" : scope.selectedOptions[0].textContent,
              "light.static",
              params(),
              "\u263c",
            ),
          ),
      ),
    );
    content.append(actions);
  }
  async function read() {
    clearTimeout(timer);
    if (reading || busy || !dialog.open) return;
    reading = true;
    const version = revision;
    const requestedKind = kind;
    try {
      const state = await request(kind === "rewards" ? "/api/dashboard/rewards" : "/fixtures");
      if (dialog.open && revision === version) kind === "rewards" ? rewards(state) : lights(state);
    } catch (error) {
      if (dialog.open && revision === version) notice.textContent = explain(error);
    } finally {
      reading = false;
      if (dialog.open && requestedKind !== kind) void read();
      else if (dialog.open && kind === "rewards") timer = setTimeout(() => void read(), 2000);
    }
  }
  dialog.querySelector("#deckControlPanelClose").onclick = () => dialog.close();
  dialog.querySelector("#deckControlPanelRefresh").onclick = () => void read();
  dialog.addEventListener("close", () => clearTimeout(timer));
  const windows = createWindowsPanel({
    request,
    add,
    explain,
    getSliderIncrement: () => sliderIncrement(getConfig()?.layout),
  });
  let obs;
  return {
    add,
    async open(type, options) {
      if (type === "obs") {
        obs ||= (await import("./control-deck-obs-panel.js")).createObsPanel({
          request,
          add,
          explain,
        });
        return obs.open(options);
      }
      if (type === "windows") return windows.open(options);
      if (!["rewards", "lights"].includes(type)) return;
      revision++;
      kind = type;
      notice.textContent = "";
      content.replaceChildren();
      dialog.querySelector("h2").textContent =
        type === "rewards" ? "Channel Points rewards" : "Light controls";
      dialog.showModal();
      await read();
    },
  };
}

export function addDeckShortcuts({ node, panel, host, panels, add }) {
  const obsSetup = node("button", "deckObsConnect", "OBS connection");
  obsSetup.id = "deckObsSetup";
  obsSetup.type = "button";
  obsSetup.title = "Connect OBS or manage your scene, source and filter buttons";
  obsSetup.onclick = () => void panels.open("obs");
  panel.querySelector(".dashboardHeroActions").append(obsSetup);
  const quickAdd = node("button", "primary", "+ Add button");
  quickAdd.type = "button";
  quickAdd.id = "deckQuickAdd";
  quickAdd.onclick = add;
  const hero = panel.querySelector(".dashboardHeroActions");
  const tools = host.querySelector(".deckTools");
  tools.prepend(quickAdd);
  return {
    quickAdd,
    placeObs(deck) {
      if (deck && obsSetup.parentElement !== tools) quickAdd.after(obsSetup);
      else if (!deck && obsSetup.parentElement !== hero) hero.append(obsSetup);
    },
    updateObs(widgetData, catalog) {
      const connected =
        widgetData?.obs?.connection?.connected ??
        catalog.some((a) => a.group === "OBS" && a.available);
      obsSetup.dataset.connected = String(connected);
      obsSetup.title = connected
        ? "OBS connected. Manage scenes, collections and sources."
        : "Connect OBS to load scenes, collections and sources.";
    },
  };
}
