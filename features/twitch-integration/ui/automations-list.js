/** Compact operator rows; keep the active editor DOM intact between status polls. */
/* global GrobyBuiltinPresets, DeckFlow */
window.createAutomationRows = ({
  host,
  parking,
  edit,
  toggle,
  remove,
  changeMode,
  rewardState,
}) => {
  let key = "";
  const el = (tag, css, text) => {
    const node = document.createElement(tag);
    node.className = css || "";
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const roles = {
    viewer: "Everyone",
    subscriber: "Subscribers+",
    vip: "VIPs+",
    moderator: "Moderators+",
    broadcaster: "Broadcaster",
  };
  function summary(row) {
    const steps = row.steps || [],
      message =
        steps.length === 1 && steps[0].actionId === "twitch.action.chat"
          ? steps[0].params.message
          : null;
    return (
      (message && (message.length > 500 ? "Editable recipe - open to view all steps" : message)) ||
      (row.handler !== "flow"
        ? {
            lights: "Lighting request",
            teach: "Teach a colour",
            song_request: "Song Request",
            add_to_playlist: "Add to playlist",
          }[row.handler] || row.handler
        : "Flow · " + steps.length + " blocks")
    );
  }
  return (snapshot, selected, editor, query = "", type = "command", draftId, switchingMode) => {
    const next = JSON.stringify([
      snapshot.rows,
      snapshot.rows.map(rewardState),
      snapshot.builtinPolicies,
      snapshot.connected,
      selected?.id,
      draftId,
      switchingMode,
      query,
      type,
    ]);
    if (next !== key) {
      key = next;
      parking.append(editor);
      host.replaceChildren();
      const heading = el("div", "automationColumns automationColumnLabels");
      if (type === "builtin") heading.classList.add("builtinColumns");
      for (const text of type === "builtin"
        ? ["Enabled", "Feature", "Request method", "Manage"]
        : [
            "Enabled",
            "Trigger / name",
            "Response / flow",
            "Global cooldown",
            "User cooldown",
            "Access",
            "Manage",
          ])
        heading.append(el("span", "", text));
      host.append(heading);
      const builtin = (row) => GrobyBuiltinPresets.find((preset) => preset.handler === row.handler);
      const category = (row) => (builtin(row) ? "builtin" : row.trigger.type);
      const labels = {
        builtin: "Built-in features",
        command: "Chat commands",
        reward: "Channel Points",
        automation: "Timers & events",
        timer: "Timers",
        event: "Events",
        group: "Reusable steps",
      };
      const search = query.trim().toLowerCase().split(/\s+/);
      function matches(fields) {
        const text = fields.join(" ").toLowerCase();
        return search.every((word) => text.includes(word));
      }
      const rows =
        snapshot.connected === false
          ? [
              ...snapshot.rows,
              ...GrobyBuiltinPresets.filter(
                (preset) => !snapshot.rows.some((row) => row.handler === preset.handler),
              ).map((preset) => ({ ...preset, enabled: false, preview: true })),
            ]
          : snapshot.rows;
      const visible = rows
        .filter(
          (row) =>
            (category(row) === type ||
              (type === "automation" && ["timer", "event", "group"].includes(category(row)))) &&
            matches([
              row.name,
              row.trigger.command,
              row.trigger.event,
              builtin(row)?.command,
              ...(row.trigger.aliases || []),
              ...(row.trigger.keywords || []),
              summary(row),
            ]),
        )
        .sort(
          (a, b) =>
            (a.trigger.command || a.name).localeCompare(b.trigger.command || b.name, undefined, {
              numeric: true,
              sensitivity: "base",
            }) || a.id.localeCompare(b.id),
        );
      if (visible.length)
        host.append(el("h3", "automationGroupHeading", labels[type] + " · " + visible.length));
      for (const row of visible) {
        const preset = builtin(row),
          policy = snapshot.builtinPolicies?.[row.handler],
          enabled = policy?.switchEnabled ?? row.enabled,
          item = el("div", "automationItem"),
          line = el("div", "automationColumns"),
          control = el("button", "automationEnable");
        if (preset) item.dataset.builtin = row.handler;
        control.type = "button";
        control.disabled = snapshot.connected === false;
        control.setAttribute("role", "switch");
        control.setAttribute("aria-checked", String(enabled));
        control.setAttribute("aria-label", enabled ? "Pause automation" : "Start automation");
        control.title = enabled ? "Pause " + row.name : "Enable " + row.name;
        control.onclick = () => toggle(row);
        control.append(el("span"));
        const title = el("button", "automationRowTitle");
        title.type = "button";
        title.setAttribute("aria-expanded", String(selected?.id === row.id));
        title.setAttribute("aria-pressed", String(selected?.id === row.id));
        title.append(
          el("strong", "", row.trigger.type === "command" ? row.trigger.command : row.name),
          el(
            "small",
            "",
            row.trigger.type === "command"
              ? row.name
              : row.trigger.type === "timer"
                ? row.trigger.weekdays
                  ? row.trigger.weekdays
                      .map((i) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][i])
                      .join(", ") +
                    " · " +
                    row.trigger.localTime
                  : row.trigger.calendarMonths
                    ? "Every " + row.trigger.calendarMonths + " calendar months"
                    : "Every " + row.trigger.intervalMs / 60000 + " min"
                : row.trigger.type === "event"
                  ? row.trigger.event
                  : row.trigger.type === "group"
                    ? "Reusable steps"
                    : "Channel Points",
          ),
        );
        if (row.trigger.type === "command" && row.name === row.trigger.command)
          title.querySelector("small").remove();
        title.dataset.automationRow = row.id;
        title.onclick = () => edit(row);
        const state = rewardState(row);
        const chat = policy?.mode === "chat" || !row.trigger.rewardId;
        const pending = switchingMode?.id === row.id;
        const draft = draftId === row.id;
        const activeMode = pending
          ? switchingMode.mode
          : draft
            ? "points"
            : state === "missing"
              ? null
              : row.builtinLinked && !chat
                ? "existing"
                : chat
                  ? "chat"
                  : "points";
        if (preset)
          title.querySelector("small").textContent =
            row.preview || snapshot.connected === false
              ? "Preview only. Connect Twitch to save."
              : policy?.available === false
                ? "Enable Song Request in Packages"
                : pending
                  ? "Switching request method..."
                  : draft
                    ? "Channel Points draft - save to activate"
                    : policy?.intakePaused
                      ? "Paused in Dashboard"
                      : state === "missing"
                        ? "Reward missing on Twitch"
                        : chat
                          ? preset.command + " \u00b7 " + roles[row.role]
                          : state || "Channel Points \u00b7 Text required";
        const description = summary(row);
        const response = el("span", "automationResponse", description);
        response.title = description;
        if (preset && policy) {
          response.replaceChildren();
          response.classList.add("builtinModes");
          for (const [mode, label] of [
            ["chat", "Chat"],
            ["points", "Channel Points"],
            ["existing", "Existing reward"],
          ]) {
            const button = el("button", "", label);
            button.type = "button";
            button.setAttribute("aria-label", label + " for " + row.name);
            button.setAttribute("aria-pressed", String(mode === activeMode));
            button.disabled =
              pending ||
              (mode === "existing" && !snapshot.connected) ||
              (snapshot.connected === false ? Boolean(row.trigger.rewardId) : !policy.available);
            button.onclick = () => changeMode(row, mode);
            response.append(button);
          }
        }
        const actions = el("div", "automationManage"),
          expand = el("button", "", selected?.id === row.id ? "Close editor" : "Edit"),
          trash = el("button", "automationRemove", "Remove");
        expand.type = trash.type = "button";
        expand.onclick = () => edit(row);
        trash.setAttribute("aria-label", "Remove " + row.name);
        trash.onclick = () => remove(row);
        actions.append(expand);
        if ((!preset || !policy) && !row.preview) actions.append(trash);
        if (preset) {
          line.classList.add("builtinColumns");
          line.append(control, title, response, actions);
        } else
          line.append(
            control,
            title,
            response,
            el(
              "span",
              "automationGlobal",
              row.trigger.type === "command" || row.trigger.type === "event"
                ? row.cooldownSeconds + "s"
                : "—",
            ),
            el(
              "span",
              "automationUser",
              row.trigger.type === "command" ? (row.userCooldownSeconds ?? 15) + "s" : "—",
            ),
            el(
              "span",
              "automationRole",
              row.trigger.type === "command" || (preset && !row.trigger.rewardId)
                ? roles[row.role]
                : "Reward / event",
            ),
            actions,
          );
        item.addEventListener("click", (event) => {
          if (event.target.closest("#editor")) return;
          if (!event.target.closest("button,input,select,textarea,a")) edit(row);
        });
        item.append(line);
        if (preset && row.handler === "song_request") {
          const tip = el(
            "p",
            "setupMethodTip",
            snapshot.connected === false || row.preview
              ? "Go back to Connect Twitch to activate these settings."
              : activeMode === "points"
                ? "1. Open Edit if needed. 2. Check title, cost and prompt. Viewer text is required. 3. Turn on visibility, clear Pause redemptions and save."
                : activeMode === "chat"
                  ? "1. Choose Edit to set who can request. 2. Save your changes. 3. Check that the switch is on before testing " +
                    preset.command +
                    "."
                  : activeMode === "existing"
                    ? "Review and refund requests on Twitch. Choose Existing reward to change the link."
                    : "Choose Chat, Channel Points or Existing reward.",
          );
          tip.hidden = true;
          item.append(tip);
        }
        if (row.trigger.type === "timer") {
          const timer = el("small", "automationTimer");
          timer.dataset.timerId = row.id;
          item.append(timer);
        }
        if (selected?.id === row.id) item.append(editor);
        host.append(item);
      }
      if (!visible.length)
        host.append(
          el(
            "p",
            "automationEmpty",
            snapshot.rows.length
              ? "No matching automations."
              : "No automations yet. Add one or choose an example.",
          ),
        );
    }
    for (const title of host.querySelectorAll("[data-automation-row]")) {
      const id = title.dataset.automationRow;
      const last = snapshot.history?.find((h) => h.id === id),
        waiting = snapshot.queued?.filter((item) => item.id === id).length;
      const status = title.querySelector(".lastResult") || el("small", "lastResult");
      if (!last && !waiting) {
        status.remove();
        continue;
      }
      status.textContent = waiting
        ? waiting + " queued"
        : last.ok
          ? "Last run completed"
          : last.code.replaceAll("_", " ");
      if (!status.isConnected) title.append(status);
    }
    for (const timer of snapshot.timers || []) {
      const node = host.querySelector('[data-timer-id="' + timer.id + '"]');
      if (node)
        node.textContent =
          timer.phase.replaceAll("_", " ") +
          " · " +
          timer.count +
          " runs · " +
          Math.ceil(timer.remaining / 1000) +
          "s left · " +
          timer.messages +
          " new chat messages";
    }
  };
};

