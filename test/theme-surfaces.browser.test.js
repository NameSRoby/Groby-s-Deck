const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { chromium, firefox } = require("playwright");
const createCore = require("../src/app/core/create-core-server");
const createExtension = require("../src/app/optional/create-feature-platform-extension");
const derive = require("../public/core/presentation-colors");
const { profiles, restorePresentationProfile } = require("../public/core/presentation-profiles");
const rgb = (hex) =>
  "rgb(" + [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ") + ")";

test("the legacy default palette migrates while custom surfaces and readable accent text remain explicit", () => {
  const old = { bg: "#050507", surface: "#121a2f", accent: "#8b001f", text: "#eaeaea", glow: 65 };
  assert.equal(derive(old).surface, "#19191f");
  assert.equal(derive({ ...old, glow: 24 }).surface, "#121a2f");
  assert.equal(derive({ ...old, accent: "#eeee22" })["accent-text"], "#000000");
  assert.equal(derive(old)["accent-text"], "#ffffff");
});

test("only unmodified saved presets receive the contrast update", () => {
  const saved = { ...profiles.midnight, accent: "#8b001f", surface: "#19191f" };
  assert.deepEqual(restorePresentationProfile(saved), profiles.midnight);
  const { secondary, ...older } = saved;
  assert.deepEqual(restorePresentationProfile(older), profiles.midnight);
  for (const key of Object.keys(saved)) {
    const custom = { ...saved, [key]: key === "glow" ? 51 : "#aabbcc" };
    assert.deepEqual(restorePresentationProfile(custom), custom);
  }
  assert.deepEqual(restorePresentationProfile(profiles.twilight), profiles.twilight);
});

test("the built-in profiles keep primary buttons and selected states readable", () => {
  const luminance = (hex) =>
    [1, 3, 5].reduce((sum, offset, index) => {
      const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return (
        sum +
        (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) *
          [0.2126, 0.7152, 0.0722][index]
      );
    }, 0);
  const contrast = (a, b) => {
    const values = [luminance(a), luminance(b)];
    return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
  };
  for (const [name, profile] of Object.entries(profiles)) {
    const theme = derive(profile);
    assert.ok(contrast(theme.surface, theme.bg) >= 1.35, name);
    assert.ok(contrast(theme.surface, theme.panel) >= 1.14, name);
    assert.ok(contrast(theme.accent, theme.panel) >= 2.9, name);
    assert.ok(contrast(theme.muted, theme.raised) >= 5, name);
    assert.ok(contrast(theme["accent-text"], theme.accent) >= 4.5, name);
    assert.ok(contrast(theme["accent-ink"], theme.shaded) >= 4.5, name);
    assert.ok(contrast(theme.focus, theme.raised) >= 3, name);
  }
});

// Sampling the actual composite catches gradients that differ at the iframe
// edge even when both documents report the same CSS background color.
async function assertSeamlessPlayer(page) {
  const frame = page.locator('iframe[data-page-id="player"]');
  await frame
    .contentFrame()
    .frameLocator("#surface")
    .locator("html.native-feature .playerProviderPicker")
    .waitFor();
  const bounds = await frame.boundingBox();
  const clip = { x: Math.round(bounds.x) - 6, y: Math.round(bounds.y) + 14, width: 12, height: 1 };
  const pixels = await page.screenshot({ clip });
  const difference = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const context = document.createElement("canvas").getContext("2d");
    context.drawImage(image, 0, 0);
    const row = context.getImageData(0, 0, image.width, 1).data;
    return Math.max(
      ...[0, 1, 2].map((channel) => Math.abs(row[channel] - row[row.length - 4 + channel])),
    );
  }, pixels.toString("base64"));
  assert.ok(difference <= 1, "The player edge must blend into the feature panel");
}

