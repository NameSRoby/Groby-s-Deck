/** One visible embedded player per lease. Native audio stays in its own application. */
window.installCombinedPlayer = function ({ soundcloud, selected, showView }) {
  const panel = document.createElement("section");
  panel.id = "combinedLive";
  panel.hidden = true;
  panel.innerHTML =
    '<div role="status"></div><div class="combinedFrame"></div><div class="actions"><button class="primary">Start</button><button>Pause</button><button>Skip</button><button>Stop</button><button>Setup</button></div>';
  document.querySelector(".playerSide").prepend(panel);
  const [start, pause, skip, stop, setup] = panel.querySelectorAll("button"),
    status = panel.firstChild,
    frame = panel.querySelector(".combinedFrame");
  let running = false,
    current = null,
    timer,
    operations = Promise.resolve(),
    paused = false,
    changing = false,
    target = null,
    epoch = 0;
  const labels = {
    soundcloud: "SoundCloud",
    youtube: "YouTube",
    spotify: "Spotify",
    tidal: "TIDAL",
  };
  const active = () => selected() === "combined";
  function clear() {
    const old = current;
    current = null;
    clearTimeout(old?.timeout);
    try {
      old?.stop?.();
    } catch {}
    frame.replaceChildren();
  }
  function display(text) {
    status.textContent = text;
  }
  function buttons() {
    start.hidden = running;
    pause.hidden = skip.hidden = stop.hidden = !running;
    skip.disabled = changing || !target;
    skip.title = target ? "Skip this request" : "No active request to skip";
    pause.disabled = changing;
    pause.textContent = paused ? "Resume" : "Pause";
  }
  function report(entry, state, position = 0) {
    if (current !== entry || entry.done) return;
    if (["failed", "ended", "skipped"].includes(state)) entry.done = true;
    if (state === "started") clearTimeout(entry.timeout);
    entry.reports = entry.reports
      .then(async () => {
        if (current !== entry) return;
        const result = await call("song.playback.driver.v1", "acknowledge", {
          driverId: DRIVER,
          leaseId: entry.leaseId,
          state,
          positionMs: Math.round(Math.max(0, Number(position) || 0)),
        });
        if (!result.ok) throw Error(result.code);
        if (current === entry && state === "started") void refreshState();
        if (current === entry && ["failed", "ended", "skipped"].includes(state)) {
          clear();
          target = null;
          buttons();
          schedule(50);
        }
      })
      .catch((error) => {
        if (current === entry) {
          clear();
          display(error.message);
        }
      });
  }
  function progress(entry, position) {
    if (Date.now() - (entry.last || 0) > 4000) {
      entry.last = Date.now();
      report(entry, "progress", position);
    }
  }
  async function embed(action) {
    clear();
    const entry = (current = { ...action, reports: Promise.resolve() });
    const { candidate } = entry;
    entry.timeout = setTimeout(() => {
      if (current === entry) report(entry, "failed");
    }, 45000);
    const owns = () => current === entry && active() && running && !entry.done;
    try {
      if (candidate.provider === "soundcloud") {
        await soundcloud.loadSdk();
        if (!owns()) return;
        const widget = SC.Widget(
          soundcloud.frame(frame, "https://api.soundcloud.com/tracks/" + candidate.providerItemId),
        );
        entry.stop = () => widget.pause();
        entry.play = () => widget.play();
        widget.bind(SC.Widget.Events.READY, () => {
          if (!owns()) return;
          entry.volume = (v) => widget.setVolume?.(v);
          entry.volume(entry.level);
          if (!paused) widget.play();
        });
        widget.bind(SC.Widget.Events.PLAY, () => {
          if (!owns() || paused) return widget.pause();
          entry.started = true;
          report(entry, "started");
        });
        widget.bind(SC.Widget.Events.PLAY_PROGRESS, (event) => {
          if (owns() && entry.started && !paused) progress(entry, event.currentPosition);
        });
        widget.bind(SC.Widget.Events.PAUSE, () => {
          if (owns() && entry.started) report(entry, "paused");
        });
        widget.bind(SC.Widget.Events.FINISH, () =>
          report(entry, entry.started ? "ended" : "failed"),
        );
        widget.bind(SC.Widget.Events.ERROR, () => report(entry, "failed"));
      } else {
        ensureYoutubePlayer();
        for (let i = 0; i < 100 && !window.YT?.Player && owns(); i++)
          await new Promise((resolve) => setTimeout(resolve, 100));
        if (!owns()) return;
        const node = document.createElement("div");
        frame.append(node);
        const video = new YT.Player(node, {
          width: "100%",
          height: "240",
          videoId: candidate.providerItemId,
          playerVars: { origin: location.origin, playsinline: 1 },
          events: {
            onReady: (e) => {
              if (!owns()) return;
              entry.volume = (v) => e.target.setVolume?.(v);
              entry.volume(entry.level);
              if (!paused) e.target.playVideo();
            },
            onStateChange: (e) => {
              if (!owns()) return;
              if (e.data === 1) {
                if (paused) return e.target.pauseVideo();
                entry.started = true;
                report(entry, "started");
              }
              if (e.data === 2 && entry.started)
                report(entry, "paused", e.target.getCurrentTime() * 1000);
              if (e.data === 0) report(entry, entry.started ? "ended" : "failed");
            },
            onError: () => report(entry, "failed"),
          },
        });
        entry.stop = () => video.pauseVideo();
        entry.play = () => video.playVideo();
        entry.heartbeat = () => {
          if (video.getPlayerState?.() === 1) progress(entry, video.getCurrentTime() * 1000);
        };
      }
    } catch {
      report(entry, "failed");
    }
  }
  function schedule(delay = 1300) {
    clearTimeout(timer);
    if (running && active()) timer = setTimeout(() => void send("tick"), delay);
  }
  async function execute(command, version, entryId) {
    if (command === "skip" && target !== entryId) return;
    if (version !== epoch) return;
    if (!active() || (!running && command !== "connect")) return;
    clearTimeout(timer);
    if (command === "skip" || command === "stop") clear();
    const reply = await call("song.player.preferences.v1", "transport", {
      action: command,
      driverId: DRIVER,
      ...(command === "skip" ? { entryId } : {}),
    });
    if (!active() || version !== epoch) return;
    if (!reply.ok) throw Error(reply.code);
    running = reply.state !== "stopped";
    changing = Boolean(reply.transitioning);
    target = reply.action?.entryId || reply.entryId || null;
    if (reply.state === "embed") {
      const changed = paused !== reply.paused;
      paused = reply.paused;
      if (current?.leaseId !== reply.action.leaseId)
        void embed({ ...reply.action, level: reply.volume });
      else if (changed) paused ? current.stop?.() : current.play?.();
      if (current && current.level !== reply.volume) {
        current.level = reply.volume;
        current.volume?.(reply.volume);
      }
      current?.heartbeat?.();
      display((paused ? "Paused · " : "") + labels[reply.action.candidate.provider]);
    } else if (changing && current && current.entryId === target) {
      // Retain a live widget while the desktop observer catches up.
      display(reply.message);
    } else {
      clear();
      paused = reply.paused ?? (reply.state === "paused" || command === "pause");
      display(
        reply.message?.replace(/\b(tidal|spotify)\b/g, (name) => labels[name]) ||
          {
            stopped: "Stopped",
            ready: "Ready for requests",
            idle: "Waiting for requests",
            paused: "Paused",
            started: labels[reply.provider],
            progress: labels[reply.provider],
            ended: "Track finished",
            skipped: "Skipped",
            failed: "Track unavailable",
          }[reply.state] ||
          reply.provider + " · " + reply.state,
      );
    }
    buttons();
    const advance = ["ready", "skipped", "ended", "failed"].includes(reply.state);
    schedule(advance ? 50 : changing ? 250 : 1300);
  }
  function send(command) {
    const version = epoch,
      entryId = target;
    if (command === "skip") {
      if (changing || !target) return operations;
      changing = true;
      buttons();
      display("Skipping…");
    }
    operations = operations
      .then(() => execute(command, version, entryId))
      .catch((error) => {
        if (version !== epoch) return;
        running = false;
        clear();
        buttons();
        display(error.message || "Check your players and press Start.");
      });
    return operations;
  }
  start.onclick = () => send("connect");
  stop.onclick = () => send("stop");
  skip.onclick = () => send("skip");
  pause.onclick = () => send(paused ? "resume" : "pause");
  setup.onclick = () => showView("setup");
  window.addEventListener("pagehide", () => {
    epoch++;
    running = false;
    clearTimeout(timer);
    clear();
  });
  return {
    send,
    select() {
      epoch++;
      changing = false;
      target = null;
      running = false;
      clearTimeout(timer);
      clear();
      panel.hidden = !active();
      if (!active()) return;
      paused = false;
      buttons();
      display("Start playback here. Keep this Player open while taking requests.");
      $("playerFrame").hidden =
        startPlayer.hidden =
        $("skip").hidden =
        $("titleInput").closest("label").hidden =
          true;
      $("playerProviderHint").textContent = "Combined · One request queue";
      $("videoInput").placeholder = "Artist and song, provider prefix or track link";
      setRequestNotice("Use a provider name or link to override the main player.");
    },
    async submit(event) {
      event?.preventDefault();
      if ($("addSong").disabled) return;
      const query = $("videoInput").value.trim();
      const version = epoch;
      if (!query || !running) return setRequestNotice("Start Combined and enter a song.", true);
      $("addSong").disabled = true;
      try {
        const result = await call("song.queue.submit.v1", "submit", {
          query,
          requestId: globalThis.GrobyRandomId(),
          requesterId: "local-operator",
          requesterName: "Local operator",
          requesterRole: "moderator",
        });
        if (version !== epoch) return;
        if (!result.ok) throw Error(result.reason || result.code);
        if ($("videoInput").value.trim() === query) $("videoInput").value = "";
        setRequestNotice(
          "Added " + result.entry.candidate.title + " · " + labels[result.entry.candidate.provider],
        );
        void refreshState();
        schedule(50);
      } catch (error) {
        if (version === epoch) setRequestNotice(error.message, true);
      } finally {
        $("addSong").disabled = false;
      }
    },
  };
};