window.createActionPicker = ($, entries) => {
  const groupFilter = $("actionGroup"),
    choice = $("actionChoice");
  let previous;
  function describe() {
    const action = entries().find((row) => row.action.id === choice.value)?.action;
    $("addAction").disabled = !action;
    $("actionHint").textContent = action
      ? action.unavailableReason || action.description || ""
      : "";
  }
  function renderLibrary() {
    const rows = entries();
    if (previous !== rows) {
      previous = rows;
      groupFilter.replaceChildren(new Option("All actions", ""));
      for (const group of [...new Set(rows.map((row) => row.action.group).filter(Boolean))].sort())
        groupFilter.add(new Option(group, group));
    }
    const query = $("search").value.trim().toLowerCase();
    $("actionChoice").replaceChildren();
    const groups = new Map();

    const matches = rows
      .filter(({ action }) => !groupFilter.value || action.group === groupFilter.value)
      .map(({ action, score }) => ({
        action,
        rank: score(query),
      }))
      .filter((item) => item.rank >= 0)
      .sort((a, b) => b.rank - a.rank);
    if (matches.length && !query) choice.add(new Option("Select an action…", ""));
    if (!matches.length) $("actionChoice").add(new Option("No matches. Try fewer words.", ""));
    for (const { action } of matches) {
      let group = groups.get(action.group);
      if (!group) {
        group = document.createElement("optgroup");
        group.label = action.group;
        groups.set(action.group, group);
        $("actionChoice").append(group);
      }
      group.append(
        new Option(action.label + (action.available ? "" : " · unavailable"), action.id),
      );
    }
    describe();
  }
  choice.onchange = describe;
  groupFilter.onchange = renderLibrary;
  $("search").oninput = renderLibrary;
  DeckFlow.focusActionResults($("search"), () =>
    $("addAction").disabled ? null : $("actionChoice"),
  );
  return renderLibrary;
};
