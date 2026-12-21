const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const createWindowsMediaObserver = require("../src/capabilities/feature-platform/providers/windows-media-observer");

test(
  "Windows artwork cache refreshes a thumbnail that arrives after the track title",
  { skip: process.platform !== "win32" },
  () => {
    const path = require("node:path");
    const fs = require("node:fs"),
      os = require("node:os"),
      run = require("node:child_process").execFileSync;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "groby-art-"));
    try {
      const exe = path.join(dir, "check.exe");
      run(
        path.join(process.env.WINDIR, "Microsoft.NET/Framework64/v4.0.30319/csc.exe"),
        ["/nologo", "/out:" + exe, path.join(__dirname, "support/windows-media-artwork-cache.cs")],
        { windowsHide: true },
      );
      run(exe, [path.resolve(__dirname, "../Groby's Deck.exe")], {
        windowsHide: true,
        timeout: 15000,
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);

function fakeProcess(pid) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => {
    queueMicrotask(() => child.emit("exit", 0));
    return true;
  };
  return child;
}
test("automatic observation changes native providers, clears missing sessions, and recovers after an unexpected exit", async () => {
  const children = [],
    queue = require("../features/song-request/dist/domain").createSongQueue();
  const observer = createWindowsMediaObserver({
    supported: true,
    provider: "auto",
    spawn: () => {
      const child = fakeProcess(children.length + 1);
      children.push(child);
      return child;
    },
    onSnapshot: async (snapshot) => queue.observe(snapshot),
  });
  const emit = async (source, available = true) => {
    children
      .at(-1)
      .stdout.write(
        JSON.stringify({ schemaVersion: 2, source, available, title: "Track", status: "Playing" }) +
          "\n",
      );
    await new Promise((r) => setImmediate(r));
  };
  try {
    observer.start();
    await emit("TIDAL.Desktop");
    assert.equal(queue.playbackStatus().primary.provider, "tidal");
    await emit("Spotify.exe");
    assert.equal(queue.playbackStatus().primary.provider, "spotify");
    assert.equal(queue.playbackStatus().observed.length, 1);
    await emit("auto", false);
    assert.equal(queue.playbackStatus().primary, null);
    children.at(-1).emit("exit", 1);
    await new Promise((r) => setTimeout(r, 650));
    assert.equal(children.length, 2);
    await emit("AppleMusic.exe");
    assert.equal(queue.playbackStatus().primary.provider, "apple-music");
    await observer.stop();
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(children.length, 2);
  } finally {
    await observer.stop();
  }
});
test("Automatic drops stale observations but a paused heartbeat keeps the actual track available", () => {
  let time = 100000;
  const queue = require("../features/song-request/dist/domain").createSongQueue({
    now: () => time,
  });
  const track = {
    provider: "tidal",
    sourceId: "TIDAL.Desktop",
    available: true,
    title: "Paused track",
    status: "paused",
  };
  queue.observe(track);
  time += 16000;
  assert.equal(queue.playbackStatus().primary, null);
  queue.observe(track);
  assert.equal(queue.playbackStatus().primary.title, "Paused track");
  queue.configurePlaybackSource({ source: "spotify" });
  queue.observe(track);
  assert.equal(queue.playbackStatus().primary, null, "manual source remains locked");
});

test("Windows media observer preserves Unicode and can switch providers without restarting Groby’s Deck", async () => {
  const children = [];
  const calls = [];
  const observed = [];
  const observer = createWindowsMediaObserver({
    supported: true,
    provider: "tidal",
    spawn(command, args, options) {
      calls.push({ command, args, options });
      const child = fakeProcess(1000 + children.length);
      children.push(child);
      return child;
    },
    async onSnapshot(snapshot) {
      observed.push(snapshot);
      return { ok: true };
    },
  });

  assert.equal(observer.start().lifecycle, "active");
  assert.deepEqual(calls[0].args.slice(-2), ["tidal", "observe"]);
  assert.equal(calls[0].options.windowsHide, true);
  children[0].stdout.write(
    `${JSON.stringify({ schemaVersion: 2, available: true, source: "TIDAL.Desktop", title: "美波 - カワキヲアメク", artist: "美波", album: "カワキヲアメク", status: "Playing", positionMs: 1234, durationMs: 250000, observedAt: 123456 })}\n`,
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(observed[0].title, "美波 - カワキヲアメク");
  assert.deepEqual(observed[0].artists, ["美波"]);

  const switched = await observer.control({
    action: "select",
    provider: "spotify",
  });
  assert.equal(switched.lifecycle, "active");
  assert.equal(switched.selectedProvider, "spotify");
  assert.deepEqual(calls[1].args.slice(-2), ["spotify", "observe"]);
  await observer.stop();
  assert.equal(observer.status().lifecycle, "stopped");
});

test("Windows media observer rejects mismatched source applications and unsupported providers", async () => {
  const child = fakeProcess(2000);
  const observed = [];
  const observer = createWindowsMediaObserver({
    supported: true,
    provider: "spotify",
    spawn: () => child,
    onSnapshot: async (snapshot) => {
      observed.push(snapshot);
      return { ok: true };
    },
  });
  observer.start();
  child.stdout.write(
    `${JSON.stringify({ schemaVersion: 2, available: true, source: "Unrelated.Player", title: "Wrong source" })}\n`,
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(observed.length, 0);
  assert.equal(observer.status().counters.malformed, 1);
  assert.equal(
    (await observer.control({ action: "select", provider: "unknown" })).error,
    "media_provider_invalid",
  );
  await observer.stop();
});

test("Windows artwork is bounded local JPEG data and survives into the selected playback card", () => {
  const normalize = createWindowsMediaObserver.normalizeMediaSnapshot;
  const image = "data:image/jpeg;base64,/9j/YWJj";
  const snapshot = {
    schemaVersion: 2,
    available: true,
    source: "TIDAL.Desktop",
    title: "Current",
    artist: "Artist",
    album: "Album",
    artworkUrl: image,
    status: "Paused",
    durationMs: 180000,
    positionMs: 42000,
  };
  const safe = normalize(snapshot, "tidal");
  assert.equal(safe.artworkUrl, image);
  for (const artworkUrl of [
    "https://untrusted.example/image.jpg",
    "data:image/svg+xml,<svg/>",
    image + "a".repeat(12288),
  ])
    assert.equal(normalize({ ...snapshot, artworkUrl }, "tidal").artworkUrl, "");
  const queue = require("../features/song-request/dist/domain").createSongQueue();
  queue.configurePlaybackSource({ source: "tidal" });
  queue.observe(safe);
  const playback = queue.playbackStatus();
  assert.equal(playback.primary.artworkUrl, image);
  assert.equal(playback.primary.album, "Album");
  assert.equal(
    playback.observed[0].artworkUrl,
    undefined,
    "large artwork is sent once in primary, not duplicated across observations",
  );
});

test("a corrected cover for the same song is forwarded into playback state", async () => {
  const child = fakeProcess(3000),
    queue = require("../features/song-request/dist/domain").createSongQueue();
  queue.configurePlaybackSource({ source: "tidal" });
  const observer = createWindowsMediaObserver({
    supported: true,
    spawn: () => child,
    onSnapshot: async (snapshot) => queue.observe(snapshot),
  });
  const snapshot = {
    schemaVersion: 2,
    available: true,
    source: "TIDAL.Desktop",
    title: "New song",
    artist: "Artist",
    album: "New album",
    status: "Playing",
  };
  observer.start();
  try {
    for (const artworkUrl of [
      "data:image/jpeg;base64,/9j/YWJj",
      "data:image/jpeg;base64,/9j/ZGVm",
    ]) {
      child.stdout.write(JSON.stringify({ ...snapshot, artworkUrl }) + "\n");
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(queue.playbackStatus().primary.artworkUrl, artworkUrl);
      assert.equal(queue.playbackStatus().primary.title, "New song");
    }
  } finally {
    await observer.stop();
  }
});
test("SoundCloud playlist artwork survives portable normalization without accepting arbitrary image hosts", () => {
  const { normalizeTrack } = require("../features/song-request/dist/portable-track");
  const original = {
    provider: "soundcloud",
    providerItemId: "293",
    title: "Track",
    artworkUrl: "https://i1.sndcdn.com/artworks-test-large.jpg",
  };
  assert.equal(normalizeTrack(normalizeTrack(original)).candidate.artworkUrl, original.artworkUrl);
  for (const artworkUrl of [
    "https://i1.sndcdn.com.evil.example/image.jpg",
    "https://user:password@i1.sndcdn.com/image.jpg",
    "data:image/svg+xml,evil",
  ])
    assert.equal(normalizeTrack({ ...original, artworkUrl }).candidate.artworkUrl, undefined);
});

test("media playback targets one provider and cancels bounded commands on shutdown", async () => {
  const children = [],
    calls = [];
  const control = require("../src/capabilities/feature-platform/providers/windows-media-playback")({
    supported: true,
    mediaHost: "test-host",
    spawn: (exe, args, options) => {
      calls.push({ exe, args, options });
      const child = fakeProcess(123);
      children.push(child);
      return child;
    },
  });
  assert.equal((await control({ provider: "unknown", action: "pause" })).ok, false);
  assert.equal(calls.length, 0);
  const first = control({ provider: "tidal", action: "pause" });
  assert.equal(
    (await control({ provider: "spotify", action: "resume" })).error,
    "media_control_busy",
  );
  assert.ok(calls[0].args.includes("tidal"));
  assert.equal(calls[0].options.windowsHide, true);
  children[0].stdout.write(JSON.stringify({ ok: true }));
  children[0].emit("close", 0);
  assert.equal((await first).accepted, true);
  const second = control({ provider: "tidal", action: "resume" });
  control.close();
  assert.equal((await second).error, "media_control_stopped");
  for (const action of ["next", "previous"]) {
    const operation = control({ provider: "tidal", action });
    assert(calls.at(-1).args.includes(action));
    children.at(-1).stdout.write(JSON.stringify({ ok: true }));
    children.at(-1).emit("close", 0);
    assert.equal((await operation).accepted, true);
  }
});

test("retired observer pipes and delayed clears cannot publish after a restart", async (t) => {
  const workers = [],
    seen = [];
  let release;
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  const observer = createWindowsMediaObserver({
    supported: true,
    provider: "auto",
    spawn: () => {
      const child = fakeProcess(workers.length + 1);
      workers.push(child);
      return child;
    },
    onSnapshot: async (data) => {
      seen.push(data.title || "clear");
      if (!data.available) await delayed;
      return { ok: true };
    },
  });
  t.after(() => observer.stop());
  const emit = async (worker, title, source = "Spotify.exe") => {
    worker.stdout.write(
      JSON.stringify({ schemaVersion: 2, source, available: true, title, status: "Playing" }) +
        "\n",
    );
    await new Promise((resolve) => setImmediate(resolve));
  };
  observer.start();
  await emit(workers[0], "old");
  await emit(workers[0], "cancelled", "TIDAL.Desktop");
  await observer.stop();
  await emit(workers[0], "late");
  observer.start();
  await emit(workers[1], "new");
  release();
  await emit(workers[0], "retired");
  assert.deepEqual(seen, ["old", "clear", "new"]);
});

test("native commands share one observer, correlate replies and never replay uncertain skips", async () => {
  const workers = [];
  const observer = createWindowsMediaObserver({
    supported: true,
    mediaHost: "test-host",
    spawn(exe, args) {
      assert.equal(exe, "test-host");
      assert.equal(args[2], "observe");
      const child = fakeProcess(51 + workers.length);
      child.stdin = new PassThrough();
      workers.push(child);
      return child;
    },
  });
  observer.start();
  const child = workers[0];
  child.stdout.write('{"type":"controlReady"}\n');
  const next = () => observer.control({ provider: "spotify", action: "next" });
  const first = next();
  assert.equal(child.stdin.read().toString(), "1:spotify:next\n");
  assert.equal((await next()).error, "media_control_busy");
  child.stdout.write(
    '{"type":"controlReply","id":"0","ok":false}\n{"type":"controlReply","id":"1","ok":true}\n',
  );
  assert.deepEqual(await first, { ok: true, accepted: true });
  const second = next();
  child.stdout.write('{"type":"controlReply","id":"1","ok":true}\n');
  await observer.control({ action: "select", provider: "tidal" });
  assert.equal((await second).error, "media_control_stopped");
  assert.equal(workers.length, 2);
  assert.equal(workers[1].stdin.read(), null);
  await observer.stop();
});

test("a native startup failure retries the same reader without replaying commands", async () => {
  const started = [];
  const observer = createWindowsMediaObserver({
    supported: true,
    mediaHost: "test-host",
    spawn(file) {
      const child = fakeProcess(51 + started.length);
      started.push({ file, child });
      return child;
    },
  });
  observer.start();
  started[0].child.emit("exit", 1);
  observer.start();
  assert.deepEqual(
    started.map((item) => item.file),
    ["test-host", "test-host"],
  );
  await observer.stop();
});
