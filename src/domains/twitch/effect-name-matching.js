const { findBestFuzzyMatch, normalizeLookupToken } = require("../../shared/fuzzy/fuzzy-text");
const resolveEffectRoute = require("./resolve-effect-route");

function uniqueCloseName(query, names) {
  const token = normalizeLookupToken(query);
  if (token.length < 6) return "";
  const candidates = names
    .map((name) => findBestFuzzyMatch(query, [name], { minScore: 0, allowTranspositions: true }))
    .filter((match) => match && match.distance <= (token.length >= 12 ? 2 : 1))
    .sort((a, b) => a.distance - b.distance);
  return candidates[0] && candidates[0].distance !== candidates[1]?.distance
    ? candidates[0].value
    : "";
}

const shortcuts = new Map(
  require("./animated-effect-catalog").map(({ name, command }) => [name.toLowerCase(), command]),
);
function resolveEffectName(input, allowFuzzy) {
  const name = input.toLowerCase().replace(/[-_]/g, " ").trim();
  return (
    shortcuts.get(name) ||
    (allowFuzzy && shortcuts.get(uniqueCloseName(name, [...shortcuts.keys()])))
  );
}

function createEffectResolution({ directiveService, viewerAnimations, getConfig, allowFuzzy }) {
  const parseEffect = require("./light-effect-command")(directiveService);
  const parse = (text) => {
    const input = String(text || "").trim();
    const animation = viewerAnimations?.parse(input);
    if (animation) return animation;
    const parsed = parseEffect(input);
    if (parsed.ok) return parsed;
    const shortcut = resolveEffectName(input, false);
    return shortcut ? { ...parseEffect(shortcut), command: shortcut } : parsed;
  };
  const animationAlias = (input, fuzzy = false) => {
    if (directiveService.parseTwitchColorDirective(input, { allowFuzzy: false }).ok)
      return { matched: false };
    return viewerAnimations?.parseAlias(input, fuzzy) || { matched: false };
  };
  return {
    parse,
    resolve: (text) => resolveEffectRoute(text, getConfig(), parse),
    resolveAnimationAlias: (text, { fuzzy = true } = {}) =>
      resolveEffectRoute(text, getConfig(), (input) => {
        const animation = animationAlias(input, fuzzy);
        if (animation.matched) return animation;
        const command = resolveEffectName(input, fuzzy && allowFuzzy?.() === true);
        return command ? { matched: true, command } : { matched: false };
      }),
    resolveChat: (text, standalone) =>
      require("./resolve-chat-light-effect")(text, getConfig(), parse, standalone, animationAlias),
  };
}

module.exports = { uniqueCloseName, createEffectResolution };
