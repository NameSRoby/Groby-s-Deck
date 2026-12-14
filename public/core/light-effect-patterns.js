// Shared by LED Control, Timeline previews, and fixture playback.
((root, factory) => {
  if (typeof module === "object" && module.exports)
    module.exports = factory(require("./room-effect-formulas"), require("./room-effect-recipes"));
  else root.GrobyLightEffects = factory(root.GrobyRoomEffectFormulas, root.GrobyRoomEffectRecipes);
})(globalThis, (formulas, graphs) => {
  const recipes = Object.fromEntries(
    Object.entries(graphs).map(([name, graph]) => [name, formulas.graphSource(graph)]),
  );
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
  function coordinate(point, direction) {
    if (direction === "front-rear") return point.y;
    if (direction === "rear-front") return 1 - point.y;
    if (direction === "clockwise")
      return wrap((Math.atan2(point.y - 0.5, point.x - 0.5) + Math.PI) / (Math.PI * 2));
    const position = point.segment ?? point.x;
    return direction === "right-left" || direction === "strip-reverse" ? 1 - position : position;
  }

  function formulaInputs(
    seconds,
    point,
    paletteSize,
    direction,
    width,
    axis = coordinate(point, direction),
    progress = 0,
  ) {
    const radius = clamp(Math.hypot(point.x - 0.5, point.y - 0.5) * Math.SQRT2);
    const radial =
      point.segment != null || ["front-rear", "rear-front", "clockwise"].includes(direction)
        ? axis
        : ["right-left", "strip-reverse"].includes(direction)
          ? 1 - radius
          : radius;
    return [
      seconds,
      point.x,
      point.y,
      point.z ?? 0,
      axis,
      radius,
      radial,
      +(point.segment != null),
      width / 100,
      point.seed ?? 0,
      paletteSize,
      seconds / 3,
      Math.PI,
      progress,
    ];
  }
  function sampleFormula(source, seconds, point, colors, direction, width, axis, progress) {
    const frame = formulas.evaluator(source)(
      formulaInputs(seconds, point, colors.length, direction, width, axis, progress),
    );
    const index = ((Math.floor(frame.color) % colors.length) + colors.length) % colors.length;
    return {
      rgb: mixColor(colors[index], colors[(index + 1) % colors.length], frame.mix),
      level: frame.level,
    };
  }

  function sample(
    effect,
    seconds,
    point,
    colors,
    direction,
    width = 35,
    source = recipes["fx-" + effect.id],
    progress = 0,
  ) {
    const frame = sampleFormula(
      source,
      seconds,
      point,
      colors,
      direction,
      width,
      undefined,
      progress,
    );
    return { rgb: frame.rgb.map(Math.round), level: frame.level };
  }
  const legacySpeeds = { slow: 4500, normal: 2400, fast: 900 };
  const stripSpeeds = { slow: 55, normal: 100, fast: 180 };
  const speedPercent = (speed, strip) =>
    Number.isInteger(speed)
      ? speed
      : strip
        ? stripSpeeds[speed]
        : Math.round(240000 / legacySpeeds[speed]);
  return {
    catalog,
    byId,
    directions,
    rgb,
    sample,
    sampleFormula,
    formulaInputs,
    formulas,
    recipes,
    graphs,
    speedPercent,
    mixColor,
  };
});
