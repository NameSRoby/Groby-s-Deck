/**
 * Desktop chat responses.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#song-requests-providers-and-playback
 */
// A desktop handoff confirms queue insertion, not playback. Attribute and settle
// requests only when the companion identifies their current native occurrence.
module.exports = function createDesktopChatResponses({
  context,
  started = async () => {},
  awaitingPlayback = () => false,
  historyEnabled = () => false,
  captureCompleted = () => {},
}) {
  const observeHistory = require("./native-played-history")(captureCompleted);
  const key = "desktop-chat-state-v1",
    entries = new Map();
  const pending = new Map();
  let checking = false;
  const supported = (entry) => ["tidal", "spotify"].includes(entry?.candidate?.provider);
  const store = async () => {
    try {
      await context.callCapability(
        "ravelink.storage.v1",
        "set",
        { key, value: [...entries.values()] },
        { timeoutMs: 1000 },
      );
    } catch {}
  };
  async function load() {
    try {
      const saved = await context.callCapability(
        "ravelink.storage.v1",
        "get",
        { key },
        { timeoutMs: 1000 },
      );
      if (saved?.ok && Array.isArray(saved.value))
        for (const entry of saved.value.slice(-100)) {
          if (
            supported(entry) &&
            typeof entry.id === "string" &&
            typeof entry.candidate.title === "string"
          )
            entries.set(entry.id, entry);
        }
    } catch {}
  }
  async function record(entry) {
    if (!supported(entry) || entries.has(entry.id)) return;
    entries.set(entry.id, {
      id: entry.id,
      requesterLabel: entry.requesterLabel,
      candidate: {
        provider: entry.candidate.provider,
        title: entry.candidate.title,
        artists: entry.candidate.artists || [],
      },
      announced: false,
    });
    while (entries.size > 100) entries.delete(entries.keys().next().value);
    await store();
  }
  async function checkObservation(observation, provider) {
    const archive = historyEnabled();
    if (
      (!archive && (observation?.available === false || observation?.status !== "playing")) ||
      (!archive &&

        ![...entries.values()].some((entry) => entry.candidate.provider === provider) &&
        !awaitingPlayback())
    )
      return;
    try {
      const capability =
        provider === "tidal" ? "tidal.desktop.experimental.v1" : "spotify.desktop.host.v1";
      const status = await context.callCapability(capability, "status", null, {
        timeoutMs: 1000,
      });
      const current = status?.current;
      if (!status?.ok) return;
      const receipt = (status.handoffs || []).find(
        (row) =>
          row.uid &&
          row.uid === current?.uid &&
          (row.phase === "playing" ||
            (archive && observation.status === "stopped" && row.phase === "finished")),
      );
      if (archive) observeHistory(observation, status, receipt);
      if (
        !current ||
        current.paused === true ||
        observation.status !== "playing" ||
        observation.available === false
      )
        return;
      const id = current.entryId || receipt?.entryId;
      if (receipt && current.entryId && current.entryId !== receipt.entryId) return;
      const entry = entries.get(id);
      if (!entry && current.uid && id && awaitingPlayback(id))
        await started({ id });
      if (!entry || entry.candidate.provider !== provider) return;
      if (!entry.announced) {
        await started(entry);
        entry.announced = true;
        await store();
      }
      return entry;
    } catch {}
  }
  async function drain() {
    checking = true;
    try {
      while (pending.size) {
        const [provider, item] = pending.entries().next().value;
        pending.delete(provider);
        item.resolve(await checkObservation(item.observation, provider).catch(() => undefined));
      }
    } finally {
      checking = false;
    }
  }
  function observe(observation) {
    const provider = observation?.provider;
    if (!["tidal", "spotify"].includes(provider)) return;
    const previous = pending.get(provider);
    if (previous?.observation.observedAt > observation.observedAt) return;
    previous?.resolve();
    return new Promise((resolve) => {
      pending.set(provider, { observation, resolve });
      if (!checking) void drain();
    });
  }
  return { load, record, observe };
};
