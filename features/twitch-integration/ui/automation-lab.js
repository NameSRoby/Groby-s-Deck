/** Draft-only test bench. The only bridge route called here is preview. */
window.createAutomationLab = ({ $, node, call, plan, catalog }) => {
  const launch = node("button", "labLaunch", "Test flow");
  launch.id = "testFlow";
  const panel = node("section", "automationLab");
  panel.hidden = true;
  const heading = node("div", "toolbar"),
    close = node("button", "", "Close test");
  heading.append(node("strong", "", "Test this flow"), close);
  const grid = node("div", "fields"),
    result = node("ol", "labTrace"),
    run = node("button", "primary", "Run simulation");
  result.setAttribute("aria-live", "polite");
  const help = node(
    "p",
    "",
    "Uses sample data and skips delays. No messages, redemptions or device changes.",
  );
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing && event.target.tagName === "INPUT") {
      event.preventDefault();
      run.click();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close.click();
    }
  });
  panel.append(heading, help, grid, run, result);
  $("flowArea").prepend(launch, panel);
  let revision = 0;
  function dismiss() {
    revision++;
    panel.hidden = true;
    launch.hidden = false;
    result.replaceChildren();
    grid.replaceChildren();
  }
  close.onclick = () => {
    dismiss();
    launch.focus();
  };
  function show() {
    const version = ++revision;
    panel.hidden = false;
    launch.hidden = true;
    run.disabled = false;
    grid.replaceChildren();
    result.replaceChildren();
    const make = (label, type, value, choices) => {
      const field = node("label", "", label);
      const input = node(choices ? "select" : "input");
      if (choices) for (const [v, t] of choices) input.add(new Option(t, v));
      else input.type = type;
      input.setAttribute("aria-label", label);
      input.value = value;
      field.append(input);
      grid.append(field);
      return input;
    };
    const type = $("triggerType").value,
      event = type === "event" ? $("eventType").value : "";
    const options = [["normal", "Typical run"]];
    if (event === "local.overlay.vote-closed")
      options.push(["tie", "Tied vote"], ["empty", "No votes"]);
    if (event === "channel.poll.end")
      options.push(
        ["second", "Desert wins"],
        ["tie", "Tied vote"],
        ["empty", "No votes"],
        ["cancel", "Ended early"],
      );
    if (event === "channel.prediction.end")
      options.push(["second", "Desert wins"], ["cancel", "Canceled"]);
    if (event === "channel.goal.end") options.push(["cancel", "Goal missed"]);
    options.push(
      ["disconnected", "Unavailable device state"],
      ["permission", "Missing Twitch permission"],
    );
    const scenario = make("Scenario", "", "normal", options);
    if (event === "channel.poll.end" || event === "channel.prediction.end")
      grid.append(
        node("small", "", "The sample choices are Snow and Desert. Snow wins the typical run."),
      );
    const args =
      type === "command" || type === "reward"
        ? make(
            type === "reward" ? "Viewer input" : "Command arguments",
            "text",
            type === "reward" ? "Blue" : "sample_target",
          )
        : null;
    const role =
      type === "command"
        ? make(
            "Send as",
            "",
            "viewer",
            ["viewer", "subscriber", "vip", "moderator", "broadcaster"].map((v) => [v, v]),
          )
        : null;
    const metric =
      {
        "channel.raid": ["Raid viewers", 25],
        "channel.cheer": ["Bits", 100],
        "channel.subscription.gift": ["Subscriptions", 5],
        "channel.subscription.message": ["Months", 3],
      }[event] || (event.startsWith("channel.hype_train.") ? ["Level", 3] : null);
    const amount = metric && make(metric[0], "number", metric[1]);
    const seed = make("Random seed", "number", 1);
    seed.closest("label").hidden = true;
    const states = new Map(),
      groups = new Map();
    function collect(tree) {
      if (!tree || typeof tree !== "object") return;
      if (tree.operator && tree.actionId && !tree.actionId.startsWith("twitch.event.")) {
        const id = tree.actionId,
          kind = typeof tree.value;
        if (!states.has(id)) states.set(id, { available: true, state: {} });
        const target = states.get(id);
        const key = tree.field;
        if (typeof (key === "available" ? target : target.state)[key] === "function") return;
        const label = catalog().find((a) => a.id === id)?.label || id;
        const field = make(
          label + " · " + key,
          kind === "number" ? "number" : "text",
          String(tree.value),
          kind === "boolean"
            ? [
                ["true", "Yes"],
                ["false", "No"],
              ]
            : null,
        );
        (key === "available" ? target : target.state)[key] = () =>
          kind === "number"
            ? Number(field.value)
            : kind === "boolean"
              ? field.value === "true"
              : field.value;
      }
      Object.values(tree).forEach(collect);
    }
    try {
      const row = plan();
      seed.closest("label").hidden = !JSON.stringify(row.steps).includes("random");
      collect(row.steps);
      for (const name of row.trigger.inputs || [])
        groups.set("input_" + name, make(name, "text", "Sample"));
    } catch (e) {
      result.append(node("li", "", e.message));
    }
    run.onclick = async () => {
      run.disabled = true;
      result.replaceChildren(node("li", "", "Simulating…"));
      try {
        const row = plan(),
          simulation = {
            steps: row.steps,
            trigger: row.trigger,
            scenario: scenario.value,
            seed: Number(seed.value),
            arguments: args?.value,
            role: role?.value,
            amount: amount ? Number(amount.value) : undefined,
            groupInputs: Object.fromEntries([...groups].map(([key, input]) => [key, input.value])),
            states: JSON.parse(
              JSON.stringify(Object.fromEntries(states), (_, v) =>
                typeof v === "function" ? v() : v,
              ),
            ),
          };
        const roles = ["viewer", "subscriber", "vip", "moderator", "broadcaster"];
        if (role && roles.indexOf(role.value) < roles.indexOf(row.role))
          throw Error("Blocked by access settings. Try " + row.role + " or higher.");
        const answer = await call("preview", { template: "", simulation });
        if (version !== revision) return;
        if (!answer.lines) throw Error("This Core cannot simulate flows yet.");
        result.replaceChildren(
          ...answer.lines.map((line) => {
            const id = line.split(" · ")[1],
              action = catalog().find((a) => a.id === id);
            return node("li", "", action ? line.replace(id, action.label) : line);
          }),
        );
      } catch (error) {
        if (version === revision) result.replaceChildren(node("li", "", error.message));
      } finally {
        if (version === revision) run.disabled = false;
      }
    };
    scenario.focus();
  }
  launch.onclick = show;
  return { dismiss };
};
window.drawAutomationHistory = ({ $, node, rows, messages }) => {
  const host = $("history");
  const key = JSON.stringify(rows);
  if (host.historyKey === key) return;
  host.historyKey = key;
  host.replaceChildren();
  for (const row of rows) {
    const li = node("li"),
      box = node("details");
    box.append(
      node(
        "summary",
        "",
        row.name +
          " · " +
          (row.ok ? "Completed" : messages[row.code] || row.code.replaceAll("_", " ")),
      ),
    );
    const details = [new Date(row.at).toLocaleString(), row.trigger, ...(row.trace || [])].filter(
      Boolean,
    );
    if (row.retryAt)
      details.push("Eligible again at " + new Date(row.retryAt).toLocaleTimeString());
    for (const line of details) box.append(node("div", "", line));
    const copy = node("button", "", "Copy diagnostic summary");
    copy.onclick = async () => {
      const text = [row.code, ...details].join("\n");
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = "Copied";
      } catch {
        const area = node("textarea");
        area.value = text;
        area.readOnly = true;
        copy.replaceWith(area);
        area.select();
      }
    };
    box.append(copy);
    li.append(box);
    host.append(li);
  }
};
