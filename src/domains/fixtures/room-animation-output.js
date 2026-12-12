const model = require("../../../public/core/room-animation-model");
const { createHueStateFromRgb, createWizStateFromRgb } = require("../colors/color-space");
const { pack } = require("../../../public/core/wiz-segment-runs");

function stripFrame(target, limit, sample) {
  const ceiling = Math.max(10, Math.floor(limit));
  const pixels = target.zones.map(({ point, width }) => {
    const zone = sample(point);
    const [r, g, b] = Array.isArray(zone.rgb) ? zone.rgb : [zone.rgb.r, zone.rgb.g, zone.rgb.b];
    const level = Math.min(limit, zone.brightness);
    const dimming = target.nativeAddressable
      ? Math.round(level)
      : Math.floor((level * 100) / ceiling);
    return dimming
      ? { r, g, b, dimming, width, priority: zone.priority }
      : { r: 0, g: 0, b: 0, dimming, width, priority: zone.priority };
  });
  const removed = (target.transportSegments || target.segments) - target.segments;
  if (removed > 0) pixels.push({ r: 0, g: 0, b: 0, dimming: 0, width: removed, priority: 2 });
  if (target.nativeAddressable)
    return { on: pixels.some(({ dimming }) => dimming > 0), __addressable: pixels };
  if (pixels.every(({ dimming }) => dimming === 0)) return { on: false };
  return {
    on: true,
    dimming: ceiling,
    __wizSegments: { sceneId: target.sceneId, zones: pack(pixels) },
  };
}

function frameState(run, target, time, limit) {
  const { fixture, position, zones } = target;
  const sample = (point) => {
    const frame = run.render(time, point);
    return { ...frame, brightness: frame.brightness * ((run.tuning?.brightness ?? 100) / 100) };
  };
  if (zones) {
    const grouped =
      target.groupedZones &&
      (run.program ||
        (run.animation?.mode !== "steps" && !model.activeSteps(run.animation).length));
    return stripFrame(grouped ? { ...target, zones: target.groupedZones } : target, limit, sample);
  }
  const frame = sample(position);
  const [r, g, b] = frame.rgb;
  return solidState(fixture, { r, g, b }, Math.min(limit, frame.brightness));
}

function solidState(fixture, rgb, level) {
  if (level <= 0) return { on: false };
  if (fixture.brand === "hue") {
    return createHueStateFromRgb(rgb, {
      brightness: Math.round(level * 2.54),
      transitiontime: 0,
    });
  }
  return createWizStateFromRgb(rgb, {
    dimming: fixture.brand === "wiz" ? Math.max(10, Math.round(level)) : Math.round(level),
  });
}

function stripCapacity(placement, capability, geometry, baseline) {
  const sceneId = geometry?.sceneId ?? 258;
  const nativeAddressable = Number.isInteger(capability?.units) && capability.units > 0;
  const transportSegments = nativeAddressable
    ? capability.units
    : capability?.segments > 1 && baseline?.sceneId !== sceneId
      ? (geometry?.segments ?? capability.segments)
      : 1;
  const segments = Math.min(placement?.visibleSegments || transportSegments, transportSegments);
  return {
    sceneId,
    nativeAddressable,
    transportSegments,
    segments,
    addressable: transportSegments > 1 || nativeAddressable,
  };
}

function makeTarget(fixture, placement, index, total, capability, geometry, lease) {
  const position = model.point(fixture.id, placement, index, total);
  const unit = capability?.kind === "pixel" ? "pixel" : "segment";
  const { sceneId, nativeAddressable, transportSegments, segments, addressable } = stripCapacity(
    placement,
    capability,
    geometry,
    lease.baseline,
  );
  const pointAt = (center, zone) => model.point(fixture.id, placement, index, total, center, zone);
  const group = placement?.unitsPerColor || 1;
  const zonePoints = (size = 1) =>
    model.stripZones(segments, size).map(({ zone, width, center }) => ({
      width,
      point:
        size === 1
          ? model.withStripGroup(pointAt(center, zone), zone, segments, group, pointAt)
          : pointAt(center, zone),
    }));
  const zones = addressable ? zonePoints() : null;
  return {
    fixture,
    position,
    zones,
    groupedZones:
      zones && placement?.unitsPerColor > 1 ? zonePoints(placement.unitsPerColor) : null,
    unit,
    nativeAddressable,
    segments,
    transportSegments,
    sceneId,
    token: lease.token,
  };
}

module.exports = { frameState, makeTarget, solidState, stripCapacity, stripFrame };
