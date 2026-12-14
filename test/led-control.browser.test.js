const assert = require("node:assert/strict");
const dgram = require("node:dgram");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { chromium } = require("playwright");
const createServer = require("../src/app/core/create-core-server");

test("LED Control, Animation Studio and Button Deck share editable looks without viewer routes", async (t) => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "groby-led-control-"));
  const baseline = { state: true, dimming: 31, temp: 3000 };
  const writes = [];
  async function waitForWrite(predicate) {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      if (predicate(writes.at(-1))) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail("Expected WiZ packet did not arrive");
  }
  let pilot = { ...baseline };
  const strip = dgram.createSocket("udp4");
  strip.on("message", (payload, peer) => {
    const { method, params } = JSON.parse(String(payload));
    if (method === "setPilot") {
      writes.push(params);
      pilot = { ...pilot, ...params };
      if (params.temp) {
        delete pilot.sceneId;
        delete pilot.elm;
      } else if (params.elm) delete pilot.temp;
      return;
    }
    const result = method === "getModelConfig" ? { swHead: 20 } : pilot;
    strip.send(JSON.stringify({ method, result }), peer.port, peer.address);
  });
  let browser, server, core;
  t.after(async () => {
    await browser?.close();
    await core?.services.lifecycle.stopAll();
    if (server) await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => strip.close(resolve));
    fs.rmSync(runtimeDir, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    strip.once("error", reject);
    strip.bind(0, "127.0.0.1", resolve);
  });
  core = createServer({ runtimeDir, wizPort: strip.address().port });
  core.services.lightingCore.fixtureRegistry.upsertFixtures([
    { id: "strip", name: "LED Strip", brand: "wiz", ip: "127.0.0.1", twitchEnabled: false },
    { id: "bulb", name: "Desk lamp", brand: "wiz", ip: "192.0.2.1", twitchEnabled: false },
  ]);
  server = await new Promise((resolve) => {
    const listener = core.app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  const json = async (endpoint, method = "GET", data = null) => {
    const response = await fetch(url + endpoint, {
      method,
      headers: { "Content-Type": "application/json" },
      ...(data && { body: JSON.stringify(data) }),
    });
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.equal(result.ok, true, JSON.stringify(result));
    return result;
  };
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // LAN HTTP clients lack the secure-context UUID method.
  await page.addInitScript(() => Object.defineProperty(crypto, "randomUUID", { value: undefined }));
  await page.goto(url);
  const openedEffects = page.waitForResponse((response) =>
    response.url().endsWith("/api/led-effects"),
  );
  await page.evaluate(async () => {
    const navigation = await import("/feature-navigation.js");
    navigation.selectMainTab("lights");
  });
  assert.equal((await openedEffects).status(), 200);
  assert.equal(await page.getByRole("tab", { name: "LED CONTROL", exact: true }).isVisible(), true);
  assert.equal(await page.locator("#controlRoutingTestInput").isVisible(), false);
  await page.locator("#ledSelectMultiple").click();
  assert.equal(await page.locator("#ledPowerOff").isDisabled(), true);
  await page.locator('[data-led-target="fixture:strip"]').click();
  await page.locator('[data-led-target="fixture:bulb"]').click();
  assert.equal(await page.locator("#ledCurrentTitle").textContent(), "2 lights selected");
  await page.locator("#ledSaveSelectionGroup").click();
  assert.equal(await page.locator('#ledGroupMembers input[value="strip"]').isChecked(), true);
  await page.locator('#ledGroupMembers input[value="bulb"]').uncheck();
  await page.locator("#ledGroupName").fill("Desk lights");
  await page.locator('#ledGroupMembers input[value="strip"]').check();
  await page.getByRole("button", { name: "Save group", exact: true }).click();
  await page.locator("#ledGroupNotice").filter({ hasText: "Group saved." }).waitFor();
  assert.equal(await page.locator('[data-led-target="fixture:bulb"]').count(), 0);
  assert.match(await page.locator("#lightTarget").inputValue(), /^led-group:/);
  await page.locator("#ledManageGroups").click();
  await page.locator("#ledPowerOff").click();
  await page.locator("#colorResult").filter({ hasText: "Power off" }).waitFor();
  assert.deepEqual(writes.at(-1), { state: false });
  await page.locator('[data-led-target="fixture:strip"]').click();
  await page.locator("#ledPowerOn").click();
  await page.locator("#colorResult").filter({ hasText: "Power on" }).waitFor();
  assert.deepEqual(writes.at(-1), { state: true });
  await page.locator("#brightness").evaluate((slider) => {
    slider.value = 42;
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await waitForWrite((write) => write?.dimming === 42);
  await json("/api/led-color", "POST", {
    kelvin: baseline.temp,
    fixtureId: "strip",
    target: "wiz",
  });
  await page.locator("#brightness").fill(String(baseline.dimming));
  await waitForWrite((write) => write?.dimming === baseline.dimming);
  const [discovered] = core.services.hardwareOnboarding.recordDiscovery("wiz", [
    { ip: "127.0.0.1", moduleName: "LED Strip" },
  ]);
  await json("/hardware/identify", "POST", { selectionToken: discovered.selectionToken });
  assert.ok(writes.some((packet) => packet.g === 225 && packet.b === 255));
  await waitForWrite((write) => write?.temp === baseline.temp);

  await page.locator("#ledSelectMultiple").click();
  await page.locator('[data-led-scope=""]').click();
  await page.locator('[data-led-target="fixture:bulb"]').click();
  assert.equal(await page.locator("#ledCurrentTitle").textContent(), "2 lights selected");
  const powerRequest = page.waitForRequest((request) => request.url().endsWith("/api/led-power"));
  await page.locator("#ledPowerOn").click();
  assert.deepEqual((await powerRequest).postDataJSON().fixtureIds, ["strip", "bulb"]);
  await page.locator("#colorResult").filter({ hasText: "Power on" }).waitFor();
  await page.locator('[data-led-target="fixture:bulb"]').click();
  await page.locator("#ledEditFromControl").click();
  await page.locator('[data-led-effect="strip-liquid"]').click();
  assert.deepEqual(await page.locator("#ledEffectTarget option").allTextContents(), [
    "Any light",
    "Desk lamp · WIZ",
    "LED Strip · WIZ",
  ]);
  for (const index of [1, 2, 3])
    await page.getByLabel(`Color ${index}`, { exact: true }).fill("#ff2121");
  await page.locator("#ledEffectLevel").fill("60");
  await page.locator("#ledEffectSave").click();
  await page.locator("#ledEffectNotice").filter({ hasText: "Defaults saved." }).waitFor();
  await page.locator("#ledEffectPlay").click();
  await page.locator("#ledEffectPlayback").filter({ hasText: "Playing Liquid Flow" }).waitFor();
  await waitForWrite((write) => write?.elm && write.dimming === 60);
  const frame = writes.findLast((write) => write.elm);
  assert.equal(frame.dimming, 60);
  assert.equal(
    frame.elm.steps.reduce((sum, step) => sum + step[12], 0),
    20,
  );
  assert.ok(frame.elm.steps.every((step) => step[1] > step[2] * 2 && step[1] > step[3] * 2));
  const firstEffect = (await json("/api/led-effects/status")).playback;
  await page.locator("#ledEffectLevel").evaluate((slider) => {
    slider.value = 34;
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await waitForWrite((write) => write?.elm && write.dimming === 34);
  await page.locator("#ledEffectSpeed").fill("186");
  await page.locator("#ledEffectDirection").selectOption("right-left");
  await page.waitForFunction(async () => {
    const data = await fetch("/api/led-effects/status").then((response) => response.json());
    return (
      data.playback.effectOptions?.speed === 186 &&
      data.playback.effectOptions?.direction === "right-left"
    );
  });
  assert.equal((await json("/api/led-effects/status")).playback.playbackId, firstEffect.playbackId);
  assert.deepEqual(
    firstEffect.fixtures.map(({ id }) => id),
    ["strip"],
  );
  assert.equal(
    (await json("/api/led-effects")).effects.find(({ id }) => id === "strip-liquid").defaults
      .brightness,
    60,
  );
  await page.locator("#ledEffectStop").click();
  await page.waitForFunction(
    () =>
      document.getElementById("ledEffectStop").parentElement.hidden &&
      document.getElementById("ledEffectPlayback").textContent === "",
  );
  assert.deepEqual(writes.at(-1), baseline);

  await page.locator('[data-led-effect="preset:two-color"]').click();
  await page.locator("#ledAnimationBrightness").fill("40");
  await page.locator("#ledAnimationSpeed").fill("150");
  await page.locator("#ledEffectPlay").click();
  await page.locator("#ledEffectPlayback").filter({ hasText: "Playing Two-color fade" }).waitFor();
  const firstLook = (await json("/api/led-effects/status")).playback;
  assert.notEqual(firstLook.playbackId, firstEffect.playbackId);
  assert.deepEqual(firstLook.tuning, { brightness: 40, speed: 150 });
  await waitForWrite((write) => write?.elm?.steps.some((step) => step[7] === 30));
  await page.locator("#ledAnimationBrightness").fill("20");
  await page.locator("#ledAnimationSpeed").fill("75");
  await page.waitForFunction(async () => {
    const data = await fetch("/api/led-effects/status").then((response) => response.json());
    return data.playback.tuning?.brightness === 20 && data.playback.tuning?.speed === 75;
  });
  const tunedLook = (await json("/api/led-effects/status")).playback;
  assert.equal(tunedLook.playbackId, firstLook.playbackId);
  await waitForWrite((write) => write?.elm?.steps.every((step) => step[7] <= 15));
  await page.locator("#ledEffectStop").click();
  await waitForWrite((write) => write?.temp === baseline.temp);

  await page.locator("#ledOpenStudio").click();
  await page.locator("#roomStudioLibraryMenu summary").click();
  await page.getByRole("button", { name: "Starry Sky", exact: true }).click();
  await page.locator("#roomAnimationName").fill("My starry room");
  await page.locator("#roomAnimationBrightness").fill("65");
  await page.locator("#roomAnimationSpeed").fill("85");
  await page.locator("#roomAnimationSave").click();
  await page.locator("#roomAnimationStatus").filter({ hasText: "Animation saved." }).waitFor();
  await page.locator("#roomStudioLibraryMenu summary").click();
  await page.getByRole("button", { name: "Blank", exact: true }).click();
  await page.locator("#roomAnimationName").fill("Strip sequence");
  await page
    .locator("#roomFixtureRail")
    .getByRole("button", { name: /LED Strip/i })
    .click();
  await page.getByRole("button", { name: "Segment 20", exact: true }).waitFor();
  await page.locator("#roomViewTop").click();
  await page.locator("#roomEditPlacement").click();
  await page.locator("#roomStripSegments").fill("18");
  await page.locator("#roomStripSegments").press("Tab");
  await page.locator("#roomStripEnd").click();
  await waitForWrite((write) => write?.elm?.steps.at(-1)?.[1] === 255);
  assert.deepEqual(
    writes.at(-1).elm.steps.map((run) => run[12]),
    [17, 1],
  );
  await page.locator("#roomAnimationStop").click();
  await waitForWrite((write) => write?.temp === baseline.temp);
  await page.locator("#roomSaveGeometry").click();
  await page.locator("#roomGeometryNotice").filter({ hasText: "Room layout saved." }).waitFor();
  assert.equal(core.services.musicToLight.stripGeometry("strip").segments, 18);
  assert.equal(
    (await json("/api/room-animations/segments", "POST", { id: "strip" })).transport,
    18,
  );
  await page.locator("#roomStripSegments").fill("0");
  await page.locator("#roomStripSegments").press("Tab");
  const stage = page.locator("#roomAnimationPreview");
  await stage.scrollIntoViewIfNeeded();
  const stageBox = await stage.boundingBox();
  const coordinates = await page.evaluate(async () => {
    const { projection } = await import("/room-animation-preview.js");
    const canvas = document.getElementById("roomAnimationPreview");
    const value = (part) => document.getElementById("roomPosition" + part).valueAsNumber / 100;
    const view = projection(
      canvas.clientWidth,
      canvas.clientHeight,
      Object.fromEntries(
        ["width", "depth", "height"].map((id) => [
          id,
          document.getElementById("roomDimension" + id).valueAsNumber,
        ]),
      ),
      {
        mode: "top",
        yaw: 0,
        elevation: Math.PI / 2,
        zoom: 1,
      },
    );
    const center = { x: value("X"), y: value("Y"), z: value("Z") };
    return { point: view.project(center), next: view.project({ ...center, y: 0.7 }) };
  });
  await page.mouse.move(stageBox.x + coordinates.point.x, stageBox.y + coordinates.point.y);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + coordinates.next.x, stageBox.y + coordinates.next.y, {
    steps: 6,
  });
  await page.mouse.up();
  assert.equal(await page.locator("#roomPositionY").inputValue(), "70");
  assert.equal(await page.locator("#roomHeightMeters").isVisible(), true);
  await page.locator("#roomHeightMeters").fill("2");
  await page.locator("#roomHeightMeters").press("Tab");
  await page.locator("#roomStripLength").fill("62");
  await page.locator("#roomStripTilt").fill("20");
  await page.locator("#roomSaveGeometry").click();
  await page.locator("#roomGeometryNotice").filter({ hasText: "Room layout saved." }).waitFor();
  const geometry = await json("/lighting-layout");
  assert.equal(geometry.placements.strip.z, 0.8);
  assert.equal(geometry.placements.strip.length, 0.62);
  assert.equal(geometry.placements.strip.tilt, 20);
  assert.equal(geometry.placements.strip.stripSegments, 0);
  assert.equal(core.services.musicToLight.stripGeometry("strip").segments, undefined);
  await page.locator("#roomEditPlacement").click();
  await page.locator("#roomSequenceSegments [data-segment='0']").click();
  await page.locator("#roomSequenceColor").fill("#0011ff");
  await page.locator("#roomSequenceUseColor").click();
  await page.getByRole("button", { name: "Segment 20", exact: true }).click();
  await page.locator("#roomSequenceColor").fill("#ff2222");
  await page.locator("#roomSequenceUseColor").click();
  await page.locator(".roomStepActions summary").click();
  await page.locator("#roomStepCopy").click();
  await page.locator(".roomStepMotionOptions summary").click();
  await page.locator("#roomStepName").fill("Return");
  await page.getByRole("button", { name: "Segment 20", exact: true }).click();
  await page.locator("#roomSequenceColor").fill("#11ff00");
  await page.locator("#roomSequenceUseColor").click();
  await page.locator(".roomStepActions summary").click();
  await page.locator("#roomStepBack").click();
  await page.locator("#roomAnimationUndo").click();
  await page.locator("#roomAnimationRedo").click();
  await page.locator("#roomAnimationSave").click();
  await page.locator("#roomAnimationStatus").filter({ hasText: "Animation saved." }).waitFor();
  const { animations } = await json("/api/room-animations");
  const savedSequence = animations.find((item) => item.animation.name === "Strip sequence");
  assert.equal(savedSequence.animation.steps[0].name, "Return");
  assert.equal(savedSequence.animation.steps[0].lights[1].segment, 20);
  await page.locator("#roomAnimationPlay").click();
  await page.waitForFunction(
    () => Number(document.getElementById("roomAnimationScrub").value) > 0.15,
  );
  assert.equal(await page.locator("#roomAnimationScrub").isDisabled(), true);
  await waitForWrite((write) => write?.elm?.steps.at(-1)?.[2] === 255);
  assert.deepEqual(
    writes.at(-1).elm.steps.map((run) => run[12]),
    [19, 1],
  );
  const studioPlayback = (await json("/api/room-animations/status")).playback;
  assert.equal(studioPlayback.timeline.length, savedSequence.animation.length);
  assert.equal(studioPlayback.timeline.speed, 100);
  await page.getByRole("button", { name: "Segment 20", exact: true }).click();
  await page.locator("#roomSequenceColor").fill("#ffff00");
  await page.locator("#roomSequenceUseColor").click();
  await waitForWrite((write) => {
    const segment = write?.elm?.steps.at(-1);
    return segment?.[1] === 255 && segment[2] === 255 && segment[3] === 0;
  });
  assert.equal(
    (await json("/api/room-animations/status")).playback.playbackId,
    studioPlayback.playbackId,
  );
  await page.locator("#roomAnimationUndo").click();
  await waitForWrite((write) => {
    const segment = write?.elm?.steps.at(-1);
    return segment?.[1] === 17 && segment[2] === 255;
  });
  await page.locator("#roomAnimationStop").click();
  await page.locator("#roomAnimationScrub:enabled").waitFor();
  await waitForWrite((write) => write?.temp === baseline.temp);
  await page.locator('[data-studio-tab="profiles"]').click();
  assert.equal(await page.locator("#newLightingProfile").isVisible(), true);
  await page.getByRole("tab", { name: "LED CONTROL", exact: true }).click();
  await page.getByRole("button", { name: "Play Liquid Flow", exact: true }).click();
  await page.locator("#ledEffectPlayback").filter({ hasText: "Playing Liquid Flow" }).waitFor();
  await page.locator("#ledEffectStop").click();
  await page.waitForFunction(() => document.getElementById("ledEffectPlayback").textContent === "");

  const deck = "/api/control-deck";
  const { value: catalog } = await json(deck + "/catalog");
  const effect = catalog.actions.find(({ id }) => id === "lighting.effect:strip-liquid");
  assert.equal(effect.available, true);
  assert.ok(catalog.presets.some(({ steps }) => steps[0].actionId === effect.id));
  assert.ok(
    catalog.actions.some(
      ({ label, id }) => label === "My starry room" && id.startsWith("lighting.animation:"),
    ),
  );
  assert.ok(catalog.actions.some(({ id }) => id === "music.strip:spectrum"));
  const { value: initial } = await json(deck);
  await json(deck, "PUT", {
    revision: initial.revision,
    value: {
      version: 1,
      mode: "deck",
      columns: 4,
      pages: [
        {
          id: "main",
          name: "Main",
          buttons: [
            {
              id: "liquid",
              title: "Liquid Flow",
              kind: "macro",
              steps: [{ actionId: effect.id, params: { brightness: 45 } }],
            },
          ],
        },
      ],
    },
  });
  await json(deck + "/buttons/liquid/execute", "POST", { trigger: "press" });
  await page.locator("#ledEffectPlayback").filter({ hasText: "Playing Liquid Flow" }).waitFor();
  await waitForWrite((write) => write?.elm && write.dimming === 45);
  assert.equal(writes.findLast((write) => write.elm).dimming, 45);
  await json("/api/led-effects/stop", "POST", {});
  await waitForWrite((write) => write?.temp === baseline.temp);
  assert.deepEqual(writes.at(-1), baseline);
  await page.locator('[data-led-view="color"]').click();
  await page.locator("#ledWhiteMode").click();
  await page.getByRole("button", { name: "Cool", exact: true }).click();
  await waitForWrite((write) => write?.temp === 6000);
  assert.equal(writes.at(-1).dimming, undefined, "white changes preserve fixture brightness");
  await page.locator("#ledRgbMode").click();
  await page.locator("#colorPicker").fill("#ff0000");
  await waitForWrite((write) => write?.r === 255 && !write.elm);
  assert.equal(writes.at(-1).dimming, undefined, "live color changes preserve fixture brightness");
  await page.locator("#ledSavedColors [data-save-color]").click();
  const savedRed = page.locator('#ledSavedColors [data-saved-color="#ff0000"]');
  await savedRed.waitFor();
  const savedColorBox = await savedRed.boundingBox();
  assert(savedColorBox.width > savedColorBox.height, "saved colors are labeled tiles");
  await page.reload();
  await page.locator('[data-tab="lights"]').click();
  await savedRed.waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const id of ["ledPowerOn", "ledEffectPlay", "roomAnimationPlay"]) {
    if (id === "ledEffectPlay") {
      await page.locator("#ledEditFromControl").click();
      await page.locator('[data-led-effect="breathe"]').click();
    }
    if (id === "roomAnimationPlay") await page.locator("#ledOpenStudio").click();
    assert.equal(await page.locator("#" + id).isVisible(), true);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "New animation", exact: true }).click();
  const firstColorClip = page.locator("#roomStepList .roomStepCard").first();
  const insideColorLane = () =>
    firstColorClip.evaluate((clip) => {
      const body = clip.parentElement.getBoundingClientRect();
      const card = clip.getBoundingClientRect();
      const title = clip.querySelector("strong").getBoundingClientRect();
      const duration = clip.querySelector(".roomStepText > span").getBoundingClientRect();
      return (
        card.top >= body.top + 2 &&
        card.bottom <= body.bottom - 2 &&
        card.left >= body.left &&
        card.right <= body.right + 1 &&
        title.top >= card.top &&
        duration.bottom <= card.bottom - 3
      );
    });
  assert.equal(await insideColorLane(), true);
  await page.locator("#roomClipZoom").selectOption("4");
  assert.equal(await insideColorLane(), true);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  await page.locator("#roomClipZoom").selectOption("1");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await insideColorLane(), true);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(await page.locator("#roomPreviewToggle").isDisabled(), true);
  assert.equal(await page.locator("#roomAnimationPlay").isDisabled(), true);
  await page.getByLabel("Paint target").selectOption("strip");
  assert.equal(await page.locator("#roomGeometryFixture").inputValue(), "strip");
  await page.getByLabel("Paint target").selectOption("");
  await page.locator('#roomSavedColors [data-saved-color="#ff0000"]').click();
  assert.equal(await page.locator("#roomSequenceColor").inputValue(), "#ff0000");
  await page.locator("#roomSequenceColor").fill("#2877ff");
  await page.locator("#roomSequenceUseColor").click();
  assert.equal(await page.locator("#roomPreviewToggle").isDisabled(), false);
  assert.equal(await page.locator("#roomAnimationPlay").isDisabled(), false);
  await page.locator("#roomStepAdd").click();
  await page.locator("#roomSequenceColor").fill("#ffc16b");
  await page.locator("#roomSequenceUseColor").click();
  await page.locator("#roomAnimationScrub").fill("1");
  assert.equal(
    await page.locator('#roomStepList [data-step="0"]').getAttribute("aria-pressed"),
    "true",
  );
  await page.locator("#roomAnimationScrub").fill("3");
  assert.equal(
    await page.locator('#roomStepList [data-step="1"]').getAttribute("aria-pressed"),
    "true",
  );
  await page.locator("#roomAnimationName").fill("Blue to amber");
  await page.locator("#roomAnimationSave").click();
  await page.locator("#roomAnimationStatus").filter({ hasText: "Animation saved." }).waitFor();
  const sequence = (await json("/api/room-animations")).animations.find(
    ({ animation }) => animation.name === "Blue to amber",
  ).animation;
  assert.deepEqual(
    sequence.steps.map(({ lights }) => lights.map(({ color }) => color)),
    [
      ["#2877ff", "#2877ff"],
      ["#ffc16b", "#ffc16b"],
    ],
  );
  assert.equal(sequence.steps[1].transition, "fade");

  await page.locator("#roomStudioLibraryMenu summary").click();
  await page.getByRole("button", { name: "Blank", exact: true }).click();
  await page.locator('#roomFixtureRail [data-fixture="strip"]').click();
  await page.locator("#roomStepGradient summary").click();
  await page.locator("#roomGradientStart").fill("#ff0000");
  await page.locator("#roomGradientEnd").fill("#0000ff");
  await page.locator("#roomGradientBrightness").fill("56");
  await page.locator("#roomApplyGradient").click();
  await page.locator("#roomGradientStatus").filter({ hasText: "Gradient applied" }).waitFor();
  await page.locator("#roomAnimationName").fill("Strip gradient");
  await page.locator("#roomAnimationSave").click();
  await page.locator("#roomAnimationStatus").filter({ hasText: "Animation saved." }).waitFor();
  const gradient = (await json("/api/room-animations")).animations.find(
    ({ animation }) => animation.name === "Strip gradient",
  ).animation.steps[0].lights;
  assert.equal(gradient.length, 20);
  assert.deepEqual(gradient[0], {
    fixtureId: "strip",
    segment: 1,
    color: "#ff0000",
    brightness: 56,
  });
  assert.equal(gradient[9].color, "#860079");
  assert.deepEqual(gradient[19], {
    fixtureId: "strip",
    segment: 20,
    color: "#0000ff",
    brightness: 56,
  });
  await page.locator("#roomAnimationName").fill("Unsaved strip edits");
  await page.locator('[data-studio-tab="tutorial"]').click();
  const tutorial = page.locator('[data-studio-panel="tutorial"]');
  await tutorial.getByRole("heading", { name: "Make your first animation" }).waitFor();
  const pictures = tutorial.locator(".roomGuidePicture img");
  assert.equal(await pictures.count(), 7);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    assert.ok(await picture.evaluate((img) => img.decode().then(() => img.naturalWidth > 0)));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const firstPicture = tutorial.getByRole("button", { name: "Enlarge Start a new animation" });
  await firstPicture.click();
  const viewer = tutorial.getByRole("dialog");
  assert.equal(await viewer.isVisible(), true);
  assert.equal(
    await viewer.getByRole("img").getAttribute("src"),
    new URL("/animation-guide/01-start.png", url).href,
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  await page.keyboard.press("Escape");
  assert.equal(await viewer.isVisible(), false);
  await page.locator("#roomGuideBack").click();
  assert.equal(await page.locator("#roomAnimationName").inputValue(), "Unsaved strip edits");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator("#roomAnimationScrub").fill("0.5");
  await page.locator("#roomLayerPick").selectOption("fx-strip-rainbow");
  await page.getByRole("button", { name: "Add effect", exact: true }).click();
  assert.equal(await page.locator("#roomStepList button").count(), 1);
  assert.equal(await page.locator(".roomTimelineClip").count(), 1);
  await page.locator("#roomStepList button").click();
  assert.equal(await page.locator("#roomSequencePanel").isVisible(), true);
  assert.equal(await page.locator(".roomTimelineClip").isVisible(), true);
  await page.locator("#roomAnimationSave").click();
  await page.locator("#roomAnimationStatus").filter({ hasText: "Animation saved." }).waitFor();
  const mixed = (await json("/api/room-animations")).animations.find(
    ({ animation }) => animation.name === "Unsaved strip edits",
  ).animation;
  assert.equal(mixed.mode, "timeline");
  assert.equal(mixed.steps[0].lights.length, 20);
  assert.equal(mixed.layers[0].type, "fx-strip-rainbow");
  assert.equal(mixed.layers[0].start, 0.5);
  const stagePosition = await page.locator("#roomStudioStageMount").boundingBox();
  const timelinePosition = await page.locator(".roomEditorTimeline").boundingBox();
  assert.ok(timelinePosition.y > stagePosition.y, "timeline sits below the room preview");
  await page.locator("#roomFixtureClipAdd").click();
  const fixtureClip = page.locator(".roomFixtureClip .roomClipName");
  await fixtureClip.waitFor();
  await page.locator('[data-effect-clip="0"] .roomClipName').click({ modifiers: ["Shift"] });
  await page.locator("#roomClipLink").click();
  const fixtureBody = await page.locator(".roomFixtureClip").boundingBox();
  const trackWidth = await page
    .locator(".roomFixtureClip")
    .evaluate((clip) => clip.parentElement.offsetWidth);
  await page.mouse.move(
    fixtureBody.x + fixtureBody.width / 2,
    fixtureBody.y + fixtureBody.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    fixtureBody.x + fixtureBody.width / 2 + trackWidth / 8,
    fixtureBody.y + fixtureBody.height / 2,
    { steps: 6 },
  );
  await page.mouse.up();
  await page.locator("#roomAnimationSave").click();
  await page.locator("#roomAnimationStatus").filter({ hasText: "Animation saved." }).waitFor();
  const linked = (await json("/api/room-animations")).animations.find(
    ({ animation }) => animation.name === "Unsaved strip edits",
  ).animation;
  assert.ok(linked.fixtureClips[0].link);
  assert.equal(linked.fixtureClips[0].link, linked.layers[0].link);
  assert.ok(linked.fixtureClips[0].start >= 0.9);
  assert.ok(linked.layers[0].start >= 1.4);
  await page.locator("#roomClipCopy").click();
  await page.locator("#roomClipPaste").click();
  assert.equal(await page.locator(".roomFixtureClip").count(), 2);
  await page.locator("#roomAnimationUndo").click();
  assert.equal(await page.locator(".roomFixtureClip").count(), 1);
  // Undo restores the previous draft and clears the pasted selection.
  await page.locator(".roomFixtureClip .roomClipName").click();
  await page.locator("#roomClipUnlink").click();
  await page.locator("#roomAnimationUndo").click();
  await page.locator(".roomFixtureClip .roomClipName").click();
  await page.locator("#roomAnimationScrub").fill(String(linked.fixtureClips[0].start + 1));
  await page.locator("#roomClipSplit").click();
  assert.equal(await page.locator(".roomFixtureClip").count(), 2);
  await page.locator("#roomClipCut").click();
  assert.equal(await page.locator(".roomFixtureClip").count(), 1);
  await page.locator("#roomClipPaste").click();
  assert.equal(await page.locator(".roomFixtureClip").count(), 2);
  await page.locator("#roomAnimationUndo").click();
  assert.equal(await page.locator(".roomFixtureClip").count(), 1);
  await page.locator("#roomLayerPick").selectOption("formula");
  await page.locator("#roomLayerAdd").click();
  const motion = page.getByRole("region", { name: "Motion graph editor" });
  const inspector = page.getByRole("region", { name: "Selection controls" });
  const addNode = async (type) => {
    await page.getByLabel("Add node", { exact: true }).selectOption(type);
  };
  await addNode("input:phase");
  await addNode("crest");
  await motion
    .getByRole("button", { name: "Connect from Cycle phase" })
    .dragTo(motion.getByRole("button", { name: "Connect Wave (0–1): Cycles" }));
  await motion.getByRole("button", { name: "Connect from Wave (0–1)" }).click();
  await motion.getByRole("button", { name: "Connect Brightness: Value" }).click();
  assert.equal(await motion.locator(".roomGraphWires path").count(), 2);
  await addNode("curve");
  await inspector.getByRole("button", { name: "Edit curve", exact: true }).click();
  await page.getByRole("button", { name: /^Curve keyframe 1,/ }).click();
  await inspector.getByLabel("Value (%)", { exact: true }).fill("20");
  await inspector.getByLabel("Value (%)", { exact: true }).press("Tab");
  await page.locator("#roomAnimationUndo").click();
  await page.getByRole("button", { name: /^Curve keyframe 1,/ }).click();
  assert.equal(await inspector.getByLabel("Value (%)", { exact: true }).inputValue(), "0");
  await page.locator("#roomAnimationRedo").click();
  await page.getByRole("button", { name: /^Curve keyframe 1,/ }).click();
  assert.equal(await inspector.getByLabel("Value (%)", { exact: true }).inputValue(), "20");
  await page.locator("#roomViewMotion").click();
  await motion.getByRole("button", { name: "Connect from Keyframe curve" }).click();
  await motion.getByRole("button", { name: "Connect Wave (0–1): Cycles" }).click();
  assert.equal(await motion.locator("textarea").count(), 0);
  await page.locator("#roomAnimationSave").click();
  await page.locator("#roomAnimationStatus").filter({ hasText: "Animation saved." }).waitFor();
  const authored = (await json("/api/room-animations")).animations
    .find(({ animation }) => animation.name === "Unsaved strip edits")
    .animation.layers.at(-1);
  assert.equal(authored.type, "formula");
  assert.match(authored.formula, /crest\(node\d+\)/);
  assert.equal(authored.graph.find(({ op }) => op === "curve").frames[0].brightness, 20);
  assert.equal(
    authored.graph.filter(({ op, x, y }) => op && x >= 12 && y >= 12).length,
    authored.graph.length,
  );
  await page.locator("#roomStudioLibraryMenu summary").click();
  await page.getByLabel("Public effect", { exact: true }).selectOption({ label: "Shimmer" });
  await page.getByRole("button", { name: "Open public effect", exact: true }).click();
  await motion.locator('[data-tool="crest"]').first().waitFor();
  assert.ok((await motion.locator(".roomGraphWires path").count()) > 5);
  await page.getByLabel("Graph zoom", { exact: true }).selectOption("0");
  await motion.locator('[data-tool="input:t"] .roomGraphTitle').click();
  await page.locator("#roomAnimationPlay").click();
  await page
    .getByLabel("Graph monitor")
    .filter({ hasText: /Live ·/ })
    .waitFor();
  const monitor = inspector.getByLabel("Node value");
  const beginning = await monitor.textContent();
  await page.waitForFunction(
    (before) => document.querySelector(".roomGraphReadout").textContent !== before,
    beginning,
  );
  const frames = await motion.locator(".roomGraphViewport").evaluate(async (viewport) => {
    const sizes = new Set();
    for (let frame = 0; frame < 24; frame++) {
      await new Promise(requestAnimationFrame);
      sizes.add(
        `${viewport.clientWidth}:${viewport.scrollWidth}:${viewport.querySelector(".roomGraphCanvas").style.transform}`,
      );
    }
    return [...sizes];
  });
  assert.equal(frames.length, 1, "Fit remains stable while graph values update");
  assert.ok(await motion.locator(".roomGraphViewport.showSignals").isVisible());
  await page.locator("#roomAnimationStop").click();
  await page.locator("#roomAnimationScrub:enabled").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await motion.scrollIntoViewIfNeeded();
  const graphAtMobile = motion.locator(".roomGraphViewport");
  await graphAtMobile.locator(".roomGraphTitle").first().scrollIntoViewIfNeeded();
  assert.equal(
    await graphAtMobile
      .locator(".roomGraphTitle")
      .first()
      .evaluate((node) => {
        const graph = node.closest(".roomGraphViewport").getBoundingClientRect();
        const card = node.getBoundingClientRect();
        return (
          card.left >= graph.left &&
          card.left < graph.right &&
          card.top >= graph.top &&
          card.top < graph.bottom
        );
      }),
    true,
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("tab", { name: "LED CONTROL", exact: true }).click();
  await page.locator('[data-led-target="fixture:strip"]').click();
  await page.getByRole("button", { name: "Effects", exact: true }).first().click();
  await page.getByRole("searchbox", { name: "Find lights" }).fill("LED Strip");
  assert.equal(await page.locator("#ledFixtureCards button").count(), 1);
  await page.getByRole("searchbox", { name: "Find lights" }).press("ArrowDown");
  assert.equal(
    await page
      .locator('[data-led-target="fixture:strip"]')
      .evaluate((button) => document.activeElement === button),
    true,
  );
  await page.getByRole("button", { name: "Device effects", exact: true }).click();
  const ocean = page
    .locator('#ledEffectLibrary [data-led-look^="device:"]')
    .filter({ hasText: "Ocean" });
  await ocean.first().waitFor();
  await page.locator("#ledEffectSearch").fill("Ocean");
  assert.equal(await page.locator('#ledEffectLibrary [data-led-look^="device:"]').count(), 1);
  await ocean.click();
  await page.locator("#ledDeviceSpeed").fill("32");
  await page.getByRole("button", { name: "Start on light", exact: true }).click();
  await page.locator("#ledEffectNotice").filter({ hasText: "Started on the light." }).waitFor();
  await waitForWrite((write) => write?.sceneId === 1 && write.speed === 32);
  const nativeWrites = writes.length;
  await core.services.lifecycle.stopAll();
  assert.equal(writes.length, nativeWrites, "shutdown leaves the firmware effect running");
  assert.deepEqual(errors, []);
});
