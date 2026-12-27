#!/bin/bash
# Use a disposable home, dconf, X11 display and session bus for install/removal.
set -eu
cd "$(dirname "$0")/.."
profile=$(mktemp -d /tmp/luma-setup.XXXXXXXX)
echo "$profile"
mkdir -m700 "$profile/home" "$profile/run"
env -i PATH=/usr/bin:/bin HOME="$profile/home" XDG_RUNTIME_DIR="$profile/run" \
    XDG_CONFIG_HOME="$profile/config" XDG_DATA_HOME="$profile/data" XDG_STATE_HOME="$profile/state" \
    XDG_CACHE_HOME="$profile/cache" XDG_CONFIG_DIRS="$profile/etc" LANG=C.UTF-8 GTK_A11Y=none \
    GDK_BACKEND=x11 GSK_RENDERER=cairo \
    dbus-run-session -- xvfb-run -a /usr/bin/python3 -B tests/setup_probe.py "${1:-$PWD}"
