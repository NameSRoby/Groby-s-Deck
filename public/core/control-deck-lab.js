import { deckNode as node } from "./control-deck-dom.js";
import { explainDeckError } from "./control-deck-errors.js";

export function buttonLab({
  request,
  current,
  catalog,
  behavior,
  editors,
  sequenceOptions,
  targetPage,
}) {
  const panel = node("section", "deckLab"),
    controls = node("div", "deckLabControls"),
    input = node("select"),
    scenario = node("select"),
    run = node("button", "primary", "Run simulation"),
    result = node("div", "deckLabResult"),
    history = node("section", "deckLabHistory");
  const label = (title, control) => {
    const l = node("label", "deckField", title);
    l.append(control);
    return l;
  };
  const path = label("Gesture", input),
    caseField = label("Conditions", scenario);
  for (const [key, text] of [
    ["snapshot", "Use reported states"],
    ["match", "Match all · waits succeed"],
    ["miss", "Match none · waits time out"],
    ["unknown", "State unavailable"],
  ])
    scenario.add(new Option(text, key));
  const again = node("button", "", "Try another draw");
  again.hidden = true;
  again.type = run.type = "button";
  const level = node("input");
  level.type = "number";
  const sample = label("Sample value", level);
  controls.append(path, caseField, sample, run, again);
  result.setAttribute("role", "status");
  panel.append(
    node("h3", "", "Test this button"),
    node(
      "p",
      "deckEditorHint",
      "Check an unsaved draft without running actions or changing devices. Reported states stay fixed. Wait times are estimates.",
    ),
    controls,
    result,
    history,
  );
  const actions = new Map(catalog.map((a) => [a.id, a.label]));
  const name = (id) => actions.get(id) || "Missing action";
  const explain = (code) => explainDeckError(Error(code));
  function show(host, data, preview) {
    const summary =
      data.code === "completed"
        ? preview
          ? "Simulation complete · device results unverified"
          : "Completed"
        : (data.failedAction ? name(data.failedAction) + " · " : "") + explain(data.code);
    host.append(
      node("strong", "", summary + " · " + Number((data.duration / 1000).toFixed(3)) + " s"),
    );
    const list = node("ol", "");
    for (const mark of data.trace) {
      const wait =
        mark.waitUntil != null && mark.at != null
          ? "Wait " + (mark.waitUntil - mark.at) / 1000 + " s"
          : "Waiting";
      const text = mark.actionId
        ? (preview ? "Would run · " : "") + name(mark.actionId)
        : mark.phase === "waiting"
          ? wait
          : mark.detail;
      if (text)
        list.append(
          node(
            "li",
            "",
            "Step " +
              mark.step +
              (mark.iteration > 1 ? " · pass " + mark.iteration : "") +
              " — " +
              text,
          ),
        );
    }
    host.append(list);
    if (data.omitted)
      host.append(node("p", "deckEditorHint", data.omitted + " further events omitted."));
  }
  let version = 0,
    seed = 1;
  function refresh() {
    version++;
    seed = 1;
    run.disabled = false;
    result.replaceChildren();
    const folder = behavior.value === "folder";
    const steps = folder ? [] : editors[Number(input.value)].read(false);
    const control =
      behavior.value === "slider" && catalog.find((a) => a.id === steps[0]?.actionId)?.control;
    sample.hidden = control?.type !== "slider";
    if (!sample.hidden) {
      level.min = control.min;
      level.max = control.max;
      level.step = control.step;
      level.required = true;
      level.value = steps[0].params?.[control.parameter] ?? control.min;
    }
    const contains = (type) =>
      steps.some(function visit(step) {
        return (
          step.type === type ||
          ["steps", "then", "else", "otherwise"].some((k) => step[k]?.some(visit))
        );
      });
    caseField.hidden = !contains("if") && !contains("wait-until");
    again.hidden = !contains("random");
    run.textContent = folder ? "Preview destination" : "Run simulation";
    if (!folder && !steps.length) {
      result.textContent = "Add an action in the Actions tab to test this gesture.";
      run.disabled = true;
    }
  }
  async function simulate() {
    const ticket = ++version;
    result.replaceChildren();
    if (behavior.value === "folder") {
      result.textContent = "Would open " + targetPage.selectedOptions[0].textContent + ".";
      return;
    }
    run.disabled = true;
    try {
      const slider = behavior.value === "slider";
      const steps = structuredClone(editors[Number(input.value)].read());
      if (slider && !sample.hidden) {
        if (!level.reportValidity()) return;
        const control = catalog.find((a) => a.id === steps[0].actionId).control;
        steps[0].params[control.parameter] = level.valueAsNumber;
      }
      const data = await request("/api/control-deck/rehearse", "POST", {
        steps,
        scenario: scenario.value,
        slider,
        repeats: slider ? 1 : sequenceOptions.read().repeatCount,
        seed,
      });
      if (ticket === version) {
        show(result, data, true);
        if (slider && !sample.hidden && data.code === "completed")
          result.append(node("p", "", "Sample value · " + level.value));
      }
    } catch (e) {
      if (ticket === version) result.textContent = explainDeckError(e);
    } finally {
      if (ticket === version) run.disabled = false;
    }
  }
  level.oninput = () => {
    version++;
    result.replaceChildren();
    run.disabled = false;
  };
  input.onchange = scenario.onchange = refresh;
  run.onclick = simulate;
  again.onclick = () => {
    seed = (seed + 2654435761) >>> 0;
    void simulate();
  };
  let historyVersion = 0;
  async function open() {
    const toggle = behavior.value === "toggle";
    input.replaceChildren(
      new Option(
        toggle ? "First press" : behavior.value === "slider" ? "Adjust slider" : "Press",
        "0",
      ),
    );
    if (toggle) input.add(new Option("Second press", "1"));
    if (["toggle", "action"].includes(behavior.value) && editors[2].read(false).length)
      input.add(new Option("Hold", "2"));
    path.hidden = input.options.length === 1;
    refresh();
    if (!current) return;
    const ticket = ++historyVersion;
    history.replaceChildren(node("h3", "", "Recent runs of the saved button"));
    try {
      const rows = await request(
        "/api/control-deck/buttons/" + encodeURIComponent(current.id) + "/history",
      );
      if (ticket !== historyVersion) return;
      if (!rows.length)
        history.append(node("p", "deckEditorHint", "No recent runs in this session."));
      for (const row of rows) {
        const box = node("details");
        box.append(
          node(
            "summary",
            "",
            new Date(row.at).toLocaleString() +
              " · " +
              { press: "Press", second: "Second press", hold: "Hold" }[row.trigger] +
              " · " +
              (row.code === "completed" ? "Completed" : explain(row.code)),
          ),
        );
        show(box, row, false);
        history.append(box);
      }
    } catch (e) {
      if (ticket === historyVersion) history.append(node("p", "", explainDeckError(e)));
    }
  }
  return { label: "Test", panel, open };
}
