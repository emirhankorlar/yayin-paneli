#!/bin/sh
# Mac uygulamasını proje klasörünün içine derler.
set -e
cd "$(dirname "$0")"
APP="Yayın Paneli.app"
mkdir -p "$APP/Contents/MacOS"
swiftc -O App.swift -o "$APP/Contents/MacOS/YayinPaneli"
cat > "$APP/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>YayinPaneli</string>
<key>CFBundleIdentifier</key><string>local.yayinpaneli</string>
<key>CFBundleName</key><string>Yayın Paneli</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
P
codesign -s - --force "$APP"
echo "Hazır: $APP"
