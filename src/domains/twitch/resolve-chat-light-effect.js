const effects = require("./animated-effect-catalog");
const resolveEffectRoute = require("./resolve-effect-route");

const roomShortcuts = new Map(
  effects.filter((effect) => !effect.strip).map(({ id, command }) => [id, command]),
);
const stripShortcuts = new Map(
  effects
    .filter((effect) => effect.strip)
    .map(({ name, command }) => [name.toLowerCase(), command]),
);

module.exports = function resolveChatLightEffect(
  text,
  config,
  parse,
  standalone,
  parseAnimationAlias,
) {
  const route = resolveEffectRoute(text, config, (input) => {
    const command = parse(input);
    if (command.type === "rave-save" || command.type === "rave-remember") return { matched: false };
    if (command.ok) return command;
    const shortcut =
      roomShortcuts.get(input.toLowerCase()) ||
      (standalone && stripShortcuts.get(input.toLowerCase().replace(/[-_]/g, " ")));
    if (shortcut) return { matched: true, command: shortcut };
    if (command.matched) return command;
    return (standalone && parseAnimationAlias?.(input)) || { matched: false };
  });
  return route.matched ? [route.prefix, route.text].filter(Boolean).join(" ") : "";
};
