/** Private, short-lived playback meter. No microphone, endpoint, or browser-wide fallback. */
const path = require("node:path");
const probe = require("../../../../integrations/music-to-light/probe.cjs");

function selectSource(catalog, provider, hostPid) {
  const processes = new Map(catalog.processes.map((p) => [p.pid, p]));
  const embedded = ["youtube", "soundcloud"].includes(provider);
  const candidates = catalog.sources.filter((source) => {
    if (!source.active || source.kind !== "application") return false;
    let node = processes.get(source.pid);
    if (!node || source.id !== "process:" + node.pid + ":" + node.created) return false;
    const name = path.win32
      .basename(node.image)
      .toLowerCase()
      .replace(/\.exe$/, "");
    if (!embedded) return name === provider;
    if (!hostPid || name !== "msedgewebview2") return false;
    for (let i = 0; i < 32 && node; i++) {
      if (node.parent === hostPid) return true;
      const parent = processes.get(node.parent);
      if (!parent || BigInt(parent.created) > BigInt(node.created)) return false;
      node = parent;
    }
    return false;
  });
  return candidates.length === 1 ? candidates[0].id : null;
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
  let current;
  function stop() {
    const row = current;
    current = null;
    row?.capture?.stop();
  }
  async function start(row) {
    const source = selectSource(await native.applicationCatalog(), row.provider, hostPid);
    if (current !== row) return;
    if (!source) {
      row.result = { ok: false, reason: "source" };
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
    stop,
    sample(input = {}) {
      if (
        !/^[a-f0-9]{64}$/.test(input.token) ||
        !["spotify", "tidal", "youtube", "soundcloud"].includes(input.provider)
      )
        return { ok: false };
      if (input.stop === true) {
        if (current?.token === input.token) stop();
        return { ok: true };
      }
      if (current?.token !== input.token || current.provider !== input.provider) {
        stop();
        const row = (current = { token: input.token, provider: input.provider });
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
