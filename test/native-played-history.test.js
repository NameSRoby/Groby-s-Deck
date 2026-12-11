const test = require("node:test");
const assert = require("node:assert/strict");
const history = require("../features/song-request/dist/native-played-history");
const { createPlaylistLibrary } = require("../features/song-request/dist/playlist-library");
const createDesktop = require("../features/song-request/dist/desktop-chat-responses");

for (const provider of ["tidal", "spotify"]) {
  test(provider + " archives a verified end-of-queue stop once", () => {
    const saved = [];
    const observe = history((entry, time) => saved.push([entry.candidate.providerItemId, time]));
    const receipt = { uid: "last", trackId: "123", title: "Last song", durationMs: 120000 };
    const status = { connected: true, current: { uid: receipt.uid } };
    const sample = (statusName, positionMs, observedAt) =>
      observe(
        {
          provider,
          title: receipt.title,
          status: statusName,
          positionMs,
          durationMs: receipt.durationMs,
          observedAt,
        },
        status,
        receipt,
      );
    sample("playing", 60000, 100000);
    sample("stopped", 120000, 101000);
    assert.deepEqual(saved, []);
    sample("playing", 119000, 200000);
    sample("stopped", 120000, 202000);
    sample("stopped", 120000, 203000);
    assert.deepEqual(saved, [["123", 201000]]);
  });
  test(provider + " archives a confirmed completion and excludes skips and removals", () => {
    const saved = [];
    const observe = history((entry) => saved.push(entry.candidate));
    const candidate = { providerItemId: "123", title: "Requested track", durationMs: 120000 };
    const receipt = { uid: "request", trackId: "123", ...candidate, candidate };
    const start = (positionMs) =>
      observe(
        {
          provider,
          title: candidate.title,
          status: "playing",
          durationMs: 120000,
          positionMs,
          observedAt: 100000,
        },
        { connected: true, current: { uid: "request" } },
        receipt,
      );
    const advance = (phase, moderated = false) =>
      observe(
        { provider, title: "Next track", status: "playing", observedAt: 102000 },
        { connected: true, current: { uid: "next" }, handoffs: [{ ...receipt, phase, moderated }] },
      );
    start(50000);
    advance("finished");
    start(119000);
    advance("removed");
    start(119000);
    advance("finished", true);
    assert.deepEqual(saved, []);
    start(119000);
    advance("finished");
    advance("finished");
    assert.equal(saved.length, 1);
    assert.equal(saved[0].provider, provider);
    assert.equal(saved[0].providerItemId, "123");
  });
}

test("all four providers share completion order even when desktop confirmations arrive late", async () => {
  let now = 100000;
  const library = createPlaylistLibrary({ now: () => now });
  const destination = library.ensureChatCollection().collection.id;
  library.configureHistory({ enabled: true, destinationId: destination });
  const statuses = {};
  const desktop = createDesktop({
    context: {
      callCapability: async (capability) =>
        statuses[capability.startsWith("tidal") ? "tidal" : "spotify"],
    },
    historyEnabled: () => library.status().history.enabled,
    captureCompleted: library.capturePlayed,
  });
  const managedEnd = (provider, id) =>
    library.capturePlayed({ candidate: { provider, providerItemId: id, title: provider } });
  async function nearEnd(provider, observedAt) {
    const receipt = {
      uid: provider + "-request",
      entryId: provider + "-entry",
      phase: "playing",
      trackId: "123",
      title: provider,
      durationMs: 120000,
    };
    statuses[provider] = {
      ok: true,
      connected: true,
      handoffs: [receipt],
      current: { uid: receipt.uid },
    };
    await desktop.observe({
      provider,
      title: provider,
      status: "playing",
      durationMs: 120000,
      positionMs: 119000,
      observedAt,
    });
  }
  async function advance(provider, observedAt) {
    const status = statuses[provider];
    status.current = { uid: "next" };
    status.handoffs[0].phase = "finished";
    await desktop.observe({ provider, title: "Next track", status: "playing", observedAt });
  }
  await nearEnd("tidal", 100000);
  await nearEnd("spotify", 102000);
  now = 102000;
  managedEnd("youtube", "ABCDEFGHIJK");
  now = 104000;
  managedEnd("soundcloud", "456");
  await advance("spotify", 105000);
  await advance("tidal", 106000);
  assert.deepEqual(
    library.status().tracks.map((row) => row.candidate.provider),
    ["tidal", "youtube", "spotify", "soundcloud"],
  );
  assert.deepEqual(
    library.status().tracks.map((row) => row.addedAt),
    [101000, 102000, 103000, 104000],
  );
});

test("native history processes an end observation received during a slow status read", async () => {
  const archived = [];
  let release;
  const firstStatus = new Promise((resolve) => {
    release = resolve;
  });
  const receipt = { uid: "song", trackId: "123", title: "Last" };
  const status = (phase) => ({
    ok: true,
    connected: true,
    current: { uid: receipt.uid },
    handoffs: [{ ...receipt, phase }],
  });
  let reads = 0;
  const desktop = createDesktop({
    context: {
      callCapability: () => (++reads === 1 ? firstStatus : Promise.resolve(status("finished"))),
    },
    historyEnabled: () => true,
    captureCompleted: (entry, time) => archived.push([entry.candidate.providerItemId, time]),
  });
  const sample = (status, positionMs, observedAt) =>
    desktop.observe({
      provider: "tidal",
      title: receipt.title,
      status,
      positionMs,
      durationMs: 120000,
      observedAt,
    });
  const playing = sample("playing", 119000, 100000);
  const stopped = sample("stopped", 120000, 101000);
  release(status("playing"));
  await Promise.all([playing, stopped]);
  assert.deepEqual(archived, [["123", 101000]]);
});

test("native queue views prioritize actual playback order ahead of locally waiting songs", () => {
  const vm = require("node:vm");
  const fs = require("node:fs");
  const path = require("node:path");
  const source = fs.readFileSync(
    path.join(__dirname, "../features/song-request/ui/player-queue-order.js"),
    "utf8",
  );
  const { orderPlayerQueue } = vm.runInNewContext(source + "\n({ orderPlayerQueue })");
  const ordered = orderPlayerQueue(
    [
      { id: "waiting", phase: "waiting" },
      { id: "second", phase: "appended" },
      { id: "now", receipt: { phase: "playing" } },
      { id: "first", receipt: { phase: "appended" } },
    ],
    ["first", "second"],
  );
  assert.deepEqual(
    Array.from(ordered, (row) => row.id),
    ["now", "first", "second", "waiting"],
  );
});
