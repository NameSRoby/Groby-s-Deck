/** Exercise shipped catalogs and quiet cross-tab navigation with empty user data. */
const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { chromium } = require("playwright");
const createCore = require("../src/app/core/create-core-server");
const createExtension = require("../src/app/optional/create-feature-platform-extension");
const { stageOfflineFeatures } = require("../scripts/stage-offline-features");
async function freshOffline(t, mods = false, welcome = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "groby-public-presets-"));
  const source = path.resolve(__dirname, "..");
  const bundled = path.join(root, "optional-components", "feature-packages");
  const installed = path.join(root, "features", "installed");
  await stageOfflineFeatures(source, bundled);
  assert.equal(fs.existsSync(installed), false);
  if (welcome) {
    fs.mkdirSync(path.join(root, "runtime/system"), { recursive: true });
    fs.writeFileSync(path.join(root, "runtime/system/welcome.pending"), "1");
  }
  const created = createCore({
    rootDir: source,
    runtimeDir: path.join(root, "runtime"),
    dryRun: true,
    capabilities: { features: true, mods },
    extend: createExtension({
      featuresRoot: installed,
      packageRoots: [bundled],
      installBundledDefaults: true,
      runtimeRoot: path.join(root, "workers"),
      allowUnsafeRuntime: false,
      providers: {
        "media.windows.now-playing.v1/control": async () => ({ ok: true, supported: false }),
      },
    }),
  });
  await created.extension.startup;
  const server = await new Promise((resolve) => {
    const s = created.app.listen(0, "127.0.0.1", () => resolve(s));
  });
  let browser;
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      try {
        await created.extension.shutdown();
      } finally {
        await created.services.lifecycle.stopAll();
        fs.rmSync(root, { recursive: true, force: true });
      }
    }
  });
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("https://www.youtube.com/**", (r) => r.abort());
  const base = "http://127.0.0.1:" + server.address().port;
  const api = async (url) => (await fetch(base + url)).json();
  const packages = await api("/api/features");
  assert.equal(
    packages.features.filter((f) => f.lifecycle === "active").length,
    2,
    JSON.stringify(packages.features.map((f) => [f.id, f.lifecycle, f.error])),
  );
  const catalog = await api("/api/control-deck/catalog");
  assert(catalog.value.presets.length >= 30);
  assert(catalog.value.presets.every((p) => p.public));
  const lightProfiles = (await api("/lighting-profiles")).profiles;
  assert.equal(lightProfiles.filter((p) => p.public).length, 7);
  assert(
    lightProfiles
      .filter((p) => p.public)
      .every((p) => Object.keys(p.fixtureTargets).length === 0 && !p.isDefault),
  );
  assert.equal(
    (await api("/api/control-deck/style-profiles")).value.profiles.filter((p) => p.public).length,
    10,
  );
  return { page, base, errors, api, root, catalog };
}
test("fresh offline installation has public presets, styles and free navigation without running actions", async (t) => {
  const { page, base, errors, api, root, catalog } = await freshOffline(t, false, true);
  // The guide is interactive while the feature catalog is still loading.
  const catalogGate = Promise.withResolvers();
  await page.route("**/api/features-available", async (route) => {
    await catalogGate.promise;
    await route.continue();
  });
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.locator(".setupWelcome[open]").waitFor({ timeout: 6000 });
  await page.locator(".setupDismiss").click();
  await page.getByRole("button", { name: "Keep guide open" }).click();
  assert.equal(await page.locator("#setupFeatureList").isVisible(), false);
  await page.locator(".setupNext").click();
  await page.locator('#setupGoals [value="requests"]').check();
  await page.locator(".setupStart").click();
  await page.locator(".setupStepsToggle").click();
  await page.locator('[data-setup-feature="method"]').waitFor();
  assert.deepEqual(
    await page
      .locator("#setupFeatureList li")
      .evaluateAll((rows) => rows.map((r) => r.dataset.setupFeature)),
    ["permissions", "twitch", "music", "method", "moderation", "playback"],
  );
  assert.equal(await page.locator('[data-tab="feature:twitch-integration"]').count(), 0);
  const cancelled = await page.evaluateHandle(async () => {
    const navigation = await import("/feature-navigation.js");
    const pending = navigation.openSetupDestination("songs");
    navigation.selectMainTab("dashboard");
    return { pending };
  });
  await page.locator('[data-setup-feature="method"] .setupGo').click();
  catalogGate.resolve();
  assert.equal(await cancelled.evaluate((value) => value.pending), false);
  await cancelled.dispose();
  await followTab(page, '[data-tab="feature:twitch-integration"]');
  await followTab(page, '[data-page="automations"]');
  const setupAutomation = page
    .frameLocator('iframe[data-page-id="automations"]')
    .frameLocator("#surface");
  await followTab(setupAutomation, '[data-automation-category="builtin"]');
  await setupAutomation
    .locator('[data-automation-category="builtin"][aria-pressed=true]')
    .waitFor({ timeout: 8000 });
  await setupAutomation
    .locator('[data-builtin="song_request"] .setupMethodTip')
    .waitFor({ timeout: 6000 });
  await setupAutomation.locator(".setupPeripheral").first().waitFor({ state: "attached" });
  await page.locator(".setupReveal").click();
  await setupAutomation.locator(".setupPeripheral").first().waitFor({ state: "detached" });
  assert.equal(await page.locator(".setupMuted").count(), 0);
  await page.locator(".setupReveal").click();
  await setupAutomation.locator(".setupPeripheral").first().waitFor({ state: "attached" });
  await page.locator(".setupGoalsToggle").click();
  await page.locator('#setupGoals [value="requests"]').uncheck();
  for (const id of ["lights", "twitch", "music", "deck", "overlays"])
    await page.locator('#setupGoals [value="' + id + '"]').check();
  await page.locator(".setupStart").click();
  await page.locator(".setupStepsToggle").click();
  await page.locator('[data-setup-feature="deck"] .setupGo').click();
  await followTab(page, '[data-tab="dashboard"]');
  if ((await page.locator("#deckButtonMode").getAttribute("aria-pressed")) === "false")
    await followTab(page, "#deckButtonMode");
  await page.locator("#deckQuickAdd[data-setup-next]").click({ timeout: 5000 });
  await page.locator(".deckStartChoice[data-setup-next]").first().click({ timeout: 4000 });
  await page.locator("#deckActionSearch[data-setup-next]").waitFor({ timeout: 4000 });
  await page.keyboard.press("Escape");
  await page.locator(".deckStartChoice").first().waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".setupStepsToggle").click();
  await page.locator('[data-setup-feature="overlays"] .setupGo').click();
  await followTab(page, "#moreNav summary");
  await followTab(page, '[data-tab="overlays"]');
  await page
    .frameLocator("#overlayDesignerFrame")
    .locator('body[data-setup="active"] #add[data-setup-next]')
    .waitFor({ timeout: 6000 });
  await page.locator(".setupStepsToggle").click();
  await page.locator('[data-setup-feature="lights"] .setupGo').click();
  await followTab(page, '[data-tab="lights"]');
  await followTab(page, '[data-light-tab="fixtures"]');
  await page.locator('[data-light-panel="fixtures"]').waitFor({ timeout: 5000 });
  await page.locator('[data-fixture-brand="wiz"][data-setup-next]').click({ timeout: 5000 });
  await page.locator("#discoverWiz[data-setup-next]").waitFor({ timeout: 4000 });
  assert.equal(await page.locator(".setupForward").getAttribute("data-setup-next"), null);
  assert.equal(await page.locator('[data-light-panel="fixtures"]').isVisible(), true);
  assert.equal(await page.locator("#light-tab-fixtures").getAttribute("aria-selected"), "true");
  assert.equal(
    (await api("/api/presentation/setup")).features.find((f) => f.id === "lights").done,
    false,
  );
  await page.locator(".setupStepsToggle").click();
  assert.equal(await page.locator("#setupFeatureList li").count(), 6);
  await page.locator(".setupSkip").click();
  await page
    .locator('[data-setup-feature="lights"][data-state="skipped"]')
    .waitFor({ state: "attached" });
  await page.locator(".setupBack").click();
  await page.locator(".setupStatus").filter({ hasText: "Skipped" }).waitFor();
  await page.locator(".setupExit").click();
  await page.getByRole("button", { name: "Keep guide open" }).click();
  await page.locator(".setupExit").click();
  await page.locator(".setupConfirm").click();
  await page.locator("#setupGuide").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".setupMuted").count(), 0);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#showSetupGuide").waitFor({ state: "attached" });
  assert.equal(await page.locator("#setupGuide").isVisible(), false);
  const themes = await page
    .locator("[data-theme]")
    .evaluateAll((buttons) => buttons.map((button) => button.dataset.theme).sort());
  assert.equal(themes.length, 15);
  assert.ok(themes.includes("twilight"));
  assert.deepEqual(
    themes,
    Object.keys(require("../public/core/presentation-profiles").profiles).sort(),
  );
  await page.locator('[data-tab="feature:twitch-integration"]').click();
  await page
    .locator('[data-panel="feature:twitch-integration"]')
    .getByRole("button", { name: "Rewards & automations", exact: true })
    .click();
  const frame = page.frameLocator('iframe[data-page-id="automations"]').frameLocator("#surface");
  await frame.getByText("Twitch not connected", { exact: true }).waitFor();
  await frame.locator('[data-automation-category="command"]').click();
  await frame.locator("#commandExamples option").first().waitFor({ state: "attached" });
  await frame.locator(".automationExamples:has(#commandExamples) > summary").click();
  assert.equal(await frame.locator("#commandExamples").isVisible(), true);
  const [presetRect, draftRect] = await Promise.all([
    frame.locator("#commandExamples").boundingBox(),
    frame.locator("#useCommandExample").boundingBox(),
  ]);
  assert(Math.abs(presetRect.y + presetRect.height - draftRect.y - draftRect.height) < 2);
  assert((await frame.locator("#commandExamples option").count()) > 100);
  assert.equal(await frame.locator(".automationItem").count(), 0);
  await frame.getByRole("button", { name: "Built-in features", exact: true }).click();
  assert.deepEqual(await frame.locator(".automationRowTitle strong").allTextContents(), [
    "Add to playlist",
    "Change lights",
    "Song Request",
    "Teach color",
  ]);
  await frame.getByRole("button", { name: "Channel Points", exact: true }).click();
  assert.equal(await frame.locator(".automationItem").count(), 0);
  await frame.locator("#commandExamples").selectOption("fight");
  await frame.locator("#useCommandExample").click();
  await frame.locator("#editor").waitFor({ state: "visible" });
  assert.equal(await frame.locator("#save").isDisabled(), true);
  await frame.getByRole("button", { name: "Connect Twitch", exact: true }).click();
  await page.locator('iframe[data-page-id="connection"]').waitFor();
  assert.equal(await page.locator(".relatedSetup").count(), 0);
  await page.evaluate(async () => {
    (await import("/feature-navigation.js")).openSetupDestination("songs");
  });
  const player = page.frameLocator('iframe[data-page-id="player"]').frameLocator("#surface");
  await player.locator("#songSetupPage").waitFor({ state: "visible" });
  await player.getByRole("button", { name: "Commands & rewards", exact: true }).click();
  const starterRecipes = frame.locator("details.automationExamples").filter({
    has: frame.getByText("Public presets & starter recipes", { exact: true }),
  });
  await starterRecipes.waitFor({ state: "visible" });
  assert.equal(await starterRecipes.evaluate((el) => el.open), true);
  await page.locator('[data-tab="dashboard"]').click();
  assert.equal(await page.locator('#tabs [data-tab][aria-selected="true"]').count(), 1);
  await page.locator("#deckButtonMode").click();
  const awake = page.locator("#deckKeepAwake");
  assert.equal(await awake.evaluate((el) => getComputedStyle(el).opacity), "1");
  assert.match(await awake.innerText(), /Fullscreen only/);
  const wakeSwitch = page.getByRole("switch", { name: "Keep screen awake", exact: true });
  assert.equal((await wakeSwitch.boundingBox()).width, 30);
  await wakeSwitch.uncheck();
  assert.match(await awake.innerText(), /Off/);
  await wakeSwitch.check();
  assert.match(await awake.innerText(), /Fullscreen only/);
  await page.locator("#themeButton").click();
  assert.equal(
    await page.locator("#themePanelActions").evaluate((node) => getComputedStyle(node).gap),
    "8px",
  );
  await page.locator("#showSetupGuide").click();
  await page.locator(".setupStepsToggle").click();
  await page.locator('[data-setup-feature="lights"][data-state="skipped"]').waitFor();
  await page.locator(".setupExit").click();
  await page.locator(".setupConfirm").click();
  await page.locator("#setupGuide").waitFor({ state: "hidden" });
  await page.locator('[data-tab="dashboard"]').click();
  await page.locator("#deckButtonMode").click();
  await page.locator("#deckAddButton").click();
  const picker = page.getByLabel("Public button preset", { exact: true });
  await picker.waitFor();
  assert.equal(await picker.locator("option").count(), catalog.value.presets.length + 1);
  assert.equal(await picker.locator("option:disabled").count(), 0);
  await picker.selectOption("viewer-intake");
  assert.equal(
    await page.locator("#deckButtonName").inputValue(),
    "Pause / resume built-in requests",
  );
  assert(!fs.existsSync(path.join(root, "runtime", "system", "twitch-intake-pause.json")));
  await picker.selectOption("clip");
  await page.locator("#deckSaveButton").click();
  await picker.waitFor({ state: "hidden" });
  const deck = await api("/api/control-deck");
  const clip = deck.value.config.pages
    .flatMap((entry) => entry.buttons)
    .find((button) => button.title === "Clip the broadcast");
  assert.deepEqual(clip.steps[0].params, { duration: 30 });
  await page.locator("#deckEdit").click();
  await page.getByRole("button", { name: "Button settings", exact: true }).click();
  const styles = page.locator(".deckStyleProfiles");
  await styles.locator("summary").click();
  await styles.locator("select").selectOption("public-ocean");
  const apply = styles.getByRole("button", { name: "Apply selected", exact: true });
  await apply.click();
  await styles.getByRole("status").filter({ hasText: "again to confirm" }).waitFor();
  await apply.click();
  await page.getByText(/Style profile restored/).waitFor();
  assert.deepEqual(errors, []);
});

