<img align="right" src="assets/Grobys-Deck.png" alt="" width="84" height="84">

# Groby’s Deck

**A customizable control deck for streamers on Windows.** Run it on your PC and use the same deck from your desktop, phone or tablet. Build a button that switches OBS to your break scene and dims the lights, let chat queue music, or put your audio mixer on a second screen.

**[Download for Windows](https://github.com/NameSRoby/Groby-s-Deck/releases/latest)** · [User guide](docs/USER_GUIDE.md) · [Release notes](https://github.com/NameSRoby/Groby-s-Deck/releases) · [Report a bug](https://github.com/NameSRoby/Groby-s-Deck/issues/new?template=bug_report.yml)

[<img src="assets/screenshots/dashboard.png" alt="Quick Access deck with scene, playback, moderation and lighting buttons beside a volume slider" width="920">](assets/screenshots/dashboard.png)

_Screenshots use demo data. Your deck uses your own scenes, devices and accounts._

## Get started

1. **Install on Windows 10 or 11 x64.** Run the [setup installer](https://github.com/NameSRoby/Groby-s-Deck/releases/latest). Song Request and Twitch Integration are optional and selected by default. You can manage them later under **More → Updates & packages**.
2. **Pick a goal.** On the welcome screen choose **Continue**, select your goals and choose **Start setup**. The guide highlights each tab and control along the way. To come back, open the settings cog and choose **Review setup**.
3. **Make your first button.** Open **Dashboard → Button deck → Add button**. Pick a [public preset](docs/SETUP_AND_PRESETS.md) or an action. Name it, try **Test → Run simulation** and save. [Try separate tap and hold actions](docs/CONTROL_DECK.md#try-a-tap-and-a-long-press) or [import a button recipe](docs/CONTROL_DECK.md#move-a-button-to-another-deck).

On the PC, open the **network icon → Local network access** and enable **Allow full controls on my private network**. Choose **Save network access**, then **Show link & QR code**. Scan from a device on the same trusted network. Anyone with the address on that network gets full control.

## What do you want to do?

| Task | Where to start | What you can do |
| --- | --- | --- |
| [Run a scene change](docs/CONTROL_DECK.md#obs-buttons) | **Button deck → OBS connection** | Connect OBS, choose a scene or source and add a light profile to the same button. |
| [Mix audio](docs/CONTROL_DECK.md#audio-mixer-and-slider-docks) | **Button deck → Audio mixer** | Keep app volumes within reach. Use [soundboard buttons](docs/USER_GUIDE.md#soundboard) to play a clip through one or more outputs. |
| [Set up chat](docs/TWITCH_AUTOMATIONS.md) | **Twitch Integration → Rewards & automations** | [Simulate a poll announcement](docs/TWITCH_AUTOMATIONS.md#try-a-poll-announcement), create a command, schedule a message or trigger an action with Channel Points. Add [variables and counters](docs/COMMAND-VARIABLES.md) for dynamic replies. |
| [Control lighting](docs/USER_GUIDE.md#lighting) | **Lights → Fixtures** | Connect supported Hue, WiZ or Govee lights. Save looks as profiles and choose what viewers can change in **Viewer Controls**. |
| [Sync lights to music](docs/USER_GUIDE.md#music-to-light) | **Lights → Music-to-Light → Audio & lights** | Compare two looks with virtual lights, then choose a source, calibrate and preview your room. |
| [Design an OBS overlay](docs/OVERLAY-DESIGNER.md) | **Overlay Designer** | Arrange chat, goals and text, preview with sample data and copy the Browser Source URL into OBS. Use **Song Request → Overlay Designer** for a dedicated now-playing card. |

[<img src="assets/screenshots/obs-button-builder.png" alt="Choosing an OBS action for a deck button" width="48%">](assets/screenshots/obs-button-builder.png)
[<img src="assets/screenshots/overlay-designer.png" alt="Arranging widgets on the overlay canvas" width="48%">](assets/screenshots/overlay-designer.png)

**Make the workspace yours.** Open the settings cog → **Choose tabs** to move workspaces between the main bar and **More**, or hide the ones you don’t use. Choose **Normal**, **Compact**, **Spacious** or **Side navigation**. The [button editor](docs/CONTROL_DECK.md) also supports folders, keyboard triggers, toggles, timed sequences and conditions.

## Take song requests from chat

Choose **Take song requests** in the setup guide, or follow these steps.

1. In **Twitch Integration → Connection**, select the permissions you need and sign in with your broadcaster account.
2. In **Song Request → Player → Setup**, [connect your player](docs/USER_GUIDE.md#optional-features).
3. Open **Twitch Integration → Rewards & automations → Built-in features → Song Request**. Choose **Chat** for `!sr`, **Channel Points** to manage a reward, or **Existing reward** to link a text-required reward you manage on Twitch. [Check how refunds and intake work](docs/SETUP_AND_PRESETS.md#built-in-viewer-controls) before testing.

[<img src="assets/screenshots/song-request.png" alt="Song Request player with playback, queue and moderation controls" width="920">](assets/screenshots/song-request.png)

- **One queue across players.** Use YouTube, Spotify, SoundCloud or TIDAL. In [Combined](docs/USER_GUIDE.md#combined-playback), choose a main player for plain searches. With Spotify as main and SoundCloud enabled, `!sr artist title` searches Spotify and `!sr sc artist title` searches SoundCloud. Supported track links select the matching player. Requests stay in arrival order. If a stalled handoff prevents switching players, use **Force clear** in Player or Request Queue and check the desktop queue.
- **Match loudness across songs.** Turn on [Normalize songs](docs/USER_GUIDE.md#save-song-volume) to gradually match local playback. Move the slider to take over for the rest of the song. Saved levels take priority.
- **Remember a track’s volume.** Adjust the player and choose [Save song volume](docs/USER_GUIDE.md#save-song-volume) from the player or a deck button. The level applies once on the next play. Later adjustments only change the saved level if you save again.
- **Bring your playlists.** In [Playlists & Transfers](docs/USER_GUIDE.md#playlists-and-transfers), select playlists alongside Spotify **Liked Songs** or TIDAL **My Tracks**. Review matches before keeping lists separate, merging them or adding tracks to favorites. Mixed local playlists store track references.

Player availability depends on your account and region. Spotify and TIDAL desktop playback require their companion connections.

## Install, update and troubleshoot

- **Portable copy** — Extract the entire self-contained ZIP to a writable folder and run `Groby's Deck.exe`.
- **Update** — Save open edits. In **Core updates**, choose **Update now**, wait for verification and select **Restart to install**. If the app fails to reopen, run Setup in the existing installation folder. Keep the folder and its data.
- **Exit** — Closing the window keeps the deck running in the Windows tray. Choose **Exit** there to stop it.

<details>
<summary>Windows requirements, download checks and source setup</summary>

Windows 10 x64 requires build 19041 or later. Per-app audio capture requires build 20348 or later. Windows 11 is recommended for Music-to-Light. Protected audio may be unavailable.

The desktop app uses .NET Framework 4.8 and WebView2. Setup includes the offline WebView2 installer. Portable users can run `scripts/install-webview2.exe` if needed. Windows builds are unsigned. Compare your download’s SHA-256 hash with `SHA256SUMS.txt` on the same release.

**Code → Download ZIP** gives you the source. Run `Start-Grobys-Deck.cmd` to download the verified runtime for a [source installation](docs/USER_GUIDE.md#source-and-tests).

</details>

Your settings, pairings and credentials live on your PC. Connected services use the internet. Review third-party mods before enabling them. Remove account details, tokens and private paths from bug reports.

[Windows setup](docs/WINDOWS_SETUP.md) · [Device and service limits](docs/REPOSITORY_HEALTH.md) · [Contributing](CONTRIBUTING.md) · [Development](docs/DEVELOPMENT.md) · [Mod author guide](docs/MOD_AUTHOR_GUIDE.md) · [Mod SDK starter](packages/mod-sdk/starter) · [Mod API](docs/MOD_API_REFERENCE.md) · [App API](docs/API_REFERENCE.md)

Licensed under [Apache-2.0](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md).
