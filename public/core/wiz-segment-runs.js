// WiZ's local custom scene packet accepts up to twelve adjacent color runs.
((root, factory) => {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GrobyWizSegmentRuns = factory();
})(globalThis, () => {
  const maximum = 12;
  const channels = ["r", "g", "b"];
  const fields = [...channels, "dimming"];
  const light = (zone, key) => (zone[key] * zone.dimming) / 100;
  function mergeCost(left, right) {
    const weight = (left.width * right.width) / (left.width + right.width);
    let difference = 0;
    for (const key of channels) difference += (light(left, key) - light(right, key)) ** 2;
    return weight * difference + Math.max(left.priority, right.priority) * 200000;
  }
  function pack(zones) {
    const runs = [];
    for (const zone of zones) {
      const last = runs.at(-1);
      if (last && fields.every((key) => last[key] === zone[key])) {
        last.width += zone.width;
        last.priority = Math.max(last.priority, zone.priority || 0);
      } else runs.push({ ...zone, priority: zone.priority || 0 });
    }
    const costs =
      runs.length > maximum
        ? runs.slice(1).map((right, index) => mergeCost(runs[index], right))
        : [];
    while (runs.length > maximum) {
      let nearest = 0;
      for (let i = 1; i < costs.length; i++) if (costs[i] < costs[nearest]) nearest = i;
      const left = runs[nearest];
      const right = runs[nearest + 1];
      const width = left.width + right.width;
      const mean = (a, b) => (a * left.width + b * right.width) / width;
      const dimming = Math.round(mean(left.dimming, right.dimming));
      const rgb = Object.fromEntries(
        channels.map((key) => [
          key,
          dimming
            ? Math.min(255, Math.round((100 * mean(light(left, key), light(right, key))) / dimming))
            : 0,
        ]),
      );
      const merged = {
        ...rgb,
        dimming,
        width,
        priority: Math.max(left.priority, right.priority),
      };
      runs.splice(nearest, 2, merged);
      costs.splice(nearest, 1);
      if (nearest > 0) costs[nearest - 1] = mergeCost(runs[nearest - 1], merged);
      if (nearest < costs.length) costs[nearest] = mergeCost(merged, runs[nearest + 1]);
    }
    if (runs.length === 1 && runs[0].width > 1) {
      runs[0].width--;
      runs.push({ ...runs[0], width: 1 });
    }
    return runs.map(({ priority, ...zone }) => zone);
  }
  return { maximum, pack };
});
