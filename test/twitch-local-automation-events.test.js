const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createLocalAutomationEvents } = require("../src/domains/twitch/local-automation-events");
const createSongs = require("../src/domains/twitch/song-automation-events");
const makeGames = require("../src/domains/overlays/overlay-games");
const model = require("../public/core/overlay-model");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deck-local-events-"));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  return root;
}

test("first observed chat is scoped to the current broadcast and authenticated owner", async () => {
  const type = "local.chat.first-observed",
    events = [];
  let owner = "100",
    lookupCount = 0;
  const local = createLocalAutomationEvents({
    getOwner: () => owner,
    getRows: () => [
      { id: "welcome", enabled: true, accountId: owner, trigger: { type: "event", event: type } },
      {
        id: "guide",
        enabled: true,
        accountId: owner,
        trigger: { type: "event", event: type, excludedAccounts: ["12"] },
      },
    ],
    getStream: () => {
      lookupCount++;
      return { ok: true, live: true, id: "321" };
    },
    dispatch: (...args) => events.push(args),
  });
  local.setActive(true);
  const event = { broadcaster_user_id: "100", chatter_user_id: "12" };
  await local.observeChat(owner, event, { isAppMessage: true });
  assert.equal(lookupCount, 0);
  await Promise.all([local.observeChat(owner, event), local.observeChat(owner, event)]);
  assert.equal(lookupCount, 1);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0][2].automation_ids, ["welcome"]);
  local.setActive(false);
  local.setActive(true);
  local.observeStream(owner, "stream.online", { broadcaster_user_id: owner, id: "321" });
  await local.observeChat(owner, event);
  assert.equal(events.length, 1);
  local.observeStream(owner, "stream.online", { broadcaster_user_id: owner, id: "322" });
  await local.observeChat(owner, event);
  assert.equal(events.length, 2);
  owner = "200";
  await local.observeChat(owner, event);
  assert.equal(events.length, 2);
});

test("milestones fire at a crossing and retain the configured reset condition across restarts", (t) => {
  const owner = "100",
    type = "local.milestone.crossed",
    events = [];
  const options = {
    getOwner: () => owner,
    getRows: () =>
      ["below", "explicit", "stream"].map((reset) => ({
        id: reset,
        enabled: true,
        accountId: owner,
        trigger: {
          type: "event",
          event: type,
          threshold: 50,
          localSource: "counter",
          localKey: "score",
          reset,
        },
      })),
    milestoneFile: path.join(fixture(t), "milestones.json"),
    dispatch: (_, name, event) => {
      assert.equal(name, type);
      events.push(event.automation_id);
    },
  };
  let local = createLocalAutomationEvents(options);
  const observe = (previous, current, reset = false) =>
    local.observeMilestone(owner, { source: "counter", key: "score", previous, current, reset });
  local.setActive(true);
  local.observeStream(owner, "stream.online", { broadcaster_user_id: owner, id: "321" });
  observe(49, 52);
  observe(52, 53);
  local = createLocalAutomationEvents(options);
  local.setActive(true);
  local.observeStream(owner, "stream.online", { broadcaster_user_id: owner, id: "321" });
  observe(53, 49);
  observe(49, 52);
  assert.deepEqual(events, ["below", "explicit", "stream", "below"]);
  observe(52, 0, true);
  local.observeStream(owner, "stream.online", { broadcaster_user_id: owner, id: "322" });
  observe(0, 52);
  assert.deepEqual(events.slice(4), ["below", "explicit", "stream"]);
});

test("song automation uses confirmed request attempts and only emits queue drain on transition", () => {
  const emitted = [],
    transition = { request_id: "request", attempt_id: "attempt", title: "Test" };
  let owner = "100",
    revision = 0;
  const songs = createSongs({ getOwner: () => owner, emit: (...args) => emitted.push(args) });
  const playback = (reason, fields) =>
    songs.observe({
      capability: "song.playback.events.v1",
      payload: { reason, revision: ++revision, transition: fields },
    });
  const queue = (reason, queued) =>
    songs.observe({
      capability: "song.queue.events.v1",
      payload: { reason, counts: { queued } },
    });
  queue("reward_sync", 0);
  playback("observe");
  playback("started", transition);
  assert.equal(emitted.length, 0);
  playback("load", transition);
  playback("progress");
  playback("started", transition);
  playback("started", transition);
  playback("ended", { ...transition, drained: true });
  playback("ended", { ...transition, drained: true });
  playback("load", transition);
  owner = "200";
  playback("failed", transition);
  assert.deepEqual(
    emitted.map(([id, type]) => [id, type]),
    [
      ["100", "local.song.started"],
      ["100", "local.song.drained"],
    ],
  );
});

