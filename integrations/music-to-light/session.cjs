/** One bounded music rendering lifetime. Preview has no output capability.
 * The optional injected broker is a server capability, not a browser-supplied
 * setting. Core owns this session through its native Music-to-Light service.
 * No capture, timer or fixture lease exists until start(explicitProbe).
 */
const crypto = require("node:crypto");
const createMapper = require("./mapper.cjs");
const createCadence = require("./output-cadence.cjs");
const createOutputMotion = require("./output-motion.cjs");
const { opening, choose: chooseTransitions } = require("./lifecycle-motion.cjs");
const recipe = require("./recipe.cjs");
const {
  validate: validateBehavior,
  sceneFrame,
  groupLimits,
  fixtureSettings,
} = require("./fixture-behavior.cjs");
const { enabled: stripEnabled, displayZones, stripState } = require("./wiz-strip.cjs");
const { createResponse: createLanResponse } = require("./wiz-response.cjs");
const { fault, settings: validateSettings } = require("./mapping-settings.cjs");
const {
  createHueStateFromRgb,
  createWizStateFromRgb,
} = require("../../src/domains/colors/color-space");
const CADENCE_MS = 250,
  WATCHDOG_MS = 25;
const reactive = (fixture) => !fixture.raveBehavior || fixture.raveBehavior === "reactive";
function lanMode(fixture) {
  if (!reactive(fixture)) return "balanced";
  if (fixture.brand === "wiz") return fixture.wizResponse || "punch";
  return fixture.brand === "govee" ? "govee" : "balanced";
}
function targets(output, previewFixtures) {
  if (!output)
    return (
      previewFixtures.length
        ? previewFixtures
        : ["all", "low", "mid", "high"].map((role, i) => ({ role, position: i / 3 }))
    ).map((fixture, i) => ({
      ...fixture,
      id: fixture.id || "preview-" + i,
      outOfSync: fixture.outOfSync || 0,
      contrastSourceId: fixture.id,
    }));
  if (
    !output.ownership ||
    ["acquire", "write", "release", "releaseOwner", "has"].some(
      (method) => typeof output.ownership[method] !== "function",
    ) ||
    !Array.isArray(output.fixtures) ||
    !output.fixtures.length ||
    output.fixtures.length > 64
  )
    throw fault("invalid_music_output_capability");
  const ids = new Set();
  return output.fixtures.map((f) => {
    if (
      !f ||
      typeof f.id !== "string" ||
      !/^[a-zA-Z0-9._-]{1,64}$/.test(f.id) ||
      ids.has(f.id) ||
      !["hue", "wiz", "govee"].includes(f.brand) ||
      !["all", "low", "mid", "high"].includes(f.role) ||
      !Number.isFinite(f.position) ||
      f.position < 0 ||
      f.position > 1
    )
      throw fault("invalid_music_fixture_selection");
    ids.add(f.id);
    validateBehavior(f);
    return { ...f, raveBehavior: f.raveBehavior || "reactive" };
  });
}
module.exports = function createMusicSession({
  settings,
  recipeHistory = null,
  output = null,
  previewFixtures = [],
  onFrame = () => {},
  sourceReference,
  onReference,
  onTransition,
  now = () => performance.now(),
  setTimeout: schedule = setTimeout,
  clearTimeout: cancel = clearTimeout,
} = {}) {
  if (typeof onFrame !== "function") throw fault("invalid_music_preview_callback");
  function reportTransition(type, fields = {}) {
    try {
      Promise.resolve(onTransition?.(type, fields)).catch(() => {});
    } catch {}
  }
  let restorationFailures = 0;
  const restoreFailed = (count = 1) => {
    restorationFailures += count;
    failed += count;
  };
  // A server-only forecast keeps configured Entertainment rooms from being
  // mistaken for slow REST rooms. Preheat verifies every marker before writes.
  const planned = output?.planFixtures
    ? { ...output, fixtures: output.planFixtures(output.fixtures) }
    : output;
  const routed = targets(planned, previewFixtures);
  const groups = groupLimits(routed);
  function makeMapper(design, routes, history) {
    return createMapper(design, {
      history,
      fixtures: routes,
      sourceReference,
      onReference,
    });
  }
  function renderMapper(base, fixtures) {
    const mapper = require("./profile-renderer.cjs")(
      require("./fixture-renderers.cjs")(base, fixtures),
      fixtures,
    );
    mapper.setPositions(require("./composition.cjs").reactivePositions(fixtures));
    return mapper;
  }
  function planComposition(routes) {
    const base = makeMapper(settings, routes, recipeHistory);
    const transitions = chooseTransitions(
      base.settings().behaviors,
      Math.random,
      base.settings().behaviors.shuffleChoicesEnabled ? recipeHistory : null,
    );
    const fixtures = require("./fixture-contrast.cjs").plan(
      recipe.fixtures(
        routes,
        base.inspect(now()).effective,
        output?.kind === "effect",
        Math.random,
        recipeHistory,
        base.inspect(now()).recipe.palette,
      ),
    );
    return {
      selected: fixtures,
      transitionPlan: transitions,
      mapper: renderMapper(base, fixtures),
      cadence: createCadence(fixtures),
      wizSlots: new Map(
        fixtures
          .filter((f) => f.brand === "wiz" && (!f.raveBehavior || f.raveBehavior === "reactive"))
          .sort((a, b) => a.position - b.position)
          .map((f, index) => [f.id, index]),
      ),
    };
  }
  let { selected, transitionPlan, mapper, cadence, wizSlots } = planComposition(routed);
  let baseMapper = mapper,
    variationId = null,
    variationArt = null,
    lastLevel = null;
  const motion = createOutputMotion(),
    lanResponse = createLanResponse(),
    deliveries = new Map(
      selected.map((f) => [
        f.id,
        {
          attempted: 0,
          completed: 0,
          held: 0,
          refreshed: 0,
          suppressed: 0,
          failed: 0,
          busySkipped: 0,
          times: [],
          lastLatencyMs: null,
          lastCommand: null,
          lastBrightness: null,
        },
      ]),
    ),
    lastSentAt = new Map(),
    lastEnergyAt = new Map(),
    stripFrames = new Map(),
    leases = new Map(),
    baselines = new Map(),
    admittedAt = new Map(),
    writing = new Map();
  const owner = "music." + crypto.randomBytes(12).toString("hex");
  function outputSettings(config) {
    if (!output) return;
    for (const fixture of selected) {
      const scale = fixture.brand === "hue" ? 254 / 100 : 1;
      if (
        (fixture.brand === "wiz" && config.minimumBrightness < 10) ||
        Math.ceil(config.minimumBrightness * scale) > Math.floor(config.maximumBrightness * scale)
      )
        throw fault("music_brightness_limits_unrepresentable");
    }
  }
  outputSettings(mapper.settings());
  let probe,
    generation,
    timer,
    startedAt,
    sampledAt = null,
    lastOutputAt = null,
    acquiring = null,
    state = "idle",
    reason = null,
    closed = false,
    stopPromise = null,
    frames = 0,
    targetHz = mapper.settings().outputHz,
    requestedHz = targetHz,
    fastLanUntil = -Infinity,
    busySkipped = 0,
    lastPreview = null,
    failed = 0,
    paused = 0,
    lastUsableAt = null;
  let endingAt = null;
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });
  function fixtureRate(fixture) {
    const mode = lanMode(fixture);
    const at = now();
    const fast =
      (fixture.brand === "wiz" && reactive(fixture) && stripEnabled(fixture.stripEffects)) ||
      (mode !== "balanced" && (at <= fastLanUntil || lanResponse.isActive(fixture.id, at, mode)));
    return cadence.fixtureRate(fixture, fast ? requestedHz : targetHz);
  }
  function arm() {
    if (closed) return;
    // Wake at the next render deadline, with a 25 ms freshness/rate watchdog.
    // A late callback renders current audio once; there is no catch-up queue.
    const at = now();
    let remaining = lastOutputAt === null ? WATCHDOG_MS : lastOutputAt + 1000 / targetHz - at;
    if (output)
      for (const fixture of selected) {
        if (!leases.has(fixture.id) || writing.has(fixture.id)) continue;
        const due = (lastSentAt.get(fixture.id) ?? -Infinity) + 1000 / fixtureRate(fixture) - at;
        if (due > 0) remaining = Math.min(remaining, due);
      }
    timer = schedule(
      () => {
        cancel(timer);
        timer = undefined;
        tick();
        arm();
      },
      Math.max(1, Math.min(WATCHDOG_MS, Math.ceil(remaining))),
    );
    timer?.unref?.();
  }
  function stop(code = "operator_stop", failure = false) {
    if (stopPromise) return stopPromise;
    closed = true;
    state = "stopping";
    reason = code;
    if (timer !== undefined) cancel(timer);
    probe?.events.off("update", update);
    stopPromise = (async () => {
      try {
        probe?.stop();
      } catch {
        failure = true;
        reason = "music_capture_stop_failed";
      }
      await acquiring;
      await Promise.allSettled([...writing.values()]);
      let closingTransport;
      const stopTransport = () =>
        (closingTransport ??= Promise.resolve()
          .then(() => output?.stopTransport?.(owner))
          .catch(() => restoreFailed()));
      if (output) {
        try {
          const graceful =
            !failure &&
            [
              "operator_stop",
              "capture_ended",
              "music_song_ended",
              "music_timer_ended",
              "music_playback_stopped",
            ].includes(code);
          if (graceful && transitionPlan.endingStyle) endingAt = now();
          const results = await output.ownership.releaseOwner(
            owner,
            {
              fadeMs:
                graceful && transitionPlan.endingStyle ? Math.round(transitionPlan.endingMs) : 0,
              style: transitionPlan.endingStyle || 1,
              maxHz: mapper.settings().outputHz,
              fixtureOrder: [...selected]
                .sort((a, b) => a.position - b.position)
                .map((fixture) => fixture.id),
            },
            stopTransport,
          );
          restoreFailed(results.filter((r) => r.failed > 0).length);
        } catch {
          restoreFailed();
        }
      }
      await stopTransport();
      if (probe) {
        let timeout;
        try {
          await Promise.race([
            probe.done,
            new Promise((_, reject) => {
              timeout = setTimeout(() => reject(fault("music_capture_stop_unconfirmed")), 2500);
            }),
          ]);
        } catch {
          if (!failure) reason = "music_capture_stop_unconfirmed";
          failure = true;
        } finally {
          clearTimeout(timeout);
        }
      }
      leases.clear();
      state = failure || failed ? "failed" : "stopped";
      const result = snapshot();
      resolveDone(result);
      if (output)
        queueMicrotask(() => {
          if (code === "music_source_lost") reportTransition("local.music.source-lost");
          if (restorationFailures)
            reportTransition("local.music.restore-incomplete", { failed: restorationFailures });
        });
      return result;
    })();
    return stopPromise;
  }
  function acquire() {
    if (!output || acquiring || leases.size || closed) return;
    state = output.prepare ? "preheating" : "acquiring";
    acquiring = Promise.resolve()
      .then(async () => {
        const prepared = await output.prepare?.(selected, owner);
        if (closed) return [];
        if (prepared && !prepared.ok && !prepared.unavailableIds?.length)
          throw fault(prepared.error || "music_transport_preheat_failed");
        const unavailable = new Set(prepared?.unavailableIds || []);
        const fallbackFor = (id) =>
          prepared?.hueRestFallbackIds?.get(id) ||
          (prepared?.hueRestFallback === true ? "music_hue_rest_fallback" : "");
        const streamActive = (id) => prepared?.activeIds?.includes(id) === true;
        if (output.planFixtures)
          for (const fixture of selected)
            if (
              fixture.entertainmentActive &&
              !streamActive(fixture.id) &&
              !fallbackFor(fixture.id)
            )
              unavailable.add(fixture.id);
        if (
          unavailable.size ||
          (output.planFixtures &&
            selected.some((f) => !!f.entertainmentActive !== streamActive(f.id)))
        ) {
          const remaining = routed
            .filter((fixture) => !unavailable.has(fixture.id))
            .map((fixture) => ({
              ...fixture,
              entertainmentActive: streamActive(fixture.id),
            }));
          if (!remaining.length) throw fault(prepared?.error || "music_transport_changed");
          ({ selected, transitionPlan, mapper, cadence, wizSlots } = planComposition(remaining));
          baseMapper = mapper;
          paused += unavailable.size;
          if (unavailable.size) reason = "music_partial_transport";
        }
        for (const f of selected) {
          f.entertainmentActive = streamActive(f.id);
          f.hueRestFallback = f.brand === "hue" && fallbackFor(f.id);
          f.stripCapabilities = prepared?.stripCapabilities?.get(f.id);
        }
        state = "acquiring";
        return Promise.allSettled(
          selected.map((f) =>
            output.ownership.acquire({
              fixtureId: f.id,
              owner,
              kind: output.kind || "music",
              playbackOrder: output.playbackOrder,
              passive: output.passive,
              ttlMs: 1500,
              ...(onTransition && {
                onTakeover: () => reportTransition("local.music.takeover"),
              }),
            }),
          ),
        );
      })
      .then((results) => {
        if (closed) return;
        if (
          results.every((r) => r.status === "rejected") ||
          results.some(
            (r, i) =>
              r.status === "rejected" &&
              r.reason?.code !== "fixture_playback_superseded" &&
              selected[i].brand !== "wiz" &&
              !selected[i].hueRestFallback,
          )
        )
          throw fault(
            results.every((r) => r.reason?.code === "fixture_playback_superseded")
              ? "music_ownership_lost"
              : "music_fixture_admission_failed",
          );
        results.forEach((r, i) => {
          const { id } = selected[i];
          if (r.status === "rejected") {
            paused++;
            deliveries.get(id).failed++;
            return;
          }
          leases.set(id, r.value.token);
          baselines.set(id, r.value.startingState || r.value.baseline);
          admittedAt.set(id, now());
        });
        const fallbackReason = selected.find(
          (f) => f.hueRestFallback && leases.has(f.id),
        )?.hueRestFallback;
        if (!reason && fallbackReason) reason = fallbackReason;
        state = "running";
      })
      .catch((error) => {
        void stop(
          error.code || "music_fixture_admission_failed",
          error.code !== "music_ownership_lost",
        );
      });
  }
  function update(event) {
    if (closed) return;
    try {
      if (event.generation !== generation) throw fault("music_generation_mismatch");
      if (event.type === "ended") {
        void stop(
          event.reason === "source_exited" ? "music_source_lost" : "capture_ended",
          event.reason === "source_exited",
        );
        return;
      }
      if (event.type === "status" && event.signal === "stale") throw fault("music_source_stale");
      if (event.type !== "level") return;
      if (event.signal === "invalid" || event.invalidSamples) throw fault("music_invalid_input");
      // The supervisor bounds clock uncertainty. Unknown startup timestamps do
      // not acquire fixtures or invent fresh silence; the startup deadline applies.
      if (!event.freshness?.verified) return;
      const age = event.freshness.maxAgeMs;
      if (!Number.isFinite(age) || age < 0 || age > 250 || event.freshness.stale)
        throw fault("music_source_stale");
      sampledAt = now() - age;
      lastLevel = event;
      mapper.update(event, sampledAt);
      if (mapper !== baseMapper) baseMapper.update(event, sampledAt);
      if (!output) state = "preview";
      const ready = selected.every((f) => mapper.render(now(), f));
      if (ready) {
        lastUsableAt = now();
        acquire();
        if (state === "running") tick();
      }
    } catch (error) {
      void stop(error.code || "music_input_failed", true);
    }
  }
  function retireFixture(id, reason = "music_ownership_lost") {
    if (!leases.delete(id)) return;
    paused++;
    if (!closed && !leases.size) void stop(reason, reason === "music_fixture_output_failed");
  }
  function dispatch(fixture, frame) {
    if (closed || !leases.has(fixture.id)) return;
    const delivery = deliveries.get(fixture.id);
    const at = now();
    if (at - (lastSentAt.get(fixture.id) ?? -Infinity) < 1000 / fixtureRate(fixture)) return;
    if (writing.has(fixture.id)) {
      busySkipped++;
      delivery.busySkipped++;
      return;
    }
    const token = leases.get(fixture.id);
    if (output.allowed && !output.allowed(fixture.id)) {
      retireFixture(fixture.id, "music_output_permission_changed");
      const release = output.ownership
        .release(token)
        .catch(() => {
          failed++;
        })
        .finally(() => writing.delete(fixture.id));
      writing.set(fixture.id, release);
      return;
    }
    if (!output.ownership.has(token)) {
      retireFixture(fixture.id);
      return;
    }
    const config = fixtureSettings(mapper.settings(), fixture, groups);
    const targetBrightness = Math.min(
      config.maximumBrightness,
      frame.entranceTargetBrightness ?? frame.brightness,
    );
    const falling = delivery.lastBrightness !== null && frame.brightness < delivery.lastBrightness;
    const baseline = baselines.get(fixture.id);
    const directSegments =
      fixture.wizResponse === "impact" && fixture.stripCapabilities?.segments > 1;
    const strip =
      fixture.brand === "wiz" &&
      fixture.raveBehavior === "reactive" &&
      (fixture.stripEffects || directSegments) &&
      (frame.entranceMix === undefined || frame.entranceMix >= 1)
        ? stripState({
            frame,
            config,
            options: { ...fixture.stripEffects, visibleSegments: fixture.visibleSegments },
            directSegments,
            capabilities: fixture.stripCapabilities,
            baseline,
            elapsed: at - admittedAt.get(fixture.id),
            at,
          })
        : null;
    let native =
      frame.sceneNative ||
      strip ||
      (fixture.brand === "hue"
        ? createHueStateFromRgb(frame.rgb, {
            brightness: Math.round((targetBrightness * 254) / 100),
            // Only falling Pulse targets get the optional native glide.
            // Rising accents remain immediate; no brand-sync delay is added.
            transitiontime:
              config.interpretation === "musical" &&
              config.behaviors.loudnessBrightness &&
              !config.behaviors.steadyBrightness
                ? 0
                : falling && config.behaviors.hueGlideMs > 0
                  ? Math.round(config.behaviors.hueGlideMs / 100)
                  : 0,
          })
        : createWizStateFromRgb(frame.rgb, { dimming: targetBrightness }));
    if (frame.entranceMix !== undefined && baselines.has(fixture.id)) {
      const initial = { ...baselines.get(fixture.id) };
      const key = fixture.brand === "hue" ? "bri" : "dimming";
      const scale = fixture.brand === "hue" ? 2.54 : 1;
      initial[key] = Math.min(
        Number.isFinite(initial[key]) ? initial[key] : config.minimumBrightness * scale,
        config.maximumBrightness * scale,
      );
      native = require("../../src/domains/fixtures/fixture-output-transition").interpolate(
        initial,
        native,
        frame.entranceMix,
      );
    }
    if (fixture.roomGroup) {
      const hue = fixture.brand === "hue";
      const key = hue ? "bri" : "dimming";
      if (Number.isFinite(native[key]))
        native[key] = Math.min(
          native[key],
          Math.floor(config.maximumBrightness * (hue ? 2.54 : 1)),
        );
    }
    if (fixture.entertainmentActive) {
      native.__entertainment = true;
      // Keep the mapped RGB through streaming; an xy round trip normalizes
      // lightness and can alter the same color sent directly to WiZ.
      if (!frame.sceneNative && (frame.entranceMix === undefined || frame.entranceMix >= 1))
        native.__rgb = { ...frame.rgb };
    } else if (fixture.hueRestFallback) native.__forceRest = true;
    const task = Promise.resolve()
      .then(() => {
        if (closed) return;
        delivery.attempted++;
        const scale = fixture.brand === "hue" ? 2.54 : 1;
        const atLimit =
          frame.brightness <= Math.ceil(config.minimumBrightness * scale) / scale ||
          frame.brightness >= Math.floor(config.maximumBrightness * scale) / scale;
        return output.ownership.write(token, native, {
          sampledAt: frame.sampledAt,
          realtime: reactive(fixture) && (fixture.brand === "wiz" || fixture.brand === "govee"),
          // Always reach an exact configured endpoint, even if the final step
          // is smaller than the normal hold threshold.
          holdUnchanged: !atLimit || frame.brightness === delivery.lastBrightness,
        });
      })
      .then((result) => {
        if (!result) return;
        if (result.sent === 1 || result.held) {
          lastEnergyAt.set(fixture.id, frame.sampledAt);
          if (lanMode(fixture) !== "balanced") lanResponse.delivered(fixture.id, frame, now());
          if (strip) stripFrames.set(fixture.id, displayZones(native));
          else stripFrames.delete(fixture.id);
        }
        if (result.sent === 1) {
          lastSentAt.set(fixture.id, now());
          delivery.lastCommand = {
            atMs: Math.max(0, at - startedAt),
            // Transport markers authorize adapter behavior; they are not part of
            // the public, contract-validated native light-state diagnostics.
            state: Object.fromEntries(
              Object.entries(structuredClone(native)).filter(([key]) => !key.startsWith("__")),
            ),
          };
          delivery.lastBrightness = frame.brightness;
          delivery.completed++;
          if (result.refreshed) delivery.refreshed++;
          delivery.lastLatencyMs = Math.max(0, now() - at);
          delivery.times.push(now());
          if (delivery.times.length > 64) delivery.times.shift();
        } else if (result.held) delivery.held++;
        else delivery.suppressed++;
      })
      .catch(async (error) => {
        // Isolate an offline fixture. Do not stall another brand or silently
        // reacquire a manual takeover; a new explicit session is required.
        if (error.code === "fixture_lease_expired_or_replaced") {
          retireFixture(fixture.id);
          return;
        }
        failed++;
        delivery.failed++;
        retireFixture(fixture.id, "music_fixture_output_failed");
        try {
          const result = await output.ownership.release(token);
          if (result.failed) restoreFailed();
        } catch {
          restoreFailed();
        }
      })
      .catch(() => {
        failed++;
      })
      .finally(() => {
        writing.delete(fixture.id);
        if (!closed && sampledAt > frame.sampledAt) tick();
      });
    writing.set(fixture.id, task);
  }
  function tick() {
    if (closed) return;
    try {
      const at = now();
      if (lastUsableAt === null && at - startedAt > 7500) {
        void stop("music_startup_timeout", true);
        return;
      }
      if (sampledAt === null) {
        if (at - startedAt > 7500) void stop("music_startup_timeout", true);
        return;
      }
      if (at - sampledAt > 250) {
        void stop("music_source_stale", true);
        return;
      }
      if (output && state === "preheating") return;
      const config = mapper.settings();
      const inspection = mapper.inspect(at);
      requestedHz = config.outputHz;
      if (Number.isFinite(inspection.metrics?.attackAt))
        fastLanUntil = inspection.metrics.attackAt + 420;
      targetHz = cadence.rate(config, inspection, at);
      const openingStart = output ? Math.min(...admittedAt.values()) : startedAt;
      if (
        transitionPlan.openingStyle &&
        at - openingStart < transitionPlan.openingMs &&
        selected.some((fixture) => !fixture.raveBehavior || fixture.raveBehavior === "reactive")
      )
        targetHz = config.outputHz;
      const previewDue = lastOutputAt === null || at - lastOutputAt >= 1000 / targetHz;
      const writeDue =
        output &&
        state === "running" &&
        selected.some(
          (fixture) =>
            leases.has(fixture.id) &&
            !writing.has(fixture.id) &&
            at - (lastSentAt.get(fixture.id) ?? -Infinity) >= 1000 / fixtureRate(fixture),
        );
      if (!previewDue && !writeDue) return;
      const rendered = selected.map((f) => {
        const limits = fixtureSettings(config, f, groups);
        // Each fixture retains a new measured attack until its own output slot.
        // A faster WiZ slot cannot consume a slower Hue fixture's attack. Bound
        // retention so a stalled writer never replays a stale onset backlog.
        const retainedSince = output
          ? Math.max(lastSentAt.get(f.id) ?? startedAt - 1, at - cadence.retentionMs(f, targetHz))
          : (lastOutputAt ?? startedAt - 1);
        const energySince = output
          ? Math.max(
              lastEnergyAt.get(f.id) ?? startedAt - 1,
              at - Math.min(250, cadence.retentionMs(f, targetHz)),
            )
          : (lastOutputAt ?? startedAt - 1);
        const mode = lanMode(f);
        const directLan = mode !== "balanced";
        let frame = mapper.render(at, {
          ...f,
          onsetSince: retainedSince,
          energySince,
          directWiz: directLan,
          wizTiming: directLan || (f.brand === "wiz" && reactive(f)),
          wizPaletteOffset: f.wizResponse === "impact" ? (wizSlots.get(f.id) ?? 0) : 0,
        });
        if (!frame) return frame;
        if (directLan)
          frame = lanResponse.render(f.id, frame, limits, {
            at,
            mode,
            maximumBeatAgeMs: Math.min(450, Math.max(220, 1000 / fixtureRate(f) + 65)),
          });
        if (!output)
          return opening(
            motion.render(f.id || f.position, frame, at, limits, directLan),
            f,
            limits,
            at - startedAt,
            undefined,
            transitionPlan,
          );
        if (f.raveBehavior && f.raveBehavior !== "reactive") {
          if (!baselines.has(f.id)) return frame;
          frame = sceneFrame(f, frame, limits, baselines.get(f.id), at - admittedAt.get(f.id));
          if (frame.sceneNative) return frame;
        }
        if (f.raveBehavior === "reactive")
          frame = motion.render(f.id, frame, at, limits, directLan);
        frame = opening(
          frame,
          f,
          limits,
          at - (admittedAt.get(f.id) ?? startedAt),
          baselines.get(f.id),
          transitionPlan,
        );
        const scale = f.brand === "hue" ? 254 / 100 : 1;
        const units = Math.min(
          Math.floor(limits.maximumBrightness * scale),
          Math.max(
            Math.ceil(
              (f.raveBehavior === "steady"
                ? f.brand === "wiz"
                  ? 10
                  : 1
                : limits.minimumBrightness) * scale,
            ),
            Math.round(frame.brightness * scale),
          ),
        );
        return { ...frame, brightness: units / scale };
      });
      if (rendered.some((f) => !f)) {
        if (leases.size && at - lastUsableAt > 250) void stop("music_analysis_unavailable", true);
        return;
      }
      if (previewDue) {
        frames++;
        lastOutputAt = at;
        if (!output)
          selected.forEach((f, i) => {
            if (lanMode(f) !== "balanced") lanResponse.delivered(f.id, rendered[i], at);
          });
        lastPreview = {
          sequence: frames,
          preset: mapper.preset(),
          frames: rendered.map((f) => ({
            role: f.role,
            rgb: f.rgb,
            brightness: f.brightness,
            quiet: f.quiet,
          })),
        };
        const callback = onFrame(structuredClone(lastPreview));
        if (callback && typeof callback.then === "function") {
          Promise.resolve(callback).catch(() => {});
          throw fault("music_preview_callback_must_be_sync");
        }
      }
      if (output && state === "running") {
        selected.forEach((f, i) => dispatch(f, rendered[i]));
        if (!leases.size) void stop("music_ownership_lost");
      }
    } catch (error) {
      void stop(error.code || "music_render_failed", true);
    }
  }
  function snapshot() {
    const capture = probe?.snapshot();
    const usable =
      !closed &&
      capture?.freshness?.verified &&
      !capture.freshness.stale &&
      capture.freshness.maxAgeMs <= 250;
    const rms = usable ? capture.lastLevel?.rms : null;
    const start = output ? Math.min(...admittedAt.values()) : startedAt;
    const phase =
      state === "stopping" && endingAt !== null
        ? "ending"
        : ["running", "preview"].includes(state) &&
            transitionPlan.openingStyle &&
            selected.some((f) => !f.raveBehavior || f.raveBehavior === "reactive") &&
            now() - start < transitionPlan.openingMs
          ? "opening"
          : "none";
    return {
      state,
      reason,
      output: output ? "broker" : "preview",
      frames,
      failedOperations: failed,
      pausedFixtures: paused,
      ownedFixtures: leases.size,
      transition: {
        phase,
        openingStyle: transitionPlan.openingStyle,
        endingStyle: transitionPlan.endingStyle,
        progress:
          phase === "none"
            ? 1
            : Math.max(
                0,
                Math.min(
                  1,
                  (now() - (phase === "ending" ? endingAt : start)) /
                    (phase === "ending" ? transitionPlan.endingMs : transitionPlan.openingMs),
                ),
              ),
      },
      outputCadence: {
        mode: mapper.settings().outputRateMode,
        requestedHz: mapper.settings().outputHz,
        targetHz,
        busySkipped,
        fixtureHz: selected.map((f) => ({
          role: f.role,
          brand: f.brand || "preview",
          hz: fixtureRate(f),
          delivery: (() => {
            const d = deliveries.get(f.id),
              at = closed ? (d.times.at(-1) ?? now()) : now();
            const times = d.times.filter((t) => at - t <= 2000);
            return {
              attempted: d.attempted,
              completed: d.completed,
              held: d.held,
              refreshed: d.refreshed,
              suppressed: d.suppressed,
              failed: d.failed,
              busySkipped: d.busySkipped,
              completedHz:
                times.length > 1 && times.at(-1) > times[0]
                  ? ((times.length - 1) * 1000) / (times.at(-1) - times[0])
                  : 0,
              lastLatencyMs: d.lastLatencyMs,
              lastCommand: structuredClone(d.lastCommand),
            };
          })(),
        })),
      },
      lastPreview: structuredClone(lastPreview),
      inputDb:
        Number.isFinite(rms) && rms > 0 ? Math.max(-120, Math.min(18, 20 * Math.log10(rms))) : null,
    };
  }
  return Object.freeze({
    start(explicitProbe) {
      if (state !== "idle" || closed) throw fault("music_session_already_started");
      if (
        !explicitProbe?.events?.on ||
        !explicitProbe.done?.then ||
        typeof explicitProbe.stop !== "function"
      )
        throw fault("invalid_music_capture");
      generation = explicitProbe.snapshot()?.generation;
      if (typeof generation !== "string" || !/^[0-9a-f]{16,64}$/.test(generation))
        throw fault("invalid_music_generation");
      probe = explicitProbe;
      startedAt = now();
      state = "waiting";
      probe.events.on("update", update);
      probe.done.then(
        () => {
          void stop("capture_ended");
        },
        (error) => {
          void stop(
            /^[a-z_]{1,80}$/.test(error?.code || "") ? error.code : "music_capture_failed",
            true,
          );
        },
      );
      arm();
      return snapshot();
    },
    setContrast(ids, percent) {
      if (closed) throw fault("music_session_closed");
      if (!Number.isInteger(percent) || percent < 0 || percent > 100)
        throw fault("invalid_music_fixture_selection");
      for (const f of selected)
        if (
          (!f.raveBehavior || f.raveBehavior === "reactive") &&
          (ids === null || ids.includes(f.contrastSourceId || f.id))
        )
          f.outOfSync = percent;
    },
    setVariation(id, artistic) {
      if (closed || state !== "running" || id === variationId) return false;
      if (!id) mapper = baseMapper;
      else {
        const config = validateSettings({ ...baseMapper.settings(), ...artistic });
        outputSettings(config);
        const nextMapper = renderMapper(makeMapper(config, selected, null), selected);
        if (lastLevel && now() - sampledAt <= 250) nextMapper.update(lastLevel, sampledAt);
        mapper = nextMapper;
      }
      variationId = id;
      variationArt = id ? artistic : null;
      return true;
    },
    setWizOptions(id, options) {
      if (closed) return;
      const fixture = selected.find((f) => f.brand === "wiz" && f.id === id);
      if (!fixture) return;
      if (options.wizResponse !== undefined && options.wizResponse !== fixture.wizResponse)
        lanResponse.reset(id);
      Object.assign(fixture, options);
    },
    wizFrames: () =>
      !closed
        ? [...stripFrames].filter(([id]) => leases.has(id)).map(([id, zones]) => ({ id, zones }))
        : [],
    stop,
    done,
    snapshot,
    inspect: () =>
      closed
        ? null
        : {
            ...mapper.inspect(now()),
            outputCadence: snapshot().outputCadence,
            assignments: selected.map(
              ({
                id,
                role,
                position,
                raveBehavior,
                sceneBrightness,
                sceneFadeMs,
                colorSlot,
                outOfSync = 0,
                assignedEffect,
                assignedPalette,
              }) => ({
                id,
                role,
                position,
                raveBehavior,
                sceneBrightness,
                sceneFadeMs,
                colorSlot,
                outOfSync,
                ...(assignedEffect ? { assignedEffect } : {}),
                ...(assignedPalette ? { assignedPalette: [...assignedPalette] } : {}),
              }),
            ),
          },
    validate(input) {
      const config = validateSettings(input);
      outputSettings(config);
      return config;
    },
    tick,
    configure(input) {
      if (closed) throw fault("music_session_closed");
      const config = validateSettings(input);
      outputSettings(config);
      const inspection = baseMapper.inspect(now()),
        scenario = inspection.scenario;
      const choiceBlocked = Object.entries(inspection.recipe || {}).some(
        ([axis, value]) =>
          typeof value === "string" &&
          config.recipeOptions[axis]?.mode !== "configured" &&
          config.recipeOptions[axis] &&
          !config.recipeOptions[axis].allowed.includes(value),
      );
      const fixtureBlocked = selected.some(
        (f) =>
          (f.assignedEffect &&
            config.recipeOptions.effect &&
            config.recipeOptions.effect.mode !== "configured" &&
            !config.recipeOptions.effect.allowed.includes(f.assignedEffect)) ||
          (f.raveBehavior === "reactive" &&
            config.recipeOptions.role &&
            config.recipeOptions.role.mode !== "configured" &&
            !config.recipeOptions.role.allowed.includes(f.role)) ||
          (output?.kind === "effect" &&
            (!routed.find((r) => r.id === f.id)?.raveBehavior ||
              routed.find((r) => r.id === f.id)?.raveBehavior === "reactive") &&
            config.recipeOptions.task &&
            config.recipeOptions.task.mode !== "configured" &&
            !config.recipeOptions.task.allowed.includes(f.raveBehavior)),
      );
      if (
        inspection.recipeLocked &&
        ((scenario && !Object.values(config.scenarioWeights).some((v) => v > 0)) ||
          (scenario && config.scenarioWeights[scenario.id] === 0) ||
          choiceBlocked ||
          fixtureBlocked ||
          inspection.layers.some((layer) => layer.selected && config.behaviors[layer.id] === false))
      )
        void stop("music_scenario_disabled");
      const result = baseMapper.configure(config);
      if (variationArt) mapper.configure(validateSettings({ ...result, ...variationArt }));
      return result;
    },
  });
};
module.exports.CADENCE_MS = CADENCE_MS;
