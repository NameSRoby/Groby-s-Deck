import { autoSaveSettings } from "./auto-save-settings.js";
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
    status.textContent = String(message).includes("music_design_conflict")
      ? "Music settings changed elsewhere. Reload saved settings and try again."
      : message;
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
  function values(design) {
    return Object.fromEntries(
      ids.map((id) => [id, bounds.includes(id) ? design[id] : design.behaviors[id]]),
    );
  }
  function reflect(design) {
    baseline = values(design);
    for (const id of ids) input(id).value = baseline[id];
    updateLengths();
  }
  async function load(force = false) {
    if (busy || (!force && autosave.pending())) return;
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
      autosave.reset();
      reflect(view.design);
      notice(force ? "Saved Music-to-Light settings loaded." : "");
    } catch (error) {
      reload.hidden = false;
      notice(error.message, true);
    } finally {
      setBusy(false);
    }
  }
  const autosave = autoSaveSettings({
    form,
    retry: save,
    reload,
    report: notice,
    saved: "Music-to-Light behavior saved.",
    async persist() {
      const edits = ids
        .filter((id) => !input(id).disabled)
        .map((id) => [id, Number(input(id).value)])
        .filter(([id, value]) => value !== baseline[id]);
      if (!edits.length) return;
      const {
        value: { design, designRevision },
      } = await request(operator);
      const current = values(design);
      for (const [id, value] of edits) {
        if (current[id] !== baseline[id] && current[id] !== value)
          throw Error("This setting changed elsewhere. Reload saved settings and try again.");
        (bounds.includes(id) ? design : design.behaviors)[id] = value;
      }
      if (design.minimumBrightness > design.maximumBrightness)
        throw new Error("Minimum brightness must be at or below maximum brightness.");
      const { value: saved } = await request("/api/music-to-light/call", {
        method: "POST",
        body: JSON.stringify({
          capability: "music.styles.v1",
          method: "configure",
          ifDesignRevision: designRevision,
          payload: design,
        }),
      });
      const confirmed = values(saved);
      for (const id of ids) {
        const control = input(id);
        if (Number(control.value) === baseline[id] && !edits.some(([key]) => key === id))
          control.value = confirmed[id];
      }
      baseline = confirmed;
      updateLengths();
    },
  });
  input("openingStyle").onchange = updateLengths;
  input("endingStyle").onchange = updateLengths;
  reload.onclick = () => {
    autosave.reset();
    void load(true);
  };
  return { load };
}
