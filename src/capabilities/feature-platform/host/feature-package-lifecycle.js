// Package mutations run inside the registry's per-feature queue. Keep internal
// calls to enable and disable unqueued to avoid waiting on the same mutation.
const fs = require("node:fs");
const path = require("node:path");
const createFeatureStateStore = require("../packages/feature-state-store");
module.exports = function createFeaturePackageLifecycle({
  catalog,
  supervisors,
  packageManager,
  featuresRoot,
  supersededFeatureIds,
  stateStore,
  discover,
  enable,
  disable,
  rowStatus,
}) {
  async function stopForChange(id, reason) {
    const before = supervisors.get(id)?.getStatus();
    const stopped = await disable(id, { persist: false, reason });
    if (stopped.ok === false) return stopped;
    if (
      stopped.pid ||
      ["active", "enabling", "draining"].includes(stopped.lifecycle) ||
      (["active", "enabling", "draining"].includes(before?.lifecycle) && stopped.lastError)
    )
      return { ok: false, error: "feature_shutdown_failed", featureId: id };
    return null;
  }

  async function restart(featureId) {
    const id = String(featureId || "");
    if (!catalog.has(id)) return { ok: false, error: "feature_not_found", featureId: id };
    const supervisor = supervisors.get(id);
    const lifecycle = supervisor?.getStatus()?.lifecycle || "installed-disabled";
    if (lifecycle === "active" || lifecycle === "enabling" || lifecycle === "draining") {
      const failure = await stopForChange(id, "operator-restart");
      if (failure) return failure;
    }
    if (supervisor?.getStatus()?.lifecycle === "quarantined") supervisor.resetQuarantine();
    return enable(id, { persist: true, reason: "operator-restart" });
  }

  async function install(featureId) {
    if (supersededFeatureIds.has(featureId)) return { ok: false, error: "feature_moved_to_core" };
    const installed = await packageManager.install(featureId);
    if (!installed.ok) return installed;
    await discover();
    const row = catalog.get(installed.featureId);
    if (!row) return { ok: false, error: "feature_install_discovery_failed" };
    const started = await enable(installed.featureId, {
      persist: true,
      reason: "installed",
    });
    return started.lifecycle === "active"
      ? { ok: true, installed: true, feature: rowStatus(row) }
      : {
          ok: false,
          installed: true,
          error: "feature_activation_failed",
          feature: rowStatus(row),
        };
  }

  async function uninstall(featureId, uninstallOptions = {}) {
    const id = String(featureId || "");
    if (!catalog.has(id)) return { ok: false, error: "feature_not_found" };
    if (catalog.get(id).rootPath !== path.join(featuresRoot, id))
      return { ok: false, error: "installed_feature_invalid" };
    const prior = stateStore.get(id);
    const failure = await createFeatureStateStore.persistEnabled(stateStore, id, false, {
      reason: "uninstalled",
    });
    if (failure) return failure;
    let removed;
    try {
      removed =
        (await stopForChange(id, "uninstalled")) ||
        (await packageManager.uninstall(id, uninstallOptions));
    } catch {
      removed = { ok: false, error: "feature_uninstall_failed" };
    }
    if (!removed.ok && fs.existsSync(path.join(featuresRoot, id))) {
      const restoreError = await createFeatureStateStore.persistEnabled(
        stateStore,
        id,
        prior.enabled,
        { reason: prior.reason },
      );
      return restoreError || removed;
    }
    supervisors.delete(id);
    await discover();
    return removed;
  }

  async function replaceInstalled(featureId, operation) {
    const id = String(featureId || "");
    const current = catalog.get(id);
    if (!current) return { ok: false, error: "feature_not_found" };
    if (current.rootPath !== path.join(featuresRoot, id))
      return { ok: false, error: "installed_feature_invalid" };
    const packages = await packageManager.listAvailable();
    const packageStatus = packages.features.find((row) => row.id === id);
    if (operation === "update" && !packageStatus?.updateAvailable)
      return { ok: false, error: "feature_update_not_available" };
    if (operation === "rollback" && !packageManager.hasRollback(id))
      return { ok: false, error: "feature_rollback_unavailable" };
    const previousLifecycle = supervisors.get(id)?.getStatus()?.lifecycle || "installed-disabled";
    const shouldEnable = stateStore.get(id).enabled;
    const failure = await stopForChange(id, operation);
    if (failure) return failure;
    supervisors.delete(id);
    const changed = await packageManager[operation](id);
    if (!changed.ok) {
      await discover();
      if (previousLifecycle === "active")
        await enable(id, { persist: false, reason: `${operation}-failed` });
      return changed;
    }
    await discover();
    let activation = null;
    if (shouldEnable) activation = await enable(id, { persist: false, reason: operation });
    if (shouldEnable && activation?.lifecycle !== "active") {
      const failure = await stopForChange(id, `${operation}-activation-failed`);
      if (failure) return failure;
      supervisors.delete(id);
      const restored = await packageManager.rollback(id);
      await discover();
      const restart =
        restored.ok && previousLifecycle === "active"
          ? await enable(id, {
              persist: false,
              reason: `${operation}-restored`,
            })
          : null;
      return {
        ok: false,
        error: "feature_activation_after_switch_failed",
        restored: restored.ok === true,
        restartLifecycle: restart?.lifecycle || "installed-disabled",
        detail: String(
          activation?.lastError || activation?.error || "feature did not become active",
        ).slice(0, 160),
      };
    }
    const row = catalog.get(id);
    return { ...changed, feature: row ? rowStatus(row) : null };
  }

  function update(featureId) {
    return replaceInstalled(featureId, "update");
  }

  function rollback(featureId) {
    return replaceInstalled(featureId, "rollback");
  }

  return { install, uninstall, update, rollback, restart };
};
