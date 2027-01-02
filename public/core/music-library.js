/** Main dashboard and editable libraries; one shared poll, no browser-owned audio. */
globalThis.RaveLinkMusicLibrary = {
  create({ $, request, action, renderView, getView, savedEffectsUI, liveDesign }) {
    let library = null,
      profiles = [],
      fingerprint = "",
      effectFingerprint = "",
      lastRefresh = 0,
      editing = null,
      currentDraft = null;
    let cues = [];
    let saving = false,
      ready = false;
    const contrastTargets = new Set();
    let contrastFingerprint = "";
    const element = (tag, text, className) => {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    const run = (fn, immediate = false) =>
      void action(async () => {
        await fn();
        await refresh(true);
      }, immediate);
    const post = (route, body) => request("/api/music-to-light/" + route, "POST", body);
    function controls(busy, available) {
      saving = busy;
      ready = available;
      document
        .querySelectorAll(
          "#music-contrastAmount, #music-contrastScope, #music-contrastLights button, .musicAutoCard input, .musicAutoCard button, .musicSessionActions button, .musicQuickPanel input, .musicQuickPanel select, .musicSongLibrary input, .musicSongLibrary select, .musicSongLibrary button, .musicViewerSaves select, .musicViewerSaves button",
        )
        .forEach((input) => {
          input.disabled = busy || !available;
        });
      $("contrastAmount").disabled ||= !contrastRows().some(
        (f) => $("contrastScope").value === "all" || contrastTargets.has(f.id),
      );
      $("rememberSong").disabled ||= !library?.current;
      useCurrent.disabled ||= !library?.current;
      testCurrent.disabled ||= !library?.current;
      retry.disabled ||= !library?.automation.canRetry;
      $("autoRave").disabled ||= !getView()?.design.raveEnabled && !library?.enabled;
      $("startRave").disabled ||=
        !getView()?.design.raveEnabled ||
        !getView()?.status.permissions.capture ||
        !getView()?.status.permissions.output ||
        !getView()?.status.musicFixtureCount;
      $("bookmark").disabled ||=
        !getView()?.status.session ||
        ["idle", "stopped", "failed"].includes(getView()?.status.state);
      $("saveCurrentEffect").disabled = $("bookmark").disabled;
    }
    function button(label, fn) {
      const node = element("button", label);
      node.type = "button";
      node.onclick = () => run(fn);
      return node;
    }
    function resetForm() {
      $("songForm").reset();
      $("songId").value = "";
      editing = null;
      currentDraft = null;
      cues = [];
      renderCues();
      $("songSubmit").textContent = "Add song";
      $("songCancel").hidden = true;
    }
    function edit(song) {
      editing = song;
      currentDraft = null;
      cues = (song.cues || []).map((cue) => ({ ...cue }));
      $("songId").value = song.id;
      for (const [id, value] of Object.entries({
        songUrl: song.url,
        songTitle: song.title,
        songArtist: song.artist,
        songEffect: song.effectId,
      }))
        $(id).value = value;
      renderCues();
      $("songSubmit").textContent = "Save changes";
      $("songCancel").hidden = false;
      $("songTitle").focus();
    }
    function renderList() {
      if (!library) return;
      const filter = $("songSearch").value.toLowerCase().trim();
      const songs = library.songs.filter((s) =>
        (s.title + " " + s.artist).toLowerCase().includes(filter),
      );
      $("songCount").textContent = `${library.songs.length} / 500 songs`;
      $("songList").replaceChildren(
        ...songs.map((song) => {
          const row = element("div", undefined, "musicLibraryRow");
          const enabled = document.createElement("input");
          enabled.type = "checkbox";
          enabled.checked = song.enabled;
          enabled.setAttribute("aria-label", "Auto-Rave for " + song.title);
          enabled.onchange = () =>
            run(() => post("songs/save", { ...song, enabled: enabled.checked }));
          const info = element("div", undefined, "musicLibraryInfo");
          info.append(
            element("strong", song.title),
            element(
              "span",
              `${song.artist || song.provider} · ${song.trackId ? (song.artist ? "Track ID or artist/title" : "Track ID") : "Artist/title"} · ${profiles.find((p) => p.id === song.effectId)?.name || (song.effectId ? "Saved effect unavailable" : "Current playback selection")}`,
            ),
          );
          const actions = element("div", undefined, "actions");
          actions.append(
            button("Edit", () => edit(song)),
            button("Remove", async () => {
              await post("songs/delete", { id: song.id });
              if (editing?.id === song.id) resetForm();
            }),
          );
          row.append(enabled, info, actions);
          return row;
        }),
      );
      if (!songs.length)
        $("songList").append(
          element(
            "p",
            filter
              ? "No songs match your search."
              : "Your next favourite belongs here. Add a song above or save Now Playing on Main.",
            "musicEmptyState",
          ),
        );
    }
    function renderPending() {
      $("pendingList").replaceChildren(
        ...library.pending.map((p) => {
          const row = element("div", undefined, "musicLibraryRow");
          row.append(
            element(
              "strong",
              p.kind === "song" ? "Song · " + p.value.title : "Look · " + p.value.name,
            ),
            button("Approve", () => post("songs/review", { id: p.id, accept: true })),
            button("Dismiss", () => post("songs/review", { id: p.id, accept: false })),
          );
          return row;
        }),
      );
      if (!library.pending.length)
        $("pendingList").append(
          element("p", "No submissions waiting for approval.", "musicSmallHint"),
        );
    }
    function contrastRows() {
      const view = getView();
      const rows = new Map((view?.bindings.fixtures || []).map((f) => [f.id, f]));
      for (const f of view?.pipeline?.routing || [])
        if (f.id) rows.set(f.id, { ...f, raveBehavior: f.behavior });
      return [...rows.values()].filter((f) => !f.raveBehavior || f.raveBehavior === "reactive");
    }
    function syncContrast() {
      const rows = contrastRows();
      const key = JSON.stringify([rows, [...contrastTargets], $("contrastScope").value]);
      if (key !== contrastFingerprint) {
        contrastFingerprint = key;
        $("contrastLights").hidden = $("contrastScope").value !== "selected";
        $("contrastLights").replaceChildren(
          ...rows.map((f) => {
            const name = getView().fixtures.find((item) => item.id === f.id)?.name || f.id;
            const pick = element("button", `${name} - ${f.outOfSync || 0}%`);
            pick.type = "button";
            pick.setAttribute("aria-pressed", String(contrastTargets.has(f.id)));
            pick.onclick = () => {
              if (contrastTargets.has(f.id)) contrastTargets.delete(f.id);
              else contrastTargets.add(f.id);
              syncContrast();
              controls(saving, ready);
            };
            return pick;
          }),
        );
      }
      const selected = rows.filter(
        (f) => $("contrastScope").value === "all" || contrastTargets.has(f.id),
      );
      const values = new Set(selected.map((f) => f.outOfSync || 0));
      if (document.activeElement !== $("contrastAmount")) {
        $("contrastAmount").value = selected[0]?.outOfSync || 0;
        $("contrastValue").textContent =
          values.size > 1 ? "Mixed" : `${$("contrastAmount").value}%`;
      }
      $("contrastStatus").textContent = !rows.length
        ? "Choose reactive music lights in Setup first."
        : !selected.length
          ? "Select the lights you want to adjust."
          : values.size > 1
            ? "These lights have different settings. Moving the slider gives them the same percentage."
            : `${selected.length} light${selected.length === 1 ? "" : "s"} - changes apply during playback and are remembered.`;
    }
    $("contrastScope").onchange = () => {
      syncContrast();
      controls(saving, ready);
    };
    $("contrastAmount").oninput = () => {
      $("contrastValue").textContent = `${$("contrastAmount").value}%`;
    };
    $("contrastAmount").onchange = () => {
      const percent = Number($("contrastAmount").value);
      $("contrastValue").textContent = `${percent}%`;
      const fixtures =
        $("contrastScope").value === "all"
          ? null
          : contrastRows()
              .filter((f) => contrastTargets.has(f.id))
              .map((f) => f.id);
      run(async () => {
        renderView(
          await request("/api/music-to-light/contrast", "PUT", { value: { percent, fixtures } }),
          true,
        );
        // The next pipeline poll carries the updated live assignments.
        if (getView().pipeline) delete getView().pipeline;
        syncContrast();
      });
    };
    function syncDesign() {
      const d = getView()?.design;
      if (!d) return;
      const values = {
        quickRise: d.behaviors.literalAttackMs,
        quickRelease: d.behaviors.literalReleaseMs,
      };
      $("quickBrightnessHint").textContent =
        "Brightness follows measured energy across the calibrated range. Rise and fall control its response. Measured hits change color with the same timing in quiet and loud passages.";
      for (const [id, value] of Object.entries(values)) {
        const input = $(id);
        if (liveDesign.active() || document.activeElement === input) continue;
        if (input.type === "checkbox") input.checked = value;
        else input.value = value;
      }
      $("quickRiseValue").textContent = $("quickRise").value + " ms";
      $("quickReleaseValue").textContent = $("quickRelease").value + " ms";
      syncContrast();
      controls(saving, ready);
    }
    const reasons = {
      off: "Off · your song list stays saved.",
      armed: "On · waiting for the next saved song.",
      waiting_metadata: "On · waiting for song information.",
      not_saved: "On · this song is not in your Rave list.",
      playing_saved_song: "Auto-Rave is following this saved song.",
      manual_priority: "Manual or viewer lighting has priority for this playback.",
      stopped_for_this_playback: "Stopped for this playback. The next saved song can trigger.",
      permissions_required: "Allow audio capture and light output in Setup.",
      rave_disabled: "Enable Rave effects above to use song automation.",
      lights_required: "Choose your music lights in Setup.",
      music_source_required:
        "Choose the matching music app in Setup. Game audio is a viewer-Rave fallback.",
      paused: "Playback paused.",
      stopped: "Playback stopped.",
      ended: "Song ended.",
      waiting_next_song: "Ready for the next saved song.",
      song_disabled: "This song was disabled; automatic lighting stopped.",
      eligible: "Eligible to start when played.",
      start_failed: "Auto-Rave could not start this song.",
      starting_song: "Starting this saved look.",
      retrying_song: "Retrying this saved look.",
      music_effect_not_found: "Select an available look for the matching rule.",
      music_song_changed: "The player moved to a different song.",
      music_song_cue_incompatible:
        "The timed look does not fit the active room. Using the base look.",
    };
    const form = $("songForm");
    const cueEditor = element("details", undefined, "musicWide");
    const cueList = element("ul");
    const cueActions = element("div", undefined, "actions");
    const cueTimeField = element("label", "Elapsed seconds ");
    const cueTime = element("input");
    cueTime.type = "number";
    cueTime.min = "0";
    cueTime.max = "86400";
    cueTime.step = "0.001";
    cueTimeField.append(cueTime);
    const cueEffectField = element("label", "Saved look ");
    const cueEffect = element("select");
    cueEffectField.append(cueEffect);
    const cuePreview = element("p", undefined, "musicSmallHint");
    const cueScrubField = element("label", "Preview position ");
    const cueScrub = element("input");
    cueScrub.type = "range";
    cueScrub.min = "0";
    cueScrub.step = "0.1";
    cueScrub.value = "0";
    cueScrubField.append(cueScrub);
    const cueStatus = element("p", undefined, "musicSmallHint");
    cueStatus.setAttribute("role", "status");
    function renderCuePosition() {
      const time = Number(cueScrub.value);
      const cue = cues.findLast((item) => item.atMs <= time * 1000);
      const effectId = cue?.effectId || $("songEffect").value;
      const name =
        profiles.find((row) => row.id === effectId)?.name ||
        (cue ? "Base look (cue look unavailable)" : "Base look");
      cuePreview.textContent = `${time.toFixed(1)} s · ${name}`;
      cueScrub.setAttribute("aria-valuetext", cuePreview.textContent);
    }
    function renderCues() {
      cueList.replaceChildren(
        ...cues.map((cue) => {
          const row = element(
            "li",
            `${cue.atMs / 1000} s · ${profiles.find((item) => item.id === cue.effectId)?.name || "Unavailable look"} `,
          );
          const remove = element("button", "Remove cue");
          remove.type = "button";
          remove.setAttribute("aria-label", `Remove cue at ${cue.atMs / 1000} seconds`);
          remove.onclick = () => {
            cues = cues.filter((item) => item.atMs !== cue.atMs);
            renderCues();
            addCue.focus();
          };
          remove.disabled = saving || !ready;
          row.append(remove);
          return row;
        }),
      );
      cueScrub.max = String(
        Math.max(library?.current?.durationMs / 1000 || 180, (cues.at(-1)?.atMs || 0) / 1000 + 1),
      );
      renderCuePosition();
    }
    const addCue = element("button", "Add cue");
    addCue.type = "button";
    addCue.onclick = () => {
      const atMs = Math.round(cueTime.valueAsNumber * 1000);
      if (
        !Number.isInteger(atMs) ||
        atMs < 0 ||
        atMs > 86400000 ||
        !cueEffect.value ||
        cues.length >= 12 ||
        cues.some((item) => item.atMs === atMs)
      ) {
        cueStatus.textContent =
          "Choose a saved look and a unique time between 0 and 86,400 seconds. A rule can hold 12 cues.";
        return;
      }
      cues.push({ atMs, effectId: cueEffect.value });
      cues.sort((a, b) => a.atMs - b.atMs);
      cueTime.value = "";
      cueStatus.textContent = "Cue added to the draft.";
      renderCues();
    };
    cueScrub.oninput = renderCuePosition;
    $("songEffect").onchange = renderCuePosition;
    cueActions.append(cueTimeField, cueEffectField, addCue);
    cueEditor.append(
      element("summary", "Timed look cues"),
      cueActions,
      cueList,
      cueScrubField,
      cuePreview,
      cueStatus,
    );
    form.querySelector(".actions").before(cueEditor);
    renderCues();
    const useCurrent = button("Use current track", () => {
      if (!library?.current) return;
      resetForm();
      currentDraft = library.current;
      $("songTitle").value = currentDraft.title;
      $("songArtist").value = currentDraft.artist;
      $("songTitle").focus();
    });
    form.querySelector(".actions").prepend(useCurrent);

    const tester = element("details", undefined, "musicSmallHint");
    tester.append(element("summary", "Test a song rule"));
    const testActions = element("div", undefined, "actions");
    const testResult = element("p");
    testResult.setAttribute("role", "status");
    const providerField = element("label", "Example provider ");
    const provider = element("select");
    provider.add(new Option("Choose a provider", ""));
    providerField.append(provider);
    async function testRule(body) {
      const result = await post("songs/test", body);
      const [winner, ...others] = result.matches;
      const parts = [
        result.song && `${result.example ? "Example" : "Current track"} · ${result.song.provider}`,
        winner &&
          `First match: ${winner.title} by ${winner.method === "track_id" ? "track ID" : "artist/title"}`,
        others.length &&
          `Other matches: ${others.map((row) => `${row.title} (${row.provider})`).join(", ")}`,
        winner &&
          `Look: ${winner.effectName || (winner.effectId ? "Unavailable" : "Current playback selection")}`,
        winner && "Ends with the track",
        `Room owner: ${{ auto: "Auto-Rave", viewer: "Viewer", manual: "Manual" }[result.owner] || "None"}`,
        result.song && `Readiness: ${result.readiness ? reasonText(result.readiness) : "Ready"}`,
        reasonText(result.reason),
      ];
      testResult.textContent = parts.filter(Boolean).join(" · ");
    }
    const testCurrent = button("Test current track", () => testRule({}));
    const testExample = button("Test form as example", async () => {
      const url = $("songUrl").value.trim();
      const title = $("songTitle").value.trim();
      const artist = $("songArtist").value.trim();
      if (!url && !(title && artist && provider.value)) {
        testResult.textContent =
          "Enter a track link, or enter artist and title and choose an example provider.";
        return;
      }
      await testRule({ example: { url, title, artist, provider: provider.value } });
    });
    testActions.append(testCurrent, providerField, testExample);
    tester.append(testActions, testResult);
    form.after(tester);

    const activity = element("details", undefined, "musicSmallHint");
    const activityList = element("ul");
    const retry = button("Retry this song", async () => {
      const result = await post("songs/retry", {});
      if (!result.started) $("libraryStatus").textContent = reasonText(result.automation.reason);
    });
    retry.hidden = true;
    activity.append(element("summary", "Recent Auto-Rave decisions"), retry, activityList);
    $("libraryStatus").after(activity);
    const reasonText = (reason) => reasons[reason] || String(reason).replaceAll("_", " ");
    async function refresh(force = false) {
      if (!force && Date.now() - lastRefresh < 2000) {
        syncDesign();
        return;
      }
      lastRefresh = Date.now();
      const [next, effects] = await Promise.all([
        request("/api/music-to-light/library"),
        request("/api/music-to-light/effects"),
      ]);
      if (!library) {
        const providers = Object.entries(next.providers || {});
        for (const [id, label] of providers) provider.add(new Option(label, id));
        $("linkProviders").textContent = providers.length
          ? "from " +
            new Intl.ListFormat("en", { type: "disjunction" }).format(
              providers.map(([, label]) => label),
            )
          : "";
      }
      library = next;
      profiles = effects.profiles;
      $("nowSong").textContent = next.current
        ? `${next.current.title}${next.current.artist ? " · " + next.current.artist : ""}`
        : "Waiting for song information";
      $("rememberSong").disabled = !next.current;
      $("autoRave").checked = next.enabled;
      $("autoStatus").textContent = reasonText(next.automation.reason);
      retry.hidden = !next.automation.canRetry;
      activityList.replaceChildren(
        ...(next.automation.history || []).map((decision) =>
          element(
            "li",
            [
              new Date(decision.at).toLocaleTimeString(),
              decision.title,
              reasonText(decision.reason),
              decision.error && reasonText(decision.error),
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        ),
      );
      $("autoRave").closest(".musicAutoCard").dataset.enabled = String(next.enabled);
      const rave = next.rave;
      $("raveOrigin").textContent = rave
        ? `Started by ${{ auto: "a saved song", viewer: "a viewer", manual: "you" }[rave.origin] || "you"} · ${rave.effect?.name || "Generated look"} · ${rave.timing.remainingSeconds == null ? "Following song playback" : Math.ceil(rave.timing.remainingSeconds) + "s remaining"}${rave.cueIssue ? " · " + reasonText(rave.cueIssue) : ""}`
        : "No active Rave · manual controls are ready.";
      $("viewerSongs").value = next.viewerSongs;
      $("viewerEffects").value = next.viewerEffects;
      const effectKey = JSON.stringify(profiles.map((p) => [p.id, p.name]));
      if (effectKey !== effectFingerprint) {
        effectFingerprint = effectKey;
        const selected = $("songEffect").value;
        $("songEffect").replaceChildren(
          new Option("Use current playback selection", ""),
          ...profiles.map((p) => new Option(p.name, p.id)),
        );
        $("songEffect").value = selected;
        const cueSelected = cueEffect.value;
        cueEffect.replaceChildren(
          new Option("Choose a saved look", ""),
          ...profiles.map((p) => new Option(p.name, p.id)),
        );
        cueEffect.value = profiles.some((p) => p.id === cueSelected) ? cueSelected : "";
        renderCues();
      }
      const key = JSON.stringify([next.songs, next.pending, effectKey]);
      if (key !== fingerprint) {
        fingerprint = key;
        renderList();
        renderPending();
      }
      if (next.recovered)
        $("libraryStatus").textContent =
          "The song library could not be restored. Automation is off; your other settings are retained.";
      syncDesign();
    }
    $("songForm").onsubmit = (event) => {
      event.preventDefault();
      run(async () => {
        const clearIdentity =
          !$("songUrl").value.trim() &&
          (editing?.url ||
            editing?.title !== $("songTitle").value.trim() ||
            editing?.artist !== $("songArtist").value.trim());
        const result = await post("songs/save", {
          ...(editing || currentDraft || {}),
          ...(clearIdentity ? { trackId: "", provider: "any" } : {}),
          ...(currentDraft && !$("songUrl").value.trim()
            ? { provider: currentDraft.provider, trackId: currentDraft.trackId }
            : {}),
          id: $("songId").value || undefined,
          url: $("songUrl").value.trim(),
          title: $("songTitle").value.trim(),
          artist: $("songArtist").value.trim(),
          effectId: $("songEffect").value,
          intensity: editing?.intensity ?? null,
          cues,
        });
        resetForm();
        const first = result.overlap?.[0];
        $("libraryStatus").textContent = first
          ? `Song saved. Rules overlap. ${first.title} (${first.provider}) is first in library order. Use Test a song rule to check a track.`
          : "Song saved. Edit it here any time.";
      });
    };
    $("songCancel").onclick = resetForm;
    $("songSearch").oninput = renderList;
    $("autoRave").onchange = () =>
      run(() => post("songs/policy", { enabled: $("autoRave").checked }));
    for (const id of ["viewerSongs", "viewerEffects"])
      $(id).onchange = () => run(() => post("songs/policy", { [id]: $(id).value }));
    $("rememberSong").onclick = () =>
      run(async () => {
        if (!library?.current) return;
        await post("songs/save", library.current);
        $("libraryStatus").textContent = "Now Playing saved to your song library.";
      });
    $("bookmark").onclick = () =>
      run(async () => {
        await post("effects/save", {
          name:
            (library?.current?.title || "Favourite").slice(0, 60) +
            " · " +
            new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        });
        await savedEffectsUI.refresh();
      });
    $("renameEffect").onclick = () =>
      run(async () => {
        await post("effects/rename", {
          id: $("savedEffectSingle").value,
          name: $("renameEffectName").value,
        });
        $("renameEffectName").value = "";
        await savedEffectsUI.refresh();
      });
    $("startRave").onclick = () => run(() => post("rave/start", {}));
    for (const [id, output] of [
      ["quickRise", "quickRiseValue"],
      ["quickRelease", "quickReleaseValue"],
    ])
      $(id).oninput = () => {
        $(output).textContent = $(id).value + " ms";
        const key = id === "quickRise" ? "literalAttackMs" : "literalReleaseMs";
        const advanced = $("behavior-" + key);
        if (advanced) advanced.value = $(id).value;
        $("interpretation").value = "literal";
        liveDesign.push({
          interpretation: "literal",
          behaviors: { [key]: $(id).valueAsNumber },
        });
      };
    return { refresh, syncDesign, controls };
  },
};
