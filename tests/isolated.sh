#!/bin/bash
# Launch a separate session bus, dconf, application data and three software-rendered outputs.
set -eu
unset LD_LIBRARY_PATH GNOME_SHELL_SESSION_MODE WAYLAND_DISPLAY DISPLAY SESSION_MANAGER XAUTHORITY GTK_MODULES
ROOT=$(cd "$(dirname "$0")/.." && pwd)
if [[ "${1:-}" != inner ]]; then
    RUN=$(mktemp -d /tmp/luma-session.XXXXXXXX)
    echo "$RUN"
    export RUN ROOT
    export HOME="$RUN/home" XDG_DATA_HOME="$RUN/data" XDG_CACHE_HOME="$RUN/cache" XDG_CONFIG_HOME="$RUN/config" XDG_RUNTIME_DIR="$RUN/runtime" XDG_STATE_HOME="$RUN/state"
    export XDG_DATA_DIRS=/usr/share:/usr/local/share XDG_CONFIG_DIRS="$RUN/etc" XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland
    export LIBGL_ALWAYS_SOFTWARE=1 GSETTINGS_BACKEND=dconf
    export PATH=/usr/bin:/bin
    unset CODEX_HOME CLAUDE_CONFIG_DIR DBUS_SESSION_BUS_ADDRESS XDG_SESSION_ID XDG_SESSION_DESKTOP
    mkdir -p "$HOME/Desktop" "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME" "$XDG_CONFIG_DIRS"
    chmod 700 "$XDG_RUNTIME_DIR"
    exec dbus-run-session -- bash "$ROOT/tests/isolated.sh" inner 2>"$RUN/bus.log"
fi
if [[ "$HOME" == /tmp/luma-session.*/home && "$HOME" = "$RUN/home" && -n "$DBUS_SESSION_BUS_ADDRESS" ]]; then
    gsettings set org.gnome.shell enabled-extensions "['ubuntu-dock@ubuntu.com']"
    if [[ -n "${LUMA_SETUP_TEST:-}" ]]; then
        choices=$(/usr/bin/python3 -B -c 'import json,sys;sys.path.insert(0,sys.argv[1]);from onboarding import DEFAULTS;print(json.dumps(DEFAULTS))' "$ROOT/tools")
        /usr/bin/python3 -B "$ROOT/tools/install.py" --first-run <<< "$choices"
    elif [[ -n "${LUMA_RELEASE_SMOKE:-}" ]]; then
        # Record the disposable desktop before installing the exact candidate
        # or an unpacked, checksum-verified previous release.
        observer="$XDG_DATA_HOME/gnome-shell/extensions/luma-smoke-observer@luma.test"
        mkdir -p "$observer"
        cp "$ROOT/tests/release_observer.js" "$observer/extension.js"
        cat > "$observer/metadata.json" <<'JSON'
{"uuid":"luma-smoke-observer@luma.test","name":"Luma release test observer","description":"Disposable release-test observer","shell-version":["46","50"],"version":1}
JSON
        gsettings set org.gnome.shell enabled-extensions "['ubuntu-dock@ubuntu.com','luma-smoke-observer@luma.test']"
        /usr/bin/python3 -B - "$RUN/desktop-before.json" <<'PY'
import json, sys
from pathlib import Path
from gi.repository import Gio
shell = Gio.Settings.new('org.gnome.shell')
Path(sys.argv[1]).write_text(json.dumps({key: shell.get_strv(key)
    for key in ('enabled-extensions', 'disabled-extensions')}))
PY
        /usr/bin/python3 -B "${LUMA_SMOKE_BASELINE:-$ROOT}/tools/install.py"
    elif [[ -n "${LUMA_RELOAD_TEST:-}" ]]; then
        mkdir "$RUN/project"
        cp -r "$ROOT/tools" "$ROOT/extension" "$RUN/project/"
        if [[ -n "${LUMA_RELEASE_ZIP:-}" ]]; then
            # A disposable older version lets the CLI install the untouched
            # release ZIP over the Debian payload using its normal version gate.
            /usr/bin/python3 -B - "$RUN/project/extension/metadata.json" <<'PY'
