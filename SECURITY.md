# Reporting security concerns

If clipboard content, messages, account data or update behavior may expose someone to harm, keep the details private. Use **Security → Report a vulnerability** on the [repository security page](https://github.com/athul-binu/luma-gnome/security) if available. If the option is missing, contact the repository owner privately or request a private reporting channel without including details in an issue.

Include the Luma version, GNOME Shell version, installation source, affected feature and steps using synthetic data. Do not attach credentials, real notifications, clipboard pins, raw logs, or complete home-directory paths.

## Reducing exposure

- Turn off clipboard history or notification previews in Luma settings if they are involved. Pinned entries are stored unencrypted on your computer. Use the optional erase switch during removal if you want to delete them.
- To restore the desktop, run `~/.local/bin/luma-desktop restore` as your usual user. This preserves your saved data.
- Install updates from trusted sources. Checksums help identify a mismatched download. Verify the source of the checksum too.
- The project is preparing its first public release. Check the [changelog](CHANGELOG.md) for relevant fixes before retesting.
