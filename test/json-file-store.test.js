const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { readJsonFileWithMetadata, writeJsonFile } = require("../src/shared/fs/json-file-store");

test("JSON store atomically replaces state and recovers from one bounded backup", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-json-store-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, "state.json");
  writeJsonFile(target, { revision: 1 });
  writeJsonFile(target, { revision: 2 });
  assert.deepEqual(readJsonFileWithMetadata(target).value, { revision: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(`${target}.bak`, "utf8")), {
    revision: 1,
  });
  fs.writeFileSync(target, "{partial", "utf8");
  const recovered = readJsonFileWithMetadata(target, { revision: 0 });
  assert.equal(recovered.source, "backup");
  assert.equal(recovered.recovered, true);
  assert.deepEqual(recovered.value, { revision: 1 });
  writeJsonFile(target, { revision: 3 });
  assert.deepEqual(readJsonFileWithMetadata(target).value, { revision: 3 });
  fs.writeFileSync(target, "{interrupted", "utf8");
  assert.deepEqual(readJsonFileWithMetadata(target).value, { revision: 1 });
  assert.equal(fs.readdirSync(root).filter((name) => name.endsWith(".tmp")).length, 0);
});
