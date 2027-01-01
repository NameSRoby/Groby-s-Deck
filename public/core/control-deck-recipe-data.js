const FORMAT = "groby-deck-button-recipe";
export const MAX_BYTES = 120000;
export const ownRecord = (value) => value && typeof value === "object" && !Array.isArray(value);
const privateKey =
  /(?:path|filename|token|secret|password|credential|cookie|authorization|api[_-]?key|(?:image|media|device|account)[_-]?id)$|^file$/i;
const privateString = (value) =>
  typeof value === "string" &&
  (/(?:^|\s)[a-z]:[\\/]/i.test(value) || /^(?:\\\\|\/)/.test(value) || /^Bearer\s/i.test(value));

function portable(value, key = "", depth = 0) {
  if (privateKey.test(key)) return undefined;
  if (depth > 32) throw Error("This recipe is nested too deeply.");
  if (typeof value === "string") return privateString(value) ? undefined : value.slice(0, 16384);
  if (
    value === null ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return value;
  if (Array.isArray(value))
    return value
      .slice(0, 64)
      .map((item) => portable(item, key, depth + 1))
      .filter((item) => item !== undefined);
  if (!ownRecord(value)) return undefined;
  const result = {};
  for (const [childKey, child] of Object.entries(value).slice(0, 64)) {
    if (["__proto__", "prototype", "constructor"].includes(childKey)) continue;
    const safe = portable(child, childKey, depth + 1);
    if (safe !== undefined) result[childKey] = safe;
  }
  return result;
}

function stepList(steps, actionIds, depth = 0) {
  if (!Array.isArray(steps) || steps.length > 64 || depth > 8)
    throw Error("Button steps are invalid.");
  return steps.map((step) => {
    if (!ownRecord(step)) throw Error("Button step is invalid.");
    const result = portable(
      Object.fromEntries(
        Object.entries(step).filter(
          ([key]) => !["steps", "then", "else", "otherwise"].includes(key),
        ),
      ),
    );
    if (typeof step.actionId === "string") actionIds.add(step.actionId);
    for (const key of ["steps", "then", "else", "otherwise"])
      if (Array.isArray(step[key])) result[key] = stepList(step[key], actionIds, depth + 1);
    if (step.condition) collectConditionActions(step.condition, actionIds);
    return result;
  });
}
function collectConditionActions(condition, actionIds) {
  if (!ownRecord(condition)) return;
  if (typeof condition.actionId === "string") actionIds.add(condition.actionId);
  if (Array.isArray(condition.conditions))
    condition.conditions.forEach((child) => collectConditionActions(child, actionIds));
}
function renameActionRefs(value, ids) {
  if (Array.isArray(value)) return value.map((item) => renameActionRefs(item, ids));
  if (!ownRecord(value)) return value;
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === "actionId" && typeof child === "string") result[key] = ids.get(child);
    else if (key === "params") result[key] = child;
    else result[key] = renameActionRefs(child, ids);
  }
  return result;
}

export function exportButtonRecipe(button, catalog = []) {
  if (!ownRecord(button) || !["macro", "slider", "folder"].includes(button.kind))
    throw Error("Choose a valid button draft.");
  const actionIds = new Set();
  const recipe = {
    format: FORMAT,
    version: 1,
    button: {
      title:
        typeof button.title === "string" ? button.title.trim().slice(0, 80) : "Imported button",
      kind: button.kind,
      steps: stepList(button.steps || [], actionIds),
      alternateSteps: stepList(button.alternateSteps || [], actionIds),
      holdSteps: stepList(button.holdSteps || [], actionIds),
      appearance: portable(button.appearance || {}) || {},
      ...(Number.isInteger(button.repeatCount) ? { repeatCount: button.repeatCount } : {}),
      ...(typeof button.cancelOnPress === "boolean" ? { cancelOnPress: button.cancelOnPress } : {}),
      ...(button.toggleStates ? { toggleStates: portable(button.toggleStates) } : {}),
      ...(button.kind === "folder" ? { pageId: "" } : {}),
    },
    requiredActions: [],
  };
  const refs = new Map(
    [...actionIds].sort().map((id, index) => [id, "recipe.action." + (index + 1)]),
  );
  recipe.button = renameActionRefs(recipe.button, refs);
  recipe.requiredActions = [...refs.values()];
  recipe.actionHints = [...actionIds].sort().map((id, index) => {
    const descriptor = catalog.find((row) => row?.id === id);
    const safeBuiltin = /^[a-z][a-z0-9.-]{2,100}$/i.test(id) && !id.includes("..") ? id : "";
    return {
      ref: "recipe.action." + (index + 1),
      hint:
        descriptor && !safeBuiltin
          ? (descriptor.group || "Linked action") + " " + (index + 1)
          : descriptor
            ? [descriptor.group, descriptor.label].filter(Boolean).join(" · ").slice(0, 100)
            : "Button action",
      builtinActionId: safeBuiltin,
    };
  });
  const text = JSON.stringify(recipe, null, 2);
  if (new TextEncoder().encode(text).length > MAX_BYTES)
    throw Error("Recipe is too large to export.");
  return text;
}

