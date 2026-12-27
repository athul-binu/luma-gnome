#!/bin/bash
# Exercise the files that will ship. Test code is supplied separately.
set -euo pipefail
cd "$(dirname "$0")/.."
unset LD_LIBRARY_PATH CODEX_HOME CLAUDE_CONFIG_DIR
out=${1:-dist}
mkdir -p "$out"
version=$(/usr/bin/python3 -c 'import json; print(json.load(open("extension/metadata.json"))["version"])')
name="Luma-Ubuntu-v$version.zip"
work=$(mktemp -d /tmp/luma-release.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
/usr/bin/python3 -B tools/package.py --release --output "$out/$name"
(cd "$out" && sha256sum --check "$name.sha256")
/usr/bin/python3 -B tools/package.py --release --output "$work/$name"
cmp "$out/$name" "$work/$name"
/usr/bin/python3 -B - "$out/$name" "$work" <<'PY'
from pathlib import Path
import sys
sys.path.insert(0,'extension')
import update
package, work = map(Path, sys.argv[1:])
assert update.unpack(package, work/'update') == update.metadata(Path('extension/metadata.json').read_bytes())
PY
unzip -q "$out/$name" -d "$work"
test -x "$work/Luma/Luma Setup.sh"
test ! -e "$work/Luma/tests"
test ! -e "$work/Luma/previews/widgets.gif"
mkdir "$work/Luma/tests"
cp tests/{setup.sh,setup_probe.py,isolated.sh,fixture.py,fixture-player.py} "$work/Luma/tests/"
cd "$work/Luma"
bash tests/setup.sh
LUMA_SETUP_TEST=1 bash tests/isolated.sh