for (const profile of ["normal", "compact", "spacious", "sidebar"])
  test(profile + " shipped tabs render and reflow at desktop and mobile widths", async (t) => {
    const { page, base, errors } = await freshOffline(t, true);
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.coreStartup);
    await page.evaluate(() => window.coreStartup);
    await page.evaluate((name) => {
      document.documentElement.dataset.workspaceProfile = name;
    }, profile);
    const tabs = await page
      .locator("#tabs [data-tab]")
      .evaluateAll((rows) => rows.filter((r) => !r.hidden).map((r) => r.dataset.tab));
    assert.ok(tabs.length);
    for (const width of [800, 919, 920]) {
      await page.setViewportSize({ width, height: 640 });
      await page.locator("#moreNav summary").click();
      await page.waitForFunction(
        () => {
          const menu = document.querySelector("#moreNav .moreNavMenu").getBoundingClientRect();
          return menu.width > 0 && menu.left >= 0 && menu.right <= innerWidth;
        },
        null,
        { timeout: 3000 },
      );
      await page.locator("#moreNav summary").click();
    }
    for (const width of [1440, 960, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const id of tabs) {
        const tab = page.locator('[data-tab="' + id + '"]');
        if (!(await tab.isVisible())) await page.locator("#moreNav summary").click();
        await tab.click({ timeout: 10000 });
        const panel = page.locator('main > [data-panel="' + id + '"]');
        await panel.waitFor({ timeout: 10000 });
        const nav = panel.locator(".featureSubtabs button,[data-light-tab],[data-maintenance]");
        const children = await nav.all();
        for (const child of children.length ? children : [null]) {
          if (child && !(await child.isVisible())) continue;
          if (child) await child.click({ timeout: 10000 });
          const sub = child ? await child.innerText() : "";
          const pageId = child && (await child.getAttribute("data-page"));
          let body = page.locator("body");
          if (pageId) {
            const selector = 'iframe[data-page-id="' + pageId + '"]';
            await panel.locator(selector + "[data-ready]").waitFor({ timeout: 10000 });
            body = panel.frameLocator(selector).frameLocator("#surface").locator("body");
          }
          if (id === "overlays") body = page.frameLocator("#overlayDesignerFrame").locator("body");
          if (id === "overlays")
            await page.frameLocator("#overlayDesignerFrame").locator("#exitStudio").waitFor();
          const metrics = await body.evaluate((el) => ({
            profile: el.ownerDocument.documentElement.dataset.workspaceProfile || "normal",
            over:
              el.ownerDocument.documentElement.scrollWidth -
              el.ownerDocument.documentElement.clientWidth,
            empty: !el.innerText.trim(),
          }));
          const label = [width, id, sub].join(" ");
          assert.equal(metrics.profile, profile, label);
          assert.equal(metrics.empty, false, label);
          assert.ok(metrics.over <= 1, label + " overflow " + metrics.over);
          if (id === "overlays")
            await page
              .frameLocator("#overlayDesignerFrame")
              .locator("#exitStudio")
              .click({ timeout: 10000 });
        }
      }
    }
    assert.deepEqual(errors, []);
  });

