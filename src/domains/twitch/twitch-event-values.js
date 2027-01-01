const { text, count, poll, prediction, money } = require("./twitch-event-snapshots");
function values(type, event) {
  const parts = type.split(".");
  switch (parts[1]) {
    case "poll": {
      const row = poll(type, event);
      return {
        "poll.title": row.title,
        "poll.status": row.status,
        "poll.result": row.result,
        "poll.winner": row.winner?.title,
        "poll.votes": row.votes,
        "poll.winner_votes": row.winner?.votes,
        "poll.tie": row.tie,
      };
    }
    case "prediction": {
      const row = prediction(type, event);
      return {
        "prediction.title": row.title,
        "prediction.status": row.status,
        "prediction.result": row.result,
        "prediction.winner": row.winner?.title,
        "prediction.points": row.winner?.points,
        "prediction.users": row.winner?.users,
      };
    }
    case "hype_train":
      return {
        "hype.level": count(event.level),
        "hype.points": count(event.total),
        "hype.progress": count(event.progress),
        "hype.goal": count(event.goal),
      };
    case "goal":
      return {
        "goal.description": text(event.description, 200),
        "goal.type": text(event.type),
        "goal.current": count(event.current_amount),
        "goal.target": count(event.target_amount),
        "goal.achieved": typeof event.is_achieved === "boolean" ? event.is_achieved : undefined,
      };
    case "charity_campaign": {
      const { amount, currency } = money(
        type.endsWith(".donate") ? event.amount : event.current_amount,
      );
      return {
        "charity.name": text(event.charity_name, 200),
        "charity.amount": amount,
        "charity.currency": currency,
      };
    }
    case "channel_points_custom_reward_redemption":
      return reward(event);
    default:
      return type === "reward"
        ? reward(event)
        : require("./twitch-local-event-fields").values(type, event);
  }
}
function reward(event) {
  return {
    "reward.title": text(event.reward?.title, 200),
    "reward.cost": count(event.reward?.cost),
    "reward.status": text(event.status, 40),
    "reward.answer": text(event.user_input, 500).trim().toLowerCase(),
  };
}
module.exports = values;
