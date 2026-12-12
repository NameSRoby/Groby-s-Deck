const effects = [
  [1, "Ocean"],
  [4, "Party"],
  [5, "Fireplace"],
  [7, "Forest"],
  [23, "Deep Dive"],
  [27, "Christmas"],
  [29, "Candlelight"],
  [30, "Golden White"],
];

module.exports = ({ sendState, probeDevice }) => ({
  listNativeEffects: () => ({
    effects: effects.map(([value, name]) => ({ value, name, speed: true, brightness: true })),
  }),
  async startNativeEffect(fixture, sceneId, { speed, brightness }) {
    const sent = await sendState([fixture], {
      on: true,
      sceneId,
      speed: Math.max(20, speed),
      dimming: brightness,
    });
    if (sent.dryRun || sent.failed) return sent;
    const pilot = await probeDevice(fixture, { timeoutMs: 1200, forRestore: true });
    return pilot.state?.on && pilot.state?.sceneId === sceneId ? sent : { sent: 0, failed: 1 };
  },
});
