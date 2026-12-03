globalThis.RaveLinkMusicLiveSettings = function createMusicLiveSettings({
  request,
  apply,
  notice,
}) {
  const invoke = (capability, method, payload) =>
    request("/api/music-to-light/call", "POST", { capability, method, payload });
  let configureTail = Promise.resolve();

  function call(capability, method, payload = null, referenceEdit = false) {
    if (capability !== "music.styles.v1" || method !== "configure" || !payload)
      return invoke(capability, method, payload);
    const operation = configureTail.then(async () => {
      const current = (await request("/api/music-to-light/operator")).design;
      const update = typeof payload === "function" ? payload(current) : payload;
      return invoke(capability, method, {
        ...update,
        calibrationVolume: current.calibrationVolume,
        ...(!referenceEdit && { floorDb: current.floorDb, ceilingDb: current.ceilingDb }),
      });
    });
    configureTail = operation.catch(() => {});
    return operation;
  }

  const liveDesign = globalThis.GrobyLiveInput(
    async (patch) => {
      apply(
        await call("music.styles.v1", "configure", (current) => ({
          ...current,
          ...patch,
          behaviors: { ...current.behaviors, ...patch.behaviors },
        })),
      );
      notice("Changes applied.");
    },
    {
      interval: 250,
      merge: (previous, next) => ({
        ...previous,
        ...next,
        behaviors: { ...previous.behaviors, ...next.behaviors },
      }),
      onError: (error) => notice(error.message, true),
    },
  );
  return { call, liveDesign };
};
