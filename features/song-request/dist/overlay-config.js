const { text, integer } = require("./normalized-values");
/**
 * Overlay configuration migration and validation.
 * Bound numeric frames, colors, segments, and information blocks before rendering.
 * Legacy flow layouts and the explicit canvas representation must both remain
 * loadable. The editor and OBS renderer consume this same normalized model so a
 * saved compact layout cannot silently acquire different dimensions in OBS.
 */
const OVERLAY_BLOCK_KINDS = Object.freeze([
  "label",
  "title",
  "artists",
  "album",
  "artwork",
  "meta",
  "provider",
  "time",
  "remaining",
  "progress",
  "queue",
]);
const OVERLAY_BLOCK_SIZES = Object.freeze(["inherit", "small", "medium", "large", "display"]);
const OVERLAY_FONTS = Object.freeze(["inherit", "system", "serif", "mono", "cjk"]);
const DEFAULT_OVERLAY = Object.freeze({
  version: 3,
  preset: "classic",
  flow: "column",
  anchor: "top-left",
  separated: false,
  width: 320,
  autoHeight: true,
  height: 130,
  contentAlign: "start",
  scale: 100,
  gap: 6,
  blockGap: 3,
  padding: 10,
  radius: 4,
  opacity: 78,
  accentWidth: 4,
  shadow: 70,
  accent: "#e21d48",
  surface: "#05070c",
  text: "#ffffff",
  muted: "#b8c2d8",
  motion: "subtle",
  followAppColors: true,
  skin: "classic",
  font: "system",
  titleMode: "scroll",
  artworkSize: 110,
  accentPosition: "left",
  borderWidth: 0,
  borderColor: "#303542",
  hidePaused: false,
  pauseHideSeconds: 5,
  hideStopped: false,
  hideLoading: false,
  providerColors: false,
  accentSource: "theme",
  colorFade: false,
  surfaceEffect: "preset",
  remainingTime: false,
  segments: Object.freeze([
    Object.freeze({
      id: "main",
      enabled: true,
      direction: "column",
      align: "left",
      size: "wide",
      blocks: Object.freeze([
        Object.freeze({ id: "now-playing", kind: "label" }),
        Object.freeze({ id: "song-title", kind: "title" }),
        Object.freeze({ id: "song-artists", kind: "artists" }),
        Object.freeze({ id: "playback-meta", kind: "meta" }),
        Object.freeze({ id: "playback-progress", kind: "progress" }),
        Object.freeze({ id: "up-next", kind: "queue", count: 3 }),
      ]),
    }),
  ]),
});

