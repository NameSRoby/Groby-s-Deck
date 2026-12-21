const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const createFeaturePackageManager = require("../src/capabilities/feature-platform/packages/feature-package-manager");
const createFeatureHostRegistry = require("../src/capabilities/feature-platform/host/feature-host-registry");
const createCoreServer = require("../src/app/core/create-core-server");
const createFeaturePlatformExtension = require("../src/app/optional/create-feature-platform-extension");

function copySongPackage(root) {
  const target = path.join(root, "packages", "song-request");
  fs.cpSync(path.join(__dirname, "..", "features", "song-request"), target, {
    recursive: true,
  });
  // Lifecycle fixtures keep a stable starting version as the bundled package advances.
  setPackageVersion(target, "0.1.0");
  return target;
}

function setPackageVersion(packageRoot, version) {
  const manifestPath = path.join(packageRoot, "groby.feature.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  manifest.version = version;
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

test("verified local features prefer the newest version in either root order", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "local-feature-order-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const old = copySongPackage(path.join(root, "old"));
  const current = copySongPackage(path.join(root, "current"));
  setPackageVersion(current, "0.2.0");
  const roots = [path.dirname(old), path.dirname(current)];
  for (const packageRoots of [roots, [...roots].reverse()]) {
    const manager = createFeaturePackageManager({
      packageRoots,
      installedRoot: path.join(root, "installed"),
      runtimeRoot: path.join(root, "runtime"),
    });
    assert.equal((await manager.listAvailable()).features[0].version, "0.2.0");
  }
});

test("bundled feature installs verified and active, then uninstalls while retaining data", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-manager-"));
  copySongPackage(root);
  const installedRoot = path.join(root, "installed");
  const runtimeRoot = path.join(root, "runtime");
  const registry = createFeatureHostRegistry({
    featuresRoot: installedRoot,
    packageRoots: [path.join(root, "packages")],
    runtimeRoot,
    allowUnsafeRuntime: true,
  });
  assert.equal((await registry.listAvailable()).features[0].installed, false);
  const installed = await registry.install("song-request");
  assert.equal(installed.ok, true);
  assert.equal(installed.feature.lifecycle, "active");
  assert.equal(installed.feature.enabledOnStartup, true);
  assert.equal(registry.list().active, 1);
  assert.equal(fs.existsSync(path.join(installedRoot, "song-request", "dist", "main.js")), true);
  fs.mkdirSync(path.join(runtimeRoot, "data", "song-request"), {
    recursive: true,
  });
  fs.writeFileSync(path.join(runtimeRoot, "data", "song-request", "retained.json"), "{}");
  const removed = await registry.uninstall("song-request");
  assert.equal(removed.ok, true);
  assert.equal(removed.dataDeleted, false);
  assert.equal(fs.existsSync(path.join(installedRoot, "song-request")), false);
  assert.equal(
    fs.existsSync(path.join(runtimeRoot, "data", "song-request", "retained.json")),
    true,
  );
  await registry.shutdown();
  fs.rmSync(root, { recursive: true, force: true });
});

