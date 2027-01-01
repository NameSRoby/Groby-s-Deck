/** Simulation only receives draft data, a preview template renderer and a temporary counter. */
const { steps, fault } = require("../control-deck/control-deck-config");
const { fromEvent } = require("./twitch-automation-context");
function sample(input) {
  const type = input.trigger?.event || input.trigger?.type || "manual";
  const scenario = input.scenario;
  const raw = {
    user_login: "sample_viewer",
    chatter_user_login: "sample_viewer",
    from_broadcaster_user_login: "sample_raider",
    from_broadcaster_user_id: "123",
    broadcaster_user_login: "sample_channel",
    reward: { title: "Pick a color", cost: 50 },
    user_input: input.arguments ?? "Blue",
    bits: 100,
    viewers: 25,
    cumulative_months: 3,
    total: 5,
    level: 3,
    progress: 250,
    goal: 500,
    current_amount: 75,
    target_amount: 100,
    is_achieved: true,
    amount: { value: 2500, decimal_places: 2, currency: "USD" },
    title: "Choose the next map",
    status: "completed",
    choices: [
      { title: "Snow", id: "a", votes: 12 },
      { title: "Desert", id: "b", votes: 6 },
    ],
  };
  if (type.startsWith("channel.charity_campaign.")) {
    raw.charity_name = "Sample charity";
    raw.current_amount = raw.amount;
  }
  if (type.startsWith("channel.goal.")) {
    raw.description = "Community goal";
    raw.type = "follow";
  }
  if (type.startsWith("local."))
    Object.assign(raw, {
      scene: input.trigger.localKey || "BRB",
      previous_scene: "Live",
      next_scene: "BRB",
      title: "Sample track",
      requester: "sample_viewer",
      winner: ["tie", "empty"].includes(scenario) ? "" : "Snow",
      pairs: 3,
      status: scenario === "tie" ? "tie" : scenario === "empty" ? "no_votes" : "winner",
      votes: scenario === "empty" ? 0 : 12,
      tied: scenario === "tie",
      challenge: true,
      threshold: input.trigger.threshold ?? 50,
      previous: (input.trigger.threshold ?? 50) - 1,
      current: (input.trigger.threshold ?? 50) + 2,
    });
  if (type.startsWith("channel.prediction."))
    Object.assign(raw, {
      status: "resolved",
      outcomes: [
        { title: "Snow", id: "a" },
        { title: "Desert", id: "b" },
      ],
      winning_outcome_id: "a",
    });
  if (scenario === "tie") raw.choices[1].votes = 12;
  if (scenario === "empty") raw.choices.forEach((c) => (c.votes = 0));
  if (scenario === "cancel") {
    raw.status = type.startsWith("channel.poll.") ? "terminated" : "canceled";
    raw.is_achieved = false;
    delete raw.winning_outcome_id;
  }
  if (scenario === "second") {
    raw.choices[1].votes = 14;
    raw.winning_outcome_id = "b";
  }
  if (type === "channel.subscription.gift") raw.total = input.amount ?? 5;
  if (type === "channel.cheer") raw.bits = input.amount ?? 100;
  if (type === "channel.raid") raw.viewers = input.amount ?? 25;
  if (type === "channel.subscription.message") raw.cumulative_months = input.amount ?? 3;
  if (type.startsWith("channel.hype_train.")) {
    raw.level = input.amount ?? 3;
    raw.total = 5432;
  }
  return {
    ...fromEvent(type, raw),
    command: input.trigger?.command || "",
    role: input.role || "viewer",
    argv: String(input.arguments || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 20),
  };
}
module.exports = async (input, { renderContext, counter, goals, now, rows = [] }) => {
  const lines = [];
  const add = (line) => {
    if (lines.length < 100) lines.push(String(line).slice(0, 550));
    else lines[99] = "More steps omitted · " + String(line).slice(0, 450);
  };
  let clock = now(),
    seed = Number(input.seed) || 1,
    budget = 0;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const time = () => clock;
  const values = sample(input);
  if (input.trigger?.event === "channel.poll.end")
    add(
      "Poll · " +
        values["poll.result"] +
        " · " +
        values["poll.votes"] +
        " votes" +
        (values["poll.winner"] ? " · " + values["poll.winner"] : ""),
    );
  const context = renderContext(values, { counter, goals, now: time, random });
  const limit = () => {
    if (++budget > 512) throw Error("Preview stopped after 512 operations. Try a shorter repeat.");
  };
  const actions = {
    conditionState: async (rule) => {
      limit();
      if (input.scenario === "disconnected") return { available: false };
      const fixture = input.states?.[rule.actionId];
      if (!fixture) {
        add("No sample state for " + rule.actionId + ".");
        return { available: false };
      }
      return fixture;
    },
    execute: async (id, params) => {
      limit();
      if (
        input.scenario === "permission" &&
        id.startsWith("twitch.action.") &&
        id !== "twitch.action.recipe"
      )
        throw Error("Missing Twitch permission (simulated).");
      if (id === "twitch.action.chat" || id === "twitch.action.announcement")
        add("Would send · " + params.message);
      else if (id === "twitch.action.adjust-counter") {
        await context.render(
          require("./counter-workflows").adjustment(params.counter, params.operation),
        );
        add("Temporary counter · " + params.counter + " · " + counter(params.counter, "get"));
      } else if (id === "twitch.action.recipe") add("Evaluated recipe on temporary data");
      else add("Would request · " + id + " · unverified");
      return { ok: true };
    },
  };
  context.trace = ({ step, phase, detail, matched }) => {
    limit();
    if (
      phase !== "action" &&
      phase !== "waiting" &&
      (phase !== "condition" || matched !== undefined)
    )
      add("Step " + step + " · " + phase + " " + (detail || ""));
  };
  const perform = require("../control-deck/deck-flow-runner")({
    actions,
    random,
    describe: limit,
    delay: async (ms) => {
      limit();
      clock += ms;
      add("Wait · " + ms / 1000 + " s (simulated)");
    },
    changed: () => {},
    now: time,
    isClosed: () => false,
    fault,
  });
  try {
    const plan = require("./automation-groups").expand(
      steps(require("./command-source-fields").messages(input.steps)),
      rows,
      {
        root: input.trigger?.type === "group" ? { trigger: input.trigger } : null,
        params: input.groupInputs,
      },
    );
    if (!plan.length) throw Error("Add a step before testing.");
    await perform(
      { runId: "preview", controller: new AbortController(), repeats: 1, context },
      plan,
    );
    add("End of simulation");
  } catch (e) {
    add("Stopped · " + String(e.message).replaceAll("_", " "));
  }
  return { ok: true, text: "", lines };
};
