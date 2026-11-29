#!/bin/sh
set -eu
LOA_INSTALL_ROOT=/opt/legends-of-the-arena
export LOA_RUNTIME_ROOT="${LOA_INSTALL_ROOT}"
export LOA_PACKAGE_MOBILE_LAN=1
export LOA_RUNTIME_LOCK="${LOA_RUNTIME_LOCK:-${XDG_RUNTIME_DIR:-/tmp}/legends-of-the-arena.lock}"
exec "${LOA_INSTALL_ROOT}/node/bin/node" "${LOA_INSTALL_ROOT}/launcher.mjs"