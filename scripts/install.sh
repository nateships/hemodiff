#!/usr/bin/env bash
# Install the development app for this user and put hemodiff-dev in ~/.local/bin.
# An installed release of hemodiff does not change.
set -euo pipefail
cd "$(dirname "$0")/.."

app=~/Applications/"hemodiff dev.app"
mkdir -p ~/Applications ~/.local/bin
rm -rf "$app"
# With a copy in build, Open With in Finder shows the app two times.
mv "build/hemodiff dev.app" "$app"

ln -sf "$app/Contents/Resources/hemodiff" ~/.local/bin/hemodiff-dev
