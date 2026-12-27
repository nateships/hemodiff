#!/usr/bin/env bash
# Get the packages of Ubuntu that scripts/linux.sh and scripts/linux-gui.sh need.
set -euo pipefail
sudo=""
[ "$(id -u)" = 0 ] || sudo=sudo
$sudo apt-get update -qq
$sudo apt-get install -y -qq --no-install-recommends \
  musl-dev clang-20 lld-20 patchelf binutils dpkg-dev imagemagick curl unzip \
  libwayland-dev libxcb1-dev libxcb-randr0-dev libxkbcommon-dev \
  libfreetype-dev libharfbuzz-dev libfontconfig-dev libdbus-1-dev
