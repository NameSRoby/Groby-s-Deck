/** Use the same compiler for Setup builds and the isolated installer tests. */
const path = require("node:path");
const fs = require("node:fs");
module.exports = function findInnoCompiler(env = process.env) {
  const roots = [
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs"),
    env["ProgramFiles(x86)"],
    env.ProgramFiles,
  ].filter(Boolean);
  const search = (env.PATH || env.Path || "")
    .split(path.delimiter)
    .map((dir) => dir.trim().replace(/^"|"$/g, ""))
    .filter((dir) => path.isAbsolute(dir));
  const candidates = [
    env.ISCC_PATH,
    ...roots.map((root) => path.join(root, "Inno Setup 6", "ISCC.exe")),
    ...search.map((dir) => path.join(dir, "ISCC.exe")),
  ];
  return (
    candidates.find((file) => {
      try {
        return file && fs.statSync(file, { throwIfNoEntry: false })?.isFile();
      } catch {
        return false;
      }
    }) || ""
  );
};
