// Shared by the room preview and the Core fixture renderer.
((root, factory) => {
  if (typeof module === "object" && module.exports)
    module.exports = factory(
      require("./room-animation-sequence"),
      require("./light-effect-patterns"),
      require("./room-effect-presets"),
    );
  else
    root.GrobyRoomAnimation = factory(
      root.GrobyRoomSequence,
      root.GrobyLightEffects,
      root.GrobyRoomEffectPresets,
    );
})(globalThis, (sequence, patterns, presets) => {
  const types = {
    wash: "Color wash",
    wave: "Wave",
    chase: "Light chase",
    stars: "Stars",
    confetti: "Confetti",
    burst: "Burst",
    formula: "Custom motion",
    keyframes: "Keyframes",
    ...Object.fromEntries(patterns.catalog.map(({ id, name }) => ["fx-" + id, name])),
  };
  const directions = {
    right: "Left to right",
    left: "Right to left",
    back: "Front to back",
    up: "Low to high",
    center: "From center",
    strips: "Along each strip",
  };
  const blends = { replace: "Replace", mix: "Mix", brightest: "Brightest wins" };
  const formulaDirections = { ...patterns.directions, ...directions };
  const directionsFor = (type) =>
    type === "formula" ? formulaDirections : effect(type) ? patterns.directions : directions;
  const formulaFor = (type) => patterns.recipes[type] || patterns.formulas.defaults;
  function normalizeFormula(source, type) {
    const formula = source ?? formulaFor(type);
    try {
      patterns.formulas.evaluator(formula);
    } catch {
      throw fault();
    }
    return formula.trim();
  }
  function normalizeMotion(item, type) {
    const formula = normalizeFormula(item.formula, type);
    const window = item.progressWindow;
    if (
      window !== undefined &&
      (!Array.isArray(window) ||
        window.length !== 2 ||
        !window.every((value) => Number.isFinite(value) && value >= 0 && value <= 1) ||
        window[0] >= window[1])
    )
      throw fault();
    return {
      formula,
      ...patterns.formulas.savedGraph(item.graph, formula),
      ...(window && { progressWindow: [...window] }),
    };
  }
  const effect = (type) =>
    typeof type === "string" && type.startsWith("fx-") ? patterns.byId[type.slice(3)] : null;
  const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));
  const wrap = (n) => n - Math.floor(n);
  const ease = (n) => {
    const t = clamp(n);
    return t * t * (3 - 2 * t);
  };
  const mix = (a, b, t) => a + (b - a) * t;
  const hex = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  const colorMix = patterns.mixColor;
  const idPattern = /^[a-z\d][a-z\d_.-]{0,63}$/i;
  const colorPattern = /^#[\da-f]{6}$/i;
  const fault = () =>
    Object.assign(Error("invalid_room_animation"), { code: "invalid_room_animation" });
  function tuning(input = {}, defaults = {}) {
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      Object.keys(input).some((key) => key !== "brightness" && key !== "speed")
    )
      throw fault();
    const { brightness = defaults.brightness ?? 100, speed = defaults.speed ?? 100 } = input;
    if (
      !Number.isInteger(brightness) ||
      brightness < 0 ||
      brightness > 100 ||
      !Number.isInteger(speed) ||
      speed < 10 ||
      speed > 300
    )
      throw fault();
    return { brightness, speed };
  }
  const number = (value, min, max) => {
    if (!Number.isFinite(value) || value < min || value > max) throw fault();
    return value;
  };
  const color = (value) => {
    if (typeof value !== "string" || !colorPattern.test(value)) throw fault();
    return value.toLowerCase();
  };
  function ids(list) {
    if (
      !Array.isArray(list) ||
      list.length > 256 ||
      new Set(list).size !== list.length ||
      list.some((id) => typeof id !== "string" || !idPattern.test(id))
    )
      throw fault();
    return [...list];
  }
  function layer(type = "wave", length = 12) {
    const pattern = effect(type);
    return {
      name: types[type],
      type,
      ...(type !== "keyframes" && { formula: formulaFor(type) }),
      targets: [],
      enabled: true,
      colors: pattern ? [...pattern.colors] : ["#1759ed", "#b16aff"],
      start: 0,
      end: length,
      brightness: 70,
      opacity: 100,
      speed: 100,
      width: 35,
      direction: pattern ? "left-right" : "right",
      segmentStart: 0,
      segmentEnd: 100,
      blend: "mix",
      interpolation: "linear",
      frames: [
        { time: 0, color: "#1759ed", brightness: 30 },
        { time: 1, color: "#b16aff", brightness: 70 },
      ],
    };
  }
  function effectLayer(id, length, settings = {}) {
    const pattern = patterns.byId[id];
    if (!pattern) throw fault();
    const template = presets["fx-" + id]?.layers[0];
    const clip = { ...layer("fx-" + id, length), ...template, end: length };
    return {
      ...clip,
      colors: [...(settings.palette || clip.colors)],
      brightness: settings.brightness ?? clip.brightness,
      speed:
        settings.speed === undefined
          ? clip.speed
          : patterns.speedPercent(settings.speed, pattern.strip),
      direction: settings.direction || clip.direction,
    };
  }
  function fitLayerFades(item) {
    const duration = item.end - item.start;
    for (const key of ["fadeIn", "fadeOut"])
      if (item[key]) item[key] = Math.min(duration, item[key]);
  }
  function normalize(value) {
    if (
      !value ||
      typeof value.name !== "string" ||
      !value.name.trim() ||
      value.name.length > 72 ||
      typeof value.loop !== "boolean" ||
      !Array.isArray(value.layers) ||
      (!value.layers.length && value.mode !== "timeline") ||
      value.layers.length > 64 ||
      (value.fixtureClips !== undefined &&
        (!Array.isArray(value.fixtureClips) || value.fixtureClips.length > 64))
    )
      throw fault();
    const targets = ids(value.targets);
    const steps =
      value.steps === undefined
        ? undefined
        : sequence.normalize(value.steps, {
            fault,
            number,
            color,
            directions,
            normalizeMotion,
            isId: (id) => typeof id === "string" && idPattern.test(id),
          });
    if (
      value.mode === "timeline" &&
      !value.layers.length &&
      !steps?.length &&
      !value.fixtureClips?.length
    )
      throw fault();
    const length =
      value.mode === "steps"
        ? number(sequence.duration(steps || []), 0.1, 300)
        : value.mode === "timeline"
          ? number(value.length, Math.max(0.1, sequence.duration(steps || [])), 300)
          : number(value.length, 1, 300);
    return {
      name: value.name.trim(),
      length,
      loop: value.loop,
      ...(value.playback !== undefined && { playback: tuning(value.playback) }),
      ...(value.blendLoop === true && { blendLoop: true }),
      targets:
        value.mode === "steps"
          ? ids([
              ...new Set([
                ...targets,
                ...steps.flatMap((step) => step.lights.map(({ fixtureId }) => fixtureId)),
              ]),
            ])
          : targets,
      ...(value.mode === "timeline"
        ? { mode: "timeline", steps: steps || [] }
        : steps && { mode: value.mode === "steps" ? "steps" : "layers", steps }),
      ...(value.fixtureClips?.length && {
        fixtureClips: value.fixtureClips.map((clip) => {
          if (!clip || typeof clip.name !== "string" || clip.name.length > 48) throw fault();
          const start = number(clip.start, 0, length);
          return {
            name: clip.name.trim(),
            targets: ids(clip.targets),
            start,
            end: number(clip.end, start + 0.01, length),
            ...sequence.clipLink(clip),
            ...sequence.clipTrack(clip),
          };
        }),
      }),
      layers: value.layers.map((item) => {
        if (item?.type === "temperature")
          item = {
            ...item,
            type: "wash",
            name: item.name === "CPU temperature" ? types.wash : item.name,
          };
        if (
          !item ||
          !Object.hasOwn(types, item.type) ||
          !Object.hasOwn(blends, item.blend) ||
          !Object.hasOwn(directionsFor(item.type), item.direction) ||
          !Array.isArray(item.colors) ||
          item.colors.length < 1 ||
          item.colors.length > (item.type === "fx-breathe" ? 1 : effect(item.type) ? 8 : 6) ||
          typeof item.enabled !== "boolean" ||
          typeof item.name !== "string" ||
          !item.name.trim() ||
          item.name.length > 48 ||
          !["step", "linear", "ease"].includes(item.interpolation) ||
          !Array.isArray(item.frames) ||
          !item.frames.length ||
          item.frames.length > 24
        )
          throw fault();
        const layerLength =
          value.mode === "steps" ? number(value.layerLength ?? 12, 1, 300) : length;
        const start = number(item.start, 0, layerLength);
        const end = number(item.end, start + 0.01, layerLength);
        const segmentStart = number(item.segmentStart ?? 0, 0, 99);
        const frames = item.frames
          .map((frame) => ({
            time: number(frame?.time, 0, 1),
            color: color(frame?.color),
            brightness: number(frame?.brightness, 0, 100),
          }))
          .sort((a, b) => a.time - b.time);
        if (new Set(frames.map((frame) => frame.time)).size !== frames.length) throw fault();
        return {
          name: item.name.trim(),
          ...sequence.clipLink(item),
          ...sequence.clipTrack(item),
          ...(item.offset && { offset: number(item.offset, 0, 300) }),
          type: item.type,
          ...(item.type !== "keyframes" && normalizeMotion(item, item.type)),
          targets: ids(item.targets),
          enabled: item.enabled,
          colors: item.colors.map(color),
          start,
          end,
          ...(item.fadeIn && { fadeIn: number(item.fadeIn, 0, end - start) }),
          ...(item.fadeOut && { fadeOut: number(item.fadeOut, 0, end - start) }),
          brightness: number(item.brightness, 0, 100),
          opacity: number(item.opacity, 0, 100),
          speed: number(item.speed, 10, 300),
          width: number(item.width, 5, 100),
          direction: item.direction,
          segmentStart,
          segmentEnd: number(item.segmentEnd ?? 100, segmentStart + 1, 100),
          blend: item.blend,
          interpolation: item.interpolation,
          frames,
        };
      }),
      ...(value.mode === "steps" && { layerLength: value.layerLength ?? 12 }),
    };
  }
  function preset(id, targets = []) {
    const source = Object.hasOwn(presets, id) ? presets[id] : presets.blank;
    const { layers, steps, ...settings } = structuredClone(source);
    return {
      ...settings,
      targets: [...targets],
      layers: layers.map((clip) => ({ ...layer(clip.type, settings.length), ...clip })),
      ...(steps && {
        steps: steps.map(({ color, ...clip }) => ({
          ...sequence.defaults(),
          ...clip,
          lights: targets.map((fixture) => sequence.assignment(fixture, 0, color)),
        })),
      }),
    };
  }
  function identity(id) {
    return (
      [...id].reduce((sum, char) => (Math.imul(sum, 31) + char.charCodeAt(0)) >>> 0, 0) % 65521
    );
  }
  function spatial(layer, location) {
    if (layer.direction === "strips") return location.segment ?? location.x;
    if (layer.direction === "left") return 1 - location.x;
    if (layer.direction === "back") return location.y;
    if (layer.direction === "up") return location.z;
    if (layer.direction === "center")
      return clamp(Math.hypot(location.x - 0.5, location.y - 0.5) * Math.SQRT2);
    return location.x;
  }
  function keyframe(layer, position) {
    const upper = layer.frames.findIndex((frame) => frame.time > position);
    const a = upper === -1 ? layer.frames.at(-1) : layer.frames[Math.max(0, upper - 1)];
    const b = layer.frames[upper] || a;
    let t =
      layer.interpolation === "step" || a === b
        ? 0
        : clamp((position - a.time) / (b.time - a.time));
    if (layer.interpolation === "ease") t = ease(t);
    return {
      rgb: colorMix(hex(a.color), hex(b.color), t),
      level: mix(a.brightness, b.brightness, t) / 100,
    };
  }
  function motionClock(layer, local) {
    const [from, to] = layer.progressWindow || [0, 1];
    return [
      ((local + (layer.offset || 0)) * layer.speed) / 100,
      mix(from, to, clamp(local / (layer.end - layer.start || 1))),
    ];
  }
  function layerFrame(layer, local, location, colors = layer.colors.map(hex)) {
    if (layer.type === "keyframes") return keyframe(layer, local / (layer.end - layer.start));
    const [seconds, progress] = motionClock(layer, local);
    const source = layer.formula ?? formulaFor(layer.type);
    const pattern = effect(layer.type);
    if (pattern)
      return patterns.sample(
        pattern,
        seconds,
        location,
        colors,
        layer.direction,
        layer.width,
        source,
        progress,
      );
    const axis = Object.hasOwn(directions, layer.direction) ? spatial(layer, location) : undefined;
    return patterns.sampleFormula(
      source,
      seconds,
      location,
      colors,
      layer.direction,
      layer.width,
      axis,
      progress,
    );
  }
  function motionInputs(clip, kind, start, elapsed, point) {
    const local = elapsed - start;
    if (local < 0) return null;
    if (kind === "step") {
      const assignment = (segment) =>
        clip.lights.findIndex((light) => light.fixtureId === point.id && light.segment === segment);
      let index = assignment(point.segmentIndex ?? 0);
      if (index < 0) index = assignment(0);
      if (index < 0 || local > clip.duration) return null;
      const delay = sequence.delayFor(clip, index);
      if (local < delay) return null;
      const clock = { ...clip, start: 0, end: clip.duration };
      const [seconds, progress] = motionClock(clock, local - delay);
      return patterns.formulaInputs(
        seconds,
        point,
        2,
        clip.direction,
        clip.width,
        spatial(clip, point),
        progress,
      );
    }
    if (elapsed > clip.end) return null;
    const location = point.layerPoint || point;
    const [seconds, progress] = motionClock(clip, local);
    const axis = Object.hasOwn(directions, clip.direction) ? spatial(clip, location) : undefined;
    return patterns.formulaInputs(
      seconds,
      location,
      clip.colors.length,
      clip.direction,
      clip.width,
      effect(clip.type) ? undefined : axis,
      progress,
    );
  }
  function prepare(animation) {
    if (animation.layers.some((item) => item.track)) {
      animation = {
        ...animation,
        layers: animation.layers
          .map((item, index) => ({ item, track: item.track || index + 1 }))
          .sort((a, b) => a.track - b.track)
          .map(({ item }) => item),
      };
    }
    const palettes = new WeakMap();
    function renderLayer(layer, local, location) {
      let colors = palettes.get(layer.colors);
      if (!colors) {
        colors = layer.colors.map(hex);
        palettes.set(layer.colors, colors);
      }
      return layerFrame(layer, local, location, colors);
    }
    const steps = activeSteps(animation);
    const renderSequence =
      steps.length && sequence.compile(steps, renderLayer, animation.loop, colorMix);
    return (seconds, location) => render(animation, seconds, location, renderSequence, renderLayer);
  }
  const activeSteps = (animation) =>
    ["steps", "timeline"].includes(animation?.mode) ? animation.steps || [] : [];
  const activeLayers = (animation) => (animation.mode === "steps" ? [] : animation.layers);
  function targetPlan(animation) {
    const stepFixtures = new Map();
    for (const step of activeSteps(animation)) {
      for (const { fixtureId, segment } of step.lights)
        stepFixtures.set(fixtureId, Math.max(stepFixtures.get(fixtureId) || 0, segment));
    }
    const layers = activeLayers(animation).filter(({ enabled, opacity }) => enabled && opacity > 0);
    return {
      requiredIndex: (id) => stepFixtures.get(id) || 0,
      targets: animation.targets.filter(
        (id) =>
          (!animation.fixtureClips?.length ||
            animation.fixtureClips.some(({ targets }) => targets.includes(id))) &&
          (stepFixtures.has(id) ||
            layers.some(({ targets }) => !targets.length || targets.includes(id))),
      ),
    };
  }
  function render(animation, seconds, location, renderSequence, renderLayer = layerFrame) {
    const time =
      animation.loop && seconds !== animation.length
        ? wrap(seconds / animation.length) * animation.length
        : clamp(seconds, 0, animation.length);
    if (
      animation.fixtureClips?.length &&
      !animation.fixtureClips.some(
        ({ start, end, targets }) => time >= start && time < end && targets.includes(location.id),
      )
    )
      return { rgb: [0, 0, 0], brightness: 0 };
    const steps = activeSteps(animation);
    if (steps.length) {
      const base = (
        renderSequence || sequence.compile(steps, layerFrame, animation.loop, colorMix)
      )(time, location);
      return animation.mode === "steps"
        ? base
        : renderLayers(animation, time, location.layerPoint || location, base, renderLayer);
    }
    const frame = renderLayers(animation, time, location, undefined, renderLayer);
    const blend = Math.min(0.7, animation.length / 6);
    if (!animation.loop || !animation.blendLoop || time <= animation.length - blend) return frame;
    const first = renderLayers(animation, 0, location, undefined, renderLayer);
    const amount = ease((time - animation.length + blend) / blend);
    return {
      rgb: colorMix(frame.rgb, first.rgb, amount).map(Math.round),
      brightness: Math.round(mix(frame.brightness, first.brightness, amount)),
    };
  }
  function renderLayers(
    animation,
    time,
    location,
    base = { rgb: [0, 0, 0], brightness: 0 },
    renderLayer = layerFrame,
  ) {
    let output = base;
    for (const layer of animation.layers) {
      if (
        !layer.enabled ||
        time < layer.start ||
        time > layer.end ||
        (layer.targets.length && !layer.targets.includes(location.id))
      )
        continue;
      if (
        location.segment !== null &&
        (location.segment * 100 < (layer.segmentStart ?? 0) ||
          location.segment * 100 > (layer.segmentEnd ?? 100))
      )
        continue;
      const frame = renderLayer(layer, time - layer.start, location);
      if (!frame) continue;
      const opacity =
        (layer.opacity / 100) *
        (layer.fadeIn ? ease((time - layer.start) / layer.fadeIn) : 1) *
        (layer.fadeOut ? ease((layer.end - time) / layer.fadeOut) : 1);
      if (!opacity) continue;
      const brightness = frame.level * (layer.type === "keyframes" ? 100 : layer.brightness);
      if (layer.blend === "brightest" && brightness * opacity <= output.brightness) continue;
      const amount =
        output.brightness && layer.blend === "brightest"
          ? opacity * ease((brightness * opacity - output.brightness) / 18)
          : output.brightness
            ? opacity
            : 1;
      output = {
        rgb: colorMix(output.rgb, frame.rgb, amount),
        brightness:
          (layer.blend === "mix" || layer.fadeIn || layer.fadeOut) && output.brightness
            ? mix(output.brightness, brightness, opacity)
            : brightness * opacity,
      };
    }
    return {
      rgb: output.rgb.map(Math.round),
      brightness: Math.round(output.brightness),
      ...(base.priority !== undefined && { priority: base.priority }),
    };
  }
  function point(id, placement, index, count, segment = null, zone = 0) {
    const {
      x,
      y,
      z,
      rotation = 0,
      length = 0.36,
      tilt = 0,
    } = placement || { x: (index + 1) / (count + 1), y: 0.5, z: 0.5 };
    const offset = segment === null ? 0 : (segment - 0.5) * length;
    const angle = (rotation * Math.PI) / 180;
    const vertical = (tilt * Math.PI) / 180;
    return {
      id,
      x: clamp(x + offset * Math.cos(vertical) * Math.cos(angle)),
      y: clamp(y + offset * Math.cos(vertical) * Math.sin(angle)),
      z: clamp(z + offset * Math.sin(vertical)),
      segment,
      segmentIndex: segment === null ? 0 : zone + 1,
      seed: identity(id) + zone * 17,
    };
  }
  const maxStripUnits = 490;
  function withStripGroup(point, index, count, size, pointAt) {
    if (size <= 1) return point;
    const start = Math.floor(index / size) * size;
    const end = Math.min(count, start + size);
    return { ...point, layerPoint: pointAt((start + end) / (2 * count), start) };
  }
  function stripZones(segments, groupSize = 1) {
    const size = Math.max(1, Math.min(segments, groupSize));
    return Array.from({ length: Math.ceil(segments / size) }, (_, index) => {
      const start = index * size;
      const end = Math.min(segments, start + size);
      return {
        zone: start,
        width: end - start,
        from: start / segments,
        to: end / segments,
        center: (start + end) / (2 * segments),
      };
    });
  }
  return {
    types,
    directions,
    blends,
    layer,
    effectLayer,
    fitLayerFades,
    effect,
    patterns,
    normalize,
    tuning,
    preset,
    presets,
    render,
    prepare,
    activeSteps,
    activeLayers,
    targetPlan,
    point,
    stripZones,
    withStripGroup,
    maxStripUnits,
    keyframe,
    directionsFor,
    formulaFor,
    motionInputs,
    sequence,
  };
});
