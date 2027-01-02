export const goals = [
  [
    "requests",
    "Take song requests",
    "Connect Twitch and a player, then accept chat or Channel Points requests",
  ],
  ["commands", "Run Twitch automations", "Try a command, reward, event or timer with sample data"],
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
    "Choose a service and follow its Setup prompts. For Combined, choose a main player and at least one other service. Return to Setup → Edit services to change them. On Playback, use Add song to check local audio before spending points. Normalize songs is optional. Moving the slider takes over for this play.",
  ],
  method: [
    "Choose a request method",
    "requests",
    "Enable Song Request. Choose Chat for !sr, Channel Points to create or reuse a managed reward, or Existing reward to link one that requires viewer text. Review linked redemptions and issue refunds on Twitch.",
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
    "Choose Create automation → Chat command. Try !rules and Reply in chat. Write a reply, check Access, then choose Test flow → Run simulation. Nothing is posted. Save paused to review it later. Enable it only when ready for live chat.",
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
    "Select Add button. Pick a task or preset and name the button. For a toggle, add actions to both presses. Open Test → Run simulation to check each gesture. Save when ready. Saving never runs the button.",
  ],
  overlays: [
    "Overlays",
    "overlays",
    "Start with a layout or choose Add widget. Position it, try Test widgets and finish testing before saving. Open OBS setup and copy the browser source URL into OBS.",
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
          ? "Review the highlighted permissions for requests. Include Channel Points if you plan to use rewards."
          : "Choose only the permissions you need. For bot replies, allow reading commands and sending chat messages.",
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
    info.help = step.help;
    if (state.intakePaused)
      info.help += " Requests are paused. Resume them in Dashboard reward controls before testing.";
    if (state.requestMode === "points" && !state.points)
      info.help += " Go back to Twitch to grant Channel Points access.";
    if (state.requestMode === "chat" && !state.chat)
      info.help += " Chat needs Read chat commands in Twitch.";
  }
  if (step.id === "playback")
    info.help =
      "Open the queue and start playback if prompted. " +
      (state.requestMode === "points"
        ? "Redeem your Song Request reward with an artist and title. This uses real points."
        : "Send !sr followed by an artist and title in your Twitch chat.") +
      " Check that it appears in the queue and plays. Only confirm after you hear it. If Combined or Spotify gets stuck, check the desktop queue before using Force clear.";
  return info;
}
