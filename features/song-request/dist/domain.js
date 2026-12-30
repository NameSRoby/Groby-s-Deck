const { text, integer } = require("./normalized-values");
/**
 * Song request domain and snapshot migration.
 * This module owns queue admission, replay/moderation policy, driver leases, and
 * normalized playback state. Catalog lookups and remote player actions stay behind
 * capabilities. Preserve occurrence IDs and snapshot migrations: two identical song
 * IDs can be distinct intentional requests, and provider delivery is not playback.
 */
const crypto = require("node:crypto");
const { DEFAULT_OVERLAY, OVERLAY_BLOCK_KINDS } = require("./overlay-config");
const { createOverlayProfiles } = require("./overlay-profiles");
const { RESPONSE_KINDS, responseDefaults } = require("./chat-responses");
const { DEFAULT_CATALOG_POLICY, catalogPolicyFrom } = require("./catalog-policy");
const requesterRestrictions = require("./requester-restrictions");
const { requesterKey, requesterRole } = require("./requester-identity");
const SNAPSHOT_VERSION = 12;
const PLAYBACK_SOURCES = Object.freeze([
  "auto",
  "youtube",
  "soundcloud",
  "tidal",
  "spotify",
  "apple-music",
]);
const DEFAULTS = Object.freeze({
  maxQueue: 200,
  maxRecent: 250,
  maxPerRequester: 5,
  maxPerVip: 10,
  maxDurationMs: 600000,
});
const RECENT_REQUESTER_LIMIT = 10;
const MAX_MODERATION_ENTRIES = 250;
const DRIVER_LEASE_MS = 15000;
const {
  normalizePlaylist,
  stableId,
  candidateFrom,
  PROVIDER_RE,
  MAX_YOUTUBE_REPLACEMENTS,
  YOUTUBE_ID,
  restoreEntries,
  legacyPlaylist,
} = require("./queue-snapshot");

