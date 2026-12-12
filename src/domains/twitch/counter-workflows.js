/** Starter workflows compile to the same editable recipes as hand-written commands. */
const { createHash } = require("node:crypto");
const { compile } = require("./command-variables");
const { overlaps } = require("./command-triggers");
const { fault } = require("../control-deck/control-deck-config");
const keyPattern = /^[a-z0-9][a-z0-9 _-]{0,63}$/;
const presets = {
  record: {
    name: "Win / loss",
    counters: [
      ["addwin", "Wins", "win"],
      ["addloss", "Losses", "loss"],
    ],
  },
  challenge: {
    name: "Challenge tally",
    counters: [
      ["attempts", "Attempts", "attempt"],
      ["clears", "Clears", "clear"],
    ],
  },
  speedrun: {
    name: "Speedrun attempts",
    counters: [
      ["runattempts", "Attempts", "attempt"],
      ["runresets", "Resets", "runreset"],
      ["runfinishes", "Finishes", "finish"],
    ],
  },
  nuzlocke: {
    name: "Nuzlocke tally",
    counters: [
      ["lockecaught", "Caught", "catch"],
      ["lockefainted", "Fainted", "faint"],
      ["lockemissed", "Missed", "miss"],
    ],
  },
  custom: { name: "Custom counters", counters: [["deaths", "Deaths", "death"]] },
};
const labels = new Map(
  Object.values(presets).flatMap(({ counters }) => counters.map(([key, label]) => [key, label])),
);
const variable = (body) => "${" + body + "}";
const read = (key) => variable("readcount" + key);
const write = (key, operation) =>
  operation === "add"
    ? variable("count" + key)
    : operation === "subtract"
      ? variable("addcount " + JSON.stringify(key) + " -1")
      : variable("resetcount" + key);
const adjustment = (key, operation) =>
  operation === "subtract"
    ? variable("if " + read(key) + " > 0") + write(key, operation) + variable("end")
    : write(key, operation);

function references(rows, limit = 80) {
  const found = new Map();
  for (const row of rows) {
    const pending = [...(row.steps || [])].reverse();
    while (pending.length) {
      const step = pending.pop();
      if (step.type) {
        const children = step.type === "if" ? [...step.then, ...step.else] : step.steps || [];
        pending.push(...[...children].reverse());
        continue;
      }
      if (
        !["twitch.action.recipe", "twitch.action.chat", "twitch.action.announcement"].includes(
          step.actionId,
        )
      )
        continue;
      try {
        const source = compile(step.params?.message);
        for (const match of source.matchAll(
          /\$\{(?:getcount|count|addcount|setcount)\[([a-z0-9][a-z0-9 _-]{0,63})(?=\||\])/gi,
        )) {
          const key = match[1].trim().toLowerCase();
          if (key.startsWith("player ") || found.has(key)) continue;
          found.set(key, {
            key,
            label:
              (row.trigger?.command?.startsWith("!add") && row.name?.startsWith("Add ")
                ? row.name.slice(4)
                : "") ||
              labels.get(key) ||
              key,
            command: row.trigger?.command || "",
          });
          if (found.size >= limit) return [...found.values()];
        }
      } catch {
        // Unsupported legacy recipes remain editable in the normal editor.
      }
    }
  }
  return [...found.values()];
}

function plan(owner, input, current) {
  const preset = Object.hasOwn(presets, input.preset) && presets[input.preset];
  if (!preset) throw fault("twitch_counter_workflow_invalid");
  const prefix = input.prefix || "";
  const summaryName =
    input.summary ||
    (input.preset === "record" ? "record" : input.preset === "custom" ? "counts" : input.preset);
  if (!/^[a-z0-9_]{0,16}$/.test(prefix) || !/^[a-z0-9][a-z0-9_]{0,20}$/.test(summaryName))
    throw fault("twitch_counter_workflow_invalid");
  const supplied =
    input.counters || preset.counters.map(([key, label, command]) => ({ key, label, command }));
  if (!Array.isArray(supplied) || supplied.length < 1 || supplied.length > 6)
    throw fault("twitch_counter_workflow_invalid");
  const names = new Set(),
    commands = new Set();
  const counters = supplied.map(({ key, label, command }) => {
    key = String(key ?? "")
      .trim()
      .toLowerCase();
    label = String(label ?? "").trim();
    command = String(command ?? "")
      .trim()
      .toLowerCase();
    if (
      !keyPattern.test(key) ||
      key.startsWith("player ") ||
      names.has(key) ||
      !label ||
      label.length > 32 ||
      /[\r\n${}]/.test(label) ||
      !/^[a-z0-9][a-z0-9_]{0,16}$/.test(command)
    )
      throw fault("twitch_counter_workflow_invalid");
    names.add(key);
    return { key, label, command };
  });
  const summary = counters.map(({ key, label }) => label + ": " + read(key)).join(" | ");
  const rows = [];
  function add(name, trigger, message, role, silent = false) {
    const identity = trigger.command || "recap:" + prefix + summaryName;
    if (commands.has(identity)) throw fault("twitch_counter_workflow_invalid");
    commands.add(identity);
    const id = createHash("sha256")
      .update(owner + ":counter-workflow:" + identity)
      .digest("hex")
      .slice(0, 24);
    rows.push({
      id,
      name,
      trigger,
      role,
      enabled: input.enabled === true,
      handler: "flow",
      cooldownSeconds: role === "viewer" ? 5 : 0,
      userCooldownSeconds: role === "viewer" ? 15 : 0,
      steps: [
        {
          actionId: silent ? "twitch.action.recipe" : "twitch.action.chat",
          params: { message },
          delayMs: 0,
        },
      ],
    });
  }
  const command = (suffix) => ({ type: "command", command: "!" + prefix + suffix });
  for (const counter of counters) {
    const { key, label, command: suffix } = counter;
    add("Add " + label, command("add" + suffix), adjustment(key, "add"), "moderator", true);
    add(
      "Remove " + label,
      command("delete" + suffix),
      adjustment(key, "subtract"),
      "moderator",
      true,
    );
    add(
      "Reset " + label,
      command("reset" + suffix),
      variable('if same ${1} "confirm"') + adjustment(key, "reset") + variable("end"),
      "broadcaster",
      true,
    );
  }
  add("Show " + preset.name.toLowerCase(), command(summaryName), summary, "viewer");
  add(
    "Reset " + preset.name.toLowerCase(),
    command("reset" + summaryName),
    variable('if same ${1} "confirm"') +
      counters.map(({ key }) => adjustment(key, "reset")).join("") +
      variable("end"),
    "broadcaster",
    true,
  );
  const minutes = input.recapMinutes || 0;
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 240)
    throw fault("twitch_counter_workflow_invalid");
  if (minutes)
    add(
      preset.name + " chat recap",
      {
        type: "timer",
        intervalMs: minutes * 60000,
        repeatLimit: 0,
        onlyLive: true,
        minMessages: 5,
      },
      summary,
      "broadcaster",
    );
  return {
    counters,
    rows: rows.map((row) => {
      const existing = current.find(
        (saved) =>
          saved.id === row.id ||
          (row.trigger.type === "command" &&
            saved.trigger.type === "command" &&
            overlaps(saved.trigger, row.trigger)),
      );
      const existingKeys = existing ? new Set(references([existing]).map(({ key }) => key)) : null;
      const conflict = Boolean(
        existingKeys && references([row]).some(({ key }) => !existingKeys.has(key)),
      );
      return { row, existing: existing?.name || "", conflict };
    }),
  };
}
module.exports = { presets, references, plan, adjustment, keyPattern };
