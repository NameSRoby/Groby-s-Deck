# Repository health and security review

## 0.8.52

Core is paired with Song Request 0.45.71 and Twitch Integration 0.12.85.
The audio helper passed 22 Rust tests. The playback and lighting run passed 669
checks, including Windows process loopback. The optional fullscreen focus test
was skipped. Provider handoffs and late volume writes used simulated services.
A live TIDAL helper produced verified local LUFS estimates. Physical lighting, other live services and a second PC remain unverified.

## 0.8.51

This release follows 0.8.5 and pairs Core with Song Request 0.45.69 and Twitch Integration 0.12.84. Regression coverage includes isolated button and automation simulations, recipe remapping, duplicate poll notifications, fixture colors, keyboard moves and overlay test isolation.

## 0.8.5

This release follows 0.8.49. Song Request 0.45.68 and Twitch Integration 0.12.83
clarify reward setup. Documentation tests check local links, tutorial images and
selected control labels in both the working tree and the published source.

## 0.8.49

Windows packages include Song Request 0.45.67 and Twitch Integration 0.12.82.
Regression tests cover guided creation, linked Channel Points rewards, manual
volume, Combined playback and Windows upgrades from 0.8.48 with rollback.
The build verifies the pinned audio probe and its source inputs.

## 0.8.48

The Windows build bundles Song Request 0.45.66 and Twitch Integration 0.12.81.
Tests cover relocated installations, startup on an OS-assigned port, missing
desktop companions, simultaneous mod switches and shutdown during startup.
The Windows updater tests include a move from 0.8.47 to 0.8.48 and rollback.
The audio probe build inputs and binary are checked against the 0.8.44 release.

## 0.8.47

Windows packages include Song Request 0.45.66 and Twitch Integration 0.12.80. Regression coverage includes first-run guidance, playlist transfers, Combined routing and per-track volume. The audio probe uses the same verified binary and inputs as 0.8.46.

## 0.8.46

Regression coverage includes independent chat and reward admission, button scripts, OBS collections and narrow overlay inspectors. The installer uses the checksum-verified audio probe from 0.8.44 with unchanged build inputs.

## 0.8.45

The Windows package includes Twitch Integration 0.12.77 and Song Request 0.45.57.
The built-in reward and dashboard checks cover chat exclusivity, text validation,
pause handling and draft selection. The clean-install browser test exercises
goal selection, navigation to the request controls, dismissal and reopening.
The audio probe uses the published 0.8.44 binary after checking both the binary
and its unchanged build inputs. See the release notes for final test results.

## 0.8.44

