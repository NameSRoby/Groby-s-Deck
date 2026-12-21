const test = require("node:test"),
  assert = require("node:assert/strict");
const review = require("../features/song-request/dist/playlist-transfer-review");
const catalog = require("../features/song-request/dist/playlist-transfer-catalog");
const choice = (score, extra = {}) => ({
  score,
  providerItemId: String(score),
  ...extra,
});

test("ordinary review pages only read displayed rows and preserve independent row objects", () => {
  const rows = Array.from({ length: 10000 }, (_, index) => ({
    title: String(index),
  }));
  let reads = 0;
  const observed = new Proxy(rows, {
    get(target, property, receiver) {
      if (/^\d+$/.test(String(property))) reads++;
      return Reflect.get(target, property, receiver);
    },
  });
  const result = review.page(observed, { offset: 9996 });
  assert.deepEqual(
    result.rows.map((row) => row.index),
    [9996, 9997, 9998, 9999],
  );
  assert.equal(reads, 4);
  assert.deepEqual(result.page, { offset: 9996, total: 10000, hasMore: false });
  result.rows[0].title = "edited page";
  assert.equal(rows[9996].title, "9996");
  assert.equal(review.page(rows, { offset: 10001 }).rows.length, 0);
  assert.equal(review.page(rows, { offset: 2.9 }).rows[0].index, 2);
});
test("percentage selection preserves manual choices and rejects different recording versions", () => {
  const rows = [50, 60, 70, 95].map((score) => ({
    choices: [choice(score)],
    include: true,
  }));
  rows.push({ choices: [choice(99)], manuallyReviewed: true, selected: null });
  rows.push({ choices: [choice(100, { autoSelectable: false })] });
  review.accept(rows, 60);
  assert.deepEqual(
    rows.map((row) => row.selected?.score || null),
    [null, 60, 70, 95, null, null],
  );
  rows[1].manuallyReviewed = true;
  review.accept(rows, 70);
  assert.deepEqual(
    rows.map((row) => row.selected?.score || null),
    [null, 60, 70, 95, null, null],
  );
  review.accept(rows, 50);
  assert.equal(rows[0].selected.score, 50);
  for (const value of [49, 101, 60.5])
    assert.throws(() => review.accept(rows, value), /threshold_invalid/);
});
test("weakest-first and filtered review retain original row identities for edits", () => {
  const rows = [
    { choices: [choice(95)], selected: choice(95) },
    { choices: [] },
    { choices: [choice(60)] },
    { choices: [choice(70)], selected: choice(70) },
  ];
  assert.deepEqual(
    review.page(rows, { review: "weakest" }).rows.map((row) => row.index),
    [1, 2, 3, 0],
  );
  assert.deepEqual(
    review.page(rows, { review: "needs_review", threshold: 80 }).rows.map((row) => row.index),
    [1, 2, 3],
  );
  assert.deepEqual(
    review.page(rows, { review: "unmatched" }).rows.map((row) => row.index),
    [1],
  );
});
test("adaptive SoundCloud fallback compares title search results against the original artist query", async () => {
  const calls = [],
    source = {
      provider: "tidal",
      providerItemId: "1",
      title: "Song",
      artists: ["Artist"],
      durationMs: 180000,
    };
  const match = catalog({
    callCapability: async (capability, method, input) => {
      calls.push(input);
      if (calls.length === 1) return { ok: false, reason: "soundcloud_no_eligible_match" };
      return {
        ok: true,
        candidates: [
          {
            ...source,
            provider: "soundcloud",
            providerItemId: "2",
            matchConfidence: 90,
          },
        ],
      };
    },
  });
  const result = await match(source, "soundcloud");
  assert.equal(result.choices[0].providerItemId, "2");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].query, "Song");
  assert.equal(calls[1].matchQuery, "Artist Song");
  calls.length = 0;
  await match(source, "soundcloud", false);
  assert.equal(calls.length, 1);
});
test("adaptive matching respects catalog backoff without issuing extra searches", async () => {
  let calls = 0;
  const match = catalog({
    callCapability: async () => {
      calls++;
      return {
        ok: false,
        reason: "soundcloud_search_rate_limited",
        rateLimitSource: "local",
        retryAfterMs: 15000,
      };
    },
  });
  const result = await match({ title: "Song", artists: ["Artist"] }, "soundcloud");
  assert.equal(result.error, "soundcloud_search_rate_limited");
  assert.equal(calls, 1);
  assert.equal(result.retryAfterMs, 15000);
  assert.equal(result.rateLimitSource, "local");
});

