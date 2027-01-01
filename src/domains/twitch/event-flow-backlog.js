/** Buffer zero-cooldown event flows while the runner finishes their previous event. */
module.exports = ({ isBusy, getRows, getOwner, launch, record, now = Date.now }) => {
  let pending = [];
  function ready() {
    let owner = "";
    try {
      owner = getOwner();
    } catch {
      /* disconnected */
    }
    pending = pending.filter(
      (item) =>
        item.until > now() &&
        item.row.enabled &&
        item.row.accountId === owner &&
        getRows().includes(item.row),
    );
    const available = pending.filter((item) => !isBusy(item.row.id));
    for (const item of available) {
      if (isBusy(item.row.id)) continue;
      pending = pending.filter((other) => other !== item);
      launch(item.row, item.context);
    }
  }
  return {
    start(row, context, run) {
      const queueable =
        row.trigger.type === "event" &&
        (row.busyMode
          ? row.busyMode !== "skip"
          : context?.event === "channel.raid" || row.cooldownSeconds === 0);
      if (!isBusy(row.id)) return run();
      if (row.busyMode === "skip") {
        const result = { ok: false, code: "already_running" };
        record(row, result);
        return { accepted: false, result };
      }
      if (!queueable) return run();
      pending = pending.filter((item) => item.until > now());
      if (row.busyMode === "latest") pending = pending.filter((item) => item.row.id !== row.id);
      if (pending.length >= 64) {
        const result = { ok: false, code: "twitch_event_queue_full" };
        record(row, result);
        return { accepted: false, result };
      }
      pending.push({ row, context, until: now() + 600000 });
      return { accepted: true, queued: true };
    },
    ready,
    snapshot(owner) {
      return pending
        .filter((item) => item.row.accountId === owner && item.until > now())
        .map((item) => ({ id: item.row.id, until: item.until }));
    },
    cancel(owner, id) {
      pending = pending.filter((item) => item.row.accountId !== owner || item.row.id !== id);
    },
    clear() {
      pending = [];
    },
    event(type) {
      if (type === "stream.offline")
        pending = pending.filter((item) => item.context.event !== "channel.raid");
    },
  };
};
