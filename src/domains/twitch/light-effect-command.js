/** Pure dynamic-effect command parsing. No timers, fixture access or output.
 * Keep palette validation and compatibility aliases here so scheduling/ownership
 * changes cannot silently change the accepted chat language.
 */
const { hsvToRgb255 } = require("../colors/color-space");
const { byId } = require("../../../public/core/light-effect-patterns");
const stripCommands = new Map(
  require("./animated-effect-catalog")
    .filter((effect) => effect.strip)
    .map((effect) => [effect.strip, effect.id]),
);
const EFFECTS = new Set([
  "cycle",
  "fade",
  "breathe",
  "rainbow",
  "wave",
  "sweep",
  "ripple",
  "chase",
  "rave",
]);
const SPEEDS = Object.freeze({ fast: 1200, normal: 2400, slow: 4500 });
const RAINBOW = Object.freeze([0, 45, 90, 150, 210, 270, 315].map((hue) => hsvToRgb255(hue, 1, 1)));
function rgbFromHex(value) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(value || ""));
  return match
    ? {
        r: parseInt(match[1].slice(0, 2), 16),
        g: parseInt(match[1].slice(2, 4), 16),
        b: parseInt(match[1].slice(4, 6), 16),
      }
    : null;
}
module.exports = function createLightEffectCommand(directiveService) {
  function parse(rawText) {
    let source = String(rawText || "")
      .replace(/\s+/g, " ")
      .trim();
    // A trailing fade is valid only for a comma-separated palette. Keep
    // normal prefix, power, speed, and per-color validation on the same path.
    const trailing = /^(.+,.+)\s+fade(?:\s+(slow|normal|fast))?$/i.exec(source);
    if (trailing && !EFFECTS.has(source.split(" ", 1)[0].toLowerCase()))
      source = "fade " + trailing[1] + (trailing[2] ? " " + trailing[2] : "");
    const library = /^rave\s+(save|remember)(?:\s+(.{1,500}))?$/i.exec(source);
    if (library)
      return {
        matched: true,
        ok: true,
        type: "rave-" + library[1].toLowerCase(),
        value: library[2] || "",
      };
    const strip = /^strip\s+([a-z]+)(?:\s+|$)/i.exec(source);
    const stripType = stripCommands.get(strip?.[1]?.toLowerCase());
    const requested = /^([a-z]+)(?:\s+|$)/i.exec(source)?.[1]?.toLowerCase() || "";
    const first = requested === "alternate" ? "cycle" : requested;
    if (/^rave\s+stop$/i.test(source))
      return { matched: true, ok: true, type: "stop", raveOnly: true };
    if (first === "stop" && /^(?:stop|stop\s+(?:effects?|lights?))$/i.test(source))
      return { matched: true, ok: true, type: "stop" };
    if (!EFFECTS.has(first) && !stripType) return { matched: false };
    let remainder = source.slice(stripType ? strip[0].length : requested.length).trim(),
      speed = "normal";
    const speedMatch = /(?:^|\s)(fast|slow|normal|aggressive)$/i.exec(remainder);
    if (speedMatch) {
      speed = speedMatch[1].toLowerCase();
      remainder = remainder.slice(0, speedMatch.index).trim();
    }
    if (speed === "aggressive" && first !== "rave")
      return { matched: true, ok: false, error: "effect_speed_invalid" };
    let colors = [];
    if (stripType && !remainder) {
      colors = byId[stripType].colors.map(rgbFromHex);
    } else if (first === "rainbow") {
      if (remainder)
        return {
          matched: true,
          ok: false,
          error: "rainbow_accepts_only_an_optional_speed",
        };
      colors = RAINBOW.map((row) => ({ ...row }));
    } else {
      if (!remainder && first === "rave") colors = [];
      else if (!remainder && first === "wave") colors = RAINBOW.map((row) => ({ ...row }));
      else {
        const tokens =
          first === "rave"
            ? require("./rave-color-list")(remainder, directiveService)
            : remainder
                .split(/\s*,\s*/)
                .map((row) => row.trim())
                .filter(Boolean);
        const minimum = ["breathe", "rave"].includes(first) ? 1 : 2;
        if (
          tokens.length < minimum ||
          tokens.length > (first === "rave" ? 8 : 12) ||
          (requested === "alternate" && tokens.length !== 2) ||
          (first === "breathe" && tokens.length !== 1)
        ) {
          return {
            matched: true,
            ok: false,
            error:
              requested === "alternate"
                ? "alternate_requires_exactly_two_colors"
                : first === "breathe"
                  ? "breathe_requires_one_color"
                  : first === "rave"
                    ? "rave_requires_1_to_8_colors"
                    : "effect_requires_2_to_12_colors",
          };
        }
        for (const token of tokens) {
          const parsed = directiveService.parseTwitchColorDirective(
            token,
            first === "rave" ? { wholeOnly: true } : {},
          );
          const rgb = parsed.ok ? rgbFromHex(parsed.hex) : null;
          if (!rgb)
            return {
              matched: true,
              ok: false,
              error: `invalid_effect_color:${token}`,
            };
          colors.push(rgb);
        }
      }
    }
    return {
      matched: true,
      ok: true,
      type: stripType || first,
      ...(stripType && { strip: strip[1].toLowerCase() }),
      speed,
      durationMs: SPEEDS[speed],
      colors,
      ...(requested === "alternate" ? { compatibilityAlias: "alternate" } : {}),
    };
  }

  return parse;
};
module.exports.supportedCommands = Object.freeze([
  ...EFFECTS,
  ...[...stripCommands.keys()].map((key) => "strip " + key),
  "stop",
]);
