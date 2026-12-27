#!/usr/bin/env bash
# Put the release app in build/hemodiff.dmg.
#
# SIGN_IDENTITY   the Developer ID Application certificate that signs the image
# NOTARY_PROFILE  the notarytool keychain profile that notarizes it
set -euo pipefail
cd "$(dirname "$0")/.."

dmg=build/hemodiff.dmg
staging=build/dmg
rm -rf "$staging" "$dmg"
mkdir -p "$staging"
scripts/bundle.sh release
# With a copy in build, Finder shows it next to an installed hemodiff.
mv build/hemodiff.app "$staging/"
ln -s /Applications "$staging/Applications"
hdiutil create -quiet -volname hemodiff -srcfolder "$staging" -format UDZO "$dmg"
rm -rf "$staging"

if [ -n "${SIGN_IDENTITY:-}" ]; then
  codesign --sign "$SIGN_IDENTITY" --timestamp "$dmg"
fi
if [ -n "${NOTARY_PROFILE:-}" ]; then
  # notarytool can exit with 0 for a refused file. stapler then fails, because
  # there is no ticket.
  xcrun notarytool submit "$dmg" --keychain-profile "$NOTARY_PROFILE" --wait
  xcrun stapler staple "$dmg"
  spctl --assess --type open --context context:primary-signature --verbose=2 "$dmg"
fi
