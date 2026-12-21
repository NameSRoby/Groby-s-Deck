/** HTTP inventory, assignment and pairing routes for lighting fixtures. */
const { publicFixture, editableFixture } = require("../../domains/fixtures/fixture-public-view");
const { isLocalOrSameHostRequest } = require("../runtime/request-security.middleware");

module.exports = function registerFixtureRoutes(
  app,
  { core, hardwareOnboarding, hasForeignOrigin },
) {
  require("./register-hue-entertainment.routes")(app, core);
  app.post(
    "/hardware/identify",
    require("../runtime/local-operator.middleware").requireLocalOperator,
    async (req, res, next) => {
      try {
        const result = await hardwareOnboarding.identify(req.body || {});
        return res.status(result.ok ? 200 : 400).json(result);
      } catch (error) {
        return next(error);
      }
    },
  );
  app.get("/fixtures", (req, res) => {
    res.json({
      ok: true,
      version: core.fixtureRegistry.getRuntimeVersion(),
      vaultUnavailable: core.fixtureRegistry.vaultUnavailable(),
      fixtures: core.fixtureRegistry.getFixtures().map(publicFixture),
      connectivity: core.fixtureRegistry.getConnectivitySnapshot(),
    });
  });
  app.post(
    "/fixtures/vault/recover",
    require("../runtime/local-operator.middleware").requireLocalOperator,
    (req, res) => {
      const result = core.fixtureRegistry.recoverVault(req.body);
      return res.status(result.ok ? 200 : 400).json(result);
    },
  );
  app.get("/fixtures/:id/edit", (req, res) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    const fixture = core.fixtureRegistry
      .getFixtures()
      .find((row) => String(row.id) === String(req.params.id));
    if (!fixture) return res.status(404).json({ ok: false, error: "fixture_not_found" });
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      ok: true,
      fixture: editableFixture(fixture),
      oneTimeReveal: true,
    });
  });
  app.post("/fixtures", (req, res) => {
    const result = core.fixtureRegistry.upsertFixture(req.body || {});
    res
      .status(result.ok === false ? 400 : 200)
      .json(result.ok === true ? { ...result, fixture: publicFixture(result.fixture) } : result);
  });
  app.patch("/fixtures/:id/assignments", (req, res) => {
    const fixture = core.fixtureRegistry.getFixtures().find((row) => row.id === req.params.id);
    if (!fixture) return res.status(404).json({ ok: false, error: "fixture_not_found" });
    const fields = Object.entries(req.body || {});
    if (
      !fields.length ||
      fields.some(
        ([key, value]) => !["enabled", "twitchEnabled"].includes(key) || typeof value !== "boolean",
      )
    )
      return res.status(400).json({ ok: false, error: "invalid_fixture_assignment" });
    const result = core.fixtureRegistry.upsertFixture({
      id: fixture.id,
      brand: fixture.brand,
      saveMode: "edit",
      ...Object.fromEntries(fields),
    });
    return res
      .status(result.ok ? 200 : 400)
      .json(result.ok ? { ok: true, fixture: publicFixture(result.fixture) } : result);
  });
  app.post("/fixtures/:id/replace", (req, res) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    const result = hardwareOnboarding.replaceManual(req.params.id, req.body || {});
    return res
      .status(result.ok ? 200 : 400)
      .json(result.ok ? { ok: true, fixture: publicFixture(result.fixture) } : result);
  });
  app.delete("/fixtures/:id", (req, res) => {
    const result = core.fixtureRegistry.deleteFixture(req.params.id);
    res.status(result.ok === false ? 404 : 200).json(result);
  });
  app.post("/fixtures/:id/test", async (req, res, next) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    try {
      res.setHeader("Cache-Control", "no-store");
      const version = core.fixtureRegistry.getRuntimeVersion();
      const result = await hardwareOnboarding.testFixture(req.params.id, req.body || {});
      core.fixtureRegistry.recordHardwareTest(req.params.id, version, result);
      return res.status(result.ok === false ? 503 : 200).json(result);
    } catch (error) {
      return next(error);
    }
  });
  app.get("/hue/discover", async (req, res, next) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    if (hasForeignOrigin(req))
      return res.status(403).json({ ok: false, error: "same_origin_required" });
    try {
      const result = await hardwareOnboarding.discover("hue", {
        timeoutMs: req.query?.timeoutMs,
      });
      res.setHeader("Cache-Control", "no-store");
      return res.status(result.ok === false ? 503 : 200).json(
        result.ok === false
          ? {
              ok: false,
              error: String(result.error || "hue_discovery_failed"),
              targets: [],
            }
          : {
              ok: true,
              kind: "hue",
              count: result.bridges.length,
              targets: hardwareOnboarding.recordDiscovery("hue", result.bridges),
            },
      );
    } catch (error) {
      return next(error);
    }
  });
  app.post("/hue/pair", async (req, res, next) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    try {
      const result = await hardwareOnboarding.pairHue(req.body || {});
      res.setHeader("Cache-Control", "no-store");
      const status = result.ok
        ? 200
        : result.error === "link_button_timeout"
          ? 408
          : result.error === "hue_pairing_in_progress"
            ? 409
            : 400;
      res.status(status).json(result);
    } catch (error) {
      next(error);
    }
  });
  app.post("/hue/pair/prepare", (req, res) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    res.setHeader("Cache-Control", "no-store");
    const result = hardwareOnboarding.prepareHue(req.body || {});
    return res.status(result.ok ? 200 : 400).json(result);
  });
  app.post("/hue/onboarding/commit", (req, res) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    res.setHeader("Cache-Control", "no-store");
    const result = hardwareOnboarding.commitHue(req.body || {});
    return res.status(result.ok === false ? 400 : 200).json(result);
  });
  app.get("/wiz/discover", async (req, res, next) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    if (hasForeignOrigin(req))
      return res.status(403).json({ ok: false, error: "same_origin_required" });
    try {
      const result = await hardwareOnboarding.discover("wiz", {
        timeoutMs: req.query?.timeoutMs,
      });
      res.setHeader("Cache-Control", "no-store");
      return res.status(result.ok === false ? 503 : 200).json(
        result.ok === false
          ? {
              ok: false,
              error: String(result.error || "wiz_discovery_failed"),
              targets: [],
            }
          : {
              ok: true,
              kind: "wiz",
              count: result.devices.length,
              targets: hardwareOnboarding.recordDiscovery("wiz", result.devices),
            },
      );
    } catch (error) {
      return next(error);
    }
  });
  app.post("/wiz/onboarding/commit", (req, res) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    res.setHeader("Cache-Control", "no-store");
    const result = hardwareOnboarding.commitWiz(req.body || {});
    return res.status(result.ok === false ? 400 : 200).json(result);
  });
  app.get("/govee/discover", async (req, res, next) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    if (hasForeignOrigin(req))
      return res.status(403).json({ ok: false, error: "same_origin_required" });
    try {
      const result = await hardwareOnboarding.discover("govee", {
        timeoutMs: req.query?.timeoutMs,
      });
      res.setHeader("Cache-Control", "no-store");
      return res.status(result.ok === false ? 503 : 200).json(
        result.ok === false
          ? {
              ok: false,
              error: String(result.error || "govee_discovery_failed"),
              targets: [],
              support: "lan-whole-device",
            }
          : {
              ok: true,
              kind: "govee",
              support: "lan-whole-device",
              count: result.devices.length,
              targets: hardwareOnboarding.recordDiscovery("govee", result.devices),
            },
      );
    } catch (error) {
      return next(error);
    }
  });
  app.post("/govee/onboarding/commit", (req, res) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    res.setHeader("Cache-Control", "no-store");
    const result = hardwareOnboarding.commitGovee(req.body || {});
    return res.status(result.ok === false ? 400 : 200).json(result);
  });
  app.post("/hardware/discovery/select", (req, res) => {
    if (!isLocalOrSameHostRequest(req))
      return res.status(403).json({ ok: false, error: "local_request_required" });
    const result = hardwareOnboarding.selectDiscovery(req.body?.selectionToken);
    if (!result.ok) return res.status(404).json(result);
    res.setHeader("Cache-Control", "no-store");
    return res.json(result);
  });
};
