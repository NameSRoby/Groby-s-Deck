// [TITLE] Module: domains/fixtures/fixture-secret-vault.js
// [TITLE] Purpose: user-scoped encrypted storage for fixture routing and Hue credentials

const fs = require("node:fs");
const {
  readValidatedJson,
  recoverJsonFile,
  writeJsonFile,
} = require("../../shared/fs/json-file-store");
const {
  protectTextMapWithWindowsDpapi,
  unprotectTextMapWithWindowsDpapi,
} = require("../../shared/security/windows-dpapi");
const MAX_VAULT_PLAINTEXT_BYTES = 512 * 1024;

function clone(value, fallback = {}) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return fallback;
  }
}

module.exports = function createFixtureSecretVault(options = {}) {
  const vaultPath = String(options.vaultPath || "").trim();
  const protect =
    typeof options.protect === "function" ? options.protect : protectTextMapWithWindowsDpapi;
  const unprotect =
    typeof options.unprotect === "function" ? options.unprotect : unprotectTextMapWithWindowsDpapi;
  if (!vaultPath) throw new Error("createFixtureSecretVault requires vaultPath");
  let secrets = {};
  let status = {
    provider: process.platform === "win32" || options.protect ? "windows_dpapi" : "volatile_only",
    persistent: process.platform === "win32" || Boolean(options.protect),
    loaded: false,
    error: "",
  };

  function decode(record) {
    const fixtures = record?.encrypted?.fixtures;
    if (typeof fixtures !== "string" || !fixtures) throw Error("fixture_vault_invalid");
    const decoded = unprotect({ fixtures });
    if (!decoded.ok) throw Error(decoded.error || "fixture_vault_decrypt_failed");
    const rows = JSON.parse(decoded.plain.fixtures);
    if (!rows || typeof rows !== "object" || Array.isArray(rows))
      throw Error("fixture_vault_payload_invalid");
    return rows;
  }

  function read() {
    return readValidatedJson(vaultPath, (record) => {
      decode(record);
      return record;
    });
  }

  const loaded = readValidatedJson(vaultPath, decode);
  if (loaded.value) secrets = loaded.value;
  status.loaded = !loaded.invalid;
  status.recovered = Boolean(loaded.recovered);
  if (loaded.invalid) status.error = "fixture_vault_unavailable";

  function recover(input) {
    if (!status.error || !status.persistent || input?.reset !== true)
      return { ok: false, error: "fixture_recovery_invalid" };
    try {
      // Verify this account can both write and read before archiving anything.
      const encoded = protect({ fixtures: "{}" });
      if (!encoded.ok) throw Error("fixture_vault_encrypt_failed");
      const blank = { version: 1, provider: "windows_dpapi", encrypted: encoded.encrypted };
      if (Object.keys(decode(blank)).length) throw Error("fixture_vault_invalid");
      const result = recoverJsonFile(vaultPath, read, blank, input);
      secrets = decode(result.value);
      status = { ...status, loaded: true, recovered: false, error: "" };
      return { ok: true, reset: result.reset };
    } catch {
      return { ok: false, error: "fixture_storage_recovery_failed" };
    }
  }

  function getAll() {
    return clone(secrets, {});
  }

  function replaceAll(input = {}) {
    if (status.error) return { ok: false, error: status.error };
    const next = clone(
      input && typeof input === "object" && !Array.isArray(input) ? input : {},
      {},
    );
    const serialized = JSON.stringify(next);
    if (Buffer.byteLength(serialized, "utf8") > MAX_VAULT_PLAINTEXT_BYTES)
      return { ok: false, error: "fixture_vault_size_limit" };
    if (
      process.platform !== "win32" &&
      options.allowPortablePersistence !== true &&
      !options.protect
    ) {
      secrets = next;
      status = {
        ...status,
        provider: "volatile_only",
        persistent: false,
        loaded: true,
        error: "",
      };
      return { ok: true, volatileOnly: true };
    }
    const encoded = protect({ fixtures: serialized });
    if (!encoded.ok)
      return {
        ok: false,
        error: String(encoded.error || "fixture_vault_encrypt_failed"),
      };
    try {
      writeJsonFile(
        vaultPath,
        {
          version: 1,
          provider: "windows_dpapi",
          encrypted: encoded.encrypted || {},
        },
        { mode: 0o600, backup: !status.recovered },
      );
      secrets = next;
      status = {
        ...status,
        provider: "windows_dpapi",
        recovered: false,
        persistent: true,
        loaded: true,
        error: "",
      };
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: String(error?.message || "fixture_vault_write_failed"),
      };
    }
  }

  function clear() {
    secrets = {};
    try {
      fs.rmSync(vaultPath, { force: true });
      fs.rmSync(`${vaultPath}.bak`, { force: true });
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: String(error?.message || "fixture_vault_clear_failed"),
      };
    }
  }

  function getStatus() {
    return { ...status, fixtureCount: Object.keys(secrets).length };
  }

  return Object.freeze({ getAll, replaceAll, clear, getStatus, recover });
};
