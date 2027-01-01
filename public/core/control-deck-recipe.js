import {
  MAX_BYTES,
  ownRecord,
  exportButtonRecipe,
  parseButtonRecipe,
  buildButtonDraft,
} from "./control-deck-recipe-data.js";
export function buttonRecipeTools({ catalog = [], pages = [], read, apply } = {}) {
  if (typeof read !== "function" || typeof apply !== "function")
    throw Error("Button recipe tools need read and apply callbacks.");
  const details = document.createElement("details");
  details.className = "deckRecipeTools";
  const summary = document.createElement("summary");
  summary.textContent = "Button recipe";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const exportButton = document.createElement("button");
  exportButton.type = "button";
  exportButton.textContent = "Export current draft";
  exportButton.onclick = () => {
    try {
      const blob = new Blob([exportButtonRecipe(read(), catalog)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob),
        link = document.createElement("a");
      link.href = url;
      link.download = "button-recipe.json";
      link.click();
      URL.revokeObjectURL(url);
      status.textContent = "Portable recipe exported.";
    } catch (error) {
      status.textContent = error.message;
    }
  };
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".json,application/json";
  file.setAttribute("aria-label", "Import button recipe");
  const review = document.createElement("section");
  review.hidden = true;
  const preview = document.createElement("pre");
  preview.setAttribute("aria-label", "Imported button data");
  const summaryText = document.createElement("p");
  summaryText.className = "deckFieldHelp";
  const rawDetails = document.createElement("details"),
    rawSummary = document.createElement("summary");
  rawSummary.textContent = "Review button data";
  rawDetails.append(rawSummary, preview);
  const mapBox = document.createElement("div");
  const open = document.createElement("button");
  open.type = "button";
  open.textContent = "Open as new draft";
  open.disabled = true;
  let recipe = null,
    mapping = {},
    resourceMapping = {};
  let generation = 0;
  file.onchange = async () => {
    const token = ++generation;
    review.hidden = true;
    open.disabled = true;
    mapBox.replaceChildren();
    mapping = {};
    resourceMapping = {};
    const chosen = file.files?.[0];
    if (!chosen) return;
    try {
      if (chosen.size > MAX_BYTES) throw Error("Recipe file is too large.");
      const text = await chosen.text();
      if (token !== generation) return;
      recipe = parseButtonRecipe(text);
      for (const sourceId of recipe.requiredActions) {
        const label = document.createElement("label"),
          select = document.createElement("select");
        const hint = recipe.actionHints?.find((item) => item.ref === sourceId);
        select.setAttribute("aria-label", "Map action " + (hint?.hint || "button action"));
        select.add(new Option("Choose local destination…", ""));
        for (const action of catalog)
          if (action?.id)
            select.add(
              new Option(
                (action.group ? action.group + " · " : "") + (action.label || action.id),
                action.id,
              ),
            );
        if (
          /^[a-z][a-z0-9.-]{2,100}$/i.test(hint?.builtinActionId || "") &&
          catalog.some((action) => action.id === hint.builtinActionId)
        )
          select.value = hint.builtinActionId;
        mapping[sourceId] = select.value;
        select.onchange = () => {
          mapping[sourceId] = select.value;
          update();
        };
        label.append(document.createTextNode((hint?.hint || "Button action") + " → "), select);
        mapBox.append(label);
      }
      if (recipe.button.kind === "folder") {
        const label = document.createElement("label"),
          select = document.createElement("select");
        select.setAttribute("aria-label", "Choose local page for folder");
        select.add(new Option("Choose local page…", ""));
        for (const page of pages)
          if (page?.id) select.add(new Option(page.name || page.id, page.id));
        select.onchange = () => {
          mapping.$page = select.value;
          update();
        };
        label.append("Folder destination → ", select);
        mapBox.append(label);
      }
      const sourceSteps = [];
      const collect = (steps) => {
        for (const step of steps || []) {
          if (step.actionId && ownRecord(step.params)) sourceSteps.push(step);
          for (const key of ["steps", "then", "else", "otherwise"])
            if (Array.isArray(step[key])) collect(step[key]);
        }
      };
      collect(recipe.button.steps);
      collect(recipe.button.alternateSteps);
      collect(recipe.button.holdSteps);
      const slots = new Set();
      for (const step of sourceSteps)
        for (const [key, value] of Object.entries(step.params)) {
          const label = document.createElement("label"),
            select = document.createElement("select");
          const slot = JSON.stringify([step.actionId, key, value]);
          if (slots.has(slot)) continue;
          slots.add(slot);
          select.dataset.recipeResource = slot;
          select.setAttribute("aria-label", "Map resource " + key);
          select.add(new Option("Choose local " + key + "…", ""));
          select.onchange = () => {
            if (select.value) resourceMapping[slot] = JSON.parse(select.value);
            else delete resourceMapping[slot];
            update();
          };
          label.dataset.recipeResourceRow = slot;
          label.append(document.createTextNode("Resource " + key + " → "), select);
          mapBox.append(label);
        }
      summaryText.textContent =
        recipe.button.title +
        " · " +
        recipe.button.kind +
        " · " +
        recipe.requiredActions.length +
        " action reference(s). Review the mapping and draft data below.";
      preview.textContent = JSON.stringify(
        {
          title: recipe.button.title,
          kind: recipe.button.kind,
          actionReferences: recipe.actionHints?.map((item) => item.hint) || recipe.requiredActions,
        },
        null,
        2,
      );
      review.hidden = false;
      status.textContent =
        "Review the action destinations and button details before opening the draft.";
      update();
    } catch (error) {
      status.textContent = error.message;
    }
  };
  function update() {
    if (!recipe) return;
    for (const select of mapBox.querySelectorAll("select[data-recipe-resource]")) {
      const slot = select.dataset.recipeResource;
      const [sourceId, key, raw] = JSON.parse(slot);
      const target = catalog.find((item) => item.id === mapping[sourceId]);
      const choices = target?.parameters?.properties?.[key]?.enum;
      const needsMapping =
        Array.isArray(choices) &&
        (Array.isArray(raw) ? raw.some((item) => !choices.includes(item)) : !choices.includes(raw));
      select.closest("label").hidden = !needsMapping;
      if (needsMapping) {
        if (!choices.includes(resourceMapping[slot])) delete resourceMapping[slot];
        select.replaceChildren(new Option("Choose local " + key + "…", ""));
        for (const choice of choices)
          select.add(
            new Option(
              String(target.parameters.properties[key].enumNames?.[choice] ?? choice),
              JSON.stringify(choice),
            ),
          );
        select.value = JSON.stringify(resourceMapping[slot]) || "";
      } else delete resourceMapping[slot];
    }
    const neededResources = [...mapBox.querySelectorAll("select[data-recipe-resource]")].filter(
      (select) => !select.closest("label").hidden,
    );
    const ready =
      recipe.requiredActions.every((id) => mapping[id]) &&
      neededResources.every((select) => select.value) &&
      (recipe.button.kind !== "folder" || mapping.$page);
    open.disabled = !ready;
    if (ready)
      try {
        preview.textContent = JSON.stringify(
          buildButtonDraft(recipe, mapping, mapping.$page || "", resourceMapping),
          null,
          2,
        );
      } catch (error) {
        status.textContent = error.message;
        open.disabled = true;
      }
  }
  open.onclick = () => {
    try {
      const draft = buildButtonDraft(recipe, mapping, mapping.$page || "", resourceMapping);
      status.textContent = "Opening imported draft for review.";
      apply(draft);
    } catch (error) {
      status.textContent = error.message;
    }
  };
  review.append(mapBox, summaryText, rawDetails, open);
  const help = document.createElement("p");
  help.textContent =
    "Export the draft to a JSON file or choose a recipe to import. Check messages and links for private information before sharing. Keyboard triggers and local artwork stay on this deck.";
  const label = document.createElement("label");
  label.textContent = "Import a recipe";
  label.append(file);
  details.append(summary, help, exportButton, label, review, status);
  return details;
}

export function recipePanel({ node, dialog, request, title, catalog, pages, read, busy, open }) {
  const recipes = node("section", "deckRecipePanel");
  const tools = buttonRecipeTools({
    catalog,
    pages: pages.map(({ id, name }) => ({ id, name })),
    read,
    apply(value) {
      if (busy()) return;
      const notice = tools.querySelector('[role="status"]');
      const draftTitle = title.value;
      void request("/api/control-deck/review-draft", "POST", value)
        .then((reviewed) => {
          if (!dialog.open || !dialog.contains(tools) || busy() || draftTitle !== title.value)
            return;
          const previous = [...dialog.childNodes];
          open(reviewed);
          const back = node("button", "", "Back to previous draft");
          back.type = "button";
          back.onclick = () => {
            dialog.replaceChildren(...previous);
            tools.querySelector("summary").focus();
            notice.textContent = "Previous draft restored.";
          };
          dialog.querySelector(".deckEditorHeading h2").after(back);
        })
        .catch(() => {
          notice.textContent =
            "The recipe contains invalid button settings. Check the gesture steps and local destinations.";
        });
    },
  });
  tools.open = true;
  recipes.append(tools);
  return { label: "Recipes", panel: recipes };
}
