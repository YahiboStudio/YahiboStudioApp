# 開発への参加方法

Matsuko Editor・Yahibo Studio に関心を持っていただき、ありがとうございます。

## 不具合の報告・機能提案

[Issues](https://github.com/YahiboStudio/YahiboStudioApp/issues/new/choose) から、テンプレートを選択して投稿してください。不具合報告の際は、以下の情報があると原因を特定しやすくなります。

- 使用しているバージョン（「ヘルプ → バージョン情報」）と OS
- 発生時の手順
- ログ（「ヘルプ → ログを保存…」で 1 つのファイルにまとめられます）

セキュリティの問題は、Issues に投稿せず [SECURITY.md](SECURITY.md) の方法で報告してください。

## プルリクエスト

- 大きな変更を行う場合は、事前に Issue でご相談ください。
- 変更後は、`apps/editor` で `npm test` と `npx tsc --noEmit -p .` を、Rust のコードを変更した場合は `cargo test` と `cargo clippy` をパスさせてください。
- コメント・ドキュメントは日本語で記述しています。
- 提供いただいたコードは、本リポジトリのライセンス（Apache License 2.0）で公開されます。