test("transfers use the advertised retry time and clear stale waiting status after an unmatched row", async () => {
  const step = require("../features/song-request/dist/playlist-transfer-match-step");
  const job = { processed: 0, target: "soundcloud" },
    rows = [{ track: { candidate: { title: "Song" } } }];
  let result = {
    ok: false,
    error: "soundcloud_search_rate_limited",
    rateLimitSource: "local",
    retryAfterMs: 1500,
  };
  const context = {
    job,
    rows,
    match: async () => result,
    store: { page: async () => {} },
    save: async () => {},
  };
  const before = Date.now();
  await step(context);
  assert.ok(job.retryAt >= before + 1500 && job.retryAt <= Date.now() + 1500);
  assert.equal(job.processed, 0);
  assert.equal(job.rateLimitSource, "local");
  result = { ok: false, error: "soundcloud_no_eligible_match" };
  await step(context);
  assert.equal(job.processed, 1);
  assert.equal(job.retryAt, 0);
  assert.equal(job.error, "");
  assert.equal(job.rateLimitSource, "");
});

test("loaded playlist CSV export preserves repeats and order, skips excluded rows, and rejects changed or busy jobs", () => {
  const source = require("../features/song-request/dist/playlist-export-source");
  const page = require("../features/song-request/dist/playlist-transfer-export-page");
  const track = (id) => ({
    candidate: {
      provider: "tidal",
      providerItemId: id,
      title: "Song " + id,
      artists: ["Artist"],
    },
  });
  const rows = [
    { track: track("1") },
    { track: track("2"), include: false },
    { track: track("1") },
  ];
  const job = { id: "job", state: "review", name: "Source", revision: 7 };
  const args = {
    library: { get: () => null },
    job,
    rows,
    input: { jobId: "job", action: "export_csv" },
    offset: 0,
  };
  assert.deepEqual(
    source(args).tracks.map((row) => row.candidate.providerItemId),
    ["1", "1"],
  );
  assert.equal(page(args).count, 2);
  assert.equal((page(args).csv.match(/Song 1/g) || []).length, 2);
  assert.throws(() => source({ ...args, input: { jobId: "other" } }), /transfer_changed/);
  assert.throws(() => source({ ...args, job: { ...job, state: "matching" } }), /transfer_busy/);
  assert.throws(
    () => page({ ...args, input: { ...args.input, revision: 6 } }),
    /playlist_changed_export_again/,
  );
});