test("tampered bundled feature is neither advertised nor installable", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-tampered-"));
  const source = copySongPackage(root);
  fs.appendFileSync(path.join(source, "dist", "main.js"), "\n// tampered\n");
  const manager = createFeaturePackageManager({
    installedRoot: path.join(root, "installed"),
    packageRoots: [path.join(root, "packages")],
    runtimeRoot: path.join(root, "runtime"),
  });
  assert.equal((await manager.listAvailable()).total, 0);
  assert.equal((await manager.install("song-request")).error, "feature_package_not_available");
  assert.equal(fs.existsSync(path.join(root, "installed", "song-request")), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("feature update stages a newer package and retains one reversible rollback", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-update-"));
  const source = copySongPackage(root);
  const manager = createFeaturePackageManager({
    installedRoot: path.join(root, "installed"),
    packageRoots: [path.join(root, "packages")],
    runtimeRoot: path.join(root, "runtime"),
  });
  assert.equal((await manager.install("song-request")).ok, true);
  setPackageVersion(source, "0.2.0");
  let available = await manager.listAvailable();
  assert.equal(available.features[0].updateAvailable, true);
  const updated = await manager.update("song-request");
  assert.equal(updated.operation, "updated");
  assert.equal(updated.previousVersion, "0.1.0");
  available = await manager.listAvailable();
  assert.equal(available.features[0].installedVersion, "0.2.0");
  assert.equal(available.features[0].rollbackAvailable, true);
  fs.rmSync(path.join(root, "packages"), { recursive: true, force: true });
  const rolledBack = await manager.rollback("song-request");
  assert.equal(rolledBack.operation, "rolled_back");
  assert.equal(rolledBack.version, "0.1.0");
  assert.equal(manager.hasRollback("song-request"), true);
  fs.rmSync(root, { recursive: true, force: true });
});

test("active feature update and rollback preserve its enabled lifecycle", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-active-update-"));
  const source = copySongPackage(root);
  const registry = createFeatureHostRegistry({
    featuresRoot: path.join(root, "installed"),
    packageRoots: [path.join(root, "packages")],
    runtimeRoot: path.join(root, "runtime"),
    allowUnsafeRuntime: true,
  });
  try {
    await registry.discover();
    assert.equal((await registry.install("song-request")).ok, true);
    assert.equal((await registry.enable("song-request")).lifecycle, "active");
    setPackageVersion(source, "0.2.0");
    const updated = await registry.update("song-request");
    assert.equal(updated.ok, true, JSON.stringify(updated));
    assert.equal(updated.feature.version, "0.2.0");
    assert.equal(updated.feature.lifecycle, "active");
    const rolledBack = await registry.rollback("song-request");
    assert.equal(rolledBack.ok, true, JSON.stringify(rolledBack));
    assert.equal(rolledBack.feature.version, "0.1.0");
    assert.equal(rolledBack.feature.lifecycle, "active");
  } finally {
    await registry.shutdown();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("failed activation after update restores the active previous package", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-update-restore-"));
  const source = copySongPackage(root);
  const supervisorFactory = (options) => {
    let lifecycle = "installed-disabled";
    return {
      getStatus: () => ({
        lifecycle,
        pid: lifecycle === "active" ? 41000 : 0,
        lastError: lifecycle === "crashed" ? "fixture_activation_failure" : "",
      }),
      start: async () => {
        lifecycle = options.manifest.version === "0.2.0" ? "crashed" : "active";
        return {
          lifecycle,
          pid: lifecycle === "active" ? 41000 : 0,
          lastError: lifecycle === "crashed" ? "fixture_activation_failure" : "",
        };
      },
      stop: async () => {
        lifecycle = "installed-disabled";
        return { lifecycle, pid: 0 };
      },
      resetQuarantine: () => ({ lifecycle }),
      request: async () => ({ ok: false }),
    };
  };
  const registry = createFeatureHostRegistry({
    featuresRoot: path.join(root, "installed"),
    packageRoots: [path.join(root, "packages")],
    runtimeRoot: path.join(root, "runtime"),
    supervisorFactory,
  });
  try {
    assert.equal((await registry.install("song-request")).ok, true);
    assert.equal((await registry.enable("song-request")).lifecycle, "active");
    setPackageVersion(source, "0.2.0");
    const failed = await registry.update("song-request");
    assert.equal(failed.error, "feature_activation_after_switch_failed");
    assert.equal(failed.restored, true);
    assert.equal(registry.list().features[0].version, "0.1.0");
    assert.equal(registry.list().features[0].lifecycle, "active");
  } finally {
    await registry.shutdown();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("local feature APIs advertise, install active, and uninstall bundled packages", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-feature-http-"));
  copySongPackage(root);
  const runtimeRoot = path.join(root, "runtime");
  const created = createCoreServer({
    rootDir: path.join(__dirname, ".."),
    runtimeDir: runtimeRoot,
    dryRun: true,
    capabilities: { features: true },
    extend: createFeaturePlatformExtension({
      featuresRoot: path.join(root, "installed"),
      packageRoots: [path.join(root, "packages")],
      runtimeRoot: path.join(runtimeRoot, "features"),
      allowUnsafeRuntime: true,
    }),
  });
  await created.extension.startup;
  const server = await new Promise((resolve) => {
    const listener = created.app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(async () => {
    await created.extension.shutdown();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  const available = await fetch(`${base}/api/features-available`).then((response) =>
    response.json(),
  );
  assert.equal(available.features[0].id, "song-request");
  assert.equal(available.features[0].installed, false);

  const installed = await fetch(`${base}/api/features/song-request/install`, {
    method: "POST",
  }).then((response) => response.json());
  assert.equal(installed.ok, true);
  assert.equal(installed.feature.lifecycle, "active");
  assert.equal(created.extension.registry.list().active, 1);

  setPackageVersion(path.join(root, "packages", "song-request"), "0.2.0");
  const updateStatus = await fetch(`${base}/api/features-available`).then((response) =>
    response.json(),
  );
  assert.equal(updateStatus.features[0].updateAvailable, true);
  const updated = await fetch(`${base}/api/features/song-request/update`, {
    method: "POST",
  }).then((response) => response.json());
  assert.equal(updated.ok, true);
  assert.equal(updated.feature.version, "0.2.0");
  const rolledBack = await fetch(`${base}/api/features/song-request/rollback`, {
    method: "POST",
  }).then((response) => response.json());
  assert.equal(rolledBack.ok, true);
  assert.equal(rolledBack.feature.version, "0.1.0");

  const removed = await fetch(`${base}/api/features/song-request`, {
    method: "DELETE",
  }).then((response) => response.json());
  assert.equal(removed.ok, true);
  assert.equal(removed.dataDeleted, false);
  assert.equal(fs.existsSync(path.join(root, "installed", "song-request")), false);
});

test("feature switches keep both versions after failure at every rename", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "feature-switch-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = copySongPackage(root),
    id = "song-request";
  const installedRoot = path.join(root, "installed");
  const manager = createFeaturePackageManager({
    installedRoot,
    packageRoots: [path.dirname(source)],
    runtimeRoot: path.join(root, "runtime"),
  });
  assert.equal((await manager.install(id)).ok, true);
  setPackageVersion(source, "0.2.0");
  assert.equal((await manager.update(id)).ok, true);
  setPackageVersion(source, "0.3.0");
  const manifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, id, "groby.feature.json")));
  for (const operation of ["update", "rollback"]) {
    for (const failAt of [1, 2, 3]) {
      const rename = fs.promises.rename;
      let calls = 0;
      const fault = t.mock.method(fs.promises, "rename", async (from, to) => {
        if (++calls === failAt) throw Error("busy");
        return rename(from, to);
      });
      const result = await manager[operation](id);
      fault.mock.restore();
      assert.equal(result.ok, false);
      assert.equal(result.detail, "busy");
      assert.equal(manifest(installedRoot).version, "0.2.0");
      assert.equal(manifest(path.join(installedRoot, ".rollback")).version, "0.1.0");
      assert.deepEqual(fs.readdirSync(installedRoot).sort(), [".rollback", id]);
    }
  }
  fs.writeFileSync(
    path.join(installedRoot, id, "groby.feature.json"),
    JSON.stringify({ ...manifest(installedRoot), id: "another-feature" }),
  );
  assert.equal((await manager.rollback(id)).error, "installed_feature_invalid");
});

test("failed persistence and failed final saves block feature removal and replacement", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "feature-stop-"));
  const source = copySongPackage(root),
    id = "song-request";
  const runtimeRoot = path.join(root, "runtime"),
    featuresRoot = path.join(root, "installed");
  let blocked = false,
    failedSave = false;
  const state = require("../src/capabilities/feature-platform/packages/feature-state-store")({
    storePath: path.join(runtimeRoot, "state.json"),
  });
  const registry = createFeatureHostRegistry({
    featuresRoot,
    runtimeRoot,
    packageRoots: [path.dirname(source)],
    stateStore: {
      ...state,
      setEnabled(...args) {
        if (blocked) throw Error("disk full");
        return state.setEnabled(...args);
      },
    },
    supervisorFactory() {
      let status = { lifecycle: "installed-disabled", pid: 0 };
      return {
        getStatus: () => status,
        start: async () => (status = { lifecycle: "active", pid: 41000 }),
        stop: async () =>
          (status = {
            lifecycle: "installed-disabled",
            pid: 0,
            lastError: failedSave ? "shutdown_failed" : "",
          }),
      };
    },
  });
  t.after(async () => {
    failedSave = false;
    await registry.shutdown();
    fs.rmSync(root, { recursive: true, force: true });
  });
  assert.equal((await registry.install(id)).ok, true);
  const data = path.join(runtimeRoot, "data", id, "retained.json");
  fs.mkdirSync(path.dirname(data), { recursive: true });
  fs.writeFileSync(data, "{}");
  blocked = true;
  assert.equal(
    (await registry.uninstall(id, { deleteData: true })).error,
    "feature_state_write_failed",
  );
  assert.equal(registry.list().active, 1);
  blocked = false;
  failedSave = true;
  assert.equal(
    (await registry.uninstall(id, { deleteData: true })).error,
    "feature_shutdown_failed",
  );
  assert.equal(state.get(id).enabled, true);
  assert.equal(fs.readFileSync(data, "utf8"), "{}");
  setPackageVersion(source, "0.2.0");
  await registry.enable(id);
  assert.equal((await registry.update(id)).error, "feature_shutdown_failed");
  assert.equal(registry.list().features[0].version, "0.1.0");
  failedSave = false;
  assert.equal((await registry.update(id)).ok, true);
  failedSave = true;
  assert.equal((await registry.rollback(id)).error, "feature_shutdown_failed");
  assert.equal(registry.list().features[0].version, "0.2.0");
  failedSave = false;
  assert.equal((await registry.uninstall(id, { deleteData: true })).ok, true);
  assert.equal(fs.existsSync(data), false);
});

test("packages with valid file hashes but incompatible contracts never replace discoverable features", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "feature-contract-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = copySongPackage(root),
    id = "song-request";
  const installedRoot = path.join(root, "installed");
  const manager = createFeaturePackageManager({
    installedRoot,
    packageRoots: [path.dirname(source)],
    runtimeRoot: path.join(root, "runtime"),
  });
  assert.equal((await manager.install(id)).ok, true);
  setPackageVersion(source, "0.2.0");
  assert.equal((await manager.update(id)).ok, true);
  setPackageVersion(source, "0.3.0");
  const manifest = (dir) => path.join(dir, "groby.feature.json");
  for (const directory of [source, path.join(installedRoot, ".rollback", id)]) {
    const data = JSON.parse(fs.readFileSync(manifest(directory)));
    data.provides.push("example.missing.v1");
    fs.writeFileSync(manifest(directory), JSON.stringify(data));
    const {
      verifyFeaturePackageDirectory,
    } = require("../src/capabilities/feature-platform/packages/feature-package-integrity");
    assert.equal((await verifyFeaturePackageDirectory(directory)).ok, true);
  }
  assert.equal((await manager.listAvailable()).total, 0);
  assert.equal((await manager.update(id)).ok, false);
  assert.equal((await manager.rollback(id)).error, "feature_rollback_invalid");
  assert.equal(
    JSON.parse(fs.readFileSync(manifest(path.join(installedRoot, id)))).version,
    "0.2.0",
  );
});
