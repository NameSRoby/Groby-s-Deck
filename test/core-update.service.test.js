const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  createCoreUpdateService,
  compareVersions,
  parseVersion,
  RELEASE_API,
} = require("../src/domains/system/core-update.service");

function temporaryRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-update-test-"));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ version: "0.6.1" }));
  return root;
}

test("strict semantic release versions compare without prerelease ambiguity", () => {
  const history = [
    "0.8.2c",
    "0.8.21",
    "0.8.22",
    "0.8.23",
    "0.8.24",
    "0.8.25",
    "0.8.26",
    "0.8.3",
    "0.8.4",
    "0.8.41",
    "0.8.42",
    "0.8.43",
    "0.8.44",
    "0.8.45",
    "0.8.46",
    "0.8.47",
    "0.8.48",
    "0.8.49",
    "0.8.5",
    "0.8.51",
    "0.8.52",
    "0.9.0",
  ];
  for (const [i, version] of history.entries()) {
    for (const earlier of history.slice(0, i)) {
      assert.equal(compareVersions(earlier, version), -1);
      assert.equal(compareVersions(version, earlier), 1);
    }
  }
  assert.deepEqual(parseVersion("v0.6.2"), [0, 6, 2]);
  assert.deepEqual(parseVersion("v0.8"), [0, 8, 0]);
  assert.equal(compareVersions("0.7.6b", "0.8"), -1);
  assert.equal(parseVersion("0.6.2-beta"), null);
  assert.equal(compareVersions("0.6.1", "0.6.2"), -1);
  assert.equal(compareVersions("1.0.0", "0.9.99"), 1);
  assert.deepEqual(parseVersion("v0.7.1a"), [0, 7, 1, 1]);
  assert.equal(compareVersions("0.7.1", "0.7.1a"), -1);
  assert.equal(compareVersions("0.7.1a", "0.7.1b"), -1);
  assert.equal(compareVersions("0.7.1a", "0.7.2"), -1);
});

test("release checks remain opt-in and expose only bounded public status", async (t) => {
  const root = temporaryRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let requests = 0;
  const archive = Buffer.from("controlled release archive");
  const archiveName = "Grobys-Deck-Windows-v0.6.2-self-contained.zip";
  const checksum = crypto.createHash("sha256").update(archive).digest("hex");
  const fakeFetch = async (url) => {
    requests++;
    if (url === RELEASE_API)
      return new Response(
        JSON.stringify({
          tag_name: "v0.6.2",
          name: "Groby’s Deck v0.6.2",
          draft: false,
          prerelease: false,
          published_at: "2026-09-12T00:00:00Z",
          assets: [
            {
              name: archiveName,
              size: archive.length,
              browser_download_url: `https://github.com/NameSRoby/Groby-s-Deck/releases/download/v0.6.2/${archiveName}`,
            },
            {
              name: "SHA256SUMS.txt",
              size: 100,
              browser_download_url:
                "https://github.com/NameSRoby/Groby-s-Deck/releases/download/v0.6.2/SHA256SUMS.txt",
            },
          ],
        }),
        { status: 200 },
      );
    if (String(url).endsWith("SHA256SUMS.txt"))
      return new Response(`${checksum}  ${archiveName}\n`, { status: 200 });
    if (String(url).endsWith(archiveName)) return new Response(archive, { status: 200 });
    throw new Error(`unexpected fetch ${url}`);
  };
  const service = createCoreUpdateService({
    rootDir: root,
    runtimeDir: path.join(root, "runtime"),
    fetch: fakeFetch,
    launchDelayMs: 1,
  });
  service.startLaunchCheck();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(requests, 0);
  assert.equal(service.status().checkOnLaunch, false);

  service.configure({ checkOnLaunch: true });
  const checked = await service.check();
  assert.equal(checked.latest.version, "0.6.2");
  assert.equal(checked.latest.available, true);
  assert.equal("archivePath" in checked, false);

  const staged = await service.download();
  assert.deepEqual(staged.staged, { version: "0.6.2", verified: true });
  const internal = JSON.parse(
    fs.readFileSync(path.join(root, "runtime", "updates", "staged.json"), "utf8"),
  );
  assert.equal(fs.readFileSync(internal.archivePath).toString(), archive.toString());
  assert.equal(internal.sha256, checksum);
  fs.writeFileSync(internal.archivePath, "truncated");
  assert.equal(service.status().staged, null);
  assert.equal(service.status().stagedInvalid, true);
  assert.equal((await service.download()).staged.verified, true);
  assert.deepEqual(fs.readFileSync(internal.archivePath), archive);
});

