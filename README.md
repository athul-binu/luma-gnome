![Luma — A dynamic desktop bar for GNOME](previews/luma-banner.png)

<p align="center"><strong>GNOME Shell 46 &amp; 50</strong> &nbsp;·&nbsp; Ubuntu 24.04 &amp; 26.04 &nbsp;·&nbsp; Wayland</p>

<p align="center"><a href="https://luma.athulbinu.dev/">Website &amp; demo</a> &nbsp;·&nbsp; <a href="SETUP.md">Install</a> &nbsp;·&nbsp; <a href="#everyday-controls">Shortcuts</a> &nbsp;·&nbsp; <a href="#appearance-and-motion">Customize</a> &nbsp;·&nbsp; <a href="#screenshots">Gallery</a> &nbsp;·&nbsp; <a href="#updates-and-recovery">Restore</a></p>

Luma replaces the GNOME panel and Ubuntu Dock with a floating bar on each display. Pin an app once and launch it from any screen. Each bar shows the windows on its own monitor and hides independently.

[Setup and removal](SETUP.md) · [Compatibility](#compatibility) · [Changes](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Inside the clock

Hover to check your next meeting, browse the forecast or control your music. Click to keep the panel open.

![Luma's Today, Calendar and Weather panels expanding from the clock](previews/widgets.gif)

<p align="center"><a href="previews/home-demo.png">Today</a> &nbsp;·&nbsp; <a href="previews/calendar-demo.png">Calendar</a> &nbsp;·&nbsp; <a href="previews/weather-demo.png">Weather</a></p>

*Recorded in a GNOME test session with sample events, messages and weather.*

## Timer, Focus and File Stash

Open Today from the center clock. Click a duration to choose 1–99 minutes or use the play button to start immediately. The pill shows time remaining around its rim. Pause from the pill, click the time for controls, or use the arrow to return to Today. Timer and Focus can run together. Click the other activity’s icon to switch between them.

- **Timer** starts at 10 minutes. The optional finish sound respects Do Not Disturb.
- **Focus** starts at 25 minutes. You can silence notification banners during focus and start a five-minute break automatically. Pausing or ending Focus restores the banner setting Luma changed. Manual changes take priority.
- **File Stash** keeps up to 24 local file or folder references in your user settings. Drag an item from Files to the screen edge where the bar sits, even when it is hidden. Move to the center and release when you see **Release to stash**. Press Escape to cancel. You can also select **File Stash → Add files** or **Add folder**. Click an item to open it. Use **Drag out** to open a native GTK shelf and drag individual entries or the whole set to another app. Removing a reference leaves the original untouched. If a file moves, remove the old entry and add it again.

## Notification previews

The clock expands into an incoming alert on the focused display, then folds back into the time or playing track. Click the message to open it, use an available action, or click the × to hide the preview. Hover to keep it open. Ordinary messages remain in notification history. WhatsApp Personal and Business show the account name without revealing the sender or message.

![The center pill expands for a sample calendar notification](previews/notification-pill.gif)

Adjust **Today → Alerts → Message duration** or turn off **Notification previews** to return to GNOME banners. Luma respects Do Not Disturb, the lock screen and app notification policies. Critical alerts, system feedback and complex prompts stay with GNOME. GNOME also handles banners while an interactive panel is open or the desktop cannot display a preview.

The clock or track fades back in during the collapse. A playback change can adjust the destination width without starting a competing animation. Luma briefly keeps one empty notification layout and up to three recently used panels for reuse. It removes message text and actions when the preview closes and clears cached panels on lock, monitor changes or shutdown.

## Headphone connections

Plug in your IEMs or connect Bluetooth earbuds and the clock expands for 5.5 seconds. Click the card to dismiss it early.

| Wired IEMs · 3.5 mm and USB-C | Bluetooth earbuds |
| :---: | :---: |
| ![The clock expands to show a wired IEM on the 3.5 mm jack](previews/wired-iem.gif) | ![The clock expands to show sample earbuds and the battery levels of both earbuds and the case](previews/headset.gif) |

*Recorded in GNOME with simulated connections and sample battery levels. The previews shorten the pause before the clock returns.*

## Appearance and motion

Open **More → Luma settings → Bar** to change the size and placement on all monitors. The defaults are 35 px height and 98% width, giving a 162 × 35 px clock at 100% display scaling. Pills sit 9 px from the screen edge with 7 px gaps. Height ranges from 32 to 48 px and width from 90% to 110%.

![Wide bar with colourful Ubuntu app icons and sample weather, battery and system readings](previews/bar-wide.png)

The dock uses each installed application’s icon, following your desktop icon theme. These captures use Ubuntu’s colourful Yaru icons.

On displays at least 1880 logical pixels wide, memory and CPU sit beside the pinned apps. Memory shows the percentage and GB in use. On [smaller displays](previews/bar-compact.png), Luma measures the free space on each side. It drops graphs, the second memory value or the AI percentages before moving a pill into **More**. The AI rings remain visible in compact mode.

Click weather, CPU, GPU, memory, AI usage, sound or Flow to expand that pill in place. Neighboring pills slide aside where space allows. Covered pills return as the panel folds back. Shared toolbar shortcuts still open below the bar, or above it on a bottom bar.

The weather pill includes battery percentage and a charge gauge when available. The gauge turns green on external power. When the weather pill is hidden, the battery moves to the network pill.

- **Bar** controls overlap hiding, reveal and hide delays, hover actions and the opening blur. Fullscreen windows hide the bar until the pointer rests at the edge. The default reveal takes 85 ms to trigger. The bar stays visible over the pills and waits 450 ms after the pointer leaves before hiding.
- **Widgets** controls weather, individual resource meters, AI usage, music, the headphone name, the tray shortcut and clipboard history. In **Widgets → Widget priority**, use the arrows to change the order of Weather, CPU, AI usage, Memory and GPU within each side. Higher entries get space first. **Reset order** restores the defaults.
- **Today** controls the background, weather city, up to six world clock time zones, notification previews, headphone alerts and the duration of message previews.

Open **Today → Background** and choose a swatch to change the mesh gradient on all displays. [Ember](previews/today-ember.png) is the default. The background picker also offers Tide, Lagoon, Iris, Juniper and Obsidian. The calendar and weather panels share the same palette. When music artwork is visible, its colors take precedence.

Hover over the center clock to open Today. Click to pin it open. The panel expands from the selected edge and the groups on either side slide apart. A brief blur clears as the controls appear. GNOME’s reduced-motion setting skips the animation. The greeting uses your local time and Ubuntu profile name. Bar colors follow the wallpaper and the player picks up cover colors. The interface uses the bundled Albert Sans variable font, with a desktop fallback. [Watch the transition](previews/clock-morph.gif)

## AI usage

Claude and Codex share one pill. The percentage and outer blue ring show weekly usage when available. The lighter inner ring shows the shorter window. Click anywhere on the pill or open **More → AI usage** to see enabled providers, local reset times and remaining quota together. The daily allowance divides the remaining weekly percentage by the time until reset. Click a provider name to open its usage page.

![AI limits with sample readings](previews/ai-limits.png)

Choose providers in **Luma settings → Widgets → AI usage**. Turning a provider off hides it from the pill, AI limits and More, and stops Luma requesting its readings. Turning both off hides the AI shortcut. The Claude Code connector stays configured until you choose **Disconnect**. For Claude Code, click **Connect** and start a new Claude Code session. Once your account supplies limits, the bar picks them up within 15 seconds while visible. A dash means no reading is available. Claude Desktop on its own does not supply readings.

The connector uses [Claude Code’s status-line data](https://code.claude.com/docs/en/statusline). It saves the previous status-line setting under `$XDG_STATE_HOME/luma` and forwards the original input to the existing command. It works without a prior command too. Only percentages, reset times and a recognized model family go into the private `$XDG_CACHE_HOME/luma/claude-usage.json` file. Readings expire at reset or after 24 hours, whichever comes first. Luma makes no Claude API requests. **Disconnect** restores the previous status line if it is still managed by Luma and removes the cached reading. Disconnect before removing Luma.

## Flow quick controls

Click the network pill or use the GNOME quick-settings shortcut (normally **Super + S**). On a connection tile, click the round icon to toggle the connection and the label or arrow for devices and networks. Escape goes back one page and closes the main panel. Clicking outside dismisses the panel.

Click **Brightness** to adjust the displays GNOME and the installed brightness extensions expose. Select a display under **Brightness on main panel** to remember it across sessions. Click **Sound** to switch outputs, the speaker icon to mute, or **Mic** to toggle the microphone. The top row opens battery profiles, screenshot capture, settings, lock and power actions. **More** includes keyboard layouts, airplane mode, GSConnect and the system tray when available. **Additional GNOME controls** opens the original menu for extensions that supply their own controls.

[Flow](previews/flow.png) · [Light appearance](previews/flow-light.png) · [Display selection](previews/flow-displays.png)

## Weather, calendar and alerts

- **Weather** shows Thiruvananthapuram by default. Click the forecast card for the next six hours, apparent temperature, rain probability and six more days. During playback use Weather beside Calendar and Alerts. More also opens Weather. Change the city or clear it in Luma settings. City searches and forecasts use [Open-Meteo](https://open-meteo.com/). One background worker shares results across displays for 30 minutes and retries failed requests after five minutes when needed.
- **Calendar** shows events from GNOME’s enabled calendars. Select a date in This week, open the month with the expand button or Calendar, and use the arrows or Today to navigate. Link a calendar opens GNOME Online Accounts. To add a local one-hour event, enter a title and time such as `Dentist Friday 3pm` or `Lunch 12:30`. Press Enter or + to review the date and time, then confirm to save to Personal. A time without a weekday uses the selected date.
- **Notifications** shows recent previews and opens the source when selected. Luma settings can hide message previews. Do Not Disturb and the lock screen suppress previews.
- **System tray** opens from the chevron when Ubuntu AppIndicators has active apps, or from More. Select an app or its menu button to access its controls.

Click the blue processor, pink graphics chip or violet memory module to open Activity. CPU shows a full-width history chart and logical CPU load. GPU uses NVIDIA NVML, AMD’s local busy counter or Intel i915/Xe counters. On hybrid systems Luma tries NVIDIA first. Intel shows the busiest engine across readable same-user DRM clients, which can exclude other users and recently started applications. Video memory appears only when the driver provides it. RAM leads with used, available and total memory. Memory readings automatically use MB or GB. CPU and RAM process rows show exact values and a bar scaled to the highest reading in that list. Installed app icons appear when a process can be matched. Switch between the three from the tabs. The compact graphs show up to 13 samples and the detail graphs hold up to 40. A graph starts fresh when its metric has been hidden everywhere.

During playback the center shows artwork, title, a moving playback indicator and the clock. The indicator pauses with the track, on hidden bars and when GNOME animations are off. The clock capsule expands into the panel and folds back into place. It can reverse direction mid-animation. With animations disabled, the panel opens and closes immediately. The expanded panel includes a larger cover, artist, playback progress when available, transport controls and world clocks. Playing Spotify takes priority over another playing source. When a player provides no artwork, a music icon takes its place. The player uses GNOME's MPRIS metadata. Timing is sampled when opening or changing the track or playback state, then estimated locally. Reopen the card to resynchronize after seeking.

The helper loads local JPEG, PNG or WebP covers and recognized Spotify image IDs over HTTPS from i.scdn.co. It sends no credentials or song titles and follows no redirects. It caches up to three small covers in memory. Image downloads have a 4 MiB limit, and decoded covers are limited to 12 megapixels. The version 2 image features require system Python Pillow. No music is downloaded.

## Checking missing widgets

Open **More → Luma settings → Diagnostics** or run `~/.local/bin/luma-desktop doctor` from the affected GNOME session. **Recheck** refreshes the results and **Copy report** copies a summary for troubleshooting. The report contains display sizes and widget states, without account identifiers, paths, clipboard contents or usage values.

- **Bar layout** shows switches that are off and which widgets moved to **More** on each screen. A hidden bar can pause readings.
- **Readings** checks local CPU and memory counters, available GPU counters and whether the Codex CLI is installed. Luma looks in PATH and common local, npm, nvm, fnm, mise, Volta, Bun, pnpm, Snap and Homebrew locations. The check uses existing Codex readings when available and makes no account request. If the CLI is found but no limits arrive, check `codex login status` and the profile used by Luma. A CLI installed in an unusual location can be linked into `~/.local/bin`.
- **System** lists the core packages and suggests a repair command if one is missing. The shared readings helper needs D-Bus. If psutil disappears after installation, the affected readings retry every 30 seconds while requested. Codex, GPU and weather can keep working.

From the extracted Luma directory, run a standalone check before installation. This also works when the installed copy predates Diagnostics.

```sh
env -u LD_LIBRARY_PATH /usr/bin/python3 -B tools/install.py --check
```

For an Ubuntu package repair followed by installation, run the command below as your regular user. It lists the missing packages and asks for confirmation before invoking the system package manager. It never installs GPU drivers or account tools.

```sh
env -u LD_LIBRARY_PATH /usr/bin/python3 -B tools/install.py --install-deps
```

## Updates and recovery

### Graphical setup

Download one installer from [GitHub Releases](https://github.com/athul-binu/luma-gnome/releases/latest).

- **Ubuntu package (.deb)** — Install the package, then open **Luma Setup** from Applications. APT handles dependencies. For example, run `sudo apt install ./Luma-Ubuntu-v46.deb` from the download folder, substituting the filename you downloaded.
- **ZIP** — Extract the archive and run **Luma Setup.sh** from the extracted folder.

Both use the same per-user installer. Choose a position, widgets and privacy preferences before installing. The Ubuntu package owns only the setup application and its bundled files. Luma keeps its live extension and updater in your account. Use **Remove Luma** in setup before removing the `luma-setup` package. [Setup and removal guide](SETUP.md)

### Command-line installation

Extract a trusted Luma v34 or newer ZIP and run this once from its Luma directory. It installs the updater and the extension. On first install or when upgrading from v28 or earlier, sign out and back in once to start the loader.

```sh
env -u LD_LIBRARY_PATH /usr/bin/python3 -B tools/install.py
```

### Updating from v34 onwards

Open **More → Luma settings → Updates**. Choose an update channel, click **Check for updates**, review the version and click **Install v…**. Reopen Settings after the update to load new controls.

- **Stable** is the default and checks the latest published GitHub release. It skips drafts and prereleases.
- **Beta** checks for a newer extension version on the `main` branch. Changes can reach testers before a stable release. Switching back to Stable keeps the installed version until a newer stable release is published.

Private online updates require repository access and a signed-in GitHub CLI. On versions before v40, use **Check for updates** to install the stable release with the channel picker. You can also use **Choose ZIP…** with a trusted, unextracted Luma ZIP. Local updates work offline and keep your channel selection.

The terminal commands work from any folder. Use `~/.local/bin/luma-desktop` if the command is outside your PATH.

```sh
luma-desktop update --check
luma-desktop update
luma-desktop update --channel beta --check
luma-desktop update --channel stable
luma-desktop update --file ~/Downloads/Luma-Ubuntu.zip
```

Checks run on request. The CLI uses the channel saved in Settings. The `--channel` option overrides it for one command. The older `--development` option is an alias for `--channel beta`.

The updater only installs a higher version. It checks compatibility and dependencies, stages the files, and hot-reloads the bars, styles, settings schema and readings helper when the current loader supports it. Your apps stay open. Luma closes open popovers and keeps clipboard history and its paused state in memory. Reopen the preferences window to pick up preferences changes. If Luma is inactive or the loader changed, the updater reports that a new sign-in is needed.

For maintainers, increase `version` in `extension/metadata.json` for each upgrade, including a stable release following a different beta build. Pushing a [version tag](CONTRIBUTING.md#prepare-a-release) starts the release checks and publishes the tested Debian package, ZIP and both SHA-256 checksums after both Ubuntu jobs pass. To load local edits at the same version, run `tools/install.py` from the source directory.

Each distinct build has its own folder so GNOME can load changed imports even at the same version number. Identical installs skip the switch. If importing or starting the new code fails during a live update, the installer restores the previous release. GNOME caches imported JavaScript until sign-out. Changes to the small Shell loader itself still require a new session.

| Command | Result |
| --- | --- |
| `~/.local/bin/luma-desktop status` | Shows running and installed versions, the live build ID and whether an update is pending. After activation, expect `hot_reload` to be true and `pending` to be false. |
| `~/.local/bin/luma-desktop reload` | Asks the running loader to apply the installed build. Already active builds are left alone. |
| `~/.local/bin/luma-desktop restore` | Disables Luma and restores previous integrations, keeping Luma files and pins. |
| `~/.local/bin/luma-desktop enable` | Requests activation again. A fresh discovery requires a sign-in. |

Before the first sign-in expect `enabled` to be true and `registered` and `active` to be false. Once loaded, expect all three flags and `handover` to be true. If the desktop does not respond, switch to a text console with **Ctrl + Alt + F3**, log in as the same user and run the restore command. Use the normal session bus for that user.

## Everyday controls

Click outside an open widget to dismiss it. Click another Luma control to switch widgets.

| Action | How to use it |
| --- | --- |
| Reveal the bar | Rest the pointer at the selected edge. The bar overlays overlapping windows without resizing them. |
| Launch or focus a pin | Click its icon or use **Super + 1** through **Super + 9**, then **Super + 0** for pin ten. Keyboard shortcuts follow the focused window, then the pointer if nothing has focus. |
| Open another window | Middle-click an app that supports multiple windows. A normal click requests a local window when only remote windows exist. Single-window apps are focused in place. |
| Manage an app | Hover over a running icon for previews. Right-click for window and pin controls. The chevron opens overflow. |
| Search | Press **Super + /** for applications. Hold **Alt** and press **Tab** to open numbered window previews beneath the bar on the focused display. Type a window or app name to filter, or press **1–9** to select a numbered preview before typing. Release **Alt** to switch. Press **Escape** to cancel or **Delete** to close the selected window. |
| Switch workspaces | Click or scroll the workspace indicator. Existing **Super + Page Up / Page Down** bindings remain unchanged. |
| Clipboard | Press **Ctrl + F9**. Pick an item to copy it, then paste normally. A star saves or removes a pin. Pause stops capture. Clear recent keeps pins. |
| Clock and music | Hover or click the center capsule for playback controls, date, calendar, notifications and world clocks. The expanded panel draws a slow gradient from the cover colors behind the player and widgets. The gradient settles when paused or when GNOME animations are disabled. |
| System | Scroll over the rightmost controls for volume. Click the network pill for Flow. The separate sound pill opens the sound panel directly. |
| Activity | Click CPU, GPU or RAM for the metric's detail view. CPU process percentages are relative to one logical CPU. GPU reports the first supported adapter with readable counters. |
| AI usage | Open the shared Claude and Codex pill to compare weekly and session limits. |
| Headphones and IEMs | Connecting Bluetooth headphones, a 3.5 mm plug or a recognized USB audio adapter expands the center pill on the focused display for 5.5 seconds. Click to dismiss early. The card respects Do Not Disturb, full-screen apps and reduced motion. |
| WhatsApp | Choose Personal or Business to focus its existing window or open it. Recognized account notifications briefly show the account in the center pill on the focused display when its bar is visible. Click the alert to switch to that account. Luma follows Do Not Disturb. If a configured launcher is missing, Luma uses Chrome profiles `Default` and `Profile 1` respectively. |

## Privacy and recovery

Wired alerts use GNOME's audio events. The 3.5 mm jack reports plug presence only, so any wired headphones appear as **Wired IEM**. Luma recognizes USB-C IEMs, DSP earphones and DACs from the output name, port and device details, even when another output stays selected. Plugging earphones into an already connected adapter triggers an alert only if the adapter reports the jack change.

If a USB-C IEM reports only a model name, select it in **Flow → Sound output** and enable **Treat as wired headphones**. Luma remembers that USB output locally. Disconnect and reconnect the USB device to see the alert. Use the same option to forget it. This option appears only for USB outputs Luma cannot identify automatically.

Luma listens for BlueZ connection events and shows the device name and available battery readings. For paired earbuds it tries the Fast Pair battery stream, then the OnePlus, OPPO or realme battery query when the device advertises the corresponding service. The helper closes the link after this brief read. The card can show a single BlueZ percentage or just the connection state when individual levels are unavailable. Closed cases often omit their reading. [QuickBuds protocol reference](https://github.com/spizganed/QuickBuds/blob/main/docs/OPPO-PROTOCOL.md)

Luma stores up to 15 recent text or image items in memory, subject to a 40 MiB total recent-item budget and 12 MiB per item. It supports PNG, JPEG and WebP. Explicit pins are local, **unencrypted** user-only files under `~/.local/share/luma/pins/`. Avoid pinning passwords. Apps can mark clipboard content sensitive, but some apps omit those hints. The clipboard widget ignores marked sensitive types. Unpinned entries disappear when the extension unloads, including when GNOME unloads extensions during locking.

Luma records its changes under `~/.local/state/luma/`. While active it temporarily disables Ubuntu Dock, Dash to Dock and Dash to Panel, plus known conflicting panel, workspace, Spotify and clipboard extensions. Diagnostics reports other active dock extensions. Luma restores the entries it disabled when you turn it off. It pauses Diodon collection through its settings. It leaves both previous histories in place. A user-level login check restores the recorded settings if Luma fails to load. The original managers retain their own persistence policies when restored.

To return only clipboard management to your previous tools, run the following. Change `false` to `true` to resume Luma history.

```sh
schemas="$HOME/.local/share/gnome-shell/extensions/luma@athul.local/schemas"
gsettings --schemadir "$schemas" set org.gnome.shell.extensions.luma clipboard-enabled false
```

To change the Business profile or world clocks, use the same schema directory. Reopen the appropriate panel after changing a setting.

```sh
gsettings --schemadir "$schemas" set org.gnome.shell.extensions.luma whatsapp-business-profile 'Profile 1'
gsettings --schemadir "$schemas" set org.gnome.shell.extensions.luma cities "['Asia/Kolkata','Europe/London','America/New_York','Asia/Tokyo']"
```

The helper uses the Codex CLI app server to request account rate limits using the profile configured during installation. It does not open chat logs or credential files itself. The CLI may contact the account service. A successful limit reading is reused for five minutes. No polling runs for metrics hidden everywhere. On resume, CPU starts with two new samples. The helper reads local network addresses for More and collects process names when the CPU or RAM detail is visible.

## Compatibility

| Environment | Current test coverage |
| --- | --- |
| Ubuntu 26.04 · GNOME Shell 50 · Wayland | Graphical setup, activation, desktop handover and removal passed in isolated sessions. |
| Ubuntu 24.04 · GNOME Shell 46 · Wayland | Activation and removal passed with Ubuntu 24.04 Shell and Mutter packages on a 26.04 host. The mixed environment logged runtime warnings. A clean 24.04 desktop check remains open. |
| Other GNOME versions and Xorg | Outside the current test matrix. |
| GPU monitoring | NVIDIA NVML, AMD amdgpu sysfs and Intel i915/Xe DRM clients. CPU and memory work independently. |
| Wired and Bluetooth audio | 3.5 mm jack, recognized USB audio adapters and Bluetooth connection events. Battery detail depends on the device. |
| Multiple displays | Tested with three virtual displays. Physical hotplug and fractional scaling need broader testing. |

## Build and tests

Run these from the Luma directory. The installer targets the signed-in user. It checks core dependencies before replacing any files, refuses to replace an unrelated extension and leaves system packages alone by default.

```sh
npm test
bash tests/isolated.sh
LUMA_RELOAD_TEST=1 bash tests/isolated.sh
LUMA_STRESS=1 bash tests/isolated.sh
env -u LD_LIBRARY_PATH /usr/bin/python3 -B tools/install.py
```

The test session uses a private home directory, bus, settings, clipboard and three virtual monitors. It launches a GTK fixture and sends input only to the isolated compositor. It prints a private temporary directory containing logs and screenshots. Treat those recordings as local diagnostic data because some panels display network addresses. The test probe is excluded from installation. The stress mode repeats the open, interrupted close, reopen and close sequence 30 times per display.

GNOME Shell 46 or 50, GJS, GLib tools, UPower bindings and system Python with PyGObject, dbus-python and psutil are needed. Pillow enables artwork and wallpaper sampling. The test harness uses Pillow, GTK 3, Node.js, Diodon schemas and Ubuntu Dock. Optional integrations include ddcutil, NVIDIA NVML, Chrome, Spotify, GNOME Clocks and Codex.

See [verification notes](VERIFICATION.md) for test coverage and remaining physical-device checks.

## Screenshots

[Today](previews/home-demo.png) · [Weather](previews/weather-demo.png) · [Calendar](previews/calendar-demo.png) · [Bottom edge](previews/bottom-demo.png) · [Tray](previews/tray-demo.png) · [Alerts](previews/alerts-demo.png)

[Wired IEMs and Bluetooth earbuds](#headphone-connections) · [AI usage pill](previews/ai-limits.png)

These GNOME Shell 50 captures use a temporary desktop, sample accounts, simulated hardware readings and Luma’s own backgrounds. The wide, compact and music-playing bars show real Ubuntu application icons; see [icon credits](THIRD_PARTY.md#ubuntu-yaru-icons-in-desktop-captures). The player uses the Lagoon mesh as cover art.

![System meters and music capsule](previews/playing.png)

![Music and world clocks](previews/media.png)

[Light wallpaper](previews/light.png) · [Activity](previews/stats.png) · [Wide bar](previews/bar-wide.png) · [Compact bar](previews/bar-compact.png) · [Launcher](previews/launcher.png) · [Clipboard](previews/history.png) · [AI usage](previews/ai-limits.png)

[Visual review and design choices](VISUAL-REVIEW.md)

Luma uses icons from installed Codex, Claude and WhatsApp launchers, then matching theme icons. If none are available, the pills use terminal, star and message symbols. Expanded views keep the service names visible. The [AI limits](previews/ai-limits.png) and [WhatsApp notification](previews/whatsapp-notice.png) previews show icons resolved from installed application metadata and the desktop theme.

## Inspiration

Luma draws inspiration from [Oriel](https://tryoriel.app/) and the dynamic desktop experiences it brings to Windows. Luma is an independently developed GNOME Shell extension for Linux, with its own implementation and design direction.

Luma is not affiliated with or endorsed by Oriel.

## License

Luma’s original source code is licensed under [GPL-3.0-or-later](LICENSE). Luma’s listed illustrations and backgrounds use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Branding is reserved. You can include the original logo when redistributing unmodified builds. Albert Sans uses the SIL Open Font License 1.1. See [NOTICE](NOTICE) and [asset terms and credits](THIRD_PARTY.md).
