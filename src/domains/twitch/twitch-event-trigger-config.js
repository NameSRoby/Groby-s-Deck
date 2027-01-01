const { closed, fault } = require("../control-deck/control-deck-config");
const {
  EVENTS,
} = require("../../capabilities/feature-platform/providers/twitch-automation-events");
const invalid = () => {
  throw fault("twitch_automation_trigger_invalid");
};
function normalize(trigger) {
  const { event } = trigger;
  const output = { type: "event", event };
  if (event === "channel.poll.end") {
    if (
      !closed(trigger, ["type", "event", "pollMode"]) ||
      ![undefined, "result", "lifecycle"].includes(trigger.pollMode)
    )
      invalid();
    if (trigger.pollMode === "lifecycle") output.pollMode = "lifecycle";
    return output;
  }
  if (EVENTS.some(([type]) => type === event)) {
    if (!closed(trigger, ["type", "event"])) invalid();
    return output;
  }
  if (
    !require("./local-automation-events").LOCAL_AUTOMATION_EVENTS.some(([type]) => type === event)
  )
    invalid();
  const validKey = (value) => typeof value === "string" && value.trim() && value.length <= 320;
  if (event === "local.milestone.crossed") {
    const { localSource, localKey, threshold, reset } = trigger;
    if (
      !closed(trigger, ["type", "event", "localSource", "localKey", "threshold", "reset"]) ||
      !["counter", "goal"].includes(localSource) ||
      !validKey(localKey) ||
      !Number.isSafeInteger(threshold) ||
      !["below", "explicit", "stream"].includes(reset)
    )
      invalid();
    return { ...output, localSource, localKey: localKey.trim(), threshold, reset };
  }
  if (event === "local.chat.first-observed") {
    const excludedAccounts = trigger.excludedAccounts ?? [];
    if (
      !closed(trigger, ["type", "event", "excludedAccounts"]) ||
      !Array.isArray(excludedAccounts) ||
      excludedAccounts.length > 100 ||
      !excludedAccounts.every((id) => typeof id === "string" && /^\d{1,80}$/.test(id))
    )
      invalid();
    return { ...output, excludedAccounts: [...new Set(excludedAccounts)] };
  }
  if (event.startsWith("local.obs.scene.") || event.startsWith("local.overlay.")) {
    if (
      !closed(trigger, ["type", "event", "localKey"]) ||
      (trigger.localKey !== undefined && trigger.localKey !== "" && !validKey(trigger.localKey))
    )
      invalid();
    return { ...output, localKey: trigger.localKey?.trim() || "" };
  }
  if (!closed(trigger, ["type", "event"])) invalid();
  return output;
}
function matches(row, type, event) {
  if (type === "local.chat.first-observed")
    return Array.isArray(event.automation_ids) && event.automation_ids.includes(row.id);
  if (type === "local.milestone.crossed") return event.automation_id === row.id;
  const key = row.trigger.localKey;
  if (!key) return true;
  if (type.startsWith("local.obs.scene.")) return event.scene === key;
  return type.startsWith("local.overlay.") && event.document_id + "/" + event.widget_id === key;
}
function outcomeKey(row, type, event) {
  if (
    type === "channel.poll.end" &&
    row.trigger.pollMode !== "lifecycle" &&
    typeof event.id === "string" &&
    event.id.length > 0 &&
    event.id.length <= 160
  )
    return JSON.stringify(["poll-result", event.id, row.id]);
  if (
    type === "local.chat.first-observed" &&
    /^\d{1,80}$/.test(event.broadcast_id) &&
    /^\d{1,80}$/.test(event.chatter_user_id)
  )
    return JSON.stringify(["first-chat", event.broadcast_id, event.chatter_user_id, row.id]);
  return null;
}
module.exports = { normalize, matches, outcomeKey };
