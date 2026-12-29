/**
 * Feature presentation.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#request-security-and-the-feature-ui-relay
 */
const tasks = require("./feature-task-navigation");
const feedback = require("../../../../public/core/action-feedback");
const choices = require("../../../../public/core/visible-choices");
const colors = require("../../../../public/core/presentation-colors");
const dismissibles = require("../../../../public/core/dismissible-surfaces");
const fs = require("node:fs");
const path = require("node:path");
const pointer = require("../../../../public/core/setup-pointer");
const guide = require("./feature-setup-pointer");
const surfaceCss = ["setup-pointer.css", "theme-surfaces.css", "workspace-density.css"]
  .map((file) => fs.readFileSync(path.join(__dirname, "../../../../public/core", file), "utf8"))
  .join("\n");
function contributionPresentation(createPointer, guideStep) {
  const pointer = createPointer(document, (top) =>
    parent.postMessage({ channel, type: "setup-anchor", top }, "*"),
  );
  const channel = "ravelink-feature-ui-v1";
  const connectionTab = '[data-task="Connection"][aria-pressed="false"]';
  const tabs = {
    login: connectionTab,
    twitch: connectionTab,
    "request-access": connectionTab,
    method: '[data-automation-category="builtin"][aria-pressed="false"]',
    command:
      '.automationCategories:not(:has([data-automation-category="reward"][aria-pressed="true"])) [data-automation-category="command"][aria-pressed="false"]',
    music: '.playerViewTabs [data-view="setup"][aria-selected="false"]',
    moderation: '.playerViewTabs [data-view="moderation"][aria-selected="false"]',
    playback: '.playerViewTabs [data-view="player"][aria-selected="false"]',
    transfers: "#transfersTab:not(.primary)",
  };
  document.addEventListener(
    "click",
    (event) => {
      const step = document.documentElement.dataset.setupFocus;
      if (step && step !== "clear" && event.target.closest("[data-setup-next]"))
        requestAnimationFrame(() => {
          if (document.documentElement.dataset.setupFocus === step) spotlight(step);
        });
    },
    true,
  );
  // Keep the actual controls in place, including nested dialogs and validation errors.
  function spotlight(step) {
    const choices = {
      transfers:
        "#transfersTab,#transferRoute,#transferSteps,.transferStep:not([hidden]),#transferActivity,#transferNotice,#transferAccountSetup",
      "overlay-style": "#designer-presets,#preview,#status,#save",
      "overlay-preview": "#clean-preview,#preview,#save,#status",
      "overlay-obs": "#designer-obs,#designer-obs-dialog,#status,#save",

      login:
        "#begin,#activation:not([hidden]),#identity,#notice,#permissionSummary,#developerApplication:not([hidden])",
      twitch:
        "#checkPermissions,#uncheckPermissions,#permissionCount,#permissionGroups,#permissionSummary",
      "request-access":
        '#checkPermissions,#uncheckPermissions,#permissionCount,#permissionGroups [data-permission="chat-read"],#permissionGroups [data-permission="chat-send"],#permissionGroups [data-permission="roles"],#permissionGroups .permissionCard:has(input:checked),#permissionGroups [data-permission="rewards"],#permissionSummary',
      method: '[data-builtin="song_request"],#notice',
      music: '.playerProviderPicker,#songSetupPage,.playerViewTabs [data-view="setup"]',
      moderation: "#chatCommandSettings",
      playback: '#songPlaybackPage,.playerViewTabs [data-view="player"]',
      command: document.querySelector("#editor:not([hidden])")
        ? "#editor,#notice"
        : '.automationExamples:not([hidden]),#newAutomation,[data-automation-category="command"],[data-automation-category="reward"]',
    };
    if (
      (step === "request-access" || step === "twitch" || step === "login") &&
      document.querySelector("#activation:not([hidden])")
    )
      choices[step] = "#activation,#notice";
    if (step === "music" && document.querySelector("#combinedPreview[open]"))
      choices.music = "#combinedPreview";
    const tab = tabs[step] && document.querySelector(tabs[step]);
    if (tab) choices[step] = tabs[step];
    const keep = choices[step] ? [...document.querySelectorAll(choices[step])] : [];
    const muted = new Set();
    if (keep.length) {
      keep.push(
        ...document.querySelectorAll('dialog[open],[role="dialog"]:not([hidden]),[role="alert"]'),
      );
      const path = new Set(keep);
      for (const node of keep)
        for (let parent = node.parentElement; parent; parent = parent.parentElement)
          path.add(parent);
      for (const parent of path) {
        if (parent === document.documentElement || keep.some((node) => node.contains(parent)))
          continue;
        for (const child of parent.children) {
          if (!path.has(child) && !child.matches("script,style,template,dialog,.setupPointer"))
            muted.add(child);
        }
      }
    }
    for (const node of document.querySelectorAll(".setupPeripheral"))
      if (!muted.has(node)) node.classList.remove("setupPeripheral");
    for (const node of muted)
      if (!node.classList.contains("setupPeripheral")) node.classList.add("setupPeripheral");
    if (step === "clear") pointer.clear();
    else if (tab) pointer.show(step, () => [tabs[step], "Open " + tab.textContent.trim()]);
    else pointer.show(step, (find, seen) => guideStep(step, find, seen));
  }
  const fixedViewport = document.documentElement.hasAttribute("data-feature-viewport");
  let scheduled = false,
    lastHeight = 0;
  const report = () => {
    if (fixedViewport || scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const bounds = document.body.getBoundingClientRect();
      if (!bounds.width) return;
      const style = getComputedStyle(document.body);
      const height = Math.ceil(
        Math.max(bounds.height, document.body.scrollHeight) +
          (Number.parseFloat(style.marginTop) || 0) +
          (Number.parseFloat(style.marginBottom) || 0),
      );
      // Focus can scroll a short iframe before its parent applies the new height.
      // Once it fits, keep scrolling owned by the surrounding control panel.
      if (parent !== window && innerHeight >= height && (scrollX || scrollY)) scrollTo(0, 0);
      if (height === lastHeight) return;
      lastHeight = height;
      parent.postMessage({ channel, type: "feature-height", height, contentHeight: true }, "*");
    });
  };
  window.addEventListener("message", (event) => {
    if (event.source !== parent || event.data?.channel !== channel) return;
    if (["presentation", "layout-profile"].includes(event.data.type)) {
      const profile = event.data.profile;
      if (
        ["normal", "compact", "spacious", "sidebar"].includes(profile) &&
        document.documentElement.dataset.workspaceProfile !== profile
      ) {
        document.documentElement.dataset.workspaceProfile = profile;
        report();
      }
    }
    if (event.data.type === "setup-focus") {
      const step = event.data.step;
      if (
        ![
          "twitch",
          "login",
          "request-access",
          "transfers",
          "overlay-style",
          "overlay-preview",
          "overlay-obs",
          "method",
          "command",
          "moderation",
          "playback",
          "music",
          "clear",
        ].includes(step)
      )
        return;
      const root = document.documentElement;
      if (root.dataset.setupFocus === step) return spotlight(step);
      root.dataset.setupFocus = step;
      const all = document.getElementById("checkPermissions");
      if (all) {
        all.dataset.originalLabel ??= all.textContent;
        all.textContent = ["twitch", "request-access"].includes(step)
          ? "Select all"
          : all.dataset.originalLabel;
      }
      spotlight(step);
      return;
    }
    if (event.data.type === "setup-view") {
      if (event.data.target === "transfer-guide")
        document.querySelector("#transfersTab:not(.primary)")?.click();
      if (event.data.target === "song-moderation")
        document.querySelector('.playerViewTabs [data-view="moderation"]')?.click();
      if (event.data.target === "song-playback")
        document.querySelector('.playerViewTabs [data-view="player"]')?.click();
      if (event.data.target === "song-setup")
        document.querySelector('.playerViewTabs [data-view="setup"]')?.click();
      if (event.data.target === "song-requests") {
        document.querySelector('[data-automation-category="builtin"]')?.click();
        document.getElementById("automationList")?.scrollIntoView({ block: "nearest" });
      }
      if (event.data.target === "automation-presets") {
        document.querySelector('[data-automation-category="command"]')?.click();
        const examples = document.querySelector(".automationExamples");
        if (examples) {
          examples.open = true;
          examples.scrollIntoView({ block: "start" });
        }
      }
      return;
    }
    if (event.data.type !== "presentation") return;
    document.documentElement.classList.add("native-feature");
    const theme = window.GrobyPresentationColors(event.data.theme || {});
    for (const key of [
      "bg",
      "panel",
      "surface",
      "accent",
      "secondary",
      "raised",
      "shaded",
      "focus",
      "tint",
      "edge",
      "text",
      "muted",
      "ok",
      "warn",
      "bad",
      "input",
      "accent-text",
      "accent-glow",
    ]) {
      if (/^#[0-9a-f]{3,8}$/i.test(theme[key]))
        document.documentElement.style.setProperty(`--${key}`, theme[key]);
    }
    if (/^#[0-9a-f]{3,8}$/i.test(theme.ok))
      document.documentElement.style.setProperty("--good", theme.ok);
    if (/^#[0-9a-f]{3,8}$/i.test(theme.edge))
      document.documentElement.style.setProperty("--line", theme.edge);
    report();
  });
  if (!fixedViewport) {
    document.documentElement.classList.add("flow-feature");
    new ResizeObserver(report).observe(document.body);
    window.addEventListener("resize", report);
    report();
  }
}

const css = `
html[data-setup-focus^="overlay-"] .canvas-segment-label{visibility:hidden}
html[data-setup-focus=transfers] #transferSourceSave:has([data-setup-next]){margin-top:42px}
html[data-setup-focus=transfers] #transferDestination:has([data-setup-next]){margin-top:42px}

html:is([data-setup-focus=twitch],[data-setup-focus="request-access"]) #checkPermissions{background:var(--accent);color:white;}html[data-setup-focus="request-access"] #permissionGroups .permissionCard:not(.setupPeripheral){order:-1;}html[data-setup-focus=login] #permissionSummary{margin-bottom:46px}
.setupPeripheral{opacity:.24!important;filter:grayscale(1) blur(2px)!important;pointer-events:none;interactivity:inert}

html[data-setup-focus=method] .automationItem[data-builtin="song_request"] .automationRowTitle small{filter:none}
html[data-setup-focus=method] .setupMethodTip[hidden]{display:block!important;padding:8px 12px;margin:0;line-height:1.55}
html[data-setup-focus=method] [data-builtin="song_request"]:has([data-setup-next]) .automationColumns > :not(:has([data-setup-next]),[data-setup-next],.automationRowTitle),
html[data-setup-focus=music] main:has([data-choice-value][data-setup-next]) #songSetupPage,
html[data-setup-focus=music] #songSetupPage:has([data-setup-next]) :is(button,a):not([data-setup-next]),
html[data-setup-focus="request-access"] #permissionSelectionNote{opacity:.26;filter:grayscale(1) blur(2px)}
html:is([data-setup-focus=twitch],[data-setup-focus="request-access"]) #permissionGroups{scroll-padding-bottom:12px;max-height:none;}
.flow-feature,.flow-feature body{min-height:0!important;height:auto!important}
.flow-feature{overflow:hidden!important}
.flow-feature body{overflow:visible!important}
.native-feature,.native-feature body{background:var(--panel,#0b0e18)!important}
.native-feature body{font-family:Rajdhani,"Trebuchet MS",Arial,sans-serif}
.native-feature body>header{background:transparent;border-bottom:1px solid var(--edge);padding:0 0 10px;min-height:40px;height:auto;justify-content:flex-end}
.native-feature body>header h1{display:none}
.native-feature main{min-height:0!important}
.native-feature button{background:var(--surface);border-color:var(--edge);border-radius:7px}
.native-feature button.primary{background:var(--accent);border-color:var(--accent)}
.native-feature .queueSide,.native-feature .appearance,.native-feature .builder{background:transparent}
.native-feature .builder{overflow:visible}
.native-feature .field select,.native-feature .segment-head select{background:var(--bg);border-color:var(--edge)}
.native-feature h1,.native-feature h2,.native-feature button{letter-spacing:0}`;

module.exports = (content) =>
  String(content)
    .replace("</head>", `<style>${css}${tasks.css}${surfaceCss}</style></head>`)
    .replace(
      "</body>",
      `<script>window.GrobyPresentationColors=(${colors.toString()});(${dismissibles.toString()})();(${tasks.taskNavigation.toString()})();(${contributionPresentation.toString()})(${pointer.toString()},${guide.toString()});(${feedback.toString()})();(${choices.toString()})();</script></body>`,
    );
