/** Event fields are condition sources. Availability is independent of the value. */
const { fields } = require("./twitch-event-fields");
const state = {
  number: (value) => ({ value, tone: "ready" }),
  boolean: (value) => ({ active: value, tone: "ready" }),
  string: (value) => ({ status: value, tone: "ready" }),
};
const sample = { number: 0, boolean: false, string: "sample" };
module.exports = {
  catalog: () =>
    Object.entries(fields).map(([field, { label, type, eventTriggers, template }]) => ({
      id: "twitch.event." + field,
      label,
      description:
        field === "reward.answer"
          ? "Match a creator-approved answer in an If block. The comparison ignores case and outer spaces."
          : field === "poll.result"
            ? "Compare with winner, tie, no-votes, terminated, moderated, invalid or unavailable."
            : field === "prediction.result"
              ? "Compare with winner, canceled or unavailable."
              : "Read this trigger’s " + label.toLowerCase() + " in an If block.",
      group: "Twitch event values",
      kind: "condition",
      conditionFields: [{ number: "value", boolean: "active", string: "status" }[type]],
      conditionHint:
        field === "poll.result"
          ? "The poll must finish with a single winning choice to report a winner."
          : "Uses the value from the triggering event.",
      conditionStatuses:
        field === "poll.result"
          ? ["winner", "tie", "no-votes", "terminated", "moderated", "invalid", "unavailable"].map(
              (v) => [v, v],
            )
          : field === "prediction.result"
            ? ["winner", "canceled", "unavailable"].map((v) => [v, v])
            : undefined,
      available: true,
      eventTriggers,
      template,
      state: state[type](sample[type]),
      parameters: { type: "object", additionalProperties: false, properties: {} },
      defaults: {},
    })),
  read(rule, context) {
    const field = rule.actionId.slice("twitch.event.".length);
    const meta = Object.hasOwn(fields, field) && fields[field];
    const raw = context?.[field];
    if (!meta || raw === undefined || raw === null || (raw === "" && field !== "reward.answer"))
      return { available: false };
    const value = meta.type === "number" ? Number(raw) : raw;
    return typeof value === meta.type && (meta.type !== "number" || Number.isFinite(value))
      ? { available: true, state: state[meta.type](value) }
      : { available: false };
  },
};
