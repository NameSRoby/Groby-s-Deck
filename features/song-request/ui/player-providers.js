/**
 * Provider workspace composition and selection.
 * Install helpers in the builder-defined order, then switch playback/setup/moderation
 * surfaces without confusing hidden controls with unavailable provider capability.
 * Provider status refresh and user actions can race; retain actual action outcomes
 * and clear obsolete errors instead of replacing success with a stale poll result.
 */
(function installPlayerProviders() {
  let view = "player",
    providerReady = false,
    savedPlayer = "youtube",
    savedYoutubePlayback = "embed";
  const picker = document.createElement("div");
  picker.className = "playerProviderPicker";
  picker.innerHTML =
    '<label for="songPlayerProvider">PLAYER</label><select id="songPlayerProvider"><option value="youtube">YouTube</option><option value="tidal">TIDAL</option><option value="spotify">Spotify</option><option value="soundcloud">SoundCloud</option><option value="combined">Combined</option></select><span id="playerProviderHint">Embedded YouTube playback</span>';
  document.querySelector("main").prepend(picker);
  const providerNotices = installProviderNotices();
  const embedWarning = document.createElement("aside");
  embedWarning.id = "youtubeEmbedWarning";
  embedWarning.setAttribute("role", "note");
  embedWarning.innerHTML =
    "<strong>YouTube playback</strong><p>Uploader, account, age and region restrictions can prevent embedded playback. A successful search does not guarantee playback.</p><p>Unavailable videos are skipped at paced intervals. After three consecutive failures, automatic playback stops and keeps the remaining requests. Use Start Playback after checking the player. Autoplay or player-identification problems keep the current request.</p>";
  document.querySelector(".playerSide").prepend(embedWarning);
  const modePicker = document.createElement("label");
  modePicker.className = "youtubeWatchMode";
  modePicker.hidden = true;
  modePicker.innerHTML =
    'YouTube mode <select aria-label="YouTube playback mode"><option value="embed">Embedded player</option><option value="browser">YouTube watch page</option></select>';
  embedWarning.before(modePicker);
  const extensions = document.createElement("details");
  extensions.className = "youtubeWatchExtensions";
  extensions.hidden = true;
  extensions.innerHTML = `
    <summary>Browser extensions</summary>
    <p>For uBlock Origin Lite, open the release page and download the file ending in
      <strong><code>.edge.zip</code></strong> under Assets. Groby’s Deck uses Microsoft Edge WebView2 for the YouTube watch page.</p>
    <p>Extract the ZIP, then choose <strong>Manage extensions → Add extension</strong>
      and select <code>manifest.json</code> from the extracted folder.</p>
    <div class="actions">
      <a href="https://github.com/uBlockOrigin/uBOL-home/releases/latest" target="_blank" rel="noopener noreferrer">Open uBlock Origin Lite releases</a>
      <button type="button">Manage extensions</button>
    </div>`;
  modePicker.after(extensions);
  const playbackControls = document.querySelector(".playerSide > .actions");
  extensions.querySelector("button").onclick = () => watchPlayer.extensions();
  const mode = modePicker.querySelector("select");
  const updateYoutubeMode = () => {
    const youtube = selected() === "youtube";
    if (youtube && modePicker.previousElementSibling !== playbackControls)
      modePicker.before(playbackControls);
    if (!youtube && modePicker.previousElementSibling === playbackControls)
      document.querySelector(".playerSide > .now").after(playbackControls);
    const watchAvailable = watchPlayer.available();
    modePicker.hidden = !youtube;
    mode.querySelector('[value="browser"]').disabled = !watchAvailable;
    mode.querySelector('[value="browser"]').textContent = watchAvailable
      ? "YouTube watch page"
      : "YouTube watch page (Windows desktop)";
    mode.value = watchAvailable ? savedYoutubePlayback : "embed";
    selectYoutubeWatch(youtube && watchAvailable && savedYoutubePlayback === "browser");
    extensions.hidden = !watchMode;
    embedWarning.hidden = view !== "player" || !youtube || watchMode;
    $("playerFrame").hidden = !youtube || watchMode;
    if (youtube && view === "player" && !watchMode && providerReady) ensureYoutubePlayer();
  };
  watchPlayer = createYoutubeWatchPlayer({
    owner: DRIVER,
    slot: $("youtubeWatchPane"),
    send: (request) =>
      parent.postMessage(
        { channel: CHANNEL, type: "youtube-watch-native", request },
        PARENT_ORIGIN,
      ),
    onState: youtubePlayerState,
    onSeek: (state) => void youtubePlaybackGuard().heartbeat(state),
    onAvailable: updateYoutubeMode,
    onPhase(phase) {
      const status = $("youtubeWatchStatus");
      const message = {
        loading: "Opening YouTube…",
        advertisement: "YouTube is playing an ad. Track playback resumes after the ad.",
        unavailable: "The YouTube watch page closed.",
      }[phase];
      status.hidden = !message;
      status.textContent = message || "";
      $("youtubeWatchPane").dataset.phase = phase;
    },
    onUnavailable: () =>
      setNotice("The YouTube watch page closed. Select Start Playback to reopen it.", true),
  });
  window.addEventListener("message", (event) => {
    if (
      event.source === parent &&
      event.origin === PARENT_ORIGIN &&
      event.data?.channel === CHANNEL &&
      event.data.type === "youtube-watch-event"
    )
      watchPlayer.receive(event.data.data);
  });
  mode.onchange = async () => {
    mode.disabled = true;
    try {
      const saved = await call("song.player.preferences.v1", "select", {
        player: "youtube",
        youtubePlayback: mode.value,
      });
      if (!saved.ok) throw new Error("Could not save your YouTube mode.");
      savedYoutubePlayback = saved.youtubePlayback;
      setNotice("");
    } catch (error) {
      setNotice(error.message, true);
    } finally {
      mode.disabled = false;
      choosePlayer();
    }
  };
  watchPlayer.probe();
  const warningStyle = document.createElement("style");
  warningStyle.textContent =
    "#youtubeEmbedWarning{border:1px solid #e5b647;border-left:5px solid #e5b647;background:#322818;color:#fff0c0;border-radius:8px;padding:14px;margin-bottom:16px;font-size:13px;line-height:1.5}#youtubeEmbedWarning strong{font-size:16px}#youtubeEmbedWarning p{margin:8px 0 0}";
  document.head.append(warningStyle);
  const tabs = document.createElement("nav");
  tabs.className = "playerViewTabs";
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Selected player controls");
  const views = [
    ["player", "songPlaybackPage", "Playback"],
    ["setup", "songSetupPage", "Setup"],
    ["chat", "songChatResponses", "Chat Responses"],
    ["moderation", "songModerationPage", "Moderation"],
  ];
  tabs.innerHTML = views
    .map(
      ([id, panelId, label]) =>
        `<button id="playerTab-${id}" type="button" role="tab" data-view="${id}" aria-controls="${panelId}" aria-selected="${id === "player"}" tabindex="${id === "player" ? 0 : -1}">${label}</button>`,
    )
    .join("");
  picker.after(tabs);
  installPlayerTabs(tabs, showView);
  const policyGrid = document.querySelector(".queueSide > .settingsGrid"),
    policy = document.createElement("section");
  policy.className = "playerAdvancedPolicy";
  const policySummary = document.createElement("h3");
  policySummary.textContent = "Request limits & song length";
  policyGrid.previousElementSibling.replaceWith(policy);
  const policyHelp = document.createElement("p");
  policyHelp.className = "tidalFinePrint";
  policyHelp.textContent =
    "These limits apply to pending requests from Twitch chat and Channel Points on every player. Moderators have no per-user limit.";
  policy.append(policySummary, policyHelp, policyGrid);
  const durationControl = document.createElement("label");
  durationControl.innerHTML =
    'MAXIMUM SONG LENGTH (MINUTES)<input id="maxSongMinutes" type="number" min="0.5" max="60" step="0.5" value="10">';
  policyGrid.insertBefore(durationControl, $("savePolicy"));
  const nativeLimit = document.createElement("label");
  nativeLimit.innerHTML =
    'UPCOMING REQUESTS IN TIDAL<input id="tidalQueueLimit" type="number" value="10" disabled title="Extra requests wait in Groby’s Deck. The playing song and underlying playlist do not count.">';
  nativeLimit.hidden = true;
  policyGrid.insertBefore(nativeLimit, $("savePolicy"));
  policyGrid.addEventListener("input", () => {
    policyDraftDirty = true;
  });
  policyGrid.addEventListener("change", () => {
    policyDraftDirty = true;
  });
  const saveLimits = $("savePolicy").onclick;
  $("savePolicy").onclick = (event) => {
    if ($("maxSongMinutes").reportValidity()) return saveLimits(event);
  };
  const panel = document.createElement("section");
  panel.id = "tidalPlayer";
  panel.hidden = true;
  panel.innerHTML = `<header class="tidalHeader"><div><h2>TIDAL</h2><p id="tidalConnection" role="status">Checking your player…</p></div><button id="refreshTidal" title="Refresh account and desktop connection">Refresh</button></header>
    <div class="tidalSetupSteps">
    <section id="tidalCatalogSetup" class="tidalStep"><div class="tidalStepHeading"><span class="tidalStepNumber" aria-hidden="true">1</span><h3>Connect your account</h3><span id="tidalAccountBadge" class="tidalBadge">Not connected</span></div>
    <p id="tidalApiState" role="status">Checking account…</p>
    <p id="tidalAccountHelp">Sign in once for song lookup and playlist/collection transfers. Your password stays with TIDAL.</p>
    <div class="actions"><button id="signInTidal" class="primary">Sign in with TIDAL</button></div>
    <a id="tidalOpenLogin" target="_blank" rel="noopener noreferrer" hidden>Open TIDAL sign-in</a>
    <section id="tidalAccountOptions"><h4>Account & region</h4>
    <div class="actions"><label for="tidalCountry">Catalog country<select id="tidalCountry" required aria-label="Catalog country"><option value="">Loading countries…</option></select></label><button id="saveTidalRegion">Save region</button></div>
    <p class="tidalFinePrint">Choose your TIDAL account's country. Song availability varies by country.</p>
    <div class="actions"><button id="testTidalCatalog">Check connection</button><button id="clearTidalCatalog">Disconnect account</button></div>
    <p class="tidalFinePrint">Sign-in is saved securely on this PC. Disconnect removes the local authorization.</p></section></section>
    <section class="tidalStep"><div class="tidalStepHeading"><span class="tidalStepNumber" aria-hidden="true">2</span><h3>Connect the desktop player</h3><span id="tidalDesktopBadge" class="tidalBadge">Checking</span></div>
    <p id="tidalInstallStatus" role="status"></p>
    <section id="tidalSetup"><h4>Set up desktop connection</h4>
    <ol class="tidalChecklist"><li>Quit TIDAL completely, including its tray icon.</li><li>Install or update the Groby’s Deck companion below.</li><li>Open TIDAL and play a song, then choose Refresh.</li></ol>
    <div class="actions"><button id="installTidalCompanion" class="primary">Install companion</button><button id="updateTidalCompanion" class="primary" hidden>Update companion</button></div>
    <p class="tidalFinePrint">Automatic queueing requires TIDAL Desktop for Windows from tidal.com. For the Microsoft Store edition, use the now playing option below if TIDAL appears in Windows media controls.</p></section>
    <section id="tidalConnectionOptions"><h4>Connection options</h4><div class="actions"><button id="monitorTidal">Use TIDAL for now playing</button><button id="uninstallTidalCompanion">Remove companion</button></div><p class="tidalFinePrint">Close TIDAL before removal or updates. Removing the companion restores the original app files.</p></section></section>
    </div>
    <p id="tidalReadyHelp" class="tidalReadyHelp">Add a song to send it to TIDAL automatically. All accepted requests join the queue in order; your playlist stays intact.</p>
    <details id="tidalHistory"><summary>Recently sent to TIDAL</summary><div id="tidalHandoffs"></div></details>
    <details id="tidalDeveloperSettings" hidden><summary>Developer tools</summary>
    <p id="tidalClientSource"></p>
    <label>CUSTOM CLIENT ID<input id="tidalClientId" type="password" maxlength="160" autocomplete="new-password" placeholder="Write-only override" required></label>
    <p>For a custom app, register this exact local redirect URI at <a href="https://developer.tidal.com" target="_blank" rel="noopener">TIDAL Developer</a>:</p><code id="tidalRedirectUri"></code>
    <p>Permissions: search.read, playlists.read/write, collection.read/write. Transfers change your library only after you review and start them.</p>
    <p id="tidalDiagnostic" class="tidalFinePrint"></p>
    <div class="actions"><button id="saveTidalCatalog">Replace client ID</button><button id="resetTidalClient">Use bundled app</button></div>
    </details>`;
  document.querySelector(".playerSide").prepend(panel);
  // Subtabs share the live player and controllers; navigation never replaces it.
  const playbackPage = document.createElement("section");
  playbackPage.id = "songPlaybackPage";
  playbackPage.setAttribute("role", "tabpanel");
  document.querySelector("main").append(playbackPage);
  playbackPage.append(document.querySelector(".playerSide"), document.querySelector(".queueSide"));
  const workspace = document.createElement("section");
  workspace.id = "songWorkspace";
  const setupPage = document.createElement("section");
  setupPage.id = "songSetupPage";
  const moderationPage = document.createElement("section");
  moderationPage.id = "songModerationPage";
  const chatPage = $("songChatResponses");
  const commandPermissions = installChatCommandPermissions(moderationPage);
  document.querySelector("main").append(workspace);
  workspace.append(setupPage, chatPage, moderationPage);
  setupPage.append(panel, $("catalogSettings"));
  const intakePanel = document.createElement("section");
  intakePanel.className = "playerSetupCard";
  intakePanel.innerHTML =
    '<h3>Viewer song requests</h3><div class="actions"><label>Request method<select id="songRequestIntakeChoice"><option value="false">Channel Points</option><option value="true">Chat commands: !sr / !songrequest</option></select></label><button type="button">Save request method</button></div><p role="status">Loading request settings...</p>';
  setupPage.append(intakePanel);
  const intakeChoice = intakePanel.querySelector("select"),
    intakeSave = intakePanel.querySelector("button"),
    intakeNotice = intakePanel.querySelector("[role=status]");
  async function refreshIntake() {
    try {
      const state = await call("song.chat.commands.v1", "status", null);
      intakeChoice.disabled = intakeSave.disabled = !state.twitchAvailable;
      intakeChoice.value = String(state.songRequestChatEnabled === true);
      intakeNotice.textContent =
        state.twitchAvailable === undefined
          ? "Restart Core to load request intake settings."
          : state.twitchAvailable
            ? state.songRequestChatEnabled
              ? "Chat requests use !sr or !songrequest. Pausing viewer intake also pauses these commands."
              : "Set up your song reward in Twitch Integration → Rewards & automations → Built-in features → Song Request. Until a reward is linked, !sr and !songrequest remain available."
            : "Enable Twitch Integration to accept viewer requests. You can still use the player.";
    } catch (error) {
      intakeNotice.textContent = error.message;
      intakeSave.disabled = true;
    }
  }
  intakeSave.onclick = async () => {
    try {
      await call("song.chat.commands.v1", "configure", {
        songRequestChatEnabled: intakeChoice.value === "true",
      });
      intakeNotice.textContent = "Request method saved.";
    } catch (error) {
      intakeNotice.textContent = error.message;
    }
  };
  const related = document.createElement("div");
  related.className = "actions";
  for (const [destination, title] of [
    ["twitch", "Twitch connection"],
    ["presets", "Commands & rewards"],
  ]) {
    const link = document.createElement("button");
    link.type = "button";
    link.className = "subtle";
    link.textContent = title;
    link.onclick = () =>
      parent.postMessage(
        { channel: "ravelink-feature-ui-v1", type: "setup-link", destination },
        "*",
      );
    related.append(link);
  }
  intakePanel.append(related);
  void refreshIntake();

  $("catalogSettings").open = true;
  const searchFilters = document.createElement("section");
  searchFilters.id = "songSearchFilters";
  searchFilters.innerHTML = "<h3>Song matching & version filters</h3>";
  searchFilters.append(
    $("minimumSubscribers").closest(".settingsGrid"),
    $("derivativeFilters"),
    $("saveCatalogPolicy").parentElement,
  );
  moderationPage.append(policy, searchFilters);
  const restrictions = document.createElement("section");
  restrictions.id = "requesterRestrictions";
  restrictions.innerHTML =
    '<h2>Bans & active timeouts</h2><p>These restrictions apply to Song Request. Remove a ban, change a timeout, or restore access here.</p><table><thead><tr><th>REQUESTER</th><th>RESTRICTION</th><th>ACTIONS</th></tr></thead><tbody id="restrictedRequesters"></tbody></table><div class="actions"><button id="restrictionsPrevious">Previous</button><span id="restrictionsPage"></span><button id="restrictionsNext">Next</button></div>';
  moderationPage.append(restrictions);
  $("restrictionsPrevious").onclick = () => {
    moderationOffset = Math.max(0, moderationOffset - 25);
    void refreshState();
  };
  $("restrictionsNext").onclick = () => {
    moderationOffset += 25;
    void refreshState();
  };
  const playbackPanel = document.createElement("section");
  playbackPanel.id = "tidalPlayback";
  playbackPanel.hidden = true;
  playbackPanel.innerHTML =
    '<div><h2>TIDAL Desktop</h2><p id="tidalPlaybackStatus" role="status">Checking desktop connection…</p></div><button id="openSongSetup">Setup</button>';
  $("tidalHistory").hidden = true;
  $("tidalReadyHelp").hidden = true;
  document.querySelector(".playerSide").prepend(playbackPanel);
  $("openSongSetup").onclick = () => showView("setup");
  const notice = $("notice");
  notice.classList.add("workspaceNotice");
  document.querySelector("main").append(notice);
  workspace.hidden = true;
  for (const [id, panelId] of views) {
    const node = $(panelId);
    node.hidden = id !== "player";
    node.setAttribute("role", "tabpanel");
    node.setAttribute("aria-labelledby", `playerTab-${id}`);
  }
  let tidalQueueOffset = 0;
  let tidalState = null,
    refreshingTidal = false,
    tidalRefreshQueued = false,
    tidalRefreshTimer = null;
  let companionInstall = null,
    companionCheckedAt = 0,
    catalogStatus = null,
    loginTimer = null,
    loginDeadline = 0;
  const callbackUri = () => {
    const url = new URL(location.origin);
    url.hostname = "127.0.0.1";
    url.pathname = "/auth/tidal/callback";
    return url.href;
  };
  // The highlighted setup can differ from the player that still owns playback.
  const selected = () => {
    const choice = $("songPlayerProvider").value;
    // Keep the live driver polling while a switch out of Combined awaits approval.
    return choice === "combined" || (!providerReady && savedPlayer === "combined")
      ? savedPlayer
      : choice;
  };
  window.grobyPlaybackProvider = selected;
  window.grobyPlayerActive = (provider) => providerReady && selected() === provider;
  const providerCall = call;
  call = (capability, method, payload) =>
    providerCall(
      capability,
      method,
      capability === "song.queue.read.v1" && method === "status" && selected() !== "combined"
        ? { ...payload, provider: selected() }
        : payload,
    );
  let combinedProfile;
  const { usesService, configureCombinedSetup, renderCombinedQueue, combinedPlayback } =
    window.installCombinedWorkspace({
      selected,
      setupPage,
      intakePanel,
      panel,
      profile: () => combinedProfile,
    });
  const meterSetup = window.installSongMeter(setupPage, $("songPlayerProvider"), usesService);
  function showView(next) {
    if (next !== view) setNotice("");
    view = next;
    providerNotices.update(view);
    document.body.dataset.songView = view;
    embedWarning.hidden = view !== "player" || selected() !== "youtube" || watchMode;
    playbackPage.hidden = view !== "player";
    workspace.hidden = view === "player";
    setupPage.hidden = view !== "setup";
    meterSetup(view === "setup");
    chatPage.hidden = view !== "chat";
    moderationPage.hidden = view !== "moderation";
    if (view === "moderation") void commandPermissions.refresh();
    document.body.classList.toggle("song-settings-view", view !== "player");
    for (const button of tabs.querySelectorAll("button")) {
      const active = button.dataset.view === view;
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
    }
    if (
      view === "moderation" ||
      (view === "setup" && (selected() === "youtube" || usesService("youtube")))
    )
      void refreshCatalog();
    if (providerReady && view === "player" && selected() === "youtube") ensureYoutubePlayer();
    void refreshTidal();
    void spotify.refresh();
    void refreshState();
  }
  const soundcloud = installSoundCloudPlayer();
  const combinedPlayer = window.installCombinedPlayer({ soundcloud, selected, showView });
  const updateQueueReset = window.installQueueReset({
    call: (...args) => call(...args),
    refresh: () => refreshState(),
    notice: setNotice,
    released: () => {
      if (selected() === "combined") combinedPlayer.select();
    },
  });
  const volumeControls = installPlayerVolumeControls(soundcloud);
  window.grobySoundCloud = soundcloud;
  let soundcloudQueue = null;
  const spotify = installSpotifyPlayer({ showView, volumeControls });
  const originalPull = maybePull,
    originalSubmit = submitRequest,
    originalRenderQueue = renderQueue;
  const originalModerate = moderate;
  moderate = async function (payload, message) {
    await originalModerate(
      ["tidal", "spotify"].includes(selected()) ? { ...payload, provider: selected() } : payload,
      message,
    );
    if (selected() === "tidal") await refreshTidal();
  };
  const originalRenderPlayback = renderPlayback,
    renderNowDetails = installNowPlayingDetails();
  maybePull = async function () {
    if (providerReady && selected() === "youtube") return originalPull();
    if (providerReady && selected() === "soundcloud") return soundcloud.pull();
  };
  renderPlayback = function (state) {
    if (selected() === "tidal" && state.playbackSource !== "tidal") {
      renderNowDetails(null);
      $("nowTitle").textContent = "TIDAL";
      $("nowArtist").textContent = "Enable TIDAL now playing in Setup / Connection options.";
      $("nowProvider").textContent = "TIDAL";
      return;
    }
    state = combinedPlayback(state);
    const currentProvider = state.primary?.candidate?.provider || state.primary?.provider;
    const visible =
      currentProvider && selected() !== "combined" && currentProvider !== selected()
        ? { ...state, primary: null }
        : state;
    originalRenderPlayback(visible);
    renderNowDetails(visible.primary);
    if (selected() === "soundcloud" && soundcloudQueue)
      soundcloud.render(soundcloudQueue, state, originalRenderQueue);
  };
  const queueRenderers = {
    combined: (state) => renderCombinedQueue(state, originalRenderQueue),
    spotify: () => spotify.renderQueue(),
    soundcloud: (state) => {
      soundcloudQueue = state;
    },
    youtube: (state) => window.renderYoutubeQueue(state, originalRenderQueue, moderate),
    tidal: () => renderTidalQueue(),
  };
  renderQueue = function (state) {
    volumeControls.track(state.trackVolume, state.normalization);
    return queueRenderers[selected()](state);
  };
  let recentRequesters = new Map();
  const originalRenderRequesters = renderRequesters;
  renderRequesters = function (state) {
    recentRequesters = new Map(
      (state.moderation?.recentRequesters || []).map((row) => [row.requesterKey, row]),
    );
    originalRenderRequesters(state);
    if (selected() === "tidal") renderTidalQueue();
  };
  function renderTidalQueue() {
    if (selected() === "tidal")
      renderTidalRequests({
        state: tidalState,
        page: (offset) => {
          tidalQueueOffset = offset;
          void refreshTidal();
        },
        requesters: recentRequesters,
        refresh: refreshTidal,
        refreshState,
        moderate,
      });
    renderTidalNowPlaying({
      state: selected() === "tidal" ? tidalState : null,
      requesters: recentRequesters,
      moderate,
      refresh: refreshTidal,
    });
  }
  async function refreshTidal() {
    const combinedSetupOpen = view === "setup" && usesService("tidal");
    if ((!combinedSetupOpen && selected() !== "tidal") || view === "moderation") return;
    if (refreshingTidal) {
      tidalRefreshQueued = true;
      return;
    }
    refreshingTidal = true;
    try {
      tidalState = await call("song.tidal.experimental.v1", "status", { offset: tidalQueueOffset });
      if (!tidalState.enabled) {
        await call("song.tidal.experimental.v1", "enable", {});
        tidalState = await call("song.tidal.experimental.v1", "status", null);
      }
      tidalQueueOffset = tidalState.queueOffset || 0;
      $("tidalConnection").textContent =
        tidalState.connected && tidalState.ready
          ? "Desktop connected · ready to queue songs"
          : tidalState.connected
            ? "Desktop connected · waiting for local playback"
            : view === "setup"
              ? "Finish the steps below to connect TIDAL."
              : "Open Setup to connect TIDAL.";
      $("monitorTidal").disabled = tidalState.enabled !== true;
      if (view === "setup" || !companionInstall || Date.now() - companionCheckedAt > 10000)
        await refreshCompanionInstall().catch(() => {
          if ($("tidalInstallStatus"))
            $("tidalInstallStatus").textContent =
              "Companion installation details could not be refreshed.";
        });
      if (
        companionInstall?.installed &&
        companionInstall.bundledVersion &&
        companionInstall.version !== companionInstall.bundledVersion
      )
        $("tidalConnection").textContent = "Desktop companion update needed — open Setup";
      if (view === "setup") await refreshCatalogApi();
      if (selected() !== "tidal") return;
      renderTidalQueue();
      if ($("notice").dataset.tidalRefreshError === "true") {
        setNotice("");
        delete $("notice").dataset.tidalRefreshError;
      }
      if (
        tidalState.connected &&
        tidalState.ready &&
        !tidalState.delivery?.processing &&
        !tidalState.delivery?.lastError &&
        tidalState.capacity?.available > 0 &&
        tidalState.queue?.some(
          (entry) =>
            !entry.deliveryError &&
            !(tidalState.handoffs || []).some(
              (receipt) =>
                receipt.entryId === entry.id &&
                ["unknown", "pending", "failed"].includes(receipt.phase),
            ),
        )
      ) {
        await call("song.tidal.experimental.v1", "flush", {});
      }
    } catch (error) {
      if (!tidalState?.connected)
        $("tidalConnection").textContent = "Could not refresh the desktop connection. Retrying?";
      $("notice").dataset.tidalRefreshError = "true";
      setNotice(
        tidalState?.connected
          ? "Could not refresh all TIDAL details. Playback remains connected; retrying."
          : "Could not refresh TIDAL. Check the desktop connection in Setup.",
        true,
      );
    } finally {
      if (selected() === "tidal") volumeControls.nativeStatus(tidalState);
      $("tidalPlaybackStatus").textContent = $("tidalConnection").textContent;
      refreshingTidal = false;
      if (tidalRefreshQueued) {
        tidalRefreshQueued = false;
        clearTimeout(tidalRefreshTimer);
        tidalRefreshTimer = setTimeout(() => void refreshTidal(), 150);
      }
    }
  }
  async function refreshCatalogApi() {
    const status = await call("song.tidal.experimental.v1", "catalog", {
      action: "status",
    });
    catalogStatus = status;
    $("tidalApiState").textContent = status.lastError
      ? tidalErrorMessage(new Error(status.lastError))
      : status.pending
        ? "Waiting for TIDAL sign-in…"
        : status.connected
          ? "TIDAL account connected. Core searches the catalog."
          : "Sign in for text searches. Direct TIDAL links still work.";
    const countryPicker = $("tidalCountry");
    if (countryPicker.options.length < 2 && Array.isArray(status.countries)) {
      countryPicker.replaceChildren(
        ...status.countries.map((country) => new Option(country.name, country.code)),
      );
    }
    if (document.activeElement !== countryPicker) countryPicker.value = status.countryCode || "US";
    $("tidalClientSource").textContent =
      status.clientIdSource === "custom"
        ? "Using your custom app registration. The saved ID is not displayed."
        : "Using the bundled app registration. The saved ID is not displayed.";
    $("tidalRedirectUri").textContent = callbackUri();
    $("tidalDiagnostic").textContent = status.lastError
      ? "Last API result: " + status.lastError
      : "No API errors reported.";
    $("tidalAccountBadge").textContent = status.pending
      ? "Signing in"
      : status.connected
        ? "Connected"
        : "Not connected";
    $("tidalAccountBadge").classList.toggle("connected", status.connected === true);
    $("signInTidal").hidden = status.connected && !status.lastError && !status.pending;
    $("signInTidal").hidden = status.connected && !status.lastError;
    $("signInTidal").textContent = status.connected ? "Reconnect TIDAL" : "Sign in with TIDAL";
    $("tidalAccountHelp").hidden = status.connected;
    $("testTidalCatalog").disabled = !status.connected;
    $("clearTidalCatalog").disabled = !status.connected && !status.pending;
    if (!status.pending) {
      clearTimeout(loginTimer);
      loginTimer = null;
      $("tidalOpenLogin").hidden = true;
    }
    return status;
  }
  async function manageCatalogApi(action) {
    const buttons = [
      "saveTidalCatalog",
      "resetTidalClient",
      "saveTidalRegion",
      "testTidalCatalog",
      "clearTidalCatalog",
    ];
    buttons.forEach((id) => ($(id).disabled = true));
    try {
      if ((action === "configure" || action === "region") && !$("tidalCountry").reportValidity())
        return;
      if (action === "configure" && !$("tidalClientId").reportValidity()) return;
      const payload = {
        action: action === "region" ? "configure" : action,
        ...(action === "region"
          ? { countryCode: $("tidalCountry").value.toUpperCase() }
          : action === "configure"
            ? { clientId: $("tidalClientId").value.trim() }
            : {}),
      };
      await call("song.tidal.experimental.v1", "catalog", payload);
      if (action === "configure" || action === "reset-client") $("tidalClientId").value = "";
      await refreshCatalogApi();
    } catch (error) {
      $("tidalApiState").textContent = tidalErrorMessage(error);
    } finally {
      $("saveTidalCatalog").disabled = false;
      $("resetTidalClient").disabled = false;
      $("saveTidalRegion").disabled = false;
      $("testTidalCatalog").disabled = !catalogStatus?.connected;
      $("clearTidalCatalog").disabled = !catalogStatus?.connected && !catalogStatus?.pending;
    }
  }
  async function checkLogin() {
    loginTimer = null;
    try {
      const status = await refreshCatalogApi();
      if (status.pending && Date.now() < loginDeadline) loginTimer = setTimeout(checkLogin, 1500);
    } catch (error) {
      $("tidalApiState").textContent = tidalErrorMessage(error);
    }
  }
  async function signInTidal() {
    const popup = window.open("about:blank", "groby-tidal-sign-in", "popup,width=720,height=760");
    $("signInTidal").disabled = true;
    try {
      const result = await call("song.tidal.experimental.v1", "catalog", {
        action: "begin",
        redirectUri: callbackUri(),
        playlists: true,
      });
      const url = new URL(result.authorizationUrl);
      if (url.origin !== "https://login.tidal.com" || url.pathname !== "/authorize")
        throw new Error("Invalid TIDAL authorization address");
      $("tidalOpenLogin").href = url.href;
      $("tidalOpenLogin").hidden = false;
      if (popup) {
        popup.opener = null;
        popup.location.href = url.href;
      }
      $("tidalApiState").textContent = popup
        ? "Finish signing in on TIDAL, then return here."
        : "Popup blocked. Select Open TIDAL sign-in.";
      clearTimeout(loginTimer);
      loginDeadline = Date.now() + 300000;
      loginTimer = setTimeout(checkLogin, 1500);
    } catch (error) {
      popup?.close();
      $("tidalApiState").textContent = tidalErrorMessage(error);
    } finally {
      $("signInTidal").disabled = false;
    }
  }
  function companionAction(action) {
    const coreUrl = new URL(location.origin);
    coreUrl.hostname = "127.0.0.1";
    return call("song.tidal.experimental.v1", "companion", {
      action,
      coreUrl: coreUrl.origin,
    });
  }
  async function refreshCompanionInstall() {
    companionInstall = await companionAction("status");
    companionCheckedAt = Date.now();
    const ready = tidalState?.connected && tidalState?.ready,
      needsUpdate =
        companionInstall.installed &&
        (companionInstall.previousBundle ||
          (companionInstall.bundledVersion &&
            companionInstall.version !== companionInstall.bundledVersion) ||
          companionInstall.rebindRequired);
    if (needsUpdate) $("tidalConnection").textContent = "Desktop companion update needed";
    $("tidalInstallStatus").textContent = needsUpdate
      ? "Close TIDAL, choose Update companion below, then reopen TIDAL. Your original app and playlist are preserved."
      : companionInstall.restartRequired
        ? "The local connection was repaired. Quit and reopen TIDAL to reconnect."
        : ready
          ? "Connected. Requests join the queue in order without replacing your playlist."
          : tidalState?.connected
            ? "Connected. Play a track on this computer in TIDAL to initialize the queue, then choose Refresh."
            : companionInstall.installed
              ? "Companion installed. Open TIDAL, play a song and choose Refresh."
              : companionInstall.foreignLoader
                ? "Another desktop integration is installed. Remove it before connecting Groby’s Deck."
                : companionInstall.available
                  ? "One-time setup connects Groby’s Deck to your desktop player."
                  : "Install TIDAL Desktop first, then choose Refresh.";
    $("tidalDesktopBadge").textContent = needsUpdate
      ? "Update needed"
      : tidalState?.connected
        ? "Connected"
        : "Setup needed";
    $("tidalDesktopBadge").classList.toggle(
      "connected",
      Boolean(tidalState?.connected && !needsUpdate),
    );
    $("tidalSetup").hidden = Boolean(tidalState?.connected && !needsUpdate);
    $("installTidalCompanion").disabled =
      !tidalState?.enabled ||
      !companionInstall.available ||
      companionInstall.installed ||
      companionInstall.foreignLoader;
    $("installTidalCompanion").hidden = companionInstall.installed;
    $("updateTidalCompanion").hidden = !needsUpdate;
    $("updateTidalCompanion").disabled = !needsUpdate || !tidalState?.enabled;
    $("uninstallTidalCompanion").disabled = !companionInstall.installed;
  }
  async function manageCompanion(action) {
    $("installTidalCompanion").disabled = true;
    $("updateTidalCompanion").disabled = true;
    $("uninstallTidalCompanion").disabled = true;
    let failure;
    try {
      const result = await companionAction(action);
      if (result.ok === false) throw Error(result.error);
      setNotice(
        action === "uninstall"
          ? "Companion removed. TIDAL archive restored."
          : "Companion installed. Start TIDAL normally, then refresh status.",
      );
    } catch (error) {
      setNotice(error.message, true);
      failure = error.message;
    } finally {
      await refreshCompanionInstall().catch((error) => {
        failure ||= error.message;
      });
      if (failure) $("tidalInstallStatus").textContent = failure;
    }
  }
  async function submitForPlayer(event) {
    const submit = {
      combined: combinedPlayer.submit,
      spotify: spotify.submit,
      soundcloud: soundcloud.submit,
      youtube: originalSubmit,
    }[selected()];
    if (submit) return submit(event);
    event?.preventDefault?.();
    const query = $("videoInput").value.trim();
    if (!query) {
      setRequestNotice("Enter an artist and song, TIDAL link, or track ID.", true);
      return;
    }
    $("addSong").disabled = true;
    setRequestNotice("Looking up the track through TIDAL…");
    try {
      const result = await call("song.tidal.experimental.v1", "submit", {
        query,
        requestId: globalThis.GrobyRandomId(),
      });
      $("videoInput").value = "";
      setRequestNotice(
        `Added ${result.entry?.candidate?.title || "track"}; sending to TIDAL automatically.`,
      );
      await refreshTidal();
    } catch (error) {
      setRequestNotice(tidalErrorMessage(error), true);
    } finally {
      $("addSong").disabled = false;
    }
  }
  function chooseServiceFilters() {
    const youtubeFilters = selected() === "youtube" || usesService("youtube");
    $("minimumSubscribers").closest("label").hidden = !youtubeFilters;
    $("minimumViews").closest("label").hidden = !youtubeFilters;
    $("allowNonMusic").parentElement.hidden = !youtubeFilters;
  }
  function choosePlayer() {
    providerNotices.update(view);
    applyPlayerBranding(selected());
    updateYoutubeMode();
    delete $("queue").dataset.combinedSignature;
    $("pause").disabled = $("resume").disabled = false;
    $("resume").textContent = "RESUME";
    delete $("queue").dataset.youtubeSignature;
    delete $("queue").dataset.signature;
    const tidal = selected() === "tidal";
    document.body.classList.toggle("tidal-mode", tidal);
    if (tidal) player?.pauseVideo?.();
    panel.hidden = !tidal;
    playbackPanel.hidden = !tidal;
    $("playerFrame").hidden = tidal || watchMode;
    startPlayer.hidden = tidal;
    $("skip").hidden = tidal;
    document.querySelector(".volumeControl").hidden = false;
    $("catalogSettings").hidden = tidal;
    $("titleInput").closest("label").hidden = tidal;
    $("volumeFloor").closest("label").hidden = tidal;
    $("volumeCeiling").closest("label").hidden = tidal;
    chooseServiceFilters();
    $("youtubeRequestType").hidden = selected() !== "youtube";
    $("catalogStatus").hidden = tidal;
    $("songSearchFilters").hidden = false;
    nativeLimit.hidden = !tidal;
    tabs.setAttribute(
      "aria-label",
      picker.querySelector("select").selectedOptions[0].textContent + " controls",
    );
    policy.hidden = false;
    $("playerProviderHint").textContent = tidal
      ? "Search songs · queue in order in TIDAL Desktop"
      : watchMode
        ? "Play using the regular YouTube page"
        : "Embedded YouTube playback";
    $("videoInput").closest("label").firstChild.textContent = "SONG QUERY OR TRUSTED LINK";
    $("videoInput").placeholder = "Artist and song, YouTube, Spotify, or TIDAL track link";
    $("requestNotice").textContent = tidal
      ? "Add an artist and song. Accepted requests are sent to TIDAL automatically, in order."
      : "Enter a song name or a YouTube, Spotify, or TIDAL track link.";
    $("requestNotice").className = "notice requestNotice";
    $("recentRequestersPanel").hidden = tidal;
    $("queue").closest("table").querySelectorAll("th")[2].textContent = tidal
      ? "STATUS"
      : "POSITION";
    $("clear").textContent = tidal ? "CLEAR WAITING REQUESTS" : "CLEAR QUEUE";
    if ($("tidalQueueTools")) $("tidalQueueTools").hidden = !tidal;

    if (
      selected() === "youtube" ||
      view === "moderation" ||
      (view === "setup" && !tidal && selected() !== "combined")
    )
      void refreshCatalog();
    if (tidal) void refreshTidal();
    else if (selected() === "youtube" && view === "player") ensureYoutubePlayer();
    const staleControls = $("tidalNowControls");
    if (staleControls) staleControls.hidden = !tidal;
    void soundcloud.select();
    void volumeControls.select();
    spotify.select();
    updateQueueReset(selected());
    combinedPlayer.select();
    configureCombinedSetup();
    meterSetup(view === "setup");
    if (selected() === "combined" && view === "setup") showView(view);
    void refreshState();
  }
  $("songPlayerProvider").onchange = async () => {
    const picker = $("songPlayerProvider");
    if (picker.value === "combined") {
      return window.openCombinedPreview(
        (payload) => call("song.player.preferences.v1", "combined", payload),
        async (profile, editing) => {
          combinedProfile = profile;
          if (editing) {
            chooseServiceFilters();
            configureCombinedSetup();
            showView("setup");
            return;
          }
          player?.pauseVideo?.();
          picker.value = savedPlayer = "combined";
          showView("player");
          providerReady = true;
          choosePlayer();
          await combinedPlayer.send("connect");
        },
        () => {
          picker.value = savedPlayer;
        },
      );
    }
    document.getElementById("combinedPreview")?.close();
    providerReady = false;
    player?.pauseVideo?.();
    picker.disabled = true;
    try {
      const result = await call("song.player.preferences.v1", "select", {
        player: picker.value,
      });
      if (!result.ok) throw new Error(result.code || "Could not save your player selection.");
      savedPlayer = picker.value;
      providerReady = true;
      choosePlayer();
    } catch (error) {
      picker.value = savedPlayer;
      providerReady = true;
      setNotice(error.message, true);
    } finally {
      picker.disabled = false;
    }
  };
  $("requestForm").onsubmit = submitForPlayer;
  $("addSong").onclick = submitForPlayer;
  $("monitorTidal").onclick = async () => {
    $("monitorTidal").disabled = true;
    try {
      await call("song.tidal.experimental.v1", "monitor", {});
      setNotice("TIDAL Windows monitoring enabled.");
      await refreshState();
    } catch (error) {
      setNotice(error.message, true);
    } finally {
      $("monitorTidal").disabled = false;
    }
  };
  window.installTidalRefresh({
    selected,
    refreshTidal,
    invalidate: () => {
      companionCheckedAt = 0;
    },
    call,
    setNotice,
    tidalErrorMessage,
  });
  $("installTidalCompanion").onclick = () => manageCompanion("install");
  $("updateTidalCompanion").onclick = () => manageCompanion("update");
  $("uninstallTidalCompanion").onclick = () => manageCompanion("uninstall");
  $("saveTidalCatalog").onclick = () => manageCatalogApi("configure");
  $("resetTidalClient").onclick = () => manageCatalogApi("reset-client");
  $("saveTidalRegion").onclick = () => manageCatalogApi("region");
  $("signInTidal").onclick = signInTidal;
  $("testTidalCatalog").onclick = () => manageCatalogApi("test");
  $("clearTidalCatalog").onclick = () => manageCatalogApi("disconnect");
  window.addEventListener("pagehide", () => {
    clearTimeout(loginTimer);
    clearTimeout(tidalRefreshTimer);
    loginTimer = null;
  });
  window.addEventListener("focus", () => {
    if (selected() === "tidal" || (view === "setup" && usesService("tidal")))
      void refreshCatalogApi();
  });

  window.addEventListener("message", (event) => {
    if (
      event.source !== parent ||
      event.origin !== location.origin ||
      event.data?.channel !== CHANNEL ||
      event.data.type !== "presentation"
    )
      return;
    $("tidalDeveloperSettings").hidden = event.data.developerMode !== true;
  });
  eventListeners.add(() => {
    if (view === "player" && selected() === "tidal") {
      clearTimeout(tidalRefreshTimer);
      tidalRefreshTimer = setTimeout(() => void refreshTidal(), 150);
    }
  });
  $("songPlayerProvider").disabled = true;
  $("playerProviderHint").textContent = "Restoring your player selection...";
  const playerRestored = (async () => {
    try {
      const saved = await call("song.player.preferences.v1", "status", null);
      if (!saved.ok)
        throw new Error("Could not restore your player selection. Choose a player to retry.");
      savedPlayer = saved.player;
      combinedProfile = saved.profile;
      savedYoutubePlayback = saved.youtubePlayback || "embed";
      $("songPlayerProvider").value = saved.player;
      providerReady = true;
      choosePlayer();
    } catch (error) {
      setNotice(error.message, true);
    } finally {
      $("songPlayerProvider").disabled = false;
    }
  })();
  const favorites = installPlayerFavorites({ selected });
  void playerRestored.then(() => favorites.sync());
  installPlaylistStart(playerRestored, showView, startPlayer);
})();
