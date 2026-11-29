#!/bin/sh
set -eu
LOA_INSTALL_ROOT=/opt/legends-of-the-arena
exec "${LOA_INSTALL_ROOT}/node/bin/node" "${LOA_INSTALL_ROOT}/stop.mjs"