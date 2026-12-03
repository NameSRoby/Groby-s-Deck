const { requireLocalOperator } = require("../runtime/local-operator.middleware");

module.exports = function registerLedGroups(app, service) {
  const base = "/api/led-groups";
  app.use(base, requireLocalOperator, (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.get(base, (_req, res) => res.json({ ok: true, ...service.snapshot() }));
  for (const [path, action] of [
    ["/save", service.save],
    ["/delete", service.remove],
  ]) {
    app.post(base + path, (req, res) => {
      try {
        return res.json({ ok: true, ...action(req.body) });
      } catch (error) {
        const code = error.code || "led_group_failed";
        const safe = /^(?:led_group_|invalid_led_group)[a-z_]*$/.test(code);
        return res
          .status(code === "led_group_conflict" ? 409 : 400)
          .json({ ok: false, error: safe ? code : "led_group_failed" });
      }
    });
  }
};
