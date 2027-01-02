const path = require("node:path").win32;
const { createHash } = require("node:crypto");
const key = (id) => createHash("sha256").update(id).digest("hex");
function catalogRows(catalog, provider, hostPid) {
  const processes = new Map(catalog.processes.map((p) => [p.pid, p]));
  const embedded = ["youtube", "soundcloud"].includes(provider);
  const rows = new Map();
  for (const source of catalog.sources) {
    if (!source.active || source.kind !== "application") continue;
    const child = processes.get(source.pid);
    if (!child || !child.image || source.id !== "process:" + child.pid + ":" + child.created)
      continue;
    let automatic = false;
    const image = path.normalize(child.image).toLowerCase();
    for (let node = child, i = 0; node && i < 32; i++) {
      if (embedded) {
        if (hostPid && node.parent === hostPid && path.basename(image) === "msedgewebview2.exe") {
          automatic = true;
          break;
        }
      } else if (path.parse(node.image).name.toLowerCase() === provider) {
        // Only accept helpers within the same application, with a verified parent chain.
        const root = path.dirname(path.normalize(node.image).toLowerCase());
        automatic =
          node === child ||
          Boolean(child.package && child.package === node.package) ||
          (path.isAbsolute(root) &&
            root !== path.parse(root).root &&
            image.startsWith(root + "\\"));
        break;
      }
      const parent = processes.get(node.parent);
      if (!parent || !parent.image || BigInt(parent.created) > BigInt(node.created)) break;
      node = parent;
    }
    rows.set(source.id, {
      id: source.id,
      key: key(source.id),
      label: path.basename(child.image) + " · " + child.pid,
      automatic,
    });
  }
  return [...rows.values()];
}
function resolve(rows, choice) {
  const matches = rows.filter((r) => (choice ? r.key === choice : r.automatic));
  return matches.length === 1 ? matches[0] : null;
}
module.exports = { catalogRows, resolve };
