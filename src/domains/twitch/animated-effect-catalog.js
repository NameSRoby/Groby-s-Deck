module.exports = Object.freeze(
  require("../../../public/core/light-effect-patterns").catalog.map((effect) =>
    Object.freeze(effect),
  ),
);
