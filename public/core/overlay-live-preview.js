/** Live editing uses expiring interests; sample events stay in this browser only. */
/* global setupOverlayExamples, setupOverlayGamePreview, OverlayRenderer, OverlayGameRules, OverlayModel, createOverlayChatFeed */
globalThis.setupOverlayLivePreview = (a) => {
  let live = {},
    sample = OverlayRenderer.samples(),
    events = [],
    games = {},
    pageActive = true,
    studioVisible = true,
    session,
    clock;
  const $ = a.$;
  const chat = createOverlayChatFeed(() => a.renderContent());
  const sampleMode = () => $("previewSource").value === "sample";
  const examples = setupOverlayExamples(a);
  const rehearsal = setupOverlayGamePreview(a, sampleMode, () => games);
  const visible = () => pageActive && studioVisible && !document.hidden;
  const currentInterests = () =>
    JSON.stringify(a.doc.widgets.filter(OverlayModel.usesLiveData).map(OverlayModel.interest));
  function interestChanged() {
    rehearsal.sync();
    const interests = currentInterests();
    const existing = session;
    syncSession(interests);
    syncClock();
    if (!session || session !== existing || session.pending || interests === session.interests)
      return;
    clearTimeout(session.timer);
    session.timer = setTimeout(() => poll(), 80);
  }
  function data() {
    events = events.filter((row) => Date.now() - row.at < 300000);
    const source = sampleMode() ? sample : chat.merge(live);
    return {
      ...source,
      ...(source === sample ? { games } : {}),
      events: [...(source.events || []), ...events],
    };
  }
  function release(client) {
    return fetch("/api/stream-overlays/preview-data/" + client.id, {
      method: "DELETE",
      keepalive: true,
    }).catch(() => {});
  }
  async function poll(interests = currentInterests()) {
    const client = session;
    if (!client || client.pending) return;
    client.pending = true;
    client.interests = interests;
    try {
      const next = await a.request("/preview-data", "POST", {
        clientId: client.id,
        widgets: JSON.parse(client.interests),
        fast: true,
        chatCursor: chat.cursor(),
      });
      if (session === client) {
        live = next;
        $("feedStatus").textContent =
          live.goalStorageError ||
          live.gameStorageError ||
          (live.connected ? "Live Twitch feed" : "Twitch disconnected");
      }
    } catch (error) {
      if (session === client) {
        live = {};
        $("feedStatus").textContent = "Live feed unavailable: " + error.message;
      }
    }
    client.pending = false;
    if (session !== client) {
      // A POST can finish after its first DELETE. Release that session again.
      void release(client);
      return;
    }
    const fast = a.doc.widgets.some(OverlayGameRules.responsive);
    syncChat();
    client.timer = setTimeout(
      () => poll(),
      currentInterests() !== client.interests ? 80 : fast ? 500 : 2000,
    );
    a.renderContent();
  }
  function syncClock() {
    const timedSample =
      sampleMode() &&
      a.doc.widgets.some(
        (widget) =>
          OverlayGameRules.responsive(widget) ||
          (widget.visible && ["activity", "alerts", "chat", "soundboard"].includes(widget.type)),
      );
    if (!visible() || (!OverlayRenderer.needsClock(a.doc) && !timedSample)) {
      clearTimeout(clock);
      clock = null;
    } else if (!clock) {
      clock = setTimeout(() => {
        clock = null;
        if (visible()) a.renderContent();
        syncClock();
      }, 1000);
    }
  }
  function syncChat() {
    chat.sync(
      visible() && !sampleMode() && a.doc.widgets.some((w) => w.visible && w.type === "chat"),
    );
  }
  function syncSession(interests = currentInterests()) {
    syncChat();
    const wantsLive = visible() && !sampleMode();
    if (wantsLive && interests !== "[]") {
      if (!session) {
        session = { id: globalThis.GrobyRandomId(), pending: false };
        $("feedStatus").textContent = "Connecting live feed...";
        void poll(interests);
      }
    } else if (session) {
      const previous = session;
      session = null;
      clearTimeout(previous.timer);
      void release(previous);
    }
    if (wantsLive && interests === "[]") {
      live = {};
      if ($("feedStatus").textContent !== "No live data needed")
        $("feedStatus").textContent = "No live data needed";
    }
  }
  function sync() {
    syncSession();
    syncClock();
    if (visible()) a.renderContent();
  }
  const donation = "channel.charity_campaign.donate";
  function syncSampleCurrency() {
    const type = $("sampleEvent").value;
    const chatEvent = type === "channel.chat.message";
    const amount = {
      "channel.cheer": "Bits",
      "channel.raid": "Raid viewers",
      "channel.subscription.gift": "Gift subscriptions",
      "channel.subscription.message": "Months subscribed",
      [donation]: "Donation amount",
    }[type];
    $("sampleCurrency").closest("label").hidden = type !== donation;
    $("sampleAmount").closest("label").hidden = !amount;
    $("sampleAmountLabel").textContent = amount || "Amount";
    $("sampleAmount").step = type === donation ? "any" : "1";
    $("sampleTier").closest("label").hidden = !type.startsWith("channel.subscr");
    for (const id of ["sampleMessage", "sampleBot"]) $(id).closest("label").hidden = !chatEvent;
  }
  $("sampleEvent").onchange = syncSampleCurrency;
  function open(w) {
    if (["goal", "countdown", "slideshow", "rotating-text"].includes(w?.type))
      return examples.start(w);
    if (w && OverlayGameRules.types.includes(w.type)) return rehearsal.start(w);
    if (w && ["text", "shape", "image", "video", "custom", "clock", "schedule"].includes(w.type)) {
      $("preview").click();
      return;
    }
    if (w?.type === "chat") $("sampleEvent").value = "channel.chat.message";
    else if (w?.events?.length) $("sampleEvent").value = w.events[0];
    if (w && !["chat", "alerts", "activity"].includes(w.type)) {
      $("previewSource").value = "sample";
      $("previewSource").dispatchEvent(new Event("change"));
      a.notice(
        "Showing editable widgets with sample data. Switch Data to Live to return to your feed.",
      );
      return;
    }
    syncSampleCurrency();
    $("testDialog").showModal();
  }
  $("testWidgets").onclick = () => open(a.selected().length === 1 ? a.selected()[0] : null);
  for (const button of document.querySelectorAll("[data-return-live]"))
    button.onclick = () => {
      $("previewSource").value = "live";
      $("previewSource").dispatchEvent(new Event("change"));
      $(a.previewing ? "endPreview" : "previewSource").focus();
    };
  $("previewSource").onchange = () => {
    examples.stop();
    rehearsal.stop(false);
    for (const button of document.querySelectorAll("[data-return-live]"))
      button.hidden = !sampleMode();
    live = {};
    sample = OverlayRenderer.samples();
    events = [];
    games = {};
    $("feedStatus").textContent = sampleMode()
      ? "Sample only · Live data paused"
      : "Connecting live feed...";
    sync();
  };
  $("emulate").onclick = () => {
    const type = $("sampleEvent").value,
      amount = Math.max(0, Number($("sampleAmount").value) || 0),
      now = Date.now();
    syncSampleCurrency();
    if (!$("sampleAmount").closest("label").hidden && !$("sampleAmount").reportValidity()) return;
    if (type === donation && !$("sampleCurrency").reportValidity()) return;
    const messages = {
      "channel.chat.message": $("sampleMessage").value || "Hello from the sample chat!",
      "channel.follow": "followed",
      "channel.raid": `raided with ${amount} viewers`,
      "channel.cheer": `cheered ${amount} Bits`,
      "channel.subscription.gift": `gifted ${amount} subscriptions`,
      "channel.subscription.message": `resubscribed for ${amount} months`,
      [donation]: "donated to charity",
    };
    if (events.length >= 100) events.shift();
    events.push({
      id: globalThis.GrobyRandomId(),
      sequence: now,
      type,
      sample: true,
      name: $("sampleName").value.trim() || "DemoViewer",
      login: ($("sampleName").value.trim() || "DemoViewer").toLowerCase(),
      isAppMessage: type === "channel.chat.message" && $("sampleBot").checked,
      color: "#c9a8ff",
      amount: $("sampleAmount").closest("label").hidden ? 0 : amount,
      tier:
        type === "channel.subscribe" || type.startsWith("channel.subscription.")
          ? $("sampleTier").value
          : "",
      currency: type === donation ? $("sampleCurrency").value.toUpperCase() : "",
      viewers: type === "channel.raid" ? amount : 0,
      bits: type === "channel.cheer" ? amount : 0,
      gifts: type === "channel.subscription.gift" ? amount : 0,
      months: type === "channel.subscription.message" ? amount : 0,
      message: messages[type] || "subscribed",
      at: now,
    });
    $("testDialog").close();
    a.renderContent();
  };
  $("clearSamples").onclick = () => {
    events = [];
    sample.events = [];
    OverlayRenderer.clearSampleAlerts($("canvas"));
    a.renderContent();
  };
  $("sampleAll").onclick = () => {
    $("previewSource").value = "sample";
    $("previewSource").dispatchEvent(new Event("change"));
    $("testDialog").close();
  };
  sync();
  const applyProfile = (value) => {
    if (["normal", "compact", "spacious", "sidebar"].includes(value))
      document.documentElement.dataset.workspaceProfile = value;
  };
  if (parent === window)
    fetch("/api/presentation/navigation", { cache: "no-store" })
      .then((response) => response.json())
      .then((result) => {
        if (result.ok) applyProfile(result.profile);
      })
      .catch(() => {});
  document.addEventListener("visibilitychange", sync);
  const redrawVisible = () => {
    if (visible()) a.renderContent();
  };
  document.fonts?.addEventListener("loadingdone", redrawVisible);
  document.fonts?.addEventListener("loadingerror", redrawVisible);
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", redrawVisible);
  addEventListener("message", (event) => {
    if (
      parent === window ||
      event.source !== parent ||
      event.origin !== location.origin ||
      event.data?.type !== "overlay-studio-visibility"
    )
      return;
    applyProfile(event.data.profile);
    const next = event.data.visible !== false;
    if (studioVisible === next) return;
    studioVisible = next;
    sync();
  });
  addEventListener("pagehide", () => {
    pageActive = false;
    sync();
  });
  addEventListener("pageshow", () => {
    if (pageActive) return;
    pageActive = true;
    sync();
  });
  async function control(w, operation, input = {}) {
    if (sampleMode()) {
      const byDoc = (games[a.doc.id] ??= {});
      const before =
        byDoc[w.id]?.signature === OverlayGameRules.signature(w)
          ? byDoc[w.id]
          : OverlayGameRules.initial(w);
      const random = (n) => {
        const limit = Math.floor(4294967296 / n) * n;
        let value;
        do {
          value = crypto.getRandomValues(new Uint32Array(1))[0];
        } while (value >= limit);
        return value % n;
      };
      byDoc[w.id] = OverlayGameRules.control(before, w, operation, input, Date.now(), random);
      a.renderContent();
      a.notice("Sample only. Live widgets were not changed.");
      return;
    }
    if (!a.doc.id)
      throw Error("Save this overlay first, or switch Data to Sample to try it locally.");
    const saved = a.savedWidget(w.id);
    if (
      OverlayGameRules.boardTypes.includes(w.type) &&
      (!saved ||
        OverlayGameRules.signature(saved) !== OverlayGameRules.signature(w) ||
        (w.type === "challenge-board" &&
          ["mark", "condition"].includes(operation) &&
          saved.tiles[input.cell - 1]?.id !== w.tiles[input.cell - 1]?.id) ||
        (operation === "condition" &&
          !OverlayGameRules.conditions(saved).some((item) => item.id === input.condition)) ||
        (w.type === "bingo" && saved.freeCenter !== w.freeCenter))
    )
      throw Error("Save the board layout before changing live marks.");
    await a.request("/game-control", "POST", {
      documentId: a.doc.id,
      widgetId: w.id,
      operation,
      revision: a.revision(),
      ...input,
    });
    live = await a.request("/data");
    a.renderContent();
    a.notice("Live widget updated.");
  }
  a.gameControl = control;
  return { view: examples.view, data, open, control, interestChanged };
};
