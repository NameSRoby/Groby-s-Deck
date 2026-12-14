const test = require("node:test"),
  assert = require("node:assert/strict");
const desktop = require("../integrations/spotify-desktop/desktop-adapter.cjs");
const official = require("../integrations/spotify-desktop/official-adapter.cjs");
const { trackUri } = require("../integrations/spotify-desktop/catalog.cjs");
const A = "spotify:track:AAAAAAAAAAAAAAAAAAAAAA",
  B = "spotify:track:BBBBBBBBBBBBBBBBBBBBBB";
const track = {
  uri: A,
  name: "Example song",
  artists: [{ name: "Artist" }],
  duration_ms: 180000,
};

test("Spotify references and shared text search stay bounded and never become an arbitrary URL proxy", async () => {
  assert.equal(
    trackUri("https://open.spotify.com/intl-pt/track/AAAAAAAAAAAAAAAAAAAAAA?si=ignored"),
    A,
  );
  for (const input of [
    "https://example.com/track/AAAAAAAAAAAAAAAAAAAAAA",
    "https://user:pass@open.spotify.com/track/AAAAAAAAAAAAAAAAAAAAAA",
    "spotify:playlist:AAAAAAAAAAAAAAAAAAAAAA",
    "file:///test",
  ])
    assert.equal(trackUri(input), "");
  const calls = [],
    client = desktop({
      CosmosAsync: {
        get: async (url) => {
          calls.push(url);
          return {
            tracks: {
              items: [track, { ...track, is_playable: false }, ...Array(20).fill(track)],
            },
          };
        },
      },
    });
  const result = await client.search("Artist & song");
  assert.equal(result.ok, true);
  assert.equal(result.candidates.length, 9);
  assert.equal(result.candidates[0].providerItemId, "AAAAAAAAAAAAAAAAAAAAAA");
  const url = new URL(calls[0]);
  assert.equal(url.origin, "https://api.spotify.com");
  assert.equal(url.searchParams.get("q"), "Artist & song");
  assert.equal(url.searchParams.get("limit"), "10");
  assert.equal((await client.search("https://example.com/private")).ok, false);
  assert.equal(calls.length, 1);
});

test("desktop queue appends serialize FIFO and remove one UID without replacing or clearing the playlist", async () => {
  const calls = [],
    queue = {
      nextTracks: [
        { uri: A, uid: "personal-copy", provider: "queue" },
        { uri: B, uid: "playlist-song", provider: "context" },
      ],
    };
  let nextId = 0;
  const client = desktop(
    {
      Queue: queue,
      addToQueue: async (rows) => {
        calls.push(rows[0].uri);
        await new Promise((resolve) => setTimeout(resolve, 5));
        queue.nextTracks.splice(queue.nextTracks.length - 1, 0, {
          ...rows[0],
          uid: "ravelink-" + ++nextId,
          provider: "queue",
        });
      },
      removeFromQueue: async (rows) => {
        assert.ok(rows[0].uid);
        queue.nextTracks = queue.nextTracks.filter((row) => row.uid !== rows[0].uid);
      },
    },
    { verifyLocalDevice: () => true },
  );
  const [first, second] = await Promise.all([client.append(A), client.append(B)]);
  assert.deepEqual(calls, [A, B]);
  assert.equal(first.delivery, "confirmed");
  assert.equal(second.delivery, "confirmed");
  assert.deepEqual(
    queue.nextTracks.map((row) => row.uid),
    ["personal-copy", first.uid, second.uid, "playlist-song"],
  );
  assert.equal((await client.remove({ uri: A, uid: first.uid })).removed, true);
  assert.ok(queue.nextTracks.some((row) => row.uid === "personal-copy"));
  assert.ok(queue.nextTracks.some((row) => row.uid === "playlist-song"));
  assert.equal((await client.remove({ uri: A })).error, "spotify_queue_entry_id_required");
  assert.equal(
    (await client.remove({ uri: B, uid: "playlist-song" })).error,
    "spotify_queue_entry_not_found",
  );
});

