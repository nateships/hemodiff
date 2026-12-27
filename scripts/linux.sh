#!/usr/bin/env bash
# Build the hemodiff command for this Linux computer, check it, and put it in
# build/hemodiff-linux-<arch>.tar.gz. The musl build is one static file, so it
# runs on each distribution. BLOOD_CPU=generic keeps it usable on old processors.
set -euo pipefail
cd "$(dirname "$0")/.."

arch="$(uname -m)"
out="build/linux-$arch"
mkdir -p "$out"
# Blood takes the newest clang on the computer, but clang 20 for arm64 does not
# find the files of GCC for a musl target. So use the default clang.
BLOOD_CC="${BLOOD_CC:-$(command -v clang)}" BLOOD_CPU=generic blood build --target "$arch-unknown-linux-musl" -o "$out/hemodiff"

expect() {
  local want="$1" got=0
  shift
  timeout 10 "$out/hemodiff" "$@" > /dev/null 2>&1 || got=$?
  [ "$got" = "$want" ] || { echo "hemodiff $*: exit status $got, not $want" >&2; exit 1; }
}
expect 0 README.md README.md
expect 1 README.md LICENSE
expect 1 src native
expect 0 README.md README.md LICENSE
expect 2 --open README.md LICENSE
if readelf -l "$out/hemodiff" | grep -q INTERP; then
  echo "$out/hemodiff is not a static file" >&2
  exit 1
fi

cp LICENSE "$out/"
tar czf "build/hemodiff-linux-$arch.tar.gz" -C "$out" hemodiff LICENSE
