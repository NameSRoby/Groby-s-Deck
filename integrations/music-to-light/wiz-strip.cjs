const { rgb, perceptual } = require("./palette-math.cjs");
const { createWizStateFromRgb } = require("../../src/domains/colors/color-space");
const { pack } = require("../../public/core/wiz-segment-runs");

const standaloneMotions = ["scanner", "split", "trail"];
const ambientEffects = ["liquid", "tide", "shimmer", ...standaloneMotions];
const musicEffects = ["ripple", "comets", "spectrum"];
const effects = [...ambientEffects, ...musicEffects];
const enabled = (options) => effects.some((effect) => options?.[effect]);
const ambientEnabled = (options) => ambientEffects.some((effect) => options?.[effect]);
const clamp = (value) => Math.max(0, Math.min(1, value));
const wrap = (value) => value - Math.floor(value);
const crest = (value) => 0.5 + 0.5 * Math.cos(2 * Math.PI * value);
function ease(value) {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}
function paletteAt(palette, phase) {
  const position = wrap(phase) * palette.length;
  const band = Math.floor(position);
  return perceptual(palette[band], palette[(band + 1) % palette.length], wrap(position));
}
const ocean = [
  [1, 21, 112],
  [4, 161, 234],
  [6, 233, 146],
];

function stripMotion(position, seconds, options) {
  if (options.scanner) {
    const sweep = crest(seconds * 0.3);
    return ease(1 - Math.abs(position - sweep) / 0.25);
  }
  const travel = wrap(seconds * 0.44);
  if (options.split) {
    const distance = Math.abs(2 * Math.abs(position - 0.5) - travel);
    const envelope = ease(travel / 0.17) * ease((1 - travel) / 0.25);
    return ease(1 - distance / 0.32) * envelope;
  }
  const distance = wrap(travel - position + 0.5) - 0.5;
  return ease(1 - Math.abs(distance) / (distance >= 0 ? 0.47 : 0.16));
}

function musicOptions(options = {}) {
  return Object.fromEntries(
    Object.entries(options).filter(([key]) => !ambientEffects.includes(key)),
  );
}

function isStrip(fixture) {
  return (
    fixture.brand === "wiz" && /\b(?:light\s*strip|strip|fita led)\b/i.test(fixture.name || "")
  );
}

function validate(value) {
  return (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.entries(value).every(([key, setting]) => {
      if (effects.includes(key) || key === "reverse") return typeof setting === "boolean";
      if (key === "speed") return Number.isInteger(setting) && setting >= 25 && setting <= 200;
      if (key === "depth") return Number.isInteger(setting) && setting >= 0 && setting <= 100;
      if (key === "segments") return Number.isInteger(setting) && setting >= 2 && setting <= 128;
      return key === "sceneId" && Number.isInteger(setting) && setting >= 256 && setting <= 265;
    })
  );
}

