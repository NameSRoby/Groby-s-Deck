export function initAnimatedEffectCards({
  request,
  getFixtures,
  fixtureIds,
  markDirty,
  flushPermissions,
}) {
  const $ = (id) => document.getElementById(id);
  const room = $("twitchRoomEffectCards");
  const strip = $("twitchStripEffectCards");
  const animations = $("twitchAnimationCards");
  const target = $("twitchStripTestTarget");
  const stop = $("stopTwitchEffectTest");
  const notice = $("twitchEffectTestNotice");
  let busy = false;
  let timer = null;
  const cards = new Map();
  if (!room || !strip || !target || !stop || !notice)
    return { render() {}, sync() {}, selected: () => undefined };

  const post = (body) =>
    request("/twitch/light-effects/test", {
      method: "POST",
      body: JSON.stringify(body),
    });
  const messages = {
    no_effect_enabled_fixtures_matched:
      "No selected fixtures are available. Stop any running effect on them and try again.",
    wiz_strip_segments_unavailable: "The selected WiZ strip did not report addressable segments.",
    effect_baseline_unavailable_or_superseded:
      "The fixtures did not report their starting state. Check their connection.",
    music_strip_scene_in_use:
      "The strip is already using the selected WiZ scene slot. Choose an unused slot in RGBIC settings.",
    music_rave_active: "Stop the current Rave before testing an animated effect.",
  };
  function sync() {
    for (const [effect, button] of cards) button.disabled = busy || !testIds(effect).length;
    stop.disabled = busy || timer === null;
  }
  function testIds(effect) {
    const checked = fixtureIds();
    if (effect.strip) return checked.includes(target.value) ? [target.value] : [];
    return effect.fixtureIds ? checked.filter((id) => effect.fixtureIds.includes(id)) : checked;
  }
  function finish() {
    clearTimeout(timer);
    timer = null;
  }
  async function run(effect) {
    const ids = testIds(effect);
    if (busy || !ids.length) return;
    busy = true;
    sync();
    try {
      if (timer !== null) {
        await post({ stop: true });
        finish();
      }
      await flushPermissions();
      const result = await post({ effectId: effect.id, fixtureIds: ids });
      notice.textContent = `Testing ${effect.name} on ${result.sent} fixture${result.sent === 1 ? "" : "s"}.`;
      timer = setTimeout(() => {
        finish();
        notice.textContent = `${effect.name} test complete.`;
        sync();
      }, 6000);
    } catch (error) {
      notice.textContent = messages[error.message] || error.message;
    } finally {
      busy = false;
      sync();
    }
  }
  stop.onclick = async () => {
    if (busy) return;
    busy = true;
    sync();
    try {
      await post({ stop: true });
      finish();
      notice.textContent = "Test stopped.";
    } catch (error) {
      notice.textContent = messages[error.message] || error.message;
    } finally {
      busy = false;
      sync();
    }
  };
  target.onchange = sync;
  function card(effect, enabled) {
    const article = document.createElement("article");
    article.className = "animatedEffectCard";
    const test = document.createElement("button");
    test.type = "button";
    test.setAttribute("aria-label", `Test ${effect.name}`);
    const name = document.createElement("strong");
    name.textContent = effect.name;
    const description = document.createElement("span");
    description.textContent = "!" + effect.command;
    test.title = effect.description || effect.name;
    test.append(name, description);
    test.onclick = () => void run(effect);
    cards.set(effect, test);
    const label = document.createElement("label");
    label.className = "switchLabel";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.dataset.animatedEffect = effect.id;
    input.checked = enabled.has(effect.id);
    input.setAttribute("aria-label", `Allow ${effect.name}`);
    input.onchange = () => markDirty(effect.id, input.checked);
    const slider = document.createElement("span");
    slider.className = "toggleSwitch";
    slider.setAttribute("aria-hidden", "true");
    label.append(input, slider, "Allow viewers");
    article.append(test, label);
    return article;
  }
  function refreshTargets() {
    const selected = target.value;
    const enabled = new Set(fixtureIds());
    const fixtures = getFixtures().filter(
      (fixture) => fixture.strip && fixture.enabled !== false && enabled.has(fixture.id),
    );
    target.replaceChildren(
      ...fixtures.map((fixture) => new Option(fixture.name || fixture.id, fixture.id)),
    );
    if (fixtures.some((fixture) => fixture.id === selected)) target.value = selected;
    target.disabled = !fixtures.length;
    if (!fixtures.length) target.add(new Option("No WiZ strip in the viewer route", ""));
    sync();
  }
  function render(state) {
    const enabled = new Set(state?.enabledEffects);
    const catalog = Array.isArray(state?.effects) ? state.effects : [];
    cards.clear();
    animations?.replaceChildren(
      ...catalog.filter((effect) => effect.animation).map((effect) => card(effect, enabled)),
    );
    room.replaceChildren(
      ...catalog
        .filter((effect) => !effect.strip && !effect.animation)
        .map((effect) => card(effect, enabled)),
    );
    strip.replaceChildren(
      ...catalog.filter((effect) => effect.strip).map((effect) => card(effect, enabled)),
    );
    if (!catalog.length) notice.textContent = "Restart the server to load the effect cards.";
    refreshTargets();
  }
  return {
    render,
    sync,
    refreshTargets,
    selected: () =>
      room.children.length
        ? [...document.querySelectorAll("[data-animated-effect]:checked")].map(
            (input) => input.dataset.animatedEffect,
          )
        : undefined,
  };
}
