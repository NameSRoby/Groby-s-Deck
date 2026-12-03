// WiZ's local custom scene packet accepts up to twelve adjacent color runs.
((root, factory) => {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GrobyWizSegmentRuns = factory();
})(globalThis, () => {
  const maximum = 12;
  const fields = ["r", "g", "b", "dimming"];
  function pack(zones) {
    const runs = [];
    for (const zone of zones) {
      const last = runs.at(-1);
      if (last && fields.every((key) => last[key] === zone[key])) {
        last.width += zone.width;
        last.priority = Math.max(last.priority, zone.priority || 0);
      } else runs.push({ ...zone, priority: zone.priority || 0 });
    }
    const light = (zone, key) => (zone[key] * zone.dimming) / 100;
    while (runs.length > maximum) {
      let nearest = 0;
      let error = Infinity;
      for (let i = 0; i < runs.length - 1; i++) {
        const [left, right] = [runs[i], runs[i + 1]];
        const weight = (left.width * right.width) / (left.width + right.width);
        const difference = fields
          .slice(0, 3)
          .reduce((sum, key) => sum + (light(left, key) - light(right, key)) ** 2, 0);
        const cost = weight * difference + Math.max(left.priority, right.priority) * 200000;
        if (cost < error) {
          error = cost;
          nearest = i;
        }
      }
      const [left, right] = runs.slice(nearest, nearest + 2);
      const width = left.width + right.width;
      const mean = (a, b) => (a * left.width + b * right.width) / width;
      const dimming = Math.round(mean(left.dimming, right.dimming));
      const rgb = Object.fromEntries(
        fields
          .slice(0, 3)
          .map((key) => [
            key,
            dimming
              ? Math.min(
                  255,
                  Math.round((100 * mean(light(left, key), light(right, key))) / dimming),
                )
              : 0,
          ]),
      );
      runs.splice(nearest, 2, {
        ...rgb,
        dimming,
        width,
        priority: Math.max(left.priority, right.priority),
      });
    }
    if (runs.length === 1 && runs[0].width > 1) {
      runs[0].width--;
      runs.push({ ...runs[0], width: 1 });
    }
    return runs.map(({ priority, ...zone }) => zone);
  }
  return { maximum, pack };
});