function overlayFrom(input, fallback = DEFAULT_OVERLAY) {
  const rawSource = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const legacyClassic =
    rawSource.version === 2 &&
    rawSource.preset === "classic" &&
    ((rawSource.width === 660 && rawSource.padding === 16 && rawSource.opacity === 90) ||
      (rawSource.width === 560 && rawSource.padding === 10 && rawSource.opacity === 0) ||
      (rawSource.width === 320 && rawSource.padding === 10 && rawSource.opacity === 0));
  const source = legacyClassic
    ? {
        ...rawSource,
        anchor: "top-left",
        width: 320,
        gap: 6,
        blockGap: 3,
        padding: 10,
        radius: 4,
        opacity: 78,
      }
    : rawSource;
  const color = (value, previous) =>
    /^#[0-9a-fA-F]{6}$/.test(String(value || "")) ? String(value).toLowerCase() : previous;
  const oneOf = (value, values, previous) => (values.includes(value) ? value : previous);
  const optionalInteger = (value, minimum, maximum) => {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isInteger(number) && number >= minimum && number <= maximum ? number : null;
  };
  const blockStyleFrom = (value) => {
    const style = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    return Object.freeze({
      ...(["elapsed", "remaining", "elapsed-total", "remaining-total", "total"].includes(
        style.clockMode,
      )
        ? { clockMode: style.clockMode }
        : {}),
      ...(["scroll", "wrap", "ellipsis"].includes(style.overflowMode)
        ? { overflowMode: style.overflowMode }
        : {}),
      ...(style.artFit === "contain" ? { artFit: "contain" } : {}),
      ...(style.barDirection === "reverse" ? { barDirection: "reverse" } : {}),
      size: oneOf(style.size, OVERLAY_BLOCK_SIZES, "inherit"),
      font: oneOf(style.font, OVERLAY_FONTS, "inherit"),
      align: oneOf(style.align, ["left", "center", "right"], "left"),
      color: color(style.color, ""),
      bold: style.bold === true,
      italic: style.italic === true,
      uppercase: style.uppercase === true,
    });
  };
  const segmentStyleFrom = (value) => {
    const style = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    return Object.freeze({
      surface: color(style.surface, ""),
      accent: color(style.accent, ""),
      opacity: optionalInteger(style.opacity, 0, 100),
      padding: optionalInteger(style.padding, 0, 48),
      radius: optionalInteger(style.radius, 0, 48),
      accentWidth: optionalInteger(style.accentWidth, 0, 12),
    });
  };
  const sourceSegments = Array.isArray(source.segments)
    ? source.segments.slice(0, 8)
    : fallback.segments;
  const frameFrom = (frame) =>
    frame && typeof frame === "object"
      ? Object.freeze({
          x: integer(frame.x, 0, 960, 0),
          y: integer(frame.y, 0, 600, 0),
          width: integer(frame.width, 1, 960, 100),
          height: integer(frame.height, 1, 600, 30),
        })
      : null;
  const cropFrom = (crop = {}, frame = {}) => {
    const left = integer(crop.left, 0, Math.max(0, (frame?.width || 1) - 1), 0);
    const top = integer(crop.top, 0, Math.max(0, (frame?.height || 1) - 1), 0);
    return {
      left,
      top,
      right: integer(crop.right, 0, Math.max(0, (frame?.width || 1) - left - 1), 0),
      bottom: integer(crop.bottom, 0, Math.max(0, (frame?.height || 1) - top - 1), 0),
    };
  };
  const hierarchy = source.hierarchy === true;
  const layerOptions = (raw) => ({
    ...(hierarchy && typeof raw.parent === "string" ? { parent: text(raw.parent, 40) } : {}),
    ...Object.fromEntries(
      ["freeform", "scaleChildren", "fitChildren"]
        .filter((key) => hierarchy && raw[key] === true)
        .map((key) => [key, true]),
    ),
    ...(["linear", "radial", "points"].includes(raw.gradient?.mode) &&
    Array.isArray(raw.gradient.points) &&
    raw.gradient.points.length >= 2
      ? {
          gradient: {
            mode: raw.gradient.mode,
            points: raw.gradient.points.slice(0, 8).map((entry) => ({
              x: integer(entry?.x, 0, 100, 50),
              y: integer(entry?.y, 0, 100, 50),
              color: /^#[0-9a-f]{6}$/i.test(entry?.color || "") ? entry.color : "#ffffff",
            })),
          },
        }
      : {}),
  });
  const seen = new Set();
  const seenBlocks = new Set();
  const segments = [];
  for (const raw of sourceSegments) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const id = text(raw.id, 40).toLowerCase();
    if (!/^[a-z][a-z0-9-]{1,39}$/.test(id) || seen.has(id) || (hierarchy && seenBlocks.has(id)))
      continue;
    seen.add(id);
    const explicitBlocks = Array.isArray(raw.blocks);
    let rawBlocks = explicitBlocks ? raw.blocks : [];
    if (!rawBlocks.length && raw.kind) {
      if (raw.kind === "track")
        rawBlocks = [
          "label",
          "title",
          ...(raw.variant === "title" ? [] : ["artists"]),
          ...(raw.variant === "full" ? ["album"] : []),
        ].map((kind, index) => ({ id: `${id}-${kind}-${index}`, kind }));
      else if (raw.kind === "playback")
        rawBlocks = [
          ...(raw.variant === "progress" ? [] : ["meta"]),
          ...(raw.variant === "time" ? [] : ["progress"]),
        ].map((kind, index) => ({ id: `${id}-${kind}-${index}`, kind }));
      else rawBlocks = [{ id: `${id}-${raw.kind}`, kind: raw.kind, count: raw.count }];
    }
    const blocks = [];
    for (const rawBlock of rawBlocks.slice(0, 32)) {
      if (seenBlocks.size >= 32) break;
      const kind = oneOf(rawBlock?.kind, OVERLAY_BLOCK_KINDS, "");
      const blockId = text(rawBlock?.id, 40).toLowerCase();
      if (
        !kind ||
        !/^[a-z][a-z0-9-]{1,39}$/.test(blockId) ||
        seenBlocks.has(blockId) ||
        (hierarchy && seen.has(blockId))
      )
        continue;
      seenBlocks.add(blockId);
      blocks.push({
        id: blockId,
        kind,
        ...layerOptions(rawBlock),
        ...(hierarchy || rawBlock.absolute === true ? { absolute: true } : {}),
        ...(rawBlock.enabled === false ? { enabled: false } : {}),
        ...(text(rawBlock.name, 40) ? { name: text(rawBlock.name, 40) } : {}),
        ...(Number.isInteger(rawBlock.stack) ? { stack: integer(rawBlock.stack, 1, 40, 1) } : {}),
        frame: frameFrom(rawBlock.frame || (hierarchy ? {} : null)),
        crop: cropFrom(rawBlock.crop, rawBlock.frame),
        contentScale: Math.max(0.05, Math.min(20, Number(rawBlock.contentScale) || 1)),
        lockSize: rawBlock.lockSize === true,
        lockRatio: rawBlock.lockRatio === true,
        count: kind === "queue" ? integer(rawBlock.count, 1, 5, 3) : undefined,
        style: blockStyleFrom(rawBlock.style),
      });
    }
    if (!blocks.length && !explicitBlocks) continue;
    segments.push({
      id,
      ...layerOptions(raw),
      ...(hierarchy && raw.hideWhenEmpty === true ? { hideWhenEmpty: true } : {}),
      ...(hierarchy && raw.internal === true ? { internal: true } : {}),
      name: text(raw.name, 40) || `Segment ${segments.length + 1}`,
      ...(Number.isInteger(raw.stack) ? { stack: integer(raw.stack, 1, 40, 1) } : {}),
      enabled: !(hierarchy && raw.internal) && raw.enabled !== false,
      direction: oneOf(raw.direction, ["column", "row"], "column"),
      align: oneOf(raw.align, ["left", "center", "right"], "left"),
      wrap: raw.wrap !== false,
      frame: frameFrom(raw.frame || (hierarchy ? {} : null)),
      crop: cropFrom(raw.crop, raw.frame),
      lockSize: raw.lockSize === true,
      lockRatio: raw.lockRatio === true,
      scaleContents: raw.scaleContents !== false,
      shape: oneOf(
        raw.shape,
        [
          "rectangle",
          "rounded",
          "ellipse",
          "triangle",
          "diamond",
          "hexagon",
          "chevron",
          "parallelogram",
          "star",
        ],
        "rectangle",
      ),
      size: oneOf(raw.size, ["compact", "wide", "full"], "wide"),
      style: segmentStyleFrom(raw.style),
      blocks: Object.freeze(blocks),
    });
  }
  if (!segments.length) return overlayFrom(DEFAULT_OVERLAY, DEFAULT_OVERLAY);
  if (hierarchy) {
    const layers = new Map(
      segments.flatMap((row) => [row, ...row.blocks]).map((row) => [row.id, row]),
    );
    for (const layer of layers.values()) {
      const visited = new Set([layer.id]);
      for (let id = layer.parent; id; id = layers.get(id).parent) {
        if (!layers.has(id) || visited.has(id)) {
          delete layer.parent;
          break;
        }
        visited.add(id);
      }
    }
  }
  for (const row of segments) {
    row.blocks.forEach(Object.freeze);
    Object.freeze(row);
  }
  const chains = [];
  const chainMembers = new Set();
  const chainIds = new Set();
  for (const raw of Array.isArray(source.chains) ? source.chains.slice(0, 20) : []) {
    const id = text(raw?.id, 40);
    if (!/^[a-z][a-z0-9-]{1,39}$/.test(id) || chainIds.has(id) || !Array.isArray(raw.members))
      continue;
    const members = [...new Set(raw.members.slice(0, 40))].filter(
      (member) => !chainMembers.has(member) && (seen.has(member) || seenBlocks.has(member)),
    );
    if (members.length < 2) continue;
    chainIds.add(id);
    members.forEach((member) => chainMembers.add(member));
    chains.push(
      Object.freeze({ id, name: text(raw.name, 40) || "Chain", members: Object.freeze(members) }),
    );
  }
  return Object.freeze({
    version: 3,
    ...(hierarchy ? { hierarchy: true } : {}),
    ...(chains.length ? { chains: Object.freeze(chains) } : {}),
    preset: oneOf(
      source.preset,
      [
        "classic",
        "custom",
        "album-card",
        "ribbon",
        "minimal",
        "broadcast",
        "split-panels",
        "spotlight",
        "two-column",
        "compact-countdown",
        "lower-third",
      ],
      fallback.preset,
    ),
    flow: oneOf(source.flow, ["column", "row", "grid"], fallback.flow),
    followAppColors: source.followAppColors !== false,
    layoutMode: hierarchy ? "canvas" : oneOf(source.layoutMode, ["flow", "canvas"], "flow"),
    hidePaused: source.hidePaused === true,
    pauseHideSeconds: integer(source.pauseHideSeconds, 1, 120, fallback.pauseHideSeconds || 5),
    hideStopped: source.hideStopped === true,
    hideLoading: source.hideLoading === true,
    providerColors: source.providerColors === true,
    accentSource: oneOf(source.accentSource, ["theme", "custom", "provider", "artwork"], "theme"),
    colorFade: source.colorFade === true,
    surfaceEffect: oneOf(
      source.surfaceEffect,
      ["preset", "solid", "glass", "transparent"],
      "preset",
    ),
    remainingTime: source.remainingTime === true,
    skin: oneOf(
      source.skin,
      ["classic", "glass", "duo", "neon", "broadcast", "vinyl", "minimal", "editorial"],
      fallback.skin || "classic",
    ),
    font: oneOf(source.font, ["system", "serif", "mono", "cjk"], fallback.font || "system"),
    titleMode: oneOf(
      source.titleMode,
      ["scroll", "ellipsis", "wrap"],
      fallback.titleMode || "scroll",
    ),
    artworkSize: integer(source.artworkSize, 40, 200, fallback.artworkSize || 110),
    accentPosition: oneOf(
      source.accentPosition,
      ["left", "top", "bottom", "right", "none"],
      fallback.accentPosition || "left",
    ),
    borderWidth: integer(source.borderWidth, 0, 6, fallback.borderWidth || 0),
    borderColor: color(source.borderColor, fallback.borderColor || "#303542"),
    anchor: oneOf(
      source.anchor,
      ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"],
      fallback.anchor,
    ),
    separated: typeof source.separated === "boolean" ? source.separated : fallback.separated,
    width: integer(source.width, 240, 960, fallback.width),
    autoHeight: typeof source.autoHeight === "boolean" ? source.autoHeight : fallback.autoHeight,
    height: integer(source.height, 32, 600, fallback.height),
    contentAlign: oneOf(source.contentAlign, ["start", "center", "end"], fallback.contentAlign),
    scale: integer(source.scale, 75, 150, fallback.scale),
    gap: integer(source.gap, 0, 40, fallback.gap),
    blockGap: integer(source.blockGap, 0, 24, fallback.blockGap),
    padding: integer(source.padding, 0, 36, fallback.padding),
    radius: integer(source.radius, 0, 40, fallback.radius),
    opacity: integer(source.opacity, 0, 100, fallback.opacity),
    accentWidth: integer(source.accentWidth, 0, 12, fallback.accentWidth),
    shadow: integer(source.shadow, 0, 100, fallback.shadow),
    accent: color(source.accent, fallback.accent),
    surface: color(source.surface, fallback.surface),
    text: color(source.text, fallback.text),
    muted: color(source.muted, fallback.muted),
    motion: oneOf(source.motion, ["off", "subtle", "slide"], fallback.motion),
    segments: Object.freeze(segments),
  });
}

module.exports = { DEFAULT_OVERLAY, OVERLAY_BLOCK_KINDS, overlayFrom };