function stripState({
  frame,
  config,
  options,
  capabilities,
  baseline,
  elapsed,
  at,
  ambient,
  calibrate,
  directSegments,
}) {
  if (!calibrate && !directSegments && !enabled(options)) return null;
  if (ambient && !ambientEnabled(options) && !calibrate) return null;
  const sceneId = options.sceneId ?? 258;
  const segments =
    capabilities?.segments > 1 && baseline?.sceneId !== sceneId
      ? (options.segments ?? capabilities.segments)
      : 1;
  const maximum = Math.floor(config.maximumBrightness);
  const minimum = Math.min(maximum, Math.max(10, Math.ceil(config.minimumBrightness)));
  if (calibrate) {
    if (segments < 2) return null;
    return {
      on: true,
      dimming: maximum,
      __wizSegments: {
        sceneId,
        zones: [
          {
            r: 0,
            g: 40,
            b: 255,
            dimming: Math.max(45, Math.ceil((100 * minimum) / maximum)),
            width: segments - 1,
          },
          { r: 255, g: 0, b: 80, dimming: 100, width: 1 },
        ],
      },
    };
  }
  const count = Math.min(options.visibleSegments || segments, segments);
  const palette = config.palette.map(rgb);
  const speed = (options.speed ?? 100) / 100;
  const depth = (options.depth ?? 100) / 100;
  const seconds = (elapsed / 1000) * speed;
  const beat = frame.wizBeat;
  const beatAge = beat ? (at - beat.at) * speed : Infinity;
  const beatBrightness = beat && !frame.quiet ? beat.strength : 0;
  const input = clamp((frame.brightness - minimum) / Math.max(1, maximum - minimum));
  const zones = Array.from({ length: count }, (_, index) => {
    const start = index;
    const end = index + 1;
    const physicalPosition =
      segments === 1 && Number.isFinite(options.position)
        ? clamp(options.position)
        : (start + end) / (2 * count);
    const position = options.reverse ? 1 - physicalPosition : physicalPosition;
    const base = [frame.rgb.r, frame.rgb.g, frame.rgb.b];
    let color = base;
    let level = input;
    if (options.liquid) {
      const current =
        position * 1.15 - seconds * 0.4 + 0.12 * Math.sin(position * 9 + seconds * 1.7);
      const swell = crest(current);
      const waterPalette = options.liquidPalette ? palette : ocean;
      const water = paletteAt(waterPalette, current);
      color = ambient ? water : perceptual(base, water, 0.72);
      level = 0.12 + swell * (0.3 + input * 0.53);
    }
    if (options.tide) {
      const phase = position - seconds * 0.21;
      const tide = paletteAt(palette, phase);
      color = options.liquid ? perceptual(color, tide, 0.44) : tide;
      level = Math.max(options.liquid ? level : 0, 0.14 + crest(phase) * (0.28 + input * 0.5));
    }
    if (options.shimmer) {
      const glint =
        crest(position * 3.8 - seconds * 0.68 + crest(position * 2.4 + seconds * 0.2)) ** 3;
      const spark = paletteAt(palette, position + seconds * 0.14);
      if (!options.liquid && !options.tide && ambient) {
        color = palette[0];
        level = 0.12 + input * 0.25;
      }
      color = perceptual(color, spark, glint);
      level += (1 - level) * glint * 0.58;
    }
    if (ambient && standaloneMotions.some((effect) => options[effect])) {
      const motion = stripMotion(position, seconds, options);
      const phase = seconds * 0.16;
      color = perceptual(
        paletteAt(palette, phase + 1 / palette.length),
        paletteAt(palette, phase),
        motion,
      );
      level = 0.14 + 0.86 * motion;
    }
    if (!ambient && options.spectrum && frame.wizBands) {
      const band = Math.min(2, Math.floor(position * 3));
      const energy = frame.wizBands[band];
      color = perceptual(color, palette[band % palette.length], 0.28 + energy * 0.72);
      level = Math.max(level * 0.42, energy);
    }
    if (!ambient && beatAge >= 0 && beatAge < 850) {
      const radius = beatAge / 850;
      const ripple = options.ripple
        ? clamp(1 - Math.abs(Math.abs(position - 0.5) * 2 - radius) / 0.32)
        : 0;
      const distance = (beat.direction ? 1 - position : position) - radius;
      const comet = options.comets ? clamp(1 - Math.abs(distance + 0.11) / 0.25) : 0;
      const impact = Math.max(ripple, comet) * beatBrightness * (1 - 0.5 * radius);
      color = perceptual(color, palette[(beat.direction + 1) % palette.length], impact);
      level += (1 - level) * impact;
    }
    if (!ambient && frame.quiet) {
      color = base;
      level = input;
    }
    if (frame.wizAccent?.phase === "peak") level = Math.max(level, input * 0.84);
    if (frame.wizAccent?.phase === "trough") level = Math.min(level, input);
    const [r, g, b] = perceptual(base, color, depth).map(Math.round);
    return {
      r,
      g,
      b,
      dimming: Math.round(minimum + (maximum - minimum) * clamp(input + (level - input) * depth)),
      width: end - start,
    };
  });
  const center = zones[Math.floor(count / 2)];
  const state = createWizStateFromRgb(center, { dimming: center.dimming });
  if (segments === 1) return state;
  const pixels = zones.map((zone) => ({
    ...zone,
    dimming: Math.max(
      Math.ceil((100 * minimum) / maximum),
      Math.round((100 * zone.dimming) / maximum),
    ),
  }));
  if (segments > count)
    pixels.push({ r: 0, g: 0, b: 0, dimming: 0, width: segments - count, priority: 2 });
  return {
    ...state,
    dimming: maximum,
    __wizSegments: {
      sceneId,
      zones: pack(pixels),
    },
  };
}

function displayZones(state) {
  const zones = state.__wizSegments?.zones;
  return zones
    ? zones.map(({ r, g, b, dimming, width }) => [
        r,
        g,
        b,
        Math.round((dimming * state.dimming) / 100),
        width,
      ])
    : [[state.r, state.g, state.b, state.dimming, 1]];
}

module.exports = {
  isStrip,
  validate,
  enabled,
  ambientEnabled,
  musicOptions,
  stripState,
  displayZones,
};
