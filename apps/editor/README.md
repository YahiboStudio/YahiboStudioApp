# Matsuko Editor（デスクトップ版）

Rust + Tauri 2 で作る、Matsuko Editor のデスクトップアプリです。計画は [docs/tauri-plan.md](../../docs/tauri-plan.md) にあります。

現在は **M1（プロジェクトと素材）** まで進んでいます。
- ブラウザ版（`src/matsuko-editor.html`）の画面を、そのままアプリとして起動します。
- プロジェクトはフォルダーに自動保存し、次回起動時は前回のプロジェクトを開きます（下の「プロジェクトフォルダー」）。
- 素材は、「ファイル → 素材を読み込む」、または OS からのドラッグ＆ドロップで読み込みます。FFmpeg がバックグラウンドでサムネイル・波形・プロキシを生成するため、生成中も編集を続けられます。
- 素材のファイルが見つからないときは、メディアページの「リンクし直す」で再リンクします。

## プロジェクトフォルダー

```
書類/Matsuko Editor/商店街 特集/   ← 新規プロジェクトの既定の保存先（ファイル → 新規プロジェクト で変更可能）
├─ project.json        プロジェクト本体（編集するたびに自動保存。1 つ前のバージョンは project.json.bak）
├─ history.sqlite      変更履歴（2 分ごとのスナップショット。新しい順に 100 件。プロジェクト → 変更履歴・復元 から復元可能）
└─ cache/
   ├─ proxy/           プロキシ（高さ 720 以下の軽量動画。元の素材が重い・再生できない形式のときのみ生成）
   └─ thumb/           サムネイル
```

- 素材のファイルはコピーしません。フルパスと、プロジェクトフォルダーからの相対パスを両方保存します。素材とプロジェクトをまとめて別の場所や PC に移動しても、相対パスで参照できます。
- プロキシは Windows では Media Foundation（`h264_mf`）、macOS では VideoToolbox で生成します。どちらも使えないときは OpenH264、それもなければ VP9（WebM）で生成します。
- 保存形式は beta までは `.json`（`project.json`）です。

## 書き出し

出力ページの「書き出し」で、FFmpeg を使って MP4（H.264 + AAC）または M4A（音声のみ）を書き出します。出力先は開始前に選択します。

- タイムラインをクリップやテロップが切り替わる位置で区間に分割し、区間ごとに映像を生成してから結合します。素材は必要な部分だけを読み込むため、長尺の 4K 素材から一部のみを使用する場合も高速に書き出せます。
- H.264 のエンコーダーは、macOS は VideoToolbox、Windows は Media Foundation、利用できない場合は OpenH264 を使用します。
- テロップは、画面のプレビューと同じ描画方法で画像化して合成します。
- 中止はできますが、一時停止はできません。
- 組み立てと実行は [crates/matsuko-core](../../crates/matsuko-core) の `export.rs`・`run.rs` です。

## 必要な環境

| OS | 必要なもの |
|---|---|
| すべて | Node.js 22、Rust（stable） |
| Windows | Visual Studio Build Tools（「C++ によるデスクトップ開発」）、WebView2（Windows 10/11 には通常プリインストールされています） |
| macOS | Xcode Command Line Tools（`xcode-select --install`） |
| Linux | `libwebkit2gtk-4.1-dev` `libayatana-appindicator3-dev` `librsvg2-dev` `libxdo-dev` `libssl-dev` `build-essential`。動画の再生に `gstreamer1.0-plugins-good` `gstreamer1.0-libav` |

