# Dashboard button deck

Choose **Dashboard > Button deck** to switch from the overview. Your pages and
mode are saved on this PC. Localhost, the desktop window and an enabled LAN
browser use the same controls and current state.

Saved **Light profiles** appear automatically in the action library. Their default
bulb buttons show one backlight LED per included fixture, using the profile's
saved colors, white temperature, brightness and power. This appearance follows
profile edits. Public presets like **Sunset** use all configured stream lights
on this installation. Changing backlight brightness alone keeps those colors.
To restore automatic colors after a manual override, open **Appearance** and
select **Use fixture / profile colors for the backlight**.

New decks start with a **Quick Access** page containing playback, player volume,
request intake, quick song and requester bans, lighting, rewards,
Discord and broadcast clipping, plus a separate **Audio mixer** page. Older saved
decks acquire that mixer page once; removing it later keeps it removed. Add your own pages when useful; page tabs appear
only when there is more than one page. Existing saved layouts are retained.
Unavailable controls explain which connection, package or permission is needed.
Playback and moderation retain the existing owners and current-track checks.
Auto-Rave and Music lights each use a single toggle. Labels and LEDs follow the
current automation or light-session owner, including changes from another device.
Explicit start/stop and enable/disable actions remain available for macros that
need a fixed outcome.

