/** Read only references from the local library. Preview never calls a catalog,
 * a real player, the live request queue or Twitch. Store only provider choices. */
const { providers, validProfile } = require("./combined-routing");
const createSession = require("./combined-session");
module.exports = function combinedPreview(context, getLibrary) {
  const key = "combined-preview-v1";
  const storage = (method, data) =>
    context.callCapability("ravelink.storage.v1", method, { key, ...data }, { timeoutMs: 5000 });
  return async (input, active) => {
    const library = getLibrary?.();
    if (input?.action === "open") {
      const saved = await storage("get", {});
      if (saved?.ok === false) return { ok: false, code: "Could not load the saved setup." };
      const profile = validProfile(saved?.value)
        ? saved.value
        : { main: active, enabled: [active], background: "resume" };
      return {
        ok: true,
        profile,
        providers: providers.map(({ id, name, aliases }) => ({ id, name, aliases })),
        collections: (library?.status().collections || []).map(({ id, name, count }) => ({
          id,
          name,
          count,
        })),
      };
    }
    const { main, enabled, background, collectionId } = input || {};
    const profile = {
      main,
      enabled,
      background,
      ...(background === "playlist" ? { collectionId } : {}),
    };
    if (!validProfile(profile))
      return { ok: false, code: "Choose at least two providers and a valid background source." };
    const playlist = background === "playlist" ? library?.get(collectionId)?.tracks : [];
    if (!playlist)
      return {
        ok: false,
        code: "This playlist is unavailable. Reopen Combined to refresh the library.",
      };
    if (input.action === "apply") return { ok: true, profile };
    if (input.action === "save") {
      const result = await storage("set", { value: profile });
      return result?.ok ? { ok: true } : { ok: false, code: "Could not save this setup." };
    }
    if (input.action !== "preview" || !Array.isArray(input.requests) || input.requests.length > 20)
      return { ok: false, code: "Preview up to 20 requests at once." };
    const driver = {
      capture: () => ({ playing: background === "resume" }),
      pause: () => true,
      start: () => true,
      release: () => true,
      restore: () => true,
    };
    const session = createSession({
      profile,
      playlist,
      drivers: Object.fromEntries(enabled.map((id) => [id, driver])),
      resolve: (request) => request,
    });
    const results = input.requests.map((query) => session.submit(query));
    for (const item of results) {
      if (item.error) continue;
      const lease = await session.next();
      if (
        lease.state !== "playing" ||
        lease.position !== item.position ||
        !(await session.finish(lease))
      )
        return { ok: false, code: "Could not confirm the preview order." };
    }
    const end = await session.next();
    return {
      ok: true,
      results,
      after: { state: end.state, provider: end.provider || "", title: end.candidate?.title || "" },
    };
  };
};
