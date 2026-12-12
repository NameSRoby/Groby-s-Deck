const { requireLocalOperator } = require("../runtime/local-operator.middleware");

module.exports = function registerLedEffects(app, service) {
  const api = "/api/led-effects";
  app.use(api, requireLocalOperator, (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.get(api, (_req, res) => res.json({ ok: true, ...service.snapshot() }));
  app.get(api + "/status", (_req, res) => res.json({ ok: true, playback: service.status() }));
  for (const [suffix, action] of [
    ["/defaults", service.save],
    ["/play", async (input) => ({ playback: await service.play(input) })],
    ["/tuning", (input) => ({ playback: service.adjustEffect(input) })],
    ["/animation", async (input) => ({ playback: await service.playAnimation(input) })],
    ["/animation/tuning", (input) => ({ playback: service.adjustAnimation(input) })],
    ["/device/list", async (input) => ({ device: await service.listDeviceEffects(input) })],
    ["/device/play", service.playDeviceEffect],
    ["/stop", async () => ({ playback: await service.stop() })],
  ]) {
    app.post(api + suffix, async (req, res) => {
      try {
        return res.json({ ok: true, ...(await action(req.body)) });
      } catch (error) {
        const code = error.code || "led_effect_failed";
        const safe = /^(led_|invalid_led_|room_|invalid_room_)[a-z_]{1,60}$/.test(code);
        return res.status(400).json({ ok: false, error: safe ? code : "led_effect_failed" });
      }
    });
  }
};