test("review counts and sorting are reused only for unchanged rows and filters", () => {
  const view = review.createView();
  let reads = 0;
  const rows = Array.from({ length: 10 }, (_, i) => ({
    track: {},
    choices: [],
    selected: choice(90 + i),
  }));
  const observed = new Proxy(rows, {
    get(target, key, receiver) {
      if (/^\d+$/.test(String(key))) reads++;
      return Reflect.get(target, key, receiver);
    },
  });
  assert.equal(view(observed, 1, { review: "weakest" }).selected, 10);
  reads = 0;
  const next = view(observed, 1, { review: "weakest", offset: 5 });
  assert.equal(reads, 5);
  assert.deepEqual(
    next.rows.map((r) => r.index),
    [5, 6, 7, 8, 9],
  );
  assert.equal(view(observed, 1, { review: "needs_review", threshold: 92 }).page.total, 2);
  assert.equal(view(observed, 1, { review: "needs_review", threshold: 97 }).page.total, 7);
  rows[9].selected = null;
  rows[9].include = false;
  const changed = view(observed, 2, { review: "needs_review", threshold: 97 });
  assert.equal(changed.rows[0].index, 9);
  assert.equal(changed.selected, 9);
  assert.equal(changed.valid, 9);
  assert.equal(view([], 2, {}).valid, 0);
});
test("destination verification rejects truncated totals, wrong order and stalled cursors", async () => {
  for (const reply of [
    { tracks: [{ providerItemId: "a" }, { providerItemId: "b" }], total: 3 },
    { tracks: [{ providerItemId: "b" }, { providerItemId: "a" }], total: 2 },
    { tracks: [], cursor: "again" },
  ]) {
    const job = {
      target: "spotify",
      targetLocked: true,
      destinationId: "id",
      written: 2,
      state: "writing",
    };
    const rows = ["a", "b"].map((providerItemId) => ({ selected: { providerItemId } }));
    let calls = 0;
    const writer = require("../features/song-request/dist/playlist-transfer-writer")({
      get: () => ({ job, rows }),
      save: async () => assert.fail("invalid result marked complete"),
      provider: async () => {
        calls++;
        return { ok: true, ...reply };
      },
    });
    await assert.rejects(writer.step(), /reconcile_required/);
    assert.equal(calls, 1);
    assert.equal(job.verified, undefined);
  }
});
test("locked writes retain only one plan across batches and verify duplicate IDs in order", async () => {
  const job = {
    target: "spotify",
    targetLocked: true,
    destinationId: "id",
    written: 0,
    state: "writing",
  };
  let reads = 0;
  const ids = Array.from({ length: 30 }, (_, i) => String(i % 3));
  const rows = ids.map((providerItemId) => ({
    get selected() {
      reads++;
      return { providerItemId };
    },
  }));
  const sent = [];
  const writer = require("../features/song-request/dist/playlist-transfer-writer")({
    get: () => ({ job, rows }),
    save: async () => {},
    provider: async (request) => {
      if (request.action === "append") {
        sent.push(...request.ids);
        return { ok: true };
      }
      return {
        ok: true,
        total: 30,
        tracks: (request.cursor ? sent.slice(20) : sent.slice(0, 20)).map((providerItemId) => ({
          providerItemId,
        })),
        cursor: request.cursor ? "" : "20",
      };
    },
  });
  await writer.step();
  await writer.step();
  await writer.step();
  assert.equal(reads, 30);
  assert.deepEqual(sent, ids);
  assert.equal(job.verified, true);
});

test("a create reply without a destination keeps intent and never appends", async () => {
  const job = { id: "test-job", target: "tidal", destinationId: "", intent: "", written: 0 };
  const calls = [],
    saved = [];
  const writer = require("../features/song-request/dist/playlist-transfer-writer")({
    get: () => ({ job, rows: [{ selected: { providerItemId: "1" } }] }),
    save: async () => saved.push(job.intent),
    provider: async (request) => {
      calls.push(request.action);
      return { ok: true };
    },
  });
  await assert.rejects(writer.step(), /tidal_playlist_write_uncertain/);
  assert.deepEqual(calls, ["create"]);
  assert.deepEqual(saved, ["create"]);
  assert.equal(job.intent, "create");
  assert.equal(job.destinationId, "");
});
test("reconciliation cannot claim an append that was never attempted", async () => {
  const job = {
    id: "test-job",
    target: "spotify",
    destinationId: "",
    intent: "create",
    written: 0,
  };
  const writer = require("../features/song-request/dist/playlist-transfer-writer")({
    get: () => ({ job, rows: [{ selected: { providerItemId: "1" } }] }),
    save: async () => assert.fail("incorrect destination accepted"),
    provider: async () => ({ ok: true, tracks: [{ providerItemId: "1" }], total: 1 }),
  });
  await assert.rejects(writer.reconcile("other"), /spotify_playlist_reconcile_required/);
  assert.equal(job.destinationId, "");
  assert.equal(job.written, 0);
});
test("multi-page cursor cycles stop before a page can be consumed twice", async () => {
  for (const creating of [true, false]) {
    const job = {
      id: "test-job",
      target: "tidal",
      destinationId: creating ? "" : "dest",
      written: creating ? 0 : 4,
      intent: creating ? "create" : "append",
    };
    const rows = Array.from({ length: 4 }, () => ({ selected: { providerItemId: "1" } }));
    const seen = [];
    const writer = require("../features/song-request/dist/playlist-transfer-writer")({
      get: () => ({ job, rows }),
      save: async () => assert.fail("invalid result marked complete"),
      provider: async ({ cursor }) => {
        seen.push(cursor);
        return {
          ok: true,
          playlists: [],
          tracks: [{ providerItemId: "1" }],
          cursor: cursor === "a" ? "b" : "a",
        };
      },
    });
    await assert.rejects(writer.reconcile(), /tidal_playlist_reconcile_required/);
    assert.deepEqual(seen, ["", "a", "b"]);
  }
});
