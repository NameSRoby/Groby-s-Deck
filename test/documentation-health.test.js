const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.resolve(root, file), "utf8").replaceAll("\r\n", "\n");

test("documentation links, headings and illustrations resolve in this source tree", () => {
  const files = ["README.md", "CONTRIBUTING.md", "THIRD_PARTY_NOTICES.md", "mods/README.md"];
  for (const dir of [
    "docs",
    "packages/mod-sdk",
    "integrations",
    "features/song-request",
    "features/twitch-integration",
    "src/capabilities/mod-platform",
    "examples/mod-template",
    "public/core/button-images",
  ]) {
    if (!fs.existsSync(path.join(root, dir))) continue;
    for (const entry of fs.readdirSync(path.join(root, dir), { recursive: true })) {
      if (entry.endsWith(".md")) files.push(path.join(dir, entry));
    }
  }
  for (const file of files) {
    const body = read(file).replace(/^```[^\n]*\n[\s\S]*?^```.*$/gm, "");
    for (const match of body.matchAll(/\]\(([^\n)]+)\)|<img [^>]*src="([^"]+)"/g)) {
      const link = match[1] || match[2];
      if (/^(https?:|mailto:|data:)/i.test(link)) continue;
      const [name, anchor] = decodeURIComponent(link).split("#");
      const dest = path.resolve(root, name ? path.join(path.dirname(file), name) : file);
      const message = file + " → " + link;
      assert.ok(dest.startsWith(root + path.sep) && fs.existsSync(dest), message);
      if (!anchor || !dest.endsWith(".md") || /^L\d+(-L\d+)?$/.test(anchor)) continue;
      const headings = read(dest)
        .split("\n")
        .filter((line) => /^#+ /.test(line))
        .map((line) =>
          line
            .replace(/^#+ /, "")
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s_-]/gu, "")
            .trim()
            .replaceAll(" ", "-"),
        );
      assert.ok(headings.includes(anchor), message);
    }
  }
});
test("guided setup, built-in rewards and deck tutorials match the available controls", () => {
  for (const [doc, ui, labels] of [
    ["docs/SETUP_AND_PRESETS.md", "public/core/dashboard.js", ["Pause built-in requests"]],
    ["assets/First-run.txt", "public/core/setup-progress.js", ["Start setup", "Review setup"]],
    [
      "docs/SETUP_AND_PRESETS.md",
      "public/core/setup-progress.js",
      ["Skip step", "Restore step", "Reopen step"],
    ],
    ["docs/SETUP_AND_PRESETS.md", "public/core/setup-plan.js", ["Reviewed", "Song played"]],
    [
      "docs/TWITCH_AUTOMATIONS.md",
      "features/twitch-integration/ui/automations-list.js",
      ["Existing reward", "Built-in features"],
    ],
    [
      "docs/TWITCH-AUTOMATION-PRESETS.md",
      "features/twitch-integration/ui/automations.html",
      ["Public presets & starter recipes", "Use preset as a draft"],
    ],
    [
      "docs/CONTROL_DECK.md",
      "public/core/control-deck-guide.js",
      [
        "Run an action",
        "Create a toggle",
        "Build a sequence",
        "If / otherwise",
        "Press and hold",
        "Pick one",
        "Wait for a state",
      ],
    ],
    [
      "docs/COMMAND-LIST-HOSTING.md",
      "features/twitch-integration/ui/command-list.html",
      ["Select shown", "Update output", "Twitch About panel"],
    ],
    [
      "docs/CONTROL_DECK.md",
      "public/core/control-deck-lab.js",
      ["Run simulation", "First press", "Second press"],
    ],
    [
      "docs/CONTROL_DECK.md",
      "public/core/control-deck-recipe.js",
      ["Export current draft", "Open as new draft", "Back to previous draft"],
    ],
    [
      "docs/TWITCH_AUTOMATIONS.md",
      "features/twitch-integration/ui/automation-lab.js",
      ["Test flow", "Run simulation"],
    ],
    [
      "docs/USER_GUIDE.md",
      "features/song-request/ui/overlay-editor.html",
      ["Test track", "Reset test track"],
    ],
    ["README.md", "public/core/index.html", ["Save network access", "Show link & QR code"]],
    [
      "docs/USER_GUIDE.md",
      "public/core/index.html",
      ["Add color clip", "New animation", "Play preview"],
    ],
  ])
    for (const file of [doc, ui])
      for (const label of labels)
        assert.ok(read(file).replaceAll("&amp;", "&").includes(label), file + " missing " + label);
  const html = read("public/core/index.html");
  const addClip = html.match(/id="roomStepAdd"[^>]*>([^<]+)</)[1];
  assert.ok(html.includes("<strong>" + addClip + "</strong>"));
  const pictures = [
    ...read("public/core/index.html").matchAll(/src="(\/animation-guide\/[^"]+)"/g),
  ];
  assert.ok(pictures.length > 0);
  for (const [, file] of pictures)
    assert.ok(fs.statSync(path.join(root, "public/core", file)).size > 0, file);
});
