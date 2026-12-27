/** Local presentation preferences only. Navigation never runs a deck or viewer action. */
import { openSetupDestination } from "./feature-navigation.js";
const goals = [
  ["requests", "Take song requests", "Twitch, player, request method and playback test"],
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
  playback: [
    "Test a song request",
    "songs",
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
    "Open Edit, select Add button and choose a preset or action. Name it, save and exit Edit. Check the action before pressing your new button.",
  ],
  overlays: [
    "Overlays",
    "overlays",
    "Create a layout, add a widget and save. Copy its browser source URL into OBS, match the size and check the preview.",
  ],
};
export function createSetupGuide() {
  const guide = document.createElement("section");
  guide.id = "setupGuide";
  guide.className = "setupGuide";
  guide.hidden = true;
  guide.setAttribute("aria-label", "Setup guide");
  guide.innerHTML = `
<div class="setupGuideHead">
<strong>Setup guide</strong><span class="setupProgress" role="status"></span>
<button class="setupNext" type="button"></button>
<button class="setupGoalsToggle" aria-expanded="false" aria-controls="setupGoals">Choose goals</button>
<button class="setupStepsToggle" aria-expanded="false" aria-controls="setupFeatureList">Steps</button>
<button class="setupDismiss" aria-label="Dismiss setup guidance">Close</button></div>
<form id="setupGoals" hidden>
<fieldset><legend>What would you like to do?</legend>
<p>Choose one or more goals. You can change them later. This only changes your guide.</p>
<div class="setupChoices"></div></fieldset>
<button class="setupStart" type="submit" disabled>Show my steps</button> <button type="button" class="setupCancel">Cancel</button>
</form>
<ol id="setupFeatureList" class="setupFeatureList" hidden></ol>
<p class="setupGuideNotice" role="status" hidden></p>
<dialog aria-labelledby="setupCloseTitle"><h2 id="setupCloseTitle">Close the setup guide?</h2>
<p>Your progress will be saved. Reopen it from Theme settings → Review setup. Your features will keep working.</p>
<form method="dialog"><button autofocus value="cancel">Keep guide open</button> <button class="setupConfirm" value="dismiss">Close guide</button></form></dialog>`;
  document.getElementById("tabs").after(guide);
  const find = (selector) => guide.querySelector(selector);
  const list = find("ol"),
    form = find("#setupGoals"),
    notice = find(".setupGuideNotice"),
    next = find(".setupNext"),
    progress = find(".setupProgress"),
    chooser = find(".setupGoalsToggle"),
    toggle = find(".setupStepsToggle"),
    dialog = find("dialog");
  let state,
    busy = false,
    closed = false,
    timer,
    reviewing = false,
    reading = null,
    signature = "";
  for (const [id, title, help] of goals) {
    const label = document.createElement("label");
    label.innerHTML = `<input type="checkbox" name="goal" value="${id}"><span><strong>${title}</strong><small>${help}</small></span>`;
    find(".setupChoices").append(label);
  }
  const chosen = () => new FormData(form).getAll("goal");
  form.onchange = () => (find(".setupStart").disabled = busy || !chosen().length);
  function expand(view) {
    notice.hidden = true;
    list.hidden = view !== "steps";
    form.hidden = view !== "goals";
    toggle.setAttribute("aria-expanded", String(!list.hidden));
    chooser.setAttribute("aria-expanded", String(!form.hidden));
    if (!state.goals) next.setAttribute("aria-expanded", String(!form.hidden));
    if (!form.hidden) {
      for (const input of form.querySelectorAll("input"))
        input.checked = state.goals?.includes(input.value) || false;
      form.onchange();
    }
  }
  chooser.onclick = () => expand(form.hidden ? "goals" : "");
  toggle.onclick = () => expand(list.hidden ? "steps" : "");
  find(".setupCancel").onclick = () => expand("");
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (await change("plan", { goals: chosen() })) {
      expand("steps");
      toggle.focus();
    }
  };
  function describe(feature) {
    const [title, destination, help, confirm] = steps[feature.id];
    const missing =
      destination === "songs" && !state.musicActive
        ? "Song Request"
        : ["twitch", "requests", "presets"].includes(destination) && !state.twitchActive
          ? "Twitch Integration"
          : "";
    if (missing)
      return {
        title: "Enable " + missing,
        destination: "packages",
        help:
          "Open Packages, install " +
          missing +
          " if needed and enable it. Return to this step when it is active.",
      };
    const extra =
      feature.id === "twitch" && state.goals?.includes("requests")
        ? " Enable chat access for !sr or reward management for Channel Points. Use native Twitch intake."
        : "";
    return { title, destination, help: help + extra, confirm };
  }
  window.addEventListener("ravelink:main-tab", () => {
    notice.hidden = true;
  });
  async function open(feature) {
    const { destination, help } = describe(feature);
    expand("");
    if ((await openSetupDestination(destination)) === false) return;
    notice.hidden = false;
    notice.textContent =
      help + (describe(feature).confirm ? " Return to Steps to confirm the result." : "");
  }
  function render() {
    if (!state) return;
    guide.hidden = !reviewing && (state.dismissed || state.completed);
    const included = state.features.filter((f) => !f.skipped);
    const pending = included.find((f) => !f.done);
    const planned = Boolean(state.goals);
    chooser.textContent = planned ? "Change goals" : "Choose goals";
    chooser.hidden = !planned;
    progress.textContent = !planned
      ? "What would you like to do?"
      : !included.length
        ? "All steps skipped"
        : !pending
          ? "Setup complete"
          : `${included.filter((f) => f.done).length} of ${included.length} complete`;
    next.textContent = !planned
      ? "Choose goals"
      : pending
        ? describe(pending).title + " ›"
        : "Review steps";
    next.onclick = () =>
      !planned ? expand(form.hidden ? "goals" : "") : pending ? open(pending) : expand("steps");
    if (!planned) {
      next.setAttribute("aria-expanded", String(!form.hidden));
      next.setAttribute("aria-controls", "setupGoals");
    } else {
      next.removeAttribute("aria-expanded");
      next.removeAttribute("aria-controls");
    }
    const key = JSON.stringify([
      state.features,
      state.musicActive,
      state.twitchActive,
      state.goals,
    ]);
    if (signature === key) return;
    signature = key;
    list.replaceChildren();
    for (const f of state.features) {
      const { title, help, confirm, destination } = describe(f);
      const row = document.createElement("li");
      row.dataset.setupFeature = f.id;
      row.dataset.state = f.skipped ? "skipped" : f.done ? "done" : "pending";
      const status = f.skipped
        ? "Skipped"
        : f.verified
          ? "Verified"
          : f.ready
            ? "Ready"
            : f.done
              ? confirm
                ? "Confirmed"
                : "Done earlier"
              : pending === f
                ? "Next"
                : "To do";
      row.innerHTML = `<span class="setupFeatureState">${status}</span><span class="setupFeatureLabel"><strong>${title}</strong><small>${help}</small></span><div class="setupActions"><button class="setupGo">${destination === "packages" ? "Packages" : f.done ? "Open" : "Set up"}</button><button class="setupSkip">${f.skipped ? "Restore" : "Skip"}</button></div>`;
      const skip = row.querySelector(".setupSkip");
      skip.setAttribute("aria-label", skip.textContent + " " + steps[f.id][0] + " setup");
      skip.onclick = () => change(f.skipped ? "restore" : "skip", { feature: f.id });
      row.querySelector(".setupGo").onclick = () => open(f);
      if (confirm && !f.skipped && !f.done) {
        const done = document.createElement("button");
        done.textContent = confirm;
        done.className = "setupDone";
        done.onclick = () => change("confirm", { feature: f.id });
        skip.before(done);
      }
      list.append(row);
    }
  }
  async function request(method = "GET", body) {
    const response = await fetch("/api/presentation/setup", {
      method,
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw Error(result.error);
    return result;
  }

  function schedule() {
    clearTimeout(timer);
    if (!closed && !guide.hidden && !document.hidden) timer = setTimeout(refresh, 10000);
  }
  async function refresh() {
    if (closed || busy || document.hidden) return;
    if (reading) return reading;
    reading = request()
      .then((result) => {
        if (state && result.revision !== state.revision) notice.hidden = true;
        state = result;
        render();
      })
      .catch(() => {})
      .finally(() => {
        reading = null;
        schedule();
      });
    return reading;
  }
  async function change(action, data = {}) {
    if (busy || !state) return false;
    busy = true;
    guide.querySelectorAll("button,input").forEach((b) => (b.disabled = true));
    try {
      await reading;
      state = await request("PUT", { action, revision: state.revision, ...data });
      reviewing = action !== "dismiss";
      notice.hidden = true;
      render();
      return true;
    } catch {
      notice.textContent = "Could not save your guide. Refresh and try again.";
      notice.hidden = false;
      return false;
    } finally {
      busy = false;
      guide.querySelectorAll("button,input").forEach((b) => (b.disabled = false));
      form.onchange();
      schedule();
    }
  }
  find(".setupDismiss").onclick = () => {
    dialog.returnValue = "";
    dialog.showModal();
  };
  dialog.onclose = () => {
    if (dialog.returnValue === "dismiss") void change("dismiss");
  };
  const show = document.createElement("button");
  show.type = "button";
  show.id = "showSetupGuide";
  show.textContent = "Review setup";
  show.onclick = async () => {
    await refresh();
    if (!state) return;
    reviewing = true;
    render();
    if (state.dismissed) await change("review");
    expand(state.goals ? "steps" : "goals");
    document.getElementById("themePanel").hidden = true;
    guide.scrollIntoView({ block: "nearest" });
    next.focus({ preventScroll: true });
  };
  document.getElementById("themePanelActions").append(show);
  window.addEventListener("ravelink:feature-call-complete", () => {
    if (!guide.hidden) void refresh();
  });
  window.addEventListener("ravelink:setup-changed", () => {
    if (!guide.hidden) void refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void refresh();
  });
  addEventListener("pagehide", () => {
    closed = true;
    clearTimeout(timer);
  });
  addEventListener("pageshow", () => {
    closed = false;
    void refresh();
  });
  void refresh();
  return guide;
}
