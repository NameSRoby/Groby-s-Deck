/** Give the studio the entire app viewport while preserving navigation and drafts. */
(() => {
  const frame = document.getElementById("overlayDesignerFrame");
  let scroll = 0;
  let studioLoaded = false,
    pendingCounters;
  const visibility = (visible) =>
    frame.contentWindow?.postMessage(
      {
        type: "overlay-studio-visibility",
        visible,
        profile: document.documentElement.dataset.workspaceProfile || "normal",
      },
      location.origin,
    );
  const open = () => {
    scroll = window.scrollY;
    document.body.classList.add("overlayStudioOpen");
    if (!frame.src) frame.src = "/overlay-designer.html";
    else visibility(true);
  };
  const deliverCounters = () => {
    if (!studioLoaded || !pendingCounters) return;
    frame.contentWindow.postMessage(
      { type: "overlay-counter-draft", workflow: pendingCounters },
      location.origin,
    );
    pendingCounters = undefined;
  };
  frame.addEventListener("load", () => {
    studioLoaded = Boolean(frame.getAttribute("src"));
    visibility(document.body.classList.contains("overlayStudioOpen"));
    deliverCounters();
  });
  addEventListener("ravelink:counter-widget-draft", ({ detail }) => {
    pendingCounters = detail;
    deliverCounters();
  });
  new MutationObserver(() => {
    if (frame.getAttribute("src"))
      visibility(document.body.classList.contains("overlayStudioOpen"));
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-workspace-profile"],
  });
  addEventListener("ravelink:main-tab", ({ detail }) => {
    if (detail === "overlays") open();
    else if (document.body.classList.contains("overlayStudioOpen")) {
      document.body.classList.remove("overlayStudioOpen");
      visibility(false);
    }
  });
  addEventListener("message", (event) => {
    if (
      event.source !== frame.contentWindow ||
      event.origin !== location.origin ||
      event.data?.type !== "overlay-studio-exit"
    )
      return;
    document.body.classList.remove("overlayStudioOpen");
    document.querySelector('[data-tab="dashboard"]')?.click();
    window.scrollTo(0, scroll);
  });
})();
