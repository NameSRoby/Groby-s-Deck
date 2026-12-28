/** Single owner per session. A driver acknowledges observed state, never dispatch alone.
 * An uncertain stop/start freezes the session rather than advancing to overlapping audio.
 * This module has no native player access. */
const { route, validProfile } = require("./combined-routing");
module.exports = function createSession({
  profile,
  drivers,
  resolve,
  playlist = [],
  timeoutMs = 10000,
}) {
  if (!validProfile(profile)) throw Error("invalid_combined_profile");
  const config = { ...profile, enabled: [...profile.enabled] };
  const waiting = [];
  const sessionId = require("node:crypto").randomUUID();
  let serial = Promise.resolve(),
    sequence = 0,
    revision = 0,
    owner = null,
    blocked = false;
  function enqueue(task) {
    const result = serial.then(task);
    serial = result.catch(() => {});
    return result;
  }
  async function bounded(operation) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(() => operation(controller.signal)),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(Error("timeout"));
          }, timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  function submit(input) {
    if (blocked || waiting.length >= 100)
      return { error: blocked ? "Check playback before continuing." : "Queue full." };
    const request = route(config, input);
    if (request.error) return request;
    const position = ++sequence;
    // Reserve an ordered slot before any asynchronous lookups finish.
    const result = bounded((signal) => resolve(request, signal))
      .then((candidate) =>
        candidate?.provider === request.provider ? { candidate } : { error: "No matching track." },
      )
      .catch(() => ({ error: "Lookup failed or timed out." }));
    waiting.push({ position, result });
    return { position, ...request };
  }
  async function confirm(provider, method, data) {
    try {
      const confirmed = await bounded((signal) => drivers[provider][method](data, signal));
      if (confirmed === true) return true;
    } catch {
      /* Unknown outcome. Do not retry a possibly successful operation. */
    }
    blocked = true;
    return false;
  }
  let background,
    cursor = 0;
  function fromPlaylist() {
    for (let seen = 0; seen < playlist.length; seen++) {
      const row = playlist[cursor];
      cursor = (cursor + 1) % playlist.length;
      if (config.enabled.includes(row?.candidate?.provider) && row.candidate.providerItemId)
        return row;
    }
    return null;
  }
  async function prepare() {
    if (background) return true;
    let context;
    try {
      context = await bounded((signal) => drivers[config.main].capture(signal));
    } catch {
      blocked = true;
    }
    if (!context || typeof context.playing !== "boolean") {
      blocked = true;
      return false;
    }
    if (context.playing) {
      if (!(await confirm(config.main, "pause", context))) return false;
      if (config.background === "resume") background = context;
    }
    return true;
  }
  function next() {
    return enqueue(async () => {
      if (blocked) return { state: "review" };
      if (owner) return { state: "playing", ...owner };
      if (!waiting.length) {
        if (background) {
          const saved = background;
          if (!(await confirm(config.main, "restore", saved))) return { state: "review" };
          background = null;
          return { state: "restored", provider: config.main };
        }
        if (config.background === "playlist") {
          const row = fromPlaylist();
          if (!row) return { state: "unavailable" };
          if (!(await prepare())) return { state: "review" };
          const lease = {
            position: 0,
            sessionId,
            revision: ++revision,
            provider: row.candidate.provider,
            candidate: row.candidate,
            occurrence: row.id,
          };
          if (!(await confirm(lease.provider, "start", lease))) return { state: "review" };
          owner = lease;
          return { state: "playing", ...lease };
        }
        return { state: "idle" };
      }
      const head = waiting[0],
        resolved = await head.result;
      if (resolved.error) {
        waiting.shift();
        return { state: "rejected", position: head.position, error: resolved.error };
      }
      if (!(await prepare())) return { state: "review" };
      const lease = {
        position: head.position,
        sessionId,
        revision: ++revision,
        provider: resolved.candidate.provider,
        candidate: resolved.candidate,
      };
      if (!(await confirm(lease.provider, "start", lease)))
        return { state: "review", position: head.position };
      waiting.shift();
      owner = lease;
      return { state: "playing", ...lease };
    });
  }
  function finish(event) {
    return enqueue(async () => {
      if (
        blocked ||
        !owner ||
        event?.sessionId !== sessionId ||
        event.revision !== owner.revision ||
        event.provider !== owner.provider ||
        event.position !== owner.position
      )
        return false;
      if (!(await confirm(owner.provider, "release", owner))) return false;
      owner = null;
      return true;
    });
  }
  return { submit, next, finish };
};
