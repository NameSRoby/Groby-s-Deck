const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const createFixtureRegistry = require("../src/domains/fixtures/fixture-registry");
const createFixtureSecretVault = require("../src/domains/fixtures/fixture-secret-vault");

test(
  "Windows fixture vault survives a full-size save, reload and rejected oversize edit",
  { skip: process.platform !== "win32" },
  (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "groby-large-vault-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const vaultPath = path.join(dir, "fixtures.vault.json");
    const rows = { desk: { username: "" } };
    rows.desk.username = "x".repeat(512 * 1024 - Buffer.byteLength(JSON.stringify(rows)));
    const owner = createFixtureSecretVault({ vaultPath });
    const result = owner.replaceAll(rows);
    assert.ok(result.ok, result.error);
    const file = fs.readFileSync(vaultPath);
    assert.equal(file.includes("x".repeat(128)), false);
    const reloaded = createFixtureSecretVault({ vaultPath });
    assert.equal(reloaded.getStatus().loaded, true);
    assert.ok(reloaded.getAll().desk.username === rows.desk.username);
    rows.desk.username += "x";
    assert.equal(reloaded.replaceAll(rows).error, "fixture_vault_size_limit");
    assert.ok(file.equals(fs.readFileSync(vaultPath)));
  },
);

test("an unreadable primary keeps the working encrypted backup through the next save", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-vault-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const vaultPath = path.join(dir, "fixtures.vault.json");
  const options = { vaultPath, protect, unprotect };
  const rows = { desk: { ip: "192.0.2.3" } };
  assert.ok(createFixtureSecretVault(options).replaceAll(rows).ok);
  fs.renameSync(vaultPath, vaultPath + ".bak");
  fs.writeFileSync(vaultPath, JSON.stringify({ encrypted: { fixtures: "broken" } }));
  const recovered = createFixtureSecretVault(options);
  assert.deepEqual(recovered.getAll(), rows);
  assert.ok(recovered.getStatus().recovered);
  assert.ok(recovered.replaceAll({}).ok);
  assert.deepEqual(
    createFixtureSecretVault({ ...options, vaultPath: vaultPath + ".bak" }).getAll(),
    rows,
  );
});

test("locked fixture storage requires confirmation, archives both originals and accepts re-pairing", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deck-vault-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const vaultPath = path.join(dir, "fixtures.vault.json");
  const storePath = path.join(dir, "fixtures.json");
  const options = { vaultPath, protect, unprotect };
  fs.writeFileSync(
    storePath,
    JSON.stringify({
      fixtures: [
        { id: "desk", name: "Desk", brand: "hue", lightId: 1, twitchEnabled: false },
        { id: "sky", name: "Sky", brand: "wiz" },
      ],
    }),
  );
  fs.writeFileSync(vaultPath, "broken");
  fs.writeFileSync(vaultPath + ".bak", "{}");
  const open = () =>
    createFixtureRegistry({ storePath, secretVault: createFixtureSecretVault(options) });
  const registry = open();
  assert.ok(registry.vaultUnavailable());
  assert.equal(registry.deleteFixture("sky").error, "fixture_secret_vault_unavailable");
  assert.equal(registry.recoverVault({ reset: false }).ok, false);
  assert.equal(fs.readFileSync(vaultPath, "utf8"), "broken");
  assert.deepEqual(registry.recoverVault({ reset: true }), { ok: true, reset: true });
  assert.deepEqual(
    fs
      .readdirSync(dir)
      .filter((name) => name.includes(".recovery-"))
      .map((name) => fs.readFileSync(path.join(dir, name), "utf8"))
      .sort(),
    ["broken", "{}"],
  );
  assert.ok(registry.upsertFixture({ id: "desk", bridgeIp: "192.0.2.5", username: "paired" }).ok);
  const [desk, sky] = open().getFixtures();
  assert.equal(desk.username, "paired");
  assert.equal(desk.twitchEnabled, false);
  assert.equal(sky.name, "Sky");
  assert.equal(registry.recoverVault({ reset: true }).ok, false);
});

