#!/usr/bin/env bash
# Build the CLI and the GUI for this Linux computer. Run it after scripts/linux.sh.
#   build/hemodiff-linux-<arch>.deb          for Ubuntu 24.04, Debian 13 and later
#   build/hemodiff-gui-linux-<arch>.tar.gz   the same files for other distributions
# The CLI is the static file of scripts/linux.sh. The GUI needs the libraries of
# a desktop, so it is a separate program in lib/hemodiff, and the CLI starts it.
set -euo pipefail
cd "$(dirname "$0")/.."

arch="$(uname -m)"
root="build/gui-$arch"
cli="build/linux-$arch/hemodiff"
[ -f "$cli" ] || { echo "Run scripts/linux.sh first" >&2; exit 1; }

# The version that the ui package of Blood needs (pkg/ui/linux/AGENTS.md).
wgpu=v29.0.1.1
case "$arch" in
  x86_64) sum=95a4d90c071005a98d03eab348beaa6b07e16eb00d1dcdb9f8348f75eb97ec5a ;;
  aarch64) sum=015fcdf1dbae82e614a783cc38017e5399ae0927a889fe9b69c9b664bc61b47a ;;
  *) echo "No GUI for $arch" >&2; exit 1 ;;
esac
zip="build/wgpu-$wgpu-$arch.zip"
[ -f "$zip" ] || curl -fsSL -o "$zip" "https://github.com/gfx-rs/wgpu-native/releases/download/$wgpu/wgpu-linux-$arch-release.zip"
echo "$sum  $zip" | sha256sum --check --quiet
rm -rf "build/wgpu"
unzip -q "$zip" -d build/wgpu

# Blood reads headers only from the folders of the system. With these headers the
# static build does not link, so take them away at the end.
sudo=""
[ "$(id -u)" = 0 ] || sudo=sudo
remove() { $sudo rm -rf /usr/local/include/webgpu /usr/local/lib/libwgpu_native.so; }
trap remove EXIT
$sudo install -Dm644 -t /usr/local/include/webgpu build/wgpu/include/webgpu/*.h
$sudo install -Dm755 -t /usr/local/lib build/wgpu/lib/libwgpu_native.so

# Blood looks for a compiler with the name clang, and it needs version 19 or later.
mkdir -p build/cc
ln -sf "$(command -v "${CLANG:-clang-20}")" build/cc/clang

rm -rf "$root"
install -Dm755 "$cli" "$root/bin/hemodiff"
install -Dm755 -t "$root/lib/hemodiff" build/wgpu/lib/libwgpu_native.so
BLOOD_CC="$PWD/build/cc/clang" BLOOD_CPU=generic blood build -o "$root/lib/hemodiff/hemodiff-window"
# shellcheck disable=SC2016 # the loader reads $ORIGIN
patchelf --set-rpath '$ORIGIN' "$root/lib/hemodiff/hemodiff-window"
strip "$root/lib/hemodiff/libwgpu_native.so"

id=dev.nateships.hemodiff
convert brand/app/hemodiff.png -resize 64x64 -depth 8 "bgra:$root/lib/hemodiff/hemodiff-window.icon"
for size in 48 64 128 256 512; do
  mkdir -p "$root/share/icons/hicolor/${size}x$size/apps"
  convert brand/app/hemodiff.png -resize "${size}x$size" -strip "$root/share/icons/hicolor/${size}x$size/apps/$id.png"
done
install -Dm644 brand/app/hemodiff.svg "$root/share/icons/hicolor/scalable/apps/$id.svg"
install -Dm644 -t "$root/share/applications" "packaging/$id.desktop"
install -Dm644 LICENSE "$root/share/doc/hemodiff/copyright"
install -Dm644 -t "$root/share/doc/hemodiff" packaging/wgpu-native.LICENSE

# The names in the archive start with hemodiff/, and its programs also run there.
tar czf "build/hemodiff-gui-linux-$arch.tar.gz" --owner=0 --group=0 --transform "s,^\.,hemodiff," -C "$root" .

deb="build/deb-$arch"
rm -rf "$deb"
mkdir -p "$deb/DEBIAN" "$deb/debian"
cp -r "$root" "$deb/usr"
printf 'Source: hemodiff\n\nPackage: hemodiff\nArchitecture: any\n' > "$deb/debian/control"
libraries="$(cd "$deb" && dpkg-shlibdeps --ignore-missing-info -lusr/lib/hemodiff -O usr/lib/hemodiff/hemodiff-window usr/lib/hemodiff/libwgpu_native.so | sed 's/^shlibs:Depends=//')"
rm -r "$deb/debian"
cat > "$deb/DEBIAN/control" <<END
Package: hemodiff
Version: $("$cli" --version | cut -d ' ' -f 2)
Architecture: $(dpkg --print-architecture)
Maintainer: Nate O'Farrell <72530590+nateships@users.noreply.github.com>
Installed-Size: $(du -sk "$deb/usr" | cut -f 1)
Depends: $libraries, libglib2.0-bin, libvulkan1
Recommends: mesa-vulkan-drivers, xdg-desktop-portal, libpoppler-glib8t64 | libpoppler-glib8
Section: vcs
Priority: optional
Homepage: https://hemodiff.nateships.dev
Description: Compare and merge text, folders, Git changes, images and more
 hemodiff prints a diff in the terminal, and opens a window only when you use
 --open, so it never makes a script or an agent wait for a person.
END
dpkg-deb --root-owner-group --build "$deb" "build/hemodiff-linux-$arch.deb"
