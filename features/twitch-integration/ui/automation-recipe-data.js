/** A recipe carries only portable values and explicit destination bindings. */
(() => {
  const recipeTrigger =
    typeof module !== "undefined"
      ? require("./automation-recipe-trigger")
      : window.GrobyRecipeTrigger;
  const format = "groby-automation-recipe";
  const safeActions = new Set([
    "twitch.action.chat",
    "twitch.action.announcement",
    "twitch.action.recipe",
    "twitch.action.shoutout",
    "twitch.action.bot-shoutout",
    "twitch.action.commercial",
    "twitch.action.snooze-ad",
    "twitch.action.clip",
    "twitch.action.channel-info",
    "twitch.action.adjust-counter",
    "native.soundboard.play",
    "native.soundboard.stop",
    "deck.wait",
    ...[
      "collect",
      "close-entries",
      "spin",
      "start",
      "close",
      "mark",
      "condition",
      "flip",
      "reset",
    ].map((operation) => "overlay.game." + operation),
  ]);
  const portable = {
    color: ["primary", "blue", "green", "orange", "purple"],
    target: ["raider", "user-id", "login"],
    command: ["!so", "!shoutout"],
    operation: ["add", "subtract", "reset"],
    mode: ["restart", "overlap", "toggle"],
  };
  const numericKeys = new Set(["length", "duration", "durationMs", "cell", "volume"]);
  const localKeys = new Set([
    "userId",
    "login",
    "gameId",
    "counter",
    "clip",
    "outputs",
    "widget",
    "condition",
  ]);
  const actionKeys = {
    "deck.wait": ["durationMs"],
    "twitch.action.chat": ["message"],
    "twitch.action.announcement": ["message", "color"],
    "twitch.action.recipe": ["message"],
    "twitch.action.shoutout": ["target", "userId"],
    "twitch.action.bot-shoutout": ["target", "command", "login"],
    "twitch.action.commercial": ["length"],
    "twitch.action.snooze-ad": [],
    "twitch.action.clip": ["title", "duration"],
    "twitch.action.channel-info": ["title", "gameId"],
    "twitch.action.adjust-counter": ["counter", "operation"],
    "native.soundboard.play": ["clip", "outputs", "volume", "mode"],
    "native.soundboard.stop": ["clip"],
  };
  const safeCondition = (id) =>
    typeof id === "string" && /^twitch\.event\.[a-z][a-z._]{0,40}$/.test(id);
  const object = (value) => value && typeof value === "object" && !Array.isArray(value);
  const scalar = (value) =>
    typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);
  const privateText =
    /(?:[a-z]:[\\/]|\\\\|(?:^|[\s"'(=])\/(?:home|Users|mnt|var|etc|tmp|Volumes|root|opt|srv|media|private|run|usr)\/|\bfile:\/\/|\b(?:oauth:|bearer\s+|client[_ -]?secret\s*[:=]|password\s*[:=]|(?:access[_ -]?|refresh[_ -]?)?token\s*[:=])|\b(?:sk-[a-zA-Z0-9_-]{16,}|[a-f0-9]{24,}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|\d{8,})\b)/i;
  const text = (value, fallback = "") =>
    typeof value === "string" && !privateText.test(value) ? value : fallback;
  const actionFamilies = [
    ["lighting.profile:", "Lighting profile"],
    ["lighting.effect:", "LED effect"],
    ["lighting.animation:", "LED animation"],
    ["obs:", "OBS target"],
    ["music.effect:", "Music look"],
    ["overlay.", "Overlay action"],
    ["twitch.counter:", "Counter"],
    ["twitch.timer-state:", "Timer"],
    ["rewards.toggle:", "Automation toggle"],
    ["twitch.automation.group:", "Reusable steps"],
    ["mod:", "Mod action"],
  ];
  const family = (id) =>
    typeof id === "string"
      ? actionFamilies.find(([prefix]) => id.startsWith(prefix))?.[0] || ""
      : "";
  const requested = (type) => {
    throw Error("Invalid recipe " + type + ".");
  };
  function number(value, min, max, integer = true) {
    if (
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (integer && !Number.isInteger(value))
    )
      requested("number");
    return value;
  }
  function option(value, options) {
    if (!options.includes(value)) requested("option");
    return value;
  }
  function property(catalog, actionId, key) {
    return catalog.find((item) => item.id === actionId)?.parameters?.properties?.[key];
  }
  function eligible(action, kind, prefix, field) {
    if (prefix && !action.id.startsWith(prefix)) return false;
    return kind === "condition"
      ? action.conditionFields?.includes(field) ||
          (!action.conditionFields &&
            action.kind !== "condition" &&
            ["available", "active", "muted", "status"].includes(field))
      : action.kind !== "condition";
  }
  function transform(row, binding, importing) {
    let count = 0;
    function rule(entry, depth) {
      if (!object(entry) || depth > 6) requested("condition");
      if (entry.match !== undefined) {
        if (
          depth >= 6 ||
          !["all", "any"].includes(entry.match) ||
          !Array.isArray(entry.conditions) ||
          !entry.conditions.length ||
          entry.conditions.length > 8
        )
          requested("condition");
        return {
          match: entry.match,
          conditions: entry.conditions.map((child) => rule(child, depth + 1)),
        };
      }
      const { actionId, field, operator, value } = entry;
      if (
        !["available", "active", "muted", "value", "status"].includes(field) ||
        !["equals", "not-equals", "greater", "less"].includes(operator) ||
        !scalar(value) ||
        (["greater", "less"].includes(operator) && typeof value !== "number") ||
        (field === "value" && typeof value !== "number") ||
        (field === "status" && typeof value !== "string") ||
        (["available", "active", "muted"].includes(field) && typeof value !== "boolean")
      )
        requested("condition");
      const source = safeCondition(actionId)
        ? actionId
        : binding("condition", actionId, { family: family(actionId), field });
      const expected =
        typeof value === "string" ? text(value, "[Review this value]").slice(0, 160) : value;
      return { actionId: source, field, operator, value: expected };
    }
    function steps(items, depth = 0, inParallel = false) {
      if (!Array.isArray(items) || depth > 6) requested("steps");
      return items.map((item) => {
        if (!object(item) || ++count > 256) requested("steps");
        const { type, actionId } = item;
        if (["remember", "restore"].includes(type)) {
          if (inParallel) requested("temporary change in parallel");
          return { type };
        }
        if (type === "if") {
          const yes = steps(item.then ?? [], depth + 1, inParallel);
          const no = steps(item.else ?? [], depth + 1, inParallel);
          if (!yes.length && !no.length) requested("empty branch");
          return { type, condition: rule(item.condition, 0), then: yes, else: no };
        }
        if (type === "wait-until")
          return {
            type,
            mode: option(item.mode ?? "current", ["current", "next"]),
            timeoutMs: number(item.timeoutMs, 1, 86400000),
            condition: rule(item.condition, 0),
            otherwise: steps(item.otherwise ?? [], depth + 1, inParallel),
          };
        if (["parallel", "repeat", "random", "sequence"].includes(type)) {
          const children = steps(item.steps, depth + 1, inParallel || type === "parallel");
          if (!children.length || (type === "parallel" && (inParallel || children.length > 8)))
            requested("step group");
          if (type === "repeat")
            return { type, count: number(item.count, 1, 1000), steps: children };
          if (type !== "random") return { type, steps: children };
          if (children.length < 2) requested("random choices");
          const mode = option(item.mode ?? "uniform", ["uniform", "weighted", "shuffle"]);
          if (mode !== "weighted") return { type, mode, steps: children };
          if (!Array.isArray(item.weights) || item.weights.length !== children.length)
            requested("random weights");
          return {
            type,
            mode,
            weights: item.weights.map((weight) => number(weight, 1, 1000000)),
            steps: children,
          };
        }
        if (type !== undefined) requested("step type");
        const delayMs = number(item.delayMs ?? 0, 0, 86400000);
        if (!safeActions.has(actionId)) {
          const selected = binding("action", actionId, { family: family(actionId) });
          return {
            actionId: importing ? selected.id : selected,
            delayMs,
            params: importing ? selected.defaults || {} : {},
          };
        }
        const params = {};
        if (item.params !== undefined && !object(item.params)) requested("parameters");
        const keys = actionKeys[actionId] || ["widget", "cell", "condition"];
        for (const [key, value] of Object.entries(item.params || {})) {
          if (!keys.includes(key)) continue;
          if (["title", "message"].includes(key))
            params[key] = text(value, "[Review this text]").slice(0, 16384);
          else if (Object.hasOwn(portable, key)) params[key] = option(value, portable[key]);
          else if (numericKeys.has(key))
            params[key] = number(value, 0, 86400000, key !== "duration");
          else if (key === "outputs") {
            if (!Array.isArray(value) || !value.length || value.length > 8)
              requested("audio destinations");
            params[key] = value.map((output) =>
              output === "default" ? "default" : binding("parameter", output, { actionId, key }),
            );
          } else if (localKeys.has(key)) {
            params[key] = value === "" ? "" : binding("parameter", value, { actionId, key });
          }
        }
        return { actionId, params, delayMs };
      });
    }
    const trigger = recipeTrigger(row.trigger, binding, importing, {
      object,
      text,
      number,
      option,
      requested,
    });
    return {
      name: text(row.name, "Imported automation").trim().slice(0, 80) || "Imported automation",
      enabled: false,
      handler: "flow",
      trigger,
      steps: steps(row.steps),
      ...(row.role !== undefined && {
        role: option(row.role, ["viewer", "subscriber", "vip", "moderator", "broadcaster"]),
      }),
      ...(row.cooldownSeconds !== undefined && {
        cooldownSeconds: number(row.cooldownSeconds, 0, 86400),
      }),
      ...(row.userCooldownSeconds !== undefined && {
        userCooldownSeconds: number(row.userCooldownSeconds, 0, 86400),
      }),
      ...(trigger.type === "event" &&
        row.busyMode && { busyMode: option(row.busyMode, ["queue", "latest", "skip"]) }),
    };
  }
  function exportRecipe(row) {
    if (!object(row) || row.handler !== "flow") requested("flow");
    const bindings = [];
    const recipe = transform(
      row,
      (kind, _value, meta) => {
        const ref = bindings.length;
        bindings.push({ kind, ...meta });
        return { ref };
      },
      false,
    );
    const source = JSON.stringify({ format, version: 1, recipe, bindings }, null, 2);
    readRecipe(source);
    return source;
  }
  function readRecipe(source) {
    if (typeof source !== "string" || source.length > 120000) requested("size");
    const data = JSON.parse(source);
    if (
      data?.format !== format ||
      data.version !== 1 ||
      !object(data.recipe) ||
      !Array.isArray(data.bindings) ||
      data.bindings.length > 256
    )
      requested("format");
    return data;
  }
  function importRecipe(source, selections = {}, catalog = []) {
    const { recipe, bindings } = readRecipe(source);
    const refs = new Set();
    const draft = transform(
      recipe,
      (kind, target, meta) => {
        const matches = bindings[target?.ref];
        if (
          !object(target) ||
          Object.keys(target).length !== 1 ||
          !Number.isSafeInteger(target.ref) ||
          refs.has(target.ref) ||
          !object(matches) ||
          matches.kind !== kind
        )
          requested("binding");
        refs.add(target.ref);
        const selected = selections[target.ref];
        if (kind === "action" || kind === "condition") {
          if (
            matches.family !== "" &&
            !actionFamilies.some(([prefix]) => prefix === matches.family)
          )
            requested("binding family");
          if (kind === "condition" && matches.field !== meta.field) requested("condition binding");
          const action = catalog.find((item) => item.id === selected);
          if (action && eligible(action, kind, matches.family, meta.field))
            return kind === "condition" ? action.id : action;
          if (selected) requested("action destination");
          const id = "recipe.unmapped." + target.ref;
          return kind === "condition" ? id : { id };
        }
        if (kind === "trigger") {
          if (matches.event !== meta.event || matches.source !== meta.source)
            requested("trigger binding");
          return typeof selected === "string" && selected.trim()
            ? selected.trim().slice(0, 256)
            : "[Choose a destination]";
        }
        if (matches.actionId !== meta.actionId || matches.key !== meta.key)
          requested("parameter binding");
        const spec = property(catalog, meta.actionId, meta.key);
        const choices = meta.key === "outputs" ? spec?.items?.enum : spec?.enum;
        if (choices && selected) {
          const value = choices.find((item) => String(item) === String(selected));
          if (value === undefined) requested("parameter destination");
          return value;
        }
        if (!selected) return "";
        const patterns = {
          userId: /^\d{1,80}$/,
          login: /^[a-z0-9_]{1,25}$/i,
          gameId: /^\d{1,30}$/,
        };
        if (
          typeof selected !== "string" ||
          !Object.hasOwn(patterns, meta.key) ||
          !patterns[meta.key].test(selected.trim())
        )
          requested("parameter destination");
        return selected.trim();
      },
      true,
    );
    if (refs.size !== bindings.length) requested("unused binding");
    return draft;
  }

  const recipe = {
    exportRecipe,
    readRecipe,
    importRecipe,
    actionFamilies,
    property,
    eligible,
    safeActions,
  };
  if (typeof module !== "undefined") module.exports = recipe;
  else window.GrobyAutomationRecipes = recipe;
})();
