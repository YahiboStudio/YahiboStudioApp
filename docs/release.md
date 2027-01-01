# 配布の手順（M5）

Matsuko Editor（デスクトップ版）を、署名付きインストーラーと自動更新で配布する手順です。作業は GitHub の管理画面と手元のターミナルで行います。

## 1. 仕組み

- `v` で始まるタグ（例：`v0.2.0`）を push すると、GitHub Actions（`.github/workflows/editor.yml`）が 4 種類のアプリをビルドし、Releases にインストーラーを公開します。
- バージョン番号はタグから取得します（`tauri.conf.json` の `version` は、タグなしのビルドで使用します）。
- 自動更新：アプリは `https://github.com/YahiboStudio/YahiboStudioApp/releases/latest/download/latest.json` を参照し（0.44.9 までのバージョンは旧名称 `YahiboStudio/MatsukoEditor` を参照しますが、GitHub が新しいリポジトリへリダイレクトします）、新しいバージョンがあれば通知します（0.13.1 以降。見つからない場合は旧リポジトリ `marimonokeshin/Yahibo-Matsuko` の latest.json を参照します。0.13.0 以前のアプリは旧リポジトリのみを参照するため、旧リポジトリで 0.13.1 を配布して新しい URL を案内します）。更新ファイルは署名を検証してから適用します。
- 署名やキーは、リポジトリの Secrets / Variables に設定されている場合のみ使用します。未設定の場合は署名なし・自動更新なしのビルドになります（ビルド自体は成功します）。

| 設定場所 | 名前 | 内容 | 未設定時 |
|---|---|---|---|
| Variables | `MATSUKO_UPDATER_PUBKEY` | 更新用署名の公開鍵 | 自動更新機能が無効になる |
| Secrets | `TAURI_SIGNING_PRIVATE_KEY` | 更新用署名の秘密鍵 | 更新用ファイル（.sig・latest.json）を生成しない |
| Secrets | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 秘密鍵のパスワード | パスワードなしの鍵として扱う |
| Secrets | `WINDOWS_CERTIFICATE` | コード署名証明書（.pfx）の base64 文字列 | Windows 版は署名なし |
| Secrets | `WINDOWS_CERTIFICATE_PASSWORD` | .pfx のパスワード | |
| Secrets | `APPLE_CERTIFICATE` | Developer ID Application 証明書（.p12）の base64 文字列 | Mac 版は署名・公証なし |
| Secrets | `APPLE_CERTIFICATE_PASSWORD` | .p12 のパスワード | |
| Secrets | `APPLE_SIGNING_IDENTITY` | 例：`Developer ID Application: 名前 (TEAMID)` | |
| Secrets | `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID` | 公証に使用する Apple ID、App 用パスワード、チーム ID | 署名のみ行い公証しない |

設定場所：リポジトリの Settings → Secrets and variables → Actions。

## 2. 更新用署名の鍵ペアを作成する（初回のみ）

手元の PC で（Node.js がインストールされていること）：

```bash
cd apps/editor
```

```bash
npx tauri signer generate -w ~/.tauri/matsuko-editor.key
```

- パスワードを求められるので設定します（忘れないように控えてください）。
- `~/.tauri/matsuko-editor.key.pub` の内容を Variables の `MATSUKO_UPDATER_PUBKEY` に、`~/.tauri/matsuko-editor.key` の内容を Secrets の `TAURI_SIGNING_PRIVATE_KEY` に、パスワードを `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` に登録します。
- 秘密鍵を紛失すると、配布済みのアプリを更新できなくなります。安全な場所にバックアップを保管し、リポジトリには絶対にコミットしないでください。

## 3. コード署名（任意）

- Windows：OV または EV のコード署名証明書が必要です。署名がない場合、SmartScreen の「Windows によって PC が保護されました」が表示されます（「詳細情報」→「実行」でインストール可能です）。
- macOS：Apple Developer Program（年額）で「Developer ID Application」証明書を作成します。署名と公証がない場合、初回起動時に右クリック →「開く」が必要です。
- .pfx / .p12 を base64 化するには：`base64 -i 証明書.p12 | pbcopy`（Mac）、`[Convert]::ToBase64String([IO.File]::ReadAllBytes("証明書.pfx")) | Set-Clipboard`（Windows PowerShell）。

## 4. リリースを作成する

1. `apps/editor/src-tauri/tauri.conf.json` の `version` を次のバージョンに更新します（タグと揃えておくと分かりやすくなります）。
2. 更新画面に表示するリリースノートを `docs/release-notes/v0.2.0.md` に記述します（任意。1 行目を `# タイトル` にするとリリースのタイトルになります）。
3. コミットして push し、タグを付けて push します。

```bash
git tag v0.2.0
```

```bash
git push origin v0.2.0
```

   タグを直接 push できない場合（GitHub の画面からリリースする場合）は、Actions →「editor」→「Run workflow」でブランチを選択し、`release` 欄に `v0.2.0` のように入力して実行します。ビルドしたコミットにタグが付与され、リリースが作成されます。
4. Actions の「editor」が完了すると、Releases に Windows 用 setup.exe、Mac 用 dmg（Apple シリコン・Intel）、Linux 用 deb・AppImage、更新用ファイル（.app.tar.gz・.sig）、`latest.json` が公開されます。
5. 配布したアプリは、起動後しばらくすると新しいバージョンを検知し、「ヘルプ → 更新を確認…」からアップデートできます。

## 5. 更新の仕組み（OS 別）

- Windows：setup.exe を使って上書きインストールします（ユーザー単位のインストーラーのため、管理者権限は不要です）。
- macOS：アプリ本体（.app）を置き換えます。アプリを「アプリケーション」フォルダーなど書き込み権限のある場所に配置している必要があります。
- Linux：AppImage で起動している場合のみ自動更新できます（deb でインストールした場合は、新しい deb で再インストールします）。

## 6. ログ

- 保存場所：Windows `%LOCALAPPDATA%\jp.yahibo.matsuko-editor\logs`、macOS `~/Library/Logs/jp.yahibo.matsuko-editor`、Linux `~/.local/share/jp.yahibo.matsuko-editor/logs`。
- `matsuko.log`（5MB でローテーション、古いログは最大 5 ファイル保持）。起動・更新・画面のエラーなどを記録します。
- 「ヘルプ → ログを保存…」で 1 つのテキストファイルにまとめて保存できます（不具合報告時に使用します）。
