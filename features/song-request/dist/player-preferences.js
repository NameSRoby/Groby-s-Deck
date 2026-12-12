/**
 * Player preferences.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#song-requests-providers-and-playback
 */
module.exports = function playerPreferences(context) {
  let player = "youtube",
    loaded = false,
    configured = false,
    serial = Promise.resolve();
  async function handle(method, input) {
    try {
      if (!loaded) {
        let saved;
        try {
          saved = await context.callCapability(
            "ravelink.storage.v1",
            "get",
            { key: "player-preferences-v1" },
            { timeoutMs: 5000 },
          );
        } catch (error) {
          const hostedStorage = context.consumedCapabilities?.some((id) =>
            /^(groby|ravelink)\.storage\.v1\??$/.test(id),
          );
          if (error.code !== "provider_unavailable" || hostedStorage) throw error;
        }
        if (saved?.ok === false) throw new Error("player_preferences_unavailable");
        configured = ["youtube", "tidal", "soundcloud", "spotify"].includes(saved?.value?.player);
        if (configured) player = saved.value.player;
        loaded = true;
      }
      if (method === "select") {
        // Older clients can send their saved mode. YouTube always uses the embed.
        if (
          input?.youtubePlayback !== undefined &&
          !["embed", "browser"].includes(input.youtubePlayback)
        )
          return { ok: false, code: "player_invalid" };
        if (!["youtube", "tidal", "soundcloud", "spotify"].includes(input?.player))
          return { ok: false, code: "player_invalid" };
        const saved = await context.callCapability(
          "ravelink.storage.v1",
          "set",
          {
            key: "player-preferences-v1",
            value: {
              version: 1,
              player: input.player,
              youtubePlayback: "embed",
            },
          },
          { timeoutMs: 5000 },
        );
        if (saved?.ok === false) throw new Error("player_preferences_unavailable");
        player = input.player;
        configured = true;
      } else if (method !== "status")
        return { ok: false, code: "player_preferences_method_invalid" };
      return { ok: true, player, youtubePlayback: "embed", configured };
    } catch {
      return { ok: false, code: "player_preferences_unavailable" };
    }
  }
  return (method, input) => {
    const operation = serial.then(() => handle(method, input));
    serial = operation.catch(() => {});
    return operation;
  };
};
