/** Keep message inserts synchronized with the trigger without rewriting saved steps. */
/* exported installTwitchEventFields */
function installTwitchEventFields({ $, node, catalog }) {
  const flow = $("flow"),
    eventType = $("eventType");
  function trigger() {
    return $("triggerType").value === "event" ? eventType.value : $("triggerType").value;
  }
  function controls() {
    if (!$("pollMode")) {
      const field = node("label", "", "Run on");
      const select = node("select", "");
      select.id = "pollMode";
      select.add(new Option("Once per poll", "result"));
      select.add(new Option("Every update, including archive", "lifecycle"));
      field.append(select);
      $("eventField").after(field);
    }
    $("pollMode").closest("label").hidden = trigger() !== "channel.poll.end";
  }
  function decorate() {
    const source = typeof catalog === "function" ? catalog() : catalog;
    const fields = (source || []).filter(
      (item) => item.id.startsWith("twitch.event.") && item.template,
    );
    const current = trigger();
    const available = fields.filter((item) =>
      item.eventTriggers.some((value) =>
        value.endsWith("*") ? current.startsWith(value.slice(0, -1)) : current === value,
      ),
    );
    for (const card of flow.querySelectorAll(".deckStep")) {
      const params = card.querySelector(":scope > .deckStepParameters");
      const input = params?.querySelector("[data-deck-parameter=message]");
      const shortcuts = params?.querySelector(".messageShortcuts");
      if (!input || !shortcuts) continue;
      const signature = available.map((item) => item.id).join(" ");
      let options = shortcuts.querySelector(".eventMessageFields");
      if (!options || options.dataset.fields !== signature) {
        options?.remove();
        options = node("span", "eventMessageFields");
        options.dataset.fields = signature;
        if (available.length) {
          const field = node("select", "");
          field.setAttribute("aria-label", "Insert event field");
          field.add(new Option("Insert event field…", ""));
          for (const item of available)
            if (!shortcuts.querySelector('[data-insert="' + item.id.slice(13) + '"]'))
              field.add(new Option(item.label, item.id.slice(13)));
          field.hidden = field.options.length < 2;
          field.onchange = () => {
            if (!field.value) return;
            input.setRangeText(
              "${" + field.value + "}",
              input.selectionStart,
              input.selectionEnd,
              "end",
            );
            input.dispatchEvent(new Event("input", { bubbles: true }));
            field.value = "";
            input.focus();
          };
          options.append(field);
        }
        shortcuts.append(options);
      }
      const incompatible = fields.filter(
        (item) => !available.includes(item) && input.value.includes("${" + item.id.slice(13) + "}"),
      );
      const message = incompatible.length
        ? "Unavailable for this trigger: " + incompatible.map((item) => item.label).join(", ")
        : "";
      let warning = params.querySelector(".eventFieldsWarning");
      if (message && !warning) {
        warning = node("p", "deckEditorHint unavailable eventFieldsWarning");
        warning.setAttribute("role", "status");
        shortcuts.after(warning);
      }
      if (!message) warning?.remove();
      else if (warning.textContent !== message) warning.textContent = message;
    }
  }
  controls();
  if (!flow.twitchEventFieldsUpdate) {
    flow.twitchEventFieldsUpdate = decorate;
    flow.addEventListener("input", () => flow.twitchEventFieldsUpdate());
    new MutationObserver(() => flow.twitchEventFieldsUpdate()).observe(flow, {
      childList: true,
      subtree: true,
    });
  }
  flow.twitchEventFieldsUpdate = decorate;
  decorate();
}
