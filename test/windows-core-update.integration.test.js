const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const net = require("node:net");
const test = require("node:test");

const windows = process.platform === "win32";

let host;
test.before(() => {
  if (!windows) return;
  host = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "groby-updater-build-")),
    "Groby's Deck.exe",
  );
  const compiled = spawnSync(
    process.execPath,
    [path.join(__dirname, "../scripts/windows-tools.js"), "build", "-OutputPath", host],
    { encoding: "utf8", windowsHide: true, timeout: 40000 },
  );
  assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
});
test.after(() => {
  if (host)
    fs.rmSync(path.dirname(host), {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 500,
    });
});

function write(root, relative, value) {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, value);
}

for (const targetVersion of [
  "0.6.2",
  "0.7.1a",
  "0.8.43",
  "0.8.47",
  "0.8.48",
  "0.8.49",
  "0.8.5",
  "0.8.51",
  "0.8.52",
])
  test(
    "Windows updater preserves mutable data and can restore managed files: " + targetVersion,
    { skip: !windows },
    (t) => {
      const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-update-integration-"));
      t.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
      const root = path.join(fixture, "install-\u00e7-\u6771");
      const release = path.join(fixture, "release");
      const updateRoot = path.join(root, "runtime", "updates");
      const archive = path.join(
        updateRoot,
        "downloads",
        `Grobys-Deck-Windows-v${targetVersion}-self-contained.zip`,
      );

      write(
        root,
        "RELEASE_BUILD.json",
        JSON.stringify({
          version:
            {
              "0.8.52": "0.8.51",
              "0.8.51": "0.8.5",
              "0.8.5": "0.8.49",
              "0.8.49": "0.8.48",
              "0.8.48": "0.8.47",
              "0.8.47": "0.8.46",
            }[targetVersion] || "0.6.1",
          channel: "release",
        }),
      );
      write(root, "src/old.js", "old program");
      write(root, "src/app/optional/feature-enabled-server.js", "old entry");
      write(root, "Groby's Deck.exe", "old host");
      write(root, "runtime/Grobys-Deck-Node.exe", "old node");
      write(root, "integrations/music-to-light/controller.cjs", "old controller");
      const disabled = targetVersion === "0.8.43";
      if (disabled) write(root, "config/music-to-light.disabled", "Disabled during setup");
      write(root, "runtime/music-to-light/cargo/release/groby-audio-probe.exe", "old probe");
      write(root, "runtime/music-to-light/operator.json", "private source selection");
      write(root, "runtime/user-state.json", "preserve runtime");
      write(root, "runtime/desktop/WebView2Loader.dll", "old desktop loader");
      write(root, "runtime/desktop-window.json", "preserve desktop position");
      write(root, "config/user.json", "preserve config");
      write(root, "features/installed/custom/state.json", "preserve feature");

      write(
        release,
        "RELEASE_BUILD.json",
        JSON.stringify({ version: targetVersion, channel: "release" }),
      );
      write(release, "src/app/core/create-core-server.js", "new program");
      write(release, "src/app/optional/feature-enabled-server.js", "new entry point");
      write(release, "Groby's Deck.exe", "new host");
      write(release, "packages/tidal-desktop/installer.cjs", "new companion");
      write(release, "runtime/Grobys-Deck-Node.exe", "new node");
      write(release, "runtime/desktop/WebView2Loader.dll", "new desktop loader");
      write(release, "integrations/music-to-light/controller.cjs", "new controller");
      write(release, "runtime/music-to-light/cargo/release/groby-audio-probe.exe", "new probe");
      fs.mkdirSync(path.dirname(archive), { recursive: true });
      const zipped = spawnSync("tar.exe", ["-acf", "fixture.zip", "-C", "release", "."], {
        cwd: fixture,
        encoding: "utf8",
        windowsHide: true,
      });
      assert.equal(zipped.status, 0, zipped.stderr);
      fs.renameSync(path.join(fixture, "fixture.zip"), archive);
      const sha256 = crypto.createHash("sha256").update(fs.readFileSync(archive)).digest("hex");
      write(
        root,
        "runtime/updates/staged.json",
        JSON.stringify({
          version: targetVersion,
          archivePath: archive,
          sha256,
          verified: true,
        }),
      );

      const helper = path.join(updateRoot, "groby-update-runner.exe");
      fs.copyFileSync(host, helper);
      const apply = spawnSync(
        helper,
        ["--native", "update", "-Action", "Apply", "-Root", root, "-NoLaunch"],
        {
          encoding: "utf8",
          windowsHide: true,
          env: { ...process.env, PSModulePath: path.join(root, "unavailable-modules") },
        },
      );
      assert.equal(apply.status, 0, `${apply.stdout}\n${apply.stderr}`);
      assert.equal(
        fs.readFileSync(path.join(root, "integrations/music-to-light/controller.cjs"), "utf8"),
        "new controller",
      );
      const audioProbe = path.join(
        root,
        "runtime/music-to-light/cargo/release/groby-audio-probe.exe",
      );
      if (disabled || Number(os.release().split(".")[2]) < 20348)
        assert.equal(fs.existsSync(audioProbe), false);
      else assert.equal(fs.readFileSync(audioProbe, "utf8"), "new probe");
      assert.equal(
        fs.readFileSync(path.join(root, "runtime/music-to-light/operator.json"), "utf8"),
        "private source selection",
      );
      assert.equal(
        fs.readFileSync(path.join(root, "src/app/core/create-core-server.js"), "utf8"),
        "new program",
      );
      assert.equal(fs.existsSync(path.join(root, "src/old.js")), false);
      assert.equal(
        fs.readFileSync(path.join(root, "runtime/desktop/WebView2Loader.dll"), "utf8"),
        "new desktop loader",
      );
      assert.equal(
        fs.readFileSync(path.join(root, "runtime/desktop-window.json"), "utf8"),
        "preserve desktop position",
      );
      assert.equal(
        fs.readFileSync(path.join(root, "packages/tidal-desktop/installer.cjs"), "utf8"),
        "new companion",
      );
      assert.equal(
        fs.readFileSync(path.join(root, "runtime/user-state.json"), "utf8"),
        "preserve runtime",
      );
      assert.equal(fs.readFileSync(path.join(root, "config/user.json"), "utf8"), "preserve config");
      assert.equal(
        fs.readFileSync(path.join(root, "features/installed/custom/state.json"), "utf8"),
        "preserve feature",
      );

      if (targetVersion === "0.8.43") {
        const pending = path.join(updateRoot, "pending-health.json");
        const record = JSON.parse(fs.readFileSync(pending, "utf8"));
        const { backupPath } = record;
        // A missing digest is never sufficient even for a record claiming 0.8.41.
        const fake = { ...record, previousVersion: "0.8.41" };
        delete fake.backupDigest;
        fs.writeFileSync(pending, JSON.stringify(fake));
        const rejected = spawnSync(
          helper,
          ["--native", "update", "-Action", "Rollback", "-Root", root, "-NoLaunch"],
          { encoding: "utf8", windowsHide: true },
        );
        assert.notEqual(rejected.status, 0);
        assert.match(rejected.stderr, /Rollback snapshot verification failed/);
        // Resolve only the local backup ID, never a stale path on a previous PC.
        record.backupPath = path.join(fixture, "old location", path.basename(backupPath));
        fs.writeFileSync(pending, JSON.stringify(record));
        for (const entry of [
          "runtime/Grobys-Deck-Node.exe",
          "src/app/optional/feature-enabled-server.js",
          "src/old.js",
        ]) {
          const file = path.join(backupPath, entry);
          const original = fs.readFileSync(file);
          if (entry === "src/old.js") fs.writeFileSync(file, "truncated");
          else fs.unlinkSync(file);
          const failed = spawnSync(
            helper,
            ["--native", "update", "-Action", "Rollback", "-Root", root, "-NoLaunch"],
            { windowsHide: true, encoding: "utf8" },
          );
          assert.notEqual(failed.status, 0);
          assert.match(failed.stderr, /Rollback snapshot/);
          assert.equal(
            fs.readFileSync(path.join(root, "runtime/Grobys-Deck-Node.exe"), "utf8"),
            "new node",
          );
          assert.equal(fs.existsSync(pending), true);
          fs.writeFileSync(file, original);
        }
      }
      const rollback = spawnSync(
        helper,
        ["--native", "update", "-Action", "Rollback", "-Root", root, "-NoLaunch"],
        { encoding: "utf8", windowsHide: true },
      );
      assert.equal(rollback.status, 0, `${rollback.stdout}\n${rollback.stderr}`);
      assert.equal(
        fs.readFileSync(path.join(root, "integrations/music-to-light/controller.cjs"), "utf8"),
        "old controller",
      );
      assert.equal(
        fs.readFileSync(
          path.join(root, "runtime/music-to-light/cargo/release/groby-audio-probe.exe"),
          "utf8",
        ),
        "old probe",
      );
      assert.equal(
        fs.readFileSync(path.join(root, "runtime/music-to-light/operator.json"), "utf8"),
        "private source selection",
      );
      assert.equal(fs.readFileSync(path.join(root, "src/old.js"), "utf8"), "old program");
      assert.equal(
        fs.readFileSync(path.join(root, "runtime/desktop/WebView2Loader.dll"), "utf8"),
        "old desktop loader",
      );
      assert.equal(fs.existsSync(path.join(root, "src/app/core/create-core-server.js")), false);
      assert.equal(fs.existsSync(path.join(root, "packages/tidal-desktop/installer.cjs")), false);
      assert.equal(
        fs.readFileSync(path.join(root, "runtime/user-state.json"), "utf8"),
        "preserve runtime",
      );
    },
  );