for (const engine of [chromium, firefox])
  test(`${engine.name()}: palettes cover Core, feature frames and standalone tools; outside clicks dismiss surfaces`, async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "groby-theme-surfaces-"));
    for (const id of ["song-request", "twitch-integration"])
      fs.cpSync(path.join(__dirname, "../features", id), path.join(root, "installed", id), {
        recursive: true,
      });
    const created = createCore({
      rootDir: path.resolve(__dirname, ".."),
      runtimeDir: path.join(root, "runtime"),
      dryRun: true,
      capabilities: { features: true },
      extend: createExtension({
        featuresRoot: path.join(root, "installed"),
        runtimeRoot: path.join(root, "workers"),
        allowUnsafeRuntime: true,
        providers: {
          "spotify.desktop.host.v1/status": () => ({
            ok: true,
            connected: false,
            ready: false,
            installation: { prepared: true },
            capacity: { limit: 10, queued: 0 },
            handoffs: [],
          }),
        },
      }),
    });
    await created.extension.startup;
    const server = await new Promise((resolve) => {
      const s = created.app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const browser = await engine.launch({ headless: true });
    t.after(async () => {
      await browser.close();
      await created.extension.shutdown();
      await created.services.lifecycle.stopAll();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(root, { recursive: true, force: true });
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }),
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("https://www.youtube.com/**", (route) => route.abort());
    const base = "http://127.0.0.1:" + server.address().port;
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.locator('[data-tab="feature:song-request"]').click();
    await assertSeamlessPlayer(page);
    await page
      .locator('[data-panel="feature:song-request"]')
      .getByRole("button", { name: "Now Playing Sources", exact: true })
      .click();
    const sources = page
      .frameLocator('iframe[data-page-id="now-playing"]')
      .frameLocator("#surface");
    await sources.locator('.sourceCard[aria-pressed="true"]').waitFor();
    await page.locator("#themeButton").click();
    let palette;
    const secondaryColors = new Set();
    const names = Object.keys(profiles);
    assert.equal(await page.locator(".presetGrid [data-theme]").count(), names.length);
    assert.equal(
      await page.locator('[data-theme="midnight"]').getAttribute("aria-pressed"),
      "true",
    );
    for (const preset of names) {
      await page.locator(`[data-theme="${preset}"]`).click();
      palette = derive(
        await page.evaluate(() => JSON.parse(localStorage.getItem("ravelink.hud.theme"))),
      );
      secondaryColors.add(palette.secondary);
      const labels = await page
        .locator(
          ".tabButton.active, .lightSubtabs button.active, #music-live, .musicCalibrationButton",
        )
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const style = getComputedStyle(button);
            return [style.backgroundColor, style.color];
          }),
        );
      assert.ok(
        labels.some(([background]) => background === rgb(palette.accent)),
        preset,
      );
      for (const [background, color] of labels) {
        if (background === rgb(palette.accent))
          assert.equal(color, rgb(palette["accent-text"]), preset);
      }
      assert.notEqual(palette.raised, palette.surface, preset);
      assert.notEqual(palette.focus, palette.accent, preset);
      await sources
        .locator(".section")
        .first()
        .evaluate(
          (el, expected) =>
            new Promise((resolve, reject) => {
              let frames = 0;
              function check() {
                if (getComputedStyle(el).getPropertyValue("--secondary").trim() === expected)
                  resolve();
                else if (++frames > 120) reject(Error("Secondary color did not reach the feature"));
                else requestAnimationFrame(check);
              }
              check();
            }),
          palette.secondary,
        );
      assert.equal(
        await page.locator("#themePanel").evaluate((el) => getComputedStyle(el).backgroundColor),
        rgb(palette.panel),
        preset,
      );
      assert.equal(
        await page.locator("#themeButton").evaluate((el) => getComputedStyle(el).borderColor),
        rgb(palette.edge),
        preset,
      );
      assert.equal(
        await page.locator(`[data-theme="${preset}"]`).getAttribute("aria-pressed"),
        "true",
      );
      await page.waitForFunction(
        (expected) =>
          getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() ===
          expected,
        palette.accent,
      );
      await sources.locator('.sourceCard[aria-pressed="true"]').evaluate(
        (el, expected) =>
          new Promise((resolve, reject) => {
            let count = 0;
            const check = () => {
              if (getComputedStyle(el).borderTopColor === expected) resolve();
              else if (++count > 120) reject(Error("Source card ignored theme"));
              else requestAnimationFrame(check);
            };
            check();
          }),
        rgb(palette.accent),
      );
      assert.equal(
        await sources
          .locator(".section")
          .first()
          .evaluate((el) => getComputedStyle(el).backgroundColor),
        rgb(palette.panel),
      );
      assert.equal(
        await page
          .locator("#roomEditorStage")
          .evaluate((el) => getComputedStyle(el).borderTopColor),
        rgb(palette.edge),
      );
    }
    assert.equal(secondaryColors.size, names.length);
    await page.locator("h1").click();
    assert.equal(await page.locator("#themePanel").isVisible(), false);
    await page.evaluate(() => {
      const fixture = document.createElement("div");
      fixture.className = "deckGrid";
      fixture.id = "hoverFixture";
      fixture.style.cssText =
        "position:fixed;left:20px;top:160px;width:160px;height:150px;z-index:100";
      const button = document.createElement("button");
      button.className = "deckButton";
      button.textContent = "Custom green";
      button.style.setProperty("--deck-color", "#16a070");
      button.style.setProperty("--deck-backlight", "0.6");
      fixture.append(button);
      document.body.append(fixture);
    });
    await page.locator("#hoverFixture button").hover();
    await page.waitForFunction(
      (expected) =>
        getComputedStyle(document.querySelector("#hoverFixture button")).borderTopColor ===
        expected,
      rgb("#16a070"),
    );
    assert.equal(
      await page
        .locator("#hoverFixture button")
        .evaluate((el) => getComputedStyle(el).borderTopColor),
      rgb("#16a070"),
    );
    await page.locator("#hoverFixture").evaluate((el) => el.remove());
    await page.locator('[data-tab="feature:song-request"]').click();
    const feature = page
      .locator('[data-panel="feature:song-request"] iframe[data-page-id="player"]')
      .contentFrame()
      .locator("#surface")
      .contentFrame();
    await page
      .locator('[data-panel="feature:song-request"]')
      .getByRole("button", { name: "Player", exact: true })
      .click();
    await assertSeamlessPlayer(page);
    await feature
      .locator(
        '[data-choice-for="songPlayerProvider"] [data-choice-value="spotify"]:not([disabled])',
      )
      .click();
    await feature.locator("#spotifyOpenSetup").click();
    await feature.locator("#spotifyLaunch:not([disabled])").waitFor();
    assert.equal(
      await feature.locator("body").evaluate((el) => getComputedStyle(el).backgroundColor),
      rgb(palette.panel),
    );
    await feature.locator("#spotifyLaunch").hover();
    assert.equal(
      await feature.locator("#spotifyLaunch").evaluate((el) => getComputedStyle(el).borderColor),
      rgb("#1ed760"),
    );
    assert.doesNotMatch(
      await feature.locator("#spotifyLaunch").evaluate((el) => getComputedStyle(el).boxShadow),
      /139, 0, 31/,
    );
    await page.locator("#themeButton").click();
    await feature.locator("#spotifySetup h2").first().click();
    await page.locator("#themePanel").waitFor({ state: "hidden" });
    await feature.locator("body").evaluate(() => {
      const dialog = document.createElement("dialog");
      dialog.id = "dismissFixture";
      dialog.innerHTML = "<p>Draft settings</p><button>Keep editing</button>";
      dialog.style.cssText = "position:fixed;inset:20px auto auto 20px;margin:0";
      document.body.append(dialog);
      dialog.showModal();
    });
    await page.locator("h1").click();
    await feature.locator("#dismissFixture").waitFor({ state: "hidden" });
    await page.locator('[data-tab="feature:twitch-integration"]').click();
    const twitch = page
      .locator('[data-panel="feature:twitch-integration"] iframe')
      .contentFrame()
      .locator("#surface")
      .contentFrame();
    await twitch.locator(".native-feature").waitFor({ state: "attached" });
    assert.equal(
      await twitch.locator("body").evaluate((el) => getComputedStyle(el).backgroundColor),
      rgb(palette.panel),
    );
    const editor = await browser.newPage();
    await editor.goto(base + "/overlay-designer.html");
    await editor.waitForFunction(
      (expected) =>
        getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() === expected,
      palette.bg,
    );
    assert.equal(
      await editor.locator("html").evaluate((el) => getComputedStyle(el).backgroundColor),
      rgb(palette.bg),
    );
    assert.equal(
      await editor.locator(".layersPanel").evaluate((el) => getComputedStyle(el).backgroundColor),
      rgb(palette.panel),
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    assert.equal(
      await page
        .locator("html")
        .evaluate((el) => getComputedStyle(el).getPropertyValue("--surface").trim()),
      palette.surface,
    );
    await page.setViewportSize({ width: 320, height: 740 });
    await page.locator("#themeButton").click();
    assert.deepEqual(
      await page
        .locator(".presetGrid button")
        .evaluateAll((buttons) =>
          buttons
            .filter((button) => button.scrollWidth > button.clientWidth)
            .map((button) => button.textContent),
        ),
      [],
    );
    assert.deepEqual(errors, []);
  });
