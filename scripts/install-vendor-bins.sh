#!/bin/sh
set -eu

SCRIPTS=$(dirname "$0")
PIN="$SCRIPTS/kwyckr-pin.json"
DESTINATION=${BYCKR_VENDOR_BIN_DIR:-"$HOME/.local/bin"}

pin_value() {
    sed -n "s/^ *\"$1\": *\"\([^\"]*\)\".*/\1/p" "$PIN"
}

KWYCKR_REPOSITORY=$(pin_value repository)
KWYCKR_COMMIT=$(pin_value commit)
KWYCKR_VERSION=$(pin_value version)

case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) EXECUTABLE_SUFFIX='.exe' ;;
    *) EXECUTABLE_SUFFIX='' ;;
esac

build_root=$(mktemp -d "${TMPDIR:-/tmp}/byckr-kwyckr.XXXXXX")
trap 'rm -rf "$build_root"' EXIT HUP INT TERM
cargo install --locked --git "$KWYCKR_REPOSITORY" --rev "$KWYCKR_COMMIT" \
    --root "$build_root" --bin kwyckr kwyckr-cli

mkdir -p "$DESTINATION"
install -m 0755 "$build_root/bin/kwyckr$EXECUTABLE_SUFFIX" "$DESTINATION/kwyckr$EXECUTABLE_SUFFIX"

actual=$("$DESTINATION/kwyckr$EXECUTABLE_SUFFIX" --version)
if [ "$actual" != "$KWYCKR_VERSION" ]; then
    echo "kwyckr from $KWYCKR_REPOSITORY@$KWYCKR_COMMIT reports version $actual, expected $KWYCKR_VERSION" >&2
    exit 1
fi
echo "Installed kwyckr $KWYCKR_VERSION from $KWYCKR_REPOSITORY@$KWYCKR_COMMIT in $DESTINATION."
