/** Trusted per-fixture scene intent. Non-reactive roles share Rave ownership,
 * lifetime and restoration, but never derive their brightness from audio.
 * Dimming only reduces acquired starting brightness and preserves color.
 * An already-off fixture stays off. Baselines never reach the browser.
 */
const fault = () =>
  Object.assign(Error("invalid_music_fixture_behavior"), {
    code: "invalid_music_fixture_behavior",
  });
function validate(row) {
  const group = row.roomGroup;
  if (
    group !== undefined &&
    (!group ||
      typeof group !== "object" ||
      Array.isArray(group) ||
      Object.keys(group).some((key) => !["name", "ceiling", "motion"].includes(key)) ||
      typeof group.name !== "string" ||
      group.name !== group.name.trim() ||
      !group.name.length ||
      group.name.length > 40 ||
      /[\u0000-\u001f\u007f]/.test(group.name) ||
      !Number.isInteger(group.ceiling) ||
      group.ceiling < 10 ||
      group.ceiling > 100 ||
      (group.motion !== undefined &&
        (!Number.isInteger(group.motion) || group.motion < 0 || group.motion > 100)))
  )
    throw fault();
  if (
    row.wizResponse !== undefined &&
    !require("./wiz-response.cjs").modes.includes(row.wizResponse)
  )
    throw fault();
  if (row.stripEffects !== undefined && !require("./wiz-strip.cjs").validate(row.stripEffects))
    throw fault();
  if (
    row.assignedPalette !== undefined &&
    (!Array.isArray(row.assignedPalette) ||
      row.assignedPalette.length < 2 ||
      row.assignedPalette.length > 8 ||
      !row.assignedPalette.every((c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c)))
  )
    throw fault();
  if (
    row.assignedEffect !== undefined &&
    !["pulse", "wave", "bounce", "handoff"].includes(
      require("./legacy-response.cjs").effect(row.assignedEffect),
    )
  )
    throw fault();
  if (
    row.raveBehavior !== undefined &&
    !["reactive", "dim", "steady", "off"].includes(row.raveBehavior)
  )
    throw fault();
  for (const [key, min, max] of [
    ["sceneBrightness", 1, 100],
    ["sceneFadeMs", 0, 10000],
    ["colorSlot", 0, 7],
    ["outOfSync", 0, 100],
  ])
    if (row[key] !== undefined && (!Number.isInteger(row[key]) || row[key] < min || row[key] > max))
      throw fault();
  return row;
}
function sceneFrame(fixture, frame, config, baseline, elapsed) {
  const behavior = fixture.raveBehavior || "reactive";
  if (behavior === "reactive") return frame;
  const slot = fixture.colorSlot || 0,
    hex = config.palette[slot % config.palette.length];
  const rgb = Object.fromEntries(
    ["r", "g", "b"].map((k, i) => [k, parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)]),
  );
  if (behavior === "off") return { ...frame, brightness: 0, sceneNative: { on: false } };
  const level = Math.min(
    config.maximumBrightness,
    Math.max(fixture.brand === "wiz" ? 10 : 1, fixture.sceneBrightness ?? 10),
  );
  if (behavior === "steady") return { ...frame, rgb, brightness: level };
  const on = baseline?.on !== false && baseline?.state !== false;
  if (!on) return { ...frame, brightness: 0, sceneNative: { on: false } };
  const start =
    fixture.brand === "hue" ? (Number(baseline?.bri) * 100) / 254 : Number(baseline?.dimming);
  if (!Number.isFinite(start))
    throw Object.assign(Error("music_scene_baseline_unavailable"), {
      code: "music_scene_baseline_unavailable",
    });
  const target = Math.min(start, level),
    fade = fixture.sceneFadeMs ?? 1500;
  const t = fade ? Math.max(0, Math.min(1, elapsed / fade)) : 1;
  const brightness = on
    ? Math.min(config.maximumBrightness, start + (target - start) * t * t * (3 - 2 * t))
    : 0;
  const native = !on
    ? { on: false }
    : fixture.brand === "hue"
      ? {
          on: true,
          bri: Math.max(
            1,
            Math.min(
              Math.floor((config.maximumBrightness * 254) / 100),
              Math.round((brightness * 254) / 100),
            ),
          ),
          transitiontime: 0,
        }
      : { on: true, dimming: Math.max(fixture.brand === "wiz" ? 10 : 1, Math.round(brightness)) };
  return { ...frame, brightness, sceneNative: native };
}
function groupLimits(fixtures) {
  const groups = new Map();
  for (const { roomGroup: group } of fixtures) {
    if (!group) continue;
    const key = group.name.toLowerCase();
    const current = groups.get(key);
    groups.set(key, {
      ceiling: Math.min(group.ceiling, current?.ceiling ?? 100),
      motion: Math.min(group.motion ?? 100, current?.motion ?? 100),
    });
  }
  return groups;
}

function fixtureSettings(config, fixture, groups) {
  const group = groups.get(fixture.roomGroup?.name.toLowerCase());
  if (!group) return config;
  const ceiling = Math.min(config.maximumBrightness, group.ceiling);
  const floor = Math.min(config.minimumBrightness, ceiling);
  const reactive = !fixture.raveBehavior || fixture.raveBehavior === "reactive";
  const maximumBrightness = reactive ? floor + ((ceiling - floor) * group.motion) / 100 : ceiling;
  const scale = fixture.brand === "hue" ? 2.54 : 1;
  return {
    ...config,
    minimumBrightness: Math.min(floor, Math.floor(maximumBrightness * scale) / scale),
    maximumBrightness,
  };
}

module.exports = { validate, sceneFrame, groupLimits, fixtureSettings };
