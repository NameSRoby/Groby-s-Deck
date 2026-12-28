/** Opening this dialog must never change the selected live provider. */
window.openCombinedPreview = async function (request, activate, restore) {
  const existing = document.getElementById("combinedPreview");
  if (existing) {
    existing.querySelector("header button").focus();
    return;
  }
  const dialog = document.createElement("dialog");
  dialog.id = "combinedPreview";
  dialog.setAttribute("aria-labelledby", "combinedTitle");
  dialog.innerHTML = `<header><h2 data-mark="combined" id="combinedTitle">Combined playback</h2><button type="button">Close</button></header>
 <p>Choose a main player for plain searches. Use a provider prefix or track link to switch sources.</p>
 <form hidden>
 <fieldset><legend>Players</legend></fieldset>
 <label>When requests finish<select name="background"><option value="resume">Resume main player if previously playing</option><option value="idle">Stay idle</option></select></label>
 <label>Test routing · one per line<textarea rows="3" maxlength="10020"></textarea></label>
 <footer><button type="button">Preview order</button><button type="button">Save setup</button><button type="button" class="primary">Start Combined</button></footer>
 </form><p role="status">Loading providers...</p><ol></ol>`;
  document.querySelector(".playerProviderPicker").append(dialog);
  const form = dialog.querySelector("form"),
    status = dialog.querySelector("[role=status]"),
    list = dialog.querySelector("ol"),
    background = form.elements.background;
  dialog.querySelector("header button").onclick = () => dialog.close();
  dialog.onclose = () => {
    dialog.remove();
    if ($("songPlayerProvider").value !== "combined") return;
    restore();
    document.querySelector('[data-choice-value="combined"]')?.focus();
  };
  dialog.onkeydown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    }
  };
  dialog.show();
  try {
    const data = await request({ action: "open" });
    if (!data.ok) throw Error(data.code);
    if (!dialog.open) return;
    const { providers, profile, collections } = data;
    const names = new Map(providers.map((p) => [p.id, p.name]));
    const roles = new Map();
    let main = profile.main;
    const field = form.querySelector("fieldset");
    for (const provider of providers) {
      const row = document.createElement("div"),
        title = document.createElement("span");
      title.dataset.mark = provider.id;
      title.textContent =
        provider.name + (provider.aliases.length ? " (" + provider.aliases.join(", ") + ")" : "");
      const select = document.createElement("select");
      select.setAttribute("aria-label", provider.name + " role");
      select.add(new Option("Main", "main"));
      select.add(new Option("Enabled", "enabled"));
      select.add(new Option("Off", "off"));
      select.value =
        provider.id === main ? "main" : profile.enabled.includes(provider.id) ? "enabled" : "off";
      roles.set(provider.id, select);
      select.onchange = () => {
        if (select.value === "main" && provider.id !== main) {
          roles.get(main).value = "enabled";
          main = provider.id;
        } else if (provider.id === main && select.value !== "main") {
          const other = providers.find((p) => p.id !== main && roles.get(p.id).value === "enabled");
          if (other) {
            main = other.id;
            roles.get(main).value = "main";
          } else select.value = "main";
        }
      };
      row.append(title, select);
      field.append(row);
    }
    const group = document.createElement("optgroup");
    group.label = "Groby's Deck playlists";
    for (const collection of collections)
      group.append(
        new Option(collection.name + " (" + collection.count + ")", "library:" + collection.id),
      );
    if (group.children.length) background.append(group);
    background.value =
      profile.background === "playlist" ? "library:" + profile.collectionId : profile.background;
    const input = form.querySelector("textarea"),
      save = form.querySelector("footer button:nth-child(2)"),
      start = form.querySelector("footer button:last-child"),
      preview = form.querySelector("footer button:first-child");
    let busy = false;
    function refresh() {
      for (const select of roles.values()) select.parentElement.dataset.role = select.value;
      list.replaceChildren();
      const other = providers.find((p) => p.id !== main && roles.get(p.id).value === "enabled");
      input.placeholder = "Song name or link\n" + (other?.id || "provider") + " artist and title";
      preview.disabled = save.disabled = start.disabled = busy || !other || !background.value;
      status.textContent = !other
        ? "Enable at least one more player. Open any selected desktop apps before starting."
        : !background.value
          ? "Choose a background source."
          : names.get(main) + " handles unprefixed requests. Links select their own provider.";
    }
    form.oninput = refresh;
    form.onchange = refresh;
    async function run(action) {
      if (busy) return;
      const requests = input.value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      if (
        action === "preview" &&
        (requests.length > 20 || requests.some((line) => line.length > 500))
      ) {
        status.textContent = "Use up to 20 lines of 500 characters each.";
        return;
      }
      const payload = {
        action,
        main,
        enabled: [...roles].filter(([, select]) => select.value !== "off").map(([id]) => id),
        background: background.value,
      };
      if (background.value.startsWith("library:")) {
        payload.collectionId = background.value.slice(8);
        payload.background = "playlist";
      }
      if (action === "preview") payload.requests = requests;
      busy = true;
      for (const control of form.elements) control.disabled = true;
      list.replaceChildren();
      try {
        const reply = await request(action === "start" ? { ...payload, action: "save" } : payload);
        if (!reply.ok) throw Error(reply.code);
        if (action === "start" && dialog.open) {
          const chosen = await call("song.player.preferences.v1", "select", { player: "combined" });
          if (!chosen.ok) throw Error(chosen.code);
          await activate();
          dialog.close();
          return;
        }
        if (action === "save") {
          status.textContent = "Setup saved. Live playback is unchanged.";
          return;
        }
        reply.results.forEach((result, i) => {
          const row = document.createElement("li");
          row.textContent = result.error
            ? "Skipped · " + requests[i] + " — " + result.error
            : result.position +
              ". " +
              names.get(result.provider) +
              " · " +
              result.query +
              " (" +
              result.via +
              ")";
          list.append(row);
        });
        const end = reply.after;
        status.textContent =
          "After requests — " +
          (end.state === "restored"
            ? "resume " + names.get(main) + " if it was playing."
            : end.state === "playing"
              ? names.get(end.provider) + " · " + end.title
              : end.state === "unavailable"
                ? "no eligible playlist tracks."
                : "stay idle.");
      } catch (error) {
        status.textContent = error.message || "Unable to preview.";
      } finally {
        busy = false;
        for (const control of form.elements) control.disabled = false;
      }
    }
    preview.onclick = (event) => {
      event.preventDefault();
      void run("preview");
    };
    start.onclick = () => void run("start");
    save.onclick = () => void run("save");
    form.hidden = false;
    refresh();
  } catch (error) {
    status.textContent = error.message || "Unable to load Combined.";
  }
};
