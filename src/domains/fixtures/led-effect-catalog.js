const effects = require("../twitch/animated-effect-catalog");
const model = require("../../../public/core/room-animation-model");
const { directions } = require("../../../public/core/light-effect-patterns");
const motions = Object.keys(directions);
const animations = ["two-color", "sky", "holiday", "celebration", "winter", "fireworks"].map(
  (id) => ({
    id: "preset:" + id,
    preset: id,
    name: model.preset(id).name,
  }),
);
const catalog = effects.map(
  ({ id, name, description, strip, colors, directional, defaultSpeed }) => ({
    id,
    name,
    description,
    strip,
    singleColor: id === "breathe",
    directions: directional ? motions : [],
    factory: {
      palette: colors,
      speed: defaultSpeed,
      brightness: 100,
      seconds: 0,
      direction: "left-right",
      fixtureId: "",
    },
  }),
);

module.exports = { catalog, animations };
