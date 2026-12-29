/**
 * Feature navigation.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#request-security-and-the-feature-ui-relay
 */
import { describeFeatureFailure, createFeatureFailureDetails } from "./feature-failure.js";
const views = new Map();
const presentations = new WeakMap();
const themeKeys = [
  "bg",
  "panel",
  "surface",
  "accent",
  "secondary",
  "edge",
  "text",
  "muted",
  "ok",
  "warn",
  "bad",
  "input",
  "accent-text",
  "accent-glow",
];
function presentation() {
  const style = getComputedStyle(document.documentElement);
  const theme = Object.fromEntries(
    themeKeys.map((key) => [key, style.getPropertyValue(`--${key}`).trim()]),
  );
  const developerMode = document.documentElement.dataset.developerMode === "true";
  return {
    channel: "ravelink-feature-ui-v1",
    type: "presentation",
    theme,
    developerMode,
    profile: document.documentElement.dataset.workspaceProfile || "normal",
  };
}
function present(frame, message) {
  const visible = !frame.hidden && !frame.closest("[data-panel]")?.hidden;
  if (youtubeWatchFrame === frame) queueWatchLayout();
  const data = { ...message, visible };
  const signature = JSON.stringify(data);
  if (presentations.get(frame) === signature) return;
  presentations.set(frame, signature);
  frame.contentWindow?.postMessage(data, location.origin);
}
function fitSongOverlayEditor() {
  const frame = views
    .get("song-request")
    ?.panel.querySelector('iframe[data-page-id="overlay-editor"]:not([hidden])');
  if (!frame?.offsetWidth) return;
  const top = frame.getBoundingClientRect().top + window.scrollY;
  frame.style.height = Math.max(460, Math.floor(window.innerHeight - top - 12)) + "px";
}
window.addEventListener("resize", fitSongOverlayEditor);
let youtubeWatchFrame,
  youtubeWatchLayout,
  watchLayoutFrame = 0,
  lastWatchLayout = "";
const watchFrameObserver = new ResizeObserver(queueWatchLayout);
function queueWatchLayout() {
  if (!youtubeWatchLayout || watchLayoutFrame) return;
  watchLayoutFrame = requestAnimationFrame(() => {
    watchLayoutFrame = 0;
    const frame = youtubeWatchFrame;
    const bounds = frame.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const request = {
      ...youtubeWatchLayout,
      x: Math.round(bounds.left + frame.clientLeft + youtubeWatchLayout.x),
      y: Math.round(bounds.top + frame.clientTop + youtubeWatchLayout.y),
      viewportWidth,
    };
    if (frame.hidden || frame.closest("[data-panel]")?.hidden || !bounds.width)
      request.width = request.height = 0;
    const signature = JSON.stringify(request);
    if (signature === lastWatchLayout) return;
    lastWatchLayout = signature;
    window.chrome?.webview?.postMessage(request);
  });
}
window.addEventListener("scroll", queueWatchLayout, true);
window.addEventListener("resize", queueWatchLayout);
window.chrome?.webview?.addEventListener("message", ({ data }) => {
  if (data?.type === "groby-youtube-watch")
    youtubeWatchFrame?.contentWindow?.postMessage(
      {
        channel: "ravelink-feature-ui-v1",
        type: "youtube-watch-event",
        data,
      },
      location.origin,
    );
});
window.addEventListener("message", (event) => {
  if (event.origin !== location.origin || event.data?.channel !== "ravelink-feature-ui-v1") return;
  for (const [id, view] of views) {
    const frame = [...view.panel.querySelectorAll(".featurePageFrame")].find(
      (item) => item.contentWindow === event.source,
    );
    if (!frame) continue;
    if (event.data.type === "youtube-watch-native") {
      if (id !== "song-request" || frame.dataset.pageId !== "player" || !window.chrome?.webview)
        return;
      const request = event.data.request;
      if (!request || request.type !== "groby-youtube-watch") return;
      if (youtubeWatchFrame !== frame) {
        watchFrameObserver.disconnect();
        youtubeWatchFrame = frame;
        watchFrameObserver.observe(frame);
        youtubeWatchLayout = null;
        lastWatchLayout = "";
      }
      if (request.command === "layout") {
        youtubeWatchLayout = request;
        queueWatchLayout();
        return;
      }
      if (request.command === "load") lastWatchLayout = "";
      window.chrome.webview.postMessage(request);
      return;
    }
    if (
      event.data.type === "feature-setup-link" &&
      ["twitch", "songs", "presets", "deck", "lights", "overlays"].includes(event.data.destination)
    ) {
      openSetupDestination(
        event.data.destination,
        id === "twitch-integration" && frame.dataset.pageId === "automations"
          ? event.data.workflow
          : undefined,
      );
      return;
    }
    if (event.data.type === "feature-ready") {
      frame.dataset.ready = "true";
      presentations.delete(frame);
      present(frame, presentation());
      if (frame.playlistStart) {
        frame.contentWindow.postMessage(frame.playlistStart, location.origin);
        frame.playlistStart = null;
      }
      if (frame.setupView) {
        frame.contentWindow.postMessage(frame.setupView, location.origin);
        frame.setupView = null;
      }
    }
    if (event.data.type === "feature-height" && Number.isFinite(event.data.height)) {
      const height = `${Math.max(240, Math.min(200000, Math.ceil(event.data.height)))}px`;
      if (frame.style.height !== height) frame.style.height = height;
    }
    if (event.data.type === "feature-open") {
      if (
        id === "song-request" &&
        frame.dataset.pageId === "server-playlist" &&
        event.data.pageId === "player" &&
        event.data.startPlayback === true &&
        ["youtube", "soundcloud"].includes(event.data.provider)
      )
        view.startPlaylist(event.data.provider);
      else openFeaturePage(id, event.data.pageId);
    }
    if (
      event.data.type === "feature-call-complete" &&
      event.data.featureId === id &&
      /^[a-z][a-z0-9.]{1,79}$/.test(event.data.capability) &&
      /^[a-z][a-z0-9-]{0,39}$/.test(event.data.method)
    ) {
      window.dispatchEvent(
        new CustomEvent("ravelink:feature-call-complete", {
          detail: {
            featureId: id,
            capability: event.data.capability,
            method: event.data.method,
          },
        }),
      );
    }
    break;
  }
});
let presentationFrame;
new MutationObserver(() => {
  if (presentationFrame) return;
  presentationFrame = requestAnimationFrame(() => {
    presentationFrame = null;
    fitSongOverlayEditor();
    const message = presentation();
    for (const view of views.values())
      for (const frame of view.panel.querySelectorAll(".featurePageFrame[data-ready]"))
        present(frame, message);
  });
}).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["style", "data-developer-mode", "data-workspace-profile"],
});

