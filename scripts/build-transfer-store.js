/** Type-check both transfer boundaries together, then emit the feature's CommonJS files. */
const path = require("node:path"),
  fs = require("node:fs"),
  ts = require("typescript"),
  prettier = require("prettier");
async function main() {
  const modules = ["playlist-transfer-store", "playlist-transfer-writer"];
  const program = ts.createProgram(
    modules.map((name) => path.join(__dirname, "lib", name + ".ts")),
    {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      strict: true,
      types: [],
      noEmitOnError: true,
      newLine: ts.NewLineKind.LineFeed,
    },
  );
  const outputs = new Map();
  const result = program.emit(undefined, (file, data) => {
    outputs.set(path.basename(file, ".js"), data);
  });
  if (result.emitSkipped)
    throw Error(
      ts.formatDiagnostics(result.diagnostics, {
        getCanonicalFileName: (f) => f,
        getCurrentDirectory: () => process.cwd(),
        getNewLine: () => "\n",
      }),
    );
  for (const name of modules) {
    const output = path.join(__dirname, "../features/song-request/dist", name + ".js");
    const text = outputs.get(name);
    if (!text) throw Error("Missing compiled transfer module " + name);
    const content =
      "// Generated from scripts/lib/" +
      name +
      ".ts. Run node scripts/build-transfer-store.js.\n" +
      (await prettier.format(text, {
        ...(await prettier.resolveConfig(output)),
        filepath: output,
      }));
    if (!process.argv.includes("--check")) fs.writeFileSync(output, content);
    else if (fs.readFileSync(output, "utf8") !== content) throw Error("Regenerate " + name + ".");
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
