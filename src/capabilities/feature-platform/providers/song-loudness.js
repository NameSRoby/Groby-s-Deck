/** Private, short-lived playback meter. No microphone, endpoint, or browser-wide fallback. */
const { catalogRows, resolve } = require("./song-meter-sources");
const probe = require("../../../../integrations/music-to-light/probe.cjs");
function selectSource(catalog, provider, hostPid) {
  return resolve(catalogRows(catalog, provider, hostPid))?.id ?? null;
}
// BS.1770 block energies, absolute gate then relative gate 10 LU below the mean.
function integrated(blocks) {
  const energies = blocks.filter((v) => Number.isFinite(v) && v >= -70).map((v) => 10 ** (v / 10));
  if (!energies.length) return null;
  const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
  const gate = mean(energies) / 10;
  return 10 * Math.log10(mean(energies.filter((v) => v >= gate)));
}

module.exports = function createMeter({
  native = probe,
  hostPid = Number(process.env.RAVELINK_HOST_PID),
} = {}) {
  const choices = new Map();
  const providers = ["spotify", "tidal", "youtube", "soundcloud"];
  let diagnostic;
  let current;
  function stop() {
    const row = current;
    current = null;
    row?.capture?.stop();
  }
  async function start(row) {
    const rows = catalogRows(await native.applicationCatalog(), row.provider, hostPid);
    const choice = row.choice;
    const source = resolve(rows, choice)?.id;
    if (current !== row) return;
    if (!source) {
      // Playback metadata can arrive before Windows opens the audio session.
      if (!choice && !rows.some((r) => r.automatic) && row.retries < 3) {
        row.retries++;
        await new Promise((resolve) => setTimeout(resolve, 900));
        if (current === row) return start(row);
        return;
      }
      row.result = {
        ok: false,
        reason: choice
          ? "expired"
          : rows.filter((r) => r.automatic).length > 1
            ? "ambiguous"
            : "source",
      };
      return;
    }
    const capture = (row.capture = native.capture(source, { seconds: 18, songMeter: true }));
    const blocks = [];
    let peak = 0,
      frames = 0,
      discontinuities;
    capture.events.on("update", (event) => {
      if (current !== row || row.result || event.type !== "level") return;
      if (!event.freshness?.verified || event.freshness.stale || event.freshness.maxAgeMs > 250)
        return;
      if (discontinuities !== event.discontinuities || event.invalidSamples) {
        blocks.length = 0;
        frames = peak = 0;
        discontinuities = event.discontinuities;
      }
      if (event.invalidSamples) return;
      peak = Math.max(peak, event.peak);
      // The helper emits a rolling 400 ms block every 20 ms. Use a 100 ms hop.
      if (++frames % 5 || frames < 20) return;
      if (!Object.hasOwn(event, "lufsBlock") && event.peak > 0) {
        row.result = { ok: false, reason: "helper" };
        capture.stop();
        return;
      }
      if (Number.isFinite(event.lufsBlock) && event.lufsBlock >= -70) blocks.push(event.lufsBlock);
      if (blocks.length >= 80) {
        row.result = { ok: true, lufs: integrated(blocks), peak };
        capture.stop();
      }
    });
    await capture.done;
    row.result ||= { ok: false, reason: "quiet" };
  }
  return {
    stop() {
      stop();
      diagnostic?.stop();
    },
    async setup(input) {
      const { provider, action, choice = "", token } = input;
      if (!providers.includes(provider)) return { ok: false, reason: "provider" };
      if (action === "test") {
        diagnostic ||= createMeter({ native, hostPid });
        return diagnostic.sample({ provider, token, choice });
      }
      if (action === "cancel") {
        diagnostic?.sample({ provider, token, stop: true });
        return { ok: true };
      }
      const rows = catalogRows(await native.applicationCatalog(), provider, hostPid);
      if (action === "select") {
        if (choice && !resolve(rows, choice)) return { ok: false, reason: "expired" };
        if (choice) choices.set(provider, choice);
        else choices.delete(provider);
        if (current?.provider === provider) stop();
      }
      const saved = choices.get(provider) || "";
      const match = resolve(rows, saved);
      return {
        ok: true,
        choice: saved,
        apps: rows.map(({ key, label }) => ({ key, label })),
        detected: match?.label || "",
        reason: match
          ? ""
          : saved
            ? "expired"
            : rows.filter((r) => r.automatic).length > 1
              ? "ambiguous"
              : "source",
      };
    },
    sample(input = {}) {
      if (!/^[a-f0-9]{64}$/.test(input.token) || !providers.includes(input.provider))
        return { ok: false };
      if (input.stop === true) {
        if (current?.token === input.token) stop();
        return { ok: true };
      }
      if (current?.token !== input.token || current.provider !== input.provider) {
        stop();
        const row = (current = {
          retries: 0,
          token: input.token,
          provider: input.provider,
          choice: input.choice ?? choices.get(input.provider),
        });
        start(row).catch(() => {
          row.result = { ok: false, reason: "unavailable" };
        });
      }
      return current.result || { ok: true, pending: true };
    },
  };
};
module.exports.selectSource = selectSource;
module.exports.integrated = integrated;
