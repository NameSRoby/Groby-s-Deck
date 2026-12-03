module.exports = function ledActions(service) {
  const effectPrefix = "lighting.effect:";
  const animationPrefix = "lighting.animation:";
  const stop = "lighting.effects-stop";
  const group = "LED effects";
  const row = (id, label, available, properties = {}, description = label) => ({
    id,
    label,
    group,
    symbol: id === stop ? "■" : "✦",
    available,
    description,
    defaults: {},
    parameters: { type: "object", properties, additionalProperties: false },
  });
  return {
    handles: (id) => id.startsWith(effectPrefix) || id.startsWith(animationPrefix) || id === stop,
    async execute(id, params, signal) {
      let playback;
      if (id.startsWith(effectPrefix))
        playback = await service.play(
          { id: id.slice(effectPrefix.length), options: params },
          signal,
        );
      else if (id.startsWith(animationPrefix)) {
        const { fixtureId, ...options } = params || {};
        playback = await service.playAnimation(
          {
            id: id.slice(animationPrefix.length),
            ...(fixtureId && fixtureId !== "*" && { fixtureIds: [fixtureId] }),
            options,
          },
          signal,
        );
      } else playback = await service.stop();
      return {
        ok: !playback.reason || playback.active,
        playback,
        error: playback.reason || undefined,
      };
    },
    catalog() {
      if (!service) return [];
      const { effects, fixtures, animations } = service.snapshot();
      return [
        ...effects.map((effect) => {
          const targets = fixtures;
          const validDefault =
            !effect.defaults.fixtureId ||
            targets.some(({ id }) => id === effect.defaults.fixtureId);
          const choice = (title, items) => ({
            title,
            type: "string",
            enum: items.map(([value]) => value),
            enumNames: Object.fromEntries(items),
          });
          return row(
            effectPrefix + effect.id,
            effect.name,
            targets.length > 0,
            {
              fixtureId: choice("Light", [
                ["*", "All compatible lights"],
                ...targets.map(({ id, name }) => [id, name]),
              ]),
              palette: { type: "string", title: "Colors (hex, comma separated)", maxLength: 80 },
              speed: choice("Speed", [
                ["slow", "Slow"],
                ["normal", "Normal"],
                ["fast", "Fast"],
              ]),
              brightness: { type: "integer", title: "Brightness (%)", minimum: 10, maximum: 100 },
              seconds: {
                type: "integer",
                title: "Duration (0 = until stopped)",
                minimum: 0,
                maximum: 300,
              },
              ...(effect.directions.length && {
                direction: choice(
                  "Direction",
                  effect.directions.map((value) => [value, value.replaceAll("-", " ")]),
                ),
              }),
            },
            effect.description +
              (validDefault
                ? ". Blank fields use the defaults saved in LED Control."
                : ". The saved target is unavailable. Select another light or update the defaults in LED Control."),
          );
        }),
        ...animations.map(({ id, name, fixtureIds }) => {
          const targets = fixtures.filter(
            (fixture) => !fixtureIds || fixtureIds.includes(fixture.id),
          );
          const named = [
            ["*", "All compatible lights"],
            ...targets.map(({ id, name }) => [id, name]),
          ];
          return row(
            animationPrefix + id,
            name,
            targets.length > 0,
            {
              fixtureId: {
                title: "Light",
                type: "string",
                enum: named.map(([value]) => value),
                enumNames: Object.fromEntries(named),
              },
              brightness: { title: "Brightness (%)", type: "integer", minimum: 0, maximum: 100 },
              speed: { title: "Speed (%)", type: "integer", minimum: 25, maximum: 200 },
            },
            "Blank playback fields use the Animation Studio settings.",
          );
        }),
        row(stop, "Stop LED effects & restore", true),
      ];
    },
  };
};
