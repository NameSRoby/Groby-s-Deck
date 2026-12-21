/** First-party transfer pages only. The index is always a separate single-key commit. */
const {
  validateBrokerEnvelopeV1,
} = require("../../supervised-runtime/contracts/broker-envelope-v1");
const valid = (key) => typeof key === "string" && /^transfer-[0-9a-f-]{36}-\d{1,4}(-b)?$/.test(key);
const invalid = { ok: false, error: "storage_batch_invalid" };
module.exports = async function transferPages(storage, manifest, input) {
  const { operation, entries } = input || {};
  if (
    manifest.id !== "song-request" ||
    !Array.isArray(entries) ||
    !entries.length ||
    entries.length > 32
  )
    return invalid;
  const keys = operation === "stage" ? entries.map((entry) => entry?.key) : entries;
  if (!keys.every(valid) || new Set(keys).size !== keys.length) return invalid;
  if (operation === "stage") return storage.stage(manifest, entries);
  if (operation === "remove") {
    for (const key of keys) {
      const result = await storage.remove(manifest, key);
      if (!result.ok) return result;
    }
    return { ok: true };
  }
  if (operation !== "read") return invalid;
  const pages = [];
  let bytes = 0;
  for (const key of keys) {
    const row = await storage.get(manifest, key);
    if (!row.ok || !row.found) return { ok: false, error: "transfer_storage_invalid" };
    bytes += Buffer.byteLength(JSON.stringify(row.value)) + 1;
    if (bytes > 56000) break;
    pages.push(row.value);
  }
  // Fall back to the original single-key response shape for very deep pages.
  // Never send an oversized envelope, even if a stored file was modified.
  const reply = { ok: true, pages };
  while (
    pages.length &&
    !validateBrokerEnvelopeV1({
      protocolVersion: 1,
      type: "response",
      sentAt: Date.now(),
      replyTo: "transfer",
      ok: true,
      payload: reply,
    }).ok
  )
    pages.length = Math.floor(pages.length / 2);
  return reply;
};

module.exports.dispatch = async function dispatch(storage, manifest, method, payload) {
  const input = payload && typeof payload === "object" ? payload : {};
  switch (method) {
    case "pages":
      return module.exports(storage, manifest, input);
    case "get": {
      const value = await storage.get(manifest, input.key);
      if (
        manifest.id === "song-request" &&
        input.key === "playlist-transfer-v1" &&
        manifest.resources?.ipcFrameBytes >= 65536 &&
        value.ok
      )
        return { ...value, pageBatch: 1 };
      return value;
    }
    case "remove":
      return storage.remove(manifest, input.key);
    case "set":
      return storage.set(manifest, input.key, input.value);
    case "status":
      return storage.status(manifest, input);
    default:
      return invalid;
  }
};