The Windows updater tests exercise a corrupt download, a valid executable that
exits before confirming startup, two successful restarts, retained rollback
files and preservation of settings in a separate installation. The local
Windows run passed all 11 update and identity checks. An isolated OBS
credential-storage rerun passed after a timeout during concurrent test runs.
The link test requires permission to create symbolic links and runs on Linux
in CI. See the [release checks](https://github.com/NameSRoby/Groby-s-Deck/actions)
for the results on clean runners.

The package catalog pins Song Request 0.45.56 and Twitch Integration 0.12.76.
The Windows archive includes production dependencies and the native Windows
host. Source downloads include the public regression suite, SDK starter and
build inputs. Runtime credentials, local installations and development
captures are excluded.

## 0.8.21

Windows Setup and the online Packages catalog provide Song Request 0.45.32
and Twitch Integration 0.12.71. The source launcher pins the final portable
Windows archive by SHA-256.

Windows tests cover detection of a custom installation folder and retention
of saved navigation and audio settings. The native update test keeps the
original process open when package preparation fails and verifies that it
restarts on the expected version after a valid update.

Browser coverage checks that Challenge board images and tile geometry reach
the OBS source, saved games can be played in fullscreen, and the embedded
Twitch Syntax guide fits the app at desktop and mobile widths.

## 0.8.2c

The release pairs Song Request 0.45.32 and Twitch Integration 0.12.70 with
both the bundled installer and the online Packages catalog. The source
launcher pins the Windows archive by SHA-256.

The public regression inventory includes Spotify desktop and Premium
adapters, the optional Premium setup page, Twitch connection permission
choices, and the shared Song Request chat responses page.

The release sweep caught a Core-only startup dependency on the optional
Twitch command router. A shared role check now serves both command paths,
and the Core-only startup regression runs in the public suite.

The source scan also flagged the OBS link and media rendering paths. The
link now uses the saved overlay ID directly, and the renderer validates
URLs before assigning them to image and video elements.

In a Chromium probe with 20 static text layers, idle editor renders fell
from six to zero and idle OBS browser-source renders from two to zero over
4.2 seconds. During a burst of 60 pointer events, full scene renders fell
from 60 to zero before the drag ended. Browser checks also cover saved
game-board parity, layout density in feature pages, and Twitch game command
permissions. The dependency audit reported zero vulnerabilities in the
locked graph.

Clean Windows runner checks exercise the installer, portable ZIP, source
bootstrap and in-place upgrade with simulated accounts. Real Spotify and Twitch sessions,
physical lighting hardware, and OBS production scenes require separate
acceptance.

## Packaging and performance audit

The Windows packaging run reproduced a file-lock failure when the release
runtime was also running tests. The build now checks the cached executable and
license against the pinned archive before reuse. It reads the release version
from `package.json`, creates one ZIP for both portable filenames, and hashes the
large artifacts in chunks. Source setup verifies an explicitly supplied archive
even with a warm cache, and removes its temporary extraction if setup fails.

The overlay browser source now receives the saved revision and live data in one
request. Regular widgets receive the scene's data. Custom widgets retain the
existing complete feed. In a synthetic library of 12 overlays with 100 wheel
entries each, the steady response fell from 55,707 to 4,944 bytes. Slideshows
also retain the current media element between ticks. The Button Deck indexes
actions once per catalog so each tile can use direct lookups for live feedback.

The fresh-package checks cover releases with both first-party packages enabled,
an existing disabled package upgrade, an explicit installer skip, and a prior
uninstall. The built-in Twitch switch pauses all intake for that feature,
independently of the saved Song Request method or Channel Points rule.

## 0.8.2b

Windows Setup, the portable archive and the public source tree now provision
Twitch Integration and Song Request from verified local packages. Clean
launches expose all 116 automation examples, four built-in Twitch controls,
31 button presets, seven lighting profiles and ten button styles before
account setup. Public automation examples and button presets open as drafts.

The packaging audit found that Setup could reuse an old staged build, an
update could omit the bundled clip mod, and source setup could trust a cache
marker after a required dependency disappeared. Release and source exports now
check generated files and resolve relative imports inside the staged artifact.
The Dice Roll example travels with the managed payload and requires mod approval.
Source setup verifies the installed runtime before accepting its cache.

Deck regressions caught a second-click confirmation that cleared itself and
unavailable action parameters that were discarded on save. Both paths now
retain the operator's choices and have regression coverage.

The second release pass exercised the default source download against the
published runtime. Source setup retries the download and checks the archive
before caching it. It restores the cached offline WebView2 installer if it is
missing or incomplete. Windows Setup recognizes both registry views, reports
failed post-install checks to callers, and respects prior package removals.
The documentation captures show the shipping UI in the default Midnight theme.
The online Packages catalog uses an immutable GitHub revision containing the
same Twitch Integration and Song Request versions as the offline installer.

The final development sweep passed 1,422 cases with two skips. The Windows
public suite exercised 419 cases with one skip. Both package downloads were
also verified against the public GitHub source with an empty package cache.
Hosted release validation uses separate Windows runners for the installer,
portable archive, and source setup. Integration coverage uses simulated
accounts and hardware, including the audio and desktop player test fixtures.

## 0.8.2a - 2026-11-25

Setup progress is derived from real pairing, connection and saved configuration
state, with durable per-feature skips and dismissal. Completed setup remains
completed across restarts. The guide cannot pair hardware, launch playback,
disable features or execute buttons. Progress responses contain only fixed
feature identifiers and booleans. Invalid state is preserved for recovery.

Fixture pairing is the first lighting setup destination. Repeated Related setup
rows are removed. Selected source cards, lighting surfaces, room-map markers and
borders use theme variables. Chromium and Firefox regressions exercise every
palette, including the previously fixed-blue source selection. Setup navigation,
persistence, skips, dismissal and HTTP origin checks are covered by the existing
67-file public regression inventory.

## 0.8.2 - 2026-11-25

Fresh-runtime browser checks cover both verified first-party packages with no
account or personal settings, static public catalogs, editable drafts and
cross-workspace setup links. The optional setup overview starts collapsed.
Separate policy regressions cover missing rewards, explicitly selected chat,
two-way mode switching, persistent pause admission and closed-queue holds.

A reproduced slow-storage startup failure exceeded both a one-second storage
read and the previous six-second worker startup deadline. Bounded storage and
activation deadlines now allow ordinary cold Windows startup, and failed
activation retains its original classified diagnosis. Real worker restart
checks preserve player choice, queue configuration and overlay profiles.
Unreadable settings remain recoverable without being overwritten.

Public catalogs contain no account, credential, local device or OBS binding.
The public test inventory remains reduced to 67 end-user regression files;
development-only tests and private runtime data stay out of publications.
The release keeps the required public OAuth client IDs. Design sources and
the precise request-mode rules are documented in [Setup and public presets](SETUP_AND_PRESETS.md).

The affected remote PC's exact error was unavailable. The reproduced startup
defect is fixed; its relationship to that particular report remains unconfirmed.

The local end-user suite completed 410 cases: 409 passed and one Windows
file-symlink privilege check skipped. The latest affected automation, mode,
catalog and browser checks passed all 50 cases. Source structure, lint, generated
payload verification and the dependency audit passed. Published source and
download contents are separately checked for private values and machine paths.

## 0.8.1c - 2026-11-25

The [compatibility audit](COMPANION_COMPATIBILITY.md) records companion startup,
launch admission, pairing persistence, hardlink ownership, Unicode transport,
TIDAL session/fallback and Windows setup regressions. Public song formatting
projects title and artist while retaining verified Twitch requester credit.
Private playlist, account, credential and query canaries exercise automatic
announcements and information replies across all four providers.

Theme coverage exercises all nine presets across Core and sandboxed pages,
standalone tools, semantic hover colors and cross-frame light dismissal in
Chromium and Firefox. Cancel handlers protect unsaved work; light dismissal
never submits a destructive confirmation.

`test/public-suite.json` names 64 end-user regression files, replacing the former
240 published test files. The complete development suite remains in the local
workspace. Hosted regression checks run the published inventory. CodeQL excludes
test fixtures and the two generated companion copies while retaining authored
application code, including `features/*/dist`. C# and workflow analysis remain
enabled. This does not suppress production findings.

The earlier screenshot's canceled C# job left its PR without a SARIF category;
the subsequent default-branch CodeQL and health runs succeeded. Final 0.8.1c
results and alert states require their own verification.

## 0.8.1b security review - 2026-11-24

This patch reviews the 12 open CodeQL alerts against the published 0.8.1a source. Three production findings are addressed with file containment and throttling. Three production binary-body warnings and six fixture findings are documented false positives or test-only concerns. Local/same-host operator and same-origin admission remain required.

## Production remediation

| Alerts | Review and change                                                                                                                                                                                                                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 26, 27 | Require complete generated UUID filenames, resolve files within the canonical media root, reject linked files and redirected directories, and use rooted Express file delivery. Ordinary string traversal was already constrained by the filename allowlist; the patch adds explicit filesystem containment. |
| 23     | Apply a dedicated read limiter after operator admission. The shared 1,200-request/minute budget covers GET, HEAD and audio/video Range requests.                                                                                                                                                             |

Additional hardening requires scalar MIME types and filenames and uses a MIME map to exclude inherited object keys. Signature checks and upload quotas are preserved. These changes follow CodeQL guidance for [input types](https://codeql.github.com/codeql-query-help/javascript/js-type-confusion-through-parameter-tampering/), [canonical file containment](https://codeql.github.com/codeql-query-help/javascript/js-path-injection/) and [throttling](https://codeql.github.com/codeql-query-help/javascript/js-missing-rate-limiting/). Scanner severity alone does not establish an exploitable remote file-read or code-execution vulnerability.

## False positives and test findings

| Alerts     | Resolution and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 19, 21, 33 | False positives in production. SARIF traces the two raw-upload routes to three `body.length` accesses. The existing `!Buffer.isBuffer(body)` check short-circuits before the first access and throws before subsequent accesses for every non-Buffer body. Regression cases reject strings, arrays, objects, misleading length fields and typed arrays before filesystem access. The [Node API](https://nodejs.org/api/buffer.html#static-method-bufferisbufferobj) distinguishes Buffers from those types; the scanner has not modeled that narrowing here. |
| 28-31      | False positives. The injected `fetchCatalog` browser-test mock selects synthetic emote responses. It does not fetch URLs, authorize them, redirect or grant trust. The substring checks are not production hostname sanitizers.                                                                                                                                                                                                                                                                                                                              |
| 24         | Used in tests. The ephemeral clipboard fixture binds to loopback, reads one fixed repository file and closes during cleanup. The application never registers that test route.                                                                                                                                                                                                                                                                                                                                                                                |
| 22         | False positive. The clipboard fixture uses `req.query.wrong` only as a boolean selecting one of two literal page IDs. Raw query values never enter generated JavaScript; other values and the required relay source are constants.                                                                                                                                                                                                                                                                                                                           |

Each dismissal records its own evidence in GitHub. Production and test scanning remain enabled; no query or directory is excluded to hide findings.

## Validation and release gates

Regressions cover malformed MIME and binary bodies, inherited keys, encoded traversal, newline/NUL suffixes, missing files, directory junctions, file symlinks where supported, quotas, fixed MIME types, Range responses, origin admission and read throttling. Existing editor/OBS browser checks exercise actual media use.

A successful CodeQL workflow means analysis completed. Incremental PR results also do not establish that existing default-branch alerts closed. Publication requires review of actual default-branch alert states, source health, generated inventories, regressions, dependency audits, artifact comparisons and privacy scans. Final results are recorded in release notes.

## Publication boundaries

The explicit source inventory and verified authored feature caches exclude installed packages, private runtime state, credentials, logs, captures and personal media. Required public OAuth client IDs remain included. Song Request 0.45.25 and Twitch Integration 0.12.62 are unchanged from 0.8.1a. Upgrading in the existing folder preserves local settings and sign-ins.
