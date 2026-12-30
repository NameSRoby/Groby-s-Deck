/**
 * Player preferences.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#song-requests-providers-and-playback
 */
module.exports = function playerPreferences(context, library) {
  const combined = require("./combined-preview")(context, library);
  let profile;
  const { validProfile } = require("./combined-routing");
  let player = "youtube",
    youtubePlayback = "embed",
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
        if (saved?.value?.player === "combined" && validProfile(saved.value.profile)) {
          profile = saved.value.profile;
          configured = true;
        }
        if (configured) player = saved.value.player;
        if (saved?.value?.version === 2 && saved.value.youtubePlayback === "browser")
          youtubePlayback = "browser";
        loaded = true;
      }
      let applied;
      if (method === "combined") {
        const reply = await combined(input, player);
        if (!reply.ok) return reply;
        if (input.action === "open" && player === "combined") return { ...reply, profile };
        if (input.action !== "apply") return reply;
        if (player !== "combined") return { ok: false, code: "Combined is no longer selected." };
        applied = reply.profile;
        input = { player: "combined" };
      }
      if (method === "select" || applied) {
        if (
          input?.youtubePlayback !== undefined &&
          !["embed", "browser"].includes(input.youtubePlayback)
        )
          return { ok: false, code: "player_invalid" };
        if (!["youtube", "tidal", "soundcloud", "spotify", "combined"].includes(input?.player))
          return { ok: false, code: "player_invalid" };
        const nextProfile =
          input.player === "combined"
            ? applied || (await combined({ action: "open" }, player)).profile
            : undefined;
        if (input.player === "combined" && !validProfile(nextProfile))
          return { ok: false, code: "combined_setup_required" };
        const nextYoutubePlayback = input.youtubePlayback || youtubePlayback;
        const saved = await context.callCapability(
          "ravelink.storage.v1",
          "set",
          {
            key: "player-preferences-v1",
            value: {
              version: 2,
              player: input.player,
              ...(nextProfile ? { profile: nextProfile } : {}),
              youtubePlayback: nextYoutubePlayback,
            },
          },
          { timeoutMs: 5000 },
        );
        if (saved?.ok === false) throw new Error("player_preferences_unavailable");
        // The live profile is authoritative. Keep the next setup draft in sync as well.
        if (applied) await combined({ ...applied, action: "save" }, player).catch(() => {});
        profile = nextProfile;
        player = input.player;
        youtubePlayback = nextYoutubePlayback;
        configured = true;
      } else if (method !== "status")
        return { ok: false, code: "player_preferences_method_invalid" };
      return { ok: true, player, youtubePlayback, configured, ...(profile ? { profile } : {}) };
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
