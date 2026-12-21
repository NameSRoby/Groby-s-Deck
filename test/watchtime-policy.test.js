const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-watchtime-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "community.json"),
    store = require("../src/domains/twitch/community-store")(file),
    followers = new Set(["follower", "subscriber"]),
    subscribers = new Set(["2"]),
    calls = [];
  let now = Date.UTC(2026, 0, 1);
  const provider = {
    status: () => ({ userId: "123", scopes: ["channel:read:subscriptions"] }),
    followAge: async ({ login }) => {
      calls.push(login);
      return { ok: true, followedAt: followers.has(login) ? "2025-01-01" : null };
    },
    subscriberStatus: async ({ userIds }) => ({
      ok: true,
      ids: userIds.filter((id) => subscribers.has(id)),
    }),
  };
  const policy = require("../src/domains/twitch/watchtime-policy")({
    store,
    getProvider: () => provider,
    now: () => now,
  });
  const users = [
    { id: "1", login: "follower" },
    { id: "2", login: "subscriber" },
    { id: "3", login: "stranger" },
  ];
  return {
    policy,
    store,
    file,
    followers,
    subscribers,
    users,
    calls,
    advance: (ms) => (now += ms),
    setNow: (value) => (now = value),
  };
}
test("only verified followers create records, negative results remain memory-only, and confirmed unfollows erase records", async (t) => {
  const f = fixture(t);
  assert.deepEqual([...(await f.policy.sample(f.users))], ["follower", "subscriber"]);
  assert.equal(f.store.peek("123", "stranger"), null);
  assert.doesNotMatch(fs.readFileSync(f.file, "utf8"), /stranger/);
  const count = f.calls.length;
  await f.policy.sample(f.users);
  assert.equal(f.calls.length, count);
  f.followers.delete("follower");
  f.advance(1800001);
  await f.policy.sample(f.users);
  assert.equal(f.store.peek("123", "follower"), null);
});
test("past-subscriber mode remembers verified history after expiry and never promotes a raid into a size heuristic", async (t) => {
  const f = fixture(t);
  f.policy.settings({ mode: "subscribed-followers" });
  assert.deepEqual([...(await f.policy.sample(f.users))], ["subscriber"]);
  assert.equal(f.store.peek("123", "follower"), null);
  f.subscribers.clear();
  f.advance(1800001);
  assert.deepEqual([...(await f.policy.sample(f.users))], ["subscriber"]);
  assert.equal(f.policy.settings().mode, "subscribed-followers");
});
test("inactive history survives years below the storage cap and keeps unrelated quotes", async (t) => {
  const f = fixture(t);
  await f.policy.sample(f.users);
  f.store.credit("123", "follower", 10);
  f.store.quote("123", "add", "A retained quote", "author", 0);
  f.setNow(Date.UTC(2036, 7, 1));
  f.policy.maintenance();
  assert.equal(f.store.peek("123", "follower").minutes, 10);
  assert.equal(f.store.peek("123", "subscriber").everSubscribed, true);
  assert.equal(f.policy.settings().storage.limitBytes, 8 * 1024 ** 3);
  assert.equal(f.store.account("123").quotes.length, 1);
});
test("large unknown audiences use a fixed verification budget and never persist unverified people", async (t) => {
  const f = fixture(t);
  const users = Array.from({ length: 10000 }, (_, i) => ({
    id: String(i + 10),
    login: "person" + i,
  }));
  assert.equal((await f.policy.sample(users)).size, 0);
  assert.equal(f.calls.length, 200);
  assert.equal(f.store.count("123"), 0);
});

