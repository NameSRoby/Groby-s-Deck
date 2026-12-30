const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const platformShutdown = require("../src/app/optional/platform-shutdown");

test("relocated tools use Core's configured port and respect an explicit listening URL", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "Deck #2 – O'Brien "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const launch = path.join(root, "unrelated folder");
  fs.mkdirSync(launch);
  for (const name of [
    "src/shared/core-endpoint.js",
    "src/shared/packages/resolve-tidal-companion.js",
    "src/domains/system/widget-template.builder-core.js",
    "scripts/manage-tidal-desktop.js",
  ]) {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(__dirname, "..", name), target);
  }
  const companion = path.join(root, "packages", "tidal-desktop");
  fs.mkdirSync(companion, { recursive: true });
  fs.writeFileSync(
    path.join(companion, "installer.cjs"),
    'exports.discover = () => ["fixture"]; exports.install = ({ coreUrl, pairingFile }) => ({ coreUrl, pairingFile });',
  );
  const run = (port, ...args) =>
    execFileSync(process.execPath, args, {
      cwd: launch,
      env: { ...process.env, PORT: String(port) },
      windowsHide: true,
      encoding: "utf8",
    });
  const cli = path.join(root, "scripts/manage-tidal-desktop.js");
  const widget = path.join(root, "src/domains/system/widget-template.builder-core.js");
  const endpoint = "http://127.0.0.1:48261";
  assert.equal(
    run(
      48261,
      "-e",
      "process.stdout.write(require(process.argv[1]).normalizeWidgetPayload().baseUrl)",
      widget,
    ),
    endpoint,
  );
  const installed = run(48261, cli, "install");
  assert.ok(installed.includes(endpoint));
  assert.ok(
    installed.includes(JSON.stringify(path.join(root, "runtime/experimental-tidal-pairing.json"))),
  );
  assert.ok(run(0, cli, "install", "--core-url", endpoint).includes(endpoint));
  assert.throws(
    () => require("../src/shared/core-endpoint").loopbackOrigin(0),
    /listening Core URL/,
  );
  assert.deepEqual(fs.readdirSync(launch), []);
});

test("standalone feature and mod stores resolve beside a relocated app, independent of launch directory", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "Deck QA – Édition "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const install = path.join(root, "User's copy");
  const launch = path.join(root, "Shortcut");
  fs.mkdirSync(launch);
  const feature = "src/capabilities/feature-platform/packages/feature-state-store.js";
  const mod = "src/capabilities/mod-platform/packages/mod-approval-store.js";
  for (const file of [
    feature,
    mod,
    "src/shared/fs/application-root.js",
    "src/shared/fs/json-file-store.js",
  ]) {
    const target = path.join(install, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(__dirname, "..", file), target);
  }
  execFileSync(
    process.execPath,
    [
      "-e",
      'require(process.argv[1])().setEnabled("sample", false); require(process.argv[2])().revoke("sample");',
      path.join(install, feature),
      path.join(install, mod),
    ],
    { cwd: launch, windowsHide: true },
  );
  assert.deepEqual(fs.readdirSync(launch), []);
  assert.ok(fs.existsSync(path.join(install, "runtime/features/state.json")));
  assert.ok(fs.existsSync(path.join(install, "runtime/mods/approvals.json")));
});

test("platform cleanup drains remaining providers and workers exactly once after failures", async () => {
  const calls = [];
  const shutdown = platformShutdown(
    () => {
      calls.push("detach");
      assert.equal(shutdown(), pending);
      throw Error("detach failed");
    },
    async () => {
      await Promise.resolve();
      calls.push("provider");
      throw Error("provider failed");
    },
    () => calls.push("workers"),
  );
  assert.equal(shutdown.started(), false);
  const pending = shutdown();
  assert.equal(shutdown.started(), true);
  assert.equal(pending, shutdown());
  await assert.rejects(pending, (error) => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(
      error.errors.map((e) => e.message),
      ["detach failed", "provider failed"],
    );
    return true;
  });
  assert.equal(pending, shutdown());
  assert.deepEqual(calls, ["detach", "provider", "workers"]);
});

test("immediate shutdown of both optional platforms awaits startup and preserves registry results", async (t) => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "Deck platform "));
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const core = require("../src/app/core/create-core-server")({
    rootDir,
    dryRun: true,
    extend: require("../src/app/optional/create-default-platform-extension")({
      packageRoots: [],
      remoteSources: [],
    }),
  });
  const { features, mods } = core.extension;
  assert.equal(fs.existsSync(path.join(rootDir, "runtime/spotify-desktop")), false);
  let started = false;
  void core.extension.startup.then(() => {
    started = true;
  });
  const results = await core.services.lifecycle.stopAll();
  assert.equal(started, true);
  assert.deepEqual(
    results.filter((row) => !row.ok),
    [],
  );
  assert.deepEqual((await features.shutdown()).features, []);
  assert.deepEqual((await mods.shutdown()).mods, []);
});

test("missing companion files only affect requests for that companion", async (t) => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "Deck companions "));
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const manage = require("../src/capabilities/feature-platform/providers/tidal-companion-manager")({
    rootDir,
    runtimeDir: rootDir,
  });
  const caller = { featureId: "song-request" };
  assert.equal(manage({ action: "status" }, caller).available, false);
  assert.equal(manage({ action: "install" }, caller).ok, false);
  const file = path.join(rootDir, "lazy-spotify-provider.js");
  fs.copyFileSync(
    require.resolve("../src/capabilities/feature-platform/providers/lazy-spotify-provider"),
    file,
  );
  const spotify = require(file)({ runtimeDir: rootDir });
  assert.equal((await spotify.handle("status")).error, "spotify_provider_unavailable");
  spotify.close();
  assert.equal((await spotify.callback({})).ok, false);
});

test("relocated Core serves its own dashboard from a shortcut on an assigned port", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "Deck #3 O'Brien "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const launch = path.join(root, "Shortcut");
  const deck = path.join(root, "Moved Deck");
  fs.mkdirSync(launch);
  for (const name of ["src", "package.json", "public/core", "integrations/music-to-light"]) {
    fs.cpSync(path.resolve(__dirname, "..", name), path.join(deck, name), {
      recursive: true,
      filter: (file) => !fs.statSync(file).isFile() || /\.(?:c?js|html|json)$/.test(file),
    });
  }
  execFileSync(
    process.execPath,
    [
      "-e",
      `
    const assert = require("node:assert/strict");
    const runtime = require(process.argv[1])({dryRun:true});
    runtime.server.once("listening", async () => {
      const res = await fetch("http://127.0.0.1:" + runtime.server.address().port + "/");
      assert.equal(res.status,200);
      assert.equal(await res.text(), require("node:fs").readFileSync(process.argv[2],"utf8"));
      await runtime.stop("test");
    });
  `,
      path.join(deck, "src/app/runtime/start-core-server"),
      path.join(deck, "public/core/index.html"),
    ],
    {
      cwd: launch,
      env: {
        ...process.env,
        PORT: "0",
        HOST: "127.0.0.1",
        NODE_PATH: module.paths.join(path.delimiter),
      },
      windowsHide: true,
      timeout: 15000,
    },
  );
  assert.deepEqual(fs.readdirSync(launch), []);
});
