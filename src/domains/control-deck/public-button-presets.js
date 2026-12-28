/** Editable button drafts. Selecting a preset never executes its actions. */
const action = (actionId, params = {}) => ({ actionId, params, delayMs: 0 });
const single = (id, name, group, actionId, symbol, params = {}) => ({
  id,
  name,
  group,
  symbol,
  steps: [action(actionId, params)],
});
const presets = [
  single("playback", "Pause / resume playback", "Music", "song.playback-toggle", "\u23ef"),
  single("previous", "Previous song", "Music", "native.player.previous", "\u23ee"),
  single("next", "Next song", "Music", "native.player.next", "\u23ed"),
  single("skip", "Skip current request", "Requests", "song.skip", "\u23ed"),
  single(
    "request-intake",
    "Pause / resume song requests",
    "Requests",
    "song.intake-toggle",
    "\u23ef",
  ),
  single(
    "request-mode",
    "Switch Channel Points / chat requests",
    "Requests",
    "song.request-mode-toggle",
    "\u21c4",
  ),
  single(
    "viewer-intake",
    "Pause / resume built-in requests",
    "Requests",
    "rewards.toggle",
    "\u23ef",
  ),
  single("ban-song", "Ban current song", "Moderation", "song.ban-current", "\u2298"),
  single("ban-requester", "Ban current requester", "Moderation", "song.ban-requester", "\u2297"),
  single("dislike", "Hide or block current track", "Music", "song.dislike", "\u2298"),
  single("save-volume", "Save song volume", "Music", "song.save-volume", "\u266b"),
  single("favorite", "Favorite current song", "Music", "song.favorite", "\u2665"),
  single("unfavorite", "Remove current favorite", "Music", "song.unfavorite", "\u2661"),
  single("music-lights", "Toggle music-reactive lights", "Lights", "music.toggle", "\u266b"),
  single("auto-rave", "Toggle Auto-Rave", "Lights", "music.auto-toggle", "\u21bb"),
  single("rave", "Start / restore Rave", "Lights", "music.rave-toggle", "\u03df"),
  single("clip", "Clip the broadcast", "Stream", "twitch.action.clip", "\u2702", {
    duration: 30,
  }),
  single("timestamp", "Save a stream timestamp", "Stream", "stream.timestamp", "\u25f7"),
  single("windows", "Open Windows controls", "Setup", "view.windows", "\u229e"),
  ...require("../fixtures/public-lighting-profiles").map((profile) =>
    single(
      profile.id,
      profile.name + " lights",
      "Light profiles",
      "lighting.profile:" + profile.id,
      "\u2600",
    ),
  ),
  ...[
    ["hydrate", "Hydration reminder", "Take a moment to hydrate and rest your eyes."],
    [
      "rules",
      "Community rules reminder",
      "Be kind, respect other viewers, and ask before sharing links.",
    ],
    [
      "thanks",
      "Thank viewers",
      "Thanks for spending time with the stream. Your support means a lot!",
    ],
    ["brb-message", "Announce a break", "Taking a short break. Back soon!"],
    ["back-message", "Announce return", "We are back! Thanks for waiting."],
  ].map(([id, name, message]) =>
    single(id, name, "Chat announcements", "twitch.action.chat", "\u25c6", { message }),
  ),
  {
    id: "break",
    name: "Break: pause requests and playback",
    group: "Stream routines",
    symbol: "\u23f8",
    steps: [action("song.pause"), action("song.playback-pause")],
  },
  {
    id: "return",
    name: "Return: resume requests and playback",
    group: "Stream routines",
    symbol: "\u25b6",
    steps: [action("song.resume"), action("song.playback-resume")],
  },
];
module.exports = (actions) => {
  const available = new Map(actions.map((action) => [action.id, action]));
  const led = actions
    .filter(({ group }) => group === "LED effects")
    .map(({ id, label, symbol }) => single(id, label, "LED effects", id, symbol));
  const musicLooks = actions
    .filter(({ id }) => id.startsWith("music.effect:") || id.startsWith("music.strip:"))
    .map(({ id, label, symbol }) => single(id, label, "Music-to-Light effects", id, symbol));
  const counterAction = available.get("twitch.action.adjust-counter");
  const counters = (counterAction?.counterPresets || []).flatMap(({ key, label }) =>
    [
      ["add", "+1", "+"],
      ["subtract", "−1", "−"],
      ["reset", "Reset", "↺"],
    ].map(([operation, title, symbol]) =>
      single(
        "counter:" + operation + ":" + key,
        title + " " + label,
        "Saved counters",
        counterAction.id,
        symbol,
        { counter: key, operation },
      ),
    ),
  );
  const speedrun = actions
    .filter(({ group, kind }) => group === "LiveSplit" && kind !== "condition")
    .map(({ id, label, symbol }) => single(id, label, "LiveSplit", id, symbol));
  const timers = actions
    .filter(({ timerPreset }) => timerPreset)
    .map(({ id, label, symbol }) => single(id, label, "Automation timers", id, symbol));
  const quietWorkflows = actions
    .filter(({ id }) => id.startsWith("twitch.automation.run-quietly:"))
    .map(({ id, label, symbol }) => single(id, label, "Saved Twitch workflows", id, symbol));
  const obs = actions
    .filter((a) => a.obsKind === "collection" || (a.obsKind === "scene" && a.available))
    .map((a) =>
      single(
        a.id,
        a.label,
        a.obsKind === "collection" ? "OBS scene collections" : "OBS scenes",
        a.id,
        a.symbol,
      ),
    );
  const replay = actions.find(({ group, label }) => group === "OBS" && label === "Save replay");
  const highlights = replay
    ? [
        {
          id: "save-and-bookmark-replay",
          name: "Save replay and mark stream moment",
          group: "Stream moments",
          symbol: "⚑",
          steps: [
            action(replay.id),
            action("stream.timestamp", { description: "Replay highlight" }),
          ],
        },
      ]
    : [];
  return [
    ...presets,
    ...obs,
    ...led,
    ...musicLooks,
    ...counters,
    ...speedrun,
    ...timers,
    ...quietWorkflows,
    ...highlights,
  ].map((preset) => ({
    ...structuredClone(preset),
    public: true,
    configurable: preset.steps.every((step) => available.has(step.actionId)),
    available: preset.steps.every(
      (step) => available.has(step.actionId) && available.get(step.actionId).available !== false,
    ),
  }));
};
