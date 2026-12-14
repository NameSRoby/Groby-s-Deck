export function initStudioLayers({
  session,
  model,
  $,
  round,
  pick,
  showEditor,
  timeline,
  duplicateClip,
  mark,
  edit,
  modeUi,
  activateTimeline,
}) {
  $("roomAnimationLength").onchange = ({ target }) => {
    const previous = session.animation.length;
    const length = Number(target.value);
    const combined = model.activeSteps(session.animation).length > 0;
    const minimum = combined
      ? Math.max(
          model.sequence.duration(model.activeSteps(session.animation)),
          ...session.animation.layers.map(({ end }) => end),
        )
      : 1;
    if (!target.validity.valid || length < minimum) {
      target.value = previous;
      return;
    }
    session.animation.length = length;
    for (const key of combined ? [] : session.animation.layers) {
      key.start = Math.round((key.start / previous) * length * 10) / 10;
      key.end = Math.min(
        length,
        Math.max(key.start + 0.1, Math.round((key.end / previous) * length * 10) / 10),
      );
      key.start = Math.min(key.start, Math.round((key.end - 0.1) * 10) / 10);
      model.fitLayerFades(key);
    }
    session.time = Math.min(session.time, length);
    $("roomAnimationScrub").max = length;
    mark();
    edit();
  };
  function addLayer(item) {
    activateTimeline("layer");
    if (session.animation.layers.length >= 64) return;
    let track = 1;
    while (
      session.animation.layers.some(
        (other, index) =>
          (other.track || index + 1) === track && item.start < other.end && other.start < item.end,
      )
    )
      track++;
    item.track = track;
    session.animation.layers.push(item);
    pick(item);
    session.layerIndex = session.animation.layers.length - 1;
    session.selectedTrack = "layer";
    session.editingPlacement = false;
    mark();
    modeUi();
    timeline.focus(session.layerIndex);
  }
  const effectPicker = $("roomLayerPick");
  for (const [label, entries] of [
    ["Build a layer", Object.entries(model.types).filter(([id]) => !model.effect(id))],
    [
      "Room effects",
      model.patterns.catalog
        .filter(({ strip }) => !strip)
        .map(({ id, name }) => ["fx-" + id, name]),
    ],
    [
      "Strip patterns",
      model.patterns.catalog.filter(({ strip }) => strip).map(({ id, name }) => ["fx-" + id, name]),
    ],
  ]) {
    const group = Object.assign(document.createElement("optgroup"), { label });
    group.append(...entries.map(([value, name]) => new Option(name, value)));
    effectPicker.add(group);
  }
  $("roomLayerAdd").onclick = () => {
    const effect = model.effect(effectPicker.value);
    const start = Math.min(299.9, Math.floor(session.time * 10) / 10);
    const end = Math.min(300, round(start + 2));
    const item = effect ? model.effectLayer(effect.id, end) : model.layer(effectPicker.value, end);
    item.start = start;
    addLayer(item);
    if (item.type === "formula" || item.type === "keyframes")
      showEditor(item.type === "keyframes" ? "curves" : "motion");
  };
  $("roomLayerCopy").onclick = () => duplicateClip(session.animation.layers[session.layerIndex]);
  $("roomLayerRemove").onclick = () => {
    session.animation.layers.splice(session.layerIndex, 1);
    session.layerIndex = Math.min(session.layerIndex, session.animation.layers.length - 1);
    session.selectedTrack = session.animation.layers.length
      ? "layer"
      : model.activeSteps(session.animation).length
        ? "step"
        : "fixture";
    mark();
    modeUi();
  };
  function move(change) {
    const next = session.layerIndex + change;
    [session.animation.layers[next], session.animation.layers[session.layerIndex]] = [
      session.animation.layers[session.layerIndex],
      session.animation.layers[next],
    ];
    session.layerIndex = next;
    mark();
    edit();
  }
  $("roomLayerUp").onclick = () => move(1);
  $("roomLayerDown").onclick = () => move(-1);
}
