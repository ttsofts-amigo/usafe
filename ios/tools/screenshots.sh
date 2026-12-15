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
RUNNER_SHOT=$(mktemp -t shot).png

# Khổ App Store yêu cầu: iPhone 6.9", iPhone 6.3" (Dynamic Island, màn hình trung bình) và iPad 13".
for spec in "iphone-6.9|iPhone 17 Pro Max" "iphone-6.3|iPhone 17 Pro" "ipad-13|iPad Pro 13-inch (M5)"; do
  slug=${spec%%|*}; model=${spec#*|}
  # USAFE_SHOT_DEVICES="iphone-6.3 ipad-13" để chỉ chụp vài máy.
  if [ -n "${USAFE_SHOT_DEVICES:-}" ] && [[ " $USAFE_SHOT_DEVICES " != *" $slug "* ]]; then continue; fi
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
      # Máy ảo chậm (nhất là máy Intel) có thể chưa vẽ xong: chụp lặp lại mỗi 3 giây (tối đa ~45 giây),
      # giữ ảnh lớn nhất; dừng khi ảnh đã khác ảnh đầu tiên và hai lần liền nhau giống nhau.
      sleep 4
      best=0; first=""; prev=""
      for try in $(seq 1 10); do
        xcrun simctl io "$udid" screenshot "$RUNNER_SHOT" >/dev/null
        size=$(stat -f%z "$RUNNER_SHOT")
        [ -z "$first" ] && first=$size
        if [ "$size" -gt "$best" ]; then best=$size; cp "$RUNNER_SHOT" "$out/$n-$scene.png"; fi
        [ "$size" = "$prev" ] && [ "$size" != "$first" ] && break
        prev=$size; sleep 3
      done
      echo "$out/$n-$scene.png"
      n=$((n+1))
    done
  done
  xcrun simctl shutdown "$udid"; xcrun simctl delete "$udid"
done
