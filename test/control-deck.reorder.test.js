const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const load = import(
  "data:text/javascript;base64," +
    Buffer.from(
      fs.readFileSync(path.join(__dirname, "../public/core/control-deck-reorder.js")),
    ).toString("base64")
);

test("rapid keyboard moves serialize against the latest committed button order", async () => {
  const { createButtonMover } = await load;
  let config = {
    pages: [
      {
        id: "main",
        buttons: ["a", "b", "c", "d"].map((id) => ({ id })),
      },
    ],
  };
  let revision = 0;
  const notes = [];
  const mover = createButtonMover({
    state: () => ({ pageId: "main", snapshot: { config, revision } }),
    profileView: (pages) => pages.find((page) => page.id === "main"),
    save: async (next) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      config = next;
      revision++;
    },
    note: (...message) => notes.push(message),
    host: { querySelectorAll: () => [] },
    explain: String,
  });

  const first = mover("a", 1);
  const second = mover("a", 1);
  await Promise.all([first, second]);

  assert.deepEqual(
    config.pages[0].buttons.map((button) => button.id),
    ["b", "c", "a", "d"],
  );
  assert.equal(revision, 2);
  assert.equal(
    notes.filter(([message]) => message === "Button moved. Undo is available.").length,
    2,
  );
});
