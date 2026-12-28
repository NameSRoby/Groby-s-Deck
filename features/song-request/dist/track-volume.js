/** Store slider positions by catalog identity. An occurrence owns its override only once. */
const { createHash } = require("node:crypto");
const nativeHosts = { spotify: "spotify.desktop.host.v1", tidal: "tidal.desktop.experimental.v1" };
function identity(provider, id) {
  if (!id) return "";
  return provider + ":" + String(id).replace(/^spotify:track:/, "");
}
module.exports = function trackVolume({ context, queue, preferences }) {
  let current = null,
    serial = Promise.resolve();
  function storage(method, key, value) {
    return context.callCapability(
      "ravelink.storage.v1",
      method,
      { key, ...(method === "set" ? { value } : {}) },
      { timeoutMs: 4000 },
    );
  }
  async function output(provider) {
    if (!nativeHosts[provider]) return;
    const percent = queue.status().volume.outputPercent;
    const tidal = provider === "tidal";
    const reply = await context.callCapability(
      nativeHosts[provider],
      tidal ? "volume" : "control",
      tidal ? { percent } : { action: "volume", value: percent },
      { timeoutMs: 5000 },
    );
    if (!reply?.ok) throw Error("Check volume control on the playback device.");
  }
  async function follow(provider, id, occurrence) {
    const track = identity(provider, id);
    if (!track || !occurrence) return;
    const token = createHash("sha256")
      .update(track + "|" + occurrence)
      .digest("hex");
    if (current?.token === token) return;
    const digest = createHash("sha256").update(track).digest("hex");
    const key = "track-levels-" + digest[0];
    const row = { provider, key, token, digest, track, occurrence, saved: null };
    const previous = current;
    current = row;
    const change = queue.volumeOverride(null);
    row.baseline = queue.status().volume.control;
    try {
      const reply = await storage("get", key);
      if (!reply?.ok) throw Error("Could not read the saved volume.");
      const level = reply.value?.[digest];
      if (Number.isInteger(level) && level >= 0 && level <= 100) {
        row.recalled = true;
        row.saved = level;
        queue.volumeOverride(level);
      }
      if (row.saved !== null || (change && previous?.provider === provider)) await output(provider);
    } catch (error) {
      row.error = error.message;
    }
  }
  async function finish() {
    const previous = current;
    current = null;
    if (queue.volumeOverride(null) && previous) await output(previous.provider);
  }
  async function observe(request, result) {
    const { capability, method } = request;
    if (!result?.ok) return;
    if (capability === "song.playback.driver.v1" && method === "acknowledge") {
      const managed = queue.playbackStatus().managed;
      if (result.code === "started" && managed) {
        const song = managed.candidate;
        await follow(song.provider, song.providerItemId, request.payload.leaseId);
      } else if (!managed && ["ended", "failed", "skipped"].includes(result.code)) await finish();
    }
    if (
      capability === "song.player.preferences.v1" &&
      method === "select" &&
      current &&
      result.player !== current.provider
    )
      await finish();
    if (
      current &&
      capability === "song.queue.admin.v1" &&
      method === "moderate" &&
      !queue.playbackStatus().managed &&
      !nativeHosts[current.provider]
    )
      await finish();
    if (method !== "status") return;
    const provider = { "song.spotify.player.v1": "spotify", "song.tidal.experimental.v1": "tidal" }[
      capability
    ];
    if (!provider || (await preferences("status", null)).player !== provider) return;
    const song = result.current;
    if (
      !song?.uid ||
      !(song.uri || song.trackId) ||
      !result.connected ||
      result.volumeAvailable !== true
    ) {
      if (current?.provider === provider) {
        current = null;
        queue.volumeOverride(null);
      }
      return;
    }
    await follow(provider, song.uri || song.trackId, song.uid);
  }
  function ordered(task) {
    const work = serial.then(task);
    serial = work.catch(() => {});
    return work;
  }
  return {
    observe(request, result) {
      if (
        !["acknowledge", "select", "moderate"].includes(request.method) &&
        !(
          request.method === "status" &&
          ["song.spotify.player.v1", "song.tidal.experimental.v1"].includes(request.capability)
        )
      )
        return;
      return ordered(() => observe(request, result)).catch(() => {});
    },
    status() {
      return current ? { token: current.token, saved: current.saved, error: current.error } : null;
    },
    save(input) {
      return ordered(async () => {
        if (!current || current.token !== input.token)
          return { ok: false, code: "The track changed. Check the current song." };
        const level =
          input.action === "forget" ? null : (input.level ?? queue.status().volume.control);
        if (level !== null && (!Number.isInteger(level) || level < 0 || level > 100))
          return { ok: false, code: "Invalid volume." };
        if (nativeHosts[current.provider]) {
          const state = await context.callCapability(
            nativeHosts[current.provider],
            "status",
            null,
            { timeoutMs: 4000 },
          );
          const song = state?.current;
          if (
            !state?.connected ||
            !state.volumeAvailable ||
            identity(current.provider, song?.uri || song?.trackId) !== current.track
          )
            return { ok: false, code: "Check the current track and device volume control." };
        }
        const existing = await storage("get", current.key);
        if (!existing?.ok) return { ok: false, code: "Could not read the saved levels." };
        const levels = { ...existing.value };
        if (level === null) delete levels[current.digest];
        else levels[current.digest] = level;
        const reply = await storage("set", current.key, levels);
        if (!reply?.ok) return { ok: false, code: "Could not save this volume." };
        if (level !== null) queue.volumeOverride(queue.status().volume.control, current.baseline);
        if (level === null && !current.recalled) {
          const control = queue.status().volume.control;
          queue.volumeOverride(null);
          queue.moderate({ action: "volume", value: control });
        }
        current.saved = level;
        current.error = "";
        return { ok: true };
      }).catch(() => ({ ok: false, code: "Could not save this volume." }));
    },
  };
};
