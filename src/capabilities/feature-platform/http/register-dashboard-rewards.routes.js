/** Core-owned reward controls; exact IDs must still belong to a managed purpose. */
const { rateLimit } = require("express-rate-limit");
const { requireLocalOperator } = require("../../../app/runtime/local-operator.middleware");
const purposes = new Set(["lights", "teach", "song_request", "add_to_playlist"]);
const fault = (code, status = 409) => Object.assign(Error(code), { code, status });
module.exports = function registerDashboardRewards(
  app,
  { getProvider, registry, intakePause = null, getBuiltinRows = () => [], builtinPolicy },
) {
  let busy = false,
    changes = [];
  const active = (id) =>
    registry.list().features.some((row) => row.id === id && row.lifecycle === "active");
  async function snapshot(force = false) {
    if (!active("twitch-integration"))
      return { ok: true, available: false, reason: "twitch_integration_inactive", rewards: [] };
    const provider = getProvider(),
      status = provider.status();
    if (!status.connected)
      return { ok: true, available: false, reason: "twitch_disconnected", rewards: [] };
    const features = getBuiltinRows();
    const builtins = features.filter((row) => purposes.has(row.handler) && row.trigger?.rewardId);
    const admission = intakePause
      ? {
          chatControlsAvailable: true,
          intakePaused: intakePause.paused(status.userId, "all"),
          managedSongReward:
            status.managedRewards.some((row) => row.purpose === "song_request") ||
            builtins.some((row) => row.handler === "song_request"),
        }
      : {};
    const catalog = await provider.listRewards({ force });
    if (!catalog.ok)
      return {
        ok: true,
        available: false,
        reason:
          catalog.error === "twitch_scope_missing"
            ? "twitch_scope_missing"
            : "reward_status_unavailable",
        rewards: [],
        ...admission,
      };
    const known = new Map(
      // A replacement link leaves the old Twitch reward intact. Never resume it from Dashboard.
      status.managedRewards
        .filter(
          (managed) =>
            !features.some(
              (feature) =>
                feature.handler === managed.purpose &&
                feature.trigger.rewardId !== managed.rewardId,
            ),
        )
        .map((row) => [row.rewardId, { purpose: row.purpose, managementPurpose: row.purpose }]),
    );
    for (const row of builtins) {
      const binding = known.get(row.trigger.rewardId);
      if (binding) binding.purpose = row.handler;
    }
    return {
      ok: true,
      available: true,
      ...admission,
      rewards: catalog.rewards
        .filter((row) => known.has(row.id) && purposes.has(known.get(row.id).purpose))
        .map((row) => {
          const binding = known.get(row.id);
          const chatMode = builtinPolicy?.(binding.purpose).mode === "chat";
          const intakeHeld = intakePause?.paused(status.userId, binding.purpose) === true;
          return {
            id: row.id,
            ...known.get(row.id),
            title: row.title,
            cost: row.cost,
            paused: builtinPolicy ? intakeHeld || (!chatMode && row.paused) : row.paused,
            ...(builtinPolicy ? { chatMode, twitchPaused: row.paused } : {}),
            enabled: row.enabled,
            manageable: row.manageable,
          };
        }),
    };
  }
  const limit = rateLimit({
    windowMs: 60000,
    limit: 20,
    keyGenerator: () => "dashboard-rewards",
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });
  app.get("/api/dashboard/rewards", requireLocalOperator, async (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      res.json(await snapshot());
    } catch (error) {
      next(error);
    }
  });
  async function update(body, toggle = false, controlsAdmission = true) {
    if (
      !body ||
      Object.keys(body).some((key) => !["purpose", "paused", "rewardId"].includes(key)) ||
      typeof body.paused !== "boolean" ||
      (body.rewardId !== undefined &&
        (typeof body.rewardId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(body.rewardId))) ||
      (body.purpose !== "all" && !purposes.has(body.purpose))
    )
      throw fault("dashboard_reward_request_invalid", 400);
    if (busy) throw fault("dashboard_rewards_busy");
    changes = changes.filter((at) => Date.now() - at < 60000);
    if (changes.length >= 20) throw fault("dashboard_rewards_rate_limited", 429);
    changes.push(Date.now());
    busy = true;
    try {
      const before = await snapshot(true);
      if (!before.available && !before.chatControlsAvailable) throw fault(before.reason);
      const selected = before.rewards.filter(
        (row) =>
          row.manageable &&
          (body.purpose === "all" || row.purpose === body.purpose) &&
          (!body.rewardId || row.id === body.rewardId),
      );
      if (!selected.length && (!intakePause || body.rewardId))
        throw fault("managed_rewards_unavailable");
      if (toggle && selected.some((row) => typeof row.paused !== "boolean"))
        throw fault("managed_rewards_state_unknown");
      const paused = toggle
        ? intakePause && body.purpose === "all" && !body.rewardId
          ? !before.intakePaused
          : selected.some((row) => row.paused === false)
        : body.paused;
      if (intakePause && controlsAdmission) {
        const purpose = body.rewardId ? selected[0].purpose : body.purpose;
        intakePause.set(getProvider().status().userId, purpose, paused);
      }
      // Intake admission owns song rewards. Never reopen a paused or unavailable queue.
      let songOpen = false;
      if (
        !paused &&
        selected.some((r) => ["song_request", "add_to_playlist"].includes(r.purpose)) &&
        active("song-request")
      ) {
        try {
          const queue = await registry.request(
            "song-request",
            "song.queue.read.v1",
            "status",
            { limit: 1, playlistLimit: 1, moderationLimit: 1 },
            { timeoutMs: 2000 },
          );
          songOpen = queue.ok && queue.value?.paused === false;
        } catch {
          /* Unverified intake remains closed. */
        }
      }
      const results = [];
      for (const row of selected) {
        if (!paused && intakePause?.paused(getProvider().status().userId, row.purpose)) {
          results.push({
            id: row.id,
            purpose: row.purpose,
            ok: false,
            held: true,
            error: "twitch_intake_paused",
          });
          continue;
        }
        if (!paused && builtinPolicy?.(row.purpose).mode === "chat") {
          results.push({ id: row.id, purpose: row.purpose, ok: true, held: true });
          continue;
        }
        if (!paused && !songOpen && ["song_request", "add_to_playlist"].includes(row.purpose)) {
          results.push({
            id: row.id,
            purpose: row.purpose,
            ok: false,
            held: true,
            error: "song_intake_paused_or_unavailable",
          });
          continue;
        }
        try {
          const result = await getProvider().setManagedRewardPaused({
            purpose: row.managementPurpose || row.purpose,
            rewardId: row.id,
            paused,
          });
          results.push({
            id: row.id,
            purpose: row.purpose,
            ok: result?.ok === true,
            ...(result?.ok ? {} : { error: "reward_update_failed" }),
          });
        } catch {
          results.push({
            id: row.id,
            purpose: row.purpose,
            ok: false,
            error: "reward_update_failed",
          });
        }
      }
      return {
        ok: true,
        results,
        partial: results.some((row) => !row.ok),
        state: await snapshot(true),
      };
    } catch (error) {
      throw error;
    } finally {
      busy = false;
    }
  }
  app.post("/api/dashboard/rewards", requireLocalOperator, limit, async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      res.json(await update(req.body));
    } catch (error) {
      if (error.code) res.status(error.status || 409).json({ ok: false, error: error.code });
      else next(error);
    }
  });
  return Object.freeze({
    snapshot,
    update,
    updateChannelPoints: (body) => update(body, false, false),
    toggle: (purpose = "all") => update({ purpose, paused: false }, true),
    toggleReward: async (rewardId) => {
      if (typeof rewardId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(rewardId))
        throw fault("dashboard_reward_request_invalid", 400);
      return update({ purpose: "all", paused: false, rewardId }, true);
    },
  });
};
