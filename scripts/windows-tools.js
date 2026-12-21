/** Use Windows' own compiler. The first-launch command uses the same response
 * file on machines without Node or npm. */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const run = (exe, args) =>
  execFileSync(exe, args, { cwd: root, windowsHide: true, stdio: "inherit" });

function compile(output, ...args) {
  const compiler = path.join(
    process.env.SystemRoot,
    "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
  );
  fs.mkdirSync(path.dirname(output), { recursive: true });
  run(compiler, [
    "/nologo",
    "/platform:x64",
    "/optimize+",
    "/warnaserror+",
    "/out:" + output,
    ...args.map((arg) => (arg.startsWith("/") ? arg : arg.replaceAll("/", "\\"))),
  ]);
}

function withTools(work) {
  const base = path.join(root, "runtime/build");
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, "tools-"));
  try {
    const exe = path.join(dir, "WindowsSetup.exe");
    compile(exe, "@scripts/windows-tools.rsp");
    work((...args) => run(exe, args), dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
function portable(output) {
  compile(
    output,
    "/define:PORTABLE",
    "/reference:System.Web.Extensions.dll",
    "scripts/WindowsPrerequisites.cs",
  );
}
function releaseTools(dir) {
  const exe = path.join(dir, "ReleaseTools.exe");
  compile(
    exe,
    "/reference:System.Drawing.dll",
    "/reference:System.Web.Extensions.dll",
    "/reference:System.IO.Compression.dll",
    "/reference:System.IO.Compression.FileSystem.dll",
    "scripts/WindowsPrerequisites.cs",
    "scripts/RuntimeBrand.cs",
    "scripts/ReleaseTools.cs",
  );
  return (...args) => run(exe, args);
}
module.exports = { withTools, portable, releaseTools };
if (require.main === module) {
  const [action, ...args] = process.argv.slice(2);
  try {
    if (action === "portable") portable(path.resolve(args[0]));
    else
      withTools((tool, dir) =>
        action === "icon" ? releaseTools(dir)(action, ...args) : tool(action, ...args),
      );
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.status || 1;
  }
}
