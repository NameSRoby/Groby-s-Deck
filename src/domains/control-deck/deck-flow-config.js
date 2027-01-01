/** Flow data is a closed tree of approved actions, never an expression language. */
const { MAX_WAIT } = require("./deck-sequence");
const FIELDS = ["available", "active", "muted", "value", "status"];
const OPERATORS = ["equals", "not-equals", "greater", "less"];
const MAX_WEIGHT = 1000000;
function condition(c, guards, invalid, depth = 0) {
  const { closed, id } = guards;
  if (c?.match !== undefined) {
    if (
      depth >= 6 ||
      !closed(c, ["match", "conditions"]) ||
      !["all", "any"].includes(c.match) ||
      !Array.isArray(c.conditions) ||
      c.conditions.length < 1 ||
      c.conditions.length > 8
    )
      invalid();
    return {
      match: c.match,
      conditions: c.conditions.map((rule) => condition(rule, guards, invalid, depth + 1)),
    };
  }
  if (
    !closed(c, ["actionId", "field", "operator", "value"]) ||
    !id(c.actionId) ||
    !FIELDS.includes(c.field) ||
    !OPERATORS.includes(c.operator) ||
    !["boolean", "number", "string"].includes(typeof c.value) ||
    (typeof c.value === "number" && !Number.isFinite(c.value)) ||
    (typeof c.value === "string" && c.value.length > 160) ||
    (["greater", "less"].includes(c.operator) && typeof c.value !== "number") ||
    (c.field === "value" && typeof c.value !== "number") ||
    (c.field === "status" && typeof c.value !== "string") ||
    (["available", "active", "muted"].includes(c.field) &&
      (typeof c.value !== "boolean" || !["equals", "not-equals"].includes(c.operator)))
  )
    invalid();
  return {
    ...c,
    value:
      c.actionId === "twitch.event.reward.answer" && c.field === "status"
        ? c.value.trim().toLowerCase()
        : c.value,
  };
}
function randomOptions(node, invalid) {
  if (node.mode !== undefined && !["uniform", "weighted", "shuffle"].includes(node.mode)) invalid();
  if (node.mode === "weighted") {
    if (
      !Array.isArray(node.weights) ||
      node.weights.length !== node.steps.length ||
      !Array.from(node.weights).every(
        (weight) => Number.isInteger(weight) && weight >= 1 && weight <= MAX_WEIGHT,
      )
    )
      invalid();
    return { mode: node.mode, weights: [...node.weights] };
  }
  if (node.weights !== undefined) invalid();
  return node.mode === undefined ? {} : { mode: node.mode };
}
function normalize(value = [], guards, depth = 0, inParallel = false) {
  const { fault, closed, json, id } = guards;
  const invalid = () => {
    throw fault("control_deck_steps_invalid");
  };
  if (!Array.isArray(value) || depth > 6) invalid();
  return value.map((node) => {
    if (["remember", "restore"].includes(node?.type)) {
      if (!closed(node, ["type"]) || inParallel) invalid();
      return { type: node.type };
    }
    if (node?.type === "if") {
      if (!closed(node, ["type", "condition", "then", "else"])) invalid();
      const yes = normalize(node.then, guards, depth + 1, inParallel),
        no = normalize(node.else, guards, depth + 1, inParallel);
      if (!yes.length && !no.length) invalid();
      return {
        type: "if",
        condition: condition(node.condition, guards, invalid),
        then: yes,
        else: no,
      };
    }
    if (node?.type === "wait-until") {
      if (
        !closed(node, ["type", "condition", "mode", "timeoutMs", "otherwise"]) ||
        (node.mode !== undefined && !["current", "next"].includes(node.mode)) ||
        !Number.isInteger(node.timeoutMs) ||
        node.timeoutMs < 1 ||
        node.timeoutMs > MAX_WAIT
      )
        invalid();
      return {
        type: node.type,
        condition: condition(node.condition, guards, invalid),
        mode: node.mode ?? "current",
        timeoutMs: node.timeoutMs,
        otherwise: normalize(node.otherwise, guards, depth + 1, inParallel),
      };
    }
    if (["parallel", "repeat", "sequence", "random"].includes(node?.type)) {
      if (
        !closed(
          node,
          {
            repeat: ["type", "count", "steps"],
            random: ["type", "mode", "weights", "steps"],
          }[node.type] || ["type", "steps"],
        ) ||
        (node.type === "repeat" &&
          (!Number.isInteger(node.count) || node.count < 1 || node.count > 1000)) ||
        (node.type === "parallel" &&
          (inParallel || !Array.isArray(node.steps) || node.steps.length > 8))
      )
        invalid();
      const children = normalize(
        node.steps,
        guards,
        depth + 1,
        inParallel || node.type === "parallel",
      );
      if (!children.length || (node.type === "random" && children.length < 2)) invalid();
      return {
        type: node.type,
        ...(node.type === "repeat" ? { count: node.count } : {}),
        ...(node.type === "random" ? randomOptions(node, invalid) : {}),
        steps: children,
      };
    }
    const delayMs = node?.delayMs ?? 0,
      params = node?.params ?? {};
    if (
      !closed(node, ["actionId", "params", "delayMs"]) ||
      !id(node.actionId) ||
      !json(params) ||
      JSON.stringify(params).length > 16384 ||
      !Number.isInteger(delayMs) ||
      delayMs < 0 ||
      delayMs > MAX_WAIT
    )
      invalid();
    return { actionId: node.actionId, params: structuredClone(params), delayMs };
  });
}
function children(node) {
  if (node.type === "if") return [...node.then, ...node.else];
  if (node.type === "wait-until") return node.otherwise;
  return node.steps || [];
}
function leaves(nodes) {
  return nodes.flatMap((node) => (node.type ? leaves(children(node)) : [node]));
}
module.exports = { normalize, children, leaves };
