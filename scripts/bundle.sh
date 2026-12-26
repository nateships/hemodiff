#!/usr/bin/env bash
# Put build/hemodiff in build/hemodiff.app. macOS takes the Dock icon and the
# app name from the bundle.
set -euo pipefail
cd "$(dirname "$0")/.."

app=build/hemodiff.app
version=$(build/hemodiff --version | cut -d ' ' -f 2)

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp build/hemodiff "$app/Contents/MacOS/hemodiff"
cp brand/app/hemodiff.icns "$app/Contents/Resources/hemodiff.icns"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>com.nateofarrell.hemodiff</string>
  <key>CFBundleName</key><string>hemodiff</string>
  <key>CFBundleExecutable</key><string>hemodiff</string>
  <key>CFBundleIconFile</key><string>hemodiff</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
# An ad hoc signature: sufficient on the computer that built the app.
codesign --force --sign - "$app"
