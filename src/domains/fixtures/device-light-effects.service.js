const { randomUUID } = require("node:crypto");

module.exports = ({ listFixtures, adapters, brightnessLimit }) => {
  const listings = new Map();
  const fault = (code) => Object.assign(new Error(code), { code });
  const eligible = (id) => {
    const fixture = listFixtures().find((row) => row.id === id);
    const adapter = adapters[fixture?.brand];
    if (!adapter?.listNativeEffects) throw fault("led_native_choose_fixture");
    return adapter;
  };
  return {
    async list({ fixtureId } = {}) {
      const adapter = eligible(fixtureId);
      const result = await adapter.listNativeEffects(fixtureId);
      if (result.error) return { error: result.error, effects: [] };
      const catalogId = randomUUID();
      const choices = result.effects || [];
      if (listings.size >= 32) listings.delete(listings.keys().next().value);
      listings.set(catalogId, {
        fixtureId,
        identity: result.identity,
        choices,
        expires: Date.now() + 300000,
      });
      return {
        catalogId,
        effects: choices.map(({ name, speed, brightness }, id) => ({
          id,
          name,
          speed,
          brightness,
        })),
      };
    },
    async play({ fixtureId, catalogId, id, speed, brightness } = {}) {
      const adapter = eligible(fixtureId);
      const listing = listings.get(catalogId);
      const choice = listing?.choices[id];
      if (
        !Number.isInteger(id) ||
        !choice ||
        listing.fixtureId !== fixtureId ||
        Date.now() >= listing.expires
      )
        throw fault("led_native_refresh");
      if (
        ![speed, brightness].every(
          (level) => Number.isInteger(level) && level >= 20 && level <= 100,
        )
      )
        throw fault("invalid_led_effect_options");
      const limit = brightnessLimit();
      if (!choice.brightness && limit < 100) throw fault("led_native_brightness_unavailable");
      let receipt;
      try {
        receipt = await adapter.startNativeEffect(fixtureId, listing.identity, choice.value, {
          speed,
          brightness: Math.min(brightness, limit),
        });
      } catch (error) {
        if (error.code === "fixture_target_changed") throw fault("led_native_refresh");
        throw fault("led_native_start_failed");
      }
      if (receipt?.sent !== 1) throw fault("led_native_start_failed");
      return { dryRun: receipt.dryRun === true };
    },
  };
};
