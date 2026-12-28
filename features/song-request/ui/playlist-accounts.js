/** One searchable list for account playlists and the provider's saved tracks.
 * Loading more rows must never steal navigation or discard a selection. */
window.installTransferAccounts = ({ execute, workspace, playlistBrowsers, readSelection }) => {
  const accounts = {};
  for (const [provider, key] of [
    ["spotify", "Spotify"],
    ["tidal", "Tidal"],
  ]) {
    const select = $(provider + "Playlist"),
      browser = playlistBrowsers[select.id],
      refresh = $("list" + key),
      more = $("more" + key),
      status = $(provider + "SourceStatus"),
      read = $("read" + key);
    const root = $(select.id + "Browser");
    const list = root.querySelector(".playlistBrowserRows");
    root.querySelector(".playlistSelectionTools").append(refresh);
    root.append(more);
    select.options[0].dataset.detail =
      provider === "spotify" ? "Spotify favorites" : "TIDAL favorites";
    list.addEventListener(
      "scroll",
      () => {
        if (
          cursor &&
          !pending &&
          !select.disabled &&
          list.scrollTop > 0 &&
          list.scrollTop + list.clientHeight >= list.scrollHeight - 88
        )
          void load(true);
      },
      { passive: true },
    );
    let cursor = "",
      pending = false,
      loaded = false;
    function sync() {
      const rows = browser.selected();
      select.dataset.count = String(rows.length);
      select.dataset.favorites = String(rows.some((row) => row.id === "@favorites"));
      read.textContent =
        rows.length > 1 ? "Continue with " + rows.length + " playlists" : "Continue to destination";
      if (workspace.getSource() === provider) workspace.repaint();
    }
    select.addEventListener("change", sync);
    read.onclick = () => readSelection(provider, select.id, "read_" + provider);
    async function load(append = false, force = false) {
      if (pending || (loaded && !force && !append)) return;
      pending = true;
      refresh.disabled = more.disabled = true;
      status.textContent = "Loading playlists...";
      try {
        const result = await execute("list_" + provider, { cursor: append ? cursor : "" });
        const existing = Array.from(select.options);
        const rows = append ? existing : existing.slice(0, 1);
        const seen = new Set(rows.map((row) => row.value));
        for (const item of result.playlists) {
          if (!seen.has(item.id)) {
            const option = new Option(item.name, item.id);
            const details = [];
            if (Number.isSafeInteger(item.trackCount) && item.trackCount >= 0)
              details.push(
                item.trackCount.toLocaleString() + (item.trackCount === 1 ? " track" : " tracks"),
              );
            if (item.owner) details.push("By " + item.owner);
            if (item.description) details.push(item.description);
            option.dataset.detail =
              details.join(" \u00b7 ") ||
              (provider === "spotify" ? "Spotify playlist" : "TIDAL playlist");
            rows.push(option);
            seen.add(item.id);
          }
        }
        select.replaceChildren(...rows);
        cursor = append && result.cursor === cursor ? "" : result.cursor || "";
        more.hidden = !cursor;
        loaded = true;
        browser.render();
        status.textContent = "";
        const count = browser.selected().length;
        if (count !== Number(select.dataset.count || 0)) sync();
      } catch (error) {
        status.textContent =
          provider === "spotify"
            ? "Open the Spotify desktop companion to load playlists. Liked Songs uses library access."
            : error.message;
      } finally {
        pending = false;
        refresh.disabled = more.disabled = select.disabled;
      }
    }
    refresh.onclick = () => load(false, true);
    more.onclick = () => load(true);
    accounts[provider] = { load };
  }
  return accounts;
};

(() => {
  const style = document.createElement("style");
  style.textContent = `
 #transferSourceControls .accountSource{margin-top:14px;min-width:0}
 #transferSourceControls .accountSource .playlistBrowser{display:grid;width:100%;max-width:none;grid-template-columns:minmax(180px,1fr) auto;gap:12px;align-items:center}
 #transferSourceControls .accountSource .playlistBrowser>input{margin:0;width:100%;max-width:none}
 #transferSourceControls .playlistSelectionTools{margin:0;gap:6px}
 #transferSourceControls .playlistSelectionTools span{flex-basis:auto;order:-1;margin-inline-end:6px}
 #transferSourceControls .playlistBrowserRows{grid-column:1/-1}
 #transferSourceControls .playlistBrowser>button{grid-column:1/-1;justify-self:center}
 #transferSourceControls .playlistBrowserRow::before{margin-inline-end:5px}
 #transferSourceControls .playlistBrowserRow[data-playlist-id="@favorites"]::before{content:"\\2665 ";color:var(--accent)}
 #transferSourceControls .playlistBrowserRow[aria-pressed=true]{box-shadow:inset 0 0 0 1px var(--accent);background:color-mix(in srgb,var(--accent) 16%,var(--panel))}
 #transferSourceControls .playlistBrowserRow[aria-pressed=true]::before{content:"\\2713 ";color:var(--text)}
 #transferSourceControls .playlistBrowserRow:focus-visible{outline:2px solid var(--text);outline-offset:-3px}
 #transferSourceControls .accountSource p:empty,#transferStep1 .transferStepNavigation:not(:has(button:not([hidden]))){display:none}
 #transferSourceControls>.band:has(#transferName){display:flex;gap:12px;align-items:end;flex-wrap:wrap;margin:12px 0 0}
 #transferSourceControls>.band label:has(#transferName){flex:1;min-width:min(100%,200px);max-width:480px}
 #transferSourceControls #transferName{width:100%;max-width:none}
 #transferStep1 .providerChoices button{min-height:72px}
 @media(max-width:980px){#transferSourceControls .accountSource .playlistBrowser{grid-template-columns:minmax(0,1fr)}}
 `;
  document.head.append(style);
})();
