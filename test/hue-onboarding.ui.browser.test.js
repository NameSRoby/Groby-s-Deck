const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const createCoreServer = require("../src/app/core/create-core-server");

test("Hue onboarding explains each discovery and pairing step", async (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-hue-ui-"));
  const { app, services } = createCoreServer({ runtimeDir, dryRun: true });
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  let browser;
  t.after(async () => {
    if (browser) await browser.close();
    await services.lifecycle.stopAll();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(runtimeDir, { recursive: true, force: true });
  });

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 1100, height: 850 },
  });
  const calls = [];
  await page.route("**/hue/discover", (route) => {
    calls.push("discover");
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "hue",
        count: 1,
        targets: [
          {
            label: "Hue Bridge",
            addressHint: "192.168.x.x",
            selectionToken: "selection",
          },
        ],
      }),
    });
  });
  await page.route("**/hue/pair/prepare", (route) => {
    calls.push("prepare");
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        pairingToken: "pairing",
        expiresInSeconds: 60,
      }),
    });
  });
  await page.route("**/hardware/discovery/select", (route) => {
    calls.push("select");
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        kind: "hue",
        address: "192.0.2.20",
        oneTimeReveal: true,
      }),
    });
  });
  await page.route("**/hue/pair", (route) => {
    calls.push("pair");
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        setupToken: "setup",
        lights: [{ lightId: 1, name: "Desk Left", productName: "Hue color lamp" }],
        entertainmentAreas: [],
      }),
    });
  });
  await page.route("**/hue/onboarding/commit", async (route) => {
    calls.push("commit");
    const body = route.request().postDataJSON();
    assert.equal(body.setupToken, "setup");
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        installed: [{ id: "desk-left", name: "Desk Left", lightId: 1, zone: body.zone }],
      }),
    });
  });

  await page.goto(`http://127.0.0.1:${server.address().port}`, {
    waitUntil: "domcontentloaded",
  });
  await page.locator('[data-tab="lights"]').click();
  await page.getByRole("tab", { name: "FIXTURES", exact: true }).click();
  assert.equal(await page.locator("#pairHueManual").isDisabled(), true);
  await page.locator("#discoverHue").click();
  await page
    .locator("#fixtureActionResult")
    .filter({ hasText: "NEXT: PRESS THE PHYSICAL BUTTON" })
    .waitFor();
  assert.equal(await page.locator("#pairHueManual").isEnabled(), true);
  await page.locator("#pairHueManual").hover();
  await page.locator(".hudTooltip").waitFor({ state: "visible", timeout: 2500 });
  assert.match(await page.locator(".hudTooltip").textContent(), /physical link button/i);
  await page.locator("#pairHueManual").click();
  await page.getByRole("button", { name: "SAVE SELECTED" }).waitFor();
  assert.deepEqual(calls, ["discover", "select", "prepare", "pair"]);
  assert.equal(await page.locator(".hueSetupOptions label:first-child input").count(), 1);
  await page.getByRole("button", { name: "SAVE SELECTED" }).click();
  await page.locator("#fixtureActionResult").filter({ hasText: "Saved 1 Hue light." }).waitFor();
  const details = page.locator("#fixtureActionResultDeveloperDetails");
  assert.equal(await details.isHidden(), true);
  await page.locator("#themeButton").click();
  await page.locator("#developerMode").check();
  await details.waitFor({ state: "visible" });
  assert.match(await details.textContent(), /desk-left/);
  assert.deepEqual(calls, ["discover", "select", "prepare", "pair", "commit"]);
});

