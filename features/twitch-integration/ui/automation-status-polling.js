window.createAutomationStatusPolling = ({ busy, read, current, apply }) => {
  let visible = true;
  let checking = false;
  let epoch = 0;
  const invalidate = () => {
    ++epoch;
  };

  async function poll() {
    if (busy() || checking || !visible || document.hidden) return;
    checking = true;
    const revision = epoch;
    try {
      const value = await read();
      const previous = current();
      if (busy() || !visible || revision !== epoch || value.revision < previous.revision) return;
      if (JSON.stringify(value) !== JSON.stringify(previous)) apply(value);
    } catch {
      // The next visible poll can recover the status.
    } finally {
      checking = false;
    }
  }

  const timer = setInterval(poll, 2000);
  return {
    invalidate,
    present(value) {
      if (typeof value !== "boolean" || value === visible) return;
      visible = value;
      invalidate();
      if (visible) void poll();
    },
    stop() {
      clearInterval(timer);
      visible = false;
      invalidate();
    },
  };
};
