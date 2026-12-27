# Changelog

## Unreleased

### Installation and updates

- First-time users can choose their bar position, height, weather city, world clocks and widgets in a graphical setup window. Clipboard history, message previews and AI usage are opt-in in this window.
- Reopen setup to update or remove Luma. Removal restores the desktop and keeps preferences and pins unless you choose to erase them.
- The online updater follows stable GitHub releases. Developers can still select the main branch explicitly. Beta testers can install a trusted ZIP.
- The compact Ubuntu ZIP includes setup and a separate SHA-256 checksum. The source archive retains the gallery and development tests.

### Desktop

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
