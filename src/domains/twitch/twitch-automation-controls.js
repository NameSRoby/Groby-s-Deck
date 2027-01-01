/** Saved automations are ordinary deck/flow action choices. */
const { clearId, isMode } = require("./automation-modes");
const groups = require("./automation-groups");
module.exports = ({ getRows, account, control, runQuietly, modes }) => ({
  handles: (id) => id.startsWith("twitch.automation."),
  catalog() {
    let owner;
    try {
      owner = account();
    } catch {
      modes?.snapshot("");
      return [];
    }
    const active = modes?.snapshot(owner);
    const rows = getRows(owner);
    const entries = rows.flatMap((row) =>
      row.trigger.type === "group"
        ? [
            isMode(row)
              ? {
                  ...groups.catalog(row),
                  label: "Activate · " + row.name,
                  group: "Stream modes",
                  symbol: "◈",
                  state: {
                    active: active?.id === row.id && active.phase === "active",
                    tone: active?.id === row.id ? "ready" : "paused",
                    text:
                      active?.id === row.id
                        ? { active: "Active", applying: "Applying", restoring: "Restoring" }[
                            active.phase
                          ]
                        : "Inactive",
                  },
                  description:
                    "Apply this saved mode and keep its changes until another mode takes over or the mode is cleared.",
                }
              : groups.catalog(row),
          ]
        : [
            ...(row.handler === "flow" && row.steps.length
              ? [
                  {
                    id: "twitch.automation.run-quietly:" + row.id,
                    label: "Run quietly · " + (row.trigger.command || row.name),
                    group: "Saved Twitch workflows",
                    symbol: "▶",
                    available: true,
                    parameters: {
                      type: "object",
                      additionalProperties: false,
                      properties: {
                        arguments: {
                          type: "string",
                          title: "Command arguments (optional)",
                          maxLength: 400,
                        },
                      },
                    },
                    defaults: { arguments: "" },
                    description:
                      "Run this flow once and wait for it to finish. Chat replies and announcements stay silent; recipe changes still run.",
                  },
                ]
              : []),
            ...[
              "start",
              "pause",
              "toggle",
              ...(row.trigger.type === "timer" ? ["restart"] : []),
            ].map((operation) => ({
              id: `twitch.automation.${operation}:${row.id}`,
              label:
                (operation === "start"
                  ? "Start / resume"
                  : operation === "pause"
                    ? "Pause"
                    : operation === "toggle"
                      ? "Start / pause"
                      : "Restart timer") +
                " · " +
                row.name,
              group: "Twitch automations",
              ...(row.trigger.type === "timer" ? { timerPreset: true } : {}),
              symbol: "⏱",
              available: operation !== "restart" || row.trigger.type === "timer",
              parameters: { type: "object", additionalProperties: false, properties: {} },
              defaults: {},
              state: {
                active: row.enabled,
                tone: row.enabled ? "ready" : "paused",
                text: row.enabled ? "Enabled" : "Paused",
              },
              description:
                operation === "pause"
                  ? "Pause future triggers. A running flow finishes its current work; Stop & restore cancels it."
                  : "Control this saved automation from a deck button or another flow.",
            })),
          ],
    );
    if (modes && rows.some(isMode))
      entries.push({
        id: clearId,
        label: "Clear stream mode",
        group: "Stream modes",
        symbol: "◈",
        available: true,
        parameters: { type: "object", additionalProperties: false, properties: {} },
        defaults: {},
        description:
          "Clear the current mode and restore values that still match the mode’s changes.",
      });
    return entries;
  },
  execute(id, params, signal, context) {
    if (id === clearId && modes) return modes.request(null, params, signal, context);
    if (id.startsWith(groups.prefix)) {
      const target = id.slice(groups.prefix.length);
      if (modes && getRows(account()).some((row) => row.id === target && isMode(row)))
        return modes.request(target, params, signal, context);
      return runQuietly(target, params, signal, true);
    }
    const match =
      /^twitch\.automation\.(start|pause|toggle|restart|run-quietly):([a-f0-9]{24})$/.exec(id);
    if (!match) return { ok: false, error: "twitch_automation_action_invalid" };
    if (match[1] === "run-quietly") return runQuietly(match[2], params, signal);
    return control({ operation: match[1], id: match[2] });
  },
});

/** Evaluate saved chat templates for their variable side effects without sending the output. */
module.exports.quietSteps = function quietSteps(steps) {
  return steps.map((step) => {
    if (step.type === "if")
      return { ...step, then: quietSteps(step.then), else: quietSteps(step.else) };
    if (step.type === "wait-until") return { ...step, otherwise: quietSteps(step.otherwise) };
    if (step.type && step.steps) return { ...step, steps: quietSteps(step.steps) };
    if (["twitch.action.chat", "twitch.action.announcement"].includes(step.actionId))
      return {
        ...step,
        actionId: "twitch.action.recipe",
        params: { message: step.params.message },
      };
    if (["twitch.action.bot-shoutout", "twitch.action.shoutout"].includes(step.actionId))
      return { ...step, actionId: "twitch.action.recipe", params: { message: " " } };
    return step;
  });
};

/** Validate a saved control and rearm calendar timers from the operator's current time. */
module.exports.prepare = (row, operation, closed, timestamp) => {
  const { fault } = require("../control-deck/control-deck-config");
  if (closed || !row || !["start", "pause", "toggle", "restart"].includes(operation))
    throw fault("twitch_automation_missing");
  if (operation === "restart" && row.trigger.type !== "timer")
    throw fault("twitch_automation_trigger_invalid");
  if (operation === "restart" && row.trigger.weekdays)
    return { ...row.trigger, nextAt: require("./weekly-schedule")(row.trigger, timestamp) };
  if (operation !== "restart" || !row.trigger.calendarMonths) return row.trigger;
  const nextAt = require("./calendar-schedule").advance(timestamp, row.trigger.calendarMonths);
  return { ...row.trigger, nextAt, calendarDay: new Date(nextAt).getUTCDate() };
};
