/** Report file names and line numbers only. Never print local paths or file contents. */
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(__dirname, "../..");
const needles = [root, path.join(require("node:os").homedir(), path.sep)]
  .filter((p) => p && p.length > 3)
  .flatMap((p) => [p, p.replaceAll("\\", "/"), p.replaceAll("\\", "\\\\")]);
const encoded = [...new Set(needles)].flatMap((p) => [Buffer.from(p), Buffer.from(p, "utf16le")]);
const source =
  /\.(?:csproj|cs|cmd|bat|rsp|js|cjs|mjs|ts|rs|toml|yml|yaml|json|html|css|iss|xml|manifest)$/i;

// Keep enough of the previous chunk for paths split across a read boundary.
function containsBuildPath(file) {
  const overlap = Math.max(0, ...encoded.map((n) => n.length - 1));
  const buffer = Buffer.allocUnsafe(1024 * 1024 + overlap);
  const fd = fs.openSync(file, "r");
  try {
    let saved = 0;
    for (;;) {
      const count = fs.readSync(fd, buffer, saved, buffer.length - saved, null);
      if (!count) return false;
      const data = buffer.subarray(0, saved + count);
      if (encoded.some((needle) => data.includes(needle))) return true;
      saved = Math.min(data.length, overlap);
      data.copy(buffer, 0, data.length - saved);
    }
  } finally {
    fs.closeSync(fd);
  }
}

function checkFile(file, relative) {
  if (/\.(ps1|psm1|psd1)$/i.test(file)) return "PowerShell script in " + relative;
  if (!source.test(file) && !/\.(?:exe|dll|node|pdb|md|txt)$/i.test(file)) return;
  if (/\.(?:exe|dll|node|pdb)$/i.test(file)) {
    if (containsBuildPath(file)) return "Build machine path in " + relative;
    return;
  }
  const raw = fs.readFileSync(file);
  if (encoded.some((needle) => raw.includes(needle))) return "Build machine path in " + relative;
  if (!source.test(file) || /(?:^|\/)(test|tests|docs)\//.test(relative)) return;
  const text = raw.toString("utf8");
  const hit =
    /\b[a-z]:[\\/]+[\p{L}\p{N}._-]|(?:^|["'\x60])\/(?:Users|home)\/[^/\s]+\/|\b(?:powershell|pwsh)\.exe\b/iu.exec(
      text,
    );
  if (hit)
    return (
      relative +
      ":" +
      text.slice(0, hit.index).split("\n").length +
      " contains an absolute machine path or PowerShell dependency"
    );
  // Saved mixer identities and private host addresses belong in runtime
  // data. Preserve network ranges used in the network policy and test data.
  const target =
    /\b(?:app|device):[a-f0-9]{64}\b|\b(?:192\.168|172\.(?:1[6-9]|2\d|3[01])|10\.\d{1,3})\.\d{1,3}\.[1-9]\d{0,2}\b/i.exec(
      text,
    );
  if (target)
    return (
      relative +
      ":" +
      text.slice(0, target.index).split("\n").length +
      " contains a saved audio target or private network address"
    );
}
function sourceErrors(base = root) {
  const failures = [];
  function walk(rel) {
    const file = path.join(base, rel);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat || stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(file)) {
        if (["node_modules", "target", "obj", "bin", ".git"].includes(name)) continue;
        walk(rel + "/" + name);
      }
    } else if (stat.isFile()) {
      const problem = checkFile(file, rel);
      if (problem) failures.push(problem);
    }
  }
  for (const name of [
    ".github",
    "assets",
    "desktop",
    "docs",
    "examples",
    ...require("./source-inventory").SOURCE_ROOTS.filter((name) => /^(features|mods)\//.test(name)),
    "integrations",
    "mods/README.md",
    "packages",
    "public",
    "scripts",
    "src",
    "test",
    "README.md",
    "eslint.config.cjs",
    "Start-Grobys-Deck.cmd",
    "package.json",
    "package-lock.json",
  ])
    walk(name);
  return failures;
}
module.exports = { checkFile, sourceErrors };
