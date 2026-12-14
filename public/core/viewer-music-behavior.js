export function initViewerMusicBehavior(request) {
  const $ = (id) => document.getElementById(id);
  const form = $("viewerMusicBehaviorForm"),
    fields = $("viewerMusicBehaviorFields"),
    save = $("saveViewerMusicBehavior"),
    reload = $("reloadViewerMusicBehavior");
  const operator = "/api/music-to-light/operator";
  const bounds = ["minimumBrightness", "maximumBrightness"];
  const timing = ["openingStyle", "openingMs", "endingStyle", "endingMs"];
  const ids = [...bounds, ...timing];
  const input = (id) => form.elements.namedItem(id);
  let baseline = null,
    busy = false;

  function notice(message, bad = false) {
    const status = $("viewerMusicBehaviorNotice");
    status.textContent = message;
    status.classList.toggle("bad", bad);
  }
  function setBusy(value) {
    busy = value;
    save.disabled = fields.disabled = busy || !baseline;
    reload.disabled = busy;
  }
  function updateLengths() {
    for (const phase of ["opening", "ending"])
      input(phase + "Ms").disabled = Number(input(phase + "Style").value) === 0;
  }
  function reflect(design) {
    baseline = Object.fromEntries(
      ids.map((id) => [id, bounds.includes(id) ? design[id] : design.behaviors[id]]),
    );
    for (const id of ids) input(id).value = baseline[id];
    updateLengths();
  }
  async function load(force = false) {
    if (busy || (baseline && !force)) return;
    setBusy(true);
    notice("Loading Music-to-Light settings…");
    try {
      const [{ value: view }, catalog] = await Promise.all([
        request(operator),
        baseline ? null : request("/api/music-to-light/catalog"),
      ]);
      if (!view.installed) throw new Error("Music-to-Light is unavailable on this installation.");
      if (catalog) {
        for (const id of timing) {
          const field = catalog.value.behaviors.find((behavior) => behavior.id === id);
          if (!field) throw new Error("Music-to-Light timing controls are unavailable.");
          const control = input(id);
          if (field.choices) {
            control.replaceChildren(
              ...Object.entries(field.choices).map(([value, name]) => new Option(name, value)),
            );
          } else {
            control.min = field.min;
            control.max = field.max;
            control.step = "any";
          }
        }
      }
      reflect(view.design);
      notice(force ? "Saved Music-to-Light settings loaded." : "");
    } catch (error) {
      notice(error.message, true);
    } finally {
      setBusy(false);
    }
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (busy || !baseline) return;
    const edits = ids
      .map((id) => [id, Number(input(id).value)])
      .filter(([id, value]) => value !== baseline[id]);
    setBusy(true);
    try {
      const {
        value: { design },
      } = await request(operator);
      for (const [id, value] of edits) {
        (bounds.includes(id) ? design : design.behaviors)[id] = value;
      }
      if (design.minimumBrightness > design.maximumBrightness)
        throw new Error("Minimum brightness must be at or below maximum brightness.");
      const { value: saved } = await request("/api/music-to-light/call", {
        method: "POST",
        body: JSON.stringify({
          capability: "music.styles.v1",
          method: "configure",
          payload: design,
        }),
      });
      reflect(saved);
      notice("Music-to-Light behavior saved.");
    } catch (error) {
      notice(error.message, true);
    } finally {
      setBusy(false);
    }
  };
  input("openingStyle").onchange = updateLengths;
  input("endingStyle").onchange = updateLengths;
  reload.onclick = () => load(true);
  return { load };
}
