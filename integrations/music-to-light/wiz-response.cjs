const modes = ["balanced", "punch", "impact"];
const clamp = (value) => Math.min(1, Math.max(0, value));
const timings = {
  punch: { peakMs: 120, troughMs: 105, troughLevel: 0.09, threshold: 0.25, riseThreshold: 0.66 },
  impact: { peakMs: 220, troughMs: 125, troughLevel: 0.07, threshold: 0.24, riseThreshold: 0.58 },
  govee: { peakMs: 120, troughMs: 110, troughLevel: 0.12, threshold: 0.27, riseThreshold: 0.69 },
};

function vividRgb(rgb, impact) {
  const channels = [rgb.r, rgb.g, rgb.b];
  const high = Math.max(...channels);
  const low = Math.min(...channels);
  const spread = high - low;
  // Keep intentionally neutral colors and black. Normalize chromatic RGB
  // independently of the dimming command so both controls can use their range.
  if (spread < 10 || spread / high < 0.14) return rgb;
  const white = (255 * low * (impact ? 0.22 : 0.48)) / high;
  const [r, g, b] = channels.map((channel) =>
    Math.round(white + ((channel - low) * (255 - white)) / spread),
  );
  return { r, g, b };
}

function createResponse() {
  const deliveredAccents = new Map();
  return {
    render(id, frame, config, { at, mode = "punch", maximumBeatAgeMs = 220 }) {
      if (mode === "balanced" || frame.quiet || frame.measuredSignal === "silent") return frame;
      const impact = mode === "impact";
      const range = config.maximumBrightness - config.minimumBrightness;
      const color =
        config.behaviors.colorEnabled === false ? frame.rgb : vividRgb(frame.rgb, impact);
      if (
        config.behaviors.attacksEnabled === false ||
        config.behaviors.steadyBrightness ||
        !config.intensity ||
        range <= 0
      ) {
        deliveredAccents.delete(id);
        return { ...frame, rgb: color };
      }

      const timing = timings[mode];
      const previous = deliveredAccents.get(id);
      const output = (accent) => ({
        ...frame,
        rgb: accent.rgb,
        brightness: config.minimumBrightness + range * accent.level,
        wizAccent: accent,
      });
      if (previous?.phase === "peak") {
        if (at - previous.deliveredAt < timing.peakMs) return output(previous);
        return output({ ...previous, phase: "trough", level: timing.troughLevel });
      }
      if (previous && at - previous.deliveredAt < timing.troughMs) return output(previous);

      // The measured rise can fill a missed onset. Avoid double-triggering
      // when the same attack is also picked up by the onset detector.
      const { wizBeat: onset, wizRise: rise } = frame;
      const eligible = (hit, threshold) =>
        hit &&
        hit.at > (previous?.beatAt ?? -Infinity) &&
        hit.at <= at &&
        at - hit.at <= maximumBeatAgeMs &&
        hit.strength >= threshold;
      const beat = eligible(onset, timing.threshold)
        ? onset
        : eligible(rise, timing.riseThreshold) && (!onset || Math.abs(onset.at - rise.at) >= 160)
          ? rise
          : null;
      const level = clamp((frame.brightness - config.minimumBrightness) / range);
      const bed = level < 0.6 ? 0.6 * (level / 0.6) ** (impact ? 2 : 1.55) : level;
      if (!beat)
        return { ...frame, rgb: color, brightness: config.minimumBrightness + range * bed };
      const peak =
        config.intensity * (impact ? 0.92 + 0.08 * beat.strength : 0.85 + 0.15 * beat.strength);
      return output({
        phase: "peak",
        beatAt: beat.at,
        level: Math.min(1, Math.max(bed, peak)),
        rgb: color,
      });
    },
    delivered(id, frame, at) {
      if (frame.quiet || frame.measuredSignal === "silent") {
        deliveredAccents.delete(id);
        return;
      }
      const accent = frame.wizAccent;
      if (!accent) return;
      const previous = deliveredAccents.get(id);
      if (!previous || accent.beatAt !== previous.beatAt || accent.phase !== previous.phase)
        deliveredAccents.set(id, { ...accent, deliveredAt: at });
    },
    isActive(id, at, mode = "punch") {
      const accent = deliveredAccents.get(id);
      if (!accent || mode === "balanced") return false;
      return accent.phase === "peak" || at - accent.deliveredAt < timings[mode].troughMs;
    },
    reset: (id) => deliveredAccents.delete(id),
  };
}

module.exports = { modes, createResponse };
