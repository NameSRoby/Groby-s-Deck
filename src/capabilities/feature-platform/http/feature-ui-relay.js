/**
 * Feature iframe relay — browser code serialized into the parent shell.
 * Keep every browser dependency inside this function: require() runs in Node,
 * while this function body executes in the browser after toString().
 * The sandboxed child has an opaque origin, so identify it by event.source;
 * messages from the surrounding HUD additionally require the same origin.
 */
module.exports = function installFeatureRelay(config) {
  const frame = document.getElementById("surface");
  const allowed = new Set(config.capabilities);
  const channel = "ravelink-feature-ui-v1";
  const youtubePlayer = config.featureId === "song-request" && config.pageId === "player";
  const forwardYoutubeWatch = (data) => {
    if (youtubePlayer && data?.type === "groby-youtube-watch")
      frame.contentWindow?.postMessage({ channel, type: "youtube-watch-event", data }, "*");
  };
  const standaloneWatch = youtubePlayer && window.parent === window && window.chrome?.webview;
  let watchLayout,
    watchLayoutFrame = 0,
    lastWatchLayout = "";
  function queueWatchLayout() {
    if (!watchLayout || watchLayoutFrame) return;
    watchLayoutFrame = requestAnimationFrame(() => {
      watchLayoutFrame = 0;
      const bounds = frame.getBoundingClientRect();
      const request = {
        ...watchLayout,
        x: Math.round(bounds.left + frame.clientLeft + watchLayout.x),
        y: Math.round(bounds.top + frame.clientTop + watchLayout.y),
        viewportWidth: window.innerWidth,
      };
      if (!bounds.width) request.width = request.height = 0;
      const signature = JSON.stringify(request);
      if (signature === lastWatchLayout) return;
      lastWatchLayout = signature;
      standaloneWatch.postMessage(request);
    });
  }
  if (standaloneWatch) {
    standaloneWatch.addEventListener("message", ({ data }) => forwardYoutubeWatch(data));
    window.addEventListener("scroll", queueWatchLayout, true);
    window.addEventListener("resize", queueWatchLayout);
    new ResizeObserver(queueWatchLayout).observe(frame);
  }
  // These budgets match capability work, not HTTP transport defaults. Transfers
  // can page a provider; ordinary display reads should fail promptly. The abort
  // below adds 750 ms so the host can return its own timeout disposition first.
  const callTimeouts = {
    "song.player.preferences.v1": 12000,
    "song.playlist.transfer.v1": 55000,
    "song.soundcloud.player.v1": 30000,
    "song.spotify.player.v1": 30000,
    "song.queue.submit.v1": 30000,
    "song.catalog.admin.v1": 30000,
    "song.tidal.experimental.v1": 30000,
  };
  const methodTimeouts = {
    "song.queue.admin.v1/moderate": 20000,
    "twitch.oauth.admin.v1/begin": 12000,
    "twitch.oauth.admin.v1/poll": 15000,
    "twitch.redemptions.v1/reconcile": 30000,
  };
  let preview = null;
  let standaloneProfile = null;
  const sendStandaloneProfile = () => {
    if (standaloneProfile)
      frame.contentWindow.postMessage(
        { channel, type: "layout-profile", profile: standaloneProfile },
        "*",
      );
  };
  if (config.surface === "panel" && window.parent === window)
    fetch("/api/presentation/navigation", { cache: "no-store" })
      .then((response) => response.json())
      .then((result) => {
        if (!result.ok) return;
        standaloneProfile = result.profile;
        sendStandaloneProfile();
      })
      .catch(() => {});
  frame.addEventListener("load", () => {
    sendStandaloneProfile();
    if (preview) frame.contentWindow.postMessage(preview, "*");
    const launch = new URL(location.href);
    if (
      config.featureId === "song-request" &&
      config.pageId === "player" &&
      launch.searchParams.get("startPlayback") === "1"
    ) {
      frame.contentWindow.postMessage(
        {
          channel,
          type: "playlist-start",
          provider: launch.searchParams.get("provider"),
        },
        "*",
      );
      history.replaceState(null, "", location.pathname);
    }
    if (window.parent !== window)
      window.parent.postMessage({ channel, type: "feature-ready" }, location.origin);
  });
  window.addEventListener("message", async (event) => {
    const message = event.data;
    if (message?.channel !== channel) return;

    const setupRoutes = {
      "setup-focus": {
        "song-request/server-playlist": ["transfers", "clear"],
        "song-request/overlay-editor": ["overlay-style", "overlay-preview", "overlay-obs", "clear"],
        "song-request/player": ["music", "moderation", "playback", "clear"],
        "twitch-integration/connection": ["twitch", "login", "request-access", "clear"],
        "twitch-integration/automations": ["method", "command", "clear"],
      },
      "setup-view": {
        "song-request/server-playlist": ["transfer-guide"],
        "song-request/player": ["song-setup", "song-moderation", "song-playback"],
        "twitch-integration/automations": ["automation-presets", "song-requests"],
      },
    };
    const field = message.type === "setup-focus" ? "step" : "target";
    if (
      event.source === window.parent &&
      event.origin === location.origin &&
      Object.hasOwn(setupRoutes, message.type) &&
      setupRoutes[message.type][config.featureId + "/" + config.pageId]?.includes(message[field])
    ) {
      frame.contentWindow.postMessage(
        { channel, type: message.type, [field]: message[field] },
        "*",
      );
      return;
    }
    if (
      event.source === window.parent &&
      window.parent !== window &&
      event.origin === location.origin &&
      message.type === "playlist-start" &&
      config.featureId === "song-request" &&
      config.pageId === "player" &&
      ["youtube", "soundcloud"].includes(message.provider)
    ) {
      frame.contentWindow.postMessage(
        { channel, type: "playlist-start", provider: message.provider },
        "*",
      );
      return;
    }
    if (
      event.source === window.parent &&
      window.parent !== window &&
      event.origin === location.origin &&
      message.type === "presentation"
    ) {
      if (config.surface === "panel") {
        document.documentElement.style.background = "transparent";
        document.body.style.background = "transparent";
        frame.style.background = "transparent";
        frame.contentWindow.postMessage(message, "*");
      }
      return;
    }
    if (
      event.source === window.parent &&
      config.pageId === "obs-overlay" &&
      message.type === "preview"
    ) {
      preview = { channel, type: "preview", config: message.config };
      frame.contentWindow.postMessage(preview, "*");
      return;
    }
    // Child messages are only trusted from this exact frame. A sandboxed frame
    // may report origin "null", so checking origin alone cannot identify it.
    if (
      youtubePlayer &&
      window.parent !== window &&
      event.source === window.parent &&
      event.origin === location.origin &&
      message.type === "youtube-watch-event"
    ) {
      forwardYoutubeWatch(message.data);
      return;
    }
    if (event.source !== frame.contentWindow) return;
    if (
      message.type === "setup-anchor" &&
      Number.isInteger(message.top) &&
      message.top >= 0 &&
      message.top <= 200000 &&
      setupRoutes["setup-focus"][config.featureId + "/" + config.pageId]
    ) {
      window.parent.postMessage(
        { channel, type: "setup-anchor", top: message.top },
        location.origin,
      );
      return;
    }
    if (youtubePlayer && message.type === "youtube-watch-native") {
      const request = message.request;
      if (!request || request.type !== "groby-youtube-watch") return;
      if (standaloneWatch) {
        if (request.command === "layout") {
          watchLayout = request;
          queueWatchLayout();
        } else {
          if (request.command === "load") lastWatchLayout = "";
          standaloneWatch.postMessage(request);
        }
        return;
      }
      if (request.command === "layout") {
        const bounds = frame.getBoundingClientRect();
        request.x = Math.round(bounds.left + frame.clientLeft + request.x);
        request.y = Math.round(bounds.top + frame.clientTop + request.y);
        if (!bounds.width) request.width = request.height = 0;
      }
      if (window.parent !== window)
        window.parent.postMessage(
          { channel, type: "youtube-watch-native", request },
          location.origin,
        );
      return;
    }
    if (message.type === "clipboard-write") {
      let ok = false;
      if (
        config.featureId === "twitch-integration" &&
        config.pageId === "command-list" &&
        typeof message.id === "string" &&
        message.id.length <= 80 &&
        typeof message.text === "string" &&
        message.text.length <= 12000 &&
        navigator.userActivation?.isActive &&
        frame.getBoundingClientRect().width > 0
      ) {
        try {
          await navigator.clipboard.writeText(message.text);
          ok = true;
        } catch {}
      }
      frame.contentWindow.postMessage(
        { channel, type: "clipboard-result", id: message.id, ok },
        "*",
      );
      return;
    }
    if (message.type === "feature-height") {
      if (
        config.surface === "panel" &&
        message.contentHeight === true &&
        Number.isFinite(message.height) &&
        message.height > 0
      ) {
        const height = Math.max(240, Math.min(200000, Math.ceil(message.height)));
        if (frame.style.height === height + "px") return;
        frame.style.height = height + "px";
        if (window.parent !== window)
          window.parent.postMessage({ channel, type: "feature-height", height }, location.origin);
        else {
          document.body.style.height = "auto";
          document.body.style.overflow = "auto";
        }
      }
      return;
    }
    if (
      message.type === "setup-link" &&
      ["song-request", "twitch-integration"].includes(config.featureId) &&
      ["twitch", "songs", "presets", "deck", "lights", "overlays"].includes(message.destination)
    ) {
      let workflow;
      if (
        config.featureId === "twitch-integration" &&
        config.pageId === "automations" &&
        message.workflow
      ) {
        const validKey = (key) =>
          typeof key === "string" &&
          /^[a-z0-9][a-z0-9 _-]{0,63}$/.test(key) &&
          !key.startsWith("player ");
        const { counters, key, operation, separate, timer } = message.workflow;
        if (
          message.destination === "overlays" &&
          Array.isArray(counters) &&
          counters.length > 0 &&
          counters.length <= 6 &&
          counters.every(
            (row) =>
              row &&
              validKey(row.key) &&
              typeof row.label === "string" &&
              row.label.length > 0 &&
              row.label.length <= 32,
          )
        ) {
          workflow = {
            counters: counters.map(({ key, label }) => ({ key, label })),
            separate: separate === true,
            ...(timer &&
            typeof timer.id === "string" &&
            /^[a-f0-9]{24}$/.test(timer.id) &&
            typeof timer.name === "string" &&
            timer.name.length <= 80
              ? { timer: { id: timer.id, name: timer.name } }
              : {}),
          };
        } else if (
          message.destination === "deck" &&
          validKey(key) &&
          ["add", "subtract", "reset"].includes(operation)
        ) {
          workflow = { key, operation };
        }
      }
      if (window.parent !== window)
        window.parent.postMessage(
          { channel, type: "feature-setup-link", destination: message.destination, workflow },
          location.origin,
        );
      return;
    }
    const songOverlayEditor =
      config.featureId === "song-request" && config.pageId === "overlay-editor";
    if (songOverlayEditor && message.type === "overlay-settings-width") {
      const key = "groby.song-overlay.settings-width";
      if (message.width !== undefined) {
        try {
          if (message.width === null) localStorage.removeItem(key);
          else if (Number.isInteger(message.width) && message.width >= 300 && message.width <= 740)
            localStorage.setItem(key, String(message.width));
        } catch {
          // Resizing still works when browser storage is unavailable.
        }
      } else {
        let width;
        try {
          width = Number(localStorage.getItem(key));
        } catch {}
        frame.contentWindow.postMessage({ channel, type: message.type, width }, "*");
      }
      return;
    }
    if (
      songOverlayEditor &&
      ["overlay-source-url", "overlay-source-copy"].includes(message.type) &&
      config.pageIds.includes("obs-overlay")
    ) {
      const source = new URL("/features-ui/song-request/obs-overlay", location.origin);
      if (/^[a-zA-Z0-9-]{1,64}$/.test(message.overlayId || ""))
        source.searchParams.set("id", message.overlayId);
      const url = source.href;
      if (message.type === "overlay-source-url")
        frame.contentWindow.postMessage({ channel, type: message.type, url }, "*");
      else {
        let ok = false;
        if (navigator.userActivation?.isActive && frame.getBoundingClientRect().width > 0) {
          try {
            await navigator.clipboard.writeText(url);
            ok = true;
          } catch {}
        }
        frame.contentWindow.postMessage({ channel, type: "overlay-source-copied", ok }, "*");
      }
      return;
    }
    if (message.type === "open" && config.pageIds.includes(message.pageId)) {
      const startPlayback =
        config.featureId === "song-request" &&
        config.pageId === "server-playlist" &&
        message.pageId === "player" &&
        message.startPlayback === true &&
        ["youtube", "soundcloud"].includes(message.provider);
      if (window.parent !== window) {
        window.parent.postMessage(
          {
            channel,
            type: "feature-open",
            pageId: message.pageId,
            ...(startPlayback ? { startPlayback: true, provider: message.provider } : {}),
          },
          location.origin,
        );
        return;
      }
      if (startPlayback) {
        location.assign(
          "/features-ui/song-request/player?startPlayback=1&provider=" + message.provider,
        );
        return;
      }
      if (config.featureId === "song-request" && message.pageId === "overlay-editor") {
        location.assign("/features-ui/song-request/" + message.pageId);
        return;
      }
      window.open(
        "/features-ui/" + config.featureId + "/" + message.pageId,
        "ravelink-" + config.featureId + "-" + message.pageId,
        "noopener",
      );
      return;
    }
    if (message.type === "action-feedback") {
      if (
        ["working", "success", "error"].includes(message.state) &&
        typeof message.message === "string"
      )
        window.GrobyFeedback.show(message.message.slice(0, 240), message.state);
      return;
    }
    if (message.type !== "call" || !allowed.has(message.capability))
      return frame.contentWindow.postMessage(
        {
          channel,
          id: message.id,
          type: "response",
          ok: false,
          error: "capability_denied",
        },
        "*",
      );
    const operation = `${message.capability}/${message.method}`;
    const mayReplaceUpload =
      operation === "song.playback.driver.v1/acknowledge" &&
      message.payload?.state === "failed" &&
      [101, 150].includes(message.payload.embedError);
    const callTimeoutMs = mayReplaceUpload
      ? 12500
      : methodTimeouts[operation] || callTimeouts[message.capability] || 2500;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), callTimeoutMs + 750);
    try {
      let payload = message.payload;
      if (
        config.featureId === "song-request" &&
        config.pageId === "obs-overlay" &&
        message.capability === "song.overlay.read.v1" &&
        message.method === "status"
      ) {
        const source = new URLSearchParams(location.search);
        if (source.has("id")) payload = { overlayId: (source.get("id") || "invalid").slice(0, 64) };
      }
      const response = await fetch("/api/features/" + config.featureId + "/call", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          capability: message.capability,
          method: message.method,
          payload,
          timeoutMs: callTimeoutMs,
        }),
        signal: controller.signal,
      });
      const body = await response.json();
      const succeeded = response.ok && body.ok === true;
      frame.contentWindow.postMessage(
        {
          channel,
          id: message.id,
          type: "response",
          ok: succeeded,
          value: body.value,
          error: body.error?.message || body.error || "HTTP " + response.status,
        },
        "*",
      );
      if (succeeded && window.parent !== window)
        window.parent.postMessage(
          {
            channel,
            type: "feature-call-complete",
            featureId: config.featureId,
            capability: message.capability,
            method: String(message.method || ""),
          },
          location.origin,
        );
    } catch (error) {
      frame.contentWindow.postMessage(
        {
          channel,
          id: message.id,
          type: "response",
          ok: false,
          error: String(error?.message || error).slice(0, 160),
        },
        "*",
      );
    } finally {
      clearTimeout(timeout);
    }
  });
  let unsubscribeEvents;
  function connectEvents() {
    if (unsubscribeEvents) return;
    unsubscribeEvents = window.ravelinkFeatureEvents.subscribe(
      { featureId: config.featureId, capabilities: config.capabilities },
      (message) => {
        if (message.type === "feature" && allowed.has(message.value.capability))
          frame.contentWindow.postMessage({ channel, type: "event", message: message.value }, "*");
        if (message.type === "error" || message.type === "resync")
          frame.contentWindow.postMessage(
            { channel, type: message.type === "error" ? "transport-error" : "resync" },
            "*",
          );
      },
    );
  }
  connectEvents();
  window.addEventListener("pagehide", () => {
    unsubscribeEvents?.();
    unsubscribeEvents = null;
  });
  window.addEventListener("pageshow", connectEvents);
  // Install message handlers and the shared event subscription before navigation.
  // Fast local documents can call the broker during their first script; assigning
  // src in the HTML used to lose that initial request before the relay existed.
  frame.src = frame.dataset.src;
};
