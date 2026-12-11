const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const createFeatureHostRegistry = require("../src/capabilities/feature-platform/host/feature-host-registry");

for (const customTimeout of [false, true]) {
  test(
    `feature startup ${customTimeout ? "honors a shorter explicit deadline" : "allows cold initialization beyond three seconds"}`,
    { timeout: 10000 },
    async (t) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-cold-"));
      fs.mkdirSync(path.join(root, "dist"));
      fs.writeFileSync(
        path.join(root, "dist/main.js"),
        `module.exports = { activate() { return new Promise(resolve => setTimeout(resolve, ${customTimeout ? 400 : 3200})); } };\n`,
      );
      const manifest = JSON.parse(
        fs.readFileSync(
          path.join(__dirname, "../features/song-request/groby.feature.json"),
          "utf8",
        ),
      );
      const supervisor =
        require("../src/capabilities/feature-platform/host/feature-process-supervisor")({
          manifest,
          modRoot: root,
          allowUnsafeRuntime: true,
          ...(customTimeout ? { startupTimeoutMs: 100 } : {}),
        });
      t.after(async () => {
        await supervisor.stop();
        fs.rmSync(root, { recursive: true, force: true });
      });
      const started = await supervisor.start();
      assert.equal(started.lifecycle, customTimeout ? "crashed" : "active");
      if (customTimeout) assert.equal(started.lastError, "activation_timeout");
    },
  );
}

async function waitFor(check, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail("timed out waiting for feature lifecycle change");
}

