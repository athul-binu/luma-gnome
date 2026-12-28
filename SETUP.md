# Luma for Ubuntu

Choose one installer for Ubuntu 24.04 or 26.04 with GNOME Shell 46 or 50. Both use the same setup window and install Luma for your account.

## Install v0.46.0

[Download the installer and matching checksum](https://github.com/athul-binu/luma-gnome/releases/tag/v0.46.0). Choose either the Debian package (46-1) or ZIP (extension version 46). Keep the matching `.sha256` file beside your installer.

For the Debian package, verify the download with

```sh
sha256sum --check Luma-Ubuntu-v46.deb.sha256
```

For the ZIP, use

```sh
sha256sum --check Luma-Ubuntu-v46.zip.sha256
```

Check that the result says `OK` before proceeding. See [verification notes](VERIFICATION.md) and [asset terms](THIRD_PARTY.md).

### Ubuntu package (.deb)

1. Open the downloaded `.deb` in Ubuntu's package installer and approve installation. You can also run `sudo apt install ./Luma-Ubuntu-v46.deb` in the download folder.
2. Open **Luma Setup** from the applications menu or run `luma-setup` as your regular desktop user. Installing the package adds the setup application and its dependencies. Each user chooses whether to enable Luma.

### ZIP

Extract the ZIP into a new folder. In Files, right-click **Luma Setup.sh** and choose **Run as a Program**. If the file isn't executable, use **Properties → Permissions** to allow execution or open a terminal in the extracted folder and run `sh "Luma Setup.sh"`.

## Set up

1. Review the GNOME version and missing packages. Use your regular desktop account. For the graphical setup window, Ubuntu needs python3-gi, gir1.2-gtk-4.0 and gir1.2-adw-1.
2. Choose the bar position, height, city, time zones and widgets. Blank weather and clock fields keep those features off. Open-Meteo receives the weather query when enabled.
3. Review privacy choices. Clipboard history, message previews and AI usage start off in graphical setup. Pinned items are stored unencrypted on your computer. Codex may contact your account service. Claude Code needs a separate connection.
4. Select **Install Luma**. Sign out and back in if prompted. Luma manages conflicting panels and the Ubuntu Dock while active. If clipboard history is enabled, it can also pause existing clipboard managers.

On a fresh command-line install, weather, clipboard history, notification previews, and AI usage start off. Existing saved settings are preserved. Use graphical setup to choose these options before activation.

## Update or remove

Open **More → Luma settings → Updates**. Choose **Stable** for published releases or **Beta** for newer test builds from the main branch. Click **Check for updates**, then click **Install** for the version shown. Reopen Settings to see any new controls.

Private updates need a signed-in GitHub CLI with repository access. You can also use **Choose ZIP…** with a trusted ZIP, including when upgrading from an older version without the channel picker. Leave the ZIP intact for the built-in updater.

The built-in updater hot-reloads compatible updates for your account. Installing a newer `.deb` refreshes the setup application. Reopen **Luma Setup** and choose **Update Luma** to apply its bundled version. **Choose ZIP…** accepts ZIP files only.

### Upgrade from v0.45.0

Choose **Stable** and **Check for updates** to get v46, or use **Choose ZIP…** with the verified, unextracted v46 ZIP. The v45 updater skips font files. To get Albert Sans immediately, run the new ZIP’s **Luma Setup.sh** or install the new Debian package and open **Luma Setup**. Select **Update Luma**. Existing settings and pins are preserved.

If prompted, sign out and back in. Check the version in Settings or run

```sh
~/.local/bin/luma-desktop status
```

Both `running_version` and `installed_version` should be `46` once active.

### Restore the desktop and uninstall

For full removal, first reopen **Luma Setup** or run **Luma Setup.sh** and choose **Remove Luma** to restore desktop integrations and remove Luma. The optional erase switch also removes your settings and pinned clipboard items. Leave it off to keep them.

If you installed the Ubuntu package, you can then run `sudo apt remove luma-setup`. Removing just the package leaves each user's extension in place. Reinstall the package or open the ZIP setup window if you still need to remove the extension.

If you cannot use the desktop, press **Ctrl + Alt + F3**, sign in with your regular account and run `~/.local/bin/luma-desktop restore`. This disables Luma and keeps the installed files. You can also remove it from the extracted folder with `/usr/bin/python3 -B tools/uninstall.py --yes`.

## Desktop font

Setup includes Albert Sans and its SIL Open Font License. It links the bundled font directory into the current user's data directory at `fonts/luma@athul.local`. It leaves existing files in place and removes only its own link during uninstallation. No font download or system-wide font change is required. GNOME preferences and Setup use the desktop’s native GTK typography.

Older updaters through v45 skip font files in ZIPs. The bar still works with the desktop fallback. Run the new Setup once to get Albert Sans immediately on those systems. Future updates made by the new updater carry the font and license together.
