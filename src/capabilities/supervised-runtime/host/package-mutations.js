// One ordered queue per package. A slow package must not block unrelated IDs.
// Closing admission before draining keeps late starts out of the shutdown snapshot.
module.exports = function packageMutations(stoppingError) {
  const mutations = new Map();
  let closing = false;
  function serialize(operation) {
    return (packageId, ...args) => {
      if (closing) return Promise.resolve({ ok: false, error: stoppingError });
      const id = String(packageId || "");
      const task = (mutations.get(id) || Promise.resolve())
        .catch(() => {})
        .then(() => operation(id, ...args));
      mutations.set(id, task);
      void task
        .finally(() => {
          if (mutations.get(id) === task) mutations.delete(id);
        })
        .catch(() => {});
      return task;
    };
  }

  return {
    serialize,
    isClosing: () => closing,
    drain() {
      closing = true;
      return Promise.allSettled([...mutations.values()]);
    },
  };
};
