/** Migrate persisted action references without changing their parameters or placement. */
const renamed = new Map(Object.entries(require("./upgrade-identifiers.json").actionIds));
const canonicalId = (id) => renamed.get(id) || id;
const children = [
  "pages",
  "buttons",
  "steps",
  "alternateSteps",
  "holdSteps",
  "then",
  "else",
  "condition",
];
module.exports = function migrateActionReferences(value) {
  if (Array.isArray(value)) return value.map(migrateActionReferences);
  if (!value || typeof value !== "object") return value;
  const next = { ...value };
  if (renamed.has(next.actionId)) next.actionId = renamed.get(next.actionId);
  for (const key of children)
    if (Object.hasOwn(next, key)) next[key] = migrateActionReferences(next[key]);
  return next;
};
module.exports.canonicalId = canonicalId;
