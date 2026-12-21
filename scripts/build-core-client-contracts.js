const fs = require("node:fs");
const path = require("node:path");
const { document, revision } = require("../src/domains/system/core-client-contracts");
const output = path.resolve(__dirname, "../docs/contracts/core-client-api-v1.json");
const contents = JSON.stringify({ ...document, contractRevision: revision }, null, 2) + "\n";
if (process.argv.includes("--check")) {
  if (!fs.existsSync(output) || fs.readFileSync(output, "utf8") !== contents) {
    console.error(
      "Core client contracts are stale. Run node scripts/build-core-client-contracts.js.",
    );
    process.exitCode = 1;
  }
} else {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, contents);
}
