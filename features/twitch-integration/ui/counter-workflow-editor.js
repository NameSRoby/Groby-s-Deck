/* exported createCounterWorkflowEditor */
function createCounterWorkflowEditor($, { call, current, onApplied }) {
  const form = $("counterWorkflowForm"),
    list = $("counterWorkflowRows"),
    preset = $("counterWorkflowPreset"),
    preview = $("counterWorkflowPreview"),
    apply = $("counterWorkflowApply"),
    status = $("counterWorkflowStatus"),
    add = $("counterWorkflowAdd"),
    details = $("counterWorkflow"),
    destinations = $("counterWorkflowDestinations"),
    buttonCounter = $("counterWorkflowButtonCounter");
  let definitions = {},
    saved = [],
    pending = null,
    busy = false,
    reviewedCounters = [],
    reviewedTimer;
  const link = (target, workflow) =>
    parent.postMessage(
      {
        channel: "ravelink-feature-ui-v1",
        type: "setup-link",
        destination: target,
        workflow,
      },
      "*",
    );
  $("counterWorkflowOverlay").onclick = () =>
    link("overlays", {
      counters: reviewedCounters.map(({ key, label }) => ({ key, label })),
      separate: $("counterWorkflowWidgetLayout").value === "separate",
      ...(reviewedTimer && $("counterWorkflowIncludeTimer").checked
        ? { timer: reviewedTimer }
        : {}),
    });
  $("counterWorkflowDeck").onclick = () =>
    link("deck", {
      key: buttonCounter.value,
      operation: $("counterWorkflowButtonOperation").value,
    });
  function showDestinations(counters, actions = []) {
    reviewedCounters = counters;
    const timer = actions.find(({ trigger }) => trigger.type === "timer");
    reviewedTimer = timer ? { id: timer.id, name: timer.existing || timer.name } : undefined;
    $("counterWorkflowTimerOption").hidden = !reviewedTimer;
    $("counterWorkflowIncludeTimer").checked = false;
    buttonCounter.replaceChildren(...counters.map(({ key, label }) => new Option(label, key)));
    destinations.hidden = !counters.length;
  }
  function invalidate() {
    pending = null;
    preview.hidden = apply.hidden = true;
    showDestinations([]);
    status.textContent = "";
  }
  function addRow(key = "", label = "", suffix = "") {
    const row = document.createElement("div");
    row.className = "fields counterWorkflowRow";
    for (const [field, title, value, maxLength, pattern] of [
      ["label", "Display label", label, 32, ""],
      ["key", "Counter name", key, 64, "[a-z0-9][a-z0-9 _\\-]{0,63}"],
      ["command", "Command ending", suffix, 17, "[a-z0-9][a-z0-9_]{0,16}"],
    ]) {
      const wrapper = document.createElement("label"),
        input = document.createElement("input");
      input.dataset.counterField = field;
      input.required = true;
      input.value = value;
      input.maxLength = maxLength;
      if (pattern) input.pattern = pattern;
      if (field === "key") input.setAttribute("list", "counterWorkflowSavedKeys");
      wrapper.append(title, input);
      row.append(wrapper);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove counter";
    remove.onclick = () => {
      if (list.childElementCount === 1) return;
      row.remove();
      add.disabled = false;
      invalidate();
    };
    row.append(remove);
    list.append(row);
    add.disabled = list.childElementCount >= 6;
  }
  function load() {
    invalidate();
    list.replaceChildren();
    for (const [key, label, suffix] of definitions[preset.value]?.counters || []) {
      const existing =
        saved.find((row) => row.command === "!add" + suffix) ||
        (preset.value === "record" ? saved.find((row) => row.command === "!" + suffix) : null);
      addRow(existing?.key || key, label, suffix);
    }
  }
  preset.onchange = load;
  form.oninput = (event) => {
    if (!destinations.contains(event.target)) invalidate();
  };
  add.onclick = () => {
    addRow();
    invalidate();
  };
  function payload() {
    return {
      revision: current().revision,
      preset: preset.value,
      prefix: $("counterWorkflowPrefix").value,
      summary: $("counterWorkflowSummary").value,
      recapMinutes: Number($("counterWorkflowRecap").value),
      enabled: $("counterWorkflowEnable").checked,
      counters: [...list.children].map((row) =>
        Object.fromEntries(
          [...row.querySelectorAll("input")].map((input) => [
            input.dataset.counterField,
            input.value,
          ]),
        ),
      ),
    };
  }
  function present(result) {
    preview.replaceChildren(
      ...result.actions.map(({ name, trigger, role, existing, conflict }) => {
        const row = document.createElement("li");
        const triggerLabel =
          trigger.command || "Every " + trigger.intervalMs / 60000 + " minutes while live";
        const reset = !existing && role === "broadcaster" && trigger.command ? " confirm" : "";
        row.textContent =
          triggerLabel +
          reset +
          " · " +
          (existing
            ? (conflict ? "Already used: " : "Keep existing: ") + existing
            : name + " · " + role);
        return row;
      }),
    );
    preview.hidden = false;
  }
  const review = $("counterWorkflowReview");
  form.addEventListener("keydown", (event) => {
    if (
      event.key !== "Enter" ||
      event.isComposing ||
      !event.target.matches("input:not([type=checkbox])")
    )
      return;
    event.preventDefault();
    review.click();
  });
  review.onclick = async () => {
    if (busy || !form.reportValidity()) return;
    invalidate();
    const input = payload();
    busy = true;
    try {
      const result = await call("counter-workflow", { ...input, apply: false });
      if (JSON.stringify(input) !== JSON.stringify(payload())) return;
      present(result);
      if (result.actions.some((row) => row.conflict)) {
        status.textContent =
          "An existing trigger uses different counters. Choose its counter name, use a command prefix, or change the summary command.";
        return;
      }
      pending = { ...input, reviewToken: result.reviewToken };
      apply.hidden = !result.actions.some((row) => !row.existing);
      if (apply.hidden) showDestinations(result.counters, result.actions);
      status.textContent = apply.hidden
        ? "This workflow is already set up."
        : "Review the commands, roles and any existing triggers before creating.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
    }
  };
  apply.onclick = async () => {
    if (busy || !pending) return;
    busy = true;
    const input = pending;
    try {
      const result = await call("counter-workflow", { ...input, apply: true });
      await onApplied();
      present(result);
      pending = null;
      apply.hidden = true;
      showDestinations(result.counters, result.actions);
      status.textContent = "Workflow saved. Draft the widgets or a deck button below.";
    } catch (error) {
      pending = null;
      apply.hidden = true;
      status.textContent = error.message;
    } finally {
      busy = false;
    }
  };
  return {
    configure(choices, connected) {
      const first = !preset.options.length;
      definitions = choices.counterPresets || {};
      saved = choices.counters || [];
      details.hidden = !connected || !Object.keys(definitions).length;
      $("counterWorkflowSavedKeys").replaceChildren(
        ...saved.map(({ key, label }) => new Option(label, key)),
      );
      if (first) {
        preset.replaceChildren(
          ...Object.entries(definitions).map(([id, row]) => new Option(row.name, id)),
        );
        load();
      }
    },
    available: () => !details.hidden,
    suggest(command, steps) {
      if (details.hidden) return;
      const source = steps.map((step) => step.params?.message || "").join("\n");
      const reference = (
        /\$\{count([a-z0-9][a-z0-9 _-]{0,63})\}/i.exec(source)?.[1] ||
        /\$\{addcount\s+(?:"([a-z0-9][a-z0-9 _-]{0,63})"|([a-z0-9][a-z0-9_-]{0,63}))\s+1\}/i
          .exec(source)
          ?.slice(1)
          .find(Boolean)
      )
        ?.trim()
        .toLowerCase();
      if (!reference) {
        details.open = true;
        status.textContent = "Choose a counter or select a workflow to start from.";
        details.scrollIntoView({ block: "start" });
        return;
      }
      const suffix =
        /^!(win|loss)$/i.exec(command)?.[1] ||
        /^!add([a-z0-9][a-z0-9_]{0,16})$/i.exec(command)?.[1] ||
        reference.replace(/[^a-z0-9_]/g, "").slice(0, 17);
      if (!suffix) return;
      preset.value = ["win", "loss"].includes(suffix) ? "record" : "custom";
      load();
      if (preset.value === "record") {
        const row = [...list.children].find(
          (item) => item.querySelector('[data-counter-field="command"]').value === suffix,
        );
        row.querySelector('[data-counter-field="key"]').value = reference;
      } else {
        list.replaceChildren();
        addRow(reference, reference, suffix);
      }
      details.open = true;
      details.scrollIntoView({ block: "start" });
      preset.focus({ preventScroll: true });
    },
  };
}
