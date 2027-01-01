/** Review portable automation recipes and choose destination resources. */
(() => {
  const {
    exportRecipe,
    readRecipe,
    importRecipe,
    actionFamilies,
    property,
    eligible,
    safeActions: actions,
  } = window.GrobyAutomationRecipes;
  function setupAutomationRecipes({ $, node, catalog, plan, open, getTriggerChoices = () => [] }) {
    function panel(mode) {
      $("automationRecipePanel")?.remove();
      const host = node("section", "commandEditorSection");
      host.id = "automationRecipePanel";
      host.setAttribute(
        "aria-label",
        mode === "import" ? "Import automation recipe" : "Export automation recipe",
      );
      const source = node("textarea"),
        feedback = node("p"),
        mappings = node("div"),
        footer = node("div", "toolbar");
      const close = node("button", "", "Close"),
        review = node("button", "", "Review recipe");
      const use = node("button", "primary", "Open paused draft");
      source.rows = 7;
      source.setAttribute("aria-label", "Automation recipe JSON");
      feedback.setAttribute("role", "status");
      close.onclick = () => host.remove();
      host.append(
        node("strong", "", host.getAttribute("aria-label")),
        source,
        feedback,
        mappings,
        footer,
      );
      footer.append(close);
      if (mode === "export") {
        source.readOnly = true;
        try {
          source.value = exportRecipe(plan());
          feedback.textContent = "Copy the recipe JSON. Review authored text before sharing.";
        } catch (error) {
          feedback.textContent = error.message;
        }
      } else {
        let selections = {};
        let reviewed = "";
        use.hidden = true;
        footer.append(review, use);
        source.oninput = () => {
          use.hidden = true;
          mappings.replaceChildren();
          feedback.textContent = "";
        };
        review.onclick = () => {
          try {
            const data = readRecipe(source.value),
              entries = catalog();
            selections = {};
            const draft = importRecipe(source.value, selections, entries);
            reviewed = source.value;
            feedback.textContent =
              draft.name +
              " · " +
              draft.trigger.type +
              " · " +
              data.bindings.length +
              " local bindings. Review permissions and actions before enabling the draft.";
            if (draft.trigger.type === "reward")
              feedback.textContent += " Choose a reward in the draft.";
            mappings.replaceChildren();
            const actionsToCheck = new Map();
            function checkSteps(steps) {
              for (const step of steps) {
                if (actions.has(step.actionId)) {
                  const action = entries.find((item) => item.id === step.actionId);
                  if (action?.available === false) {
                    actionsToCheck.set(
                      action.label,
                      action.state?.text || action.unavailableReason || "Unavailable",
                    );
                  } else if (
                    action?.requiresLive ||
                    step.actionId === "twitch.action.channel-info"
                  ) {
                    actionsToCheck.set(
                      action.label,
                      action.requiresLive
                        ? "Requires a live broadcast"
                        : "Changes your stream information",
                    );
                  }
                }
                for (const key of ["steps", "then", "else", "otherwise"]) {
                  if (step[key]) checkSteps(step[key]);
                }
              }
            }
            checkSteps(draft.steps);
            if (actionsToCheck.size) {
              const checks = node("ul");
              for (const [label, detail] of actionsToCheck)
                checks.append(node("li", "", label + " · " + detail));
              mappings.append(checks);
            }
            data.bindings.forEach((binding, index) => {
              const {
                kind,
                family: prefix,
                actionId,
                key,
                field,
                event,
                source: localSource,
              } = binding;
              const cap = actionFamilies.find(([match]) => match === prefix)?.[1];
              const spec = property(entries, actionId, key);
              const values = key === "outputs" ? spec?.items?.enum : spec?.enum;
              const triggerChoices =
                kind === "trigger" ? getTriggerChoices(event, localSource) : [];
              const label = node(
                "label",
                "",
                index +
                  1 +
                  ". " +
                  (cap || spec?.title || key || (kind === "trigger" ? "Trigger target" : kind)),
              );
              let input;
              if (kind === "action" || kind === "condition" || values || triggerChoices.length) {
                input = node("select");
                input.add(new Option("Choose a destination…", ""));
                const choices = values
                  ? values
                      .filter((value) => value !== "")
                      .map((value) => [spec.enumNames?.[value] || value, value])
                  : triggerChoices.length
                    ? triggerChoices.map(({ label, value }) => [label, value])
                    : entries
                        .filter((item) => eligible(item, kind, prefix, field))
                        .map((item) => [item.label, item.id]);
                choices.forEach(([label, value]) => input.add(new Option(label, value)));
                if (!choices.length) input.add(new Option("No destinations available", ""));
              } else {
                input = node("input");
                input.maxLength = 320;
              }
              input.oninput = () => {
                if (input.value) selections[index] = input.value;
                else delete selections[index];
              };
              label.append(input);
              mappings.append(label);
            });
            use.hidden = false;
          } catch (error) {
            use.hidden = true;
            feedback.textContent = error.message;
          }
        };
        use.onclick = () => {
          try {
            if (source.value !== reviewed) throw Error("Review the changed recipe first.");
            open(importRecipe(source.value, selections, catalog()));
            host.remove();
          } catch (error) {
            feedback.textContent = error.message;
          }
        };
      }
      const target = mode === "export" ? $("flowArea") : $("automationList");
      target.before(host);
      source.focus();
      if (mode === "export") source.select();
    }
    const load = node("button", "exampleLink", "Import recipe");
    load.onclick = () => panel("import");
    $("triggerChooser").append(load);
    const save = node("button", "", "Export recipe");
    save.onclick = () => panel("export");
    $("flowArea").querySelector(".flowHeading")?.append(save);
  }

  window.setupAutomationRecipes = setupAutomationRecipes;
})();
