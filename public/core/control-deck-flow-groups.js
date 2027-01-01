/** Visible branches and groups use the same action editor as ordinary sequences. */
const el = (tag, css, text) => {
  const node = document.createElement(tag);
  if (css) node.className = css;
  if (text !== undefined) node.textContent = text;
  return node;
};
function choice(label, rows, value) {
  const field = el("label", "deckField"),
    select = el("select");
  select.setAttribute("aria-label", label);
  for (const [key, text] of rows) select.add(new Option(text, key));
  select.value = value;
  field.append(el("span", "", label), select);
  return { field, select };
}
const defaultRule = () => ({ actionId: "", field: "available", operator: "equals", value: true });
function button(text, click) {
  const control = el("button", "", text);
  control.type = "button";
  control.onclick = click;
  return control;
}
function supportsTrigger(action, trigger) {
  if (!action?.eventTriggers) return true;
  const event = trigger?.type === "event" ? trigger.event : trigger?.type;
  return action.eventTriggers.some((id) =>
    id.endsWith("*") ? event?.startsWith(id.slice(0, -1)) : id === event,
  );
}
export function conditionEditor(host, initial, catalog, trigger) {
  const source = choice("If this action", [], initial.actionId);
  function sources(selected) {
    source.select.replaceChildren();
    const groups = new Map();
    for (const action of catalog) {
      if (
        action.id === "deck.wait" ||
        (action.id !== selected && trigger && !supportsTrigger(action, trigger()))
      )
        continue;
      const name = action.group || "Actions";
      if (!groups.has(name)) {
        const group = el("optgroup");
        group.label = name;
        source.select.append(group);
        groups.set(name, group);
      }
      groups.get(name).append(new Option(action.label, action.id));
    }
    if (!catalog.some((a) => a.id === selected))
      source.select.add(
        new Option(selected ? "Missing action" : "Choose what to check…", selected),
      );
    source.select.value = selected;
  }
  sources(initial.actionId);
  const field = choice(
      "Check",
      [
        ["available", "Is available"],
        ["active", "Active / enabled"],
        ["muted", "Muted"],
        ["value", "Value / level"],
        ["status", "Status"],
      ],
      initial.field,
    ),
    operator = choice(
      "Comparison",
      [
        ["equals", "is"],
        ["not-equals", "is not"],
        ["greater", "is greater than"],
        ["less", "is less than"],
      ],
      initial.operator,
    ),
    value = el("input"),
    boolean = choice(
      "Expected state",
      [
        ["true", "Yes"],
        ["false", "No"],
      ],
      String(initial.value),
    ),
    valueField = el("label", "deckField"),
    statusChoice = choice("Expected state", [], "");
  value.setAttribute("aria-label", "Expected value");
  value.maxLength = 160;
  value.value = String(initial.value);
  valueField.append(el("span", "", "Expected value"), value);
  function sync() {
    const binary = ["available", "active", "muted"].includes(field.select.value);
    const knownStatus = field.select.value === "status" && statusChoice.select.options.length > 0;
    const pending = !source.select.value;
    host.classList.toggle("deckPendingCheck", pending);
    field.field.hidden = operator.field.hidden = pending;
    boolean.field.hidden = pending || !binary;
    statusChoice.field.hidden = pending || !knownStatus;
    valueField.hidden = pending || binary || knownStatus;
    value.type = field.select.value === "value" ? "number" : "text";
    value.step = "any";
    for (const option of operator.select.options)
      option.disabled =
        field.select.value !== "value" && ["greater", "less"].includes(option.value);
    if (field.select.value !== "value" && ["greater", "less"].includes(operator.select.value))
      operator.select.value = "equals";
  }
  field.select.onchange = sync;
  const help = el("p", "deckEditorHint");
  function supported(explicit = false, previous = initial.value) {
    const action = catalog.find((a) => a.id === source.select.value),
      state = action?.state,
      fields = action?.conditionFields || [];
    const has = {
      available: true,
      active:
        fields.includes("active") ||
        typeof state === "boolean" ||
        typeof state?.active === "boolean",
      muted: fields.includes("muted") || typeof state?.muted === "boolean",
      value:
        fields.includes("value") ||
        typeof state === "number" ||
        typeof (state?.value ?? state?.level) === "number",
      status:
        fields.includes("status") ||
        typeof state === "string" ||
        typeof (state?.status ?? state?.state ?? state?.tone) === "string",
    };
    const statuses = action?.conditionStatuses || [];
    statusChoice.select.replaceChildren(...statuses.map(([id, label]) => new Option(label, id)));
    if (!explicit && field.select.value === "status" && statuses.length) {
      if (!statuses.some(([id]) => id === previous))
        statusChoice.select.add(new Option(String(previous), String(previous)));
      statusChoice.select.value = String(previous);
    }
    for (const option of field.select.options) option.disabled = !has[option.value];
    if (explicit && fields.length === 1) field.select.value = fields[0];
    else if (explicit && !has[field.select.value]) field.select.value = "available";
    help.textContent = !source.select.value
      ? "Choose an action or device. Its available checks will appear here."
      : trigger && !supportsTrigger(action, trigger())
        ? "This check needs a different trigger. Choose a compatible check to use it here."
        : action?.conditionHint ||
          (Object.values(has).filter(Boolean).length === 1
            ? "This action currently reports availability only."
            : "Checks use the current state reported by this action.");
    sync();
  }
  source.select.onchange = () => supported(true);
  if (trigger) {
    host.dataset.deckConditionSource = "true";
    host.addEventListener("deck-trigger-change", () => {
      const previous = statusChoice.select.value;
      sources(source.select.value);
      supported(false, previous);
    });
  }
  supported();
  sync();
  host.append(
    source.field,
    field.field,
    operator.field,
    boolean.field,
    statusChoice.field,
    valueField,
    help,
  );
  return (validate = true) => {
    const binary = ["available", "active", "muted"].includes(field.select.value);
    const input = statusChoice.field.hidden ? value : statusChoice.select;
    if (
      validate &&
      (!source.select.value || (!binary && (!input.value.trim() || !input.reportValidity())))
    )
      throw Error("Complete the condition.");
    return {
      actionId: source.select.value,
      field: field.select.value,
      operator: operator.select.value,
      value: binary
        ? boolean.select.value === "true"
        : field.select.value === "value"
          ? Number(input.value)
          : input.value,
    };
  };
}
function conditionTree(host, initial, catalog, trigger, depth = 0) {
  let rule = initial;
  let read;
  function draw() {
    host.replaceChildren();
    const type = choice(
      "Match",
      [
        ["single", "One condition"],
        ["all", "All conditions"],
        ["any", "Any condition"],
      ].slice(0, depth >= 6 ? 1 : 3),
      rule.match || "single",
    );
    host.append(type.field);
    type.select.onchange = () => {
      const current = read(false);
      const match = type.select.value;
      if (match === "single") {
        let first = current;
        while (first.conditions) first = first.conditions[0];
        rule = first;
      } else rule = { match, conditions: current.conditions || [current] };
      draw();
    };
    if (!rule.match) {
      const fields = el("div", "deckConditionFields");
      fields.style.display = "contents";
      host.append(fields);
      read = conditionEditor(fields, rule, catalog, trigger);
      return;
    }
    const group = rule;
    const readers = group.conditions.map((child, index) => {
      const region = el("fieldset", "deckFlowBranch");
      const fields = el("div", "deckFlowCondition");
      region.append(el("legend", "", "Condition " + (index + 1)), fields);
      const remove = button("Remove condition", () => {
        rule = read(false);
        rule.conditions.splice(index, 1);
        draw();
      });
      remove.disabled = group.conditions.length < 2;
      region.append(remove);
      host.append(region);
      return conditionTree(fields, child, catalog, trigger, depth + 1);
    });
    const add = button("+ Add condition", () => {
      rule = read(false);
      rule.conditions.push(defaultRule());
      draw();
    });
    add.disabled = group.conditions.length >= 8;
    host.append(add);
    read = (validate) => ({
      match: group.match,
      conditions: readers.map((get) => get(validate)),
    });
  }
  draw();
  return (validate) => read(validate);
}
export function buildFlowGroup(
  card,
  node,
  { catalog, sendKey, build, depth, shared, parallel, trigger, durationField },
) {
  const branch = (label, steps, inParallel = parallel, together = false, extra = {}) => {
    const region = el("section", "deckFlowBranch");
    region.setAttribute("aria-label", label);
    card.append(region);
    const editor = build(region, label, steps, catalog, sendKey, {
      depth: depth + 1,
      shared,
      inParallel,
      parallel: together,
      trigger,
      ...extra,
    });
    return editor;
  };
  if (node.type === "if") {
    const fields = el("div", "deckFlowCondition");
    card.append(fields);
    const condition = conditionTree(fields, node.condition, catalog, trigger),
      yes = branch("Then", node.then),
      no = branch("Otherwise", node.else);
    card.append(
      el(
        "p",
        "deckEditorHint",
        "If an unavailable state leaves the result undecided, the flow stops.",
      ),
    );
    return (validate) => {
      const then = yes.read(validate),
        otherwise = no.read(validate);
      if (validate && !then.length && !otherwise.length)
        throw Error("Add an action to Then or Otherwise.");
      return { type: "if", condition: condition(validate), then, else: otherwise };
    };
  }
  if (node.type === "wait-until") {
    const fields = el("div", "deckFlowCondition");
    const timeout = durationField(node.timeoutMs, "Timeout");
    const mode = choice(
      "Continue when",
      [
        ["current", "The condition is true, including now"],
        ["next", "The condition changes from false to true"],
      ],
      node.mode || "current",
    );
    card.append(fields, mode.field, timeout.field);
    const condition = conditionTree(fields, node.condition, catalog, trigger);
    const otherwise = branch("On timeout", node.otherwise);
    card.append(el("p", "deckEditorHint", "The flow stops on timeout if this branch is empty."));
    return (validate) => ({
      type: "wait-until",
      condition: condition(validate),
      mode: mode.select.value,
      timeoutMs: timeout.read(validate),
      otherwise: otherwise.read(validate),
    });
  }
  if (node.type === "parallel") {
    card.append(
      el(
        "p",
        "deckEditorHint",
        "Start these steps together. Continue after all finish. A failure stops the group; completed actions are not undone.",
      ),
    );
    const editor = branch("Together", node.steps, true, true);
    return (validate) => {
      const steps = editor.read(validate);
      if (validate && !steps.length) throw Error("Add actions to the Together block.");
      return { type: "parallel", steps };
    };
  }
  if (node.type === "random") {
    card.append(
      el(
        "p",
        "deckEditorHint",
        "Each press runs one choice. Use an In order group for a choice with several actions.",
      ),
    );
    const mode = choice(
      "Choice method",
      [
        ["uniform", "Equal chances"],
        ["weighted", "Weighted chances"],
        ["shuffle", "Shuffle without repeats"],
      ],
      node.mode || "uniform",
    );
    card.append(mode.field);
    const editor = branch("Choices", node.steps, parallel, false, {
      weights: node.weights || node.steps.map(() => 1),
      showWeights: () => mode.select.value === "weighted",
    });
    mode.select.onchange = editor.refreshWeights;
    return (validate) => {
      const steps = editor.read(validate);
      if (validate && steps.length < 2) throw Error("Add at least two choices to Pick one.");
      const choiceMode = mode.select.value;
      return {
        type: "random",
        steps,
        ...(choiceMode !== "uniform" ? { mode: choiceMode } : {}),
        ...(choiceMode === "weighted" ? { weights: editor.readWeights(validate) } : {}),
      };
    };
  }
  if (node.type === "sequence") {
    const editor = branch("In order", node.steps);
    return (validate) => {
      const steps = editor.read(validate);
      if (validate && !steps.length) throw Error("Add actions to the In order block.");
      return { type: "sequence", steps };
    };
  }
  const field = el("label", "deckField"),
    count = el("input");
  count.type = "number";
  count.min = 1;
  count.max = 1000;
  count.step = 1;
  count.value = node.count;
  count.setAttribute("aria-label", "Repeat block count");
  field.append(el("span", "", "Repeat this block"), count);
  card.append(field);
  const editor = branch("Repeat actions", node.steps);
  return (validate) => {
    if (validate && !count.reportValidity()) throw Error("Choose 1–1,000 repetitions.");
    const steps = editor.read(validate);
    if (validate && !steps.length) throw Error("Add actions to the Repeat block.");
    return { type: "repeat", count: Number(count.value), steps };
  };
}
