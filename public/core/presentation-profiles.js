/** Public appearance profiles contain no account or machine settings. */
const presentationProfiles = {
  midnight: {
    accent: "#cc143e",
    secondary: "#b28aa9",
    bg: "#050507",
    surface: "#282831",
    text: "#eaeaea",
    glow: 65,
  },
  ember: {
    accent: "#e4603a",
    secondary: "#f2ae72",
    bg: "#100e10",
    surface: "#392825",
    text: "#f8ede9",
    glow: 28,
  },
  ocean: {
    accent: "#168eb9",
    secondary: "#65c7bd",
    bg: "#0b111b",
    surface: "#193149",
    text: "#e9f3fc",
    glow: 24,
  },
  matrix: {
    accent: "#15956e",
    secondary: "#a6ce70",
    bg: "#0b1311",
    surface: "#19352b",
    text: "#edf7f1",
    glow: 20,
  },
  aurora: {
    accent: "#895ace",
    secondary: "#72d3bd",
    bg: "#100e1a",
    surface: "#312946",
    text: "#f3eefc",
    glow: 28,
  },
  solar: {
    accent: "#966c17",
    secondary: "#e49f66",
    bg: "#14120d",
    surface: "#392f1c",
    text: "#fbf4df",
    glow: 20,
  },
  slate: {
    accent: "#5274af",
    secondary: "#8fb0bd",
    bg: "#0e1219",
    surface: "#243149",
    text: "#eef2f8",
    glow: 16,
  },
  rosewood: {
    accent: "#c34370",
    secondary: "#cda498",
    bg: "#160e14",
    surface: "#3e2535",
    text: "#faedf3",
    glow: 24,
  },
  forest: {
    accent: "#527f34",
    secondary: "#b3c58a",
    bg: "#10140f",
    surface: "#283620",
    text: "#f1f5eb",
    glow: 18,
  },
  graphite: {
    accent: "#8392a5",
    secondary: "#b0bcca",
    bg: "#101114",
    surface: "#2a2f38",
    text: "#f4f5f7",
    glow: 14,
  },
  violet: {
    accent: "#a667ed",
    secondary: "#d194dc",
    bg: "#140f1b",
    surface: "#3a2850",
    text: "#f8f1ff",
    glow: 26,
  },
  ice: {
    accent: "#5ab1cd",
    secondary: "#a1c9ec",
    bg: "#0b1519",
    surface: "#1e3641",
    text: "#edfaff",
    glow: 18,
  },
  copper: {
    accent: "#cb7b47",
    secondary: "#e0ab86",
    bg: "#18110e",
    surface: "#412d21",
    text: "#fff4e9",
    glow: 20,
  },
  twilight: {
    accent: "#bd376d",
    secondary: "#aab7d1",
    bg: "#0b101b",
    surface: "#202d46",
    text: "#edf1ff",
    glow: 28,
  },
  cobalt: {
    accent: "#557fe2",
    secondary: "#9da8ec",
    bg: "#0d1220",
    surface: "#203154",
    text: "#f0f4ff",
    glow: 24,
  },
};

// Themes are stored as colors without a preset ID. Only upgrade a complete
// match on load, including the secondary color when the old file supplied it.
const previousPresetColors = {
  midnight: ["#8b001f", "#19191f"],
  ember: ["#b95538", "#251e22"],
  ocean: ["#227b9d", "#172638"],
  matrix: ["#287d61", "#192a25"],
  aurora: ["#7755ac", "#241f36"],
  solar: ["#876626", "#2c261b"],
  slate: ["#516a94", "#202a39"],
  rosewood: ["#a04b68", "#2d1e29"],
  forest: ["#577640", "#242d20"],
  graphite: ["#75818f", "#25282d"],
  violet: ["#9061c7", "#2d203d"],
  ice: ["#55a5b9", "#1b3038"],
  copper: ["#b4774c", "#35261e"],
  cobalt: ["#4f75c4", "#1e2c48"],
};

function restorePresentationProfile(saved) {
  for (const [name, [accent, surface]] of Object.entries(previousPresetColors)) {
    const profile = presentationProfiles[name];
    if (
      saved.accent === accent &&
      saved.surface === surface &&
      saved.bg === profile.bg &&
      saved.text === profile.text &&
      saved.glow === profile.glow &&
      (saved.secondary === undefined || saved.secondary === profile.secondary)
    )
      return { ...profile };
  }
  return saved;
}

if (typeof module !== "undefined")
  module.exports = { profiles: presentationProfiles, restorePresentationProfile };
else {
  window.GrobyPresentationProfiles = presentationProfiles;
  window.GrobyRestorePresentationProfile = restorePresentationProfile;
}
