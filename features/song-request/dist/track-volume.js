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
  const meter = require("./loudness")({ queue, context, output, nativeHosts, identity });
  const measure = meter.measure;
  async function restore(row) {
    if (!queue.volumeOverride(null) || !row || !nativeHosts[row.provider]) return;
    if (row.adjusted !== undefined) {
      // If the device changed after our last correction, leave its new setting alone.
      const state = await context.callCapability(nativeHosts[row.provider], "status", null, {
        timeoutMs: 2500,
      });
      if (
        !state?.connected ||
        !state.volumeAvailable ||
        row.revision !== queue.volumeRevision() ||
        (Number.isInteger(state.volumePercent) && state.volumePercent !== row.expected)
      )
        return;
    }
    await output(row.provider);
  }
  async function follow(provider, id, occurrence, nativeUid) {
    const track = identity(provider, id);
    if (!track || !occurrence) return;
    const token = createHash("sha256")
      .update(track + "|" + occurrence)
      .digest("hex");
    if (current?.token === token) {
      current.unavailable = false;
      return measure(current);
    }
    const digest = createHash("sha256").update(track).digest("hex");
    const key = "track-levels-" + digest[0];
    const row = {
      id,
      revision: queue.volumeRevision(),
      nativeUid,
      nextSample: 0,
      provider,
      key,
      token,
      digest,
      track,
      occurrence,
      saved: null,
    };
    const previous = current;
    meter.stop(previous);
    current = row;
    const corrected = previous?.adjusted !== undefined;
    if (corrected) await restore(previous).catch(() => {});
    const change = !corrected && queue.volumeOverride(null);
    row.baseline = queue.status().volume.control;
    try {
      const reply = await storage("get", key);
      if (!reply?.ok) throw Error("Could not read the saved volume.");
      const level = reply.value?.[digest];
      if (Number.isInteger(level) && level >= 0 && level <= 100) {
        row.recalled = true;
        row.saved = level;
        if (!row.manual && row.revision === queue.volumeRevision()) queue.volumeOverride(level);
      }
      if (
        !row.manual &&
        row.revision === queue.volumeRevision() &&
        (row.saved !== null || (change && previous?.provider === provider))
      )
        await output(provider);
    } catch (error) {
      if (row.revision === queue.volumeRevision()) queue.volumeOverride(null);
      row.error = error.message;
    }
  }
  async function finish() {
    const previous = current;
    meter.stop(previous);
    current = null;
    await restore(previous);
  }
  async function observe(request, result) {
    const { capability, method } = request;
    if (!result?.ok) return;
    if (capability === "song.playback.driver.v1" && method === "acknowledge") {
      const managed = queue.playbackStatus().managed;
      if (result.code === "started" && managed) {
        const song = managed.candidate;
        await follow(song.provider, song.providerItemId, request.payload.leaseId);
      } else if (
        managed &&
        current?.occurrence === request.payload.leaseId &&
        result.code === "progress"
      )
        await measure(current);
      else if (!managed && ["ended", "failed", "skipped"].includes(result.code)) await finish();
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
      request.payload?.action !== "volume" &&
      !queue.playbackStatus().managed &&
      (!nativeHosts[current.provider] || request.payload?.force === true)
    )
      await finish();
    if (
      capability === "song.queue.admin.v1" &&
      method === "configure" &&
      request.payload?.normalization &&
      current
    ) {
      meter.stop(current);
      if (
        !current.manual &&
        current.revision === queue.volumeRevision() &&
        current.saved === null
      ) {
        if (current.adjusted !== undefined) await restore(current);
        Object.assign(current, {
          done: false,
          adjusted: undefined,
          expected: undefined,
          reading: null,
          correctionDb: undefined,
          message: "",
          nextSample: 0,
        });
      }
    }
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
      if (current?.provider === provider) current.unavailable = true;
      // A transient status gap is not a new play. Keep the token to prevent replaying a saved gain.
      return;
    }
    if (!song.paused) await follow(provider, song.uri || song.trackId, song.uid, song.uid);
  }
  function ordered(task) {
    const work = serial.then(task);
    serial = work.catch(() => {});
    return work;
  }
  return {
    before(request) {
      const { capability, method, payload } = request;
      if (
        (capability === "song.queue.admin.v1" &&
          ((method === "moderate" && payload?.action === "volume") ||
            (method === "configure" &&
              (payload?.volumeFloorPercent !== undefined ||
                payload?.volumeCeilingPercent !== undefined)))) ||
        (capability === "song.tidal.experimental.v1" && method === "volume") ||
        (capability === "song.spotify.player.v1" &&
          method === "control" &&
          payload?.action === "volume")
      ) {
        meter.manual(current);
        // Any in-flight automatic device command must settle before the manual one.
        return serial;
      }
      if (
        current &&
        capability === "song.playback.driver.v1" &&
        method === "acknowledge" &&
        payload?.leaseId === current.occurrence &&
        ["ended", "skipped", "failed"].includes(payload.state)
      )
        meter.manual(current);
    },
    close() {
      meter.stop(current);
    },
    observe(request, result) {
      // Desktop actions can write an absolute percentage outside the slider route.
      // Invalidate a pending recall immediately, even while the storage lookup is running.
      const directPercent =
        current?.provider === "tidal" &&
        request.capability === "song.tidal.experimental.v1" &&
        request.method === "volume"
          ? request.payload?.percent
          : current?.provider === "spotify" &&
              request.capability === "song.spotify.player.v1" &&
              request.method === "control" &&
              request.payload?.action === "volume"
            ? request.payload.value
            : null;
      if (result?.ok && Number.isInteger(directPercent)) {
        const { floorPercent: low, ceilingPercent: high, control } = queue.status().volume;
        const level =
          high > low ? Math.round(((directPercent - low) * 100) / (high - low)) : control;
        queue.moderate({ action: "volume", value: Math.max(0, Math.min(100, level)) });
        return;
      }
      if (
        !["acknowledge", "select", "moderate", "configure"].includes(request.method) &&
        !(
          request.method === "status" &&
          ["song.spotify.player.v1", "song.tidal.experimental.v1"].includes(request.capability)
        )
      )
        return;
      return ordered(() => observe(request, result)).catch(() => {});
    },
    status() {
      return current && !current.unavailable
        ? {
            adjusted: current.revision === queue.volumeRevision() ? current.adjusted : undefined,
            token: current.token,
            saved: current.saved,
            normalization: meter.status(current),
            error: current.error,
          }
        : null;
    },
    save(input) {
      if (current && input.token === current.token) meter.manual(current);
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
        const revision = queue.volumeRevision();
        const existing = await storage("get", current.key);
        if (!existing?.ok) return { ok: false, code: "Could not read the saved levels." };
        const levels = { ...existing.value };
        if (level === null) delete levels[current.digest];
        else levels[current.digest] = level;
        const reply = await storage("set", current.key, levels);
        if (!reply?.ok) return { ok: false, code: "Could not save this volume." };
        if (level !== null && revision === queue.volumeRevision())
          queue.volumeOverride(queue.status().volume.control, current.baseline);
        current.done = true;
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
