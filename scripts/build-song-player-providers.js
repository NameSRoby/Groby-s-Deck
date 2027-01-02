/**
 * Build the self-contained provider workspace. Script order is intentional:
 * provider marks/helpers load before installers, then player-providers wires
 * them into the page. Keep the cascade in player-providers.css in source order.
 */
const path = require("node:path");
const { read, replaceBlock, syncFile } = require("./lib/embedded-assets");
const root = path.resolve(__dirname, "../features/song-request/ui");
const browserId = read(path.resolve(__dirname, "../public/core/browser-random-id.js"));
const liveInput = read(path.resolve(__dirname, "../public/core/live-input.js"));
const scripts = [
  "player-youtube.js",
  "player-youtube-watch.js",
  "provider-marks.js",
  "player-branding.js",
  "player-provider-errors.js",
  "player-provider-notices.js",
  "player-queue-order.js",
  "player-tidal-queue.js",
  "player-moderation.js",
  "player-chat-commands.js",
  "player-soundcloud.js",
  "player-now-playing.js",
  "player-volume.js",
  "player-meter.js",
  "player-spotify-account.js",
  "player-spotify.js",
  "player-favorites.js",
  "player-navigation.js",
  "player-combined.js",
  "player-combined-live.js",
  "queue-reset.js",
  "player-providers.js",
];
syncFile(
  path.join(root, "request-queue.html"),
  (content) =>
    replaceBlock(
      content,
      "<!-- QUEUE RESET START -->",
      "<!-- QUEUE RESET END -->",
      "\n<script>\n" + read(path.join(root, "queue-reset.js")) + "\n</script>\n",
    ),
  { check: process.argv.includes("--check") },
);
const styles = ["player-branding.css", "player-providers.css", "player-now-playing.css"];
const css = styles.map((file) => read(path.join(root, file))).join("\n");
const script = [liveInput, ...scripts.map((file) => read(path.join(root, file)))].join("\n");
syncFile(
  path.join(root, "player.html"),
  (content) =>
    replaceBlock(
      replaceBlock(
        content,
        "<!-- PLAYER RANDOM ID START -->",
        "<!-- PLAYER RANDOM ID END -->",
        `\n<script>\n${browserId}\n</script>\n`,
      ),
      "<!-- PLAYER PROVIDERS START -->",
      "<!-- PLAYER PROVIDERS END -->",
      `\n<style>\n${css}\n</style>\n<script>\n${script}\n</script>\n`,
    ),
  { check: process.argv.includes("--check") },
);
