/** Pure EventSub snapshots shared by automations and overlays. */
const text = (value, limit = 100) =>
  typeof value === "string" ? value.replace(/[\x00-\x1f]/g, " ").slice(0, limit) : "";
const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : undefined);
const enumValue = (value, choices) => (choices.includes(value) ? value : undefined);
function poll(type, event) {
  const ended = type === "channel.poll.end";
  const status = ended
    ? enumValue(event.status, ["completed", "terminated", "archived", "moderated", "invalid"])
    : "active";
  const choices = Array.isArray(event.choices)
    ? event.choices.slice(0, 5).map((row) => ({
        id: text(row?.id),
        title: text(row?.title),
        votes: count(row?.votes),
      }))
    : [];
  const votes =
    choices.length && choices.every((row) => row.votes !== undefined)
      ? count(choices.reduce((sum, row) => sum + row.votes, 0))
      : undefined;
  let result, winner, tie;
  if (ended) {
    result = "unavailable";
    if (status === "terminated" || status === "moderated" || status === "invalid") result = status;
    else if ((status === "completed" || status === "archived") && votes !== undefined) {
      const highest = Math.max(...choices.map((row) => row.votes));
      const leaders = choices.filter((row) => row.votes === highest);
      tie = votes > 0 && leaders.length > 1;
      result = votes === 0 ? "no-votes" : tie ? "tie" : leaders[0].title ? "winner" : "unavailable";
      if (result === "winner") winner = leaders[0];
    }
  }
  return {
    id: text(event.id),
    title: text(event.title, 200),
    ended,
    status,
    choices,
    votes,
    result,
    winner,
    tie,
  };
}
function prediction(type, event) {
  const status = type.endsWith(".end")
    ? enumValue(event.status, ["resolved", "canceled"])
    : type.endsWith(".lock")
      ? "locked"
      : "active";
  const outcomes = Array.isArray(event.outcomes)
    ? event.outcomes.slice(0, 10).map((row) => ({
        id: text(row?.id),
        title: text(row?.title),
        points: count(row?.channel_points),
        users: count(row?.users),
      }))
    : [];
  const winningId = status === "resolved" ? text(event.winning_outcome_id) : "";
  const winner = winningId ? outcomes.find((row) => row.id === winningId && row.title) : undefined;
  const result = type.endsWith(".end")
    ? status === "canceled"
      ? "canceled"
      : winner
        ? "winner"
        : "unavailable"
    : undefined;
  return {
    id: text(event.id),
    title: text(event.title, 200),
    status,
    winningId,
    outcomes,
    winner,
    result,
  };
}
function money(row) {
  const value = count(row?.value),
    places = count(row?.decimal_places);
  const currency = /^[A-Z]{3}$/.test(row?.currency || "") ? row.currency : undefined;
  return {
    amount: value !== undefined && places <= 6 ? value / 10 ** places : undefined,
    currency,
  };
}
module.exports = { text, count, poll, prediction, money };
