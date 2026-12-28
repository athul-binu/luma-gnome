# Luma verification

## v0.46.0 release candidate

Extension version 46 and Debian package version 46-1 are prepared on the release
branch, including the pending asset-audit changes. The existing v0.45.0 release
downloads were retrieved for the upgrade baseline and verified against their
SHA-256 files and GitHub asset digests. The v45 ZIP digest is
`30c99f5a75d388b7bdaab65641b5486a0316236dca6ff7155c7e8c9f52224001`;
the Debian package digest is
`3cfdccac625775ef9e0cab0aa97d4473f09bec70755525da6a5ea054d149c0d0`.

The release workflow now checks fresh installation and restoration using
`LUMA_RELEASE_SMOKE=1 bash tests/isolated.sh`. It also downloads the real v45 ZIP
and uses `LUMA_SMOKE_BASELINE=/path/to/v45/Luma` and
`LUMA_SMOKE_UPGRADE_ZIP=/path/to/Luma-Ubuntu-v46.zip` with that command to test
the previous updater against the candidate. Each test runs in a disposable
home/dconf/session bus with a headless Wayland compositor. It checks active and
installed versions, saved settings and pins, removal of managed launchers,
restoration of the original extension settings, actual Ubuntu Dock activation,
the native panel's visibility and removal of all Luma bar actors after
uninstall. A separate disposable observer extension reads the visual state;
the shipped Luma payload is not modified for the observation.
The package suite separately drives graphical setup and tests
reproducible ZIP/Debian payloads and rollback behavior.

Results are pending while the candidate is tested. The local test target is a
fresh Ubuntu 24.04 container with distribution GNOME Shell/Mutter packages; it
does not reuse the older mixed 24.04/26.04 environment. A headless compositor
and scripted GTK tests do not complete the manual GDM login/sign-out/sign-in,
physical-display, GPU, suspend/resume or real audio-device checks. Those remain
explicit manual checks until performed on a clean Ubuntu 24.04 Wayland desktop.
Use the [candidate smoke checklist](docs/release-v0.46.0-smoke.md) for those
remaining steps and for repeating the exact-baseline automated tests.
Asset permissions still marked unresolved in THIRD_PARTY.md also remain open;
preparing the candidate does not publish a tag/release or make the repo public.

## Version 42 Ubuntu and ZIP installers

On Ubuntu 26.04, both packages reproduced byte-for-byte with the same source timestamp. The ZIP-only build produced the same ZIP. The release test compared the extension, loader, setup tools and icon across both formats and verified their SHA-256 checksums.

APT simulated the install without removing packages. A temporary dpkg root with local dependency metadata and fakeroot exercised installation, configuration and removal. The GTK test ran from that installation and from both extracted packages. The package installs no GNOME extension globally and runs no maintainer scripts.

In a disposable GNOME Shell 50 session, the CLI checked and applied the real v42 ZIP over a copy of the Debian payload with its version lowered to simulate an older installation. The live build changed without a pending restart. The loader tests also covered settings, clipboard preservation, helper restart, rollback and the sign-in fallback for incompatible loaders.

