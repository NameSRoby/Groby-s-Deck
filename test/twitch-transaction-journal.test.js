const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const createJournal = require("../src/capabilities/feature-platform/providers/twitch-transaction-journal");
const identity = {
  broadcasterId: "streamer",
  rewardId: "reward",
  redemptionId: "redemption",
};
function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-transactions-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const filename = path.join(root, "journal.json");
  return { filename, journal: createJournal({ filename, ...options }) };
}
test("a confirmed Song Request refund retains its original failure code", async (t) => {
  const { filename, journal } = fixture(t);
  journal.begin({ ...identity, songRequest: true });
  const refund = await journal.settle(
    { ...identity, status: "CANCELED", reason: "tidal_metadata_timeout" },
    async () => ({ ok: true, status: "CANCELED" }),
  );
  assert.equal(refund.refunded, true);
  const recorded = createJournal({ filename }).song(identity.broadcasterId, identity.redemptionId);
  assert.equal(recorded.failureCode, "tidal_metadata_timeout");
  assert.equal(recorded.observedStatus, "CANCELED");
});
test("settlement is persisted before send, concurrent duplicates share one call, and conflicts are rejected across restart", async (t) => {
  const { filename, journal } = fixture(t);
  assert.equal(journal.begin(identity).duplicate, false);
  let finish,
    sends = 0;
  const send = async (row) => {
    sends++;
    assert.equal(JSON.parse(fs.readFileSync(filename)).entries[0].desiredStatus, "FULFILLED");
    assert.equal(row.status, "FULFILLED");
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  const a = journal.settle({ ...identity, status: "FULFILLED" }, send);
  const b = journal.settle({ ...identity, status: "FULFILLED" }, send);
  assert.equal(
    (await journal.settle({ ...identity, status: "CANCELED" }, send)).error,
    "twitch_settlement_conflict",
  );
  const pendingCheckpoint = fs.readFileSync(filename);
  finish({ ok: true, status: "FULFILLED" });
  assert.equal((await a).ok, true);
  assert.equal((await b).ok, true);
  assert.equal(sends, 1);
  // Simulate interruption after the confirmed receipt committed and before pending state was replaced.
  fs.writeFileSync(filename, pendingCheckpoint);
  const restarted = createJournal({ filename });
  assert.equal(restarted.list(identity.broadcasterId).total, 0);
  assert.equal(restarted.begin(identity).duplicate, true);
  assert.equal(
    (await restarted.settle({ ...identity, status: "FULFILLED" }, send)).duplicate,
    true,
  );
  assert.equal(
    (await restarted.settle({ ...identity, status: "CANCELED" }, send)).error,
    "twitch_settlement_conflict",
  );
  assert.equal(sends, 1);
});
test("unknown send outcomes reconcile remote status before retrying the original decision", async (t) => {
  const { filename, journal } = fixture(t);
  let sends = 0;
  assert.equal(
    (
      await journal.settle({ ...identity, status: "CANCELED" }, async () => {
        sends++;
        throw new Error("lost response");
      })
    ).error,
    "twitch_settlement_review_required",
  );
  const restarted = createJournal({ filename });
  assert.equal(
    (
      await restarted.settle({ ...identity, status: "CANCELED" }, async () => {
        sends++;
      })
    ).error,
    "twitch_settlement_review_required",
  );
  assert.equal(
    (
      await restarted.reconcile(
        identity,
        async () => ({ ok: true, status: "CANCELED" }),
        async () => {
          sends++;
        },
      )
    ).ok,
    true,
  );
  assert.equal(sends, 1);
  const other = { ...identity, redemptionId: "second" };
  await restarted.settle({ ...other, status: "FULFILLED" }, async () => ({
    ok: false,
    error: "timeout",
  }));
  const result = await restarted.reconcile(
    other,
    async () => ({ ok: true, status: "UNFULFILLED" }),
    async (row) => {
      sends++;
      return { ok: true, status: row.status };
    },
  );
  assert.equal(result.status, "FULFILLED");
  assert.equal(sends, 2);
});
test("an interrupted execution requires operator choice and a conflicting remote result stays visible", async (t) => {
  const { filename, journal } = fixture(t);
  journal.begin(identity);
  const restarted = createJournal({ filename });
  let sends = 0;
  const inspect = async () => ({ ok: true, status: "UNFULFILLED" });
  const send = async (row) => {
    sends++;
    return { ok: true, status: row.status };
  };
  assert.equal(restarted.list("streamer").entries[0].phase, "review");
  assert.equal(
    (await restarted.reconcile(identity, inspect, send)).error,
    "twitch_action_outcome_review_required",
  );
  assert.equal(sends, 0);
  assert.equal(
    (await restarted.reconcile({ ...identity, status: "CANCELED" }, inspect, send)).status,
    "CANCELED",
  );
  const other = { ...identity, redemptionId: "conflict" };
  await restarted.settle({ ...other, status: "FULFILLED" }, async () => ({
    ok: false,
  }));
  assert.equal(
    (await restarted.reconcile(other, async () => ({ ok: true, status: "CANCELED" }), send)).error,
    "twitch_remote_settlement_conflict",
  );
  assert.equal(restarted.list("streamer").entries[0].desiredStatus, "FULFILLED");
});
test("corrupt journals and full unresolved capacity fail closed before output", async (t) => {
  const { filename, journal } = fixture(t, { maximum: 1 });
  journal.begin(identity);
  assert.equal(journal.begin({ ...identity, redemptionId: "extra" }).error, "twitch_journal_full");
  fs.writeFileSync(filename, "{corrupt");
  const corrupt = createJournal({ filename });
  assert.equal(corrupt.list("streamer").ok, false);
  let called = false;
  assert.equal(
    (
      await corrupt.settle({ ...identity, status: "FULFILLED" }, async () => {
        called = true;
      })
    ).error,
    "twitch_journal_unavailable",
  );
  assert.equal(called, false);
});

test("confirmed rewards roll over while durable replay protection and review paging remain available", async (t) => {
  const { filename, journal } = fixture(t, { maximum: 55 });
  let sends = 0;
  const send = async () => ({ ok: Boolean(++sends), status: "FULFILLED" });
  const first = { ...identity, redemptionId: "settled-0", status: "FULFILLED" };
  for (let i = 0; i < 61; i++)
    assert.equal((await journal.settle({ ...first, redemptionId: "settled-" + i }, send)).ok, true);
  const restarted = createJournal({ filename, maximum: 55 });
  assert.equal((await restarted.settle(first, send)).duplicate, true);
  assert.equal(sends, 61);
  for (let i = 0; i < 55; i++)
    assert.equal(restarted.begin({ ...identity, redemptionId: "review-" + i }).ok, true);
  assert.equal(restarted.list(identity.broadcasterId).entries.length, 50);
  assert.equal(restarted.list(identity.broadcasterId, 50).entries.length, 5);
});
