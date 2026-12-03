const key = "groby-light-saved-colors";

function readColors() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(saved)) return saved.filter((value) => /^#[0-9a-f]{6}$/.test(value));
  } catch {
    // The palette can still be used in this window if storage is unavailable.
  }
  return [];
}

let colors = readColors();
const editors = new Set();

function update(colorsNext) {
  colors = colorsNext;
  try {
    localStorage.setItem(key, JSON.stringify(colors));
  } catch {
    // Keep the choices for the rest of this session.
  }
  editors.forEach((render) => render());
}

window.addEventListener("storage", (event) => {
  if (event.key === key || event.key === null) {
    colors = readColors();
    editors.forEach((render) => render());
  }
});

export function savedLightColors(id, picker) {
  const root = document.getElementById(id);
  const list = root.querySelector("[data-saved-color-list]");
  const save = root.querySelector("[data-save-color]");
  const preview = picker.parentElement.querySelector("[data-saved-color-value]");
  function sync() {
    if (preview) preview.textContent = picker.value.toUpperCase();
    save.disabled = colors.includes(picker.value);
  }
  function render() {
    sync();
    list.hidden = colors.length === 0;
    list.replaceChildren(
      ...colors.map((color) => {
        const label = color.toUpperCase();
        const tile = document.createElement("span");
        const pick = document.createElement("button");
        pick.type = "button";
        pick.dataset.savedColor = color;
        pick.setAttribute("aria-label", `Use saved color ${label}`);
        pick.style.setProperty("--saved-color", color);
        pick.textContent = label;
        pick.onclick = () => {
          if (picker.disabled) return;
          picker.value = color;
          picker.dispatchEvent(new Event("input", { bubbles: true }));
        };
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "×";
        remove.setAttribute("aria-label", `Remove saved color ${label}`);
        remove.onclick = () => {
          update(colors.filter((entry) => entry !== color));
          (list.querySelector("button") || save).focus();
        };
        tile.append(pick, remove);
        return tile;
      }),
    );
  }
  picker.addEventListener("input", sync);
  picker.addEventListener("change", sync);
  save.onclick = () => {
    const color = picker.value;
    if (colors.includes(color)) return;
    update([...colors, color]);
    list.querySelector(`[data-saved-color="${color}"]`)?.focus();
  };
  editors.add(render);
  render();
  return sync;
}