const protect = (plain) => ({
  ok: true,
  encrypted: Object.fromEntries(
    Object.entries(plain).map(([key, value]) => [
      key,
      Buffer.from(value, "utf8").toString("base64"),
    ]),
  ),
});
const unprotect = (encrypted) => ({
  ok: true,
  plain: Object.fromEntries(
    Object.entries(encrypted).map(([key, value]) => [
      key,
      Buffer.from(value, "base64").toString("utf8"),
    ]),
  ),
});

test("fixture vault migrates legacy plaintext routing and credentials without breaking restart", () => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-fixture-vault-"));
  const storePath = path.join(runtimeDir, "fixtures.json");
  const vaultPath = path.join(runtimeDir, "fixtures.vault.json");
  const legacy = {
    intentRoutes: {},
    fixtures: [
      {
        id: "hue-desk",
        name: "Desk",
        brand: "hue",
        zone: "desk",
        enabled: true,
        engineEnabled: true,
        twitchEnabled: true,
        bridgeIp: "192.168.1.131",
        username: "private-user",
        bridgeId: "ECB5FAFFFE923D75",
        clientKey: "A".repeat(32),
        entertainmentAreaId: "4",
        lightId: 1,
        ip: "",
        extras: {},
      },
    ],
  };
  fs.writeFileSync(storePath, JSON.stringify(legacy));
  fs.writeFileSync(`${storePath}.bak`, JSON.stringify(legacy));
  const vault = createFixtureSecretVault({ vaultPath, protect, unprotect });
  const registry = createFixtureRegistry({
    storePath,
    secretVault: vault,
    seedConfig: { fixtures: [], intentRoutes: {} },
  });
  assert.equal(registry.getFixtures()[0].username, "private-user");
  assert.equal(registry.getFixtures()[0].bridgeIp, "192.168.1.131");
  const fixtureDisk = fs.readFileSync(storePath, "utf8");
  const vaultDisk = fs.readFileSync(vaultPath, "utf8");
  for (const value of ["192.168.1.131", "private-user", "ECB5FAFFFE923D75", "A".repeat(32)]) {
    assert.equal(fixtureDisk.includes(value), false);
    assert.equal(vaultDisk.includes(value), false);
  }
  assert.equal(fs.existsSync(`${storePath}.bak`), false);

  const restartedVault = createFixtureSecretVault({
    vaultPath,
    protect,
    unprotect,
  });
  const restarted = createFixtureRegistry({
    storePath,
    secretVault: restartedVault,
    seedConfig: { fixtures: [], intentRoutes: {} },
  });
  assert.equal(restarted.getFixtures()[0].username, "private-user");
  assert.equal(restarted.getFixtures()[0].clientKey, "A".repeat(32));
  assert.equal(restarted.getFixtures()[0].entertainmentAreaId, "4");
  fs.rmSync(runtimeDir, { recursive: true, force: true });
});

test("fixture vault keeps WiZ addresses out of ordinary fixture JSON", () => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-wiz-vault-"));
  const storePath = path.join(runtimeDir, "fixtures.json");
  const vaultPath = path.join(runtimeDir, "fixtures.vault.json");
  const secretVault = createFixtureSecretVault({
    vaultPath,
    protect,
    unprotect,
  });
  const registry = createFixtureRegistry({
    storePath,
    secretVault,
    seedConfig: { fixtures: [], intentRoutes: {} },
  });
  assert.equal(
    registry.upsertFixture({
      id: "wiz-desk",
      name: "Desk",
      brand: "wiz",
      zone: "desk",
      ip: "192.168.1.90",
    }).ok,
    true,
  );
  assert.equal(fs.readFileSync(storePath, "utf8").includes("192.168.1.90"), false);
  assert.equal(registry.getFixtures()[0].ip, "192.168.1.90");
  fs.rmSync(runtimeDir, { recursive: true, force: true });
});
