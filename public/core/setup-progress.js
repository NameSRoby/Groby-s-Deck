/** First-run and manual setup share the same milestones and navigation. */
import { showUpdateNotices } from "./update-notices.js";
import { goals, planSteps, describeStep } from "./setup-plan.js";
import { suggestions } from "./setup-suggestions.js";
import { setupFocus } from "./setup-focus.js";
export function createSetupGuide() {
  const guide = document.createElement("section");
  guide.id = "setupGuide";
  guide.className = "setupGuide";
  guide.hidden = true;
  guide.setAttribute("aria-label", "Setup guide");
  guide.innerHTML = `
<dialog class="setupWelcome" aria-labelledby="welcomeTitle">
<div class="setupIntro"><small>GROBY'S DECK</small><h2 id="welcomeTitle">What would you like to set up?</h2>
<p>Choose the tools you need. We'll take you to each setting and remember your progress.</p>
<div class="setupActions"><button class="setupNext" autofocus>Continue</button><button class="setupDismiss">Skip setup</button></div></div>
<form id="setupGoals" hidden><fieldset><legend id="goalTitle">Choose your goals</legend>
<p>Select one or more. Shared steps appear once.</p><div class="setupChoices"></div></fieldset>
<div class="setupActions"><button class="setupStart" type="submit" disabled>Start setup</button><button type="button" class="setupCancel">Back</button></div>
</form><p class="setupError" role="alert"></p></dialog>
<dialog class="setupFinish" aria-labelledby="finishTitle"><h2 id="finishTitle">Setup complete</h2><p>Explore a related task or finish here.</p><div class="setupSuggestions"></div><button class="setupFinishClose" autofocus>Done</button></dialog>
<dialog class="setupClose" aria-labelledby="setupCloseTitle"><h2 id="setupCloseTitle">Leave setup?</h2><p>Your progress will be saved. You can always reopen the guide from the cogwheel under Review setup.</p><form method="dialog"><button autofocus value="cancel">Keep guide open</button><button class="setupConfirm" value="dismiss">Skip setup</button></form></dialog>
<div class="setupWalk" hidden>
<div class="setupGuideHead"><span class="setupProgress"></span><strong tabindex="-1"></strong><span role="status" class="setupStatus"></span>
<button class="setupReveal" aria-pressed="false">Show full page</button><button class="setupGoalsToggle">Change goals</button><button class="setupStepsToggle" aria-expanded="false">Steps</button><button class="setupExit" aria-label="Dismiss setup guidance">Close</button></div>
<p class="setupHelp"></p><div class="setupActions"><button class="setupRetry">Reopen step</button><button class="setupSkip">Skip step</button><button class="setupDone"></button><button class="setupBack">Back</button><button class="setupForward">Next</button></div>
<ol id="setupFeatureList" class="setupFeatureList" hidden></ol><p class="setupError" role="alert"></p></div>`;
  document.getElementById("tabs").after(guide);
  const find = (s) => guide.querySelector(s),
    welcome = find(".setupWelcome"),
    close = find(".setupClose"),
    form = find("#setupGoals"),
    walk = find(".setupWalk"),
    list = find("ol"),
    focus = setupFocus(guide);
  const finish = find(".setupFinish");
  find(".setupFinishClose").onclick = stop;
  finish.oncancel = (e) => {
    e.preventDefault();
    stop();
  };
  function suggest() {
    focus.clear();
    active = false;
    clearTimeout(timer);
    walk.hidden = true;
    const host = find(".setupSuggestions");
    host.replaceChildren();
    for (const item of suggestions(state)) {
      const button = document.createElement("button"),
        title = document.createElement("strong"),
        detail = document.createElement("small");
      title.textContent = item.title;
      detail.textContent = item.detail;
      button.append(title, detail);
      button.onclick = () => {
        finish.close();
        build(item.steps);
        void go(0);
      };
      host.append(button);
    }
    if (host.childElementCount) finish.showModal();
    else stop();
  }
  const reveal = find(".setupReveal");
  function fullPage(enabled) {
    reveal.setAttribute("aria-pressed", String(enabled));
    reveal.textContent = enabled ? "Refocus step" : "Show full page";
    if (enabled) focus.clear();
  }
  reveal.onclick = () => {
    if (reveal.getAttribute("aria-pressed") === "true") void go(index);
    else fullPage(true);
  };
  new ResizeObserver(() => {
    const height = walk.hidden ? 0 : guide.offsetHeight + 16;
    document.documentElement.style.setProperty("--setup-footer", height + "px");
  }).observe(guide);
  const review = document.createElement("button");
  review.id = "showSetupGuide";
  review.textContent = "Review setup";
  document.getElementById("themePanelActions").append(review);
  let state,
    plan = [],
    index = 0,
    active = false,
    busy = false,
    reading = null,
    closed = false,
    timer,
    initial = true;
  for (const [id, title, help] of goals) {
    const label = document.createElement("label");
    label.innerHTML =
      '<input type="checkbox" name="goal" value="' +
      id +
      '"><span><strong>' +
      title +
      "</strong><small>" +
      help +
      "</small></span>";
    find(".setupChoices").append(label);
  }
  const chosen = () => new FormData(form).getAll("goal");
  form.onchange = () => (find(".setupStart").disabled = busy || !chosen().length);
  function error(message = "") {
    for (const node of guide.querySelectorAll(".setupError")) node.textContent = message;
  }
  function stop() {
    focus.clear();
    active = false;
    guide.hidden = true;
    walk.hidden = true;
    welcome.close();
    finish.close();
    close.close();
    clearTimeout(timer);
    document.getElementById("themeButton")?.focus({ preventScroll: true });
  }
  async function request(body) {
    const response = await fetch("/api/presentation/setup", {
      method: body ? "PUT" : "GET",
      cache: "no-store",
      ...(body
        ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
        : {}),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw Error(data.error);
    return data;
  }
  function schedule() {
    clearTimeout(timer);
    if (active && !closed && !document.hidden) timer = setTimeout(refresh, 4000);
  }
  async function refresh() {
    if (busy || closed || (document.hidden && !initial)) return;
    if (reading) return reading;
    reading = request()
      .then((data) => {
        state = data;
        if (initial && state.welcome) intro();
        else if (initial && state.resume) resume();
        if (initial) showUpdateNotices(data.notices, review, !state.welcome && !state.resume);
        initial = false;
        if (active && !walk.hidden) render();
      })
      .catch(() => error("Could not check progress. Reopen this step to try again."))
      .finally(() => {
        reading = null;
        schedule();
      });
    return reading;
  }
  async function change(action, data = {}) {
    if (busy || !state) return false;
    busy = true;
    guide.setAttribute("aria-busy", "true");
    error();
    try {
      await reading;
      state = await request({ action, revision: state.revision, ...data });
      return true;
    } catch {
      error("Could not save your progress. Check the connection and try again.");
      try {
        state = await request();
      } catch {}
      return false;
    } finally {
      busy = false;
      guide.removeAttribute("aria-busy");
      form.onchange();
      schedule();
    }
  }
  function intro() {
    active = true;
    guide.hidden = false;
    walk.hidden = true;
    welcome.setAttribute("aria-labelledby", "welcomeTitle");
    find(".setupIntro").hidden = false;
    form.hidden = true;
    if (!welcome.open) welcome.showModal();
    find(".setupNext").focus();
  }
  function choose() {
    focus.clear();
    active = true;
    guide.hidden = false;
    walk.hidden = true;
    welcome.setAttribute("aria-labelledby", "goalTitle");
    find(".setupIntro").hidden = true;
    form.hidden = false;
    for (const input of form.querySelectorAll("input"))
      input.checked = state.goals?.includes(input.value) || false;
    form.onchange();
    if (!welcome.open) welcome.showModal();
    form.querySelector("input").focus();
  }
  function dismiss() {
    if (busy || close.open) return;
    close.returnValue = "";
    find("#setupCloseTitle").textContent =
      !walk.hidden && !state.completed ? "Leave setup with unfinished steps?" : "Leave setup?";
    find(".setupConfirm").textContent = walk.hidden ? "Skip setup" : "Close guide";
    close.showModal();
  }
  welcome.oncancel = (e) => {
    e.preventDefault();
    dismiss();
  };
  close.onclose = async () => {
    if (close.returnValue === "dismiss" && (await change("dismiss"))) stop();
  };
  find(".setupDismiss").onclick = find(".setupExit").onclick = dismiss;
  find(".setupNext").onclick = find(".setupGoalsToggle").onclick = choose;
  find(".setupCancel").onclick = () => (plan.length ? go(index) : intro());
  function status(row) {
    if (row.tour) return row.done ? "Visited" : "Guide";
    if (row.id === "permissions" && row.done) return "Reviewed";
    if (row.skipped) return "Skipped";
    if (row.ready) return "Configured";
    if (row.done)
      return row.confirm
        ? "Completed"
        : row.id === "deck"
          ? "Completed earlier · Check your buttons"
          : "Completed earlier - Check connection";
    return "To do";
  }
  function render() {
    const row = describeStep(plan[index], state),
      done = row.ready || row.done;
    guide.dataset.currentStep = row.id;
    const singleTour = row.tour && plan.length === 1;
    find(".setupProgress").hidden = singleTour;
    find(".setupStepsToggle").hidden = singleTour;
    find(".setupBack").hidden = singleTour;
    find(".setupProgress").textContent = "Step " + (index + 1) + " of " + plan.length;
    find("strong[tabindex]").textContent = row.title;
    find(".setupStatus").textContent = status(row);
    find(".setupStatus").dataset.ready = String(Boolean(row.ready || (row.confirm && row.done)));
    find(".setupForward").toggleAttribute(
      "data-setup-next",
      Boolean(row.ready || (row.confirm && row.done)),
    );
    find(".setupHelp").textContent = row.help;
    find(".setupBack").disabled = index === 0;
    find(".setupForward").textContent =
      index === plan.length - 1 ? (row.tour ? "End guide" : "Finish") : "Next";
    find(".setupDone").hidden = !row.confirm || done || row.skipped;
    find(".setupDone").textContent = row.confirm || "";
    find(".setupSkip").hidden = row.tour || done || !!row.packageId || row.id === "permissions";
    find(".setupSkip").textContent = row.skipped ? "Restore step" : "Skip step";
    for (const [i, item] of plan.entries()) {
      const step = describeStep(item, state),
        li = list.children[i];
      li.dataset.state = step.skipped ? "skipped" : step.ready || step.done ? "done" : "pending";
      li.querySelector("span").textContent = status(step);
      li.querySelector("button").setAttribute("aria-current", i === index ? "step" : "false");
    }
  }
  function expand(open) {
    list.hidden = !open;
    find(".setupStepsToggle").setAttribute("aria-expanded", String(open));
  }
  function build(steps = planSteps(state)) {
    plan = steps;
    list.replaceChildren();
    for (const [i, item] of plan.entries()) {
      const li = document.createElement("li"),
        button = document.createElement("button");
      button.className = "setupGo";
      button.textContent = item.title;
      button.onclick = () => go(i);
      li.dataset.setupFeature = item.id;
      li.append(document.createElement("span"), button);
      list.append(li);
    }
  }
  async function go(i) {
    if (busy || !plan[i]) return;
    index = i;
    fullPage(false);
    guide.scrollTop = 0;
    active = true;
    guide.hidden = false;
    welcome.close();
    walk.hidden = false;
    expand(false);
    error();
    render();
    find("strong[tabindex]").focus({ preventScroll: true });
    schedule();
    try {
      await focus.show(plan[index]);
    } catch {
      error("Could not open this page. Try Reopen step or check Packages.");
    }
  }
  function resume() {
    build();
    const pending = plan.findIndex(
      (item) => !item.skipped && !item.ready && (!item.done || !item.confirm),
    );
    void go(Math.max(0, pending));
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (await change("plan", { goals: chosen() })) resume();
  };
  find(".setupStepsToggle").onclick = () => expand(list.hidden);
  find(".setupBack").onclick = () => go(index - 1);
  find(".setupRetry").onclick = async () => {
    await refresh();
    await go(index);
  };
  find(".setupForward").onclick = async () => {
    if (plan[index].tour) {
      plan[index].done = true;
      if (index + 1 === plan.length) return suggest();
    }
    if (plan[index].id === "permissions") plan[index].reviewed = true;
    if (index + 1 < plan.length) return go(index + 1);
    if (!state.completed) await refresh();
    if (state.completed) {
      if (await change("dismiss")) suggest();
    } else dismiss();
  };
  find(".setupDone").onclick = async () => {
    if (await change("confirm", { feature: plan[index].id })) render();
  };
  find(".setupSkip").onclick = async () => {
    const step = describeStep(plan[index], state);
    if (await change(step.skipped ? "restore" : "skip", { feature: step.id })) {
      render();
      if (!step.skipped && index + 1 < plan.length) void go(index + 1);
    }
  };
  review.onclick = async () => {
    await refresh();
    if (!state) {
      review.textContent = "Retry setup";
      return;
    }
    review.textContent = "Review setup";
    document.getElementById("themePanel").hidden = true;
    if (state.dismissed) await change("review");
    if (state.goals) resume();
    else choose();
  };
  for (const name of ["ravelink:setup-changed", "ravelink:feature-call-complete"])
    window.addEventListener(name, () => {
      if (active && !walk.hidden) void refresh();
    });
  document.addEventListener("visibilitychange", () => {
    if (active && !document.hidden) void refresh();
  });
  window.addEventListener("pagehide", () => {
    closed = true;
    focus.clear();
    clearTimeout(timer);
  });
  window.addEventListener("pageshow", () => {
    closed = false;
    if (active && !walk.hidden) void go(index);
    void refresh();
  });
  void refresh();
  return guide;
}
