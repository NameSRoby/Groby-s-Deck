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

// Consider whole leading words only. Two different commands sharing a
// prefix are ambiguous even if one of them is currently disabled.
function shortCommand(input, entries) {
  const clean = (name) =>
    String(name)
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const query = clean(input);
  if (query.length < 4 || query.length > 96) return "";
  const count = query.split(" ").length;
  const prefixes = new Map();
  for (const { name, command } of entries) {
    const aliases = command.startsWith("animate ") ? [name, command.slice(8)] : [name];
    for (const alias of aliases) {
      const words = clean(alias).split(" ");
      if (words.length <= count) continue;
      const key = words.slice(0, count).join(" ");
      if (!prefixes.has(key)) prefixes.set(key, new Set());
      prefixes.get(key).add(command);
    }
  }
  const matches = prefixes.get(query) || prefixes.get(uniqueCloseName(query, [...prefixes.keys()]));
  return matches?.size === 1 ? matches.values().next().value : "";
}

const effects = require("./animated-effect-catalog");
const shortcuts = new Map(effects.map(({ name, command }) => [name.toLowerCase(), command]));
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
    if (
      directiveService.parseTwitchColorDirective(input, { allowFuzzy: false, allowPower: true }).ok
    )
      return { matched: false };
    const exact = viewerAnimations?.parseAlias(input, false);
    if (exact?.matched) return exact;
    const named = resolveEffectName(input, false);
    if (named) return { matched: true, command: named };
    if (allowFuzzy?.() === true) {
      const command = shortCommand(input, [...effects, ...(viewerAnimations?.catalog?.() || [])]);
      if (command) return { matched: true, command };
    }
    return (fuzzy && viewerAnimations?.parseAlias(input, true)) || { matched: false };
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

module.exports = { uniqueCloseName, shortCommand, createEffectResolution };
