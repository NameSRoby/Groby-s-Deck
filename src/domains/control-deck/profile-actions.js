/** Profiles are discovered from the current installation; no fixture bindings ship here. */
const lightingProfileTargets = require("../fixtures/lighting-profile-targets");
module.exports = function profileActions(profiles, fixtureIds = []) {
  return profiles.map((profile) => {
    const targets = lightingProfileTargets(profile, fixtureIds);
    return {
      id: "lighting.profile:" + profile.id,
      label: profile.name,
      defaultTitle: profile.name,
      symbol: "💡",
      group: "Light profiles",
      available: targets.length > 0,
      description: profile.public
        ? `Apply the public ${profile.name} preset to configured stream lights.`
        : `Apply ${profile.name}. Uses this profile's saved fixtures and settings.`,
      parameters: { type: "object", additionalProperties: false, properties: {} },
      defaults: {},
      profileLighting: targets.map(([, target]) => {
        const mix = Math.max(0, Math.min(1, (target.temperatureKelvin - 2000) / 4500));
        const warm = [255, 205, 140],
          cool = [215, 232, 255];
        const white =
          "#" +
          warm
            .map((v, i) =>
              Math.round(v + (cool[i] - v) * mix)
                .toString(16)
                .padStart(2, "0"),
            )
            .join("");
        return {
          color: target.mode === "temperature" ? white : target.color,
          level: target.on === false ? 0 : target.brightness / 100,
        };
      }),
    };
  });
};
