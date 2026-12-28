/**
 * Playlist browser.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#playlist-transfers-and-uncertain-writes
 */
window.installPlaylistBrowser = function installPlaylistBrowser(
  select,
  label,
  { multiple = false } = {},
) {
  const root = document.createElement("section");
  root.id = select.id + "Browser";
  root.className = "playlistBrowser";
  root.setAttribute("aria-label", label);
  const input = document.createElement("input");
  input.type = "search";
  input.placeholder = "Search loaded playlists";
  input.setAttribute("aria-label", "Search " + label);
  const list = document.createElement("div");
  list.className = "playlistBrowserRows";
  root.append(input, list);
  const selected = new Set(),
    tools = document.createElement("div"),
    all = document.createElement("button"),
    clear = document.createElement("button"),
    summary = document.createElement("span");
  tools.className = "playlistSelectionTools";
  all.type = clear.type = "button";
  all.id = select.id + "SelectAll";
  clear.id = select.id + "ClearSelection";
  all.textContent = "Select all playlists";
  clear.textContent = "Clear selection";
  summary.setAttribute("role", "status");
  all.title = "Select every loaded playlist, including other search results and pages.";
  if (multiple) {
    tools.append(all, clear, summary);
    input.after(tools);
  }
  select.hidden = true;
  select.style.setProperty("display", "none", "important");
  select.after(root);
  let lastSelection = "";
  function commit() {
    select.value = [...select.options].find((row) => selected.has(row.value))?.value || "";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    render();
  }
  function render() {
    root.hidden = select.options.length === 0;
    if (select.parentElement.tagName === "LABEL") select.parentElement.hidden = root.hidden;
    if (multiple) {
      const available = new Set([...select.options].map((row) => row.value));
      for (const id of selected) if (!available.has(id)) selected.delete(id);
      summary.textContent =
        selected.size + " of " + select.options.length + " loaded playlists selected";
      all.disabled = select.disabled || !select.options.length;
      clear.disabled = select.disabled || !selected.size;
    }
    const needle = input.value.trim().toLocaleLowerCase(),
      options = [...select.options].filter((row) =>
        row.textContent.toLocaleLowerCase().includes(needle),
      );
    const reveal = !multiple && select.value !== lastSelection && !needle;
    lastSelection = select.value;
    const offset = list.scrollTop;
    const focus = list.contains(document.activeElement)
      ? document.activeElement.dataset.playlistId
      : null;
    list.replaceChildren();
    let active;
    for (const option of options) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "playlistBrowserRow";
      const title = document.createElement("span");
      title.textContent = option.dataset.name || option.textContent;
      button.append(title);
      if (option.dataset.detail) {
        const info = document.createElement("small");
        info.textContent = option.dataset.detail;
        button.append(info);
        button.title = title.textContent + " - " + info.textContent;
        button.setAttribute("aria-description", info.textContent);
      }
      if (reveal && select.value === option.value) active = button;
      button.dataset.playlistId = option.value;
      button.setAttribute("aria-label", option.textContent);
      button.setAttribute(
        "aria-pressed",
        String(multiple ? selected.has(option.value) : option.value === select.value),
      );
      button.disabled = option.disabled || select.disabled;
      button.onclick = () => {
        if (multiple) {
          selected.has(option.value) ? selected.delete(option.value) : selected.add(option.value);
          commit();
        } else {
          select.value = option.value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
          render();
        }
      };
      list.append(button);
      if (focus === option.value) button.focus({ preventScroll: true });
    }
    if (!options.length) {
      const empty = document.createElement("p");
      empty.textContent = select.options.length ? "No matching playlists." : "No playlists loaded.";
      list.append(empty);
    }
    list.scrollTop = offset;
    if (active) list.scrollTop = active.offsetTop - (list.clientHeight - active.offsetHeight) / 2;
  }
  input.oninput = () => {
    list.scrollTop = 0;
    render();
  };
  all.onclick = () => {
    for (const row of select.options) if (!row.disabled) selected.add(row.value);
    commit();
  };
  clear.onclick = () => {
    selected.clear();
    commit();
  };
  select.addEventListener("change", render);
  const observer = new MutationObserver(render);
  const observeOptions = {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
  };
  observer.observe(select, observeOptions);
  window.addEventListener("pagehide", () => observer.disconnect());
  window.addEventListener("pageshow", ({ persisted }) => {
    if (!persisted) return;
    observer.observe(select, observeOptions);
    render();
  });
  render();
  return {
    render,
    selected: () =>
      [...select.options]
        .filter((row) => (multiple ? selected.has(row.value) : row.value === select.value))
        .map((row) => ({ id: row.value, name: row.textContent })),
    select(ids) {
      selected.clear();
      ids.forEach((id) => selected.add(id));
      commit();
    },
  };
};
(() => {
  const style = document.createElement("style");
  style.textContent =
    "#libraryView{display:grid;grid-template-columns:260px minmax(0,1fr);gap:20px;align-items:start}#libraryView[hidden]{display:none}#libraryView .librarySidebar{position:sticky;top:12px;display:flex;align-items:stretch;flex-wrap:wrap;gap:8px;margin:0}#libraryView .librarySidebar>label{width:100%}#libraryView .librarySidebar>.spacer{display:none}#libraryView .librarySidebar>.status{width:100%}#libraryView .librarySidebar .playlistBrowserRows{grid-template-columns:1fr}.libraryDetails{min-width:0}@media(max-width:900px){#libraryView{grid-template-columns:1fr}#libraryView .librarySidebar{position:static}}.playlistBrowser{width:min(100%,640px);min-width:0;font-size:13px}.playlistBrowser>input{width:100%;min-width:0;margin-bottom:8px}.playlistBrowserRows{position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:6px;max-height:494px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--edge) transparent;align-content:start}.playlistBrowserRow{display:flex!important;align-items:center;justify-content:flex-start!important;gap:8px;min-width:0;height:auto!important;min-height:44px;text-align:left!important;white-space:normal;overflow-wrap:anywhere;padding:8px 12px!important;line-height:1.4}.playlistBrowserRow>span{min-width:0}.playlistBrowserRow>small{margin-left:auto;text-align:right;font-size:12px;font-weight:400;color:var(--muted);max-width:52%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.playlistBrowserRow[aria-pressed=true]{border-color:var(--accent);background:var(--surface,#101a2c)}.playlistBrowserRow:focus-visible{outline:2px solid currentColor;outline-offset:-3px}@media(max-width:560px){.playlistBrowserRows{max-height:min(494px,55vh)}.playlistBrowserRow>small{max-width:40%}}label:has(>.playlistBrowser){width:min(100%,640px);min-width:0}section:has(>.playlistBrowser){min-width:0}@media(max-width:560px){.playlistBrowserRows{grid-template-columns:1fr}}";
  document.head.append(style);
})();
