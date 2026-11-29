#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
export LOA_RUNTIME_ROOT="${BASE}/app"
export LOA_PACKAGE_MOBILE_LAN=1
export LOA_RUNTIME_LOCK="${LOA_RUNTIME_LOCK:-${XDG_RUNTIME_DIR:-/tmp}/legends-of-the-arena.lock}"
exec "${BASE}/node/bin/node" "${BASE}/app/launcher.mjs"