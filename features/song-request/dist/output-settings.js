const { integer } = require("./normalized-values");
module.exports = function outputSettings(
  payload,
  { floorPercent: volumeFloorPercent, ceilingPercent: volumeCeilingPercent },
  normalization,
) {
  const nextFloor = integer(payload.volumeFloorPercent, 0, 100, volumeFloorPercent);
  const nextCeiling = integer(payload.volumeCeilingPercent, 0, 100, volumeCeilingPercent);
  if (nextFloor > nextCeiling)
    return {
      ok: false,
      code: "volume_range_invalid",
      error: "volume_floor_above_ceiling",
    };
  if (payload.normalization) {
    const { enabled, target } = payload.normalization;
    if (typeof enabled !== "boolean" || !Number.isInteger(target) || target < -24 || target > -10)
      return { ok: false, code: "invalid_normalization" };
    normalization = { enabled, target };
  }
  return { ok: true, nextFloor, nextCeiling, normalization };
};
