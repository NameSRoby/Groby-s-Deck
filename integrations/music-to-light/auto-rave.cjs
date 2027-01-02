/** Song admission consumes playback metadata and leaves capture and output with the operator. */
const { currentSong, matchMethod, sameSong } = require("./song-library.cjs");
const isReplay = require("./playback-replay.cjs");

module.exports = function createAutoRave({
  library,
  readPlayback,
  start,
  stop,
  active,
  owner = () => (active() ? "manual" : null),
  ready,
  onMatch,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let timer,
    closed = false,
    polling = false,
    generation = 0,
    observed = null,
    previous = null,
    disposition = null,
    failedRule = null,
    automatic = false,
    activeRule = null;
  let state = { reason: "off", song: null };
  const history = [];
  let lastDecision = "";
  let emittedMatch = false;

  function report(reason, ruleId = null, error = null) {
    state = { ...state, reason, ruleId, error };
    const signature = JSON.stringify([reason, state.song?.key, ruleId, error]);
    if (signature === lastDecision) return;
    lastDecision = signature;
    history.unshift({
      at: now(),
      reason,
      title: state.song?.title || "",
      ruleId,
      error,
    });
    if (history.length > 40) history.pop();
  }

  function schedule() {
    clearTimer(timer);
    if (!closed && library.enabled()) {
      timer = setTimer(() => void tick(), 1000);
      timer?.unref?.();
    }
  }

  function evaluate(song, settings, retry = false, existingHold = false) {
    const matches = settings.songs.flatMap((rule) => {
      const method = matchMethod(rule, song);
      return rule.enabled && method ? [{ rule, method }] : [];
    });
    const winning = matches[0];
    const actualOwner = owner();
    const blocker = song ? ready(song, winning?.rule) : null;
    let reason = "eligible";
    if (!settings.enabled) reason = "off";
    else if (!song) reason = "waiting_metadata";
    else if (existingHold && disposition === "suppressed") reason = "stopped_for_this_playback";
    else if (song.status !== "playing") reason = song.status;
    else if (!winning) reason = "not_saved";
    else if (existingHold && disposition === "started")
      reason =
        actualOwner === "auto" || (automatic && active())
          ? "playing_saved_song"
          : "waiting_next_song";
    else if (actualOwner || (existingHold && disposition === "manual")) reason = "manual_priority";
    else if (blocker) reason = blocker;
    else if (existingHold && disposition === "failed" && !retry) reason = "start_failed";
    return { reason, matches, owner: actualOwner, readiness: blocker, endRule: "track_ends" };
  }

  async function tick(retry = false) {
    if (closed || polling || !library.enabled()) return false;
    polling = true;
    const revision = generation;
    try {
      const song = currentSong(await readPlayback(retry), now());
      if (closed || revision !== generation || !library.enabled()) return false;
      const settings = library.snapshot();
      if (
        retry &&
        (!song || !sameSong(song, observed) || isReplay(previous, song) || disposition !== "failed")
      )
        return false;
      if (song) state.song = song;
      if (automatic && !settings.songs.some((rule) => rule.id === activeRule && rule.enabled)) {
        await stop();
        if (closed || revision !== generation) return false;
        automatic = false;
        report("song_disabled", activeRule);
        return false;
      }
      if (!song) {
        previous = null;
        if (disposition !== "suppressed") report("waiting_metadata");
        return false;
      }
      if (!sameSong(observed, song) || isReplay(previous, song)) {
        const suppressUnidentified = !observed && disposition === "suppressed";
        observed = song;
        disposition = suppressUnidentified ? "suppressed" : null;
        failedRule = null;
        emittedMatch = false;
        if (automatic) {
          await stop();
          if (closed || revision !== generation) return false;
          automatic = false;
        }
      } else if (song.trackId || (!observed.trackId && song.artist)) observed = song;
      previous = song;
      const decision = evaluate(song, settings, retry, true);
      const rule = decision.matches[0]?.rule;
      if (decision.reason !== "eligible") {
        if (decision.reason === "manual_priority" && !disposition) disposition = "manual";
        report(
          decision.reason,
          rule?.id,
          decision.reason === "start_failed" ? failedRule?.error : null,
        );
        return false;
      }
      if (retry && failedRule?.id !== rule.id) return false;
      report(retry ? "retrying_song" : "starting_song", rule.id);
      try {
        await start(rule, song);
      } catch (error) {
        if (closed || revision !== generation) return false;
        const code = /^[a-z_]{1,80}$/.test(error?.code || "") ? error.code : "music_auto_failed";
        disposition = "failed";
        failedRule = { id: rule.id, error: code };
        report("start_failed", rule.id, code);
        return false;
      }
      if (closed || revision !== generation) {
        await stop();
        return false;
      }
      disposition = "started";
      failedRule = null;
      automatic = true;
      activeRule = rule.id;
      report("playing_saved_song", rule.id);
      if (!emittedMatch) {
        emittedMatch = true;
        try {
          Promise.resolve(onMatch?.(rule, song, decision.matches[0].method)).catch(() => {});
        } catch {}
      }
      return true;
    } catch (error) {
      if (!closed && revision === generation)
        report(/^[a-z_]{1,80}$/.test(error?.code || "") ? error.code : "music_auto_failed");
      return false;
    } finally {
      polling = false;
      schedule();
    }
  }

  return {
    tick: () => tick(),
    retry: () => tick(true),
    test: (song, { example = false } = {}) =>
      evaluate(
        song,
        library.snapshot(),
        false,
        !example && sameSong(song, observed) && !isReplay(previous, song),
      ),
    snapshot: () => ({
      ...structuredClone(state),
      automatic: automatic && active(),
      canRetry:
        library.enabled() &&
        disposition === "failed" &&
        state.reason === "start_failed" &&
        state.ruleId === failedRule?.id,
      history: structuredClone(history),
    }),
    suppress(song) {
      if (song) {
        observed = song;
        previous = song;
        state.song = song;
      }
      disposition = "suppressed";
      failedRule = null;
      automatic = false;
      report("stopped_for_this_playback");
      generation++;
    },
    async changed() {
      generation++;
      clearTimer(timer);
      if (!library.enabled()) {
        report("off");
        if (automatic) await stop();
        automatic = false;
      } else {
        if (disposition !== "suppressed") disposition = null;
        report(disposition === "suppressed" ? "stopped_for_this_playback" : "armed");
        schedule();
      }
    },
    async shutdown() {
      closed = true;
      generation++;
      clearTimer(timer);
      if (automatic) await stop();
    },
  };
};
