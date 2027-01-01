/** Observe program transitions while recognizing the acknowledgement of a Deck write. */
module.exports = ({ cache, request, onProgramScene, hydrating }) => {
  let revision = 0,
    pending;
  return {
    revision: () => revision,
    clear: () => {
      pending = undefined;
    },
    request(type, data) {
      const target =
        type === "SetCurrentProgramScene"
          ? data.sceneName
          : type === "TriggerStudioModeTransition"
            ? cache.preview
            : "";
      if (!target || target === cache.program) return request(type, data);
      const marker = { target, expires: Date.now() + 5000 };
      pending = marker;
      return request(type, data).catch((error) => {
        if (pending === marker) pending = undefined;
        throw error;
      });
    },
    receive(type, data) {
      if (type === "CurrentPreviewSceneChanged") cache.preview = data.sceneName;
      else if (type === "StudioModeStateChanged") cache.studio = data.studioModeEnabled;
      else if (type !== "CurrentProgramSceneChanged") return false;
      else this.observe(data.sceneName);
      return true;
    },
    observe(current) {
      if (typeof current !== "string" || !current || current.length > 256) return;
      const previous = cache.program;
      revision++;
      cache.program = current;
      const owned = pending?.target === current && pending.expires >= Date.now();
      if (owned || (pending && pending.expires < Date.now())) pending = undefined;
      if (previous && previous !== current && cache.collection !== null && !hydrating() && !owned) {
        try {
          onProgramScene({ previous, current, collection: cache.collection });
        } catch {}
      }
    },
  };
};
