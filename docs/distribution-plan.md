# 配布の計画（正式版）

2026-12-16 に決めた、正式版の配り方です。リポジトリを分ける計画（`repo-split-plan.md`）と、配布の手順（`release.md`）は、この計画に合わせて直していきます。

## 決めたこと

| 配布先 | 対象 | お金 | 署名 | 更新 |
|---|---|---|---|---|
| Microsoft Store | Windows | 有料（無料体験あり） | Microsoft がする（証明書はいらない） | ストアがする |
| GitHub の Releases | Windows・Linux・Mac | 無料 | Windows：あとで決める（下）、Mac：なし | アプリの自動更新（今の仕組み） |
| Flathub | Linux | 無料 | Flathub がする | Flatpak がする |
| Snap Store | Linux | 無料 | Snap Store がする | snap がする |

- **機能はどこでも同じ。** ストア版は、インストールの手軽さ・自動更新・開発の応援のために買ってもらう（Krita などと同じ形）。
- **ソースは公開し、ビルド済みのアプリも GitHub で無料で配る。** ライセンスは今の Apache-2.0 のまま。
- **Mac 版は、資金が集まるまで署名なし・GitHub だけ。** Apple Developer Program（年額）に入ったら、署名と公証を足す（`release.md` の Secrets を入れるだけで、ビルドは対応している）。
- **形は Adobe の Creative Cloud のように**：Yahibo Studio Portal が入口で、そこから各アプリ（Matsuko Editor・Scenario Writer・Media Browser）を開く。

## Creative Cloud の形

| | ストア版 | GitHub 版・Linux |
|---|---|---|
| 入れるもの | 「Yahibo Studio」1 つ（Portal と全部のアプリが 1 つのパッケージに入る） | アプリごとのインストーラー |
| スタートメニュー | アプリごとの項目（MSIX は 1 つのパッケージに複数のアプリを入れられる） | アプリごと |
| Portal からほかのアプリを開く | 同じパッケージの中のアプリを開く | 入っているアプリを探して開く。なければダウンロードのページを開く |
| 買う・体験 | パッケージ全体を 1 回買う。無料体験もパッケージ全体 | なし |

- Microsoft Store の決まりで、ストアのアプリが別のプログラムをダウンロードして入れることはできない。そのため、ストア版は全部を 1 つのパッケージに入れる。
- Flathub・Snap Store は、アプリごとにするか、1 つにまとめるかを、あとで決める（まずは 1 つにまとめた形が作りやすい）。

## ストア版で作るもの

- **MSIX のパッケージ**：Tauri のビルドから MSIX を作る（ストアの「Win32 のアプリ（MSIX）」として出す）。
- **自動更新を止める**：ストア版では、アプリの自動更新（`latest.json`）を使わない。ストアが更新する。ビルドの印（例：`YAHIBO_CHANNEL=store`）で切り替える。
- **無料体験**：ストアの「期間限定の体験版」を使う。アプリの中では、ストアのライセンス（`Windows.Services.Store`）を見て、体験が終わったら買う画面を出す。体験中か・買ったかは、ストアが管理する（サーバーのデータには入れない）。
- **ストアに出す準備**：Microsoft のパートナーセンターの開発者アカウント（個人は無料）、アプリの名前の予約、プライバシーポリシーの URL（サイトの `/privacy/`）、年齢の区分、スクリーンショット（`guide-shots.mjs` の画像が使える）。
- **データ**：ストア版と GitHub 版は、同じ Yahibo アカウント・同じサーバー（D1・Yjs）を使う。ストア版のために、サーバーのデータの形は変えない。
- **識別子**：GitHub 版の `jp.yahibo.matsuko-editor` はそのまま。ストア版は、パートナーセンターで決まるパッケージの名前を使う。設定の場所が分かれるので、GitHub 版からストア版に移る人のために、プロジェクトの「書き出し・読み込み」で移せることを使い方に書く。

## GitHub 版（無料）

- 今の `editor.yml` のビルドを続ける。Releases に置くもの：Windows の setup.exe、Mac の dmg（Apple シリコン・Intel）、Linux の deb・AppImage、自動更新のファイル。
- **Windows の署名**：SignPath Foundation（OSS 向けの無料の署名）は、有料でも売っているソフトを対象にするかを、**先に問い合わせる**。使えないときは、署名なしで配る（SmartScreen の「詳細情報」→「実行」を使い方に書く）か、Azure Artifact Signing などの安い署名を使う。
- **Mac（署名なし）**：Apple シリコンでは、署名がないと開けないので、少なくとも ad-hoc の署名（`signingIdentity: "-"`）をする。初めて開くときの手順（右クリック →「開く」、または「システム設定」→「プライバシーとセキュリティ」→「このまま開く」）を、使い方とダウンロードのページに書く。

