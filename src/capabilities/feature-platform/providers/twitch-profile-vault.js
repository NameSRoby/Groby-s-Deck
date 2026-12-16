const { readJsonFileWithMetadata, writeJsonFile } = require("../../../shared/fs/json-file-store");
const {
  unprotectTextMapWithWindowsDpapi,
  protectTextMapWithWindowsDpapi,
} = require("../../../shared/security/windows-dpapi");
const permissions = require("./twitch-permission-groups");
module.exports = function createProfileVault({
  vaultPath,
  protect = protectTextMapWithWindowsDpapi,
  now,
  recovery,
  defaultMonitorConfig,
}) {
  function readProfile() {
    const raw = readJsonFileWithMetadata(vaultPath, null).value;
    if (!raw || raw.provider !== "windows_dpapi") throw new Error("twitch_vault_invalid");
    const decoded = unprotectTextMapWithWindowsDpapi(raw.encrypted || {});
    if (!decoded.ok) throw new Error(decoded.error || "twitch_vault_decrypt_failed");
    return decoded.plain;
  }
  function writeProfile(candidate) {
    if (!vaultPath || process.platform !== "win32") return true;
    try {
      const encoded = protect({
        clientId: candidate.clientId,
        accessToken: candidate.accessToken,
        refreshToken: candidate.refreshToken,
        userId: candidate.userId,
        login: candidate.login,
        scopes: JSON.stringify(candidate.scopes),
        selectedPermissionGroups: JSON.stringify(
          candidate.selectedPermissionGroups || permissions.DEFAULT_GROUPS,
        ),
        expiresAt: String(candidate.expiresAt),
        rewardOwnerUserId: candidate.rewardOwnerUserId || candidate.userId,
        authorizationRecovery: JSON.stringify(recovery.normalize(candidate.authorizationRecovery)),
        managedRewards: JSON.stringify(candidate.managedRewards || {}),
        monitorConfig: JSON.stringify(candidate.monitorConfig || defaultMonitorConfig),
      });
      if (!encoded.ok) return false;
      writeJsonFile(
        vaultPath,
        {
          version: 1,
          provider: "windows_dpapi",
          updatedAt: now(),
          encrypted: encoded.encrypted,
        },
        { mode: 0o600 },
      );
      return true;
    } catch {
      // Do not expose paths or encryption details to the caller.
      return false;
    }
  }
  return { readProfile, writeProfile };
};
