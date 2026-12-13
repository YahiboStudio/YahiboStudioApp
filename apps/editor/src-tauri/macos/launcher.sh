#!/bin/sh
# アプリケーションのフォルダーの「@NAME@.app」の中身（scripts/mac-suite.sh）。
# 同じフォルダーにある Matsuko Editor.app の中の、本当のアプリ（Contents/Apps/@NAME@.app）を開く。
# 動いていれば、macOS がその窓を前に出す
here="$(cd "$(dirname "$0")/../../.." && pwd)"
app="$here/Matsuko Editor.app"
if [ ! -d "$app" ]; then
  app="$(mdfind "kMDItemCFBundleIdentifier == 'jp.yahibo.matsuko-editor'" 2>/dev/null | head -n 1)"
fi
if [ -z "$app" ] || [ ! -d "$app/Contents/Apps/@NAME@.app" ]; then
  osascript -e 'display alert "Matsuko Editor が見つかりません" message "Matsuko Editor.app を、このアプリと同じフォルダー（アプリケーション）に入れてください。"'
  exit 1
fi
exec /usr/bin/open "$app/Contents/Apps/@NAME@.app"