async function followTab(page, selector) {
  const tab = page.locator(selector + "[data-setup-next]");
  await tab.click({ timeout: 6000 });
}

for (const profile of ["normal", "compact", "spacious", "sidebar"])
  test(
    profile +
      " guided tabs follow the keyboard, full page and Back without changing the saved plan",
    async (t) => {
      const { page, base, errors } = await freshOffline(t, false, true);
      page.setDefaultTimeout(7500);
      await page.goto(base, { waitUntil: "domcontentloaded" });
      await page.evaluate((name) => {
        document.documentElement.dataset.workspaceProfile = name;
      }, profile);
      await page.locator(".setupNext").click();
      for (const goal of ["lights", "deck", "overlays"])
        await page.locator('#setupGoals [value="' + goal + '"]').check();
      await page.locator(".setupStart").click();
      const lights = page.locator('[data-tab="lights"][data-setup-next]');
      await lights.waitFor();
      assert.equal(await lights.evaluate((el) => el === document.activeElement), true);
      await page.keyboard.press("Enter");
      await followTab(page, '[data-light-tab="fixtures"]');
      await page.locator("[data-fixture-brand][data-setup-next]").first().waitFor();
      await page.locator(".setupForward").click();
      await page.locator('[data-tab="dashboard"][data-setup-next]').waitFor();
      await page.locator(".setupReveal").click();
      assert.equal(await page.locator(".setupMuted, #tabs [data-setup-next]").count(), 0);
      await page.locator(".setupReveal").click();
      await followTab(page, '[data-tab="dashboard"]');
      if ((await page.locator("#deckButtonMode").getAttribute("aria-pressed")) === "false")
        await followTab(page, "#deckButtonMode");
      await page.locator("#deckQuickAdd[data-setup-next]").waitFor();
      await page.locator(".setupForward").click();
      await followTab(page, "#moreNav summary");
      await followTab(page, '[data-tab="overlays"]');
      await page.locator("#overlayDesignerFrame.setupActiveTarget").waitFor();
      await page.locator(".setupBack").click();
      await followTab(page, '[data-tab="dashboard"]');
      await page.locator("#deckQuickAdd[data-setup-next]").waitFor();
      assert.deepEqual(errors, []);
    },
  );

