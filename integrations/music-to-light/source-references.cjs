/** Private listening references keyed by a verified remembered app and route. */
const fs = require("node:fs");
const path = require("node:path");
const { validate } = require("./volume-follow.cjs");
const stableKey = (volume) =>
  volume?.appGain != null && typeof volume.key === "string" && /^[a-f0-9]{64}$/.test(volume.key)
    ? volume.key
    : null;

module.exports = function createSourceReferences(filename) {
  let entries = new Map();
  if (filename) {
    try {
      const info = fs.lstatSync(filename);
      if (info.isFile() && info.size <= 262144) {
        const data = JSON.parse(fs.readFileSync(filename, "utf8"));
        if (data.version === 1 && Array.isArray(data.references)) {
          for (const reference of data.references.slice(0, 128)) {
            const key = stableKey(reference?.calibrationVolume);
            if (
              key &&
              Number.isFinite(reference.calibratedAt) &&
              Number.isFinite(reference.headroomDb) &&
              reference.headroomDb >= 0 &&
              reference.headroomDb <= 12 &&
              Number.isFinite(reference.floorDb) &&
              reference.floorDb >= -100 &&
              Number.isFinite(reference.ceilingDb) &&
              reference.ceilingDb <= 0 &&
              reference.floorDb < reference.ceilingDb
            ) {
              const { floorDb, ceilingDb, headroomDb, calibratedAt } = reference;
              try {
                entries.set(key, {
                  floorDb,
                  ceilingDb,
                  headroomDb,
                  calibratedAt,
                  calibrationVolume: validate(reference.calibrationVolume),
                });
              } catch {}
            }
          }
        }
      }
    } catch {}
  }
  return {
    get: (volume) => entries.get(stableKey(volume)),
    set(volume, reference) {
      const key = stableKey(volume);
      if (!key) return;
      const next = new Map(entries);
      next.delete(key);
      if (reference) next.set(key, reference);
      if (next.size > 128) next.delete(next.keys().next().value);
      if (filename) {
        try {
          fs.mkdirSync(path.dirname(filename), { recursive: true });
          fs.writeFileSync(
            filename + ".tmp",
            JSON.stringify({ version: 1, references: [...next.values()] }) + "\n",
            { mode: 0o600 },
          );
          fs.renameSync(filename + ".tmp", filename);
        } catch {
          throw Object.assign(Error("music_reference_save_failed"), {
            code: "music_reference_save_failed",
          });
        }
      }
      entries = next;
    },
  };
};
module.exports.stableKey = stableKey;
