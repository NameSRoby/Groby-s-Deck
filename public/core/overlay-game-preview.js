/** Draft-only game rehearsal. Every action here stays inside the browser. */
/* global OverlayGameRules */
globalThis.setupOverlayGamePreview = (a, sampleMode, getGames) => {
  const { $ } = a,
    panel = $("gamePreview"),
    rules = OverlayGameRules;
  let current, prior, signature, condition;
  const element = (tag, text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    panel.append(el);
    return el;
  };
  const button = (name, fn) => {
    const b = element("button", name);
    b.type = "button";
    b.onclick = () => {
      try {
        fn();
      } catch (e) {
        a.notice(e.message);
      }
    };
    return b;
  };
  const source = (value) => {
    $("previewSource").value = value;
    $("previewSource").dispatchEvent(new Event("change"));
  };
  const state = () => getGames()[a.doc.id]?.[current.id];
  function set(next) {
    (getGames()[a.doc.id] ??= {})[current.id] = next;
    a.renderContent();
  }
  function run(op, args = {}) {
    if (current && sampleMode())
      void a.gameControl(current, op, args).catch((e) => a.notice(e.message));
  }
  function play(cell) {
    const choice = condition?.value;
    run(current.type === "tile-match" ? "flip" : choice ? "condition" : "mark", {
      cell,
      condition: choice,
    });
  }
  function stop(restore) {
    current = null;
    panel.hidden = true;
    panel.replaceChildren();
    delete $("canvas").dataset.tryBoard;
    if (restore && prior === "live" && sampleMode()) source("live");
  }
  function show(w) {
    const board = rules.boardTypes.includes(w.type);
    const key = JSON.stringify([
      w.name,
      w.type,
      w.items,
      w.entrySource,
      board && rules.conditions(w).map((c) => [c.id, c.name]),
    ]);
    if (signature === key && panel.firstChild) return;
    signature = key;
    panel.hidden = false;
    panel.replaceChildren();
    condition = null;
    element("strong", "Local test · " + w.name);
    if (board) {
      $("canvas").dataset.tryBoard = w.id;
      element(
        "span",
        w.type === "tile-match"
          ? "Click two tiles to find a pair."
          : "Click a square to change it.",
      );
      if (w.type !== "tile-match") {
        condition = element("select", "");
        condition.setAttribute("aria-label", "Test square action");
        condition.add(new Option("Toggle completion", ""));
        for (const c of rules.conditions(w)) condition.add(new Option(c.name, c.id));
      }
    } else if (w.type === "wheel") {
      if (w.entrySource === "chat")
        button("Add test viewers", () => {
          const next = structuredClone(state());
          if (next.entries.length >= 100) throw Error("The wheel already has 100 entries.");
          for (let i = 0; i < 5 && next.entries.length < 100; i++)
            next.entries.push("Viewer " + (next.entries.length + 1));
          next.version++;
          set(next);
        });
      button("Spin", () => run("spin"));
    } else {
      const choices = element("select", "");
      choices.setAttribute("aria-label", "Test vote choice");
      w.items.forEach((name, i) => choices.add(new Option(name, String(i))));
      button("Add test vote", () => {
        const next = structuredClone(state());
        if (!next.open || next.endsAt <= Date.now()) throw Error("Start a test vote first.");
        next.counts[choices.selectedIndex]++;
        next.voterCount++;
        next.version++;
        set(next);
      });
      button("Start test vote", () => run("start"));
      button("End test vote", () => run("close"));
    }
    button("Reset test", () => run("reset"));
    button("Finish test", () => stop(true));
  }
  function sync() {
    if (!current) return;
    const w = a.doc.widgets.find((row) => row === current);
    if (!sampleMode() || !w?.visible || a.selection.size !== 1 || !a.selection.has(w.id))
      return stop(false);
    if (state()?.signature !== rules.signature(w))
      (getGames()[a.doc.id] ??= {})[w.id] = rules.initial(w);
    show(w);
  }
  function start(w) {
    if (!w.visible) return a.notice("Show this layer before testing it.");
    if (!current) prior = $("previewSource").value;
    if (!sampleMode()) source("sample");
    current = w;
    sync();
    if (!current) return;
    if (w.type === "chat-vote" && !state().version && w.items.length >= 2) run("start");
    a.renderContent();
    a.notice("Testing the draft. Nothing is sent to OBS or Twitch.");
  }
  $("canvas").addEventListener(
    "pointerdown",
    (event) => {
      if (!current || a.previewing || event.button !== 0 || !sampleMode()) return;
      const cell = event.target.closest(".bingoCell");
      if (!cell || cell.closest("[data-widget-id]")?.dataset.widgetId !== current.id) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      play([...cell.parentElement.querySelectorAll(".bingoCell")].indexOf(cell) + 1);
    },
    true,
  );
  return { start, sync, stop };
};
