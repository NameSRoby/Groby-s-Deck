const test = require("node:test");
const assert = require("node:assert/strict");
const { fromEvent, parameters } = require("../src/domains/twitch/twitch-automation-context");
const conditions = require("../src/domains/twitch/twitch-event-conditions");
const { render } = require("../src/domains/twitch/command-template");
const createTriggers = require("../src/domains/twitch/twitch-automation-triggers");

test("Hype Train points never become gifts and numerical availability preserves zero", () => {
  const hype = fromEvent("channel.hype_train.progress", {
    level: 3,
    total: 5432,
    progress: 0,
    goal: 2000,
  });
  assert.equal(hype.gifts, undefined);
  assert.equal(hype["hype.level"], 3);
  assert.equal(hype["hype.points"], 5432);
  assert.equal(hype["hype.goal"], 2000);
  assert.deepEqual(conditions.read({ actionId: "twitch.event.gifts" }, hype), { available: false });
  assert.equal(conditions.read({ actionId: "twitch.event.hype.progress" }, hype).state.value, 0);
  assert.equal(fromEvent("channel.subscription.gift", { total: 5 }).gifts, "5");
});

test("poll result dispatch distinguishes transport receipts, archive and per-flow lifecycle choices", async (t) => {
  const type = "channel.poll.end";
  let owner = "123";
  const run = [],
    receipts = new Set();
  const rows = [owner, "456"].flatMap((accountId) =>
    ["result", "other", "lifecycle"].map((id) => ({
      id,
      accountId,
      enabled: true,
      cooldownSeconds: 0,
      trigger: { type: "event", event: type, pollMode: id },
    })),
  );
  const scheduler = createTriggers({
    rows: () => rows,
    account: () => owner,
    launch: (row, _, context) => {
      run.push([row.accountId, row.id, context["poll.status"]]);
      return { accepted: true };
    },
    receipt: (account, key, remove) => {
      const id = account + ":" + key;
      if (remove) return receipts.delete(id);
      if (receipts.has(id)) return false;
      receipts.add(id);
      return true;
    },
  });
  t.after(() => scheduler.close());
  scheduler.setActive(true);
  async function deliver(id, status, message_id) {
    await scheduler.event(type, { broadcaster_user_id: owner, id, status }, { message_id });
  }
  await deliver("one", "completed", "delivery-a");
  await deliver("one", "completed", "delivery-a");
  await deliver("one", "archived", "delivery-b");
  await deliver("two", "archived", "delivery-c");
  owner = "456";
  await deliver("one", "terminated", "delivery-a");
  assert.deepEqual(run, [
    ["123", "result", "completed"],
    ["123", "other", "completed"],
    ["123", "lifecycle", "completed"],
    ["123", "lifecycle", "archived"],
    ["123", "result", "archived"],
    ["123", "other", "archived"],
    ["123", "lifecycle", "archived"],
    ["456", "result", "terminated"],
    ["456", "other", "terminated"],
    ["456", "lifecycle", "terminated"],
  ]);
});

test("poll snapshots model winners, ties, zero votes, termination and missing results", async () => {
  const type = "channel.poll.end";
  function snapshot(status, first, second) {
    return fromEvent(type, {
      status,
      choices: [
        { id: "a", title: "Snow", votes: first },
        { id: "b", title: "Desert", votes: second },
      ],
    });
  }
  const winner = snapshot("completed", 8, 7);
  assert.equal(winner["poll.result"], "winner");
  assert.equal(
    await render("Winner: ${poll.winner} with ${poll.winner_votes} of ${poll.votes} votes", {
      context: winner,
    }),
    "Winner: Snow with 8 of 15 votes",
  );
  assert.equal(snapshot("completed", 5, 5)["poll.tie"], true);
  assert.equal(snapshot("archived", 1, 0)["poll.winner"], "Snow");
  assert.equal(snapshot("completed", 0, 0)["poll.result"], "no-votes");
  assert.equal(snapshot("completed", 0, 0)["poll.votes"], 0);
  assert.equal(snapshot("terminated", 8, 7)["poll.winner"], undefined);
  assert.equal(snapshot("completed", 8)["poll.result"], "unavailable");
});

test("prediction cancellation and unavailable outcome never expose a winner", () => {
  const event = { winning_outcome_id: "one", outcomes: [{ id: "one", title: "Blue", users: 0 }] };
  const make = (status, id = "one") =>
    fromEvent("channel.prediction.end", { ...event, status, winning_outcome_id: id });
  assert.equal(make("resolved")["prediction.winner"], "Blue");
  assert.equal(make("resolved")["prediction.users"], 0);
  assert.equal(make("resolved", "absent")["prediction.result"], "unavailable");
  assert.equal(make("canceled")["prediction.result"], "canceled");
  assert.equal(make("canceled")["prediction.winner"], undefined);
});

test("charity and goal conditions preserve decimal and false values; reward answers are condition-only", async () => {
  const donation = fromEvent("channel.charity_campaign.donate", {
    amount: { value: 1535, decimal_places: 2, currency: "USD" },
  });
  assert.equal(
    await render("${charity.amount} ${charity.currency}", { context: donation }),
    "15.35 USD",
  );
  const goal = fromEvent("channel.goal.end", { current_amount: 0, is_achieved: false });
  assert.equal(
    conditions.read({ actionId: "twitch.event.goal.achieved" }, goal).state.active,
    false,
  );
  const reward = fromEvent("reward", {
    user_input: "  Blue ",
    reward: { title: "Pick a look", cost: 0 },
  });
  assert.equal(
    conditions.read({ actionId: "twitch.event.reward.answer" }, reward).state.status,
    "blue",
  );
  assert.equal(
    conditions.read({ actionId: "twitch.event.reward.answer" }, fromEvent("reward")).state.status,
    "",
  );
  await assert.rejects(render("${reward.answer}", { context: reward }));
  assert.deepEqual(parameters("native.hotkey", { shortcut: "{reward.title}" }, reward), {
    shortcut: "{reward.title}",
  });
});
