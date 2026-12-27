# Contributing to Luma

## Reproduce a problem

Search the [issues](https://github.com/athul-binu/luma-gnome/issues) before opening a new report. Include your Ubuntu release, GNOME Shell version, Luma version, bar position and a short sequence another person can follow. Describe what appeared on screen and what you expected. Remove private details from screenshots. Follow the [security guide](SECURITY.md) for sensitive reports.

## Test a change

Use a branch with one focused change. For visible changes, include a short before-and-after recording with sample data. Describe how to check the behavior using the desktop controls. Mention which monitors, scaling and accessibility settings you tried.

From the repository root, run the checks relevant to the change.

| Command | Coverage |
| --- | --- |
| `npm test` | JavaScript model, Python helpers, installer validation and updater |
| `bash tests/setup.sh` | Graphical first install, reinstall, removal and data retention |
| `bash tests/isolated.sh` | Three virtual monitors, widgets, keyboard shortcuts and restoration |
| `LUMA_RELOAD_TEST=1 bash tests/isolated.sh` | Live upgrade and rollback |
| `LUMA_STRESS=1 bash tests/isolated.sh` | Repeated animation and interruption cycles |
| `bash tests/release.sh` | Build twice, verify checksum, extract the ZIP, run setup and start and remove Luma in a private GNOME session |

Use a regular user account. The [workflow](.github/workflows/release.yml) lists Ubuntu packages for each runner. Local testing also needs Node.js, npm and the GTK 3 bindings for the full desktop fixture. Avoid running benchmarks alongside other desktop tests. The tests print temporary directories that may contain screenshots and local diagnostics. Review those files before sharing.

## Prepare a release

1. Test a clean revision. Increase the integer in `extension/metadata.json` for every upgrade, including the stable build after a beta. Move relevant notes from Unreleased into a dated section in [the changelog](CHANGELOG.md).
2. Review the [asset inventory](THIRD_PARTY.md) and confirm the project license before public distribution. Verify installation, upgrade, restore and removal on the target Ubuntu versions. Record any remaining limitations.
3. Create the version tag on the tested commit. Use a format such as `v0.9.0-beta.1`, `v0.9.0-rc.1` or `v1.0.0`. Keep the tag fixed.
4. In Actions, manually run **Release checks** for that tag with the draft option enabled. Ordinary pushes and pull requests run checks only. Both Ubuntu jobs must succeed before the draft job can use the tested ZIP.
5. Review the draft, tag, checksum, supported versions, upgrade instructions and known issues. Confirm that beta and release candidate drafts are marked as prereleases. Publish separately when ready. The stable updater resolves the latest published release tag to a specific source commit.

To build a local candidate without using GitHub, run `bash tests/release.sh`. The ZIP and checksum appear in `dist/`. Run `sha256sum --check *.zip.sha256` in that directory to verify the downloaded files.
