/** A one-time listening-level reference, never a rolling song normalizer.
 * Measure at a comfortable volume; this code cannot change any audio volume.
 * A fixed 24 dB span preserves quiet/loud structure after the capture ends.
 */
const calibratedEnergy = require("./calibrated-energy.cjs");
const validReadings = (samples) =>
  samples.filter((n) => Number.isFinite(n) && n >= -100 && n <= 18);
const sorted = (samples) => [...samples].sort((a, b) => a - b);
const percentile = (samples, rank) => samples[Math.floor((samples.length - 1) * rank)];
function deriveCalibration(samples, headroomDb = 0) {
  if (!Number.isFinite(headroomDb) || headroomDb < 0 || headroomDb > 12)
    throw Object.assign(Error("invalid_music_calibration"), { code: "invalid_music_calibration" });
  const valid = sorted(validReadings(samples));
  if (valid.length < 200)
    throw Object.assign(Error("music_calibration_insufficient_audio"), {
      code: "music_calibration_insufficient_audio",
    });
  const high = percentile(valid, 0.95);
  if (high < -60)
    throw Object.assign(Error("music_calibration_too_quiet"), {
      code: "music_calibration_too_quiet",
    });
  // Explicit headroom reserves response for a louder phrase than the sample.
  // It shifts both ends together; the dynamic span stays fixed after sampling.
  const ceilingDb = Math.max(-60, Math.min(0, Math.round(high + headroomDb)));
  return { ceilingDb, floorDb: Math.min(-20, ceilingDb - 24) };
}

function assess(samples, headroomDb = 0, interpretation = "literal") {
  const reference = deriveCalibration(samples, headroomDb);
  const readings = validReadings(samples);
  const ordered = sorted(readings);
  const split = Math.floor(readings.length / 2);
  const halves = [readings.slice(0, split), readings.slice(split)];
  const halfDifferenceDb = Math.abs(
    percentile(sorted(halves[0]), 0.95) - percentile(sorted(halves[1]), 0.95),
  );
  const percentileSpreadDb = percentile(ordered, 0.97) - percentile(ordered, 0.93);
  const { floorDb, ceilingDb } = reference;
  const atFloor = readings.filter((db) => db <= floorDb).length / readings.length;
  const atCeiling = readings.filter((db) => db >= ceilingDb).length / readings.length;
  const response = [];
  for (let bin = 0; bin < 24; bin++) {
    const values = readings.slice(
      Math.floor((bin * readings.length) / 24),
      Math.floor(((bin + 1) * readings.length) / 24),
    );
    const total = values.reduce(
      (sum, db) =>
        sum +
        (interpretation === "literal"
          ? calibratedEnergy(10 ** (db / 20), floorDb, ceilingDb)
          : Math.max(0, Math.min(1, (db - floorDb) / (ceilingDb - floorDb)))),
      0,
    );
    response.push(total / values.length);
  }
  return {
    ...reference,
    atFloor,
    atCeiling,
    halfDifferenceDb,
    percentileSpreadDb,
    response,
    unstable: halfDifferenceDb >= 12 || percentileSpreadDb >= 12,
  };
}
module.exports = deriveCalibration;
module.exports.assess = assess;
