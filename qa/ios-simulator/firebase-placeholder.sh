#!/usr/bin/env bash
# Prints a GoogleService-Info.plist that belongs to no Firebase project, for the simulator build
# only. The Firebase SDK stops the app at start-up when the shape of these values is wrong
# (39-character key that starts with "A", app id "1:<number>:ios:<hex>"), so they have that shape.
set -euo pipefail
key="A$(printf 'x%.0s' $(seq 38))"
cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>API_KEY</key><string>$key</string>
  <key>BUNDLE_ID</key><string>com.famy.app</string>
  <key>GCM_SENDER_ID</key><string>000000000000</string>
  <key>GOOGLE_APP_ID</key><string>1:000000000000:ios:0000000000000000000000</string>
  <key>PLIST_VERSION</key><string>1</string>
  <key>PROJECT_ID</key><string>famy-ci-placeholder</string>
</dict>
</plist>
PLIST
