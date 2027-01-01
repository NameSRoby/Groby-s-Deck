/** Optional walkthroughs use the current workspace and never replace saved goals. */
const tours = {
  transfers: [
    "Transfer playlists",
    "Move playlists or favorites between services.",
    [
      [
        "transfers",
        "transfers",
        "Follow the highlighted controls. Keep playlists separate, merge them, or send tracks to favorites where available. Review matches before saving.",
      ],
    ],
  ],
  songOverlay: [
    "Song Request Overlay Designer",
    "Preview your layout or try Compact countdown, then connect OBS.",
    [
      [
        "overlay-style",
        "songOverlay",
        "Already have a layout? Choose Next to keep it. For a new track card, save your work first, then choose Browse presets → With time → Compact countdown.",
      ],
      [
        "overlay-preview",
        "songOverlay",
        "Use Test track to try a long title and check progress. Preview the design, exit Preview and save when ready.",
      ],
      [
        "overlay-obs",
        "songOverlay",
        "Open OBS setup and copy the URL. In OBS, add a Browser source, paste the URL and match the dimensions shown.",
      ],
    ],
  ],
  commands: [
    "Create a chat command",
    "Try a starter response for your channel.",
    [
      [
        "command",
        "presets",
        "Choose Create automation → Chat command. Try !rules and Reply in chat. Check Access, then use Test flow → Run simulation before enabling it.",
      ],
    ],
  ],
  deck: [
    "Add a deck button",
    "Put a favorite action within reach.",
    [
      [
        "deck",
        "deck",
        "Choose Add button and a starting point. Choose actions for each gesture. Open Test → Run simulation before saving. Recipes lets you import a shared button as a draft.",
      ],
    ],
  ],
  overlay: [
    "Add a stream widget",
    "Show a clock, text or stream information.",
    [
      [
        "overlays",
        "overlays",
        "On an empty canvas, try Break screen or choose Browse widgets. Use + Add widget to extend an existing layout. Preview, return to editing and save. Open OBS setup to copy the source URL.",
      ],
    ],
  ],
  lights: [
    "Pair a light",
    "Choose your brand and connect a fixture.",
    [["lights", "fixtures", "Choose a brand, discover or enter the device, then save."]],
  ],
};
export function suggestions(state) {
  const used = new Set(
    state.features.filter((f) => !f.skipped && (f.ready || f.done)).map((f) => f.id),
  );
  const options = [];
  if (!used.size) return [];
  if (used.has("music") && state.musicActive) options.push("transfers", "songOverlay");
  if (used.has("twitch") && state.twitchActive && !used.has("command")) options.push("commands");
  if (!used.has("deck")) options.push("deck");
  if (!used.has("overlays")) options.push("overlay");
  if (used.has("deck") && !used.has("lights")) options.push("lights");
  return options.slice(0, 3).map((key) => {
    const [title, detail, steps] = tours[key];
    return {
      title,
      detail,
      steps: steps.map(([id, destination, help], i) => ({
        id,
        destination,
        help,
        title:
          steps.length === 1 ? title : ["Choose your layout", "Preview and save", "Connect OBS"][i],
        tour: true,
      })),
    };
  });
}
