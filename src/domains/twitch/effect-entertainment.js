/** Gate one dynamic effect's frames on its server-owned Entertainment lifetime. */
const fallback = require("../fixtures/hue-stream-fallback");
module.exports = function createEffectEntertainment({ adapter, active }) {
  const owners = new Map();
  async function release(sessionId) {
    if ([...active.values()].some((entry) => entry.sessionId === sessionId)) return;
    const owner = owners.get(sessionId);
    if (!owner) return;
    owners.delete(sessionId);
    await adapter?.stopEntertainment?.(owner);
  }
  return {
    release,
    decorateState(state, entry) {
      if (entry?.entertainmentActive) state.__entertainment = true;
      else if (entry?.restFallback) state.__forceRest = true;
    },
    restore(entry, options, restoreEntry) {
      if (!owners.has(entry.sessionId)) return restoreEntry(entry, options);
      return release(entry.sessionId).then(() => {
        if (!owners.has(entry.sessionId)) entry.entertainmentActive = false;
        return restoreEntry(entry, options);
      });
    },
    guardDelivery(delivery, entry, stop) {
      if (!entry?.entertainmentActive) return delivery;
      return Promise.resolve(delivery).catch((error) => {
        stop();
        throw error;
      });
    },
    async prepare(entries, sessionId) {
      const hue = entries.filter((entry) => entry.fixture.brand === "hue");
      if (!adapter?.prepareEntertainment || !hue.length) return null;
      await Promise.all([...owners.keys()].map(release));
      const owner = `core.effects.${sessionId}`;
      owners.set(sessionId, owner);
      let result;
      try {
        result = await adapter.prepareEntertainment(
          hue.map((entry) => entry.fixture),
          owner,
        );
      } catch {
        result = { ok: false, error: "hue_entertainment_preheat_failed" };
      }
      const activeIds = new Set(result?.activeIds || []);
      if (!result?.ok) {
        // Keep working streams. A busy area on one bridge must not suppress
        // WiZ or the other bridge. Never downgrade an explicit stream request.
        const failures = result?.failures?.length
          ? result.failures
          : [{ error: result?.error, fixtureIds: hue.map((e) => e.fixture.id) }];
        if (
          adapter.getTelemetry?.()?.transportDesired !== "auto" ||
          failures.some(
            (row) =>
              !Array.isArray(row.fixtureIds) ||
              !row.fixtureIds.length ||
              ["hue_entertainment_cancelled", "hue_entertainment_closed"].includes(row.error),
          )
        )
          return result || { ok: false, error: "hue_entertainment_preheat_failed" };
        // A bridge identity or authorization failure must never send a fallback
        // frame to that bridge. Other devices can still acknowledge the effect.
        for (const entry of hue) {
          const issues = failures.filter((row) => row.fixtureIds.includes(entry.fixture.id));
          if (!issues.length) continue;
          if (issues.every((row) => Object.hasOwn(fallback, row.error))) entry.restFallback = true;
          else entry.unavailable = true;
        }
      }
      for (const entry of hue)
        entry.entertainmentActive =
          !entry.unavailable && !entry.restFallback && activeIds.has(entry.fixture.id);
      if (entries.every((entry) => entry.unavailable)) return result;
      return { ok: true };
    },
  };
};
