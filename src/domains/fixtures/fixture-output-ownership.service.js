/** Server-owned fixture leases. No audio code, credentials, polling or global
 * timer on import. Read/write/restore are injected server adapters, all serialized
 * through one fixture lane. See docs/DEVELOPMENT.md#fixture-output-ownership.
 */
const crypto = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");
const sameTarget = require("./fixture-output-target");
const createQueue = require("./fixture-output-queue");
const normalizeState = require("./fixture-output-state");
const fault = (code) => Object.assign(new Error(code), { code });
const outputPriority = Object.freeze({ identify: -10, ambient: 0, music: 10, effect: 20 });
const pendingTakeover = Symbol("pendingTakeover");

module.exports = function createFixtureOutputOwnership({
  readState,
  writeState,
  restoreState,
  isEligible,
  now = () => performance.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  playbackPriority = () => "program",
  maximum = 128,
  timeoutMs = 2000,
} = {}) {
  if ([readState, writeState, restoreState, isEligible].some((fn) => typeof fn !== "function"))
    throw fault("fixture_output_dependencies_required");
  const queue = createQueue({ maximum, timeoutMs }),
    slots = new Map(),
    tokens = new Map();
  const playback = require("./fixture-playback-order")(playbackPriority, fault);
  let timer = null,
    closed = false,
    shutdownPromise = null,
    lastFault = null;
  function report(error, id) {
    lastFault = { fixtureId: id, code: error?.code || "fixture_output_failed" };
  }
  function fixtureId(id) {
    if (typeof id !== "string" || !id || id.length > 256 || !isEligible(id))
      throw fault("fixture_not_eligible");
    return id;
  }
  function duration(ttl) {
    if (!Number.isInteger(ttl) || ttl < 250 || ttl > 60000)
      throw fault("invalid_fixture_lease_duration");
    return ttl;
  }
  function current(slot, excluded) {
    return (
      [...slot.layers.values()]
        .filter(
          (l) => l !== excluded && l.key !== pendingTakeover && l.ready && l.expiresAt > now(),
        )
        .sort((a, b) => outputPriority[b.kind] - outputPriority[a.kind])[0] || null
    );
  }
  function slotFor(id) {
    let slot = slots.get(id);
    if (!slot) {
      if (slots.size >= maximum) throw fault("fixture_lease_limit");
      slot = {
        id,
        layers: new Map(),
        baseline: null,
        capture: null,
        manual: null,
        manualFallback: null,
        manualRevision: 0,
        generation: 0,
        delivered: null,
        deliveredAt: -Infinity,
      };
      slots.set(id, slot);
    }
    return slot;
  }
  function drop(slot, lease) {
    slot.layers.get(lease.key) === lease && slot.layers.delete(lease.key);
    tokens.delete(lease.token);
  }
  function recordTakeover(slot) {
    const callbacks = [...slot.layers.values()]
      .filter((lease) => lease.ready && lease.expiresAt > now() && lease.onTakeover)
      .map((lease) => lease.onTakeover);
    return () => {
      for (const callback of callbacks) {
        queueMicrotask(() => {
          try {
            Promise.resolve(callback()).catch(() => {});
          } catch {}
        });
      }
    };
  }
  function cleanup(slot, generation) {
    if (!slot.layers.size && slot.generation === generation && slots.get(slot.id) === slot)
      slots.delete(slot.id);
  }
  function schedule() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (closed) return;
    const deadlines = [...tokens.values()].filter((l) => l.ready).map((l) => l.expiresAt);
    if (!deadlines.length) return;
    timer = setTimer(
      () => {
        timer = null;
        void expire().catch((error) => report(error, ""));
      },
      Math.max(0, Math.min(...deadlines) - now()),
    );
    timer?.unref?.();
  }
  function tokenLease(token) {
    const lease = tokens.get(token);
    if (!lease || !lease.ready || lease.expiresAt <= now() || !isEligible(lease.slot.id))
      throw fault("fixture_lease_expired_or_replaced");
    return lease;
  }
  function receipt(value) {
    if (!value || value.sent !== 1 || value.failed > 0) throw fault("fixture_delivery_unconfirmed");
    const result = { sent: 1, failed: 0, dryRun: value.dryRun === true };
    // Preserve the existing command-preview contract without passing through
    // arbitrary adapter metadata (URLs, target objects or credentials).
    const command = value.command;
    if (
      command?.method === "setPilot" &&
      typeof command.params?.state === "boolean" &&
      !command.params.elm
    ) {
      const { state, ...fields } = command.params;
      const { on, ...native } = normalizeState({ ...fields, on: state });
      result.command = { method: "setPilot", params: { state: on, ...native } };
    } else if (command?.method === "PUT" && command.resource === "light-state") {
      result.command = {
        method: "PUT",
        resource: "light-state",
        body: normalizeState(command.body),
      };
    }
    return result;
  }
  function captureBaseline(slot) {
    if (slot.baseline) return Promise.resolve(slot.baseline);
    if (slot.capture) return slot.capture;
    let capture;
    capture = Promise.resolve(slot.manual)
      .catch(() => {})
      .then(() =>
        queue.submit(
          slot.id,
          () => readState(slot.id),
          () =>
            slots.get(slot.id) === slot &&
            slot.capture === capture &&
            slot.layers.size > 0 &&
            isEligible(slot.id),
        ),
      )
      .then((result) => {
        if (result?.suppressed || result?.ok !== true) throw fault("fixture_baseline_unavailable");
        const state = normalizeState(result.state, true);
        if (slots.get(slot.id) !== slot || slot.capture !== capture || !slot.layers.size)
          throw fault("fixture_capture_superseded");
        slot.baseline = state;
        return state;
      });
    slot.capture = capture;
    return capture;
  }
  async function acquire({
    fixtureId: id,
    owner,
    kind,
    ttlMs = 5000,
    replaceToken,
    playbackOrder,
    passive,
    confirmTakeover,
    onTakeover,
  } = {}) {
    if (closed) throw fault("fixture_output_closed");
    fixtureId(id);
    duration(ttlMs);
    if (
      typeof owner !== "string" ||
      !/^[a-zA-Z0-9._:-]{1,96}$/.test(owner) ||
      !Object.hasOwn(outputPriority, kind)
    )
      throw fault("invalid_fixture_owner");
    const occupied = slots.get(id)?.layers.size;
    if (kind === "identify" && occupied) throw fault("fixture_already_owned");
    const takesOver = playback.claim(id, playbackOrder, passive, occupied);
    const slot = slotFor(id),
      previous = slot.layers.get(kind);
    const startingState = current(slot)?.latest?.state;
    if (replaceToken && previous?.token !== replaceToken)
      throw fault("fixture_lease_replacement_stale");
    if (
      !takesOver &&
      previous &&
      previous.expiresAt > now() &&
      (!replaceToken || previous.owner !== owner)
    )
      throw fault("fixture_already_owned");
    const trial = confirmTakeover === true && takesOver && slot.layers.size > 0;
    const displaced = takesOver && !trial ? recordTakeover(slot) : null;
    if (takesOver && !trial) {
      for (const layer of slot.layers.values()) drop(slot, layer);
    } else {
      const replaced = trial ? slot.layers.get(pendingTakeover) : previous;
      replaced && drop(slot, replaced);
    }
    const lease = {
      token: crypto.randomUUID(),
      slot,
      owner,
      kind,
      key: trial ? pendingTakeover : kind,
      ttlMs,
      expiresAt: Infinity,
      ready: false,
      latest: null,
      onTakeover: typeof onTakeover === "function" ? onTakeover : null,
    };
    slot.layers.set(lease.key, lease);
    tokens.set(lease.token, lease);
    slot.generation++;
    try {
      const baseline = await captureBaseline(slot);
      if (closed || tokens.get(lease.token) !== lease || !isEligible(id))
        throw fault("fixture_capture_superseded");
      lease.ready = true;
      lease.expiresAt = now() + ttlMs;
      schedule();
      displaced?.();
      return {
        token: lease.token,
        baseline: structuredClone(baseline),
        startingState: structuredClone({ ...baseline, ...startingState }),
      };
    } catch (error) {
      drop(slot, lease);
      cleanup(slot, slot.generation);
      schedule();
      throw error;
    }
  }
  // Trusted Core callers share an owner namespace for temporary programs. Reserve
  // replacement synchronously, including while the first baseline read is pending.
  // This is not an HTTP/feature capability: external callers must use token-bound
  // acquire instead. A different owner can never be replaced through this method.
  function replaceOwned(input = {}) {
    const previous = slots.get(input.fixtureId)?.layers.get(input.kind);
    if (previous && previous.owner !== input.owner && input.playbackOrder === undefined)
      return Promise.reject(fault("fixture_already_owned"));
    return acquire({ ...input, replaceToken: previous?.token });
  }
  function fresh(lease) {
    return (
      !lease.restoring &&
      lease.latest &&
      (lease.kind !== "music" || now() - lease.latest.sampledAt <= 250)
    );
  }
  async function deliver(slot, state, { restore = false, realtime = false } = {}) {
    try {
      const target = structuredClone(state);
      const result = receipt(
        await (restore
          ? restoreState(slot.id, target)
          : writeState(slot.id, target, {
              realtime,
              previousOn:
                realtime && now() - slot.deliveredAt < 500 ? slot.delivered?.on : undefined,
            })),
      );
      slot.delivered = structuredClone(state);
      slot.deliveredAt = now();
      return result;
    } catch (error) {
      // An unconfirmed write may have reached the device. Never deduplicate
      // against a target whose physical delivery is uncertain.
      slot.delivered = null;
      throw error;
    }
  }
  async function write(
    token,
    state,
    { sampledAt, holdUnchanged = false, realtime = false, exactFrames = false } = {},
  ) {
    if (closed) throw fault("fixture_output_closed");
    const lease = tokenLease(token),
      slot = lease.slot;
    const value = normalizeState(state);
    if (
      lease.kind === "music" &&
      (!Number.isFinite(sampledAt) || now() - sampledAt > 250 || sampledAt - now() > 20)
    )
      throw fault("stale_music_intent");
    lease.latest = { state: value, sampledAt, realtime: realtime === true };
    lease.expiresAt = now() + lease.ttlMs;
    schedule();
    const trial = lease.key === pendingTakeover;
    if (!trial && current(slot) !== lease) return { sent: 0, failed: 0, suspended: true };
    if (!trial && slot.layers.get(pendingTakeover)?.activating)
      return { sent: 0, failed: 0, held: true };
    lease.activating = trial;
    const ownsLane = () =>
      !closed &&
      slots.get(slot.id) === slot &&
      tokens.get(token) === lease &&
      lease.expiresAt > now() &&
      (trial ? slot.layers.get(pendingTakeover) === lease : current(slot) === lease) &&
      isEligible(slot.id);
    const result = await queue.submit(
      slot.id,
      async () => {
        if (!fresh(lease)) return { suppressed: true };
        const unchanged =
          !trial &&
          holdUnchanged &&
          (exactFrames
            ? isDeepStrictEqual(slot.delivered, lease.latest.state)
            : sameTarget(slot.delivered, lease.latest.state));
        // Renew the fresh intent/lease above even while holding the target.
        // Entertainment still needs occasional packets to keep its stream alive.
        const keepalive = lease.latest.state.__entertainment || lease.latest.state.__addressable;
        if (unchanged && (!keepalive || now() - slot.deliveredAt < 1000)) return { held: true };
        const reply = await deliver(slot, lease.latest.state, lease.latest);
        if (trial && !ownsLane()) return { suppressed: true };
        trial && commitTakeover(slot, lease);
        return { ...reply, refreshed: unchanged };
      },
      ownsLane,
    );
    if (result?.held) return { sent: 0, failed: 0, held: true };
    return result?.suppressed
      ? { sent: 0, failed: 0, suppressed: true }
      : holdUnchanged
        ? { ...receipt(result), refreshed: result.refreshed === true }
        : receipt(result);
  }
  function commitTakeover(slot, lease) {
    slot.layers.delete(pendingTakeover);
    const displaced = recordTakeover(slot);
    for (const layer of slot.layers.values()) drop(slot, layer);
    lease.key = lease.kind;
    lease.activating = false;
    slot.layers.set(lease.key, lease);
    slot.generation++;
    schedule();
    displaced();
  }
  async function settle(slot, generation) {
    if (slot.layers.get(pendingTakeover)?.activating)
      return { sent: 0, failed: 0, suppressed: true };
    try {
      const result = await queue.submit(
        slot.id,
        async () => {
          const top = current(slot);
          if (top && fresh(top)) return deliver(slot, top.latest.state, top.latest);
          if (!slot.baseline) return { suppressed: true };
          return deliver(slot, slot.baseline, { restore: true });
        },
        () => slots.get(slot.id) === slot && slot.generation === generation && isEligible(slot.id),
      );
      return result?.suppressed ? { sent: 0, failed: 0, suppressed: true } : result;
    } catch (error) {
      report(error, slot.id);
      return { sent: 0, failed: 1, code: error.code || "fixture_restore_failed" };
    } finally {
      cleanup(slot, generation);
    }
  }
  async function release(token, { restore = true } = {}) {
    const lease = tokens.get(token);
    if (!lease) return { sent: 0, failed: 0, suppressed: true };
    const slot = lease.slot,
      wasTop = current(slot) === lease || lease.kind === "effect";
    drop(slot, lease);
    const generation = ++slot.generation;
    schedule();
    if (!wasTop && slot.layers.size) return { sent: 0, failed: 0, suppressed: true };
    if (!restore && slot.layers.size) return settle(slot, generation);
    if (!restore) {
      cleanup(slot, generation);
      return { sent: 0, failed: 0, held: true };
    }
    if (!slot.baseline) {
      cleanup(slot, generation);
      return { sent: 0, failed: 0, suppressed: true };
    }
    return settle(slot, generation);
  }
  async function animateReturn(
    owner,
    { fadeMs = 0, style = 1, fixtureOrder = [], maxHz = 16 } = {},
  ) {
    if (!Number.isInteger(fadeMs) || fadeMs < 0 || fadeMs > 4000 || ![1, 2, 4].includes(style))
      throw fault("invalid_fixture_return_animation");
    if (
      !Array.isArray(fixtureOrder) ||
      fixtureOrder.length > 128 ||
      fixtureOrder.some((id) => typeof id !== "string" || id.length > 256)
    )
      throw fault("invalid_fixture_return_animation");
    if (!Number.isFinite(maxHz) || maxHz < 1 || maxHz > 16)
      throw fault("invalid_fixture_return_animation");
    if (!fadeMs || closed) return;
    const rows = [...tokens.values()].filter(
      (lease) => lease.owner === owner && lease.latest && current(lease.slot) === lease,
    );
    rows.sort((a, b) => fixtureOrder.indexOf(a.slot.id) - fixtureOrder.indexOf(b.slot.id));
    if (!rows.length) return;
    const failures = [];
    const hueCount = rows.filter((lease) => "bri" in lease.slot.baseline).length;
    const rate = Math.min(maxHz, hueCount ? 8 / hueCount : 16);
    const steps = Math.floor((fadeMs * rate) / 1000);
    if (steps < 2) return; // Too few paced samples: exact restoration is clearer.
    const { interpolate } = require("./fixture-output-transition");
    const starts = new Map(rows.map((lease) => [lease.token, structuredClone(lease.latest.state)]));
    rows.forEach((lease) => {
      lease.restoring = true;
    });
    const began = now();
    for (let step = 1; step <= steps && !closed; step++) {
      if (!rows.some((lease) => tokens.get(lease.token) === lease && current(lease.slot) === lease))
        break;
      // Restoration is server choreography, not fabricated fresh audio. Leases
      // remain fenced by token/current owner and bounded by the normal TTL.
      rows.forEach((lease) => {
        if (tokens.get(lease.token) === lease) lease.expiresAt = now() + lease.ttlMs;
      });
      schedule();
      await new Promise((resolve) => setTimeout(resolve, fadeMs / steps));
      const progress = Math.min(1, Math.max(step / steps, (now() - began) / fadeMs));
      if (progress >= 1 || closed) break;
      await Promise.all(
        rows.map(async (lease, index) => {
          const slot = lease.slot;
          const eligible = () =>
            !closed &&
            tokens.get(lease.token) === lease &&
            current(slot) === lease &&
            isEligible(slot.id);
          if (!eligible()) return;
          try {
            await queue.submit(
              slot.id,
              async () => {
                // A lower live music layer can move throughout an effect's ending.
                // Return toward its current fresh intent; otherwise the true baseline.
                const lower = current(slot, lease);
                const target = lower && fresh(lower) ? lower.latest.state : slot.baseline;
                const position = rows.length > 1 ? index / (rows.length - 1) : 0.5;
                const offset =
                  style === 2
                    ? 0.35 * position
                    : style === 4
                      ? 0.35 * Math.abs(position * 2 - 1)
                      : 0;
                const t = Math.max(0, (progress - offset) / (1 - offset));
                return deliver(slot, interpolate(starts.get(lease.token), target, t));
              },
              eligible,
            );
          } catch (error) {
            report(error, slot.id);
            failures.push({ sent: 0, failed: 1, code: error.code || "fixture_return_failed" });
          }
        }),
      );
    }
    return failures;
  }
  async function releaseOwner(owner, animation, beforeRestore) {
    const animationFailures = await animateReturn(owner, animation);
    await beforeRestore?.();
    const affected = new Set();
    for (const lease of [...tokens.values()])
      if (lease.owner === owner) {
        drop(lease.slot, lease);
        lease.slot.generation++;
        affected.add(lease.slot);
      }
    schedule();
    return [
      ...(animationFailures || []),
      ...(await Promise.all([...affected].map((slot) => settle(slot, slot.generation)))),
    ];
  }
  async function expire() {
    const affected = new Set();
    for (const lease of [...tokens.values()].filter(
      (item) => item.ready && item.expiresAt <= now(),
    )) {
      drop(lease.slot, lease);
      lease.slot.generation++;
      affected.add(lease.slot);
    }
    schedule();
    return Promise.all([...affected].map((slot) => settle(slot, slot.generation)));
  }
  function manualWrite(id, state) {
    const value = normalizeState(state);
    return manualOperation(id, (slot) => deliver(slot, value));
  }
  async function manualOperation(id, execute) {
    if (closed) throw fault("fixture_output_closed");
    fixtureId(id);
    playback.fence(id);
    const slot = slotFor(id);
    const displaced = recordTakeover(slot);
    for (const lease of slot.layers.values()) tokens.delete(lease.token);
    slot.layers.clear();
    slot.manualFallback ??= slot.baseline;
    slot.baseline = null;
    slot.capture = null;
    slot.generation++;
    const revision = ++slot.manualRevision;
    schedule();
    const isCurrent = () =>
      slots.get(id) === slot && slot.manualRevision === revision && isEligible(id);
    let running = false;
    const cleanupManual = () => {
      if (slot.manualRevision === revision) cleanup(slot, slot.generation);
    };
    const operation = queue
      .submit(
        id,
        async () => {
          running = true;
          try {
            const result = receipt(await execute(slot));
            slot.manualFallback = null;
            if (result.sent > 0 && result.failed === 0) displaced();
            return result;
          } catch (error) {
            if (isCurrent() && slot.manualFallback) {
              const baseline = slot.manualFallback;
              slot.manualFallback = null;
              try {
                await deliver(slot, baseline, { restore: true });
              } catch (restoreError) {
                report(restoreError, id);
              }
            }
            throw error;
          } finally {
            running = false;
            cleanupManual();
          }
        },
        isCurrent,
      )
      .then((result) => (result?.suppressed ? { sent: 0, failed: 0, suppressed: true } : result));
    slot.manual = operation;
    try {
      return await operation;
    } finally {
      if (!running) cleanupManual();
    }
  }
  function removeFixture(id) {
    playback.fence(id);
    const slot = slots.get(id);
    if (!slot) return;
    for (const lease of slot.layers.values()) tokens.delete(lease.token);
    slots.delete(id);
    schedule();
  }
  function closeAdmission() {
    closed = true;
    if (timer !== null) clearTimer(timer);
    timer = null;
  }
  function shutdown() {
    if (shutdownPromise) return shutdownPromise;
    closeAdmission();
    const affected = [...slots.values()];
    tokens.clear();
    for (const slot of affected) {
      slot.layers.clear();
      slot.generation++;
    }
    shutdownPromise = Promise.all(affected.map((slot) => settle(slot, slot.generation)));
    return shutdownPromise;
  }
  return Object.freeze({
    beginPlayback: playback.begin,
    usesLatestPlayback: playback.usesLatest,
    acquire,
    replaceOwned,
    write,
    release,
    releaseOwner,
    manualWrite,
    manualOperation,
    removeFixture,
    expire,
    shutdown,
    closeAdmission,
    has: (token) => {
      try {
        tokenLease(token);
        return true;
      } catch {
        return false;
      }
    },
    snapshot: () => ({
      closed,
      fixtures: [...slots.values()].map((slot) => ({
        fixtureId: slot.id,
        owners: [...slot.layers.values()].map((l) => ({
          owner: l.owner,
          kind: l.kind,
          ready: l.ready,
          expiresInMs: l.ready ? Math.max(0, l.expiresAt - now()) : null,
        })),
        activeOwner: current(slot)?.owner || null,
      })),
      queue: queue.snapshot(),
      lastFault: structuredClone(lastFault),
    }),
  });
};
