/** These are action choices, never automatically-created Channel Points rewards. */
const { createHash } = require("node:crypto");
const clipActionId = "twitch.action.clip";
const counterConditionId = (key) =>
  "twitch.counter:" + createHash("sha256").update(key).digest("hex").slice(0, 24);
const definitions = [
  [
    "recipe",
    "Run variable recipe (no chat)",
    "",
    { message: { type: "string", title: "Recipe", minLength: 1, maxLength: 12000 } },
    { message: "" },
    "Run public variables, conditions and saved-value functions without sending chat. Use this for resets, season rollovers and data-only automation steps.",
  ],
  [
    "shoutout",
    "Send a native shoutout",
    "moderator:manage:shoutouts",
    {
      target: { type: "string", enum: ["raider", "user-id"] },
      userId: { type: "string", maxLength: 80 },
    },
    { target: "raider", userId: "" },
    "Twitch's native shoutout resolves the incoming raider when the raid arrives. Requires a live broadcast and Shoutouts access. Twitch enforces 2 minutes globally and 60 minutes per broadcaster.",
  ],
  [
    "bot-shoutout",
    "Send a bot shoutout (!so / !shoutout)",
    "user:write:chat",
    {
      target: { type: "string", enum: ["raider", "login"] },
      login: { type: "string", maxLength: 25 },
      command: { type: "string", enum: ["!so", "!shoutout"] },
    },
    { target: "raider", login: "", command: "!so" },
    "Sends !so or !shoutout to an external chat bot. That bot must be connected and recognise the command; this is separate from Twitch's native shoutout.",
  ],
  [
    "commercial",
    "Start an ad",
    "channel:edit:commercial",
    { length: { type: "integer", enum: [30, 60, 90, 120, 150, 180] } },
    { length: 30 },
    "Requires a live eligible channel. Twitch ad cooldowns apply.",
  ],
  [
    "snooze-ad",
    "Snooze the next ad break",
    "channel:manage:ads",
    {},
    {},
    "Only when Twitch offers an available snooze.",
  ],
  [
    "chat",
    "Send a chat message",
    "user:write:chat",
    { message: { type: "string", minLength: 1, maxLength: 16384 } },
    { message: "" },
    "Write a message and insert variables. Names and event values are resolved when the flow runs.",
  ],
  [
    "announcement",
    "Send a chat announcement",
    "moderator:manage:announcements",
    {
      message: { type: "string", minLength: 1, maxLength: 16384 },
      color: { type: "string", enum: ["primary", "blue", "green", "orange", "purple"] },
    },
    { message: "", color: "primary" },
    "Post a highlighted announcement in your channel.",
  ],
  [
    "channel-info",
    "Change stream title / category",
    "channel:manage:broadcast",
    { title: { type: "string", maxLength: 140 }, gameId: { type: "string", maxLength: 30 } },
    { title: "", gameId: "" },
    "Set a title, a Twitch category ID, or both. Leave the other field empty to keep it.",
  ],
];
module.exports = ({
  getProvider,
  isActive = () => true,
  now = Date.now,
  getAutomations = () => null,
  getClips = () => null,
}) => {
  let adAfter = 0;
  const shoutouts = require("./shoutout-queue")({ getProvider, isActive, now });
  function clipState(clips) {
    const feedback = clips?.buttonFeedback();
    return feedback
      ? { ...feedback, text: feedback.label, tone: feedback.state }
      : { available: false, text: "Enable Twitch Integration", tone: "unavailable" };
  }
  function catalog() {
    const provider = isActive() ? getProvider() : null,
      status = provider?.status();
    const savedCounters = provider ? getAutomations()?.counterCatalog?.() || [] : [];
    const clip = clipState(provider ? getClips() : null);
    return [
      {
        id: clipActionId,
        label: "Clip stream",
        group: "Twitch",
        symbol: "\u2702",
        description: "Create a clip of the current broadcast and wait for Twitch to confirm it.",
        requiresLive: true,
        stateful: true,
        available: clip.available,
        unavailableReason: clip.available ? "" : clip.text,
        state: clip,
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            title: { type: "string", maxLength: 100 },
            duration: { type: "number", minimum: 5, maximum: 60 },
          },
        },
        defaults: { duration: 30 },
      },
      ...definitions.map(([kind, label, scope, properties, defaults, description]) => ({
        id: "twitch.action." + kind,
        label,
        group: kind === "recipe" ? "Saved values" : "Twitch",
        symbol: "\uD83D\uDCFA",
        description,
        requiresLive: ["commercial", "snooze-ad", "shoutout"].includes(kind),
        ...(kind === "shoutout" ? { queueSupported: true } : {}),
        available:
          !!status?.connected &&
          (!scope || status.scopes.includes(scope)) &&
          (kind !== "commercial" || now() >= adAfter),
        parameters: {
          type: "object",
          additionalProperties: false,
          properties,
          required:
            kind === "channel-info"
              ? []
              : kind === "shoutout"
                ? ["target"]
                : kind === "bot-shoutout"
                  ? ["target", "command"]
                  : Object.keys(properties),
        },
        defaults,
        ...(scope && !status?.scopes?.includes(scope)
          ? { state: { tone: "unavailable", text: "Enable Twitch permission for this action" } }
          : {}),
      })),
      ...(provider ? getAutomations()?.actions.catalog() || [] : []),
      ...(provider ? getAutomations()?.overlayTimers?.() || [] : []).map(({ id, name }) => ({
        id: "twitch.timer-state:" + id,
        label: "Timer · " + name,
        group: "Automation timer state",
        kind: "condition",
        conditionFields: ["status", "value", "active"],
        conditionStatuses: [
          ["counting", "Counting down"],
          ["paused", "Paused"],
          ["completed", "Complete"],
          ["waiting_live", "Waiting for stream"],
          ["live_unknown", "Checking stream"],
          ["waiting_chat", "Waiting for chat"],
          ["waiting_runner", "Waiting for workflow"],
        ],
        conditionHint: "Number comparisons use seconds remaining.",
        available: true,
      })),
      ...savedCounters.map(({ key, label }) => ({
        id: counterConditionId(key),
        label: "Counter · " + label,
        group: "Saved counter values",
        kind: "condition",
        conditionFields: ["value"],
        available: true,
        description: "Compare the current value of " + key + " without changing it.",
      })),
      ...(savedCounters.length
        ? [
            {
              id: "twitch.action.adjust-counter",
              label: "Adjust a saved counter",
              group: "Saved values",
              symbol: "#",
              available: true,
              description:
                "Use the same value as chat and overlay widgets. Subtract stops at zero.",
              parameters: {
                type: "object",
                additionalProperties: false,
                required: ["counter", "operation"],
                properties: {
                  counter: {
                    type: "string",
                    title: "Counter",
                    enum: savedCounters.map((row) => row.key),
                  },
                  operation: {
                    type: "string",
                    title: "Operation",
                    enum: ["add", "subtract", "reset"],
                  },
                },
              },
              defaults: { counter: savedCounters[0].key, operation: "add" },
              counterPresets: savedCounters,
            },
          ]
        : []),
      ...require("./twitch-event-conditions").catalog(),
    ];
  }
  return {
    shoutouts,
    shutdown: () => shoutouts.clear(),
    catalog,
    feedback: () => ({ [clipActionId]: clipState(isActive() ? getClips() : null) }),
    conditionState(id) {
      const owner = isActive() ? getAutomations() : null;
      if (id.startsWith("twitch.timer-state:"))
        return (
          owner?.readTimerCondition(id.slice("twitch.timer-state:".length)) || { available: false }
        );
      if (!id.startsWith("twitch.counter:")) return undefined;
      const counter = owner?.counterCatalog().find(({ key }) => counterConditionId(key) === id);
      if (!counter) return { available: false };
      return owner.readCounterCondition(counter.key);
    },
    handles: (id) => id.startsWith("twitch.action."),
    async execute(id, params, signal, context) {
      if (signal?.aborted)
        throw Object.assign(Error("control_deck_cancelled"), { code: "control_deck_cancelled" });
      if (id === clipActionId) {
        const clips = isActive() ? getClips() : null;
        return clips?.create(params) || { ok: false, error: "twitch_action_unavailable" };
      }
      if (getAutomations()?.actions.handles(id)) {
        if (!isActive()) return { ok: false, error: "twitch_action_unavailable" };
        return getAutomations().actions.execute(id, params, signal, context);
      }
      if (id === "twitch.action.adjust-counter") {
        const automations = getAutomations();
        if (
          !isActive() ||
          !["add", "subtract", "reset"].includes(params.operation) ||
          !automations?.counterCatalog().some((row) => row.key === params.counter)
        )
          return { ok: false, error: "twitch_counter_unavailable" };
        await automations.renderMessage(
          require("./counter-workflows").adjustment(params.counter, params.operation),
          signal,
        );
        return { ok: true };
      }
      if (!catalog().find((row) => row.id === id)?.available)
        return { ok: false, error: "twitch_action_unavailable" };
      if (
        ["twitch.action.chat", "twitch.action.announcement", "twitch.action.recipe"].includes(id) &&
        !params[Symbol.for("ravelink.template.resolved")] &&
        getAutomations()?.renderMessage
      ) {
        params = {
          ...params,
          message: await getAutomations().renderMessage(params.message, signal),
        };
      }
      if (id === "twitch.action.recipe") return { ok: true };
      if (id === "twitch.action.shoutout")
        return shoutouts.enqueue(
          params,
          params[Symbol.for("ravelink.shoutout.guard")] || (() => !signal?.aborted),
        );
      const kind = id.slice("twitch.action.".length),
        clean =
          kind === "channel-info"
            ? Object.fromEntries(Object.entries(params).filter(([, value]) => value !== ""))
            : params,
        result =
          kind === "bot-shoutout"
            ? !/^[a-z0-9_]{1,25}$/i.test(params.login || "") ||
              !["!so", "!shoutout"].includes(params.command)
              ? { ok: false, error: "twitch_shoutout_target_required" }
              : await getProvider().runAction({
                  kind: "chat",
                  params: { message: params.command + " " + params.login },
                })
            : await getProvider().runAction({ kind, params: clean });
      if (kind === "commercial" && result.ok) adAfter = now() + result.retryAfter * 1000;
      return result;
    },
  };
};
