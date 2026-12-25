# 同梱物・使っているもののライセンス

Yahibo Studio（Matsuko Editor・Scenario Writer・Yahibo Media Browser）のソースコードは Apache License 2.0 です。アプリには、次のものを同梱しているか、使う人が選んだときにダウンロードして使います。それぞれのライセンスに従います。

ライセンスの全文と著作権表示は [`apps/editor/licenses/`](apps/editor/licenses/) にあります。

## アプリに同梱しているもの

| もの | ライセンス | 入手先・作り方 |
|---|---|---|
| FFmpeg・FFprobe | LGPL 2.1 以降（GPL の部品を含まない構成） | Windows・Linux：[BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) の LGPL 版。Mac：`apps/editor/scripts/build-ffmpeg-macos.sh` でソースからビルド |
| whisper.cpp（文字起こし。`crates/matsuko-whisper`） | MIT（Copyright (c) 2023-2026 The ggml authors） | [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp)。全文：`whisper.cpp-LICENSE.txt` |
| Tauri とその部品 | MIT または Apache 2.0 | [tauri-apps/tauri](https://github.com/tauri-apps/tauri) |
| フォント：Noto Sans JP・Noto Serif JP・M PLUS Rounded 1c・Dela Gothic One・Mochiy Pop One・Yusei Magic・DotGothic16・Zen Kaku Gothic New・BIZ UDPGothic・Murecho・Shippori Mincho・Zen Old Mincho・Zen Maru Gothic・Kiwi Maru・Reggae One・RocknRoll One・Rampart One・Zen Antique・Kaisei Decol・Klee One・Yomogi・Hachi Maru Pop | SIL Open Font License 1.1 | [Fontsource](https://fontsource.org/) の配布物。全文：`fonts/` |
| 98.css（テーマ「レトロ」） | MIT（Copyright 2020 Jordan Scales） | [jdan/98.css](https://github.com/jdan/98.css)。全文：`98.css-LICENSE.txt` |
| three.js（3D の表示） | MIT（Copyright © 2010-2026 three.js authors） | [mrdoob/three.js](https://github.com/mrdoob/three.js)。全文：`three-LICENSE.txt` |
| three-vrm（VRM のキャラクターの表示） | MIT（Copyright © 2019-2026 pixiv Inc.） | [pixiv/three-vrm](https://github.com/pixiv/three-vrm)。全文：`three-vrm-LICENSE.txt` |
| three-mmd（MMD のキャラクターの表示） | MIT（Copyright © 2010-2024 three.js authors、Copyright © 2025 Moeru AI） | [moeru-ai/three-mmd](https://github.com/moeru-ai/three-mmd)。全文：`three-mmd-LICENSE.txt` |
| babylon-mmd（PMX・PMD の読み取り。three-mmd に含まれる） | MIT（Copyright © 2024 noname） | [noname0310/babylon-mmd](https://github.com/noname0310/babylon-mmd)。全文：`babylon-mmd-LICENSE.txt` |
| Draco（圧縮された 3D モデルの読み込み） | Apache 2.0（Copyright The Draco Authors） | [google/draco](https://github.com/google/draco)。three.js に付属のものを `public/decoders.js` に入れている。全文：リポジトリの `LICENSE` と同じ |
| Basis Universal（圧縮された画像の読み込み） | Apache 2.0（Copyright © 2016-2026 Binomial LLC） | [BinomialLLC/basis_universal](https://github.com/BinomialLLC/basis_universal)。three.js に付属の WebAssembly を JavaScript に直して `public/decoders.js` に入れている。全文：リポジトリの `LICENSE` と同じ |
| meshoptimizer（圧縮された 3D モデルの読み込み） | MIT（Copyright © 2016-2026 Arseny Kapoulkine） | [zeux/meshoptimizer](https://github.com/zeux/meshoptimizer)。`public/decoders.js` に入れている。全文：`meshoptimizer-LICENSE.txt` |
| RNNoise（ブラウザ版のノイズ除去） | BSD 3-Clause（Copyright (c) 2017 Mozilla、2007-2017 Jean-Marc Valin、2005-2017 Xiph.Org Foundation、2003-2004 Mark Borgerding） | [xiph/rnnoise](https://github.com/xiph/rnnoise) を [@jitsi/rnnoise-wasm](https://github.com/jitsi/rnnoise-wasm)（Apache 2.0）が WebAssembly にしたもの（`rnnoise.wasm`）。全文：`rnnoise-COPYING.txt` |
| Adobe Spectrum のデザイントークン（テーマ「モダン」） | Apache 2.0（Copyright 2026 Adobe） | [@adobe/spectrum-tokens](https://github.com/adobe/spectrum-design-data)。全文：`spectrum-tokens-LICENSE.txt` |

FFmpeg は、アプリとは別のプログラム（`ffmpeg`・`ffprobe`）として同梱しています。入れ替えることができます。FFmpeg のソースは <https://ffmpeg.org/download.html> から入手できます。ビルドに使った構成は、上のスクリプトと BtbN/FFmpeg-Builds の公開している設定のとおりです。

98.css と Adobe Spectrum のデザイントークンは、アプリに合わせて書き換えて使っています。変更内容は、生成した CSS（`apps/editor/src/ui/skin98.css`・`skinSpectrum.css`）の先頭に書いています。

## 使う人が選んだときにダウンロードするもの（AI の機能）

| もの | 使っている機能 | ライセンス | 入手先 |
|---|---|---|---|
| ONNX Runtime（デスクトップ版） | AI の機能すべて | MIT（Copyright (c) Microsoft Corporation） | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime)（PyPI の配布物）。全文：`onnxruntime-LICENSE.txt` |
| ONNX Runtime Web（ブラウザ版） | 人物の切り抜き・顔の検出 | MIT（Copyright (c) Microsoft Corporation） | jsDelivr の onnxruntime-web |
| Whisper のモデル（ggml 形式） | 文字起こし | MIT | [ggerganov/whisper.cpp（Hugging Face）](https://huggingface.co/ggerganov/whisper.cpp)。元は OpenAI の Whisper |
| DeepFilterNet3 | ノイズ除去 | MIT または Apache 2.0（Copyright (c) 2021 Hendrik Schröter） | [Rikorose/DeepFilterNet](https://github.com/Rikorose/DeepFilterNet)。全文：`deepfilternet-LICENSE-MIT.txt` |
| YuNet | 顔の検出・顔を隠す・選択範囲（顔） | MIT（Copyright (c) 2020 Shiqi Yu） | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo)。全文：`yunet-LICENSE.txt` |
| ViTTrack | トラッキング（AI で追う） | Apache 2.0 | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo) |
| PP-HumanSeg | 人物の切り抜き・選択範囲（人物） | Apache 2.0 | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo) |
| YOLOX | トラッキング（物を見つけて追う） | Apache 2.0 | [Megvii-BaseDetection/YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) |

## ほかのソフトウェアのコードを元にした部分

| ファイル | 元にしたもの | ライセンス |
|---|---|---|
| `crates/matsuko-core/src/vit.rs`（トラッキング：ViT トラッカーの前後の計算） | OpenCV の `modules/video/src/tracking/tracker_vit.cpp` を Rust に移したもの | Apache 2.0。著作権表示：`opencv-COPYRIGHT.txt` |
| `crates/matsuko-audio/src/denoise.rs`（ノイズ除去の計算） | DeepFilterNet（libDF）の enhance を参考に書き直したもの | MIT または Apache 2.0 |
| `crates/matsuko-core/src/face.rs`・`seg.rs`（顔の検出・人物の切り抜きの前後の計算） | OpenCV Zoo のデモを参考に書いたもの | Apache 2.0 |
| `crates/matsuko-core/src/yolox.rs`（物の検出の前後の計算） | YOLOX の ONNX のデモを参考に書いたもの | Apache 2.0 |

それぞれのファイルの先頭に、元にしたものと変更点を書いています。トラッキングの標準の方式（`crates/matsuko-core/src/track.rs`）は、ほかのコードを使わずに書いたものです。

## ブラウザ版で、外のサーバーから読み込むもの

| もの | 使っている場所 | ライセンス | 読み込み元 |
|---|---|---|---|
| pdf.js | Scenario Writer（PDF の台本の取り込み） | Apache 2.0（Mozilla） | cdnjs |
| JSZip | Scenario Writer（Word の台本の取り込み） | MIT または GPL v3 から MIT を選んで使用（Copyright (c) 2009-2016 Stuart Knightley ほか） | cdnjs |
| Google Fonts（Noto Sans JP ほか） | ブラウザ版のフォント | SIL Open Font License 1.1 | fonts.googleapis.com |

## 商標

- Microsoft、OneDrive は、米国 Microsoft Corporation の米国およびその他の国における登録商標または商標です。
- Google ドライブ は、Google LLC の商標です。
- Apple、iCloud、iCloud Drive、Mac は、米国およびその他の国で登録された Apple Inc. の商標です。
- Dropbox は、Dropbox, Inc. の商標または登録商標です。
- その他、記載されている会社名・製品名は、各社の商標または登録商標です。

## ライブラリ

Rust のクレートと npm のパッケージのライセンスの一覧は [`apps/editor/licenses/libraries.md`](apps/editor/licenses/libraries.md) です。`apps/editor/scripts/thirdParty.mjs` で `Cargo.lock` と `package-lock.json` から自動で作っています。ライブラリを追加・更新したときは、このスクリプトを動かして一覧を作り直します。

一覧には、MPL 2.0（cssparser・selectors など。Tauri が使用）と Unicode License v3（ICU4X）のものも含まれます。これらは変更せずに使っており、ソースは一覧のリポジトリから入手できます。
