# Luma for Ubuntu

Extract this ZIP into a new folder. In Files, right-click **Luma Setup.sh** and choose **Run as a Program**. If the file isn't executable, use **Properties → Permissions** to allow execution or open a terminal in the extracted folder and run `sh "Luma Setup.sh"`.

## Set up

1. Review the GNOME version and missing packages. Use your regular desktop account. For the graphical setup window, Ubuntu needs python3-gi, gir1.2-gtk-4.0 and gir1.2-adw-1.
2. Choose the bar position, height, city, time zones and widgets. Blank weather and clock fields keep those features off. Open-Meteo receives the weather query when enabled.
3. Review privacy choices. Clipboard history, message previews and AI usage start off in graphical setup. Pinned items are stored unencrypted on your computer. Codex may contact your account service. Claude Code needs a separate connection.
4. Select **Install Luma**. Sign out and back in if prompted. Luma manages conflicting panels and the Ubuntu Dock while active. If clipboard history is enabled, it can also pause existing clipboard managers.

The command-line installer in tools/install.py skips these pages and uses the existing schema defaults. For a first install with privacy choices, use the setup window.

## Update or remove

Open **More → Luma settings → Updates** to check for stable releases. To try a beta, choose the trusted ZIP directly. Do not extract it for the built-in updater.

Run **Luma Setup.sh** again and choose **Remove Luma** to restore desktop integrations and remove Luma. The optional erase switch also removes your settings and pinned clipboard items. Leave it off to keep them.

If you cannot use the desktop, press **Ctrl + Alt + F3**, sign in with your regular account and run `~/.local/bin/luma-desktop restore`. This disables Luma and keeps the installed files. You can also remove it from the extracted folder with `/usr/bin/python3 -B tools/uninstall.py --yes`.
