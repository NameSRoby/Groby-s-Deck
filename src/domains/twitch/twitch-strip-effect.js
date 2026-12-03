const { stripState } = require("../../../integrations/music-to-light/wiz-strip.cjs");

const speed = { slow: 55, normal: 100, fast: 180 };
const toHex = ({ r, g, b }) =>
  "#" + [r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("");

module.exports = function twitchStripEffect(entry, at, position) {
  const { command, settings } = entry;
  const maximumBrightness = Math.floor(settings.brightnessLimit);
  return stripState({
    frame: { rgb: command.colors[0], brightness: maximumBrightness },
    config: { palette: command.colors.map(toHex), minimumBrightness: 10, maximumBrightness },
    options: {
      ...entry.stripGeometry,
      [command.strip]: true,
      liquidPalette: command.customPalette,
      position,
      speed: speed[command.speed],
      reverse: settings.spatialDirection === "right-left",
    },
    capabilities: entry.stripCapabilities,
    elapsed: Math.max(0, at - entry.startedAt),
    at,
    ambient: true,
  });
};
module.exports.speed = speed;
