const brands = { hue: "Hue", wiz: "WiZ", govee: "Govee", wled: "WLED" };
const messages = {
  led_native_choose_fixture: "Choose an available light.",
  led_native_start_failed:
    "The light did not confirm the effect. Check its connection and try again.",
  led_native_refresh: "This light’s effects changed. Refresh the list and choose the effect again.",
  led_native_brightness_unavailable:
    "This effect uses the light’s own brightness. Check the Fixture Lab brightness limit.",
  native_hue_unavailable:
    "The Hue bridge could not list effects. Check its connection and firmware.",
  native_device_unavailable: "The device could not list effects. Check its connection.",
  native_govee_key_required: "Set a Govee API key on the machine running Core to load its scenes.",
  native_govee_discovery_required:
    "Use Find Govee lights in Fixtures to add this light with its model and device ID.",
  native_govee_unavailable:
    "Govee could not list scenes. Check the device, account key and internet connection.",
};
const explain = (code) => messages[code] || "The device could not complete the request.";
const signature = ({ name, speed, brightness }) => JSON.stringify([name, speed, brightness]);
const palettes = {
  hue: ["#604fda", "#cb77d5"],
  wiz: ["#277bc7", "#28bdb4"],
  govee: ["#3259b9", "#6dbbc9"],
  wled: ["#884fba", "#f07a63"],
};

export function ledDeviceEffects(request, updated) {
  let fixtures = [];
  const cache = new Map();
  const loading = new Map();
  let generation = 0;
  // Active devices must all fit, or the loader would keep evicting and fetching them.
  function prune() {
    const active = new Set(fixtures.map(({ id }) => id));
    const idle = [];
    const now = Date.now();
    for (const [id, entry] of cache) {
      if (entry.expires <= now) cache.delete(id);
      else if (!active.has(id)) idle.push(id);
    }
    for (const id of idle.slice(0, -32)) cache.delete(id);
  }

  function remember(id, data) {
    cache.set(id, { ...data, expires: Date.now() + (data.error ? 30_000 : 240_000) });
  }
  async function fetchCatalog(id) {
    try {
      return (await request("/device/list", { fixtureId: id })).device;
    } catch (error) {
      return { error: error.message, effects: [] };
    }
  }
  function current(id) {
    const saved = cache.get(id);
    return saved?.expires > Date.now() ? saved : undefined;
  }
  function pump() {
    for (const { id } of fixtures) {
      if (loading.size >= 3) break;
      if (loading.has(id) || current(id)) continue;
      const version = generation;
      loading.set(
        id,
        fetchCatalog(id).then((catalog) => {
          if (version === generation && fixtures.some((f) => f.id === id)) remember(id, catalog);
          loading.delete(id);
          pump();
          if (fixtures.some((fixture) => fixture.id === id)) updated();
        }),
      );
    }
  }
  function items() {
    const looks = new Map();
    for (const fixture of fixtures) {
      const { id, brand } = fixture;
      const catalog = cache.get(id);
      if (!catalog?.effects) continue;
      const counts = new Map();
      for (const effect of catalog.effects) {
        const traits = signature(effect);
        const occurrence = (counts.get(traits) || 0) + 1;
        counts.set(traits, occurrence);
        const key = `device:${brand}:${traits}:${occurrence}`;
        if (!looks.has(key))
          looks.set(key, {
            ...effect,
            key,
            kind: "device",
            brand: brands[brand] || brand,
            palette: palettes[brand],
            runs: [],
          });
        looks.get(key).runs.push({ fixture, effect, catalogId: catalog.catalogId });
      }
    }
    return [...looks.values()].sort(
      (a, b) => a.name.localeCompare(b.name) || a.brand.localeCompare(b.brand),
    );
  }
  function status() {
    if (!fixtures.length) return "Select a light that supports device effects.";
    const pending = fixtures.filter(({ id }) => loading.has(id) || !cache.has(id)).length;
    const problems = fixtures.filter(({ id }) => cache.get(id)?.error);
    if (pending) return `Loading effects from ${pending} ${pending === 1 ? "light" : "lights"}…`;
    if (problems.length === fixtures.length && problems.length === 1)
      return explain(cache.get(problems[0].id).error);
    if (problems.length)
      return `Effects unavailable on ${problems.map(({ name, id }) => name || id).join(", ")}.`;
    return "Device effects keep running after Groby’s Deck closes.";
  }
  async function start({ fixture, effect, catalogId }, tuning) {
    const body = { fixtureId: fixture.id, catalogId, id: effect.id, ...tuning };
    try {
      return await request("/device/play", body);
    } catch (error) {
      if (error.message !== "led_native_refresh") throw error;
      const version = generation;
      const fresh = await fetchCatalog(fixture.id);
      if (version !== generation) throw error;
      remember(fixture.id, fresh);
      if (fresh.error) throw Error(fresh.error);
      const matches = fresh.effects.filter((entry) => signature(entry) === signature(effect));
      if (matches.length !== 1) throw error;
      return request("/device/play", { ...body, catalogId: fresh.catalogId, id: matches[0].id });
    }
  }
  return {
    invalidate() {
      generation++;
      cache.clear();
      fixtures = [];
    },
    load(next, force = false) {
      fixtures = next;
      prune();
      if (force) for (const { id } of fixtures) cache.delete(id);
      pump();
    },
    items,
    status,
    loading: () => fixtures.some(({ id }) => loading.has(id) || !cache.has(id)),
    supported: () => fixtures.length > 0,
    async play(item, tuning) {
      let sent = 0;
      let simulated = 0;
      const failed = [];
      for (const run of item.runs) {
        try {
          const result = await start(run, tuning);
          ++sent;
          if (result.dryRun) ++simulated;
        } catch (error) {
          failed.push(`${run.fixture.name || run.fixture.id} · ${explain(error.message)}`);
        }
      }
      const result = sent
        ? simulated === sent
          ? `Simulated on ${sent} ${sent === 1 ? "light" : "lights"}.`
          : sent === 1
            ? "Started on the light."
            : `Started on ${sent} lights.`
        : "";
      return [result, ...failed].filter(Boolean).join(" ");
    },
  };
}
