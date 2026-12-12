/** Compatible programs can share one bridge stream. Fixture leases still arbitrate each light. */
const { keyFor } = require("./hue-entertainment.runtime");
module.exports = function createEntertainmentOwnership({
  hueEntertainment,
  dryRun,
  forceHttp,
  getMode,
  fixtureSupportsHueEntertainment,
}) {
  const entertainmentOwners = new Map();
  const bridges = new Map();
  async function release(record, claim) {
    record.claims.delete(claim);
    claim.users.delete(record);
    if (claim.users.size || bridges.get(claim.config.bridgeIp) !== claim) return;
    bridges.delete(claim.config.bridgeIp);
    await hueEntertainment.stopConfig?.(claim.config);
  }
  const releaseAll = (record) =>
    Promise.all([...record.claims].map((claim) => release(record, claim)));
  async function stopEntertainment(owner) {
    const record = entertainmentOwners.get(owner);
    entertainmentOwners.delete(owner);
    if (record) await releaseAll(record);
  }
  async function prepareGroup(rows, record) {
    const fixture = rows[0],
      key = keyFor(fixture),
      bridge = fixture.bridgeIp;
    const unavailable = (error, failures = rows) => ({
      error,
      fixtureIds: failures.map(({ id }) => id),
    });
    let claim = bridges.get(bridge);
    if (claim && claim.ready && !dryRun && hueEntertainment.hasSession?.(claim.config) === false) {
      bridges.delete(bridge);
      claim = null;
    }
    if (claim && claim.key !== key)
      return { failure: unavailable("hue_entertainment_bridge_busy") };
    if (!claim) {
      const config = { ...fixture, forceHttp: forceHttp(fixture) };
      claim = { key, config, users: new Set(), ready: false };
      bridges.set(bridge, claim);
    }
    record.claims.add(claim);
    claim.users.add(record);
    let result;
    try {
      result = dryRun ? { ok: true } : await hueEntertainment.ensureSession(claim.config);
    } catch {
      result = { ok: false, error: "hue_entertainment_start_failed" };
    }
    if (!claim.users.has(record)) {
      if (result.ok && bridges.get(bridge)?.key !== key)
        await hueEntertainment.stopConfig?.(claim.config);
      return { failure: unavailable("hue_entertainment_cancelled") };
    }
    if (!result.ok) {
      await release(record, claim);
      return { failure: unavailable(result.error) };
    }
    claim.ready = true;
    const unavailableRows = result.session
      ? rows.filter(
          (row) =>
            !result.session.channels.some(
              (ch) => ch.lights.length === 1 && ch.lights[0] === String(row.lightId),
            ),
        )
      : [];
    const activeIds = rows.filter((row) => !unavailableRows.includes(row)).map(({ id }) => id);
    if (!activeIds.length) await release(record, claim);
    return {
      activeIds,
      ...(unavailableRows.length && {
        failure: unavailable("hue_entertainment_channel_not_addressable", unavailableRows),
      }),
    };
  }
  async function prepareEntertainment(fixtures = [], owner = "standalone") {
    const previous = entertainmentOwners.get(owner);
    if (!previous && entertainmentOwners.size >= 64)
      return { ok: false, error: "hue_entertainment_owner_limit" };
    const record = { claims: new Set() };
    entertainmentOwners.set(owner, record);
    if (previous) await releaseAll(previous);
    const groups = new Map();
    for (const fixture of fixtures) {
      if (
        fixture.brand !== "hue" ||
        !fixture.clientKey ||
        !fixture.entertainmentAreaId ||
        getMode() === "rest"
      )
        continue;
      const key = keyFor(fixture);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(fixture);
    }
    const rows = [];
    for (const group of groups.values()) {
      if (entertainmentOwners.get(owner) !== record) break;
      rows.push(await prepareGroup(group, record));
    }
    if (entertainmentOwners.get(owner) !== record)
      return { ok: false, error: "hue_entertainment_cancelled" };
    if (!record.claims.size) entertainmentOwners.delete(owner);
    const activeIds = rows.flatMap(({ activeIds }) => activeIds || []);
    const failures = rows.flatMap(({ failure }) => (failure ? [failure] : []));
    return failures.length
      ? { ok: false, error: failures[0].error, activeIds, failures }
      : { ok: true, activeIds };
  }

  function evaluateEntertainmentReadiness(fixtures = []) {
    const rows = Array.isArray(fixtures) ? fixtures : [];
    const hueRows = rows.filter(
      (row) =>
        String(row?.brand || "")
          .trim()
          .toLowerCase() === "hue",
    );
    const entertainmentCapableRows = hueRows.filter((row) => fixtureSupportsHueEntertainment(row));
    const readyRows = hueRows.filter((row) => {
      if (!fixtureSupportsHueEntertainment(row)) return false;
      const bridgeIp = String(row?.bridgeIp || "").trim();
      const username = String(row?.username || "").trim();
      const clientKey = String(row?.clientKey || "").trim();
      const entertainmentAreaId = String(row?.entertainmentAreaId || "").trim();
      return Boolean(bridgeIp && username && clientKey && entertainmentAreaId);
    });
    return {
      fixtureTotalCount: entertainmentCapableRows.length,
      fixtureReadyCount: readyRows.length,
    };
  }

  return { prepareEntertainment, stopEntertainment, evaluateEntertainmentReadiness };
};
