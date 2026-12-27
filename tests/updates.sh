#!/bin/bash
# Drive the real Updates page against an offline installation and two fixture builds.
set -euo pipefail
cd "$(dirname "$0")/.."
profile=$(mktemp -d /tmp/luma-updates.XXXXXXXX)
trap 'rm -rf -- "$profile"' EXIT
mkdir -m700 "$profile/home" "$profile/run"
cp -r extension "$profile/"
glib-compile-schemas --strict "$profile/extension/schemas"
# Only replace the Shell preferences base class, which requires a running Shell.
sed -i '/^import {ExtensionPreferences}/c class ExtensionPreferences {}' "$profile/extension/prefs.js"
echo 'export {updatesPage};' >>"$profile/extension/prefs.js"
cp tests/updates.js "$profile/"
mv "$profile/extension/update.py" "$profile/extension/backend.py"
cp tests/update_fixture.py "$profile/extension/update.py"
env -i PATH=/usr/bin:/bin HOME="$profile/home" XDG_RUNTIME_DIR="$profile/run" \
    XDG_CONFIG_HOME="$profile/config" XDG_DATA_HOME="$profile/data" XDG_STATE_HOME="$profile/state" \
    XDG_CACHE_HOME="$profile/cache" XDG_CONFIG_DIRS="$profile/etc" LANG=C.UTF-8 GTK_A11Y=none \
    GDK_BACKEND=x11 GSK_RENDERER=cairo GSETTINGS_SCHEMA_DIR="$profile/extension/schemas" \
    dbus-run-session -- xvfb-run -a gjs -m "$profile/updates.js"
