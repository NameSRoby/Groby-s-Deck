/** Native transports retain their own queues. Dispatch once per Groby occurrence,
 * require a matching receipt and let the existing track finish before claiming play. */
const native = (id) => id === "spotify" || id === "tidal";
function createNative({ queue, context }) {
  const host = (id, method, data) =>
    context.callCapability(
      id === "spotify" ? "spotify.desktop.host.v1" : "tidal.desktop.experimental.v1",
      method,
      data,
      { timeoutMs: 8000 },
    );
  const media = (data) =>
    context.callCapability("media.windows.now-playing.v1", "control", data, { timeoutMs: 3000 });
  const pausedByUs = new Map();
  async function inspect(id) {
    const state = await host(id, "status", null);
    if (!state?.connected || !state.ready)
      throw Error(id + " player unavailable. Check its connection.");
    const observed = queue
      .playbackStatus()
      .observed.find((o) => o.provider === id && o.available && Date.now() - o.observedAt < 15000);
    let paused = state.current?.paused;
    if (typeof paused !== "boolean" && observed) paused = observed.status !== "playing";
    if (typeof paused !== "boolean" && state.current?.uid)
      throw Error("Enable " + id + " in Now Playing Sources to verify playback.");
    return {
      state,
      paused: paused !== false,
      uid: state.current?.uid,
      device: state.deviceId,
      position: state.current?.positionMs ?? observed?.positionMs ?? 0,
    };
  }
  async function control(id, action, uid) {
    const result =
      id === "spotify"
        ? await host(id, "control", { action, ...(action === "skip" ? { currentUid: uid } : {}) })
        : await media({ action: action === "skip" ? "next" : action, provider: id });
    if (!result?.ok) throw Error(result?.error || "Player did not accept " + action);
  }
  async function quiet(profile, except) {
    for (const id of profile.enabled.filter(native)) {
      if (id === except) continue;
      const snapshot = await inspect(id),
        saved = pausedByUs.get(id);
      if (snapshot.paused) continue;
      if (saved) {
        if (Date.now() - saved.at > 5000)
          throw Error("Playback changed in " + id + ". Pause it to continue.");
        return false;
      }
      if (!snapshot.uid) throw Error("Cannot identify the active " + id + " track.");
      await control(id, "pause");
      pausedByUs.set(id, { uid: snapshot.uid, device: snapshot.device, at: Date.now() });
      return false;
    }
    return true;
  }
  async function restore(id) {
    const saved = pausedByUs.get(id);
    if (!saved) return;
    const snapshot = await inspect(id);
    if (snapshot.paused && snapshot.uid === saved.uid && snapshot.device === saved.device)
      await control(id, "resume");
    pausedByUs.delete(id);
  }
  async function step(entry, command) {
    const id = entry.candidate.provider;
    const { state, paused, uid, position, device } = await inspect(id);
    if (entry.device && entry.device !== device)
      throw Error("Playback device changed. Check the original player.");
    entry.device = device;
    const receipt = state.handoffs?.find((row) => row.entryId === entry.nativeId);
    const current =
      state.current?.entryId === entry.nativeId || Boolean(uid && receipt?.uid === uid);
    if (receipt) entry.sent = true;
    if (current) {
      entry.sent = true;
      if (entry.skipping)
        return { state: "waiting", message: "Waiting for the player to confirm skip." };
      if (command === "skip") {
        entry.skipping = true;
        await control(id, "skip", uid);
        return { state: "waiting", message: "Waiting for the player to confirm skip." };
      } else if ((command === "pause" && !paused) || (command === "resume" && paused))
        await control(id, command);
      if (!paused) entry.started = true;
      return { state: paused ? "paused" : entry.announced ? "progress" : "started", position };
    }
    if (receipt?.phase === "finished" || receipt?.phase === "removed")
      return { state: entry.skipping ? "skipped" : entry.started ? "ended" : "failed" };
    if (receipt?.phase === "unknown" || receipt?.reviewOnly)
      throw Error("Check the native queue before continuing.");
    if (receipt?.phase === "failed") return { state: "failed" };
    if (entry.started && !receipt)
      throw Error("Lost playback confirmation. Check the native player.");
    if (command === "skip") {
      if (receipt?.phase === "appended") {
        const removed = await host(id, "remove", { entryId: entry.nativeId });
        if (!removed?.ok) throw Error("Remove the waiting request in " + id + " first.");
      } else if (entry.sent || receipt) throw Error("Check the native queue before skipping.");
      return { state: "skipped" };
    }
    if (!receipt && !entry.sent) {
      entry.sent = true;
      const result = await host(id, "enqueue", {
        entryId: entry.nativeId,
        trackId: entry.candidate.providerItemId,
        candidate: entry.candidate,
        automatic: true,
        requesterLabel: entry.requesterLabel || "",
        requesterKey: entry.requesterKey || "",
      });
      if (!result?.ok || !result.appended)
        throw Error(result?.error || "Check delivery in " + id + ".");
      entry.sent = true;
    }
    if (!receipt && entry.sent && Date.now() - entry.created > 20000)
      throw Error("Check the native queue. Delivery is unconfirmed.");
    if (paused && pausedByUs.has(id)) await restore(id);
    else if (paused && command === "resume") await control(id, "resume");
    return {
      state: "waiting",
      message: paused
        ? "Resume " + id + " to play the queued request."
        : "Waiting for the requested track in " + id + ".",
    };
  }
  return { quiet, restore, step, reset: () => pausedByUs.clear() };
}
module.exports = { native, createNative };
