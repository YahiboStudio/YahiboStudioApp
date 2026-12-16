# 同梱物・使っているもののライセンス

Matsuko Editor のソースコードは Apache License 2.0 です。アプリには、次のものを同梱しているか、使う人が選んだときにダウンロードして使います。それぞれのライセンスに従います。

## アプリに同梱しているもの

| もの | ライセンス | 入手先・作り方 |
|---|---|---|
| FFmpeg・FFprobe | LGPL 2.1 以降（GPL の部品を含まない構成） | Windows・Linux：[BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) の LGPL 版。Mac：`apps/editor/scripts/build-ffmpeg-macos.sh` でソースからビルド |
| whisper.cpp（文字起こし。`crates/matsuko-whisper`） | MIT | [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp) |
| Noto Sans JP・Noto Serif JP（フォント） | SIL Open Font License 1.1 | [@fontsource-variable](https://fontsource.org/) |
| Tauri とその部品 | MIT または Apache 2.0 | [tauri-apps/tauri](https://github.com/tauri-apps/tauri) |

FFmpeg は、アプリとは別のプログラム（`ffmpeg`・`ffprobe`）として同梱しています。入れ替えることができます。FFmpeg のソースは <https://ffmpeg.org/download.html> から入手できます。ビルドに使った構成は、上のスクリプトと BtbN/FFmpeg-Builds の公開している設定のとおりです。

## 使う人が選んだときにダウンロードするもの（AI の機能）

| もの | ライセンス | 入手先 |
|---|---|---|
| ONNX Runtime | MIT | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime)（PyPI の配布物） |
| Whisper のモデル（ggml 形式） | MIT | [ggerganov/whisper.cpp（Hugging Face）](https://huggingface.co/ggerganov/whisper.cpp)。元は OpenAI の Whisper |
| DeepFilterNet3 | MIT または Apache 2.0 | [Rikorose/DeepFilterNet](https://github.com/Rikorose/DeepFilterNet) |
| YuNet（顔の検出） | MIT | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo) |
| ViTTrack（物の追跡） | Apache 2.0 | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo) |
| PP-HumanSeg（人の切り抜き） | Apache 2.0 | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo) |
| YOLOX（物の検出） | Apache 2.0 | [Megvii-BaseDetection/YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) |

## ライブラリ

Rust のクレート（`Cargo.lock`）と npm のパッケージ（`apps/editor/package-lock.json`）のライセンスの一覧は、正式版のリリースから、ビルドのときに自動で作って同梱する予定です。
