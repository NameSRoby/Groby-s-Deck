import { SOUNDBOARD_ERRORS } from "./soundboard-errors.js";
const errors = {
  control_deck_condition_unavailable:
    "No state was reported. Check the connection or try a simulated match.",
  control_deck_condition_timeout: "The wait expired. Add an On timeout branch to handle this case.",
  control_deck_flow_budget:
    "This sequence is too long to finish. Reduce repeats or split the flow.",
  control_deck_trigger_empty: "Add an action for this gesture first.",
  ...SOUNDBOARD_ERRORS,
  obs_collection_missing:
    "This scene collection is unavailable. Refresh OBS controls and choose an existing collection.",
  obs_collection_changed: "Check the active OBS scene collection before using this button.",
  obs_scene_context_changed: "OBS is switching scene collections. Wait for the new scenes to load.",
  control_deck_storage_invalid: "The saved deck needs recovery. Its original layout is preserved.",
  storage_recovery_unavailable: "Check the saved library files and try recovery again.",
  control_deck_revision_conflict:
    "This deck changed in another window. Reload its current settings and try again.",
  deck_revision_conflict:
    "This deck changed in another window. Reload its current settings and try again.",
  control_deck_action_unavailable:
    "This action is unavailable. Check its package, permissions or connection.",
  control_deck_busy: "This button is already running. Wait for it or stop the running action.",
  audio_native_change_unconfirmed:
    "Could not confirm TIDAL’s volume. Check the TIDAL player and Windows mixer before adjusting it again.",
  audio_change_unconfirmed:
    "Windows could not confirm the new volume or mute setting. Check the mixer before trying again.",
  audio_target_unavailable: "Open the app and play audio to make its mixer control available.",
  twitch_counter_unavailable: "Choose an available saved counter for this button.",
  livesplit_unavailable: "Open LiveSplit Desktop on this Windows PC and try again.",
};
export const explainDeckError = (error) =>
  errors[error.message] || String(error.message).replaceAll("_", " ");

export function renderDeckHeading(panel, snapshot, original, request, refresh) {
  const deck = snapshot.config.mode === "deck";
  panel.querySelector("h2").textContent = deck ? "Your controls. One tap away." : original.title;
  const notice = panel.querySelector(".dashboardHero p");
  notice.textContent = snapshot.storageError
    ? explainDeckError(Error(snapshot.storageError))
    : deck
      ? "App actions and your own macros, arranged your way."
      : original.help;
  const existing = panel.querySelector("[data-deck-recovery]");
  if (!snapshot.storageError) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.deckRecovery = "";
  button.textContent = "Recover button deck";
  notice.after(button);
  button.onclick = async () => {
    button.disabled = true;
    const recover = (reset) => request("/api/control-deck/recovery", "POST", { reset });
    try {
      try {
        await recover(false);
      } catch (error) {
        if (error.message !== "storage_recovery_reset_required") throw error;
        if (
          !window.confirm(
            "Start with a fresh button deck? Copies of the damaged files will be saved in the runtime folder.",
          )
        )
          return;
        await recover(true);
      }
      await refresh(true);
    } catch (error) {
      notice.textContent =
        error.message === "control_deck_request_failed"
          ? "Could not recover the button deck. Check its storage and try again."
          : explainDeckError(error);
    } finally {
      button.disabled = false;
    }
  };
}
