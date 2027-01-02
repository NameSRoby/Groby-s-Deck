# Groby’s Deck user guide

Start with the [installation and feature overview](../README.md). This guide covers
detailed controls, provider limitations, upgrades and source setup.

- [First launch and viewer requests](SETUP_AND_PRESETS.md)
- [Build a button or sequence](CONTROL_DECK.md)
- [Create an automation](TWITCH_AUTOMATIONS.md) or [start from a recipe](TWITCH-AUTOMATION-PRESETS.md)
- [Command syntax](COMMAND-VARIABLES.md), [community commands](COMMUNITY-COMMANDS.md) and [sharing](COMMAND-LIST-HOSTING.md)
- [Design an OBS overlay](OVERLAY-DESIGNER.md)
- [Dashboard](#dashboard)
- [Desktop and local network access](#desktop-and-local-network-access)
- [Govee LAN compatibility](#govee-lan-compatibility)
- [Hue Entertainment setup](#hue-entertainment-setup)
- [Music controls, colors and Auto-Rave](#music-to-light)
- [Capture and older-version upgrades](#music-to-light-basics)
- [Players, packages and overlays](#optional-features)
- [Combined playback](#combined-playback) and [volume troubleshooting](#save-song-volume)
- [Playlists and transfers](#playlists-and-transfers)
- [Updates, privacy and uninstall](#updates-privacy-and-uninstall)
- [Source and offline setup](#source-and-tests)
- [Community playlist reward](#community-playlist-reward)

## Desktop and local network access

Launch Groby’s Deck to open the desktop workspace. Use **Groby’s Deck → Open in browser** for the current local address. The window supports Reload, Back/Forward and F11 full screen.
Closing the window keeps Core in the tray; **Groby’s Deck > Exit** stops it.

Reopen the guided setup from the cogwheel under **Review setup**. Choose **Build a button deck** to try a starter, or **Run Twitch automations** to build a command. **Steps** lets you revisit a task. For a toggle, add an action to each press and try **Test → Run simulation** for both. For a command, choose **Reply in chat**, check **Access** and use **Test flow → Run simulation**. Only enable the command when you want it to respond in chat.

Select the **network icon** in the header to enable **Allow full controls on my private
network**. Choose **Save network access**, then **Show link & QR code**. Open one of the listed addresses on another device on the
same Wi-Fi or Ethernet network. Everyone on that private network who has the
address can use the controls. Changes reach the same Core instance and fixtures;
this does not replace localhost or the desktop app. On the Core PC, **Set up Windows
network access** prepares a reusable rule for this installed runtime. Windows may
ask for administrator approval once. Incoming access is restricted to the local
subnet on Private networks; no Public-network access is granted. Existing Block
rules and managed policies remain respected. Keep the same installation folder
across updates to reuse its rule. Disable sharing to close LAN connections.

Addresses and QR codes stay hidden until **Show link & QR code** is pressed, and
hide again when the panel closes. The address is a private LAN address rather
than your public internet address. Use fullscreen when sharing the control screen
on a broadcast, and avoid revealing connection details on stream.

Provider sign-ins requiring localhost callbacks must be completed on the Core PC.
The desktop viewer uses Microsoft Edge WebView2. Setup includes its full offline
installer and installs it if missing. Portable users can run the included installer
under `optional-components/prerequisites`. The browser view remains available.

## Dashboard

The Dashboard brings managed Channel Points, request intake, music lighting,
saved light profiles and installed-package shortcuts into one workspace. **Pause built-in requests** also pauses built-in viewer commands, even with no rewards. Resuming leaves the Song Request queue's own pause in place. Pause externally managed rewards on Twitch to prevent spending.

Choose **Edit dashboard** from the settings cog or the dashboard toolbar. The
searchable catalog groups sections and individual actions by purpose, with each
package requirement explained. Add or remove sections, use Move up / Move down
to order them, hide individual actions, and choose spacing and columns. Live
dashboard actions are disabled during the preview. **Save & finish editing**
keeps the layout locally across restarts; **Cancel editing** discards changes.

Choose **Button deck** beside Overview for a page of customizable controls. The
initial **Quick Access** page includes playback and volume, request moderation,
lights, rewards, Discord and Twitch clips. Add your own pages when needed; page
tabs appear when there is more than one page. Existing saved layouts are retained.
The **+** tile adds an existing app action or a function
from an enabled, approved mod. Use **Edit** to drag buttons into order, change their
behavior and appearance, or remove them; **Undo** restores the last layout change.
In Edit, drag anywhere on a button with mouse, touch or pen. The moving button
and insertion preview show the result before you drop it; dragging near an edge
scrolls long decks. Tap to edit. A keyboard can focus the move grip and use arrow
keys to move one position.
Use **Press and hold** to give a tap and a long press different actions. **Test** shows a draft simulation and recent runs of a saved button. **Recipes** lets you [move a button to another deck](CONTROL_DECK.md#move-a-button-to-another-deck). An imported recipe opens as a new draft.

Pages and folders keep related controls together. Button editing does not run an
action. See the [button deck guide](CONTROL_DECK.md) for macros, images, animated
GIFs, color choices, keyboard keys, status widgets, OBS and clip authorization.

Open **Button settings > Style & presets** to style all buttons, the current page
or one selected button. Choose **Crimson glow**, **Ice blue**, **Warm amber**,
**Aurora color cycle** or **Backlight off**, or customize the backlight color,
brightness and steady/slow cycle effect. Cycles use three colors and a duration
from 1-30 seconds. **Keep current colors & effects** is selected when the panel
opens; changes are saved only with **Apply style**. Styles preserve actions,
pictures, animated GIFs and labels. The **Individual buttons** tab opens each
button's existing editor for its artwork, symbols, text and actions.

Button backgrounds also offer **Smoke**, **Aurora** and **Embers**, with speed,
strength and a **Pause effects** control. For timed buttons, chain actions and
waits in the editor, or use **Action → wait → action** as a starter. Repeat a
sequence, duplicate/reorder steps, and optionally press again to stop. Timers run
on the Groby’s Deck PC while Core stays open. See the [sequence guide](CONTROL_DECK.md#timed-actions-and-sequences).

For rewards, choose individual managed-reward toggles, one all-rewards toggle,
or **Reward controls** to open a compact panel. Its **+** pins a reward to the
deck. For lights, save a command for one fixture or all lights, or add **Quick
light controls**. Its panel changes lights only with **Apply** or **Turn off**;
manual commands take over the selected lights from effects. **+ Add this setting
to deck** saves the chosen target, color and brightness without applying it.

Open **Layout** to choose 1-12 buttons per row independently for desktop, tablet
and phone. The default Square shape has 28px corners and a cranberry LED source
recessed beneath a separate clear acrylic face. Set **Backlight brightness** from
0-100% while editing a button;
its static or cycling color tints the light behind its face. **Master backlight**
in Layout adjusts all button backlights together. Zero turns the glow off while
the button remains usable. Adjust
spacing and corner radius from 0-32 px, labels from 70-150%,
choose square, wide or tall buttons, and show or hide status labels. Changes
preview immediately. Close without saving to discard them, use **Reset layout**
to preview defaults, or **Save layout** to keep them across devices. Dense rows
scroll horizontally so their controls remain usable.

Choose **Fullscreen** for the current page's buttons, enabled status widgets and
an Exit control. Widgets appear above the buttons by default; their settings let
you hide them in fullscreen. Use Exit or Escape to return. Native fullscreen is
requested when the platform supports and permits it. Otherwise, the deck fills
the available viewport; browser or desktop window chrome can remain visible.

Fullscreen also requests that the phone or tablet screen stay awake. The small
**Keep screen awake** toggle is on by default and lets you turn this off. Leaving fullscreen or switching
to another app releases it. HTTP LAN browsers use silent local playback as a
compatibility fallback; device support and battery-saving policies can override
it. An amber status dot means protection needs attention; turn the toggle off and
on to retry. Its tooltip explains the current state.
This does not change the Windows host's sleep settings.

## Govee LAN compatibility

In **Fixtures**, choose **Govee**, enable **LAN Control** for each compatible
light in Govee Home, then choose **Find Govee lights**. Keep the PC and lights on
the same network. You can also enter the device address manually. No Govee cloud
account key is required.

Music, Rave, viewer effects and profiles use whole-light controls. White color
temperature depends on the model and firmware. Segments, DreamView and Govee app
scenes are not exposed by this LAN connection. Stop restores reported power,
brightness and RGB or white state; it cannot recreate an app animation because
LAN status does not identify that scene. Govee music output is limited to eight
updates per second, so very short accents may look softer than Hue Entertainment.

Integration tests use synthetic fixtures over real loopback UDP. They verify
Groby’s Deck behavior, not every physical model or firmware. Network isolation,
blocked UDP, or another controller using the fixed response port can prevent
discovery and status checks; see the compatibility notice in fixture setup.

## Hue Entertainment setup

In **Fixtures**, edit a saved Hue light to discover Entertainment areas using its
stored bridge pairing. The editor lists area names and member lights, preselects
a single matching area, and also accepts a numeric group ID or a configuration
UUID manually. **Apply to matching saved lights on this bridge** configures the
other saved members of a discovered area together. Stop active effects on those
lights before saving Entertainment, then start
a new music lighting or Rave session. Finding and saving areas do not start streams.

Create areas in the Hue app first. If a streaming client key is missing, re-pair
with the bridge link button or enter your existing 32-character key. Stored keys
stay private and are never returned to the editor. An area in use by another app
must be released there before Groby’s Deck can start its stream. Older saved fixtures
without a bridge ID resolve the bridge identity before HTTPS requests; certificate
chain and bridge-name verification stay enabled.

## Music-to-Light

**Try a sample · Compare two looks** lets you experiment before connecting lights.
Choose virtual lights, play the sample, then pause or step through the same moment
with two looks. Swap A and B to compare motion and color. The sample sends no
commands to your lights. Save a look by name to reuse it from a button or song rule.

Under **Audio & lights**, save your main app and any fallback apps. Clear an
unwanted fallback and save again. You can pin a saved source without rearranging
the list. Calibrate at your normal listening level. If a passage is uneven, review
the proposed reference before applying it, or sample again. Undo restores the
previous reference. Calibration adjusts the light response and leaves player volume alone.

Use **Transfer room roles** to save positions, groups and jobs as a file. On the
other computer, match each role to a local light and choose **Apply matched roles**.
This stops active lighting. Device identities, calibration and output limits stay local.
Check the mapping in Preview before going live. Use the rule test and history to
check song matches and timed cues. A manual Stop prevents that same playback
from immediately restarting Auto-Rave.

**Play** holds ten effect profiles, palettes and the preview. **Color-led audio** keeps
brightness tied to measured energy across the calibrated output range. Impacts
rise promptly; sustained sound keeps its level. **Audio attacks** advances colors
on measured rhythmic hits, with equal timing in quiet and loud passages.
**Create > Brightness smoothing** adjusts rise and fall
independently of color timing. **Smart random** chooses compatible colors and
assignments at each start. **Keep this look** saves the actual running selection,
including assigned palettes. Applying a look preserves calibration and output limits.

**Create** holds choreography, lead/ambient contrast, palette sharing, intro/outro,
advanced random rules and saved effects. Choose a starting profile, fine tune it,
then Preview and save the playing combination by name. Artistic changes apply at
the next start; brightness smoothing applies live. Controls that do not affect the
chosen choreography are disabled. Profile selection does not change calibration,
permissions, routes or brightness limits.

**Shuffle profiles when Rave starts** draws once for each manual, viewer or Auto-Rave
activation, visiting all ten profiles before repeating. Regular Start lights uses
the selected profile. Saved-effect playback takes priority over profile shuffle.
Choose **Profile colors** for the profile's matching palette, **Your colors** for
your retained custom palette, or **Fresh each start** to randomize colors independently.
Choosing a profile loads matching colors while keeping your custom colors available.

**Automation** holds Auto-Rave, saved songs, viewer approvals and Rave
timing. Enable Rave effects there before turning on song automation.
**Audio & lights** is the single place for source order, capture/output access,
fixture jobs, calibration and brightness limits. Calibration also has a shortcut
beside the preview. Detailed rendering controls and diagnostics are collapsed.

Save any song by artist/title or a supported track link. Each song can be enabled
or disabled and assigned a saved effect. Auto-Rave
is off by default. It requires your existing capture/output permissions and fresh
song metadata from the selected player's Song Request Now Playing source. For
desktop media sessions without track IDs, include artist and title as well as a
link. Capture checks Main, Fallback 1, then Fallback 2. An open app wins even
when silent or paused. Missing fullscreen capture continues to the next fallback
after the five-second selection window. Fullscreen/game capture does not identify
songs or trigger Auto-Rave. Running captures keep their source.

Light updates and the preview are capped at 12 per second. Unchanged targets hold
their state without spending the next physical output slot. Fresh audio can use
an available slot immediately, and short measured peaks survive between updates.
Brightness maps measured power between your fixed audio references; it does not
normalize quiet music into a loud passage. Quiet rhythmic hits keep the same color
timing as loud hits, including below the brightness floor. Palette rotation and
quiet-hit analysis remain independent of the former Expressive renderer.
Older saved looks cannot re-enable brightness pulses in Core.

Small native target changes accumulate against the last confirmed delivery.
Entertainment streams receive occasional refresh packets while held; other held
fixtures need no repeated writes. Diagnostics separates holds and refreshes from
confirmed deliveries. Adaptive cadence remains experimental; 12 Hz is a hard maximum.

Hue REST and WiZ transport limits still apply. Hue Entertainment retains the mapped
RGB rather than normalizing it through an xy round trip. Audio calibration and
brightness limits remain under operator control.
Hue connection setup retries a lost cookie handshake with bounded backoff.
The dashboard shows connection setup separately from waiting for audio.

**Lights > Viewer controls > Music & Rave** contains the autosaving **Allow viewers
to start Rave** toggle and readiness check. Viewers redeem the connected Change
my lights Channel Points reward with `rave` as input; `rave stop` ends it.
Dynamic commands must be enabled and routed to music lights. The panel links to
Music-to-Light > Audio & lights for audio access and sources; enabling Rave alone does not
grant capture or start lights. Song/look submissions keep their Library policy.
Manual and viewer Rave use the saved dynamic-command route and the selected music
fixtures. Dim, off and steady roles apply only to lights in that route.

Play's **Colors** offers **Fresh each start**: a fresh palette
of 3-7 colors at activation, with pairwise color separation, bounded lightness
and chroma, and both warm and cool stops. The draw stays locked during playback;
your custom colors remain saved. Keep this look saves the actual generated
palette so it can be replayed exactly. Custom palettes support 2-8 colors.

The **Warm bass / cool treble** toggle stays active across looks, saved effects,
random palettes and every color movement option. It assigns warm colors to bass-role
lights, cool colors to treble-role lights, and blended colors to midrange lights.
Overall lights follow the smoothed raw band balance. It uses the selected
palette; when a custom palette lacks a family, it uses the nearest available
color. Brightness and audio timing retain their existing behavior.

Play's **Color temperature & separation** opens the **Color separation** slider for all reactive lights or a
selected subset, without delaying audio. At low percentages it separates colors
within the current palette. Above 35% it gradually introduces mild frequency
emphasis; above 65% it adds contrasting accents on the same measured attacks.
0% preserves the original response. Changes apply during playback without a
capture restart and are remembered with fixture settings and saved looks.
Dim, steady and off fixtures are excluded; brightness limits still apply.

**Brightness smoothing** starts at 35 ms normal rise and 100 ms fall. Distinct
rises can react as quickly as 20 ms, while smaller fluctuations retain their
smoothing. The audio reference and minimum/maximum controls define the available
brightness range; no separate intensity multiplier reserves headroom. Color changes
cannot restart or deepen this envelope. Beat color fades start at 80 ms and do
not slow in quieter passages. **Audio attacks** follows measured
transients; **By energy** follows calibrated loudness; **Frequency colors** follows
band balance; **Audio flow** advances with audible activity. Static color holds
its palette position. Color pace changes these color gestures independently of
brightness. Mixed fixture groups can use different color styles and palettes.

The audio reference remains fixed until you explicitly edit or calibrate it.
Ordinary preset, palette and smoothing edits preserve it, including edits from
another open window. Manual reference presets describe player output, not whether
a song is calm or intense. The [baseline and settings audit](MUSIC_TO_LIGHT_BASELINE.md)
lists active controls and retired compatibility settings.

Automatic Rave ends with that song. Stop suppresses another automatic start for
the same playback; turning Auto-Rave off stops its automatic effect. Manual and
viewer Rave take priority. Per-song choices retain the current output limits.

The existing **Change my lights** Channel Points reward accepts:

- `rave save Name` to keep the active look, or `rave save` for a default name.
- `rave remember Artist - Song` or `rave remember https://…` to save any song.
- `rave remember` to save Now Playing; `rave stop` still stops Rave.

Viewer song/effect saves can be immediate, require approval or be disabled.
Submissions are bounded and rate limited; failed saves recommend a refund, and
native Twitch intake handles settlement. StreamElements mode retains manual
reward settlement. Libraries remain local and are excluded from publication.

Lights workspaces support keyboard navigation with Left/Right, Home and End. Music controls recover from interrupted startup requests without a page reload.

## Music-to-Light basics

- **Lights > Music-to-Light:** first-party Windows audio capture drives Hue, WiZ and compatible Govee LAN lights. Select an application or explicitly select an output device, choose lights and a look, then start Preview or Live. Capture starts only on request; raw audio is not recorded or sent to a service.
- **Color-led audio** and **Smart random** share the accepted brightness response. Choose coordinated color styles or mixed fixture groups, shared or independent palettes, optional opening/ending animations and saved looks. Random choices are made at activation; brightness timing, output limits and calibration stay under your control.
- Song-aware Rave timing and viewer lighting admission share fixture ownership with manual controls. Stop and manual takeover cancel the active program; normal shutdown attempts to restore the original light state. A process crash or power loss cannot guarantee restoration.
- Application selection is stored privately and resolved again after restarts. Capture fails visibly when the source is unavailable rather than switching to desktop audio.
- **Active fullscreen / borderless app** selects its source once when capture starts. Alt+Tab and minimization keep capture pinned to that app; use Stop and Start to select another app. An app that mutes its own background audio will still produce silence.
- Existing song requests, playlist transfers, chat commands and OBS overlays remain available through optional packages.

**Updating from 0.7.1d or earlier:** use the latest installer, or stop Core and extract the complete portable archive into your installation folder. Earlier built-in updaters do not copy the new Music-to-Light components. Keep your local data, restart Core and refresh the dashboard. Check **Packages** for Song Request and Twitch Integration updates. The capture helper, Node runtime and production dependencies are bundled; end users do not need Rust or Node installed.

Music-to-Light process capture requires a supported Windows build (build 20348 or later; Windows 11 recommended). Protected content may be unavailable. Application capture includes its process tree; browser capture does not promise isolation of one tab. TIDAL capture and Hue/WiZ output have had limited hardware validation; automated coverage uses synthetic signals and fixtures. Compatible Govee LAN fixtures participate in Music-to-Light, Rave, chat effects and profiles using whole-light controls. Model and firmware determine white-temperature support and response speed. Stop restores reported power, brightness and RGB/white state; Govee app animations, DreamView and segments are not reported or recreated by the LAN API. Govee integration coverage uses simulated UDP fixtures; physical model compatibility is not certified by these tests.

Earlier changes are recorded in the [release history](https://github.com/NameSRoby/Groby-s-Deck/releases).

## Lighting

- **Fixtures → Pair & assign lights:** discover and pair Philips Hue and WiZ lights. Compatible Govee LAN models must offer LAN Control in their app. The fixture setup panel explains model-dependent features and restoration limits.
- **LED Control:** direct colors, brightness, tunable white, reusable profiles, natural-language color commands and independently routed synchronized effects.
- **Light Commands:** copy viewer instructions generated from current routes.
- **Viewer Controls:** configure Channel Points routing, teaching feedback and dynamic commands together.
- **Animation Studio** includes the room editor, strip calibration and animation preview. Open **Tutorial** for the illustrated two-color sequence, then try layers, keyframes and strip groups. Use **Play preview** to check timing before **Play on lights**.
- **Widget:** generate an optional StreamElements widget for OAuth-free event intake.

### Light profiles and viewer controls

In **Lights > Animation Studio > Profiles**, choose **Create profile**, give it a name and use
**Add fixtures** to include lights. Select a fixture to reveal its power, RGB or
white-temperature setting and brightness. Switch fixtures without losing changes;
**Save profile** stores the look without applying it. **Apply saved profile** sends
the saved settings to its fixtures. Choose **Same settings for all** for a shared look.

Every saved profile appears under **Light profiles** in the button action library.
Its default button uses a bulb icon and the profile name. The acrylic backlight has
one colored LED per included fixture, based on its saved color, white temperature,
brightness and power. Public presets follow the configured stream lights automatically.
Changing brightness alone keeps the profile colors. After choosing a custom color,
**Use fixture / profile colors for the backlight** restores the automatic appearance.
Saving a profile never adds unwanted
buttons to your layout.

Use **Lights > LED Control** to choose a light or group. Open **Light** for
power, brightness, color and white temperature, or **Profiles** to recall
a whole-room setup. **Groups** creates groups for LED Control. Open a
group to control all its lights together or select an individual card.

In **Animation Studio > Animations**, use **Library** to open a saved
animation or start with a preset. Resize the settings inspector by dragging
its divider or using the arrow keys while the divider has focus. Select a
fixture and enter its height above the floor, drag the blue height handle in
**3D**, or adjust its height in **Front** view. Drag the ends of a strip to resize or rotate it.
**Placement** opens room and fixture dimensions. **Save layout** updates the
positions used by spatial effects and lighting diagnostics.

Use **Library > Two-color fade** for an editable sequence across the room. To
start from scratch, choose **New animation**, then paint the step with **All lights**
selected or choose a fixture or numbered strip segment. **Add color clip** carries
the current colors forward and gives the new look a short fade. Select a step
to edit its duration, fade and motion, or use **Play preview** to check the
sequence on screen. For WiZ RGBIC strips, **Detect** reads the
segment count. Under **Placement**, set the count and choose **Show strip end for 6 s**.
Adjust it until the pink marker lands on the last lit section, then choose
**Save layout**. That calibration applies to LED effects, viewer effects and
Music-to-Light. Use a known count for offline editing. The LAN transport combines
adjacent colors when a frame needs more than 12 contiguous color runs.

Open **LED Control > Effects** to find every built-in effect, animation preset
and saved animation. Play a look from its card or select its name to edit
it. **Test for 6 s** plays it briefly and restores the lights. Pin frequently
used looks to **Shortcuts** for the selected light or group. Built-in motion
effects travel through supported strip segments and across individual lights
in the selection. **Save defaults** stores the palette, speed, brightness,
duration and optional default light. **Play** uses the selection in LED Control.
Brightness, speed, palette, and direction adjust a playing effect as you edit.
Save defaults to reuse those settings. In Animation Studio, tuning and content
edits update the playing draft on its current fixtures. Fixture selection and
placement apply when starting a session. Save an animation in Studio to store
its default playback settings.
Save an animation in Animation Studio to add it here and to **LED effects** in
Button Deck. Button Deck effect actions use saved defaults for blank fields.

In **Fixtures**, use **Identify light** after a scan. While choosing a replacement,
**Identify new light** lights the candidate cyan and **Identify saved** lights the
saved fixture violet. Choose the saved fixture, then confirm. The scan stays open
for the remaining lights.

Open **Viewer Controls > Test a command** for a routing preview or a live test of
saved viewer routes.

**Viewer Controls** has a settings sidebar. In **Fixture groups**, select one group
and check its lights; selecting a light already in another group moves it in the
draft. **Save changes** applies group assignments. **Animated effects** applies
the master switch, fixture routes and effect permissions as you change them.
Enable a room effect, strip effect, or animation to make it available through
your active lighting intake. With **Change lights** enabled and no Channel
Points reward assigned, viewers can use chat commands such as `!cycle`,
`!strip liquid`, and `!animate starry sky`. Built-in and saved animations also
accept their name, for example `!celebration`. A fixture prefix limits playback
to its saved viewer route, for example `!lights desk animate starry sky`.
When Change lights is bound to a reward, enter the lighting instruction in
the redemption prompt, for example `animate starry sky` or `desk animate starry sky`.
Card tests use the same fixture routes.
Prefix text saves when you press Enter or leave the field. **Music & Rave**
saves its permission switch immediately and uses your Music-to-Light source
and permissions.

In **Light Commands**, choose **Quick guide** or **Full reference**, then **Plain
text**, **Twitch panel** or **Discord**. Copy the displayed output. Twitch panel
formatting is for About panels; use plain text for chat commands. Long Discord
references split into message parts: copy one, then choose **Next message**.
Formatting changes the reference text only; it does not connect a Discord bot.
See the official [Twitch panel formatting guide](https://help.twitch.tv/s/article/markdown-basics)
and [Discord formatting guide](https://support.discord.com/hc/en-us/articles/210298617-Markdown-Text-101-Chat-Formatting-Bold-Italic-Underline).

## Optional features

Twitch Integration and Song Request are installed by default. Install, update, roll back or remove features in **Packages**. Hiding a tab changes navigation only; it does not stop or uninstall a feature.

**Twitch Integration** provides OAuth, EventSub, chat, managed Channel Points rewards, completion/refunds and optional chat responses. It works independently of Song Request.

In **Twitch Integration → Connection**, select only the permission groups your features need. For requests, check **Channel Points** for rewards or **Read chat commands** for chat. Add **Send chat replies** for responses and **Moderator and VIP roles** for role checks.
Choose none for identity-only login. **Save choices** stores the next authorization
selection; **Start device login** or **Update Twitch access** opens the normal
Twitch device flow for those choices. Enter its code, authorize on Twitch, then
choose **I authorized - check**.

**Granted** badges reflect the current connection. A checked feature marked
**Needs authorization** is still unavailable until Twitch grants it. Unchecking a
feature does not revoke an existing grant. Reading chat enables commands; sending
replies is separate. Clip chat commands need reading chat, and posting their links
also needs sending replies. These scopes follow the [Twitch permission reference](https://dev.twitch.tv/docs/authentication/scopes/).
See [Built-in viewer controls](SETUP_AND_PRESETS.md#built-in-viewer-controls) for the differences between creating a reward and linking one. For custom commands, try a [preset](TWITCH-AUTOMATION-PRESETS.md), check [community commands](COMMUNITY-COMMANDS.md) and [share a command list](COMMAND-LIST-HOSTING.md).

**Song Request** provides song-name parsing, FIFO requests, local playlists, quick song/requester bans and timeouts, artwork, playback details and customizable OBS overlays. Library Play, Shuffle and Pick Random start the correct player with one click. Player selection persists.

Frequent choices such as player, transfer grouping and overlay layout appear as visible option buttons. Saved lighting profiles use selectable cards; overlay profiles use a searchable list. Countries, timeout durations and detailed match candidates keep compact dropdowns.

Open **Song Request > Overlay Designer** and choose a preset under **Browse presets** as a starting
point. Use **Find a layout** to narrow the gallery to compact bars, artwork,
upcoming requests or playback time. For a timer, choose **With time** and try
**Compact countdown**. Undo restores your previous draft. OBS keeps showing
the saved version until you save again.

Use the shape buttons below the preview to select a background without moving
the text on top of it. Click artwork, a background shape, text, or a progress bar on the canvas
or in **Layers**. Its settings open directly under its row, and the previous
row collapses. Use **+ Add layer** and check **Add to** before choosing a song detail,
playback indicator or shape. Choose **Canvas root** to move the new layer
independently, or choose another layer to make them move together.
**Overlay settings** holds canvas dimensions, shared appearance,
playback behavior, and saved profiles.

Shift-click the layers you want to move or resize together, then choose
**Chain layers** or press Ctrl+G. Select the chain by name in **Layers** to move
or resize it on the canvas. Click an individual member to edit its settings.
Press Ctrl+Shift+G to unchain the selection. **Snap** aligns layers to nearby
edges and centers. Hold Alt while dragging to bypass it, or turn off **Guides**
to hide the alignment lines.
The left pane scrolls independently of the preview. Drag the divider to resize
it, or use **Widen** and **Restore width**. Your chosen width is remembered in the
browser.
Choose **Test track** to try a long title, a different progress percentage or a queue count without changing playback. **Reset test track** restores the sample.

Use **Preview** to check the design without editing guides and **OBS setup** to
copy its Browser Source URL. Use the Song Request tabs to switch back to Player
or another view.

**Undo / Redo** restore individual edits, including a whole drag as one step.
Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes, Ctrl+D duplicates, and Escape cancels
an active drag. Arrow keys move the selection 1 px; Shift moves it 10 px. Input
fields keep their normal text-editing shortcuts. **Discard draft** reloads the
latest saved design. The canvas shows whether you have unsaved edits. Choose
**Save overlay** to publish the current design to OBS.

- **TIDAL:** sign in with your own account for catalog lookup and reviewed account-playlist transfers. The bundled desktop companion delivers requests in FIFO order, preserving your playlist. Ten upcoming requests enter native TIDAL at a time; additional requests wait locally. Close TIDAL before updating the companion. Account tokens remain encrypted locally; no developer client secret is bundled.
- **SoundCloud:** public song-name search, links and playlist import require no developer credentials. Playback uses the visible official widget. Public search can break with site changes; availability, ads and preview limits remain controlled by SoundCloud. Direct SoundCloud account-library writes are unavailable.
- **YouTube:** lookup and official embeds. Uploader, age, region, account and content restrictions can prevent playback. Repeated failures and rapid skips can overload playback and may stop or crash the server. A prominent warning appears on the YouTube Player page. Stop playback if songs keep skipping. Media is not downloaded or restreamed to bypass restrictions.
- **Spotify:** Free accounts use the local desktop companion for requests and queue control. Optional Premium OAuth adds official search and playback controls; both connections cooperate on the same device. Prepare the companion, fully quit Spotify, then choose **Open Spotify with Groby’s Deck**. Ten upcoming requests enter Spotify; extras wait in Groby’s Deck. Unconfirmed deliveries are held for review. Spotify client updates may require preparing the companion again.

**Now Playing Sources** follows local YouTube/SoundCloud playback or Spotify, Apple Music and TIDAL Windows media sessions. Apple Music remains observation-only; Spotify also has a desktop companion for requests.

**Overlay Designer → Behavior** offers optional pause hiding (five seconds by default), stopped/loading hiding, provider-colored accents and remaining-time display. Test pause/resume in the preview, then save to apply. Classic, Album Card and Minimal remain available alongside compact Split Panels and other small presets.

**Mods:** drop a mod folder or ZIP directly into `mods`, then confirm **Activate** in **Updates & packages > Mods**. Discovery is built into normal startup. Buttons appear in the deck action library, and HTML/CSS/JavaScript panels appear in that Mods subdivision. Review the requested access before activating third-party code. The old `mod` folder remains recognized for existing installations.

### Use a Channel Points reward you already have

Open **Twitch Integration → Rewards & automations → Built-in features**. On Change lights, Teach color, Song Request or Add to playlist, select **Existing reward**. Pick a custom reward from your connected channel and choose **Link reward**. Each feature needs viewer text. If a reward is unavailable, check its text setting on Twitch and whether another feature already uses it, then choose **Refresh**.

Groby’s Deck reads new redemptions for linked rewards. Manage the reward and review requests on Twitch. Selecting Chat on the built-in row unlinks an external reward. Pausing intake, disabling the feature or unlinking it leaves that reward available on Twitch. Pause it there before stopping intake. To have the app handle automatic refunds and completion, use **Channel Points** to create an app-managed reward.

### Stream workflows and run tools

Use **Twitch Integration → Rewards & automations → Create automation** for a chat command, reward, event or timer. [Try a reply or build a conditional flow](TWITCH_AUTOMATIONS.md).

Try a [poll announcement](TWITCH_AUTOMATIONS.md#try-a-poll-announcement) with both a winner and a tie. Inspect the draft message and the branch taken. For more complex setups, [reuse steps or create a stream mode](TWITCH_AUTOMATIONS.md#reuse-and-share). Button recipes and Twitch automation recipes use different formats. Import each in its own editor.

Open **Twitch Integration > Rewards & automations > Set up a workflow**.
Choose **Win / loss**, **Challenge tally**, **Speedrun attempts**, **Nuzlocke
tally**, or **Custom counters**. You can also open a saved chat command and
open **Command settings → Create a counter workflow**. For example,
`!addloss` with `${countaddloss}` uses the counter named `addloss`.

Review the command names and roles before creating the workflow. Existing
triggers are kept. Add and delete commands adjust the same saved value, and
delete stops at zero. A broadcaster can use `!resetrecord confirm` to reset
the whole record, or `!resetloss confirm` to reset only losses. Enter a recap
interval to post the current totals while live after five new chat messages.
Leave the interval at zero to skip the recap.

After saving, choose **Draft overlay widgets** to open the designer with the
counters already selected. Choose one widget or a widget for each counter.
If the workflow includes a recap, you can draft its countdown at the same time.
**Draft deck button** opens a button for the selected counter and operation.
Save each draft when it is ready.

- In **Overlay Designer**, add **Counter** and select the values you want.
  You can show them together or create separate widgets with different styles.
  Add **Automation timer** to show the status and countdown of a saved timer.
- In **Button Deck**, open **Public button presets > Saved counters** for
  increment, decrement and reset buttons. **Automation timers** has start,
  pause and restart controls for saved timers.
- Choose **Saved Twitch workflows > Run quietly** to run a saved command,
  automation or timer once, including inside the **Then** or **Otherwise** side
  of an If condition. You can pass command arguments such as `confirm`.
  The flow still updates variables and runs studio actions. Twitch chat replies,
  announcements and shoutouts are suppressed.
- In an **If** block, **Saved counter values** compares the current number
  without changing it. **Automation timer state** supports phase, seconds
  remaining, and whether the timer is enabled. **LiveSplit timer phase**
  distinguishes Ready, Running, Paused, and Finished.
- Open **LiveSplit Desktop** on the same Windows PC. Choose **LiveSplit**
  presets in Button Deck for start/split, undo, skip, pause, resume and reset.
  Add **LiveSplit timer** in Overlay Designer to show the current time, split
  and comparison delta. The integration uses [LiveSplit's local named pipe](https://github.com/LiveSplit/LiveSplit#livesplit-server).
- Add **Nuzlocke encounter board** and rename the tiles to your locations.
  Mark encounters **Caught**, **Fainted**, **Missed**, or **Skipped** using the
  board controls. You can also bind those controls to Button Deck. Use the
  encounter totals in the overlay and Game Boards for counts that update as you mark the board, or the
  Nuzlocke tally workflow for independently managed counters.
- With **Save replay** configured in the OBS controls, the **Save replay and
  mark stream moment** preset saves the current Replay Buffer and adds a local
  stream timestamp. Start the OBS Replay Buffer before using it.

## Save song volume

Adjust Player volume and choose **Save song volume** while a track is playing. The same action is available in the button editor under Song Request and in the Music presets. The saved slider position uses your current output range. Each service identifies its own tracks, including in Combined playback. Desktop players need a connected device with volume control.

A saved level applies once per play. If you move the slider, that change takes priority and carries over to unsaved tracks. Choose **Save song volume** again to replace the remembered level or **Forget** to remove it.

**Normalize songs** starts off. Enable it under Player volume for YouTube, SoundCloud, Spotify, TIDAL or Combined. Start with −14 LUFS and lower the target if louder tracks still stand out. The setting is shared across services. An older TIDAL-only preference does not enable it. Targets range from −40 to −5 LUFS. Peak protection, the boost limit and your output range can prevent a full match.

If a song has no reading, start local playback and open **Player → Setup → Song loudness**. In Combined, choose the service. **Refresh apps** lists active audio sessions. Use **Test meter** to measure about nine seconds without changing volume. If automatic detection misses the player, select the app, test it and choose **Use source** for subsequent songs. Other sounds in that app count too. After restarting the player, select it again or choose **Automatic** and **Use source**. Restarting Core resets manual choices.

The desktop helper estimates perceived loudness from about eight seconds of active audio in the local player process. It ignores silence and very quiet passages, then makes one gradual correction within your output range. It can reduce gain by up to 8 dB or increase it by up to 4 dB, allowing headroom for measured peaks. The displayed correction is an estimate. A quiet intro or a later loud chorus can still affect the result. The app remembers recent estimates for this session, without saving audio.

A saved song level takes priority. Move the Player slider to take over for the rest of the play. Use **Save song volume** only when you want to recall it next time. Switch off **Normalize songs** to return to the unadjusted level. Check the service's own normalization settings if levels change unexpectedly.

For embedded playback use the Windows desktop app. A separate browser, remote device, ambiguous source or missing volume control can prevent matching. Other sounds in the same app may affect the reading. The meter never falls back to the microphone or entire system output. Music-to-Light continues using its own calibrated RMS response.

## Combined playback

Open **Song Request > Player > Combined**. Choose a main provider for plain searches and at least one other provider. Open the selected desktop players and connect their companions first. Combined uses Automatic tracking. Keep the desktop companion connected so the player can verify handoffs.

With Spotify as main, a song title searches Spotify. Use `sc artist title` or `soundcloud artist title` to search SoundCloud. A supported track link chooses its own enabled provider. Conflicting prefixes and links are rejected. **Preview order** checks routing without playing anything. **Save setup** saves your choices. **Start Combined** activates them. Keep that Player open and use Start again after reopening.

To change services later, open **Combined > Setup > Edit services**, choose the main and additional services, then select **Apply changes**. Setup shows the connection and search settings for your selected services. Finish or remove requests for a service before disabling it. Return to a single player to pin a Now Playing source.

**Up next** lists pending requests in groups of ten. Use **Previous** and **Next** to browse the queue. **Pause intake** blocks new viewer requests while playback continues. **Clear upcoming** keeps the current Combined request. The separate **Request Queue** uses **Clear pending** for the same action. Clearing the Deck queue cannot guarantee removal of songs already sent to a desktop player.

**If playback gets stuck**, check Spotify before submitting the song again. Combined waits for a late confirmation without sending another copy. To abandon a stuck request, choose **Force clear** in Player or Request Queue and confirm. In Combined this ends the session and removes the current and waiting requests. You can switch players immediately or press **Start** again. In Spotify mode the reset only clears Spotify requests. The app attempts to remove identified waiting copies where supported. Check the desktop player for music already playing or still queued.

For SoundCloud, use a public track link, an `on.soundcloud.com` share link or `sc artist title`. Combined shows the last rejection near the queue. If search is unavailable, try a public link. A private, restricted, preview-only or over-length track can still be declined.

Requests keep their arrival order even when searches finish out of order. Desktop requests join the native queue, so existing tracks may play first. Resume a paused desktop player to let it advance. Playback confirmation triggers fulfillment for app-managed rewards. Settle linked rewards manually on Twitch. **Stop** ends an embedded track or waits for the current desktop request to finish. Use Skip to advance sooner. Finish or clear remaining requests before changing modes.

Choose resume to return to the main desktop player only when Groby's Deck paused it and the original track and device still match. For mixed background playback choose a saved local playlist. Entries reference the original provider and track ID. Disabled providers are skipped and queued requests take priority at track boundaries.

## Playlists and transfers

**Song Request → Playlists & Transfers → Transfer this playlist** opens Source → Destination or CSV → Check matches. Provider logos, confidence percentages, threshold shortcuts and weakest-first review simplify matching.

Choose Spotify or TIDAL as the source. Select **Liked Songs** or **My Tracks** in the playlist list, alone or alongside other playlists. Favorites come first, followed by playlists in list order. You can also load playlist links from YouTube, SoundCloud, TIDAL or Spotify, or import CSV.

Select a destination and use **Save as** to keep playlists separate, merge them, or add unique tracks to Spotify Liked Songs or TIDAL My Tracks. Review the matches and press the final save button to start. Existing favorites stay in place. If a batch pauses, check the destination before resuming. Sign in with library or collection access in Player setup if prompted.

Spotify account playlists require the desktop companion. TIDAL creates unlisted playlists. YouTube and SoundCloud destinations save matched IDs locally.

Capacity defaults to 5,000 tracks and can increase to 10,000. Original order and deliberate repeats are retained. Destinations can be organized into one playlist, fixed-size parts, artist, album or genre where metadata exists. CSV downloads keep a local copy under **Saved CSV exports**, with an **Open exports folder** shortcut.

## Updates, privacy and uninstall

Save open edits and select **Dashboard > Core updates > Update now** in the Windows app. It checks GitHub, downloads the stable release and verifies it. Choose **Restart to install** when ready. **Check for updates** lets you check without installing. Updates verify checksums, preserve local data and retain a rollback snapshot. Failed startup health checks can restore the previous version; Updates also offers manual rollback.

Core binds to loopback by default. Credentials, grants, playlists, exports, tab choices and logs are created locally and excluded from publication. Supported secrets are protected for the current Windows user. Network connections occur for services you use, including GitHub downloads and update checks, Twitch, Spotify, TIDAL, YouTube and SoundCloud.

Uninstall through Windows **Installed apps** or the Start menu; the uninstaller stops the tray host first.

### YouTube playback

Use the embedded YouTube player in **Song Request > Player**. Paste a YouTube
or YouTube Music track link to queue its video ID. Provider account,
region, advertising and embedding restrictions still apply. Repeated playback
errors pause automatic queue pulls; requests without confirmed playback remain
available for review instead of being silently advanced. Resume after resolving
the player error.

App-managed song rewards complete only after confirmed playback. Linked rewards require review on Twitch.

## Source and tests

Published source includes runtime code, first-party feature sources, licenses and relevant regression tests. Private state, logs, experiments and working archives are excluded.

**GitHub source ZIP or clone on Windows:** extract the entire folder into a
writable location, then double-click **Start-Grobys-Deck.cmd**. On first launch it
downloads the pinned official Windows runtime, verifies its SHA-256
against the included manifest, checks production dependencies against the source
lockfile, and builds the tray launcher using Windows' included .NET Framework
compiler. It runs this checkout's source, including local edits. Later launches
reuse the local runtime. No administrator access or separate Node/Rust install
is needed. Setup restores the bundled runtime, production dependencies, capture helper, WebView2 prerequisite and offline feature packages. Your application source stays in this checkout. The exact archive and checksum are recorded in
[`scripts/source-runtime.json`](../scripts/source-runtime.json). The source and
runtime archive versions can differ; setup verifies their production dependencies
against the source lockfile.

The first runtime download needs internet. For offline source setup, download that exact standard ZIP on a
connected PC, copy it to the new PC, then run the following command from the
source folder (adjust the download path):

```bat
Start-Grobys-Deck.cmd -ReleaseArchive "path-to-the-downloaded-zip"
```

The self-contained ZIP is a separate ready-to-run download; it is not the archive
accepted by this source setup command. Online services and fetching newer packages need internet access.

Pair Hue bridges, discover lights and connect accounts on the new PC. Machine
settings and credentials are deliberately excluded from downloads. Optional
packages remain opt-in under **Packages**; their verified downloads are wired
into Core. Supported systems are Windows 10/11 x64; this is not a macOS/Linux
distribution.

**Development:** install Node 26 LTS and run `npm ci`, then `npm start`. Use
`npm run setup:windows` to prepare the bundled runtime and launcher without
starting Core. This checks the pinned release against your lockfile; after
changing production dependencies, use `npm ci` and build audio from source with
Rust 1.94.0 and the Visual C++ build tools via `npm run build:audio`. Build the
tray launcher with `npm run build:host`. Run `npm test`; browser tests also
require `npx playwright install chromium firefox`. The launcher path installs
production dependencies only; `npm ci` supplies development and test tools.

## Community playlist reward

In **Built-in features → Add to playlist**, create a Channel Points reward or link an existing one with viewer text enabled. Each accepted redemption uses the selected player, enters its normal moderated request queue, and is saved once to a **Community - [provider]** playlist under **Playlists & Transfers > Library**. Repeat contributions do not duplicate the saved song.

Spotify and TIDAL also sync the saved list to the connected music account. TIDAL needs playlist read/write access. For Spotify, prepare the updated companion, fully quit Spotify, and open it with Groby’s Deck again; native playlist writes have automated coverage, with limited live validation. No Spotify Premium account or new OAuth app is required for the companion route. The Library shows pending, synced and uncertain-write states, with account links and explicit retry controls. Local copies remain available while the provider is offline.

For StreamElements widget mode, create the reward in Twitch and paste its ID into **Widget > Add to playlist reward ID**, then regenerate the widget. Widget mode forwards requests only; reward fulfillment/refunds remain manual. YouTube and SoundCloud keep their community playlists in Groby’s Deck.

Spotify Premium setup requires a developer app whose owner has Premium and whose development allowlist includes the user. It uses OAuth PKCE without a client secret. Official-only queue entries cannot be removed individually; the desktop companion supplies that control for its own entries. Live Premium and native community-playlist validation remains limited.

## Watchtime and loyalty privacy

Twitch Integration > Watchtime & points lets the streamer choose **Followers** or **Followers who have subscribed before**. Non-followers receive no saved watchtime or points. A confirmed unfollow deletes that person's record. Follower checks are cached for 30 minutes, with at most 200 new checks per five-minute presence sample. Very large audiences may take multiple samples to verify; unverified people receive no credit.

The selected mode never changes automatically based on chat size or a raid. Subscriber history comes from verified follower chat badges and current Twitch subscriptions; Twitch does not supply a complete history of expired subscriptions before tracking began. Watchtime and points are stored on disk indefinitely, with an 8 GiB default runtime-history budget. Set the cap in Watchtime & points. At capacity, the least recently active users are removed first across accounts. Quotes and settings are protected; there is no fixed user-count cutoff. Indexed storage uses a bounded memory cache. Arena XP remains separate.

**Clip stream** comes with Twitch Integration and appears under **Twitch** in the Button Deck action library. Grant **Create stream clips** in Twitch Connection to use it. The public clipping button preset can be saved before connecting.

### Music favorites

In Song Request > Player, choose TIDAL or Spotify and use **Favorite current song**
or **Remove favorite**. The same actions are available in the deck and automation
builder. They use the exact playing track ID, including songs playing natively.
Sign in with TIDAL collection access or Spotify library access in Setup first.
An older Spotify authorization may need reconnecting to grant the new access.
The action never searches for a similarly named recording or retries an
unconfirmed library write.

The **Hide or block current track** public preset follows the selected player. Spotify hides a song in the current supported playlist. TIDAL blocks it in mixes and radio. Use an updated desktop companion for either action. **Ban current song** remains a separate moderation control for viewer requests.

## Soundboard

In a button's **Actions** tab, choose **Play a sound** or find **Play sound file** in the library, browse for an MP3 or WAV file, and tick the **Outputs** you want. One button can play the same file through several outputs. Volume and repeat behavior are tucked under **Playback options**. Adding or saving a button never plays the file. The same native action works in shared automations, waits and conditions.

Playback happens on the PC hosting Groby's Deck, including when pressed from a phone. Select a virtual audio cable output to feed OBS when one is installed. **Windows default output** follows the current default when playback starts. Default and a named output resolving to the same physical device play only once. Every selected output is prepared before playback starts: a disconnected output fails the action, with no fallback to another device.

**Stop sounds** stops one file or all soundboard audio. Restart and Toggle apply to that file and output combination; Overlap permits another copy. At most eight output streams play together; a sound using two devices uses two streams. Optional library management is available under **More > Soundboard**, or **Soundboard** on the deck toolbar, for renaming/removing files and creating several buttons.

The library supports rename and removal. Removing a file stops that sound and leaves its deck buttons available to edit. Audio files are private local data, streamed from disk rather than preloaded. Each file can be up to 32 MiB and 30 minutes; the library holds up to 512 sounds or 1 GiB. Sound files are user assets and are never included in a source or release publication.

Counters, player statistics and saved season leaderboards also use indexed local storage. Commands read the fields they need; previews keep a small private draft and never alter saved records. Existing JSON statistics are imported once, with a private recovery copy retained. Small deck layouts, settings and the sound library index remain bounded JSON configuration. The watchtime history budget does not delete user-authored media, quotes or arena records.

## After an update

Patch notes open once after an upgrade. Close them with Escape or Close. On the Dashboard, choose Review setup to revisit your guide or Dismiss to hide the reminder until the next update. Settings keeps both Patch notes and Review setup available.
