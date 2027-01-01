/** Twitch-specific presentation around the shared sequence editor. */
window.createAutomationWorkspace = ($, start, addAction, available) => {
  const chooser = $("triggerChooser"),
    create = $("newAutomation"),
    form = $("automationForm"),
    flow = $("flow"),
    library = form.querySelector(".library");
  function node(tag, name, text) {
    const el = document.createElement(tag);
    el.className = name;
    if (text) el.textContent = text;
    if (tag === "button") el.type = "button";
    return el;
  }
  const types = [
    [
      "command",
      "Chat command",
      "Someone types !rules in chat",
      "M4 4h16v12H9l-5 4z M8 9h8 M8 12h5",
    ],
    [
      "reward",
      "Channel Points",
      "A viewer redeems a reward",
      "M3 9h18v4H3z M5 13v8h14v-8 M12 9v12 M12 9C2 9 5 0 9 4L12 9C22 9 19 0 15 4Z",
    ],
    ["event", "Twitch event", "Twitch, OBS, song or game activity", "M13 2 4 14h7l-1 8 10-13h-8z"],
    [
      "timer",
      "Timer",
      "A reminder runs on a schedule",
      "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2",
    ],
  ];
  const cancel = node("button", "cancelChoice", "Cancel");
  const bar = node("div", "choiceHeading");
  bar.append(node("strong", "", "Start with a trigger"), cancel);
  chooser.append(bar);
  function dismiss() {
    chooser.hidden = true;
    create.setAttribute("aria-expanded", "false");
  }
  cancel.onclick = () => {
    dismiss();
    create.focus();
  };
  chooser.onkeydown = (e) => {
    if (e.key === "Escape") cancel.click();
  };
  for (const [type, title, example, path] of types) {
    const card = node("button", "triggerCard");
    card.dataset.trigger = type;
    card.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
    card.append(node("strong", "", title), node("span", "", example));
    card.onclick = () => {
      if (!create.disabled) start(type);
    };
    chooser.append(card);
  }
  const examples = node("button", "exampleLink", "Explore editable examples");
  examples.onclick = () => {
    dismiss();
    const section = $("commandExamples").closest("details");
    section.hidden = false;
    section.open = true;
    $("commandExamples").focus();
  };
  chooser.append(examples);
  create.onclick = () => {
    if (!chooser.hidden) return dismiss();
    chooser.hidden = false;
    create.setAttribute("aria-expanded", "true");
    chooser.querySelector(".triggerCard").focus();
  };
  const fields = form.querySelector(".fields");
  const header = node("div", "flowHeader");
  form.before(header);
  header.append($("editorTitle"));
  const when = node("div", "whenBlock");
  fields.before(when);
  const label = node("strong", "flowLabel", "When");
  when.append(label, fields, $("rewardFields"));
  const options = node("details", "triggerSettings wide"),
    summary = node("summary", ""),
    info = node("span", "triggerInfo");
  const extra = node("div", "fields");
  summary.append(node("strong", "", "Command settings"), info);
  options.append(summary, extra);
  fields.append(options);
  extra.append(
    $("commandOfflineField"),
    $("cooldownField"),
    $("userCooldownField"),
    $("commandExtras"),
    $("counterWorkflowFromCommand"),
  );
  const role = $("roleField");
  $("commandField").after(role);
  role.firstChild.textContent = "Access";
  const timer = node("details", "triggerSettings wide"),
    timing = node("div", "fields");
  timer.append(node("summary", "", "Repeat limits & chat activity"), timing);
  timing.append(
    $("timerCount").closest("label"),
    $("timerMessages").closest("label"),
    $("timerHelp"),
  );
  $("timerFields").append(timer);
  const limits = node("details", "triggerSettings wide"),
    rewardGrid = node("div", "fields");
  limits.append(node("summary", "", "Cooldown, colour & redemption limits"), rewardGrid);
  for (const id of ["rewardCooldown", "color", "maxStream", "maxUser"])
    rewardGrid.append($(id).closest("label"));
  $("rewardFields").querySelector(".fields").append(limits);
  const then = node("div", "flowHeading"),
    expand = node("button", "foldAll", "Collapse steps");
  then.append(node("strong", "flowLabel", "Then"), expand);
  flow.before(then);
  flow.after($("automationSyntax"));
  $("name").placeholder = "Give this automation a name";
  $("command").placeholder = "!rules";
  function describe() {
    if (!options.hidden && $("triggerType").value === "command") {
      const duration = (id) =>
        $(id).value + ({ 1: "s", 60: "m", 3600: "h" }[$(id + "Unit").value] || "");
      info.textContent = [
        $("commandOffline").checked ? "Also works offline" : "Live only",
        duration("cooldown") + " cooldown",
        duration("userCooldown") + " per user",
        $("aliasCount").textContent,
        $("phraseCount").textContent,
      ]
        .filter(Boolean)
        .join("  ·  ");
    }
  }
  form.addEventListener("input", describe);
  form.addEventListener("change", describe);
  new MutationObserver(describe).observe($("commandExtras"), { childList: true, subtree: true });
  function trigger(type, feature) {
    const chat = type === "command";
    label.hidden = !!feature;
    const rewardFields = $("rewardFields").querySelector(".fields");
    const title = $("rewardTitle").closest("label");
    title.hidden = !feature;
    $("cost").closest("label").classList.toggle("wide", !feature);
    $("handlerField").firstChild.textContent = "Reward action";
    if (!feature && type === "reward") $("rewardTitle").value = $("name").value;
    $("flowArea").disabled = $("flowArea").hidden;
    if (feature && limits.isConnected) {
      rewardFields.append(...rewardGrid.children);
      limits.remove();
    } else if (!feature && !limits.isConnected) {
      for (const id of ["rewardCooldown", "color", "maxStream", "maxUser"])
        rewardGrid.append($(id).closest("label"));
      rewardFields.append(limits);
    }
    $("name").required = (!chat || !!feature) && !$("name").closest("label").hidden;
    $("name").placeholder = chat ? "Uses the command if left blank" : "Give this automation a name";
    if (chat && !feature) $("nameLabel").textContent = "Name (optional)";

    options.hidden = !chat && type !== "event";
    summary.firstChild.textContent = chat ? "Command settings" : "Event cooldown & queue";
    if (type === "event") info.textContent = "";
    $("command").required = chat && !feature;
    $("command").disabled = !chat || !!feature;
    for (const id of [
      "cooldown",
      "userCooldown",
      "timerInterval",
      "calendarNext",
      "calendarMonths",
      "timerCount",
      "timerMessages",
    ]) {
      const control = $(id);
      control.disabled =
        control.closest("label").hidden || (control.closest("#timerFields") && type !== "timer");
    }
    if (chat) describe();
    starters();
    for (const card of flow.querySelectorAll(".deckStep")) messageTools(card);
    form.dataset.trigger = type;
    form.classList.toggle("featureForm", !!feature);
  }
  function reveal(el) {
    for (let p = el.parentElement; p && p !== form; p = p.parentElement) {
      if (p.tagName === "DETAILS") p.open = true;
      if (p.classList.contains("folded")) fold(p, false);
    }
  }
  form.addEventListener("invalid", (e) => reveal(e.target), true);
  function fold(card, closed) {
    const toggle = card.querySelector(":scope > .foldStep");
    if (!toggle) return;
    card.classList.toggle("folded", closed);
    toggle.setAttribute("aria-expanded", String(!closed));
    const choice = card.querySelector(":scope > .deckStepHeading select");
    const kind = card.querySelector(":scope > .deckFlowKind").textContent;
    const title = choice?.selectedOptions[0]?.textContent || kind;
    const message = card.querySelector(
      ":scope > .deckStepParameters [data-deck-parameter=message]",
    )?.value;
    toggle.textContent = closed
      ? "▸  " + title + (message ? "  ·  " + message.slice(0, 100) : "")
      : "Collapse";
    toggle.setAttribute("aria-label", (closed ? "Expand " : "Collapse ") + title);
    expand.textContent = flow.querySelector(".folded") ? "Expand steps" : "Collapse steps";
  }
  expand.onclick = () => {
    const collapse = !flow.querySelector(".folded");
    for (const card of flow.querySelectorAll(".deckStep")) fold(card, collapse);
  };
  // Keep the shared editor's field, operator and value controls as the saved model.
  // A boolean comparison reads as a single choice rather than a double negative.
  function describeCondition(condition, heading, prefix) {
    const select = (label) => condition.querySelector('select[aria-label="' + label + '"]');
    const source = select("If this action"),
      check = select("Check"),
      operator = select("Comparison"),
      expected = select("Expected state");
    const states = {
      available: ["is available", "is unavailable"],
      active: ["is active", "is inactive"],
      muted: ["is muted", "is unmuted"],
    };
    const field = node("label", "deckField");
    const predicate = node("select", "");
    predicate.setAttribute("aria-label", "Condition");
    field.append(node("span", "", "Condition"), predicate);
    source.closest("label").after(field);
    const original = [check, operator, expected].map((el) => el.closest("label"));
    function update() {
      const binary = Object.hasOwn(states, check.value);
      for (const label of original) label.classList.toggle("simplePredicate", binary);
      field.hidden = !binary;
      const title = source.selectedOptions[0]?.textContent || "Action";
      if (binary) {
        predicate.replaceChildren();
        for (const option of check.options) {
          if (option.disabled && !option.selected) continue;
          const labels = states[option.value] || [option.textContent + "…"];
          labels.forEach((text, index) =>
            predicate.add(new Option(text, option.value + "." + index)),
          );
        }
        const positive = (operator.value === "equals") === (expected.value === "true");
        predicate.value = check.value + (positive ? ".0" : ".1");
        heading.textContent = prefix + title + " " + states[check.value][positive ? 0 : 1];
      } else {
        const values = [...condition.querySelectorAll("label:not([hidden]) :is(select,input)")]
          .filter((el) => el !== source && el !== check)
          .map((el) => el.selectedOptions?.[0]?.textContent || el.value);
        heading.textContent = prefix + title + " " + values.join(" ");
      }
    }
    predicate.onchange = () => {
      const [key, negative] = predicate.value.split(".");
      check.value = key;
      operator.value = "equals";
      expected.value = negative === "1" ? "false" : "true";
      check.dispatchEvent(new Event("change", { bubbles: true }));
    };
    condition.addEventListener("change", update);
    update();
  }
  function decorateCard(card) {
    const condition = card.querySelector(":scope > .deckFlowCondition");
    if (condition) {
      const heading = card.querySelector(":scope > .deckFlowKind");
      const prefix = card.dataset.stepKind === "wait-until" ? "Wait until " : "If ";
      const update = () => {
        const single = condition.querySelector(":scope > .deckConditionFields");
        if (single) {
          if (!single.dataset.described) {
            single.dataset.described = "true";
            describeCondition(single, heading, prefix);
          }
        } else {
          const match = condition.querySelector("select");
          heading.textContent =
            prefix + (match.value === "all" ? "all conditions match" : "any condition matches");
        }
      };
      update();
      condition.addEventListener("change", update);
    }
    const toggle = node("button", "foldStep");
    card.prepend(toggle);
    toggle.onclick = () => fold(card, !card.classList.contains("folded"));
    fold(card, false);
    const params = card.querySelector(":scope > .deckStepParameters");
    if (!params) return;
    for (const hint of card.querySelectorAll(":scope > p.deckEditorHint"))
      if (hint.textContent.startsWith("Action unavailable")) hint.classList.add("unavailable");
    messageTools(card);
    const help = params.querySelector(".commandCodeHelp"),
      legend = params.querySelector(".commandCodeLegend");
    if (help && legend) {
      const guide = node("details", "messageGuide");
      guide.append(node("summary", "", "Formatting help"), legend, help);
      params.append(guide);
    }
  }
  function messageTools(card) {
    const params = card.querySelector(":scope > .deckStepParameters");
    const input = params?.querySelector("[data-deck-parameter=message]");
    const choice = card.querySelector(":scope > .deckStepHeading select")?.value;
    if (!input || !["twitch.action.chat", "twitch.action.announcement"].includes(choice)) return;
    input.placeholder = "Type the message your bot will post";
    params.querySelector(".messageShortcuts")?.remove();
    params.querySelector(".chatExample")?.remove();
    input.oninput = null;
    const tools = node("div", "messageShortcuts");
    const type = $("triggerType").value;
    const tokens =
      type === "command"
        ? [
            ["sender", "Sender name"],
            ["args", "Text after command"],
          ]
        : type === "timer"
          ? [
              ["channel", "Channel name"],
              ["game", "Current category"],
            ]
          : $("eventType").value === "channel.raid" && type === "event"
            ? [
                ["raider", "Raider name"],
                ["viewers", "Viewer count"],
              ]
            : [["sender", "Viewer name"]];
    for (const [key, title] of tokens) {
      const insert = node("button", "messageToken", "+ " + title);
      insert.dataset.insert = key;
      insert.onclick = () => {
        input.setRangeText("${" + key + "}", input.selectionStart, input.selectionEnd, "end");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
      };
      tools.append(insert);
    }
    input.closest("label").after(tools);
    if (type === "command") {
      const preview = node("div", "chatExample");
      tools.after(preview);
      const update = () => {
        const value = input.value.trim();
        const text = value.replace(/\$\{(sender|args)\}/g, (_, key) =>
          key === "sender" ? "Alex" : "Good game",
        );
        preview.hidden = !value || text.includes("${") || !value.includes("${");
        preview.textContent = "";
        if (preview.hidden) return;
        preview.append(
          node("strong", "", "Example"),
          node(
            "span",
            "",
            "Alex  ·  " +
              ($("command").value || "!command") +
              (value.includes("${args}") ? " Good game" : ""),
          ),
          node("span", "", "Bot  ·  " + text),
        );
      };
      input.oninput = update;
      update();
    }
  }
  $("command").addEventListener("input", () => {
    for (const el of flow.querySelectorAll("[data-deck-parameter=message]")) el.oninput?.();
  });
  function showPicker(host) {
    for (const seq of flow.querySelectorAll("[data-flow-selected]"))
      delete seq.dataset.flowSelected;
    if (host !== flow) delete flow.dataset.flowSelected;
    host.dataset.flowSelected = "true";
    const name = host.getAttribute("aria-label");
    library.querySelector("summary").textContent = name
      ? "Add action · " + name
      : "Choose an action";
    host.querySelector(":scope > .deckSequenceTools").after(library);
    library.open = true;
    starters();
  }
  function moreOnUse(tools) {
    tools.addEventListener("click", (event) => {
      const clicked = event.target.closest("button");
      if (!clicked) return;
      const more = tools.querySelector(".otherSteps");
      if (more) more.open = false;
      if (!clicked.classList.contains("deckFlowSelectTarget")) library.open = false;
    });
  }
  function decorateSequence(host) {
    const tools = host.querySelector(":scope > .deckSequenceTools");
    if (!tools || tools.dataset.ready) return;
    tools.dataset.ready = "true";
    const target = host.querySelector(":scope > .deckFlowSelectTarget");
    const [add, wait, first, combo, condition, ...other] = tools.children;
    add.replaceWith(target);
    moreOnUse(tools);
    target.textContent = "+ Add action";
    target.setAttribute(
      "aria-label",
      "Add action to " + (host.getAttribute("aria-label") || "main flow"),
    );
    target.addEventListener("click", () => {
      $("actionGroup").value = "";
      $("search").value = "";
      $("search").dispatchEvent(new Event("input"));
      showPicker(host);
      $("search").focus();
    });
    const more = node("details", "otherSteps");
    more.append(node("summary", "", "More steps"), first, combo, ...other);
    tools.append(more);
    wait.title = "Pause before the next step";
    condition.title = "Create Then and Otherwise paths";
  }
  const quick = node("div", "firstActions");
  const suggestions = node("div", "firstActions");
  library.querySelector("summary").after(suggestions);
  function starters() {
    quick.replaceChildren();
    suggestions.replaceChildren();
    const type = $("triggerType").value;
    const actions = available();
    function offer(key, id, title, detail, params) {
      const entry = actions.find((a) => a.id === id);
      if (!entry) return;
      for (const row of [quick, suggestions]) {
        const action = node("button", "quickAction");
        action.append(node("strong", "", title));
        if (row === quick) action.append(node("span", "", detail));
        if (entry.available === false)
          action.append(node("span", "availability", entry.unavailableReason || "Setup required"));
        action.dataset.starter = key;
        action.onclick = () => addAction(id, params);
        row.append(action);
      }
    }
    if (type === "group" && $("asStreamMode")?.checked) {
      const compatible = actions.filter((a) => a.obsKind);
      if (!compatible.length)
        quick.append(
          node(
            "p",
            "deckEditorHint",
            "Save an OBS source, mute, filter, volume or preview control in the deck first. Refresh this page to load it.",
          ),
        );
      for (const entry of compatible.slice(0, 4))
        offer("mode", entry.id, entry.label, "Set this value while the mode is active.");
      return;
    }
    const chat = "twitch.action.chat";
    if (type === "command") {
      offer("chat", chat, "Reply in chat", "Write the bot’s response.");
      offer("echo", chat, "Repeat viewer text", "Post the words after the command.", {
        message: "${args}",
      });
    } else if (type === "timer") {
      offer("chat", chat, "Send a reminder", "Post your message on this schedule.");
    } else {
      offer("chat", chat, "Send a chat message", "Write a message for the bot to post.");
    }
    if (type === "reward")
      offer("sound", "native.soundboard.play", "Play a sound", "Choose a saved soundboard clip.");
    if (type === "event") {
      const event = $("eventType").value;
      if (event === "local.chat.first-observed")
        offer("welcome", chat, "Welcome this viewer", "Greet them once this stream.", {
          message: "Welcome, ${sender}!",
        });
      if (event === "local.song.started")
        offer("song", chat, "Announce the request", "Show the track and requester.", {
          message: "Playing ${song.title} for ${song.requester}!",
        });
      if (event === "channel.hype_train.progress")
        offer("level", chat, "Announce progress", "Include the current level and points.", {
          message: "Level ${hype.level} · ${hype.progress} / ${hype.goal} points!",
        });
      if (
        ["channel.poll.end", "channel.prediction.end", "local.overlay.vote-closed"].includes(event)
      ) {
        const key = event.split(".")[1];
        const action = node("button", "quickAction");
        action.append(
          node("strong", "", "Announce the result"),
          node("span", "", "Include a fallback when there’s no winner."),
        );
        action.onclick = () =>
          flow.dispatchEvent(new CustomEvent("result-starter", { detail: key }));
        quick.prepend(action);
      }
      if (event === "channel.raid")
        offer(
          "raid",
          "twitch.action.shoutout",
          "Shout out the raider",
          "Use the incoming channel automatically.",
          { target: "raider" },
        );
      if (["channel.subscribe", "channel.follow", "channel.cheer"].includes(event))
        offer("thanks", chat, "Thank a viewer", "Include their name in your reply.", {
          message: "Thanks, ${sender}!",
        });
    }
    offer(
      "announcement",
      "twitch.action.announcement",
      "Post an announcement",
      "Highlight a message in chat.",
    );
  }
  function refresh() {
    for (const host of [flow, ...flow.querySelectorAll(".deckFlowBranch")]) decorateSequence(host);
    for (const card of flow.querySelectorAll(".deckStep:not(:has(> .foldStep))"))
      decorateCard(card);
    expand.hidden = flow.querySelectorAll(".deckStep").length < 2;
    if (!flow.contains(library)) {
      showPicker(flow);
      library.open = false;
    }
    const empty = !flow.querySelector(".deckStep");
    quick.hidden = !empty;
    suggestions.hidden = empty;
    flow.querySelector(":scope > .deckSequenceTools").before(quick);
    flow.querySelector(":scope > .deckSequenceTools > .deckFlowSelectTarget").textContent = empty
      ? "Browse all actions"
      : "+ Add action";
  }
  flow.addEventListener("ravelink-sequence-change", refresh);
  return {
    trigger,
    dismiss,
    reset() {
      dismiss();
      for (const el of [options, timer, limits, $("commandExtras")]) el.open = false;
      $("editorNotice").textContent = "";
    },
    ready() {
      describe();
    },
    added() {
      library.open = false;
    },
  };
};

window.automationConfirmation = ($, confirmation, task) => {
  let confirmAction = null;
  function confirm(title, text, action, proceed = "Delete") {
    $("confirmProceed").textContent = proceed;
    $("confirmTitle").textContent = title;
    $("confirmText").textContent = text;
    confirmAction = action;
    void confirmation.open();
  }
  $("confirmCancel").onclick = () => {
    $("confirm").close();
    confirmAction = null;
  };
  $("confirmProceed").onclick = () => {
    const action = confirmAction;
    $("confirm").close();
    confirmAction = null;
    if (action) void task(action);
  };
  $("confirm").addEventListener("close", () => {
    confirmAction = null;
  });
  return confirm;
};