test("desktop confirms the supplied occurrence even with a concurrent personal copy", async () => {
  const queue = { nextTracks: [] },
    uid = "a".repeat(32);
  let writes = 0;
  const adapter = desktop(
    {
      Queue: queue,
      addToQueue: async ([track]) => {
        writes++;
        queue.nextTracks.push(
          { uri: A, uid: "personal", provider: "queue" },
          { ...track, provider: "queue" },
        );
      },
    },
    { verifyLocalDevice: () => true },
  );
  assert.equal((await adapter.append(A, { uid })).uid, uid);
  assert.equal((await adapter.append(A, { uid })).uid, uid);
  assert.equal(writes, 1);
  const personalQueue = { nextTracks: [] };
  const personalOnly = desktop(
    {
      Queue: personalQueue,
      addToQueue: async () => {
        personalQueue.nextTracks.push({ uri: A, uid: "personal-only", provider: "queue" });
      },
    },
    { verifyLocalDevice: () => true, confirmationMs: 0 },
  );
  assert.equal((await personalOnly.append(A, { uid })).error, "spotify_delivery_unconfirmed");
});

test("desktop rejects unknown devices and never retries an ambiguous native submission", async () => {
  let writes = 0;
  const api = {
    Queue: { nextTracks: [] },
    addToQueue: async () => {
      writes++;
    },
  };
  assert.equal((await desktop(api).append(A)).error, "spotify_local_device_unverified");
  assert.equal(writes, 0);
  const result = await desktop(api, { verifyLocalDevice: () => true }).append(A);
  assert.equal(result.error, "spotify_delivery_unconfirmed");
  assert.equal(result.retrySafe, false);
  assert.equal(writes, 1);
  const broken = desktop(
    {
      get Queue() {
        throw Error("Client changed");
      },
      addToQueue() {
        writes++;
      },
    },
    { verifyLocalDevice: () => true },
  );
  assert.equal((await broken.append(A)).error, "spotify_queue_shape_unavailable");
  assert.equal(writes, 1);
});

test("Spotify can confirm a UID assigned by the append acknowledgement", async () => {
  const queue = { nextTracks: [{ uri: A, uid: "personal", provider: "queue" }] };
  const client = desktop(
    {
      Queue: queue,
      addToQueue: async () => {
        queue.nextTracks.push({ uri: A, uid: "spotify-assigned", provider: "queue" });
        return { track: { uri: A, uid: "spotify-assigned" } };
      },
    },
    { verifyLocalDevice: () => true, confirmationMs: 0 },
  );
  assert.equal((await client.append(A, { uid: "requested" })).uid, "spotify-assigned");
  const delayed = desktop(
    {
      Queue: queue,
      addToQueue: async () => ({ track: { uri: A, uid: "late" } }),
    },
    { verifyLocalDevice: () => true, confirmationMs: 0 },
  );
  assert.deepEqual(await delayed.append(A, { uid: "sent" }), {
    ok: false,
    error: "spotify_delivery_unconfirmed",
    acknowledgedUid: "late",
    retrySafe: false,
  });
  const unchanged = desktop(
    {
      Queue: queue,
      addToQueue: async () => ({ track: { uri: A, uid: "personal" } }),
    },
    { verifyLocalDevice: () => true, confirmationMs: 0 },
  );
  assert.equal(
    (await unchanged.append(A, { uid: "new-request" })).error,
    "spotify_delivery_unconfirmed",
  );
});

