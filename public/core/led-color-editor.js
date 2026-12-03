import { savedLightColors } from "./light-saved-colors.js";

const $ = (id) => document.getElementById(id);
const clamp = (n) => Math.max(0, Math.min(1, n));

export function initLedColor(applyTemperature) {
  const plane = $("ledColorPlane"),
    hue = $("ledHue"),
    picker = $("colorPicker");
  let saturation = 1,
    value = 1;
  const refresh = () => {
    plane.style.setProperty("--hue", hue.value);
    plane.style.setProperty("--color-x", `${saturation * 100}%`);
    plane.style.setProperty("--color-y", `${(1 - value) * 100}%`);
    plane.style.setProperty("--picked-color", picker.value);
  };
  function fromPicker() {
    const [r, g, b] = [1, 3, 5].map(
      (start) => parseInt(picker.value.slice(start, start + 2), 16) / 255,
    );
    const max = Math.max(r, g, b),
      delta = max - Math.min(r, g, b);
    value = max;
    saturation = max ? delta / max : 0;
    if (delta) {
      const phase =
        r === max ? (g - b) / delta : g === max ? 2 + (b - r) / delta : 4 + (r - g) / delta;
      hue.value = (Math.round(phase * 60) + 360) % 360;
    }
    refresh();
  }
  function compose() {
    const h = Number(hue.value) / 60;
    const color = [5, 3, 1].map((n) => {
      const sector = (n + h) % 6;
      const v = value * (1 - saturation * Math.max(0, Math.min(sector, 4 - sector, 1)));
      return Math.round(v * 255)
        .toString(16)
        .padStart(2, "0");
    });
    picker.value = "#" + color.join("");
    refresh();
  }
  function point(event) {
    const box = plane.getBoundingClientRect();
    saturation = clamp((event.clientX - box.left) / box.width);
    value = 1 - clamp((event.clientY - box.top) / box.height);
    compose();
    picker.dispatchEvent(new Event("input"));
  }
  plane.onpointerdown = (event) => {
    if (picker.disabled || event.button !== 0) return;
    plane.setPointerCapture(event.pointerId);
    point(event);
  };
  plane.onpointermove = (event) => {
    if (plane.hasPointerCapture(event.pointerId)) point(event);
  };
  hue.oninput = () => {
    compose();
    picker.dispatchEvent(new Event("input"));
  };
  picker.addEventListener("input", fromPicker);
  picker.addEventListener("change", fromPicker);
  savedLightColors("ledSavedColors", picker);
  const setMode = (white) => {
    $("ledRgbControls").hidden = white;
    $("ledWhiteControls").hidden = !white;
    $("ledRgbMode").setAttribute("aria-pressed", String(!white));
    $("ledWhiteMode").setAttribute("aria-pressed", String(white));
  };
  $("ledRgbMode").onclick = () => setMode(false);
  $("ledWhiteMode").onclick = () => setMode(true);
  const kelvin = $("ledKelvin");
  kelvin.oninput = () => {
    $("ledKelvinValue").value = kelvin.value + " K";
    applyTemperature(kelvin.valueAsNumber);
  };
  for (const button of document.querySelectorAll("[data-led-kelvin]"))
    button.onclick = () => {
      if (kelvin.disabled) return;
      kelvin.value = button.dataset.ledKelvin;
      kelvin.oninput();
    };
  fromPicker();
}
