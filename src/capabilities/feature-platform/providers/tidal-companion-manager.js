/**
 * Tidal companion manager.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#startup-and-shutdown
 */
const path = require("node:path");
module.exports = function createManager({
  rootDir,
  runtimeDir,
  getBridge,
  getCoreOrigin,
  installer: suppliedInstaller,
}) {
  return function manage(payload, caller) {
    if (caller.featureId !== "song-request") return { ok: false, error: "tidal_companion_denied" };
    try {
      if (!["status", "install", "update", "uninstall"].includes(payload?.action))
        return { ok: false, error: "tidal_companion_action_invalid" };
      const companionRoot = require("../../../shared/packages/resolve-tidal-companion")(rootDir);
      let installer = suppliedInstaller;
      if (!installer) {
        try {
          installer = require(path.join(companionRoot, "installer.cjs"));
        } catch {
          return {
            ok: payload.action === "status",
            available: false,
            installed: false,
            error: "TIDAL companion files are unavailable. Repair the Groby’s Deck installation.",
          };
        }
      }
      const coreUrl = getCoreOrigin?.() ?? payload.coreUrl;
      const resources = installer.discover()[0];
      if (!resources)
        return {
          ok: payload.action === "status",
          available: false,
          installed: false,
          error: "Regular TIDAL Desktop installation not found.",
        };
      if (payload.action === "status") {
        const status = installer.inspect(resources),
          pairingFile = path.join(runtimeDir, "experimental-tidal-pairing.json");
        const binding =
          status.installed && require("node:fs").existsSync(pairingFile)
            ? installer.repairPairing?.({ resources, pairingFile, coreUrl })
            : null;
        return {
          ok: true,
          available: true,
          ...status,
          ...(binding?.changed ? { restartRequired: true } : {}),
          ...(binding?.rebindRequired ? { rebindRequired: true } : {}),
        };
      }
      if (["install", "update"].includes(payload.action) && !getBridge())
        return {
          ok: false,
          error: "Select TIDAL in the Player before installing the companion.",
        };
      const args = {
        resources,
        pairingFile: path.join(runtimeDir, "experimental-tidal-pairing.json"),
        coreUrl,
        bundle: path.join(companionRoot, "dist"),
      };
      // Both operations validate ownership and require TIDAL closed. If the new
      // install fails, uninstall has left the untouched original app restored.
      if (payload.action === "update") {
        installer.uninstall(args);
        return installer.install(args);
      }
      return installer[payload.action](args);
    } catch (error) {
      return { ok: false, error: String(error.message).slice(0, 120) };
    }
  };
};
