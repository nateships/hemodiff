#!/usr/bin/env bash
# Put build/hemodiff in build/hemodiff.app. macOS takes the Dock icon and the
# app name from the bundle.
#
# SIGN_IDENTITY is the name of a Developer ID Application certificate. Without
# it, the signature is ad hoc, which is sufficient on the computer that built
# the app.
set -euo pipefail
cd "$(dirname "$0")/.."

app=build/hemodiff.app
version=$(build/hemodiff --version | cut -d ' ' -f 2)

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp build/hemodiff "$app/Contents/MacOS/hemodiff"
cp brand/app/hemodiff.icns "$app/Contents/Resources/hemodiff.icns"
cp scripts/command.sh "$app/Contents/Resources/hemodiff"
chmod +x "$app/Contents/Resources/hemodiff"
# Finder does not show an app in Open With if the app accepts a file only as
# public.data, so the document types also have the more exact types.
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>dev.nateships.hemodiff</string>
  <key>CFBundleName</key><string>hemodiff</string>
  <key>CFBundleExecutable</key><string>hemodiff</string>
  <key>CFBundleIconFile</key><string>hemodiff</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSMinimumSystemVersion</key><string>15.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSEnvironment</key><dict><key>HEMODIFF_APP</key><string>1</string></dict>
  <key>CFBundleDocumentTypes</key>
  <array>
    <dict>
      <key>CFBundleTypeName</key><string>File or folder</string>
      <key>CFBundleTypeRole</key><string>Editor</string>
      <key>LSHandlerRank</key><string>Alternate</string>
      <key>LSItemContentTypes</key>
      <array>
        <string>public.folder</string>
        <string>public.data</string>
        <string>public.content</string>
        <string>public.text</string>
        <string>public.image</string>
        <string>public.archive</string>
        <string>com.adobe.pdf</string>
      </array>
    </dict>
  </array>
  <key>NSServices</key>
  <array>
    <dict>
      <key>NSMenuItem</key><dict><key>default</key><string>Compare with hemodiff</string></dict>
      <key>NSMessage</key><string>compareFiles</string>
      <key>NSPortName</key><string>hemodiff</string>
      <key>NSSendFileTypes</key><array><string>public.item</string></array>
      <key>NSRequiredContext</key><dict/>
    </dict>
  </array>
</dict>
</plist>
PLIST
if [ -n "${SIGN_IDENTITY:-}" ]; then
  codesign --force --options runtime --timestamp --sign "$SIGN_IDENTITY" "$app"
else
  codesign --force --options runtime --sign - "$app"
fi
codesign --verify --strict "$app"
