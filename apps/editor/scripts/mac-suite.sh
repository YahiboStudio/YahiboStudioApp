#!/bin/bash
# Mac：Scenario Writer・Yahibo Studio・Yahibo Media Browser を別々のアプリにして、dmg と更新のファイルを作り直す
# （docs/suite-plan.md の段階 S2）。CI で tauri build のあとに動かす
# 使い方：scripts/mac-suite.sh <ターゲット（aarch64-apple-darwin など）>
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
tauri="$here/src-tauri"
bundle="$here/../../target/$1/release/bundle"
main="$bundle/macos/Matsuko Editor.app"
[ -d "$main" ] || { echo "Matsuko Editor.app がありません：$main"; exit 1; }
ver="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$main/Contents/Info.plist")"
work="$(mktemp -d)"
src="$work/src"; mkdir -p "$src"
exe="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$main/Contents/Info.plist")"

icns() { # 引数 → アイコンの .icns（なければ icon.png から作る）
  local d="$tauri/icons/$1"
  if [ -f "$d/icon.icns" ]; then echo "$d/icon.icns"; return; fi
  local set="$work/$1.iconset"; mkdir -p "$set"
  for z in 16 32 128 256 512; do
    sips -z $z $z "$d/icon.png" --out "$set/icon_${z}x${z}.png" >/dev/null
    sips -z $((z*2)) $((z*2)) "$d/icon.png" --out "$set/icon_${z}x${z}@2x.png" >/dev/null
  done
  iconutil -c icns "$set" -o "$work/$1.icns"; echo "$work/$1.icns"
}

plist() { # 名前 id 実行ファイル → Info.plist
  cat <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>$1</string>
<key>CFBundleDisplayName</key><string>$1</string>
<key>CFBundleIdentifier</key><string>$2</string>
<key>CFBundleExecutable</key><string>$3</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$ver</string>
<key>CFBundleVersion</key><string>$ver</string>
<key>LSMinimumSystemVersion</key><string>11.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PL
}

# 1. 別々のアプリ：Matsuko Editor.app の中（Contents/Apps/<名前>.app）に、同じプログラムを名前を変えて入れる。
#    それぞれ別のプロセス・別のアイコンで動く（src/apps.rs の mod unix）。更新は Matsuko Editor.app ごと入れ替わる
nested() { # 名前 引数 id
  local a="$main/Contents/Apps/$1.app"
  rm -rf "$a"; mkdir -p "$a/Contents/MacOS" "$a/Contents/Resources"
  cp "$main/Contents/MacOS/$exe" "$a/Contents/MacOS/$1"
  cp "$(icns "$2")" "$a/Contents/Resources/icon.icns"
  plist "$1" "$3" "$1" > "$a/Contents/Info.plist"
  codesign --force --sign "${APPLE_SIGNING_IDENTITY:--}" "$a"
}
nested "Scenario Writer" scenario jp.yahibo.scenario-writer
nested "Yahibo Studio" portal jp.yahibo.portal
# 前の名前（Yahibo Studio Portal。2026-12-16 に改名）：アプリケーションのフォルダーに残っている前の起動用のアプリが、
# 中の「Yahibo Studio Portal.app」を開きに来るので、新しいアプリへのリンクを置く
rm -rf "$main/Contents/Apps/Yahibo Studio Portal.app"
ln -s "Yahibo Studio.app" "$main/Contents/Apps/Yahibo Studio Portal.app"
nested "Yahibo Media Browser" media jp.yahibo.media-browser

# 2. 更新のファイル（.app.tar.gz）を作り直して、署名し直す
tgz="$(ls "$bundle"/macos/*.app.tar.gz | head -n 1)"
rm -f "$tgz" "$tgz.sig"
tar -C "$bundle/macos" -czf "$tgz" "Matsuko Editor.app"
if [ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  (cd "$here" && npx tauri signer sign "$tgz")
fi

cp -R "$main" "$src/"

# 3. アプリケーションのフォルダーに置く起動用の小さなアプリ（中のアプリを開く）
make_app() { # 名前 引数 id
  local a="$src/$1.app"
  mkdir -p "$a/Contents/MacOS" "$a/Contents/Resources"
  sed "s/@NAME@/$1/" "$tauri/macos/launcher.sh" > "$a/Contents/MacOS/launcher"
  chmod +x "$a/Contents/MacOS/launcher"
  cp "$(icns "$2")" "$a/Contents/Resources/icon.icns"
  plist "$1" "$3.launcher" launcher > "$a/Contents/Info.plist"
  # 署名（証明書があればそれで、なければ ad-hoc）
  codesign --force --sign "${APPLE_SIGNING_IDENTITY:--}" "$a"
}
make_app "Scenario Writer" scenario jp.yahibo.scenario-writer
make_app "Yahibo Studio" portal jp.yahibo.portal
make_app "Yahibo Media Browser" media jp.yahibo.media-browser

dmg="$(ls "$bundle"/dmg/*.dmg | head -n 1)"
rm -f "$dmg"
command -v create-dmg >/dev/null || brew install create-dmg
create-dmg \
  --volname "Matsuko Editor" \
  --background "$tauri/installer/dmg-background-suite.png" \
  --window-size 660 560 \
  --icon-size 80 \
  --icon "Matsuko Editor.app" 180 135 \
  --icon "Scenario Writer.app" 180 255 \
  --icon "Yahibo Studio.app" 180 375 \
  --icon "Yahibo Media Browser.app" 180 495 \
  --hide-extension "Matsuko Editor.app" \
  --hide-extension "Scenario Writer.app" \
  --hide-extension "Yahibo Studio.app" \
  --hide-extension "Yahibo Media Browser.app" \
  --app-drop-link 480 315 \
  "$dmg" "$src"
echo "mac-suite: $dmg"
