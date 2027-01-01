# 同梱ソフトウェア・使用ライブラリのライセンス

Yahibo Studio（Matsuko Editor・Scenario Writer・Yahibo Media Browser）のソースコードは Apache License 2.0 です。本アプリには以下のソフトウェアやライブラリを同梱しているか、ユーザーが選択したときにダウンロードして使用します。それぞれ記載のライセンスに従います。

ライセンスの全文と著作権表示は [`apps/editor/licenses/`](apps/editor/licenses/) にあります。

## アプリに同梱しているソフトウェア・ライブラリ

| 名称 | ライセンス | 入手先・ビルド方法 |
|---|---|---|
| FFmpeg・FFprobe | LGPL 2.1 以降（GPL コンポーネントを含まない構成） | Windows・Linux：[BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) の LGPL 版。Mac：`apps/editor/scripts/build-ffmpeg-macos.sh` でソースからビルド |
| whisper.cpp（文字起こし。`crates/matsuko-whisper`） | MIT（Copyright (c) 2023-2026 The ggml authors） | [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp)。全文：`whisper.cpp-LICENSE.txt` |
| Tauri とその依存クレート | MIT または Apache 2.0 | [tauri-apps/tauri](https://github.com/tauri-apps/tauri) |
| フォント：Noto Sans JP・Noto Serif JP・M PLUS Rounded 1c・Dela Gothic One・Mochiy Pop One・Yusei Magic・DotGothic16・Zen Kaku Gothic New・BIZ UDPGothic・Murecho・Shippori Mincho・Zen Old Mincho・Zen Maru Gothic・Kiwi Maru・Reggae One・RocknRoll One・Rampart One・Zen Antique・Kaisei Decol・Klee One・Yomogi・Hachi Maru Pop | SIL Open Font License 1.1 | [Fontsource](https://fontsource.org/) の配布物。全文：`fonts/` |
| 98.css（テーマ「レトロ」） | MIT（Copyright 2020 Jordan Scales） | [jdan/98.css](https://github.com/jdan/98.css)。全文：`98.css-LICENSE.txt` |
| three.js（3D 描画） | MIT（Copyright © 2010-2026 three.js authors） | [mrdoob/three.js](https://github.com/mrdoob/three.js)。全文：`three-LICENSE.txt` |
| three-vrm（VRM キャラクターの表示） | MIT（Copyright © 2019-2026 pixiv Inc.） | [pixiv/three-vrm](https://github.com/pixiv/three-vrm)。全文：`three-vrm-LICENSE.txt` |
| three-mmd（MMD キャラクターの表示） | MIT（Copyright © 2010-2024 three.js authors、Copyright © 2025 Moeru AI） | [moeru-ai/three-mmd](https://github.com/moeru-ai/three-mmd)。全文：`three-mmd-LICENSE.txt` |
| babylon-mmd（PMX・PMD の読み込み。three-mmd に含まれる） | MIT（Copyright © 2024 noname） | [noname0310/babylon-mmd](https://github.com/noname0310/babylon-mmd)。全文：`babylon-mmd-LICENSE.txt` |
| Draco（圧縮された 3D モデルのデコード） | Apache 2.0（Copyright The Draco Authors） | [google/draco](https://github.com/google/draco)。three.js 付属のものを `public/decoders.js` に収録。全文：リポジトリの `LICENSE` と同じ |
| Basis Universal（圧縮されたテクスチャのデコード） | Apache 2.0（Copyright © 2016-2026 Binomial LLC） | [BinomialLLC/basis_universal](https://github.com/BinomialLLC/basis_universal)。three.js 付属の WebAssembly を JavaScript に変換して `public/decoders.js` に収録。全文：リポジトリの `LICENSE` と同じ |
| meshoptimizer（圧縮された 3D モデルのデコード） | MIT（Copyright © 2016-2026 Arseny Kapoulkine） | [zeux/meshoptimizer](https://github.com/zeux/meshoptimizer)。`public/decoders.js` に収録。全文：`meshoptimizer-LICENSE.txt` |
| RNNoise（ブラウザ版のノイズ除去） | BSD 3-Clause（Copyright (c) 2017 Mozilla、2007-2017 Jean-Marc Valin、2005-2017 Xiph.Org Foundation、2003-2004 Mark Borgerding） | [xiph/rnnoise](https://github.com/xiph/rnnoise) を [@jitsi/rnnoise-wasm](https://github.com/jitsi/rnnoise-wasm)（Apache 2.0）が WebAssembly 化したもの（`rnnoise.wasm`）。全文：`rnnoise-COPYING.txt` |
| Adobe Spectrum のデザイントークン（テーマ「モダン」） | Apache 2.0（Copyright 2026 Adobe） | [@adobe/spectrum-tokens](https://github.com/adobe/spectrum-design-data)。全文：`spectrum-tokens-LICENSE.txt` |

FFmpeg は、アプリとは別のバイナリ（`ffmpeg`・`ffprobe`）として同梱しており、差し替えることが可能です。FFmpeg のソースコードは <https://ffmpeg.org/download.html> から入手できます。ビルドに使用した構成は、上記スクリプトおよび BtbN/FFmpeg-Builds で公開されている設定のとおりです。

98.css と Adobe Spectrum のデザイントークンは、本アプリに合わせて改変して使用しています。変更内容は、生成した CSS（`apps/editor/src/ui/skin98.css`・`skinSpectrum.css`）の先頭に記載しています。

## ユーザーが選択したときにダウンロードするもの（AI 機能）

| 名称 | 使用する機能 | ライセンス | 入手先 |
|---|---|---|---|
| ONNX Runtime（デスクトップ版） | AI 機能すべて | MIT（Copyright (c) Microsoft Corporation） | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime)（PyPI 配布物）。全文：`onnxruntime-LICENSE.txt` |
| ONNX Runtime Web（ブラウザ版） | 人物の切り抜き・顔検出 | MIT（Copyright (c) Microsoft Corporation） | jsDelivr の onnxruntime-web |
| Whisper モデル（ggml 形式） | 文字起こし | MIT | [ggerganov/whisper.cpp（Hugging Face）](https://huggingface.co/ggerganov/whisper.cpp)。元モデルは OpenAI の Whisper |
| DeepFilterNet3 | ノイズ除去 | MIT または Apache 2.0（Copyright (c) 2021 Hendrik Schröter） | [Rikorose/DeepFilterNet](https://github.com/Rikorose/DeepFilterNet)。全文：`deepfilternet-LICENSE-MIT.txt` |
| YuNet | 顔検出・顔を隠す・選択範囲（顔） | MIT（Copyright (c) 2020 Shiqi Yu） | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo)。全文：`yunet-LICENSE.txt` |
| ViTTrack | トラッキング（AI トラッカー） | Apache 2.0 | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo) |
| PP-HumanSeg | 人物の切り抜き・選択範囲（人物） | Apache 2.0 | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo) |
| YOLOX | トラッキング（物体検出） | Apache 2.0 | [Megvii-BaseDetection/YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) |

## 他のソフトウェアのコードを参考・移植した部分

| ファイル | 元にした実装 | ライセンス |
|---|---|---|
| `crates/matsuko-core/src/vit.rs`（トラッキング：ViT トラッカーの前処理・後処理） | OpenCV の `modules/video/src/tracking/tracker_vit.cpp` を Rust に移植したもの | Apache 2.0。著作権表示：`opencv-COPYRIGHT.txt` |
| `crates/matsuko-audio/src/denoise.rs`（ノイズ除去処理） | DeepFilterNet（libDF）の enhance を参考に書き直したもの | MIT または Apache 2.0 |
| `crates/matsuko-core/src/face.rs`・`seg.rs`（顔検出・人物の切り抜きの前処理・後処理） | OpenCV Zoo のデモを参考に実装したもの | Apache 2.0 |
| `crates/matsuko-core/src/yolox.rs`（物体検出の前処理・後処理） | YOLOX の ONNX デモを参考に実装したもの | Apache 2.0 |

各ファイルの先頭に、元にした実装と変更点を記載しています。トラッキングの標準方式（`crates/matsuko-core/src/track.rs`）は、外部コードを使用せず独自に実装したものです。

## ブラウザ版で外部サーバーから読み込むもの

| 名称 | 使用箇所 | ライセンス | 読み込み元 |
|---|---|---|---|
| pdf.js | Scenario Writer（PDF 台本の取り込み） | Apache 2.0（Mozilla） | cdnjs |
| JSZip | Scenario Writer（Word 台本の取り込み） | MIT または GPL v3 から MIT を選択して使用（Copyright (c) 2009-2016 Stuart Knightley ほか） | cdnjs |
| Google Fonts（Noto Sans JP ほか） | ブラウザ版のフォント | SIL Open Font License 1.1 | fonts.googleapis.com |

## 商標

- Microsoft、OneDrive は、米国 Microsoft Corporation の米国およびその他の国における登録商標または商標です。
- Google ドライブ は、Google LLC の商標です。
- Apple、iCloud、iCloud Drive、Mac は、米国およびその他の国で登録された Apple Inc. の商標です。
- Dropbox は、Dropbox, Inc. の商標または登録商標です。
- その他、記載されている会社名・製品名は、各社の商標または登録商標です。

## ライブラリ一覧

Rust のクレートと npm パッケージのライセンス一覧は [`apps/editor/licenses/libraries.md`](apps/editor/licenses/libraries.md) に記載しています。`apps/editor/scripts/thirdParty.mjs` で `Cargo.lock` と `package-lock.json` から自動生成しています。ライブラリを追加・更新した際は、このスクリプトを実行して一覧を再生成します。

一覧には、MPL 2.0（cssparser・selectors など。Tauri が使用）と Unicode License v3（ICU4X）のライブラリも含まれます。これらは改変せずに使用しており、ソースコードは一覧記載のリポジトリから入手できます。
