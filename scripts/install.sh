#!/usr/bin/env bash
# Install the app for this user and put the hemodiff command in ~/.local/bin.
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p ~/Applications ~/.local/bin
rm -rf ~/Applications/hemodiff.app
cp -R build/hemodiff.app ~/Applications/hemodiff.app

# A script and not a symbolic link: macOS finds the app name and the icon only
# if the program starts from its path in the bundle.
command=~/.local/bin/hemodiff
rm -f "$command"
cat > "$command" <<'SH'
#!/bin/sh
exec "$HOME/Applications/hemodiff.app/Contents/MacOS/hemodiff" "$@"
SH
chmod +x "$command"
