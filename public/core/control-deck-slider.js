/** Local drag feedback stays smooth while bounded writes coalesce to the latest value. */
import { createSliderSteps } from "./control-deck-slider-steps.js";
const controls = new WeakMap();
export const sliderControl = (input) => controls.get(input);
export function syncDeckSlider(tile, button, action, feedback, editing, available) {
  const slider = tile.querySelector(".deckVolumeSlider");
  if (!slider) return;
  slider.disabled = editing || !available;
  const level = typeof feedback === "number" ? feedback : (feedback?.value ?? feedback?.level);
  if (button.steps[0]?.actionId?.startsWith("native.audio.volume:app:")) {
    const output = tile.querySelector(".deckSliderValue");
    const status = feedback?.failed
      ? "Check volume"
      : action?.control?.canStage
        ? feedback?.pending
          ? "Pending"
          : "Idle"
        : "";
    output.setAttribute("aria-disabled", String(slider.disabled));
    output.dataset.session = status;
    output.title = !available
      ? "Windows audio is unavailable."
      : status === "Check volume"
        ? "The last volume change could not be confirmed. Set a new level to try again."
        : status === "Pending"
          ? "Deck will apply this level when the app opens an audio session."
          : status === "Idle"
            ? "Choose a level for the next audio session. The displayed value is a starting point."
            : "Set exact volume";
    if (status) slider.setAttribute("aria-description", output.title);
    else slider.removeAttribute("aria-description");
    const placeholder = !available ? "Offline" : !Number.isFinite(level) ? "Mixed" : "";
    if (placeholder && output.textContent !== placeholder) output.textContent = placeholder;
  }
  if (available) sliderControl(slider)?.sync(level);
}
export function sliderIncrement(layout = {}, appearance = {}, base = 1) {
  const enabled =
    appearance.sliderSnap === "on" || (appearance.sliderSnap !== "off" && layout.sliderSnap);
  return enabled
    ? Math.max(
        base,
        appearance.sliderSnap === "on"
          ? appearance.sliderIncrement || 5
          : layout.sliderIncrement || 5,
      )
    : base;
}
export function appendDeckSlider(tile, button, spec, send, layout) {
  for (const key of ["sliderOrientation", "sliderStyle"])
    tile.dataset[key] = button.appearance[key] === "inherit" ? layout[key] : button.appearance[key];
  const input = document.createElement("input"),
    output = document.createElement("output"),
    track = document.createElement("div");
  input.className = "deckVolumeSlider";
  input.type = "range";
  input.min = spec.min ?? 0;
  input.max = spec.max ?? 100;
  input.step = spec.step ?? 1;
  input.dataset.increment = sliderIncrement(layout, button.appearance, Number(input.step));
  input.value = button.steps[0].params?.[spec.parameter || "level"] ?? 50;
  input.setAttribute("aria-label", button.title);
  output.className = "deckSliderValue";
  track.className = "deckFaderTrack";
  track.append(input);
  tile.append(track, output);
  return bindDeckSlider({ input, output, send });
}
export function bindDeckSlider({ input, output, send, onError = () => {}, interval = 120 }) {
  let dragging = false,
    pointerDown = false,
    dirty = false,
    flight = false,
    timer,
    idleTimer,
    latest = Number(input.value),
    sent = null,
    protectUntil = 0,
    lastSentAt = 0,
    touch = null,
    activePointer = null,
    editor = null,
    painted = null,
    closed = false;
  const paint = () => {
    if (painted === input.value && output.textContent === input.value + "%") return;
    painted = input.value;
    output.textContent = input.value + "%";
    input.style.setProperty("--slider-level", input.value + "%");
    const min = Number(input.min) || 0,
      max = Number(input.max) || 100;
    input.parentElement?.style.setProperty(
      "--slider-level",
      Math.max(0, Math.min(100, ((Number(input.value) - min) / (max - min)) * 100)) + "%",
    );
  };
  async function flush() {
    clearTimeout(timer);
    timer = null;
    if (closed || flight || !dirty) return;
    flight = true;
    dirty = false;
    sent = latest;
    lastSentAt = Date.now();
    protectUntil = Date.now() + 1800;
    try {
      const ok = await send(sent);
      if (ok === false) throw Error("slider_change_unconfirmed");
    } catch (error) {
      protectUntil = 0;
      onError(error);
    } finally {
      flight = false;
      if (dirty && !closed)
        timer = setTimeout(flush, Math.max(0, interval - (Date.now() - lastSentAt)));
    }
  }
  function changed(snap = true) {
    const previous = latest;
    const min = Number(input.min) || 0,
      max = Number(input.max) || 100,
      increment = Number(input.dataset.increment) || Number(input.step) || 1,
      raw = Number(input.value),
      nearest = Math.max(min, Math.min(max, min + Math.round((raw - min) / increment) * increment));
    if (snap) input.value = String(Math.abs(max - raw) <= Math.abs(nearest - raw) ? max : nearest);
    dirty = dirty || Number(input.value) !== latest;
    latest = Number(input.value);
    protectUntil = Date.now() + 1800;
    paint();
    if (latest !== previous)
      input.dispatchEvent(
        new CustomEvent("ravelink-slider-change", {
          bubbles: true,
          detail: { value: latest, previous },
        }),
      );
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!pointerDown) dragging = false;
    }, 200);
    if (!flight && !timer)
      timer = setTimeout(flush, Math.max(0, interval - (Date.now() - lastSentAt)));
  }
  input.addEventListener("pointerdown", (event) => {
    activePointer = event.pointerId;
    window.addEventListener("pointerup", releasePointer, true);
    window.addEventListener("pointercancel", releasePointer, true);
    if (event.pointerType === "touch") {
      event.preventDefault();
      const surface = input.closest("[data-slider-orientation],.deckWindowsPanel"),
        vertical =
          (surface?.dataset.sliderOrientation || surface?.dataset.orientation || "horizontal") ===
          "vertical";
      touch = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        value: Number(input.value),
        vertical,
        bounds: input.getBoundingClientRect(),
        locked: false,
        abandoned: false,
        after: performance.now() + (!vertical && input.closest('[data-paged="true"]') ? 200 : 0),
      };
      input.setPointerCapture?.(event.pointerId);
    }
    pointerDown = dragging = true;
    input.dataset.dragging = "true";
    clearTimeout(idleTimer);
  });
  for (const event of ["touchstart", "touchmove"])
    input.addEventListener(event, (e) => e.preventDefault(), { passive: false });
  input.addEventListener("pointermove", (event) => {
    if (!touch || touch.id !== event.pointerId || touch.abandoned) return;
    const along = touch.vertical ? touch.y - event.clientY : event.clientX - touch.x,
      across = touch.vertical ? event.clientX - touch.x : touch.y - event.clientY;
    if (Math.hypot(along, across) > 8) touch.moved = true;
    if (!touch.locked) {
      if (
        (Math.abs(across) > 8 && Math.abs(across) > Math.abs(along) * 1.15) ||
        (Math.abs(along) > 8 && performance.now() < touch.after)
      ) {
        touch.abandoned = true;
        delete input.dataset.dragging;
        return;
      }
      if (Math.abs(along) < 6 || Math.abs(along) < Math.abs(across) * 1.15) return;
      touch.locked = true;
      input.dataset.touchAdjusting = "true";
    }
    event.preventDefault();
    const bounds = touch.bounds,
      min = Number(input.min) || 0,
      max = Number(input.max) || 100,
      step = Number(input.step) || 1,
      travel = Math.max(1, (touch.vertical ? bounds.height : bounds.width) - 16),
      value = Math.max(min, Math.min(max, touch.value + (along / travel) * (max - min)));
    input.value = String(min + Math.round((value - min) / step) * step);
    changed();
  });
  input.addEventListener("input", () => {
    // Some browsers move a native range on touch-down even when its pointer
    // event was canceled. Let the touch handler distinguish a tap from a swipe.
    if (touch) input.value = String(latest);
    else changed();
  });
  // Mixer feedback may sit between snap points. Both keyboard and buttons
  // advance to the adjacent point, including a partial step at the maximum.
  function stepValue(direction) {
    const min = Number(input.min) || 0,
      max = Number(input.max) || 100,
      increment = Number(input.dataset.increment) || Number(input.step) || 1,
      position = (Number(input.value) - min) / increment,
      index = direction > 0 ? Math.floor(position) + 1 : Math.ceil(position) - 1;
    return Math.max(min, Math.min(max, min + index * increment));
  }
  input.addEventListener("keydown", (event) => {
    const increment = Number(input.dataset.increment) || Number(input.step) || 1;
    if (
      increment <= Number(input.step) ||
      !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
    )
      return;
    event.preventDefault();
    const min = Number(input.min) || 0,
      max = Number(input.max) || 100,
      up = ["ArrowUp", "ArrowRight"].includes(event.key);
    input.value = String(
      event.key === "Home" ? min : event.key === "End" ? max : stepValue(up ? 1 : -1),
    );
    changed(false);
  });
  input.addEventListener("change", () => {
    dragging = false;
    changed();
    void flush();
  });
  function releasePointer(event) {
    if (event?.pointerId !== undefined && event.pointerId !== activePointer) return;
    if (event?.type === "pointerup" && touch && !touch.locked && !touch.abandoned && !touch.moved) {
      const bounds = input.getBoundingClientRect(),
        min = Number(input.min) || 0,
        max = Number(input.max) || 100,
        travel = Math.max(1, (touch.vertical ? bounds.height : bounds.width) - 16),
        distance = touch.vertical
          ? bounds.bottom - event.clientY - 8
          : event.clientX - bounds.left - 8;
      input.value = String(Math.max(min, Math.min(max, min + (distance / travel) * (max - min))));
      changed();
    }
    pointerDown = dragging = false;
    activePointer = null;
    touch = null;
    window.removeEventListener("pointerup", releasePointer, true);
    window.removeEventListener("pointercancel", releasePointer, true);
    delete input.dataset.touchAdjusting;
    delete input.dataset.dragging;
    clearTimeout(idleTimer);
    if (dirty) void flush();
  }
  input.addEventListener("blur", () => releasePointer());
  function exactValue() {
    if (input.disabled || closed || editor) return;
    editor = document.createElement("input");
    editor.type = "number";
    editor.inputMode = "numeric";
    editor.className = "deckSliderExact";
    editor.min = input.min;
    editor.max = input.max;
    editor.step = input.step;
    editor.value = input.value;
    editor.setAttribute(
      "aria-label",
      (input.getAttribute("aria-label") || "Volume") + " exact percent",
    );
    output.hidden = true;
    output.after(editor);
    const finish = (commit, explicit = false) => {
      if (!editor) return;
      if (closed || input.disabled) commit = false;
      if (commit && (!editor.value || !editor.reportValidity())) return;
      const value = editor.value,
        field = editor;
      editor = null;
      field.remove();
      output.hidden = false;
      if (commit) {
        input.value = value;
        // An idle placeholder is not a confirmed value. Enter can request it
        // explicitly, while opening and leaving the editor must do nothing.
        if (explicit && ["Idle", "Check volume"].includes(output.dataset.session)) dirty = true;
        changed(false);
        void flush();
      }
    };
    editor.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (["Enter", "Escape"].includes(event.key)) {
        event.preventDefault();
        finish(event.key === "Enter", true);
      }
    });
    editor.addEventListener("blur", () => finish(true));
    editor.focus({ preventScroll: true });
    editor.select();
  }
  output.tabIndex = 0;
  output.setAttribute("role", "button");
  output.title = "Set exact volume";
  output.addEventListener("click", (event) => {
    event.stopPropagation();
    exactValue();
  });
  output.addEventListener("keydown", (event) => {
    if (["Enter", " "].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      exactValue();
    }
  });
  const control = {
    sync(value) {
      if (!Number.isFinite(value)) return;
      if (
        !editor &&
        !dragging &&
        !dirty &&
        !flight &&
        (value === latest || Date.now() >= protectUntil)
      ) {
        input.value = value;
        latest = value;
        paint();
      }
    },
    close() {
      closed = true;
      steps.close();
      releasePointer();
      editor?.remove();
      editor = null;
      output.hidden = false;
      delete input.dataset.dragging;
      delete input.dataset.touchAdjusting;
      touch = null;
      clearTimeout(timer);
      clearTimeout(idleTimer);
    },
    cancel() {
      dirty = false;
      steps.cancel();
      releasePointer();
      dragging = pointerDown = false;
      delete input.dataset.dragging;
      delete input.dataset.touchAdjusting;
      touch = null;
      clearTimeout(timer);
      timer = null;
      clearTimeout(idleTimer);
    },
  };
  const steps = createSliderSteps({
    input,
    adjust(direction) {
      if (closed || input.disabled) return;
      input.value = String(stepValue(direction));
      changed(false);
    },
    finish: () => {
      if (!closed && dirty) void flush();
    },
  });
  controls.set(input, control);
  paint();
  return control;
}
