/** Keep the active task and guide reachable. Remember exactly which nodes we changed. */
import "./setup-pointer.js";
import { cancelSetupNavigation, setupWorkspace, selectMainTab } from "./feature-navigation.js";
const channel = "ravelink-feature-ui-v1";
function nextSetupTab(destination) {
  const { view, page } = setupWorkspace(destination);
  const key =
    { deck: "dashboard", fixtures: "lights", lights: "lights", overlays: "overlays" }[
      destination
    ] || "features";
  const main = view?.tab || document.querySelector('[data-tab="' + key + '"]');
  if (main && !main.classList.contains("active")) {
    if (main.matches(".navigationHidden,[hidden]")) {
      // Preserve the user's menu layout when a workspace is explicitly hidden.
      selectMainTab(main.dataset.tab);
      view?.open();
    } else {
      const menu = main.closest("details:not([open])");
      return menu ? menu.querySelector("summary") : main;
    }
  }
  if (view)
    return view.panel.querySelector('[data-page="' + page + '"]:not([aria-pressed="true"])');
  const selector = {
    dashboard: '#deckButtonMode:not([aria-pressed="true"])',
    lights: destination === "fixtures" ? '[data-light-tab="fixtures"]:not(.active)' : null,
    features: '[data-maintenance="packages"]:not([aria-selected="true"])',
  }[key];
  return selector && document.querySelector(selector);
}
export function setupFocus(guide) {
  let sequence = 0,
    frame,
    interval,
    target;
  const muted = new Set();
  let pointer, pointerDoc, navigation;
  function prompt(next, key) {
    const doc = next.id === "overlayDesignerFrame" ? next.contentDocument : document;
    if (!doc?.body) return;
    if (pointerDoc !== doc) {
      pointer?.clear();
      pointerDoc = doc;
      pointer = window.createSetupPointer(doc);
    }
    pointer.show(key, (find, seen) => {
      if (key.startsWith("install-") && next.matches("button"))
        return [".setupActiveTarget", "Select this to continue"];
      if (key === "deck") {
        if (!find("#deckEditor[open]"))
          return seen.has("deckSaveButton") || seen.has("deckDeleteButton")
            ? undefined
            : ["#deckQuickAdd", "Add a button"];
        if (find(".deckLab"))
          return find(".deckLabResult:not(:empty)") || !find(".deckLabControls .primary:enabled")
            ? ["#deckEditorTab0", "Return to Actions to review the flow"]
            : [".deckLabControls .primary", "Preview this gesture without running it"];
        if (find(".deckRecipePanel"))
          return ["#deckEditorTab0", "Import a draft here or return to Actions"];
        if (find("#deckAppearancePanel"))
          return ["#deckEditorTab0", "Return to Actions to review the flow"];
        if (find("#deckActionSearch")) {
          const result = find(".deckActionChoice");
          return find("#deckActionSearch").value.trim() && result
            ? [result, "Choose a result to add it"]
            : [
                "#deckActionSearch",
                result ? "Search or choose a shortcut" : "Try another search or category",
              ];
        }
        if (find(".deckStartChoice"))
          return [".deckStartChoice", "Choose a starting point or use a preset"];
        const type = find("#deckButtonBehavior")?.value;
        if (!type) return;
        const flows = doc.querySelectorAll("#deckActionsPanel .deckButtonForm > .deckSequence");
        if (type === "slider" && !flows[0]?.querySelector(".deckStep"))
          return [".deckBrowse", "Choose a slider"];
        if (type !== "folder" && type !== "slider") {
          for (const [index, flow] of Array.from(flows).entries()) {
            if (index && type !== "toggle") continue;
            if (!flow.querySelector(".deckStep"))
              return [
                flow.querySelector(".deckFlowSelectTarget"),
                index ? "Choose the second press action" : "Choose an action, wait or condition",
              ];
          }
          const source = Array.from(
            doc.querySelectorAll(
              "#deckActionsPanel .deckFlowCondition select:first-of-type, #deckActionsPanel .deckStepHeading select",
            ),
          ).find((el) => !el.value && el.getClientRects().length);
          if (source) return [source, "Choose what this step uses"];
          const branch = find(
            ".deckFlowGroup[data-step-kind=if]:not(:has(.deckFlowBranch .deckStep)) > .deckFlowBranch > .deckSequenceTools > .deckFlowSelectTarget",
          );
          if (branch) return [branch, "Add a step to Then or Otherwise"];
          const empty = find(
            "#deckActionsPanel .deckFlowGroup:not([data-step-kind=if]) > .deckFlowBranch:not(:has(.deckStep)) .deckFlowSelectTarget",
          );
          if (empty) return [empty, "Choose an action for this group"];
        }
        const invalid = find("#deckActionsPanel :is(input,textarea,select):invalid");
        if (invalid) return [invalid, "Complete this setting"];
        const name = find("#deckButtonName")?.value.trim();
        if (!name || name === "New button")
          return [
            "#deckButtonName",
            type === "folder"
              ? "Check the page to open, then name your button"
              : "Give your button a name",
          ];
        return [
          "#deckSaveButton",
          type === "folder"
            ? "Check the page to open before saving"
            : "Try the Test tab or save your button without running it",
        ];
      }
      if (key === "overlays") {
        if (seen.has("copyUrl")) return;
        if (find("#outputDialog[open]")) return ["#copyUrl", "Copy the URL for OBS"];
        if (find("#catalogDialog[open]")) return ["#widgetSearch", "Find and choose a widget"];
        if (seen.has("save")) return ["#openOutput", "Open OBS setup"];
        if (seen.has("widget") || find("#layers button"))
          return ["#save", "Position your widget, then save"];
        return find("#add") ? ["#add", "Add a widget"] : ["#toggleLayers", "Show the layers"];
      }
      if (key === "lights") {
        if (!seen.has("brand")) return ["[data-fixture-brand]", "Choose your light brand"];
        if (find("#pairHueManual")) return ["#pairHueManual", "Press the bridge button, then pair"];
        if (
          !seen.has("device") &&
          find("#fixtureLanDiscovery button,#fixtureActionResult .discoveryRow button")
        )
          return [
            "#fixtureLanDiscovery button,#fixtureActionResult .discoveryRow button",
            "Choose your device",
          ];
        const discover = find("#discoverHue,#discoverWiz,#discoverGovee");
        if (discover && !seen.has(discover.id)) return ["#" + discover.id, "Find your lights"];
        for (const id of ["fixtureId", "fixtureName", "fixtureBridgeIp", "fixtureIp"])
          if (find("#" + id)?.value === "") return ["#" + id, "Fill in this field"];
        return ["#saveFixture", "Check the settings, then save"];
      }
    });
  }
  function restore() {
    for (const el of muted) {
      el.inert = false;
      el.classList.remove("setupMuted");
    }
    muted.clear();
    target?.classList.remove("setupActiveTarget");
    target = null;
  }
  function signal(el, step) {
    el?.contentWindow?.postMessage({ channel, type: "setup-focus", step }, location.origin);
  }
  function align(event) {
    if (
      !frame ||
      event.source !== frame.contentWindow ||
      event.origin !== location.origin ||
      event.data?.channel !== channel ||
      event.data.type !== "setup-anchor" ||
      !Number.isInteger(event.data.top)
    )
      return;
    const current = frame;
    requestAnimationFrame(() => {
      if (frame !== current || frame.hidden) return;
      const bounds = frame.getBoundingClientRect(),
        y = bounds.top + Math.min(bounds.height, Math.max(0, event.data.top));
      const available = guide.getBoundingClientRect().top;
      const review = guide.dataset.currentStep === "permissions";
      if (review || y < 55 || y > available - 90)
        window.scrollBy({
          top: y - (review ? Math.max(58, available * 0.15) : available * 0.5),
          behavior: "instant",
        });
    });
  }
  window.addEventListener("message", align);
  function clear() {
    pointer?.clear();
    pointerDoc = null;
    sequence++;
    cancelSetupNavigation();
    clearInterval(interval);
    navigation?.abort();

    signal(frame, "clear");
    if (target?.id === "overlayDesignerFrame")
      target.contentDocument?.body?.removeAttribute("data-setup");
    frame = null;

    restore();
  }
  function highlight(node) {
    if (node === target) return;
    restore();
    target = node;
    node.classList.add("setupActiveTarget");
    for (let child = node; child && child !== document.body; child = child.parentElement) {
      for (const el of child.parentElement.children) {
        if (
          el === child ||
          el.contains(guide) ||
          el.inert ||
          el.hidden ||
          el.matches(
            "script,style,dialog,[role=dialog],.deckEditor,.modal,[role=alert],[role=status]",
          )
        )
          continue;
        muted.add(el);
        el.classList.add("setupMuted");
        el.inert = true;
      }
    }
  }
  async function show(step) {
    clear();
    const revision = sequence;
    await globalThis.coreStartup;
    if (revision !== sequence) return;
    const find = () => {
      if (revision !== sequence) return;
      const tab = nextSetupTab(step.destination);
      if (tab && tab.getClientRects().length) {
        if (target !== tab) {
          signal(frame, "clear");
          frame = null;
          pointer?.clear();
          highlight(tab);
          pointerDoc = document;
          pointer = window.createSetupPointer(document);
          tab.focus({ preventScroll: true });
          const label = (tab.querySelector("strong") || tab).textContent.trim();
          pointer.show(step.id, () => [".setupActiveTarget", "Open " + label]);
        }
        return;
      }
      const panel = document.querySelector("main > [data-panel]:not([hidden])");
      if (!panel) return;
      const button =
        step.packageId &&
        panel.querySelector(
          '[data-feature-install="' +
            step.packageId +
            '"],[data-feature-toggle="' +
            step.packageId +
            '"],[data-feature-restart="' +
            step.packageId +
            '"]',
        );
      const selector = {
        lights: '[data-light-panel="fixtures"]',
        deck: "#deckQuickAdd",
        overlays: "#overlayDesignerFrame",
      }[step.id];
      const next =
        (button?.dataset.enable === "0"
          ? button.closest("tr")?.querySelector(".modIdentity")
          : button) ||
        panel.querySelector(selector || ".featurePageFrame:not([hidden])") ||
        panel;
      if (target !== next) {
        pointer?.clear();
        if (frame && frame !== next) {
          signal(frame, "clear");
          frame = null;
        }
        highlight(next);
        if (next.matches(".featurePageFrame")) frame = next;
        const top = next.getBoundingClientRect().top;
        if (top < 0 || top > guide.getBoundingClientRect().top - 120)
          next.scrollIntoView({ block: "start", behavior: "instant" });
      }
      if (next.id === "overlayDesignerFrame")
        next.contentDocument?.body?.setAttribute("data-setup", "active");
      if (!frame) prompt(next, step.id);
      if (frame?.dataset.ready === "true") {
        signal(frame, step.focusKey || step.id);
      }
    };
    navigation = new AbortController();
    const advance = () => requestAnimationFrame(find);
    for (const event of ["click", "toggle"])
      document.addEventListener(event, advance, { capture: true, signal: navigation.signal });
    find();
    interval = setInterval(find, 700);
  }
  return { clear, show };
}
