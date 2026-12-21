import { initRoomAnimationStudio } from "./room-animation-studio.js";
import { lightBrowser } from "./led-light-browser.js";
import { ledEffectBrowser } from "./led-effect-browser.js";
import { initLedColor } from "./led-color-editor.js";

const ui = window.RaveLinkCoreUi;
const $ = (id) => document.getElementById(id);
const lightTab = (name) => document.querySelector(`[data-light-tab="${name}"]`);
const studio = lightTab("profiles"),
  control = lightTab("control");
const studioTabs = [...document.querySelectorAll("[data-studio-tab]")];
const studioPanels = [...document.querySelectorAll("[data-studio-panel]")];
const tabs = [...document.querySelectorAll("[data-led-view]")];
const panes = [...document.querySelectorAll("[data-led-pane]")];
const lights = lightBrowser(ui, targetChanged);
const effects = ledEffectBrowser({ ui, lights, openAnimation });
let workspace = "animations";
let animations;
const lightsVisible = () => control.closest('[data-panel="lights"]').getClientRects().length > 0;
const isOpen = (tab) => tab.getAttribute("aria-selected") === "true" && lightsVisible();
initLedColor(ui.applyLightTemperature);

function openAnimations() {
  animations ||= initRoomAnimationStudio(ui);
  return animations.open();
}
function showStudio(name) {
  workspace = name;
  for (const button of studioTabs)
    button.setAttribute("aria-pressed", String(button.dataset.studioTab === name));
  for (const panel of studioPanels) panel.hidden = panel.dataset.studioPanel !== name;
  if (name === "animations") void openAnimations();
  else animations?.hide();
}
async function openAnimation(id, fixtureId, { effectOptions, playback } = {}) {
  const targets = effectOptions && lights.effectTarget();
  studio.click();
  showStudio("animations");
  if (effectOptions) await animations.selectEffect(id, effectOptions, targets);
  else if (id) await animations.selectAnimation(id, playback);
  else await openAnimations();
  if (fixtureId) animations.selectFixture(fixtureId);
}
function showLighting(name) {
  for (const button of tabs)
    button.setAttribute("aria-pressed", String(button.dataset.ledView === name));
  for (const pane of panes) pane.hidden = pane.dataset.ledPane !== name;
  if (name === "effects") void effects.refresh();
  if (name === "profiles") {
    targetChanged();
    window.dispatchEvent(new Event("ravelink:open-quick-profiles"));
  }
}
function targetChanged() {
  effects.targetChanged();
  window.dispatchEvent(
    new CustomEvent("ravelink:led-target", {
      detail: { fixtureIds: lights.effectTarget() },
    }),
  );
}
for (const tab of tabs) tab.onclick = () => showLighting(tab.dataset.ledView);
for (const button of studioTabs) button.onclick = () => showStudio(button.dataset.studioTab);
$("roomGuideBack").onclick = () => {
  showStudio("animations");
  studioTabs.find((button) => button.dataset.studioTab === "animations")?.focus();
};
for (const button of document.querySelectorAll(".roomGuidePicture")) {
  button.onclick = () => {
    const source = button.querySelector("img");
    const image = $("roomGuideImage");
    image.src = source.currentSrc || source.src;
    image.alt = source.alt;
    $("roomGuideImageTitle").textContent = button.closest("li").querySelector("h5").textContent;
    $("roomGuideImageDialog").showModal();
  };
}
$("ledEditProfiles").onclick = () => {
  studio.click();
  showStudio("profiles");
  window.dispatchEvent(
    new CustomEvent("ravelink:open-light-profile", {
      detail: $("ledProfileEditor").dataset.profileId,
    }),
  );
};
$("ledOpenStudio").onclick = () => void openAnimation();
$("ledEditStrip").onclick = () => void openAnimation(undefined, lights.selectedFixture()?.id);
window.addEventListener("ravelink:edit-strip-placement", async ({ detail }) => {
  await openAnimation();
  animations.editPlacement(detail.fixtureId);
});
$("lightTarget").addEventListener("change", targetChanged);
function refreshControl() {
  void lights.load();
  void effects.refresh();
}
window.addEventListener("ravelink:fixtures-changed", () => {
  effects.invalidateDevices();
  lights.refresh();
  if (isOpen(control)) void effects.refresh();
  if (isOpen(studio) && workspace === "animations") animations?.refresh();
});
for (const tab of document.querySelectorAll("[data-light-tab]"))
  tab.addEventListener("click", () => {
    if (tab === studio) showStudio(workspace);
    else animations?.hide();
    if (tab === control) refreshControl();
  });
window.addEventListener("ravelink:main-tab", ({ detail }) => {
  if (detail !== "lights") return;
  if (isOpen(studio)) showStudio(workspace);
  if (isOpen(control)) refreshControl();
});
let pollTimer,
  polling = false;
function schedulePoll() {
  clearTimeout(pollTimer);
  if (polling || document.hidden || !isOpen(control)) return;
  pollTimer = setTimeout(async () => {
    if (document.hidden || !isOpen(control)) return;
    polling = true;
    try {
      await effects.poll();
    } finally {
      polling = false;
      schedulePoll();
    }
  }, 1400);
}
const pollVisibility = new MutationObserver(schedulePoll);
pollVisibility.observe(control, { attributes: true, attributeFilter: ["aria-selected"] });
pollVisibility.observe(control.closest('[data-panel="lights"]'), {
  attributes: true,
  attributeFilter: ["class", "hidden", "style"],
});
window.addEventListener("ravelink:main-tab", schedulePoll);
document.addEventListener("visibilitychange", schedulePoll);
schedulePoll();
