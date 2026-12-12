const model = require("../../../public/core/room-animation-model");
const { stripFrame, makeTarget } = require("../fixtures/room-animation-output");

module.exports = function twitchStripEffect(entry, at, placement) {
  const { command, settings, fixture } = entry;
  const pattern = model.patterns.byId[command.type];
  const palette = command.colors.map(({ r, g, b }) => [r, g, b]);
  const elapsed = Math.max(0, at - entry.startedAt);
  const seconds = (elapsed * model.patterns.speedPercent(command.speed, true)) / 100000;
  const sceneId = entry.stripGeometry?.sceneId ?? 258;
  const transportSegments = entry.stripGeometry?.segments ?? entry.stripCapabilities?.segments ?? 1;
  const segments = Math.min(
    entry.stripGeometry?.visibleSegments || placement?.visibleSegments || transportSegments,
    transportSegments,
  );
  const position = model.point(fixture.id, placement, entry.fixtureIndex, entry.fixtureCount);
  const sample = (point) => {
    const frame = model.patterns.sample(
      pattern,
      seconds,
      point,
      palette,
      settings.spatialDirection,
    );
    return { rgb: frame.rgb, brightness: frame.level * settings.brightnessLimit };
  };
  let state;
  if (entry.stripCapabilities?.units > 0) {
    const target = makeTarget(
      fixture,
      placement,
      entry.fixtureIndex,
      entry.fixtureCount,
      entry.stripCapabilities,
      null,
      {},
    );
    state = stripFrame(
      target.groupedZones ? { ...target, zones: target.groupedZones } : target,
      settings.brightnessLimit,
      sample,
    );
  } else if (
    entry.stripCapabilities?.segments > 1 &&
    entry.previousState?.value?.sceneId !== sceneId
  ) {
    const zones = model
      .stripZones(segments, placement?.unitsPerColor)
      .map(({ zone, center, width }) => ({
        width,
        point: model.point(
          fixture.id,
          placement,
          entry.fixtureIndex,
          entry.fixtureCount,
          center,
          zone,
        ),
      }));
    state = stripFrame(
      { zones, segments, transportSegments, sceneId },
      settings.brightnessLimit,
      sample,
    );
  }
  const {
    rgb: [r, g, b],
    brightness,
  } = sample(position);
  return {
    rgb: { r, g, b },
    brightness: Math.round(brightness),
    phase: Math.floor(elapsed / 100),
    ...(state && { state }),
  };
};
