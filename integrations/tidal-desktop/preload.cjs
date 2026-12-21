/**
 * Preload.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#desktop-companions
 */
// Runs only inside TIDAL's Electron runtime.
const { contextBridge, ipcRenderer } = require("electron");
if (
  process.isMainFrame &&
  /^https:\/\/(?:desktop|listen)\.tidal\.com(?:\/|$)/.test(location.href)
) {
  let polling = false;
  contextBridge.exposeInMainWorld("__ravelinkTidalBridge", {
    call(method, payload) {
      if (method === "next") polling = true;
      return ipcRenderer.invoke("ravelink-tidal-command", method, payload);
    },
  });
  // An existing service worker can return an unmodified framework without
  // passing through Electron's network handler. Retry only this controlled
  // page, once per window. Leave cookies, offline files and other origins alone.
  addEventListener(
    "load",
    async () => {
      try {
        if (polling || !navigator.serviceWorker?.controller) return;
        const registration = await navigator.serviceWorker.getRegistration();
        if (!registration || polling || registration.active !== navigator.serviceWorker.controller)
          return;
        if (!(await ipcRenderer.invoke("ravelink-tidal-command", "retry-startup")) || polling)
          return;
        if (await registration.unregister()) location.reload();
      } catch {
        // Optional recovery must never interrupt ordinary startup.
      }
    },
    { once: true },
  );
}
