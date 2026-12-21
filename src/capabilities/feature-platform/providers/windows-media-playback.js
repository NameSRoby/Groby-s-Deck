/** Targeted, bounded media-session commands. Use explicit play/pause operations,
 * never a global media-key toggle which could control another application.
 * Arguments are allowlisted and passed directly to the worker, not shell source.
 */
module.exports = function windowsMediaPlayback({ spawn, mediaHost, supported, shared }) {
  let pending = null;
  let cancel = null;
  const control = (payload) => {
    if (
      !supported ||
      !["tidal", "spotify", "apple-music"].includes(payload.provider) ||
      !["pause", "resume", "next", "previous"].includes(payload.action)
    )
      return Promise.resolve({ ok: false, error: "media_control_unavailable" });
    if (pending) return Promise.resolve({ ok: false, error: "media_control_busy" });
    pending = new Promise((resolve) => {
      let child,
        output = "",
        finished = false;
      let sharedCancel;
      const finish = (value) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        sharedCancel?.();
        child?.kill();
        resolve(value);
      };
      const timer = setTimeout(() => finish({ ok: false, error: "media_control_timeout" }), 8000);
      cancel = () => finish({ ok: false, error: "media_control_stopped" });
      try {
        if (shared) {
          sharedCancel = shared(payload, finish);
          if (sharedCancel) return;
        }
        child = spawn(mediaHost, ["--media-session", payload.provider, payload.action], {
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        });
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk) => {
          output += chunk;
          if (output.length > 2048) finish({ ok: false, error: "media_control_invalid_response" });
        });
        child.stderr.resume();
        child.on("error", () => finish({ ok: false, error: "media_control_unavailable" }));
        child.on("close", () => {
          try {
            const value = JSON.parse(output.trim());
            finish(
              value.ok === true
                ? { ok: true, accepted: true }
                : { ok: false, error: value.error || "media_control_unavailable" },
            );
          } catch {
            finish({ ok: false, error: "media_control_unavailable" });
          }
        });
      } catch {
        finish({ ok: false, error: "media_control_unavailable" });
      }
    }).finally(() => {
      pending = null;
      cancel = null;
    });
    return pending;
  };
  control.close = () => cancel?.();
  return control;
};
