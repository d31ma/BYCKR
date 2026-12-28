#!/bin/sh
set -eu

SCRIPTS=$(cd "$(dirname "$0")" && pwd)
DESTINATION=${BYCKR_VENDOR_BIN_DIR:-"$HOME/.local/bin"}

sh "$SCRIPTS/install-vendor-bins.sh" kwyckr
sh "$SCRIPTS/install-vendor-bins.sh" yckr

commit=$(jq -er .commit "$SCRIPTS/kwyckr-pin.json")
jq -n --arg yckr "$DESTINATION/yckr" --arg kwPath "$DESTINATION/kwyckr" \
    --arg kwCommit "$commit" '{$yckr, $kwPath, $kwCommit}' \
    > "$SCRIPTS/site-tools.local.json"
