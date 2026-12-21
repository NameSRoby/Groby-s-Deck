/** The current Windows user owns the vault. Keys stay in Core, and values
 * travel only through the private pipes of the bundled Windows host. */
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function transform(map, encrypt) {
  const field = encrypt ? "encrypted" : "plain";
  const entries = Object.entries(map && typeof map === "object" ? map : {})
    .map(([key, value]) => [key.trim(), String(value ?? "").trim()])
    .filter(([key, value]) => key && value);
  if (!entries.length) return { ok: true, [field]: {} };
  if (process.platform !== "win32") return { ok: false, error: "windows_dpapi_unavailable" };
  const failed = { ok: false, error: encrypt ? "dpapi_encrypt_failed" : "dpapi_decrypt_failed" };
  try {
    const result = spawnSync(
      path.resolve(__dirname, "../../../Groby's Deck.exe"),
      ["--native", encrypt ? "protect" : "unprotect"],
      {
        encoding: "utf8",
        input: JSON.stringify(entries.map(([, v]) => v)),
        timeout: 8000,
        // A 512 KiB fixture vault expands to about 2.7 MiB in the host's
        // existing UTF-16, hex and base64 wire format.
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      },
    );
    if (result.status !== 0 || result.error) return failed;
    const values = JSON.parse(result.stdout);
    if (
      !Array.isArray(values) ||
      values.length !== entries.length ||
      values.some((v) => typeof v !== "string" || !v)
    )
      return failed;
    return { ok: true, [field]: Object.fromEntries(entries.map(([key], i) => [key, values[i]])) };
  } catch {
    return failed;
  }
}

module.exports = {
  protectTextMapWithWindowsDpapi: (map) => transform(map, true),
  unprotectTextMapWithWindowsDpapi: (map) => transform(map, false),
};
