/** Serialized into the automation frame. Read the draft locally without sending its values. */
module.exports = function guideAutomation(find, seen) {
  if (find("#triggerChooser"))
    return ["#triggerChooser .triggerCard", "Choose what starts the automation"];
  if (!find("#editor")) {
    if (find(".automationExamples[open] #commandExamples"))
      return ["#commandExamples", "Choose an example to edit"];
    return seen.has("save") ? undefined : ["#newAutomation", "Create an automation"];
  }
  if (find(".automationLab"))
    return find(".labTrace li")
      ? [".automationLab .toolbar button", "Review the result, then close the test"]
      : [".automationLab .primary", "Run a simulation with sample data"];
  const chat = find("#command");
  if (chat && (!chat.value.trim() || !chat.validity.valid))
    return [chat, "Enter a command such as !rules"];
  const name = find("#name");
  if (name?.required && !name.value.trim()) return [name, "Name this automation"];
  if (find("#cost:invalid")) return ["#cost", "Set the points cost"];
  if (find("#flow .library[open]"))
    return find("#actionChoice")?.value
      ? ["#addAction", "Add the selected action"]
      : ["#search", "Search for an action or choose a suggestion"];
  if (find("#flowArea") && !find("#flow .deckStep"))
    return [
      "#flow [data-starter],#flow > .deckSequenceTools > .deckFlowSelectTarget",
      "Choose a suggestion or browse all actions",
    ];
  const message = Array.from(document.querySelectorAll("#flow [data-deck-parameter=message]")).find(
    (el) => el.getClientRects().length && !el.value.trim(),
  );
  if (message) return [message, "Write the message your bot will post"];
  const branch = find(
    "#flow [data-step-kind=if]:not(:has(.deckFlowBranch .deckStep)) .deckFlowBranch .deckFlowSelectTarget",
  );
  if (branch) return [branch, "Choose an action for either path"];
  const invalid = find("#editor :is(input,select,textarea):invalid");
  if (invalid) return [invalid, "Complete this setting"];
  if (find("#editorNotice.bad")) return ["#editorNotice", "Check this message before saving"];
  if (find("#editor .toolbar:has(#save:disabled)"))
    return [
      "#editor .toolbar:has(#save:disabled)",
      "Saving requires a Twitch connection. Check the Connection step.",
    ];
  return [
    "#save",
    find("#pauseDraft:checked")
      ? "Save paused, then enable it when ready"
      : chat
        ? "Check Access and try Test flow before saving"
        : "Try Test flow to check the trigger and actions before saving",
  ];
};
