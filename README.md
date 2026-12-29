<img align="right" src="assets/Grobys-Deck.png" alt="" width="84" height="84">

# Groby’s Deck

**Your stream. Your controls. Your deck.**

Switch OBS scenes, mute your mic, change the room lighting and manage song requests from one screen. Run Groby’s Deck on your Windows PC and control it from your desktop, phone or tablet.

[Download for Windows](https://github.com/NameSRoby/Groby-s-Deck/releases/latest) · [User guide](docs/USER_GUIDE.md) · [Release notes](https://github.com/NameSRoby/Groby-s-Deck/releases) · [Report a bug](https://github.com/NameSRoby/Groby-s-Deck/issues/new?template=bug_report.yml)

[<img src="assets/screenshots/dashboard.png" alt="Quick Access deck with playback, moderation, lighting and volume controls" width="920">](assets/screenshots/dashboard.png)

_Screenshots use demo data and simulated connections. Your buttons and available actions depend on what you connect._

## Install or update

**First install** — Download the Windows **setup installer** from the [latest release](https://github.com/NameSRoby/Groby-s-Deck/releases/latest). Twitch Integration and Song Request are selected by default. Launch Groby’s Deck from the Start menu.

**Already installed?** Save open edits, then choose **Dashboard > Core updates > Update now**. After verification, select **Restart to install** when ready. Earlier builds may restart automatically. Your saved settings stay in place. On older builds, use **More > Updates & packages > Check for updates > Download and restart**.

**If a previous update closed the app and it never reopened**, run the latest setup installer in your existing Groby’s Deck folder. Check the destination before continuing. Keep the existing folder and its data.

**Portable** — Extract the entire **self-contained ZIP** to a writable folder and run **Groby's Deck.exe**. Both Windows downloads include the runtime and official feature packages.

<details>
<summary>Windows requirements and other installation options</summary>

- **Windows 10 x64, build 19041 or later**, or Windows 11.
- Music-to-Light app capture needs **build 20348 or later**. Windows 11 is recommended.
- Setup detects WebView2 and runs its bundled offline Evergreen installer only
  when it is missing. Portable users can run **scripts/install-webview2.exe**.
- The release is unsigned, so Windows may show an unknown-publisher warning.
  Compare downloads with **SHA256SUMS.txt**.
- **Code > Download ZIP** downloads source code. Run **Start-Grobys-Deck.cmd** for
  first-time source setup. It downloads a verified runtime bundle.
- Use a separate folder from an old RaveLink Bridge installation.

[Windows setup guide](docs/WINDOWS_SETUP.md) |
[Source setup](docs/USER_GUIDE.md#source-and-tests)

</details>

## Recent updates

- **[0.8.48](https://github.com/NameSRoby/Groby-s-Deck/releases/tag/v0.8.48)** improves workspace layouts, guides you through tab selection and fixes startup, local connections and optional package handling.
- **[0.8.47](https://github.com/NameSRoby/Groby-s-Deck/releases/tag/v0.8.47)** adds guided setup, Combined playback, saved song volumes and transfers for multiple playlists and favorites.
- **[0.8.46](https://github.com/NameSRoby/Groby-s-Deck/releases/tag/v0.8.46)** keeps custom commands working when rewards are paused. Find chat replies faster, build OBS buttons from your own collections and adjust song overlays from the selected layer.
- **[0.8.45](https://github.com/NameSRoby/Groby-s-Deck/releases/tag/v0.8.45)** adds goal-based setup and fixes switching between Chat and Channel Points. Choose **Setup guide → Choose goals → Take song requests** to get from connecting Twitch to testing playback.
- **[0.8.44](https://github.com/NameSRoby/Groby-s-Deck/releases/tag/v0.8.44)** moves Windows updates and device helpers into the desktop host. It improves restart recovery, reduces stalls in large Twitch chats and checks interrupted playlist transfers before continuing.

- **[0.8.43](https://github.com/NameSRoby/Groby-s-Deck/releases/tag/v0.8.43)** restores `on` and `off` for Change My Lights and recognizes short names like `holiday` for Holiday Lights. It also adds the Twilight theme, protects playlist edits and verifies rollback files.
- **[0.8.42](https://github.com/NameSRoby/Groby-s-Deck/releases/tag/v0.8.42)** brings Spotify queue positions and estimated waits to the player, `!queue` and `!songqueue`. The app recognizes late confirmations without sending the song again.

## Start here

| I want to                                | Open                                         |
| ---------------------------------------- | -------------------------------------------- |
| Build my first button                    | **Dashboard > Button deck > Add button**     |
| Pair a light                             | **Lights > Fixtures**                        |
| Apply a saved look                       | **Lights > LED Control > Profiles**          |
| Set viewer permissions and effect limits | **Lights > Viewer Controls**                 |
| Sync lights to music                     | **Lights > Music-to-Light > Audio & lights** |
| Connect my channel                       | **Twitch Integration > Connection**          |
| Set up a request queue                   | **Song Request > Player > Setup**            |
| Use my phone or tablet                   | **Network icon** in the top bar              |

You can also open [localhost:5050](http://127.0.0.1:5050) on the host PC. Closing the window keeps the app in the system tray. Choose **Groby’s Deck > Exit** to stop it.

## Build your button deck

Choose **Add button** and pick a public preset or build an action from scratch. For example, put **Clip the broadcast** next to your OBS scene buttons so you can save a highlight without leaving the deck. Clipping uses Twitch Integration.

Use **Edit** to move buttons, group them into folders and change their icons, images or backlight colors. Open **Fullscreen** on a dedicated display.

[Button deck setup and customization](docs/CONTROL_DECK.md)

<details>
<summary>See a public preset in the button editor</summary>

[<img src="assets/screenshots/button-presets.png" alt="Button editor with the pause and resume rewards preset selected" width="760">](assets/screenshots/button-presets.png)

</details>

<details>
<summary>See the OBS button builder</summary>

Connect through **OBS connection**, then choose **Create an OBS button** in the
button editor. OBS 28+ includes the required WebSocket server.

[<img src="assets/screenshots/obs-button-builder.png" alt="OBS button builder" width="760">](assets/screenshots/obs-button-builder.png)

[OBS setup](docs/CONTROL_DECK.md#obs-buttons)

</details>

<details>
<summary>Send soundboard audio to a microphone input</summary>

Install a VB-CABLE recording and playback pair. In **Soundboard** or a **Play sound file** action, select the **Virtual mic** destination. Select the matching recording device in OBS, Discord or the receiving app. Select headphones as a second destination to hear the clip locally. To combine your physical microphone and soundboard on one input, route both through a virtual mixer such as Voicemeeter.

</details>

## Control your lights

Select a profile in **LED Control > Profiles** to apply it immediately. Adjust brightness and color live, then save the look for your next stream. In **Viewer Controls**, choose which lights chat can change and how viewer effects interact with Music-to-Light.

### Make your lights follow music

1. Open **Audio & lights** and choose your audio source and lights.
2. Allow capture and light output, then calibrate at your usual listening volume.
3. Open **Play**, choose an effect profile and preview it.

Choose matching, custom or random colors. Use **Create** for detailed tuning
and saved effects.

[<img src="assets/screenshots/music-to-light.png" alt="Music-to-Light profiles and palette controls" width="920">](assets/screenshots/music-to-light.png)

[Music-to-Light guide](docs/USER_GUIDE.md#music-to-light) |
[Hue setup](docs/USER_GUIDE.md#hue-entertainment-setup) |
[Govee compatibility](docs/USER_GUIDE.md#govee-lan-compatibility)

## Take song requests

Choose a player in **Song Request > Player > Setup**. Viewers can request songs through chat or Channel Points. Use **Playback** to review the queue, pause intake or skip a track.

[<img src="assets/screenshots/song-request.png" alt="Song Request playback controls, queued tracks and moderation options" width="920">](assets/screenshots/song-request.png)

| Player     | How it connects                                          |
| ---------- | -------------------------------------------------------- |
| YouTube    | YouTube watch page or embedded player                    |
| SoundCloud | Public search and official widget playback               |
| Spotify    | Desktop companion with optional Premium account controls |
| TIDAL      | Signed-in catalog and desktop companion                  |

Availability, accounts, ads and playback restrictions depend on the provider.
Desktop companions may need updating after player changes. If you use Spotify Desktop, choose **Prepare companion** in Song Request setup after updating, fully quit Spotify and choose **Open Spotify with Groby’s Deck**.

[Player setup and limitations](docs/USER_GUIDE.md#optional-features) · [Playlists and transfers](docs/USER_GUIDE.md#playlists-and-transfers)

## Design overlays for OBS

Use **Overlay Designer** to arrange chat, goals, text and now-playing widgets. Preview with sample data, save the layout and copy its Browser Source URL into OBS. You can update the layout later without changing the URL.

[<img src="assets/screenshots/overlay-designer.png" alt="Overlay designer canvas and controls" width="920">](assets/screenshots/overlay-designer.png)

For a dedicated music overlay, open **Song Request > Overlay Designer**. Save each layout and use **OBS setup** to copy its URL. OBS can show multiple saved layouts at once.

[Overlay designer guide](docs/OVERLAY-DESIGNER.md)

## Connect Twitch

In **Twitch Integration**, choose permissions before signing in. Start with one interaction, then add more from **Rewards & automations**.

- Let viewers request songs with Channel Points, `!sr` or `!songrequest`.
- Give chat access to selected lights and Rave.
- Set up automatic replies or let viewers clip a moment from the stream.

Core-managed song rewards stay refundable until playback is confirmed.
Widget-only intake requires manual refunds and fulfillment.

<details>
<summary>See Twitch permission settings</summary>

[<img src="assets/screenshots/twitch-permissions.png" alt="Twitch permissions and feature availability" width="760">](assets/screenshots/twitch-permissions.png)

Permission changes apply to your next sign-in. Unchecking an option does not
revoke permissions already granted on Twitch.

</details>

[Community playlist rewards](docs/USER_GUIDE.md#community-playlist-reward)

<details>
<summary>See Twitch automations and built-in features</summary>

[<img src="assets/screenshots/twitch-automations.png" alt="Public automation presets and the Built-in features tab" width="920">](assets/screenshots/twitch-automations.png)

</details>

## Use a phone or tablet

Click the **network icon** to enable access on your private network.
Scan the QR code or copy the link to your other device.

Private-network access gives that device full controls.
The desktop window and localhost remain available.

## Things to know

- Light features depend on the model, firmware and network. Hue Entertainment
  needs pairing and an area. Compatible Govee lights need LAN Control enabled.
- Protected audio may be unavailable. Browser capture does not isolate individual tabs.
- Stop and normal shutdown attempt to restore your lights. A crash, power loss or
  disconnected device can prevent restoration.
- Community mods are third-party code. Review them before activation.

[User guide](docs/USER_GUIDE.md) |
[Validation and known limits](docs/REPOSITORY_HEALTH.md)

## Privacy and support

Settings, credentials, pairings, playlists and logs stay on your PC and are
excluded from published downloads. Services you enable still use the internet.

Manage optional features under **More > Updates & packages**. The [release archive](docs/RELEASE_ARCHIVE.md) lists earlier builds.

When reporting a bug, include your versions and steps to reproduce it.
Remove tokens, account details and private paths from screenshots and logs.

## Developers and contributors

[Contributing](CONTRIBUTING.md) |
[Developer guide](docs/DEVELOPMENT.md) |
[Mod author guide](docs/MOD_AUTHOR_GUIDE.md) |
[Mod APIs](docs/MOD_API_REFERENCE.md) |
[Application APIs](docs/API_REFERENCE.md) |
[Mod starter](packages/mod-sdk/starter)

## License

Apache-2.0. Third-party code and provider marks retain their own licenses.
See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
