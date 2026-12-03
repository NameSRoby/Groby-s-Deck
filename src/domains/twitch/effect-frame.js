const renderStrip = require("./twitch-strip-effect");
const { stripFrame } = require("../fixtures/room-animation-output");
const model = require("../../../public/core/room-animation-model");
const { perceptual } = require("../../../integrations/music-to-light/palette-math.cjs");

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, Number(value)));
}
const wrap = (value) => value - Math.floor(value);
function ease(value) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}
function palette(colors, position, amount = wrap(position)) {
  const index = Math.floor(position) % colors.length;
  const a = colors[index];
  if (colors.length === 1 || amount <= 0) return a;
  const b = colors[(index + 1) % colors.length];
  const [r, g, blue] = perceptual([a.r, a.g, a.b], [b.r, b.g, b.b], amount);
  return { r, g, b: blue };
}

function renderRoom(entry, at, lightingLayout) {
  const { command, fixtureIndex, fixtureCount } = entry;
  const duration = command.durationMs;
  let elapsed = Math.max(0, at - entry.startedAt) + (entry.phaseOffset || 0);
  const spatialOffset =
    entry.spatialOffset ??
    lightingLayout?.spatialOffset?.(
      entry.fixture.id,
      command.type,
      fixtureIndex,
      fixtureCount,
      entry.settings,
    ) ??
    fixtureIndex / Math.max(1, fixtureCount - 1);
  if (["wave", "rainbow"].includes(command.type)) elapsed += duration * clamp(spatialOffset, 0, 1);
  if (command.type === "chase" && !command.softEdges) {
    elapsed = Math.max(
      0,
      elapsed -
        entry.settings.chaseGapMs * clamp(spatialOffset, 0, 1) * Math.max(1, fixtureCount - 1),
    );
  }

  if (["sweep", "ripple"].includes(command.type)) {
    const travel = (elapsed % duration) / duration,
      offset = clamp(spatialOffset, 0, 1);
    const rawDistance = Math.abs(travel - offset);
    const distance =
      command.type === "sweep" ? Math.min(rawDistance, 1 - rawDistance) : rawDistance;
    const width = command.type === "sweep" ? 0.36 : 0.3;
    const envelope =
      command.type === "ripple" ? ease(travel / 0.16) * ease((1 - travel) / 0.23) : 1;
    const strength = ease(1 - distance / width) * envelope;
    return {
      rgb: palette(command.colors, elapsed / duration, ease(wrap(elapsed / duration))),
      brightness: Math.round(entry.settings.brightnessLimit * (0.13 + 0.87 * strength)),
      phase: Math.floor(elapsed / 125),
    };
  }
  if (command.type === "breathe") {
    const phase = (elapsed % duration) / duration;
    return {
      rgb: command.colors[0],
      brightness: Math.round(
        entry.settings.brightnessLimit * (0.25 + 0.75 * ((1 - Math.cos(phase * Math.PI * 2)) / 2)),
      ),
      phase: Math.floor(elapsed / (duration / 2)),
    };
  }
  const position = elapsed / duration;
  if (command.softEdges && command.type === "chase") {
    const offset = fixtureCount > 1 || entry.spatialOffset !== undefined ? spatialOffset : 0.5;
    const distance = wrap(position - offset + 0.5) - 0.5;
    const strength = ease(1 - Math.abs(distance) / (distance >= 0 ? 0.44 : 0.18));
    return {
      rgb: palette(command.colors, position + offset * 0.55),
      brightness: Math.round(entry.settings.brightnessLimit * (0.17 + 0.83 * strength)),
      phase: Math.floor(elapsed / 125),
    };
  }
  if (command.softEdges && command.type === "cycle") {
    return {
      rgb: palette(command.colors, position, ease((wrap(position) - 0.66) / 0.34)),
      brightness: entry.settings.brightnessLimit,
      phase: Math.floor(position),
    };
  }
  const smooth = ["fade", "rainbow", "wave"].includes(command.type);
  return {
    rgb: palette(
      command.colors,
      position,
      smooth ? (command.type === "fade" ? ease(wrap(position)) : wrap(position)) : 0,
    ),
    brightness: entry.settings.brightnessLimit,
    phase: smooth ? Math.floor(elapsed / 333) : Math.floor(position),
  };
}

module.exports = function renderEffectFrame(entry, at, lightingLayout) {
  const { command, settings, fixture } = entry;
  if (command.strip) {
    const fallback = (entry.fixtureIndex + 0.5) / Math.max(1, entry.fixtureCount);
    const position =
      entry.fixtureCount > 1 ? (lightingLayout?.placement?.(fixture.id)?.x ?? fallback) : fallback;
    const state = renderStrip(entry, at, position);
    return {
      ...(state.__wizSegments && { state }),
      rgb: { r: state.r, g: state.g, b: state.b },
      brightness: state.dimming,
      phase: Math.floor((at - entry.startedAt) / 100),
    };
  }
  const frame = renderRoom(entry, at, lightingLayout);
  const sceneId = entry.stripGeometry?.sceneId ?? 258;
  const transportSegments = entry.stripGeometry?.segments ?? entry.stripCapabilities?.segments ?? 1;
  if (!(entry.stripCapabilities?.segments > 1) || entry.previousState?.value.sceneId === sceneId)
    return frame;
  const placement = lightingLayout?.placement?.(fixture.id);
  const segments = Math.min(
    entry.stripGeometry?.visibleSegments || placement?.visibleSegments || transportSegments,
    transportSegments,
  );
  const zones =
    entry.zones ||
    model.stripZones(segments).map(({ zone, center, width }) => ({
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
  const state = stripFrame(
    { zones, segments, transportSegments, sceneId },
    settings.brightnessLimit,
    (point) => {
      let offset = settings.spatialDirection === "right-left" ? 1 - point.segment : point.segment;
      if (settings.spatialDirection === "front-rear") offset = point.y;
      if (settings.spatialDirection === "rear-front") offset = 1 - point.y;
      if (settings.spatialDirection === "clockwise")
        offset = (Math.atan2(point.y - 0.5, point.x - 0.5) + Math.PI) / (Math.PI * 2);
      const phaseOffset = ["cycle", "fade", "breathe"].includes(command.type)
        ? offset * command.durationMs * 0.75
        : 0;
      return renderRoom(
        { ...entry, spatialOffset: offset, phaseOffset, fixtureCount: segments },
        at,
        lightingLayout,
      );
    },
  );
  return { ...frame, state };
};
