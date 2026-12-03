const model = require("../../../public/core/room-animation-model");
const { isStrip } = require("../../../integrations/music-to-light/wiz-strip.cjs");
const { readJsonFileWithMetadata, writeJsonFile } = require("../../shared/fs/json-file-store");
const renderEffect = require("../twitch/effect-frame");
const { solidState } = require("./room-animation-output");
const { catalog, speeds, animations } = require("./led-effect-catalog");
const { speed: stripSpeeds } = require("../twitch/twitch-strip-effect");

const fault = (code) => Object.assign(Error(code), { code });
function selection(input) {
  if (input?.fixtureIds === undefined) return null;
  const { fixtureIds } = input;
  if (
    !Array.isArray(fixtureIds) ||
    !fixtureIds.length ||
    fixtureIds.length > 256 ||
    fixtureIds.some((id) => typeof id !== "string" || !/^[a-z\d][a-z\d_.-]{0,63}$/i.test(id))
  )
    throw fault("led_effect_targets_required");
  return new Set(fixtureIds);
}
const getEffect = (id) => catalog.find((effect) => effect.id === id);
const toRgb = (hex) => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
});

function options(effect, values) {
  const { speed, brightness, seconds, direction, fixtureId } = values;
  const palette =
    typeof values.palette === "string"
      ? values.palette.split(/[\s,]+/).filter(Boolean)
      : values.palette;
  if (
    !Array.isArray(palette) ||
    (effect.singleColor ? palette.length !== 1 : palette.length < 1 || palette.length > 8) ||
    !palette.every((color) => typeof color === "string" && /^#[a-f\d]{6}$/i.test(color)) ||
    !Object.hasOwn(speeds, speed) ||
    !Number.isInteger(brightness) ||
    brightness < 10 ||
    brightness > 100 ||
    !Number.isInteger(seconds) ||
    seconds < 0 ||
    seconds > 300 ||
    !(direction === "left-right" || effect.directions.includes(direction)) ||
    typeof fixtureId !== "string" ||
    fixtureId.length > 160
  )
    throw fault("invalid_led_effect_options");
  return {
    palette: palette.map((color) => color.toLowerCase()),
    speed,
    brightness,
    seconds,
    direction,
    fixtureId,
  };
}

function effectProgram(effect, initial) {
  let config = initial;
  let anchor = 0;
  let offset = 0;
  const rateFor = (speed) =>
    effect.strip ? stripSpeeds[speed] / stripSpeeds.normal : speeds.normal / speeds[speed];
  let rate = rateFor(config.speed);
  const positionAt = (elapsed) => offset + (elapsed - anchor) * rate;
  const command = {
    type: effect.id,
    strip: effect.strip,
    colors: config.palette.map(toRgb),
    speed: "normal",
    durationMs: speeds.normal,
    customPalette: true,
    softEdges: true,
  };
  return {
    id: effect.id,
    get settings() {
      return config;
    },
    adjust(values, elapsed) {
      const patch = Object.fromEntries(
        ["palette", "speed", "brightness", "seconds", "direction"]
          .filter((key) => Object.hasOwn(values || {}, key))
          .map((key) => [key, values[key]]),
      );
      const next = options(effect, { ...config, ...patch });
      offset = positionAt(elapsed);
      anchor = elapsed;
      rate = rateFor(next.speed);
      config = next;
      command.colors = config.palette.map(toRgb);
    },
    frame(target, elapsed, limit, layout) {
      const { fixture, localIndex, localCount, segments, sceneId, transportSegments, zones } =
        target;
      const frame = renderEffect(
        {
          command,
          fixture,
          startedAt: 0,
          fixtureIndex:
            !effect.strip && config.direction === "right-left" && !layout.placement?.(fixture.id)
              ? localCount - 1 - localIndex
              : localIndex,
          fixtureCount: localCount,
          settings: {
            brightnessLimit: Math.min(config.brightness, limit),
            spatialDirection: config.direction,
            chaseGapMs: Math.round(command.durationMs / Math.max(2, localCount)),
          },
          stripCapabilities: { segments: transportSegments },
          stripGeometry: { segments: transportSegments, sceneId, visibleSegments: segments },
          zones,
        },
        positionAt(elapsed) * 1000,
        layout,
      );
      return frame.state ?? solidState(fixture, frame.rgb, frame.brightness);
    },
  };
}

module.exports = function createLedEffects({ storePath, registry, roomAnimations, lab }) {
  const stored = readJsonFileWithMetadata(storePath, {}).value;
  let saved = {};
  for (const effect of catalog) {
    if (!stored?.[effect.id]) continue;
    try {
      saved[effect.id] = options(effect, { ...effect.factory, ...stored[effect.id] });
    } catch {
      // Bad defaults for one effect do not affect the rest of the library.
    }
  }
  let pending = Promise.resolve();
  function serialize(operation) {
    const task = pending.then(operation);
    pending = task.catch(() => {});
    return task;
  }
  const configured = () => registry.listConfigured().filter(({ id }) => !lab.isExcluded(id));
  const defaultsFor = (effect) => saved[effect.id] ?? effect.factory;

  function animationCatalog() {
    return [
      ...animations,
      ...roomAnimations.snapshot().animations.map(({ id, animation }) => ({
        id,
        name: animation.name,
        playback: model.tuning(animation.playback),
        fixtureIds:
          animation.mode === "steps"
            ? [
                ...new Set(
                  animation.steps.flatMap((step) => step.lights.map(({ fixtureId }) => fixtureId)),
                ),
              ]
            : animation.targets.filter((fixtureId) =>
                animation.layers.some(
                  (layer) =>
                    layer.enabled &&
                    layer.opacity &&
                    (!layer.targets.length || layer.targets.includes(fixtureId)),
                ),
              ),
      })),
    ];
  }
  function snapshot() {
    return {
      effects: catalog.map((effect) => ({ ...effect, defaults: defaultsFor(effect) })),
      fixtures: configured().map((fixture) => ({
        id: fixture.id,
        name: fixture.name,
        brand: fixture.brand,
        strip: isStrip(fixture),
      })),
      animations: animationCatalog(),
      playback: roomAnimations.status(),
    };
  }
  function save(input) {
    const effect = getEffect(input?.id);
    if (!effect) throw fault("led_effect_not_found");
    const next = { ...saved };
    if (input.reset === true) delete next[effect.id];
    else next[effect.id] = options(effect, { ...defaultsFor(effect), ...input.options });
    writeJsonFile(storePath, next, { mode: 0o600 });
    saved = next;
    return { defaults: defaultsFor(effect) };
  }
  function play(input, signal) {
    return serialize(async () => {
      signal?.throwIfAborted();
      const effect = getEffect(input?.id);
      if (!effect) throw fault("led_effect_not_found");
      const overrides = { ...input.options };
      if (overrides.fixtureId === "*") overrides.fixtureId = "";
      const config = options(effect, { ...defaultsFor(effect), ...overrides });
      const selected = selection(input);
      const targets = configured()
        .filter(({ id }) =>
          selected ? selected.has(id) : !config.fixtureId || id === config.fixtureId,
        )
        .map(({ id }) => id);
      if (!targets.length) throw fault("led_effect_targets_required");
      const length = config.seconds || 12;
      const animation = {
        name: effect.name,
        length,
        loop: config.seconds === 0,
        targets,
        layers: [model.layer("wash", length)],
      };
      await roomAnimations.stop();
      signal?.throwIfAborted();
      return roomAnimations.start(
        { animation, previewSeconds: input.previewSeconds },
        effectProgram(effect, config),
      );
    });
  }
  function prepareAnimation(input) {
    const selected = selection(input);
    const ids = configured()
      .map(({ id }) => id)
      .filter((id) => !selected || selected.has(id));
    const preset = animations.find(({ id }) => id === input?.id);
    const animation = preset
      ? model.preset(preset.preset, ids)
      : roomAnimations.snapshot().animations.find(({ id }) => id === input?.id)?.animation;
    if (!animation) throw fault("room_animation_not_found");
    const targets = animation.targets.filter((id) => ids.includes(id));
    if (!targets.length) throw fault("room_animation_targets_required");
    const steps = animation.steps?.map((step) => ({
      ...step,
      lights: step.lights.filter(({ fixtureId }) => targets.includes(fixtureId)),
    }));
    return {
      animation: { ...animation, targets, ...(steps && { steps }) },
      animationId: input.id,
      options: model.tuning(input.options, animation.playback),
      previewSeconds: input.previewSeconds,
    };
  }
  function playAnimation(input, signal) {
    return serialize(async () => {
      signal?.throwIfAborted();
      const prepared = prepareAnimation(input);
      await roomAnimations.stop();
      signal?.throwIfAborted();
      return roomAnimations.start(prepared);
    });
  }
  return {
    snapshot,
    save,
    play,
    playAnimation,
    prepareAnimation,
    animationCatalog,
    adjustAnimation: roomAnimations.adjust,
    adjustEffect: roomAnimations.adjustEffect,
    status: roomAnimations.status,
    stop: () => serialize(roomAnimations.stop),
  };
};
