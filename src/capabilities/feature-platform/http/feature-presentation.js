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
const surfaceCss = ["theme-surfaces.css", "workspace-density.css"]
  .map((file) => fs.readFileSync(path.join(__dirname, "../../../../public/core", file), "utf8"))
  .join("\n");
function contributionPresentation() {
  const channel = "ravelink-feature-ui-v1";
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
    if (event.data.type === "setup-view") {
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

const css = `.flow-feature,.flow-feature body{min-height:0!important;height:auto!important}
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
      `<script>window.GrobyPresentationColors=(${colors.toString()});(${dismissibles.toString()})();(${tasks.taskNavigation.toString()})();(${contributionPresentation.toString()})();(${feedback.toString()})();(${choices.toString()})();</script></body>`,
    );