test("managed song requests report a single confirmed playback attempt after repeated pulls", () => {
  const { createSongQueue } = require("../features/song-request/dist/domain");
  const queue = createSongQueue();
  const events = [];
  const songs = createSongs({ getOwner: () => "100", emit: (...args) => events.push(args) });
  queue.submit({
    requestId: "request",
    requesterId: "12",
    requesterName: "viewer",
    query: "Test",
    candidate: {
      provider: "youtube",
      providerItemId: "ABCDEFGHIJK",
      title: "Test",
      durationMs: 2000,
    },
  });
  queue.moderate({ action: "playback_start" });
  const driver = { driverId: "driver", providers: ["youtube"] };
  const observe = ({ code, automationTransition }) =>
    songs.observe({
      capability: "song.playback.events.v1",
      payload: {
        reason: code,
        revision: queue.playbackStatus().revision,
        transition: automationTransition,
      },
    });
  const load = queue.pull(driver);
  assert.equal(load.ok, true);
  assert.ok(load.automationTransition?.attempt_id);
  observe(load);
  observe(queue.pull(driver));
  const ack = (state) =>
    observe(queue.acknowledge({ ...driver, state, leaseId: load.action.leaseId }));
  ack("progress");
  assert.equal(events.length, 0);
  ack("started");
  ack("started");
  ack("failed");
  assert.deepEqual(
    events.map(([, type, context]) => [type, context.request_id, context.attempt_id]),
    [
      ["local.song.started", "request", load.automationTransition.attempt_id],
      ["local.song.failed", "request", load.automationTransition.attempt_id],
      ["local.song.drained", "request", load.automationTransition.attempt_id],
    ],
  );
});

test("overlay game events follow saved controls and reopening the owner is inert", (t) => {
  const emitted = [],
    runtimeDir = fixture(t);
  const widget = model.widget({
    id: "board",
    type: "bingo",
    items: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
    gridRows: 3,
    gridSize: 3,
    freeCenter: false,
  });
  const document = { id: "scene", widgets: [widget] };
  const make = () =>
    makeGames({
      runtimeDir,
      documents: () => [document],
      emit: (...args) => emitted.push(args),
    });
  let games = make();
  for (const cell of [1, 2, 3]) games.control("scene", "board", "mark", { cell }, "100");
  assert.equal(emitted[0]?.[1], "local.overlay.bingo-line");
  assert.ok(emitted[0]?.[2].round_id);
  games.close();
  games = make();
  games.snapshot("100");
  assert.equal(emitted.length, 1);
  games.control("scene", "board", "reset", {}, "100");
  assert.equal(emitted[1]?.[1], "local.overlay.board-cleared");
  assert.equal(emitted[1]?.[2].round_id, emitted[0][2].round_id);
  games.close();
});

test("viewer challenges accept one answer per voter and emit one result at the deadline", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 10000 });
  const runtimeDir = fixture(t),
    events = [];
  const doc = {
    id: "scene",
    name: "Test",
    widgets: ["vote", "other"].map((id) =>
      model.widget({ id, type: "chat-vote", items: ["Blue", "Green"] }),
    ),
  };
  const owner = "100";
  const games = makeGames({
    runtimeDir,
    documents: () => [doc],
    emit: (...args) => events.push(args),
  });
  t.after(() => games.close());
  const actions = require("../src/domains/overlays/overlay-game-actions");
  actions.execute(
    "overlay.game.start",
    { widget: "scene/vote", challengeSeconds: 30 },
    [doc],
    ({ documentId, widgetId, operation, ...input }) =>
      games.control(documentId, widgetId, operation, input, owner),
  );
  assert.throws(() => games.control(doc.id, "other", "start", {}, owner), /active chat vote/);
  const vote = (viewer, answer) =>
    games.receive(
      {
        broadcaster_user_id: owner,
        chatter_user_id: viewer,
        message: { text: "!vote " + answer },
      },
      {},
      owner,
    );
  vote("10", "0");
  vote("10", "2");
  vote("10", "1");
  vote("11", "2");
  t.mock.timers.tick(30000);
  vote("12", "1");
  games.control(doc.id, "vote", "close", {}, owner);
  assert.equal(events.length, 1);
  assert.equal(events[0][1], "local.overlay.vote-closed");
  const result = events[0][2];
  assert.ok(result.round_id);
  assert.equal(result.challenge, true);
  assert.equal(result.status, "winner");
  assert.equal(result.winner, "Green");
  assert.equal(result.votes, 2);
  assert.deepEqual(result.choices, [
    { title: "Blue", votes: 0 },
    { title: "Green", votes: 2 },
  ]);
});

test("music events respect the active account and suppress duplicate transitions and action loops", async () => {
  const { randomUUID } = require("node:crypto");
  const type = "local.music.takeover",
    owner = "100",
    seen = [];
  let at = 100;
  const local = createLocalAutomationEvents({
    getOwner: () => owner,
    now: () => at,
    getRows: () => [{ accountId: owner, enabled: true, trigger: { type: "event", event: type } }],
    dispatch: async (id, event, data) => {
      assert.equal(local.musicAutomationOrigin(), true);
      seen.push([id, event, data.origin_id]);
      await Promise.resolve();
      local.observeMusic(owner, type, { origin_id: randomUUID() });
    },
  });
  const first = { origin_id: randomUUID() };
  local.observeMusic(owner, type, first);
  local.setActive(true);
  local.observeMusic("200", type, first);
  local.observeMusic(owner, type, first);
  local.observeMusic(owner, type, { origin_id: randomUUID() });
  at += 2000;
  local.observeMusic(owner, type, first);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, [[owner, type, first.origin_id]]);
  assert.equal(local.musicAutomationOrigin(), false);
  local.observeMusic(owner, type, { origin_id: randomUUID() });
  assert.equal(seen.length, 2);
});
