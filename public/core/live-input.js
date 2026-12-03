// Send the first adjustment promptly, then keep only the latest pending value.
// The sender can validate the original playback ID or control target.
globalThis.GrobyLiveInput = function liveInput(
  send,
  { interval = 100, onError = () => {}, merge = (_previous, next) => next } = {},
) {
  let pending;
  let timer;
  let sending = false;
  let lastSent = -Infinity;

  function schedule() {
    if (pending === undefined || sending || timer !== undefined) return;
    timer = setTimeout(flush, Math.max(0, interval - (performance.now() - lastSent)));
  }

  async function flush() {
    timer = undefined;
    sending = true;
    const value = pending;
    pending = undefined;
    lastSent = performance.now();
    try {
      await send(value);
    } catch (error) {
      onError(error, value);
    } finally {
      sending = false;
      schedule();
    }
  }

  return {
    push(value) {
      pending = pending === undefined ? value : merge(pending, value);
      schedule();
    },
    cancel() {
      pending = undefined;
      clearTimeout(timer);
      timer = undefined;
    },
    active: () => sending || pending !== undefined,
  };
};
