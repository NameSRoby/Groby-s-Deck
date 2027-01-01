/** Settings shared by the cross-feature event trigger options. */
window.setupLocalOptions = ({ $, node, getChoices = () => [] }) => {
  const panel = node("div", "fields"),
    key = node("input"),
    keyLabel = node("label"),
    keyName = node("span"),
    choices = node("datalist"),
    exclusions = node("input"),
    exclusionLabel = node("label", "", "Excluded Twitch account IDs"),
    source = node("select"),
    sourceLabel = node("label", "", "Track"),
    threshold = node("input"),
    thresholdLabel = node("label", "", "Crosses"),
    reset = node("select"),
    resetLabel = node("label", "", "Rearm");
  const addOptions = (select, values) => {
    for (const [value, label] of values) {
      const option = node("option", "", label);
      option.value = value;
      select.append(option);
    }
  };
  choices.id = "localTriggerChoices";
  key.setAttribute("list", choices.id);
  key.maxLength = 256;
  exclusions.placeholder = "Separate IDs with commas";
  exclusions.maxLength = 4096;
  threshold.type = "number";
  threshold.step = "any";
  threshold.min = "-1000000000";
  threshold.max = "1000000000";
  addOptions(source, [
    ["counter", "Saved counter"],
    ["goal", "Overlay goal"],
  ]);
  addOptions(reset, [
    ["below", "When the value falls below the threshold"],
    ["explicit", "When the value is reset"],
    ["stream", "On a new stream"],
  ]);
  keyLabel.append(keyName, key);
  exclusionLabel.append(exclusions);
  sourceLabel.append(source);
  thresholdLabel.append(threshold);
  resetLabel.append(reset);
  panel.append(sourceLabel, keyLabel, choices, thresholdLabel, resetLabel, exclusionLabel);
  $("eventField").after(panel);
  const eventType = () => ($("triggerType").value === "event" ? $("eventType").value : "");
  let prior = "";
  function sync() {
    const event = eventType();
    if (event !== prior) {
      key.value = "";
      exclusions.value = "";
      source.value = "counter";
      threshold.value = "50";
      reset.value = "below";
      prior = event;
    }
    const scene = event.startsWith("local.obs.");
    const overlay = event.startsWith("local.overlay.");
    const milestone = event === "local.milestone.crossed";
    const first = event === "local.chat.first-observed";
    panel.hidden = !(scene || overlay || milestone || first);
    keyLabel.hidden = !(scene || overlay || milestone);
    sourceLabel.hidden = thresholdLabel.hidden = resetLabel.hidden = !milestone;
    exclusionLabel.hidden = !first;
    keyName.textContent = scene ? "Program scene" : overlay ? "Overlay game" : "Saved name";
    key.placeholder = scene ? "Any scene" : overlay ? "Any game" : "Enter a saved name";
    key.required = milestone;
    threshold.required = milestone;
    choices.replaceChildren();
    for (const { value, label } of getChoices(event, source.value)) {
      const option = node("option");
      option.value = value;
      option.label = label;
      choices.append(option);
    }
  }
  source.onchange = sync;
  sync();
  return {
    sync,
    open(trigger) {
      sync();
      key.value = trigger.localKey || "";
      exclusions.value = (trigger.excludedAccounts || []).join(", ");
      source.value = trigger.localSource || "counter";
      threshold.value = trigger.threshold ?? 50;
      reset.value = trigger.reset || "below";
      sync();
    },
    read() {
      const event = eventType();
      if (event === "local.milestone.crossed")
        return {
          localSource: source.value,
          localKey: key.value.trim(),
          threshold: threshold.valueAsNumber,
          reset: reset.value,
        };
      if (event === "local.chat.first-observed")
        return { excludedAccounts: exclusions.value.split(/[,\s]+/).filter(Boolean) };
      if (event.startsWith("local.obs.") || event.startsWith("local.overlay."))
        return { localKey: key.value.trim() };
      return {};
    },
  };
};