test("release metadata rejects assets outside the fixed GitHub repository", async (t) => {
  const root = temporaryRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const service = createCoreUpdateService({
    rootDir: root,
    fetch: async () =>
      new Response(
        JSON.stringify({
          tag_name: "v0.6.2",
          draft: false,
          prerelease: false,
          assets: [
            {
              name: "Grobys-Deck-Windows-v0.6.2-self-contained.zip",
              browser_download_url: "https://example.com/update.zip",
            },
            {
              name: "SHA256SUMS.txt",
              browser_download_url: "https://example.com/SHA256SUMS.txt",
            },
          ],
        }),
        { status: 200 },
      ),
  });
  await assert.rejects(service.check(), /release_asset_origin_invalid/);
});

test("launch checks honor an opt-out or shutdown before the startup delay elapses", async (t) => {
  const root = temporaryRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let requests = 0;
  const service = createCoreUpdateService({
    rootDir: root,
    launchDelayMs: 15,
    fetch: async () => {
      requests++;
      throw Error("offline fixture");
    },
  });
  service.configure({ checkOnLaunch: true });
  service.startLaunchCheck();
  service.configure({ checkOnLaunch: false });
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(requests, 0);
  service.configure({ checkOnLaunch: true });
  service.startLaunchCheck();
  service.stopLaunchCheck();
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(requests, 0);
});

test(
  "an older Windows launcher is offered installer recovery and cannot pretend to restart",
  {
    skip: process.platform !== "win32",
  },
  async (t) => {
    const root = temporaryRoot();
    const hosted = process.env.RAVELINK_WINDOWS_HOST;
    const protocol = process.env.RAVELINK_WINDOWS_UPDATE_PROTOCOL;
    process.env.RAVELINK_WINDOWS_HOST = "1";
    delete process.env.RAVELINK_WINDOWS_UPDATE_PROTOCOL;
    t.after(() => {
      if (hosted === undefined) delete process.env.RAVELINK_WINDOWS_HOST;
      else process.env.RAVELINK_WINDOWS_HOST = hosted;
      if (protocol === undefined) delete process.env.RAVELINK_WINDOWS_UPDATE_PROTOCOL;
      else process.env.RAVELINK_WINDOWS_UPDATE_PROTOCOL = protocol;
      fs.rmSync(root, { recursive: true, force: true });
    });
    const updateDir = path.join(root, "runtime/updates");
    fs.mkdirSync(updateDir, { recursive: true });
    fs.writeFileSync(
      path.join(updateDir, "operation.json"),
      JSON.stringify({
        phase: "preparing",
        action: "Apply",
        version: "0.8.23",
        startedAt: new Date().toISOString(),
      }),
    );
    const service = createCoreUpdateService({ rootDir: root });
    assert.equal(service.status().hosted, true);
    assert.equal(service.status().canRestart, false);
    assert.equal(service.status().operation.phase, "failed");
    await assert.rejects(service.apply(), /windows_launcher_update_required/);
    fs.writeFileSync(path.join(root, "RELEASE_BUILD.json"), JSON.stringify({ version: "0.8.23" }));
    assert.equal(
      service.status().operation.phase,
      "installed",
      "in-place Setup clears the stale UI",
    );
  },
);

