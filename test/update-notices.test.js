const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const notices = require("../src/domains/system/update-notices");
function runtime(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "update notices "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("new installs stay quiet and upgrades keep independent dismissals across restarts", (t) => {
  const dir = runtime(t);
  const first = notices(dir, "1.0.9").snapshot();
  assert.equal(first.patch, false);
  assert.equal(first.review, false);
  const upgrade = notices(dir, "1.0.10");
  assert.equal(upgrade.snapshot().patch, true);
  assert.equal(upgrade.dismiss({ version: first.version, notice: "patch" }), false);
  assert.equal(upgrade.dismiss({ version: "1.0.10", notice: "patch" }), true);
  const restart = notices(dir, "1.0.10");
  assert.equal(restart.snapshot().patch, false);
  assert.equal(restart.snapshot().review, true);
  restart.dismiss({ version: "1.0.10", notice: "review" });
  assert.equal(notices(dir, "1.0.10").snapshot().review, false);
  assert.equal(notices(dir, "1.0.9").snapshot().patch, false);
  const next = notices(dir, "1.1.0").snapshot();
  assert.ok(next.patch && next.review);
});
test("previous updater records trigger the bundled release notes", (t) => {
  const dir = runtime(t);
  const version = require("../package.json").releaseVersion;
  fs.mkdirSync(path.join(dir, "updates"));
  fs.writeFileSync(
    path.join(dir, "updates", "pending-health.json"),
    JSON.stringify({ updatedVersion: version }),
  );
  const state = notices(dir).snapshot();
  assert.ok(state.patch && state.review && state.sections.length);
});

const { chromium } = require("playwright");

const createCoreServer = require("../src/app/core/create-core-server");

test("upgraded Dashboard shows notes once and keeps setup available", async (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-hud-"));
  notices(runtimeDir, "0.0.1");
  const { app, services } = createCoreServer({
    runtimeDir,
    dryRun: true,
    fixtureSecretVaultOptions: require("./support/fixture-vault-codec.cjs"),
  });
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
  const url = `http://127.0.0.1:${server.address().port}`;

  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(7000);
  const saved = () =>
    page.waitForResponse(
      (r) => r.url().endsWith("/api/presentation/update-notices") && r.status() === 204,
    );
  const opened = saved();
  await page.goto(url);
  await page.locator(".patchPage[open]").waitFor();
  await opened;
  assert.ok(await page.locator(".patchPage").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.keyboard.press("Escape");
  await page.reload();
  await page.locator(".updateReview").waitFor();
  assert.equal(await page.locator(".patchPage[open]").count(), 0);
  await page.locator(".updateReview").getByText("Patch notes").click();
  await page.locator(".patchPage button").click();
  const hidden = saved();
  await page.locator(".updateReview").getByText("Dismiss").click();
  await hidden;
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await page.locator(".updateReview").count(), 0);
  assert.equal(await page.locator("#showSetupGuide").count(), 1);
});
