import { deckNode as node } from "./control-deck-dom.js";
import { parseSteps, writeSteps } from "./control-deck-script.js";

export function editScript({ catalog, editor, target, apply }) {
  const original = editor.read(false);
  const dialog = node("dialog", "deckEditor deckScript");
  dialog.id = "deckScriptEditor";
  dialog.setAttribute("aria-labelledby", "deckScriptTitle");
  const title = node("h2", "", "Edit script · " + target);
  title.id = "deckScriptTitle";
  const heading = node("div", "deckEditorHeading");
  heading.append(title);
  const source = node("textarea");
  source.setAttribute("aria-label", "Button script");
  source.spellcheck = false;
  source.maxLength = 120000;
  source.value = writeSteps(original);
  source.placeholder = "repeat 2\n  wait 500ms\nend";
  const tools = node("div", "deckScriptTools"),
    chooser = node("select");
  chooser.setAttribute("aria-label", "Insert action");
  chooser.add(new Option("Insert action…", ""));
  const entries = catalog.filter((action) => action.kind !== "condition");
  for (const action of entries)
    chooser.add(new Option(action.group + " · " + action.label, action.id));
  const notice = node("p", "deckEditorNotice");
  notice.setAttribute("role", "status");
  const preview = node("ol", "deckScriptPreview");
  const lookup = new Map(entries.map((row) => [row.id, row.label]));
  function insert(code) {
    const start = source.selectionStart,
      end = source.selectionEnd;
    const before = start && source.value[start - 1] !== "\n" ? "\n" : "";
    const after = source.value[end] === "\n" ? "" : "\n";
    source.setRangeText(before + code + after, start, end, "end");
    source.focus();
    check();
  }
  chooser.onchange = () => {
    const action = entries.find((row) => row.id === chooser.value);
    if (action) insert(writeSteps([{ actionId: action.id, params: action.defaults }]));
    chooser.value = "";
  };
  tools.append(chooser);
  function button(label, fn) {
    const control = node("button", "", label);
    control.type = "button";
    control.onclick = fn;
    return control;
  }
  const blocks = node("select");
  blocks.setAttribute("aria-label", "Insert block");
  blocks.add(new Option("Insert block…", ""));
  for (const [name, code] of [
    ["Wait", "wait 1s"],
    ["Repeat", "repeat 2\n  wait 500ms\nend"],
    ["Pick one", "random\n  wait 1s\n  wait 2s\nend"],
    ["In order", "sequence\n  wait 1s\nend"],
    ["Together", "parallel\n  wait 1s\nend"],
  ])
    blocks.add(new Option(name, code));
  blocks.onchange = () => {
    if (blocks.value) insert(blocks.value);
    blocks.value = "";
  };
  tools.append(blocks);
  const body = node("div", "deckScriptBody"),
    guide = node("div", "deckScriptGuide");
  guide.append(node("strong", "", "Flow preview"), preview);
  body.append(source, guide);
  const help = node("details", "deckScriptHelp");
  help.append(
    node("summary", "", "Instructions and examples"),
    node(
      "pre",
      "",
      [
        'run action.id {"field":"value"}',
        'type "Hello"',
        'keys "Ctrl+Shift+M"',
        'open "https://example.com"',
        "wait 500ms  /  wait 2s  /  wait 1m",
        "if action.id available equals true",
        "  repeat 2",
        "    run action.id",
        "  end",
        "else",
        "  wait 1s",
        "end",
        "Use end to close blocks. A wait-until block can have a timeout branch.",
        "Use remember and restore for supported OBS values. Lines starting with # are notes and are omitted when converted.",
      ].join("\n"),
    ),
  );
  const footer = node("div", "deckEditorActions");
  const use = button("Apply to draft", () => {
    const steps = check();
    if (!steps) return;
    editor.replace(steps);
    apply();
    dialog.close();
  });
  use.className = "primary";
  footer.append(
    button("Cancel", () => dialog.close()),
    use,
  );
  function check() {
    preview.replaceChildren();
    try {
      const steps = parseSteps(source.value, catalog);
      let count = 0;
      function summarize(nodes, depth = 0) {
        for (const row of nodes) {
          if (++count > 256) throw Error("Keep the script to 256 steps or fewer.");
          const label =
            row.type === "if"
              ? row.condition.match
                ? row.condition.match === "all"
                  ? "Match all conditions"
                  : "Match any condition"
                : "Check " +
                  (lookup.get(row.condition.actionId) || row.condition.actionId) +
                  " · " +
                  row.condition.field +
                  " " +
                  row.condition.operator +
                  " " +
                  row.condition.value
              : row.type === "wait-until"
                ? "Wait until · timeout " + row.timeoutMs + " ms"
                : row.type === "repeat"
                  ? "Repeat × " + row.count
                  : row.type === "random"
                    ? "Pick one"
                    : row.type ||
                      (row.actionId === "deck.wait"
                        ? "Wait " + row.params.durationMs + " ms"
                        : lookup.get(row.actionId));
          const li = node("li", "", label);
          li.style.paddingInlineStart = depth * 12 + "px";
          preview.append(li);
          if (row.steps) summarize(row.steps, depth + 1);
          if (row.otherwise?.length) {
            preview.append(node("li", "", "On timeout"));
            summarize(row.otherwise, depth + 1);
          }
          if (row.then) {
            summarize(row.then, depth + 1);
            if (row.else.length) {
              preview.append(node("li", "", "Otherwise"));
              summarize(row.else, depth + 1);
            }
          }
        }
      }
      summarize(steps);
      notice.dataset.error = "false";
      notice.textContent = "Ready to convert · " + count + " steps";
      use.disabled = false;
      return steps;
    } catch (error) {
      preview.replaceChildren();
      use.disabled = true;
      notice.dataset.error = "true";
      notice.textContent = source.value.trim()
        ? error.message
        : "Insert an action or type an instruction to start.";
    }
  }
  source.oninput = check;
  dialog.append(
    heading,
    node(
      "p",
      "deckEditorHint",
      "Write deck instructions, one per line. Applying replaces this flow with editable blocks. Nothing runs until you press the saved button.",
    ),
    tools,
    body,
    notice,
    help,
    footer,
  );
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  check();
  dialog.showModal();
  source.focus();
  source.setSelectionRange(source.value.length, source.value.length);
}

export function addActionShortcuts({ catalog, quickActions, choose, targetEditor }) {
  const keyboard = node("button", "deckKeyboardPreset", "⌨ Keyboard key");
  keyboard.type = "button";
  function addShortcut(id, control) {
    const action = catalog.find((row) => row.id === id);
    if (!action) return;
    control.type = "button";
    control.onclick = () => {
      const area = targetEditor().host;
      choose(action);
      const params = area.querySelectorAll("[data-deck-parameter]");
      params[params.length - 1]?.focus();
    };
    quickActions.append(control);
  }
  addShortcut("native.hotkey", keyboard);
  addShortcut("native.text", node("button", "", "Type text"));
  addShortcut("native.open", node("button", "", "Open app or URL"));
}
