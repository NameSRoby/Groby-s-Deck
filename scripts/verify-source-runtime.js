/** Verify the downloaded production dependency graph before installing it. */
const fs = require("node:fs");
const path = require("node:path");

const {
  verifyFeaturePackageDirectory,
} = require("../src/capabilities/feature-platform/packages/feature-package-integrity");
const {
  OFFICIAL_FEATURE_SOURCES,
} = require("../src/capabilities/feature-platform/packages/official-feature-sources");

async function verify(source, runtime) {
  const readLock = (root) =>
    JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8")).packages;
  const expected = readLock(source);
  const supplied = readLock(runtime);
  for (const [name, entry] of Object.entries(expected)) {
    if (!name || entry.dev) continue;
    const actual = supplied[name];
    if (!actual || actual.version !== entry.version || actual.integrity !== entry.integrity)
      throw new Error(`Runtime dependency differs from source lock: ${name}`);
    const installed = path.join(runtime, name, "package.json");
    if (!fs.existsSync(installed) && entry.optional) continue;
    if (JSON.parse(fs.readFileSync(installed, "utf8")).version !== entry.version)
      throw new Error(`Runtime dependency is missing or incompatible: ${name}`);
  }
  for (const file of [
    "runtime/Grobys-Deck-Node.exe",
    "runtime/music-to-light/cargo/release/groby-audio-probe.exe",
    "runtime/NODE-LICENSE.txt",
    "runtime/desktop/Microsoft.Web.WebView2.Core.dll",
    "runtime/desktop/Microsoft.Web.WebView2.WinForms.dll",
    "runtime/desktop/WebView2Loader.dll",
    "runtime/desktop/LICENSE.WebView2.txt",
  ]) {
    if (!fs.statSync(path.join(runtime, file)).isFile()) throw new Error(`Missing ${file}`);
  }
  const { webview2 } = JSON.parse(
    fs.readFileSync(path.join(source, "desktop/windows-host/prerequisites.json"), "utf8"),
  );
  const installer = fs.statSync(
    path.join(runtime, "optional-components/prerequisites", webview2.file),
    {
      throwIfNoEntry: false,
    },
  );
  if (!installer?.isFile() || installer.size !== webview2.size)
    throw Error("The cached offline WebView2 installer is missing or incomplete.");
  for (const { id } of OFFICIAL_FEATURE_SOURCES) {
    const result = await verifyFeaturePackageDirectory(
      path.join(runtime, "optional-components/feature-packages", id),
    );
    if (!result.ok || result.manifest.id !== id)
      throw Error(`The offline feature package is missing or incomplete: ${id}`);
  }
}

async function install(source, runtime) {
  await verify(source, runtime);
  // Runtime also holds operator data. Only the two owned offline package
  // directories need exact replacement, since their inventories are closed.
  for (const dir of ["node_modules", "runtime", "optional-components/prerequisites"])
    fs.cpSync(path.join(runtime, dir), path.join(source, dir), { recursive: true, force: true });

  const packages = "optional-components/feature-packages";
  const root = path.join(source, packages);
  fs.mkdirSync(root, { recursive: true });
  const work = fs.mkdtempSync(path.join(root, ".restore-"));
  const changes = [];
  let canClean = true;
  try {
    for (const { id } of OFFICIAL_FEATURE_SOURCES) {
      const target = path.join(root, id);
      const staged = path.join(work, id);
      const backup = path.join(work, id + ".old");
      fs.cpSync(path.join(runtime, packages, id), staged, { recursive: true });
      const prior = fs.lstatSync(target, { throwIfNoEntry: false });
      if (prior && !prior.isDirectory()) throw Error("Unexpected offline package path: " + id);
      if (prior) fs.renameSync(target, backup);
      const change = { target, staged, backup, prior, installed: false };
      changes.push(change);
      fs.renameSync(staged, target);
      change.installed = true;
    }
    await verify(source, source);
  } catch (error) {
    canClean = false;
    for (const { target, staged, backup, prior, installed } of changes.reverse()) {
      if (installed) fs.renameSync(target, staged);
      if (prior) fs.renameSync(backup, target);
    }
    canClean = true;
    throw error;
  } finally {
    if (canClean) fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}

module.exports = { verify, install };
if (require.main === module) {
  (async () => {
    if (!process.allowedNodeEnvironmentFlags.has("--allow-net"))
      throw Error("The runtime cannot enforce package network isolation.");
    const [source, runtime, action] = process.argv.slice(2);
    if (action === "--install") await install(source, runtime);
    else await verify(source, runtime);
  })().catch((error) => {
    console.error(`[SETUP] ${error.message}`);
    process.exitCode = 1;
  });
}
