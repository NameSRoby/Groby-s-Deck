const room = [
  ["cycle", "Cycle", "Hard color steps", "cycle red, green, blue"],
  ["fade", "Fade", "Smooth blends across the room", "fade purple, cyan slow"],
  ["breathe", "Breathe", "Brightness swells and recedes", "breathe deep blue"],
  ["rainbow", "Rainbow", "Spectrum spread across the room", "rainbow"],
  ["wave", "Wave", "Moving color gradient", "wave red, green, blue"],
  ["sweep", "Sweep", "Directional bright pulse", "sweep cyan, purple"],
  ["ripple", "Ripple", "Pulse expanding from the origin", "ripple white, blue"],
  ["chase", "Chase", "Hard steps with a gap between lights", "chase red, green, blue"],
];
const strip = [
  ["liquid", "Liquid Flow", "Water-like currents move down the strip"],
  ["tide", "Color Tide", "Overlapping bands of color roll along the strip"],
  ["shimmer", "Shimmer", "Small highlights move over a colored background"],
  ["scanner", "Scanner", "A narrow beam sweeps back and forth"],
  ["split", "Split Wave", "Two waves travel out from the center"],
  ["trail", "Comet Trail", "A bright head leaves a tapering trail"],
];

module.exports = Object.freeze([
  ...room.map(([id, name, description, command]) =>
    Object.freeze({ id, name, description, command }),
  ),
  ...strip.map(([key, name, description]) =>
    Object.freeze({ id: "strip-" + key, name, description, command: "strip " + key, strip: key }),
  ),
]);
