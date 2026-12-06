#!/bin/sh
# BYCKR installer for macOS and Linux.
#   curl -fsSL https://fylo.del.ma/install.sh | sh
# Downloads the right binary from the latest GitHub release, verifies its
# checksum, and installs it to a directory on your PATH as `byckr`, with
# `fylo` beside it as a link for scripts that still call the old name.
# A release from before the rename has only fylo-* assets; then the fylo
# asset is installed under both names.
set -eu

REPO="d31ma/BYCKR"
LEGACY_REPO="d31ma/Fylo"
BASE="https://github.com/${REPO}/releases/latest/download"
INSTALL_DIR=""
VERIFY_PROVENANCE="0"

# Options: curl -fsSL https://fylo.del.ma/install.sh | sh -s -- [options]
#   --dir <folder>          install into this folder
#   --base-url <url>        download the release from this address
#   --verify-provenance     check the signed GitHub provenance with gh
while [ "$#" -gt 0 ]; do
    case "$1" in
        --dir) INSTALL_DIR="${2:?--dir needs a folder}"; shift 2 ;;
        --base-url) BASE="${2:?--base-url needs an address}"; shift 2 ;;
        --verify-provenance) VERIFY_PROVENANCE="1"; shift ;;
        *) echo "unknown option: $1" >&2; exit 2 ;;
    esac
done

os=$(uname -s)
arch=$(uname -m)

case "$os" in
    Darwin) os_tag="macos" ;;
    Linux) os_tag="linux" ;;
    *) echo "Unsupported OS: $os (use install.ps1 on Windows)" >&2; exit 1 ;;
esac

case "$arch" in
    x86_64 | amd64) arch_tag="x64" ;;
    arm64 | aarch64) arch_tag="arm64" ;;
    *) echo "Unsupported architecture: $arch" >&2; exit 1 ;;
esac

# Pick an install dir on PATH we can write to; fall back to ~/.local/bin.
if [ -n "$INSTALL_DIR" ]; then
    dest="$INSTALL_DIR"
elif [ -w /usr/local/bin ]; then
    dest="/usr/local/bin"
else
    dest="${HOME}/.local/bin"
    mkdir -p "$dest"
fi

mkdir -p "$dest"
tmp=$(mktemp -d "$dest/.fylo-install.XXXXXX")
trap 'rm -rf "$tmp"' EXIT

if command -v sha256sum >/dev/null 2>&1; then
    hash_tool="sha256sum"
elif command -v shasum >/dev/null 2>&1; then
    hash_tool="shasum"
else
    echo "A SHA-256 tool (sha256sum or shasum) is required. Aborting." >&2
    exit 1
fi

curl -fsSL "${BASE}/SHA256SUMS" -o "$tmp/SHA256SUMS"

asset="byckr-${os_tag}-${arch_tag}"
attestation_repo="$REPO"
if ! awk -v asset="$asset" '$2 == asset || $2 == "*" asset { found = 1 } END { exit found ? 0 : 1 }' "$tmp/SHA256SUMS"; then
    asset="fylo-${os_tag}-${arch_tag}"
    attestation_repo="$LEGACY_REPO"
fi
url="${BASE}/${asset}"

echo "Downloading ${asset}..."
curl -fSL "$url" -o "$tmp/byckr"

row_counts=$(awk -v asset="$asset" '
    $2 == asset || $2 == "*" asset {
        matching += 1
        if (NF == 2 && length($1) == 64 && $1 !~ /[^[:xdigit:]]/) valid += 1
    }
    END { print matching + 0, valid + 0 }
' "$tmp/SHA256SUMS")
if [ "$row_counts" != "1 1" ]; then
    echo "SHA256SUMS must contain exactly one valid checksum for ${asset}. Aborting." >&2
    exit 1
fi
expected=$(awk -v asset="$asset" '$2 == asset || $2 == "*" asset { print tolower($1) }' "$tmp/SHA256SUMS")
if [ "$hash_tool" = "sha256sum" ]; then
    actual=$(sha256sum "$tmp/byckr" | awk '{ print tolower($1) }')
else
    actual=$(shasum -a 256 "$tmp/byckr" | awk '{ print tolower($1) }')
fi
if [ "$expected" != "$actual" ]; then
    echo "Checksum mismatch for ${asset}. Aborting." >&2
    exit 1
fi

if [ "$VERIFY_PROVENANCE" = "1" ]; then
    if ! command -v gh >/dev/null 2>&1; then
        echo "--verify-provenance requires GitHub CLI (gh). Aborting." >&2
        exit 1
    fi
    echo "Verifying signed GitHub artifact provenance..."
    gh attestation verify "$tmp/byckr" --repo "$attestation_repo"
fi

chmod +x "$tmp/byckr"
mv -f "$tmp/byckr" "$dest/byckr"
rm -f "$dest/fylo"
ln -s byckr "$dest/fylo"

echo "Installed byckr to ${dest}/byckr (and ${dest}/fylo, a link to it)"
case ":$PATH:" in
    *":$dest:"*) : ;;
    *) echo "Note: ${dest} is not on your PATH. Add it, e.g.:"; echo "  export PATH=\"${dest}:\$PATH\"" ;;
esac
echo "Run 'byckr --help' to get started."
