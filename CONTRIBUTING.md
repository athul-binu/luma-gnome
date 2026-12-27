# Contributing to Luma

## Reproduce a problem

Search the [issues](https://github.com/athul-binu/luma-gnome/issues) before opening a new report. Include your Ubuntu release, GNOME Shell version, Luma version, bar position and a short sequence another person can follow. Describe what appeared on screen and what you expected. Remove private details from screenshots. Follow the [security guide](SECURITY.md) for sensitive reports.

## Test a change

Use a branch with one focused change. For visible changes, include a short before-and-after recording with sample data. Describe how to check the behavior using the desktop controls. Mention which monitors, scaling and accessibility settings you tried.

From the repository root, run the checks relevant to the change.

| Command | Coverage |
| --- | --- |
| `npm test` | JavaScript model, Python helpers, installer validation and updater |
| `bash tests/updates.sh` | Stable and Beta selection, switching channels, installation and downgrade prevention in a private GTK session |
| `bash tests/setup.sh` | Graphical first install, reinstall, removal and data retention |
| `bash tests/isolated.sh` | Three virtual monitors, widgets, keyboard shortcuts and restoration |
| `LUMA_RELOAD_TEST=1 bash tests/isolated.sh` | Live upgrade and rollback |
| `LUMA_STRESS=1 bash tests/isolated.sh` | Repeated animation and interruption cycles |
| `bash tests/release.sh` | Rebuild both installers, verify checksums and payload parity, run both setup assistants, test activation, hot reload, rollback and removal |

Use a regular user account. The [workflow](.github/workflows/release.yml) lists Ubuntu packages for each runner. Local testing also needs Node.js, npm and the GTK 3 bindings for the full desktop fixture. Avoid running benchmarks alongside other desktop tests. The tests print temporary directories that may contain screenshots and local diagnostics. Review those files before sharing.

## Prepare a release

1. Test a clean revision. Increase the integer in `extension/metadata.json` for every upgrade, including the stable build after a beta. Move relevant notes from Unreleased into a dated section in [the changelog](CHANGELOG.md).
2. Review the [asset inventory](THIRD_PARTY.md) and confirm the project license before public distribution. Verify installation, upgrade, restore and removal on the target Ubuntu versions. Record any remaining limitations.
3. Create the version tag on the tested commit. Use a format such as `v0.9.0-beta.1`, `v0.9.0-rc.1` or `v1.0.0`. Keep the tag fixed.
4. Push the tag to GitHub when ready to publish. **Release checks** runs on Ubuntu 24.04 and 26.04. Both jobs build and test both formats and install and remove the Debian package on disposable runners. Once both pass, the release job verifies the tag still points to the tested commit, checks both SHA-256 files and publishes the packages tested on 24.04. Tags ending in `-beta.N` or `-rc.N` create prereleases. Ordinary pushes to main and pull requests run checks only.
5. Verify the release and update paths. Stable resolves the latest published release to its tagged commit. Beta follows main and only installs higher extension versions. For an existing unpublished tag, manual dispatch with the draft option creates a draft for review.

To build and test a local candidate, install `dpkg`, `desktop-file-utils` and `unzip` along with the desktop test dependencies. Run `bash tests/release.sh` as your regular user. The `.deb`, `.zip` and two checksums appear in `dist/`. Run `sha256sum --check *.deb.sha256 *.zip.sha256` in that directory to verify both formats.

For a build without tests, run `/usr/bin/python3 -B tools/package.py --release`. It writes both formats beside the repository. Add `--zip-only` to skip the Debian build or use `--output PATH.zip` to choose the output directory and basename. The Debian package version uses the integer extension version followed by the package revision, for example `42-1`. CI sets `SOURCE_DATE_EPOCH` to the commit timestamp for reproducible archives.
