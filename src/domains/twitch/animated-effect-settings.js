const fs = require("node:fs");
const effectIds = new Set(require("./animated-effect-catalog").map((effect) => effect.id));
const animationId =
  /^animation:(?:preset:[a-z0-9-]{1,32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/;
const DEFAULT = Object.freeze({
  version: 1,
  revision: 0,
  enabled: false,
  returnEffect: false,
  fixtureIds: [],
  prefixes: {},
});

function validConfig(value) {
  return Boolean(
    value &&
    value.version === 1 &&
    Number.isSafeInteger(value.revision) &&
    value.revision >= 0 &&
    typeof value.enabled === "boolean" &&
    (value.enabledEffects === undefined ||
      (Array.isArray(value.enabledEffects) &&
        value.enabledEffects.length <= effectIds.size + 64 &&
        new Set(value.enabledEffects).size === value.enabledEffects.length &&
        value.enabledEffects.every(
          (id) => typeof id === "string" && (effectIds.has(id) || animationId.test(id)),
        ))) &&
    (value.returnEffect === undefined || typeof value.returnEffect === "boolean") &&
    Array.isArray(value.fixtureIds) &&
    value.fixtureIds.length <= 64 &&
    new Set(value.fixtureIds).size === value.fixtureIds.length &&
    value.fixtureIds.every(
      (id) =>
        typeof id === "string" && id.trim() && id.length <= 256 && !/[\x00-\x1f\x7f]/.test(id),
    ) &&
    (value.prefixes === undefined ||
      (value.prefixes &&
        typeof value.prefixes === "object" &&
        !Array.isArray(value.prefixes) &&
        Object.entries(value.prefixes).length <= 64 &&
        Object.entries(value.prefixes).every(
          ([id, prefix]) =>
            value.fixtureIds.includes(id) &&
            prefix !== "all" &&
            /^[a-z][a-z0-9_-]{0,31}$/.test(prefix),
        ))) &&
    Object.keys(value).every((key) =>
      [
        "version",
        "revision",
        "enabled",
        "enabledEffects",
        "returnEffect",
        "fixtureIds",
        "prefixes",
      ].includes(key),
    ),
  );
}

function loadConfig(storePath) {
  let invalid = false;
  for (const file of [storePath, `${storePath}.bak`]) {
    if (!fs.existsSync(file)) continue;
    try {
      if (fs.statSync(file).size > 65536) throw new Error();
      const value = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!validConfig(value)) throw new Error();
      return { config: value, invalid: false };
    } catch {
      invalid = true;
    }
  }

  return { config: structuredClone(DEFAULT), invalid };
}

module.exports = { loadConfig, validConfig };
