export function liveLightSettings({ request, path, read, accept, report, project, settled }) {
  let queue = Promise.resolve();
  let pending = 0;
  let failure = null;
  const load = () => request(path);
  const send = (state, change) => {
    const body = project(state);
    change(body);
    return request(path, { method: "POST", body: JSON.stringify(body) });
  };
  function update(change) {
    pending++;
    report("Saving…");
    const operation = queue
      .then(async () => {
        try {
          const baseline = read() || (await load());
          let value;
          try {
            value = await send(baseline, change);
          } catch (error) {
            if (!String(error.message).endsWith("_conflict")) throw error;
            value = await send(await load(), change);
          }
          accept(value);
          return null;
        } catch (error) {
          return error.message;
        }
      })
      .then((error) => {
        if (error) failure = error;
        if (--pending === 0) {
          settled(read(), failure);
          failure = null;
        }
        return error;
      });
    queue = operation.catch(() => {});
    return operation;
  }
  return { update, idle: () => queue, pending: () => pending > 0 };
}
