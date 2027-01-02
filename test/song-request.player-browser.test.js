const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const createCoreServer = require("../src/app/core/create-core-server");
const createFeaturePlatformExtension = require("../src/app/optional/create-feature-platform-extension");

const VIDEO = Object.freeze({
  provider: "youtube",
  providerItemId: "dQw4w9WgXcQ",
  title: "Playback fixture",
  artists: ["Groby’s Deck"],
  durationMs: 180000,
});

test("Player connects TIDAL automatically, signs in, chooses supported countries and keeps YouTube compact", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-player-tidal-"));
  const installer = require("../integrations/tidal-desktop/installer.cjs");
  const tidalResources = path.join(root, "TIDAL/app-2.43.2/resources");
  fs.mkdirSync(tidalResources, { recursive: true });
  const originalArchive = require("./support/tidal-asar-fixture.cjs")();
  fs.writeFileSync(path.join(tidalResources, "app.asar"), originalArchive);
  let tidalRunning = true,
    reportedVersion = "",
    heartbeat;
  const favorites = new Set();
  const catalogFixture = require("./support/tidal-catalog-fixture.cjs");
  fs.cpSync(
    path.join(__dirname, "../features/song-request"),
    path.join(root, "installed/song-request"),
    { recursive: true },
  );
  const created = createCoreServer({
    rootDir: path.join(__dirname, ".."),
    runtimeDir: path.join(root, "runtime"),
    dryRun: true,
    capabilities: { features: true },
    extend: createFeaturePlatformExtension({
      featuresRoot: path.join(root, "installed"),
      runtimeRoot: path.join(root, "feature-runtime"),
      allowUnsafeRuntime: true,
      tidalCompanionInstaller: {
        discover: () => [tidalResources],
        inspect: (resources) => ({
          ...installer.inspect(resources),
          ...(reportedVersion ? { version: reportedVersion } : {}),
        }),
        install: (args) => {
          const result = installer.install({
            ...args,
            probe: () => tidalRunning,
          });
          reportedVersion = "";
          return result;
        },
        uninstall: (args) => installer.uninstall({ ...args, probe: () => tidalRunning }),
      },
      tidalCatalogFetch: (url, init) => {
        if (new URL(url).pathname !== "/v2/userCollectionTracks/me/relationships/items")
          return catalogFixture(url, init);
        const [track] = JSON.parse(init.body).data;
        assert.deepEqual(track, { type: "tracks", id: "789" });
        if (init.method === "POST") {
          favorites.add(track.id);
          return Response.json({ data: [track], links: {} });
        }
        assert.equal(init.method, "DELETE");
        favorites.delete(track.id);
        return new Response(null, { status: 204 });
      },
      providers: {
        "soundcloud.catalog.host.v1/resolve": async ({ query }) => ({
          ok: true,
          candidate: {
            provider: "soundcloud",
            providerItemId: query.match(/^page (\d+)$/)?.[1] || "1234",
            title: query,
            artists: ["Example"],
            durationMs: 45000,
          },
        }),
        "spotify.desktop.host.v1/status": async () => ({
          ok: true,
          connected: true,
          ready: true,
          current: { paused: true, uid: "background" },
        }),
        "youtube.catalog.host.v1/status": () => ({
          ok: true,
          configured: true,
          mode: "keyless",
        }),
      },
    }),
  });
  await created.extension.startup;
  const server = await new Promise((resolve) => {
    const listener = created.app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  // This is a multi-step operator workflow, not an IPC saturation test.
  // Pace browser actions consistently across local and faster hosted runners
  // while retaining the production rate ceiling and all lifecycle assertions.
  const browser = await chromium.launch({ headless: true, slowMo: 50 });
  t.after(async () => {
    clearInterval(heartbeat);
    await browser.close();
    await created.extension.shutdown();
    await created.services.lifecycle.stopAll();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  await context.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.YT={PlayerState:{PLAYING:1,ENDED:0},Player:function(id,options){
    const frame=document.createElement('iframe');frame.id=id;frame.style.cssText='width:100%;height:100%';document.getElementById(id).replaceWith(frame);
    const api={setVolume(){},pauseVideo(){},stopVideo(){},playVideo(){},loadVideoById(){}};setTimeout(()=>options.events.onReady(),0);return api}};window.onYouTubeIframeAPIReady();`,
    }),
  );
  const page = await context.newPage(),
    base = `http://127.0.0.1:${server.address().port}`;
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base + "/features-ui/song-request/player");
  const surface = page.locator("#surface").contentFrame();
  await surface.locator('[data-choice-for="songPlayerProvider"]').waitFor();
  const combinedChoice = surface.locator(
    '[data-choice-for="songPlayerProvider"] [data-choice-value="combined"]',
  );
  await combinedChoice.click();
  const dialog = surface.locator("#combinedPreview");
  await dialog.getByLabel("Spotify role").selectOption("main", { timeout: 5000 });
  assert.equal(await combinedChoice.getAttribute("aria-checked"), "true");
  assert.equal(await surface.locator("#playerProviderHint").isVisible(), false);
  assert.equal(await surface.locator("#songPlaybackPage").isVisible(), false);
  assert.equal(
    await surface.locator("body").evaluate(() => window.grobyPlaybackProvider()),
    "youtube",
  );
  await dialog.getByLabel("SoundCloud role").selectOption("enabled");
  await dialog.locator("textarea").fill("bfg division\nsc uppercuts");
  await dialog.screenshot({ path: path.join(__dirname, "../runtime/player-combined.png") });
  await dialog.getByText("Preview order").click();
  await dialog.locator("li").nth(1).waitFor({ timeout: 5000 });
  assert.match(
    await dialog.locator("ol").innerText(),
    /Spotify .*bfg division[\s\S]*SoundCloud .*uppercuts/,
  );
  await page.setViewportSize({ width: 320, height: 760 });
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.setViewportSize({ width: 1280, height: 900 });
  await dialog.getByText("Save setup").click({ timeout: 5000 });
  await dialog.getByText(/Setup saved/).waitFor({ timeout: 5000 });
  await dialog.getByText("Close", { exact: true }).click();
  assert.equal(await surface.locator("#songPlayerProvider").inputValue(), "youtube");
  assert.equal(await combinedChoice.getAttribute("aria-checked"), "false");
  assert.equal(await surface.locator("#songPlaybackPage").isVisible(), true);
  await combinedChoice.click();
  await dialog.getByLabel("Spotify role").waitFor({ timeout: 5000 });
  assert.equal(await dialog.getByLabel("Spotify role").inputValue(), "main");
  await page.route("https://w.soundcloud.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Test widget</p>" }),
  );
  await surface.locator("body").evaluate(() => {
    const widget = () => {
      const events = {};
      return {
        bind(key, fn) {
          events[key] = fn;
          if (key === "ready") setTimeout(fn, 10);
        },
        play() {
          events.play();
          setTimeout(events.finish, 1650);
        },
        pause() {},
      };
    };
    widget.Events = {
      READY: "ready",
      PLAY: "play",
      PAUSE: "pause",
      FINISH: "finish",
      ERROR: "error",
      PLAY_PROGRESS: "progress",
    };
    window.SC = { Widget: widget };
  });
  await dialog.getByLabel("YouTube role").selectOption("off");
  await dialog.getByText("Start Combined", { exact: true }).click();
  const live = surface.locator("#combinedLive");
  await live.getByText(/Waiting for requests/).waitFor({ timeout: 5000 });
  await live.getByRole("button", { name: "Setup" }).click();
  assert.ok(await surface.locator("#spotifySetup").isVisible());
  assert.ok(await surface.locator("#spotifyPrepare").isVisible());
  assert.ok(await surface.locator("#soundcloudPlaylistUrl").isVisible());
  assert.ok(await surface.locator("#catalogSettings").isHidden());
  assert.ok(await surface.locator("#tidalPlayer").isHidden());
  assert.equal(await surface.locator("#songPlayerProvider").inputValue(), "combined");
  await surface.locator("#spotifyCheck").click();
  assert.match(await surface.locator("#playerProviderHint").innerText(), /Combined/);
  await page.screenshot({
    path: path.join(__dirname, "../runtime/combined-setup.png"),
    fullPage: true,
  });
  await surface.locator("#combinedSetup button").click();
  await dialog.getByLabel("YouTube role").selectOption("enabled");
  await dialog.getByText("Apply changes").click();
  await dialog.waitFor({ state: "detached", timeout: 5000 });
  assert.ok(await surface.locator("#catalogSettings").isVisible());
  assert.ok(await surface.locator("#spotifySetup").isVisible());
  assert.ok(await surface.locator("#soundcloudSetup").isVisible());
  await surface.locator("#playerTab-player").click();
  await live.getByRole("button", { name: "Pause", exact: true }).click();
  await live.getByRole("button", { name: "Resume", exact: true }).waitFor({ timeout: 5000 });
  await surface.locator("body").evaluate(async () => {
    for (let i = 1; i <= 12; i++) {
      const reply = await call("song.queue.submit.v1", "submit", {
        requestId: "page-" + i,
        requesterId: "viewer-" + i,
        query: "sc page " + i,
      });
      if (!reply.ok) throw Error(reply.reason || reply.code);
    }
    await refreshState();
  });
  const pages = surface.locator('nav[aria-label="Upcoming requests"]');
  await pages.getByText("1–10 of 12").waitFor({ timeout: 5000 });
  await pages.getByText("Next", { exact: true }).click();
  await pages.getByText("11–12 of 12").waitFor({ timeout: 5000 });
  assert.equal(await surface.locator("#queue tr").count(), 2);
  assert.equal(await surface.locator("#queue tr:first-child td").nth(2).innerText(), "11");
  await surface.locator("#clear").click();
  await surface.locator("#queue .empty").waitFor({ timeout: 5000 });
  assert.ok(await pages.isHidden());
  const recovery = surface.locator("#forceClear");
  await recovery.click();
  const confirmReset = surface.locator('dialog[aria-labelledby="resetQueueTitle"]');
  await confirmReset.getByText("Cancel").click();
  await recovery.click();
  await confirmReset.getByText("Force clear", { exact: true }).click();
  await live.getByRole("button", { name: "Start", exact: true }).click();
  await live.getByText(/Waiting for requests/).waitFor({ timeout: 5000 });
  const skipY = await live.getByText("Skip", { exact: true }).evaluate((el) => el.offsetTop);
  await surface.locator("#videoInput").fill("sc first live song");
  await surface.locator("#addSong").click();
  await live.locator("iframe").waitFor({ timeout: 5000 });
  assert.equal(await live.getByText("Skip", { exact: true }).evaluate((el) => el.offsetTop), skipY);
  await surface.locator('#nowPlaybackState[data-state="playing"]').waitFor({ timeout: 4000 });
  await surface
    .locator("#nowTitle")
    .filter({ hasText: "first live song" })
    .waitFor({ timeout: 4000 });
  assert.equal(await surface.locator("#nowPlaybackState").getAttribute("data-state"), "playing");
  assert.match(await surface.locator("#queueHeading").innerText(), /0 requests/i);
  await page.screenshot({
    path: path.join(__dirname, "../runtime/combined-active.png"),
    fullPage: true,
  });
  await live.getByText(/Waiting for requests/).waitFor({ timeout: 5000 });
  await surface.locator("#playerTab-setup").click();
  await surface.locator("#combinedSetup button").click();
  await dialog.getByLabel("TIDAL role").selectOption("main");
  await dialog.getByLabel("Spotify role").selectOption("off");
  await dialog.getByLabel("YouTube role").selectOption("off");
  await dialog.getByText("Apply changes").click();
  await dialog.waitFor({ state: "detached", timeout: 5000 });
  assert.ok(await surface.locator("#tidalPlayer").isVisible());
  assert.ok(await surface.locator("#soundcloudPlaylistUrl").isVisible());
  assert.ok(await surface.locator("#monitorTidal").isHidden());
  assert.ok(await surface.locator("#spotifySetup").isHidden());
  assert.ok(await surface.locator("#catalogSettings").isHidden());
  assert.match(await surface.locator("#combinedSetup").innerText(), /TIDAL is the main player/);
  await surface.locator("#playerTab-player").click();
  await live.getByRole("button", { name: "Stop", exact: true }).click();
  await live.getByText("Stopped", { exact: true }).waitFor({ timeout: 5000 });
  await surface
    .locator('[data-choice-for="songPlayerProvider"] [data-choice-value="youtube"]')
    .click();
  await surface.locator("iframe#playerFrame").waitFor({ timeout: 5000 });
  assert.equal(await surface.locator("#youtubeEmbedWarning").isVisible(), true);
  assert.match(await surface.locator("#youtubeEmbedWarning").innerText(), /three|3/i);
  await surface.locator("#playerFrame").evaluate((node) => {
    node.dataset.retained = "yes";
  });
  const videoBox = await surface.locator("#playerFrame").boundingBox();
  assert.ok(videoBox.width <= 561 && videoBox.height <= 316, JSON.stringify(videoBox));
  assert.equal(await surface.locator(".playerAdvancedPolicy").isHidden(), true);
  await page.screenshot({
    path: path.join(__dirname, "../runtime/player-youtube-compact.png"),
    fullPage: true,
  });
  await surface
    .locator('[data-choice-for="songPlayerProvider"] [data-choice-value="tidal"]')
    .click();
  await surface
    .locator('[data-choice-for="songPlayerProvider"] [data-choice-value="tidal"]:not([disabled])')
    .waitFor();
  await surface
    .locator('[data-choice-for="songPlayerProvider"] [data-choice-value="tidal"]:not([disabled])')
    .waitFor();
  assert.equal(await surface.locator("#youtubeEmbedWarning").isHidden(), true);
  await combinedChoice.click();
  await dialog.getByLabel("TIDAL role").waitFor({ timeout: 5000 });
  assert.equal(await combinedChoice.getAttribute("aria-checked"), "true");
  assert.equal(await surface.locator("#tidalPlayback").isVisible(), false);
  assert.equal(
    await surface.locator("body").evaluate(() => window.grobyPlaybackProvider()),
    "tidal",
  );
  await dialog.getByText("Close", { exact: true }).click();
  await surface.locator("#tidalPlayback").waitFor({ timeout: 5000 });
  assert.equal(
    await surface
      .locator('[data-choice-for="songPlayerProvider"] [data-choice-value="tidal"]')
      .getAttribute("aria-checked"),
    "true",
  );
  assert.equal(await surface.locator("#tidalCatalogSetup").isHidden(), true);
  assert.equal(await surface.locator("#requesters").isHidden(), true);
  await surface.getByRole("tab", { name: "Setup", exact: true }).click();
  await surface.locator("#tidalConnection").filter({ hasText: "Finish the steps below" }).waitFor();
  assert.equal(await surface.locator("#playerFrame").isHidden(), true);
  assert.equal(await surface.locator(".queueSide").isHidden(), true);
  assert.equal(
    await surface.getByRole("tab", { name: "Setup", exact: true }).getAttribute("aria-selected"),
    "true",
  );
  assert.equal(await surface.locator("#playerFrame").getAttribute("data-retained"), "yes");
  assert.equal(await surface.locator("#enableTidal").count(), 0);
  assert.equal(await surface.locator("#songPlayerProvider option:checked").innerText(), "TIDAL");
  assert.equal(await surface.locator("#tidalDeveloperSettings").isHidden(), true);
  await surface
    .locator("#tidalApiState")
    .filter({ hasText: "Sign in for text searches" })
    .waitFor();
  assert.equal(await surface.locator("#tidalClientId").isVisible(), false);
  await page.screenshot({
    path: path.join(__dirname, "../runtime/player-tidal-setup.png"),
    fullPage: true,
  });
  assert.equal(await surface.locator("#playerFrame").isHidden(), true);
  assert.equal(await surface.locator("#catalogSettings").isHidden(), true);
  // Fetch can replace Host with the URL authority; use HTTP to exercise the
  // actual hostile Host header rather than accidentally making a valid request.
  const wrongHostStatus = await new Promise((resolve, reject) => {
    const request = require("node:http").get(
      base + "/auth/tidal/callback",
      {
        headers: { host: "example.com" },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    request.on("error", reject);
  });
  assert.equal(wrongHostStatus, 403);
  const repeatedState = await fetch(base + "/auth/tidal/callback?state=one&state=two", {
    redirect: "manual",
  });
  assert.equal(repeatedState.status, 400);
  let oauthCallback;
  await context.route("https://login.tidal.com/authorize?**", async (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.searchParams.get("client_id"), "sJO65HgFy1MmZi7i");
    assert.deepEqual(
      new Set(url.searchParams.get("scope").split(" ")),
      new Set([
        "search.read",
        "playlists.read",
        "playlists.write",
        "collection.read",
        "collection.write",
      ]),
    );
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.has("client_secret"), false);
    const callback = new URL(url.searchParams.get("redirect_uri"));
    assert.equal(callback.origin, base);
    callback.searchParams.set("state", url.searchParams.get("state"));
    callback.searchParams.set("code", "fixture-browser-code");
    oauthCallback = callback.href;
    await route.fulfill({
      status: 302,
      headers: { location: callback.href },
      body: "",
    });
  });
  assert.equal(await surface.locator("#tidalClientSecret").count(), 0);
  const popupPromise = context.waitForEvent("page");
  await surface.locator("#signInTidal").click();
  const popup = await popupPromise;
  await popup.waitForURL(base + "/auth/tidal/result?result=connected");
  assert.ok(!(await popup.content()).includes("fixture-browser-code"));
  assert.equal(await popup.evaluate(() => window.opener), null);
  const replay = await fetch(oauthCallback, { redirect: "manual" });
  assert.equal(replay.status, 303);
  assert.equal(
    new URL(replay.headers.get("location"), base).href,
    base + "/auth/tidal/result?result=tidal_oauth_session_expired",
  );
  assert.equal(replay.headers.get("cache-control"), "no-store");
  assert.equal(replay.headers.get("referrer-policy"), "no-referrer");
  await surface
    .locator("#tidalApiState")
    .filter({ hasText: "TIDAL account connected" })
    .waitFor({ timeout: 8000 });
  assert.equal(await surface.locator("#tidalAccountOptions").isVisible(), true);
  assert.equal(await surface.locator("#tidalCountry").evaluate((node) => node.tagName), "SELECT");
  assert.equal(await surface.locator('#tidalCountry option[value="PT"]').innerText(), "Portugal");
  assert.equal(await surface.locator('#tidalCountry option[value="ZZ"]').count(), 0);
  await surface.locator("#tidalCountry").selectOption({ label: "Portugal" });
  await surface.locator("#saveTidalRegion").click();
  await surface.locator("#tidalCountry").evaluate((node) => {
    if (node.value !== "PT") throw new Error("Selected country not retained");
  });
  await surface.locator("#testTidalCatalog").click();
  await surface.locator("#tidalApiState").filter({ hasText: "TIDAL account connected" }).waitFor();
  const savedVault = fs.readFileSync(path.join(root, "runtime/tidal-catalog-vault.json"), "utf8");
  assert.ok(!savedVault.includes("fixture-refresh-token"));
  assert.ok(!savedVault.includes("fixture-access-token"));
  await popup.close();
  await surface.locator("#installTidalCompanion").click();
  await surface.locator("#notice").filter({ hasText: "Close TIDAL" }).waitFor();
  assert.deepEqual(fs.readFileSync(path.join(tidalResources, "app.asar")), originalArchive);
  await surface.locator("#tidalInstallStatus").filter({ hasText: "Close TIDAL" }).waitFor();
  tidalRunning = false;
  await surface.locator("#installTidalCompanion").click();
  await surface
    .locator("#tidalInstallStatus")
    .filter({ hasText: /Companion installed|Connected/i })
    .waitFor();
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(tidalResources, "app/config.json"))).coreUrl,
    base,
  );
  reportedVersion = "0.1.2";
  await surface.locator("#refreshTidal").click();
  await surface.locator("#updateTidalCompanion").waitFor();
  await surface.locator("#updateTidalCompanion").click();
  await surface
    .locator("#tidalInstallStatus")
    .filter({ hasText: /Companion installed|Connected/i })
    .waitFor();
  assert.equal(
    installer.inspect(tidalResources).version,
    require("../integrations/tidal-desktop/dist/integrity.json").version,
  );
  assert.equal(await surface.locator("#tidalConnectionOptions").isVisible(), true);
  await surface.locator("#uninstallTidalCompanion").click();
  await surface.locator("#notice").filter({ hasText: "archive restored" }).waitFor();
  assert.deepEqual(fs.readFileSync(path.join(tidalResources, "app.asar")), originalArchive);
  const token = JSON.parse(
    fs.readFileSync(path.join(root, "runtime/experimental-tidal-pairing.json")),
  ).token;
  const post = (method, body) =>
    fetch(base + "/experimental/tidal/bridge/" + method, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    }).then((response) => response.json());
  const report = {
    count: 0,
    currentUid: "fixture-current",
    currentTrackId: "789",
    uids: [],
  };
  const commandBacklog = [];
  const poll = async () => {
    const result = await post("next", {
      companionId: "browser-companion",
      ready: true,
      moderationReady: true,
      queue: report,
    });
    if (result.command) commandBacklog.push(result.command);
    return result;
  };
  // Match renderer-poll.js: the real companion reports every two seconds.
  // A 250 ms fixture adds an unrelated telemetry burst during rapid UI actions
  // and can trip the unchanged IPC safety ceiling on fast hosted runners.
  heartbeat = setInterval(() => void poll().catch(() => {}), 2000);
  await poll();
  await surface.locator("#refreshTidal").click();
  await surface.locator("#tidalConnection").filter({ hasText: "ready to queue songs" }).waitFor();
  await surface.getByRole("tab", { name: "Playback", exact: true }).click();
  await surface
    .locator("#tidalPlaybackStatus")
    .filter({ hasText: "ready to queue songs" })
    .waitFor();
  const favoriteButton = surface
    .locator(".nowFacts")
    .getByRole("button", { name: "Favorite current song" });
  const removeFavoriteButton = surface.getByRole("button", { name: "Remove favorite" });
  assert.ok((await favoriteButton.boundingBox()).height <= 32);
  await favoriteButton.click();
  await surface.getByText("Added to TIDAL My Tracks.", { exact: true }).waitFor();
  assert.equal(favorites.has("789"), true);
  await removeFavoriteButton.click();
  await surface.getByText("Removed from TIDAL My Tracks.", { exact: true }).waitFor();
  assert.equal(favorites.has("789"), false);
  assert.equal(
    await surface
      .locator("#tidalNowControls")
      .getByRole("button", { name: "BAN CURRENT SONG", exact: true })
      .isEnabled(),
    true,
  );
  assert.equal(
    await surface
      .locator("#tidalNowControls")
      .getByRole("button", { name: "TIMEOUT REQUESTER", exact: true })
      .isDisabled(),
    true,
  );
  assert.equal(
    await surface
      .locator("#tidalNowControls")
      .getByRole("button", { name: "BAN REQUESTER", exact: true })
      .isDisabled(),
    true,
  );
  assert.equal(
    await surface
      .locator("#tidalNowControls")
      .getByRole("button", { name: "TIMEOUT SONG", exact: true })
      .isEnabled(),
    true,
  );
  assert.equal(await surface.locator("#tidalCatalogSetup").isHidden(), true);
  const respond = async (result) => {
    for (let count = 0; count < 250; count++) {
      await poll();
      const command = commandBacklog.shift();
      if (command) {
        assert.equal(
          command.kind,
          result.candidate
            ? "resolve"
            : result.appended
              ? "append"
              : result.removed
                ? "remove"
                : "append",
          JSON.stringify(command),
        );
        if (result.appended) {
          report.count++;
          report.uids.push(result.uid);
        }
        if (result.removed) {
          report.uids = report.uids.filter((uid) => !result.uids.includes(uid));
          report.count = report.uids.length;
          if (result.uids.includes(report.currentUid)) {
            report.currentUid += "-next";
            report.currentTrackId = String(Number(report.currentTrackId) + 1);
            report.uids.shift();
            report.count = report.uids.length;
          }
        }
        const reply = await post("result", {
          id: command.id,
          companionId: "browser-companion",
          ok: true,
          ...result,
        });
        if (result.removed) await poll();
        return reply;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(
      "No TIDAL UI command: " +
        (await surface.locator("#requestNotice").innerText()) +
        "; notice: " +
        (await surface.locator("#notice").innerText()) +
        "; rows: " +
        (await surface.locator("#queue").innerText()),
    );
  };
  await surface.locator("#videoInput").fill("Artist TIDAL UI fixture");
  await surface.locator("#videoInput").press("Enter");
  await respond({
    candidate: {
      provider: "tidal",
      providerItemId: "123",
      title: "TIDAL UI fixture",
      artists: ["Artist"],
      durationMs: 180000,
    },
  });
  await respond({
    ok: false,
    error: "tidal_append_unconfirmed",
    writeAttempted: true,
  });
  await surface
    .locator("#queue")
    .getByRole("button", { name: "REVIEW DELIVERY", exact: true })
    .click();
  await surface.getByRole("button", { name: /Not in TIDAL.*allow retry/ }).click();
  await surface
    .locator("#queue")
    .getByRole("button", { name: "RETRY IN TIDAL", exact: true })
    .waitFor();
  assert.equal((await poll()).command, null);
  const featureCallUrl = base + "/api/features/song-request/call";
  const rejectHandoff = (route) =>
    route.request().postDataJSON().method === "handoff"
      ? route.fulfill({ json: { ok: false, error: "tidal_journal_write_failed" } })
      : route.continue();
  await context.route(featureCallUrl, rejectHandoff);
  await surface.getByRole("button", { name: "RETRY IN TIDAL", exact: true }).click();
  await surface
    .locator("#notice")
    .filter({ hasText: "could not save the delivery record" })
    .waitFor();
  await context.unroute(featureCallUrl, rejectHandoff);
  await surface
    .locator("#queue")
    .getByRole("button", { name: "RETRY IN TIDAL", exact: true })
    .click();
  await respond({ appended: true, uid: "native-ui-uid" });
  await surface.locator("#queue").filter({ hasText: "Queued in TIDAL" }).waitFor();
  const nativeRow = surface.locator("#queue tr").filter({ hasText: "TIDAL UI fixture" });
  assert.equal(
    await nativeRow.getByRole("button", { name: "REMOVE", exact: true }).isVisible(),
    true,
  );
  assert.equal(
    await nativeRow.getByRole("button", { name: "BAN SONG", exact: true }).isVisible(),
    true,
  );
  const alignment = await nativeRow.evaluate((row) =>
    [...row.cells].map((cell) => ({
      top: cell.getBoundingClientRect().top,
      height: cell.getBoundingClientRect().height,
      display: getComputedStyle(cell).display,
    })),
  );
  assert.ok(
    alignment.every(
      (cell) =>
        cell.display === "table-cell" &&
        Math.abs(cell.top - alignment[0].top) < 1 &&
        Math.abs(cell.height - alignment[0].height) < 1,
    ),
    JSON.stringify(alignment),
  );
  await surface.getByRole("tab", { name: "Setup", exact: true }).click();
  await page.evaluate(() =>
    document.querySelector("#surface").contentWindow.postMessage(
      {
        channel: "ravelink-feature-ui-v1",
        type: "presentation",
        developerMode: true,
      },
      location.origin,
    ),
  );
  await surface.locator("#tidalDeveloperSettings").waitFor();
  assert.equal(await surface.locator("#tidalClientId").inputValue(), "");
  assert.equal(await surface.locator("#tidalClientId").getAttribute("type"), "password");
  assert.ok(!(await surface.locator("body").innerText()).includes("sJO65HgFy1MmZi7i"));
  await page.evaluate(() =>
    document.querySelector("#surface").contentWindow.postMessage(
      {
        channel: "ravelink-feature-ui-v1",
        type: "presentation",
        developerMode: false,
      },
      location.origin,
    ),
  );
  await surface.locator("#tidalDeveloperSettings").waitFor({ state: "hidden" });
  assert.equal(await surface.locator("#tidalAccountOptions").isVisible(), true);
  await surface.getByRole("tab", { name: "Playback", exact: true }).click();

  await page.waitForFunction(() => {
    const frame = document.querySelector("#surface");
    return frame.clientHeight + 2 >= frame.contentDocument.body.scrollHeight;
  });
  await surface
    .locator("body")
    .evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  assert.equal(await surface.locator("body").evaluate(() => scrollY), 0);
  await page.screenshot({
    path: path.join(__dirname, "../runtime/player-tidal-inline.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const frame = document.querySelector("#surface");
    return frame.clientHeight + 2 >= frame.contentDocument.body.scrollHeight;
  });
  assert.equal(
    await surface.locator("body").evaluate((node) => node.scrollWidth <= window.innerWidth),
    true,
  );
  assert.equal(await surface.locator("#signInTidal").isHidden(), true);
  await page.screenshot({
    path: path.join(__dirname, "../runtime/player-tidal-mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  report.count = 10;
  report.uids = ["native-ui-uid", ...Array.from({ length: 9 }, (_, i) => "manual-" + i)];
  await poll();
  const longTrack = {
    provider: "tidal",
    providerItemId: "456",
    title: "The Book Of Souls",
    artists: ["Iron Maiden"],
    durationMs: 627000,
  };
  await surface.locator("#videoInput").fill("iron maiden the book of souls");
  await surface.locator("#addSong").click();
  await surface
    .locator("#requestNotice")
    .filter({ hasText: "is 10:27; your limit is 10:00" })
    .waitFor();
  assert.equal(await surface.locator("#videoInput").inputValue(), "iron maiden the book of souls");
  await surface.getByRole("tab", { name: "Moderation", exact: true }).click();
  await surface.locator("#maxSongMinutes").waitFor();
  assert.equal(await surface.locator("#viewerLimit").isVisible(), true);
  assert.equal(await surface.locator("#vipLimit").isVisible(), true);
  assert.equal(await surface.locator("#volumeCeiling").isHidden(), true);
  assert.equal(await surface.locator("#responseToggles").isHidden(), true);
  assert.equal(await surface.locator("#songSearchFilters").isVisible(), true);
  assert.equal(await surface.locator("#minimumViews").isHidden(), true);
  assert.equal(await surface.locator("#minimumConfidence").isVisible(), true);
  await surface.locator("#maxSongMinutes").fill("15");
  await surface.locator("#savePolicy").click();
  await surface.locator("#notice").filter({ hasText: "Request policy saved" }).waitFor();
  await surface
    .locator("#maxSongMinutes")
    .filter({})
    .evaluate((node) => {
      if (node.value !== "15") throw new Error("Duration limit not saved");
    });
  await surface.getByRole("tab", { name: "Playback", exact: true }).click();
  await surface.locator("#videoInput").fill("iron maiden the book of souls");
  await surface.locator("#addSong").click();
  await respond({ candidate: longTrack });
  await surface.locator("#requestNotice").filter({ hasText: "Added The Book Of Souls" }).waitFor();
  await surface.locator("#queue").filter({ hasText: "The Book Of Souls" }).waitFor();
  const requester = surface.locator("#queue tr").filter({ hasText: "The Book Of Souls" });
  await requester
    .locator(".moderationGroup[data-target=requester]")
    .getByRole("combobox")
    .selectOption("1");
  report.currentUid = "native-ui-uid";
  report.currentTrackId = "123";
  report.uids = Array.from({ length: 10 }, (_, i) => "manual-" + i);
  report.count = 10;
  await poll();
  await surface
    .locator("#tidalNowControls .currentRequester")
    .filter({ hasText: "Local TIDAL operator" })
    .waitFor();
  await surface
    .locator("#tidalNowControls")
    .getByLabel("Timeout duration for current requester")
    .selectOption("1");
  await surface
    .locator("#tidalNowControls")
    .getByRole("button", { name: "TIMEOUT REQUESTER", exact: true })
    .click();
  await respond({ removed: true, uids: ["native-ui-uid"] });
  await surface.locator("#notice").filter({ hasText: "Requester timed out" }).waitFor();
  await requester.waitFor({ state: "detached" });
  await surface
    .locator("#queue tr")
    .filter({ hasText: "TIDAL UI fixture" })
    .waitFor({ state: "detached" });
  await surface.getByRole("tab", { name: "Moderation", exact: true }).click();
  const restriction = surface
    .locator("#restrictedRequesters tr")
    .filter({ hasText: "Local TIDAL operator" });
  await restriction.waitFor({ timeout: 5000 }).catch(async () => {
    throw new Error(
      "Restrictions: " +
        (await surface.locator("#restrictedRequesters").innerText()) +
        "; notice:" +
        (await surface.locator("#notice").innerText()) +
        "; errors:" +
        JSON.stringify(errors) +
        "; registry:" +
        JSON.stringify(
          created.extension.registry.list().features.map((row) => ({
            id: row.id,
            lifecycle: row.lifecycle,
            error: row.error,
          })),
        ),
    );
  });
  await restriction.getByRole("button", { name: "BAN", exact: true }).click();
  await surface
    .locator("#notice")
    .filter({ hasText: "updated" })
    .waitFor({ timeout: 5000 })
    .catch(async () => {
      throw new Error(
        "Moderation failed: " +
          (await surface.locator("#notice").innerText()) +
          "; " +
          (await surface.locator("#restrictedRequesters").innerText()),
      );
    });
  await restriction.getByRole("button", { name: "UNBAN", exact: true }).click();
  await restriction.getByRole("button", { name: "END TIMEOUT", exact: true }).click();
  await surface
    .locator("#restrictedRequesters")
    .filter({ hasText: "No bans or active timeouts" })
    .waitFor();
  // Let the fixture's ban/unban/end-timeout burst settle before another native
  // insertion. Keep the supervisor's 120 frames/second protection unchanged.
  await page.waitForTimeout(1000);
  await surface.getByRole("tab", { name: "Playback", exact: true }).click();
  await surface.locator("#videoInput").fill("Artist TIDAL UI fixture");
  await surface.locator("#addSong").click();
  await respond({
    candidate: {
      provider: "tidal",
      providerItemId: "123",
      title: "TIDAL UI fixture",
      artists: ["Artist"],
      durationMs: 180000,
    },
  });
  await respond({ appended: true, uid: "native-ban-uid" });
  await surface
    .locator("#queue tr")
    .filter({ hasText: "TIDAL UI fixture" })
    .getByText("Queued in TIDAL", { exact: true })
    .waitFor({ timeout: 5000 })
    .catch(async () => {
      throw new Error(
        "Queue after insertion: " +
          (await surface.locator("#queue").innerText()) +
          "; notice:" +
          (await surface.locator("#notice").innerText()) +
          "; connection:" +
          (await surface.locator("#tidalConnection").innerText()) +
          "; feature:" +
          JSON.stringify(
            created.extension.registry.list().features.map(({ lifecycle, error, runtime }) => ({
              lifecycle,
              error,
              runtime,
            })),
          ),
      );
    });
  await surface
    .locator("#queue tr")
    .filter({ hasText: "TIDAL UI fixture" })
    .getByRole("button", { name: "BAN SONG", exact: true })
    .click();
  await respond({ removed: true, uids: ["native-ban-uid"] });
  await surface
    .locator("#queue tr")
    .filter({ hasText: "TIDAL UI fixture" })
    .waitFor({ state: "detached" });
  await surface.locator("#videoInput").fill("Artist TIDAL UI fixture");
  await surface.locator("#addSong").click();
  await respond({
    candidate: {
      provider: "tidal",
      providerItemId: "123",
      title: "TIDAL UI fixture",
      artists: ["Artist"],
      durationMs: 180000,
    },
  });
  await surface
    .locator("#requestNotice")
    .filter({ hasText: "This track is banned" })
    .waitFor({ timeout: 5000 })
    .catch(async () => {
      throw new Error(
        "Ban admission: " +
          (await surface.locator("#requestNotice").innerText()) +
          "; notice:" +
          (await surface.locator("#notice").innerText()) +
          "; errors:" +
          JSON.stringify(errors) +
          "; registry:" +
          JSON.stringify(
            created.extension.registry
              .list()
              .features.map(({ lifecycle, error }) => ({ lifecycle, error })),
          ),
      );
    });
  await surface.locator('#tidalNowControls[data-current-uid="native-ui-uid-next"]').waitFor();
  await surface
    .locator("#tidalNowControls")
    .getByRole("button", { name: "BAN CURRENT SONG", exact: true })
    .click();
  await respond({ removed: true, uids: ["native-ui-uid-next"] });
  await surface
    .locator("#notice")
    .filter({ hasText: "Current song banned" })
    .waitFor({ timeout: 5000 })
    .catch(async () => {
      throw new Error("Current ban result: " + (await surface.locator("#notice").innerText()));
    });
  await surface.locator('#tidalNowControls[data-current-uid="native-ui-uid-next-next"]').waitFor();
  await surface.locator("#tidalNowControls").getByLabel("Song timeout duration").selectOption("5");
  await surface
    .locator("#tidalNowControls")
    .getByRole("button", { name: "TIMEOUT SONG", exact: true })
    .click();
  await respond({ removed: true, uids: ["native-ui-uid-next-next"] });
  await surface.locator("#notice").filter({ hasText: "Current song timed out" }).waitFor();
  await surface.locator("#videoInput").fill("125");
  await surface.locator("#addSong").click();
  await respond({
    candidate: {
      provider: "tidal",
      providerItemId: "125",
      title: "Timed track",
      artists: ["Artist"],
      durationMs: 180000,
    },
  });
  await surface.locator("#requestNotice").filter({ hasText: "temporarily blocked" }).waitFor();
  await surface
    .locator('[data-choice-for="songPlayerProvider"] [data-choice-value="youtube"]')
    .click();
  await surface
    .locator('[data-choice-for="songPlayerProvider"] [data-choice-value="youtube"]:not([disabled])')
    .waitFor();
  assert.equal(await surface.locator("#playerFrame").isVisible(), true);
  assert.equal(await surface.locator("#tidalPlayer").isHidden(), true);
  await surface.getByRole("tab", { name: "Setup", exact: true }).click();
  assert.equal(await surface.locator("#catalogSettings").isVisible(), true);
  assert.equal(await surface.locator("#tidalCatalogSetup").isHidden(), true);
  await surface.getByRole("tab", { name: "Moderation", exact: true }).click();
  assert.equal(await surface.locator("#viewerLimit").isVisible(), true);
  assert.equal(
    await surface.locator("#volumeCeiling").isHidden(),
    true,
    "output range belongs beside Playback volume",
  );
  assert.equal(await surface.locator("#minimumViews").isVisible(), true);
  await surface.getByRole("tab", { name: "Playback", exact: true }).click();
  assert.equal(await surface.locator("#volumeCeiling").isVisible(), true);
  assert.equal(await surface.locator("#playerFrame").getAttribute("data-retained"), "yes");
  assert.deepEqual(errors, []);
  assert.equal(created.extension.registry.list().features[0].error, "");
});

test("local player supports embed recovery and the desktop YouTube watch page", async (t) => {
  const alternateId = "M7lc1UVf-VE";
  let replacementRequests = 0;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-player-"));
  const installed = path.join(root, "installed", "song-request");
  fs.cpSync(path.join(__dirname, "..", "features", "song-request"), installed, {
    recursive: true,
  });
  const created = createCoreServer({
    rootDir: path.join(__dirname, ".."),
    runtimeDir: path.join(root, "runtime"),
    dryRun: true,
    capabilities: { features: true },
    extend: createFeaturePlatformExtension({
      featuresRoot: path.join(root, "installed"),
      runtimeRoot: path.join(root, "runtime", "features"),
      allowUnsafeRuntime: true,
      providers: {
        // A real Windows session must never become this simulated player's primary track.
        "media.windows.now-playing.v1/control": async () => ({ ok: true, supported: false }),
        "youtube.catalog.host.v1/status": async () => ({
          ok: true,
          configured: true,
          mode: "keyless",
          keyless: { version: "test" },
        }),
        "youtube.catalog.host.v1/resolve": async (request) => {
          if (!request.replaceOriginal) return { ok: true, candidate: VIDEO };
          replacementRequests++;
          await new Promise((resolve) => setTimeout(resolve, 2900));
          assert.equal(request.videoId, VIDEO.providerItemId);
          return { ok: true, candidate: { ...VIDEO, providerItemId: alternateId } };
        },
      },
    }),
  });
  await created.extension.startup;
  const server = await new Promise((resolve) => {
    const listener = created.app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const browser = await chromium.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await created.extension.shutdown();
    await created.services.lifecycle.stopAll();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });

  const context = await browser.newContext();
  await context.addInitScript(() => {
    if (window !== window.top) return;
    const bridge = new EventTarget();
    window.chrome ||= {};
    window.chrome.webview = bridge;
    window.watchCommands = [];
    window.watchReply = (owner, fields) =>
      bridge.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "groby-youtube-watch", owner, ...fields },
        }),
      );
    bridge.postMessage = (request) => {
      if (request.type !== "groby-youtube-watch") return;
      window.watchCommands.push(request);
      if (request.command === "hello") window.watchReply(request.owner, { kind: "ready" });
    };
  });
  await context.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.YT={PlayerState:{PLAYING:1,ENDED:0},Player:function(id,options){
      const api={setVolume(){},stopVideo(){api.stops=(api.stops||0)+1},getCurrentTime(){return 1},getDuration(){return 180},
        getVideoData(){return {video_id:api.videoId}},
        loadVideoById(videoId){api.videoId=videoId;setTimeout(()=>{
          if (!api.rejected && videoId===${JSON.stringify(VIDEO.providerItemId)}) {
            api.rejected=true;options.events.onError({data:150});
          } else options.events.onStateChange({data:1});
        },0)},
        playVideo(){setTimeout(()=>options.events.onStateChange({data:1}),0)}};
      window.__testYT=api;setTimeout(()=>options.events.onReady({target:api}),0);return api}};window.onYouTubeIframeAPIReady();`,
    }),
  );
  const page = await context.newPage();
  const base = `http://127.0.0.1:${server.address().port}`;
  await page.goto(`${base}/features-ui/song-request/player`);
  const surface = page.locator("#surface").contentFrame();
  await surface.locator("#startPlayer").filter({ hasText: "PLAY" }).waitFor();

  const add = async () => {
    await surface.locator("#videoInput").fill("playback fixture");
    await surface.locator("#addSong").click();
    await surface.locator("#requestNotice").filter({ hasText: "Added Playback fixture" }).waitFor();
  };
  const status = (capability) =>
    fetch(`${base}/api/features/song-request/call`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ capability, method: "status", payload: {} }),
    })
      .then((response) => response.json())
      .then((body) => body.value);

  await add();
  assert.equal(
    await surface
      .locator("#queue .rowActions button")
      .evaluateAll((buttons) =>
        buttons.every((button) => getComputedStyle(button).whiteSpace === "nowrap"),
      ),
    true,
  );
  assert.equal((await status("song.playback.read.v1")).primary, null);
  await surface.locator("#startPlayer").click();
  await assert.doesNotReject(async () => {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      if ((await status("song.playback.read.v1")).primary?.status === "playing") return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("playback_not_started");
  });
  const beforeTabs = await status("song.playback.read.v1");
  assert.equal(replacementRequests, 1);
  assert.equal(beforeTabs.managed.candidate.providerItemId, alternateId);
  await surface.locator("body").evaluate(() => {
    window.__retainedPlayer = window.__testYT;
    window.__stopsBeforeTabs = window.__testYT.stops || 0;
  });
  await surface.getByRole("tab", { name: "Moderation", exact: true }).click();
  await surface.locator("#viewerLimit").fill("7");
  await surface.getByRole("tab", { name: "Moderation", exact: true }).press("ArrowLeft");
  assert.equal(
    await surface
      .getByRole("tab", { name: "Chat Responses", exact: true })
      .getAttribute("aria-selected"),
    "true",
  );
  await surface.getByRole("tab", { name: "Chat Responses", exact: true }).press("ArrowLeft");
  assert.equal(
    await surface.getByRole("tab", { name: "Setup", exact: true }).getAttribute("aria-selected"),
    "true",
  );
  await surface.getByRole("tab", { name: "Moderation", exact: true }).click();
  assert.equal(await surface.locator("#viewerLimit").inputValue(), "7");
  await surface.getByRole("tab", { name: "Playback", exact: true }).click();
  assert.equal(
    await surface
      .locator("body")
      .evaluate(
        () =>
          window.__retainedPlayer === window.__testYT &&
          (window.__testYT.stops || 0) === window.__stopsBeforeTabs,
      ),
    true,
  );
  const afterTabs = await status("song.playback.read.v1");
  assert.equal(afterTabs.managed.entryId, beforeTabs.managed.entryId);
  assert.equal(afterTabs.primary.status, "playing");
  const secondPage = await context.newPage();
  await secondPage.goto(`${base}/features-ui/song-request/player`);
  const secondSurface = secondPage.locator("#surface").contentFrame();
  await secondSurface
    .locator("#connection")
    .filter({ hasText: "Song Request connected" })
    .waitFor();
  await secondSurface.locator("body").evaluate(async () => {
    while (!window.__testYT) await new Promise((resolve) => setTimeout(resolve, 10));
  });
  await secondSurface.locator("#refresh").click();
  assert.equal(
    await secondSurface.locator("body").evaluate(() => window.__testYT.videoId),
    undefined,
  );
  await secondPage.close();
  await surface.locator("#skip").click();
  await surface.locator("#queue").filter({ hasText: "QUEUE EMPTY" }).waitFor();
  await add();
  assert.equal((await status("song.queue.read.v1")).counts.queued, 1);
  await surface.locator("#clear").click();
  await surface.locator("#queue").filter({ hasText: "QUEUE EMPTY" }).waitFor();
  await surface.locator("body").evaluate(async () => {
    await moderate({ action: "remove", entryId: "missing-entry" }, "Song removed.");
  });
  assert.equal(await surface.locator("#notice").textContent(), "entry_not_found");

  const mode = surface.getByRole("combobox", { name: "YouTube playback mode" });
  await mode.selectOption("browser");
  await surface.locator("#youtubeWatchPane").waitFor();
  assert.equal(await surface.locator("#playerFrame").isHidden(), true);
  await surface.locator(".youtubeWatchExtensions > summary").click();
  const extensionHelp = surface.locator(".youtubeWatchExtensions");
  assert.equal(await extensionHelp.getByText(".edge.zip", { exact: true }).isVisible(), true);
  assert.equal(await extensionHelp.getByText("manifest.json", { exact: true }).isVisible(), true);
  await surface.getByRole("button", { name: "Manage extensions" }).click();
  await page.waitForFunction(() =>
    window.watchCommands.some(({ command }) => command === "extensions"),
  );
  const requestType = surface.getByRole("combobox", { name: "YouTube request type" });
  await requestType.selectOption("media");
  await surface.locator("#videoInput[placeholder='Video title or YouTube link']").waitFor();
  await requestType.selectOption("music");
  await surface.locator("#videoInput[placeholder^='Artist and song']").waitFor();
  await add();
  await surface.locator("#startPlayer").click();
  await page.waitForFunction(() => window.watchCommands.some(({ command }) => command === "load"));
  const watch = await page.evaluate(() =>
    window.watchCommands.find(({ command }) => command === "load"),
  );
  assert.equal(watch.videoId, VIDEO.providerItemId);
  const watchBounds = await surface.locator("#youtubeWatchPane").boundingBox();
  await page.waitForFunction(
    ({ x, y, width, height }) =>
      window.watchCommands.some(
        (message) =>
          message.command === "layout" &&
          message.viewportWidth === innerWidth &&
          Math.abs(message.x - x) <= 1 &&
          Math.abs(message.y - y) <= 1 &&
          Math.abs(message.width - width) <= 1 &&
          Math.abs(message.height - height) <= 1,
      ),
    watchBounds,
  );
  const layoutCount = () =>
    page.evaluate(() => window.watchCommands.filter(({ command }) => command === "layout").length);
  const unchangedLayouts = await layoutCount();
  await page.waitForTimeout(500);
  assert.equal(await layoutCount(), unchangedLayouts);
  await page.evaluate(
    ({ owner, videoId }) => window.watchReply(owner, { kind: "advertisement", videoId }),
    watch,
  );
  await surface
    .locator("#youtubeWatchStatus")
    .filter({ hasText: "YouTube is playing an ad" })
    .waitFor();
  for (const [state, position] of [
    [1, 3],
    [1, 73],
    [2, 73],
    [1, 74],
    [0, 180],
  ]) {
    await page.evaluate(
      ({ owner, videoId, state, position }) =>
        window.watchReply(owner, {
          kind: "media",
          videoId,
          state,
          position,
          duration: 180,
        }),
      { ...watch, state, position },
    );
    if (state === 0) {
      await surface.locator("#queue").filter({ hasText: "QUEUE EMPTY" }).waitFor();
      continue;
    }
    await page.waitForFunction(
      async ({ state, position }) => {
        const response = await fetch("/api/features/song-request/call", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            capability: "song.playback.read.v1",
            method: "status",
            payload: {},
          }),
        });
        if (!response.ok) return false;
        const { value } = await response.json();
        return (
          value.primary?.status === (state === 2 ? "paused" : "playing") &&
          value.primary.positionMs === position * 1000 &&
          value.primary.durationMs === 180000
        );
      },
      { state, position },
      { polling: 150 },
    );
  }
  await page.waitForFunction(() => window.watchCommands.some(({ command }) => command === "stop"));

  await page.goto(base);
  await page.locator('[data-tab="feature:song-request"]').click();
  const songPanel = page.locator('[data-panel="feature:song-request"]');
  await songPanel.getByRole("button", { name: "Player", exact: true }).click();
  const panelPlayer = songPanel
    .locator('iframe[data-page-id="player"]')
    .contentFrame()
    .locator("#surface")
    .contentFrame();
  await panelPlayer.locator("#youtubeWatchPane").waitFor();
  assert.equal(
    await panelPlayer.getByRole("combobox", { name: "YouTube playback mode" }).inputValue(),
    "browser",
  );
  await page.waitForFunction(() =>
    window.watchCommands.some(
      (message) =>
        message.command === "layout" && message.width > 0 && message.height > 0 && message.y > 0,
    ),
  );
  const beforeScroll = await page.evaluate(
    () => window.watchCommands.findLast(({ command }) => command === "layout").y,
  );
  const scrolled = await page.evaluate(() => {
    const before = scrollY;
    document.body.style.minHeight = "300vh";
    window.scrollBy(0, 100);
    return scrollY - before;
  });
  assert.ok(scrolled > 0);
  await page.waitForFunction(
    (y) => window.watchCommands.findLast(({ command }) => command === "layout")?.y === y,
    beforeScroll - scrolled,
  );
  await page.locator('[data-tab="dashboard"]').click();
  await page.waitForFunction(() =>
    window.watchCommands.some(
      (message) => message.command === "layout" && message.width === 0 && message.height === 0,
    ),
  );
});

