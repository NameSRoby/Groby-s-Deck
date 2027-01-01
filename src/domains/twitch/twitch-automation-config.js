/** Only operators author action parameters; viewer messages never become commands. */
const { steps, closed, fault } = require("../control-deck/control-deck-config");
const {
  COMMAND_ALIASES,
} = require("../../capabilities/feature-platform/providers/twitch-chat-command-router");
const HANDLERS = ["flow", "lights", "teach", "song_request", "add_to_playlist"];
function normalize(input, accountId, { canonicalize = true } = {}) {
  if (
    !closed(input, [
      "id",
      "name",
      "enabled",
      "trigger",
      "handler",
      "steps",
      "cooldownSeconds",
      "userCooldownSeconds",
      "role",
      "busyMode",
      "builtinPaused",
      "builtinChat",
      "builtinLinked",
    ]) ||
    JSON.stringify(input).length > 120000
  )
    throw fault("twitch_automation_invalid");
  if (
    !/^[a-f0-9]{24}$/.test(input.id) ||
    typeof input.name !== "string" ||
    !input.name.trim() ||
    input.name.length > 80 ||
    typeof input.enabled !== "boolean" ||
    !HANDLERS.includes(input.handler)
  )
    throw fault("twitch_automation_invalid");
  const trigger = input.trigger;
  if (
    !closed(trigger, [
      "type",
      "rewardId",
      "command",
      "aliases",
      "keywords",
      "event",
      "pollMode",
      "localKey",
      "localSource",
      "threshold",
      "reset",
      "excludedAccounts",
      "inputs",
      "streamMode",
      "intervalMs",
      "weekdays",
      "localTime",
      "calendarMonths",
      "nextAt",
      "calendarDay",
      "repeatLimit",
      "onlyLive",
      "minMessages",
    ]) ||
    !["reward", "command", "timer", "event", "group"].includes(trigger.type)
  )
    throw fault("twitch_automation_trigger_invalid");
  let clean;
  if (trigger.type === "reward") {
    if (
      !closed(trigger, ["type", "rewardId"]) ||
      trigger.command !== undefined ||
      typeof trigger.rewardId !== "string" ||
      trigger.rewardId.length > 160
    )
      throw fault("twitch_automation_trigger_invalid");
    clean = { type: "reward", rewardId: trigger.rewardId };
  } else if (trigger.type === "command") {
    if (
      !closed(trigger, ["type", "command", "aliases", "keywords", "onlyLive"]) ||
      trigger.rewardId !== undefined ||
      typeof trigger.command !== "string" ||
      !/^![a-z0-9][a-z0-9_]{0,39}$/.test(trigger.command) ||
      COMMAND_ALIASES.has(trigger.command.slice(1)) ||
      ["!clip", "!command"].includes(trigger.command) ||
      input.handler !== "flow"
    )
      throw fault("twitch_automation_command_reserved");
    clean = require("./command-triggers").normalize(trigger);
  } else if (trigger.type === "event") {
    if (input.handler !== "flow") throw fault("twitch_automation_trigger_invalid");
    clean = require("./twitch-event-trigger-config").normalize(trigger);
  } else if (trigger.type === "group") {
    const inputs = trigger.inputs ?? [];
    if (
      !closed(trigger, ["type", "inputs", "streamMode"]) ||
      input.handler !== "flow" ||
      (trigger.streamMode !== undefined && typeof trigger.streamMode !== "boolean") ||
      !Array.isArray(inputs) ||
      inputs.length > 5 ||
      new Set(inputs).size !== inputs.length ||
      !inputs.every((name) => typeof name === "string" && /^[a-z][a-z0-9_]{0,20}$/.test(name)) ||
      (trigger.streamMode && inputs.length)
    )
      throw fault("twitch_automation_trigger_invalid");
    clean = {
      type: "group",
      inputs: [...inputs],
      ...(trigger.streamMode ? { streamMode: true } : {}),
    };
  } else {
    clean = require("./twitch-timer-config")(trigger, input.handler);
  }
  if (
    input.busyMode !== undefined &&
    (trigger.type !== "event" || !["queue", "latest", "skip"].includes(input.busyMode))
  )
    throw fault("twitch_automation_invalid");
  const cooldownSeconds = input.cooldownSeconds ?? 30,
    role = input.role ?? "moderator";
  if (
    !Number.isInteger(cooldownSeconds) ||
    cooldownSeconds < 0 ||
    cooldownSeconds > 86400 ||
    !Number.isInteger(input.userCooldownSeconds ?? 15) ||
    (input.userCooldownSeconds ?? 15) < 0 ||
    (input.userCooldownSeconds ?? 15) > 86400 ||
    !["viewer", "subscriber", "vip", "moderator", "broadcaster"].includes(role)
  )
    throw fault("twitch_automation_permissions_invalid");
  const flow = steps(
    canonicalize
      ? require("./command-source-fields").messages(
          require("../../shared/fs/migrate-action-references")(input.steps || []),
        )
      : input.steps || [],
  );
  if (input.handler === "flow" && input.enabled && !flow.length)
    throw fault("twitch_automation_flow_empty");
  if (clean.streamMode) require("./automation-modes").modeSteps(flow, true);
  return {
    id: input.id,
    accountId,
    name: input.name.trim(),
    enabled: input.enabled,
    trigger: clean,
    ...(input.busyMode ? { busyMode: input.busyMode } : {}),
    handler: input.handler,
    steps: flow,
    cooldownSeconds,
    userCooldownSeconds: input.userCooldownSeconds ?? 15,
    role,
    ...(!canonicalize && input.handler !== "flow" && clean.rewardId && input.builtinLinked === true
      ? { builtinLinked: true }
      : {}),
    ...(!canonicalize && input.handler !== "flow" && input.builtinChat === true
      ? { builtinChat: true }
      : {}),
    ...(!canonicalize && input.handler !== "flow" && input.builtinPaused === true
      ? { builtinPaused: true }
      : {}),
  };
}
module.exports = { normalize, HANDLERS };
