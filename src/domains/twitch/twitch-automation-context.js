/** Only allowlisted values can enter Twitch text fields, never desktop/OBS parameters. */
const login = (value) =>
  typeof value === "string" && /^[a-z0-9_]{1,25}$/i.test(value) ? value : "";
const { fields } = require("./twitch-event-fields");
const { count } = require("./twitch-event-snapshots");
const number = (value) => count(value)?.toString();
function fromEvent(type, event = {}) {
  event ||= {};
  const user = login(event.user_login || event.chatter_user_login),
    raider = login(event.from_broadcaster_user_login);
  return {
    ...require("./twitch-event-values")(type, event),
    user,
    raider,
    raiderId: /^\d{1,80}$/.test(event.from_broadcaster_user_id || "")
      ? event.from_broadcaster_user_id
      : "",
    viewers: number(event.viewers),
    bits: number(event.bits),
    months: number(event.cumulative_months),
    gifts: type === "channel.subscription.gift" ? number(event.total) : undefined,
    event: type,
    sender: user,
    channel: login(event.broadcaster_user_login),
    command: String(event.message?.text || "")
      .slice(0, 500)
      .trim()
      .split(/\s+/)[0],
    argv: String(event.message?.text || "")
      .slice(0, 500)
      .trim()
      .split(/\s+/)
      .slice(1),
  };
}
function text(template, context) {
  return template.replace(/\{([a-z][a-z0-9._]*)\}/g, (original, key) => {
    if (
      !["user", "raider", "event"].includes(key) &&
      !(Object.hasOwn(fields, key) && fields[key].template)
    )
      return original;
    const value = context?.[key];
    if (value === undefined || value === "")
      throw Object.assign(Error("twitch_event_value_missing"), {
        code: "twitch_event_value_missing",
      });
    return value;
  });
}
function parameters(id, params, context, signal) {
  if (!id.startsWith("twitch.action.")) return params;
  let value = { ...params };
  if (
    ["twitch.action.chat", "twitch.action.announcement", "twitch.action.recipe"].includes(id) &&
    typeof value.message === "string"
  ) {
    if (context?.render)
      return context.render(value.message, signal).then((message) => ({
        ...value,
        message,
        [Symbol.for("ravelink.template.resolved")]: true,
      }));
    value.message = text(value.message, context);
  }
  if (id === "twitch.action.shoutout" && value.target === "raider") {
    if (!context?.raiderId)
      throw Object.assign(Error("twitch_event_value_missing"), {
        code: "twitch_event_value_missing",
      });
    value = { ...value, target: "user-id", userId: context.raiderId };
  }
  if (id === "twitch.action.bot-shoutout" && value.target === "raider") {
    if (!context?.raider)
      throw Object.assign(Error("twitch_event_value_missing"), {
        code: "twitch_event_value_missing",
      });
    value = { ...value, target: "login", login: context.raider };
  }
  if (id === "twitch.action.shoutout")
    Object.defineProperty(value, Symbol.for("ravelink.shoutout.guard"), {
      value: () => !signal?.aborted && (!context?.isCurrent || context.isCurrent()),
      enumerable: false,
    });
  return value;
}
module.exports = { fromEvent, text, parameters };
