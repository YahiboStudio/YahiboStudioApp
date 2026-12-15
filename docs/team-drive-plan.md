# チームの保存先（管理者の Google ドライブをサーバーが仲立ちする）

## なぜ

学校の生徒は、自分の OneDrive に Yahibo Studio をつなげない（学校の管理者の承認が要る。ドメインが pages.dev のため断られた）。
生徒のパソコンにデスクトップ版も入れられない。そこで、独自のドメインと Microsoft の確認が終わるまでの間、
**学校の制限を受けないパソコン 1 台の Google アカウントの Google ドライブ**を、チームの保存先にする。

- 生徒は、今のログイン（学校の Microsoft アカウント。名前とメールだけ）だけで使う。Google にも OneDrive にもつながない。
- Google ドライブにつなぐのは、管理者が最初の 1 回だけ。そのパソコンをつけておく必要はない。
- サーバーは、Google ドライブの更新の鍵（refresh token）を、暗号にして D1 に置く（チームの保存先の 1 アカウント分だけ）。
- 権限は `drive.file`：サーバーが触れるのは、Yahibo Studio が作ったファイルだけ。

## 仕組み

```
生徒のブラウザ ──(メンバーの確認)── Yahibo のサーバー ──(管理者の鍵)── 管理者の Google ドライブ
```

- 生徒の Matsuko Editor（ブラウザ版）は、Google ドライブの API を直接ではなく、サーバーの中継（`/api/p/{id}/gdr`）に送る。
  サーバーはメンバーかを確かめて、管理者の鍵で Google ドライブに送り、返事をそのまま返す。
- 保存の形（プロジェクトのファイル＋素材のフォルダー）と、素材の使い回しは、今の Google ドライブの保存と同じ（gdrive.ts）。
- 編集中の知らせ（1 人が編集・ほかは見るだけ）は、今のチームの共有（edshares）を使う。

## サーバー（YahiboStudio の functions/api）

- 表 `tstore`（`CREATE TABLE IF NOT EXISTS`）：pj・prov（gd）・owner（つないだ管理者）・email・rt（暗号にした更新の鍵）・at
- 環境変数 `TOKEN_KEY`（Cloudflare Pages の設定。鍵を暗号にする。チャットには書かない）
- `GET /api/p/{id}/tstore`：つながっているか・メール（メンバー）
- `POST /api/p/{id}/tstore` `{ code, verifier }`：Google のログインの code を受け取り、鍵を保存する（管理者）
- `POST /api/p/{id}/tstore` `{ op: 'off' }`：つなぐのをやめる（管理者。Google ドライブのファイルは消さない）
- `/api/p/{id}/gdr?u=…`：Google ドライブの API の中継（メンバー。書き込みは閲覧者以外）
  - 通すのは `/drive/v3/files…` と `/upload/drive/v3/files…`（アップロードの続きの URL を含む）だけ
  - 1 回に送れるのは 5MiB の区切り（Pages の上限より小さい）

## 段階

1. サーバー：`tstore` と中継（済み）
2. Matsuko Editor（ブラウザ版）：保存の画面に「チームの保存先」を足す。gdrive.ts を中継で使えるようにする（済み）
   - gdrive.ts の読み書きを `driveCore(env)` にまとめ、自分の鍵（GD）とチームの中継（ui/teamDrive.ts の TM）で同じ処理を使う
   - 保存・開くの画面の左に「チームの保存先」：Yahibo Studio のプロジェクトのうち、保存先がつながっているもの（`/api/projects` の `store`）と、管理者のもの
   - フォルダーはプロジェクトごとに 1 つ（名前「Yahibo チーム - プロジェクト名」、appProperties の `yteam` で見分ける）
   - 素材はプロジェクトのファイルに入れる形で保存する（差分の保存は使わない）。ロック（`名前.matsuko-lock`）は今までと同じ
   - 管理者は、まだつながっていない保存先で「Google ドライブをつなぐ」を押す（ポップアップで Google にログイン → `POST tstore`）
   - 閲覧者は読み取り専用で開く
3. Portal：一覧・サムネイル・編集中の知らせ（済み）
   - サーバーの `GET /api/edshares` に `tfiles` を足す（古い Portal は使わない項目）。サーバーが、メンバーになっているチームの保存先のフォルダーを読み、`.matsuko` とロック（編集中の人）を返す
   - Portal（Web 版・デスクトップ版）の「チームで共有」に並べる。押すと、ブラウザ版の Matsuko Editor で開く（`?share=<プロジェクト>&cloud=tm&id=<ファイル>`）
   - サムネイルは今の `edthumbs` の表を使う。鍵は `tm:<チームのプロジェクト>.<ファイル>`（メンバーが読み書きできる）
4. 学校のパソコンと生徒のパソコンで確かめる（済み：本物の Google ドライブで、つなぐ・保存・Portal の一覧・開く・上書き保存を確かめた）

## 気をつけること

- 容量は、その Google アカウントの容量（無料は 15GB）。共有には軽くした素材を使う形を考える。
- 生徒の作品が、その Google アカウントに入る。学校の決まりで問題ないかを、先生に確かめる。
- 独自のドメインと Microsoft の確認が終わったら、生徒が自分の OneDrive を使う形に戻せる。
