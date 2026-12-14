const { randomUUID } = require("node:crypto");
const model = require("../../../public/core/room-animation-model");
const { readJsonFileWithMetadata, writeJsonFile } = require("../../shared/fs/json-file-store");
const { isStrip, stripState } = require("../../../integrations/music-to-light/wiz-strip.cjs");
const { frameState, makeTarget, stripCapacity } = require("./room-animation-output");
const { nextDeadline } = require("../twitch/fixture-effect-dispatch");
const fault = (code) => Object.assign(Error(code), { code });
const empty = { version: 1, revision: 0, animations: [] };

module.exports = function createRoomAnimations({
  storePath,
  registry,
  ownership,
  wiz,
  adapters = {},
  layout,
  lab,
  playbackKind = "ambient",
  playbackOwner = "room-animation",
  inheritedGeometry,
}) {
  const stored = storePath ? readJsonFileWithMetadata(storePath, empty).value : empty;
  let state = empty;
  let latestStart = 0;
  const beginPlayback = () => ownership.beginPlayback?.();
  try {
    if (
      stored.version === 1 &&
      Number.isSafeInteger(stored.revision) &&
      stored.revision >= 0 &&
      Array.isArray(stored.animations) &&
      stored.animations.length <= 48
    ) {
      const seen = new Set();
      const animations = stored.animations.map(({ id, animation, viewerName }) => {
        if (typeof id !== "string" || !/^[a-f\d-]{36}$/.test(id) || seen.has(id))
          throw fault("invalid_room_animation");
        seen.add(id);
        return {
          id,
          animation: model.normalize(animation),
          ...(typeof viewerName === "string" && viewerName.length <= 72 && { viewerName }),
        };
      });
      state = { version: 1, revision: stored.revision, animations };
    }
  } catch {
    state = empty;
  }
  let playing = null,
    closed = false,
    reason = null;
  let legacyGeometry = inheritedGeometry || (() => ({}));
  function geometryFor(id, position = layout.placement?.(id)) {
    const stored = legacyGeometry(id) ?? {};
    return {
      segments: (position?.stripSegments ?? stored.segments) || undefined,
      sceneId: position?.stripSceneId ?? stored.sceneId ?? 258,
    };
  }
  const detections = new Map();
  async function probe(fixture, force = false) {
    const key = fixture.brand + ":" + fixture.id + ":" + fixture.ip;
    const stored = detections.get(key);
    if (stored?.expires > Date.now() && (!force || stored.pending)) return stored.value;
    if (detections.size >= 256) detections.clear();
    const record = {
      expires: Date.now() + 120000,
      pending: true,
      value: Promise.resolve()
        .then(() =>
          adapters[fixture.brand]?.probeAddressable
            ? adapters[fixture.brand].probeAddressable(fixture)
            : fixture.brand === "wiz"
              ? wiz?.probeSegments?.(fixture)
              : null,
        )
        .catch(() => null),
    };
    detections.set(key, record);
    const capability = await record.value;
    record.pending = false;
    record.expires = Date.now() + (capability?.units || capability?.segments > 1 ? 120000 : 5000);
    return capability;
  }
  async function segments(input) {
    const fixture = registry.listConfigured().find(({ id }) => id === input?.id);
    if (!fixture) throw fault("room_animation_fixture_unavailable");
    const result = await probe(fixture, input.refresh === true);
    const perPixel = result?.kind === "pixel";
    const detected = result?.units || (result?.segments > 1 ? result.segments : 0);
    const geometry = geometryFor(fixture.id);
    const transport = detected ? result?.units || geometry.segments || detected : 0;
    const pilot =
      fixture.brand === "wiz" && input.refresh === true
        ? await wiz?.probeDevice?.(fixture, { timeoutMs: 1500, forRestore: true })
        : null;
    return {
      id: fixture.id,
      detected,
      transport,
      unit: detected ? (perPixel ? "pixel" : "segment") : null,
      addressable: detected > 0,
      supported: Boolean(fixture.brand === "wiz" || adapters[fixture.brand]?.probeAddressable),
      ...(result?.overLimit && { overLimit: result.overLimit }),
      configuredSegments: geometry.segments || 0,
      sceneId: geometry.sceneId,
      reachable: Boolean(result?.reachable || pilot?.reachable || detected),
      ...(pilot && {
        stateReadable: pilot.ok === true && !!pilot.state,
        sceneInUse: pilot.state?.sceneId === geometry.sceneId,
      }),
    };
  }

  function status() {
    const fixtures =
      playing?.targets.map((target) => ({
        id: target.fixture.id,
        segments: target.segments,
      })) || [];
    return {
      active: !!playing,
      starting: !!playing && playing.started === undefined,
      name: playing?.animation.name || null,
      effectId: playing?.program?.id || null,
      effectOptions: playing?.program?.settings ?? null,
      animationId: playing?.animationId ?? null,
      playbackId: playing?.playbackId ?? null,
      tuning: playing?.tuning ?? null,
      timeline:
        playing?.liveDraft && playing.started !== undefined && !playing.stopping
          ? {
              elapsed: Math.max(0, playhead(playing, performance.now())),
              length: playing.animation.length,
              loop: playing.animation.loop,
              speed: playing.tuning.speed,
            }
          : null,
      fixtures,
      ...(playing?.started !== undefined &&
        reason && {
          unavailableFixtureIds: playing.plannedIds.filter(
            (id) => !fixtures.some((row) => row.id === id),
          ),
        }),
      reason,
    };
  }
  function snapshot() {
    return { ...state, playback: status() };
  }
  function persist(animations) {
    const next = { version: 1, revision: state.revision + 1, animations };
    writeJsonFile(storePath, next, { mode: 0o600 });
    state = next;
  }
  function save(input) {
    if (input?.revision !== state.revision) throw fault("room_animation_conflict");
    const animation = model.normalize(input.animation);
    const id = input.id || randomUUID();
    const exists = state.animations.some((item) => item.id === id);
    if ((input.id && !exists) || (!exists && state.animations.length >= 48))
      throw fault("room_animation_library_limit");
    persist(
      exists
        ? state.animations.map((item) =>
            item.id === id
              ? { id, animation, viewerName: item.viewerName || item.animation.name }
              : item,
          )
        : [...state.animations, { id, animation }],
    );
    return { ...snapshot(), id };
  }
  function remove(input) {
    if (input?.revision !== state.revision) throw fault("room_animation_conflict");
    const animations = state.animations.filter(({ id }) => id !== input.id);
    if (animations.length === state.animations.length) throw fault("room_animation_not_found");
    persist(animations);
    return snapshot();
  }

  function stop() {
    const run = playing;
    if (!run) return Promise.resolve(status());
    if (run.stopTask) return run.stopTask;
    run.stopping = true;
    clearTimeout(run.timer);
    run.stopTask = (async () => {
      await run.prepare?.catch(() => {});
      await Promise.allSettled(run.writes);
      const results = await Promise.allSettled(
        run.targets.map(({ token }) => ownership.release(token)),
      );
      if (results.some((result) => result.status === "rejected" || result.value?.failed))
        reason = "room_animation_restore_failed";
      playing = null;
      run.onFinished?.(run.admittedIds);
      return status();
    })();
    return run.stopTask;
  }

  function arm(run) {
    if (run.stopping) return;
    clearTimeout(run.timer);
    const deadline = Math.min(
      run.endsAt,
      ...run.targets.filter((target) => !target.writing).map((target) => target.nextAt),
    );
    if (!Number.isFinite(deadline)) return;
    run.timer = setTimeout(
      () => dispatch(run),
      Math.max(1, Math.ceil(deadline - performance.now())),
    );
    run.timer.unref?.();
  }
  async function releaseFixtures(ids) {
    const run = playing;
    if (!run || run.stopping) return [];
    const activeIds =
      run.started === undefined
        ? run.plannedIds.filter((id) => !run.blocked.has(id))
        : run.targets.map(({ fixture }) => fixture.id);
    const selected = activeIds.filter((id) => ids.includes(id));
    if (!selected.length) return selected;
    if (selected.length === activeIds.length) {
      await stop();
      return selected;
    }
    for (const id of selected) run.blocked.add(id);
    const releasing = run.targets.filter(({ fixture }) => run.blocked.has(fixture.id));
    run.targets = run.targets.filter(({ fixture }) => !run.blocked.has(fixture.id));
    const ended = run.admittedIds.filter((id) => selected.includes(id));
    run.admittedIds = run.admittedIds.filter((id) => !run.blocked.has(id));
    const settlements = await Promise.allSettled(
      releasing.map(({ token }) => ownership.release(token)),
    );
    if (settlements.some((result) => result.status === "rejected" || result.value?.failed))
      reason = "room_animation_restore_failed";
    run.onFinished?.(ended);
    return selected;
  }
  function dispatch(run) {
    if (run.stopping) return;
    void tick(run).catch(() => {
      reason ||= "room_animation_output_failed";
      void stop();
    });
    arm(run);
  }
  function playhead(run, at) {
    return run.offset + ((at - run.anchor) * run.tuning.speed) / 100000;
  }
  function updateEnd(run) {
    if (run.program?.settings) {
      const seconds = run.program.settings.seconds || Infinity;
      run.endsAt = Math.min(run.wallEnd, run.started + 1000 * seconds);
      return;
    }
    run.endsAt = Math.min(
      run.wallEnd,
      run.animation.loop
        ? Infinity
        : run.anchor + ((run.animation.length - run.offset) * 100000) / run.tuning.speed,
    );
  }
  function adjust(input) {
    const run = playing;
    if (!run || run.program || run.playbackId !== input?.playbackId || run.stopping)
      throw fault("room_animation_playback_changed");
    const tuning = model.tuning(input.options, run.tuning);
    const draft = input.animation && run.liveDraft ? model.normalize(input.animation) : null;
    const render = draft && model.prepare(draft);
    if (run.started !== undefined) {
      const at = performance.now();
      run.offset = playhead(run, at);
      if (
        draft &&
        run.animation.loop &&
        (draft.loop !== run.animation.loop || draft.length !== run.animation.length)
      )
        run.offset %= run.animation.length;
      run.anchor = at;
    }
    if (draft) {
      run.animation = { ...draft, targets: run.animation.targets };
      run.render = render;
      run.glideHue =
        !model.activeSteps(draft).length &&
        !draft.layers.some((layer) => layer.type === "keyframes" && layer.interpolation === "step");
    }
    run.tuning = tuning;
    if (run.started !== undefined) {
      updateEnd(run);
      arm(run);
    }
    return status();
  }
  function adjustEffect(input) {
    const run = playing;
    if (!run?.program?.adjust || run.playbackId !== input?.playbackId || run.stopping)
      throw fault("room_animation_playback_changed");
    const started = run.started !== undefined;
    run.program.adjust(input.options, started ? playhead(run, performance.now()) : 0);
    if (started) {
      updateEnd(run);
      arm(run);
    }
    return status();
  }
  async function tick(run) {
    const at = performance.now();
    const elapsed = playhead(run, at);
    run.targets = run.targets.filter(({ token }) => ownership.has(token));
    if (!run.targets.length || at >= run.endsAt) {
      queueMicrotask(() => void stop());
      return;
    }
    const limit = lab.settings().brightnessLimit;
    const writes = [];
    for (const target of run.targets) {
      if (target.writing || at < target.nextAt) continue;
      target.nextAt = nextDeadline({ startedAt: run.started }, at, target.cadence);
      target.writing = true;
      const task = writeFrame(run, target, elapsed, limit).finally(() => {
        target.writing = false;
        run.writes.delete(task);
        arm(run);
      });
      run.writes.add(task);
      writes.push(task);
    }
    await Promise.all(writes);
  }
  async function writeFrame(run, target, elapsed, limit) {
    if (lab.isExcluded(target.fixture.id)) {
      await ownership.release(target.token);
      return;
    }
    try {
      const output = run.program
        ? run.program.frame(target, elapsed, limit, layout)
        : frameState(run, target, elapsed, limit);
      if (target.hueTransition && run.glideHue && output.on !== false)
        output.transitiontime = target.hueTransition;
      const result = await ownership.write(target.token, output, {
        realtime: target.fixture.brand !== "hue",
        holdUnchanged: true,
        exactFrames: true,
      });
      if (
        (run.program?.requiresSegments || (run.confirm && !target.confirmed)) &&
        (result.suspended || result.suppressed)
      )
        throw fault(
          run.program?.requiresSegments ? "room_animation_strip_busy" : "room_animation_superseded",
        );
      target.confirmed = true;
    } catch (error) {
      reason = ["room_animation_strip_busy", "room_animation_superseded"].includes(error.code)
        ? error.code
        : "room_animation_fixture_unavailable";
      await ownership.release(target.token);
      if (run.program?.requiresSegments) throw fault(reason);
    }
  }

  async function start(input, program = null, onFinished, playbackOrder = beginPlayback()) {
    if (closed || (playing && playbackOrder === null)) throw fault("room_animation_busy");
    const animation = model.normalize(input?.animation);
    const previewSeconds = input.previewSeconds ?? Infinity;
    if (
      previewSeconds !== Infinity &&
      (!Number.isInteger(previewSeconds) || previewSeconds < 1 || previewSeconds > 60)
    )
      throw fault("invalid_room_animation_duration");
    const limitSeconds = input.limitSeconds ?? Infinity;
    if (limitSeconds !== Infinity && (!Number.isFinite(limitSeconds) || limitSeconds <= 0))
      throw fault("invalid_room_animation_duration");
    const configured = registry.listConfigured();
    const steps = model.activeSteps(animation);
    const layers = model.activeLayers(animation);
    const plan = model.targetPlan(animation);
    const fixtures = configured.filter(
      (fixture) => plan.targets.includes(fixture.id) && !lab.isExcluded(fixture.id),
    );
    if (!fixtures.length) throw fault("room_animation_targets_required");
    const attempt = ++latestStart;
    if (playing) await stop();
    if (attempt !== latestStart || closed) throw fault("room_animation_superseded");
    const saved = layout.snapshot().placements;
    const supplied = input.placements || {};
    const placementFor = (id) => {
      const position = supplied[id];
      return [position?.x, position?.y, position?.z].every(
        (v) => Number.isFinite(v) && v >= 0 && v <= 1,
      )
        ? {
            x: position.x,
            y: position.y,
            z: position.z,
            rotation: Number.isFinite(position.rotation) ? position.rotation : 0,
            ...(Number.isFinite(position.length) &&
              position.length >= 0.04 &&
              position.length <= 1.65 && { length: position.length }),
            ...(Number.isFinite(position.tilt) &&
              Math.abs(position.tilt) <= 90 && { tilt: position.tilt }),
            ...(Number.isInteger(position.visibleSegments) &&
              position.visibleSegments >= 1 &&
              position.visibleSegments <= model.maxStripUnits && {
                visibleSegments: position.visibleSegments,
              }),
            ...(Number.isInteger(position.unitsPerColor) &&
              position.unitsPerColor > 1 && {
                unitsPerColor: Math.min(model.maxStripUnits, position.unitsPerColor),
              }),
            ...(Number.isInteger(position.stripSegments) && {
              stripSegments: position.stripSegments,
            }),
            ...(Number.isInteger(position.stripSceneId) && { stripSceneId: position.stripSceneId }),
            kind: position.kind === "strip" ? "strip" : "point",
          }
        : saved[id];
    };
    const run = {
      animation,
      animationId: input.animationId ?? null,
      confirm: input.confirm === true,
      liveDraft: input.liveDraft === true,
      playbackId: randomUUID(),
      tuning: model.tuning(input.options ?? animation.playback),
      offset: 0,
      onFinished,
      admittedIds: [],
      plannedIds: fixtures.map(({ id }) => id),
      blocked: new Set(),
      program,
      render: model.prepare(animation),
      targets: [],
      writes: new Set(),
      glideHue: program
        ? !program.requiresSegments
        : !steps.length &&
          !layers.some((layer) => layer.type === "keyframes" && layer.interpolation === "step"),
    };
    playing = run;
    reason = null;
    const hueCount = fixtures.filter(({ brand }) => brand === "hue").length;
    run.prepare = (async () => {
      await Promise.allSettled(
        fixtures.map(async (fixture, index) => {
          const position = placementFor(fixture.id);
          const requiredIndex = plan.requiredIndex(fixture.id);
          const capability =
            adapters[fixture.brand]?.probeAddressable ||
            (fixture.brand === "wiz" &&
              (isStrip(fixture) || position?.kind === "strip" || requiredIndex))
              ? await probe(fixture)
              : null;
          if (run.stopping || run.blocked.has(fixture.id)) return;
          const geometry = geometryFor(fixture.id, position);
          if (program?.requiresSegments || requiredIndex) {
            const capacity = stripCapacity(position, capability, geometry);
            if (!capacity.addressable || requiredIndex > capacity.segments) {
              reason ||= "room_animation_segment_unavailable";
              return;
            }
          }
          let lease;
          try {
            lease = await ownership.acquire({
              fixtureId: fixture.id,
              kind: playbackKind,
              owner: playbackOwner,
              playbackOrder,
              confirmTakeover: run.confirm,
              ttlMs: Math.max(2000, hueCount * 125 + 1500),
            });
          } catch (error) {
            if (fixture.brand === "wiz" && error.code === "fixture_baseline_unavailable")
              reason ||= "room_animation_wiz_state_unavailable";
            if (program?.requiresSegments && error.code === "fixture_already_owned")
              reason ||= "room_animation_strip_busy";
            return;
          }
          if (run.blocked.has(fixture.id)) {
            await ownership.release(lease.token);
            return;
          }
          const target = makeTarget(
            fixture,
            position,
            index,
            fixtures.length,
            capability,
            geometry,
            lease,
          );
          if (
            (program?.requiresSegments && !target.zones) ||
            (requiredIndex && (!target.zones || requiredIndex > target.segments))
          ) {
            reason =
              lease.baseline?.sceneId === geometry.sceneId && !target.nativeAddressable
                ? "room_animation_strip_scene_in_use"
                : "room_animation_segment_unavailable";
            await ownership.release(lease.token);
            return;
          }
          const isHue = fixture.brand === "hue";
          const cadence = isHue
            ? hueCount * 125
            : target.zones
              ? 84
              : fixture.brand === "wiz"
                ? 100
                : 125;
          run.targets.push({
            ...target,
            localIndex: index,
            localCount: fixtures.length,
            cadence,
            nextAt: -Infinity,
            hueTransition: isHue ? Math.floor(cadence / 100) : 0,
          });
        }),
      );
      if (!run.stopping && !run.targets.length)
        throw fault(reason || "room_animation_fixtures_unavailable");
      if (run.targets.length < fixtures.length) reason ||= "room_animation_fixture_unavailable";
    })();
    try {
      await run.prepare;
      if (!run.stopping) {
        run.started = performance.now();
        run.admittedIds = run.targets.map(({ fixture }) => fixture.id);
        run.anchor = run.started;
        run.wallEnd = run.started + 1000 * Math.min(previewSeconds, limitSeconds);
        updateEnd(run);
        if (program?.requiresSegments || input.confirm === true) {
          await tick(run);
          run.targets = run.targets.filter(({ token }) => ownership.has(token));
          if (!run.stopping && !run.targets.length)
            throw fault(reason || "room_animation_fixtures_unavailable");
          arm(run);
        } else {
          dispatch(run);
        }
      }
      return status();
    } catch (error) {
      await stop();
      throw error;
    }
  }
  function showStripEnd(input) {
    const id = input?.id;
    const fixture = registry.listConfigured().find((row) => row.id === id && row.brand === "wiz");
    const stripSegments = input?.stripSegments;
    const stripSceneId = input?.stripSceneId;
    if (
      !fixture ||
      !Number.isInteger(stripSegments) ||
      (stripSegments !== 0 && (stripSegments < 2 || stripSegments > 128)) ||
      !Number.isInteger(stripSceneId) ||
      stripSceneId < 256 ||
      stripSceneId > 265
    )
      throw fault("invalid_room_animation_strip_settings");
    const position = layout.placement?.(id) || { x: 0.5, y: 0.5, z: 0.5 };
    const length = 6;
    return start(
      {
        animation: {
          name: "Strip end marker",
          length,
          loop: false,
          targets: [id],
          layers: [model.layer("wash", length)],
        },
        placements: { [id]: { ...position, kind: "strip", stripSegments, stripSceneId } },
      },
      {
        id: "strip-end-marker",
        requiresSegments: true,
        frame(target, elapsed, limit) {
          return stripState({
            options: { sceneId: target.sceneId },
            capabilities: { segments: target.transportSegments },
            config: { minimumBrightness: 10, maximumBrightness: Math.min(limit, 55) },
            calibrate: true,
          });
        },
      },
      undefined,
      null,
    );
  }
  return {
    beginPlayback,
    snapshot,
    save,
    remove,
    start,
    stop,
    releaseFixtures,
    status,
    adjust,
    adjustEffect,
    viewerPlayback: () =>
      createRoomAnimations({
        registry,
        ownership,
        wiz,
        adapters,
        layout,
        lab,
        playbackKind: "effect",
        playbackOwner: "core.viewer-animations",
        inheritedGeometry: (id) => legacyGeometry(id),
      }),
    segments,
    showStripEnd,
    setStripGeometry: (lookup) => {
      legacyGeometry = lookup;
    },
    shutdown: () => {
      closed = true;
      return stop();
    },
  };
};
