# Setup and public presets

On first launch after installation, choose **Continue** and select your goals. Follow the highlighted controls. Use **Back** and **Next** at the bottom, or **Show full page** to explore. **Change goals** updates the plan without installing anything. After setup, try a suggested walkthrough such as transferring playlists or designing a now-playing overlay.

For viewer requests, choose **Take song requests**. Connect Twitch with the broadcaster account, choose a player, then open **Choose a request method**. In the Song Request row, select **Chat** for `!sr` or **Channel Points** for a text-required reward. Save a new reward before testing it. If a package is missing, the guide takes you to Packages first. Open **Steps** and select **Method set** when ready. Try a request and select **Song played** only after you hear it. If a song never arrives, check queue and dashboard pauses, viewer permissions and the selected player.

The guide checks saved fixtures, connections, player configuration, buttons and overlay widgets. **Skip** and **Restore** affect guidance only. Closing requires confirmation. Use **Theme settings → Review setup** to reopen your saved plan.

## First use

- **Song Request → Player → Setup:** choose a player and complete its connection. Choose how viewers request songs here. A desktop companion must be prepared before opening the music app through Groby's Deck.
- **Twitch Integration → Connection:** connect your channel and select the permissions needed by the features you use.
- **Twitch Integration → Rewards & automations:** public presets are available before login. Choose a preset to edit a draft; review permissions, save and enable it when ready. Channel Points rewards are optional.
- **Lights → Pair & assign:** pair or add fixtures first, then assign them and try controls. Add your own devices and explicitly apply a public lighting profile. Public profiles contain colors and brightness, with no device addresses or assignments.
- **Dashboard → Button deck:** Add a button offers public action presets. Deck settings includes public appearance profiles. Choosing a draft or style does not execute a button.

## Built-in viewer controls

| Feature         | Chat command and aliases                                  |
| --------------- | --------------------------------------------------------- |
| Change lights   | `!color blue` (`!colour`, `!lights`)                      |
| Teach color     | `!teachcolor ocean #123abc` (`!teach`, `!teachcolour`)    |
| Song Request    | `!sr artist song` (`!songrequest`)                        |
| Add to playlist | `!addtoplaylist artist song` (`!playlistadd`, `!addsong`) |

Find these controls in **Twitch Integration → Rewards & automations → Built-in features**. Choose **Chat** or **Channel Points** on each row. Chat pauses the linked reward and keeps its ID and settings. Channel Points reuses the reward or opens a feature-specific preset if you need to create one. Each built-in requires viewer text. Selecting a method leaves the dashboard pause and song queue controls in effect.

**Song Request → Setup → Request method** selects where viewers send requests. With **Chat commands** selected, `!sr` can run even if the Channel Points rule is disabled. The switch under **Built-in features** pauses the whole feature, including chat intake. The request-mode deck button changes the saved request method. Selecting Channel Points without a linked reward keeps chat fallback available until you link a reward.

**Pause rewards & chat intake** pauses viewer commands and managed redemptions, including on channels with no Channel Points rewards. Per-reward pause controls pause the corresponding built-in chat intake too. Switching request mode never clears this pause. Song Request's own queue pause, moderation and command access rules still apply. Resuming rewards cannot reopen a paused or unverified song queue.

Set **Twitch Integration → Watchtime & points → Track watchtime for** to **Off** and save to pause tracking and silence the built-in `!watchtime` and `!points` commands. In **Quotes**, clear **Enable quote commands in Twitch chat** to silence the built-in quote commands. You can still review and edit saved quotes in the app. Both settings are remembered for each connected Twitch channel.

## Public catalogs and personal settings

Shipped catalogs include chat and event recipes, button action drafts, seven lighting profiles, ten deck appearance profiles and fourteen app color profiles. Public appearance changes retain button actions and artwork. Personal profiles and actions remain editable. No public preset supplies an account, token, playlist, local device address or OBS scene binding.

If a package fails to start, Packages and the retained workspace show a classified startup code and a copyable report. The report contains package name/version and lifecycle, without raw private paths or account settings. Saved settings that cannot be read are preserved for recovery rather than replaced with defaults.

## Design evidence

The changes use contextual next actions and useful empty states, following [Nielsen Norman Group's empty-state guidance](https://www.nngroup.com/articles/empty-state-interface-design/). Public catalogs therefore remain visible before account setup. The approach uses consistent destinations and shallow navigation as described in [Microsoft's navigation guidance](https://learn.microsoft.com/en-us/windows/apps/design/basics/navigation-basics); it avoids a mandatory setup wizard.

Selected request method, chat fallback, reward state and intake pause remain distinct so the interface can communicate current behavior, following [visibility of system status](https://www.nngroup.com/articles/visibility-system-status/). [Streamer.bot's command model](https://docs.streamer.bot/guide/core/commands) also distinguishes command enablement, aliases, access and cooldowns. [Its Twitch integration guidance](https://docs.streamer.bot/guide/platforms/twitch) distinguishes rewards and their pause state. Status text updates without moving keyboard focus, consistent with [WCAG status-message guidance](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).

Regression coverage exercises an empty runtime with both shipped packages, disconnected Twitch, public preset drafts, direct setup links, independent mode/pause policies and delayed settings reads. The reported remote PC's exact startup error was unavailable; the reproduced slow-storage startup failure is fixed, but it does not establish the cause of that particular PC's failure.
