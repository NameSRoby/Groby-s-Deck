/** The feature worker owns the queue. Browser tabs may only drive one renewable
 * session, and native player receipts never count as a playback acknowledgement. */
const { route } = require("./combined-routing");
const { native, createNative } = require("./combined-native");
const hosts = {
  spotify: "spotify.desktop.host.v1",
  tidal: "tidal.desktop.experimental.v1",
  youtube: "youtube.catalog.host.v1",
  soundcloud: "soundcloud.catalog.host.v1",
};
module.exports = function combinedLive({ context, queue, library, preferences, ack, changed }) {
  const transport = createNative({ queue, context });
  let stopping = false,
    secondary = "";
  let driver = "",
    lastSeen = 0,
    active = null,
    cursor = 0,
    serial = Promise.resolve(),
    admissions = Promise.resolve(),
    pending = 0,
    generation = 0;
  const connected = () => driver && Date.now() - lastSeen < 15000;
  const rejected = (reason) => ({ ok: false, code: "rejected", reason });
  function submit(payload, profile) {
    if (stopping || !connected()) return rejected("combined_start_player");
    const intent = route(profile, payload.query);
    if (intent.error) return rejected(intent.error);
    const state = queue.status(),
      version = generation;
    if (state.paused) return rejected("intake_paused");
    if (pending + state.counts.queued >= state.limits.maxQueue) return rejected("queue_full");
    pending++;
    const policy = { ...state.catalogPolicy, maxDurationMs: state.limits.maxDurationMs };
    const lookup = Promise.resolve()
      .then(() =>
        context.callCapability(
          hosts[intent.provider],
          "resolve",
          {
            query: intent.query,
            policy,
            ...(intent.provider === "youtube" ? { maxDurationMs: policy.maxDurationMs } : {}),
          },
          { timeoutMs: 20000 },
        ),
      )
      .catch(() => null);
    const ordered = admissions
      .then(async () => {
        const result = await lookup;
        if (stopping || !connected() || version !== generation) return rejected("player_inactive");
        if (!result?.ok || result.candidate?.provider !== intent.provider)
          return rejected(result?.reason || result?.error || "track_unavailable");
        const reply = queue.submit({ ...payload, candidate: result.candidate }, { combined: true });
        if (reply.ok) changed(reply, payload);
        return reply;
      })
      .finally(() => pending--);
    admissions = ordered.catch(() => {});
    return ordered;
  }
  function nextBackground(profile) {
    if (profile.background !== "playlist" || pending) return null;
    const tracks = library()?.get(profile.collectionId)?.tracks || [];
    for (let i = 0; i < tracks.length; i++) {
      const row = tracks[cursor % tracks.length];
      cursor = (cursor + 1) % tracks.length;
      if (profile.enabled.includes(row.candidate.provider) && row.candidate.providerItemId)
        return row;
    }
    return null;
  }
  async function report(state, position = 0) {
    const reply = await ack({
      state,
      driverId: driver,
      leaseId: active.leaseId,
      positionMs: Math.round(Math.max(0, Number(position) || 0)),
    });
    if (!reply.ok) throw Error(reply.code);
    if (state === "started") active.announced = true;
    if (["failed", "skipped", "ended"].includes(state)) active = null;
  }
  async function tick(input) {
    const selection = await preferences("status", null);
    if (selection.player !== "combined") throw Error("Combined is no longer selected.");
    const profile = selection.profile;
    if (driver !== input.driverId) {
      if (input.action !== "connect" || connected())
        throw Error("Use Start in the player that owns this queue.");
      if (active && queue.ownsPlayback(driver, active.leaseId))
        throw Error("Previous player is still holding a track.");
      driver = input.driverId;
    }
    lastSeen = Date.now();
    if (input.action === "connect") {
      queue.moderate({ action: "playback_start" });
      queue.controlPlayback({ action: "resume" });
      return { ok: true, state: "ready" };
    }
    if (active && !queue.ownsPlayback(driver, active.leaseId)) {
      if (
        native(active.candidate.provider) &&
        active.sent &&
        !queue.status({ limit: 1 }).queue.some((row) => row.id === active.entryId)
      ) {
        const result = await transport.step(active, "skip");
        if (!["skipped", "ended", "failed"].includes(result.state))
          return { ok: true, state: "waiting", message: "Waiting for native skip." };
      }
      active = null;
    }
    if (input.action === "stop") {
      stopping = true;
      generation++;
      if (active && !active.sent) await report("skipped");
    }
    if (!active && secondary) {
      if (!(await transport.quiet({ enabled: [secondary] }, profile.main)))
        return { ok: true, state: "waiting", message: "Waiting for the previous player to pause." };
      secondary = "";
    }
    if (stopping && !active) {
      if (profile.background === "resume") await transport.restore(profile.main);
      stopping = false;
      transport.reset();
      driver = "";
      generation++;
      return { ok: true, state: "stopped" };
    }
    const command = input.action;
    if (["pause", "resume"].includes(command)) queue.controlPlayback({ action: command });
    const playback = queue.playbackStatus();
    if (!active && !playback.control.paused) {
      const reply = queue.pull(
        { driverId: driver, providers: profile.enabled },
        { nextBackground: () => nextBackground(profile) },
      );
      if (reply.action) {
        const item = reply.action;
        const requester = queue.status({ limit: 1 }).queue[0];
        active = {
          ...item,
          controlRevision: playback.control.revision,
          created: Date.now(),
          nativeId: item.origin === "playlist" ? "bg_" + item.leaseId : item.entryId,
          ...(requester?.id === item.entryId
            ? { requesterKey: requester.requesterKey, requesterLabel: requester.requesterLabel }
            : {}),
        };
      }
    }
    if (!active) {
      if (!pending && !playback.control.paused && profile.background === "resume")
        await transport.restore(profile.main);
      return { ok: true, state: playback.control.paused ? "paused" : "idle" };
    }
    const provider = active.candidate.provider;
    if (!queue.renewCombined(driver, active.leaseId)) throw Error("Playback ownership expired.");
    if (command === "skip" && !active.sent) {
      await report("skipped");
      return { ok: true, state: "skipped" };
    }
    if (native(provider) && !active.sent && playback.control.paused)
      return { ok: true, state: "paused" };
    if (!(await transport.quiet(profile, provider)))
      return { ok: true, state: "waiting", message: "Confirming the other player paused." };
    if (native(provider)) {
      const control =
        command === "skip"
          ? "skip"
          : active.controlRevision !== playback.control.revision
            ? playback.control.paused
              ? "pause"
              : "resume"
            : "";
      const result = await transport.step(active, control);
      active.controlRevision = playback.control.revision;
      if (result.state !== "waiting") await report(result.state, result.position);
      if (!active && provider !== profile.main && ["ended", "skipped"].includes(result.state))
        secondary = provider;
      return {
        ok: true,
        ...result,
        provider,
        ...(stopping
          ? { message: "Stopping after the current track. Skip to finish sooner." }
          : {}),
      };
    }
    return {
      ok: true,
      state: "embed",
      volume: queue.status().volume.outputPercent,
      action: { entryId: active.entryId, leaseId: active.leaseId, candidate: active.candidate },
      paused: playback.control.paused,
    };
  }
  return {
    submit,
    busy: () => Boolean(active || pending || secondary),
    reset() {
      stopping = false;
      secondary = "";
      transport.reset();
      generation++;
      driver = "";
      cursor = 0;
    },
    run(input) {
      const operation = serial
        .then(() => tick(input))
        .catch((error) => ({ ok: false, code: error.message || "Combined player unavailable." }));
      serial = operation;
      return operation;
    },
  };
};
