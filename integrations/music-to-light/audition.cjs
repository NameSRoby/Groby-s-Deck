/** Pure sample playback. No audio, device discovery, grants or active recipe history. */
const { simulate } = require("./simulation.cjs");
const { looks } = require("./native-catalog.cjs");
const portable = require("./portable-look.cjs");
const direct = require("./direct-brightness-settings.cjs");
const { counts, passages, durationMs, stepMs } = require("./audition-options.cjs");
const profiles = looks.filter((row) => row.kind === "profile");
function invalid() {
  throw Object.assign(Error("invalid_music_audition"), { code: "invalid_music_audition" });
}
function passage(kind, ceiling) {
  if (typeof kind !== "string" || !Object.hasOwn(passages, kind)) invalid();
  let hit = 0;
  return Array.from({ length: durationMs / stepMs }, (_, i) => {
    const part =
      kind === "journey"
        ? i < 75
          ? "quiet"
          : i < 150
            ? "build"
            : i < 260
              ? "dense"
              : "silence"
        : kind;
    const period = part === "dense" ? 9 : 22;
    const beat = i % period === 0 && part !== "silence";
    const strength =
      part === "quiet"
        ? 0.25
        : part === "build"
          ? 0.25 + 0.55 * (kind === "journey" ? (i - 75) / 75 : i / 300)
          : part === "dense"
            ? 1
            : 0;
    const rms = 10 ** (ceiling / 20) * strength * (0.45 + 0.55 * Math.exp(-(i % period) / 4));
    const bands = Math.floor(i / period) % 2 ? [0.18, 0.36, 0.91] : [0.93, 0.32, 0.16];
    const endFrame = (i + 1) * 960;
    const onset = beat ? { id: ++hit, detectedAtFrame: endFrame, strength: 0.8 } : null;
    return {
      endFrame,
      discontinuities: 0,
      rms,
      signal: rms ? "signal" : "silent",
      invalidSamples: 0,
      analysis: { valid: true, bandRms: bands.map((x) => x * rms), onset, logOnset: onset },
    };
  });
}
function audition(input, base) {
  const { a, b, count, kind, palette, steady } = input || {};
  if (
    !counts.includes(count) ||
    typeof steady !== "boolean" ||
    !["profile", "a", "custom"].includes(palette)
  )
    invalid();
  const features = passage(kind, base.ceilingDb);
  const fixtures = Array.from({ length: count }, (_, i) => ({
    id: "sample-" + i,
    brand: "hue",
    position: i / Math.max(count - 1, 1),
    role: "all",
    raveBehavior: steady && i === 0 ? "steady" : "reactive",
    sceneBrightness: 15,
    colorSlot: 0,
  }));
  const imported = a === "file" || b === "file" ? portable.read(input.file, base) : null;
  const motionOf = (look) =>
    profiles.find((p) => p.design.behaviors.profileMotion === look.behaviors.profileMotion);
  const aConfig = a === "file" ? imported : a === "current" ? base : null;
  const first = aConfig ? motionOf(aConfig) : profiles.find((l) => l.id === a);
  if (!first) invalid();
  const colorsA =
    aConfig && !aConfig.behaviors.profilePaletteEnabled ? aConfig.palette : first.design.palette;
  return [a, b].map((id) => {
    const alternate = id === "file" ? imported : id === "current" ? portable.art(base) : null;
    const look = profiles.find((l) => l.id === id) || (alternate && motionOf(alternate));
    if (!look) invalid();
    const patch = {
      ...look.design,
      palette: base.palette,
      behaviors: {
        ...base.behaviors,
        ...look.design.behaviors,
        profilePaletteEnabled: palette === "profile",
        randomProfileEnabled: false,
      },
      recipeOptions: {
        palette: { mode: "configured", value: "configured", allowed: ["configured"] },
      },
    };
    const design = direct({
      ...base,
      ...(alternate || patch),
      behaviors: { ...base.behaviors, ...(alternate || patch).behaviors },
    });
    if (palette !== "profile") {
      design.palette = palette === "a" ? colorsA : base.palette;
      design.behaviors.profilePaletteEnabled = false;
      design.recipeOptions.palette = {
        mode: "configured",
        value: "configured",
        allowed: ["configured"],
      };
    }
    let seed = 123;
    const frames = simulate({
      features,
      fixtures,
      design,
      random: () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296,
    });
    return {
      id,
      look: portable.art(design),
      frames: frames.map(({ at, lights }) => [
        Math.round(at),
        ...lights.map(({ rgb, brightness }) => [rgb.r, rgb.g, rgb.b, Math.round(brightness)]),
      ]),
    };
  });
}
module.exports = audition;