import json, sys
from pathlib import Path
path = Path(sys.argv[1])
metadata = json.loads(path.read_bytes())
metadata['version'] -= 1
path.write_text(json.dumps(metadata))
PY
        fi
        sed -i 's/Headsets(dbus.SystemBus()/Headsets(dbus.SessionBus()/' "$RUN/project/extension/readings.py"
        /usr/bin/python3 -B "$RUN/project/tools/install.py"
    else
        /usr/bin/python3 -B "$ROOT/tools/install.py"
    fi
    if [[ -n "${LUMA_STRESS:-}" ]]; then
        mkdir -p "$HOME/.local/bin"
        install -m 0700 "$ROOT/tests/fixture-codex.py" "$HOME/.local/bin/codex"
    fi
    if [[ -n "${LUMA_SETUP_TEST:-}" ]]; then
        test -f "$XDG_DATA_HOME/fonts/luma@athul.local/AlbertSans.ttf"
        test -f "$XDG_DATA_HOME/fonts/luma@athul.local/OFL.txt"
    fi
    mkdir -p "$XDG_DATA_HOME/applications"
    cp "$ROOT/tests/fixture.py" "$ROOT/tests/fixture-player.py" "$RUN/"
    # Use local fixtures to avoid depending on release-specific Ubuntu wallpapers.
    cp "$ROOT/extension/assets/mesh-lagoon.png" "$RUN/cover.png"
    /usr/bin/python3 -B - "$RUN" <<'PY'
import sys
from pathlib import Path
from PIL import Image

directory = Path(sys.argv[1])
Image.new('RGB', (1920, 1080), (33, 124, 95)).save(directory / 'dark.png')
Image.new('RGB', (1920, 1080), (212, 196, 168)).save(directory / 'light.png')
PY
    printf '[Desktop Entry]\nType=Application\nName=Luma Fixture\nExec=/usr/bin/python3 %s/fixture.py\nStartupWMClass=org.luma.Fixture\nSingleMainWindow=false\n' "$RUN" >"$XDG_DATA_HOME/applications/org.luma.Fixture.desktop"
    export WAYLAND_DISPLAY=luma-test GDK_BACKEND=wayland
    DEST="$XDG_DATA_HOME/gnome-shell/extensions/luma@athul.local"
    DEST="$DEST/releases/$(/usr/bin/python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["luma-build"])' "$DEST/metadata.json")"
    if [[ -z "${LUMA_SETUP_TEST:-}" && -z "${LUMA_RELEASE_SMOKE:-}" ]]; then
        schema=org.gnome.shell.extensions.luma
        if [[ -n "${LUMA_RELOAD_TEST:-}" ]]; then
            for key in clipboard-enabled notification-previews show-codex show-claude show-weather; do
                test "$(gsettings --schemadir "$DEST/schemas" get "$schema" "$key")" = false
            done
        fi
        # Integration probes exercise optional features with fixture data.
        for key in clipboard-enabled notification-previews show-codex show-claude show-weather show-gpu; do
            gsettings --schemadir "$DEST/schemas" set "$schema" "$key" true
        done
        gsettings --schemadir "$DEST/schemas" set "$schema" weather-city Thiruvananthapuram
        gsettings --schemadir "$DEST/schemas" set "$schema" cities "['Asia/Kolkata','Europe/London','America/New_York','Asia/Tokyo']"
    fi
    if [[ -n "${LUMA_WIDGET_TEST:-}" ]]; then
        if [[ -n "${LUMA_SCALE_TEST:-}" ]]; then
            gsettings set org.gnome.mutter experimental-features "['scale-monitor-framebuffer']"
        fi
        cp "$ROOT/tests/widgets.js" "$DEST/probe.js"
        sed -i '1i import {probe} from "./probe.js";' "$DEST/extension.js"
        sed -i '/this.hidePanel();/a\            probe(this);' "$DEST/extension.js"
    elif [[ -z "${LUMA_SETUP_TEST:-}" && -z "${LUMA_RELOAD_TEST:-}" && -z "${LUMA_RELEASE_SMOKE:-}" && -e "$ROOT/tests/probe.js" ]]; then
        # Feed the same status-line protocol Claude Code supplies, using only fixture data.
        /usr/bin/python3 -B "$DEST/claude_connect.py" connect
        now=$(date +%s)
        printf '{"model":{"display_name":"Claude Opus"},"rate_limits":{"five_hour":{"used_percentage":34,"resets_at":%s},"seven_day":{"used_percentage":58,"resets_at":%s}}}' \
            "$((now+6300))" "$((now+253000))" | /usr/bin/python3 -I -S -B "$DEST/claude_usage.py" >/dev/null
        # Route the test helper's BlueZ listener to the private bus.
        sed -i 's/Headsets(dbus.SystemBus()/Headsets(dbus.SessionBus()/' "$DEST/readings.py"
        cp "$ROOT/tests/probe.js" "$DEST"
        sed -i '1i import {probe} from "./probe.js";' "$DEST/extension.js"
        sed -i '/this.hidePanel();/a\            probe(this);' "$DEST/extension.js"
    fi
