const resolveEffectRoute = require("./resolve-effect-route");

module.exports = function resolveChatLightEffect(
  text,
  config,
  parse,
  _standalone,
  parseAnimationAlias,
) {
  const route = resolveEffectRoute(text, config, (input) => {
    const command = parse(input);
    if (command.type === "rave-save" || command.type === "rave-remember") return { matched: false };
    if (command.ok) return command;
    if (command.matched) return command;
    return parseAnimationAlias?.(input) || { matched: false };
  });
  return route.matched ? [route.prefix, route.text].filter(Boolean).join(" ") : "";
};