test("Moderation edits shared command permissions and scope through the supervised host", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ravelink-command-settings-"));
  fs.cpSync(
    path.join(__dirname, "../features/song-request"),
    path.join(root, "installed/song-request"),
    { recursive: true },
  );
  const options = {
    rootDir: path.join(__dirname, ".."),
    runtimeDir: path.join(root, "runtime"),
    dryRun: true,
    capabilities: { features: true },
    extend: createFeaturePlatformExtension({
      featuresRoot: path.join(root, "installed"),
      runtimeRoot: path.join(root, "runtime/features"),
      allowUnsafeRuntime: true,
    }),
  };
  let created, server;
  const browser = await chromium.launch({ headless: true });
  const start = async () => {
    created = createCoreServer(options);
    await created.extension.startup;
    server = await new Promise((resolve) => {
      const s = created.app.listen(0, "127.0.0.1", () => resolve(s));
    });
    return "http://127.0.0.1:" + server.address().port;
  };
  const stop = async () => {
    await created.extension.shutdown();
    await created.services.lifecycle.stopAll();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  };
  t.after(async () => {
    await browser.close();
    await stop();
    fs.rmSync(root, { recursive: true, force: true });
  });
  let base = await start();
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("https://www.youtube.com/**", (route) => route.abort());
  const open = async () => {
    await page.goto(base + "/features-ui/song-request/player");
    const frame = page.frameLocator("#surface");
    await frame.getByRole("tab", { name: "Moderation", exact: true }).click();
    await frame
      .locator("#chatCommandSettings [data-status]")
      .filter({ hasText: "Saved permissions loaded" })
      .waitFor();
    return frame;
  };
  let frame = await open();
  for (const command of ["song", "songqueue", "queue"])
    assert.equal(
      await frame.locator(`[data-command="${command}"][data-role="viewer"]`).isChecked(),
      true,
    );
  await frame.locator('[data-command="song"][data-role="viewer"]').uncheck();
  assert.equal(
    await frame.getByLabel("!volume 0-100: Moderators", { exact: true }).isChecked(),
    true,
  );
  assert.equal(await frame.getByLabel("!volume 0-100: VIPs", { exact: true }).isChecked(), false);
  assert.equal(await frame.getByLabel("!skip: Viewers", { exact: true }).inputValue(), "own");
  assert.equal(
    await frame.getByLabel("!remove [song]: Moderators", { exact: true }).inputValue(),
    "any",
  );
  await frame.getByLabel("!volume 0-100: VIPs", { exact: true }).check();
  await frame.getByLabel("!skip: Viewers", { exact: true }).selectOption("any");
  await frame.getByLabel("!remove [song]: Viewers", { exact: true }).selectOption("disabled");
  await frame.getByRole("tab", { name: "Setup", exact: true }).click();
  await frame.getByRole("tab", { name: "Moderation", exact: true }).click();
  assert.equal(
    await frame.getByLabel("!skip: Viewers", { exact: true }).inputValue(),
    "any",
    "workspace switches preserve unsaved scope",
  );
  await frame.getByRole("button", { name: "Save command permissions", exact: true }).click();
  await frame
    .locator("#chatCommandSettings [data-status]")
    .filter({ hasText: "Command permissions saved" })
    .waitFor();
  const read = () =>
    created.extension.registry.request("song-request", "song.chat.commands.v1", "status", null);
  const policy = (await read()).value;
  assert.equal(policy.commandPermissions.song.viewer, false);
  assert.equal(policy.commandPermissions.songqueue.viewer, true);
  assert.deepEqual(Object.keys(policy).sort(), [
    "commandPermissions",
    "connected",
    "effectiveSource",
    "ok",
    "songRequestChatEnabled",
    "source",
    "twitchAvailable",
  ]);
  assert.equal(typeof policy.songRequestChatEnabled, "boolean");
  assert.equal(typeof policy.twitchAvailable, "boolean");
  assert.equal(policy.commandPermissions.volume.vip, true);
  assert.equal(policy.commandPermissions.skipAny.viewer, true);
  assert.equal(policy.commandPermissions.remove.viewer, false);
  assert.equal(policy.commandPermissions.removeAny.viewer, false);
  const router =
    require("../src/capabilities/feature-platform/providers/twitch-chat-command-router")({
      moderateSongRequest: async () => ({ ok: true }),
    });
  const chat = (text, role) => ({
    message_id: require("node:crypto").randomUUID(),
    chatter_user_id: role,
    broadcaster_user_id: "owner",
    badges: [{ set_id: role }],
    message: { text },
  });
  assert.equal((await router.handle(chat("!volume 50", "vip"), policy)).accepted, true);
  assert.equal((await router.handle(chat("!skip", "viewer"), policy)).accepted, true);
  assert.equal((await router.handle(chat("!remove Song", "viewer"), policy)).accepted, false);
  await stop();
  base = await start();
  frame = await open();
  assert.equal(await frame.locator('[data-command="song"][data-role="viewer"]').isChecked(), false);
  assert.equal(
    await frame.getByLabel("!volume 0-100: VIPs", { exact: true }).isChecked(),
    true,
    "saved grants survive a host restart",
  );
  assert.equal(await frame.getByLabel("!skip: Viewers", { exact: true }).inputValue(), "any");
  assert.equal(
    await frame.getByLabel("!remove [song]: Viewers", { exact: true }).inputValue(),
    "disabled",
  );
  assert.deepEqual(errors, []);
});
