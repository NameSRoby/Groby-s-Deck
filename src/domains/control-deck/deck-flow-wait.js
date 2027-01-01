/** Arm notifications before reading and poll owners without a change feed. */
module.exports = async function waitForCondition({
  delay,
  now,
  subscribe,
  evaluate,
  timeoutMs,
  mode,
  signal,
  check,
  onWaiting,
}) {
  const deadline = now() + timeoutMs;
  let wake;
  let version = 0;
  const unsubscribe = subscribe?.(() => {
    version++;
    wake?.();
  });
  const interrupted = Symbol("interrupted");
  let resolveInterrupted;
  let stopped = false;
  const stop = () => {
    stopped = true;
    resolveInterrupted?.(interrupted);
  };
  const interruption = () =>
    new Promise((resolve) => {
      resolveInterrupted = resolve;
      if (stopped) resolve(interrupted);
    });
  const timer = subscribe ? setTimeout(stop, timeoutMs) : undefined;
  signal.addEventListener("abort", stop, { once: true });
  let sawFalse = false;
  try {
    onWaiting(deadline);
    while (true) {
      check(signal);
      const before = version;
      const matched = await Promise.race([evaluate(), interruption()]);
      check(signal);
      if (matched === interrupted) return false;
      const remaining = deadline - now();
      if (remaining < 0) return false;
      if (matched === true && (mode !== "next" || sawFalse)) return true;
      if (matched === false) sawFalse = true;
      if (!remaining) return false;

      const controller = new AbortController();
      try {
        const idle = delay(
          Math.min(version === before ? 500 : 250, remaining),
          AbortSignal.any([signal, controller.signal]),
        );
        if (version === before && unsubscribe)
          await Promise.race([idle, interruption(), new Promise((resolve) => (wake = resolve))]);
        else await Promise.race([idle, interruption()]);
        check(signal);
        if (stopped || now() >= deadline) return false;
      } finally {
        wake = undefined;
        controller.abort();
      }
    }
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    unsubscribe?.();
  }
};
