# Changelog

## v0.46.0 · 2026-12-28

- Bundle Albert Sans and its license in the Debian and ZIP installers. When upgrading from v45 through the built-in updater, run Luma Setup once to get the bundled font.
- Use installed app and theme icons for Claude, Codex and WhatsApp, with generic symbols when an icon is unavailable.
- Leave weather, clipboard history, notification previews and AI usage off by default for new command-line installs. Existing choices are preserved.
- Refresh the website, screenshots and film. Document source and artwork licenses in [NOTICE](NOTICE) and [THIRD_PARTY.md](THIRD_PARTY.md).
- Test fresh setup, upgrading from the published v45 ZIP, hot reload, rollback and restoring the native desktop on Ubuntu 24.04 and 26.04.

## v0.45.0 · 2026-12-27

- Keep GNOME compositing while the bar is visible over a window on the built-in display. This addresses the whole row disappearing over maximized apps on a hybrid-graphics laptop. Luma releases its request after the bar hides.

### Included development build v44

- Moving the pointer back into the bar during its closing animation now reverses the fade. After it closes, the normal edge trigger and reveal delay still apply.

### Included development build v43

- Fixed a flicker when moving from Today back to the screen edge over a maximized window. Luma checks the pointer position before hiding the revealed bar and keeps the configured delays.

### Included development build v42

- Install the Ubuntu package and open **Luma Setup** from Applications. The ZIP remains available. Both install the same per-user extension and support live updates and rollback.
- Release checks build both formats on Ubuntu 24.04 and 26.04 and publish each installer with its own SHA-256 checksum on version tags.

## v0.40.0 · 2026-12-27

- Choose Stable or Beta under **Luma settings → Updates**. Stable follows published releases. Beta checks for newer builds on main. Switching channels clears any pending install offer and keeps your installed version.
- The CLI follows your saved choice and accepts a one-time `--channel stable` or `--channel beta` override. Trusted ZIP updates still work offline.
- Pushing a version tag now publishes the tested ZIP and checksum after both Ubuntu jobs pass. Beta and release candidate tags publish as prereleases.

## v0.39.0 · 2026-12-27

This is Luma’s first stable release, extension version 39.

- Prioritize the widgets that matter on each side of the bar. Narrow displays use compact readings and keep overflow in More.
- First clicks begin expanding the pill while the contents load in stages. Existing hover preparation and reduced motion are preserved.
- Added AMD utilization, Intel engine estimates, common Codex CLI installation paths, and reversible handover for Dash to Dock and Dash to Panel.
- Intel statistics cover readable applications only. AMD requires a readable driver busy counter. Physical AMD hardware and cable hotplug still need testing.

### Installation and updates

- First-time users can choose their bar position, height, weather city, world clocks and widgets in a graphical setup window. Clipboard history, message previews and AI usage are opt-in in this window.
- Reopen setup to update or remove Luma. Removal restores the desktop and keeps preferences and pins unless you choose to erase them.
- The online updater follows stable GitHub releases. Developers can still select the main branch explicitly. Beta testers can install a trusted ZIP.
- The compact Ubuntu ZIP includes setup and a separate SHA-256 checksum. The source archive retains the gallery and development tests.

### Desktop

- Includes the v38 USB-C IEM and DSP headphone detection improvements and the option to remember ambiguous USB audio outputs.

- Flow, Weather, system meters and AI usage start preparing after a short hover. Luma prepares one panel at a time and discards unused work after four seconds. Clicking immediately still opens the widget without waiting for a timer.
- Wired IEMs and recognized USB audio adapters can trigger the same connection animation as Bluetooth headphones. Switching between available outputs keeps the current card in place.
- Notification cards can expand from the clock, show supported actions and return to the previous clock or music view. Disabling message previews returns ordinary banners to GNOME.

### Testing notes

- The installer and removal path were exercised in temporary profiles. Real device labels, suspend and resume, and physical multi-display behavior need further testing. See the [compatibility table](README.md#compatibility).

## Earlier development builds

These are internal extension versions. See [verification notes](VERIFICATION.md) for the tests performed on each build.

- **v34** added the updater, offline ZIP installation and rollback on live activation failure.
- **v33** added preflight dependency checks and widget diagnostics.
- **v32** introduced the shared AI usage pill, compact bar and Today backgrounds.
- **v29** introduced Flow quick controls and live reload.
