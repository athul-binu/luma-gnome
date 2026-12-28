# v0.46.0 release-candidate smoke checklist

The candidate uses extension version 46 and Debian package version 46-1.
Keep the repository private and do not create a release tag or announce a stable
release until the release review is complete. Asset permissions still marked
unresolved in THIRD_PARTY.md remain a separate publication blocker.

## Repeatable automated checks

The release workflow tests Ubuntu 24.04/GNOME 46 and Ubuntu 26.04/GNOME 50 with
headless Wayland compositors, disposable users' settings and software rendering.
`tests/release.sh` builds both formats twice, verifies checksums, compares their
payloads, drives GTK setup and exercises live reload/rollback.

Fresh installation and removal/restoration:

```sh
LUMA_RELEASE_SMOKE=1 bash tests/isolated.sh
```

Actual previous-release upgrade (not a version-number simulation): download and
verify the v0.45.0 ZIP and its SHA-256 file, extract it to `/path/to/baseline`,
then use the candidate's test harness with those untouched source files:

```sh
LUMA_RELEASE_SMOKE=1 \
LUMA_SMOKE_BASELINE=/path/to/baseline/Luma \
LUMA_SMOKE_UPGRADE_ZIP=/path/to/Luma-Ubuntu-v46.zip \
bash tests/isolated.sh
```

For a Debian setup-app upgrade, use a copy of the actual v45 Debian payload as
the baseline and set `LUMA_SMOKE_UPGRADE_INSTALLER=/usr/share/luma-setup` after
APT installs v46. Do not set the ZIP variable at the same time.

The smoke test verifies active and installed versions, preferences and pin
preservation, removal of managed launchers, restoration of the original GNOME
extension settings, actual Ubuntu Dock activation, native panel visibility and
absence of remaining Luma bar actors. Its observer extension exists only in the
disposable test profile. Results are printed as JSON and saved in that profile's
`release-smoke.json`; VERIFICATION.md records completed runs and their limits.

## Manual clean Ubuntu 24.04 Wayland desktop check — open

These steps require a clean Ubuntu 24.04 desktop/VM with a normal GDM login.
Headless/container results do not mark these boxes complete.

- [ ] Confirm Ubuntu 24.04, GNOME Shell 46 and `echo "$XDG_SESSION_TYPE"` =
  `wayland`. Use a disposable desktop account with no existing Luma installation.
  Record the package versions, display/GPU setup and original panel/Dock state.
- [ ] Verify the candidate installer with its matching `.sha256` file. Install
  the `.deb` with APT and open Luma Setup as the desktop user. Review the default
  privacy choices, finish setup and sign out/in if requested.
- [ ] Confirm both `installed_version` and `running_version` are 46 in
  `~/.local/bin/luma-desktop status`, with `active: true` and `pending: false`.
  Exercise the bar, Settings and More on each connected display.
- [ ] Remove Luma through Setup with the erase option off. Confirm the native
  panel and Ubuntu Dock work again, user settings/pins are preserved, and a
  fresh sign-out/in leaves the ordinary desktop active. Remove `luma-setup`
  with APT only after restoring the user's desktop.
- [ ] Repeat in a fresh profile using the verified ZIP and Luma Setup.sh.
- [ ] Install the genuine v0.45.0 release first. Confirm version 45 is running,
  save recognizable preferences and a disposable pin, then apply the v46 ZIP
  through Choose ZIP. Confirm version 46 and preserved choices/pins. Repeat
  with APT upgrading the setup app and its Update Luma action.
- [ ] Check lock/unlock, suspend/resume, physical display hotplug and the
  emergency `~/.local/bin/luma-desktop restore` path from a TTY. Record failures
  or untested hardware explicitly rather than marking them passed.
