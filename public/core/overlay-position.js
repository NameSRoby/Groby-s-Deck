/** Position fields operate on the unlocked part of the selection. */
globalThis.renderOverlayPosition = (a, host, field) => {
  const rows = a.selected();
  const unlocked = (targets) => targets.filter((row) => !row.locked);
  const editable = unlocked(rows);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const bounds = (targets, axis, size) => ({
    start: Math.min(...targets.map((row) => row[axis])),
    end: Math.max(...targets.map((row) => row[axis] + row[size])),
  });
  const move = (targets, axis, size, destination) => {
    if (!targets.length) return;
    const { start, end } = bounds(targets, axis, size);
    const delta = clamp(destination, 0, a.doc[size] - (end - start)) - start;
    if (delta) a.change(() => targets.forEach((row) => (row[axis] += delta)));
  };
  const geometry = document.createElement("div");
  geometry.className = "positionGeometry";
  const addNumber = (name, key, options) => {
    const input = field(name, key, "number", {
      step: "any",
      disabled: !editable.length,
      ...options,
    });
    geometry.append(input.parentElement);
  };
  const displayed = editable.length ? editable : rows;
  const commonValue = (targets, key) =>
    targets.every((row) => row[key] === targets[0][key]) ? targets[0][key] : null;
  const toggle = (name, key, targets, filter) => {
    const value = commonValue(targets, key);
    field(name, key, "checkbox", {
      read: () => value,
      mixed: value === null,
      disabled: key === "lockRatio" && !editable.length,
      commit: (selected, next) => {
        const changes = filter(selected).filter((row) => row[key] !== next);
        if (changes.length) a.change(() => changes.forEach((row) => (row[key] = next)));
      },
    });
  };

  if (rows.length === 1) field("Layer name", "name");
  if (rows.length > 1 || !editable.length) {
    const note = document.createElement("p");
    note.className = "positionNote";
    note.textContent = !editable.length
      ? "Unlock the selection to edit its position or size."
      : editable.length !== rows.length
        ? "Position changes apply to unlocked layers."
        : "X and Y move the selection together.";
    host.append(note);
  }
  for (const [name, axis, size] of [
    ["X", "x", "width"],
    ["Y", "y", "height"],
  ]) {
    const { start, end } = bounds(displayed, axis, size);
    addNumber(name, axis, {
      min: 0,
      max: a.doc[size] - (end - start),
      read: () => bounds(displayed, axis, size).start,
      commit: (selected, next) => move(unlocked(selected), axis, size, next),
    });
  }
  const resize = (targets, key, value) => {
    const changes = unlocked(targets).map((row) => {
      if (!row.lockRatio) return [row, { [key]: value }];
      const factor = clamp(
        value / row[key],
        Math.max(20 / row.width, 20 / row.height),
        Math.min(a.doc.width / row.width, a.doc.height / row.height),
      );
      return [
        row,
        {
          width: clamp(row.width * factor, 20, a.doc.width),
          height: clamp(row.height * factor, 20, a.doc.height),
        },
      ];
    });
    if (changes.some(([row, patch]) => Object.keys(patch).some((key) => row[key] !== patch[key])))
      a.change(() => changes.forEach(([row, patch]) => Object.assign(row, patch)));
  };
  for (const [name, key] of [
    ["Width", "width"],
    ["Height", "height"],
  ]) {
    addNumber(name, key, {
      min: 20,
      max: a.doc[key],
      mixed: commonValue(displayed, key) === null,
      read: () => commonValue(displayed, key),
      commit: (selected, next) => resize(selected, key, next),
    });
  }
  addNumber("Rotation (degrees)", "rotation", {
    min: -360,
    max: 360,
    mixed: commonValue(displayed, "rotation") === null,
    read: () => commonValue(displayed, "rotation"),
    commit: (selected, next) => {
      const changes = unlocked(selected).filter((row) => row.rotation !== next);
      if (changes.length) a.change(() => changes.forEach((row) => (row.rotation = next)));
    },
  });
  host.append(geometry);
  toggle("Keep aspect ratio when resizing", "lockRatio", displayed, unlocked);
  toggle("Lock layer", "locked", rows, (targets) => targets);

  const tools = document.createElement("div");
  tools.className = "alignTools";
  tools.setAttribute("role", "group");
  tools.setAttribute("aria-label", "Align on canvas");
  for (const [name, axis, size, anchor] of [
    ["Align left", "x", "width", 0],
    ["Center horizontally", "x", "width", 0.5],
    ["Align right", "x", "width", 1],
    ["Align top", "y", "height", 0],
    ["Center vertically", "y", "height", 0.5],
    ["Align bottom", "y", "height", 1],
  ]) {
    const button = document.createElement("button");
    button.textContent = name;
    button.title = name + " on canvas";
    button.disabled = !editable.length;
    button.onclick = () => {
      const targets = unlocked(a.selected());
      if (!targets.length) return;
      const { start, end } = bounds(targets, axis, size);
      move(targets, axis, size, (a.doc[size] - (end - start)) * anchor);
    };
    tools.append(button);
  }
  host.append(tools);
};
