// Public presets share the same clip format and defaults used by Animation Studio.
((root, presets) => {
  if (typeof module === "object" && module.exports) module.exports = presets;
  else root.GrobyRoomEffectPresets = presets;
})(globalThis, {
  "two-color": {
    name: "Two-color fade",
    mode: "steps",
    loop: true,
    length: 6,
    layers: [
      {
        type: "keyframes",
      },
    ],
    layerLength: 6,
    steps: [
      {
        duration: 3,
        transition: "fade",
        fadeSeconds: 2,
        color: "#2877ff",
      },
      {
        duration: 3,
        transition: "fade",
        fadeSeconds: 2,
        color: "#ffc16b",
      },
    ],
  },
  sky: {
    name: "Starry sky",
    length: 12,
    loop: true,
    blendLoop: true,
    layers: [
      {
        type: "wash",
        colors: ["#08143f"],
        brightness: 22,
      },
      {
        type: "stars",
        colors: ["#83c8ff", "#ffc268", "#766dff"],
        brightness: 80,
        speed: 58,
        blend: "brightest",
      },
    ],
  },
  holiday: {
    name: "Holiday lights",
    length: 12,
    loop: true,
    blendLoop: true,
    layers: [
      {
        type: "chase",
        colors: ["#fa1229", "#05d753", "#ffab47"],
        speed: 52,
        direction: "strips",
      },
      {
        name: "Gold sparkle",
        type: "stars",
        colors: ["#ffd277"],
        brightness: 55,
        speed: 58,
        blend: "brightest",
      },
    ],
  },
  celebration: {
    name: "Celebration",
    length: 12,
    loop: true,
    blendLoop: true,
    layers: [
      {
        type: "wave",
        colors: ["#005eff", "#ff087c", "#ff9d08"],
        speed: 61,
        direction: "center",
      },
      {
        type: "confetti",
        colors: ["#ffac1a", "#ff358e", "#22ff94", "#5875ff"],
        speed: 55,
        blend: "brightest",
      },
    ],
  },
  winter: {
    name: "Winter glow",
    length: 12,
    loop: true,
    blendLoop: true,
    layers: [
      {
        type: "wave",
        colors: ["#134ad3", "#55d9ff", "#747fff"],
        brightness: 45,
        speed: 40,
      },
      {
        name: "Warm glints",
        type: "stars",
        colors: ["#ffb75d", "#ffdb9a"],
        brightness: 68,
        speed: 58,
        width: 18,
        blend: "brightest",
      },
    ],
  },
  fireworks: {
    name: "Fireworks",
    length: 12,
    loop: true,
    blendLoop: true,
    layers: [
      {
        type: "wash",
        colors: ["#121134"],
        brightness: 18,
      },
      {
        type: "burst",
        colors: ["#ffb735", "#ff256e", "#318eff"],
        speed: 63,
        width: 33,
        direction: "center",
        blend: "brightest",
      },
      {
        name: "Falling sparks",
        type: "confetti",
        colors: ["#ffc43c", "#b77bff"],
        speed: 45,
        width: 24,
        blend: "brightest",
      },
    ],
  },
  blank: {
    name: "New animation",
    length: 12,
    loop: true,
    layers: [
      {
        type: "keyframes",
      },
    ],
  },
  "fx-cycle": {
    name: "Cycle",
    length: 10,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-cycle",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-fade": {
    name: "Fade",
    length: 10,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-fade",
        brightness: 100,
        speed: 45,
        blend: "replace",
      },
    ],
  },
  "fx-breathe": {
    name: "Breathe",
    length: 10,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-breathe",
        brightness: 100,
        speed: 48,
        blend: "replace",
      },
    ],
  },
  "fx-rainbow": {
    name: "Rainbow",
    length: 10,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-rainbow",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-wave": {
    name: "Wave",
    length: 10,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-wave",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-sweep": {
    name: "Sweep",
    length: 10,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-sweep",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-ripple": {
    name: "Ripple",
    length: 10,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-ripple",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-chase": {
    name: "Chase",
    length: 10,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-chase",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-wipe": {
    name: "Color Curtain",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-wipe",
        brightness: 100,
        speed: 58,
        blend: "replace",
      },
    ],
  },
  "fx-strip-caustics": {
    name: "Tidal Caustics",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-caustics",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-marquee": {
    name: "Marquee",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-marquee",
        brightness: 100,
        speed: 58,
        blend: "replace",
      },
    ],
  },
  "fx-strip-firelight": {
    name: "Firelight",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-firelight",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-rainbow": {
    name: "Strip Rainbow",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-rainbow",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-gradient": {
    name: "Strip Gradient",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-gradient",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-bands": {
    name: "Color Bands",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-bands",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-liquid": {
    name: "Liquid Flow",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-liquid",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-tide": {
    name: "Color Tide",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-tide",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-shimmer": {
    name: "Shimmer",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-shimmer",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-scanner": {
    name: "Scanner",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-scanner",
        brightness: 100,
        speed: 58,
        blend: "replace",
      },
    ],
  },
  "fx-strip-split": {
    name: "Split Wave",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-split",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-trail": {
    name: "Comet Trail",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-trail",
        brightness: 100,
        speed: 58,
        blend: "replace",
      },
    ],
  },
  "fx-strip-aurora": {
    name: "Aurora Ribbons",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-aurora",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-embers": {
    name: "Ember Drift",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-embers",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-prism": {
    name: "Prism Weave",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-prism",
        brightness: 100,
        speed: 66,
        blend: "replace",
      },
    ],
  },
  "fx-strip-meteor": {
    name: "Meteor Shower",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-meteor",
        brightness: 100,
        speed: 58,
        blend: "replace",
      },
    ],
  },
  "fx-strip-runners": {
    name: "Neon Runners",
    length: 12,
    loop: true,
    mode: "timeline",
    blendLoop: true,
    layers: [
      {
        type: "fx-strip-runners",
        brightness: 100,
        speed: 58,
        blend: "replace",
      },
    ],
  },
  "clip-wash": {
    name: "Color wash",
    length: 10,
    loop: true,
    mode: "timeline",
    layers: [
      {
        type: "wash",
      },
    ],
  },
  "clip-wave": {
    name: "Wave",
    length: 10,
    loop: true,
    mode: "timeline",
    layers: [
      {
        type: "wave",
      },
    ],
  },
  "clip-chase": {
    name: "Light chase",
    length: 10,
    loop: true,
    mode: "timeline",
    layers: [
      {
        type: "chase",
      },
    ],
  },
  "clip-stars": {
    name: "Stars",
    length: 10,
    loop: true,
    mode: "timeline",
    layers: [
      {
        type: "stars",
      },
    ],
  },
  "clip-confetti": {
    name: "Confetti",
    length: 10,
    loop: true,
    mode: "timeline",
    layers: [
      {
        type: "confetti",
      },
    ],
  },
  "clip-burst": {
    name: "Burst",
    length: 10,
    loop: true,
    mode: "timeline",
    layers: [
      {
        type: "burst",
      },
    ],
  },
});
