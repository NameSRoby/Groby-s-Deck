/**
 * Spotify request delivery and playback coordination.
 * Provider readiness, accepted queue delivery, and observed now-playing data are
 * independent signals. Preserve occurrence identifiers for removal and moderation.
 * An unconfirmed append must stay reviewable; retrying it blindly can queue twice.
 * Use host capabilities rather than giving the feature direct desktop/network access.
 */
const { queueViewFromRows, currentReceipt, nativeReady, rowId } = require("./chat-queue-view");
const queueTiming = require("./chat-queue-timing");

function estimates(queue, local, state) {
  if (!nativeReady(state)) return [];
  const current = state.current && { ...currentReceipt(state), ...state.current };
  const { rows, pending } = queueViewFromRows(local, "spotify", current?.entryId, state);
  if (!rows.length || pending.length) return [];
  const playback = queue.playbackStatus?.() || {};
  const observation =
    (playback.primary?.candidate?.provider || playback.primary?.provider) === "spotify"
      ? playback.primary
      : null;
  const labels = queueTiming({ rows, current, observation, playback, state, native: true });
  return rows.map((row, index) => ({ entryId: rowId(row), label: labels[index] }));
}

module.exports = function createSpotifyPlayer({
  queue,
  context,
  changed,
  isSelected = async () => true,
}) {
  const provider = (method, payload) =>
    context.callCapability("spotify.desktop.host.v1", method, payload, {
      timeoutMs: ["resolve", "enqueue", "remove"].includes(method)
        ? 20000
        : method === "setup"
          ? 30000
          : 10000,
    });
  let resetVersion = 0,
    nativeWaiting = [],
    work = null,
    stopped = false,
    lastError = "",
    moderating = false;
  const admission = require("./native-admission")({
    queue,
    provider,
    isSelected,
    waitForDelivery: () => work || Promise.resolve(),
  });
  const entries = () => {
    const first = queue.status({ limit: 25 }),
      rows = [...first.queue];
    for (let offset = 25; offset < Math.min(200, first.counts.queued); offset += 25)
      rows.push(...queue.status({ offset, limit: 25 }).queue);
    return rows.filter((row) => !row.combined && row.candidate.provider === "spotify");
  };
  async function run() {
    const version = resetVersion;
    try {
      for (let index = 0; index < 10 && !stopped && !moderating && !admission.busy(); index++) {
        if (!(await isSelected()) || stopped || moderating || admission.busy()) return;
        const status = await provider("status", null);
        if (version !== resetVersion || stopped || moderating || admission.busy()) return;
        const receipts = new Map(
          (status.handoffs || []).map((receipt) => [receipt.entryId, receipt]),
        );
        const waiting = entries().filter((row) => {
          if (!["appended", "playing", "finished"].includes(receipts.get(row.id)?.phase))
            return true;
          const settled = queue.settle({ entryId: row.id, outcome: "handed_off" });
          if (settled.ok) changed(settled);
          return false;
        });
        if (!waiting.length) lastError = "";
        if (!status.ready || !status.capacity?.available) return;
        const row = waiting.find(
          (item) =>
            !["unknown", "pending", "failed", "removed"].includes(receipts.get(item.id)?.phase),
        );
        if (!row) return;
        if (!(await isSelected()) || stopped || moderating || admission.busy()) return;
        if (version !== resetVersion) return;
        const result = await provider("enqueue", {
          entryId: row.id,
          candidate: row.candidate,
          requesterKey: row.requesterKey,
          requesterLabel: row.requesterLabel,
          requesterRole: row.requesterRole,
        });
        if (version !== resetVersion) return;
        if (!result.ok || !result.appended) {
          lastError = result.error || "spotify_delivery_unconfirmed";
          return;
        }
        lastError = "";
        const settled = queue.settle({
          entryId: row.id,
          outcome: "handed_off",
        });
        if (settled.ok) changed(settled);
      }
    } catch {
      if (version === resetVersion) lastError = "spotify_companion_unavailable";
    }
  }
  function trigger() {
    if (!work && !stopped && !moderating && !admission.busy() && entries().length) {
      work = Promise.resolve()
        .then(run)
        .finally(() => {
          work = null;
        });
    }
    return { ok: true, processing: Boolean(work) };
  }
  const moderate = require("./tidal-moderation")({
    queue,
    provider,
    changed,
    providerName: "spotify",
    waitForDelivery: () => work || Promise.resolve(),
  });
  const clearSpotify = require("./spotify-clear")({
    queue,
    provider,
    changed,
    entries,
    waitForDelivery: () => work || Promise.resolve(),
    holdAdmissions: () => admission.hold(),
  });
  async function handle(method, payload = {}) {
    if (method === "flush") return trigger();
    if (method === "status") {
      const version = resetVersion;
      const status = await provider("status", null);
      if (version === resetVersion)
        nativeWaiting = (status.handoffs || [])
          .filter((row) => row.phase === "appended" && row.entryId)
          .map((row) => row.entryId);
      const queueRows = entries();
      const localIds = new Set(queueRows.map((row) => row.id));
      return {
        ...status,
        // A missing legacy receipt without a local request is history, not
        // a queued song. Keep it in the host journal for replay protection.
        handoffs: (status.handoffs || []).filter(
          (row) =>
            !row.reviewOnly ||
            localIds.has(row.entryId) ||
            Date.now() - (row.createdAt || 0) < 3600000,
        ),
        estimates: estimates(queue, queueRows, status),
        queue: queueRows,
        delivery: { processing: Boolean(work), lastError },
      };
    }
    if (method === "dislike") return provider("dislike", payload);
    if (method === "setup" || method === "control" || method === "favorite")
      return provider(method, payload);
    if (method === "lookup") {
      const state = queue.status();
      return provider("resolve", {
        query: payload.query,
        policy: {
          ...state.catalogPolicy,
          maxDurationMs: state.limits.maxDurationMs,
        },
      });
    }
    if (method === "review") {
      const result = await provider("review", payload);
      if (result.ok) trigger();
      return result;
    }
    if (method === "moderate") {
      if (moderating) return { ok: false, code: "rejected", reason: "player_control_busy" };
      moderating = true;
      try {
        // The app's clear action is scoped to its own Spotify requests. Native
        // receipts are advisory and cannot be required for clearing local work.
        if (payload.action === "clear" && payload.force === true) {
          resetVersion++;
          lastError = "";
          const waiting = nativeWaiting;
          nativeWaiting = [];
          return clearSpotify(waiting);
        }
        return await moderate(payload);
      } finally {
        moderating = false;
        trigger();
      }
    }
    if (method === "monitor") {
      await context
        .callCapability(
          "media.windows.now-playing.v1",
          "control",
          { action: "stop" },
          { timeoutMs: 2000 },
        )
        .catch(() => {});
      const result = queue.configurePlaybackSource({ source: "spotify" });
      changed(result);
      return result;
    }
    if (method === "submit")
      return submit({
        ...payload,
        requesterId: "local-spotify-operator",
        requesterName: "Local Spotify operator",
        requesterRole: "moderator",
      });
    return { ok: false, error: "spotify_method_invalid" };
  }
  async function submit(payload) {
    const version = resetVersion;
    if (!(await isSelected())) return { ok: false, code: "rejected", reason: "player_inactive" };
    const state = queue.status();
    let result;
    try {
      result = await provider("resolve", {
        query: payload.query,
        policy: {
          ...state.catalogPolicy,
          maxDurationMs: state.limits.maxDurationMs,
        },
      });
    } catch {
      return {
        ok: false,
        code: "rejected",
        reason: "spotify_search_unavailable",
      };
    }
    if (!result.ok) return { ok: false, code: "rejected", reason: result.error };
    if (!(await isSelected())) return { ok: false, code: "rejected", reason: "player_inactive" };
    if (version !== resetVersion)
      return { ok: false, code: "rejected", reason: "player_control_busy" };
    let submitted = await admission.submit({ ...payload, candidate: result.candidate });
    if (submitted.ok) {
      submitted = await require("./desktop-queue-position")(queue, "spotify", submitted, () =>
        provider("status", null),
      );
      changed(submitted);
    }
    trigger();
    return submitted;
  }
  handle.route = async (request, preferences) => {
    if (request.capability === "song.spotify.player.v1")
      return { value: await handle(request.method, request.payload || {}) };
    if (
      request.capability === "song.queue.admin.v1" &&
      request.method === "moderate" &&
      request.payload?.provider === "spotify"
    )
      return { value: await handle("moderate", request.payload) };
    if (
      request.capability === "song.queue.submit.v1" &&
      request.method === "submit" &&
      (request.activePlayer || (await preferences("status", null)).player) === "spotify"
    )
      return { value: await submit(request.payload || {}) };
    return null;
  };
  handle.submit = submit;
  handle.stop = () => {
    stopped = true;
  };
  return handle;
};