export function parseButtonRecipe(text) {
  if (typeof text !== "string" || new TextEncoder().encode(text).length > MAX_BYTES)
    throw Error("Recipe file is too large.");
  let recipe;
  try {
    recipe = JSON.parse(text, (key, value) => {
      if (["__proto__", "prototype", "constructor"].includes(key)) throw Error();
      if (typeof value === "number" && !Number.isFinite(value)) throw Error();
      return value;
    });
  } catch {
    throw Error("Recipe must be valid JSON.");
  }
  if (
    !ownRecord(recipe) ||
    recipe.format !== FORMAT ||
    recipe.version !== 1 ||
    !ownRecord(recipe.button)
  )
    throw Error("This is not a supported button recipe.");
  if (
    !Array.isArray(recipe.requiredActions) ||
    recipe.requiredActions.length > 256 ||
    !recipe.requiredActions.every((id) => typeof id === "string" && id.length <= 192)
  )
    throw Error("Recipe action list is invalid.");
  const button = recipe.button;
  if (
    !["macro", "slider", "folder"].includes(button.kind) ||
    typeof button.title !== "string" ||
    !button.title.trim() ||
    button.title.length > 80
  )
    throw Error("Recipe button details are invalid.");
  return recipe;
}

function mapSteps(steps, actionMap, resourceMap) {
  return steps.map((step) => {
    const result = structuredClone(step);
    if (typeof result.actionId === "string") {
      if (!Object.hasOwn(actionMap, result.actionId) || !actionMap[result.actionId])
        throw Error("Map every action to a local destination before opening the draft.");
      const sourceAction = result.actionId;
      result.actionId = actionMap[result.actionId];
      result.params = structuredClone(result.params || {});
      for (const key of Object.keys(result.params)) {
        const resourceKey = sourceAction + ":" + key;
        const slot = JSON.stringify([sourceAction, key, result.params[key]]);
        if (Object.hasOwn(resourceMap, slot)) result.params[key] = resourceMap[slot];
        else if (resourceMap[resourceKey] !== undefined)
          result.params[key] = resourceMap[resourceKey];
      }
    }

    for (const key of ["steps", "then", "else", "otherwise"])
      if (Array.isArray(result[key])) result[key] = mapSteps(result[key], actionMap, resourceMap);
    if (result.condition) result.condition = mapCondition(result.condition, actionMap);
    return result;
  });
}
function mapCondition(condition, actionMap) {
  const result = structuredClone(condition);
  if (result.actionId) {
    if (!Object.hasOwn(actionMap, result.actionId) || !actionMap[result.actionId])
      throw Error("Choose a local condition source.");
    result.actionId = actionMap[result.actionId];
  }
  if (Array.isArray(result.conditions))
    result.conditions = result.conditions.map((child) => mapCondition(child, actionMap));
  return result;
}

export function buildButtonDraft(recipe, actionMap = {}, pageId = "", resourceMap = {}) {
  const parsed = typeof recipe === "string" ? parseButtonRecipe(recipe) : recipe;
  const source = parsed.button;
  const button = {
    title: source.title.trim(),
    kind: source.kind,
    steps: mapSteps(source.steps || [], actionMap, resourceMap),
    alternateSteps: mapSteps(source.alternateSteps || [], actionMap, resourceMap),
    holdSteps: mapSteps(source.holdSteps || [], actionMap, resourceMap),
    appearance: portable(source.appearance || {}) || {},
    activationKey: "",
  };
  if (source.kind === "folder") {
    if (!pageId) throw Error("Choose a local page for this folder button.");
    button.pageId = pageId;
  }
  if (Number.isInteger(source.repeatCount)) button.repeatCount = source.repeatCount;
  if (typeof source.cancelOnPress === "boolean") button.cancelOnPress = source.cancelOnPress;
  if (source.toggleStates) button.toggleStates = portable(source.toggleStates);
  if (source.kind === "slider" && button.steps.length !== 1)
    throw Error("Slider recipes need one action.");
  if (source.kind !== "folder" && !button.steps.length)
    throw Error("Button recipes need a press action.");
  return button;
}
