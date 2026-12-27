/** Compile the button editor's text view into ordinary deck steps. No host code is evaluated. */
const shortcuts = {
  type: ["native.text", "text"],
  keys: ["native.hotkey", "shortcut"],
  open: ["native.open", "target"],
};
export function writeSteps(steps, indent = "") {
  return steps
    .flatMap((step) => {
      const nested = (items) => writeSteps(items, indent + "  ");
      if (step.type === "if") {
        const c = step.condition;
        return [
          indent +
            "if " +
            c.actionId +
            " " +
            c.field +
            " " +
            c.operator +
            " " +
            JSON.stringify(c.value),
          nested(step.then),
          ...(step.else.length ? [indent + "else", nested(step.else)] : []),
          indent + "end",
        ];
      }
      if (step.steps)
        return [
          indent + step.type + (step.type === "repeat" ? " " + step.count : ""),
          nested(step.steps),
          indent + "end",
        ];
      if (step.type) return [indent + step.type];
      const args = step.params || {};
      const prefix = indent + (step.delayMs ? "after " + step.delayMs + "ms " : "");
      if (step.actionId === "deck.wait") return [prefix + "wait " + args.durationMs + "ms"];
      for (const [command, [id, key]] of Object.entries(shortcuts))
        if (step.actionId === id && Object.keys(args).length === 1 && typeof args[key] === "string")
          return [prefix + command + " " + JSON.stringify(args[key])];
      return [prefix + "run " + step.actionId + " " + JSON.stringify(args)];
    })
    .join("\n");
}

export function parseSteps(source, catalog) {
  const actions = new Map(catalog.map((action) => [action.id, action]));
  let line = 0;
  const fail = (message) => {
    throw Error("Line " + line + " · " + message);
  };
  const json = (raw) => {
    try {
      return JSON.parse(raw, (key, value) => {
        if (
          ["__proto__", "constructor", "prototype"].includes(key) ||
          (typeof value === "number" && !Number.isFinite(value))
        )
          throw Error();
        return value;
      });
    } catch {
      fail("Check the JSON value. Use double quotes around text.");
    }
  };
  const time = (value) => {
    const match = /^(\d+(?:\.\d+)?)(ms|s|m)$/.exec(value);
    const ms = match && Number(match[1]) * { ms: 1, s: 1000, m: 60000 }[match[2]];
    if (!Number.isInteger(ms) || ms < 1 || ms > 86400000) fail("Use a duration from 1ms to 1440m.");
    return ms;
  };
  if (source.length > 120000) throw Error("Keep the script under 120,000 characters.");
  const root = [],
    stack = [{ list: root }];
  for (const raw of source.split("\n")) {
    line++;
    let text = raw.trim();
    if (!text || text.startsWith("#")) continue;
    const frame = stack.at(-1),
      list = frame.list;
    if (text === "end") {
      if (stack.length === 1) fail("No open block to end.");
      const node = frame.node;
      if (node.type === "if" ? !node.then.length && !node.else.length : !list.length)
        fail("Add a step to this block.");
      if (node.type === "random" && list.length < 2) fail("Add at least two choices.");
      stack.pop();
      continue;
    }
    if (text === "else") {
      if (frame.node?.type !== "if" || frame.list === frame.node.else) fail("Unexpected else.");
      frame.list = frame.node.else;
      continue;
    }
    if (frame.node?.type === "parallel" && list.length >= 8) fail("Together allows eight steps.");
    const parallel = stack.some((row) => row.node?.type === "parallel");
    if (["remember", "restore"].includes(text)) {
      if (parallel) fail("Move this outside the parallel block.");
      list.push({ type: text });
      continue;
    }
    const group = /^(sequence|parallel|random|repeat)(?:\s+(\d+))?$/.exec(text);
    const condition =
      /^if\s+(\S+)\s+(active|available|muted|value|status)\s+(equals|not-equals|less|greater)\s+(.+)$/.exec(
        text,
      );
    if (group || condition) {
      if (stack.length > 6) fail("Use at most six nested blocks.");
      let node;
      if (condition) {
        const [, actionId, field, operator, rawValue] = condition;
        if (!actions.has(actionId)) fail("Choose a known condition source.");
        const value = json(rawValue);
        const kind = field === "value" ? "number" : field === "status" ? "string" : "boolean";
        if (
          typeof value !== kind ||
          (kind !== "number" && ["less", "greater"].includes(operator)) ||
          value.length > 160
        )
          fail("Check the comparison and its value.");
        node = { type: "if", condition: { actionId, field, operator, value }, then: [], else: [] };
      } else {
        const [, type, n] = group;
        if (type === "parallel" && parallel) fail("Do not nest parallel blocks.");
        if (type === "repeat" ? !(Number(n) >= 1 && Number(n) <= 1000) : n !== undefined)
          fail("Only repeat takes a count from 1 to 1000.");
        node = { type, steps: [], ...(n ? { count: Number(n) } : {}) };
      }
      list.push(node);
      stack.push({ node, list: node.steps || node.then });
      continue;
    }
    const delay = /^after\s+(\S+)\s+/.exec(text);
    const delayMs = delay ? time(delay[1]) : 0;
    if (delay) text = text.slice(delay[0].length);
    const [, op, arg] = /^(\S+)(?:\s+(.*))?$/.exec(text);
    let actionId, params;
    if (op === "wait") {
      actionId = "deck.wait";
      params = { durationMs: time(arg) };
    } else if (Object.hasOwn(shortcuts, op)) {
      const [id, key] = shortcuts[op];
      actionId = id;
      params = { [key]: json(arg) };
    } else if (op === "run" && arg) {
      const [, id, data] = /^(\S+)(?:\s+(.*))?$/.exec(arg);
      actionId = id;
      params = data ? json(data) : structuredClone(actions.get(id)?.defaults || {});
    } else fail("Unknown instruction. Choose an action or a block.");
    const action = actions.get(actionId);
    if (!action || action.kind === "condition")
      fail("Unknown action " + actionId + ". Use Insert action.");
    if (
      !params ||
      typeof params !== "object" ||
      Array.isArray(params) ||
      JSON.stringify(params).length > 16384
    )
      fail("Use an action object up to 16 KB.");
    const schema = action.parameters || {};
    for (const key of schema.required || [])
      if (!Object.hasOwn(params, key)) fail("Missing " + key + ".");
    for (const [key, value] of Object.entries(params)) {
      const field = Object.hasOwn(schema.properties || {}, key) ? schema.properties[key] : null;
      if (!field && schema.additionalProperties === false) fail("Unknown field " + key + ".");
      if (!field) continue;
      if (
        (field.type === "integer" && !Number.isInteger(value)) ||
        (["string", "number", "boolean"].includes(field.type) && typeof value !== field.type) ||
        (field.enum && !field.enum.includes(value)) ||
        (typeof value === "string" &&
          (value.length < field.minLength || value.length > field.maxLength)) ||
        (typeof value === "number" && (value < field.minimum || value > field.maximum))
      )
        fail("Invalid value for " + key + ".");
    }
    list.push({ actionId, params, delayMs });
  }
  if (stack.length > 1) fail("Add end to finish the " + stack.at(-1).node.type + " block.");
  if (!root.length) fail("Add an instruction.");
  return root;
}
