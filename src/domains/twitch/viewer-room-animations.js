function commandName(name) {
  return String(name)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

module.exports = function createViewerAnimations({
  ledEffects,
  playback,
  createPlayback,
  allowFuzzy = () => false,
}) {
  const runs = new Set();
  let closed = false;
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
      let name = commandName(item.viewerName || item.name) || "look";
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
  function displayAlias(entries, name) {
    const matches = entries.filter((item) => commandName(item.name) === name);
    return matches.length === 1 ? matches[0] : null;
  }
  function fuzzyAlias(entries, name, allowShort = false) {
    const { shortCommand, uniqueCloseName } = require("./effect-name-matching");
    const command = allowShort && shortCommand(name, entries);
    if (command) return entries.find((item) => item.command === command);
    const candidates = new Map(entries.map((item) => [item.command.slice(8), item]));
    return candidates.get(uniqueCloseName(name, [...candidates.keys()]));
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
          command ===
          "animate " +
            commandName(item.viewerName || item.name) +
            " " +
            commandName(item.animationId),
      ) ||
      displayAlias(entries, command.slice(8)) ||
      (allowFuzzy() && fuzzyAlias(entries, command.slice(8), true));
    return entry
      ? { matched: true, ok: true, type: entry.id, animation: entry, speed: "normal" }
      : { matched: true, ok: false, error: "viewer_animation_not_found" };
  }
  function parseAlias(text, fuzzy = false) {
    const normalized = commandName(text);
    const entries = catalog();
    const entry =
      normalized &&
      (entries.find((item) => item.command.slice(8) === normalized) ||
        displayAlias(entries, normalized) ||
        (fuzzy && allowFuzzy() && fuzzyAlias(entries, normalized)));
    return entry ? { matched: true, command: entry.command } : { matched: false };
  }
  function activeRuns() {
    const active = [];
    for (const run of runs) {
      const status = run.player.status();
      if (!status.active) runs.delete(run);
      else
        active.push({
          ...run,
          ids: status.starting ? run.ids : status.fixtures.map(({ id }) => id),
        });
    }
    return active;
  }
  function active() {
    const records = activeRuns();
    return records.length ? { ids: [...new Set(records.flatMap((run) => run.ids))] } : null;
  }
  function play(
    command,
    ids,
    { test, settings, playbackOrder, isCurrent, releaseEffects, finished },
  ) {
    const effect = command.animation;
    return serialize(async () => {
      try {
        const prepared = ledEffects.prepareAnimation({
          id: effect.animationId,
          fixtureIds: ids,
          previewSeconds: test ? 6 : undefined,
        });
        if (closed || !isCurrent()) return { matched: true, ok: false, error: "effect_superseded" };
        const previous = activeRuns();
        if (test && previous.some((run) => !run.test && run.ids.some((id) => ids.includes(id))))
          return { matched: true, ok: false, error: "viewer_animation_active" };
        await releaseEffects(ids);
        if (closed || !isCurrent()) return { matched: true, ok: false, error: "effect_superseded" };
        const limits = [
          settings.durationSeconds,
          (settings.repeatCount * prepared.animation.length * 100) / prepared.options.speed,
        ].filter((value) => value > 0);
        const player = createPlayback ? createPlayback() : playback;
        const run = { effectId: effect.id, ids, test, player };
        runs.add(run);
        const result = await player.start(
          {
            ...prepared,
            confirm: true,
            limitSeconds: limits.length ? Math.min(...limits) : undefined,
          },
          null,
          (ended) => {
            if (!player.status().active) runs.delete(run);
            if (!test) finished?.(ended);
          },
          test ? null : playbackOrder,
        );
        const targets = result.fixtures.map(({ id }) => id);
        await Promise.all(
          previous
            .filter((run) => run.player !== player)
            .map((run) => run.player.releaseFixtures(targets)),
        );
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
        activeRuns();
        return { matched: true, ok: false, error: error.code || "room_animation_failed" };
      }
    });
  }
  function reconcile(config) {
    return Promise.all(
      activeRuns().map((run) => {
        if (!config.enabled || (!run.test && !config.enabledEffects.includes(run.effectId)))
          return run.player.stop();
        return run.player.releaseFixtures(run.ids.filter((id) => !config.fixtureIds.includes(id)));
      }),
    );
  }
  async function stopRouted(ids, preview = false) {
    const current = activeRuns();
    if (preview)
      return [...new Set(current.flatMap((run) => run.ids.filter((id) => ids.includes(id))))];
    return [
      ...new Set((await Promise.all(current.map((run) => run.player.releaseFixtures(ids)))).flat()),
    ];
  }
  async function stopTest() {
    const tests = activeRuns().filter((run) => run.test);
    await Promise.all(tests.map((run) => run.player.stop()));
    return tests.flatMap((run) => run.ids);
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
    async shutdown() {
      closed = true;
      await Promise.all([...runs].map((run) => run.player.shutdown()));
      await queue;
    },
  };
};