export function openFeaturePage(featureId, pageId, setupTarget = "") {
  const view = views.get(featureId);
  if (!view) return false;
  selectMainTab(view.tab.dataset.tab);
  view.open(pageId, setupTarget);
  return true;
}

// The Song Request browser source is opened from its designer, outside the workspace.
export function workspacePages(feature) {
  return (feature.uiContributions || []).filter(
    (page) => feature.id !== "song-request" || page.id !== "obs-overlay",
  );
}

const targets = {
  twitch: ["twitch-integration", "connection", ""],
  transfers: ["song-request", "server-playlist", "transfer-guide"],
  songOverlay: ["song-request", "overlay-editor", ""],
  songs: ["song-request", "player", "song-setup"],
  moderation: ["song-request", "player", "song-moderation"],
  playback: ["song-request", "player", "song-playback"],
  requests: ["twitch-integration", "automations", "song-requests"],
  presets: ["twitch-integration", "automations", "automation-presets"],
};

let navigationRevision = 0;
export function cancelSetupNavigation() {
  navigationRevision++;
}

export function setupWorkspace(destination) {
  const [id, page] = targets[destination] || [];
  return { view: views.get(id), page };
}
export async function openSetupDestination(destination, workflow) {
  const revision = ++navigationRevision;
  if (destination === "fixtures") {
    selectMainTab("fixtures");
    document.getElementById("light-tab-fixtures")?.focus();
    return;
  }
  if (destination === "deck") {
    selectMainTab("dashboard");
    if (workflow) {
      document
        .getElementById("controlDeck")
        ?.dispatchEvent(new CustomEvent("ravelink:counter-button-draft", { detail: workflow }));
    } else {
      document.getElementById("deckButtonMode")?.click();
      document.getElementById("controlDeck")?.scrollIntoView({ block: "start" });
    }
    return;
  }
  if (destination === "lights") {
    selectMainTab("lights");
    return;
  }
  if (destination === "overlays") {
    selectMainTab("overlays");
    if (workflow)
      window.dispatchEvent(new CustomEvent("ravelink:counter-widget-draft", { detail: workflow }));
    return;
  }
  const target = targets[destination];
  // The guide can be used before the first feature inventory has registered its tabs.
  if (target && !views.has(target[0]) && globalThis.coreStartup) {
    await globalThis.coreStartup;
    if (revision !== navigationRevision) return false;
  }
  if (!target || !openFeaturePage(...target)) selectMainTab("features");
}

