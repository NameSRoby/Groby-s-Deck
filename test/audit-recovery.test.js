const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "groby-audit-recovery-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "system"));
  return root;
}

test("overlay and deck recovery preserve invalid primary bytes and only trust validated backups", async (t) => {
  const root = workspace(t);
  const overlay = require("../src/domains/overlays/overlay-store");
  const overlayPath = path.join(root, "system", "stream-overlays.json");
  const broken = '{"revision":7,"documents":[null]}';
  fs.writeFileSync(overlayPath, broken);
  assert.throws(
    () => overlay(root).save({ expectedRevision: 0, document: { widgets: [] } }),
    /recovery/,
  );
  assert.equal(fs.readFileSync(overlayPath, "utf8"), broken);
  const backup = '{"revision":6,"documents":[]}';
  fs.writeFileSync(overlayPath + ".bak", backup);
  const recovered = overlay(root);
  assert.equal(recovered.revision(), 6);
  recovered.save({ expectedRevision: 6, document: { widgets: [] } });
  assert.equal(fs.readFileSync(overlayPath + ".bak", "utf8"), backup);
  const deckPath = path.join(root, "system", "control-deck.json");
  fs.writeFileSync(deckPath, '{"revision":7,"config":null}');
  const createDeck = require("../src/domains/control-deck/control-deck.service");
  const deck = createDeck({ runtimeDir: root, actions: { catalog: () => [] } });
  try {
    const state = deck.snapshot();
    assert.equal(state.storageError, "control_deck_storage_invalid");
    assert.throws(() => deck.save(state.config, state.revision), /control_deck_storage_invalid/);
    assert.equal(JSON.parse(fs.readFileSync(deckPath, "utf8")).revision, 7);
  } finally {
    await deck.shutdown();
  }
});

test("a failed game write leaves the visible Bingo state unchanged", (t) => {
  const root = workspace(t);
  const filename = path.join(root, "system", "overlay-games.json");
  const doc = require("../public/core/overlay-model").document({
    id: "doc",
    widgets: [{ id: "game", type: "bingo", visible: true, gridSize: 2 }],
  });
  const games = require("../src/domains/overlays/overlay-games")({
    runtimeDir: root,
    documents: () => [doc],
  });
  const id = doc.widgets[0].id;
  fs.mkdirSync(filename);
  assert.throws(() => games.control(doc.id, id, "mark", { cell: 1, version: 0 }));
  assert.deepEqual(games.snapshot()[doc.id][id].marks, []);
  fs.rmdirSync(filename);
  assert.equal(games.control(doc.id, id, "mark", { cell: 1, version: 0 }).ok, true);
  assert.deepEqual(games.snapshot()[doc.id][id].marks, [0]);
  games.close();
  fs.copyFileSync(filename, filename + ".bak");
  fs.writeFileSync(filename, '{"version":1,"states":{"broken":null}}');
  const recovered = require("../src/domains/overlays/overlay-games")({
    runtimeDir: root,
    documents: () => [doc],
  });
  assert.deepEqual(recovered.snapshot()[doc.id][id].marks, [0]);
  assert.equal(recovered.error(), "");
  recovered.close();
});

test("Core isolates a damaged Soundboard library and preserves its data", async (t) => {
  const root = workspace(t);
  const filename = path.join(root, "soundboard", "library.json");
  fs.mkdirSync(path.dirname(filename));
  fs.writeFileSync(filename, "{damaged");
  const app = require("../src/app/core/create-core-server")({ runtimeDir: root, dryRun: true });
  t.after(() => app.services.lifecycle.stopAll());
  assert.equal(
    app.services.desktopActions.soundboard.snapshot().error,
    "soundboard_storage_invalid",
  );
  assert.equal(fs.readFileSync(filename, "utf8"), "{damaged");
  fs.writeFileSync(filename + ".bak", "[]");
  await app.services.desktopActions.soundboard.refresh(true);
  assert.notEqual(
    app.services.desktopActions.soundboard.snapshot().error,
    "soundboard_storage_invalid",
  );
  assert.equal(fs.readFileSync(filename, "utf8"), "{damaged");
});

test("operators can recover libraries through the UI while invalid copies stay available", async (t) => {
  const root = workspace(t);
  const files = {
    deck: path.join(root, "system", "control-deck.json"),
    overlays: path.join(root, "system", "stream-overlays.json"),
  };
  fs.writeFileSync(files.deck, "{damaged deck");
  fs.writeFileSync(files.deck + ".bak", "{damaged deck backup");
  fs.writeFileSync(files.overlays, "{damaged overlays");
  const core = require("../src/app/core/create-core-server")({ runtimeDir: root, dryRun: true });
  const server = await new Promise((resolve) => {
    const listener = core.app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(async () => {
    await core.services.lifecycle.stopAll();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const post = (route, reset, origin) =>
    fetch(base + route, {
      method: "POST",
      headers: { "content-type": "application/json", ...(origin && { origin }) },
      body: JSON.stringify({ reset }),
    });
  const blocked = await post("/api/control-deck/recovery", true, "https://foreign.invalid");
  assert.equal(blocked.status, 403);
  const refused = await post("/api/control-deck/recovery", false);
  assert.equal((await refused.json()).error, "storage_recovery_reset_required");
  assert.equal(fs.readFileSync(files.deck, "utf8"), "{damaged deck");

  const browser = await require("playwright").chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(base);
    const deck = page.getByRole("button", { name: "Recover button deck" });
    page.once("dialog", (dialog) => void dialog.accept());
    await deck.click();
    await deck.waitFor({ state: "hidden" });
    const saved = fs
      .readdirSync(path.dirname(files.deck))
      .filter((name) => name.includes(".recovery-"));
    assert.deepEqual(
      saved.map((name) => fs.readFileSync(path.join(root, "system", name), "utf8")).sort(),
      ["{damaged deck", "{damaged deck backup"],
    );
    assert.equal(JSON.parse(fs.readFileSync(files.deck)).revision, 1);

    await page.goto(base + "/overlay-designer.html");
    const overlays = page.getByRole("button", { name: "Recover overlay library" });
    await overlays.waitFor();
    fs.writeFileSync(files.overlays + ".bak", '{"revision":8,"documents":[]}');
    await overlays.click();
    await page.getByText("Overlay library recovered.", { exact: true }).waitFor();
    assert.equal(JSON.parse(fs.readFileSync(files.overlays)).revision, 8);
  } finally {
    await browser.close();
  }
});

test("explicit cross-brand replacement keeps logical identity and drops old transport settings", () => {
  const pairing = require("../src/domains/fixtures/direct-fixture-pairing");
  const existing = {
    id: "desk",
    brand: "hue",
    name: "Desk",
    zone: "studio",
    enabled: true,
    engineEnabled: true,
    twitchEnabled: false,
    bridgeIp: "192.0.2.10",
    lightId: 7,
    extras: { productName: "old device" },
  };
  const result = pairing.plan({
    brand: "wiz",
    fixtures: [existing],
    replaceFixtureId: "desk",
    targets: [{ ip: "192.0.2.20", hardwareId: "AABBCCDDEEFF", moduleName: "new device" }],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.updates[0], {
    id: "desk",
    name: "Desk",
    zone: "studio",
    brand: "wiz",
    enabled: true,
    engineEnabled: true,
    twitchEnabled: false,
    customEnabled: undefined,
    ip: "192.0.2.20",
    hardwareId: "AABBCCDDEEFF",
    extras: { moduleName: "new device" },
  });
});
