/**
 * Bounded Windows media observation.
 * The child emits line-delimited snapshots. Validate provider/source identity and
 * buffer size before forwarding. Keep one active forward plus the newest pending
 * snapshot, rather than queueing every obsolete observation during a slow consumer.
 * Artwork can arrive after a title change or be corrected for the same track.
 */
// [TITLE] Module: feature-platform/providers/windows-media-observer.js
// [TITLE] Purpose: supervise the optional Windows media-session observer

const path = require("node:path");
const { spawn } = require("node:child_process");

const MAX_LINE_BYTES = 16 * 1024;
const PROVIDERS = Object.freeze(["auto", "tidal", "spotify", "apple-music"]);
const SOURCE_RULES = Object.freeze({
  tidal: /tidal/i,
  spotify: /spotify/i,
  "apple-music": /apple.*music|music.*apple/i,
});

function boundedText(value, maximum) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximum);
}

function boundedInteger(value, maximum) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(maximum, Math.max(0, Math.trunc(number))) : 0;
}

function normalizeMediaSnapshot(snapshot, selectedProvider) {
  const sourceId = boundedText(snapshot?.source, 120);
  const provider =
    selectedProvider === "auto"
      ? Object.keys(SOURCE_RULES).find((key) => SOURCE_RULES[key].test(sourceId))
      : PROVIDERS.includes(selectedProvider)
        ? selectedProvider
        : "";
  if (selectedProvider === "auto" && snapshot?.available === false && sourceId === "auto")
    return { provider: "auto", sourceId: "auto", available: false };
  if (
    !provider ||
    !snapshot ||
    typeof snapshot !== "object" ||
    ![1, 2].includes(snapshot.schemaVersion) ||
    !SOURCE_RULES[provider].test(sourceId)
  )
    return null;
  const base = { provider, sourceId, available: snapshot.available === true };
  if (!base.available) return base;
  const title = boundedText(snapshot.title, 200);
  if (!title) return null;
  const rawStatus = boundedText(snapshot.status, 20).toLowerCase();
  return {
    ...base,
    title,
    artists: [boundedText(snapshot.artist, 100)].filter(Boolean),
    album: boundedText(snapshot.album, 200),
    artworkUrl:
      typeof snapshot.artworkUrl === "string" &&
      snapshot.artworkUrl.length <= 12288 &&
      /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(snapshot.artworkUrl)
        ? snapshot.artworkUrl
        : "",
    status: rawStatus === "playing" ? "playing" : rawStatus === "paused" ? "paused" : "stopped",
    positionMs: boundedInteger(snapshot.positionMs, 86400000),
    durationMs: boundedInteger(snapshot.durationMs, 86400000),
    observedAt: boundedInteger(snapshot.observedAt, Number.MAX_SAFE_INTEGER) || Date.now(),
  };
}

