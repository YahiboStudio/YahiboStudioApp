# Matsuko Editor

学生・初心者向けの動画編集ソフトです。[Yahibo Studio](https://yahibostudio.pages.dev/) のアプリの 1 つで、入口のアプリ Yahibo Studio（前の名前は Yahibo Studio Portal）・Scenario Writer・Yahibo Media Browser も、このリポジトリで作っています。

- Windows・Mac・Linux のデスクトップ版と、ブラウザで動く Web 版があります
- カット編集・テロップ・音声の調整・文字起こし（Whisper）・ノイズの除去（DeepFilterNet）など
- Scenario Writer で書いた台本から、そのまま編集を始められます

## ダウンロード

| 入手先 | 対象 | |
|---|---|---|
| [GitHub の Releases](https://github.com/YahiboStudio/YahiboStudioApp/releases/latest) | Windows・Mac・Linux | 無料 |
| [Web 版](https://yahibostudio.pages.dev/editor/) | ブラウザ | 無料・インストールなし |
| Microsoft Store | Windows | 準備中（有料・無料体験あり） |
| Flathub・Snap Store | Linux | 準備中 |

どこで入手しても、機能は同じです。Microsoft Store の版は、インストールと更新が手軽になり、開発の応援にもなります。

- 入れ方：[導入の手引き](docs/install-guide.md)
- 使い方：<https://yahibostudio.pages.dev/guide/>
- 変更の記録：[docs/release-notes/](docs/release-notes/)

Mac 版には、まだ Apple の署名がありません。初めて開くときは、アプリを右クリック →「開く」を選んでください。

## ビルドのしかた

Node.js 22 と Rust（stable）が要ります。Linux では、Tauri の依存ライブラリ（WebKitGTK など）も入れてください。

```bash
cd apps/editor
npm ci
npm run build:web     # Web 版（src/matsuko-editor.html）
npm test
npx tauri dev         # デスクトップ版を開発用に起動
```

同梱する FFmpeg は `apps/editor/scripts/fetch-ffmpeg.sh` で用意します（LGPL 版）。配布用のビルドとリリースの手順は [docs/release.md](docs/release.md) にあります。

## フォルダー

| 場所 | 中身 |
|---|---|
| `apps/editor/src/` | 画面（TypeScript） |
| `apps/editor/src-tauri/` | デスクトップ版（Tauri・Rust） |
| `crates/` | 音声エンジン・プロジェクトの型・プラグイン・文字起こし（Rust） |
| `src/` | ビルドしたブラウザ版（1 枚の HTML） |
| `docs/` | リリースノート・導入の手引き・配布の手順 |

## 参加する

不具合の報告や提案は、[Issues](https://github.com/YahiboStudio/YahiboStudioApp/issues) にお願いします。くわしくは [CONTRIBUTING.md](CONTRIBUTING.md) を見てください。セキュリティの問題は [SECURITY.md](SECURITY.md) の方法で知らせてください。

## ライセンス

ソースコードは [Apache License 2.0](LICENSE) です。同梱しているもの・ダウンロードして使うもののライセンスは [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) にあります。

「Yahibo Studio」「Matsuko Editor」などの名前とロゴは、ライセンスの対象ではありません。扱いは [TRADEMARKS.md](TRADEMARKS.md) を見てください。
