function commandName(name) {
  return String(name)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

module.exports = function createViewerAnimations({ ledEffects, playback }) {
  let running;
  let queue = Promise.resolve();
  function serialize(operation) {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  }
  function catalog() {
    const entries = ledEffects.animationCatalog();
    const used = new Set();
    return entries.map((item) => {
      let name = commandName(item.name) || "look";
      if (used.has(name)) {
        const suffix = commandName(item.id);
        const shortName = name + " " + suffix.slice(0, 8);
        name = used.has(shortName) ? name + " " + suffix : shortName;
      }
      used.add(name);
      return {
        ...item,
        id: "animation:" + item.id,
        animationId: item.id,
        animation: true,
        command: "animate " + name,
      };
    });
  }
  function parse(text) {
    const value = /^animate\s+(.+)$/i.exec(text);
    if (!value) return null;
    const command = "animate " + commandName(value[1]);
    const entries = catalog();
    const entry =
      entries.find((item) => item.command === command) ||
      entries.find(
        (item) =>
          command === "animate " + commandName(item.name) + " " + commandName(item.animationId),
      );
    return entry
      ? { matched: true, ok: true, type: entry.id, animation: entry, speed: "normal" }
      : { matched: true, ok: false, error: "viewer_animation_not_found" };
  }
  function parseAlias(text) {
    const normalized = commandName(text);
    const entry = normalized && catalog().find((item) => item.command.slice(8) === normalized);
    return entry ? { matched: true, command: entry.command } : { matched: false };
  }
  function active() {
    const status = playback.status();
    if (!running || !status.active) return null;
    return { ...running, ids: status.starting ? running.ids : status.fixtures.map(({ id }) => id) };
  }
  function play(command, ids, { test, settings, isCurrent, releaseEffects, finished }) {
    const effect = command.animation;
    return serialize(async () => {
      try {
        const prepared = ledEffects.prepareAnimation({
          id: effect.animationId,
          fixtureIds: ids,
          previewSeconds: test ? 6 : undefined,
        });
        if (!isCurrent()) return { matched: true, ok: false, error: "effect_superseded" };
        if (test && active() && !active().test)
          return { matched: true, ok: false, error: "viewer_animation_active" };
        await playback.stop();
        await releaseEffects(ids);
        if (!isCurrent()) return { matched: true, ok: false, error: "effect_superseded" };
        const limits = [
          settings.durationSeconds,
          (settings.repeatCount * prepared.animation.length * 100) / prepared.options.speed,
        ].filter((value) => value > 0);
        running = { effectId: effect.id, ids, test };
        const result = await playback.start(
          {
            ...prepared,
            confirm: true,
            limitSeconds: limits.length ? Math.min(...limits) : undefined,
          },
          null,
          test ? undefined : finished,
        );
        const targets = result.fixtures.map(({ id }) => id);
        return {
          matched: true,
          ok: targets.length > 0,
          effect: "animate",
          animationName: effect.name,
          targets,
          sent: targets.length,
          failed: ids.length - targets.length,
          ...(targets.length ? {} : { error: "effect_superseded" }),
        };
      } catch (error) {
        return { matched: true, ok: false, error: error.code || "room_animation_failed" };
      }
    });
  }
  async function stop(ids) {
    const current = active();
    if (!current) return [];
    if (ids) {
      const owner = running;
      const released = await playback.releaseFixtures(ids);
      owner.ids = owner.ids.filter((id) => !released.includes(id));
      return released;
    }
    await playback.stop();
    return current.ids;
  }
  function reconcile(config) {
    const viewer = active();
    if (!viewer) return;
    if (!config.enabled || (!viewer.test && !config.enabledEffects.includes(viewer.effectId)))
      return stop();
    return stopRouted(viewer.ids.filter((id) => !config.fixtureIds.includes(id)));
  }
  async function stopRouted(ids, preview = false) {
    const relevant = active()?.ids.filter((id) => ids.includes(id)) || [];
    return preview || !relevant.length ? relevant : stop(relevant);
  }
  async function stopTest() {
    return active()?.test ? stop() : [];
  }
  return {
    catalog,
    parse,
    parseAlias,
    active,
    play,
    stopRouted,
    stopTest,
    reconcile,
    shutdown: playback.shutdown,
  };
};
