/** A temporary process selection never includes a file path or system audio. */
window.installSongMeter = function (page, picker, usesService) {
  const panel = document.createElement("details");
  panel.className = "playerSetupCard";
  panel.id = "songMeterSetup";
  panel.innerHTML = `<summary><strong>Song loudness</strong> · Check audio or choose an app</summary>
 <p>Play a song on this PC. Test measures about nine seconds without adjusting volume.</p>
 <div class="actions"><label>Service<select></select></label><label>Audio source<select></select></label>
 <button type="button">Refresh apps</button><button type="button">Test meter</button><button type="button">Use source</button></div>
 <p role="status" aria-live="polite"></p>
 <small>Automatic follows the player. A manual choice is for this service, including Combined, until the app or Core restarts. All sounds in the selected app count. Changes apply to the next song. Headroom and output limits can prevent reaching the target.</small>`;
  page.append(panel);
  const [service, apps] = panel.querySelectorAll("select"),
    [refresh, test, apply] = panel.querySelectorAll("button"),
    status = panel.querySelector("p[role]");
  const messages = {
    source:
      "No matching audio. Start local playback, refresh apps, then choose the app making sound.",
    expired: "The selected app closed. Refresh apps and choose again.",
    ambiguous: "Several players matched. Choose the active app and test it.",
    quiet:
      "No usable signal. Check mute, exclusive mode or protected playback. Try another local song.",
    unavailable:
      "Capture unavailable. Check the desktop audio helper and Windows build (20348 or later).",
  };
  let generation = 0,
    active,
    saved = "",
    signature = "";
  const send = (action, body = {}) =>
    call("song.player.preferences.v1", "meter", { provider: service.value, action, ...body });
  function cancel() {
    generation++;
    if (active) void send("cancel", active).catch(() => {});
    active = null;
    test.textContent = "Test meter";
  }
  function controls(loading = false) {
    apps.disabled = loading;
    apply.disabled = loading || apps.value === saved;
    test.disabled = loading;
  }
  async function load(save = false) {
    cancel();
    const id = generation;
    controls(true);
    status.textContent = "Checking active audio apps…";
    try {
      const result = await send(save ? "select" : "list", save ? { choice: apps.value } : {});
      if (id !== generation) return;
      if (!result.ok) throw Error(result.reason);
      saved = result.choice;
      apps.replaceChildren(new Option("Automatic", ""));
      for (const row of result.apps) apps.add(new Option(row.label, row.key));
      apps.value = saved;
      if (apps.selectedIndex < 0) apps.value = "";
      controls();
      status.textContent =
        (save ? "Source saved for the next song. " : "") +
        (result.detected
          ? "Listening source · " + result.detected
          : messages[result.reason] || messages.source);
    } catch (e) {
      if (id === generation)
        status.textContent =
          messages[e.message] ||
          "Could not list audio apps. Check that Core and Song Request are up to date, then refresh.";
    }
  }
  test.onclick = async () => {
    if (active) {
      cancel();
      status.textContent = "Test stopped.";
      return;
    }
    const id = ++generation;
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("");
    active = { provider: service.value, token, choice: apps.value };
    test.textContent = "Stop test";
    status.textContent = "Measuring local audio…";
    try {
      const start = Date.now();
      while (id === generation) {
        const result = await send("test", active);
        if (id !== generation) return;
        if (!result.pending) {
          status.textContent =
            result.ok && Number.isFinite(result.lufs)
              ? "Measured " +
                result.lufs.toFixed(1) +
                " LUFS · volume unchanged." +
                (apps.value !== saved ? " Choose Use source to keep this choice." : "")
              : messages[result.reason] || messages.unavailable;
          break;
        }
        if (Date.now() - start > 21000) throw Error();
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
    } catch {
      if (id === generation) status.textContent = messages.unavailable;
    } finally {
      if (id === generation) cancel();
    }
  };
  apps.onchange = () => {
    cancel();
    controls();
    status.textContent = "Test this choice or use it for the next song.";
  };
  service.onchange = refresh.onclick = () => load();
  apply.onclick = () => load(true);
  function update(visible) {
    if (!visible || !panel.open) {
      cancel();
      signature = "";
      return;
    }
    const options = Array.from(picker.options).filter(
      (o) => o.value !== "combined" && (o.value === picker.value || usesService(o.value)),
    );
    const key = options.map((o) => o.value).join(",");
    if (key === signature && key) return;
    signature = key;
    service.replaceChildren(...options.map((o) => new Option(o.text, o.value)));
    if (key) void load();
    else {
      controls(true);
      status.textContent = "Choose your Combined services first.";
    }
  }
  panel.ontoggle = () => update(!page.hidden);
  return update;
};
