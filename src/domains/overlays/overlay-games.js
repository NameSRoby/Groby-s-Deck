/** Saved overlay games share one owner across OBS, editors, buttons and chat. */
const path = require("node:path");
const { randomInt, randomUUID } = require("node:crypto");
const { readValidatedJson, writeJsonFile } = require("../../shared/fs/json-file-store");
const rules = require("../../../public/core/overlay-game-rules");
const { boardLimit } = require("../../../public/core/overlay-model");
const { types: TYPES, signature, initial } = rules;
module.exports = ({
  runtimeDir,
  documents,
  now = Date.now,
  random = randomInt,
  emit = () => {},
}) => {
  const completed = require("./overlay-game-automation-events")({ emit });
  const file = path.join(runtimeDir, "system", "overlay-games.json");
  const roundTimers = new Map();
  let states = {},
    timer,
    dirty = false;
  function validate(value) {
    if (
      value.version !== 1 ||
      !value.states ||
      typeof value.states !== "object" ||
      Array.isArray(value.states) ||
      Object.keys(value.states).length > 1280
    )
      throw Error();
    for (const s of Object.values(value.states))
      if (
        !s ||
        typeof s.signature !== "string" ||
        !Number.isSafeInteger(s.version) ||
        !Array.isArray(s.entries) ||
        s.entries.length > 100 ||
        !Array.isArray(s.marks) ||
        s.marks.length > boardLimit ||
        (s.tileConditions !== undefined &&
          (!s.tileConditions ||
            typeof s.tileConditions !== "object" ||
            Array.isArray(s.tileConditions) ||
            Object.keys(s.tileConditions).length > boardLimit ||
            Object.entries(s.tileConditions).some(
              ([id, value]) =>
                !/^[a-z0-9-]{1,80}$/i.test(id) ||
                typeof value !== "string" ||
                !/^[a-z0-9-]{1,80}$/i.test(value),
            ))) ||
        !Array.isArray(s.counts) ||
        s.counts.length > 100 ||
        !s.votes ||
        typeof s.votes !== "object" ||
        Object.keys(s.votes).length > 20000 ||
        !s.entrants ||
        typeof s.entrants !== "object"
      )
        throw Error();
    return value.states;
  }
  const load = readValidatedJson(file, validate, { maxBytes: 32000000 });
  let blocked = load.invalid,
    recovered = load.recovered;
  states = load.value || states;
  let totalVoters = Object.values(states).reduce((sum, s) => sum + (s.voterCount || 0), 0);
  const key = (doc, w) => doc.id + ":" + w.id;
  function state(doc, w) {
    const id = key(doc, w);
    if (!states[id] || states[id].signature !== signature(w)) {
      totalVoters -= states[id]?.voterCount || 0;
      states[id] = initial(w);
    }
    return states[id];
  }
  function flush(proposed = states) {
    clearTimeout(timer);
    timer = null;
    if (!dirty || blocked) return;
    const keep = new Set(
      documents().flatMap((doc) =>
        doc.widgets.filter((w) => TYPES.includes(w.type)).map((w) => key(doc, w)),
      ),
    );
    const retained = Object.fromEntries(Object.entries(proposed).filter(([id]) => keep.has(id)));
    writeJsonFile(file, { version: 1, states: retained }, { mode: 0o600, backup: !recovered });
    recovered = false;
    states = retained;
    totalVoters = Object.values(states).reduce((sum, entry) => sum + (entry.voterCount || 0), 0);
    dirty = false;
  }
  function changed() {
    dirty = true;
    if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        try {
          flush();
        } catch {
          blocked = true;
        }
      }, 1000);
      timer.unref?.();
    }
  }
  function scheduleRound(doc, widget, at, run) {
    const id = key(doc, widget);
    clearTimeout(roundTimers.get(id));
    const timer = setTimeout(
      () => {
        roundTimers.delete(id);
        if (!blocked) run();
      },
      Math.max(0, at - now()),
    );
    timer.unref?.();
    roundTimers.set(id, timer);
  }
  function closeAtDeadline(doc, widget, round) {
    const id = key(doc, widget);
    scheduleRound(doc, widget, round.endsAt, () => {
      const current = states[id];
      if (!current?.open || current.roundId !== round.roundId || current.owner !== round.owner)
        return;
      try {
        control(doc.id, widget.id, "close", {}, round.owner);
      } catch {}
    });
  }
  function challengeDuration(doc, widget, owner, seconds, at) {
    if (seconds !== undefined && (!Number.isInteger(seconds) || seconds < 1 || seconds > 300))
      throw Error("Choose a challenge deadline from 1 to 300 seconds.");
    const active = documents().some((document) =>
      document.widgets.some((entry) => {
        if (entry.type !== "chat-vote") return false;
        const current = states[key(document, entry)];
        return (
          current?.signature === signature(entry) &&
          current.open &&
          current.owner === owner &&
          (current.endsAt > at ||
            (document.id === doc.id &&
              entry.id === widget.id &&
              roundTimers.has(key(doc, widget)))) &&
          (current.challenge === true || seconds !== undefined)
        );
      }),
    );
    if (active) throw Error("Close the active chat vote before starting another round.");
    return seconds;
  }
  function control(docId, widgetId, operation, input = {}, owner = "") {
    if (blocked) throw Error("Overlay game storage needs recovery before changes can be saved.");
    const doc = documents().find((d) => d.id === docId),
      w = doc?.widgets.find((w) => w.id === widgetId);
    if (!w || !TYPES.includes(w.type)) throw Error("Choose a saved game widget first.");
    const s = state(doc, w);
    if (input.version !== undefined && input.version !== s.version)
      throw Error("This game changed in another window. Try again.");
    const before =
      ["start", "collect"].includes(operation) && s.owner && s.owner !== owner ? initial(w) : s;
    const at = now();
    const voteStart = w.type === "chat-vote" && operation === "start";
    const seconds = voteStart
      ? challengeDuration(doc, w, owner, input.challengeSeconds, at)
      : undefined;
    const next = rules.control(before, w, operation, input, at, random);
    if (next === s) return { ok: true, unchanged: true };
    if (["start", "collect"].includes(operation)) next.owner = owner;
    if (voteStart) {
      next.challenge = seconds !== undefined;
      if (next.challenge) next.endsAt = at + seconds * 1000;
    }
    const newRound =
      ["start", "reset", "spin"].includes(operation) ||
      (operation === "collect" && !before.collecting);
    next.roundId = newRound || !before.roundId ? randomUUID() : before.roundId;
    if (w.type === "chat-vote" && operation === "close" && (!before.open || before.owner !== owner))
      return { ok: true, unchanged: true };
    next.version = s.version + 1;
    const proposed = { ...states, [key(doc, w)]: next };
    const wasDirty = dirty;
    dirty = true;
    try {
      flush(proposed);
    } catch (error) {
      dirty = wasDirty;
      if (dirty) changed();
      throw error;
    }
    const id = key(doc, w);
    if (voteStart) {
      closeAtDeadline(doc, w, next);
    } else if (w.type === "wheel" && operation === "spin") {
      scheduleRound(doc, w, next.spunAt + next.spinSeconds * 1000, () => {
        const current = states[id];
        if (current?.spunAt === next.spunAt && current.roundId === next.roundId)
          completed(doc, w, before, next, operation, owner);
      });
    } else {
      if (operation === "reset" || operation === "close") {
        clearTimeout(roundTimers.get(id));
        roundTimers.delete(id);
      }
      completed(doc, w, before, next, operation, owner);
    }
    return { ok: true };
  }
  function receive(event, metadata, owner, allowsParticipation = () => true) {
    if (
      blocked ||
      metadata?.isAppMessage ||
      event.broadcaster_user_id !== owner ||
      (event.source_broadcaster_user_id && event.source_broadcaster_user_id !== owner) ||
      !/^\d{1,80}$/.test(event.chatter_user_id || "")
    )
      return;
    for (const doc of documents())
      for (const w of doc.widgets) {
        if (!w.visible || !["chat-vote", "wheel"].includes(w.type)) continue;
        const s = state(doc, w);
        if (s.owner !== owner) continue;
        if (w.type === "wheel") {
          const login = String(event.chatter_user_login || "").toLowerCase();
          if (
            w.entrySource === "chat" &&
            s.collecting &&
            String(event.message?.text || "")
              .trim()
              .toLowerCase() === w.joinCommand &&
            /^[a-z0-9_]{1,25}$/.test(login) &&
            !Object.hasOwn(s.entrants, event.chatter_user_id) &&
            s.entries.length < 100 &&
            allowsParticipation(doc, w, event, owner)
          ) {
            s.entrants[event.chatter_user_id] = login;
            s.entries.push(login);
            s.version++;
            changed();
          }
          continue;
        }
        if (!s.open || s.endsAt <= now()) continue;
        const words = String(event.message?.text || "")
          .trim()
          .split(/\s+/);
        if (words.length !== 2 || words[0].toLowerCase() !== w.votePrefix.toLowerCase()) continue;
        if (s.challenge && !/^[1-9]\d?$/.test(words[1])) continue;
        const choice = Number(words[1]) - 1,
          voter = event.chatter_user_id;
        if (
          !Number.isInteger(choice) ||
          choice < 0 ||
          choice >= w.items.length ||
          Object.hasOwn(s.votes, voter) ||
          (s.voterCount || 0) >= 20000 ||
          totalVoters >= 100000 ||
          !allowsParticipation(doc, w, event, owner)
        )
          continue;
        s.votes[voter] = choice;
        s.voterCount = (s.voterCount || 0) + 1;
        totalVoters++;
        s.counts[choice]++;
        s.version++;
        changed();
      }
  }
  function snapshot(owner, documentId) {
    const result = {};
    for (const doc of documents(documentId))
      for (const w of doc.widgets) {
        if (!TYPES.includes(w.type) || !w.visible) continue;
        const s = state(doc, w),
          {
            votes: _private,
            entrants: _entrants,
            signature: _config,
            owner: _account,
            matchOrder: _hiddenTiles,
            matchOpen: _flippedTiles,
            ...publicState
          } = s;
        if (w.type === "tile-match") publicState.matchFaces = rules.matchFaces(s, now());
        if (w.type === "chat-vote" && s.owner !== owner) {
          publicState.open = false;
          publicState.counts = w.items.map(() => 0);
        } else if (publicState.endsAt <= now()) publicState.open = false;
        if (w.type === "wheel" && w.entrySource === "chat" && s.owner !== owner) {
          publicState.entries = [];
          publicState.winner = "";
          publicState.collecting = false;
          publicState.spunAt = 0;
        }
        (result[doc.id] ??= {})[w.id] = structuredClone(publicState);
      }
    return result;
  }
  function reconcile() {
    const keep = new Set(documents().flatMap((doc) => doc.widgets.map((w) => key(doc, w))));
    for (const id of Object.keys(states))
      if (!keep.has(id)) {
        clearTimeout(roundTimers.get(id));
        roundTimers.delete(id);
        totalVoters -= states[id].voterCount || 0;
        delete states[id];
        dirty = true;
      }
    if (dirty) {
      try {
        flush();
      } catch {
        blocked = true;
      }
    }
  }
  for (const doc of documents())
    for (const widget of doc.widgets) {
      const round = states[key(doc, widget)];
      if (
        widget.type === "chat-vote" &&
        round?.owner &&
        round.open &&
        round.endsAt > now() &&
        round.signature === signature(widget)
      )
        closeAtDeadline(doc, widget, round);
    }
  return {
    control,
    board(doc, widget) {
      const current = state(doc, widget);
      return { ...rules.board(widget, current, now()), version: current.version };
    },
    receive,
    snapshot,
    flush,
    reconcile,
    error: () =>
      blocked
        ? "Overlay game storage is unavailable. Check runtime storage before changing games."
        : "",
    close() {
      for (const timer of roundTimers.values()) clearTimeout(timer);
      roundTimers.clear();
      flush();
    },
  };
};
