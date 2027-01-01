/** Serialized into the feature sandbox. No credentials or form contents leave the frame. */
module.exports = function guideStep(step, find, seen) {
  if ((step === "request-access" || step === "twitch") && find("#checkPermissions"))
    return step === "request-access"
      ? [
          '#permissionGroups :is([data-permission="chat-read"],[data-permission="chat-send"],[data-permission="roles"],[data-permission="rewards"])',
          "Choose access for chat or Channel Points",
        ]
      : ["#permissionGroups", "Select the permissions you need"];
  if (step === "transfers") {
    if (find("#transfersTab:not(.primary)")) return ["#transfersTab", "Open Transfers"];
    if (find("#transferStep1")) {
      if (!seen.has("source"))
        return ["#transferSourceChoices button", "Choose where your music is saved"];
      if (find("#previewCsv")) return ["#previewCsv", "Check the column mapping, then preview"];
      if (find("#transferFile") && !find("#transferFile").files.length)
        return ["#transferFile", "Choose a CSV file"];
      if (find("#importUrl"))
        return !find("#importUrl").value
          ? ["#importUrl", "Paste a playlist link"]
          : ["#import", "Read the link"];
      if (find("#connectPlaylistAccount"))
        return ["#connectPlaylistAccount", "Connect your account"];
      if (
        find("#transferStep1 [data-playlist-id]") &&
        !find('#transferStep1 [data-playlist-id][aria-pressed="true"]')
      )
        return ["#transferStep1 [data-playlist-id]", "Select one or more playlists or favorites"];
      if (find("#readSpotify,#readTidal,#useCollection,#readCsv"))
        return ["#readSpotify,#readTidal,#useCollection,#readCsv", "Read your selection"];
      if (find("#listSpotify,#listTidal"))
        return ["#listSpotify,#listTidal", "Load your playlists"];
      if (find("#transferContinueSource"))
        return ["#transferContinueSource", "Continue with the loaded tracks"];
    }
    if (find("#transferStep2")) {
      if (find("#connectPlaylistAccount"))
        return ["#connectPlaylistAccount", "Connect your destination account"];
      if (!seen.has("destination"))
        return ["#transferTargetChoices button", "Choose where to send the tracks"];
      if (
        find("#transferBatchMode") &&
        !seen.has("transferBatchMode") &&
        !seen.has("transferBatchLayout")
      )
        return ["#transferBatchMode", "Keep separate, combine or save favorites where offered"];
      return [
        "#saveLocal,#matchTidal,#transferCsvDestination button",
        "Check the destination before continuing",
      ];
    }
    if (find("#transferStep3"))
      return ["#saveMatched,#writeTidal", "Review matches first. Save only when ready"];
  }
  if (step === "overlay-style") {
    if (seen.has("preset")) return;
    if (find('#preset-library[open] [data-preset="compact-countdown"]'))
      return ['#preset-gallery [data-preset="compact-countdown"]', "Try Compact countdown"];
    return find("#preset-library[open]")
      ? ["#preset-gallery button", "Choose a layout you like"]
      : ["#preset-library summary", "Browse overlay designs"];
  }
  if (step === "overlay-preview") {
    if (find('#clean-preview[aria-pressed="true"]'))
      return ["#clean-preview", "Return to editing after previewing"];
    if (!seen.has("clean-preview") && !seen.has("open-track-test") && find("#open-track-test"))
      return ["#open-track-test", "Try sample track details or choose Preview"];
    if (!seen.has("clean-preview")) return ["#clean-preview", "Preview your overlay"];
    if (!seen.has("save")) return ["#save", "Save when ready"];
  }
  if (step === "overlay-obs") {
    if (find("#designer-obs-dialog[open]"))
      return seen.has("designer-obs-copy")
        ? ["#designer-obs-done", "Close after copying"]
        : ["#designer-obs-copy", "Copy the URL for OBS"];
    return ["#designer-obs", "Get the OBS browser source"];
  }
  if (step === "login") {
    if (
      document.querySelector("#state.good") &&
      !find("#activation") &&
      !document.querySelector(".permissionCard:has(input:checked):not(:has(.badge.good))")
    )
      return;
    if (find("#activation")) {
      if (
        !seen.has("openActivation") &&
        document.querySelector("#notice")?.textContent.includes("BLOCKED")
      )
        return ["#openActivation", "Open Twitch and enter the code"];
      return ["#check", "Approve the code on Twitch, then check"];
    }
    return ["#begin", "Authorize the selected permissions"];
  }
  if (step === "moderation") {
    if (seen.has("savedGrants")) return;
    return seen.has("grants")
      ? ["#chatCommandSettings [data-save]", "Save command permissions"]
      : ['#chatCommandSettings [data-command="skip"]', "Review who can skip songs"];
  }
  if (step === "method") {
    if (find("#builtinLink[open]"))
      return find("#linkApply")
        ? ["#linkApply", "Review the limits before linking"]
        : ["#existingReward", "Choose a reward that requires viewer text"];
    const row = '[data-builtin="song_request"] ';
    if (find(row + '.automationEnable[aria-checked="false"]'))
      return [row + ".automationEnable", "Enable Song Request"];
    if (seen.has("linkApply") && find(row + ".builtinModes [aria-pressed=true]:last-child")) return;
    if (seen.has("save") && !find("#editorNotice.bad")) return;
    if (!find(row + "#editor"))
      return [row + ".builtinModes button", "Choose Chat, Channel Points or Existing reward"];
    if (find("#rewardFields")) {
      if (!find("#rewardTitle")?.value) return ["#rewardTitle", "Name the reward"];
      if (!find("#cost")?.validity.valid) return ["#cost", "Set a points cost"];
      if (find("#rewardEnabled:not(:checked)"))
        return ["#rewardEnabled", "Make the reward visible"];
      if (find("#paused:checked")) return ["#paused", "Clear pause to accept requests"];
      return ["#save", "Review cost and prompt, then save"];
    }
    return ["#save", "Review chat access, then save"];
  }
  if (step === "music") {
    if (find("#combinedPreview[open]")) {
      if (find("#combinedPreview footer .primary"))
        return ["#combinedPreview footer .primary", "Review the players, then start Combined"];
      return ["#combinedPreview fieldset select", "Choose a main player and enable another"];
    }
    if (find("#combinedSetup button"))
      return ["#combinedSetup button", "Edit services or review their setup below"];
    if (!seen.has("provider"))
      return ['[data-choice-for="songPlayerProvider"] [data-choice-value]', "Choose your player"];
    if (find("#spotifyPrepare")) {
      if (!find("#spotifyLaunch")) return ["#spotifyPrepare", "Prepare the companion"];
      if (!seen.has("spotifyLaunch"))
        return ["#spotifyLaunch", "Quit Spotify fully, then open it here"];
      return ["#spotifyCheck", "Sign in, then check the connection"];
    }
    if (find("#tidalOpenLogin")) return ["#tidalOpenLogin", "Approve the login on TIDAL"];
    if (find("#signInTidal")) return ["#signInTidal", "Sign in to TIDAL"];
    if (find("#installTidalCompanion"))
      return ["#installTidalCompanion", "Close TIDAL before installing"];
    if (find("#refreshTidal")) return ["#refreshTidal", "Open TIDAL, then refresh"];
  }
  if (step === "playback" && find("#soundcloudStart"))
    return ["#soundcloudStart", "Start playback when ready"];
};
