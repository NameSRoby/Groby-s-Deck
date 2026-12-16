const { text } = require("./portable-track");
module.exports = function createRequests({
  store,
  load,
  status,
  mutate,
  context,
  sources,
  tidal,
  isWorking,
  isRecovering,
}) {
  let busy = false;
  return async function handle(payload = {}) {
    const offset = Math.max(0, Math.min(10000, Number(payload.offset) || 0));
    if (isRecovering())
      return payload.action === "status"
        ? { ok: true, recovering: true, job: null }
        : { ok: false, code: "transfer_recovering" };
    if (payload.action === "retry_load") {
      if (busy || isWorking()) return { ok: false, code: "transfer_busy" };
      if (store.failed) await load();
    }
    if (store.failed) return { ok: false, code: "transfer_recovery_required" };
    if (payload.action === "status" || payload.action === "retry_load")
      return status(offset, payload);
    if (["list_exports", "open_exports"].includes(payload.action))
      return context.callCapability(
        "playlist.exports.host.v1",
        "action",
        { action: payload.action === "list_exports" ? "list" : "open" },
        { timeoutMs: 5000 },
      );
    if (payload.action === "account") return tidal({ action: "status" });
    if (payload.action === "list_spotify")
      return sources.spotify({
        action: "list",
        offset: Number(payload.cursor || 0),
      });
    if (payload.action === "list_tidal")
      return tidal({ action: "list", cursor: payload.cursor || "" });
    if (busy) return { ok: false, code: "transfer_busy" };
    busy = true;
    try {
      return await mutate(payload, offset);
    } catch (error) {
      return { ok: false, code: text(error.message, 160) || "transfer_failed" };
    } finally {
      busy = false;
    }
  };
};
