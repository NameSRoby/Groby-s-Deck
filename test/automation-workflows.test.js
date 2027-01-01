const test = require("node:test"),
  assert = require("node:assert/strict"),
  fixture = require("./support/twitch-automation-fixture.cjs");
const chat = (message) => ({ actionId: "twitch.action.chat", params: { message } });
const event = { type: "event", event: "channel.poll.end" };
const choose = {
  type: "if",
  condition: {
    actionId: "twitch.event.poll.result",
    field: "status",
    operator: "equals",
    value: "winner",
  },
  then: [chat("Winner ${poll.winner}")],
  else: [chat("No winner")],
};
test("test flow uses a real branch and a simulated clock without executing outputs", async (t) => {
  const f = fixture(t);
  const preview = async (scenario) =>
    (
      await f.automations.preview({
        template: "",
        simulation: {
          trigger: event,
          scenario,
          steps: [
            choose,
            ...fixture.flow().steps,
            { actionId: "twitch.action.commercial", params: { length: 30 } },
          ],
        },
      })
    ).lines.join("\n");
  assert.match(await preview("normal"), /Would send · Winner Snow/);
  assert.match(await preview("second"), /Winner Desert/);
  for (const s of ["tie", "empty", "cancel"]) {
    const text = await preview(s);
    assert.match(text, /Would send · No winner/);
    assert.match(text, /commercial/);
    assert.match(text, /simulated/);
  }
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.settlements, []);
  assert.equal(f.automations.status().revision, 0);
  assert.deepEqual(f.automations.status().history, []);
});
test("shared group binds literal inputs, reports cycles and stays inside the caller", async (t) => {
  const f = fixture(t),
    g = {
      ...fixture.flow("a".repeat(24), { type: "group", inputs: ["team"] }),
      steps: [chat("Go [[team]]!")],
    };
  const ref = { actionId: "twitch.automation.group:" + g.id, params: { input_team: "Blue" } };
  await f.automations.save({ revision: 0, automation: g });
  const simulation = { steps: [ref], trigger: event };
  assert.match(
    (await f.automations.preview({ template: "", simulation })).lines.join(" "),
    /Go Blue!/,
  );
  await assert.rejects(
    f.automations.save({ revision: 1, automation: { ...g, steps: [ref] } }),
    /cycle/,
  );
  assert.equal(f.calls.length, 0);
  const cmd = {
    ...fixture.flow("b".repeat(24), { type: "command", command: "!team" }),
    steps: [ref],
  };
  await f.automations.save({ revision: 1, automation: cmd });
  const send = (id) =>
    f.automations.chat({
      broadcaster_user_id: "123",
      chatter_user_login: "alice",
      chatter_user_id: "1",
      message_id: id,
      message: { text: "!team" },
      badges: [],
    });
  await send("one");
  await fixture.until(() => f.automations.status().history.length);
  assert.ok(
    f.calls.some((c) => JSON.stringify(c).includes("Go Blue!")),
    JSON.stringify(f.automations.status().history),
  );
  await send("two");
  const history = f.automations.status().history;
  assert.match(history[0].code, /cooldown/);
  assert.ok(history[0].retryAt);
  assert.ok(history[1].trace.length);
  assert.doesNotMatch(JSON.stringify(history), /alice|Go Blue/);
});
test("weekday timers choose the next local occurrence and skip missed dates", () => {
  const next = require("../src/domains/twitch/weekly-schedule"),
    rule = { localTime: "19:00", weekdays: [5] };
  const friday = new Date(2026, 0, 2, 19);
  assert.equal(next(rule, friday.getTime() - 1), friday.getTime());
  assert.equal(next(rule, friday.getTime()), new Date(2026, 0, 9, 19).getTime());
});
test("latest event policy retains only the newest queued input", () => {
  const owner = "1",
    row = { id: "a", accountId: owner, enabled: true, trigger: event, busyMode: "latest" },
    seen = [];
  let busy = true;
  const buffer = require("../src/domains/twitch/event-flow-backlog")({
    isBusy: () => busy,
    getRows: () => [row],
    getOwner: () => owner,
    launch: (_, ctx) => seen.push(ctx),
    record: () => {},
  });
  buffer.start(row, 1);
  buffer.start(row, 2);
  busy = false;
  buffer.ready();
  assert.deepEqual(seen, [2]);
});
