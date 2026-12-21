/**
 * Dynamic lighting ownership and timing.
 * New programs replace prior ownership through the serialized dispatch boundary,
 * including already-started asynchronous fixture writes. Derive frame deadlines
 * from one common start clock; accumulating intervals causes unlike brands to drift.
 * REST transition targets and streaming frames intentionally use different cadence.
 */
// [TITLE] Module: domains/twitch/twitch-light-effects.service.js
// [TITLE] Purpose: bounded, fixture-scoped channel-point lighting effects

const { loadConfig, validConfig } = require("./animated-effect-settings");
const { supportedCommands } = require("./light-effect-command");
const { writeJsonFile } = require("../../shared/fs/json-file-store");
const { createHueStateFromRgb, createWizStateFromRgb } = require("../colors/color-space");
const effects = require("./animated-effect-catalog");
const { createEffectResolution } = require("./effect-name-matching");
const { isStrip } = require("../../../integrations/music-to-light/wiz-strip.cjs");
const renderEffectFrame = require("./effect-frame");
const roomEffects = effects.filter((effect) => !effect.strip).map((effect) => effect.id);
const effectIds = new Set(effects.map((effect) => effect.id));

const ENGINE_TICK_MS = 50;
const STREAM_CADENCE_MS = 250;

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, Number(value)));
}
module.exports = function createTwitchLightEffectsService(options = {}) {
  const { storePath, fixtureRegistry, directiveService, adapters = {}, viewerAnimations } = options;
  const lightingLayout = options.lightingLayout;
  const lightingLab = options.lightingLab;
  const outputOwnership = options.outputOwnership;
  if (!storePath || !fixtureRegistry || !directiveService?.parseTwitchColorDirective)
    throw new Error(
      "createTwitchLightEffectsService requires storage, fixtures, and directive service",
    );
  const now = typeof options.now === "function" ? options.now : Date.now;
  const schedule = typeof options.setInterval === "function" ? options.setInterval : setInterval;
  const unschedule =
    typeof options.clearInterval === "function" ? options.clearInterval : clearInterval;
  let { config, invalid } = loadConfig(storePath);
  let timer = null,
    ticking = false,
    sessionSequence = 0,
    shuttingDown = false;
  let faultCount = 0,
    lastFault = null;
  let musicHandler = null,
    effectRevision = 0,
    ravePending = false;
  const isRaveActive = () =>
    ravePending || musicHandler?.isActive?.() === true || (musicHandler?.ids() || []).length > 0;
  function isRaveStop(rawText) {
    const route = resolve(rawText);
    return parse(route.matched ? route.text : rawText).type === "stop";
  }
  const active = new Map(),
    cooldownUntil = new Map(),
    restoreGenerations = new Map(),
    restoring = new Map(),
    pendingTasks = new Set(),
    delayedTimers = new Set(),
    faultReportAfter = new Map();
  // Core uses one broker queue for frames, manual writes and returns. Retain the
  // standalone scheduler adapter for consumers that have not composed Core.
  const dispatchLatest = outputOwnership
    ? Object.assign(
        (entry, frame, transitionMs) => {
          if (!shuttingDown && active.get(entry.fixture.id) === entry) {
            const task = supervise(
              () => dispatch(entry.fixture, frame, transitionMs, entry),
              "dispatch",
              entry.fixture.id,
            );
            trackFirst(entry, task);
          }
        },
        {
          afterCurrent: (_id, action) => Promise.resolve().then(action),
          // A manual write enters the broker itself; waiting here would delay
          // invalidation and let another old frame slip in before takeover.
          settled: () => Promise.resolve(),
        },
      )
    : require("./fixture-effect-dispatch")({
        isCurrent: (entry) => !shuttingDown && active.get(entry.fixture.id) === entry,
        dispatch,
        reportFault,
      });
  const scheduleOnce = typeof options.setTimeout === "function" ? options.setTimeout : setTimeout;
  const unscheduleOnce =
    typeof options.clearTimeout === "function" ? options.clearTimeout : clearTimeout;
  const shutdownWaitMs = clamp(options.shutdownWaitMs || 2000, 1, 10000);

  function snapshot() {
    return {
      ok: !invalid,
      ...structuredClone(config),
      returnEffect: config.returnEffect === true,
      enabledEffects: [...(config.enabledEffects ?? roomEffects)],
      effects: [...effects, ...(viewerAnimations?.catalog() || [])],
      prefixes: structuredClone(config.prefixes || {}),
      activeFixtureIds: [
        ...new Set([
          ...active.keys(),
          ...(musicHandler?.ids() || []),
          ...(viewerAnimations?.active()?.ids || []),
        ]),
      ].sort(),
      supportedCommands: [...supportedCommands],
      diagnostics: { faultCount, lastFault },
      ...(invalid ? { error: "twitch_effects_storage_invalid" } : {}),
    };
  }
  function save(input = {}) {
    if (invalid) return { ok: false, error: "twitch_effects_storage_invalid" };
    if (input.revision !== config.revision) return { ok: false, error: "twitch_effects_conflict" };
    const next = {
      version: 1,
      revision: config.revision + 1,
      enabled: input.enabled,
      enabledEffects:
        input.enabledEffects === undefined
          ? (config.enabledEffects ?? roomEffects)
          : input.enabledEffects,
      returnEffect: input.returnEffect === true,
      fixtureIds: input.fixtureIds,
      prefixes:
        input.prefixes && typeof input.prefixes === "object" && !Array.isArray(input.prefixes)
          ? input.prefixes
          : {},
    };
    if (!validConfig(next)) return { ok: false, error: "invalid_twitch_effects_config" };
    try {
      writeJsonFile(storePath, next, { backup: true });
    } catch {
      return { ok: false, error: "twitch_effects_write_failed" };
    }
    config = structuredClone(next);
    effectRevision++;
    viewerAnimations &&
      supervise(() => viewerAnimations.reconcile(next), "viewer_animation_permissions");
    if (!next.enabled) stopAll();
    else
      stopFixtures(
        [...active.values()]
          .filter(
            (entry) =>
              !entry.test &&
              (!next.enabledEffects.includes(entry.command.type) ||
                !next.fixtureIds.includes(entry.fixture.id)),
          )
          .map((entry) => entry.fixture.id),
        { force: true, animate: false },
      );
    require("./music-light-effect-command").cancelRemoved(musicHandler, next, supervise);
    return snapshot();
  }

  const { parse, resolve, resolveAnimationAlias, resolveChat } = createEffectResolution({
    directiveService,
    viewerAnimations,
    getConfig: () => config,
    allowFuzzy: options.allowFuzzy,
  });

  function selectedFixtures(fixtureIds) {
    const routed = new Set(Array.isArray(fixtureIds) ? fixtureIds : []);
    const allowed = new Set(config.fixtureIds);
    const fixtures = fixtureRegistry.listTwitchBy();
    return fixtures.filter(
      (row) =>
        row.enabled !== false &&
        row.twitchEnabled !== false &&
        routed.has(row.id) &&
        allowed.has(row.id) &&
        !lightingLab?.isExcluded?.(row.id) &&
        (["hue", "wiz", "govee"].includes(String(row.brand).toLowerCase()) ||
          Boolean(adapters[row.brand]?.probeAddressable)),
    );
  }
  function invalidateRestore(id) {
    restoring.delete(String(id));
    restoreGenerations.set(String(id), Number(restoreGenerations.get(String(id)) || 0) + 1);
  }
  function reportFault(error, stage, fixtureId = "") {
    faultCount += 1;
    lastFault = {
      stage,
      fixtureId: String(fixtureId || ""),
      code: String(error?.code || error?.name || "effect_operation_failed"),
      at: now(),
    };
    const reportKey = `${stage}:${lastFault.fixtureId}`,
      reportAt = Number(faultReportAfter.get(reportKey) || 0);
    if (lastFault.at >= reportAt) {
      if (!faultReportAfter.has(reportKey) && faultReportAfter.size >= 256)
        faultReportAfter.delete(faultReportAfter.keys().next().value);
      faultReportAfter.set(reportKey, lastFault.at + 5000);
      try {
        lightingLab?.record?.({
          source: "effect",
          command: stage,
          ok: false,
          targets: fixtureId ? [String(fixtureId)] : [],
          sent: 0,
          detail: lastFault.code,
        });
      } catch {}
    }
  }
  function supervise(action, stage, fixtureId = "", track = true) {
    let task;
    try {
      task = Promise.resolve(action());
    } catch (error) {
      reportFault(error, stage, fixtureId);
      return Promise.resolve();
    }
    if (track) pendingTasks.add(task);
    task.then(
      () => {
        if (track) pendingTasks.delete(task);
      },
      (error) => {
        if (track) pendingTasks.delete(task);
        reportFault(error, stage, fixtureId);
      },
    );
    return task;
  }
  function later(id, generation, delayMs, action) {
    if (shuttingDown) return;
    let timerHandle = null,
      fired = false;
    timerHandle = scheduleOnce(
      () => {
        fired = true;
        if (timerHandle !== null) delayedTimers.delete(timerHandle);
        if (!shuttingDown && restoreGenerations.get(String(id)) === generation)
          supervise(action, "delayed_restore", id);
      },
      Math.max(0, Math.round(delayMs)),
    );
    if (!fired) delayedTimers.add(timerHandle);
    timerHandle?.unref?.();
  }
  const entertainment = require("./effect-entertainment")({ adapter: adapters.hue, active });
  const releaseEntertainment = entertainment.release;
  const restoreEntry = require("./effect-restoration")({
    outputOwnership,
    adapters,
    lightingLayout,
    active,
    restoring,
    restoreGenerations,
    later,
    dispatch,
    dispatchLatest,
    returnEffect: () => config.returnEffect === true,
  });

  const restore = (entry, options) => entertainment.restore(entry, options, restoreEntry);

  function stopFixtures(fixtureIds, options = {}) {
    let stopped = 0;
    for (const id of fixtureIds) {
      const key = String(id),
        entry = active.get(key);
      if (!entry) continue;
      active.delete(key);
      stopped += 1;
      if (entry.settings.cooldownSeconds > 0)
        cooldownUntil.set(key, now() + entry.settings.cooldownSeconds * 1000);
      if (outputOwnership || (options.restore !== false && !shuttingDown))
        supervise(
          () =>
            restore(
              entry,
              entry.test || entry.command.strip ? { force: true, animate: false } : options,
            ),
          "restore",
          key,
        );
      else invalidateRestore(key);
    }
    if (!active.size && timer) {
      unschedule(timer);
      timer = null;
    }
    return stopped;
  }
  function stopAll() {
    return stopFixtures([...active.keys()]);
  }
  function cancelForStaticTargets(fixtureIds) {
    const targets = new Set((Array.isArray(fixtureIds) ? fixtureIds : []).map(String));
    viewerAnimations &&
      supervise(
        () => viewerAnimations.stopRouted([...targets]),
        "viewer_animation_static_override",
      );
    // The effect may already have expired while its animated return is pending.
    // Static writes own their targets even when no active entry remains.
    for (const id of targets) invalidateRestore(id);
    const sessions = new Set(
      [...targets].map((id) => active.get(id)?.sessionId).filter((value) => value !== undefined),
    );
    const affected = [...active.values()].filter((entry) => sessions.has(entry.sessionId));
    for (const entry of affected) {
      active.delete(entry.fixture.id);
      if (targets.has(entry.fixture.id)) {
        invalidateRestore(entry.fixture.id);
        if (outputOwnership)
          supervise(
            () => restore(entry, { restore: false, animate: false }),
            "static_override_release",
            entry.fixture.id,
          );
      } else if (!shuttingDown)
        supervise(
          () => restore(entry, { force: true, animate: true }),
          "static_override_restore",
          entry.fixture.id,
        );
    }
    if (!active.size && timer) {
      unschedule(timer);
      timer = null;
    }
    return {
      stopped: affected.length,
      restoredFixtureIds: affected
        .filter((entry) => !targets.has(entry.fixture.id) && entry.previousState?.value)
        .map((entry) => entry.fixture.id),
    };
  }
  function ensureTimer() {
    if (timer) return;
    timer = schedule(() => {
      supervise(() => tick(), "engine_tick");
    }, ENGINE_TICK_MS);
    timer?.unref?.();
  }

  function isSmooth(command) {
    return ["fade", "rainbow", "wave", "sweep", "ripple", "breathe"].includes(command.type);
  }
  const { nextDeadline: nextAbsoluteDeadline, trackFirst } = require("./fixture-effect-dispatch");

  function dispatch(fixture, frame, transitionMs, entry) {
    const brand = String(fixture.brand).toLowerCase();
    if (brand === "hue") {
      const state = createHueStateFromRgb(frame.rgb, {
        brightness: Math.round((frame.brightness * 254) / 100),
        transitiontime: Math.round(clamp(transitionMs / 100, 0, 30)),
      });
      entertainment.decorateState(state, entry);
      const delivery = outputOwnership
        ? outputOwnership.write(entry?.leaseToken, state)
        : adapters.hue?.sendState?.([fixture], state);
      return entertainment.guardDelivery(delivery, entry, () => {
        stopFixtures(active.get(entry.fixture.id) === entry ? [entry.fixture.id] : [], {
          force: true,
          animate: false,
        });
      });
    }
    const state =
      frame.state ||
      createWizStateFromRgb(frame.rgb, {
        dimming: frame.brightness,
      });
    const realtime = brand === "govee" || !!frame.state;
    return outputOwnership
      ? outputOwnership.write(entry?.leaseToken, state, {
          realtime,
          holdUnchanged: realtime && !!entry.firstDelivery,
          exactFrames: realtime,
        })
      : adapters[brand]?.sendState?.([fixture], state, { realtime });
  }
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const at = now();
      for (const [id, entry] of active) {
        try {
          if (entry.capturing || entry.awaitingFirst) continue;
          if (outputOwnership && !outputOwnership.has(entry.leaseToken)) {
            active.delete(id);
            supervise(() => releaseEntertainment(entry.sessionId), "transport_release", id);
            continue;
          }
          if (
            outputOwnership &&
            ((!entry.test && !config.fixtureIds.includes(id)) || lightingLab?.isExcluded?.(id))
          ) {
            stopFixtures([id], { force: true, animate: false });
            continue;
          }
          const limits = [
            entry.settings.durationSeconds > 0 ? entry.settings.durationSeconds * 1000 : 0,
            entry.settings.repeatCount > 0
              ? entry.command.durationMs * entry.command.colors.length * entry.settings.repeatCount
              : 0,
          ].filter(Boolean);
          const durationMs = limits.length ? Math.min(...limits) : 0;
          if (durationMs > 0 && at >= entry.startedAt + durationMs) {
            stopFixtures([id]);
            continue;
          }
          const cadence = entry.stripCapabilities
            ? 84
            : isSmooth(entry.command)
              ? entry.entertainmentActive
                ? ENGINE_TICK_MS
                : STREAM_CADENCE_MS
              : entry.command.durationMs;
          if (at < entry.nextSentAt) continue;
          // Every transport receives the current frame immediately. Do not
          // predict a future Hue target or delay another brand to compensate.
          const frame = renderEffectFrame(entry, at, lightingLayout);
          entry.lastSentAt = at;
          entry.lastPhase = frame.phase;
          entry.lastFrame = frame;
          // Every deadline is derived from the common start time. Never add a
          // cadence to the previous (possibly late) dispatch, because that makes
          // unlike device cadences beat against each other and periodically swap
          // which brand appears to lead.
          entry.nextSentAt = nextAbsoluteDeadline(entry, at, cadence);
          // Start every due adapter in this same engine turn. A slow Hue HTTP
          // response must not hold the WiZ/Govee clock; adapter failures remain
          // isolated and a later absolute deadline catches up without drift.
          dispatchLatest(entry, frame, 0);
        } catch (error) {
          reportFault(error, "render", id);
        }
      }
    } finally {
      ticking = false;
      if (!active.size && timer) {
        unschedule(timer);
        timer = null;
      }
    }
  }

  async function handle(rawText, context = {}) {
    if (shuttingDown) return { matched: true, ok: false, error: "lighting_shutting_down" };
    const command = parse(rawText);
    const libraryResult = require("./music-light-effect-command").libraryCommand(
      command,
      context,
      musicHandler,
    );
    if (!command.matched || !command.ok || libraryResult) return libraryResult || command;
    // Admission precedes revision changes: a rejected redemption must not
    // invalidate the in-flight Rave that it was refused permission to replace.
    const latest = lightingLab?.playbackPriority?.() === "latest";
    if (!latest && command.type !== "stop" && isRaveActive())
      return { matched: true, ok: false, error: "music_rave_active", refundRecommended: true };
    const routedIds = Array.isArray(context.fixtureIds) ? context.fixtureIds : [];
    if (command.type === "stop") {
      if (!context.preview) ++effectRevision;
      const relevant = command.raveOnly ? [] : routedIds.filter((id) => active.has(id));
      const animationIds = command.raveOnly
        ? []
        : (await viewerAnimations?.stopRouted(routedIds, context.preview)) || [];
      const musicIds = await require("./music-light-effect-command").stopRouted(
        musicHandler,
        routedIds,
        context.preview,
      );
      return {
        matched: true,
        ok: true,
        effect: "stop",
        stopped:
          (context.preview ? relevant.length : stopFixtures(relevant)) +
          musicIds.length +
          animationIds.length,
        targets: [...new Set([...relevant, ...musicIds, ...animationIds])],
      };
    }
    if (!config.enabled && !context.test)
      return {
        matched: true,
        ok: false,
        error: "dynamic_light_effects_disabled",
      };
    if (
      !context.test &&
      (effectIds.has(command.type) || command.animation) &&
      !(config.enabledEffects ?? roomEffects).includes(command.type)
    )
      return { matched: true, ok: false, error: "dynamic_effect_type_disabled" };
    const defaults = lightingLab?.settings?.() || {
      brightnessLimit: 100,
      durationSeconds: 0,
      repeatCount: 0,
      cooldownSeconds: 0,
      restorePrevious: false,
      spatialDirection: "left-right",
      spatialOriginFixtureId: "",
      chaseGapMs: 250,
    };
    const settings = context.test
      ? { ...defaults, durationSeconds: 6, repeatCount: 0, cooldownSeconds: 0 }
      : defaults;
    const viewerIds = viewerAnimations?.active()?.ids || [];
    let fixtures = selectedFixtures(routedIds)
      .filter((row) =>
        context.test
          ? !active.has(row.id) && !viewerIds.includes(row.id)
          : Number(cooldownUntil.get(row.id) || 0) <= now(),
      )
      .filter(
        (row) => !command.animation?.fixtureIds || command.animation.fixtureIds.includes(row.id),
      )
      .filter((row) => !command.strip || isStrip(row) || adapters[row.brand]?.probeAddressable)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    if (!fixtures.length)
      return {
        matched: true,
        ok: false,
        error: "no_effect_enabled_fixtures_matched",
      };
    if (context.preview)
      return {
        matched: true,
        ok: true,
        preview: true,
        effect: command.animation ? "animate" : command.type,
        ...(command.animation ? { animationName: command.animation.name } : {}),
        speed: command.speed,
        targets: fixtures.map((row) => row.id),
        sent: 0,
        failed: 0,
      };
    const requestRevision = ++effectRevision;
    const playbackOrder = context.test ? undefined : outputOwnership?.beginPlayback?.();
    const stripCapabilities = new Map();
    if (command.animation)
      return viewerAnimations.play(
        command,
        fixtures.map(({ id }) => id),
        {
          test: context.test === true,
          settings,
          playbackOrder,
          isCurrent: () => !shuttingDown && requestRevision === effectRevision,
          releaseEffects: async (ids) => {
            if (playbackOrder !== undefined) return;
            stopFixtures(ids, { force: true, animate: false });
            await Promise.allSettled([...pendingTasks]);
          },
          finished: (ids) => {
            if (settings.cooldownSeconds > 0) {
              const until = now() + settings.cooldownSeconds * 1000;
              for (const id of ids) cooldownUntil.set(id, until);
            }
          },
        },
      );
    const strips = fixtures.filter(
      (fixture) =>
        isStrip(fixture) ||
        adapters[fixture.brand]?.probeAddressable ||
        (fixture.brand === "wiz" && lightingLayout?.placement?.(fixture.id)?.kind === "strip"),
    );
    if (command.type !== "rave" && strips.length) {
      await Promise.all(
        strips.map(async (fixture) => {
          const result = await Promise.resolve()
            .then(
              () =>
                adapters[fixture.brand]?.probeAddressable?.(fixture) ??
                adapters[fixture.brand]?.probeSegments?.(fixture),
            )
            .catch(() => null);
          if (result?.units || result?.segments > 1) stripCapabilities.set(fixture.id, result);
        }),
      );
      if (requestRevision !== effectRevision)
        return { matched: true, ok: false, error: "effect_superseded" };
      fixtures = command.strip
        ? fixtures.filter((fixture) => stripCapabilities.has(fixture.id))
        : fixtures;
      if (!fixtures.length)
        return { matched: true, ok: false, error: "wiz_strip_segments_unavailable" };
    }
    const released =
      playbackOrder === undefined && !context.test && viewerIds.length
        ? await viewerAnimations.stopRouted(fixtures.map(({ id }) => id))
        : [];
    if (released.length && requestRevision !== effectRevision)
      return { matched: true, ok: false, error: "effect_superseded" };
    if (command.type === "rave") {
      ravePending = true;
      try {
        return await require("./music-light-effect-command")({
          handler: musicHandler,
          command,
          fixtures,
          settings,
          playbackOrder,
          isCurrent: () => requestRevision === effectRevision,
          stopFixtures: playbackOrder === undefined ? stopFixtures : () => {},
          setCooldown: (id, until) => cooldownUntil.set(id, until),
          now,
        });
      } finally {
        ravePending = false;
      }
    }
    let startedAt = now();
    const sessionId = ++sessionSequence;
    const entries = fixtures.map((fixture, fixtureIndex) => {
      const previous = active.get(fixture.id);
      const entry = {
        fixture,
        command,
        test: context.test === true,
        stripCapabilities: stripCapabilities.get(fixture.id),
        stripGeometry: stripCapabilities.has(fixture.id)
          ? {
              ...musicHandler?.stripGeometry?.(fixture.id),
              visibleSegments: lightingLayout?.placement?.(fixture.id)?.visibleSegments,
            }
          : undefined,
        fixtureIndex,
        fixtureCount: fixtures.length,
        settings,
        previousState: previous?.previousState || null,
        sessionId,
        startedAt,
        capturing: true,
        lastSentAt: -Infinity,
        nextSentAt: -Infinity,
        lastPhase: -1,
        lastFrame: null,
      };
      active.set(fixture.id, entry);
      entry.baseline =
        (outputOwnership
          ? outputOwnership
              .replaceOwned({
                fixtureId: fixture.id,
                owner: "core.effects",
                kind: "effect",
                playbackOrder,
                ttlMs: 15000,
              })
              .then((grant) => {
                entry.leaseToken = grant.token;
                return { brand: fixture.brand, value: grant.baseline };
              })
          : null) ||
        previous?.baseline ||
        (restoring.has(fixture.id) ? Promise.resolve(restoring.get(fixture.id)) : null) ||
        (async () => {
          await dispatchLatest.settled(fixture.id);
          const reader = adapters[String(fixture.brand).toLowerCase()]?.readState;
          if (typeof reader !== "function") return lightingLab?.previousState?.(fixture.id);
          const read = await reader(fixture);
          return read?.ok && read.state ? { brand: fixture.brand, value: read.state } : null;
        })();
      return entry;
    });
    fixtures.forEach((fixture) => invalidateRestore(fixture.id));
    await Promise.all(
      entries.map(async (entry) => {
        try {
          entry.previousState = await entry.baseline;
        } catch (error) {
          // A newer command can replace the reservation while the shared native
          // read is pending. Report once below, only if this entry still owns
          // the required baseline. Obsolete reservations are not device faults.
          entry.captureError = error;
        }
        if (
          (outputOwnership ||
            entry.test ||
            command.strip ||
            config.returnEffect ||
            settings.restorePrevious) &&
          !entry.previousState?.value &&
          active.get(entry.fixture.id) === entry
        ) {
          active.delete(entry.fixture.id);
          reportFault(
            entry.captureError ||
              Object.assign(Error("previous_state_unavailable"), {
                code: "previous_state_unavailable",
              }),
            "capture",
            entry.fixture.id,
          );
        }
      }),
    );
    const candidates = entries.filter((entry) => active.get(entry.fixture.id) === entry);
    const conflicts = candidates.filter(
      (entry) =>
        command.strip &&
        !entry.stripCapabilities?.units &&
        entry.previousState?.value.sceneId === (entry.stripGeometry?.sceneId ?? 258),
    );
    stopFixtures(
      conflicts.map((entry) => entry.fixture.id),
      { force: true, animate: false },
    );
    let owned = candidates.filter((entry) => active.get(entry.fixture.id) === entry);
    if (!owned.length)
      return {
        matched: true,
        ok: false,
        error: conflicts.length
          ? "music_strip_scene_in_use"
          : "effect_baseline_unavailable_or_superseded",
        targets: [],
        sent: 0,
        failed: fixtures.length,
      };
    const prepared = await entertainment.prepare(owned, sessionId);
    if (
      prepared &&
      (!prepared.ok ||
        shuttingDown ||
        owned.some((entry) => active.get(entry.fixture.id) !== entry))
    ) {
      stopFixtures(
        owned.filter((e) => active.get(e.fixture.id) === e).map((e) => e.fixture.id),
        { restore: false, animate: false },
      );
      await releaseEntertainment(sessionId);
      return {
        matched: true,
        ok: false,
        error: prepared.error || "effect_superseded",
        sent: 0,
        failed: owned.length,
        targets: [],
      };
    }
    stopFixtures(
      owned.filter((entry) => entry.unavailable).map((entry) => entry.fixture.id),
      { restore: false, animate: false },
    );
    owned = owned.filter((entry) => !entry.unavailable);
    startedAt = now();
    owned.forEach((entry) => {
      entry.capturing = false;
      entry.startedAt = startedAt;
    });
    ensureTimer();
    await tick();
    let delivered = owned.length;
    if (outputOwnership) {
      const receipts = await Promise.allSettled(owned.map((entry) => entry.firstDelivery));
      delivered = receipts.filter(
        (row) => row.status === "fulfilled" && row.value?.sent === 1 && !row.value.failed,
      ).length;
      receipts.forEach((row, index) => {
        if (
          (row.status !== "fulfilled" || row.value?.sent !== 1 || row.value.failed) &&
          active.get(owned[index].fixture.id) === owned[index]
        )
          stopFixtures([owned[index].fixture.id], { force: true, animate: false });
      });
    }
    const result = {
      matched: true,
      ok: delivered > 0,
      effect: command.type,
      speed: command.speed,
      synchronized: false,
      startsAt: startedAt,
      targets: owned.map((entry) => entry.fixture.id),
      sent: delivered,
      failed: fixtures.length - delivered,
      partial: delivered > 0 && delivered < fixtures.length,
      ...(!delivered ? { error: "effect_delivery_unconfirmed" } : {}),
    };
    lightingLab?.record?.({
      source: "effect",
      command: rawText,
      ok: result.ok,
      targets: result.targets,
      sent: result.sent,
      detail: `${command.type}:${command.speed}`,
    });
    return result;
  }
  function cancelFixtureIds(ids) {
    const fixtures = Array.isArray(ids) ? ids : [];
    viewerAnimations &&
      supervise(() => viewerAnimations.stopRouted(fixtures), "viewer_animation_cancelled");
    return stopFixtures(fixtures);
  }
  async function testEffect(input = {}) {
    if (input?.stop === true) {
      const stopped = (await viewerAnimations?.stopTest())?.length || 0;
      return {
        ok: true,
        stopped:
          stopped +
          stopFixtures(
            [...active.values()].filter((entry) => entry.test).map((entry) => entry.fixture.id),
          ),
      };
    }
    const effect = [...effects, ...(viewerAnimations?.catalog() || [])].find(
      ({ id }) => id === input?.effectId,
    );
    const fixtureIds = input?.fixtureIds;
    if (
      !effect ||
      !Array.isArray(fixtureIds) ||
      !fixtureIds.length ||
      fixtureIds.length > 64 ||
      fixtureIds.some((id) => typeof id !== "string" || !id || id.length > 256)
    )
      return { ok: false, error: "invalid_animated_effect_test" };
    return handle(effect.command, { fixtureIds, test: true });
  }
  async function shutdown() {
    shuttingDown = true;
    if (timer) {
      unschedule(timer);
      timer = null;
    }
    for (const handle of delayedTimers) unscheduleOnce(handle);
    delayedTimers.clear();
    stopFixtures(
      [...active.keys()],
      outputOwnership ? { force: true, animate: false } : { restore: false },
    );
    await viewerAnimations?.shutdown();
    if (pendingTasks.size) {
      let deadline;
      await Promise.race([
        Promise.allSettled([...pendingTasks]),
        new Promise((resolve) => {
          deadline = setTimeout(resolve, shutdownWaitMs);
        }),
      ]);
      clearTimeout(deadline);
    }
  }

  return Object.freeze({
    setMusicHandler: (handler) => {
      musicHandler = handler;
    },
    isRaveActive,
    isRaveStop,
    isRaveLibraryCommand: (text) => {
      const route = resolve(text);
      return ["rave-save", "rave-remember"].includes(parse(route.matched ? route.text : text).type);
    },
    snapshot,
    save,
    parse,
    resolve,
    resolveAnimationAlias,
    resolveChat,
    handle,
    testEffect,
    cancelFixtureIds,
    cancelForStaticTargets,
    waitForFixtureWrites: (ids) => Promise.all((ids || []).map((id) => dispatchLatest.settled(id))),
    tick,
    shutdown,
  });
};
