/** In-memory observations only. Never retain viewer text, templates or action parameters. */
module.exports = (now) => {
  const entries = new Map();
  function record(row, result, trace = []) {
    const rows = entries.get(row.accountId) || [];
    const raw = result.code || result.error || "completed";
    const code =
      typeof raw === "string" && /^[a-z0-9_]{1,90}$/.test(raw) ? raw : "automation_failed";
    rows.unshift({
      id: row.id,
      name: row.name,
      at: now(),
      ok: result.ok === true,
      code,
      trace,
      trigger: row.trigger.event || row.trigger.type,
      ...(result.retryMs > 0 ? { retryAt: now() + result.retryMs } : {}),
    });
    rows.splice(40);
    entries.set(row.accountId, rows);
    if (entries.size > 4) entries.delete(entries.keys().next().value);
  }
  function attach(context) {
    const list = [];
    context.trace = ({ step, phase, matched, choice, path, iteration, detail }) => {
      if (phase === "condition" && matched === undefined) return;
      const info = ["Condition met", "Wait timed out"].includes(detail)
        ? detail
        : typeof matched === "boolean"
          ? matched
            ? "Then"
            : "Otherwise"
          : choice
            ? "Choice " + choice
            : phase;
      list.push(
        "Step " +
          step +
          " · " +
          info +
          (path ? " · " + String(path).slice(0, 55) : "") +
          (iteration > 1 ? " · run " + iteration : ""),
      );
      if (list.length > 24) list.shift();
    };
    return list;
  }
  return {
    record,
    attach,
    list: (owner) => structuredClone(entries.get(owner) || []),
    reject(row, code, retryMs) {
      record(row, { code, retryMs });
      return { handled: true, accepted: false, code };
    },
  };
};
