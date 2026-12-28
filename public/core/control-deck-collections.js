import { renderDeckPageTabs } from "./control-deck-pager.js";
import { findDeckAction } from "./control-deck-action-index.js";

// A linked page repeats its own switch and the return switch from a shared
// page. Legacy unscoped scenes can identify home by the single return target.
export function linkedLayouts(pages, catalog) {
  const empty = () => ({ keys: new Map(), switches: new Set(), homeId: null });
  const candidates = [];
  for (const page of pages) {
    const links = new Map(),
      scenes = new Set();
    let shared = false,
      ambiguous = false;
    for (const button of page.buttons) {
      const action = findDeckAction(catalog, button.steps?.[0]?.actionId);
      if (!action?.obsKind) {
        shared = true;
        continue;
      }
      if (action.obsKind === "scene") scenes.add(action.obsCollection || null);
      if (
        action.obsKind !== "collection" ||
        button.kind !== "macro" ||
        button.steps.length !== 1 ||
        button.holdSteps?.length ||
        button.activationKey ||
        button.steps[0].delayMs
      )
        continue;
      if (links.has(action.obsCollection)) ambiguous = true;
      links.set(action.obsCollection, button);
    }
    if (!ambiguous && scenes.size === 1 && links.size >= 2)
      candidates.push({ page, links, shared, collection: [...scenes][0] });
  }
  const homes = candidates.filter((c) => c.shared);
  if (homes.length !== 1) return empty();
  const home = homes[0],
    result = empty();
  const used = new Set();
  let origin = home.collection;
  for (const other of candidates) {
    if (
      other === home ||
      !other.collection ||
      other.links.size !== 2 ||
      !other.links.has(other.collection) ||
      !home.links.has(other.collection)
    )
      continue;
    const back = [...other.links.keys()].find((key) => key !== other.collection);
    if (!back || !home.links.has(back)) continue;
    if ((origin && origin !== back) || used.has(other.collection)) return empty();
    origin = back;
    used.add(other.collection);
    result.homeId = home.page.id;
    result.keys.set(home.page.id, home.links.get(back).id);
    result.keys.set(other.page.id, home.links.get(other.collection).id);
    for (const b of [
      home.links.get(back),
      home.links.get(other.collection),
      ...other.links.values(),
    ])
      result.switches.add(b.id);
  }
  return result;
}
export function createCollectionViews({
  $,
  node,
  state,
  available,
  note,
  run,
  selectPage,
  showPage,
}) {
  let homeId = null,
    profileId = null,
    profileKeys = new Map(),
    switches = new Set();
  function ownerOf(button) {
    return (
      state().snapshot.config.pages.find((p) => p.buttons.some((b) => b.id === button.id))?.id ||
      state().pageId
    );
  }
  function profileView(pages, id) {
    const page = pages.find((p) => p.id === id);
    const home = pages.find((p) => p.id === homeId);
    if (!profileKeys.has(id) || !home) return page;
    const buttons = page.buttons.filter((b) => !switches.has(b.id));
    if (page !== home) {
      for (const b of home.buttons) {
        if (switches.has(b.id) || b.steps?.[0]?.actionId?.startsWith("obs:")) continue;
        buttons.push(b);
      }
    }
    return { ...page, buttons };
  }
  function pagerConfig() {
    const config = state().snapshot?.config;
    if (!config || !profileKeys.size) return config;
    return {
      ...config,
      pages: config.pages.filter((p) => !profileKeys.has(p.id) || p.id === profileId),
    };
  }
  function profileOptions(pages) {
    const home = pages.find((p) => p.id === homeId);
    return pages
      .filter((p) => profileKeys.has(p.id))
      .map((p) => {
        const button = home?.buttons.find((b) => b.id === profileKeys.get(p.id));
        return {
          page: p,
          button,
          action: button && findDeckAction(state().catalog, button.steps?.[0]?.actionId),
        };
      })
      .filter((row) => row.button);
  }
  function syncProfile(pages) {
    const { editing, pageId } = state();
    ({ keys: profileKeys, switches, homeId } = linkedLayouts(pages, state().catalog));
    if (!profileKeys.has(profileId)) profileId = homeId;
    if (editing) {
      if (profileKeys.has(pageId)) profileId = pageId;
      return false;
    }
    const current = profileOptions(pages).find((row) => row.action?.state?.active);
    if (!current) return false;
    const changed =
      profileId !== current.page.id || (profileKeys.has(pageId) && pageId !== current.page.id);
    profileId = current.page.id;
    if (!pageId || profileKeys.has(pageId)) showPage(profileId);
    return changed;
  }
  function profileNav(pages) {
    const { editing, pageId, bingoOpen, bingo } = state();
    const nav = $("Pages"),
      rows = profileOptions(pages);
    const normal = (list) =>
      renderDeckPageTabs(nav, list, bingoOpen ? "" : pageId, selectPage, bingo.tab);
    $("PageSettings").textContent =
      editing && profileKeys.has(pageId) ? "Edit profile" : "Page settings";
    const home = pages.find((page) => page.id === homeId);
    $("Help").textContent = !editing
      ? "Tap a button to run it. Hold a button for its optional second action."
      : home && profileKeys.has(pageId) && pageId !== homeId
        ? "Edit scene buttons here. Shared controls update every profile. Arrange them in " +
          home.name +
          "."
        : "Drag to rearrange. Tap to customize. Undo restores a layout change. Buttons do not run while editing.";
    if (rows.length < 2) return normal(pages);
    const tabs = pages.filter((p) => !rows.some((r) => r.page.id === p.id));
    tabs.unshift({ id: profileId, name: home.name });
    normal(tabs);
    const label = node("label", "deckObsPicker");
    const caption = node("span", "deckObsCaption");
    caption.textContent = editing ? "Edit OBS profile" : "OBS profile";
    label.append(caption);
    const select = document.createElement("select");
    select.setAttribute("aria-label", "OBS profile");
    for (const { page, button } of rows) {
      const name = page.id === homeId ? button.title : page.name;
      select.add(new Option(name, page.id, false, page.id === profileId));
    }
    select.title = editing
      ? "Choose a layout to edit without switching OBS"
      : "Switch OBS collection and controls";
    select.onchange = async () => {
      const target = rows.find((r) => r.page.id === select.value);
      if (!target || state().saving) {
        select.value = profileId;
        return;
      }
      if (editing) {
        profileId = target.page.id;
        selectPage(profileId);
        return;
      }
      if (!available(target.button) || !state().statusConnected || !target.action?.available) {
        select.value = profileId;
        note("Connect OBS to switch profiles.", true);
        return;
      }
      select.disabled = true;
      selectPage(profileId);
      try {
        await run(target.button);
      } finally {
        if (!state().closed) select.disabled = false;
      }
    };
    label.append(select);
    nav.prepend(label);
  }

  return {
    profileView,
    pagerConfig,
    ownerOf,
    profileNav,
    syncProfile,
  };
}
