const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const fs = require("node:fs");
test("Request Queue offers recovery with an empty list and confirms only once", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const source = fs.readFileSync(
    require.resolve("../features/song-request/ui/request-queue.html"),
    "utf8",
  );
  await page.evaluate((html) => {
    const panel = document.createElement("iframe");
    window.calls = [];
    window.addEventListener("message", (e) => {
      const { id, channel, type, method, payload } = e.data;
      if (type !== "call") return;
      if (method === "moderate") window.calls.push(payload);
      panel.contentWindow.postMessage(
        {
          id,
          channel,
          ok: true,
          value: { ok: true, activePlayer: "combined", queue: [], counts: { queued: 0 } },
        },
        "*",
      );
    });
    panel.srcdoc = html;
    document.body.append(panel);
  }, source);
  const panel = page.frameLocator("iframe");
  await panel.locator("#forceClear").click({ timeout: 4000 });
  assert.equal(await panel.locator("#clear").isDisabled(), true);
  await panel.getByRole("button", { name: "Cancel" }).click();
  assert.deepEqual(await page.evaluate(() => window.calls), []);
  await panel.locator("#forceClear").click();
  await panel.locator("dialog").getByRole("button", { name: "Force clear" }).click();
  await panel.getByText(/App queue cleared/).waitFor({ timeout: 4000 });
  assert.deepEqual(await page.evaluate(() => window.calls), [{ action: "clear", force: true }]);
});
