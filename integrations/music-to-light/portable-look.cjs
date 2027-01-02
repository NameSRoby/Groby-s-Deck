/** Portable art deliberately excludes power limits, grants, fixtures and mixer references. */
const { settings } = require("./mapping-settings.cjs");
const keys = [
  "palette",
  "colorMode",
  "colorSeconds",
  "feel",
  "arrangement",
  "warmCoolColors",
  "recipeOptions",
  "parameterRanges",
];
const behaviorKeys = [
  "profileMotion",
  "profileDepth",
  "profileBeats",
  "profileSpread",
  "profileBlendMs",
  "profilePaletteEnabled",
  "randomProfileEnabled",
  "colorBand",
  "colorVibrance",
  "colorBlendMs",
  "colorEnabled",
  "openingStyle",
  "openingMs",
  "endingStyle",
  "endingMs",
];
const pick = (v, list) =>
  Object.fromEntries(list.filter((k) => Object.hasOwn(v, k)).map((k) => [k, v[k]]));
function art(v) {
  return { ...pick(v, keys), behaviors: pick(v.behaviors, behaviorKeys) };
}
function read(file, base) {
  if (
    !file ||
    file.version !== 1 ||
    file.type !== "groby-light-look" ||
    !file.look?.behaviors ||
    Object.keys(file.look).some((k) => k !== "behaviors" && !keys.includes(k)) ||
    Object.keys(file.look.behaviors).some((k) => !behaviorKeys.includes(k))
  )
    throw Error("invalid_music_look");
  return art(
    settings({ ...base, ...file.look, behaviors: { ...base.behaviors, ...file.look.behaviors } }),
  );
}
module.exports = { art, read };
