export const goals = [
  [
    "requests",
    "Take song requests",
    "Connect Twitch and a player, then accept chat or Channel Points requests",
  ],
  ["commands", "Run Twitch automations", "Set up chat commands or Channel Points rewards"],
  ["twitch", "Connect Twitch", "Link your channel without setting up music"],
  ["music", "Play music", "Choose a player without connecting Twitch"],
  ["lights", "Control lights", "Add a fixture and check its connection"],
  ["deck", "Build a button deck", "Choose a starter button or create your own"],
  ["overlays", "Show an overlay", "Build a layout and add it to OBS"],
];
const steps = {
  twitch: [
    "Connect Twitch",
    "twitch",
    "Sign in with the broadcaster account. Select the permissions you need, approve the code on Twitch, then return here and check for Connected.",
  ],
  music: [
    "Choose a player",
    "songs",
    "In Player setup, select your music service and save it. Connect the companion if prompted. Play a track locally to check the audio output.",
  ],
  method: [
    "Choose a request method",
    "requests",
    "In Built-in features, enable Song Request. Choose Chat for !sr, or Channel Points to create or reuse a reward. Save any new reward. Viewer text is required.",
    "Method set",
  ],
  moderation: [
    "Set song permissions",
    "moderation",
    "Choose who can skip, remove or ban requests. Keep Own songs for limited access. Save command permissions if you make changes, then confirm.",
    "Reviewed",
  ],
  playback: [
    "Test a song request",
    "playback",
    "Check that the queue is open. Send !sr followed by the artist and title in Twitch chat, or redeem your reward with that text. Check the queue and listen for playback. If nothing arrives, check Dashboard reward controls and Twitch permissions.",
    "Song played",
  ],
  command: [
    "Try an automation",
    "presets",
    "Choose a starter recipe or open Channel Points. Review access, costs and actions, save, then enable it. Test with a safe message or reward on your channel.",
    "Test passed",
  ],
  lights: [
    "Lights",
    "fixtures",
    "Power on a light and connect it to your network. Discover or add it in Fixtures, finish pairing, then save. Use a colour change to check the fixture responds.",
  ],
  deck: [
    "Button deck",
    "deck",
    "Select Add button and choose a preset or action. Name it and save. Check the action before pressing your new button.",
  ],
  overlays: [
    "Overlays",
    "overlays",
    "Choose Add widget, place it on the canvas and save the overlay. Open OBS setup to copy its browser source URL into OBS.",
  ],
};

const packages = {
  twitch: ["twitch-integration", "Twitch Integration"],
  music: ["song-request", "Song Request"],
};
export function planSteps(state) {
  const plan = [];
  for (const feature of state.features) {
    const { id } = feature;
    const [title, destination, help, confirm] = steps[id];
    if (packages[id] && !state[id + "Active"]) {
      const [packageId, name] = packages[id];
      plan.push({
        id: "install-" + id,
        title: "Set up " + name,
        destination: "packages",
        packageId,
        help:
          (id === "twitch" && state.goals.includes("requests")
            ? "Twitch Integration receives viewer requests. "
            : "") +
          "Find " +
          name +
          " in Packages. Choose Install or Download & install. If installed, choose Enable or Restart. Your progress stays here.",
      });
    }
    const focusKey =
      id === "twitch" &&
      state.goals.includes("requests") &&
      !state.goals.includes("twitch") &&
      !state.goals.includes("commands")
        ? "request-access"
        : id;
    if (id === "twitch") {
      plan.push({
        id: "permissions",
        done:
          feature.ready &&
          (!state.goals.includes("requests") || (state.roles && state.chat && state.replies)),
        ready:
          feature.ready &&
          (!state.goals.includes("requests") || (state.roles && state.chat && state.replies)),
        destination,
        focusKey,
        title: "Review Twitch access",
        help: state.goals.includes("requests")
          ? "Select all for full Twitch support, including ads and channel controls. For requests only, review the highlighted permissions."
          : "Select all for full Twitch support, including ads and channel controls. You can also choose individual permissions.",
      });
    }
    plan.push({
      ...feature,
      title,
      destination,
      help,
      confirm,
      focusKey: id === "twitch" ? "login" : focusKey,
    });
  }
  return plan;
}
export function describeStep(step, state) {
  const requests = state.goals.includes("requests");
  if (step.tour) return step;
  if (step.packageId) {
    const ready = state[step.id.slice(8) + "Active"];
    return {
      ...step,
      ready,
      help: ready ? "Already enabled. Choose Next to continue." : step.help,
    };
  }
  if (step.id === "permissions")
    return {
      ...step,
      done: step.reviewed || step.ready,
      confirm: null,
    };
  const live = state.features.find((f) => f.id === step.id);
  const info = { ...step, ...live };
  if (step.id === "twitch" && requests) {
    info.ready = live.ready && (state.chat || state.points);
    info.help =
      "Start device login or update Twitch access. Approve with the broadcaster account, then return and check the connection. Use Back to change permissions.";
    if (live.ready && !info.ready)
      info.help = "Connected, but request permissions are missing. " + info.help;
  }
  if (step.id === "moderation") {
    const missing = [
      !state.chat && "Read chat commands",
      !state.roles && "Moderator and VIP roles",
      !state.replies && "Send chat replies (for responses)",
    ].filter(Boolean);
    if (missing.length)
      info.help =
        "For chat moderation, use Steps to return to Review Twitch access and approve " +
        missing.join(", ") +
        ". " +
        info.help;
  }
  if (step.id === "method") {
    info.confirm = null;
    info.help =
      "Under Built-in features, enable Song Request. Choose Chat for free requests or Channel Points for a reward. Follow the instructions on the Song Request row. Only one method can be active.";
    if (state.intakePaused)
      info.help += " Requests are paused. Resume them in Dashboard reward controls before testing.";
    if (state.requestMode === "points" && !state.points)
      info.help += " Go back to Twitch to grant Channel Points access.";
    if (state.requestMode === "chat" && !state.chat)
      info.help += " Chat needs Read chat commands in Twitch.";
  }
  if (step.id === "music")
    info.help =
      "Select your service above. In Setup, follow its connection prompts. For Combined, choose one main player and enable another, then start Combined. Check your volume before testing.";
  if (step.id === "playback")
    info.help =
      "Open the queue and start playback if prompted. " +
      (state.requestMode === "points"
        ? "Redeem your Song Request reward with an artist and title. This uses real points."
        : "Send !sr followed by an artist and title in your Twitch chat.") +
      " Check that it appears in the queue and plays. Only confirm after you hear it.";
  if (step.id === "command")
    info.help =
      "Choose Chat commands or Channel Points. Choose a starter or New automation, set the trigger and response, then save and enable it. Confirm after a test on your channel.";
  return info;
}
