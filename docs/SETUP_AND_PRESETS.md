# Setup and public presets

On first launch after installation, choose **Continue** and select your goals, then choose **Start setup**. Follow the highlighted controls. Use **Back** and **Next** at the bottom, or **Show full page** to explore. **Change goals** updates the plan without installing anything. After setup, try a suggested walkthrough such as transferring playlists or designing a now-playing overlay.

For **Take song requests**, install or enable any missing packages when prompted. Review Twitch permissions and sign in as the broadcaster. Choose a player and finish setup. Under **Choose a request method**, enable Song Request and pick one of the methods below. Save a new reward or finish linking an existing one. Review moderation permissions and choose **Reviewed**.

First try **Player → Playback → Add song** at a comfortable volume. For Combined, press **Start**, then use a service prefix such as `sc` for SoundCloud. Adjust the services in **Setup → Edit services**. Use **Normalize songs** for optional loudness matching, or **Save song volume** for a track-specific setting. See [volume controls](USER_GUIDE.md#save-song-volume) and [queue recovery](USER_GUIDE.md#combined-playback).

Test with an artist and title in chat or in a real redemption (this spends points). Check **Request Queue** and choose **Song played** only after you hear it. If nothing arrives, check the feature switch, Dashboard pause, queue intake and Twitch permissions. If a request arrives but stays silent, check the selected player and its output.

Use **Steps** to revisit a task. **Skip step** and **Restore step** affect guidance only. **Reopen step** retries navigation. To leave, confirm **Skip setup**. Reopen your plan from the cogwheel under **Review setup**.

## First use

- **Song Request → Player → Setup:** choose a player and complete its connection. Choose how viewers request songs here. A desktop companion must be prepared before opening the music app through Groby's Deck.
- **Twitch Integration → Connection:** connect your channel and select the permissions needed by the features you use.
- **Twitch Integration → Rewards & automations:** public presets are available before login. Choose a preset to edit a draft. Review permissions and use **Test flow → Run simulation** to check sample results. Save paused until you are ready for a live trigger. Channel Points rewards are optional.
- **Lights → Fixtures → Pair & assign lights:** pair or add fixtures first, then assign them and try controls. Add your own devices and explicitly apply a public lighting profile. Public profiles contain colors and brightness, with no device addresses or assignments.
- **Dashboard → Button deck:** Choose **Add button** for public action presets, **Test** to simulate each gesture or **Recipes** to import a shared draft. **Button settings → Style & presets** includes public appearance profiles. Choosing a draft or style does not execute a button.

## Built-in viewer controls

| Feature         | Chat command and aliases                                  |
| --------------- | --------------------------------------------------------- |
| Change lights   | `!color blue` (`!colour`, `!lights`)                      |
| Teach color     | `!teachcolor ocean #123abc` (`!teach`, `!teachcolour`)    |
| Song Request    | `!sr artist song` (`!songrequest`)                        |
| Add to playlist | `!addtoplaylist artist song` (`!playlistadd`, `!addsong`) |

Open **Twitch Integration → Rewards & automations → Built-in features** and expand the row. All four features need viewer text.

- **Chat** uses the commands above. Switching back pauses and retains an app-managed reward. It unlinks an externally managed reward.
- **Channel Points** lets you create and save a reward or reuse one managed by the app.
- **Existing reward** lists your channel's custom rewards. Choose an unassigned reward that requires text, check its cost and prompt, then choose **Link reward**. Pause any active managed reward before replacing it. Manage the linked reward and handle fulfillment and refunds on Twitch. Pause it on Twitch before disabling or unlinking it to prevent viewers spending points.

Custom automations use their own reward editor. [See the automation guide](TWITCH_AUTOMATIONS.md).

**Song Request → Player → Setup → Request method** selects where viewers send requests. Choose **Save request method** to apply the change. With **Chat commands** selected, `!sr` can run even if the Channel Points rule is disabled. The switch under **Built-in features** pauses the whole feature, including chat intake. The request-mode deck button changes the saved request method. Selecting Channel Points without a linked reward keeps chat fallback available until you link a reward.

**Pause built-in requests** pauses built-in viewer commands and managed redemptions, including on channels with no Channel Points rewards. Per-reward pause controls pause the corresponding built-in chat intake too. Switching request mode never clears this pause. Song Request's own queue pause, moderation and command access rules still apply. Resuming rewards cannot reopen a paused or unverified song queue.

Set **Twitch Integration → Watchtime & points → Track watchtime for** to **Off** and save to pause tracking and silence the built-in `!watchtime` and `!points` commands. In **Quotes**, clear **Enable quote commands in Twitch chat** to silence the built-in quote commands. You can still review and edit saved quotes in the app. Both settings are remembered for each connected Twitch channel.

## Public catalogs and personal settings

Shipped catalogs include chat and event recipes, button action drafts, seven lighting profiles, ten deck appearance profiles and fourteen app color profiles. Public appearance changes retain button actions and artwork. Personal profiles and actions remain editable. No public preset supplies an account, token, playlist, local device address or OBS scene binding.

If a package fails to start, Packages and the retained workspace show a classified startup code and a copyable report. The report contains package name/version and lifecycle, without raw private paths or account settings. Saved settings that cannot be read are preserved for recovery rather than replaced with defaults.

## Next steps

Try a [starter recipe](TWITCH-AUTOMATION-PRESETS.md), [build a button](CONTROL_DECK.md) or [design an overlay](OVERLAY-DESIGNER.md).

## After an update

Patch notes open once after an upgrade. Close them with Escape or Close. On the Dashboard, choose Review setup to revisit your guide or Dismiss to hide the reminder until the next update. Settings keeps both Patch notes and Review setup available.