test("mobile setup remembers skip and guides requests through a disabled Twitch package", async (t) => {
  const { page, base, errors, api } = await freshOffline(t, false, true);
  const response = await fetch(base + "/api/features/twitch-integration/disable", {
    method: "POST",
    headers: { origin: base, "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(response.ok, true);
  page.setDefaultTimeout(9000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.locator(".setupWelcome[open]").waitFor();
  assert.ok(await page.locator(".setupWelcome").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.keyboard.press("Escape");
  await page.locator(".setupConfirm").click();
  await page.locator(".setupWelcome").waitFor({ state: "hidden" });
  assert.equal((await api("/api/presentation/setup")).dismissed, true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#themeButton").click();
  await page.locator("#showSetupGuide").click();
  await page.locator('#setupGoals [value="requests"]').check();
  await page.locator(".setupStart").click();
  await page.locator('[data-setup-feature="install-twitch"]').waitFor({ state: "attached" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".setupWalk").waitFor();
  assert.ok(
    await page.locator(".setupForward").evaluate((el) => {
      const box = el.getBoundingClientRect();
      return box.bottom <= innerHeight && box.top > innerHeight * 0.65;
    }),
  );
  assert.equal((await api("/api/presentation/setup")).twitchActive, false);
  await followTab(page, "#moreNav summary");
  await followTab(page, "#featuresTab");
  await page.locator('[data-feature-toggle="twitch-integration"][data-enable="1"]').click();
  await page.locator(".setupStatus").filter({ hasText: "Configured" }).waitFor();
  await page.locator(".setupForward").click();
  await page.locator(".setupBack").click();
  await page.locator(".setupHelp").filter({ hasText: "Already enabled" }).waitFor();
  assert.deepEqual(errors, []);
});

test("request setup directs users to install a missing offline package", async (t) => {
  const { page, base, api, errors } = await freshOffline(t, false, true);
  const response = await fetch(base + "/api/features/twitch-integration", {
    method: "DELETE",
    headers: { origin: base },
  });
  assert.equal(response.ok, true);
  page.setDefaultTimeout(9000);
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.locator(".setupNext").click();
  await page.locator('#setupGoals [value="requests"]').check();
  await page.locator(".setupStart").click();
  await followTab(page, "#moreNav summary");
  await followTab(page, "#featuresTab");
  await page.locator('[data-feature-install="twitch-integration"]').click();
  await page.locator(".setupStatus").filter({ hasText: "Configured" }).waitFor();
  assert.equal((await api("/api/presentation/setup")).twitchActive, true);
  await page.locator(".setupForward").click();
  await followTab(page, '[data-tab="feature:twitch-integration"]');
  await page
    .frameLocator('iframe[data-page-id="connection"]')
    .frameLocator("#surface")
    .locator("#begin")
    .waitFor();
  const connection = page
    .frameLocator('iframe[data-page-id="connection"]')
    .frameLocator("#surface");
  await connection.locator("[data-setup-next]").first().waitFor();
  await connection.locator('[data-permission="chat-read"] input').check();
  assert.equal(await connection.locator("#checkPermissions[data-setup-next]").count(), 0);
  await connection.locator('[data-permission="rewards"][data-setup-next]').waitFor();
  await connection.locator("#checkPermissions").click();
  assert.equal(await connection.locator("#permissionGroups input:not(:checked)").count(), 0);
  assert.equal(await connection.locator('[data-permission="roles"].setupPeripheral').count(), 0);
  await page.locator(".setupForward").click();
  await connection.locator("#begin[data-setup-next]").waitFor();
  await connection.locator(".setupPointer:not(.setupPeripheral)").waitFor();
  await page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  const login = await connection.locator("#begin").boundingBox(),
    footer = await page.locator("#setupGuide").boundingBox();
  assert.ok(login.y + login.height <= footer.y);
  await page.locator(".setupForward").click();
  await followTab(page, '[data-tab="feature:song-request"]');
  const player = page.frameLocator('iframe[data-page-id="player"]').frameLocator("#surface");
  await followTab(player, '[data-view="setup"]');
  await page
    .frameLocator('iframe[data-page-id="player"]')
    .frameLocator("#surface")
    .locator('[data-view="setup"][aria-selected="true"]')
    .waitFor();
  await page.locator(".setupStepsToggle").click();
  await page.locator('[data-setup-feature="moderation"] .setupGo').click();
  await followTab(player, '[data-view="moderation"]');
  await page
    .frameLocator('iframe[data-page-id="player"]')
    .frameLocator("#surface")
    .locator('#chatCommandSettings [data-command="skip"][data-setup-next]')
    .first()
    .waitFor();
  await page.locator(".setupBack").click();
  await followTab(page, '[data-tab="feature:twitch-integration"]');
  await followTab(page, '[data-page="automations"]');
  const automations = page
    .frameLocator('iframe[data-page-id="automations"]')
    .frameLocator("#surface");
  await followTab(automations, '[data-automation-category="builtin"]');
  await automations.locator('[data-builtin="song_request"] [data-setup-next]').first().waitFor();
  await page.locator(".setupForward").click();
  await followTab(page, '[data-tab="feature:song-request"]');
  await player.locator("#chatCommandSettings [data-setup-next]").first().waitFor();
  assert.deepEqual(errors, []);
});

test("music completion offers transfers and overlay guidance without changing goals", async (t) => {
  const { page, base, api, errors } = await freshOffline(t, false, true);
  page.setDefaultTimeout(7500);
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.locator(".setupNext").click();
  await page.locator('#setupGoals [value="music"]').check();
  await page.locator(".setupStart").click();
  const surface = (id) =>
    page.frameLocator('iframe[data-page-id="' + id + '"]').frameLocator("#surface");
  await followTab(page, '[data-tab="feature:song-request"]');
  await followTab(surface("player"), '[data-view="setup"]');
  await surface("player")
    .locator('[data-choice-for="songPlayerProvider"] [data-choice-value="soundcloud"]')
    .click();
  await page.locator(".setupStatus").filter({ hasText: "Configured" }).waitFor();
  const next = () => page.locator(".setupForward").click();
  await next();
  await page.locator(".setupSuggestions button").filter({ hasText: "Transfer playlists" }).click();
  const transfers = surface("server-playlist");
  await followTab(page, '[data-page="server-playlist"]');
  await followTab(transfers, "#transfersTab");
  await transfers.locator('#transferSourceChoices [data-provider="csv"][data-setup-next]').click();
  await transfers.locator("#transferFile[data-setup-next]").setInputFiles({
    name: "sample.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("title,artists,source_provider,source_id\r\nExample,Test artist,tidal,123"),
  });
  await transfers.locator("#readCsv[data-setup-next]").click();
  await transfers.locator("#previewCsv[data-setup-next]").click();
  await transfers
    .locator('#transferTargetChoices [data-provider="library"][data-setup-next]')
    .click();
  await transfers.locator("#saveLocal[data-setup-next]").waitFor();
  await next();
  await page
    .locator(".setupSuggestions button")
    .filter({ hasText: "Song Request Overlay Designer" })
    .click();
  await followTab(page, '[data-page="overlay-editor"]');
  await surface("overlay-editor").locator("#preset-library summary[data-setup-next]").click();
  await surface("overlay-editor")
    .locator('#preset-gallery [data-preset="compact-countdown"][data-setup-next]')
    .click();
  await surface("overlay-editor")
    .locator("#preset-library:not([open])")
    .waitFor({ state: "attached" });
  await surface("overlay-editor").locator('[data-object-piece="card-remaining"]').waitFor();
  await next();
  await surface("overlay-editor").locator("#open-track-test[data-setup-next]").click();
  await surface("overlay-editor").locator("#designer-playback-test[open]").waitFor();
  await surface("overlay-editor").locator("#clean-preview[data-setup-next]").waitFor();
  await next();
  await surface("overlay-editor").locator("#designer-obs[data-setup-next]").waitFor();
  await next();
  await page.locator(".setupFinishClose").click();
  assert.deepEqual((await api("/api/presentation/setup")).goals, ["music"]);
  assert.deepEqual(errors, []);
});

test("guided creation follows the selected trigger and both toggle presses", async (t) => {
  const { page, base, errors, api } = await freshOffline(t, false, true);
  page.setDefaultTimeout(6000);
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.locator(".setupNext").click();
  for (const goal of ["commands", "deck"])
    await page.locator('#setupGoals [value="' + goal + '"]').check();
  await page.locator(".setupStart").click();
  await page.locator(".setupStepsToggle").click();
  await page.locator('[data-setup-feature="command"] .setupGo').click();
  await followTab(page, '[data-tab="feature:twitch-integration"]');
  await followTab(page, '[data-page="automations"]');
  const panel = page.frameLocator('iframe[data-page-id="automations"]').frameLocator("#surface");
  await followTab(panel, "#newAutomation");
  await followTab(panel, "#triggerChooser [data-trigger=command]");
  await panel.locator("#command[data-setup-next]").fill("!guide");
  await followTab(panel, "#flow [data-starter=chat]");
  await panel.locator("#flow [data-deck-parameter=message][data-setup-next]").fill("Welcome");
  await panel.locator(".toolbar[data-setup-next] #save:disabled").waitFor();
  await page.locator(".setupStepsToggle").click();
  await page.locator('[data-setup-feature="deck"] .setupGo').click();
  await followTab(page, '[data-tab="dashboard"]');
  if ((await page.locator("#deckButtonMode").getAttribute("aria-pressed")) === "false")
    await followTab(page, "#deckButtonMode");
  const configured = async () =>
    (await api("/api/presentation/setup")).features.find((f) => f.id === "deck").ready;
  assert.equal(await configured(), false);
  await followTab(page, "#deckQuickAdd");
  await followTab(page, '.deckStartChoice[aria-label="Create a toggle"]');
  for (let i = 0; i < 2; i++) {
    await followTab(page, ".deckSequence .deckFlowSelectTarget");
    await page.locator("#deckActionSearch[data-setup-next]").fill("playback");
    await page.locator(".deckActionChoice[data-setup-next]").click();
  }
  await page.locator("#deckButtonName").fill("Test toggle");
  await page.locator("#deckEditorTab2").click();
  await page.locator(".deckLabControls .primary[data-setup-next]").click();
  await page.locator(".deckLabResult:not(:empty)").waitFor();
  await followTab(page, "#deckEditorTab0");
  await followTab(page, "#deckSaveButton");
  await page.locator("#deckEditor").waitFor({ state: "hidden" });
  assert.equal(await configured(), true);
  assert.deepEqual(errors, []);
});