export function selectMainTab(key) {
  navigationRevision++;
  const fixtures = key === "fixtures";
  const mods = key === "mods";
  const updates = key === "updates";
  if (fixtures) key = "lights";
  if (mods || updates) key = "features";
  document.querySelectorAll("[data-tab]").forEach((button) => {
    const selected = button.dataset.tab === key;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-selected", String(selected));
    button.setAttribute("aria-current", selected ? "page" : "false");
  });
  document.querySelectorAll("main > [data-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.panel !== key;
  });
  if (fixtures) document.querySelector('[data-light-tab="fixtures"]')?.click();
  if (mods) document.querySelector('[data-maintenance="mods"]')?.click();
  else if (key === "features") document.querySelector('[data-maintenance="packages"]')?.click();
  if (updates) {
    document.getElementById("coreUpdates")?.scrollIntoView({ block: "start" });
  }
  const message = presentation();
  for (const frame of document.querySelectorAll(".featurePageFrame[data-ready]"))
    present(frame, message);
  fitSongOverlayEditor();
  window.dispatchEvent(new CustomEvent("ravelink:main-tab", { detail: key }));
}

for (const button of document.querySelectorAll("[data-tab]")) {
  button.addEventListener("click", () => selectMainTab(button.dataset.tab));
}

export function syncFeatureNavigation(features) {
  // Keep an unexpectedly stopped workspace discoverable without mounting dead
  // worker pages. Explicitly disabled packages still leave navigation normally.
  const visibleFeatures = features.filter(
    (feature) =>
      feature.id !== "music-to-light" &&
      (feature.lifecycle === "active" ||
        (["crashed", "quarantined", "incompatible", "permission-required"].includes(
          feature.lifecycle,
        ) &&
          (feature.enabledOnStartup || views.has(feature.id))) ||
        (views.has(feature.id) &&
          ["active_rss_limit", "idle_cpu_limit"].includes(feature.stateReason))) &&
      workspacePages(feature).length > 0,
  );
  const ids = new Set(visibleFeatures.map((row) => row.id));
  for (const [id, view] of views) {
    if (ids.has(id)) continue;
    if (!view.panel.hidden) selectMainTab("features");
    view.tab.remove();
    view.panel.remove();
    views.delete(id);
  }
  for (const feature of visibleFeatures) {
    const signature = JSON.stringify([
      feature.version,
      feature.pid,
      feature.lifecycle,
      feature.error,
      feature.stateReason,
      feature.uiContributions,
    ]);
    let view = views.get(feature.id);
    if (!view) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "tabButton";
      tab.dataset.tab = `feature:${feature.id}`;
      const panel = document.createElement("section");
      panel.className = "panel featureWorkspace";
      panel.dataset.panel = tab.dataset.tab;
      panel.hidden = true;
      const moreNav = document.getElementById("moreNav");
      document.getElementById("tabs").insertBefore(tab, moreNav || null);
      document.querySelector('[data-panel="features"]').after(panel);
      view = { tab, panel, signature: "", open: () => {} };
      tab.onclick = () => {
        selectMainTab(tab.dataset.tab);
        view.open();
      };
      views.set(feature.id, view);
    }
    const title = feature.name.toUpperCase();
    if (view.tab.textContent !== title) view.tab.textContent = title;
    if (view.signature === signature) continue;
    view.signature = signature;
    view.panel.replaceChildren();
    const heading = document.createElement("h2");
    heading.textContent = title;
    view.panel.append(heading);
    if (feature.lifecycle !== "active") {
      const notice = document.createElement("p");
      notice.setAttribute("role", "status");
      notice.textContent = ["active_rss_limit", "idle_cpu_limit"].includes(feature.stateReason)
        ? `${feature.name} stopped after exceeding its resource budget. Open Packages to review its status and restart it.`
        : `${feature.name} stopped unexpectedly or could not start. ${describeFeatureFailure(feature).description} (${describeFeatureFailure(feature).code})`;
      const manage = document.createElement("button");
      manage.type = "button";
      manage.textContent = "Open Packages";
      manage.onclick = () => selectMainTab("features");
      view.panel.append(notice, createFeatureFailureDetails(feature), manage);
      view.open = () => {};
      continue;
    }
    const tabs = document.createElement("nav");
    tabs.className = "tabs featureSubtabs";
    tabs.setAttribute("aria-label", `${feature.name} views`);
    const surface = document.createElement("div");
    const overlayTools = document.createElement("div");
    overlayTools.className = "overlaySourceTools";
    overlayTools.hidden = true;
    const overlayLabel = document.createElement("label");
    overlayLabel.textContent = "OBS BROWSER SOURCE URL";
    const overlayUrl = document.createElement("input");
    overlayUrl.readOnly = true;
    overlayLabel.append(overlayUrl);
    const copyOverlayUrl = document.createElement("button");
    copyOverlayUrl.type = "button";
    copyOverlayUrl.textContent = "COPY URL";
    copyOverlayUrl.dataset.tooltip = "Copy the clean overlay address for an OBS Browser Source.";
    const overlaySizeLabel = document.createElement("label");
    overlaySizeLabel.textContent = "OBS SOURCE SIZE";
    const overlaySize = document.createElement("input");
    overlaySize.readOnly = true;
    overlaySize.value = "1280 x 720";
    overlaySizeLabel.append(overlaySize);
    const overlayNotice = document.createElement("span");
    overlayNotice.className = "statusLine";
    copyOverlayUrl.onclick = async () => {
      try {
        await navigator.clipboard.writeText(overlayUrl.value);
        overlayNotice.textContent = "URL COPIED";
        overlayNotice.className = "statusLine ok";
      } catch {
        overlayUrl.select();
        overlayNotice.textContent = "SELECTED // PRESS CTRL+C";
        overlayNotice.className = "statusLine warn";
      }
    };
    overlayTools.append(overlayLabel, overlaySizeLabel, copyOverlayUrl, overlayNotice);
    const frames = new Map();
    let selected = "";
    const open = (page) => {
      selected = page.id;
      overlayTools.hidden = page.surface !== "overlay";
      if (page.surface === "overlay") {
        const sourceUrl = new URL(
          `/features-ui/${encodeURIComponent(feature.id)}/${encodeURIComponent(page.id)}`,
          location.origin,
        );
        sourceUrl.searchParams.set("v", feature.version);
        overlayUrl.value = sourceUrl.href;
        overlayNotice.textContent = "PASTE THIS URL INTO OBS";
        overlayNotice.className = "statusLine";
      }
      let frame = frames.get(page.id);
      if (!frame) {
        frame = document.createElement("iframe");
        frame.className = "featurePageFrame";
        frame.dataset.surface = page.surface;
        frame.dataset.pageId = page.id;
        if (feature.id === "song-request" && page.id === "player") frame.allow = "autoplay";
        frame.title = `${feature.name}: ${page.title}`;
        frame.referrerPolicy = "no-referrer";
        // The host wrapper contains the existing opaque-origin contribution sandbox.
        frame.src = `/features-ui/${encodeURIComponent(feature.id)}/${encodeURIComponent(page.id)}`;
        surface.append(frame);
        frames.set(page.id, frame);
      }
      const message = presentation();
      frames.forEach((item, id) => {
        item.hidden = id !== page.id;
        if (item.dataset.ready) present(item, message);
      });
      [...tabs.children].forEach((button) => {
        const active = button.dataset.page === page.id;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      if (feature.id === "song-request" && page.id === "overlay-editor") fitSongOverlayEditor();
    };
    const pages = workspacePages(feature);
    tabs.hidden = pages.length < 2;
    for (const page of pages) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tabButton";
      button.dataset.page = page.id;
      button.textContent = page.title;
      button.onclick = () => open(page);
      tabs.append(button);
    }
    view.startPlaylist = (provider) => {
      const page = pages.find((row) => row.id === "player");
      if (!page) return;
      selectMainTab(view.tab.dataset.tab);
      open(page);
      const frame = frames.get("player"),
        message = {
          channel: "ravelink-feature-ui-v1",
          type: "playlist-start",
          provider,
        };
      if (frame.dataset.ready === "true") frame.contentWindow.postMessage(message, location.origin);
      else frame.playlistStart = message;
    };
    view.panel.append(tabs, overlayTools, surface);
    view.open = (pageId, setupTarget = "") => {
      const requested = pages.find((page) => page.id === pageId);
      if (requested) open(requested);
      else if (!selected && pages.length) open(pages[0]);
      if (
        [
          "transfer-guide",
          "song-setup",
          "song-moderation",
          "song-playback",
          "automation-presets",
          "song-requests",
        ].includes(setupTarget)
      ) {
        const frame = frames.get(pageId);
        if (frame) {
          const message = {
            channel: "ravelink-feature-ui-v1",
            type: "setup-view",
            target: setupTarget,
          };
          if (frame.dataset.ready === "true")
            frame.contentWindow.postMessage(message, location.origin);
          else frame.setupView = message;
        }
      }
    };
    if (!view.panel.hidden) view.open();
  }
}
