/** Shared recovery control for the Player and Request Queue panels. */
window.installQueueReset = function ({ call, refresh, notice, released }) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "danger";
  button.textContent = "Force clear";
  button.hidden = true;
  button.id = "forceClear";
  document.getElementById("clear").after(button);
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-labelledby", "resetQueueTitle");
  dialog.style.cssText =
    "background:var(--panel,#192438);color:inherit;border:1px solid currentColor;border-radius:10px;max-width:min(26rem,85vw);padding:20px";
  dialog.innerHTML =
    '<strong id="resetQueueTitle">Force clear requests?</strong><p></p><p>Music already sent to a desktop player may still play. Check its queue before restarting.</p><div class="actions"><button type="button" autofocus>Cancel</button> <button type="button" class="danger">Force clear</button></div>';
  document.body.append(dialog);
  const [cancel, confirm] = dialog.querySelectorAll("button");
  let player;
  button.onclick = () => dialog.showModal();
  cancel.onclick = () => dialog.close();
  confirm.onclick = async () => {
    dialog.close();
    button.disabled = true;
    try {
      const result = await call("song.queue.admin.v1", "moderate", {
        action: "clear",
        force: true,
      });
      if (!result.ok) throw Error(result.reason || result.code);
      released?.();
      await refresh();
      notice(
        "App queue cleared. You can switch players now. Check the desktop queue for previously sent requests.",
      );
    } catch (error) {
      notice(error.message, true);
    } finally {
      button.disabled = false;
    }
  };
  return (next) => {
    if (player !== next && dialog.open) dialog.close();
    player = next;
    button.hidden = !["combined", "spotify"].includes(player);
    dialog.querySelector("p").textContent =
      player === "combined"
        ? "End this Combined session and remove current and waiting requests. Press Start to accept new requests."
        : "Remove all Spotify requests from the app, including stuck deliveries.";
  };
};
