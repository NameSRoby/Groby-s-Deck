/** Shared capabilities for the simulator and its operator controls. */
const profiles = require("./effect-profiles.cjs");
const countLimit = Math.max(...profiles.map((p) => p.lights)) * 2;
const counts = Array.from({ length: countLimit }, (_, index) => index + 1);
const defaultCount = Math.max(...profiles.map((p) => p.lights));
const passages = {
  journey: "Quiet → build → drop → silence",
  quiet: "Quiet hits",
  build: "Slow build",
  dense: "Dense percussion",
  silence: "Silence",
};
module.exports = { counts, defaultCount, passages, stepMs: 20, durationMs: 6000 };
