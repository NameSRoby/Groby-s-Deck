// Shared by the room preview and the Core fixture renderer.
((root, factory) => {
  if (typeof module === "object" && module.exports)
    module.exports = factory(require("./room-animation-sequence"));
  else root.GrobyRoomAnimation = factory(root.GrobyRoomSequence);
})(globalThis, (sequence) => {
  const types = {
    wash: "Color wash",
    wave: "Wave",
    chase: "Light chase",
    stars: "Stars",
    confetti: "Confetti",
    burst: "Burst",
    keyframes: "Keyframes",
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
  const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));
  const wrap = (n) => n - Math.floor(n);
  const ease = (n) => {
    const t = clamp(n);
    return t * t * (3 - 2 * t);
  };
  const mix = (a, b, t) => a + (b - a) * t;
  const hex = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  const colorMix = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
  const paletteAt = (palette, phase) => {
    const position = wrap(phase) * palette.length;
    const index = Math.floor(position);
    return colorMix(
      hex(palette[index]),
      hex(palette[(index + 1) % palette.length]),
      wrap(position),
    );
  };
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
      speed < 25 ||
      speed > 200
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
    return {
      name: types[type],
      type,
      targets: [],
      enabled: true,
      colors: ["#1759ed", "#b16aff"],
      start: 0,
      end: length,
      brightness: 70,
      opacity: 100,
      speed: 100,
      width: 35,
      direction: "right",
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
  function normalize(value) {
    if (
      !value ||
      typeof value.name !== "string" ||
      !value.name.trim() ||
      value.name.length > 72 ||
      typeof value.loop !== "boolean" ||
      !Array.isArray(value.layers) ||
      !value.layers.length ||
      value.layers.length > 12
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
            isId: (id) => typeof id === "string" && idPattern.test(id),
          });
    const length =
      value.mode === "steps"
        ? number(sequence.duration(steps || []), 0.1, 300)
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
      ...(steps && { mode: value.mode === "steps" ? "steps" : "layers", steps }),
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
          !Object.hasOwn(directions, item.direction) ||
          !Array.isArray(item.colors) ||
          item.colors.length < 1 ||
          item.colors.length > 6 ||
          typeof item.enabled !== "boolean" ||
          typeof item.name !== "string" ||
          !item.name.trim() ||
          item.name.length > 48 ||
          !["step", "linear"].includes(item.interpolation) ||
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
          type: item.type,
          targets: ids(item.targets),
          enabled: item.enabled,
          colors: item.colors.map(color),
          start,
          end,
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
    const make = (type, options = {}) => ({ ...layer(type), ...options });
    const star = make("stars", {
      colors: ["#d9edff", "#ffedb9", "#a7b9ff"],
      brightness: 80,
      blend: "brightest",
    });
    if (id === "two-color") {
      const length = 4;
      return {
        name: "Two-color fade",
        mode: "steps",
        loop: true,
        length,
        targets: [...targets],
        layers: [make("keyframes", { end: length })],
        layerLength: length,
        steps: ["#2877ff", "#ffc16b"].map((color) => ({
          ...sequence.defaults(),
          transition: "fade",
          fadeSeconds: 0.9,
          lights: targets.map((fixture) => sequence.assignment(fixture, 0, color)),
        })),
      };
    }
    const presets = {
      holiday: [
        "Holiday lights",
        [
          make("chase", {
            colors: ["#f12736", "#21d66d", "#ffc470"],
            direction: "strips",
            speed: 65,
          }),
          { ...star, name: "Gold sparkle", colors: ["#ffd277"], brightness: 55 },
        ],
      ],
      sky: ["Starry sky", [make("wash", { colors: ["#08143f"], brightness: 22 }), star]],
      celebration: [
        "Celebration",
        [
          make("wave", { colors: ["#005eff", "#fa2688", "#ffae25"], direction: "center" }),
          make("confetti", {
            colors: ["#ffc43c", "#fe69ae", "#7dffc6", "#92a9ff"],
            blend: "brightest",
            speed: 68,
          }),
        ],
      ],
      winter: [
        "Winter glow",
        [
          make("wave", { colors: ["#134ad3", "#9deaff", "#bdbfff"], brightness: 45, speed: 40 }),
          {
            ...star,
            name: "Warm glints",
            colors: ["#ffdeb0", "#fff6dc"],
            brightness: 68,
            width: 18,
          },
        ],
      ],
      fireworks: [
        "Fireworks",
        [
          make("wash", { colors: ["#121134"], brightness: 18 }),
          make("burst", {
            colors: ["#ffd662", "#ff5188", "#65b6ff"],
            blend: "brightest",
            direction: "center",
            width: 33,
            speed: 82,
          }),
          make("confetti", {
            name: "Falling sparks",
            colors: ["#ffc43c", "#e7d2ff"],
            blend: "brightest",
            speed: 45,
            width: 24,
          }),
        ],
      ],
      blank: ["New animation", [make("keyframes")]],
    };
    const [name, layers] = presets[id] || presets.blank;
    return {
      name,
      length: 12,
      loop: true,
      ...(id !== "blank" && Object.hasOwn(presets, id) && { blendLoop: true }),
      targets: [...targets],
      layers,
    };
  }
  const hash = (seed) => wrap(Math.sin(seed * 127.1 + 311.7) * 43758.5453);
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
    const t =
      layer.interpolation === "step" || a === b
        ? 0
        : clamp((position - a.time) / (b.time - a.time));
    return {
      rgb: colorMix(hex(a.color), hex(b.color), t),
      level: mix(a.brightness, b.brightness, t) / 100,
    };
  }
  function layerFrame(layer, local, location) {
    const phase = (local * layer.speed) / 300;
    const x = spatial(layer, location);
    const width = layer.width / 100;
    if (layer.type === "keyframes") return keyframe(layer, local / (layer.end - layer.start));
    if (layer.type === "wash") return { rgb: paletteAt(layer.colors, phase), level: 1 };
    if (layer.type === "wave") {
      const point = x / (0.25 + width * 1.75) - phase;
      return {
        rgb: paletteAt(layer.colors, point),
        level: 0.2 + 0.8 * (0.5 + 0.5 * Math.cos(point * Math.PI * 2)),
      };
    }
    if (layer.type === "chase") {
      const point = wrap(phase - x + 0.5) - 0.5;
      const tail = Math.min(0.49, 0.15 + width * 0.64);
      const head = Math.min(0.46, 0.07 + width * 0.36);
      return {
        rgb: paletteAt(layer.colors, x * 0.65 + phase / layer.colors.length),
        level: 0.15 + 0.85 * ease(1 - Math.abs(point) / (point >= 0 ? tail : head)),
      };
    }
    if (layer.type === "burst") {
      const progress = wrap(phase);
      const ring = ease(1 - Math.abs(x - progress * 1.15) / width);
      const envelope = ease(progress / 0.16) * ease((1 - progress) / 0.38);
      return {
        rgb: hex(layer.colors[Math.floor(phase) % layer.colors.length]),
        level: ring * envelope,
      };
    }
    const pulse = phase * (layer.type === "stars" ? 1.25 : 2.8) + hash(location.seed);
    const cell = Math.floor(pulse);
    const seed = location.seed + cell * 37;
    const progress = wrap(pulse);
    const level = hash(seed) < width ? ease(progress / 0.27) * ease((1 - progress) / 0.73) : 0;
    return { rgb: hex(layer.colors[Math.floor(hash(seed + 3) * layer.colors.length)]), level };
  }
  function prepare(animation) {
    const renderSequence =
      animation.mode === "steps" && sequence.compile(animation.steps, layerFrame, animation.loop);
    return (seconds, location) => render(animation, seconds, location, renderSequence);
  }
  function render(animation, seconds, location, renderSequence) {
    const time =
      animation.loop && seconds !== animation.length
        ? wrap(seconds / animation.length) * animation.length
        : clamp(seconds, 0, animation.length);
    if (animation.mode === "steps")
      return (renderSequence || sequence.compile(animation.steps, layerFrame, animation.loop))(
        time,
        location,
      );
    const frame = renderLayers(animation, time, location);
    const blend = Math.min(0.7, animation.length / 6);
    if (!animation.loop || !animation.blendLoop || time <= animation.length - blend) return frame;
    const first = renderLayers(animation, 0, location);
    const amount = ease((time - animation.length + blend) / blend);
    return {
      rgb: colorMix(frame.rgb, first.rgb, amount).map(Math.round),
      brightness: Math.round(mix(frame.brightness, first.brightness, amount)),
    };
  }
  function renderLayers(animation, time, location) {
    let output = { rgb: [0, 0, 0], brightness: 0 };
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
      const frame = layerFrame(layer, time - layer.start, location);
      if (!frame) continue;
      const opacity = layer.opacity / 100;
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
          layer.blend === "mix" && output.brightness
            ? mix(output.brightness, brightness, opacity)
            : brightness * opacity,
      };
    }
    return { rgb: output.rgb.map(Math.round), brightness: Math.round(output.brightness) };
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
  function stripZones(segments) {
    const count = segments;
    return Array.from({ length: count }, (_, zone) => {
      const start = Math.floor((zone * segments) / count);
      const end = Math.floor(((zone + 1) * segments) / count);
      return {
        zone,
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
    normalize,
    tuning,
    preset,
    render,
    prepare,
    point,
    stripZones,
    sequence,
  };
});
