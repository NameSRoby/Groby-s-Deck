/** Bounded follower checks; no raid-size heuristics and no per-person timers. */
module.exports = ({ store, getProvider, now = Date.now }) => {
  const checks = new Map(),
    pendingChecks = new Map();
  let cursor = 0,
    cleaned = 0,
    revision = 0,
    detail = "Waiting for the next live presence sample.";
  const owner = () => getProvider().status().userId;
  async function eligible(login, id, subscribed = false, currentSample) {
    const account = owner(),
      version = revision,
      key = account + ":" + login,
      cached = checks.get(key);
    if (!account || store.tracking(account) === "off") return false;
    let followed;
    if (cached && cached.until > now()) followed = cached.followed;
    else {
      let request = pendingChecks.get(key);
      if (!request) {
        if (pendingChecks.size >= 4) return false;
        request = Promise.resolve().then(() =>
          getProvider().followAge({ login, ...(id ? { userId: id } : {}) }),
        );
        pendingChecks.set(key, request);
      }
      let result;
      try {
        result = await request;
      } finally {
        if (pendingChecks.get(key) === request) pendingChecks.delete(key);
      }
      if (
        !result?.ok ||
        owner() !== account ||
        revision !== version ||
        (currentSample && !currentSample())
      )
        return false;
      followed = !!result.followedAt;
      // The confirmed unfollow removes the record once, before caching the result.
      if (!followed) store.forget(account, login, Boolean(currentSample));
      checks.set(key, { followed, until: now() + 1800000 });
      while (checks.size > 4096) checks.delete(checks.keys().next().value);
    }
    if (!followed) return false;
    return (
      store.tracking(account) === "followers" ||
      subscribed ||
      store.peek(account, login)?.everSubscribed === true
    );
  }
  function maintenance() {
    if (owner() && store.tracking(owner()) !== "off" && now() >= cleaned) {
      store.prune(owner(), now());
      store.flush();
      cleaned = now() + 86400000;
    }
  }
  function* logins(users) {
    for (const row of users) yield row.login;
  }
  function* newcomers(users, known, start) {
    for (let i = 0; i < users.length; i++) {
      const row = users[(start + i) % users.length];
      if (!known.has(row.login)) yield row;
    }
  }
  function* inPriorityOrder(users, known, start) {
    if (known.size) for (const row of users) if (known.has(row.login)) yield row;
    yield* newcomers(users, known, start);
  }
  return {
    maintenance,
    revision: () => revision,
    async sample(users, current = () => true, credit) {
      const account = owner(),
        mode = store.tracking(account),
        subscribers = new Set();
      if (mode === "off") return subscribers;
      const version = revision;
      const active = () => version === revision && current() && owner() === account;
      const historicalSubscribers = store.subscribedLogins(account, logins(users));
      const start = cursor < users.length ? cursor : 0;
      cursor = users.length ? (start + 200) % users.length : 0;
      if (getProvider().status().scopes.includes("channel:read:subscriptions")) {
        const pending = [];
        for (const row of newcomers(users, historicalSubscribers, start)) {
          pending.push(row);
          if (pending.length === 200) break;
        }
        for (let offset = 0; offset < pending.length; offset += 100) {
          const batch = pending
            .slice(offset, offset + 100)
            .map((row) => row.id)
            .filter((id) => /^\d{1,80}$/.test(id));
          if (!active()) return new Set();
          if (!batch.length) continue;
          const result = await getProvider().subscriberStatus({ userIds: batch });
          if (result?.ok) result.ids.forEach((id) => subscribers.add(id));
        }
      }
      let budget = 200;
      const accepted = new Set(),
        subscribedLogins = new Set();
      try {
        for (const row of inPriorityOrder(users, historicalSubscribers, start)) {
          const subscribed = subscribers.has(row.id) || historicalSubscribers.has(row.login);
          if (mode === "subscribed-followers" && !subscribed) continue;
          const cached = checks.get(account + ":" + row.login);
          if ((!cached || cached.until <= now()) && budget-- <= 0) continue;
          if (!active()) break;
          if ((await eligible(row.login, row.id, subscribed, active)) && active()) {
            if (subscribed) subscribedLogins.add(row.login);
            accepted.add(row.login);
          }
        }
        if (active()) {
          store.touchMany(account, accepted, now(), subscribedLogins);
          credit?.(accepted);
        }
      } finally {
        store.flush();
      }
      detail =
        accepted.size +
        " eligible people in the latest sample. Follower checks are cached for 30 minutes; new checks are limited to 200 per sample.";
      return accepted;
    },
    eligible,
    observeChat(event) {
      if (!event.badges?.some((row) => ["subscriber", "founder"].includes(row.set_id))) return;
      const account = owner(),
        version = revision,
        login = event.chatter_user_login;
      if (event.broadcaster_user_id !== account || !/^[a-z0-9_]{1,25}$/i.test(login || "")) return;
      void eligible(login.toLowerCase(), event.chatter_user_id, true)
        .then((allowed) => {
          if (allowed && owner() === account && version === revision) {
            store.touch(account, login.toLowerCase(), now(), true);
            store.flush();
          }
        })
        .catch(() => {});
    },
    observeEvent(type, event) {
      if (!["channel.subscribe", "channel.subscription.message"].includes(type)) return;
      this.observeChat({
        broadcaster_user_id: event?.broadcaster_user_id,
        chatter_user_login: event?.user_login,
        chatter_user_id: event?.user_id,
        badges: [{ set_id: "subscriber" }],
      });
    },
    settings(input = {}) {
      const account = owner();
      if (!account) throw Error("Connect Twitch first.");
      if (input.mode !== undefined && input.mode !== store.tracking(account)) {
        store.tracking(account, input.mode);
        revision++;
        if (input.mode === "subscribed-followers") {
          store.dropUnsubscribed(account);
          store.flush();
        }
        checks.clear();
      }
      maintenance();
      return {
        ok: true,
        mode: store.tracking(account),
        retentionMonths: null,
        storage: store.storageBudget(input.storageLimitBytes),
        tracked: store.count(account),
        detail:
          store.tracking(account) === "off"
            ? "Tracking is off. Existing records are kept."
            : detail,
      };
    },
  };
};
