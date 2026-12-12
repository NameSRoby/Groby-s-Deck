// Shared by LED Control, Timeline previews, and fixture playback.
((root, factory) => {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GrobyLightEffects = factory();
})(globalThis, () => {
  const primary = ["#ff1838", "#12eb70", "#145cff"];
  const coast = ["#185bff", "#0ae7c0", "#8038ff"];
  const room = [
    [
      "cycle",
      "Cycle",
      "Distinct colors with a short, eased change",
      primary,
      "cycle red, green, blue",
    ],
    [
      "fade",
      "Fade",
      "Smooth blends across the room",
      ["#8338ff", "#00e3ff"],
      "fade purple, cyan slow",
    ],
    ["breathe", "Breathe", "Brightness swells and recedes", ["#155cff"], "breathe deep blue"],
    [
      "rainbow",
      "Rainbow",
      "Spectrum spread across the room",
      ["#ff1438", "#ff8c1a", "#ffe32b", "#18ef64", "#03e1ff", "#3560ff", "#c832ff"],
      "rainbow",
    ],
    ["wave", "Wave", "Moving color gradient", primary, "wave red, green, blue"],
    ["sweep", "Sweep", "Directional bright pulse", ["#16e7ff", "#993cff"], "sweep cyan, purple"],
    [
      "ripple",
      "Ripple",
      "Pulse expanding from the origin",
      ["#eef7ff", "#155cff"],
      "ripple white, blue",
    ],
    ["chase", "Chase", "A traveling pulse with a soft tail", primary, "chase red, green, blue"],
  ];
  const strips = [
    [
      "wipe",
      "Color Curtain",
      "A soft edge reveals the next color along the strip",
      ["#ff1900", "#0054ff", "#00e44d"],
    ],
    [
      "caustics",
      "Tidal Caustics",
      "Crossing bands of blue and teal light drift like reflections in water",
      ["#000ed9", "#007aff", "#00eaa0"],
    ],
    [
      "marquee",
      "Marquee",
      "Three rows of colored lights take turns along the strip",
      ["#ff2600", "#00d94c", "#1450ff"],
    ],
    [
      "firelight",
      "Firelight",
      "Warm light flickers in overlapping pockets",
      ["#9f0b00", "#ff3400", "#ffad08"],
    ],
    [
      "rainbow",
      "Strip Rainbow",
      "A full spectrum rolls from one end to the other",
      ["#ff1838", "#ff8c1a", "#ffe32b", "#18ef64", "#03e1ff", "#3560ff", "#c832ff"],
    ],
    [
      "gradient",
      "Strip Gradient",
      "A stationary blend from the first color to the last",
      ["#3b39f4", "#1de6b9"],
    ],
    [
      "bands",
      "Color Bands",
      "Soft-edged stripes travel down the strip",
      ["#ff284f", "#ffde57", "#347dff"],
    ],
    [
      "liquid",
      "Liquid Flow",
      "Water-like currents move down the strip",
      ["#011570", "#04a1ea", "#06e992"],
    ],
    ["tide", "Color Tide", "Overlapping color bands roll along the strip", coast],
    ["shimmer", "Shimmer", "Small highlights move over a colored background", coast],
    ["scanner", "Scanner", "A narrow beam sweeps back and forth", coast],
    ["split", "Split Wave", "Two waves travel out from the center", coast],
    ["trail", "Comet Trail", "A bright head leaves a tapering trail", coast],
    [
      "aurora",
      "Aurora Ribbons",
      "Soft ribbons fold through green, violet and blue",
      ["#14277e", "#36f1bc", "#a867ff"],
    ],
    [
      "embers",
      "Ember Drift",
      "Warm flecks rise through a red glow",
      ["#721734", "#ff4f19", "#ffcf74"],
    ],
    [
      "prism",
      "Prism Weave",
      "Two bands of color cross in opposite directions",
      ["#1ae5ff", "#ff22a8", "#ffe169"],
    ],
    [
      "meteor",
      "Meteor Shower",
      "Overlapping light streaks cross the strip",
      ["#15176e", "#6dbfff", "#f7eaff"],
    ],
    [
      "runners",
      "Neon Runners",
      "Two bright runners chase each other around the strip",
      ["#0b2792", "#2dfc80", "#ff44cc"],
    ],
  ];
  const catalog = [
    ...room.map(([id, name, description, colors, command]) => ({
      id,
      name,
      description,
      colors,
      command,
    })),
    ...strips.map(([strip, name, description, colors]) => ({
      id: "strip-" + strip,
      name,
      description,
      colors,
      strip,
      command: "strip " + strip,
    })),
  ];
  const byId = Object.fromEntries(catalog.map((effect) => [effect.id, effect]));
  for (const effect of catalog) {
    effect.defaultSpeed =
      effect.id === "fade"
        ? 45
        : effect.id === "breathe"
          ? 48
          : ["scanner", "trail", "runners", "meteor", "marquee", "wipe"].includes(effect.strip)
            ? 58
            : 66;
    effect.directional =
      Boolean(effect.strip) || ["rainbow", "wave", "sweep", "ripple", "chase"].includes(effect.id);
    effect.variableWidth = [
      "sweep",
      "ripple",
      "chase",
      "scanner",
      "split",
      "trail",
      "meteor",
      "runners",
    ].includes(effect.strip || effect.id);
  }
  const directions = {
    "left-right": "Left to right",
    "right-left": "Right to left",
    "front-rear": "Front to back",
    "rear-front": "Back to front",
    clockwise: "Clockwise",
    "strip-forward": "Start to end of strip",
    "strip-reverse": "End to start of strip",
  };
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const wrap = (x) => x - Math.floor(x);
  const crest = (x) => 0.5 + 0.5 * Math.cos(x * Math.PI * 2);
  function ease(value) {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  }
  const rgb = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  function toHsv([r, g, b]) {
    const high = Math.max(r, g, b);
    const range = high - Math.min(r, g, b);
    const sector = !range
      ? 0
      : high === r
        ? (g - b) / range
        : high === g
          ? 2 + (b - r) / range
          : 4 + (r - g) / range;
    return [wrap(sector / 6), high ? range / high : 0, high];
  }
  const lerp = (a, b, t) => a + (b - a) * t;
  function mixColor(a, b, t) {
    if (t <= 0) return a;
    if (t >= 1) return b;
    const [ah, as, av] = toHsv(a);
    const [bh, bs, bv] = toHsv(b);
    const from = as ? ah : bh;
    const to = bs ? bh : ah;
    const hue = 6 * wrap(from + (wrap(to - from + 0.5) - 0.5) * t);
    const sat = !av ? bs : !bv ? as : lerp(as, bs, t);
    const value = lerp(av, bv, t);
    return [5, 3, 1].map((offset) => {
      const channel = (offset + hue) % 6;
      return value * (1 - sat * Math.max(0, Math.min(channel, 4 - channel, 1)));
    });
  }
  function palette(colors, phase, smooth = (value) => value) {
    const position = wrap(phase / colors.length) * colors.length;
    const index = Math.floor(position);
    const a = colors[index % colors.length];
    const b = colors[(index + 1) % colors.length];
    const t = smooth(wrap(position));
    return mixColor(a, b, t);
  }
  const span = (phase, point) => wrap(phase - point + 0.5) - 0.5;
  const beam = (distance, width) => ease(1 - Math.abs(distance) / width);
  const tail = (distance, width) => beam(distance, width * (distance >= 0 ? 1 : 0.42));
  const stripMotion = {
    scanner: (travel, x, width, time) => beam(x - crest(time * 0.3), width * 0.65),
    split(travel, x, width) {
      const progress = wrap(travel);
      return (
        beam(2 * Math.abs(x - 0.5) - progress, width) *
        ease(progress / 0.17) *
        ease((1 - progress) / 0.25)
      );
    },
    embers: (travel, x) => crest(3 * x - travel + 0.21 * crest(7 * x - travel)) ** 4,
    meteor: (travel, x, width) =>
      Math.max(
        tail(span(travel, x), width),
        0.65 * tail(span(travel * 1.33 + 0.46, x), width * 0.75),
      ),
    runners: (travel, x, width) =>
      Math.max(
        beam(span(travel, x), width * 0.5),
        0.8 * beam(span(travel + 0.54, x), width * 0.65),
      ),
    trail: (travel, x, width) => tail(span(travel, x), width),
  };

  function coordinate(effect, point, direction) {
    let position = point.segment ?? point.x;
    if (direction === "front-rear") return point.y;
    if (direction === "rear-front") return 1 - point.y;
    if (direction === "clockwise")
      return wrap((Math.atan2(point.y - 0.5, point.x - 0.5) + Math.PI) / (Math.PI * 2));
    if (effect === "ripple" && point.segment == null)
      position = Math.min(1, Math.hypot(point.x - 0.5, point.y - 0.5) * Math.SQRT2);
    return direction === "right-left" || direction === "strip-reverse" ? 1 - position : position;
  }

  function roomFrame(type, colors, phase, x, width, segmented) {
    if (segmented && ["cycle", "fade", "breathe"].includes(type)) phase += x * 0.75;
    if (type === "cycle") return [palette(colors, phase, (t) => ease((t - 0.6) / 0.4)), 1];
    if (type === "fade") return [palette(colors, phase, ease), 1];
    if (type === "breathe") return [colors[0], 0.25 + 0.75 * (1 - crest(phase))];
    if (type === "wave" || type === "rainbow")
      return [palette(colors, phase + x * (type === "rainbow" ? colors.length : 1)), 1];
    const travel = wrap(phase);
    const distance = type === "ripple" ? travel - x : span(phase, x);
    const envelope = type === "ripple" ? ease(travel / 0.16) * ease((1 - travel) / 0.23) : 1;
    const level = type === "chase" ? tail(distance, width) : beam(distance, width);
    return [
      palette(colors, phase + (type === "chase" ? x * 0.55 : 0), ease),
      0.13 + 0.87 * level * envelope,
    ];
  }

  function stripFrame(type, colors, seconds, x, width) {
    if (type === "wipe") {
      const cycle = seconds / 3;
      const progress = wrap(cycle);
      return [
        palette(colors, Math.floor(cycle) + ease(1 + (progress * 1.28 - 0.14 - x) / 0.14)),
        1,
      ];
    }
    if (type === "caustics") {
      const a = crest(x * 3 - seconds * 0.22);
      const b = crest(x * 4 + seconds * 0.19);
      return [palette(colors, a * 1.5 + b), 0.35 + (0.65 * (a ** 2 + b ** 2)) / 2];
    }
    if (type === "marquee") {
      const phase = x * 8 - seconds * 0.85;
      return [
        palette(colors, wrap(phase / 3) * colors.length, (t) => ease((t - 0.76) / 0.24)),
        0.24 + 0.76 * crest(phase) ** 2,
      ];
    }
    if (type === "firelight") {
      const glow = (crest(x * 2.4 - seconds * 1.3) + crest(x * 5 + seconds * 0.77) * 0.55) / 1.55;
      return [palette(colors, glow * (colors.length - 1)), 0.27 + 0.73 * glow];
    }
    if (type === "rainbow") return [palette(colors, (x - seconds / 6) * colors.length), 1];
    if (type === "gradient") return [palette(colors, x * (colors.length - 1)), 1];
    if (type === "bands")
      return [
        palette(colors, (x * 2 - seconds / 4) * colors.length, (t) => ease((t - 0.68) / 0.32)),
        1,
      ];
    if (type === "liquid") {
      const current = x * 1.15 - seconds * 0.4 + 0.12 * Math.sin(x * 9 + seconds * 1.7);
      return [palette(colors, current * colors.length), 0.12 + 0.83 * crest(current)];
    }
    if (type === "tide") {
      const phase = x - seconds * 0.21;
      return [palette(colors, phase * colors.length), 0.14 + 0.82 * crest(phase)];
    }
    if (type === "shimmer") {
      const glint = crest(x * 3.8 - seconds * 0.68 + crest(x * 2.4 + seconds * 0.2)) ** 3;
      return [palette(colors, (x + seconds * 0.14) * colors.length), 0.37 + 0.63 * glint];
    }
    const travel = seconds * 0.44;
    if (type === "aurora") {
      const flow = x * 1.5 - seconds * 0.2 + 0.18 * Math.sin(x * 9 + seconds * 1.2);
      return [palette(colors, flow * colors.length), 0.22 + 0.72 * crest(flow) ** 2];
    }
    if (type === "prism") {
      const a = crest(x * 2 - seconds * 0.28);
      const b = crest(x * 2 + seconds * 0.34);
      return [palette(colors, a * 1.25 + b + seconds * 0.11), 0.18 + (0.8 * (a ** 2 + b ** 2)) / 2];
    }
    const motion = stripMotion[type](travel, x, width, seconds);
    return [
      palette(colors, (seconds * 0.24 + x * 0.7 + motion) % colors.length),
      0.12 + 0.88 * motion,
    ];
  }

  function sample(effect, seconds, point, colors, direction, width = 35) {
    const x = coordinate(effect.id, point, direction);
    const spread = Math.max(0.06, Math.min(0.65, (width / 100) * 1.15));
    const [color, level] = effect.strip
      ? stripFrame(effect.strip, colors, seconds, x, spread)
      : roomFrame(effect.id, colors, seconds / 2.4, x, spread, point.segment != null);
    return { rgb: color.map(Math.round), level };
  }
  const legacySpeeds = { slow: 4500, normal: 2400, fast: 900 };
  const stripSpeeds = { slow: 55, normal: 100, fast: 180 };
  const speedPercent = (speed, strip) =>
    Number.isInteger(speed)
      ? speed
      : strip
        ? stripSpeeds[speed]
        : Math.round(240000 / legacySpeeds[speed]);
  return { catalog, byId, directions, rgb, sample, speedPercent, mixColor };
});
