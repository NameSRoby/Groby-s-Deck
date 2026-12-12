import { ledDeviceEffects } from "./led-device-effects.js";

const $ = (id) => document.getElementById(id);
const make = (tag, values) => Object.assign(document.createElement(tag), values);
const directions = {
  "left-right": "Left to right",
  "right-left": "Right to left",
  "front-rear": "Front to back",
  "rear-front": "Back to front",
  clockwise: "Clockwise",
};
const presetPalettes = {
  "preset:two-color": ["#2877ff", "#ffc16b"],
  "preset:sky": ["#1b2c7d", "#8db4ff"],
  "preset:holiday": ["#cf2944", "#15b767", "#ffc470"],
  "preset:celebration": ["#1267ff", "#ff4ac2", "#fcbe42"],
  "preset:winter": ["#1d6af2", "#b0eeff", "#ffcba1"],
  "preset:fireworks": ["#6748e9", "#ff5188", "#ffd662"],
};
const favoritesKey = "ravelink.led.shortcuts.v1";
const messages = {
  led_effect_targets_required: "Choose an available light.",
  room_animation_targets_required: "This animation has no assignments for the selected lights.",
  room_animation_fixtures_unavailable: "None of the selected lights could be reached.",
  room_animation_fixture_unavailable: "A selected light could not be reached.",
  room_animation_wiz_state_unavailable:
    "WiZ did not provide its current light state. Use Detect in Animation Studio to check the connection.",
  room_animation_strip_scene_in_use: "Choose an unused WiZ scene slot in Animation Studio.",
  room_animation_segment_unavailable: "A saved animation targets unavailable segments.",
  room_animation_output_failed: "Playback stopped after a light command failed.",
  room_animation_restore_failed: "A light could not restore its previous state.",
  invalid_led_effect_options: "Check the palette, brightness and duration.",
};
const message = (error) => messages[error?.message || error] || String(error?.message || error);

