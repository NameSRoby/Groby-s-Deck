module.exports = function resolveEffectRoute(rawText, config, parse) {
  const source = String(rawText || "")
    .replace(/\s+/g, " ")
    .trim();
  const lower = source.toLowerCase(),
    prefixes = config.prefixes || {};
  if (
    lower === "all" ||
    lower.startsWith("all ") ||
    lower.startsWith("all:") ||
    lower.startsWith("all=")
  ) {
    const text = source
      .slice(3)
      .replace(/^[ :=-]+/, "")
      .trim();
    const parsed = parse(text);
    if (parsed.matched)
      return {
        matched: true,
        prefix: "all",
        text: parsed.command || text,
        fixtureIds: [...config.fixtureIds],
      };
  }
  const candidates = [...new Set(Object.values(prefixes))].sort((a, b) => b.length - a.length);
  for (const prefix of candidates) {
    if (!(
      lower === prefix ||
      (lower.startsWith(prefix) && /^[ :=-]/.test(source.slice(prefix.length)))
    ))
      continue;
    const text = source
      .slice(prefix.length)
      .replace(/^[ :=-]+/, "")
      .trim();
    const parsed = parse(text);
    if (!parsed.matched) continue;
    return {
      matched: true,
      prefix,
      text: parsed.command || text,
      fixtureIds: config.fixtureIds.filter((id) => prefixes[id] === prefix),
    };
  }
  const parsed = parse(source);
  if (!parsed.matched) return { matched: false };
  return {
    matched: true,
    prefix: "",
    text: parsed.command || source,
    fixtureIds: [...config.fixtureIds],
  };
};
