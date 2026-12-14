/* exported installPlayerTabs, installPlaylistStart */
function installPlayerTabs(tabs, showView) {
  tabs.onclick = (event) => {
    const button = event.target.closest("[data-view]");
    if (button) showView(button.dataset.view);
  };
  tabs.onkeydown = (event) => {
    const keys = {
      ArrowRight: 1,
      ArrowLeft: -1,
      Home: -Infinity,
      End: Infinity,
    };
    if (!(event.key in keys)) return;
    event.preventDefault();
    const buttons = [...tabs.querySelectorAll("button")],
      current = buttons.indexOf(document.activeElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : (current + keys[event.key] + buttons.length) % buttons.length;
    showView(buttons[next].dataset.view);
    buttons[next].focus();
  };
}
function installPlaylistStart(playerRestored, showView, startPlayer) {
  let libraryStarting = false;
  window.addEventListener("message", async (event) => {
    if (
      event.source !== parent ||
      event.origin !== location.origin ||
      event.data?.channel !== CHANNEL ||
      event.data.type !== "playlist-start" ||
      !["youtube", "soundcloud"].includes(event.data.provider) ||
      libraryStarting
    )
      return;
    libraryStarting = true;
    try {
      await playerRestored;
      if ($("songPlayerProvider").value !== event.data.provider) {
        $("songPlayerProvider").value = event.data.provider;
        await $("songPlayerProvider").onchange();
      }
      if ($("songPlayerProvider").value !== event.data.provider)
        throw new Error("Could not select the playlist player.");
      showView("player");
      if (event.data.provider === "soundcloud") await $("soundcloudStart").onclick();
      else {
        const deadline = Date.now() + 12000;
        while (!playerReady && Date.now() < deadline)
          await new Promise((resolve) => setTimeout(resolve, 100));
        await startPlayer.onclick();
      }
    } catch (error) {
      setNotice(error.message, true);
    } finally {
      libraryStarting = false;
    }
  });
}
