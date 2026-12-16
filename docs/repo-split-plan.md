# リポジトリを分ける計画（Yahibo Studio の組織へ）

> 正式版の配り方（Microsoft Store・GitHub・Flathub・Snap Store、Creative Cloud の形）は `distribution-plan.md`。この計画は、それに合わせて進める。

## なぜ

- Matsuko Editor は、Yahibo Studio のアプリの 1 つ。今は Portal・Scenario Writer・Media Browser も、MatsukoEditor のリポジトリと 1 つのインストーラーに入っている。
- 正式版から、アプリごとに独立したリポジトリで配布する。
- 正式版に合わせて、Windows 版を SignPath Foundation（OSS 向けの無料のコード署名）で署名する。SignPath はリポジトリ（プロジェクト）ごとに登録するので、**分けてから申し込む**。

## 組織とリポジトリ

GitHub の組織「Yahibo Studio」（名前は作ったものに合わせる）にまとめる。

| リポジトリ | 中身 | 配布 |
|---|---|---|
| サイト（今の YahiboStudio） | サイト・サーバー（functions・collab）・使い方のページ | Cloudflare Pages |
| Portal | Yahibo Studio Portal（ブラウザ版・デスクトップ版） | インストーラー |
| MatsukoEditor | Matsuko Editor と、付属の Media Browser。音声エンジン（crates） | インストーラー |
| ScenarioWriter | Scenario Writer（ブラウザ版・デスクトップ版） | インストーラー |
| 共通の部品（shared） | 各アプリで共通に使うもの（下） | 各アプリから読み込む |

- Lite（台本も書ける個人向けの Matsuko Editor。docs/media-browser-plan.md）は、MatsukoEditor のリポジトリの中で作る。
- Media Browser は Matsuko Editor の付属ソフトウエア。同じリポジトリ・同じインストーラーに入れる。
- 今のリポジトリは、組織へ**移す**（transfer）。GitHub が古い URL から転送するので、入っている古い版の自動更新も届く。念のため、古い場所の Release にも、しばらく `latest.json` を置く。

## 共通の部品

今は MatsukoEditor の中にある。切り出して、各アプリから読み込む。

- 画面（TypeScript）：ログイン（Yahibo アカウント）・クラウド（OneDrive・Google ドライブ・チームの保存先）・保存の画面・タイトルバー・アイコン・テーマ・`<select>` の見た目
- デスクトップ（Rust）：クラウドの API（cloud.rs・gdapi.rs）・自動更新・窓とタイトルバー・設定の場所・ログインの受け渡し
- 読み込み方：npm は git の依存（タグを指定）、Rust は git の依存（タグを指定）。版を上げるときは、各アプリで依存のタグを上げる。

## アプリどうしのつなぎ方

- 今は 1 つのプログラムが、起動のしかたで 4 つのアプリになる（apps.rs の `Kind`）。分けたあとは、アプリごとに別のプログラムになる。
- Portal からほかのアプリを開く：入っているアプリを探して起動する（Windows はレジストリ、Mac は `/Applications`、Linux は決まった場所）。入っていないときは、ダウンロードのページを開く。
- アプリどうしでファイルやプロジェクトを渡す：URL スキーム（例：`yahibo-editor://open?…`）にする。
- ログイン・クラウドのつながりは、共通の設定の場所（`Yahibo Studio/`）に置き、どのアプリからも使う。

## 今の利用者の移し方

- 今のインストーラー（全部入り）を入れている人は、次の版で「Matsuko Editor」だけになる。
- その版で、初めて起動したときに、Portal・Scenario Writer を別に入れる案内を出す（ダウンロードのページを開く）。
- 設定・プロジェクト・ログインは、共通の設定の場所へ移す。前の場所は消さずに残す。
- Windows の識別子（`jp.yahibo.matsuko-editor`）は、Matsuko Editor でそのまま使う。Portal・Scenario Writer は新しい識別子にする。

## 署名（Windows・SignPath Foundation）

- 申し込みは、組織として 1 回で、複数のリポジトリ（Portal・MatsukoEditor・ScenarioWriter）をまとめて登録できるかを、先に問い合わせる。
- 用意するもの：
  - 同梱物のライセンスの一覧（ffmpeg・DeepFilterNet・whisper のモデルなど）
  - サイトの「コード署名の方針（Code signing policy）」のページ
  - GitHub・SignPath の 2 段階認証
- ビルドの流れ：
  1. プログラム（アプリ本体・同梱のプログラム）を作る
  2. SignPath で署名する
  3. 署名済みのものでインストーラーを作る
  4. インストーラーを SignPath で署名する
  5. 自動更新の署名（`latest.json`）を作る
- 発行元は「SignPath Foundation」になる。

## 段階

1. 組織を作る（ユーザー）。今のリポジトリ（MatsukoEditor・サイト）を組織へ移す。MatsukoEditorLite（ブラウザ版に仮で付けた名前のサイト）はもう使わないので、移さない。
2. 共通の部品を、今のリポジトリの中でフォルダーに分ける（まだ 1 つのリポジトリのまま。動きは変えない）。
3. 共通の部品のリポジトリを作り、MatsukoEditor から読み込む形にする。
4. Portal・Scenario Writer のリポジトリを作り、ビルドと配布を分ける。Portal からの起動を、別のプログラムを探す形にする。
5. 今の利用者の移し方（案内・設定の移動）を入れ、全部入りの最後の版を配布する。
6. 同梱物のライセンスの一覧と、署名の方針のページを用意し、SignPath に申し込む。
7. 通ったら、各リポジトリのビルドを SignPath の形にする。正式版を署名つきで配布する。

## 気をつけること

- 移しているあいだも、ブラウザ版（サイト）は止めない。サイトの同期（sync.yml）が読むリポジトリの場所を、移すたびに直す。
- Scenario Writer のプロジェクト（D1・Yjs・ブラウザの保存）には触らない。動くのは、プログラムの置き場所だけ。
- CLAUDE.md の「リポジトリ」と、push・同期の手順を、移すたびに直す。