test(
  "the packaged Windows host stays open on preflight failure and reopens after an update",
  { skip: !windows, timeout: 145000 },
  async (t) => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "groby-native-update-"));
    const root = path.join(fixture, "Custom installation");
    const release = path.join(fixture, "candidate");
    const updater = path.resolve(__dirname, "../src/domains/system/core-update.service.js");
    const executable = path.join(root, "Groby's Deck.exe");
    const updatesDir = path.join(root, "runtime", "updates");
    const archiveFor = (version) =>
      path.join(updatesDir, "downloads", "Grobys-Deck-Windows-v" + version + ".zip");
    const archive = archiveFor("0.8.43");
    const port = await new Promise((resolve) => {
      const listener = net.createServer().listen(0, "127.0.0.1", () => {
        const { port } = listener.address();
        listener.close(() => resolve(port));
      });
    });
    const env = { ...process.env, PORT: String(port) };
    const base = "http://127.0.0.1:" + port;
    const server = [
      "const http = require('node:http');",
      "const fs = require('node:fs');",
      "const path = require('node:path');",
      "const crypto = require('node:crypto');",
      "const rootDir = process.cwd();",
      "const version = JSON.parse(fs.readFileSync('RELEASE_BUILD.json')).version;",
      `const updaterModule = ${JSON.stringify(updater)};`,
      "const updates = require(updaterModule).createCoreUpdateService({rootDir});",
      "const send = (res, data) => res.end(JSON.stringify(data));",
      "http.createServer(async (req, res) => {",
      "  try {",
      "    if (req.url === '/health') send(res, {ok:true, profile:'clean-slate-core', version, pid:process.env.RAVELINK_HOST_PID});",
      "    else if (req.url === '/system/stop') { send(res, {ok:true}); setTimeout(() => process.exit(0), 20); }",
      "    else if (req.url === '/stage-fixture') {",
      "      const next = version === '0.8.42' ? '0.8.43' : '0.9.0';",
      "      const archivePath = path.join(rootDir, 'runtime/updates/downloads/Grobys-Deck-Windows-v' + next + '.zip');",
      "      const sha256 = crypto.createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex');",
      "      const stat = fs.lstatSync(archivePath, { bigint: true });",
      "      fs.writeFileSync(path.join(rootDir, 'runtime/updates/staged.json'), JSON.stringify({",
      "        archivePath, bytes: Number(stat.size), archiveStamp: [stat.mtimeNs, stat.ctimeNs].join(':'),",
      "        version: next, verified: true, sha256,",
      "      }));",
      "      send(res, updates.status());",
      "    }",
      "    else if (req.url === '/apply') send(res, await updates.apply());",
      "    else send(res, updates.status());",
      "  } catch (error) { res.statusCode = 500; send(res, {error:error.message}); }",
      "}).listen(Number(process.env.PORT), '127.0.0.1');",
    ].join("\n");
    function install(at, version) {
      write(at, "RELEASE_BUILD.json", JSON.stringify({ version, channel: "release" }));
      write(at, "src/app/optional/feature-enabled-server.js", server);
      fs.copyFileSync(host, path.join(at, "Groby's Deck.exe"));
      fs.mkdirSync(path.join(at, "runtime"), { recursive: true });
      fs.copyFileSync(process.execPath, path.join(at, "runtime", "Grobys-Deck-Node.exe"));
      fs.cpSync(
        path.join(path.dirname(host), "runtime", "desktop"),
        path.join(at, "runtime", "desktop"),
        { recursive: true },
      );
    }
    async function read(route) {
      // The server is replaced on this same port. A pooled connection may
      // still point at the old process when the next request is dispatched.
      const response = await fetch(base + route, {
        headers: { connection: "close" },
        signal: AbortSignal.timeout(5000),
      });
      const body = await response.json();
      assert.equal(response.ok, true, JSON.stringify(body));
      return body;
    }
    async function until(route, predicate) {
      for (let i = 0; i < 180; i++) {
        const value = await read(route).catch(() => null);
        if (value && predicate(value)) return value;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const logs = ["updates/update.log", "logs/windows-host.log", "updates/operation.json"]
        .map((relative) => path.join(root, "runtime", relative))
        .filter((file) => fs.existsSync(file))
        .map((file) => fs.readFileSync(file, "utf8"))
        .join("\n");
      throw Error("Timed out at " + route + "\n" + logs);
    }

    const saved = [
      "config/user.json",
      "runtime/updates/settings.json",
      "mods/custom/main.js",
      "features/installed/custom/state.json",
    ];
    for (const file of saved) write(root, file, '{"saved":true}');
    const placement = { x: 10, y: 10, width: 900, height: 600, maximized: 0 };
    write(root, "runtime/desktop-window.json", JSON.stringify(placement));
    install(root, "0.8.42");
    install(release, "0.8.43");
    write(root, "runtime/user-settings.json", '{"saved":true}');
    const original = spawn(executable, ["--background"], {
      cwd: root,
      env,
      windowsHide: true,
      stdio: "ignore",
    });
    t.after(async () => {
      spawnSync(executable, ["--stop"], { cwd: root, env, windowsHide: true, timeout: 5000 });
      for (let i = 0; i < 20 && original.exitCode === null; i++)
        await new Promise((resolve) => setTimeout(resolve, 100));
      fs.rmSync(fixture, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    });
    const before = await until("/health", (health) => health.version === "0.8.42");
    assert.equal((await read("/status")).canRestart, true);
    write(updatesDir, "downloads/other.zip", "unrelated");
    write(updatesDir, "rollback/other/notes.txt", "unrelated");
    write(updatesDir, "groby-update-runner.ps1", "retired helper");
    fs.writeFileSync(archive, "corrupt archive");
    assert.equal((await read("/stage-fixture")).staged?.version, "0.8.43");
    assert.equal((await read("/apply")).operation.phase, "preparing");
    await until("/status", (value) => value.operation?.phase === "failed");
    assert.equal((await read("/health")).pid, before.pid);
    assert.ok(fs.existsSync(archive));

    // This is a valid executable, but Node rejects the post-update flag and
    // exits immediately. Only the runner can recover when no new host exists.
    fs.copyFileSync(process.execPath, path.join(release, "Groby's Deck.exe"));
    const broken = spawnSync("tar.exe", ["-acf", archive, "-C", release, "."], {
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(broken.status, 0, broken.stderr);
    await read("/stage-fixture");
    await read("/apply");
    const recovered = await until("/health", (h) => h.version === "0.8.42" && h.pid !== before.pid);
    assert.equal((await until("/status", (s) => s.operation?.phase === "failed")).rollback, null);
    assert.equal(fs.existsSync(path.join(updatesDir, "pending-health.json")), false);
    assert.equal(fs.existsSync(path.join(updatesDir, "groby-update-runner.ps1")), true);
    fs.copyFileSync(host, path.join(release, "Groby's Deck.exe"));

    const zipped = spawnSync("tar.exe", ["-acf", archive, "-C", release, "."], {
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(zipped.status, 0, zipped.stderr);
    assert.equal((await read("/stage-fixture")).staged?.version, "0.8.43");
    await read("/apply");
    const after = await until("/health", (health) => health.version === "0.8.43");
    assert.notEqual(after.pid, recovered.pid);
    const confirmed = await until("/status", (value) => value.operation?.phase === "installed");
    assert.equal(confirmed.rollback.version, "0.8.42");
    const rollbackPath = () =>
      JSON.parse(fs.readFileSync(path.join(updatesDir, "available-rollback.json"), "utf8"))
        .backupPath;
    const first = rollbackPath();
    assert.ok(fs.existsSync(first));
    await until("/status", () => !fs.existsSync(archive));
    assert.equal(fs.existsSync(path.join(updatesDir, "groby-update-runner.ps1")), false);
    const next = archiveFor("0.9.0");
    install(release, "0.9.0");
    const zip = spawnSync("tar.exe", ["-acf", next, "-C", release, "."], {
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(zip.status, 0, zip.stderr);
    assert.equal((await read("/stage-fixture")).staged?.version, "0.9.0");
    await read("/apply");
    await until("/health", (health) => health.version === "0.9.0");
    const upgraded = await until(
      "/status",
      (value) =>
        value.operation?.phase === "installed" && !fs.existsSync(first) && !fs.existsSync(next),
    );
    assert.equal(upgraded.rollback.version, "0.8.43");
    assert.ok(fs.existsSync(rollbackPath()));
    assert.equal(
      fs.readFileSync(path.join(updatesDir, "downloads/other.zip"), "utf8"),
      "unrelated",
    );
    assert.equal(
      fs.readFileSync(path.join(updatesDir, "rollback/other/notes.txt"), "utf8"),
      "unrelated",
    );
    const restored = JSON.parse(
      fs.readFileSync(path.join(root, "runtime/desktop-window.json"), "utf8"),
    );
    assert.equal(restored.width, placement.width);
    assert.equal(restored.height, placement.height);
    for (const file of saved)
      assert.equal(fs.readFileSync(path.join(root, file), "utf8"), '{"saved":true}', file);
    assert.equal(
      fs.readFileSync(path.join(root, "runtime/user-settings.json"), "utf8"),
      '{"saved":true}',
    );
  },
);
