# Windows setup

Groby’s Deck 0.8 includes the application, Node runtime, production dependencies, audio helper and optional first-party packages. Users do not need developer tools.

| Component                        | Installation                                                                                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WebView2 browser runtime         | Reuse Evergreen version 114 or newer. If missing or older, Setup verifies and runs the bundled Microsoft Evergreen Standalone Installer. No network download is needed. |
| WebView2 SDK bindings and loader | Included under `runtime/desktop`; these small files are required to host the shared browser runtime.                                                                    |
| Music-to-Light and Normalize songs | The bundled audio helper needs Windows build 20348 or later for per-app capture. No Rust installation is needed for playback.                                                                           |
| Twitch and Song Request          | Verified packages selected by default in Setup and installed on first portable launch. Account connections are completed afterwards.                                    |
| Spotify/TIDAL companions         | Included first-party integrations; require the separately installed player.                                                                                             |
| .NET Framework                   | 4.8 or newer, included on supported Windows; repair through Windows Update if missing.                                                                                  |

Windows 10 x64 build 19041 or later is required. App audio capture requires build 20348 or later; Setup offers it only on supported systems.

## Install or upgrade

For an existing Windows installation, save open edits and choose **Dashboard > Core updates > Update now**. After verification, choose **Restart to install** when ready. Older releases may restart automatically. On 0.8.4, use **Check for updates** and **Download and restart**. The app verifies the ZIP, keeps saved settings and retains the previous version for recovery. Use the installer below for first-time setup or an older launcher without restart support.

Run `Grobys-Deck-Windows-v<version>-setup-installer.exe`. Setup detects a registered or running installation by its location, including custom folder names. If you use a portable copy that Setup has yet to find, choose its folder on the destination page. Setup upgrades or repairs in place and keeps your accounts, runtime data, mods and feature settings.

For portable use, extract `Grobys-Deck-Windows-v<version>-self-contained.zip` completely and run **Groby's Deck.exe**. If WebView2 is missing or outdated, run `scripts/install-webview2.exe`. The helper skips supported installations and repairs older ones. The desktop viewer also checks this minimum after an app update and offers browser recovery when it is not met.

Setup and portable archives include Microsoft’s full Evergreen Standalone Installer. No internet is needed to install WebView2. The portable helper verifies its checksum and Microsoft signature; Setup verifies its pinned checksum. A failed install blocks an incomplete first launch.

## Source ZIP

Extract the complete source ZIP to a writable folder and run **Start-Grobys-Deck.cmd**. For offline setup, follow the [pinned archive instructions](USER_GUIDE.md#source-and-tests). Source setup verifies and downloads the matching release runtime, builds the desktop host, checks WebView2, and launches the app. Tests are optional and use synthetic fixtures. No private development runtime or sign-in data is part of the source ZIP.

For your first session, follow [Setup and public presets](SETUP_AND_PRESETS.md). If a previous installation already completed setup, use the cogwheel → **Review setup**.

## Runtime updates

If an older launcher closed without restarting, check the notification area first. If the app is absent, use the latest setup installer and select the existing installation folder. This replaces the old launcher even when it cannot complete an update. Keep your configuration, mods and runtime folders. If recovery fails, check `runtime/updates/update.log` and `runtime/logs/windows-host.log` locally. Remove account details and private paths before sharing excerpts.

Evergreen updates through Microsoft. Forward compatibility is a testing goal rather than a guarantee for every future browser change. Test supported web-platform features with current Stable and preview runtimes when changing the desktop UI.

[Microsoft WebView2 distribution guidance](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution)
