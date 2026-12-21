globalThis.RaveLinkMusicLiveSettings = function createMusicLiveSettings({
  request,
  getDesign,
  apply,
  notice,
}) {
  const invoke = (capability, method, payload, ifDesignRevision) =>
    request("/api/music-to-light/call", "POST", {
      capability,
      method,
      payload,
      ...(ifDesignRevision && { ifDesignRevision }),
    });
  let configureTail = Promise.resolve();

  function call(capability, method, payload = null, referenceEdit = false) {
    if (capability !== "music.styles.v1" || method !== "configure" || !payload)
      return invoke(capability, method, payload);
    const base = typeof payload === "function" ? undefined : getDesign?.();
    const operation = configureTail.then(async () => {
      const { design: current, designRevision } = await request("/api/music-to-light/operator");
      // Whole-form submissions may have been composed before another window
      // changed a field. Functional updates already merge into the fresh design.
      if (base && JSON.stringify(base) !== JSON.stringify(current))
        throw Object.assign(Error("Music settings changed elsewhere. Reload and try again."), {
          code: "music_design_conflict",
        });
      const update = typeof payload === "function" ? payload(current) : payload;
      return invoke(
        capability,
        method,
        {
          ...update,
          calibrationVolume: current.calibrationVolume,
          ...(!referenceEdit && { floorDb: current.floorDb, ceilingDb: current.ceilingDb }),
        },
        designRevision,
      );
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
  function bindBehavior(input, id, action, render) {
    // Profile motion selects an entire look through its own handler.
    input.onchange ??= () => {
      if (input.value === "" || !input.reportValidity()) return;
      const value = Number(input.value);
      void action(async () => {
        const saved = await call("music.styles.v1", "configure", (current) => ({
          ...current,
          behaviors: { ...current.behaviors, [id]: value },
        }));
        apply(saved);
        render(saved);
      });
    };
  }
  function bindResponse($, action, render) {
    for (const id of [
      "outputHz",
      "outputRateMode",
      "arrangement",
      "colorSeconds",
      "minimumBrightness",
      "maximumBrightness",
    ]) {
      const field = $(id);
      field.onchange = () => {
        const keys = id.endsWith("Brightness") ? ["minimumBrightness", "maximumBrightness"] : [id];
        if (keys.some((key) => $(key).value === "" || !$(key).reportValidity())) {
          notice("Finish editing this setting before it can be saved.", true);
          return;
        }
        const patch = Object.fromEntries(
          keys.map((key) => [
            key,
            key === "arrangement" || key === "outputRateMode" ? $(key).value : Number($(key).value),
          ]),
        );
        if (patch.minimumBrightness > patch.maximumBrightness) {
          notice(
            "Minimum brightness must be at or below maximum brightness. Changes not saved.",
            true,
          );
          return;
        }
        void action(async () => {
          const saved = await call("music.styles.v1", "configure", (current) => ({
            ...current,
            ...patch,
          }));
          apply(saved);
          render(saved);
        });
      };
    }
  }
  function setPaletteSource(source) {
    const generated = source === "generated";
    return call("music.styles.v1", "configure", (current) => ({
      ...current,
      behaviors: {
        ...current.behaviors,
        profilePaletteEnabled: source === "profile",
      },
      recipeOptions: {
        ...current.recipeOptions,
        palette: generated
          ? { mode: "random", value: "generated", allowed: ["generated"] }
          : { mode: "configured", value: "configured", allowed: ["configured"] },
      },
    }));
  }
  return { call, liveDesign, bindBehavior, bindResponse, setPaletteSource };
};
