const model = require("../../../public/core/room-animation-model");
const { createHueStateFromRgb, createWizStateFromRgb } = require("../colors/color-space");
const { pack } = require("../../../public/core/wiz-segment-runs");

function stripFrame(target, limit, sample) {
  const ceiling = Math.max(10, Math.floor(limit));
  const pixels = target.zones.map(({ point, width }) => {
    const zone = sample(point);
    const [r, g, b] = Array.isArray(zone.rgb) ? zone.rgb : [zone.rgb.r, zone.rgb.g, zone.rgb.b];
    const dimming = Math.floor((Math.min(limit, zone.brightness) * 100) / ceiling);
    return dimming
      ? { r, g, b, dimming, width, priority: zone.priority }
      : { r: 0, g: 0, b: 0, dimming, width, priority: zone.priority };
  });
  const removed = (target.transportSegments || target.segments) - target.segments;
  if (removed > 0) pixels.push({ r: 0, g: 0, b: 0, dimming: 0, width: removed, priority: 2 });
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
  if (zones) return stripFrame(target, limit, sample);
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

function makeTarget(fixture, placement, index, total, capability, geometry, lease) {
  const position = model.point(fixture.id, placement, index, total);
  const sceneId = geometry?.sceneId ?? 258;
  const transportSegments =
    capability?.segments > 1 && lease.baseline?.sceneId !== sceneId
      ? (geometry?.segments ?? capability.segments)
      : 1;
  const segments = Math.min(placement?.visibleSegments || transportSegments, transportSegments);
  const zones =
    transportSegments > 1
      ? model.stripZones(segments).map(({ zone, width, center }) => ({
          width,
          point: model.point(fixture.id, placement, index, total, center, zone),
        }))
      : null;
  return {
    fixture,
    position,
    zones,
    segments,
    transportSegments,
    sceneId,
    token: lease.token,
  };
}

module.exports = { frameState, makeTarget, solidState, stripFrame };
