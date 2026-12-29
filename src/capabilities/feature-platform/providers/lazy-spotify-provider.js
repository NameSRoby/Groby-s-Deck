// The desktop bridge can connect before the Player opens. Both entry points
// share one instance, without provisioning Spotify on a Twitch-only install.
module.exports = function lazySpotifyProvider(options) {
  let provider,
    router,
    closed = false;
  const unavailable = { ok: false, error: "spotify_provider_unavailable" };
  function get() {
    if (closed) return null;
    if (!provider) {
      try {
        provider = require("../../../../integrations/spotify-desktop/playback-provider.cjs")(
          options,
        );
      } catch {
        return null;
      }
    }
    return provider;
  }
  return {
    handle: async (...args) => get()?.handle(...args) ?? unavailable,
    callback: async (...args) => get()?.callback(...args) ?? unavailable,
    router: () => (req, res, next) => {
      router ??= get()?.router();
      if (!router) return res.status(503).json(unavailable);
      return router(req, res, next);
    },
    close() {
      closed = true;
      router = null;
      provider?.close();
    },
  };
};
