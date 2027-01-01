/** Field metadata is also passed to the sandboxed editor's trigger-specific picker. */
const groups = [
  [["channel.raid"], [["viewers", "Raid viewer count", "number"]]],
  [["channel.cheer"], [["bits", "Cheer Bits", "number"]]],
  [["channel.subscription.message"], [["months", "Cumulative subscription months", "number"]]],
  [["channel.subscription.gift"], [["gifts", "Gift subscription count", "number"]]],
  [
    ["channel.poll.*"],
    [
      ["poll.title", "Poll title"],
      ["poll.status", "Poll status"],
      ["poll.votes", "Total poll votes", "number"],
    ],
  ],
  [
    ["channel.poll.end"],
    [
      ["poll.result", "Poll result"],
      ["poll.winner", "Poll winner"],
      ["poll.tie", "Poll tie", "boolean"],
      ["poll.winner_votes", "Winning choice votes", "number"],
    ],
  ],
  [
    ["channel.prediction.*"],
    [
      ["prediction.title", "Prediction title"],
      ["prediction.status", "Prediction status"],
    ],
  ],
  [
    ["channel.prediction.end"],
    [
      ["prediction.result", "Prediction result"],
      ["prediction.winner", "Winning outcome"],
      ["prediction.points", "Points on winning outcome", "number"],
      ["prediction.users", "Users on winning outcome", "number"],
    ],
  ],
  [
    ["channel.hype_train.*"],
    [
      ["hype.level", "Hype Train level", "number"],
      ["hype.points", "Hype Train total points", "number"],
    ],
  ],
  [
    ["channel.hype_train.begin", "channel.hype_train.progress"],
    [
      ["hype.progress", "Hype Train level points", "number"],
      ["hype.goal", "Hype Train level goal", "number"],
    ],
  ],
  [
    ["channel.goal.*"],
    [
      ["goal.description", "Creator goal description"],
      ["goal.type", "Creator goal type"],
      ["goal.current", "Creator goal progress", "number"],
      ["goal.target", "Creator goal target", "number"],
    ],
  ],
  [["channel.goal.end"], [["goal.achieved", "Creator goal reached", "boolean"]]],
  [
    ["channel.charity_campaign.*"],
    [
      ["charity.name", "Charity name"],
      ["charity.amount", "Charity amount", "number"],
      ["charity.currency", "Charity currency"],
    ],
  ],
  [
    ["reward", "channel.channel_points_custom_reward_redemption.update"],
    [
      ["reward.title", "Reward title"],
      ["reward.cost", "Reward cost", "number"],
      ["reward.status", "Redemption status"],
      ["reward.answer", "Reward answer", "string", false],
    ],
  ],
  ...require("./twitch-local-event-fields").groups,
];
const fields = Object.fromEntries(
  groups.flatMap(([eventTriggers, rows]) =>
    rows.map(([field, label, type = "string", template = true]) => [
      field,
      { label, type, template, eventTriggers },
    ]),
  ),
);
function forTrigger(trigger) {
  return Object.entries(fields).filter(([, { eventTriggers }]) =>
    eventTriggers.some((value) =>
      value.endsWith("*") ? trigger?.startsWith(value.slice(0, -1)) : trigger === value,
    ),
  );
}
module.exports = { fields, forTrigger };