## Linux（Flathub・Snap Store）

- **Flathub**：Flathub のリポジトリに、マニフェスト（`jp.yahibo.….yml`）を出す。Flathub はソースからビルドするので、Rust・npm の依存を、ネットにつながずに取れる形（`cargo-sources.json`・`node-sources.json`）にする。ffmpeg は Flatpak の拡張（`org.freedesktop.Platform.ffmpeg-full`）を使う。
- **Snap Store**：`snap/snapcraft.yaml` を作り、GitHub Actions でビルドして出す。
- どちらも、アプリの自動更新を止める（ストアがする）。ファイル・ネット・音の使い方を、サンドボックスの許可に書く（ファイルは、選んだものだけ読む形にできるか確かめる）。
- AppImage・deb は、今までどおり GitHub に置く。

## 公開のリポジトリとして整えること

どちらのリポジトリも、もう公開している。正式版に向けて、次を整える。

1. **README**：MatsukoEditor にはない。サイトのリポジトリの README は、作業の手順が中心。それぞれ、何のソフトか・ダウンロード（ストア・GitHub・Flathub・Snap）・ビルドのしかた・ライセンスを書く。
2. **ライセンスの周り**：
   - 同梱物のライセンスの一覧（ffmpeg・DeepFilterNet・whisper のモデル・フォントなど）。ストア・Flathub・SignPath のどれにも要る。
   - 名前とロゴの扱い（`TRADEMARKS.md`）：ソースは自由に使えるが、「Yahibo Studio」「Matsuko Editor」の名前とロゴを使って配り直すことは断る、と書く（ほかの人が同じ名前でストアに出すのを防ぐ）。
3. **参加のための文書**：`CONTRIBUTING.md`（不具合の報告・提案のしかた）、`SECURITY.md`（弱点の知らせ方）、Issue のテンプレート。
4. **作業用の書き置きを整理する**：
   - `CLAUDE.md` に、前のセッションのリポジトリや、claude.ai のアーティファクトの URL が書かれている。公開してよいかを確かめ、要らないものは削除する。
   - 前のリリースノート（`docs/release-notes/v0.1.0.md` など）の中の、作業用のリンク。
   - `docs/` の計画書は、公開しても困らないかを見直す（内部のメモは、公開しない場所に移すかを決める）。
5. **秘密の値が入っていないかを、履歴まで調べる**（gitleaks など）。今のファイルには見つかっていない。`_config.js` のクライアント ID は、公開してよい値。
6. **リポジトリの設定**：説明文・トピック・サイトの URL、main の保護（直接の push を、自分だけにする）、Releases の説明。

## 段階

| 段階 | 内容 |
|---|---|
| D1 | 公開のリポジトリを整える（上の 1〜6） |
| D2 | Mac の ad-hoc の署名と、署名なしで開く手順の案内 |
| D3 | ストア版：MSIX のビルド・自動更新の切り替え・パートナーセンターの登録 |
| D4 | ストア版：無料体験と買う画面。ストアに出す |
| D5 | Linux：Snap Store（GitHub Actions で作れるので先） |
| D6 | Linux：Flathub（ソースからのビルドの形を整えて、申し込む） |
| D7 | GitHub 版の Windows の署名（SignPath に問い合わせた結果で決める） |

リポジトリを分ける計画（`repo-split-plan.md`）は、D3 のストア版のパッケージの形（全部を 1 つに入れる）と合わせて進める。

## 気をつけること

- **今の利用者を困らせない**：GitHub 版の自動更新・設定の場所・識別子は変えない。サーバーのデータ（D1・Yjs・API の形）は変えない。
- **ストアの決まり**：アプリの中で、ストアを通さずにお金を払わせる（寄付のリンクなど）ときは、ストアの決まりを確かめる。GitHub 版には、寄付のリンクを置いてよい。
- 決まっていないこと：ストア版の値段と体験の期間、Flathub・Snap をアプリごとにするか、Windows の GitHub 版の署名。