詳しくは Tauri の [前提条件](https://v2.tauri.app/start/prerequisites/) を参照してください。

## ビルドと実行方法

```bash
cd apps/editor
npm ci
```

同梱する FFmpeg を用意します。配布用の LGPL 版を取得する場合はターゲット名を指定します（macOS はソースからビルドするため時間がかかります）。手元の PC で試すだけなら `--system` で、PATH にある ffmpeg をコピーしても構いません。

```bash
scripts/fetch-ffmpeg.sh x86_64-pc-windows-msvc
```

```bash
scripts/fetch-ffmpeg.sh --system
```

Intel Mac 向けは、Apple シリコンの Mac でもビルドできます（クロスコンパイル）。

```bash
rustup target add x86_64-apple-darwin
```

```bash
scripts/fetch-ffmpeg.sh x86_64-apple-darwin
```

```bash
npm run tauri build -- --target x86_64-apple-darwin
```

生成物は `target/x86_64-apple-darwin/release/bundle/` に出力されます。FFmpeg のビルドを高速化するには、事前に `brew install nasm` を実行しておきます。

開発用に起動します（画面を変更すると自動でリロードされます）。

```bash
npm run tauri dev
```

インストーラーを作成します。生成物はリポジトリ直下の `target/release/bundle/` に出力されます。

```bash
npm run tauri build
```

## 画面のコードについて

M2 から、**画面のソースコードは `apps/editor/src/ui/`（TypeScript）**です。ブラウザ版の `src/matsuko-editor.html` は、ここから生成されるビルド成果物です。

- ブラウザ版を再ビルドするときは `npm run build:web` を実行します。`src/matsuko-editor.html`（単一 HTML）が生成されるので、それを Artifact に載せます。`src/matsuko-editor.html` を直接編集しないでください。
- 画面のコードは、元の単一ファイルを役割ごとのモジュールに分割したものです。初期化処理（変数の初期化やイベント登録）は各モジュールの `init()` にまとめ、`src/ui/main.ts` が元のファイルと同じ順序で呼び出します。
- 型は段階的に付与しています。まだ型を付けていないモジュールは先頭に `// @ts-nocheck` があります。
- 日本語フォント（Noto Sans JP）は、デスクトップ版ではアプリに同梱します（学校の PC がオフラインでも同じ見た目にするため）。ブラウザ版は Google Fonts を使用します。
- デスクトップ版専用の機能は `src/host.ts` が `window.MatsukoHost` に用意し、画面側は「存在すれば呼び出す」形で利用します。そのため、ブラウザ版もそのまま動作します。
- 画面内のドラッグ操作（素材をタイムラインへ配置・仮編集の並べ替え）は、HTML のドラッグ＆ドロップではなくマウスイベントで実装しています。Windows では、OS からのファイルドロップを受け付けると HTML のドラッグ＆ドロップが無効になるためです。
- ファイルダイアログは Rust 側で開き、画面側からは「ダイアログで選択・ドロップ・プロジェクトに存在」するファイルのみを扱えるようにしています。
- 素材を画面へ渡すときは、Windows・macOS は `asset:` プロトコルを使用します。Linux の WebKitGTK は `asset:` の動画を再生できないため、アプリ内のローカルサーバー（127.0.0.1 のみで待ち受け、起動ごとのトークン付き）を使用します。

- 画面は等倍（環境設定の「表示サイズ」：大 90%・デフォルト 75%・小 65%）で表示し、ウィンドウが大きいときは余剰領域をプレビューやタイムラインなどの作業スペースに割り当てます（基準の 1180×720 より広い高さは CSS 変数 `--xh` で各ページに渡します）。ウィンドウが 1180×720 より小さいときのみ、全体を縮小して収めます。拡大・縮小は CSS の `zoom` で行い（文字や部品をその大きさで再描画するためぼやけません）、`zoom` で座標計算がずれるブラウザでは `transform` にフォールバックします（起動時に判定）。
- プロジェクト設定（プロジェクト → プロジェクト設定…）で、シーケンスの解像度・フレームレート、プレビュー画質、プロキシの高さ（デスクトップ版）、音声のサンプリング周波数を設定します。設定はプロジェクト内に保存されます（`src/ui/projectSettings.ts`）。M4 では、ここに台本連携の設定を追加します。
- テロップのスタイル（文字の色・二重ふち・グラデーション・光・影など 42 種類）は、編集ページのテロップタブから選択します（`src/ui/titleStyles.ts`）。選択したスタイルはテロップクリップに `look` として保持し、プレビューと書き出しで同じ描画を行います。
- テロップのフォントは 7 種類（ゴシック・明朝・丸ゴシック・極太・ポップ・手書き風・ドット）です。デスクトップ版は Fontsource の woff2 を同梱し（`src/main.ts`、woff は `vite.config.ts` で除外）、ブラウザ版は Google Fonts（`web.html`）から読み込みます。ウェイト（太さ）を選べるのはゴシックのみで、ほかは固定の太さで描画します。PC にインストール済みのフォントも使用できます。デスクトップ版は起動時に一覧を取得し（`src-tauri/src/commands.rs` の `system_fonts`、fontdb）、ブラウザ版は Chrome・Edge の Local Font Access API で、フォント一覧を初めて開いたときに自動で取得します（初回のみブラウザが許可を求め、許可後は起動時に取得します）。一覧を取得できないブラウザでは、フォント名を入力して指定します。クリップには `font: "sys:<名前>"` として保持し、そのフォントに含まれない日本語文字はゴシックで描画します。インスペクタでは「モーション・不透明度」の下に「テロップ」（文字・フォント・太さ・揃え・行間・文字の間隔・スタイル）が並びます。
- 編集ページのインスペクタは、以前ドラッグで広げられた最大幅（画面幅の 36%、最大 560px）の 85% で固定し、見出し右のボタンで折りたたんで細いバーにできます（開閉状態はこのブラウザに保存されます）。編集ページ・エフェクトページの左右のパネルは、内側の端をドラッグすると幅を変更できます（左 240px・右 280px から、画面幅の 36%・最大 560px まで）。幅は保存され、端をダブルクリックすると元に戻ります（`src/ui/panels.ts`）。
- macOS では、メニュー（ファイル・編集・表示・プロジェクト・ヘルプ）を Mac のメニューバーに表示し、画面内のメニューバーは非表示にします（`src-tauri/src/menu.rs`）。⌘ を使うショートカットのみを Mac のメニューに登録し、コピー・切り取り・貼り付けは Mac 標準の項目を使用します（テキスト入力欄では文字に対して、それ以外ではクリップに対して動作します）。

- 音声の波形は、左右のチャンネルごとに「ピーク（上下の端）」と「実効値（RMS）」を 10 ミリ秒ごと（長い素材は全体で 15 万区間まで）に保持します（`src/core/waveform.ts`、デスクトップ版は `crates/matsuko-core/src/peaks.rs` の `WaveformAccumulator` で同じ形式を生成）。高さは dB（-54〜0 dB）で描画し、クリップの音量を変えると波形も連動して変わります。0 dBFS を超える部分は上下の端を赤く表示します。デスクトップ版の詳細な波形データは `project.json` には含めず、プロジェクトの `cache/wave` に保存します。
- 音声クリップには、ゲインライン（白い線。上下にドラッグで音量調整、+15〜-60 dB、Shift で微調整）と、フェードハンドル（上角の四角。左右にドラッグ）があります。フェードはクリップの `fin`・`fout`（秒、リニア）で管理し、再生・ブラウザ版の書き出し・デスクトップ版の書き出し（FFmpeg の `volume` フィルター式）に同じように適用されます。
- トランジション（42 種類、`src/ui/transitions.ts`）は、つなぎ目の後ろのクリップに `xin: {k, d}` として保持し、つなぎ目を中心に d 秒（前後のクリップの短いほうまで）で切り替えます。その間、前のクリップは末尾より後ろ、後ろのクリップは先頭より前の部分も使用し、素材の範囲外は端のフレームで静止させます。プレビューは canvas（`mixTransition`）、デスクトップ版の書き出しは FFmpeg の `xfade`（`crates/matsuko-core/src/export.rs` の `pairs`）で同じ切り替えになるようにしています。タイムラインでは斜線の帯で表し、端をドラッグすると（つなぎ目を中心に）長さが変わります。編集ページのトランジションタブでは、マウスカーソルを乗せると選択中のクリップの先頭（未選択なら再生ヘッドに最も近いつなぎ目）でプレビュー再生し、クリックで適用します。テロップのスタイルとトランジションは、素材と同様にタイムラインへドラッグして配置できます（テロップは映像トラックへ 4 秒、トランジションは近いつなぎ目へ）。
- ビン（`src/ui/bins.ts`）：プロジェクトの `bins`（id と名前）と、素材の `bin`。メディアページの左パネルで作成（＋）・名前変更（ゆっくり 2 回クリック／右クリック）・削除（右クリック）ができます。素材はビンへドラッグするか、素材の詳細の「ビン」から分類できます。編集ページのアセットタブでもビンで絞り込め、表示形式はリスト・グリッド・大きいグリッドから選択できます（表示形式と選択中のビンはこのブラウザに保存されます）。
- 台本連携（M4）：台本アプリの `○○.link.json` を取り込み、差分を確認して反映します（`src/core/link.ts`・`src/ui/scriptLink.ts`・`src/ui/pages/script.ts`、デスクトップ版の読み込みと監視は `src-tauri/src/script.rs`）。控えは `project.json` の `script`、紐づけは `links` に保存されます。詳しくは `docs/tauri-plan.md` の M4 を参照してください。
- 配布（M5）：自動更新とログは `src-tauri/src/update.rs`・`src/ui/updater.ts` にあります。リリースの作成方法と署名の設定は `docs/release.md`、学校向けの導入手順は `docs/install-guide.md` を参照してください。
- 画面に説明文（使い方の案内・補足）は原則として入れません。説明が必要な箇所は、その都度指示があったときのみ追加します。

### 回帰テスト

画面のコードをリファクタリングしたら、前後で操作結果が変わらないことを確認します。

```bash
tests/make-media.sh
```

```bash
node tests/tour.mjs ../../src/matsuko-editor.html /tmp/tour-after.txt
```

変更前の HTML でも同様に記録を取り、2 つの記録を `diff` で比較します。

変更履歴・復元は、時刻を進めながらテストします。

```bash
node tests/history.mjs ../../src/matsuko-editor.html
```

コアロジック（`src/core/`）の単体テストは `npm test` で実行します。

## 開発中の確認方法

- 開発版（`npm run tauri dev` や `tauri build --debug`）は、環境変数 `MATSUKO_DEVTOOLS=1` を設定して起動すると開発者ツールが開きます。
- `MATSUKO_FFMPEG_DIR` で、使用する FFmpeg のフォルダーを変更できます（例：`/usr/bin`）。
- 起動時の引数にプロジェクトフォルダー（または `project.json`）を渡すと、そのプロジェクトを開きます。

## フォルダー構成

```
apps/editor/
├─ index.html            画面の骨組み
├─ src/
│  ├─ main.ts            エントリーポイント（フォント・CSS・画面本体を読み込む）
│  ├─ host.ts            画面から呼ぶデスクトップ版機能（window.MatsukoHost）
│  ├─ web.ts             ブラウザ版のエントリーポイント
│  ├─ core/              コアロジック（型付き・UI 非依存）：プロジェクト型定義、タイムライン編集、無音検出、変更履歴
│  └─ ui/                画面本体（ブラウザ版と共通）。main.ts がエントリーポイント、pages/ が各ページ
├─ web.html              ブラウザ版のテンプレート（npm run build:web）
├─ tests/                回帰テスト（tour.mjs）とテスト用素材生成スクリプト
├─ scripts/
│  ├─ build-web.mjs      ブラウザ版を単一 HTML にバンドルする
│  ├─ fetch-ffmpeg.sh    同梱する FFmpeg を取得する
│  └─ build-ffmpeg-macos.sh
└─ src-tauri/            Rust 側（Tauri）
   ├─ tauri.conf.json
   ├─ capabilities/      フロントエンドに許可する機能
   ├─ binaries/          FFmpeg（生成物。Git にはコミットしない）
   └─ src/
      ├─ project.rs      プロジェクトフォルダー：新規・開く・自動保存・最近使ったプロジェクト
      ├─ menu.rs         macOS のメニューバー
      ├─ media.rs        素材：ダイアログ・ドロップ・ffprobe・サムネイル／波形／プロキシの作業キュー
      ├─ export.rs       書き出し（保存先の選択・開始・中止・進捗）
      ├─ files.rs        ファイルの保存
      ├─ history.rs      変更履歴（history.sqlite）
      ├─ server.rs       Linux 用：素材を画面へ配信するローカルサーバー
      ├─ state.rs        開いているプロジェクト・許可されたファイル・実行中のジョブ
      └─ tools.rs        同梱 FFmpeg の起動
```

コアロジック（UI を持たない Rust コード）は [crates/matsuko-core](../../crates/matsuko-core) にあります。

## CI

`.github/workflows/editor.yml` で、次の処理を実行します。
- コアロジックのテストと画面のビルド、デスクトップ側のテスト（Linux）
- Windows（NSIS）・macOS（dmg：Apple シリコン版と Intel 版）・Linux（deb / AppImage）のインストーラー作成

ビルドされたインストーラーは、ワークフロー実行結果の「Artifacts」からダウンロードできます。署名はまだ行っていないため、初回起動時に OS の警告が表示されます。署名は M5 で対応します。