test("WiZ setup shows already paired lights, keeps results open and replaces a saved fixture", async (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "groby-wiz-pairing-ui-"));
  const { app, services } = createCoreServer({ runtimeDir, dryRun: true });
  const { fixtureRegistry } = services.lightingCore;
  for (const [id, name, ip] of [
    ["wiz-existing-desk", "Desk fixture", "192.0.2.2"],
    ["wiz-existing-wall", "Wall fixture", "192.0.2.3"],
  ]) {
    assert.equal(
      fixtureRegistry.upsertFixture({
        id,
        name,
        ip,
        brand: "wiz",
        zone: "studio",
        enabled: true,
        twitchEnabled: false,
      }).ok,
      true,
    );
  }
  let devices = ["192.0.2.1", "192.0.2.2", "192.0.2.3"].map((ip) => ({ ip }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    await services.lifecycle.stopAll();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(runtimeDir, { recursive: true, force: true });
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 } });
  page.setDefaultTimeout(7500);
  await page.route("**/wiz/discover", (route) =>
    route.fulfill({
      json: {
        ok: true,
        kind: "wiz",
        count: devices.length,
        targets: services.hardwareOnboarding.recordDiscovery("wiz", devices),
      },
    }),
  );
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  async function openMusic() {
    await page.locator('[data-tab="lights"]').click();
    await page.locator('[data-light-tab="music"]').click();
  }
  await openMusic();
  await page
    .locator('#music-fixtureChoices [data-fixture-id="wiz-existing-desk"]')
    .waitFor({ state: "attached" });
  await page.locator('[data-tab="lights"]').click();
  await page.getByRole("tab", { name: "FIXTURES", exact: true }).click();
  await page.locator('[data-fixture-brand="wiz"]').click();
  assert.equal(
    await page.evaluate(() =>
      Boolean(
        document
          .querySelector("#fixtureEditor")
          .compareDocumentPosition(document.querySelector("#fixtureRows")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ),
    true,
  );
  await page.locator("#discoverWiz").click();
  const discovered = page.locator("#fixtureLanDiscovery");
  await discovered.getByText("3 WiZ lights found.").waitFor();
  const third = discovered.locator(".discoveryRow").filter({ hasText: "WiZ device 3" });
  assert.match(await third.textContent(), /Already paired.*Wall fixture/i);
  assert.equal(await third.getByRole("button", { name: "Add", exact: true }).count(), 0);
  await discovered.getByLabel("Zone for new fixtures").fill("ceiling");
  const first = discovered.locator(".discoveryRow").filter({ hasText: "WiZ device 1" });
  assert.deepEqual(await first.getByRole("button").allTextContents(), [
    "Identify light",
    "Add",
    "Replace",
  ]);
  await first.getByRole("button", { name: "Add", exact: true }).click();
  await discovered.getByText("Added WiZ device 1.").waitFor();
  await discovered.getByRole("button", { name: "View saved fixture" }).click();
  assert.equal(await page.locator("#fixtureRows tr:focus").count(), 1);
  assert.match(await page.locator("#fixtureRows tr:focus").textContent(), /ceiling/i);
  assert.equal(await discovered.locator(".discoveryRow").count(), 3);

  devices = [
    { ip: "192.0.2.4", roomName: "Replacement bulb", mac: "02:00:00:00:00:04" },
    { ip: "192.0.2.7", roomName: "Second new bulb", mac: "02:00:00:00:00:07" },
  ];
  const wall = page.locator('[data-fixture-row="wiz-existing-wall"]');
  assert.equal(await wall.getByRole("button", { name: /replace/i }).count(), 0);
  await page.locator("#discoverWiz").click();
  await discovered
    .locator(".discoveryRow")
    .filter({ hasText: "Replacement bulb" })
    .getByRole("button", { name: "Replace", exact: true })
    .click();
  await page
    .locator("#fixtureReplacement")
    .getByText(/routing settings carry over/i)
    .waitFor();
  await wall.getByRole("button", { name: "Identify saved", exact: true }).waitFor();
  await wall.getByRole("button", { name: "Choose fixture", exact: true }).click();
  assert.notEqual(
    fixtureRegistry.getFixtures().find((row) => row.id === "wiz-existing-wall").ip,
    "192.0.2.4",
  );
  await page.locator("#fixtureReplacementConfirm").click();
  await discovered.getByText("Replaced hardware for Wall fixture.").waitFor();
  const saved = fixtureRegistry.getFixtures().find((row) => row.id === "wiz-existing-wall");
  assert.deepEqual(
    [saved.name, saved.zone, saved.twitchEnabled, saved.ip],
    ["Wall fixture", "studio", false, "192.0.2.4"],
  );
  assert.equal(
    fixtureRegistry.getFixtures().some((row) => row.name === "Replacement bulb"),
    false,
  );
  assert.equal(await wall.isVisible(), true);
  await discovered
    .locator(".discoveryRow")
    .filter({ hasText: "Second new bulb" })
    .getByRole("button", { name: "Add", exact: true })
    .click();
  await discovered.getByText("Added Second new bulb.").waitFor();
  await page.locator("#fixtureIp").fill("192.0.2.5");
  await page.locator("#replaceFixtureFromForm").click();
  await wall.getByRole("button", { name: "Choose fixture", exact: true }).click();
  await page.locator("#fixtureReplacementConfirm").click();
  await page
    .locator("#fixtureListResult")
    .getByText("Replaced hardware for Wall fixture.")
    .waitFor();
  assert.equal(fixtureRegistry.getFixtures().find((row) => row.id === saved.id).ip, "192.0.2.5");
  assert.equal(fixtureRegistry.getFixtures().find((row) => row.id === saved.id).zone, "studio");
  await wall.getByRole("checkbox", { name: "Twitch control" }).check();
  await page
    .locator("#fixtureListResult")
    .getByText("Wall fixture: Twitch control enabled.")
    .waitFor();
  assert.equal(
    fixtureRegistry.getFixtures().find((row) => row.id === saved.id).twitchEnabled,
    true,
  );
  await wall.getByRole("checkbox", { name: "Enabled", exact: true }).uncheck();
  await page.locator("#fixtureListResult").getByText("Wall fixture: fixture disabled.").waitFor();
  assert.equal(fixtureRegistry.getFixtures().find((row) => row.id === saved.id).enabled, false);
  const added = fixtureRegistry.getFixtures().find((row) => row.name === "WiZ device 1");
  await page
    .locator(`#lightTarget option[value="fixture:${added.id}"]`)
    .waitFor({ state: "attached" });
  await openMusic();
  await page.getByRole("button", { name: "Audio & lights", exact: true }).click();
  const musicRow = page.locator(`#music-fixtureChoices [data-fixture-id="${added.id}"]`);
  const applied = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/music-to-light/fixtures") &&
      response.request().method() === "PUT",
  );
  await musicRow.getByRole("checkbox").check();
  const savedBinding = await (await applied).json();
  assert.equal(savedBinding.ok, true, JSON.stringify(savedBinding.error));
  assert.equal(
    savedBinding.value.bindings.fixtures.some((binding) => binding.id === added.id),
    true,
  );

  await page.route("**/govee/discover", (route) =>
    route.fulfill({
      json: {
        ok: true,
        count: 1,
        targets: services.hardwareOnboarding.recordDiscovery("govee", [{ ip: "192.0.2.6" }]),
      },
    }),
  );
  await page.locator('[data-tab="lights"]').click();
  await page.getByRole("tab", { name: "FIXTURES", exact: true }).click();
  await page.locator('[data-fixture-brand="govee"]').click();
  await page.locator("#discoverGovee").click();
  await discovered.getByRole("button", { name: "Replace", exact: true }).click();
  const replacement = page.locator("#fixtureReplacement");
  await wall.getByRole("button", { name: "Choose fixture", exact: true }).click();
  await replacement.getByText(/check strip calibration/i).waitFor();
  await page.locator("#fixtureReplacementConfirm").click();
  await discovered.getByText("Replaced hardware for Wall fixture.").waitFor();
  const changedBrand = fixtureRegistry.getFixtures().find(({ id }) => id === saved.id);
  assert.deepEqual(
    [
      changedBrand.brand,
      changedBrand.ip,
      changedBrand.zone,
      changedBrand.enabled,
      changedBrand.twitchEnabled,
    ],
    ["govee", "192.0.2.6", "studio", false, true],
  );
});
