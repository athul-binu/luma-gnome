#!/bin/bash
# Private Wayland session with a real GTK drag source and drop target.
set -euo pipefail
cd "$(dirname "$0")/.."
temp=$(mktemp -d /tmp/luma-today.XXXXXXXX)
trap 'rm -rf -- "$temp"' EXIT
cp -r tools extension tests "$temp/"
cp tests/today.js "$temp/tests/widgets.js"
cp tests/fixture-stash.py "$temp/tests/fixture.py"
# Leave time for two real GTK clients to start on software-rendered CI runners.
sed -i 's/seq 1 90/seq 1 160/' "$temp/tests/isolated.sh"
LUMA_WIDGET_TEST=1 bash "$temp/tests/isolated.sh"
