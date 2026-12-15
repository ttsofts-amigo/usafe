#!/bin/bash
# Chụp ảnh màn hình cho App Store trên máy ảo (cần macOS + Xcode).
# Chạy từ thư mục ios:  tools/screenshots.sh   -> ảnh nằm trong ios/screenshots/<ngôn ngữ>/<máy>/
set -euo pipefail
cd "$(dirname "$0")/.."

xcodebuild build -project USafe.xcodeproj -scheme USafe -configuration Debug \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build CODE_SIGNING_ALLOWED=NO -quiet
APP=build/Build/Products/Debug-iphonesimulator/USafe.app
BID=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$APP/Info.plist")
SCENES=(list detail generator settings locked)

# Khổ App Store yêu cầu: iPhone 6.9", iPhone 6.3" (Dynamic Island, màn hình trung bình) và iPad 13".
for spec in "iphone-6.9|iPhone 17 Pro Max" "iphone-6.3|iPhone 17 Pro" "ipad-13|iPad Pro 13-inch (M5)"; do
  slug=${spec%%|*}; model=${spec#*|}
  udid=$(xcrun simctl create "uSafe $slug" "$model")
  xcrun simctl boot "$udid"
  xcrun simctl bootstatus "$udid" -b >/dev/null
  xcrun simctl status_bar "$udid" override --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 \
    --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100
  xcrun simctl install "$udid" "$APP"
  for lang in vi en; do
    [ "$lang" = vi ] && loc=vi_VN || loc=en_US
    out="screenshots/$lang/$slug"; mkdir -p "$out"
    n=1
    for scene in "${SCENES[@]}"; do
      xcrun simctl terminate "$udid" "$BID" 2>/dev/null || true
      SIMCTL_CHILD_USAFE_DEMO=$scene xcrun simctl launch "$udid" "$BID" -AppleLanguages "($lang)" -AppleLocale "$loc" >/dev/null
      sleep 5
      xcrun simctl io "$udid" screenshot "$out/$n-$scene.png" >/dev/null
      echo "$out/$n-$scene.png"
      n=$((n+1))
    done
  done
  xcrun simctl shutdown "$udid"; xcrun simctl delete "$udid"
done