test("feature host has a zero-work state when no features are installed", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-features-empty-"));
  const registry = createFeatureHostRegistry({
    featuresRoot: path.join(root, "missing"),
    runtimeRoot: path.join(root, "runtime"),
  });
  assert.deepEqual(await registry.startInstalled(), []);
  assert.equal(registry.list().total, 0);
  assert.equal(registry.list().resources.scheduled, false);
  assert.equal(fs.existsSync(path.join(root, "runtime", "state.json")), false);
  const releases = Array.from({ length: 16 }, () => registry.subscribeLifecycle(() => {}));
  assert.equal(
    registry.subscribeLifecycle(() => {}),
    null,
  );
  releases.pop()();
  const events = [];
  const release = registry.subscribeLifecycle((snapshot) => events.push(snapshot));
  await registry.discover();
  assert.equal(events.length, 1);
  assert.equal(events[0].features.length, 0);
  release();
  releases.forEach((unsubscribe) => unsubscribe());
  const streamReleases = Array.from({ length: 16 }, () => registry.subscribeStream(() => {}));
  assert.equal(
    registry.subscribeStream(() => {}),
    null,
  );
  streamReleases.pop()();
  const streamEvents = [];
  registry.subscribeStream((type, value) => streamEvents.push({ type, value }));
  await registry.discover();
  assert.equal(streamEvents[0].type, "lifecycle");
  assert.equal(streamEvents[0].value.total, 0);
  await registry.shutdown();
  assert.equal(streamEvents.at(-1).type, "close");
  assert.equal(registry.list().resources.scheduled, false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("a failed enable preference write drains the newly started worker and permits retry", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-enable-retry-"));
  const featuresRoot = path.join(root, "installed");
  fs.cpSync(
    path.join(__dirname, "..", "features", "song-request"),
    path.join(featuresRoot, "song-request"),
    { recursive: true },
  );
  const registry = createFeatureHostRegistry({
    featuresRoot,
    runtimeRoot: path.join(root, "runtime"),
    allowUnsafeRuntime: true,
  });
  t.after(async () => {
    await registry.shutdown();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await registry.discover();
  await registry.disable("song-request");
  const statePath = path.join(root, "runtime", "state.json");
  const saved = fs.readFileSync(statePath);
  fs.unlinkSync(statePath);
  fs.mkdirSync(statePath);
  const outcome = await registry.enable("song-request");
  assert.equal(outcome.ok, false);
  assert.equal(outcome.error, "feature_state_write_failed");
  assert.equal(registry.list().features[0].lifecycle, "installed-disabled");
  assert.equal(registry.getResourceStatus().scheduled, false);
  fs.rmdirSync(statePath);
  fs.writeFileSync(statePath, saved);
  assert.equal((await registry.enable("song-request")).lifecycle, "active");
});

test("the feature host reports a rejected final Song Request save during shutdown", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-flush-"));
  const featuresRoot = path.join(root, "installed");
  fs.cpSync(
    path.join(__dirname, "..", "features", "song-request"),
    path.join(featuresRoot, "song-request"),
    { recursive: true },
  );
  const createSupervisor = require("../src/capabilities/feature-platform/host/feature-process-supervisor");
  let blocked = false;
  let deniedWrites = 0;
  const registry = createFeatureHostRegistry({
    featuresRoot,
    runtimeRoot: path.join(root, "runtime"),
    allowUnsafeRuntime: true,
    supervisorFactory: (options) =>
      createSupervisor({
        ...options,
        onBrokerRequest(capability, method, payload, config) {
          if (
            blocked &&
            capability === "ravelink.storage.v1" &&
            method === "set" &&
            payload.key === "queue-state-v1"
          ) {
            deniedWrites++;
            return { ok: true, value: { ok: false, error: "fixture_disk_full" } };
          }
          return options.onBrokerRequest(capability, method, payload, config);
        },
      }),
  });
  t.after(async () => {
    blocked = false;
    await registry.shutdown();
    fs.rmSync(root, { recursive: true, force: true });
  });
  assert.equal((await registry.startInstalled())[0].lifecycle, "active");
  blocked = true;
  const result = await registry.request("song-request", "song.queue.admin.v1", "configure", {
    limits: { maxDurationMs: 901001 },
  });
  assert.equal(result.value.ok, true);
  await assert.rejects(registry.shutdown(), /feature_shutdown_failed/);
  assert.ok(deniedWrites > 0);
  assert.equal(registry.list().features[0].lifecycle, "installed-disabled");
  assert.equal(registry.getResourceStatus().scheduled, false);
});

test("installed Song Request verifies and runs in its own supervised process", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-features-song-"));
  const installed = path.join(root, "installed", "song-request");
  fs.cpSync(path.join(__dirname, "..", "features", "song-request"), installed, {
    recursive: true,
  });
  const registry = createFeatureHostRegistry({
    featuresRoot: path.join(root, "installed"),
    runtimeRoot: path.join(root, "runtime"),
    allowUnsafeRuntime: true,
  });
  try {
    const started = await registry.startInstalled();
    assert.equal(started.length, 1);
    assert.equal(started[0].lifecycle, "active", JSON.stringify(started[0]));
    assert.ok(started[0].pid > 0);
    assert.equal(registry.getResourceStatus().scheduled, true);
    const status = await registry.request("song-request", "song.queue.read.v1", "status", {});
    assert.equal(status.ok, true);
    assert.equal(status.value.counts.queued, 0);
    const malformed = await registry.request("song-request", "song.queue.read.v1", "status", {
      unexpected: true,
    });
    assert.equal(malformed.error.code, "request_schema_invalid");
    const submitted = await registry.request("song-request", "song.queue.submit.v1", "submit", {
      requestId: "ipc-request-1",
      requesterId: "ipc-viewer-1",
      query: "IPC track",
      candidate: {
        provider: "youtube",
        providerItemId: "dQw4w9WgXcQ",
        title: "IPC track",
        artists: [],
        durationMs: 0,
      },
    });
    assert.equal(submitted.ok, true);
    const events = [];
    const unsubscribe = registry.subscribe("song-request", (event) => events.push(event));
    await registry.request("song-request", "song.queue.admin.v1", "moderate", {
      action: "pause",
    });
    await new Promise((resolve) => setImmediate(resolve));
    unsubscribe();
    assert.equal(events.length, 2);
    assert.deepEqual(events.map((event) => event.capability).sort(), [
      "song.playback.events.v1",
      "song.queue.events.v1",
    ]);
    const queueEvent = events.find((event) => event.capability === "song.queue.events.v1");
    assert.equal(queueEvent.event, "changed");
    assert.equal(queueEvent.payload.paused, true);
    // Accepted feature work owns its persistence timer after the initiating IPC
    // response, unlike a cancellable mod button's descendant desktop actions.
    const snapshotPath = path.join(root, "runtime", "data", "song-request", "queue-state-v1.json");
    await waitFor(() => {
      try {
        return JSON.parse(fs.readFileSync(snapshotPath, "utf8")).queue.length === 1;
      } catch {
        return false;
      }
    }, 3000);
    const disabled = await registry.disable("song-request");
    assert.equal(disabled.lifecycle, "installed-disabled");
    assert.equal(registry.getResourceStatus().scheduled, false);
    assert.equal(JSON.parse(fs.readFileSync(snapshotPath, "utf8")).queue.length, 1);
    const afterRestart = createFeatureHostRegistry({
      featuresRoot: path.join(root, "installed"),
      runtimeRoot: path.join(root, "runtime"),
      allowUnsafeRuntime: true,
    });
    assert.deepEqual(await afterRestart.startInstalled(), []);
    assert.equal(afterRestart.list().features[0].enabledOnStartup, false);
    assert.equal(afterRestart.list().features[0].lifecycle, "installed-disabled");
    await afterRestart.shutdown();
  } finally {
    const stopped = await registry.shutdown();
    assert.equal(stopped.active, 0);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("crashed Song Request stays isolated and explicitly restarts without a server restart", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-restart-"));
  const installed = path.join(root, "installed", "song-request");
  fs.cpSync(path.join(__dirname, "..", "features", "song-request"), installed, {
    recursive: true,
  });
  const registry = createFeatureHostRegistry({
    featuresRoot: path.join(root, "installed"),
    runtimeRoot: path.join(root, "runtime"),
    allowUnsafeRuntime: true,
  });
  try {
    const started = await registry.startInstalled();
    assert.equal(started[0].lifecycle, "active");
    process.kill(started[0].pid);
    await waitFor(() => registry.list().features[0].lifecycle === "crashed");
    const unavailable = await registry.request("song-request", "song.queue.read.v1", "status", {});
    assert.equal(unavailable.error.code, "feature_unavailable");
    const restarted = await registry.restart("song-request");
    assert.equal(restarted.lifecycle, "active", JSON.stringify(restarted));
    assert.notEqual(restarted.pid, started[0].pid);
    const status = await registry.request("song-request", "song.queue.read.v1", "status", {});
    assert.equal(status.ok, true);
  } finally {
    await registry.shutdown();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("active features exchange declared capabilities through the host broker", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-routing-"));
  for (const id of ["song-request", "twitch-integration"]) {
    fs.cpSync(path.join(__dirname, "..", "features", id), path.join(root, "installed", id), {
      recursive: true,
    });
  }
  const sent = [];
  const registry = createFeatureHostRegistry({
    featuresRoot: path.join(root, "installed"),
    runtimeRoot: path.join(root, "runtime"),
    allowUnsafeRuntime: true,
    providers: {
      "twitch.host.v1/send-chat": async (payload) => {
        sent.push(payload);
        return {
          ok: true,
          messageId: "brokered-message",
          dropped: false,
          reason: "",
        };
      },
    },
  });
  try {
    const started = await registry.startInstalled();
    assert.equal(started.filter((row) => row.lifecycle === "active").length, 2);
    await registry.request("song-request", "song.queue.admin.v1", "configure", {
      responses: { queued: true },
    });
    const submitted = await registry.request(
      "song-request",
      "song.queue.submit.v1",
      "submit",
      {
        requestId: "cross-feature-request",
        requesterId: "viewer-1",
        requesterName: "Viewer",
        notifyChat: true,
        query: "Brokered track",
        candidate: {
          provider: "youtube",
          providerItemId: "dQw4w9WgXcQ",
          title: "Brokered track",
          artists: [],
          durationMs: 0,
        },
      },
      { timeoutMs: 12000 },
    );
    assert.equal(submitted.value.ok, true);
    assert.equal(submitted.value.position, 1);
    const second = await registry.request(
      "song-request",
      "song.queue.submit.v1",
      "submit",
      {
        requestId: "cross-feature-request-2",
        requesterId: "viewer-1",
        requesterName: "Viewer",
        notifyChat: true,
        query: "Second brokered track",
        candidate: {
          provider: "youtube",
          providerItemId: "aaaaaaaaaaa",
          title: "Second brokered track",
          artists: [],
          durationMs: 0,
        },
      },
      { timeoutMs: 12000 },
    );
    assert.equal(second.value.ok, true);
    assert.equal(second.value.position, 2);
    await waitFor(() => sent.length === 2);
    assert.match(sent[0].message, /queued/i);
    assert.match(sent[1].message, /queued/i);
  } finally {
    await registry.shutdown();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
