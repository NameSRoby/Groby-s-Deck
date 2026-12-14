/** Durations of personal tracks before each request and after the last one.
 * Never send personal track identities to Song Request. A missing duration
 * invalidates estimates only from that gap onward. */
module.exports = function queueTiming(items, identify, complete = true) {
  const queueOrder = [],
    queueGapsMs = [0];
  for (const item of items) {
    const id = identify(item);
    if (id) {
      queueOrder.push(id);
      queueGapsMs.push(0);
    } else {
      const ms = item.durationMs;
      const i = queueOrder.length;
      queueGapsMs[i] =
        queueGapsMs[i] !== null && Number.isFinite(ms) && ms > 0 && ms <= 86400000
          ? queueGapsMs[i] + ms
          : null;
    }
  }
  if (!complete) queueGapsMs[queueOrder.length] = null;
  return {
    queueOrder,
    queueGapsMs,
    queueTimingComplete: complete && items.length === queueOrder.length,
  };
};
