const { setTimeout: delay } = require("node:timers/promises");
const { createHueStateFromRgb, createWizStateFromRgb } = require("../colors/color-space");

const fail = (error) => ({ ok: false, error });
module.exports = ({ adapters, ownership, getFixtures }) => {
  const active = new Set();
  return async function identify(fixture, { discovered = false, room = false } = {}) {
    const adapter = adapters[fixture?.brand];
    if (!adapter?.readState) return fail("fixture_identify_unavailable");
    const hue = fixture.brand === "hue";
    const address = hue ? fixture.bridgeIp + ":" + fixture.lightId : fixture.ip;
    if (!address || (hue && !fixture.bridgeIp)) return fail("fixture_identify_unavailable");
    const key = fixture.brand + ":" + address;
    if (active.has(key)) return fail("fixture_identify_busy");
    active.add(key);
    try {
      const peer = getFixtures().find(
        (row) =>
          (!room || row.id === fixture.id) &&
          row.brand === fixture.brand &&
          (hue
            ? row.bridgeIp === fixture.bridgeIp && row.lightId === fixture.lightId
            : row.ip === fixture.ip),
      );
      const rgb = discovered ? { r: 0, g: 225, b: 255 } : { r: 215, g: 0, b: 255 };
      if (room && !peer?.enabled) return fail("fixture_identify_unavailable");
      const state = hue
        ? createHueStateFromRgb(rgb, { brightness: room ? 25 : 142, transitiontime: 0 })
        : createWizStateFromRgb(rgb, { dimming: room ? 10 : 56 });
      if (peer) {
        const lease = await ownership.acquire({
          fixtureId: peer.id,
          owner: "fixture-identify",
          kind: room ? "identify" : "effect",
          ttlMs: 2600,
        });
        let receipt, restored;
        try {
          receipt = await ownership.write(lease.token, state);
          if (receipt?.sent && !receipt.dryRun) await delay(1100);
        } finally {
          restored = await ownership.release(lease.token);
        }
        return restored?.failed
          ? fail("fixture_identify_restore_failed")
          : receipt?.sent
            ? { ok: true, dryRun: receipt.dryRun === true }
            : fail("fixture_identify_unavailable");
      }
      const baseline = await adapter.readState(fixture);
      if (!baseline?.ok || !baseline.state) return fail("fixture_identify_baseline_unavailable");
      let receipt, restored;
      try {
        receipt = await adapter.sendState([fixture], state);
        if (receipt?.sent && !receipt.dryRun) await delay(1100);
      } finally {
        if (!receipt?.dryRun)
          restored = await (adapter.restoreState || adapter.sendState)([fixture], baseline.state);
      }
      return restored?.failed
        ? fail("fixture_identify_restore_failed")
        : receipt?.sent
          ? { ok: true, dryRun: receipt.dryRun === true }
          : fail("fixture_identify_unavailable");
    } catch (error) {
      return fail(
        error?.code === "fixture_already_owned"
          ? "fixture_identify_busy"
          : error?.code === "fixture_baseline_unavailable"
            ? "fixture_identify_baseline_unavailable"
            : "fixture_identify_unavailable",
      );
    } finally {
      active.delete(key);
    }
  };
};
