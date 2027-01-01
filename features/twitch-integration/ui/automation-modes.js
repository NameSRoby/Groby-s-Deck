/** Review saved mode changes and use the same controls as the deck. */
window.setupStreamModes = ({ $, node, start, call, catalog, review, inputFields }) => {
  const actionPrefix = "twitch.automation.group:";
  const create = node("button", "exampleLink", "Create stream mode");
  create.onclick = () => start("streamMode");
  $("triggerChooser").append(create);

  const setting = node("div", "wide");
  const check = node("input");
  check.id = "asStreamMode";
  check.type = "checkbox";
  const label = node("label", "check", "Use as a stream mode");
  label.prepend(check);
  setting.append(
    label,
    node(
      "small",
      "",
      "Use saved OBS controls that set source visibility, a filter, audio or the preview scene. Modes restore their changes when cleared.",
    ),
    node(
      "small",
      "",
      "To activate from OBS, create an OBS program scene event and add this mode as its action.",
    ),
  );
  $("eventField").after(setting);
  const sync = () => {
    setting.hidden = $("triggerType").value !== "group";
    if (inputFields) inputFields.hidden = setting.hidden || check.checked;
  };
  check.onchange = () => {
    sync();
    $("triggerType").dispatchEvent(new Event("change"));
  };

  const panel = node("details", "automationExamples");
  const summary = node("summary", "", "Stream modes");
  const choices = node("select");
  const picker = node("label", "", "Review saved mode");
  picker.append(choices);
  const steps = node("ol");
  steps.setAttribute("aria-label", "Planned changes");
  const toolbar = node("div", "toolbar");
  const edit = node("button", "", "Edit mode");
  const activate = node("button", "primary", "Activate mode");
  const clear = node("button", "", "Clear active mode");
  const feedback = node("p");
  feedback.setAttribute("role", "status");
  toolbar.append(edit, activate, clear);
  panel.append(summary, picker, steps, toolbar, feedback);
  $("automationList").before(panel);
  panel.hidden = true;

  let latest = {};
  let busy = false;
  const errors = {
    automation_mode_busy: "A stream mode is already changing. Try again when it finishes.",
    automation_mode_unavailable: "Enable the saved mode before activating it.",
    automation_mode_steps_invalid:
      "Use saved OBS controls that set a fixed value and can restore it.",
    control_deck_target_busy: "Another flow is using one of these OBS targets.",
    control_deck_action_unavailable: "One of the named OBS controls is unavailable.",
    control_deck_restore_failed:
      "OBS did not confirm restoration. Check the affected targets before switching.",
  };
  function showPlan() {
    const row = latest.rows?.find((item) => item.id === choices.value);
    const labels = new Map(catalog().map((action) => [action.id, action.label]));
    const flatten = (nodes, seen = new Set()) =>
      nodes.flatMap((step) => {
        if (step.type === "sequence") return flatten(step.steps, seen);
        if (step.actionId?.startsWith(actionPrefix)) {
          const id = step.actionId.slice(actionPrefix.length);
          const group = latest.rows?.find((item) => item.id === id);
          if (group?.enabled && !group.trigger.streamMode && !seen.has(id))
            return flatten(group.steps, new Set([...seen, id]));
        }
        const value = Number.isInteger(step.params?.level) ? " · " + step.params.level + "%" : "";
        return [(labels.get(step.actionId) || "Unavailable control") + value];
      });
    const plan = row ? flatten(row.steps, new Set([row.id])) : [];
    steps.replaceChildren(...plan.map((text) => node("li", "", text)));
    edit.disabled = !row || busy;
    activate.disabled =
      busy ||
      !row?.enabled ||
      latest.streamMode?.id === row.id ||
      ["applying", "restoring"].includes(latest.streamMode?.phase);
    clear.disabled = busy || latest.streamMode?.phase !== "active";
  }
  function status(snapshot) {
    latest = snapshot;
    const rows = (latest.rows || []).filter((row) => row.trigger.streamMode);
    const active = latest.streamMode;
    panel.hidden = !latest.connected || (!rows.length && !active);
    if (panel.hidden) {
      feedback.textContent = "";
      choices.replaceChildren();
      steps.replaceChildren();
      summary.textContent = "Stream modes";
      return;
    }
    summary.textContent = active
      ? `Stream modes · ${{ active: "Active", applying: "Applying", restoring: "Restoring" }[active.phase]} · ${active.name}`
      : "Stream modes";
    const value = choices.value;
    const options = rows.map((row) => new Option(row.name, row.id));
    if (
      options.length !== choices.length ||
      options.some(
        (option, index) =>
          option.value !== choices[index].value || option.text !== choices[index].text,
      )
    )
      choices.replaceChildren(...options);
    choices.value = rows.some((row) => row.id === value) ? value : active?.id || rows[0]?.id || "";
    showPlan();
  }
  async function change(operation, id) {
    busy = true;
    feedback.textContent = operation === "clear-mode" ? "Restoring…" : "Applying mode…";
    showPlan();
    try {
      const result = await call("control", { operation, id });
      if (result.rows) status(result);
      feedback.textContent = operation === "clear-mode" ? "Mode cleared." : "Mode activated.";
    } catch (error) {
      feedback.textContent = errors[error.message] || "The mode change could not be completed.";
    } finally {
      busy = false;
      showPlan();
    }
  }
  choices.onchange = showPlan;
  edit.onclick = () => review(choices.value);
  activate.onclick = () => change("activate-mode", choices.value);
  clear.onclick = () => change("clear-mode", latest.streamMode.id);
  return {
    open(row) {
      check.checked = row.trigger.streamMode === true;
      sync();
    },
    sync,
    trigger: () => (check.checked ? { streamMode: true, inputs: [] } : {}),
    status,
  };
};
