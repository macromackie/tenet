#!/bin/sh
# Installs the newest Tenet. Set TENET_INSTALL_DIR to choose where.
set -eu

folder="${TENET_INSTALL_DIR:-$HOME/.local/bin}"
case "$folder" in
  /*) ;;
  *) folder="$PWD/$folder" ;;
esac
releases="https://github.com/macromackie/tenet/releases/latest/download"

case "$(uname -s) $(uname -m)" in
  "Darwin arm64") file=tenet-darwin-arm64.tar.gz ;;
  "Darwin x86_64") file=tenet-darwin-x64.tar.gz ;;
  "Linux aarch64" | "Linux arm64") file=tenet-linux-arm64.tar.gz ;;
  "Linux x86_64") file=tenet-linux-x64.tar.gz ;;
  *)
    echo "Tenet has no file for $(uname -s) $(uname -m)." >&2
    exit 1
    ;;
esac

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
curl -fsSLO "$releases/$file"
curl -fsSLO "$releases/SHA256SUMS"
grep " $file\$" SHA256SUMS > expected
if command -v sha256sum > /dev/null; then sha256sum -c expected > /dev/null; else shasum -a 256 -c expected > /dev/null; fi

tar -xzf "$file"
mkdir -p "$folder"
mv tenet "$folder/tenet"
echo "Installed Tenet in $folder/tenet"
case ":$PATH:" in
  *":$folder:"*) ;;
  *) echo "Add $folder to your PATH to run it as tenet." ;;
esac
