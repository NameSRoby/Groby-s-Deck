/** Adapter for the desktop shell's ordinary YouTube watch page. */
/* exported createYoutubeWatchPlayer */
function createYoutubeWatchPlayer(options) {
  let ready = false;
  let enabled = false;
  let videoId = "";
  let volume = 20;
  let media = null;
  let phase = "";
  let reopen = false;
  let layoutFrame = 0;
  let lastLayout = "";
  const { owner, slot, send } = options;
  const request = (command, fields) =>
    send({ type: "groby-youtube-watch", command, owner, ...fields });
  function showPhase(value) {
    if (value === phase) return;
    phase = value;
    options.onPhase(value);
  }
  function layout() {
    layoutFrame = 0;
    if (!enabled) return;
    const bounds = slot.getBoundingClientRect();
    const position = {
      x: Math.round(bounds.left),
      y: Math.round(bounds.top),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
    };
    const signature = JSON.stringify(position);
    if (signature !== lastLayout) {
      lastLayout = signature;
      request("layout", position);
    }
  }
  function scheduleLayout() {
    if (enabled && !layoutFrame) layoutFrame = requestAnimationFrame(layout);
  }
  const observer = new ResizeObserver(scheduleLayout);
  return {
    probe: () => request("hello"),
    extensions: () => request("extensions"),
    available: () => ready,
    setEnabled(value) {
      if (value === enabled) return;
      enabled = value;
      if (enabled) {
        observer.observe(slot);
        observer.observe(slot.parentElement);
        window.addEventListener("scroll", scheduleLayout, true);
        window.addEventListener("resize", scheduleLayout);
        scheduleLayout();
      } else {
        observer.disconnect();
        window.removeEventListener("scroll", scheduleLayout, true);
        window.removeEventListener("resize", scheduleLayout);
        cancelAnimationFrame(layoutFrame);
        layoutFrame = 0;
        lastLayout = "";
        media = null;
        videoId = "";
        showPhase("idle");
        request("close");
      }
    },
    receive(data) {
      if (data?.owner !== owner) return;
      if (data.kind === "ready" && !ready) {
        ready = true;
        options.onAvailable();
      }
      if (!enabled || !videoId || data.videoId !== videoId) return;
      if (data.kind === "unavailable") {
        reopen = true;
        showPhase("unavailable");
        options.onUnavailable();
      }
      if (data.kind === "advertisement") showPhase("advertisement");
      if (data.kind !== "media") return;
      const afterAd = phase === "advertisement";
      showPhase("media");
      const previous = media;
      media = data;
      if (data.state !== previous?.state) options.onState(data.state);
      else if (afterAd || Math.abs(data.position - previous.position) > 2)
        options.onSeek(data.state);
    },
    loadVideoById(id) {
      media = null;
      reopen = false;
      videoId = id;
      showPhase("loading");
      request("load", { videoId, volume });
      lastLayout = "";
      scheduleLayout();
    },
    stopVideo() {
      request("stop");
      videoId = "";
      media = null;
      showPhase("idle");
    },
    playVideo() {
      if (reopen && videoId) this.loadVideoById(videoId);
      else request("play");
    },
    pauseVideo: () => request("pause"),
    setVolume(value) {
      volume = value;
      request("volume", { volume });
    },
    getCurrentTime: () => media?.position || 0,
    getDuration: () => media?.duration || 0,
    getPlayerState: () => (phase === "media" ? media?.state : undefined),
    getVideoData: () => ({ video_id: videoId }),
  };
}
