#!/usr/bin/env bash
# Install the app for this user and put the hemodiff command in ~/.local/bin.
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p ~/Applications ~/.local/bin
rm -rf ~/Applications/hemodiff.app
cp -R build/hemodiff.app ~/Applications/hemodiff.app

ln -sf ~/Applications/hemodiff.app/Contents/Resources/hemodiff ~/.local/bin/hemodiff