else exit 2; fi
favorites="['org.gnome.Nautilus.desktop','org.gnome.Terminal.desktop','org.gnome.TextEditor.desktop','org.gnome.Calculator.desktop','org.gnome.Settings.desktop','org.gnome.clocks.desktop','org.gnome.Logs.desktop','org.gnome.DiskUtility.desktop'"
for fixture in 9 10; do
    printf '[Desktop Entry]\nType=Application\nName=Luma Test App %s\nExec=/usr/bin/true\nIcon=application-x-executable\n' "$fixture" >"$XDG_DATA_HOME/applications/org.luma.Pin$fixture.desktop"
    favorites+=", 'org.luma.Pin$fixture.desktop'"
done
gsettings set org.gnome.shell favorite-apps "$favorites]"
gsettings set org.gnome.shell welcome-dialog-last-shown-version "'99.0'"
gsettings set org.gnome.desktop.wm.keybindings switch-applications "['<Super>Tab']"
gsettings set org.gnome.desktop.wm.keybindings switch-windows "['<Alt>Tab']"
gsettings set org.gnome.desktop.interface enable-animations true
gsettings set org.gnome.desktop.interface enable-hot-corners false
gsettings set org.gnome.desktop.interface color-scheme "'default'"
gsettings set org.gnome.desktop.background picture-uri "'file://$RUN/dark.png'"
gsettings set org.gnome.desktop.session idle-delay 0
session_args=()
if gnome-shell --help | grep -q -- '--sm-disable'; then session_args+=(--sm-disable); fi
if [[ -n "${LUMA_SHELL_MODE:-}" ]]; then session_args+=(--mode="$LUMA_SHELL_MODE"); fi
gnome-shell --headless --wayland --no-x11 "${session_args[@]}" --force-animations --wayland-display=luma-test \
   --virtual-monitor 1920x1080@144 --virtual-monitor 1920x1080@144 --virtual-monitor 1366x768@60 >"$RUN/shell.log" 2>&1 &
shell=$!
trap 'kill "$shell" 2>/dev/null || true' EXIT
if [[ -n "${LUMA_RELEASE_SMOKE:-}" ]]; then
    /usr/bin/python3 -B "$ROOT/tests/release_smoke.py" 2>&1
    exit
fi
if [[ -n "${LUMA_SETUP_TEST:-}" ]]; then
    for n in $(seq 1 60); do
        sleep .5
        kill -0 "$shell" 2>/dev/null || { tail -30 "$RUN/shell.log"; exit 1; }
        info=$("$HOME/.local/bin/luma-desktop" status)
        if [[ "$info" == *'"active": true'* && "$info" == *'"handover": true'* ]]; then break; fi
    done
    echo "$info"
    [[ "$info" == *'"active": true'* && "$info" == *'"handover": true'* && "$info" == *'"pending": false'* ]]
    test "$(gsettings --schemadir "$DEST/schemas" get org.gnome.shell.extensions.luma clipboard-enabled)" = false
    /usr/bin/python3 -B "$ROOT/tools/uninstall.py" --yes
    test ! -L "$XDG_DATA_HOME/fonts/luma@athul.local"
    test ! -e "$HOME/.local/bin/luma-desktop"
    test ! -e "$XDG_DATA_HOME/gnome-shell/extensions/luma@athul.local"
    test ! -e "$XDG_STATE_HOME/luma/handover.json"
    disabled=$(gsettings get org.gnome.shell disabled-extensions)
    [[ "$disabled" != *ubuntu-dock* ]]
    echo 'GNOME activation, handover and removal passed'
    exit 0
