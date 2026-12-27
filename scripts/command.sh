#!/bin/sh
# The hemodiff command. ~/.local/bin or Homebrew has a symbolic link to this
# file in the app. macOS finds the app name and the icon only if the program
# starts from its real path in the bundle, so a link to the program itself is
# not sufficient.
exec "$(dirname "$(realpath "$0")")/../MacOS/hemodiff" "$@"
