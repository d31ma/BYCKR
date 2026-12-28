#!/bin/sh
set -eu

SCRIPTS=$(dirname "$0")
TOOL=${1:-kwyckr}
DESTINATION=${BYCKR_VENDOR_BIN_DIR:-"$HOME/.local/bin"}

case "$TOOL" in
    kwyckr) PIN="$SCRIPTS/kwyckr-pin.json" PACKAGE=kwyckr-cli ;;
    yckr) PIN="$SCRIPTS/yckr-pin.json" PACKAGE=yckr ;;
    *)
        echo "Unknown vendor binary $TOOL. Use kwyckr or yckr." >&2
        exit 2
        ;;
esac

pin_value() {
    sed -n "s/^ *\"$1\": *\"\([^\"]*\)\".*/\1/p" "$PIN"
}

REPOSITORY=$(pin_value repository)
COMMIT=$(pin_value commit)
VERSION=$(pin_value version)

case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) EXECUTABLE_SUFFIX='.exe' ;;
    *) EXECUTABLE_SUFFIX='' ;;
esac

build_root=$(mktemp -d "${TMPDIR:-/tmp}/byckr-$TOOL.XXXXXX")
trap 'rm -rf "$build_root"' EXIT HUP INT TERM
cargo install --locked --git "$REPOSITORY" --rev "$COMMIT" \
    --root "$build_root" --bin "$TOOL" "$PACKAGE"

mkdir -p "$DESTINATION"
install -m 0755 "$build_root/bin/$TOOL$EXECUTABLE_SUFFIX" "$DESTINATION/$TOOL$EXECUTABLE_SUFFIX"

actual=$("$DESTINATION/$TOOL$EXECUTABLE_SUFFIX" --version)
if [ "$actual" != "$VERSION" ]; then
    echo "$TOOL from $REPOSITORY@$COMMIT reports version $actual, expected $VERSION" >&2
    exit 1
fi
echo "Installed $TOOL $VERSION from $REPOSITORY@$COMMIT in $DESTINATION."
