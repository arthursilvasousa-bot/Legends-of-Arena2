#!/bin/sh
set -eu
BASE="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec "${BASE}/node/bin/node" "${BASE}/app/firewall-setup.mjs"