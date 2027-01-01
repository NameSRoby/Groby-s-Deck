/** Resolve references in the caller's account before executing anything. */
const { fault, steps } = require("../control-deck/control-deck-config");
const prefix = "twitch.automation.group:";
function catalog(row) {
  const properties = Object.fromEntries(
    (row.trigger.inputs || []).map((name) => [
      "input_" + name,
      { type: "string", title: name, minLength: 1, maxLength: 80 },
    ]),
  );
  return {
    id: prefix + row.id,
    label: row.name,
    group: "Reusable steps",
    symbol: "↳",
    available: row.enabled,
    description: "Uses the current saved steps and waits for them to finish.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties,
      required: Object.keys(properties),
    },
    defaults: Object.fromEntries(Object.keys(properties).map((k) => [k, ""])),
  };
}
function expand(plan, rows, { allowPaused = false, root, params } = {}) {
  let count = 0;
  function visit(nodes, path, values) {
    if (path.length > 6) throw fault("automation_group_depth");
    return nodes.map((n) => {
      if (++count > 512) throw fault("automation_group_budget");
      if (n.actionId?.startsWith(prefix)) {
        const id = n.actionId.slice(prefix.length),
          group = rows.find((r) => r.id === id && r.trigger.type === "group");
        if (path.includes(id)) throw fault("automation_group_cycle");
        if (!group || (!group.enabled && !allowPaused) || !group.steps.length)
          throw fault("automation_group_unavailable");
        if (group.trigger.streamMode) return n;
        const next = visit(group.steps, [...path, id], bindings(group, n.params));
        if (n.delayMs)
          next.unshift({ actionId: "deck.wait", delayMs: 0, params: { durationMs: n.delayMs } });
        return { type: "sequence", steps: next };
      }
      const item = { ...n };
      for (const k of ["then", "else", "steps", "otherwise"])
        if (n[k]) item[k] = visit(n[k], path, values);
      if (values && ["twitch.action.chat", "twitch.action.announcement"].includes(n.actionId)) {
        item.params = {
          ...n.params,
          message: n.params.message.replace(/\[\[([a-z][a-z0-9_]{0,20})\]\]/g, (_, name) => {
            if (!values.has(name)) throw fault("automation_group_input_missing");
            return values.get(name);
          }),
        };
      }
      return item;
    });
  }
  function bindings(row, params) {
    return new Map(
      (row.trigger.inputs || []).map((name) => {
        const value = params?.["input_" + name];
        if (
          typeof value !== "string" ||
          !value.trim() ||
          value.length > 80 ||
          /[{}$\[\]\r\n]/.test(value)
        )
          throw fault("automation_group_input_missing");
        return [name, value.trim()];
      }),
    );
  }
  const result = visit(plan, root ? [root.id] : [], root ? bindings(root, params) : null);
  return steps(result);
}
module.exports = { catalog, expand, prefix };