test("capacity eviction removes oldest users across accounts, preserves current users and quotes, and migration survives restart", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-history-cap-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "community.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      accounts: {
        123: {
          viewers: { legacy: { minutes: 400, points: 40, lastActiveAt: 1 } },
          quotes: [{ text: "Protected quote" }],
          imports: [],
        },
      },
    }),
  );
  let store = require("../src/domains/twitch/community-store")(file, { limitBytes: 131072 });
  assert.equal(store.peek("123", "legacy").minutes, 400);
  store.flush();
  assert.equal(JSON.parse(fs.readFileSync(file)).accounts["123"].viewers, undefined);
  for (let i = 0; i < 600; i++) {
    store.touch(i < 300 ? "123" : "456", "user" + i, 100 + i, true);
    store.credit(i < 300 ? "123" : "456", "user" + i, 10);
  }
  store.flush();
  assert.equal(store.peek("123", "legacy"), null);
  assert.equal(store.peek("123", "user0"), null);
  assert.equal(store.peek("456", "user599").minutes, 10);
  assert.ok(store.count("123") + store.count("456") < 600);
  assert.ok(store.storageBudget().usedBytes <= 131072);
  assert.equal(store.account("123").quotes[0].text, "Protected quote");
  store = require("../src/domains/twitch/community-store")(file, { limitBytes: 131072 });
  assert.equal(store.peek("456", "user599").minutes, 10);
  assert.equal(store.peek("123", "legacy"), null);
});

test("repeated samples leave quote metadata alone and remove a verified non-follower once", async (t) => {
  const f = fixture(t);
  f.store.quote("123", "add", "Keep this quote", "host", 1);
  const rename = t.mock.method(fs, "renameSync");
  const forget = t.mock.method(f.store, "forget");
  await f.policy.sample(f.users);
  await f.policy.sample(f.users);
  f.store.credit("123", "subscriber", 10);
  f.store.flush();
  assert.equal(forget.mock.callCount(), 1);
  assert.equal(rename.mock.calls.filter(({ arguments: args }) => args[1] === f.file).length, 0);
  const fresh = require("../src/domains/twitch/community-store")(f.file);
  assert.equal(fresh.peek("123", "subscriber").points, 10);
  assert.equal(fresh.account("123").quotes[0].text, "Keep this quote");
});

test("viewer imports validate the right metric before making any change and preserve existing balances", (t) => {
  const { store, file } = fixture(t);
  store.credit("123", "alice", 20);
  store.flush();
  for (const input of [
    { watchtime: [{ username: "alice", points: 50 }] },
    { points: [{ username: "alice", minutes: 1, points: -20 }] },
    { points: [{ username: "alice", minutes: 50 }] },
    { watchtime: [{ username: "alice", minutes: 5 }], points: [{ username: "bob", minutes: 1 }] },
  ]) {
    for (const apply of [false, true])
      assert.throws(() => store.import({ owner: "123", ...input }, apply), /Invalid viewer/);
  }
  assert.equal(store.peek("123", "alice").importedMinutes, 0);
  const reopened = require("../src/domains/twitch/community-store")(file);
  reopened.import(
    {
      owner: "123",
      watchtime: [
        { username: "ALICE", minutes: 55 },
        { username: "alice", minutes: 40 },
      ],
      points: [{ username: "Alice", points: 90 }],
    },
    true,
  );
  const row = require("../src/domains/twitch/community-store")(file).peek("123", "alice");
  assert.deepEqual(
    [row.minutes, row.points, row.importedMinutes, row.importedPoints],
    [20, 20, 55, 90],
  );
});

test("audience rotation prioritizes known subscribers and bounds new checks without copying the audience", async (t) => {
  const f = fixture(t);
  f.store.touch("123", "subscriber", 1, true);
  f.store.flush();
  const users = Array.from({ length: 401 }, (_, i) => ({
    id: String(i + 10),
    login: "person" + i,
  }));
  users.push(f.users[1]);
  for (const method of ["map", "slice", "concat", "filter"])
    users[method] = () => assert.fail("copied whole audience");
  assert.deepEqual([...(await f.policy.sample(users))], ["subscriber"]);
  assert.equal(f.calls[0], "subscriber");
  assert.equal(f.calls.length, 200);
  assert.deepEqual([...(await f.policy.sample(users))], ["subscriber"]);
  assert.equal(f.calls[200], "person200");
  assert.equal(f.calls.length, 400);
});