Local workflow checks used a simulated GitHub CLI for stable, beta, release candidate and draft cases. Missing or damaged assets and mismatched tags blocked the release step. See [Release checks](https://github.com/athul-binu/luma-gnome/actions/workflows/release.yml) for hosted Ubuntu 24.04 and 26.04 results by commit.

## Version 40 update channels

The GTK test in `tests/updates.sh` uses a temporary home, session bus and two local builds. It checks that Stable is the default, changing channels clears the previous offer, and each install uses the revision shown at check time. It verifies that the CLI sees the saved channel and switching back to Stable cannot downgrade Beta.

Disposable GNOME Shell 50 sessions upgraded v37 and v39 to the v40 ZIP using the check and install calls from Settings. Both hot-reloaded without a pending restart. The separate loader suite verified rollback. A signed-in GitHub CLI retrieved and validated both the private v0.39.0 release source and the main branch snapshot.

The release job's shell steps were exercised with a simulated GitHub CLI. Stable, beta, release candidate and manual draft cases selected the expected options. Invalid tags, changed revisions and checksum failures blocked publication.

## Version 39 compact widgets and first clicks

Three fresh GNOME Shell 50.1 sessions per version alternated builds. A virtual pointer moved to each pill 20 ms before dispatching a click with the cache empty. Median milliseconds to the first painted width change over one pixel were measured on software-rendered outputs.

| Widget | 60 Hz v37 | 60 Hz v39 | 144 Hz v37 | 144 Hz v39 |
|---|---:|---:|---:|---:|
| Flow | 247 | 58 | 187 | 32 |
| Weather | 105 | 51 | 82 | 30 |
| CPU | 79 | 34 | 26 | 23 |
| AI usage | — | — | 98 | 45 |

The median longest gap during Flow opening dropped from 133 to 39 ms at 60 Hz and 128 to 13 ms at 144 Hz. Some gaps still exceeded a refresh interval. These are development measurements taken before the final compact padding adjustment and integration of the separate v38 USB audio changes. They do not measure physical frame delivery.

The isolated scale check (`LUMA_WIDGET_TEST=1 LUMA_SCALE_TEST=1 bash tests/isolated.sh`) applied 125% to a 1920 × 1080 virtual monitor while keeping two others at 100%. The 1366-wide output fit Weather, CPU and Memory on the test desktop. Prioritizing AI and Memory brought both onto the bar. Reset restored the default order. Actual fit varies with fonts, tray and battery state.

Local NVIDIA GTX 1650 and Intel DRM clients returned live readings. AMD sysfs and Xe cycle calculations used fixtures. Tests cover duplicate DRM handles, mixed GPU fallback, missing VRAM, executable lookup and dock restoration. Physical cable hotplug and live AMD readings remain unverified.

## Version 37 lazy widget preparation

GNOME Shell 50.1 ran five fresh sessions per version on software-rendered virtual displays. Each widget started with an empty panel cache. A virtual pointer hovered for 250 ms before dispatching the click. The table gives median milliseconds from click to the first painted width change greater than one pixel.

| Widget | 60 Hz v36 | 60 Hz v37 | 144 Hz v36 | 144 Hz v37 |
|---|---:|---:|---:|---:|
| Flow | 238 | 128 | 356 | 73 |
| Weather | 106 | 78 | 75 | 67 |
| CPU | 89 | 84 | 31 | 23 |
| AI usage | — | — | 117 | 69 |

AI usage only fit the wider display. Hover preparation began in all 35 v37 trials. A 5 ms main-loop probe saw median longest intervals of 9–51 ms during preparation across these scenarios, with a 154 ms outlier. The results include clicks that interrupted layout. On the 60 Hz display, Flow started sooner but its median opening completion time increased from 344 to 360 ms. Physical display timing remains unverified.

In three more fresh sessions per version, clicks after 20 ms bypassed preparation in all 21 v37 trials. Five of seven v37 medians were slower, including Flow at 144 Hz (478 to 751 ms). Fast first clicks can still hitch.

The separate 182-cycle run found no width reversals. Its single first CPU open was slower on both displays than in the earlier v36 run. Repeat widget opens took 12–28 ms to start moving on v37. The desktop probe verified hover cancellation, focus preservation, reuse on a virtual mouse click, and unchanged monitoring demand during CPU preparation.

## Version 36 motion and panel reuse

The 182-cycle GNOME Shell 50.1 comparison repeated the v35 notification, playback, simple-panel and widget tests on software-rendered 60 Hz and 144 Hz virtual displays. With ordinary notifications, the median time between the alert fading below 5% opacity and the clock becoming fully visible fell from 133 to 33 ms at 60 Hz and from 132 to 28 ms at 144 Hz. The two now overlap in a crossfade. Starting playback 95 ms into closing reversed the width in 12 of 12 trials on v35 and 0 of 12 on v36.

Repeat opens at 144 Hz reached the first width change in a median 18 ms for Flow, 15 ms for weather and 13 ms for AI usage. First opens still varied substantially. Flow's first 60 Hz open took 285 ms to move, up from 255 ms. The 144 Hz music test also showed more long paint intervals. These are virtual paint timings, not hardware frame loss measurements.

The desktop suite tested crossfades, reduced motion, the panel cache limit, reopening Flow on another display, cleanup on monitor rebuild, notification actions, and interrupted transitions. The animation targets remain 260 ms open and 200 ms close.

## Version 35 animated notifications and widgets

On GNOME Shell 50.1, the three-display test exercised the clock animation, the notification queue, dismissal without deleting history, opening a notification, action buttons, withdrawal, WhatsApp account privacy, Do Not Disturb and reduced motion. Separate notifications sent through the desktop notification service verified one Luma card without a native duplicate, native delivery of a critical alert, in-place content replacement and upward expansion on the bottom bar.

The widget test checked the starting and ending bounds, restoration of neighboring pills and anchor opacity for CPU, GPU, RAM, weather, AI usage, sound and Flow. The notification preview was captured in the disposable session with sample text and a shortened hold. GNOME Shell 46 was not available for live verification.

## Version 34 built-in updater

A disposable GNOME Shell 50.1 session ran the installed command from outside the source directory. A newer fixture ZIP replaced the live build without restarting Shell, preserved a custom setting and clipboard history, and restarted the correct readings helper. An activation failure restored the prior version, reinstalling the same version did nothing, and changing the loader produced a pending update.

The preferences test used a temporary profile and a simulated ZIP selection. It checked the confirmation, installation and already-current states. Unit tests cover pinned downloads, dependency failures, altered archives, invalid metadata, unsafe paths, symlinks and downgrade prevention. The signed-in GitHub CLI and Git fallback both retrieved the private repository's v33 commit. The live desktop moved from v33 to v34 through the installer, then checked GitHub from outside the checkout. A future published v35 was simulated locally.

## Version 33 diagnostics

The installer was tested with the system Python modules hidden. It stopped before altering an existing installation and printed package names. A simulated confirmation exercised the restricted Ubuntu package list and restart path with a mock package manager. Testing did not install or remove system packages.

The isolated Shell 50.1 reload test verified that the doctor command detected the running helper and all three displays before and after an update. The GTK preferences test opened Diagnostics, rechecked without duplicating rows, and copied the report. The live desktop updated from v32 to v33 and reported the actual bar layout, including usage widgets moved to More on a 1366 px display. The NVIDIA test used the local driver. The checks do not log into Codex or query a new quota.

## Version 32 bar layout

At 100% scaling, the 1920 px GNOME Shell 50.1 test matched the approved preview with a 162 × 35 px clock, 176 px memory, 116 px CPU and GPU, 131 px combined weather and battery, and 205 px AI usage. Measurements used the same sample values as the preview. The 1366 px test kept the combined weather pill and CPU beside the clock. Text length, display scaling and available space can change the widths.

The test simulated a battery at 84%, an AC connection at the same percentage, battery removal, and fallback to the network pill with weather turned off. The RAM check showed 27.0 GB for 32 billion total bytes and 5 billion available bytes. A separate run used 18 pinned apps, a full battery, a negative temperature, tray controls and 99+ notices at 32 px / 90%, 35 px / 98% and 48 px / 110%. The clock stayed clear of both sides and its time and date fit at all three sizes.

The live v31 to v32 update completed without signing out. The installed and active settings both reported 35 px and 98%.

## Version 31 Today backgrounds and date selection

The GNOME Shell 50.1 test selected each background with Today open, checked that the same panel remained on screen and compared rendered pixels against all six bundled textures. It also checked that changing the background during playback left the artwork visible. The GTK preferences test clicked all six swatches and verified that resetting the setting selected Ember.

At 100% scaling the selected date in [Today](previews/today-ember.png) measures 42 × 24 px and in the [month view](previews/calendar-ember.png) it measures 45 × 24 px. Both highlights have a 12 px radius. The 9 px event row stays inside the 33 px button and outside the highlight.

## Version 30 AI limits

The private GNOME Shell 50.1 session showed a single Claude and Codex pill, weekly percentage labels, two rings per provider and a shared panel on three virtual displays. Synthetic readings covered a full weekly quota, partial session use, model and plan badges, remaining percentages and local resets. The default 1920 px layout kept weather, CPU, GPU and RAM visible. The smaller display opened AI usage through More.

The 19 Python tests and the layout checks passed. Connector tests used temporary profiles with and without an existing status-line command. They checked that the original input reached that command, private session fields stayed out of the local cache, expired readings disappeared and disconnect preserved unrelated settings. The preferences test connected and disconnected in a temporary profile. The hot reload suite passed and the running desktop upgraded from v29 to v30 in place. No live Claude conversation was submitted for testing.

## Version 29 hot reload

The private GNOME Shell 50.1 session updated three virtual displays without restarting Shell. The reload test changed an imported module alone, changed CSS alone, read a new settings key, preserved a custom pill height and paused clipboard history, and checked that the readings service ran from the new release. Reinstalling the same code left the bars in place. A syntax error and a failure after panel takeover both restored the previous build. A version bump went live, while changing the loader reported a pending update. The test disabled Luma and verified the reload service was gone.

The full desktop suite passed on rerun after one missed hover check. The model and 16 Python tests passed. GNOME Shell 46 was not available for live testing.

## Version 28 Flow

The GNOME Shell 50.1 test opens Flow from the bar on a 1366 × 768 display and visits the connectivity, display, audio, power, input and settings pages. It also exercises the quick-settings shortcut and restoration. A separate isolated session used simulated network, audio, display and battery states to capture the dark and light panels at opposite screen edges. It checked Wi-Fi state changes, brightness and volume updates, microphone mute, Do Not Disturb and display selection. Physical radios, monitor backlights and session power actions were not exercised.

## Version 27 fullscreen reveal, weather and preferences

The isolated GNOME 50 session exercised repeated edge reveals over a fullscreen Wayland window. Tests covered resting at the edge, moving over the controls, leaving and revealing again, including a separate bottom-edge run. Weather remained visible at 48 px height and 110% width on both 1920 px displays and the 1366 px display with a tray shortcut, headphone indicator and 99+ notifications. An in-memory preferences test verified switch and delay bindings, size controls and time zone validation.

## Version 26 day panel and bar settings

The GNOME 50 test completed 30 interrupted open and close sequences per virtual monitor, including restoration of the anchor, removal of the blur and movement of neighboring pills. The normal and reduced-motion paths passed. A separate display test saved four sample appointments to an isolated Evolution Data Server Personal calendar, read them back, opened an Ayatana AppIndicator menu and checked notification previews. Switching to bottom placement opened Today upward and placed quick settings above the bar. The preferences test used in-memory settings. Forecast captures used the Open-Meteo response for Thiruvananthapuram. The tests do not measure physical display frame pacing or verify remote calendar synchronization.

## Version 25 restored bar

The bar returns to the v22 dimensions. The three-display check covers the 166 × 42 px idle clock, aligned side pills, the expansion origin and both time formats. The 12-hour clock uses tighter horizontal spacing so the date and AM or PM fit.

## Version 24 compact bar

At 100% scaling, the app shortcuts, workspace controls, clock, meters, notification group and quick settings all measured 26 px high at the same vertical position. The isolated GNOME checks covered 1366, 1416 and 1920 px widths. Additional captures checked three-digit percentages, a 99+ badge, a long song title and a WhatsApp Business alert with 12-hour time.

## Version 23 compact clock

The three virtual displays at 100% scaling showed a centered 122 × 26 px idle clock. The test checked for clipped date and time text in both 12-hour and 24-hour modes, verified the day panel opened at the compact clock's top edge, and checked the full-height media and headset transitions.

## Version 22 Alt+Tab layout

The seven-window fixture showed five previews on the first page and two on the second across three virtual displays at 100% scaling. The first page measured 1007 × 208 px, with a 5 px gap below the bar. Each 195 × 160 px card held a 187 × 116 px preview with a 4 px inset. The test checked display focus, number keys, search, switching on Alt release and closing one window. The regular GNOME test also verified selection alignment after reversing direction.

## Version 21 center pill

The three-display GNOME test checked that the expanded greeting and music views replace the compact clock, stay centered on its top edge, and restore the correct clock when closed or moved between displays. It exercised hover, outside clicks, interrupted transitions, reduced motion and album-art animation. The GIF uses frames sampled from Luma's GNOME animation timeline at 20 ms intervals with a stock Ubuntu wallpaper. It illustrates the transition and timing. Physical frame pacing remains unmeasured.

## Version 20 connection card and Codex pill

The GNOME Shell 50 test covered the Codex rings with two sample windows, the headset card on the focused display, switching from one battery to individual levels, ignoring late readings, disconnecting during playback, expiry over a hidden bar, reduced motion and Do Not Disturb. The previews use sample levels. A separate private D-Bus test delivered simulated BlueZ connection, battery and disconnect events. The helper decoded a saved OnePlus Buds 4 battery reply. Live Bluetooth readings from the paired devices remain unverified.

## Version 14 widget surfaces, memory and media

The GNOME Shell 50.1 test used three virtual displays. It verified MB and GB formatting, one circular Codex meter for both quota windows, and the media panel's full-width controls. A synthetic MPRIS player exercised artwork motion, pause, resume, reduced motion and dismissal. A screenshot comparison checked the wallpaper around the media panel for shadow pixels.

## Version 11 contextual alerts and Alt+Tab

The GNOME Shell 50.1 test used three virtual displays and synthetic notifications for both WhatsApp accounts. It verified display selection, account-only labels, click routing, expiry back to playback and Do Not Disturb. It also checked that rapid Alt+Tab navigation interrupts the highlight animation and that the highlight settles over the selected preview. The test used fixture windows and did not open either WhatsApp account.

## Version 6 motion and Activity

The private Ubuntu GNOME Shell 50.1 session used two 1920×1080 virtual displays at 144 Hz and one 1366×768 virtual display at 60 Hz. The stress run passed 30 open, interrupted close, reopen and close cycles per display. It also verified early dismissal during expansion, reduced motion, playback and cover updates, clicking outside over a Wayland window, and unchanged wallpaper pixels around the player.

All three Activity views fit the 1366×768 display. The test checked that CPU and memory rankings are sampled only for their respective open tab, and exercised the GPU device and video memory display with a fixture. The model tests and 13 helper tests passed, including compatibility with the v5 RAM payload. Frame pacing on physical displays was outside this test.

## Ubuntu 26.04.1 upgrade

Luma version 4 was installed and file-verified on Ubuntu 26.04.1 with GNOME Shell 50.1. GNOME's live session still held the version 3 metadata and reported it out of date. Version 4 is enabled for the next sign-in.

The isolated GNOME Shell 50.1 checks covered three displays, app placement, auto-hide, searchable Alt+Tab, numbered shortcuts, clipboard pins, quick settings, album artwork, playback controls and the animated playback indicator. The Ubuntu session stress test completed 30 open, close and reverse cycles per display and restored the Ubuntu Dock and panel. The shadow comparison found zero changed wallpaper pixels outside the media panel. The service tests passed. The Shell 46 code paths are retained. This round tested Shell 50.1.

The test used virtual displays and simulated media and usage accounts. The upgraded physical session will load the release after sign-in.

## Version 2 installation on Ubuntu 24.04

The installed extension and compiled schema matched the version 2 build on Ubuntu 24.04.4 with GNOME Shell 46 on Wayland. After installation, GNOME still reported the active in-memory version as 1. The install left the active handover intact.

## Live sign-in check for version 1

GNOME reported Luma registered, enabled, active and controlling the desktop, with no extension error. The session had one Luma helper. The panel, dock, workspace, media and clipboard conflicts were inactive, and all four Diodon collection preferences were off. The two JavaScript startup errors traced to delayed callbacks in the previous Open Bar extension as it was being disabled. No Luma startup errors were observed.

| Display | Live mode | Scale |
| --- | --- | --- |
| Left external, HDMI-1 | 1366 × 768 at 59.79 Hz | 100% |
| Center primary, DP-1 | 1920 × 1080 at 144 Hz | 100% |
| Laptop, eDP-1 | 1920 × 1080 at 144 Hz | 100% |

GNOME Shell accessibility reported three sets of the launcher, clipboard, More, quick settings and clock buttons. At the instant sampled, the primary bar was showing, with its media capsule centered on DP-1. Both side bars were hidden. This confirms the three sets of controls exist. Revealing the side bars on the physical displays has not been exercised.

A 20-second live sample measured 0.7% of one logical core for the helper and 34.5% of one logical core for the entire Shell process. Helper proportional memory was about 33 MiB. This was an active session, so the Shell figure includes all compositing and other extensions. It cannot isolate Luma's rendering cost or establish idle behavior.

## What passed in the private version 2 desktop

Tests used three virtual monitors with the requested sizes and nominal refresh rates. A separate home, D-Bus session, GNOME settings and clipboard kept the test independent from the everyday desktop. Screenshots use test favorites, a GTK test app and simulated media metadata.

| Test | Observed result |
| --- | --- |
| Width and monitor policy | Ten pins fit on all three screens. The wide bars showed four readings. The smaller one kept CPU. A local app window added an eleventh icon without displacing the pins. |
| Placement and hiding | The GTK app opened on the targeted monitor. A second launch opened another window on the second target. Maximizing a window hid only its own bar. Moving a window moved its indicator. Closing a previewed window dismissed the preview. |
| Keyboard | Virtual keyboard input opened the clipboard and launcher. Super + 3 launched the fixture exactly once. Alt + Tab opened search. Typing filtered the list and releasing Alt selected the result. Escape and the single-window decision are also covered by direct tests. |
| Clipboard | Captured two synthetic texts and two PNGs, saved one of each, reloaded just that pair, then removed the saved image. Reloading the widget retained only the text pin. Diodon settings returned to their prior values when history was turned off. |
| Panels | The clock, media, world clocks, sound, controls, activity, usage, WhatsApp, clipboard, workspace, overflow, search, display, window preview, notification and GNOME quick-settings panels opened. Headless sound reported no devices. |
| Monitoring | Hidden bars requested no metrics. Revealing the small one requested CPU. Restarting a terminated helper restored fresh readings. Unit tests cover discarding the old CPU baseline and keeping Codex timestamps through visibility changes. |
| Recovery | Rebuilding monitor views closed an open panel. Disabling the extension restored the GNOME panel, Ubuntu Dock and settings. Repeated handover and restoration preserved independent extension choices in the settings test. |

## Animation measurements

Balanced uses 210 ms reveal, 155 ms hide, 260 ms panel expansion and 190 ms collapse. GNOME's slow-down multiplier was set to 0.75 in the test. The test inspected the actual Clutter transition durations, reversed a close partway through, checked opacity continuity, checked completion, and repeated with animations disabled. The track title changed while the panel was opening. The test waited on transition completion signals. Version 2 starts the opening transition at opacity 22/255. The first callback therefore measures the first update after the open request. This is a different threshold from version 1, which started transparent. Do not use these timings as a direct speedup comparison.

These are software-rendered, headless timing diagnostics. The virtual frame clock can advance faster than wall time. A first nonzero opacity sample is a compositor event, and it does not establish when a pixel reached the physical screen. Compare physical presentation separately using Mutter frame clocks and a trace at the actual refresh rates. The two-refresh targets are about 13.9 ms at 144 Hz and 33.3 ms at 60 Hz. Check variable refresh independently.

### Final isolated stress run on version 2

The installed source passed 90 panel cycles. A three-second synthetic Codex response yielded both usage windows from one request across initial visibility changes. The table shows 95th percentiles measured from the call that opened the panel. The first value comes from the first frame callback observing nonzero opacity. The second comes from the end of the opening transition.

| Display | Virtual mode | Cycles | First opacity sample | Opening completed |
| --- | --- | --- | --- | --- |
| 1 | 1920 × 1080 at 144 Hz | 30 | 9.9 ms | 265.3 ms |
| 2 | 1920 × 1080 at 144 Hz | 30 | 9.0 ms | 261.0 ms |
| 3 | 1366 × 768 at 60 Hz | 30 | 14.6 ms | 263.8 ms |

All three P95 first-callback times were within two nominal refresh intervals in this run. No assertion failed. Physical input-to-display latency and missed frames remain unverified.

### Visual and player tests

A temporary D-Bus player announced MPRIS metadata using a local Ubuntu background as its cover. GNOME discovered it, the compact and expanded covers rendered, the elapsed and total times appeared, and the pause and resume actions updated the bar. The test checked reuse of the same player panel on another output. The desktop tint changed when the test wallpaper switched from the aurora to a light image. CPU, graphics and memory selectors worked in the expanded panel. The previous standalone probe also passed on the small layout.

The app sandbox denied direct inspection of the actual Spotify metadata. The production code consumes GNOME's player metadata. Live Spotify CDN retrieval has not been verified. Unit tests used a simulated HTTPS response and checked URL restrictions, redirection rejection, old responses and the in-memory artwork cache. Nine Python tests and the JavaScript policy tests passed.

## Device and account boundaries

- The installed Codex CLI returned two rate-limit windows. Account identity was not read. The isolated stress run uses a delayed fixture so screenshots can be shared without exposing usage.
- NVIDIA usage and the LG display's DDC/CI brightness responded to read-only queries. The Dell E1916HV did not expose a working DDC/CI control. No brightness was changed. Intel GPU usage is not shown.
- Both Chrome profile directories exist. The Business desktop shortcut's delegated Chrome app was unavailable. Luma falls back to a dedicated Chrome app window in Profile 1. The actual account in that profile, sign-in state, and notification attribution are unverified.
- Native audio routing, microphone, capture, battery, networking and power actions still require a physical-session check. Tests avoided changing actual settings or sending messages.
- The isolated session restored real Ubuntu Dock. Its log included GLib file-icon warnings around dock startup and restoration. Existing Clipboard Indicator enablement and Diodon preferences were exercised with isolated settings. The live session check above confirmed the settings handover. Capturing personal clipboard data was outside the test.
- A monitor-view rebuild was exercised with a panel open. A physical cable change, lock and unlock, and placement behavior in everyday applications remain unverified.

## Measuring real idle cost

Run the command matching the current desktop state from the Luma directory. Leave the desktop idle for five minutes during each run. The label records the state for comparison. The script only reads counters. For the hidden test all three bars must be covered. Close other GNOME test sessions before comparing.

```sh
/usr/bin/python3 tools/measure-idle.py original
/usr/bin/python3 tools/measure-idle.py visible
/usr/bin/python3 tools/measure-idle.py hidden
```

CPU is expressed as a percentage of one logical core. The script reports context switches for threads present at both ends. Actual scheduler wakeups require tracing. The counter reader was checked against the current Shell process. No five-minute comparison or physical refresh-rate claim is included.