module.exports = function createWindowsMediaObserver(options = {}) {
  const spawnFn = typeof options.spawn === "function" ? options.spawn : spawn;
  const onSnapshot =
    typeof options.onSnapshot === "function" ? options.onSnapshot : async () => ({ ok: false });
  const supported =
    options.supported === undefined ? process.platform === "win32" : options.supported === true;
  const mediaHost = options.mediaHost || path.resolve(__dirname, "../../../..", "Groby's Deck.exe");
  let ready = false,
    command = null,
    serial = 0;
  const playback = require("./windows-media-playback")({
    spawn: spawnFn,
    mediaHost,
    supported,
    shared,
  });
  function complete(result) {
    const current = command;
    command = null;
    current?.finish(result);
  }
  function shared(payload, finish) {
    if (!ready || !child?.stdin?.writable || stopping) return null;
    const worker = child;
    const id = String(++serial);
    command = { id, finish };
    const cancel = () => {
      if (command?.id !== id) return;
      command = null;
      ready = false;
      // No automatic replay. A lost reply can mean the player already skipped.
      try {
        worker.kill();
      } catch {}
    };
    try {
      worker.stdin.write(id + ":" + payload.provider + ":" + payload.action + "\n", (err) => {
        if (err && command?.id === id) finish({ ok: false, error: "media_control_unavailable" });
      });
    } catch {
      cancel();
      finish({ ok: false, error: "media_control_unavailable" });
    }
    return cancel;
  }
  let child = null;
  let buffer = "";
  let pending = null;
  let forwarding = false;
  let stopping = false;
  let desiredActive = false,
    retryTimer = null,
    retryDelay = 500,
    latest = null,
    delivered = null;
  const counters = {
    starts: 0,
    stops: 0,
    crashes: 0,
    observations: 0,
    forwarded: 0,
    rejected: 0,
    malformed: 0,
    overflow: 0,
  };
  let lastObservedAt = 0;
  let lastError = "";
  let selectedProvider = PROVIDERS.includes(options.provider) ? options.provider : "auto";

  function status() {
    return {
      ok: true,
      supported,
      lifecycle: child ? (stopping ? "stopping" : "active") : "stopped",
      pid: Number(child?.pid || 0),
      lastObservedAt,
      lastError,
      forwarding,
      pending: Boolean(pending),
      selectedProvider,
      counters: { ...counters },
    };
  }

  // A pipe can drain after exit. Invalidate queued lines and async completions
  // together, without letting an old callback release a new worker's slot.
  let generation = 0;
  let detach = null;
  function retire() {
    ready = false;
    complete({ ok: false, error: "media_control_stopped" });
    generation++;
    detach?.();
    detach = null;
    forwarding = false;
    pending = null;
    buffer = "";
  }

  async function flush() {
    const started = generation;
    if (forwarding || !pending) return;
    forwarding = true;
    const payload = pending;
    pending = null;
    try {
      if (
        delivered &&
        (!payload.available ||
          delivered.sourceId !== payload.sourceId ||
          delivered.provider !== payload.provider)
      ) {
        await onSnapshot({
          provider: delivered.provider,
          sourceId: delivered.sourceId,
          available: false,
        });
        if (started !== generation) return;
        delivered = null;
      }
      if (payload.provider === "auto" && !payload.available) return;
      const result = await onSnapshot(payload);
      if (started !== generation) return;
      if (result?.ok === true) {
        counters.forwarded += 1;
        delivered = payload.available ? payload : null;
      } else {
        counters.rejected += 1;
        lastError = "media_observation_rejected";
      }
    } catch {
      if (started !== generation) return;
      counters.rejected += 1;
      lastError = "media_observation_unavailable";
    } finally {
      if (started === generation) {
        forwarding = false;
        if (pending) void flush();
      }
    }
  }

  function acceptChunk(chunk) {
    buffer += String(chunk || "");
    if (Buffer.byteLength(buffer, "utf8") > MAX_LINE_BYTES * 2) {
      counters.overflow += 1;
      buffer = "";
      return;
    }
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line || Buffer.byteLength(line, "utf8") > MAX_LINE_BYTES) {
        counters.malformed += 1;
        continue;
      }
      try {
        const frame = JSON.parse(line);
        if (frame?.type === "controlReady") {
          ready = true;
          continue;
        }
        if (frame?.type === "controlReply") {
          if (command && frame.id === command.id)
            complete(
              frame.ok === true
                ? { ok: true, accepted: true }
                : { ok: false, error: frame.error || "media_control_unavailable" },
            );
          continue;
        }
        const normalized = normalizeMediaSnapshot(frame, selectedProvider);
        if (!normalized) {
          counters.malformed += 1;
          continue;
        }
        counters.observations += 1;
        lastObservedAt = Number(normalized.observedAt || Date.now());
        lastError = "";
        retryDelay = 500;
        latest = normalized;
        pending = normalized;
        void flush();
      } catch {
        counters.malformed += 1;
      }
    }
  }

  function start() {
    if (!supported)
      return {
        ...status(),
        ok: false,
        error: "windows_media_observer_unsupported",
      };
    desiredActive = true;
    clearTimeout(retryTimer);
    retryTimer = null;
    if (child) return status();
    stopping = false;
    buffer = "";
    lastError = "";
    try {
      const worker = spawnFn(mediaHost, ["--media-session", selectedProvider, "observe"], {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      child = worker;
      worker.stdin?.on("error", () => {
        if (child !== worker || stopping) return;
        ready = false;
        complete({ ok: false, error: "media_control_unavailable" });
        try {
          worker.kill();
        } catch {}
      });
      counters.starts += 1;
      worker.stdout?.setEncoding?.("utf8");
      const started = generation;
      // Even an unavailable session emits a heartbeat every five seconds.
      const watchdog = setTimeout(() => {
        if (child !== worker || stopping) return;
        ready = false;
        complete({ ok: false, error: "media_control_unavailable" });
        try {
          worker.kill();
        } catch {}
      }, 15000);
      watchdog?.unref();
      const receive = (chunk) => {
        if (started === generation && child === worker) {
          watchdog?.refresh();
          acceptChunk(chunk);
        }
      };
      worker.stdout?.on?.("data", receive);
      detach = () => {
        clearTimeout(watchdog);
        worker.stdout?.off?.("data", receive);
      };
      worker.stderr?.resume?.();
      worker.once?.("error", () => {
        if (child === worker) {
          retire();
          lastError = "media_observer_spawn_failed";
          child = null;
          scheduleRetry();
        }
      });
      worker.once?.("exit", (code) => {
        if (child !== worker) return;
        retire();
        child = null;
        if (stopping) {
          counters.stops += 1;
          stopping = false;
        } else if (Number(code || 0) !== 0) {
          counters.crashes += 1;
          lastError = "media_observer_exited";
        }
        scheduleRetry();
      });
      return status();
    } catch {
      child = null;
      lastError = "media_observer_spawn_failed";
      scheduleRetry();
      return { ...status(), ok: false, error: lastError };
    }
  }
  function scheduleRetry() {
    if (!desiredActive || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      start();
    }, retryDelay);
    retryTimer.unref?.();
    retryDelay = Math.min(15000, retryDelay * 2);
  }

  async function stop() {
    desiredActive = false;
    clearTimeout(retryTimer);
    retryTimer = null;
    playback.close();
    retire();
    const worker = child;
    if (!worker) return status();
    stopping = true;
    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolve();
      };
      const timeout = setTimeout(finish, 1500);
      worker.once?.("exit", finish);
      try {
        worker.kill?.();
      } catch {
        finish();
      }
    });
    if (child === worker) {
      try {
        worker.kill?.("SIGKILL");
      } catch {}
      child = null;
      counters.stops += 1;
      stopping = false;
    }
    pending = null;
    buffer = "";
    return status();
  }

  async function control(payload = {}) {
    const action = String(payload.action || "status");
    if (["pause", "resume", "next", "previous"].includes(action)) return playback(payload);
    if (action === "start") return start();
    if (action === "stop") return stop();
    if (action === "status") return status();
    if (action === "select") {
      const provider = String(payload.provider || "").toLowerCase();
      if (!PROVIDERS.includes(provider))
        return { ...status(), ok: false, error: "media_provider_invalid" };
      const wasActive = desiredActive;
      if (wasActive) await stop();
      selectedProvider = provider;
      latest = null;
      pending = null;
      return wasActive ? start() : status();
    }
    return { ...status(), ok: false, error: "media_observer_action_invalid" };
  }

  return Object.freeze({
    control,
    start,
    status,
    stop,
    replay() {
      if (latest && desiredActive) {
        pending = latest;
        void flush();
      }
    },
  });
};

module.exports.MAX_LINE_BYTES = MAX_LINE_BYTES;
module.exports.PROVIDERS = PROVIDERS;
module.exports.normalizeMediaSnapshot = normalizeMediaSnapshot;