test("Premium transport targets an explicitly chosen device and treats 204 as receipt rather than confirmation", async () => {
  const calls = [],
    client = official({
      getAccessToken: async () => "fixture-token",
      fetch: async (url, options) => {
        calls.push({ url, options });
        await new Promise((resolve) => setTimeout(resolve, 5));
        return new Response(null, { status: 204 });
      },
    });
  assert.equal((await client.append(A)).error, "spotify_device_selection_required");
  assert.equal(calls.length, 0);
  const rows = await Promise.all([client.append(A, "desktop-1"), client.append(B, "desktop-1")]);
  assert.ok(
    rows.every((row) => row.delivery === "accepted_unconfirmed" && row.retrySafe === false),
  );
  assert.deepEqual(
    calls.map((row) => new URL(row.url).searchParams.get("uri")),
    [A, B],
  );
  assert.ok(
    calls.every(
      (row) =>
        row.options.redirect === "error" && new URL(row.url).origin === "https://api.spotify.com",
    ),
  );
  assert.equal(client.capabilities.queueRemoval, false);
  assert.equal((await client.remove({ uri: A })).error, "spotify_queue_removal_unsupported");
  assert.equal(calls.length, 2);
  assert.equal(JSON.stringify(rows).includes("fixture-token"), false);
});

test("Premium transport honors Spotify backoff, contains API errors and does not replay a timed-out write", async () => {
  let time = 1000,
    calls = 0;
  const client = official({
    now: () => time,
    getAccessToken: async () => "fixture-token",
    fetch: async () => {
      calls++;
      return new Response("", {
        status: 429,
        headers: { "retry-after": "12" },
      });
    },
  });
  assert.equal((await client.search("Artist")).retryAfterMs, 12000);
  assert.equal((await client.append(A, "desktop-1")).error, "spotify_rate_limited");
  assert.equal(calls, 1);
  time += 12000;
  await client.search("Artist");
  assert.equal(calls, 2);
  const failed = official({
    getAccessToken: async () => "private-token",
    fetch: async () => {
      throw Error("private-token");
    },
  });
  const result = await failed.append(A, "desktop-1");
  assert.equal(result.error, "spotify_delivery_unconfirmed");
  assert.equal(result.retrySafe, false);
  assert.equal(JSON.stringify(result).includes("private-token"), false);
  for (const [status, error] of [
    [401, "spotify_sign_in_required"],
    [403, "spotify_account_or_app_access_required"],
  ]) {
    const denied = official({
      getAccessToken: async () => "fixture-token",
      fetch: async () => new Response("", { status }),
    });
    assert.equal((await denied.search("Artist")).error, error);
  }
});

test("desktop volume uses a bounded normalized value and requires the local device", async () => {
  const calls = [];
  const api = { Player: { setVolume: async (value) => calls.push(value) } };
  const client = desktop(api, { verifyLocalDevice: () => true });
  assert.equal((await client.control({ action: "volume", value: 40 })).ok, true);
  assert.deepEqual(calls, [0.4]);
  assert.equal((await client.control({ action: "volume", value: 101 })).ok, false);
  assert.equal(
    (
      await desktop(api, { verifyLocalDevice: () => false }).control({
        action: "volume",
        value: 50,
      })
    ).ok,
    false,
  );
  assert.deepEqual(calls, [0.4]);
});

test("favorites use current URI-based library APIs, support empty HTTP 200, and never replay uncertain writes", async () => {
  const calls = [];
  let fail = false;
  const api = official({
    getAccessToken: async () => "local-token",
    fetch: async (url, init) => {
      calls.push({ url: new URL(url), method: init.method });
      if (fail) throw Error("lost response");
      return new Response(init.method === "GET" ? "[true]" : null, { status: 200 });
    },
  });
  assert.equal((await api.favorite(A, true)).saved, true);
  assert.equal((await api.favorite(A, false)).saved, false);
  assert.equal((await api.saved(A)).saved, true);
  assert.deepEqual(
    calls.map((r) => r.method),
    ["PUT", "DELETE", "GET"],
  );
  assert.equal(calls[0].url.pathname, "/v1/me/library");
  assert.equal(calls[0].url.searchParams.get("uris"), A);
  assert.equal(calls[2].url.pathname, "/v1/me/library/contains");
  assert.equal((await api.favorite("https://attacker.invalid/private", true)).ok, false);
  assert.equal(calls.length, 3);
  fail = true;
  assert.equal((await api.favorite(A, true)).error, "spotify_delivery_unconfirmed");
  assert.equal(calls.length, 4);
});
