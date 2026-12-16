# 参加のしかた

Matsuko Editor・Yahibo Studio に関心を持っていただき、ありがとうございます。

## 不具合の報告・提案

[Issues](https://github.com/YahiboStudio/YahiboStudioApp/issues/new/choose) から、テンプレートを選んで書いてください。不具合のときは、次があると原因を見つけやすくなります。

- 使っている版（「ヘルプ → バージョン情報」）と OS
- 起きたときの手順
- ログ（「ヘルプ → ログを保存…」で 1 つのファイルにまとめられます）

セキュリティの問題は、Issues に書かずに [SECURITY.md](SECURITY.md) の方法で知らせてください。

## プルリクエスト

- 大きな変更は、先に Issue で相談してください
- 変えたあとは、`apps/editor` で `npm test` と `npx tsc --noEmit -p .` を、Rust を変えたときは `cargo test` と `cargo clippy` を通してください
- コメント・ドキュメントは日本語で書いています
- 送っていただいたものは、このリポジトリのライセンス（Apache License 2.0）で公開します