fi
if [[ -n "${LUMA_RELOAD_TEST:-}" ]]; then
    /usr/bin/python3 -B "$ROOT/tests/reload.py" 2>&1
    exit
fi
if [[ -n "${LUMA_WIDGET_TEST:-}" ]]; then
    if [[ -n "${LUMA_SCALE_TEST:-}" ]]; then
        /usr/bin/python3 -B "$ROOT/tests/scale.py" 2>&1
    fi
    for n in $(seq 1 90); do
        if [[ -f "$RUN/done" ]] || ! kill -0 "$shell" 2>/dev/null; then break; fi
        sleep .4
    done
    grep -Ei 'LUMA widgets|JS ERROR|widget test|Extension luma@.*Error' "$RUN/shell.log" || true
    grep -qs passed "$RUN/done"
    exit
fi
for n in $(seq 1 390); do
    sleep .4
    kill -0 "$shell" 2>/dev/null || break
    if [[ -f "$RUN/done" ]]; then break; fi
    if [[ "$n" = 12 ]]; then
        gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Extensions.GetExtensionInfo luma@athul.local > "$RUN/extension-info" 2>&1 || true
        if grep -q 'Extension luma@.*: .*Error' "$RUN/shell.log"; then break;fi
    fi
done
cat "$RUN/extension-info" 2>/dev/null || true
grep -Ei 'luma|JS ERROR|js warning|critical|typeerror|syntaxerror|referenceerror|error loading' "$RUN/shell.log" | head -50 || true
grep -qs passed "$RUN/done"
/usr/bin/python3 -B - "$RUN" <<'PY'
import json
import os
import sys
from pathlib import Path
from PIL import Image, ImageChops

directory = Path(sys.argv[1])
with Image.open(directory / 'headset.png') as headset:
    # The capture has a 42 px margin. Sample the empty inset to the left of the artwork.
    y = headset.height // 2
    if headset.getpixel((50, y)) == headset.getpixel((20, y)):
        raise SystemExit('Headset card is transparent over the solid test wallpaper')
for name in ('ember','tide','lagoon','iris','juniper','obsidian'):
    with Image.open(directory / f'mesh-{name}.png') as panel, Image.open(
            Path(os.environ['ROOT']) / 'extension/assets' / f'mesh-{name}.png') as source:
        # The strip inside the left edge is clear of cards and text.
        for y in (.24, .52, .77):
            actual = panel.getpixel((7, round(panel.height*y)))[:3]
            expected = source.getpixel((round(7*source.width/panel.width), round(source.height*y)))[:3]
            if max(abs(a-b) for a,b in zip(actual,expected)) > 5:
                raise SystemExit(f'{name} at {y} rendered {actual}, expected {expected}')
print('All six live Today backgrounds matched their source textures')
with Image.open(directory / 'media.png') as opened_image, Image.open(directory / 'media-closed.png') as closed_image:
    opened = opened_image.convert('RGB')
    closed = closed_image.convert('RGB')
x, y, width, height, bar_height, left_end, right_start = map(round, json.loads((directory / 'media-bounds.json').read_text()))
right = x + width
bottom = y + height
world_clocks = (x + 22, y + round(height * .65), right - 22, y + round(height * .85))
with Image.open(directory / 'media-flow.png') as next_frame:
    if not ImageChops.difference(opened.crop(world_clocks), next_frame.convert('RGB').crop(world_clocks)).getbbox():
        raise SystemExit('Artwork gradient did not move behind the world clocks')
strips = [
    (max(x - 36, left_end + 1), y + 26, x - 1, y + bar_height),
    (right + 1, y + 26, min(right + 36, right_start - 1), y + bar_height),
    (x - 36, y + bar_height, x - 1, bottom),
    (right + 1, y + bar_height, right + 36, bottom),
    (x - 36, bottom + 1, right + 36, min(bottom + 36, opened.height)),
]
for strip in strips:
    if ImageChops.difference(opened.crop(strip), closed.crop(strip)).getbbox():
        raise SystemExit(f'Opening the media panel changes wallpaper pixels outside the panel at {strip}')
print('No shadow pixels outside the media panel')
PY
