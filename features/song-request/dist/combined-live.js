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
module.exports = function combinedLive({
  context,
  queue,
  library,
  preferences,
  ack,
  changed,
  rejectedRequest,
}) {
  // Each reset detaches the old transport. A late host reply must not send
  // a follow-up command, renew a lease or acknowledge a newer request.
  let session = 0;
  const cancellations = new Set();
  function freshTransport() {
    const owner = session;
    return createNative({
      queue,
      context: {
        async callCapability(...args) {
          check(owner);
          const result = await context.callCapability(...args);
          check(owner);
          return result;
        },
      },
    });
  }
  function check(owner) {
    if (owner !== session) throw Error("Queue cleared. Press Start to take requests.");
  }
  let transport = freshTransport();
  let lastIssue = "",
    stopping = false,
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
      version = generation,
      owner = session;
    if (state.paused) return rejected("intake_paused");
    if (pending + state.counts.queued >= state.limits.maxQueue) return rejected("queue_full");
    pending++;
    let cancel;
    const cancellation = new Promise((resolve) => {
      cancel = resolve;
      cancellations.add(cancel);
    });
    const policy = { ...state.catalogPolicy, maxDurationMs: state.limits.maxDurationMs };
    const lookup = Promise.resolve()
      .then(() =>
        context.callCapability(
          hosts[intent.provider],
          "resolve",
          {
            query: intent.query,
            policy,
            ...(["youtube", "soundcloud"].includes(intent.provider)
              ? { maxDurationMs: policy.maxDurationMs }
              : {}),
          },
          { timeoutMs: 20000 },
        ),
      )
      .catch(() => ({
        reason:
          intent.provider === "soundcloud" ? "soundcloud_search_unavailable" : "track_unavailable",
      }));
    const ordered = admissions
      .then(async () => {
        const result = await Promise.race([lookup, cancellation]);
        if (stopping || !connected() || version !== generation) return rejected("player_inactive");
        if (!result?.ok || result.candidate?.provider !== intent.provider)
          return rejected(result?.reason || result?.error || "track_unavailable");
        const reply = queue.submit({ ...payload, candidate: result.candidate }, { combined: true });
        if (reply.ok) changed(reply, payload);
        return reply;
      })
      .finally(() => {
        cancellations.delete(cancel);
        if (owner === session) pending--;
      });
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
    const owner = session;
    const reply = await ack({
      state,
      driverId: driver,
      leaseId: active.leaseId,
      positionMs: Math.round(Math.max(0, Number(position) || 0)),
    });
    check(owner);
    if (!reply.ok) throw Error(reply.code);
    if (state === "started") active.announced = true;
    if (["failed", "skipped", "ended"].includes(state)) active = null;
  }
  async function tick(input, owner) {
    const selection = await preferences("status", null);
    check(owner);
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
      lastIssue = "";
      queue.moderate({ action: "playback_start" });
      queue.controlPlayback({ action: "resume" });
      return { ok: true, state: "ready" };
    }
    const command = input.action;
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
    // A terminal acknowledgement can beat a queued Skip. Never pull a new target for it.
    if (command === "skip" && (!active || (input.entryId && input.entryId !== active.entryId)))
      return { ok: true, state: "idle" };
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
    if (command === "skip") active.skipRequested = true;
    if (active.skipRequested && !active.sent) {
      await report("skipped");
      return { ok: true, state: "skipped" };
    }
    if (native(provider) && !active.sent && playback.control.paused)
      return { ok: true, state: "paused", entryId: active.entryId };
    if (!(await transport.quiet(profile, provider)))
      return {
        ok: true,
        state: "waiting",
        transitioning: true,
        entryId: active.entryId,
        message: "Confirming the other player paused.",
      };
    if (native(provider)) {
      const control = active.skipRequested
        ? "skip"
        : active.controlRevision !== playback.control.revision
          ? playback.control.paused
            ? "pause"
            : "resume"
          : "";
      // Only carry Skip across pause verification. Never repeat an uncertain native command.
      let result;
      try {
        result = await transport.step(active, control);
      } catch (error) {
        check(owner);
        if (!error.awaitingMedia) active.skipRequested = false;
        throw error;
      }
      active.skipRequested = false;
      active.controlRevision = playback.control.revision;
      if (result.state !== "waiting") await report(result.state, result.position);
      if (!active && ["ended", "skipped"].includes(result.state)) {
        const next = !stopping && queue.status({ limit: 1 }).queue[0]?.candidate.provider;
        // A native Next can start the desktop playlist. Silence it immediately
        // before handing off, then verify the pause on the next tick.
        if (next && next !== provider) {
          await transport.quiet({ enabled: [provider] }, next);
        } else if (!next && provider !== profile.main) secondary = provider;
      }
      return {
        ok: true,
        ...result,
        entryId: active?.entryId,
        transitioning: Boolean(active?.skipping),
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
    issue: () => lastIssue,
    async submit(payload, profile) {
      const owner = session;
      const reply = await submit(payload, profile);
      if (owner === session) {
        if (reply.ok) lastIssue = "";
        else {
          const { REASONS } = require("./chat-responses");
          const detail = Object.hasOwn(REASONS, reply.reason)
            ? REASONS[reply.reason]
            : "check the link and enabled services in Setup";
          lastIssue = "Last request declined · " + detail;
          rejectedRequest?.(reply);
        }
      }
      return reply;
    },
    forceClear() {
      lastIssue = "";
      const previous = active;
      session++;
      generation++;
      for (const cancel of cancellations) cancel(null);
      cancellations.clear();
      transport = freshTransport();
      pending = cursor = 0;
      admissions = serial = Promise.resolve();
      active = null;
      driver = secondary = "";
      stopping = false;
      const payload = { action: "clear", force: true };
      const result = queue.moderate(payload);
      changed(result, payload);
      if (previous?.sent && previous.candidate.provider === "spotify") {
        // Only ask to remove our waiting occurrence. Never skip the current song.
        void Promise.resolve()
          .then(() =>
            context.callCapability(
              hosts.spotify,
              "remove",
              { entryId: previous.nativeId, queuedOnly: true },
              { timeoutMs: 8000 },
            ),
          )
          .catch(() => {});
      }
      return result;
    },
    busy: () => Boolean(active || pending || secondary),
    update(input) {
      // Serialize lineup edits with transport ticks, without releasing the active lease.
      const operation = serial
        .then(async () => {
          const selected = await preferences("status", null);
          if (selected.player !== "combined" || !Array.isArray(input.enabled))
            return rejected("player_inactive");
          if (stopping || pending || secondary)
            return {
              ok: false,
              code: "Wait for the current request or handoff to finish, then apply again.",
            };
          for (const id of selected.profile.enabled) {
            if (input.enabled.includes(id)) continue;
            if (
              active?.candidate.provider === id ||
              queue.status({ provider: id, limit: 1 }).queue.length
            )
              return {
                ok: false,
                code: "Finish or remove requests for " + id + " before turning it off.",
              };
          }
          const result = await preferences("combined", input);
          if (result.ok && selected.profile.collectionId !== result.profile.collectionId)
            cursor = 0;
          return result;
        })
        .catch(() => ({ ok: false, code: "Could not update Combined." }));
      serial = operation;
      return operation;
    },
    reset() {
      lastIssue = "";
      stopping = false;
      secondary = "";
      transport.reset();
      generation++;
      driver = "";
      cursor = 0;
    },
    run(input) {
      const owner = session;
      const operation = serial
        .then(() => tick(input, owner))
        .catch((error) =>
          error.awaitingMedia
            ? {
                ok: true,
                state: "waiting",
                entryId: active?.entryId,
                message: error.message,
                transitioning: true,
              }
            : { ok: false, code: error.message || "Combined player unavailable." },
        );
      serial = operation;
      return operation;
    },
  };
};
