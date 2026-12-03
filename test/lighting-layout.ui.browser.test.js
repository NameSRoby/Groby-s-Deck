const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const createServer = require("../src/app/core/create-core-server");

test("room layout places mixed-brand fixtures and explains segment capability boundaries", async (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-layout-ui-"));
  const created = createServer({ runtimeDir, dryRun: true });
  created.services.lightingCore.fixtureRegistry.upsertFixtures([
    {
      id: "hue-strip",
      name: "Hue strip",
      brand: "hue",
      bridgeIp: "192.0.2.2",
      username: "test",
      lightId: 1,
    },
    { id: "govee-strip", name: "Govee strip", brand: "govee", ip: "192.0.2.3" },
  ]);
  const routing = created.services.lightingCore.twitchLightRouting.snapshot();
  created.services.lightingCore.twitchLightRouting.save({
    ...routing,
    mode: "assignments",
    rules: [
      {
        id: "active-fixtures",
        name: "Active Fixtures",
        prefix: "",
        enabled: true,
        fixtureIds: ["hue-strip", "govee-strip"],
      },
    ],
  });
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
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const base = `http://127.0.0.1:${server.address().port}`;
  await page.goto(base, { waitUntil: "networkidle" });
  await page.locator('[data-tab="lights"]').click();
  await page.locator('[data-light-tab="profiles"]').click();
  const map = page.locator("#roomStudioStageMount #roomAnimationPreview");
  await map.waitFor({ state: "visible" });
  assert.equal(await page.locator("#lightingRoomMap").count(), 0);
  assert.equal(await page.locator('[data-light-tab="layout"]').count(), 0);
  assert.equal(await page.locator("#roomPreviewToggle").isVisible(), true);
  await page.locator("#roomEditPlacement").click();
  assert.deepEqual(errors, []);
  assert.equal(await page.locator("#roomGeometryFixture option").count(), 2);
  await page.locator('#roomFixtureRail [data-fixture="hue-strip"]').click();
  await page.locator("#roomGeometryType").selectOption("strip");
  await page.locator("#roomPositionX").fill("20");
  await page.locator("#roomPositionY").fill("30");
  await page.locator("#roomStripRotation").fill("90");
  await page.locator('#roomFixtureRail [data-fixture="govee-strip"]').click();
  await page.locator("#roomPositionX").fill("80");
  await page.locator("#roomPositionY").fill("70");
  await page.locator("#roomHeightDesk").click();
  await page.locator("#roomSaveGeometry").click();
  await page.locator("#roomGeometryNotice").filter({ hasText: "Room layout saved." }).waitFor();
  assert.equal(await page.locator("#roomFixtureRail button").count(), 2);
  const saved = await fetch(`${base}/lighting-layout`).then((response) => response.json());
  assert.equal(saved.placements["hue-strip"].kind, "strip");
  assert.equal(saved.placements["hue-strip"].rotation, 90);
  assert.equal(saved.placements["govee-strip"].z, 0.75 / saved.room.height);
  await page.getByText("Strip support", { exact: true }).click();
  assert.match(await page.locator(".roomLayoutSupport").innerText(), /WiZ RGBIC/);
  await page.locator('[data-light-tab="viewer"]').click();
  await page.locator('[data-viewer-section="preview"]').click();
  await page.locator("#controlRoutingTestInput").fill("red");
  await page.locator("#runControlRoutingTest").click();
  await page
    .locator("#controlRoutingTestResult")
    .filter({ hasText: "#ff0000 // 2 SENT // 0 FAILED" })
    .waitFor();

  assert.equal(await page.locator('[data-light-tab="lab"]').count(), 0);
  await page.locator('[data-light-tab="commands"]').click();
  await page.locator("#lightingDiagnostics > summary").click();
  await page.locator("#lightingLabFixtures .labFixtureCard").first().waitFor();
  assert.equal(await page.locator("#lightingLabFixtures .labFixtureCard").count(), 2);
  await page.locator('label:has([data-lab-excluded="hue-strip"])').click();
  await page.locator("#saveLightingProtection").click();
  await page.locator('[data-light-tab="viewer"]').click();
  await page.locator('[data-viewer-section="effects"]').click();
  await page.locator("#dynamicEffectSettings > summary").click();
  await page.locator("#labBrightnessLimit").fill("75");
  await page.locator("#saveLightingLab").click();
  await page.locator("#lightingLabNotice").filter({ hasText: "EFFECT SETTINGS SAVED" }).waitFor();
  assert.equal(await page.locator("[data-lab-latency]").count(), 0);
  await page.locator('[data-light-tab="commands"]').click();
  await page.locator("#labPreviewCommand").fill("red");
  await page.locator("#runLabPreview").click();
  await page.locator("#labPreviewResult").filter({ hasText: "1 TARGETS" }).waitFor();
  assert.equal(await page.locator("#lightingLabMap .previewTarget").count(), 1);
  assert.equal(await page.locator("#labChaseRouteName").count(), 0);
  await page.locator('[data-light-tab="profiles"]').click();
  assert.equal(await map.isVisible(), true);
  assert.equal(await page.locator("#roomPositionX").inputValue(), "80");
  await page.locator("#roomStudioLibraryMenu summary").click();
  await page.getByRole("button", { name: "Holiday Lights", exact: true }).click();
  await page.getByLabel("Animation name").fill("Test Holiday Layout");
  await page.getByRole("button", { name: "Add layer", exact: true }).click();
  await page.getByLabel("Effect", { exact: true }).selectOption("keyframes");
  await page.getByRole("button", { name: "Add keyframe", exact: true }).click();
  assert.equal(await page.locator(".roomKeyframe").count(), 3);
  await page.getByRole("button", { name: "Play preview", exact: true }).click();
  await page.getByRole("button", { name: "Pause preview", exact: true }).waitFor();
  await page.getByRole("button", { name: "Save animation", exact: true }).click();
  await page.getByText("Animation saved.", { exact: true }).waitFor();
  const library = await fetch(`${base}/api/room-animations`).then((response) => response.json());
  assert.equal(library.animations[0].animation.name, "Test Holiday Layout");
  assert.equal(library.animations[0].animation.layers.at(-1).frames.length, 3);
  assert.equal(library.playback.active, false);
  await page.setViewportSize({ width: 390, height: 900 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
    true,
  );
  assert.deepEqual(errors, []);
});