test("legacy viewer migration keeps newer balances when interrupted before JSON cleanup", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-migration-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "community.json"),
    open = require("../src/domains/twitch/community-store");
  const original = open(file);
  original.viewer("42", "alice").points = 50;
  original.flush();
  fs.writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      accounts: {
        42: {
          viewers: { alice: { points: 1 }, bob: { points: 12, minutes: 32 } },
          quotes: [],
          imports: ["saved"],
        },
      },
    }),
  );
  const resumed = open(file);
  resumed.flush();
  assert.equal(resumed.peek("42", "alice").points, 50);
  assert.equal(resumed.peek("42", "bob").minutes, 32);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).accounts["42"], {
    quotes: [],
    imports: ["saved"],
  });
  resumed.import(
    {
      owner: "42",
      points: [{ username: "bob", points: 8 }],
      watchtime: [{ username: "bob", minutes: 9 }],
    },
    true,
  );
  resumed.credit("42", "alice", 10);
  resumed.flush();
  assert.equal(open(file).peek("42", "alice").points, 60);
  const reopened = open(file).peek("42", "bob");
  assert.equal(reopened.importedMinutes, 9);
  assert.equal(reopened.importedPoints, 8);
  assert.equal(reopened.points, 12);
});

test("large samples use bounded SQLite sessions and preserve all credits and subscriptions", async (t) => {
  const f = fixture(t);
  const users = Array.from({ length: 1000 }, (_, i) => ({
    login: "viewer" + i,
    id: String(i + 10),
  }));
  for (const { login } of users) f.followers.add(login);
  f.subscribers.add("1009");
  f.store.import(
    { owner: "123", points: users.map((row) => ({ username: row.login, points: 3 })) },
    true,
  );
  const close = t.mock.method(require("node:sqlite").DatabaseSync.prototype, "close");
  for (let i = 1; i <= 5; i++) {
    close.mock.resetCalls();
    const accepted = await f.policy.sample(
      users,
      () => true,
      (logins) => {
        for (const login of logins) f.store.credit("123", login, 10);
      },
    );
    assert.equal(accepted.size, i * 200);
    assert.ok(close.mock.callCount() <= 3, "sample reopened SQLite per viewer");
  }
  const fresh = require("../src/domains/twitch/community-store")(f.file);
  assert.equal(fresh.count("123"), 1000);
  assert.equal(fresh.peek("123", "viewer0").points, 50);
  assert.equal(fresh.peek("123", "viewer999").points, 10);
  assert.equal(fresh.peek("123", "viewer999").importedPoints, 3);
  assert.equal(fresh.peek("123", "viewer999").everSubscribed, true);
  f.followers.clear();
  f.advance(1800001);
  close.mock.resetCalls();
  assert.equal((await f.policy.sample(users)).size, 0);
  assert.ok(close.mock.callCount() <= 2, "negative results reopened SQLite per viewer");
  assert.equal(f.store.count("123"), 800);
  assert.equal(f.store.peek("123", "viewer999"), null);
});
test("confirmed unfollows are flushed even when a later provider request fails", async (t) => {
  const f = fixture(t);
  f.store.touch("123", "one", 1, true);
  f.store.flush();
  const provider = {
    status: () => ({ userId: "123", scopes: [] }),
    followAge: async ({ login }) => {
      if (login === "one") return { ok: true, followedAt: null };
      assert.equal(f.store.peek("123", "one"), null);
      assert.equal(f.store.subscribedLogins("123", ["one"]).size, 0);
      throw Error("offline");
    },
  };
  const policy = require("../src/domains/twitch/watchtime-policy")({
    store: f.store,
    getProvider: () => provider,
  });
  await assert.rejects(policy.sample([{ login: "one" }, { login: "two" }]), /offline/);
  assert.equal(require("../src/domains/twitch/community-store")(f.file).peek("123", "one"), null);
});

test("a stale follower response cannot erase a retained subscriber after a session change", async (t) => {
  const f = fixture(t);
  f.store.touch("123", "retained", 1, true);
  f.store.flush();
  let active = true;
  const provider = {
    status: () => ({ userId: "123", scopes: [] }),
    followAge: async () => {
      active = false;
      return { ok: true, followedAt: null };
    },
  };
  const policy = require("../src/domains/twitch/watchtime-policy")({
    store: f.store,
    getProvider: () => provider,
  });
  await policy.sample([{ login: "retained", id: "1" }], () => active);
  assert.equal(f.store.peek("123", "retained").everSubscribed, true);
});
