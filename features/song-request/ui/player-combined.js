/** Opening this dialog must never change the selected live provider. */
window.openCombinedPreview = async function (request, activate, restore) {
  const editing = window.grobyPlaybackProvider?.() === "combined";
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
    if (editing) {
      document.querySelector("#combinedSetup button")?.focus();
      return;
    }
    if ($("songPlayerProvider").value !== "combined") return;
    restore();
    document.querySelector('[data-choice-value="combined"]')?.focus();
  };
  dialog.onkeydown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!dialog.querySelector("header button").disabled) dialog.close();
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
    if (editing) {
      dialog.querySelector("h2").textContent = "Edit Combined services";
      start.textContent = "Apply changes";
      save.hidden = true;
    }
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
      dialog.querySelector("header button").disabled = true;
      for (const control of form.elements) control.disabled = true;
      list.replaceChildren();
      try {
        const reply = await request(
          action === "start" ? { ...payload, action: editing ? "apply" : "save" } : payload,
        );
        if (!reply.ok) throw Error(reply.code);
        if (action === "start" && dialog.open) {
          const chosen = editing
            ? reply
            : await call("song.player.preferences.v1", "select", { player: "combined" });
          if (!chosen.ok) throw Error(chosen.code);
          await activate(chosen.profile, editing);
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
        dialog.querySelector("header button").disabled = false;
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

/** Use a single playback snapshot for the current card and the upcoming queue. */
window.installCombinedWorkspace = function ({ selected, setupPage, intakePanel, panel, profile }) {
  const names = {
    youtube: "YouTube",
    tidal: "TIDAL",
    spotify: "Spotify",
    soundcloud: "SoundCloud",
  };

  const combinedSetup = document.createElement("section");
  combinedSetup.id = "combinedSetup";
  combinedSetup.hidden = true;
  combinedSetup.innerHTML =
    '<header><h2>Combined setup</h2><button type="button">Edit services</button></header><p>Now Playing follows the active service automatically.</p>';
  combinedSetup.querySelector("button").onclick = () => $("songPlayerProvider").onchange();
  setupPage.prepend(combinedSetup);
  const usesService = (id) => selected() === "combined" && profile()?.enabled.includes(id);
  const size = 10;
  let offset = 0;
  window.combinedQueuePage = () => ({ limit: size, offset, upcomingOnly: true });
  const pages = document.createElement("nav");
  pages.className = "actions";
  pages.setAttribute("aria-label", "Upcoming requests");
  pages.hidden = true;
  pages.innerHTML =
    '<button type="button">Previous</button><span role="status"></span><button type="button">Next</button>';
  $("queue").closest("table").after(pages);
  const [previous, range, next] = pages.children;
  function move(delta) {
    offset = Math.max(0, offset + delta);
    previous.disabled = next.disabled = true;
    void refreshState();
  }
  previous.onclick = () => move(-size);
  next.onclick = () => move(size);
  function configureCombinedSetup() {
    const combined = selected() === "combined";
    combinedSetup.hidden = !combined;
    $("monitorTidal").hidden = combined;
    if (!combined) {
      issue.hidden = true;
      pages.hidden = true;
      offset = 0;
      $("clear").disabled = false;
      return;
    }
    $("clear").textContent = "CLEAR UPCOMING";
    const sections = {
      tidal: panel,
      spotify: $("spotifySetup"),
      soundcloud: $("soundcloudSetup"),
      youtube: $("catalogSettings"),
    };
    const { main, enabled } = profile();
    combinedSetup.querySelector("p").textContent =
      names[main] +
      " is the main player. Other requests can use " +
      enabled
        .filter((id) => id !== main)
        .map((id) => names[id])
        .join(", ") +
      ". Now Playing follows automatically.";
    for (const [id, section] of Object.entries(sections)) section.hidden = !enabled.includes(id);
    // Reuse the live setup forms, including their connection state and unsaved inputs.
    for (const id of [main, ...enabled.filter((service) => service !== main)]) {
      setupPage.insertBefore(sections[id], intakePanel);
    }
  }

  function displayedRequest(state) {
    const current = state?.managed;
    // A native receipt can precede playback. Show the observed song until the request takes over.
    if (!current?.combined || (current.status === "loading" && state.primary?.status === "playing"))
      return null;
    return current;
  }
  function combinedPlayback(state) {
    const current = displayedRequest(state);
    return current ? { ...state, primary: current } : state;
  }
  const issue = document.createElement("p");
  issue.setAttribute("role", "status");
  issue.className = "notice bad";
  issue.hidden = true;
  $("queueHeading").before(issue);
  function renderCombinedQueue(state, originalRenderQueue) {
    issue.hidden = !state.combinedIssue;
    if (issue.textContent !== (state.combinedIssue || ""))
      issue.textContent = state.combinedIssue || "";
    const upcoming = state.queue;
    const queued = state.counts.queued;
    const start = state.page.offset;
    if (start !== Math.min(offset, Math.max(0, Math.ceil(queued / size) - 1) * size)) return;
    offset = start;
    pages.hidden = queued <= size;
    previous.disabled = !offset;
    next.disabled = !state.page.hasMore;
    range.textContent = offset + 1 + "–" + (offset + upcoming.length) + " of " + queued;
    $("clear").disabled = !queued;

    $("pause").disabled = state.paused;
    $("resume").disabled = !state.paused;
    $("resume").textContent = "RESUME INTAKE";
    const signature = JSON.stringify([queued, offset, upcoming]);
    if ($("queue").dataset.combinedSignature === signature) return;
    $("queue").dataset.combinedSignature = signature;
    originalRenderQueue({
      ...state,
      positionOffset: offset,
      queue: upcoming.map((item) => ({
        ...item,
        providerLabel: names[item.candidate.provider] || item.candidate.provider,
      })),
    });
    if (!queued) $("queue").querySelector(".empty").textContent = "No upcoming requests";
  }
  return { usesService, configureCombinedSetup, renderCombinedQueue, combinedPlayback };
};
