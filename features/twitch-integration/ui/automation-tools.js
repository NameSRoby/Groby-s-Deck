/* global calendarDateAfter, installTwitchEventFields */
window.setupAutomationTools = ({
  $,
  durations,
  workspace,
  call,
  plan,
  catalog,
  selected,
  start,
  review,
  importDraft,
}) => {
  function node(tag, css, text) {
    const n = document.createElement(tag);
    if (css) n.className = css;
    if (text) n.textContent = text;
    if (tag === "button") n.type = "button";
    return n;
  }
  window.setupAutomationRecipes({
    $,
    node,
    catalog,
    plan,
    open: importDraft,
    getTriggerChoices: getChoices,
  });
  const lab = window.createAutomationLab({ $, node, call, plan, catalog });
  const local = window.setupLocalOptions({ $, node, getChoices });
  function getChoices(event, source) {
    const options = new Map();
    for (const a of catalog()) {
      if (event.startsWith("local.obs.") && a.label?.startsWith("Scene: "))
        options.set(a.label.slice(7), a.label);
      if (event.startsWith("local.overlay.") && a.id.startsWith("overlay.game."))
        for (const [k, v] of Object.entries(a.parameters?.properties?.widget?.enumNames || {}))
          options.set(k, v);
      if (
        event === "local.milestone.crossed" &&
        source === "counter" &&
        a.id === "twitch.action.adjust-counter"
      )
        for (const row of a.counterPresets || []) options.set(row.key, row.label);
    }
    return [...options].map(([value, label]) => ({ value, label }));
  }
  const schedule = $("timerSchedule");
  schedule.add(new Option("Days of the week", "weekly"));
  const weekly = node("div", "weeklyPlan wide"),
    time = node("input"),
    days = node("div", "toolbar"),
    timeLabel = node("label", "", "Time on the Core computer");
  time.type = "time";
  timeLabel.append(time);
  const checks = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => {
    const check = node("input");
    check.type = "checkbox";
    const label = node("label", "check", name);
    label.prepend(check);
    days.append(label);
    return check;
  });
  weekly.append(
    days,
    timeLabel,
    node(
      "small",
      "",
      "Runs during the selected minute. Missed times are skipped. The schedule follows the Core computer’s local time.",
    ),
  );
  schedule.closest("label").after(weekly);
  const busy = node("select"),
    busyLabel = node("label", "", "When this flow is already running");
  for (const [key, text] of [
    ["", "Automatic"],
    ["skip", "Skip the new event"],
    ["queue", "Queue in order"],
    ["latest", "Keep only the latest waiting event"],
  ])
    busy.add(new Option(text, key));
  busyLabel.append(
    busy,
    node("small", "", "Cooldown applies first. Queued events expire after ten minutes."),
  );
  $("cooldownField").after(busyLabel);
  $("triggerType").add(new Option("Called by a button or flow", "group"));
  $("automationFilter").add(new Option("Reusable steps", "group"));
  const group = node("label", "wide", "Input names (optional)"),
    names = node("input");
  names.placeholder = "team, prize";
  group.append(
    names,
    node(
      "small",
      "",
      "Use up to five lowercase names. In a chat reply, write [[team]] to insert the value supplied by the calling button or flow.",
    ),
  );
  $("eventField").after(group);
  const modes = window.setupStreamModes({
    $,
    node,
    start,
    call,
    catalog,
    review,
    inputFields: group,
  });
  const create = node("button", "exampleLink", "Create reusable steps");
  create.onclick = () => start("group");
  $("triggerChooser").append(create);
  const links = node("div", "alternateStarts");
  links.append(...$("triggerChooser").querySelectorAll(".exampleLink"));
  $("triggerChooser").append(links);
  function switchTimerSchedule() {
    weekly.hidden = schedule.value !== "weekly";
    time.disabled = weekly.hidden;
    const calendar = $("timerSchedule").value === "calendar";
    $("timerIntervalField").hidden = calendar || !weekly.hidden;
    $("calendarMonthsField").hidden = !calendar;
    $("calendarNextField").hidden = !calendar;
    $("timerLiveLabel").textContent =
      calendar || !weekly.hidden ? "Only run while live" : "Only count time while live";
    $("timerHelp").textContent = !weekly.hidden
      ? "The chat threshold must be met by the end of the scheduled minute. Pausing skips missed runs."
      : calendar
        ? "Uses calendar dates in UTC and remembers the next date across restarts. If the app is closed or paused past a date, it runs once when available; missed dates never produce a burst."
        : "When the interval ends, wait for this many new viewer messages before running once. Pause keeps the remaining time; Restart resets the count and interval. A Core restart starts a fresh interval without replaying missed runs.";
  }
  $("timerSchedule").onchange = () => {
    switchTimerSchedule();
    workspace.trigger("timer", false);
  };
  function readTimerTrigger() {
    const base = {
      type: "timer",
      repeatLimit: Number($("timerCount").value),
      onlyLive: $("timerLive").checked,
      minMessages: Number($("timerMessages").value),
    };
    if (!weekly.hidden) {
      const weekdays = checks.flatMap((c, i) => (c.checked ? [i] : []));
      if (!weekdays.length || !time.value) throw Error("Choose at least one weekday and a time.");
      return { ...base, weekdays, localTime: time.value };
    }
    if ($("timerSchedule").value !== "calendar")
      return { ...base, intervalMs: Math.round(durations.timerInterval.read() * 1000) };
    const nextAt = Date.parse($("calendarNext").value + "Z");
    if (!Number.isFinite(nextAt)) throw Error("Choose the next calendar run date and time.");
    return {
      ...base,
      calendarMonths: Number($("calendarMonths").value),
      nextAt,
      calendarDay:
        selected()?.trigger?.nextAt === nextAt
          ? selected().trigger.calendarDay
          : new Date(nextAt).getUTCDate(),
    };
  }

  function sync() {
    lab.dismiss();
    local.sync();
    installTwitchEventFields({ $, node, catalog });
    modes.sync();
    busyLabel.hidden = $("triggerType").value !== "event";
  }
  function open(row) {
    sync();
    modes.open(row);
    local.open(row.trigger);
    $("pollMode").value = row.trigger.pollMode || "result";
    busy.value = row.busyMode || "";
    names.value = (row.trigger.inputs || []).join(", ");
    checks.forEach((c, i) => (c.checked = (row.trigger.weekdays || [1, 2, 3, 4, 5]).includes(i)));
    time.value = row.trigger.localTime || "19:00";
    durations.timerInterval.set((row.trigger.intervalMs || 1800000) / 1000);
    $("timerSchedule").value = row.trigger.weekdays
      ? "weekly"
      : row.trigger.calendarMonths
        ? "calendar"
        : "interval";
    $("calendarMonths").value = row.trigger.calendarMonths || 2;
    $("calendarNext").value = new Date(
      row.trigger.nextAt || calendarDateAfter(Date.now(), Number($("calendarMonths").value)),
    )
      .toISOString()
      .slice(0, 16);
    switchTimerSchedule();
    $("timerCount").value = row.trigger.repeatLimit || 0;
    $("timerLive").checked = row.trigger.onlyLive !== false;
    $("timerMessages").value = row.trigger.minMessages || 0;
  }
  function trigger(type) {
    if (type === "timer") return readTimerTrigger();
    if (type === "group")
      return { type, inputs: names.value.split(/[,\s]+/).filter(Boolean), ...modes.trigger() };
    const event = $("eventType").value;
    return {
      type,
      event,
      ...local.read(),
      ...(event === "channel.poll.end" && $("pollMode").value === "lifecycle"
        ? { pollMode: "lifecycle" }
        : {}),
    };
  }
  return {
    open,
    sync,
    trigger,
    events(items) {
      const buckets = new Map();
      for (const row of items) {
        const key = row.type.split(".")[1];
        const label = row.type.startsWith("local.")
          ? {
              obs: "OBS scenes",
              overlay: "Overlay games",
              song: "Song requests",
              chat: "Community",
              milestone: "Counters and goals",
            }[key] || "App events"
          : key === "poll" || key === "prediction"
            ? "Polls and predictions"
            : key === "charity_campaign" || key === "goal"
              ? "Charity and goals"
              : key === "hype_train"
                ? "Hype Train"
                : "Twitch";
        if (!buckets.has(label)) {
          const group = node("optgroup");
          group.label = label;
          buckets.set(label, group);
        }
        buckets
          .get(label)
          .append(new Option(row.label + (row.available ? "" : " · permission needed"), row.type));
      }
      $("eventType").replaceChildren(...buckets.values());
      $("eventField").firstChild.textContent = "Event";
    },
    allowed(entries) {
      if ($("triggerType").value !== "group" || !$("asStreamMode").checked) return entries;
      return entries.filter(
        ({ action }) =>
          [
            "preview",
            "source-show",
            "source-hide",
            "filter-enable",
            "filter-disable",
            "mute",
            "unmute",
            "volume",
          ].includes(action.obsKind) || action.group === "Reusable steps",
      );
    },
    status: modes.status,
    history: (rows, messages) => window.drawAutomationHistory({ $, node, rows, messages }),
    policy: () => (busyLabel.hidden || !busy.value ? {} : { busyMode: busy.value }),
  };
};
