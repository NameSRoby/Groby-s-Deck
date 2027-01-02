/** Progress reports only readiness booleans; account and fixture details stay with their owners. */
const { requireLocalOperator } = require("../runtime/local-operator.middleware");
const { isDeepStrictEqual } = require("node:util");
const initialButtons = new Map(
  require("../../domains/control-deck/control-deck-config")
    .defaults()
    .pages.flatMap((page) => page.buttons.map((button) => [button.id, button])),
);
const { rateLimit } = require("express-rate-limit");
module.exports = (
  app,
  { runtimeDir, core, getRegistry, getTwitch, getRequestPolicy, getDeck, getOverlays },
) => {
  const service = require("../../domains/system/setup-progress")({
    runtimeDir,
    readFacts: async (plan) => {
      const registry = getRegistry(),
        active = (id) =>
          registry?.list().features.some((row) => row.id === id && row.lifecycle === "active");
      let music = false;
      if (plan.includes("music") && active("song-request")) {
        try {
          const result = await registry.request(
            "song-request",
            "song.player.preferences.v1",
            "status",
            null,
            { timeoutMs: 2000 },
          );
          music = result.ok && result.value?.configured === true;
          if (music && ["spotify", "tidal"].includes(result.value.player)) {
            const cap =
              result.value.player === "spotify"
                ? "song.spotify.player.v1"
                : "song.tidal.experimental.v1";
            const status = await registry.request("song-request", cap, "status", null, {
              timeoutMs: 2000,
            });
            music = status.ok && status.value?.ready === true;
          }
        } catch {
          music = false;
        }
      }
      const configured = core.fixtureRegistry
        .getConnectivitySnapshot()
        .rows.filter((row) => row.configured && row.enabled !== false);
      const account = active("twitch-integration") ? getTwitch()?.status() : null;
      const policy = account?.connected && plan.includes("method") ? getRequestPolicy?.() : null;
      const groups = (account?.permissionGroups || [])
        .filter((group) => group.available)
        .map((group) => group.id);
      const chat = groups.includes("chat-read"),
        points = groups.includes("rewards");
      return {
        chat,
        points,
        roles: groups.includes("roles"),
        replies: groups.includes("chat-send"),
        requestMode: policy?.mode,
        intakePaused: Boolean(policy?.intakePaused),
        method: Boolean(
          policy?.enabled &&
          !policy.intakePaused &&
          (policy.mode === "points" ? points : chat && policy.chatEnabled),
        ),
        twitchActive: Boolean(active("twitch-integration")),
        musicActive: Boolean(active("song-request")),
        lights: configured.length > 0,
        lightsVerified: configured.some((row) => row.reachable === true),
        twitch: account?.connected === true,
        music,
        deck:
          plan.includes("deck") &&
          getDeck().config.pages.some((page) =>
            page.buttons.some(
              (button) => !isDeepStrictEqual(button, initialButtons.get(button.id)),
            ),
          ),
        overlays: getOverlays()
          ?.store.snapshot()
          .documents.some((doc) => doc.widgets.length > 0),
      };
    },
  });
  const notices = require("../../domains/system/update-notices")(runtimeDir);
  app.get("/api/presentation/setup", requireLocalOperator, async (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      res.json({ ...(await service.snapshot()), notices: notices.snapshot() });
    } catch (error) {
      next(error);
    }
  });
  const saveLimit = rateLimit({
    windowMs: 60000,
    limit: 30,
    keyGenerator: () => "setup-progress",
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });
  app.put("/api/presentation/update-notices", requireLocalOperator, saveLimit, (req, res) =>
    res.sendStatus(notices.dismiss(req.body) ? 204 : 409),
  );
  app.put("/api/presentation/setup", requireLocalOperator, saveLimit, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      res.json(await service.update(req.body));
    } catch (error) {
      const code = ["setup_progress_invalid", "setup_progress_conflict"].includes(error.message)
        ? error.message
        : "setup_progress_unavailable";
      res
        .status(
          code === "setup_progress_invalid" ? 400 : code === "setup_progress_conflict" ? 409 : 503,
        )
        .json({ ok: false, error: code });
    }
  });
};
