/** Apply temporary overrides only to the selected layer's render input. */
globalThis.setupOverlayExamples = (a) => {
  const panel = a.$("widgetExample");
  let current, change;
  function stop() {
    current = null;
    panel.hidden = true;
    panel.replaceChildren();
  }
  function view(doc) {
    if (!current) return doc;
    if (
      !current.visible ||
      !doc.widgets.includes(current) ||
      a.selection.size !== 1 ||
      !a.selection.has(current.id)
    ) {
      stop();
      return doc;
    }
    return {
      ...doc,
      widgets: doc.widgets.map((w) => (w === current ? { ...w, ...change(w) } : w)),
    };
  }
  function start(w) {
    if (!w.visible) return a.notice("Show the layer to test it.");
    stop();
    current = w;
    panel.hidden = false;
    const title = document.createElement("strong");
    title.textContent = "Local test · " + w.name;
    panel.append(title);
    function button(label, fn) {
      const b = document.createElement("button");
      b.textContent = label;
      b.onclick = () => {
        fn();
        a.renderContent();
      };
      panel.append(b);
    }
    change = () => ({});
    if (w.type === "goal") {
      const progress = (percent) => {
        change = (layer) => ({ goalSource: "manual", current: (layer.target * percent) / 100 });
      };
      for (const n of [0, 50, 100, 125]) button(n + "%", () => progress(n));
      progress(50);
    } else if (w.type === "countdown") {
      function countdown(seconds) {
        const endsAt = Date.now() + seconds * 1000;
        change = () => ({ endsAt, countdownPaused: false });
      }
      button("Last 5 seconds", () => countdown(5));
      button("Time’s up", () => countdown(0));
      countdown(5);
    } else {
      let i = 0;
      const index = document.createElement("span");
      button("Previous", () => i--);
      panel.append(index);
      button("Next", () => i++);
      change = (layer) => {
        const count = layer.items.length;
        index.textContent = count
          ? (i = ((i % count) + count) % count) + 1 + " of " + count
          : "Add entries to test";
        return count ? { items: [layer.items[i]] } : {};
      };
    }
    button("Finish test", stop);
    a.renderContent();
  }
  return { start, view, stop };
};
