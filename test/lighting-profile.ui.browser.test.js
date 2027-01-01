const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { chromium } = require("playwright");

const createCoreServer = require("../src/app/core/create-core-server");

test("operator can route mixed fixtures and apply a default profile from the HUD", async (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-profile-ui-"));
  const created = createCoreServer({ runtimeDir, dryRun: true });
  created.services.lightingCore.fixtureRegistry.upsertFixtures([
    {
      id: "hue-desk",
      name: "Desk",
      brand: "hue",
      bridgeIp: "192.0.2.2",
      username: "test-user",
      lightId: 1,
      engineEnabled: true,
    },
    {
      id: "wiz-wall",
      name: "Wall",
      brand: "wiz",
      ip: "192.0.2.3",
      engineEnabled: true,
    },
  ]);
  const server = await new Promise((resolve) => {
    const listener = created.app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  let browser;
  t.after(async () => {
    if (browser) await browser.close();
    await created.services.lifecycle.stopAll();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(runtimeDir, { recursive: true, force: true });
  });
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  await page.addInitScript(() => Object.defineProperty(crypto, "randomUUID", { value: undefined }));
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`, {
    waitUntil: "networkidle",
  });
  await page.locator('[data-tab="lights"]').click();
  await page.locator('[data-light-tab="profiles"]').click();
  await page.locator('[data-studio-tab="profiles"]').click();
  await page.locator("#lightingProfileAvailableFixtures .profileFixtureCard").first().waitFor();
  assert.equal(
    await page.locator("#lightingProfileFixtureSettings .profileTargetControls").count(),
    0,
  );
  await page.locator("#lightingProfileName").fill("Streaming default");
  await page.locator("#lightingProfileDefault").check();
  await page.locator('[data-fixture-id="hue-desk"] [data-route]').check();
  await page.locator('[data-fixture-id="hue-desk"] .profileFixtureSelect').click();
  await page.locator('#lightingProfileFixtureSettings [data-choice-value="temperature"]').click();
  await page.locator('[data-fixture-id="wiz-wall"] [data-route]').check();
  await page.locator('[data-fixture-id="wiz-wall"] .profileFixtureSelect').click();
  await page.locator('#lightingProfileFixtureSettings [data-field="color"]').fill("#123456");
  assert.equal(
    await page.locator("#lightingProfileFixtureSettings .profileTargetControls").count(),
    1,
  );
  await page.locator("#saveLightingProfile").click();
  await page.locator("#lightingProfileResult").filter({ hasText: "Profile saved" }).waitFor();
  await page.locator("#applyDefaultLightingProfile").click();
  await page
    .locator("#lightingProfileResult")
    .filter({ hasText: "Default profile applied to 2 fixtures" })
    .waitFor();
  await page.locator('[data-light-tab="control"]').click();
  await page.locator('[data-led-view="profiles"]').click();
  const quickProfile = page
    .locator("#lightingProfileQuickBar .profileQuickButton")
    .filter({ hasText: "Streaming default" });
  const activated = page.waitForRequest((request) =>
    request.url().endsWith("/lighting-profiles/streaming-default/apply"),
  );
  await quickProfile.click();
  assert.deepEqual((await activated).postDataJSON().fixtureIds, ["hue-desk", "wiz-wall"]);
  await page
    .locator("#lightingProfileQuickStatus")
    .filter({ hasText: "applied to 2 lights" })
    .waitFor();
  const quickEditor = page.locator("#ledProfileEditor");
  await page.locator('[data-led-target="fixture:wiz-wall"]').click();
  await page.locator("#ledProfileFixture").selectOption("wiz-wall");
  const preview = page.waitForRequest((request) =>
    request.url().endsWith("/lighting-profiles/streaming-default/apply"),
  );
  await quickEditor.locator('[data-field="brightness"]').fill("45");
  const previewBody = (await preview).postDataJSON();
  assert.deepEqual(previewBody.overrides.fixtureTargets, {
    "wiz-wall": { brightness: 45 },
  });
  assert.deepEqual(previewBody.fixtureIds, ["wiz-wall"]);
  await page.locator("#lightingProfileQuickStatus").filter({ hasText: "1 light" }).waitFor();
  const reset = page.waitForRequest((request) =>
    request.url().endsWith("/lighting-profiles/streaming-default/apply"),
  );
  await quickEditor.getByRole("button", { name: "Reset changes" }).click();
  assert.deepEqual((await reset).postDataJSON().overrides.fixtureTargets, {});
  const liveAgain = page.waitForRequest((request) =>
    request.url().endsWith("/lighting-profiles/streaming-default/apply"),
  );
  await quickEditor.locator('[data-field="brightness"]').fill("45");
  await liveAgain;
  await quickEditor.getByRole("button", { name: "Save changes" }).click();
  await page
    .locator("#lightingProfileQuickStatus")
    .filter({ hasText: "Streaming default saved." })
    .waitFor();
  await page.locator('[data-led-target="fixture:wiz-wall"]').click();
  const sunsetActivated = page.waitForRequest((request) =>
    request.url().endsWith("/lighting-profiles/public-sunset/apply"),
  );
  await page.locator('[data-quick-profile="public-sunset"]').click();
  assert.deepEqual((await sunsetActivated).postDataJSON().fixtureIds, ["wiz-wall"]);
  await quickEditor.locator('[data-field="brightness"]').fill("31");
  await quickEditor.getByLabel("Profile name").fill("Desk sunset");
  await quickEditor.getByRole("button", { name: "Save as profile" }).click();
  await page
    .locator("#lightingProfileQuickStatus")
    .filter({ hasText: "Desk sunset saved." })
    .waitFor();
  await page.locator('[data-tab="dashboard"]').click();
  await page.locator("#deckButtonMode").click();
  await page.locator("#deckAddButton").click();
  await page.getByRole("button", { name: "Run an action", exact: true }).click();
  await page.locator('[data-deck-action="lighting.profile:streaming-default"]').click();
  assert.equal(await page.locator("#deckButtonSymbol").inputValue(), "💡");
  assert.equal(
    await page
      .locator('#deckEditor [aria-label="Button appearance preview"]')
      .getAttribute("data-profile-leds"),
    "2",
  );
  await page.locator("#deckSaveButton").click();
  const profileButton = page
    .locator("#deckGrid .deckButton")
    .filter({ hasText: "Streaming default" });
  await profileButton.waitFor();
  assert.equal(await profileButton.getAttribute("data-profile-leds"), "2");
  assert.equal(await profileButton.getAttribute("data-profile-lighting"), "true");
  await profileButton.click();
  await page.waitForFunction(
    () =>
      document.querySelector('#deckGrid [data-profile-lighting="true"]')?.dataset.ledState ===
      "active",
  );
  await page.waitForFunction(
    () =>
      document.querySelector('#deckGrid [data-profile-lighting="true"]')?.dataset.ledState ===
      "rest",
    undefined,
    { timeout: 2000 },
  );
  const origin = new URL(page.url()).origin;
  const saved = await (await fetch(origin + "/lighting-profiles")).json();
  const changed = saved.profiles.find((p) => p.id === "streaming-default");
  assert.equal(changed.fixtureTargets["wiz-wall"].brightness, 45);
  const sunset = saved.profiles.find((p) => p.name === "Desk sunset");
  assert.deepEqual(Object.keys(sunset.fixtureTargets), ["wiz-wall"]);
  assert.equal(sunset.sharedTarget.brightness, 31);
  assert.equal(saved.profiles.find((p) => p.id === "public-sunset").sharedTarget.brightness, 50);
  changed.fixtureTargets["wiz-wall"].color = "#ff00aa";
  assert.equal(
    (
      await fetch(origin + "/lighting-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin },
        body: JSON.stringify(changed),
      })
    ).status,
    200,
  );
  await page.waitForFunction(() =>
    document
      .querySelector('#deckGrid [data-profile-lighting="true"] .deckLedSource')
      ?.style.getPropertyValue("--profile-leds")
      .includes("#ff00aa73"),
  );
  await page.locator("#deckEdit").click();
  await profileButton.click();
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  await page.locator("#deckButtonColor").fill("#abcdef");
  assert.equal(await page.locator("#deckButtonProfileColors").isChecked(), false);
  await page.locator("#deckSaveButton").click();
  await page.locator("#deckEditor").waitFor({ state: "hidden" });
  assert.equal(await profileButton.getAttribute("data-profile-lighting"), "false");
  await page.locator("#deckAddButton").click();
  await page.getByLabel("Public button preset", { exact: true }).selectOption("public-sunset");
  const sunsetPreview = page.locator('#deckEditor [aria-label="Button appearance preview"]');
  const palette = (tile) =>
    tile.locator(".deckLedSource").evaluate((el) => el.style.getPropertyValue("--profile-leds"));
  const expected = await palette(sunsetPreview);
  assert.match(
    await page.locator("#deckEditor .deckEditorPreviewDock p").textContent(),
    /Following 2 fixtures/,
  );
  assert.equal(await sunsetPreview.getAttribute("data-profile-leds"), "2");
  assert.equal(expected.match(/#f1773d80/gi)?.length, 2);
  await page.locator("#deckSaveButton").click();
  await page.locator("#deckEditor").waitFor({ state: "hidden" });
  const globalButton = page.locator("#deckGrid .deckButton").filter({ hasText: "Sunset lights" });
  await globalButton.waitFor();
  assert.equal(await palette(globalButton), expected);
  assert.equal(await globalButton.getAttribute("data-profile-lighting"), "true");
  await page.getByRole("button", { name: "Button settings", exact: true }).click();
  await page.locator("#deckStyleBacklight").fill("42");
  await page.locator("#deckApplyStyle").click();
  await page
    .locator("#deckSettings .deckEditorNotice")
    .filter({ hasText: "Style saved" })
    .waitFor();
  await page.locator("#deckSettingsClose").click();
  assert.equal(await palette(globalButton), expected);
  assert.equal(
    await globalButton.evaluate((el) => el.style.getPropertyValue("--deck-backlight")),
    "0.42",
  );
  assert.equal(await profileButton.getAttribute("data-profile-lighting"), "false");
  const deck = created.services.controlDeck.snapshot();
  const toggleButton = deck.config.pages
    .flatMap((row) => row.buttons)
    .find((row) => row.title.includes("Sunset lights"));
  toggleButton.alternateSteps = structuredClone(toggleButton.steps);
  toggleButton.toggleStates = {
    off: { label: "Sunset off", symbol: "○", color: "#445566" },
    on: { label: "Sunset on", symbol: "●", color: "#ffaa00" },
  };
  created.services.controlDeck.save(deck.config, deck.revision);
  await page.waitForFunction(() =>
    [...document.querySelectorAll("#deckGrid .deckButton")].some(
      (tile) =>
        tile.textContent.includes("Sunset lights") && tile.dataset.profileLighting === "true",
    ),
  );
  const toggleTile = page.locator("#deckGrid .deckButton").filter({ hasText: "Sunset lights" });
  assert.equal(await palette(toggleTile), expected);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-tab="lights"]').click();
  await page.locator('[data-light-tab="profiles"]').click();
  await page
    .locator('#lightingProfileCards .lightingProfileCard[data-profile-id="streaming-default"]')
    .click();
  await page.locator('[data-fixture-id="wiz-wall"] .profileFixtureSelect').click();
  assert(await page.locator("#lightingProfileFixtureSettings").isVisible());
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    true,
  );
  assert.deepEqual(errors, []);
});
