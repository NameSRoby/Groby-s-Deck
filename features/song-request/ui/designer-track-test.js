/** Preview inputs live only in this editor. Never write these to overlay profiles. */
/* exported setupTrackTest, testTrackData, trackQueue */
const testTrackData = {
  title: "Midnight City",
  artist: "The Midnight Sessions",
  album: "Live on stream",
  progress: 42,
  queue: 2,
  cover: true,
};
function trackQueue() {
  return ["Second track", "Third track", "Fourth track", "Fifth track", "Sixth track"]
    .slice(0, testTrackData.queue)
    .map((query, index) => ({ id: "sample-next-" + index, query }));
}
function setupTrackTest() {
  const test = $("designer-playback-test"),
    panel = $("designer-playback-settings");
  const open = node("button", "", "Test track");
  open.id = "open-track-test";
  open.onclick = () => {
    panel.open = true;
    test.open = true;
    requestAnimationFrame(() => {
      const body = panel.lastElementChild;
      body.scrollTop += test.getBoundingClientRect().top - body.getBoundingClientRect().top - 58;
      test.firstElementChild.focus({ preventScroll: true });
    });
  };
  document.querySelector(".preview-footer").append(open);
  const fields = node("div", "sample-track-fields");
  const defaults = { ...testTrackData };
  const inputs = [];
  for (const [key, name, type] of [
    ["title", "Song title", "text"],
    ["artist", "Artist", "text"],
    ["album", "Album", "text"],
    ["progress", "Progress (%)", "range"],
    ["queue", "Songs queued", "number"],
    ["cover", "Include artwork", "checkbox"],
  ]) {
    const input = node("input");
    input.type = type;
    input.id = "demo-" + key;
    if (type === "text") input.maxLength = 180;
    if (type === "range" || type === "number") {
      input.min = 0;
      input.max = key === "queue" ? 5 : 100;
      input.step = 1;
    }
    const sync = () => {
      if (type === "checkbox") input.checked = testTrackData[key];
      else input.value = testTrackData[key];
    };
    inputs.push(sync);
    sync();
    input.oninput = () => {
      if (!input.validity.valid || (type === "number" && !input.value)) return;
      testTrackData[key] =
        type === "checkbox" ? input.checked : type === "text" ? input.value : input.valueAsNumber;
      if (key === "title") $("demo-long-title").checked = demoLongTitle = false;
      if (key === "progress") demoObservedAt = Date.now();
      renderPreview();
    };
    input.onblur = sync;
    fields.append(labeled(name, input));
  }
  const reset = node("button", "", "Reset test track");
  reset.onclick = () => {
    Object.assign(testTrackData, defaults);
    for (const sync of inputs) sync();
    $("demo-long-title").checked = demoLongTitle = false;
    demoObservedAt = Date.now();
    renderPreview();
  };
  test.lastElementChild.append(
    node("h3", "behavior-heading", "Test track"),
    fields,
    reset,
    node(
      "p",
      "behavior-test-help",
      "These details stay in the preview. They never enter your queue or OBS.",
    ),
  );
}
