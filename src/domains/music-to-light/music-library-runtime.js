/** Operator libraries, paid viewer submissions and automatic song admission.
 * This owner never grants capture/output or chooses an unconfigured source. */
const createLibrary = require("../../../integrations/music-to-light/song-library.cjs");
const createAuto = require("../../../integrations/music-to-light/auto-rave.cjs");
const { song: timedSong } = require("../../../integrations/music-to-light/song-duration.cjs");
const fault = (code) => Object.assign(Error(code), { code });
module.exports = function createMusicLibraryRuntime({
  instance,
  installed = true,
  savedEffects,
  readPlayback,
  storePath,
  captureProfile,
  brightnessLimit = () => 100,
  now = Date.now,
  setTimer,
  clearTimer,
  observeMusicAutomation,
}) {
  const library = createLibrary({ storePath });
  let lastPlayback = null,
    readTask = null,
    readAt = -Infinity;
  async function playback(force = false) {
    if (!force && now() - readAt < 1000) return lastPlayback;
    if (!readTask)
      readTask = Promise.resolve()
        .then(readPlayback)
        .then((value) => {
          lastPlayback = value;
          readAt = now();
          return value;
        })
        .catch(() => null)
        .finally(() => {
          readTask = null;
        });
    return readTask;
  }
  const automation = createAuto({
    library,
    now,
    setTimer,
    clearTimer,
    readPlayback: playback,
    onMatch: (rule, song, method) =>
      observeMusicAutomation?.("local.music.song-rule-matched", {
        origin_id: require("node:crypto").randomUUID(),
        rule_id: rule.id,
        title: song.title,
        match_method: method,
      }),
    active: () => !!instance.operator.raveInfo(),
    owner: () => {
      const rave = instance.operator.raveInfo();
      if (rave) return rave.origin;
      const status = instance.client.status();
      return status.session?.output === "broker" &&
        !["idle", "inactive", "stopped", "failed", "closed"].includes(status.state)
        ? "manual"
        : null;
    },
    ready: (song, rule) => {
      const status = instance.client.status(),
        bindings = instance.operator.bindings();
      if (!status.permissions.capture || !status.permissions.output) return "permissions_required";
      if (!instance.client.exportDesign().raveEnabled) return "rave_disabled";
      if (!bindings.fixtures.length) return "lights_required";
      if (rule?.effectId && !savedEffects.snapshot().profiles.some((p) => p.id === rule.effectId))
        return "music_effect_not_found";
      const at = now();
      const clock = {
        primary: { ...song, artists: song.artist ? [song.artist] : [], observedAt: at },
      };
      const sources = bindings.source ? [bindings.source] : bindings.sources;
      if (!sources.some((source) => timedSong(clock, source, at))) return "music_source_required";
      return null;
    },
    start: async (rule, { provider, trackId, artist, title }) => {
      return instance.operator.rave({
        fixtureIds: instance.operator.bindings().fixtures.map((f) => f.id),
        origin: "auto",
        brightnessLimit: brightnessLimit(),
        songOnly: true,
        songIdentity: { provider, trackId, artist, title },
        ...(rule.cues?.length ? { songCues: rule.cues } : {}),
        ...(rule.intensity === null ? {} : { intensity: rule.intensity }),
        ...(rule.effectId ? { effectPolicy: { mode: "single", ids: [rule.effectId] } } : {}),
      });
    },
    stop: () =>
      instance.operator.raveInfo()?.origin === "auto"
        ? instance.operator.stopRave()
        : Promise.resolve(),
  });
  if (installed && library.snapshot().enabled) void automation.changed();
  async function snapshot() {
    const value = library.snapshot();
    return {
      ...value,
      providers: createLibrary.providers,
      current: createLibrary.currentSong(await playback(), now()),
      automation: automation.snapshot(),
      rave: instance.operator.raveInfo(),
    };
  }
  function apply(kind, value) {
    return kind === "song" ? library.upsert(value) : savedEffects.add(value);
  }
  return {
    effectUsers: (id) =>
      library
        .snapshot()
        .songs.filter((song) => song.effectId === id || song.cues?.some((c) => c.effectId === id))
        .map((song) => song.title),
    enabled: library.enabled,
    snapshot,
    async testRule(input = {}) {
      let song;
      if (input.example) {
        const value = createLibrary.songInput(input.example);
        if (value.provider === "any") throw fault("music_song_provider_required");
        song = {
          ...value,
          status: "playing",
          positionMs: 0,
          durationMs: 180000,
        };
      } else {
        song = createLibrary.currentSong(await playback(), now());
      }
      const { matches, ...decision } = automation.test(song, { example: !!input.example });
      const profiles = savedEffects.snapshot().profiles;
      return {
        ...decision,
        example: !!input.example,
        song,
        matches: matches.map(({ rule, method }) => ({
          id: rule.id,
          title: rule.title,
          artist: rule.artist,
          provider: rule.provider,
          method,
          effectId: rule.effectId,
          effectName: profiles.find((profile) => profile.id === rule.effectId)?.name || null,
          cues: rule.cues || [],
        })),
      };
    },
    async retry() {
      return { started: await automation.retry(), ...(await snapshot()) };
    },
    async configure(value) {
      const enabled = library.enabled();
      library.configure(value);
      if (enabled !== library.enabled()) await automation.changed();
      return snapshot();
    },
    async save(value) {
      const rule = createLibrary.songInput(value);
      const effectIds = new Set(savedEffects.snapshot().profiles.map((profile) => profile.id));
      const prior = value.id ? library.snapshot().songs.find((song) => song.id === value.id) : null;
      if (
        (rule.effectId && rule.effectId !== prior?.effectId && !effectIds.has(rule.effectId)) ||
        rule.cues?.some(
          (cue) =>
            !effectIds.has(cue.effectId) &&
            !prior?.cues?.some((old) => old.effectId === cue.effectId),
        )
      )
        throw fault("music_effect_not_found");
      const { songs } = library.upsert(value);
      const saved = value.id ? songs.find((rule) => rule.id === value.id) : songs.at(-1);
      const matches = saved.enabled
        ? songs.filter(
            (other) =>
              other.enabled &&
              (saved.provider === "any" ||
                other.provider === "any" ||
                saved.provider === other.provider) &&
              (createLibrary.matches(other, { ...saved, provider: other.provider }) ||
                createLibrary.matches(saved, { ...other, provider: saved.provider })),
          )
        : [];
      return {
        ...(await snapshot()),
        overlap:
          matches.length > 1 ? matches.map(({ title, provider }) => ({ title, provider })) : [],
      };
    },
    remove(id) {
      library.remove(id);
      return snapshot();
    },
    review(value) {
      library.review(value, apply);
      return snapshot();
    },
    suppress: () => automation.suppress(createLibrary.currentSong(lastPlayback, now())),
    async viewer(command) {
      try {
        let value, kind;
        if (command.type === "rave-save") {
          kind = "effect";
          value = captureProfile({ name: command.value || "Viewer favourite" });
        } else {
          kind = "song";
          if (!command.value) {
            const song = createLibrary.currentSong(await playback(), now());
            if (!song) throw fault("music_song_metadata_unavailable");
            value = {
              title: song.title,
              artist: song.artist,
              provider: song.provider,
              trackId: song.trackId,
            };
          } else if (/^https:\/\//i.test(command.value)) value = { url: command.value };
          else {
            const separator = command.value.indexOf(" - ");
            if (separator < 1) throw fault("music_song_use_artist_title_or_link");
            value = {
              artist: command.value.slice(0, separator),
              title: command.value.slice(separator + 3),
            };
          }
          value = createLibrary.songInput(value);
        }
        const result = library.submit(kind, value, (v) => apply(kind, v));
        return {
          matched: true,
          ok: true,
          effect: command.type,
          pending: result.pending,
          message: result.pending
            ? "Saved for streamer approval."
            : kind === "song"
              ? `Saved ${value.title} to the Rave song library.`
              : `Saved effect: ${value.name}.`,
          targets: [],
          sent: 0,
          failed: 0,
        };
      } catch (error) {
        return {
          matched: true,
          ok: false,
          effect: command.type,
          refundRecommended: true,
          error: /^[a-z_]{1,80}$/.test(error.code || "") ? error.code : "music_library_save_failed",
          targets: [],
          sent: 0,
          failed: 0,
        };
      }
    },
    shutdown: () => automation.shutdown(),
  };
};