export function ledEffectBrowser({ ui, lights, openAnimation }) {
  const api = "/api/led-effects";
  const request = (path, body) =>
    ui.request(
      api + path,
      body === undefined ? {} : { method: "POST", body: JSON.stringify(body) },
    );
  const syncDeviceEffects = ledDeviceEffects(request);
  let state,
    selected,
    draft,
    filter = "all",
    busy = false,
    polling = false,
    revision = 0;
  const notice = $("ledEffectNotice");
  const drafts = new Map();
  const animationTuning = new Map();
  const tuning = globalThis.GrobyLiveInput(
    async ({ path, playbackId, options }) => {
      if (state.playback?.playbackId !== playbackId || !isPlayingSelection()) return;
      const { playback } = await request(path, { playbackId, options });
      if (state.playback?.playbackId === playbackId) {
        ++revision;
        state.playback = playback;
      }
    },
    {
      merge: (previous, next) =>
        previous.playbackId === next.playbackId
          ? { ...next, options: { ...previous.options, ...next.options } }
          : next,
      onError(error) {
        if (error.message !== "room_animation_playback_changed")
          notice.textContent = message(error);
      },
    },
  );
  const isPlayingSelection = () => {
    const active = state?.playback;
    return (
      !!active?.playbackId &&
      (draft ? active.effectId : active.animationId) === selected?.id &&
      active.fixtures.every(({ id }) => targetIds().includes(id))
    );
  };
  function tunePlaying(options = draft || getTuning()) {
    if (!isPlayingSelection()) return;
    tuning.push({
      path: draft ? "/tuning" : "/animation/tuning",
      playbackId: state.playback.playbackId,
      options: structuredClone(options),
    });
  }
  const scope = () => (lights.isSelecting() ? "selected" : $("lightTarget").value || "all");
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(favoritesKey) || "{}") || {};
  } catch {}
  const pins = () => (Array.isArray(saved[scope()]) ? saved[scope()] : []);
  const items = () =>
    state
      ? [
          ...state.effects.map((effect) => ({
            ...effect,
            key: "effect:" + effect.id,
            kind: "effects",
          })),
          ...state.animations.map((animation) => ({
            ...animation,
            key: "animation:" + animation.id,
            kind: "animations",
          })),
        ]
      : [];
  const targetIds = () => lights.effectTarget() ?? state?.fixtures.map(({ id }) => id);
  const available = (item) => {
    const ids = targetIds();
    return state?.fixtures.some(
      ({ id }) => ids.includes(id) && (!item?.fixtureIds || item.fixtureIds.includes(id)),
    );
  };
  const label = (item) =>
    item.strip
      ? "Spatial motion"
      : item.kind === "animations"
        ? item.preset
          ? "Room preset"
          : "Saved animation"
        : "Effect";

  function showLibrary() {
    const device = filter === "device";
    $("ledDeviceEffects").hidden = !device;
    $("ledEffectWorkspace").hidden = device;
    $("ledEffectSearch").disabled = device;
    if (device) {
      const ids = targetIds() || [];
      syncDeviceEffects(
        (state?.fixtures || []).filter(
          ({ id, deviceEffects }) => deviceEffects && ids.includes(id),
        ),
      );
      return;
    }
    const search = $("ledEffectSearch").value.trim().toLowerCase();
    const root = $("ledEffectLibrary");
    const ordered = items().filter(
      (item) =>
        (filter === "all" ||
          filter === item.kind ||
          (filter === "strip" && item.strip) ||
          (filter === "favorites" && pins().includes(item.key))) &&
        `${item.name} ${item.description || ""}`.toLowerCase().includes(search),
    );
    if (filter === "all" && !search)
      ordered.sort((a, b) => Number(pins().includes(b.key)) - Number(pins().includes(a.key)));
    root.replaceChildren(
      ...ordered.map((item) => {
        const card = make("article", { className: "ledLook" });
        card.classList.toggle("selected", item.key === selected?.key);
        const palette = item.defaults?.palette || presetPalettes[item.id] || ["#5066c5", "#9e5ee8"];
        card.style.setProperty(
          "--look-color",
          palette.length === 1 ? palette[0] : `linear-gradient(112deg, ${palette.join(", ")})`,
        );
        const choose = make("button", { type: "button", className: "ledLookName" });
        choose.dataset.ledEffect = item.id;
        choose.dataset.ledLook = item.key;
        choose.setAttribute("aria-pressed", String(item.key === selected?.key));
        choose.append(
          make("strong", { textContent: item.name }),
          make("small", {
            textContent: pins().includes(item.key) ? "Pinned" : label(item),
          }),
        );
        choose.onclick = () => {
          if (!select(item)) return;
          if (window.matchMedia("(max-width: 1050px)").matches) $("ledEffectName").focus();
          else root.querySelector(`[data-led-look="${CSS.escape(item.key)}"]`)?.focus();
        };
        const play = make("button", {
          type: "button",
          className: "ledLookPlay",
          textContent: "▶",
          disabled: !available(item) || busy,
        });
        play.setAttribute("aria-label", `Play ${item.name}`);
        play.onclick = () => {
          if (select(item)) void playSelected(false);
        };
        card.append(choose, play);
        return card;
      }),
    );
    if (!ordered.length)
      root.textContent =
        filter === "favorites" && !search ? "Pin a look to keep it here." : "No matching looks.";
  }
  function showPalette() {
    const root = $("ledEffectPalette");
    root.replaceChildren(
      ...draft.palette.map((color, index) => {
        const chip = make("span", {});
        const picker = make("input", { type: "color", value: color });
        picker.setAttribute("aria-label", `Color ${index + 1}`);
        picker.oninput = () => {
          draft.palette[index] = picker.value;
          tunePlaying({ palette: draft.palette });
        };
        chip.append(picker);
        if (draft.palette.length > 1) {
          const remove = make("button", { type: "button", textContent: "×" });
          remove.setAttribute("aria-label", `Remove color ${index + 1}`);
          remove.onclick = () => {
            draft.palette.splice(index, 1);
            tunePlaying({ palette: draft.palette });
            showPalette();
            root.querySelectorAll("input")[Math.max(0, index - 1)]?.focus();
          };
          chip.append(remove);
        }
        return chip;
      }),
    );
    if (!selected.singleColor && draft.palette.length < 8) {
      const add = make("button", { type: "button", textContent: "Add color" });
      add.onclick = () => {
        draft.palette.push(draft.palette.at(-1));
        tunePlaying({ palette: draft.palette });
        showPalette();
        root.querySelectorAll("input")[draft.palette.length - 1]?.focus();
      };
      root.append(add);
    }
  }
  function renderEditor() {
    $("ledEffectEditor").hidden = !selected;
    if (!selected) return;
    $("ledEffectName").textContent = selected.name;
    $("ledEffectDescription").textContent = selected.description || "";
    $("ledEffectForm").hidden = !draft;
    $("ledAnimationTuning").hidden = selected.kind !== "animations";
    $("ledEditSavedAnimation").hidden = false;
    $("ledEffectFavorite").setAttribute("aria-pressed", String(pins().includes(selected.key)));
    $("ledEffectFavorite").textContent = pins().includes(selected.key)
      ? "Unpin shortcut"
      : "Pin shortcut";
    if (!draft) {
      showTuning();
      return;
    }
    const targets = $("ledEffectTarget");
    targets.replaceChildren(
      new Option("Any light", ""),
      ...state.fixtures.map(
        ({ id, name, brand }) => new Option(`${name} · ${brand.toUpperCase()}`, id),
      ),
    );
    if (draft.fixtureId && !state.fixtures.some(({ id }) => id === draft.fixtureId))
      targets.add(new Option("Saved light unavailable", draft.fixtureId));
    targets.value = draft.fixtureId;
    const speed = globalThis.GrobyLightEffects.speedPercent(draft.speed, selected.strip);
    $("ledEffectSpeed").value = speed;
    $("ledEffectSpeedValue").value = speed + "%";
    $("ledEffectLevel").value = draft.brightness;
    $("ledEffectLevelValue").value = draft.brightness + "%";
    $("ledEffectDuration").value = draft.seconds;
    $("ledEffectDirectionField").hidden = !selected.directions.length;
    $("ledEffectDirection").replaceChildren(
      ...selected.directions.map((value) => new Option(directions[value], value)),
    );
    $("ledEffectDirection").value = draft.direction;
    showPalette();
  }
  function getTuning() {
    const active = state?.playback;
    return (
      animationTuning.get(selected.key) ??
      (active?.animationId === selected.id ? active.tuning : null) ??
      selected.playback ?? { brightness: 100, speed: 100 }
    );
  }
  function showTuning() {
    const tuning = getTuning();
    $("ledAnimationBrightness").value = tuning.brightness;
    $("ledAnimationSpeed").value = tuning.speed;
    $("ledAnimationBrightnessValue").value = tuning.brightness + "%";
    $("ledAnimationSpeedValue").value = tuning.speed + "%";
  }
  for (const [id, setting] of [
    ["ledAnimationBrightness", "brightness"],
    ["ledAnimationSpeed", "speed"],
  ]) {
    $(id).oninput = ({ target }) => {
      animationTuning.set(selected.key, { ...getTuning(), [setting]: target.valueAsNumber });
      showTuning();
      tunePlaying({ [setting]: target.valueAsNumber });
    };
  }
  function select(item) {
    if (busy) return false;
    if (selected?.key === item.key) return true;
    storeDraft();
    selected = item;
    draft = item.defaults
      ? structuredClone(
          (state.playback?.effectId === item.id && state.playback.effectOptions) ||
            drafts.get(item.key) ||
            item.defaults,
        )
      : null;
    notice.textContent = "";
    renderEditor();
    showLibrary();
    showPlayback();
    return true;
  }
  function storeDraft() {
    if (!draft) return;
    if (JSON.stringify(draft) === JSON.stringify(selected.defaults)) drafts.delete(selected.key);
    else drafts.set(selected.key, draft);
  }
  function syncPlayingEditor() {
    if (!isPlayingSelection()) return;
    if (draft && state.playback.effectOptions) {
      draft = { ...structuredClone(state.playback.effectOptions), fixtureId: draft.fixtureId };
    } else if (state.playback.tuning) {
      animationTuning.set(selected.key, state.playback.tuning);
    }
    renderEditor();
  }
  function showPlayback() {
    const active = state?.playback;
    const skipped = active?.unavailableFixtureIds?.map(
      (id) => state.fixtures.find((fixture) => fixture.id === id)?.name || id,
    );
    const detail =
      skipped?.length && active.reason === "room_animation_fixture_unavailable"
        ? "Couldn’t reach " + skipped.join(", ")
        : active?.reason && message(active.reason);
    $("ledEffectPlayback").closest(".ledPlaybackBar").hidden = !active?.active;
    $("ledEffectPlayback").textContent = active?.active
      ? `${active.starting ? "Connecting" : "Playing"} ${active.name}${detail ? " · " + detail : ""}`
      : "";
    $("ledEffectPlay").disabled = $("ledEffectTest").disabled = busy || !available(selected);
    $("ledEffectStop").disabled = busy;
    $("ledEffectLive").hidden = !isPlayingSelection();
    $("ledEffectSave").disabled = busy;
    const looks = new Map(items().map((item) => [item.key, item]));
    for (const button of $("ledEffectLibrary").querySelectorAll(".ledLookPlay"))
      button.disabled =
        busy || !available(looks.get(button.previousElementSibling.dataset.ledLook));
  }
  async function perform(task) {
    if (!state || busy) return;
    busy = true;
    ++revision;
    notice.textContent = "";
    showPlayback();
    try {
      await task();
    } catch (error) {
      notice.textContent = message(error);
    } finally {
      busy = false;
      showPlayback();
    }
  }
  function playSelected(test) {
    if (!selected || (draft && !$("ledEffectForm").reportValidity())) return;
    return perform(async () => {
      tuning.cancel();
      const options = structuredClone(draft || getTuning());
      const body = {
        id: selected.id,
        fixtureIds: targetIds(),
        options,
        ...(test && { previewSeconds: 6 }),
      };
      const result = await (draft ? request("/play", body) : request("/animation", body));
      state.playback = result.playback;
      if (JSON.stringify(options) !== JSON.stringify(draft || getTuning())) tunePlaying();
    });
  }
  const fields = {
    ledEffectTarget: "fixtureId",
    ledEffectDirection: "direction",
    ledEffectDuration: "seconds",
    ledEffectLevel: "brightness",
  };
  $("ledEffectSpeed").oninput = ({ target }) => {
    draft.speed = target.valueAsNumber;
    $("ledEffectSpeedValue").value = draft.speed + "%";
    tunePlaying({ speed: draft.speed });
  };
  for (const [id, key] of Object.entries(fields))
    $(id)[key === "seconds" ? "onchange" : "oninput"] = ({ target }) => {
      if (!target.checkValidity() || (key === "seconds" && !target.value)) return;
      draft[key] = ["number", "range"].includes(target.type) ? target.valueAsNumber : target.value;
      $("ledEffectLevelValue").value = draft.brightness + "%";
      if (key !== "fixtureId") tunePlaying({ [key]: draft[key] });
    };
  $("ledEffectSearch").oninput = showLibrary;
  for (const chip of document.querySelectorAll("[data-led-filter]"))
    chip.onclick = () => {
      filter = chip.dataset.ledFilter;
      for (const item of document.querySelectorAll("[data-led-filter]"))
        item.setAttribute("aria-pressed", String(item === chip));
      showLibrary();
    };
  $("ledEffectPlay").onclick = () => playSelected(false);
  $("ledEffectTest").onclick = () => playSelected(true);
  $("ledEditSavedAnimation").onclick = () =>
    openAnimation(
      selected.id,
      undefined,
      draft ? { effectOptions: structuredClone(draft) } : { playback: getTuning() },
    );
  $("ledEffectStop").onclick = () =>
    perform(async () => {
      tuning.cancel();
      state.playback = (await request("/stop", {})).playback;
      if (state.playback.reason) notice.textContent = message(state.playback.reason);
    });
  $("ledEffectFavorite").onclick = () => {
    saved[scope()] = pins().includes(selected.key)
      ? pins().filter((id) => id !== selected.key)
      : [...pins().slice(-7), selected.key];
    try {
      localStorage.setItem(favoritesKey, JSON.stringify(saved));
    } catch {}
    $("ledEffectFavorite").setAttribute("aria-pressed", String(pins().includes(selected.key)));
    $("ledEffectFavorite").textContent = pins().includes(selected.key)
      ? "Unpin shortcut"
      : "Pin shortcut";
    showLibrary();
  };
  $("ledEffectForm").onsubmit = (event) => {
    event.preventDefault();
    const next = structuredClone(draft);
    void perform(async () => {
      selected.defaults = (await request("/defaults", { id: selected.id, options: next })).defaults;
      Object.assign(
        state.effects.find(({ id }) => id === selected.id),
        { defaults: selected.defaults },
      );
      notice.textContent = "Defaults saved.";
      showLibrary();
    });
  };
  $("ledEffectReset").onclick = () => {
    if (busy) return;
    draft = structuredClone(selected.factory);
    renderEditor();
    tunePlaying();
    notice.textContent = "Factory settings loaded.";
  };
  async function refresh() {
    const token = ++revision;
    try {
      const data = await request("");
      if (token !== revision || busy) return;
      storeDraft();
      const changed = state?.playback?.playbackId !== data.playback?.playbackId;
      state = data;
      selected = items().find(({ key }) => key === selected?.key);
      draft = selected?.defaults
        ? drafts.get(selected.key) || structuredClone(selected.defaults)
        : null;
      showLibrary();
      renderEditor();
      if (changed) syncPlayingEditor();
      showPlayback();
    } catch (error) {
      notice.textContent = message(error);
    }
  }
  async function poll() {
    if (!state || busy || polling) return;
    polling = true;
    const token = revision;
    try {
      const { playback } = await request("/status");
      if (token !== revision || busy) return;
      if (JSON.stringify(playback) === JSON.stringify(state.playback)) return;
      if (state.playback?.active && !playback?.active && playback.reason)
        notice.textContent = message(playback.reason);
      const changed = state.playback?.playbackId !== playback?.playbackId;
      state.playback = playback;
      if (changed) syncPlayingEditor();
      showPlayback();
    } catch {
      // The next poll can recover the status after a connection error.
    } finally {
      polling = false;
    }
  }
  return {
    refresh,
    poll,
    targetChanged() {
      if (!isPlayingSelection()) tuning.cancel();
      showLibrary();
      renderEditor();
      showPlayback();
    },
  };
}
