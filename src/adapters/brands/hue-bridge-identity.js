/** Resolve the certificate name for older fixture records that only saved an IP. */
module.exports = ({ axios, now }) => {
  const entries = new Map();
  function resolve(host) {
    const stored = entries.get(host);
    if (stored?.expires > now()) return stored.pending || Promise.resolve(stored.id);
    if (entries.size >= 256 && !entries.has(host)) entries.delete(entries.keys().next().value);
    const entry = { id: "", expires: now() + 5000 };
    entry.pending = Promise.resolve()
      .then(() =>
        axios?.get?.(`http://${host}/api/config`, {
          timeout: 500,
          maxRedirects: 0,
          proxy: false,
        }),
      )
      .then(({ data } = {}) => {
        const id = String(data?.bridgeid || "").trim();
        if (/^[a-f\d]{16}$/i.test(id)) entry.id = id.toLowerCase();
        return entry.id;
      })
      .catch(() => "")
      .finally(() => {
        entry.pending = null;
        entry.expires = now() + (entry.id ? 1800000 : 5000);
      });
    entries.set(host, entry);
    return entry.pending;
  }
  return {
    resolve,
    cached: (host) => entries.get(host)?.id,
    clear: () => entries.clear(),
    retain(hosts) {
      for (const host of entries.keys()) if (!hosts.has(host)) entries.delete(host);
    },
  };
};
