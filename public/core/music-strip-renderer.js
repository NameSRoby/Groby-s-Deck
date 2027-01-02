/* Shared visualization for addressable strip zones. */
(() => {
  function draw(row, zones) {
    const surface = row?.querySelector("[data-strip-surface]");
    if (!surface) return;
    surface.hidden = !zones?.length;
    if (!zones?.length) return;
    const total = zones.reduce((sum, zone) => sum + zone[4], 0);
    let start = 0;
    const bands = zones.map(([red, green, blue, dimming, width]) => {
      const gain = Math.sqrt(dimming / 100);
      const color = `rgb(${[red, green, blue].map((value) => Math.round(value * gain)).join(" ")})`;
      const from = (start * 100) / total;
      start += width;
      return `${color} ${from}% ${(start * 100) / total}%`;
    });
    surface.style.background =
      bands.length === 1
        ? bands[0].split(")")[0] + ")"
        : `linear-gradient(90deg, ${bands.join(",")})`;
  }
  globalThis.RaveLinkMusicStripRenderer = Object.freeze({ draw });
})();
