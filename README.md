# Yahibo Studio

企画・台本から動画編集まで、チームで映像を制作するためのアプリです。無料で使えるオープンソースのソフトウェアで、ブラウザおよび Windows・Mac・Linux で動作します。

- サイト：<https://yahibostudio.com/>
- 使い方：<https://yahibostudio.com/guide/>

## アプリ

| アプリ | できること |
|---|---|
| [Scenario Writer](https://yahibostudio.com/scenario/) | 企画書・構成・絵コンテ・台本・香盤表の作成。チームでの同時編集 |
| [Matsuko Editor](https://yahibostudio.com/editor/) | 動画編集。テロップ、3D、音声調整、文字起こし、ノイズ除去など |
| [Yahibo Media Browser](https://yahibostudio.com/media/) | 素材サイト、利用規約の写し、クレジットの管理 |
| [Yahibo Studio](https://yahibostudio.com/app/) | アプリ・プロジェクト・チームの入り口 |
| [Shigoro](https://yahibostudio.com/shigoro/) | 音楽制作。ソースコードは [YahiboStudio_Shigoro](https://github.com/YahiboStudio/YahiboStudio_Shigoro) にあります |

- Scenario Writer で作成した台本から、そのまま動画編集を始められます。
- プロジェクトと素材を、OneDrive や Google ドライブに保存できます。

## ダウンロード

| 入手先 | 対象 | |
|---|---|---|
| [GitHub Releases](https://github.com/YahiboStudio/YahiboStudioApp/releases/latest) | Windows・Mac・Linux | 無料 |
| [ブラウザ版](https://yahibostudio.com/editor/) | ブラウザ | 無料・インストール不要 |
| Microsoft Store | Windows | 準備中（無料） |
| Flathub・Snap Store | Linux | 準備中 |

いずれの方法で入手しても、デスクトップ版の機能は同じです。Microsoft Store 版は、インストールと更新をより手軽に行えます。

- インストール方法：[導入の手引き](docs/install-guide.md)
- 更新履歴：[docs/release-notes/](docs/release-notes/)

Mac 版には、まだ Apple のコード署名がありません。初めて開くときは、アプリを右クリック →「開く」を選択してください。

## ビルド方法

Node.js 22 と Rust（stable）が必要です。Linux では、Tauri の依存ライブラリ（WebKitGTK など）もインストールしてください。

```bash
cd apps/editor
npm ci
npm run build:web     # ブラウザ版（src/matsuko-editor.html）
npm test
npx tauri dev         # デスクトップ版を開発用に起動
```

同梱する FFmpeg は `apps/editor/scripts/fetch-ffmpeg.sh` で取得します（LGPL 版）。配布用のビルドとリリースの手順は [docs/release.md](docs/release.md) にあります。

## フォルダー構成

| 場所 | 内容 |
|---|---|
| `apps/editor/src/` | 画面（TypeScript） |
| `apps/editor/src-tauri/` | デスクトップ版（Tauri・Rust） |
| `crates/` | 音声エンジン・プロジェクト型定義・プラグイン・文字起こし（Rust） |
| `src/` | ビルドしたブラウザ版（単一 HTML） |
| `docs/` | リリースノート・導入の手引き・配布手順 |

## 開発への参加

不具合の報告や機能提案は、[Issues](https://github.com/YahiboStudio/YahiboStudioApp/issues) にお願いします。詳しくは [CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。セキュリティの問題は [SECURITY.md](SECURITY.md) の方法で報告してください。

## ライセンス

ソースコードは [Apache License 2.0](LICENSE) です。同梱ソフトウェア・使用ライブラリのライセンスは [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) にあります。

「Yahibo Studio」「Matsuko Editor」などの名称とロゴは、ライセンスの対象ではありません。取り扱いは [TRADEMARKS.md](TRADEMARKS.md) を参照してください。
