/** One lazy Core timer. Missed intervals never produce a catch-up burst. */
const {
  EVENTS,
} = require("../../capabilities/feature-platform/providers/twitch-automation-events");
const { fromEvent } = require("./twitch-automation-context");
const { matches: matchesEvent, outcomeKey } = require("./twitch-event-trigger-config");
module.exports = ({
  rows,
  account,
  getProvider,
  launch,
  receipt,
  record = () => {},
  advanceCalendar = async () => {},
  now = Date.now,
}) => {
  let active = false,
    timer = null,
    ticking = false,
    live = null,
    owner = "",
    liveProbe = null,
    liveEpoch = 0,
    liveAfter = 0;
  const timers = new Map(),
    eventAfter = new Map(),
    seen = new Set();
  function remember(key) {
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > 2048) seen.delete(seen.values().next().value);
    return true;
  }
  function current() {
    try {
      return account();
    } catch {
      return "";
    }
  }
  function sync() {
    const timerRows = new Map(
      rows()
        .filter(({ trigger }) => trigger.type === "timer")
        .map((row) => [row.id, row]),
    );
    const eligible = active && [...timerRows.values()].some((row) => row.enabled);
    if (eligible && !timer) {
      timer = setInterval(() => {
        void tick().catch(() => {});
      }, 1000);
      timer.unref?.();
    }
    if (!eligible && timer) {
      clearInterval(timer);
      timer = null;
    }
    for (const [id, state] of timers) {
      const row = timerRows.get(id);
      if (!row) timers.delete(id);
      else if (!row.enabled && state.last !== null) state.last = null;
    }
  }
  function checkLive() {
    if (liveProbe || now() < liveAfter) return;
    liveAfter = now() + 30000;
    const epoch = liveEpoch;
    const requestedOwner = owner;
    liveProbe = Promise.resolve()
      .then(() => getProvider().dashboardStream())
      .catch(() => null)
      .then((status) => {
        if (active && epoch === liveEpoch && current() === requestedOwner)
          live = status?.ok ? status.live === true : null;
      })
      .finally(() => {
        liveProbe = null;
        if (active && epoch === liveEpoch) void tick().catch(() => {});
      });
  }
  function state(row) {
    const signature = JSON.stringify({ ...row.trigger, nextAt: undefined });
    let value = timers.get(row.id);
    if (!value || value.signature !== signature) {
      value = {
        signature,
        remaining:
          row.trigger.weekdays || row.trigger.calendarMonths
            ? Math.max(0, row.trigger.nextAt - now())
            : row.trigger.intervalMs,
        messages: 0,
        count: 0,
        last: null,
        phase: "paused",
      };
      timers.set(row.id, value);
    }
    return value;
  }
  function selectOwner(nextOwner) {
    if (owner === nextOwner) return;
    owner = nextOwner;
    live = null;
    liveAfter = 0;
    liveEpoch++;
    for (const item of timers.values()) item.last = null;
  }
  async function tick() {
    if (!active || ticking) return;
    ticking = true;
    try {
      const nextOwner = current();
      selectOwner(nextOwner);
      const selected = rows().filter(
        (row) => row.trigger.type === "timer" && row.accountId === owner,
      );
      if (!owner) {
        for (const item of timers.values()) item.last = null;
        return;
      }
      if (selected.some((row) => row.enabled && row.trigger.onlyLive)) checkLive();
      let eligible = new Set(selected);
      for (const row of selected) {
        if (!active) return;
        if (!eligible.has(row)) continue;
        const item = state(row),
          trigger = row.trigger;
        if (!row.enabled) {
          item.last = null;
          item.phase = "paused";
          continue;
        }
        if (trigger.repeatLimit && item.count >= trigger.repeatLimit) {
          item.last = null;
          item.phase = "completed";
          continue;
        }
        if (trigger.weekdays && now() - trigger.nextAt >= 60000) {
          await advanceCalendar(row, require("./weekly-schedule")(trigger, now()));
          if (!active || current() !== nextOwner) return;
          item.messages = 0;
          continue;
        }
        if (trigger.onlyLive && (liveProbe || live !== true)) {
          item.last = null;
          item.phase = live === false && !liveProbe ? "waiting_live" : "live_unknown";
          continue;
        }
        const elapsed = item.last === null ? 0 : Math.max(0, now() - item.last);
        item.last = now();
        item.remaining =
          trigger.weekdays || trigger.calendarMonths
            ? Math.max(0, trigger.nextAt - now())
            : Math.max(0, item.remaining - elapsed);
        item.phase = "counting";
        if (item.remaining > 0) continue;
        if (item.messages < trigger.minMessages) {
          item.phase = "waiting_chat";
          continue;
        }
        const started = launch(row, null, fromEvent("timer"));
        if (started.accepted) {
          if (trigger.weekdays || trigger.calendarMonths) {
            const nextAt = trigger.weekdays
              ? require("./weekly-schedule")(trigger, now())
              : require("./calendar-schedule").future(
                  trigger.nextAt,
                  trigger.calendarMonths,
                  now(),
                  trigger.calendarDay,
                );
            await advanceCalendar(row, nextAt);
            if (!active || current() !== nextOwner) return;
            eligible = new Set(rows());
          }
          item.count++;
          item.messages = 0;
          item.remaining =
            trigger.weekdays || trigger.calendarMonths
              ? Math.max(0, row.trigger.nextAt - now())
              : trigger.intervalMs;
          item.phase = "counting";
        } else item.phase = "waiting_runner";
      }
    } finally {
      ticking = false;
    }
  }
  function chat(event) {
    if (
      !active ||
      event?.broadcaster_user_id !== current() ||
      !event.message_id ||
      !event.chatter_user_id ||
      event.chatter_user_id === event.broadcaster_user_id
    )
      return;
    const id = String(event.message_id).slice(0, 160);
    if (!remember("chat:" + id)) return;
    for (const row of rows().filter(
      (row) =>
        row.accountId === event.broadcaster_user_id && row.enabled && row.trigger.type === "timer",
    )) {
      if (row.trigger.onlyLive && live !== true) continue;
      const item = state(row);
      item.messages = Math.min(100000, item.messages + 1);
    }
    void tick().catch(() => {});
  }
  async function event(type, event, metadata) {
    if (!active || !event) return;
    const local = require("./local-automation-events").LOCAL_AUTOMATION_EVENTS.some(
      ([id]) => id === type,
    );
    if (!local && !EVENTS.some(([id]) => id === type)) return;
    const id = current(),
      target = type === "channel.raid" ? event.to_broadcaster_user_id : event.broadcaster_user_id;
    const delivery = metadata?.message_id;
    if (!id || target !== id || (!local && !delivery)) return;
    const updatesLive = type === "stream.online" || type === "stream.offline";
    if (updatesLive && !remember(`stream:${id}:${String(metadata.message_id).slice(0, 160)}`))
      return;
    const matches = rows().filter(
      (row) =>
        row.accountId === id &&
        row.enabled &&
        row.trigger.type === "event" &&
        row.trigger.event === type &&
        (!local || matchesEvent(row, type, event)),
    );
    if (matches.length && delivery) {
      const recentOnly = local || type.endsWith(".progress");
      if (
        recentOnly
          ? !remember(JSON.stringify(["delivery", id, delivery]))
          : !receipt(id, "event:" + delivery)
      )
        return;
    }
    if (updatesLive) {
      selectOwner(id);
      liveEpoch++;
      live = type === "stream.online";
      liveAfter = now() + 30000;
    }
    const context = matches.length ? fromEvent(type, event) : null;
    for (const row of matches) {
      const retryAfter = (eventAfter.get(row.id) || 0) - now();
      if (retryAfter > 0) {
        record(row, { code: "cooldown", retryMs: retryAfter });
        continue;
      }
      const resultKey = outcomeKey(row, type, event);
      if (resultKey && !receipt(id, resultKey)) {
        record(row, { code: "duplicate_outcome" });
        continue;
      }
      let accepted = false;
      try {
        accepted = launch(row, null, context).accepted;
      } finally {
        if (resultKey && !accepted) receipt(id, resultKey, true);
      }
      if (accepted) eventAfter.set(row.id, now() + row.cooldownSeconds * 1000);
    }
    await tick();
  }
  return {
    sync,
    tick,
    chat,
    event,
    setActive(value) {
      if (active === (value === true)) {
        sync();
        return;
      }
      active = value === true;
      for (const state of timers.values()) state.last = null;
      sync();
    },
    reset(id) {
      timers.delete(id);
    },
    snapshot() {
      return rows()
        .filter((row) => row.trigger.type === "timer")
        .map((row) => ({ id: row.id, ...state(row), signature: undefined, last: undefined }));
    },
    close() {
      active = false;
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
};
