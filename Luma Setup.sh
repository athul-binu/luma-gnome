#!/bin/sh
set -eu
unset LD_LIBRARY_PATH
cd "$(dirname "$0")"
exec /usr/bin/python3 -B tools/setup.py