function createSongQueue(options = {}) {
  const now = typeof options.now === "function" ? options.now : Date.now;
  const random = typeof options.random === "function" ? options.random : Math.random;
  const requestProviders = Array.isArray(options.requestProviders)
    ? new Set(options.requestProviders.filter((value) => PROVIDER_RE.test(value)))
    : null;
  const playlistProviders = Array.isArray(options.playlistProviders)
    ? new Set(options.playlistProviders)
    : null;
  let sequence = 0;
  let paused = false;
  let playbackControl = { revision: 0, paused: false };
  let queue = [];
  let recent = [];
  let seenRequests = [];
  let blockedRequesterKeys = [];
  let timedRequesterKeys = {};
  const replay = require("./replay-policy")(),
    songRestrictions = require("./song-restrictions")({ now });
  let recentRequesters = [];
  let restrictedRequesterLabels = {};
  let limits = { ...DEFAULTS };
  let gainRev = 0,
    autoLevelTidal = false;
  let volume = 100,
    baseVolume = null;
  let volumeFloorPercent = 0;
  let volumeCeilingPercent = 40;
  const responses = responseDefaults();
  let catalogPolicy = catalogPolicyFrom();
  let playbackRevision = 0;
  const overlayProfiles = createOverlayProfiles({ now, text });
  const overlayStatus = overlayProfiles.status,
    configureOverlay = overlayProfiles.configure,
    overlayProfile = overlayProfiles.profile;
  let managedPlayback = null;
  let playbackEnabled = false;
  let playbackSource = "auto";
  let playlist = [];
  let playlistMode = "off";
  let playlistCursor = 0;
  let lastPlaylistIndex = -1;
  const observations = new Map();

  function clonePlayback(value) {
    if (!value) return null;
    const out = { ...value };
    out.candidate &&= { ...out.candidate, artists: [...out.candidate.artists] };
    delete out.leaseId;
    return out;
  }

  function playbackStatus() {
    const observed = [...observations.values()]
      .sort((a, b) => b.observedAt - a.observedAt)
      .slice(0, 4)
      .map(clonePlayback);
    const managed = clonePlayback(managedPlayback);
    const selected = observed.filter(
      (row) =>
        (playbackSource === "auto" || row.provider === playbackSource) &&
        row.available &&
        Number(now()) - row.observedAt < 15000,
    );
    const playingObserved = selected.find((row) => row.status === "playing");
    const primary =
      playbackSource === "auto"
        ? (managed?.status === "playing" ? managed : null) ||
          playingObserved ||
          managed ||
          selected[0] ||
          null
        : ["youtube", "soundcloud"].includes(playbackSource)
          ? (managed?.candidate?.provider === playbackSource ? managed : null) ||
            playingObserved ||
            selected[0] ||
            null
          : playingObserved || selected[0] || null;
    return {
      ok: true,
      revision: playbackRevision,
      playbackSource,
      playbackEnabled,
      primary,
      control: { ...playbackControl },
      managed,
      observed: observed.map((row) => ({ ...row, artworkUrl: undefined })),
    };
  }

  function configurePlaybackSource(payload = {}) {
    const source = text(payload.source, 40).toLowerCase();
    if (!PLAYBACK_SOURCES.includes(source))
      return {
        ...playbackStatus(),
        ok: false,
        code: "playback_source_invalid",
      };
    if (source !== playbackSource || payload.suspend) {
      playbackSource = source;
      managedPlayback = payload.suspend ? null : managedPlayback;
      observations.clear();
      playbackRevision += 1;
    }
    return { ...playbackStatus(), code: "playback_source_selected" };
  }

  function expireLease() {
    if (managedPlayback && managedPlayback.leaseExpiresAt <= Number(now())) {
      managedPlayback = null;
      playbackRevision += 1;
    }
  }

  function pull(payload = {}, combined = null) {
    expireLease();
    const driverId = text(payload.driverId, 80);
    const providers = Array.isArray(payload.providers)
      ? payload.providers
          .slice(0, 8)
          .map((value) => text(value, 40).toLowerCase())
          .filter((value) => PROVIDER_RE.test(value))
      : [];
    if (!driverId || !providers.length) return { ok: false, code: "driver_invalid" };
    if (!playbackEnabled || playbackControl.paused)
      return {
        ok: true,
        code: "idle",
        action: null,
        revision: playbackRevision,
      };
    if (managedPlayback) {
      if (
        !providers.includes(managedPlayback.candidate.provider) ||
        managedPlayback.driverId !== driverId ||
        managedPlayback.status !== "loading"
      )
        return {
          ok: true,
          code: "idle",
          action: null,
          revision: playbackRevision,
        };
      return {
        ok: true,
        code: "load",
        action: {
          leaseId: managedPlayback.leaseId,
          entryId: managedPlayback.entryId,
          origin: managedPlayback.origin || "queue",
          candidate: clonePlayback(managedPlayback).candidate,
        },
        revision: playbackRevision,
      };
    }
    const queuedEntry = combined
      ? queue[0]
      : queue.find((row) => !row.combined && providers.includes(row.candidate.provider));
    let entry = queuedEntry || combined?.nextBackground();
    let origin = queuedEntry ? "queue" : "playlist";
    if (
      !combined &&
      !entry &&
      playlistMode !== "off" &&
      playlist.length &&
      providers.includes(playlist[playlistCursor % playlist.length].candidate.provider)
    ) {
      let index = playlistCursor % playlist.length;
      if (playlistMode === "shuffle") {
        index = Math.min(playlist.length - 1, Math.floor(random() * playlist.length));
        if (playlist.length > 1 && index === lastPlaylistIndex)
          index = (index + 1) % playlist.length;
      }
      lastPlaylistIndex = index;
      playlistCursor = (index + 1) % playlist.length;
      entry = playlist[index];
      origin = "playlist";
    }
    if (!entry || !providers.includes(entry.candidate.provider))
      return {
        ok: true,
        code: "idle",
        action: null,
        revision: playbackRevision,
      };
    const leaseId = crypto.randomBytes(18).toString("base64url");
    managedPlayback = {
      source: "managed",
      ...(combined ? { combined: true } : {}),
      driverId,
      leaseId,
      leaseExpiresAt: Number(now()) + DRIVER_LEASE_MS,
      origin,
      entryId: entry.id,
      requestId: entry.requestId || "",
      requesterKey: entry.requesterKey || "",
      requesterLabel: entry.requesterLabel || "",
      candidate: entry.candidate,
      status: "loading",
      positionMs: 0,
      durationMs: entry.candidate.durationMs,
      observedAt: Number(now()),
    };
    playbackRevision += 1;
    return {
      ok: true,
      code: "load",
      action: {
        leaseId,
        entryId: entry.id,
        origin,
        candidate: clonePlayback(managedPlayback).candidate,
      },
      revision: playbackRevision,
    };
  }

  function youtubeReplacementEntry(payload) {
    expireLease();
    if (
      payload.state !== "failed" ||
      ![101, 150].includes(payload.embedError) ||
      managedPlayback?.origin !== "queue" ||
      managedPlayback.driverId !== payload.driverId ||
      managedPlayback.leaseId !== payload.leaseId ||
      managedPlayback.started ||
      managedPlayback.candidate.provider !== "youtube"
    )
      return null;
    return (
      queue.find(
        (row) =>
          row.id === managedPlayback.entryId &&
          YOUTUBE_ID.test(row.candidate.providerItemId) &&
          (row.youtubeFallbackIds?.length || 0) < MAX_YOUTUBE_REPLACEMENTS,
      ) || null
    );
  }

  function youtubeReplacementSource(payload) {
    const entry = youtubeReplacementEntry(payload);
    if (!entry) return null;
    managedPlayback.leaseExpiresAt = Number(now()) + DRIVER_LEASE_MS;
    return {
      title: entry.candidate.title,
      videoId: entry.youtubeFallbackIds?.[0] || entry.candidate.providerItemId,
      excludeVideoIds: [...(entry.youtubeFallbackIds || []), entry.candidate.providerItemId],
    };
  }

  function acknowledge(payload = {}, replacement) {
    expireLease();
    const driverId = text(payload.driverId, 80);
    const leaseId = text(payload.leaseId, 80);
    const state = text(payload.state, 20).toLowerCase();
    if (
      !managedPlayback ||
      managedPlayback.driverId !== driverId ||
      managedPlayback.leaseId !== leaseId
    )
      return { ok: false, code: "lease_stale" };
    if (!["started", "progress", "paused", "ended", "failed", "skipped"].includes(state))
      return { ok: false, code: "state_invalid" };
    if (replacement) {
      const entry = youtubeReplacementEntry(payload);
      const candidate = candidateFrom(replacement, "");
      if (
        entry &&
        candidate?.provider === "youtube" &&
        YOUTUBE_ID.test(candidate.providerItemId) &&
        !entry.youtubeFallbackIds?.includes(candidate.providerItemId) &&
        candidate.durationMs > 0 &&
        candidate.durationMs <= limits.maxDurationMs
      ) {
        const identity = `youtube:${candidate.providerItemId}`;
        if (
          !songRestrictions.reason(identity) &&
          !replay.duplicate(identity, queue, managedPlayback)
        ) {
          entry.youtubeFallbackIds = [
            ...(entry.youtubeFallbackIds || []),
            entry.candidate.providerItemId,
          ];
          entry.candidate = candidate;
          entry.identity = identity;
          managedPlayback = null;
          playbackRevision += 1;
          return {
            ok: true,
            code: "replacement_queued",
            entryId: entry.id,
            revision: playbackRevision,
          };
        }
      }
    }
    const activeEntry =
      managedPlayback.origin === "playlist"
        ? playlist.find((row) => row.id === managedPlayback.entryId)
        : queue.find((row) => row.id === managedPlayback.entryId);
    const positionMs = integer(payload.positionMs, 0, 86400000, managedPlayback.positionMs);
    const durationMs = integer(payload.durationMs, 0, 86400000, managedPlayback.durationMs);
    const announce = state !== "started" || managedPlayback.status === "loading";
    replay.acknowledge(state, managedPlayback.candidate);
    managedPlayback = {
      ...managedPlayback,
      leaseExpiresAt: Number(now()) + 60000,
      status: state === "started" || state === "progress" ? "playing" : state,
      started: managedPlayback.started === true || ["started", "progress"].includes(state),
      positionMs,
      durationMs,
      observedAt: Number(now()),
    };
    playbackRevision += 1;
    if (state === "ended" || state === "failed" || state === "skipped") {
      const entryId = managedPlayback.entryId;
      const origin = managedPlayback.origin;
      const outcome =
        state === "ended" ? "played" : state === "skipped" ? "skipped" : "playback_failed";
      const index =
        managedPlayback.origin === "playlist" ? -1 : queue.findIndex((row) => row.id === entryId);
      if (index >= 0) {
        const [entry] = queue.splice(index, 1);
        recent.push({ identity: entry.identity, outcome, at: Number(now()) });
        trimState();
      }
      managedPlayback = null;
      return {
        ok: true,
        code: state,
        entryId,
        origin,
        outcome,
        revision: playbackRevision,
        notifyChat: activeEntry?.chatNotify === true,
        entry: activeEntry || undefined,
      };
    }
    return {
      ok: true,
      code: state,
      entryId: managedPlayback.entryId,
      revision: playbackRevision,
      notifyChat: announce && activeEntry?.chatNotify === true,
    };
  }

  function observe(payload = {}) {
    const provider = text(payload.provider, 40).toLowerCase();
    const sourceId = text(payload.sourceId, 120);
    if (!PROVIDER_RE.test(provider) || !sourceId) return { ok: false, code: "observation_invalid" };
    const key = `${provider}:${sourceId}`;
    if (payload.available === false) observations.delete(key);
    else {
      const title = text(payload.title, 200);
      if (!title) return { ok: false, code: "observation_invalid" };
      observations.set(key, {
        source: "observed",
        provider,
        sourceId,
        available: true,
        title,
        artists: Array.isArray(payload.artists)
          ? payload.artists
              .slice(0, 8)
              .map((value) => text(value, 100))
              .filter(Boolean)
          : [],
        artworkUrl:
          require("./player-artwork").observed(payload.artworkUrl) ||
          (provider === "spotify" ? require("./player-artwork").spotify(payload.artworkUrl) : ""),
        album: text(payload.album, 200),
        status: ["playing", "paused", "stopped"].includes(payload.status)
          ? payload.status
          : "stopped",
        positionMs: integer(payload.positionMs, 0, 86400000, 0),
        durationMs: integer(payload.durationMs, 0, 86400000, 0),
        observedAt: integer(payload.observedAt, 0, Number.MAX_SAFE_INTEGER, Number(now())),
      });
      while (observations.size > 4) observations.delete(observations.keys().next().value);
    }
    playbackRevision += 1;
    return { ok: true, code: "observed", revision: playbackRevision };
  }

  function trimState() {
    recent = recent.slice(-limits.maxRecent);
    seenRequests = seenRequests.slice(-limits.maxRecent);
  }

  function combinedCurrent() {
    return managedPlayback?.combined &&
      (managedPlayback.status !== "loading" || playbackStatus().primary?.status !== "playing")
      ? managedPlayback
      : null;
  }
  function publicState(page = {}) {
    cleanExpiredTimeouts();
    const current = page.upcomingOnly && combinedCurrent();
    const visibleQueue =
      current || page.provider
        ? queue.filter(
            (row) =>
              row.id !== current?.entryId &&
              (!page.provider || row.candidate.provider === page.provider),
          )
        : queue;
    const limit = integer(page.limit, 1, 25, 25);
    const last = Math.floor(Math.max(0, visibleQueue.length - 1) / limit) * limit;
    const offset = page.upcomingOnly
      ? Math.min(last, integer(page.offset, 0, Number.MAX_SAFE_INTEGER, 0))
      : integer(page.offset, 0, visibleQueue.length, 0);
    const playlistOffset = integer(page.playlistOffset, 0, Math.max(0, playlist.length), 0);
    const playlistLimit = integer(page.playlistLimit, 1, 25, 10);
    return {
      ok: true,
      version: SNAPSHOT_VERSION,
      paused,
      limits: { ...limits },
      catalogPolicy: {
        ...catalogPolicy,
        derivatives: { ...catalogPolicy.derivatives },
      },
      responses: { ...responses },
      queue: (page.moderationOnly === true ? [] : visibleQueue.slice(offset, offset + limit)).map(
        (row) => ({
          ...row,
          candidate: { ...row.candidate, artists: [...row.candidate.artists] },
        }),
      ),
      playlist: (page.moderationOnly === true
        ? []
        : playlist.slice(playlistOffset, playlistOffset + playlistLimit)
      ).map((row) => ({
        ...row,
        candidate: { ...row.candidate, artists: [...row.candidate.artists] },
      })),
      playlistState: {
        mode: playlistMode,
        cursor: playlistCursor,
        total: playlist.length,
      },
      playlistPage: {
        offset: playlistOffset,
        limit: playlistLimit,
        hasMore: playlistOffset + playlistLimit < playlist.length,
      },
      recent: (page.moderationOnly === true ? [] : recent.slice(-limit)).map((row) => ({ ...row })),
      page: { offset, limit, hasMore: offset + limit < visibleQueue.length },
      moderation: {
        ...requesterRestrictions.page({
          blocked: blockedRequesterKeys,
          timed: timedRequesterKeys,
          labels: restrictedRequesterLabels,
          recent: recentRequesters,
          page,
          integer,
          maximum: MAX_MODERATION_ENTRIES,
        }),
        recentRequesters: recentRequesters
          .slice(-RECENT_REQUESTER_LIMIT)
          .reverse()
          .map((row) => ({
            ...row,
            pending: queue.filter((entry) => entry.requesterKey === row.requesterKey).length,
            blocked: blockedRequesterKeys.includes(row.requesterKey),
            timedOutUntil: Math.max(0, Number(timedRequesterKeys[row.requesterKey] || 0)),
          })),
        blockedSongs: songRestrictions.count(),
      },
      autoLevelTidal,
      volume: volumeState(),
      counts: {
        queued: visibleQueue.length,
        playlist: playlist.length,
        recent: recent.length,
        blocked: blockedRequesterKeys.length,
        timedOut: Object.keys(timedRequesterKeys).length,
        blockedSongs: songRestrictions.count(),
      },
    };
  }

  function rememberRestriction(key, payload) {
    restrictedRequesterLabels = requesterRestrictions.remember({
      labels: restrictedRequesterLabels,
      blocked: blockedRequesterKeys,
      timed: timedRequesterKeys,
      key,
      payload,
      recent: recentRequesters,
      text,
    });
  }

  function rememberRequester(key, label, role) {
    if (restrictedRequesterLabels[key])
      restrictedRequesterLabels[key] = {
        displayName: text(label, 80) || "Twitch user",
      };
    recentRequesters = recentRequesters.filter((row) => row.requesterKey !== key);
    recentRequesters.push({
      requesterKey: key,
      displayName: text(label, 80) || "Twitch user",
      role,
      lastRequestedAt: Number(now()),
    });
    recentRequesters = recentRequesters.slice(-RECENT_REQUESTER_LIMIT);
  }

  function cleanExpiredTimeouts() {
    const timestamp = Number(now());
    timedRequesterKeys = Object.fromEntries(
      Object.entries(timedRequesterKeys).filter(([, expiresAt]) => Number(expiresAt) > timestamp),
    );
  }

  function response(ok, code, details = {}) {
    return { ok, code, ...details };
  }

  function volumeState() {
    return {
      control: volume,
      outputPercent: Math.round(
        volumeFloorPercent + (volume * (volumeCeilingPercent - volumeFloorPercent)) / 100,
      ),
      floorPercent: volumeFloorPercent,
      ceilingPercent: volumeCeilingPercent,
    };
  }

  function submit(payload = {}, { pending = [], combined = false } = {}) {
    const requestId = text(payload.requestId, 160);
    const requesterId = text(payload.requesterId, 160);
    const query = text(payload.query, 500);
    if (!requestId || !requesterId || !query)
      return response(false, "rejected", { reason: "invalid_request" });
    if (seenRequests.includes(requestId))
      return response(false, "duplicate", { reason: "request_replay" });
    seenRequests.push(requestId);
    trimState();
    if (paused) return response(false, "rejected", { reason: "intake_paused" });
    const pendingEntries = require("./pending-requests")(queue, pending, managedPlayback);
    if (pendingEntries.total >= limits.maxQueue)
      return response(false, "rejected", { reason: "queue_full" });
    const requester = requesterKey(requesterId);
    const role = requesterRole(payload.requesterRole);
    cleanExpiredTimeouts();
    if (blockedRequesterKeys.includes(requester))
      return response(false, "rejected", { reason: "requester_blocked" });
    if (Number(timedRequesterKeys[requester] || 0) > Number(now()))
      return response(false, "rejected", { reason: "requester_timed_out" });
    const requestLimit =
      role === "moderator"
        ? Number.POSITIVE_INFINITY
        : role === "vip"
          ? limits.maxPerVip
          : limits.maxPerRequester;
    if (pendingEntries.forRequester(requester) >= requestLimit) {
      return response(false, "rejected", { reason: "requester_limit" });
    }
    const catalogFailure = text(payload.catalogFailure, 80);
    if (catalogFailure) return response(false, "rejected", { reason: catalogFailure });
    const candidate = candidateFrom(payload.candidate, query);
    if (!candidate) return response(false, "rejected", { reason: "candidate_invalid" });
    if (
      requestProviders &&
      (!requestProviders.has(candidate.provider) ||
        (candidate.provider === "youtube" && !/^[A-Za-z0-9_-]{11}$/.test(candidate.providerItemId)))
    ) {
      return response(false, "rejected", {
        reason: "youtube_reference_required",
      });
    }
    if (candidate.durationMs > limits.maxDurationMs)
      return response(false, "rejected", { reason: "duration_limit" });
    const identity = `${candidate.provider}:${candidate.providerItemId}`;
    const originalVideoId = text(payload.replacedYoutubeId, 20);
    const replacedYoutube =
      candidate.provider === "youtube" &&
      YOUTUBE_ID.test(originalVideoId) &&
      originalVideoId !== candidate.providerItemId;
    if (replacedYoutube) {
      const reason = songRestrictions.reason(`youtube:${originalVideoId}`);
      if (reason) return response(false, "rejected", { reason });
    }
    if (songRestrictions.reason(identity))
      return response(false, "rejected", {
        reason: songRestrictions.reason(identity),
      });
    if (
      replay.duplicate(identity, queue, managedPlayback) ||
      (replacedYoutube && replay.duplicate(`youtube:${originalVideoId}`, queue, managedPlayback))
    ) {
      return response(false, "duplicate", { reason: "item_duplicate" });
    }
    sequence += 1;
    const entry = {
      id: `sr_${Number(now()).toString(36)}_${sequence.toString(36)}`,
      ...(combined ? { combined: true } : {}),
      requestId,
      requesterKey: requester,
      requesterLabel: text(payload.requesterName, 80) || "Twitch user",
      requesterRole: role,
      chatNotify: payload.notifyChat === true,
      query,
      identity,
      candidate,
      ...(replacedYoutube ? { youtubeFallbackIds: [originalVideoId] } : {}),
      requestedAt: Number(now()),
    };
    queue.push(entry);
    if (
      !combined &&
      (!playlistProviders || playlistProviders.has(candidate.provider)) &&
      !playlist.some((row) => row.identity === identity)
    ) {
      playlist.push({
        id: `pl_${stableId(identity)}`,
        identity,
        candidate,
        addedAt: Number(now()),
      });
      trimState();
    }
    const preemptedPlaylist =
      managedPlayback?.origin === "playlist" &&
      !managedPlayback.combined &&
      managedPlayback.candidate.provider !== "soundcloud";
    if (preemptedPlaylist) {
      managedPlayback = null;
      playbackRevision += 1;
    }
    rememberRequester(requester, entry.requesterLabel, role);
    return response(true, "accepted", {
      entry: publicState({ offset: queue.length - 1 }).queue.at(-1),
      position: require("./chat-queue-view").managedPosition(queue, entry, managedPlayback),
      preemptedPlaylist,
    });
  }

  function undo(payload = {}) {
    const requesterId = text(payload.requesterId, 160);
    const requestId = text(payload.requestId, 160);
    const requester = requesterKey(requesterId);
    const index = queue.findLastIndex(
      (row) => row.requesterKey === requester && (!requestId || row.requestId === requestId),
    );
    if (index < 0) return response(false, "rejected", { reason: "entry_not_found" });
    const [entry] = queue.splice(index, 1);
    if (managedPlayback?.entryId === entry.id) {
      managedPlayback = null;
      playbackRevision += 1;
    }
    return response(true, "removed", { entryId: entry.id });
  }

  function selfManage(payload = {}) {
    const action = text(payload.action, 20);
    const requesterId = text(payload.requesterId, 160);
    if (!requesterId || !["skip", "remove"].includes(action))
      return response(false, "rejected", { reason: "invalid_request" });
    const requester = requesterKey(requesterId);
    const activeId =
      action === "remove" && !managedPlayback?.started && managedPlayback?.status !== "playing"
        ? ""
        : managedPlayback?.entryId || "";
    const index =
      action === "skip"
        ? queue.findIndex((row) => row.id === activeId && row.requesterKey === requester)
        : queue.findLastIndex((row) => row.requesterKey === requester && row.id !== activeId);
    if (index < 0)
      return response(false, "rejected", {
        reason: action === "skip" ? "not_current_requester" : "entry_not_found",
      });
    const [entry] = queue.splice(index, 1);
    const removedActive = entry.id === activeId;
    managedPlayback = removedActive ? null : managedPlayback;
    playbackRevision += Number(removedActive);
    recent.push({
      identity: entry.identity,
      outcome: action === "skip" ? "skipped" : "removed",
      at: Number(now()),
    });
    trimState();
    return response(true, action === "skip" ? "skipped" : "removed", {
      entryId: entry.id,
      entry,
    });
  }

  function resolveRequesterModerationKey(payload) {
    const direct = text(payload.requesterKey, 80);
    if (/^req_[a-f0-9]{64}$/.test(direct)) return direct;
    const requesterId = text(payload.requesterId, 160);
    const name = text(payload.requesterName, 80).replace(/^@/, "").toLowerCase();
    return requesterId
      ? requesterKey(requesterId)
      : recentRequesters.findLast((row) => row.displayName.toLowerCase() === name)?.requesterKey ||
          Object.entries(restrictedRequesterLabels).find(
            ([, row]) => row.displayName.toLowerCase() === name,
          )?.[0] ||
          "";
  }

  function moderate(payload = {}) {
    const action = text(payload.action, 20);
    switch (action) {
      case "pause":
      case "resume":
        paused = action === "pause";
        return { ok: true, code: action, paused };
      case "playback_start":
        playbackEnabled = true;
        playbackRevision += 1;
        return {
          ok: true,
          code: "playback_started",
          playbackEnabled,
          revision: playbackRevision,
        };
      case "clear": {
        const before = queue.length;
        managedPlayback = payload.upcomingOnly ? combinedCurrent() : null;
        queue = queue.filter((row) => row.id === managedPlayback?.entryId);
        const removed = before - queue.length;
        playbackRevision += 1;
        return response(true, "removed", { removed });
      }
      case "volume":
        baseVolume = null;
        gainRev++;
        volume = integer(payload.value, 0, 100, volume);
        return { ok: true, code: "volume", volume: volumeState() };
      case "playlist_play":
      case "playlist_shuffle":
      case "playlist_stop":
        playlistMode =
          action === "playlist_play"
            ? "sequential"
            : action === "playlist_shuffle"
              ? "shuffle"
              : "off";
        if (action !== "playlist_stop" && payload.arm !== false) playbackEnabled = true;
        if (action === "playlist_stop" && managedPlayback?.origin === "playlist") {
          managedPlayback = null;
          playbackRevision += 1;
        }
        return response(true, "playlist_mode", {
          playlistState: {
            mode: playlistMode,
            cursor: playlistCursor,
            total: playlist.length,
          },
        });
      case "playlist_clear": {
        const removed = playlist.length;
        playlist = [];
        playlistCursor = 0;
        lastPlaylistIndex = -1;
        if (managedPlayback?.origin === "playlist") {
          managedPlayback = null;
          playbackRevision += 1;
        }
        return response(true, "playlist_cleared", { removed });
      }
      default:
        break;
    }
    if (action === "playlist_remove") {
      const id = text(payload.playlistId, 160);
      const index = playlist.findIndex((row) => row.id === id);
      if (index < 0)
        return response(false, "rejected", {
          reason: "playlist_entry_not_found",
        });
      const [entry] = playlist.splice(index, 1);
      if (managedPlayback?.origin === "playlist" && managedPlayback.entryId === entry.id) {
        managedPlayback = null;
        playbackRevision += 1;
      }
      playlistCursor = playlist.length ? playlistCursor % playlist.length : 0;
      lastPlaylistIndex = -1;
      return response(true, "playlist_removed", {
        playlistId: entry.id,
        entry,
      });
    }
    if (action === "block" || action === "unblock") {
      const key = resolveRequesterModerationKey(payload);
      if (!key) return response(false, "rejected", { reason: "invalid_requester" });
      if (action === "block") {
        rememberRestriction(key, payload);
        if (!blockedRequesterKeys.includes(key)) blockedRequesterKeys.push(key);
        blockedRequesterKeys = blockedRequesterKeys.slice(-250);
        const before = queue.length;
        if (payload.removePending !== false)
          queue = queue.filter((row) => row.requesterKey !== key);
        if (
          managedPlayback?.origin !== "playlist" &&
          managedPlayback?.entryId &&
          !queue.some((row) => row.id === managedPlayback.entryId)
        ) {
          managedPlayback = null;
          playbackRevision += 1;
        }
        return response(true, "removed", {
          removed: before - queue.length,
          blocked: true,
        });
      }
      blockedRequesterKeys = blockedRequesterKeys.filter((value) => value !== key);
      return { ok: true, code: "unblocked", blocked: false };
    }
    if (action === "timeout" || action === "untimeout") {
      const key = resolveRequesterModerationKey(payload);
      if (!key) return response(false, "rejected", { reason: "invalid_requester" });
      if (action === "untimeout") {
        delete timedRequesterKeys[key];
        return { ok: true, code: "untimeout", timedOutUntil: 0 };
      }
      const minutes = integer(payload.minutes, 1, 1440, 10);
      rememberRestriction(key, payload);
      timedRequesterKeys[key] = Number(now()) + minutes * 60000;
      timedRequesterKeys = Object.fromEntries(
        Object.entries(timedRequesterKeys).slice(-MAX_MODERATION_ENTRIES),
      );
      const before = queue.length;
      queue = queue.filter((row) => row.requesterKey !== key);
      if (
        managedPlayback?.entryId &&
        (managedPlayback.origin === "playlist"
          ? !playlist.some((row) => row.id === managedPlayback.entryId)
          : !queue.some((row) => row.id === managedPlayback.entryId))
      ) {
        managedPlayback = null;
        playbackRevision += 1;
      }
      return response(true, "removed", {
        removed: before - queue.length,
        timedOutUntil: timedRequesterKeys[key],
      });
    }
    if (["block_song", "unblock_song", "timeout_song", "untimeout_song"].includes(action)) {
      const songPosition = integer(payload.position, 1, Math.max(1, queue.length), 0);
      const entry =
        queue.find((row) => row.id === text(payload.entryId, 160)) ||
        (songPosition ? queue[songPosition - 1] : null);
      const providerItemId = text(payload.providerItemId, 160);
      const identity =
        entry?.identity ||
        (providerItemId
          ? `${["tidal", "soundcloud", "spotify"].includes(payload.provider) ? payload.provider : "youtube"}:${providerItemId}`
          : "");
      if (!identity) return response(false, "rejected", { reason: "entry_not_found" });
      const restriction = songRestrictions.apply(
        action,
        identity,
        integer(payload.minutes, 1, 1440, 10),
      );
      if (["unblock_song", "untimeout_song"].includes(action)) return restriction;
      const before = queue.length;
      queue = queue.filter((row) => row.identity !== identity);
      playlist = playlist.filter((row) => row.identity !== identity);
      if (
        managedPlayback?.entryId &&
        (managedPlayback.origin === "playlist"
          ? !playlist.some((row) => row.id === managedPlayback.entryId)
          : !queue.some((row) => row.id === managedPlayback.entryId))
      ) {
        managedPlayback = null;
        playbackRevision += 1;
      }
      return response(true, "removed", {
        removed: before - queue.length,
        songBlocked: action === "block_song",
        timedOutUntil: restriction.timedOutUntil,
        entry: entry || undefined,
      });
    }
    // Skipping background playlist playback advances the lease without deleting
    // the playlist entry. The cursor already advanced when that lease was issued.
    if (
      action === "skip" &&
      managedPlayback?.origin === "playlist" &&
      payload.entryId === managedPlayback.entryId
    ) {
      const entry = playlist.find((row) => row.id === managedPlayback.entryId);
      managedPlayback = null;
      playbackRevision += 1;
      return response(true, "skipped", { entryId: payload.entryId, entry });
    }
    const requestedPosition = integer(payload.position, 1, Math.max(1, queue.length), 0);
    const selectedIndex = requestedPosition > 0 ? requestedPosition - 1 : 0;
    const entryId = text(payload.entryId, 160);
    const index = entryId ? queue.findIndex((row) => row.id === entryId) : selectedIndex;
    if (index < 0 || !queue[index] || !["skip", "remove"].includes(action))
      return response(false, "rejected", { reason: "entry_not_found" });
    const [entry] = queue.splice(index, 1);
    if (managedPlayback?.entryId === entry.id) {
      managedPlayback = null;
      playbackRevision += 1;
    }
    recent.push({
      identity: entry.identity,
      outcome: action === "skip" ? "skipped" : "removed",
      at: Number(now()),
    });
    trimState();
    return response(true, action === "skip" ? "skipped" : "removed", {
      entryId: entry.id,
      entry,
    });
  }

  function settle(payload = {}) {
    const index = queue.findIndex((row) => row.id === text(payload.entryId, 160));
    if (index < 0) return response(false, "rejected", { reason: "entry_not_found" });
    const outcome = text(payload.outcome || "played", 40);
    const [entry] = queue.splice(index, 1);
    if (outcome === "played") replay.finished(entry.identity);
    if (managedPlayback?.entryId === entry.id) {
      managedPlayback = null;
      playbackRevision += 1;
    }
    recent.push({ identity: entry.identity, outcome, at: Number(now()) });
    trimState();
    return response(true, "settled", { entryId: entry.id, outcome });
  }

  function configure(payload = {}) {
    const nextFloor = integer(payload.volumeFloorPercent, 0, 100, volumeFloorPercent);
    const nextCeiling = integer(payload.volumeCeilingPercent, 0, 100, volumeCeilingPercent);
    if (nextFloor > nextCeiling)
      return {
        ...publicState(),
        ok: false,
        code: "volume_range_invalid",
        error: "volume_floor_above_ceiling",
      };
    autoLevelTidal = payload.autoLevelTidal ?? autoLevelTidal;
    volumeFloorPercent = nextFloor;
    volumeCeilingPercent = nextCeiling;
    if (payload.limits && typeof payload.limits === "object") {
      limits = {
        maxQueue: integer(payload.limits.maxQueue, 1, 200, limits.maxQueue),
        maxRecent: integer(payload.limits.maxRecent, 1, 500, limits.maxRecent),
        maxPerRequester: integer(payload.limits.maxPerRequester, 1, 20, limits.maxPerRequester),
        maxPerVip: integer(payload.limits.maxPerVip, 1, 40, limits.maxPerVip),
        maxDurationMs: integer(payload.limits.maxDurationMs, 30000, 3600000, limits.maxDurationMs),
      };
    }
    if (payload.responses && typeof payload.responses === "object") {
      for (const kind of RESPONSE_KINDS)
        if (typeof payload.responses[kind] === "boolean") responses[kind] = payload.responses[kind];
    }
    catalogPolicy = catalogPolicyFrom(payload.catalogPolicy, catalogPolicy);
    trimState();
    return publicState();
  }

  function exportSnapshot(options = {}) {
    const snapshot = {
      version: SNAPSHOT_VERSION,
      ...replay.snapshot(),
      paused,
      limits: { ...limits },
      responses: { ...responses },
      catalogPolicy: {
        ...catalogPolicy,
        derivatives: { ...catalogPolicy.derivatives },
      },
      queue: queue.map((row) => ({
        ...row,
        candidate: { ...row.candidate, artists: [...row.candidate.artists] },
      })),
      recent: recent.map((row) => ({ ...row })),
      savedAt: Number(now()),
      seenRequests: [...seenRequests],
      blockedRequesterKeys: [...blockedRequesterKeys],
      timedRequesterKeys: { ...timedRequesterKeys },
      ...songRestrictions.export(),
      recentRequesters: recentRequesters.map((row) => ({ ...row })),
      restrictedRequesterLabels: Object.fromEntries(
        [...new Set([...blockedRequesterKeys, ...Object.keys(timedRequesterKeys)])]
          .filter((key) => restrictedRequesterLabels[key])
          .map((key) => [key, { ...restrictedRequesterLabels[key] }]),
      ),
      autoLevelTidal,
      volume: baseVolume ?? volume,
      volumeFloorPercent,
      volumeCeilingPercent,
      sequence,
      managedPlayback,
      playbackSource,
      playlistMode,
      playlistCursor,
      ...overlayProfiles.exportSnapshot(),
    };
    if (options.includePlaylist !== false) snapshot.playlist = exportPlaylist();
    return snapshot;
  }

  function exportPlaylist() {
    return playlist.map((row) => ({
      ...row,
      candidate: { ...row.candidate, artists: [...row.candidate.artists] },
    }));
  }

  function importPlaylist(rows) {
    const normalized = normalizePlaylist(rows, now);
    if (!normalized) return { ok: false, error: "playlist_invalid" };
    playlist = normalized;
    playlistCursor = playlist.length ? playlistCursor % playlist.length : 0;
    lastPlaylistIndex = -1;
    return { ok: true, restored: playlist.length };
  }

  function importSnapshot(snapshot) {
    if (
      !snapshot ||
      ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, SNAPSHOT_VERSION].includes(snapshot.version) ||
      !Array.isArray(snapshot.queue) ||
      !Array.isArray(snapshot.recent)
    ) {
      return { ok: false, error: "snapshot_invalid" };
    }
    queue = restoreEntries(snapshot, requestProviders, now, DEFAULTS.maxQueue);
    playlist = normalizePlaylist(snapshot.playlist, now) ?? legacyPlaylist(queue);
    playlistMode = ["off", "sequential", "shuffle"].includes(snapshot.playlistMode)
      ? snapshot.playlistMode
      : "off";
    playlistCursor = playlist.length
      ? integer(snapshot.playlistCursor, 0, playlist.length - 1, 0)
      : 0;
    lastPlaylistIndex = -1;
    recent = snapshot.recent
      .slice(-DEFAULTS.maxRecent)
      .filter((row) => row && typeof row.identity === "string")
      .map((row) => ({
        identity: text(row.identity, 200),
        outcome: text(row.outcome, 40),
        at: Number(row.at) || Number(now()),
      }));
    replay.restore(snapshot);
    seenRequests = Array.isArray(snapshot.seenRequests)
      ? snapshot.seenRequests
          .slice(-DEFAULTS.maxRecent)
          .map((value) => text(value, 160))
          .filter(Boolean)
      : [];
    blockedRequesterKeys = Array.isArray(snapshot.blockedRequesterKeys)
      ? snapshot.blockedRequesterKeys
          .slice(-250)
          .map((value) => text(value, 80))
          .filter((value) => /^req_[a-f0-9]{64}$/.test(value))
      : [];
    timedRequesterKeys =
      snapshot.timedRequesterKeys &&
      typeof snapshot.timedRequesterKeys === "object" &&
      !Array.isArray(snapshot.timedRequesterKeys)
        ? Object.fromEntries(
            Object.entries(snapshot.timedRequesterKeys)
              .filter(([key, value]) => /^req_[a-f0-9]{64}$/.test(key) && Number.isFinite(value))
              .slice(-MAX_MODERATION_ENTRIES),
          )
        : {};
    songRestrictions.restore(snapshot);
    recentRequesters = Array.isArray(snapshot.recentRequesters)
      ? snapshot.recentRequesters
          .slice(-RECENT_REQUESTER_LIMIT)
          .filter((row) => /^req_[a-f0-9]{64}$/.test(row?.requesterKey))
          .map((row) => ({
            requesterKey: row.requesterKey,
            displayName: text(row.displayName, 80) || "Twitch user",
            role: requesterRole(row.role),
            lastRequestedAt: Number(row.lastRequestedAt) || Number(now()),
          }))
      : [];
    restrictedRequesterLabels = requesterRestrictions.restore({
      snapshot,
      blocked: blockedRequesterKeys,
      timed: timedRequesterKeys,
      recent: recentRequesters,
      text,
    });
    autoLevelTidal = snapshot.autoLevelTidal === true;
    baseVolume = null;
    gainRev++;
    volume = integer(snapshot.volume, 0, 100, 100);
    volumeFloorPercent = integer(snapshot.volumeFloorPercent, 0, 100, 0);
    volumeCeilingPercent = integer(snapshot.volumeCeilingPercent, 0, 100, 40);
    if (volumeFloorPercent > volumeCeilingPercent) volumeFloorPercent = 0;
    cleanExpiredTimeouts();
    sequence = integer(snapshot.sequence, 0, Number.MAX_SAFE_INTEGER, queue.length);
    paused = snapshot.paused === true;
    managedPlayback = null;
    playbackSource = PLAYBACK_SOURCES.includes(snapshot.playbackSource)
      ? snapshot.playbackSource
      : "auto";
    overlayProfiles.restore(snapshot);
    configure({
      limits: snapshot.limits,
      responses: snapshot.version >= 7 ? snapshot.responses : responseDefaults(false),
      catalogPolicy: snapshot.version >= 8 ? snapshot.catalogPolicy : undefined,
    });
    return { ok: true, restored: queue.length };
  }
  function release(input) {
    if (
      !managedPlayback ||
      managedPlayback.driverId !== input.driverId ||
      managedPlayback.leaseId !== input.leaseId
    )
      return { ok: false, code: "lease_stale" };
    managedPlayback = null;
    playbackRevision++;
    return { ok: true, code: "released" };
  }
  return Object.freeze({
    volumeRevision: () => gainRev,
    volumeOverride(level, original = volume) {
      const previous = volume;
      const baseline = baseVolume ?? original;
      volume = level ?? baseline;
      baseVolume = level === null ? null : baseline;
      return previous !== volume;
    },
    requesterModerationKey: resolveRequesterModerationKey,
    ...require("./combined-lease")(() => managedPlayback, now),
    controlPlayback: ({ action }) => {
      playbackControl = {
        revision: Math.max(Number(now()), playbackControl.revision + 1),
        paused: action === "pause",
      };
      playbackRevision += 1;
      return { ok: true, code: "playback_" + action, playbackControl: action };
    },
    release,
    acknowledge,
    youtubeReplacementSource,
    configure,
    configureOverlay,
    overlayProfile,
    configurePlaybackSource,
    exportPlaylist,
    exportSnapshot,
    importPlaylist,
    importSnapshot,
    moderate,
    observe,
    overlayStatus,
    playbackStatus,
    pull,
    selfManage,
    settle,
    status: publicState,
    submit,
    undo,
  });
}

module.exports = {
  DEFAULTS,
  DEFAULT_CATALOG_POLICY,
  DEFAULT_OVERLAY,
  DRIVER_LEASE_MS,
  OVERLAY_BLOCK_KINDS,
  PLAYBACK_SOURCES,
  RECENT_REQUESTER_LIMIT,
  RESPONSE_KINDS,
  SNAPSHOT_VERSION,
  createSongQueue,
};
