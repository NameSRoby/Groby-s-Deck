const effects = require("../twitch/animated-effect-catalog");
const model = require("../../../public/core/room-animation-model");

const rgb = ["#ff1838", "#12eb70", "#145cff"];
const coastal = ["#185bff", "#0ae7c0", "#8038ff"];
const palettes = {
  cycle: rgb,
  fade: ["#8338ff", "#00e3ff"],
  breathe: ["#155cff"],
  rainbow: ["#ff1438", "#ff8c1a", "#ffe32b", "#18ef64", "#03e1ff", "#3560ff", "#c832ff"],
  wave: rgb,
  sweep: ["#16e7ff", "#993cff"],
  ripple: ["#eef7ff", "#155cff"],
  chase: rgb,
  "strip-liquid": ["#011570", "#04a1ea", "#06e992"],
};
const spatialEffects = ["rainbow", "wave", "sweep", "chase"];
const motions = ["left-right", "right-left", "front-rear", "rear-front", "clockwise"];
const speeds = { slow: 4500, normal: 2400, fast: 900 };
const animations = ["two-color", "sky", "holiday", "celebration", "winter", "fireworks"].map(
  (id) => ({
    id: "preset:" + id,
    preset: id,
    name: model.preset(id).name,
  }),
);
const catalog = effects.map(({ id, name, description, strip }) => ({
  id,
  name,
  description:
    id === "cycle"
      ? "Distinct colors with a short, eased change"
      : id === "chase"
        ? "A traveling pulse with a soft leading edge and tail"
        : description,
  strip,
  singleColor: id === "breathe",
  directions: strip ? motions.slice(0, 2) : spatialEffects.includes(id) ? motions : [],
  factory: {
    palette: palettes[id] ?? coastal,
    speed: id === "fade" ? "slow" : "normal",
    brightness: 100,
    seconds: 0,
    direction: "left-right",
    fixtureId: "",
  },
}));

module.exports = { catalog, speeds, animations };
