/** Keep editing aids out of the song artwork. The OBS renderer never loads this module. */
/* exported setupSongLayerChoices, setupSongNavigation, syncShapeBar, filterSongPresets */
function setupSongNavigation() {
  const library = $("preset-library"),
    gallery = $("preset-gallery");
  const panel = node("section", "preset-browser"),
    bar = node("div", "preset-actions");
  const close = node("button", "", "Close");
  close.onclick = () => {
    library.open = false;
    library.querySelector("summary").focus();
  };
  const filter = node("select");
  filter.id = "preset-filter";
  filter.setAttribute("aria-label", "Find a layout");
  for (const [id, title] of [
    ["", "All layouts"],
    ["slim", "Compact bars"],
    ["art", "With artwork"],
    ["next", "Next request"],
    ["timer", "With time"],
  ])
    filter.append(new Option(title, id));
  filter.onchange = filterSongPresets;
  const search = node("label", "", "Find a layout");
  search.append(filter);
  bar.append(search, $("reset"), close);
  panel.append(
    bar,
    node(
      "p",
      "",
      "Choose a layout to replace this draft. Undo brings it back. OBS changes only when you save.",
    ),
    gallery,
  );
  library.append(panel);
  const shapeBar = node("div", "shape-bar");
  shapeBar.id = "shape-bar";
  shapeBar.setAttribute("aria-label", "Edit shapes");
  const size = node("span");
  size.id = "selection-size";
  document.querySelector(".preview-footer").prepend(shapeBar, size);
}
function filterSongPresets() {
  const filter = $("preset-filter");
  if (!filter) return;
  let count = 0;
  for (const card of $("preset-gallery").querySelectorAll(".preset-card")) {
    const c = designerPresetConfigs.get(card.dataset.preset);
    const kinds =
      c?.segments
        .filter((segment) => segment.enabled !== false)
        .flatMap((segment) =>
          segment.blocks.filter((block) => block.enabled !== false).map((block) => block.kind),
        ) || [];
    const show =
      !filter.value ||
      {
        slim: c && !c.autoHeight && c.height <= 90,
        art: kinds.includes("artwork"),
        next: kinds.includes("queue"),
        timer: kinds.some((kind) => ["time", "meta", "remaining"].includes(kind)),
      }[filter.value];
    card.hidden = !show;
    if (show) count++;
  }
  const gallery = $("preset-gallery");
  const empty = gallery.querySelector(".no-layouts");
  if (count || !filter.value) empty?.remove();
  else if (!empty && gallery.querySelector(".preset-card")) {
    const reset = node("button", "no-layouts", "No matching layouts. Show all");
    reset.onclick = () => {
      filter.value = "";
      filterSongPresets();
      filter.focus();
    };
    gallery.append(reset);
  }
  requestAnimationFrame(updatePresetThumbnails);
}
function syncShapeBar() {
  const bar = $("shape-bar");
  if (!bar) return;
  $("selection-size").replaceChildren();
  const rows = config.segments.filter((row) => row.enabled);
  const key = JSON.stringify(rows.map((row) => [row.id, row.name]));
  if (bar.dataset.rows !== key) {
    bar.dataset.rows = key;
    bar.replaceChildren(
      ...rows.map((row) => {
        const label = node("button", "canvas-segment-label", row.name || "Segment");
        label.type = "button";
        label.setAttribute("aria-label", "Select segment " + row.name);
        label.title = "Select and position this shape";
        label.onclick = (event) => {
          selectDesignerLayer(row.id, event);
          if (!event.shiftKey && designerSelectedIds().length === 1) enableCanvas();
          updatePieceInspector();
          revealDesignerSelection();
        };
        return label;
      }),
    );
  }
  for (const [i, button] of [...bar.children].entries())
    button.setAttribute("aria-pressed", String(rows[i].id === selectedShapeId));
}

function setupSongLayerChoices(menu, parentChoice, toggle) {
  const hint = node("p", "layer-destination");
  const groups = [
    ["Song details", ["title", "artists", "artwork", "album", "label"]],
    ["Playback", ["progress", "time", "remaining", "provider", "meta", "queue"]],
    ["Layout", ["shape", "group"]],
  ];
  const other = KINDS.filter((k) => !groups.some(([, kinds]) => kinds.includes(k)));
  if (other.length) groups.push(["Other", other]);
  function describeDestination() {
    hint.textContent = parentChoice.value
      ? "Inside " +
        parentChoice.selectedOptions[0].textContent +
        ". The new layer will move with its parent."
      : "On the canvas. This layer will move independently.";
  }
  parentChoice.onchange = describeDestination;
  toggle.addEventListener("click", () => {
    toggle.textContent = menu.hidden ? "+ Add layer" : "Cancel";
    if (!menu.hidden) describeDestination();
  });
  menu.onkeydown = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    toggle.click();
    toggle.focus();
  };
  menu.append(labeled("Add to", parentChoice), hint);
  for (const [heading, kinds] of groups) {
    const types = node("div", "layer-type-buttons");
    types.setAttribute("role", "group");
    types.setAttribute("aria-label", heading);
    for (const kind of kinds) {
      const button = node("button", "", NAMES[kind] || (kind === "shape" ? "Shape" : "Group"));
      button.onclick = () => {
        if (!addHierarchyLayer(kind, parentChoice.value)) return;
        toggle.click();
        revealDesignerSelection();
        $("selection-dock").previousElementSibling?.focus({ preventScroll: true });
      };
      types.append(button);
    }
    menu.append(node("h3", "", heading), types);
  }
}
