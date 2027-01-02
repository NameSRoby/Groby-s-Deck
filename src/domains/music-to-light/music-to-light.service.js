/** Native lighting service. Construction starts no capture or output work.
 * Core's lifecycle drains this owner before its shared fixture broker/transports.
 * Operator preferences are private runtime data. Restoration starts no capture.
 */
const createController = require("../../../integrations/music-to-light/controller.cjs");
const probe = require("../../../integrations/music-to-light/probe.cjs");
const fs = require("node:fs"),
  path = require("node:path");
const { settings } = require("../../../integrations/music-to-light/mapping-settings.cjs");
const {
  isStrip,
  enabled: stripEnabled,
  ambientEnabled,
  musicOptions,
} = require("../../../integrations/music-to-light/wiz-strip.cjs");
const fault = (code) => Object.assign(new Error(code), { code });
const hueFallback = require("../fixtures/hue-stream-fallback");
module.exports = function createMusicToLightService({
  core,
  installed = true,
  controllerOptions = {},
  deckEffectUsers = () => [],
  designPath,
  operatorPath,
  readPlayback,
  observeMusicAutomation,
  musicAutomationOrigin,
} = {}) {
  let saved,
    designRecovered = false;
  if (designPath && fs.existsSync(designPath)) {
    try {
      const stat = fs.lstatSync(designPath);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16384)
        throw Error("invalid_design");
      saved = settings(JSON.parse(fs.readFileSync(designPath, "utf8")));
    } catch {
      designRecovered = true;
    }
  }
  const configuredFixtures = () =>
    core?.fixtureRegistry.listConfigured?.() || core?.fixtureRegistry.getFixtures() || [];
  const fixtures = () =>
    configuredFixtures()
      .filter((f) => f.enabled !== false && ["hue", "wiz", "govee"].includes(f.brand))
      .map((f) => ({
        id: f.id,
        name: String(f.name || f.id).slice(0, 80),
        brand: f.brand,
        enabled: true,
        ...(isStrip(f) && { strip: true }),
      }));
  const probeStrip = async (fixture) =>
    (await core?.wizBridge?.probeSegments?.(fixture)) || { segments: 1, reachable: false };
  const resolveStrip = (id) => {
    const fixture = configuredFixtures().find(
      (row) => row.id === id && row.enabled !== false && isStrip(row),
    );
    if (!fixture) throw fault("music_strip_not_available");
    return fixture;
  };
  function geometry(id, legacy = {}) {
    const placement = core?.lightingLayout?.placement?.(id);
    return {
      segments: (placement?.stripSegments ?? legacy.segments) || undefined,
      sceneId: placement?.stripSceneId ?? legacy.sceneId,
      visibleSegments: placement?.visibleSegments,
    };
  }
  const appSources =
    controllerOptions.probeApi ||
    require("../../../integrations/music-to-light/application-sources.cjs")({ native: probe });
  const savedEffects = require("../../../integrations/music-to-light/saved-effects.cjs")({
    storePath: designPath ? path.join(path.dirname(designPath), "saved-effects.json") : undefined,
  });
  const instance = createController({
    savedEffects,
    referencePath: designPath
      ? path.join(path.dirname(designPath), "music-references.json")
      : undefined,
    ...controllerOptions,
    observeMusicAutomation,
    musicAutomationOrigin,
    persistCalibrationDesign: designPath ? writeDesign : controllerOptions.persistCalibrationDesign,
    designPolicy: require("../../../integrations/music-to-light/direct-brightness-settings.cjs"),
    probeApi: appSources,
    readPlayback: readPlayback || controllerOptions.readPlayback,
    initialSettings:
      controllerOptions.initialSettings ||
      saved ||
      require("../../../integrations/music-to-light/profiles/accepted-color-led-v1.json"),
    output: core
      ? {
          ownership: core.fixtureOutput.ownership,
          planFixtures: (selected) => {
            const configured = configuredFixtures();
            const rest =
              core.hueBridge?.getTelemetry?.()?.transportDesired === "rest" ||
              typeof core.hueBridge?.prepareEntertainment !== "function";
            return selected.map(({ stripEffects, ...fixture }) => {
              const native = configured.find((row) => row.id === fixture.id);
              const { segments, sceneId, visibleSegments } = geometry(fixture.id, stripEffects);
              const effects = musicOptions(stripEffects);
              // Topology belongs to the room layout. Keep the options validated
              // by the music session limited to concrete effect settings.
              delete effects.segments;
              delete effects.sceneId;
              return {
                ...fixture,
                ...(native &&
                  isStrip(native) &&
                  (stripEffects || segments || sceneId || visibleSegments) && {
                    stripEffects: {
                      ...effects,
                      ...(segments && { segments }),
                      ...(sceneId && { sceneId }),
                    },
                    ...(visibleSegments && { visibleSegments }),
                  }),
                entertainmentActive:
                  !rest &&
                  fixture.brand === "hue" &&
                  !!native?.entertainmentAreaId &&
                  /^[a-f\d]{32}$/i.test(native?.clientKey || ""),
              };
            });
          },
          prepare: async (selected, owner) => {
            const configured = configuredFixtures();
            const rows = selected
              .map((f) => configured.find((row) => row.id === f.id))
              .filter(Boolean);
            const stripRows = rows.filter((row) => {
              const route = selected.find((f) => f.id === row.id);
              return isStrip(row) && route.raveBehavior === "reactive";
            });
            const [hue, strips] = await Promise.all([
              core.hueBridge?.prepareEntertainment?.(rows, owner) || { ok: true, activeIds: [] },
              Promise.all(stripRows.map(async (row) => [row.id, await probeStrip(row)])),
            ]);
            const auto = core.hueBridge?.getTelemetry?.()?.transportDesired === "auto";
            const failures = hue.ok
              ? []
              : hue.failures || [
                  {
                    error: hue.error,
                    fixtureIds: selected
                      .filter((row) => row.entertainmentActive)
                      .map(({ id }) => id),
                  },
                ];
            const unavailableIds = [],
              hueRestFallbackIds = new Map();
            for (const { error, fixtureIds } of failures)
              for (const id of fixtureIds)
                if (auto && Object.hasOwn(hueFallback, error))
                  hueRestFallbackIds.set(id, hueFallback[error]);
                else unavailableIds.push(id);
            return {
              ...hue,
              ok: hue.ok || hueRestFallbackIds.size > 0,
              unavailableIds,
              hueRestFallbackIds,
              stripCapabilities: new Map(strips),
            };
          },
          stopTransport: (owner) => core.hueBridge?.stopEntertainment?.(owner),
          resolveFixtures: fixtures,
          isRaveAllowed: core.twitchLightEffects
            ? (id) => {
                const policy = core.twitchLightEffects.snapshot();
                return (
                  policy.enabled &&
                  policy.fixtureIds.includes(id) &&
                  !core.lightingLab?.isExcluded(id)
                );
              }
            : undefined,
          isAutoAllowed: (id) => !core.lightingLab?.isExcluded(id),
        }
      : null,
  });
  // Keep read-only status/design available to explain deselection in the UI.
  // No grants are restored and public mutation methods are blocked below.
  instance.operator.activate();
  const stripBinding = (id) => instance.operator.bindings().fixtures.find((row) => row.id === id);
  function stripGeometry(id) {
    return geometry(id, stripBinding(id)?.stripEffects);
  }
  const stripDesign = () => {
    const design = instance.client.exportDesign();
    const maximumBrightness = Math.min(
      design.maximumBrightness,
      core?.lightingLab?.settings?.().brightnessLimit ?? 100,
    );
    return {
      ...design,
      maximumBrightness,
      minimumBrightness: Math.min(design.minimumBrightness, maximumBrightness),
    };
  };
  const ambient = require("./wiz-strip-ambient")({
    ownership: core?.fixtureOutput.ownership,
    isAllowed: (id) =>
      instance.client.status().permissions.output &&
      !!stripBinding(id) &&
      fixtures().some((f) => f.id === id && f.strip) &&
      !core?.lightingLab?.isExcluded(id),
    getDesign: stripDesign,
  });
  let operatorRecovered = false;
  let pendingBindings = [];
  if (installed && operatorPath && fs.existsSync(operatorPath)) {
    try {
      const stat = fs.lstatSync(operatorPath);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 32768)
        throw Error("invalid_operator_file");
      const value = JSON.parse(fs.readFileSync(operatorPath, "utf8"));
      if (
        value.version !== 1 ||
        Object.keys(value).some(
          (k) => !["version", "source", "sources", "permissions", "fixtures"].includes(k),
        )
      )
        throw Error("invalid_operator_file");
      const source = value.source == null ? null : appSources.remember(value.source);
      if (
        value.sources !== undefined &&
        (!Array.isArray(value.sources) || value.sources.length !== 3)
      )
        throw Error("invalid_operator_file");
      const sources =
        value.sources === undefined
          ? [source, null, null]
          : value.sources.map((row) => (row === null ? null : appSources.remember(row)));
      const restored = {
        permissions: value.permissions,
        source,
        sources,
        fixtures: value.fixtures,
      };
      try {
        instance.operator.restore(restored);
        const activeIds = new Set(instance.operator.bindings().fixtures.map((row) => row.id));
        const savedIds = new Set(
          (core?.fixtureRegistry.getFixtures?.() || []).map((row) => row.id),
        );
        pendingBindings = value.fixtures.filter(
          (row) => savedIds.has(row.id) && !activeIds.has(row.id),
        );
        operatorRecovered = activeIds.size !== value.fixtures.length;
      } catch (error) {
        // A removed/disabled fixture must not discard an independently valid
        // remembered app and its grants. Re-select lights without losing music.
        // Malformed rows/files are different: do not recover grants from them.
        if (
          !Array.isArray(value.fixtures) ||
          !["music_fixture_not_available", "music_output_unavailable"].includes(error.code)
        )
          throw error;
        instance.operator.restore({ ...restored, fixtures: [] });
        operatorRecovered = true;
      }
    } catch {
      operatorRecovered = true;
    }
  }
  // Reconnect only previously selected IDs, without starting capture or changing
  // an active session. A deliberate selection change supersedes pending rows.
  const unsubscribeFixtures = core?.fixtureRegistry.subscribe?.((inventory) => {
    if (!pendingBindings.length) return;
    const savedIds = new Set(inventory.map((row) => row.id));
    pendingBindings = pendingBindings.filter((row) => savedIds.has(row.id));
    const status = instance.client.status();
    if (!["idle", "stopped"].includes(status.state)) return;
    const ready = new Set(fixtures().map((row) => row.id));
    const restored = pendingBindings.filter((row) => ready.has(row.id));
    if (!restored.length) return;
    const bindings = instance.operator.bindings();
    if (!bindings.fixtures.every((row) => ready.has(row.id))) return;
    instance.operator.restore({
      ...bindings,
      permissions: status.permissions,
      fixtures: [...bindings.fixtures, ...restored],
    });
    pendingBindings = pendingBindings.filter((row) => !ready.has(row.id));
    operatorRecovered = pendingBindings.length > 0;
  });
  function saveOperator() {
    if (!operatorPath) return;
    const bindings = instance.operator.bindings();
    const selected = bindings.source ? appSources.describe?.(bindings.source.id) : null;
    const data = {
      version: 1,
      source: selected,
      sources: bindings.sources.map((row) => (row ? appSources.describe?.(row.id) : null)),
      permissions: instance.client.status().permissions,
      fixtures: [...bindings.fixtures, ...pendingBindings],
    };
    fs.mkdirSync(path.dirname(operatorPath), { recursive: true });
    fs.writeFileSync(operatorPath + ".tmp", JSON.stringify(data) + "\n", { mode: 0o600 });
    fs.renameSync(operatorPath + ".tmp", operatorPath);
    operatorRecovered = pendingBindings.length > 0;
  }
  const operatorChange = (method) => async (value) => {
    await instance.operator[method](value);
    if (method === "selectFixtures") pendingBindings = [];
    if (
      (method === "selectFixtures" && !ambient.view().calibrating) ||
      (method === "permissions" && !instance.client.status().permissions.output)
    )
      await ambient.stop();
    try {
      saveOperator();
    } catch {
      throw fault("music_operator_save_failed");
    }
  };
  const captureProfile = (value) => {
    const status = instance.client.status();
    const pipeline = instance.operator.pipeline();
    if (pipeline)
      pipeline.assignments = (pipeline.assignments || []).map((a) => ({
        ...instance.operator.bindings().fixtures.find((f) => f.id === a.id),
        ...a,
      }));
    return savedEffects.draft(value, pipeline, status.session?.transition);
  };
  const library = require("./music-library-runtime")({
    installed,
    instance,
    savedEffects,
    readPlayback: readPlayback || controllerOptions.readPlayback || (async () => null),
    storePath: designPath ? path.join(path.dirname(designPath), "songs.json") : undefined,
    captureProfile,
    observeMusicAutomation,
    brightnessLimit: () => core?.lightingLab?.settings?.().brightnessLimit ?? 100,
  });
  function writeDesign(result) {
    try {
      fs.mkdirSync(path.dirname(designPath), { recursive: true });
      fs.writeFileSync(designPath + ".tmp", JSON.stringify(settings(result)) + "\n", {
        mode: 0o600,
      });
      fs.renameSync(designPath + ".tmp", designPath);
      designRecovered = false;
    } catch {
      throw fault("music_design_save_failed");
    }
  }
  const audition = require("../../../integrations/music-to-light/audition-worker.cjs")();
  function effectUsers(id) {
    if (!/^[a-f0-9]{16}$/.test(id)) throw fault("music_effect_not_found");
    return { songs: library.effectUsers(id), buttons: deckEffectUsers(id) };
  }
  const service = {
    effectUsers: (value) => effectUsers(value.id),
    audition: (input) => audition(input, instance.client.exportDesign()),
    recoverSource: instance.operator.recoverSource,
    testSong: library.testRule,
    retrySong: library.retry,
    calibration: (value) => instance.operator.calibration(value),
    library: library.snapshot,
    songPolicy: library.configure,
    saveSong: library.save,
    deleteSong: library.remove,
    reviewSubmission: library.review,
    viewerSave: library.viewer,
    effects: () => savedEffects.snapshot(),
    startLook: (value) => instance.operator.startLook(value),
    saveEffect: (value) => savedEffects.add(captureProfile(value)),
    renameEffect: (value) => savedEffects.rename(value),
    effectPolicy: (value) => savedEffects.policy(value),
    deleteEffect(id) {
      const users = effectUsers(id);
      if (users.songs.length || users.buttons.length) throw fault("music_effect_referenced");
      return savedEffects.remove(id);
    },
    async call(payload) {
      const styles = payload?.capability === "music.styles.v1";
      const conditional = styles && payload?.method === "configure";
      if (
        !payload ||
        Object.keys(payload).some(
          (k) =>
            !["capability", "method", "payload"].includes(k) &&
            !(conditional && k === "ifDesignRevision"),
        )
      )
        throw fault("invalid_music_request");
      if (payload.capability === "music.session.v1" && payload.method === "stop")
        library.suppress();
      if (
        conditional &&
        Object.hasOwn(payload, "ifDesignRevision") &&
        payload.ifDesignRevision !== instance.operator.designRevision()
      )
        throw fault("music_design_conflict");
      const previous = designPath && conditional ? instance.client.exportDesign() : null;
      // configure mutates synchronously. A later write owns persistence and rollback.
      const operation = instance.client.call(payload.capability, payload.method, payload.payload);
      const revision = instance.operator.designRevision();
      const result = await operation;
      if (previous && revision === instance.operator.designRevision()) {
        try {
          writeDesign(result);
        } catch (error) {
          instance.client.configure(previous);
          throw error;
        }
      }
      // Native enumeration has a larger bound. Reject before broker framing,
      // rather than crash/quarantine a worker on an unusually large catalog.
      if (Buffer.byteLength(JSON.stringify(result), "utf8") > 50000)
        throw fault("music_response_too_large");
      return result;
    },
    view() {
      return {
        installed,
        playbackPriority: core?.lightingLab?.playbackPriority?.(),
        autoRaveEnabled: library.enabled(),
        calibration: instance.operator.referenceStatus?.(),
        status: instance.client.status(),
        rave: instance.operator.raveInfo(),
        activeEffect: instance.operator.activeEffect(),
        design: instance.client.exportDesign(),
        designRevision: instance.operator.designRevision(),
        bindings: instance.operator.bindings(),
        fixtures: fixtures(),
        stripAmbient: ambient.view(),
        stripFrames: instance.operator.wizFrames(),
        captureAvailable: installed && (appSources.available?.() ?? false),
        designRecovered,
        operatorRecovered,
        sourceResolution: appSources.resolution?.() || null,
      };
    },
    permissions: operatorChange("permissions"),
    pipeline: () => instance.operator.pipeline(),
    async stripAmbient(value) {
      if (value?.stop === true) return ambient.stop();
      const fixture = resolveStrip(value?.fixtureId);
      const options = stripBinding(fixture.id)?.stripEffects;
      const calibrate = value?.calibrate === true;
      if (!calibrate && !ambientEnabled(options)) throw fault("music_strip_not_available");
      return ambient.start(
        fixture.id,
        () => ({ ...stripBinding(fixture.id)?.stripEffects, ...stripGeometry(fixture.id) }),
        () => probeStrip(fixture),
        { calibrate },
      );
    },
    stripPreview(value) {
      const fixture = resolveStrip(value?.fixtureId);
      const options = {
        ...musicOptions(stripBinding(fixture.id)?.stripEffects),
        ...stripGeometry(fixture.id),
      };
      if (!stripEnabled(options)) throw fault("music_strip_effect_required");
      const design = stripDesign();
      if (Math.floor(design.maximumBrightness) < 10)
        throw fault("music_brightness_limits_unrepresentable");
      return require("./wiz-strip-preview")(design, options);
    },
    stripGeometry,
    async stripConnection(value) {
      const fixture = resolveStrip(value?.fixtureId);
      const [pilot, model] = await Promise.all([
        core.wizBridge?.probeDevice?.(fixture, { timeoutMs: 2000, forRestore: true }),
        probeStrip(fixture),
      ]);
      const slot = stripGeometry(fixture.id).sceneId ?? 258;
      return {
        reachable: pilot?.reachable === true || model.reachable === true,
        stateReadable: pilot?.ok === true && !!pilot.state,
        modelReadable: model.modelReadable ?? model.reachable === true,
        detectedSegments: model.segments > 1 ? model.segments : null,
        activeSceneConflict: pilot?.state?.sceneId === slot,
      };
    },
    rave: (value, playbackOrder) => instance.operator.rave(value, playbackOrder),
    manualRave(value = {}) {
      const saved = new Set(core?.twitchLightEffects?.snapshot().fixtureIds || []);
      const fixtureIds = (core?.fixtureRegistry.listTwitchBy?.() || [])
        .filter(({ id }) => saved.has(id) && !core.lightingLab?.isExcluded(id))
        .map(({ id }) => id);
      if (!fixtureIds.length) throw fault("music_rave_route_required");
      return instance.operator.rave({
        fixtureIds,
        origin: "manual",
        ...(value?.untilStopped === undefined ? {} : { untilStopped: value.untilStopped }),
        brightnessLimit: core?.lightingLab?.settings?.().brightnessLimit ?? 100,
      });
    },
    checkRave: (value) => instance.operator.checkRave(value),
    stopRave: (ids) => {
      library.suppress();
      return instance.operator.stopRave(ids);
    },
    stopViewerRave: (ids) => {
      if (instance.operator.raveInfo()?.origin === "viewer") return instance.operator.stopRave(ids);
    },
    viewerRaveIds: () =>
      instance.operator.raveInfo()?.origin === "viewer" ? instance.operator.raveIds() : [],
    viewerRaveRouteIds: () =>
      instance.operator.raveInfo()?.origin === "viewer" ? instance.operator.raveRouteIds() : [],
    raveIds: () => instance.operator.raveIds(),
    raveRouteIds: () => instance.operator.raveRouteIds(),
    source: operatorChange("selectSource"),
    sources: operatorChange("selectSources"),
    fixtures: operatorChange("selectFixtures"),
    contrast: operatorChange("contrast"),
    wizOptions: operatorChange("wizOptions"),
    shutdown: async () => {
      unsubscribeFixtures?.();
      await library.shutdown();
      await ambient.shutdown();
      await instance.operator.shutdown();
    },
  };
  if (!installed) {
    const readers = new Set([
      "view",
      "library",
      "effects",
      "pipeline",
      "raveIds",
      "raveRouteIds",
      "viewerRaveIds",
      "viewerRaveRouteIds",
      "stopViewerRave",
      "shutdown",
      "stopRave",
      "stripGeometry",
    ]);
    for (const key of Object.keys(service))
      if (!readers.has(key))
        service[key] = () => {
          throw fault("music_not_installed");
        };
  }
  return Object.freeze(service);
};
