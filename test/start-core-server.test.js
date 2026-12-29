const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const startCoreServer = require("../src/app/runtime/start-core-server");

function fixture(stopAll = async () => []) {
  const runtimeProcess = new EventEmitter();
  runtimeProcess.env = { PORT: "43210", HOST: "127.0.0.1" };
  const calls = [];
  runtimeProcess.exit = (code) => calls.push(["exit", code]);
  const server = new EventEmitter();
  server.close = (callback) => {
    calls.push(["close"]);
    callback();
  };
  let config;
  const runtime = startCoreServer(
    { rootDir: "test-root", label: "TEST" },
    {
      process: runtimeProcess,
      log: { log() {}, error() {} },
      createCoreServer(options) {
        config = options;
        return {
          app: {
            listen(port, host, callback) {
              calls.push(["listen", port, host]);
              callback();
              return server;
            },
          },
          services: { lifecycle: { stopAll } },
        };
      },
    },
  );
  return { process: runtimeProcess, calls, runtime, config };
}

test("invalid port settings fail before any service is started", () => {
  for (const PORT of ["invalid", "5050.5", "-1", "65536"]) {
    assert.throws(
      () =>
        startCoreServer({}, { process: { env: { PORT } }, createCoreServer: () => assert.fail() }),
      /PORT must be an integer/,
    );
  }
});

test("the gateway receives the actual loopback port when Windows assigns it", async (t) => {
  const runtimeProcess = new EventEmitter();
  runtimeProcess.env = { PORT: "0" };
  runtimeProcess.exit = () => {};
  let activated, message;
  const runtime = startCoreServer(
    {},
    {
      process: runtimeProcess,
      log: {
        log(value) {
          message = value;
        },
        error() {},
      },
      createCoreServer: () => ({
        app: require("express")(),
        services: {
          lifecycle: { stopAll: async () => [] },
          networkSharing: {
            activate(port) {
              activated = port;
            },
          },
        },
      }),
    },
  );
  t.after(() => runtime.stop("test"));
  await require("node:events").once(runtime.server, "listening");
  assert.ok(activated > 0);
  assert.equal(activated, runtime.server.address().port);
  assert.ok(message.endsWith(":" + activated));
});

test("companions know the assigned port before the first browser request", async (t) => {
  const fs = require("node:fs");
  const path = require("node:path");
  const runtimeDir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "deck-origin-"));
  const runtimeProcess = new EventEmitter();
  runtimeProcess.env = { PORT: "5050" };
  runtimeProcess.exit = () => {};
  let origin;
  const runtime = startCoreServer(
    {
      port: 0,
      runtimeDir,
      dryRun: true,
      extend(context) {
        origin = context.getCoreOrigin;
      },
    },
    { process: runtimeProcess, log: { log() {}, error() {} } },
  );
  t.after(async () => {
    await runtime.stop("test");
    fs.rmSync(runtimeDir, { recursive: true, force: true });
  });
  await require("node:events").once(runtime.server, "listening");
  assert.equal(origin(), "http://127.0.0.1:" + runtime.server.address().port);
});

test("signals and the shutdown route share one drain and close HTTP afterwards", async () => {
  const calls = [];
  let release;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const f = fixture(async () => {
    calls.push("drain");
    await waiting;
    return [];
  });
  f.process.emit("SIGINT");
  const first = f.runtime.stop("route");
  f.config.requestShutdown("host");
  f.process.emit("SIGTERM");
  assert.equal(first, f.runtime.stop("again"));
  await Promise.resolve();
  assert.deepEqual(calls, ["drain"]);
  assert.deepEqual(f.calls, [["listen", 43210, "127.0.0.1"]]);
  release();
  await first;
  assert.deepEqual(f.calls.slice(1), [["close"], ["exit", 0]]);
});

test("listen errors drain services and terminate with failure", async () => {
  let drains = 0;
  const f = fixture(async () => {
    drains++;
    return [];
  });
  f.runtime.server.emit("error", new Error("EADDRINUSE"));
  await f.runtime.stop("wait");
  assert.equal(drains, 1);
  assert.deepEqual(f.calls.at(-1), ["exit", 1]);
});

test("a rejected shutdown hook still closes the listener", async () => {
  const f = fixture(async () => {
    throw new Error("failed shutdown");
  });
  await f.runtime.stop("test");
  assert.deepEqual(f.calls.slice(1), [["close"], ["exit", 1]]);
});

test("a reported owner shutdown failure exits nonzero after HTTP closes", async () => {
  const f = fixture(async () => [
    { owner: "fixture-output", ok: false, error: "restore failed" },
    { owner: "optional-platforms", ok: true },
  ]);
  await f.runtime.stop("test");
  assert.deepEqual(f.calls.slice(1), [["close"], ["exit", 1]]);
});
