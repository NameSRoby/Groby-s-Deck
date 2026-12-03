const { requireLocalOperator } = require("../runtime/local-operator.middleware");

module.exports = function registerRoomAnimations(app, service) {
  const api = "/api/room-animations";
  app.use(api, requireLocalOperator, (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.get(api, (_req, res) => res.json({ ok: true, ...service.snapshot() }));
  app.get(api + "/status", (_req, res) => res.json({ ok: true, playback: service.status() }));
  for (const [suffix, action] of [
    ["/save", service.save],
    ["/delete", service.remove],
    ["/play", service.start],
    ["/tuning", (input) => ({ playback: service.adjust(input) })],
    ["/stop", service.stop],
    ["/segments", service.segments],
    ["/strip-end", service.showStripEnd],
  ]) {
    app.post(api + suffix, async (req, res) => {
      try {
        return res.json({ ok: true, ...(await action(req.body)) });
      } catch (error) {
        const code = error.code || "room_animation_failed";
        const safe = /^(room_|invalid_room_)[a-z_]{1,60}$/.test(code);
        return res
          .status(code === "room_animation_conflict" ? 409 : 400)
          .json({ ok: false, error: safe ? code : "room_animation_failed" });
      }
    });
  }
};