test("confirmation during status polling exposes the rollback version with installed", (t) => {
  const root = temporaryRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "runtime", "updates");
  fs.mkdirSync(dir, { recursive: true });
  const pending = path.join(dir, "pending-health.json");
  const available = path.join(dir, "available-rollback.json");
  fs.writeFileSync(pending, JSON.stringify({ previousVersion: "0.6.0", updatedVersion: "0.6.1" }));
  fs.writeFileSync(
    path.join(dir, "operation.json"),
    JSON.stringify({
      phase: "preparing",
      action: "Apply",
      version: "0.6.1",
      startedAt: new Date().toISOString(),
    }),
  );
  const service = createCoreUpdateService({ rootDir: root });
  const exists = fs.existsSync;
  t.mock.method(fs, "existsSync", (file) => {
    if (file === pending && exists(file)) fs.renameSync(pending, available);
    return exists(file);
  });
  const status = service.status();
  assert.equal(status.operation.phase, "installed");
  assert.equal(status.rollback?.version, "0.6.0");
});

test(
  "an interrupted restart can be retried only after the Windows runner releases its lock",
  { skip: process.platform !== "win32" },
  (t) => {
    const root = temporaryRoot();
    const original = process.env;
    process.env = {
      ...original,
      RAVELINK_WINDOWS_HOST: "1",
      RAVELINK_WINDOWS_UPDATE_PROTOCOL: "1",
    };
    t.after(() => {
      process.env = original;
      fs.rmSync(root, { recursive: true, force: true });
    });
    const dir = path.join(root, "runtime", "updates");
    fs.mkdirSync(dir, { recursive: true });
    const service = createCoreUpdateService({ rootDir: root });
    const operation = {
      phase: "restarting",
      action: "Apply",
      version: "0.6.2",
      startedAt: new Date(Date.now() - 100000).toISOString(),
    };
    fs.writeFileSync(path.join(dir, "operation.json"), JSON.stringify(operation));
    assert.equal(service.status().operation.phase, "failed");
    const open = fs.openSync;
    t.mock.method(fs, "openSync", (file, ...args) => {
      if (file === path.join(dir, "transaction.lock"))
        throw Object.assign(Error("busy"), { code: "EBUSY" });
      return open(file, ...args);
    });
    assert.equal(service.status().operation.phase, "restarting");
  },
);

test("automatic restart hides duplicate install and recovers after lost contact", async (t) => {
  const nodes = {};
  const byId = (id) => (nodes[id] ??= { classList: { toggle() {} }, removeAttribute() {} });
  let timer,
    now = 0,
    state = {
      canRestart: true,
      staged: { verified: true, version: "0.8.47" },
      operation: { phase: "restarting" },
    };
  const context = {
    AbortSignal,
    Date: { now: () => now },
    setTimeout: (fn) => (timer = fn),
    clearTimeout() {},
  };
  require("node:vm").runInNewContext(
    fs.readFileSync(path.join(__dirname, "../public/core/core-updates.js"), "utf8"),
    context,
  );
  const load = context.initCoreUpdates({
    byId,
    request: async () => {
      if (!state) throw Error("offline");
      return state;
    },
  });
  await load();
  assert.equal(nodes.applyUpdate.hidden, true);
  assert.equal(nodes.updateInstaller.hidden, true);
  state = null;
  await timer();
  now = 91000;
  await timer();
  assert.equal(nodes.checkForUpdate.disabled, false);
  assert.equal(nodes.updateInstaller.hidden, false);
  assert.equal(nodes.applyUpdate.hidden, true);
  state = {
    canRestart: true,
    staged: { verified: true, version: "0.8.47" },
    operation: { phase: "failed" },
  };
  await load();
  assert.equal(nodes.applyUpdate.hidden, false);
  assert.equal(nodes.applyUpdate.disabled, false);
  assert.equal(nodes.updateInstaller.hidden, false);
});
