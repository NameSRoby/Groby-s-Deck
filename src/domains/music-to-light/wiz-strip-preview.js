const { displayZones, stripState } = require("../../../integrations/music-to-light/wiz-strip.cjs");
const { rgb } = require("../../../integrations/music-to-light/palette-math.cjs");

module.exports = function wizStripPreview(config, options = {}) {
  const segments = options.segments ?? 12;
  const sampleMs = 100;
  const frames = Array.from({ length: 60 }, (_, index) => {
    const elapsed = index * sampleMs;
    const beat = Math.floor(elapsed / 600);
    const palette = rgb(config.palette[beat % config.palette.length]);
    const bands = [0.2, 0.9, 0.42].map((level, band) =>
      Math.max(0, Math.min(1, level + 0.28 * Math.sin(elapsed / (180 + band * 95) + band))),
    );
    const frame = {
      rgb: { r: palette[0], g: palette[1], b: palette[2] },
      brightness:
        config.minimumBrightness + 0.5 * (config.maximumBrightness - config.minimumBrightness),
      wizBeat: { at: beat * 600, strength: 0.92, direction: beat % 2 },
      wizBands: bands,
    };
    return displayZones(
      stripState({ frame, config, options, capabilities: { segments }, elapsed, at: elapsed }),
    );
  });
  return { sampleMs, frames };
};
