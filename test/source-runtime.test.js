const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { verify, install } = require("../scripts/verify-source-runtime");
const { spawnSync } = require("node:child_process");

test("source setup rejects a different runtime graph and missing production dependencies", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-runtime-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  const runtime = path.join(root, "runtime");
  const write = (dir, name, data) => {
    const target = path.join(dir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, typeof data === "string" ? data : JSON.stringify(data));
  };
  const lock = {
    packages: {
      "": {},
      "node_modules/required": { version: "1.0.0", integrity: "sha512-example" },
      "node_modules/optional": { version: "1.0.0", optional: true },
      "node_modules/dev": { version: "1.0.0", dev: true },
    },
  };
  write(source, "package-lock.json", lock);
  write(source, "desktop/windows-host/prerequisites.json", {
    webview2: { file: "fixture-installer.exe", size: 7 },
  });
  write(runtime, "package-lock.json", lock);
  for (const name of [
    "runtime/Grobys-Deck-Node.exe",
    "runtime/music-to-light/cargo/release/groby-audio-probe.exe",
    "runtime/NODE-LICENSE.txt",
    "runtime/desktop/Microsoft.Web.WebView2.Core.dll",
    "runtime/desktop/Microsoft.Web.WebView2.WinForms.dll",
    "runtime/desktop/WebView2Loader.dll",
    "runtime/desktop/LICENSE.WebView2.txt",
  ])
    write(runtime, name, "fixture");
  await assert.rejects(() => verify(source, runtime), /ENOENT/);
  write(runtime, "node_modules/required/package.json", { version: "1.0.0" });
  const installer = "optional-components/prerequisites/fixture-installer.exe";
  await assert.rejects(() => verify(source, runtime), /offline WebView2 installer/);
  write(runtime, installer, "short");
  await assert.rejects(() => verify(source, runtime), /offline WebView2 installer/);
  write(runtime, installer, "fixture");
  await assert.rejects(() => verify(source, runtime), /offline feature package.*song-request/);
  for (const id of ["song-request", "twitch-integration"])
    fs.cpSync(
      path.join(__dirname, "../features", id),
      path.join(runtime, "optional-components/feature-packages", id),
      { recursive: true },
    );
  await verify(source, runtime);
  const player = path.join(
    runtime,
    "optional-components/feature-packages/song-request/ui/player.html",
  );
  const bytes = fs.readFileSync(player);
  fs.unlinkSync(player);
  await assert.rejects(verify(source, runtime), /offline feature package.*song-request/);
  fs.writeFileSync(player, bytes.subarray(0, 40));
  await assert.rejects(verify(source, runtime), /offline feature package.*song-request/);
  fs.writeFileSync(player, bytes);
  await verify(source, runtime);
  const packages = "optional-components/feature-packages/";
  const obsolete = packages + "song-request/dist/removed.js";
  const unrelated = [
    "runtime/settings.json",
    "features/installed/song-request/local.js",
    packages + "other/notes.txt",
  ];
  for (const name of [obsolete, ...unrelated]) write(source, name, "keep");
  const blocked = path.join(source, packages, "twitch-integration");
  fs.writeFileSync(blocked, "unexpected file");
  await assert.rejects(install(source, runtime), /Unexpected offline package/);
  assert.equal(fs.readFileSync(path.join(source, obsolete), "utf8"), "keep");
  assert.equal(fs.readFileSync(blocked, "utf8"), "unexpected file");
  fs.unlinkSync(blocked);
  await install(source, runtime);
  assert.equal(fs.existsSync(path.join(source, obsolete)), false);
  await verify(source, source);
  for (const name of unrelated)
    assert.equal(fs.readFileSync(path.join(source, name), "utf8"), "keep");
  assert.deepEqual(fs.readdirSync(path.join(source, packages)).sort(), [
    "other",
    "song-request",
    "twitch-integration",
  ]);
  const loader = "runtime/desktop/WebView2Loader.dll";
  fs.unlinkSync(path.join(runtime, loader));
  await assert.rejects(() => verify(source, runtime), /WebView2Loader/);
  write(runtime, loader, "fixture");
  lock.packages["node_modules/required"].integrity = "sha512-different";
  write(runtime, "package-lock.json", lock);
  await assert.rejects(() => verify(source, runtime), /differs from source lock/);
  lock.packages["node_modules/required"].integrity = "sha512-example";
  write(runtime, "package-lock.json", lock);
  write(runtime, "node_modules/required/package.json", { version: "2.0.0" });
  await assert.rejects(() => verify(source, runtime), /incompatible/);
});

test(
  "Windows source setup rejects an untrusted offline archive before extracting or running it",
  {
    skip: process.platform !== "win32",
  },
  (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink source setup "));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, "scripts"));
    for (const name of [
      "windows-tools.js",
      "windows-tools.rsp",
      "WindowsPrerequisites.cs",
      "WindowsSetup.cs",
      "source-runtime.json",
    ]) {
      fs.copyFileSync(path.join(__dirname, "../scripts", name), path.join(root, "scripts", name));
    }
    fs.writeFileSync(path.join(root, "package-lock.json"), "{}");
    const archive = path.join(root, "untrusted.zip");
    fs.writeFileSync(archive, "not a release archive");
    const result = spawnSync(
      process.execPath,
      [
        path.join(root, "scripts/windows-tools.js"),
        "setup",
        "-NoStart",
        "-ReleaseArchive",
        archive,
      ],
      {
        encoding: "utf8",
        windowsHide: true,
        timeout: 15000,
      },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /checksum mismatch/);
    assert.equal(fs.existsSync(path.join(root, "runtime/Grobys-Deck-Node.exe")), false);
    assert.equal(fs.existsSync(path.join(root, "Groby's Deck.exe")), false);
  },
);

test("portability checks catch machine paths and PowerShell without reporting private values", (t) => {
  const { checkFile } = require("../scripts/lib/portable-paths");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "portable-check-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  function check(name, data) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, data);
    return checkFile(file, name);
  }
  assert.equal(check("relative.js", 'require("./setup.js")'), undefined);
  assert.match(check("old.ps1", ""), /PowerShell script/);
  assert.match(check("tool.cmd", "@echo off\npwsh.exe"), /tool\.cmd:2 /);
  const local = path.win32.join("Z:\\", "private", "example");
  assert.match(check("config.json", JSON.stringify({ local })), /config\.json:1 /);
  const unicode = path.win32.join("Z:\\", "配信", "Deck");
  assert.match(check("config.json", JSON.stringify({ unicode })), /config\.json:1 /);
  for (const localValue of [
    "native.audio.volume:app:" + "f".repeat(64),
    "device:" + "a".repeat(64),
    "10.8.20.70",
    "172.20.12.6",
    "http://192.168.12.4/api",
  ]) {
    const report = check("defaults.js", "// fresh install\n" + JSON.stringify(localValue));
    assert.match(report, /defaults\.js:2 .*saved audio target or private network address/);
    assert.equal(report.includes(localValue), false);
  }
  assert.equal(check("policy.js", '["192.168.0.0",16]'), undefined);
  assert.equal(check("local.js", '"http://127.0.0.1:5050"'), undefined);
  assert.equal(
    check(
      "host.exe",
      Buffer.concat([
        Buffer.alloc(1024 * 1024 - 5),
        Buffer.from(path.resolve(__dirname, ".."), "utf16le"),
      ]),
    ),
    "Build machine path in host.exe",
  );
});