**Save song volume** remembers the slider for the current service and track, including Combined requests. A saved level overrides automatic loudness matching. To change it, move the slider and save again. To return to the shared setting, choose **Forget** in the [Song Request player](USER_GUIDE.md#save-song-volume).

**Request mode** switches the saved Song Request method between chat (`!sr` / `!songrequest`) and Channel Points. Connect Twitch and grant chat read access to switch to chat. This pauses a managed song reward. With Channel Points selected and no linked reward, chat fallback remains available. Changing modes preserves queue pauses and command permissions.

To create or link a reward, use [Built-in features](SETUP_AND_PRESETS.md#built-in-viewer-controls). Pause external rewards on Twitch before switching. The button cannot manage them.

Buttons are saved configuration backed by the action library. Starter buttons can
be edited or removed; they do not contain a particular user's account, network
address, OBS scene or audio device. Each Windows installation discovers its own
devices, apps, rewards and OBS objects. System audio and microphone controls follow
that computer's current default devices. Specific device/source buttons must be
selected again if their target is missing on another PC; they never silently
control a different target. Account authorization and OBS
connection setup belong to the Windows installation hosting Core. LAN devices
operate that host through the same action library.

## Make it yours

Fresh decks use eight columns on desktop and tablet, two on phones, rounded
acrylic buttons, crimson backlighting and icons with text. These are appearance
defaults only; existing saved layouts, button actions and custom styles are retained.

Choose the **+** tile, find an app or mod action, then save. **Edit** lets you drag
buttons into order with a floating preview and live insertion position, tap them to customize, or remove them. **Undo** restores the
last layout change. Add pages with **+ Page**, and choose a folder behavior to
open another page. Editing a button never executes its action.

Use **Run an action** for the library, **Create a toggle** for alternating presses or **Open a page** for navigation. **Adjust a value**, **Play a sound** and **Send a chat message** appear when supported by the action library. For a toggle, add an action under each press and customize both states in **Appearance**.
Choose a task such as **Lighting**, **Playback**, **OBS scenes**, **Stream modes** or **Reusable steps** to narrow the library to connected features. **All** clears the task filter. **Build a sequence** starts empty. **If / otherwise**, **Pick one** and **Wait for a state** open the corresponding flow block for you to configure.
Choose **Run an action** to search and filter the library. Existing buttons open directly in the editor. Choose **Add action** in a specific press or branch to open its picker. **Back** or Escape returns to the flow without adding a step. Click the button icon beside its name to edit its appearance.

In **Edit**, drag by the handle. Moving forward inserts after the target, moving back inserts before it. The preview shows the final order. Drop on **Add button** to move to the end or press Escape to cancel. A cancelled drag does not change Undo history.

The button editor has four tabs. **Actions** contains the
library, button behaviour, keyboard trigger, press/hold flows and sequence
controls. Appearance contains icons, colours, backlight, backgrounds, toggle
faces and slider style/orientation, with a live preview. Slider movement and snap
increments stay in Actions. Name and page position are shared above the tabs.
Switching tabs preserves your draft. Save and Close remain visible while the
content scrolls, including on phones. Arrow keys, Home and End navigate the tabs.

### Try a tap and a long press

1. Choose **Press and hold**. Under **Button pressed**, choose **Add action** and pick the usual action. For example, choose a lighting profile for the desk.
2. Under **Button held**, choose a different action, such as a second lighting profile.
3. Open **Test**, select **Press** and choose **Run simulation**. Repeat for **Hold**. Check the planned action names before saving. For a toggle, compare **First press** with **Second press** instead.

Test runs use the draft and never send input, operate devices, change the live toggle state or post to chat. For sliders, supply a sample value. For folders, preview the destination. Reported device states stay fixed throughout a test. Choose **Match all** or **Match none** to explore branches and timeouts. **Try another draw** varies a random choice. Wait totals are estimates and may include simultaneous waits. A successful simulation cannot verify a hardware response, nested automation or live permission.

For a saved button, the **Test** tab also shows up to six recent runs from the last 48 deck attempts in this Core session. Expand an entry to see the gesture, outcome and up to 32 recent steps. Editing the draft does not change those entries.

### Move a button to another deck

Open **Recipes** and choose **Export current draft**. Review the JSON before sharing it, especially typed text, messages and URLs. Keep private information out of shared recipes. Local artwork and keyboard bindings are excluded.

On the destination deck, choose **Add button → Recipes**, select the file and match linked actions, resources or folder destinations. Review any missing settings and choose **Open as new draft**. Reconnect local files in **Actions** and check **Test** before saving. **Back to previous draft** returns to the editor you had open before import. Importing alone does not save or run the button.

The Edit toolbar offers **Display** and **Buttons per row** directly. Row changes
apply to the current phone, tablet or desktop size. **Auto fit** keeps icon and
text together when they fit, alternates them when crowded, and uses the icon on
very small tiles. Choose icon/image only, text only, icon + text, or an eight-second
icon/text cycle yourself. **Each button's setting** uses its individual display
choice. Reduced-motion mode keeps alternating buttons on text. Volume sliders
keep their interactive control visible.

In Edit, drag anywhere on a button to reorder it with mouse, touch or pen; a tap
opens its settings. Drag near the top or bottom edge to scroll a long deck.
Scroll the page from outside the buttons. Focus the move grip and use an arrow key to move
one position with a keyboard. Undo restores the last layout change.

- Run ordered action sequences with optional delays.
- Alternate between two sequences on successive successful presses.

Choose **Create a toggle** or **Toggle · first / second press** to build your own.
Use **Add library action to** to choose the first or second press, then select
actions. Each sequence can contain several functions and delays. Set the initial
state and the state after the first press with separate labels, icons and LED
colors. Only a successful press advances it; failures, holds and cancelled actions
keep the prior state. Connected screens share this state. Custom toggles track
Groby’s Deck's successful commands, not changes made in other apps, and start at the
first press after Core restarts. Built-in owner-confirmed toggles read the actual
service state instead.

- Add a separate hold action; Shift+Enter also runs it with a keyboard.
- Use a volume slider for an action that declares a slider control.
- Customize symbols, titles, image-only, image plus text, or text-only display.
- Upload PNG, JPEG or animated GIF images and choose static or cycling backlight tints.
- Press **Choose from icon library** for 250 bundled icons across audio, media,
  streaming, lighting, chat, moderation, clips, devices and navigation. Search by
  name or purpose, filter by category, choose an icon color and press **Use icon**.
  Save the button to keep it. Icons work offline and from LAN browsers; selection
  never executes the button. Custom symbols, images and GIFs remain available.

Images, layouts and macro parameters stay in the private runtime directory.
Button presses are single-flight. **Stop running actions** cancels future steps;
completed external actions retain their result. Failures stop a sequence.
Open-target, hotkey, typing and media-key actions run on the Windows PC hosting
Core, including when pressed from a phone. Keyboard actions target its current
desktop/application; provider controls use their dedicated owners.

## Timed actions and sequences

In the button editor, build the **Press action** from top to bottom:

- **+ Add action** targets that press or branch. Choose a function in the library to add it.
- **+ Add wait** inserts a timer; choose seconds, minutes or hours.
- Under **More steps**, **Action → wait → action** creates a timed-action starter. Choose what happens
  first, how long it stays that way, and what happens afterwards. For example:
  set an OBS source visible → wait 10 seconds → set that source hidden.
- Under **More steps**, **Wait first** delays the start. Add more action/wait blocks to continue the chain.
- Duplicate, move or remove individual steps. The old sixteen-step cutoff is gone;
  the saved deck still has its ordinary overall size limit.

**Repeat & stop settings** sets 1–1,000 repetitions. Enable **Press again to stop a
running sequence** to make that same button stop it; **Stop running actions**
stops all running sequences. Waiting/running status shows the current step and
repetition. First/second-press and optional hold sequences remain available.

Each wait can last up to 24 hours. Timers run on the Groby’s Deck PC and continue
when a phone disconnects or the deck closes. Core must stay running; interrupted
sequences do not resume automatically after restart. Stop cancels remaining steps.
Ordinary actions retain their result; Remember / Restore blocks also restore saved
values. Actions use their normal permissions and stop the chain on failure.

## Write or copy a button

Choose **Add button** and use **Quick actions** for a keyboard shortcut, text,
an app or website, or an OBS action. **Save as copy** keeps the original button
and places your edited copy beside it without duplicating its keyboard trigger.

Choose **First press**, **Second press** (on a toggle), or **Hold action**, then
**Edit script**. The editor shows the current flow as deck instructions.
**Insert action** supplies the exact ID and settings for an available action.
**Apply to draft** converts the instructions into editable blocks. Check them
and save the button. Cancel leaves the original flow alone.

This example picks a phrase and types it into the focused window after a short
wait. Each press picks independently.

    wait 500ms
    random
      type "Welcome!"
      type "Thanks for joining!"
    end

Use **Pick one** in the visual editor for the same behavior. Each child is one
choice. Group several actions under **In order** to keep them in a single choice.
Commands include `keys "F13"`, `open "https://example.com"`, and `run` followed by
an action ID and its JSON settings. Finish each `repeat`, `if`, `sequence`,
`parallel` or `random` block with `end`. The script editor accepts deck
instructions only. It cannot run arbitrary JavaScript or shell commands.
Review pasted scripts carefully because saved buttons can type into other apps.

## If / Then flows and temporary changes

Choose **Add action** where the next action belongs, including inside either branch. First press, second press and hold each have their own flow. Use **More steps** for additional flow controls.

- **Add condition** reads an action's current available, active, muted, numeric or
  status value, then runs **Then** or **Otherwise**. Unknown state stops the flow.
- Use **Match** to require all conditions or accept any of them. Nest conditions to combine the two rules.
- **Wait until** can continue immediately if the state already matches, or wait for the next change. Set a time limit and add an **On timeout** branch if the device might never reach the expected state.
- **Pick one** can favor certain choices with weights or shuffle to avoid immediate repeats.
- **Do together** starts up to eight actions at the same time. **Do in order**
  keeps a sub-sequence ordered inside a Together block.
- **Repeat block** repeats just that part of the flow.
- **Remember current values** snapshots supported OBS visibility, scenes, filters,
  mute and volume values, and Windows audio mute/volume before changing them.
- **Restore previous values** returns those exact values. Stop, failure and normal
  shutdown also attempt cleanup. Irreversible actions such as messages or ads
  cannot be undone. A sudden Core exit cannot send restoration commands.

For example: Remember → mute mic 1 and unmute mic 2 → Wait 2 minutes → Restore.
OBS microphone actions affect the stream; Windows microphone actions affect the
device. An outstanding temporary flow prevents another deck/automation flow from
changing the same remembered target.

Twitch rewards, chat commands, events and timers use this same builder in
**Twitch Integration → Rewards & automations**. Saved automations appear under
**Twitch automations** in the deck library with Start/resume, Pause, Start/pause
and timer Restart actions. See [Twitch automations](TWITCH_AUTOMATIONS.md).

## Style and presets

Open **Button settings > Style & presets** and choose whether to style **All
buttons**, the **Current page** or one named button. Five presets are available:
**Crimson glow**, **Ice blue**, **Warm amber**, **Aurora color cycle** and
**Backlight off**. Custom style controls adjust backlight color, brightness,
steady light or a slow three-color cycle, and cycle duration from 1-30 seconds.

**Keep current colors & effects** is selected when the panel opens. Choose a
preset or custom setting, then **Apply style** to save it. Actions, pictures,
animated GIFs and labels are preserved; Undo is available on the deck.
The **Individual buttons** tab lists your controls and opens their existing
editor for actions, picture/GIF, symbols, text, colors and effects. It also offers
**+ Add a button**.

**Button background** offers **None**, **Smoke**, **Aurora** and **Embers** with
speed and strength controls. Set one button in its appearance editor, or apply
it to all buttons/a page through **Style & presets**. Choose **Keep current
colors & effects** to change only the background. **Pause effects** in the deck
toolbar also appears in fullscreen. System reduced-motion settings disable
these animations; hidden/offscreen buttons pause their motion. Labels, artwork,
actions and status lighting remain separate from the background.

## Layout and fullscreen

Buttons start with the Square shape, 28px corners and a cranberry backlight.
A recessed LED source sits under a separate clear acrylic face, with a raised
edge and pressed-down response. Each button's **Backlight brightness** runs from
0-100%; its static or cycling **Backlight color** tints the light behind the face.
**Master backlight** in Layout adjusts the whole deck from 0-100%. Zero switches
the LED off; text, images and actions remain available.

The LED also reports live status: green means active/ready, amber means paused,
muted or waiting for confirmation, red means unavailable or a confirmed failure,
and slate means inactive or unknown. Approved mods can provide their own status
colors. Status overrides the resting color cycle and updates when the owner
changes, including from another device. One-shot completion lights green for about
700 ms, then restores the normal backlight without waiting for another status update;
failure feedback expires after eight seconds. A pending clip stays amber until
Twitch confirms it. Multi-action macros combine their steps' feedback, and a lost
status connection becomes neutral instead of retaining a stale green light.

Use **Layout** and **Page settings** in the top control bar; the bar stays visible
while editing a long deck. Open **Layout** for separate desktop, tablet and phone row counts (1-12), spacing,
corner radius, label size, shape and status labels. Preview changes before saving;
closing the panel discards the preview. Reset previews the defaults. Dense rows
scroll horizontally when necessary to keep controls usable.

Choose **Fullscreen** to show the current page of buttons and enabled status widgets. The small exit
control or Escape returns to the dashboard. The user gesture requests native
fullscreen when supported and permitted. If unavailable or denied, the button
view fills the available viewport; browser or desktop window chrome can remain
visible in that fallback.

## Reward and light controls

**Windows controls** opens direct controls for system output and apps with audio
sessions. Choose **Microphone** for the current Windows input. Specific connected
devices are also available from the action library. Adjust
volume or mute in the popup. Each **+** menu can pin a volume slider, mute toggle
or a button that reopens that target's popup. App pins follow the executable name
across process restarts. Saved app faders and apps seen during this run stay
adjustable in Quick Access and the Windows mixer before playback. **Idle** shows
the last known level or the pin's starting value. Simply opening the deck
doesn't apply it. Drag, tap **+** or **−**, or enter a percentage to set a
**Pending** level. Deck applies only the latest edit when Windows exposes that
app's audio session, even if the dashboard is closed. Removing the last volume
pin for that app or stopping Core clears the pending change. **Check volume**
means Deck couldn't confirm the change. Check the app before trying again.
Mute, sequences and automations still require a live session.
An app with several sessions shows mixed levels honestly, and changing its level
applies to all current sessions for that app. Default system and microphone pins
follow Windows' current default devices; individual device pins stay tied to that
device.

Microphone controls change the Windows input device, while Discord mute affects
Discord only. Media previous/play-pause/next/stop commands are available in the
same panel and can also be pinned. These are working controls on the Core PC;
they also work through the enabled LAN browser. Pinning or opening a popup never
changes audio. Changes in Windows are reflected in the panel and pinned controls.

Tap a fader's percentage to enter an exact value. Drag feedback is immediate while
writes run in order and coalesce to the latest value; status polling cannot pull
the fader back during an adjustment. With a connected TIDAL companion, its app
fader updates TIDAL's saved native volume, which survives track changes, and confirms
the observed Windows mixer level. If a single session settles at a different
level after TIDAL confirms the change, Deck adjusts that session and checks
the result. A missing or uncertain confirmation never triggers another write.
With snapping enabled, the plus and minus buttons move to the next snap point
in the chosen direction. Exact percentage entry still accepts individual values.
The enabled companion bridge reconnects after
Core restarts without requiring the Player page to be open. Other app faders use
their Windows mixer owner.

The **Player volume** control is separate. With a connected TIDAL companion it shows the requested slider position within the configured output range. TIDAL normalization can change the Windows session level independently.
For TIDAL faders, fully quit TIDAL, including its tray icon, and update the companion in **Song Request → Player → TIDAL → Setup**. Reopen TIDAL and check the connection. For changes between songs, check [saved volume and optional auto-leveling](USER_GUIDE.md#save-song-volume).

Rewards support three arrangements: an individual managed-reward toggle, one
toggle for all managed rewards, or a **Reward controls** button that opens a
compact panel. The action library lists the current managed rewards by name.
Inside the panel, **+** pins an individual reward toggle to the current deck page.
The button stays tied to that reward; removing it from Twitch makes the action
unavailable. Controls retain current owner state, and song rewards remain paused
while request intake is closed or unavailable. The Overview also uses one
pause/resume control for all managed rewards.

Lights support a saved command for one fixture, a command for all enabled lights,
or a **Quick light controls** button that opens a compact panel. Choose a light
or **All lights**, then adjust color and brightness directly. **Turn on** and
**Turn off** control power. These commands take over the selected lights from
an active effect.
**+ Add this setting to deck** saves a button for the selected target, color and
brightness; it applies the setting only when that new button is pressed.

## Keyboard buttons

Choose **Quick actions → Keyboard key** or add a **Keyboard shortcut** action to any macro.
Pick a rare key from **F13–F24**, optionally combined with Ctrl+Shift, or enter
another valid key combination. Input runs on the Groby’s Deck PC, including from LAN.
The optional delayed Send button lets you focus another app before sending a key.
It cancels if the editor is closed. Saving a button never sends input.

Existing Discord microphone/deafen buttons migrate to F13/F14 macros while keeping
their appearance and position. These report key execution, not the other app's
state. The legacy accessibility mod is disabled by default. Groby’s Deck does not
launch, restart or close Discord.

## OBS buttons

Press **OBS connection** on the Dashboard or in the Button Deck toolbar.
Use **Scenes** to select a live scene or **Collections** to switch between
existing OBS scene collections. OBS profiles hold output settings separately.
Scene buttons stay tied to the collection in which you created them. Choose
**Use action in editor** to add an OBS action without leaving your current draft.
For scene, source and filter buttons, press **+ Add button → Create an OBS button**.
OBS Studio 28 and newer includes
the required WebSocket server; there is no separate plugin to install.

In OBS, open **Tools → WebSocket Server Settings**, enable the server and press
**Apply**. Keep authentication enabled. In Groby’s Deck, press **Refresh OBS list**,
then **Connect this PC’s OBS**. This explicitly imports the existing local
connection without editing OBS settings or restarting OBS. For OBS on another
PC, expand connection details and enter its private IPv4 address, port and password.
Passwords are protected for the Windows user and never returned to LAN browsers.

The builder reads **When this button is pressed → choose an object → choose an
action**. Select a source first, then choose show/hide, audio or one of its actual
filters. Options adapt to the selected object. Visibility can target one scene/group
and source instance, or **All scenes and groups**. An all-scenes toggle shows every
matching instance if any are hidden; otherwise it hides them all. Filter and audio
controls already apply to the shared source across scenes. Give the button a label and
add it to the current deck page. Available objects include program scenes, Studio preview
scenes and transitions; source/camera visibility inside a scene or group;
microphone mute and volume; individual filter enable/disable; Studio Mode,
streaming, recording, virtual camera and replay saving where supported by OBS.
These are user-created controls; opening the builder and adding buttons does not
run them. Pinned OBS actions also appear in the normal macro action library.

**Preview selected scene** requests a small snapshot without switching scenes.
Optionally use that snapshot as the button image. It is a captured image, not a
continuous video feed. Existing button image/text, color, backlight and layout
settings still apply. Use Edit to customize the result. Hiding a camera source
affects that scene instance; it does not power off the camera or mute its microphone.

Buttons follow OBS events for feedback and use the same Core connection from
localhost, the desktop app and LAN phones/tablets. Missing sources, disconnected
OBS and different scene collections stay explicit. Connection recovery never
replays an uncertain command. Groby’s Deck does not start or stop the OBS application.
See the [OBS remote-control guide](https://obsproject.com/kb/remote-control-guide)
and [official WebSocket protocol](https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md).

## Twitch clips

Open **Twitch Connection**, select **Create stream clips**, then complete **Start
device login** or **Update Twitch access** and check authorization. The setup
shortcut opens the same permission chooser. Clip access uses the broadcaster
connection with the additional `clips:edit` scope. A selected checkbox is a choice
for the next authorization; the **Granted** badge confirms current access.
**Clip broadcast** uses the built-in **Twitch → Clip stream** action. It requests a
clip from the current channel and stays pending until Twitch confirms the result.
Existing clip buttons keep their title and duration settings when upgrading.

**Allow !clip in chat** defaults off. When enabled, viewers can use `!clip` or a
title such as `!clip 3k on tracer`. Choose everyone or broadcaster/moderators.
Chat commands also need **Read chat commands**; posting the clip link needs **Send
chat replies**. Chat and button requests share a cooldown
and duplicate protection; uncertain requests are not blindly retried. Clips need
a live broadcast and clipping enabled on the channel.

In **Connections → Twitch → Clip title moderation**, title filtering is on by
default. The offline English profanity filter replaces matching words with
exactly `****` before a custom title is sent to Twitch. It covers both button/mod
titles and `!clip` titles. Add blocked words or phrases in any language and allowed
exceptions, one per line. Custom entries match whole words/phrases without regard
to case; allowed exceptions override matches inside that phrase. Each list allows
128 entries of up to 64 characters. The English filter also detects common
disguised spellings; use **Test filter** to check your choices without making a
clip. Choose **Reject the clip request** to block the request instead of masking,
or explicitly switch filtering off. Press **Save title filter** to apply changes.
Rejected titles never create a clip or consume the shared cooldown. An empty
title continues to use Twitch's broadcast title; existing clips are not edited.

## Custom mod functions

Visible decks share one live status feed. Fast controls refresh up to twice a
second, while slower external checks run independently; confirmed action results
appear immediately. Unchanged views send no updates and hidden decks disconnect.
Opening more LAN screens does not start more polling loops.

The included **Dice Roll** example adds a configurable die and shows each result
on its button. Add your own mods by dropping a folder or ZIP into `mods`, then
confirm Activate in Mods. A mod contributes an action
that names an existing provided capability method, parameter schema and defaults,
plus an optional state method for live feedback. Those functions appear in the
button library with the mod's symbol and title.

Mods retain normal permission approval and runtime limits. Changing requested
or provided capabilities requires approval again. Installing a package or editing
a button does not grant account, capture or hardware permission. See the mod SDK's
`contributes.actions` contract; browser scripts are never evaluated as functions.

## Status widgets

In the button deck, press **Edit, then + Add widget**, or choose a starter set.
Widgets appear above the buttons. Defaults use small text, compact cover art,
thin progress bars and a transparent background. Nothing is added automatically.

**Current requester** shows the person whose request is playing, or **No requester**
when the playback owner has no confirmed requester. **Next requested song** is a
separate widget: it shows the next queued request and its requester, or **No song**.
Neither replaces the independent **Now playing** widget. The **Music & requests**
starter set adds all three. Optional extra details show the current request's title
or the upcoming song's artist; cover art is optional for the upcoming song.

Move widgets with the arrows or drag them while editing; remove them with the remove button.
Choose a maximum number per row; narrow screens use fewer columns automatically.
Each widget has its own title, width, size, surface, color and relevant details.
Cover art, progress, requester and next-song information can be switched separately.
Extra lists and richer surfaces are optional. Enabled widgets appear in fullscreen
by default; switch off **Show in fullscreen** to hide them there.

Available widgets cover music, requests, stream elapsed/start time, viewers,
followers, subscribers, clips, timestamps, OBS, rewards, connections and a clock.
Music clocks advance locally; account totals share cached reads across LAN screens.
Subscriber totals and recent follower names need their optional Twitch access
groups under Connection. Existing authorization choices are preserved.

**Mark moment** saves a local timestamp against a confirmed Twitch or OBS stream,
using the time the button was pressed. Open **Notes & history** to add a description,
review moments or export them as text. VOD links appear when Twitch provides a
matching recording. A **Save stream timestamp** action is also available in the
macro library. Local marks need no extra Twitch write access. The separate Twitch
marker action explicitly requires broadcast-marker access, a live broadcast and
VOD storage; it never substitutes a local success for a failed Twitch write.

## Manual Rave toggle

Choose **Start Rave · until restored** in the action library to add **Rave / restore**.
Press it to start the selected Music-to-Light fixtures and profile; press again to
stop and restore their previous states. It continues across track changes without
a song timer. Capture and light-output permissions are still required. The timed
**Start Rave** action remains available separately.

Its default acrylic backlight has one LED per assigned fixture, using the saved
palette while idle and the chosen Rave palette while running. Ambient and off
fixture roles affect LED brightness. The status label confirms whether lights are
running. You can override the backlight in button appearance settings.

## Fullscreen screens and keyboard triggers

In **Edit > Layout**, choose **Fullscreen navigation > Screens** to fit buttons
into separate fullscreen screens. Swipe left/right to change screens, or use the
small Previous/Next controls. Swipe navigation is optional. Widgets stay above
the buttons on every screen; tall widget lists can scroll independently.

Enable **Keyboard screen navigation** to use the selected Previous/Next keys.
Click a key field and press the key or combination you want. **Enable button
keyboard triggers** also lets each button's **Keyboard trigger** run its actions
while Groby’s Deck is focused. A macro can contain any supported action. Triggers
ignore held-key repeats, edit mode, dialogs and text fields. Duplicate triggers
on a button page or conflicts with navigation keys must be changed before saving.
These are browser-focused controls, separate from keyboard-output actions that
send a key to an application on the Windows host.

Swipe navigation changes screens immediately when the gesture ends, with no slide
animation. Complete rows use the available height before overflow moves to another
screen. Navigation also moves between configured deck pages at their boundaries.

## Audio mixer and slider docks

The Audio mixer page presents system output and live Windows app sessions in one
row. The Song Request fader sits beside the selected native music player's fader.
Song Request volume respects its configured output range. If its native companion
is disabled, a uniquely identified Windows music-player session supplies volume;
an ambiguous or unavailable target fails visibly rather than controlling another app.

In **Edit > Layout**, choose vertical or horizontal sliders and their shared dock:
left/right for vertical, top/bottom for horizontal. Alternatively, keep sliders on
the Audio mixer page. Dock placement applies to the deck, including edit mode;
individual buttons do not need placement rules. Acrylic button-style faders remain
an appearance choice. Changes paint locally during a drag while writes coalesce;
older status updates cannot pull the thumb back during the interaction.

On touchscreens, drag in a fader's direction to adjust volume; sideways screen
swipes over vertical faders leave volume unchanged. In fullscreen paging mode,
hold a horizontal fader briefly before dragging it so ordinary page swipes can
pass across it. Keyboard and mouse range controls remain available.

Use the large **+** and **−** controls for precise adjustments. Tap for one step,
or hold to change the level slowly. Releasing, cancelling or leaving the deck
stops the repeat. Tap the percentage to enter an exact number.

Faders use a slim visible rail with a broad transparent touch area, a centered
thumb and no surrounding acrylic panel. A vertical desktop dock centers the
control beside the button grid.

For TIDAL, connect its companion so adjustments change the player's saved volume.
Windows session-only changes can be overwritten on the next song. Client updates
can replace the companion; check TIDAL Setup if that connection disappears. Choose
your desired level again after connecting.

Enable **Edit > Layout > Fill available space with audio sliders** for longer
vertical travel or wider horizontal faders. This option adapts to the screen and
keeps labels and controls visible.

**Fullscreen touch feedback** and its **Sensitivity** slider appear directly in
deck Edit mode. Feedback is off by default and applies only to touch use in the
fullscreen deck. Higher sensitivity gives more frequent slider ticks; it does
not change device vibration strength. Unsupported browsers show a disabled option.
Hardware and device settings can prevent vibration even when the API is available.

The action library also offers **Next song**, **Previous song**, and **Media player
play / pause**. These target the selected native TIDAL, Spotify or Apple Music
session on the host, including from a phone or tablet. They never fall back to a
global key that could reach another app. Embedded players retain their request
controls. **Skip request** separately moderates the current
managed request and requires an identified request.

Enable **Snap sliders to the chosen increment** in Layout and choose 1–100% steps.
With snapping off, native audio has its normal 1% resolution. Individual fader
buttons can inherit this setting, use Smooth, or set their own snap increment in
the button editor. Endpoints remain reachable even when the chosen step does not
divide 100. Changing this preference never changes the actual volume by itself.

## Shared button screen

In **Edit > Layout > Button screen background**, select a private PNG, JPEG or GIF
up to 8 MiB, or a muted MP4/WebM up to 16 MiB. Choose fit and brightness, then save.
One media surface spans the button faces and respects rounded corners and gaps.
Video pauses when hidden and releases playback when removed. This media remains
local runtime data and is excluded from source and release archives.

## Soundboard actions

Choose **Play sound file** in a button's Actions tab, browse for an MP3 or WAV, then select one or more host-PC outputs. Volume and repeat behavior are optional. These are ordinary `native.soundboard.play` actions with the same waits, repeats, conditions and keyboard shortcuts as other buttons. The optional Soundboard library can manage files or generate several buttons. `native.soundboard.stop` stops one clip or all clips. See [Soundboard](USER_GUIDE.md#soundboard) for limits and output behavior.
