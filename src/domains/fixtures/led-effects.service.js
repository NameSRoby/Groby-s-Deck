const model = require("../../../public/core/room-animation-model");
const { isStrip } = require("../../../integrations/music-to-light/wiz-strip.cjs");
const { readJsonFileWithMetadata, writeJsonFile } = require("../../shared/fs/json-file-store");
const { frameState } = require("./room-animation-output");
const { catalog, animations } = require("./led-effect-catalog");
const patterns = require("../../../public/core/light-effect-patterns");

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

function options(effect, values) {
  const { speed, brightness, seconds, direction, fixtureId } = values;
  const percent = patterns.speedPercent(speed, effect.strip);
  const palette =
    typeof values.palette === "string"
      ? values.palette.split(/[\s,]+/).filter(Boolean)
      : values.palette;
  if (
    !Array.isArray(palette) ||
    (effect.singleColor ? palette.length !== 1 : palette.length < 1 || palette.length > 8) ||
    !palette.every((color) => typeof color === "string" && /^#[a-f\d]{6}$/i.test(color)) ||
    !Number.isInteger(percent) ||
    percent < 10 ||
    percent > 300 ||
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
    speed: percent,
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
  let colors = config.palette.map(patterns.rgb);
  let rate = config.speed / 100;
  const positionAt = (elapsed) => offset + (elapsed - anchor) * rate;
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
      rate = next.speed / 100;
      config = next;
      colors = config.palette.map(patterns.rgb);
    },
    frame(target, elapsed, limit) {
      return frameState(
        {
          render(time, point) {
            const sample = patterns.sample(effect, time, point, colors, config.direction);
            return { rgb: sample.rgb, brightness: sample.level * config.brightness };
          },
        },
        target,
        positionAt(elapsed),
        Math.min(limit, config.brightness),
      );
    },
  };
}

module.exports = function createLedEffects({
  storePath,
  registry,
  roomAnimations,
  lab,
  adapters = {},
}) {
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
  const deviceEffects = require("./device-light-effects.service")({
    listFixtures: configured,
    adapters,
    brightnessLimit: () => lab.settings().brightnessLimit,
  });
  const defaultsFor = (effect) => saved[effect.id] ?? effect.factory;

  function animationCatalog() {
    return [
      ...animations,
      ...roomAnimations.snapshot().animations.map(({ id, animation, viewerName }) => ({
        id,
        name: animation.name,
        ...(viewerName && { viewerName }),
        playback: model.tuning(animation.playback),
        fixtureIds: model.targetPlan(animation).targets,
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
        deviceEffects: Boolean(adapters[fixture.brand]?.listNativeEffects),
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
    const playbackOrder = roomAnimations.beginPlayback?.();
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
        undefined,
        playbackOrder,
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
    const playbackOrder = roomAnimations.beginPlayback?.();
    return serialize(async () => {
      signal?.throwIfAborted();
      const prepared = prepareAnimation(input);
      await roomAnimations.stop();
      signal?.throwIfAborted();
      return roomAnimations.start(prepared, null, undefined, playbackOrder);
    });
  }
  return {
    snapshot,
    save,
    play,
    playAnimation,
    prepareAnimation,
    animationCatalog,
    listDeviceEffects: deviceEffects.list,
    playDeviceEffect: (input) => serialize(() => deviceEffects.play(input)),
    adjustAnimation: roomAnimations.adjust,
    adjustEffect: roomAnimations.adjustEffect,
    status: roomAnimations.status,
    stop: () => serialize(roomAnimations.stop),
  };
};
