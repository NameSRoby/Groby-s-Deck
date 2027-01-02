/** Translate committed transitions from local feature owners into automation events. */
const { readValidatedJson, writeJsonFile } = require("../../shared/fs/json-file-store");
const { AsyncLocalStorage } = require("node:async_hooks");
const musicEvents = [
  ["local.music.source-lost", "Music to Light source lost"],
  ["local.music.restore-incomplete", "Music to Light restoration incomplete"],
  ["local.music.takeover", "Music to Light fixtures taken over"],
  ["local.music.song-rule-matched", "Music to Light song rule admitted"],
];
const LOCAL_AUTOMATION_EVENTS = [
  ["local.chat.first-observed", "First observed chat message this stream"],
  ["local.obs.scene.entered", "OBS program scene entered"],
  ["local.obs.scene.left", "OBS program scene left"],
  ["local.song.started", "Requested song started"],
  ["local.song.drained", "Song request queue drained"],
  ["local.song.failed", "Requested song playback failed"],
  ["local.overlay.bingo-line", "Bingo line completed"],
  ["local.overlay.wheel-landed", "Wheel landed"],
  ["local.overlay.pair-matched", "Tile Match pair matched"],
  ["local.overlay.vote-closed", "Overlay vote closed"],
  ["local.overlay.board-cleared", "Overlay board cleared"],
  ["local.milestone.crossed", "Counter or goal crosses a milestone"],
  ...musicEvents,
];
const accountId = (value) => typeof value === "string" && /^\d{1,80}$/.test(value);
function createLocalAutomationEvents({
  getOwner,
  getRows = () => [],
  dispatch,
  getStream,
  milestoneFile,
  now = Date.now,
}) {
  const saved = milestoneFile
    ? readValidatedJson(milestoneFile, (value) => {
        if (
          value.version !== 1 ||
          !Array.isArray(value.rows) ||
          value.rows.length > 4096 ||
          value.rows.some(
            (entry) =>
              !Array.isArray(entry) ||
              typeof entry[0] !== "string" ||
              typeof entry[1]?.signature !== "string" ||
              typeof entry[1]?.round !== "string",
          )
        )
          throw Error("Invalid milestone history.");
        return value.rows;
      })
    : {};
  const streams = new Map();
  const musicOrigin = new AsyncLocalStorage();
  const musicRecent = new Map();
  const musicCooldown = new Map();
  let milestones = new Map(saved.value),
    recovered = saved.recovered;
  let active = false;
  function eligible(owner) {
    try {
      return active && accountId(owner) && getOwner() === owner;
    } catch {
      return false;
    }
  }
  function rules(owner, type) {
    if (!eligible(owner)) return [];
    return getRows().filter(
      (row) =>
        row.accountId === owner &&
        row.enabled &&
        row.trigger.type === "event" &&
        row.trigger.event === type,
    );
  }
  function emit(owner, type, fields) {
    if (!rules(owner, type).length) return;
    try {
      Promise.resolve(dispatch(owner, type, { ...fields, broadcaster_user_id: owner })).catch(
        () => {},
      );
    } catch {
      // The owning feature has already committed.
    }
  }
  function observeMusic(owner, type, fields) {
    if (
      musicOrigin.getStore() ||
      !musicEvents.some(([name]) => name === type) ||
      !rules(owner, type).length ||
      typeof fields?.origin_id !== "string" ||
      !/^[a-f0-9-]{36}$/.test(fields.origin_id)
    )
      return;
    const key = JSON.stringify([owner, type, fields.origin_id]);
    if (musicRecent.has(key)) return;
    musicRecent.set(key, true);
    if (musicRecent.size > 256) musicRecent.delete(musicRecent.keys().next().value);
    const lane = JSON.stringify([owner, type]);
    const at = now();
    if (type !== "local.music.song-rule-matched" && (musicCooldown.get(lane) ?? -Infinity) > at)
      return;
    musicCooldown.set(lane, at + 1500);
    if (musicCooldown.size > 128) musicCooldown.delete(musicCooldown.keys().next().value);
    musicOrigin.run(true, () => emit(owner, type, fields));
  }
  function stream(owner) {
    if (!streams.has(owner)) {
      if (streams.size >= 32) streams.delete(streams.keys().next().value);
      streams.set(owner, { id: "", seen: new Set(), after: 0, epoch: 0 });
    }
    return streams.get(owner);
  }
  function selectBroadcast(entry, id) {
    if (entry.id === id) return;
    entry.id = id;
    if (id && id !== entry.lastId) {
      entry.seen.clear();
      entry.lastId = id;
    }
  }
  function observeStream(owner, type, event) {
    if (!eligible(owner) || event?.broadcaster_user_id !== owner) return;
    if (type !== "stream.online" && type !== "stream.offline") return;
    const entry = stream(owner);
    entry.epoch++;
    entry.after = now() + 30000;
    if (type === "stream.online" && accountId(event.id)) selectBroadcast(entry, event.id);
    if (type === "stream.offline") selectBroadcast(entry, "");
  }
  async function identifyBroadcast(owner, entry) {
    if (!getStream || (!entry.probe && entry.after > now())) return;
    if (!entry.probe) {
      const epoch = entry.epoch;
      entry.after = now() + 30000;
      entry.probe = Promise.resolve()
        .then(() => getStream())
        .then((value) => {
          if (!eligible(owner) || entry.epoch !== epoch || !value?.ok) return;
          if (value.live && accountId(value.id)) selectBroadcast(entry, value.id);
          else if (value.live === false) selectBroadcast(entry, "");
        })
        .catch(() => {})
        .finally(() => {
          entry.probe = null;
        });
    }
    await entry.probe;
  }
  async function observeChat(owner, event, metadata) {
    const type = "local.chat.first-observed",
      viewer = event?.chatter_user_id;
    if (
      metadata?.isAppMessage ||
      event?.broadcaster_user_id !== owner ||
      (event.source_broadcaster_user_id && event.source_broadcaster_user_id !== owner) ||
      !accountId(viewer) ||
      viewer === owner ||
      !rules(owner, type).length
    )
      return;
    const entry = stream(owner);
    await identifyBroadcast(owner, entry);
    if (!eligible(owner) || !entry.id || entry.seen.has(viewer) || entry.seen.size >= 50000) return;
    entry.seen.add(viewer);
    const automationIds = rules(owner, type)
      .filter((row) => !row.trigger.excludedAccounts?.includes(viewer))
      .map((row) => row.id);
    if (!automationIds.length) return;
    emit(owner, type, {
      automation_ids: automationIds,
      chatter_user_id: viewer,
      chatter_user_login: event.chatter_user_login,
      chatter_user_name: event.chatter_user_name,
      badges: event.badges,
      broadcast_id: entry.id,
    });
  }
  function observeScene(owner, { previous, current, collection }) {
    if (!previous || !current || previous === current) return;
    const fields = { previous_scene: previous, next_scene: current, scene_collection: collection };
    emit(owner, "local.obs.scene.left", { ...fields, scene: previous });
    emit(owner, "local.obs.scene.entered", { ...fields, scene: current });
  }
  function observeMilestone(owner, change) {
    const type = "local.milestone.crossed";
    if (saved.invalid || !Number.isFinite(change.previous) || !Number.isFinite(change.current))
      return;
    for (const { id, trigger } of rules(owner, type)) {
      const { localKey, localSource, threshold, reset } = trigger;
      if (localKey !== change.key || localSource !== change.source) continue;
      const signature = JSON.stringify([owner, localKey, localSource, threshold, reset]);
      if (reset !== "stream") commitMilestone("");
      else if (change.previous < threshold && change.current >= threshold) {
        const entry = stream(owner);
        if (entry.id && entry.after > now()) commitMilestone(entry.id);
        else
          void identifyBroadcast(owner, entry)
            .then(() => {
              if (
                entry.id &&
                rules(owner, type).some((row) => row.id === id && row.trigger === trigger)
              )
                commitMilestone(entry.id);
            })
            .catch(() => {});
      }
      function commitMilestone(round) {
        const last = milestones.get(id);
        const fired = last?.signature === signature && last.round === round;
        if (
          (reset === "explicit" && change.reset) ||
          (reset === "below" && change.current < threshold)
        ) {
          if (fired) updateMilestone(id, null);
          return;
        }
        if (fired || change.previous >= threshold || change.current < threshold) return;
        if (updateMilestone(id, { signature, round }))
          emit(owner, type, { ...change, threshold, automation_id: id });
      }
    }
  }
  function updateMilestone(id, value) {
    const next = new Map(milestones);
    if (value) {
      if (!next.has(id) && next.size >= 4096) next.delete(next.keys().next().value);
      next.set(id, value);
    } else next.delete(id);
    if (milestoneFile) {
      try {
        writeJsonFile(
          milestoneFile,
          { version: 1, rows: [...next] },
          {
            mode: 0o600,
            backup: !recovered,
          },
        );
      } catch {
        return false;
      }
    }
    recovered = false;
    milestones = next;
    return true;
  }
  return {
    setActive(value) {
      if (active && value !== true)
        for (const entry of streams.values()) {
          entry.epoch++;
          entry.after = 0;
          selectBroadcast(entry, "");
        }
      active = value === true;
      if (!active) {
        musicRecent.clear();
        musicCooldown.clear();
      }
    },
    observeStream,
    observeChat,
    observeScene,
    observeMilestone,
    observeMusic,
    musicAutomationOrigin: () => !!musicOrigin.getStore(),
    emit,
    wants: (owner, type) => rules(owner, type).length > 0,
  };
}
module.exports = { LOCAL_AUTOMATION_EVENTS, createLocalAutomationEvents };
