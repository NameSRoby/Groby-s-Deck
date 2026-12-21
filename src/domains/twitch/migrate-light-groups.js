/** Convert the retired fixture group file once, through the current routing owner. */
const fs = require("node:fs");
const { isDeepStrictEqual } = require("node:util");

function convert(group, limits) {
  if (
    typeof group?.name !== "string" ||
    !Array.isArray(group.fixtureIds) ||
    !group.fixtureIds.length ||
    group.fixtureIds.length > limits.membersPerRule
  )
    throw Error("invalid_group");
  const name = group.name.trim();
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 25);
  return {
    id: group.id,
    name,
    prefix: "group_" + (slug || "lights"),
    enabled: true,
    fixtureIds: [...new Set(group.fixtureIds)],
  };
}

module.exports = function migrateLightGroups(file, routing, log = console) {
  const snapshot = routing.snapshot();
  if (!snapshot.ok) return;
  const archive = file + ".migrated";
  const mode = snapshot.mode === "legacy" ? "assignments" : snapshot.mode;
  try {
    if (fs.existsSync(file) && !fs.existsSync(archive)) {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.size > snapshot.limits.bytes) throw Error("invalid_group_file");
      const { groups } = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!Array.isArray(groups) || groups.length > snapshot.limits.rules)
        throw Error("invalid_group_list");
      const rules = groups.map((group) => convert(group, snapshot.limits));
      // Prior successful conversion with a failed archive rename can be
      // completed without replacing any subsequent operator edits.
      if (snapshot.rules.length && !isDeepStrictEqual(rules, snapshot.rules)) {
        log.warn?.("[LIGHTS] Kept legacy groups because current assignments differ.");
      } else {
        const saved = routing.save({ ...snapshot, mode, rules });
        if (!saved.ok) {
          log.warn?.("[LIGHTS] Legacy groups remain pending.", saved.error);
          return;
        }
        fs.renameSync(file, archive);
        return;
      }
    }
  } catch {
    log.warn?.("[LIGHTS] Could not finish lighting group migration. Original file retained.");
  }
  if (snapshot.mode === "legacy" && routing.snapshot().mode === "legacy") {
    const saved = routing.save({ ...snapshot, mode });
    if (!saved.ok) log.warn?.("[LIGHTS] Could not upgrade legacy routing.", saved.error);
  }
};
