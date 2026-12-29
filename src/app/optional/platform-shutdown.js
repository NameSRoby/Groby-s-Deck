// Close in dependency order. A failed provider must never strand a worker.
module.exports = function platformShutdown(...hooks) {
  let pending;
  async function drain() {
    const errors = [];
    let result;
    for (const stop of hooks) {
      try {
        result = await stop();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length)
      throw new AggregateError(errors, errors.map((error) => error?.message || error).join(", "));
    return result;
  }
  function shutdown() {
    // Publish the promise before invoking even a synchronous stop hook.
    return (pending ??= Promise.resolve().then(drain));
  }
  shutdown.started = () => !!pending;
  return shutdown;
};
