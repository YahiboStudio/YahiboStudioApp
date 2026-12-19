// Yahibo Studio のサイトの住所（Web 版・Portal・Media Browser はここ 1 か所で決める。最後の / はつけない）
// 住所を変えるときは、ここと次の場所を一緒に変える（2026-12 に yahibostudio.pages.dev から yahibostudio.com にした）：
// - src-tauri/src/lib.rs の site!()（デスクトップ版）
// - src/scenario/desktop.js の SITE（読み込まれるだけのスクリプトなので、ここを使えない）
// - サイトのリポジトリ（YahiboStudio/YahiboStudio）の scripts/site.mjs。手順はそちらの docs/domain.md
export const SITE = 'https://yahibostudio.com';
