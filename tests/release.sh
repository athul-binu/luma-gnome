#!/bin/bash
# Exercise the files that will ship. Test code is supplied separately.
set -euo pipefail
cd "$(dirname "$0")/.."
unset LD_LIBRARY_PATH CODEX_HOME CLAUDE_CONFIG_DIR
out=${1:-dist}
mkdir -p "$out"
version=$(/usr/bin/python3 -c 'import json; print(json.load(open("extension/metadata.json"))["version"])')
name="Luma-Ubuntu-v$version.zip"
deb="Luma-Ubuntu-v$version.deb"
work=$(mktemp -d /tmp/luma-release.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
/usr/bin/python3 -B tools/package.py --release --output "$out/$name"
(cd "$out" && sha256sum --check "$name.sha256" "$deb.sha256")
/usr/bin/python3 -B tools/package.py --release --output "$work/$name"
cmp "$out/$name" "$work/$name"
cmp "$out/$deb" "$work/$deb"
/usr/bin/python3 -B - "$out/$name" "$work" <<'PY'
from pathlib import Path
import sys
sys.path.insert(0,'extension')
import update
package, work = map(Path, sys.argv[1:])
assert update.unpack(package, work/'update') == update.metadata(Path('extension/metadata.json').read_bytes())
for filename in ('AlbertSans.ttf', 'OFL.txt'):
    src = Path('extension/assets/fonts')/filename
    assert (work/'update'/src).read_bytes() == src.read_bytes()
PY
unzip -q "$out/$name" -d "$work"
test -x "$work/Luma/Luma Setup.sh"
test ! -e "$work/Luma/tests"
test ! -e "$work/Luma/previews/widgets.gif"

test "$(dpkg-deb -f "$out/$deb" Package)" = luma-setup
test "$(dpkg-deb -f "$out/$deb" Version)" = "$version-1"
test "$(dpkg-deb -f "$out/$deb" Architecture)" = all
dpkg-deb --raw-extract "$out/$deb" "$work/root"
usr="$work/root/usr"
app="$usr/share/luma-setup"
id=io.github.athul_binu.LumaSetup
desktop="$usr/share/applications/$id.desktop"
desktop-file-validate "$desktop"
grep -qx 'Exec=/usr/bin/luma-setup' "$desktop"
grep -Fxq "Icon=$id" "$desktop"
test -x "$usr/bin/luma-setup"
test -f "$usr/share/pixmaps/$id.png"
test ! -e "$usr/share/gnome-shell/extensions"
test ! -e "$app/tests"
for script in preinst postinst prerm postrm; do
    test ! -e "$work/root/DEBIAN/$script"
done
diff -r "$work/Luma/extension" "$app/extension"
diff -r "$work/Luma/tools" "$app/tools"
cmp "$work/Luma/previews/luma-graphite.png" "$usr/share/pixmaps/$id.png"

# Exercise both extracted applications. The reload test starts with the
# Debian payload, applies an offline ZIP and checks a failed upgrade rolls back.
for source in "$work/Luma" "$app"; do
    mkdir "$source/tests"
    cp tests/{setup.sh,setup_probe.py,isolated.sh,fixture.py,fixture-player.py,reload.py} "$source/tests/"
    (cd "$source" && bash tests/setup.sh)
done
(cd "$work/Luma" && LUMA_SETUP_TEST=1 bash tests/isolated.sh)
(cd "$app" && LUMA_RELOAD_TEST=1 LUMA_RELEASE_ZIP="$work/$name" bash tests/isolated.sh)
