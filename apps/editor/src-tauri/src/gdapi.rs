//! デスクトップ版の Matsuko Editor：Google ドライブに API で保存する・開く（docs/cloud-sync-plan.md の段階 3）
//!
//! - ブラウザ版と同じ「Matsuko Editor」フォルダー・同じプロジェクトファイル（.matsuko）・同じロックを使う
//!   （一覧・ロック・版の確認は画面の gdrive.ts。ここは大きなファイルの送り・受けだけ）
//! - プロジェクトファイルは、いったん PC の写し（アプリのキャッシュの gdrive/）に作ってから送る。開くときも写しに受けてから取り出す
//! - 鍵（アクセストークン）は画面から毎回受け取り、ここには残さない

use serde_json::{json, Value};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};

const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3/files";
const FILES: &str = "https://www.googleapis.com/drive/v3/files/";
const GRAPH: &str = "https://graph.microsoft.com/v1.0";
/// OneDrive に 1 回に送る大きさ（320 KiB の倍数）
const OD_CHUNK: u64 = 320 * 1024 * 32;
/// 1 回に送る大きさ（256 KiB の倍数）
const CHUNK: u64 = 256 * 1024 * 32;
/// チームの保存先へ 1 回に送る大きさ（中継は回数に上限があるので、大きくする）
const TM_CHUNK: u64 = 256 * 1024 * 80;

fn client() -> Result<reqwest::Client, String> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder()
        .user_agent("MatsukoEditor")
        .build()
        .map_err(|e| e.to_string())
}

/// 写しの場所（アプリのキャッシュの gdrive/）
fn mirror_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("gdrive");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

/// 写しを置くフォルダー。チームの保存先（pv が tm:<チーム>）は、同じ名前のファイルが混ざらないように、チームごとに分ける
fn mirror_for(app: &AppHandle, pv: &str) -> Result<PathBuf, String> {
    let d = mirror_dir(app)?;
    let Some(pj) = pv.strip_prefix("tm:") else {
        return Ok(d);
    };
    if !pj_ok(pj) {
        return Err("チームの ID が正しくありません".into());
    }
    let d = d.join(format!("tm-{pj}"));
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

/// 作業用のフォルダーと結び付いたファイルが、クラウドの写しなら、その名前（Matsuko Editor の「プロジェクト」の一覧で、クラウドのものと見分ける）
pub fn mirror_name(app: &AppHandle, file: &Path) -> Option<String> {
    let d = app.path().app_cache_dir().ok()?.join("gdrive");
    under(&d, file).then(|| file.file_name().map(|n| n.to_string_lossy().into_owned()))?
}

fn pj_ok(pj: &str) -> bool {
    !pj.is_empty()
        && pj.len() <= 40
        && pj
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// ファイルの名前に使えない文字を「_」にする。.matsuko で終わる名前にする
pub fn safe_name(name: &str) -> String {
    let base: String = name
        .chars()
        .map(|c| {
            if "\\/:*?\"<>|".contains(c) || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let base = base.trim().trim_matches('.').to_string();
    let base = if base.is_empty() {
        "project".to_string()
    } else {
        base
    };
    if base.to_lowercase().ends_with(".matsuko") {
        base
    } else {
        format!("{base}.matsuko")
    }
}

fn in_mirror(app: &AppHandle, p: &Path) -> Result<(), String> {
    if under(&mirror_dir(app)?, p) {
        Ok(())
    } else {
        Err("写しの場所のファイルではありません".into())
    }
}
/// 写しの場所（d）のすぐ下か、チームごとのフォルダー（tm-<チーム>）のすぐ下のファイルか
fn under(d: &Path, p: &Path) -> bool {
    let Some(x) = p.parent() else { return false };
    x == d
        || (x.parent() == Some(d)
            && x.file_name()
                .and_then(|n| n.to_str())
                .and_then(|n| n.strip_prefix("tm-"))
                .is_some_and(pj_ok))
}

/// 送ってよいファイル（写しの場所、またはプロジェクトで使っている素材）
fn upload_ok(app: &AppHandle, p: &Path) -> Result<(), String> {
    if in_mirror(app, p).is_ok() || crate::state::state(app).served(p) {
        Ok(())
    } else {
        Err("このファイルは送れません".into())
    }
}

fn id_ok(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 200
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// 画面から：クラウドに書き出す画像・動画・音声を、送る前に置く場所（写しの場所。名前の使えない文字は「_」にする）
#[tauri::command]
pub fn export_cloud_path(app: AppHandle, name: String) -> Result<String, String> {
    let base: String = name
        .chars()
        .map(|c| {
            if "\\/:*?\"<>|".contains(c) || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let base = base.trim().trim_start_matches('.').to_string();
    let p = mirror_dir(&app)?.join(&base);
    if base.is_empty() || !crate::files::export_ext_ok(&p) {
        return Err("この形式は書き出せません".into());
    }
    Ok(p.to_string_lossy().into_owned())
}

/// 画面から：そのファイルの写しの場所（pv：チームの保存先は tm:<チーム>）
#[tauri::command]
pub fn gd_path(app: AppHandle, name: String, pv: Option<String>) -> Result<String, String> {
    Ok(mirror_for(&app, pv.as_deref().unwrap_or(""))?
        .join(safe_name(&name))
        .to_string_lossy()
        .into_owned())
}

fn progress(app: &AppHandle, d: u64, t: u64) {
    let _ = app.emit_to("main", "gd-progress", json!({ "d": d, "t": t }));
}

async fn fail(r: reqwest::Response) -> String {
    let st = r.status();
    if st.as_u16() == 401 {
        return "LOGIN".into();
    }
    let j: Value = r.json().await.unwrap_or(Value::Null);
    // サイトの中継のエラーは { error: "…" }、Google のエラーは { error: { message } }
    j.pointer("/error/message")
        .or_else(|| j.get("error"))
        .and_then(|m| m.as_str())
        .map(|m| m.to_string())
        .unwrap_or_else(|| format!("HTTP {}", st.as_u16()))
}

/// 画面から：写しのファイルを Google ドライブに送る（再開できるアップロード）。
/// id があればそのファイルを新しい版にし、なければ parent の中に name で作る。返すのは {id, name, version}
/// tm：チームの保存先のとき、チームの ID（サイトの中継に送る。pid はメンバーの ID、at は合い言葉）
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn gd_upload(
    app: AppHandle,
    at: String,
    path: String,
    id: Option<String>,
    parent: Option<String>,
    name: String,
    tm: Option<String>,
    pid: Option<String>,
) -> Result<Value, String> {
    let p = PathBuf::from(&path);
    upload_ok(&app, &p)?;
    let team = match tm {
        None => None,
        Some(pj) if pj_ok(&pj) => Some((pj, pid.ok_or("Yahibo Studio にログインしてください")?)),
        Some(_) => return Err("チームの ID が正しくありません".into()),
    };
    let total = std::fs::metadata(&p).map_err(|e| e.to_string())?.len();
    let c = client()?;
    let (url, method, meta) = match id.as_deref() {
        Some(i) if id_ok(i) => (
            format!("{UPLOAD}/{i}?uploadType=resumable&fields=id,name,version"),
            reqwest::Method::PATCH,
            json!({}),
        ),
        Some(_) => return Err("ファイルの ID が正しくありません".into()),
        None => {
            let par = parent
                .filter(|x| id_ok(x))
                .ok_or("保存先のフォルダーがありません")?;
            (
                format!("{UPLOAD}?uploadType=resumable&fields=id,name,version"),
                reqwest::Method::POST,
                json!({ "name": name, "parents": [par] }),
            )
        }
    };
    let r = c.request(
        method,
        match &team {
            Some((pj, _)) => relay_url(pj, url.trim_start_matches(GOOGLE)),
            None => url.clone(),
        },
    );
    let r = match &team {
        Some((_, pid)) => r.header("x-pid", pid).header("x-tok", &at),
        None => r.bearer_auth(&at),
    };
    let r = r
        .header("content-type", "application/json; charset=UTF-8")
        .header("X-Upload-Content-Type", "application/octet-stream")
        .header("X-Upload-Content-Length", total.to_string())
        .body(meta.to_string())
        .send()
        .await
        .map_err(|e| format!("送信できませんでした：{e}"))?;
    if !r.status().is_success() {
        return Err(fail(r).await);
    }
    let loc = r
        .headers()
        .get(if team.is_some() {
            "x-gdr-location"
        } else {
            "location"
        })
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
        .ok_or("アップロードを始められませんでした")?;
    let loc = match &team {
        Some((pj, _)) if loc.starts_with("/upload/drive/v3/files") => relay_url(pj, &loc),
        None if loc.starts_with("https://www.googleapis.com/") => loc,
        _ => return Err("アップロードの場所が正しくありません".into()),
    };
    let mut f = std::fs::File::open(&p).map_err(|e| e.to_string())?;
    let mut off = 0u64;
    let mut bad = 0u32;
    loop {
        progress(&app, off, total);
        let end = (off + if team.is_some() { TM_CHUNK } else { CHUNK }).min(total);
        let mut buf = vec![0u8; (end - off) as usize];
        f.seek(SeekFrom::Start(off)).map_err(|e| e.to_string())?;
        f.read_exact(&mut buf).map_err(|e| e.to_string())?;
        let range = if total == 0 {
            "bytes */0".to_string()
        } else {
            format!("bytes {off}-{}/{total}", end - 1)
        };
        let head = |range: String| {
            let q = c.put(&loc).header("Content-Range", range);
            match &team {
                Some((_, pid)) => q
                    .header("x-pid", pid)
                    .header("x-tok", &at)
                    .header("content-type", "application/octet-stream"),
                None => q,
            }
        };
        let mut r = head(range).body(buf).send().await;
        // 途切れたら、どこまで届いたかを聞いて続きから（ui 側の core/upSend.ts と同じ）
        let mut asked = false;
        while cut(&r) {
            bad += 1;
            if bad > TRIES || total == 0 {
                break;
            }
            pause(bad).await;
            asked = true;
            r = head(format!("bytes */{total}"))
                .header("Content-Length", "0")
                .send()
                .await;
        }
        let r = r.map_err(|e| format!("送信が中断されました：{e}"))?;
        let st = r.status().as_u16();
        if st == 308 && asked {
            off = r
                .headers()
                .get("range")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.rsplit('-').next())
                .and_then(|n| n.parse::<u64>().ok())
                .map(|n| n + 1)
                .unwrap_or(0);
            continue;
        }
        if st == 308 {
            bad = 0;
            off = r
                .headers()
                .get("range")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.rsplit('-').next())
                .and_then(|n| n.parse::<u64>().ok())
                .map(|n| n + 1)
                .unwrap_or(end);
            continue;
        }
        if !r.status().is_success() {
            return Err(fail(r).await);
        }
        progress(&app, total, total);
        return r.json::<Value>().await.map_err(|e| e.to_string());
    }
}

/// 画面から：Google ドライブのファイルを写しに受ける（cloud_download の Google ドライブ）
#[tauri::command]
pub async fn gd_download(
    app: AppHandle,
    at: String,
    id: String,
    name: String,
) -> Result<String, String> {
    cloud_download(app, "gd".into(), at, id, None, name, None).await
}

/// 続けて失敗してよい回数（1 回でも進めば数え直す）
const TRIES: u32 = 6;
/// 通信が途切れたか、相手が一時的に受け取れないか
fn cut(r: &Result<reqwest::Response, reqwest::Error>) -> bool {
    match r {
        Ok(x) => matches!(x.status().as_u16(), 408 | 429 | 500..=599),
        Err(_) => true,
    }
}
/// 待つ秒数：1・2・4…（長くて 30 秒）
fn wait_s(bad: u32) -> u64 {
    (1u64 << (bad.max(1) - 1).min(5)).min(30)
}
async fn pause(bad: u32) {
    let s = wait_s(bad);
    let _ = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(std::time::Duration::from_secs(s))
    })
    .await;
}
/// OneDrive の返事から、次に送る位置
fn od_next(j: &Value) -> Option<u64> {
    j["nextExpectedRanges"][0]
        .as_str()?
        .split('-')
        .next()?
        .parse()
        .ok()
}

const GOOGLE: &str = "https://www.googleapis.com";
/// サイトの中継のアドレス（path は /upload/drive/v3/files…）
fn relay_url(pj: &str, path: &str) -> String {
    let u: String = path
        .bytes()
        .map(|b| match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect();
    format!("{}api/p/{pj}/gdr?u={u}", crate::apps::SITE)
}

/// 受け取るアドレス（gd：Google ドライブ、od：OneDrive）
fn src_url(pv: &str, id: &str, drive: Option<&str>) -> Result<String, String> {
    if !item_ok(id) {
        return Err("ファイルの ID が正しくありません".into());
    }
    if let Some(pj) = pv.strip_prefix("tm:") {
        if !pj_ok(pj) || !id_ok(id) {
            return Err("ファイルの ID が正しくありません".into());
        }
        // u＝/drive/v3/files/<ID>?alt=media
        return Ok(format!(
            "{}api/p/{pj}/gdr?u=%2Fdrive%2Fv3%2Ffiles%2F{id}%3Falt%3Dmedia",
            crate::apps::SITE
        ));
    }
    match pv {
        "gd" if id_ok(id) => Ok(format!("{FILES}{id}?alt=media")),
        "od" => match drive {
            Some(d) if item_ok(d) => Ok(format!("{GRAPH}/drives/{d}/items/{id}/content")),
            Some(_) => Err("ドライブの ID が正しくありません".into()),
            None => Ok(format!("{GRAPH}/me/drive/items/{id}/content")),
        },
        _ => Err("ファイルの ID が正しくありません".into()),
    }
}

/// OneDrive の ID（「!」「.」も使う）
fn item_ok(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 200
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_!.".contains(c))
}

/// 画面から：クラウドのファイルを写しに受ける。受けた場所を返す。
/// 前に受けた写し（同じ名前）があれば、中の素材のうち同じもの（名前・CRC・大きさが同じ）は写しから使い、残りだけ受ける
#[tauri::command]
pub async fn cloud_download(
    app: AppHandle,
    pv: String,
    at: String,
    id: String,
    drive: Option<String>,
    name: String,
    pid: Option<String>,
) -> Result<String, String> {
    let url = src_url(&pv, &id, drive.as_deref())?;
    // 合い言葉は、チームの保存先のときだけサイトへ送る
    let pid = pid.filter(|_| pv.starts_with("tm:"));
    if pv.starts_with("tm:") && pid.is_none() {
        return Err("Yahibo Studio にログインしてください".into());
    }
    let dest = mirror_for(&app, &pv)?.join(safe_name(&name));
    let part = dest.with_extension("matsuko.part");
    let c = client()?;
    let src = Src { c, url, at, pid };
    let mut prog = Prog {
        app: Some(&app),
        done: 0,
        total: 0,
        last: std::time::Instant::now(),
    };
    let ok = if dest.exists() {
        delta(&src, &dest, &part, &mut prog).await?
    } else {
        false
    };
    if !ok {
        whole(&src, &part, &mut prog).await?;
    }
    std::fs::rename(&part, &dest).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

struct Src {
    c: reqwest::Client,
    url: String,
    at: String,
    /// チームの保存先（サイトの中継）：メンバーの ID。at は合い言葉
    pid: Option<String>,
}
struct Prog<'a> {
    app: Option<&'a AppHandle>,
    done: u64,
    total: u64,
    last: std::time::Instant,
}
impl Prog<'_> {
    fn add(&mut self, n: u64) {
        self.done += n;
        if self.last.elapsed().as_millis() > 150 {
            self.last = std::time::Instant::now();
            if let Some(a) = self.app {
                progress(a, self.done, self.total);
            }
        }
    }
}

impl Src {
    async fn get(&self, range: Option<(u64, u64)>) -> Result<reqwest::Response, String> {
        let q = self.c.get(&self.url);
        let mut q = match &self.pid {
            Some(p) => q.header("x-pid", p).header("x-tok", &self.at),
            None => q.bearer_auth(&self.at),
        };
        if let Some((a, b)) = range {
            q = q.header("Range", format!("bytes={a}-{}", b - 1));
        }
        let r = q
            .send()
            .await
            .map_err(|e| format!("受け取れませんでした：{e}"))?;
        if !r.status().is_success() {
            return Err(fail(r).await);
        }
        Ok(r)
    }
    /// [a, b) を受ける（範囲で読めなければ Err("NORANGE")）
    async fn bytes(&self, a: u64, b: u64) -> Result<Vec<u8>, String> {
        let r = self.get(Some((a, b))).await?;
        if r.status().as_u16() != 206 {
            return Err("NORANGE".into());
        }
        let v = r.bytes().await.map_err(|e| e.to_string())?;
        if v.len() as u64 != b - a {
            return Err("NORANGE".into());
        }
        Ok(v.to_vec())
    }
    /// [a, b) を受けて f に書き足す
    async fn copy_to(
        &self,
        a: u64,
        b: u64,
        f: &mut std::fs::File,
        p: &mut Prog<'_>,
    ) -> Result<(), String> {
        if b <= a {
            return Ok(());
        }
        let mut r = self.get(Some((a, b))).await?;
        if r.status().as_u16() != 206 {
            return Err("NORANGE".into());
        }
        let mut got = 0u64;
        while let Some(ch) = r
            .chunk()
            .await
            .map_err(|e| format!("受信が中断されました：{e}"))?
        {
            f.write_all(&ch).map_err(|e| e.to_string())?;
            got += ch.len() as u64;
            p.add(ch.len() as u64);
        }
        if got != b - a {
            return Err("受信が中断されました".into());
        }
        Ok(())
    }
}

/// 丸ごと受ける
async fn whole(src: &Src, part: &Path, p: &mut Prog<'_>) -> Result<(), String> {
    let mut r = src.get(None).await?;
    p.total = r.content_length().unwrap_or(0);
    p.done = 0;
    let mut f = std::fs::File::create(part).map_err(|e| e.to_string())?;
    while let Some(ch) = r
        .chunk()
        .await
        .map_err(|e| format!("受信が中断されました：{e}"))?
    {
        f.write_all(&ch).map_err(|e| e.to_string())?;
        p.add(ch.len() as u64);
    }
    f.flush().map_err(|e| e.to_string())?;
    Ok(())
}

/// クラウドの素材を PC に置く（素材パネル用）。前に置いたものがあれば使い回す
#[tauri::command]
pub async fn cloud_media_get(
    app: AppHandle,
    pv: String,
    at: String,
    id: String,
    drive: Option<String>,
    name: String,
    pid: Option<String>,
) -> Result<String, String> {
    let url = src_url(&pv, &id, drive.as_deref())?;
    // 合い言葉は、チームの保存先のときだけサイトへ送る
    let pid = pid.filter(|_| pv.starts_with("tm:"));
    if pv.starts_with("tm:") && pid.is_none() {
        return Err("Yahibo Studio にログインしてください".into());
    }
    let d = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("cloudmedia");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let dest = d.join(media_name(&id, &name));
    if !dest.exists() {
        let part = d.join(format!("{}.part", media_name(&id, &name)));
        let src = Src {
            c: client()?,
            url,
            at,
            pid,
        };
        let mut prog = Prog {
            app: Some(&app),
            done: 0,
            total: 0,
            last: std::time::Instant::now(),
        };
        whole(&src, &part, &mut prog).await?;
        std::fs::rename(&part, &dest).map_err(|e| e.to_string())?;
    }
    crate::state::state(&app).allow(&app, &dest);
    Ok(dest.to_string_lossy().into_owned())
}

/// 素材を置くときの名前（ID と名前。拡張子は残す）
pub fn media_name(id: &str, name: &str) -> String {
    let clean = |s: &str| -> String {
        s.chars()
            .map(|c| {
                if "\\/:*?\"<>|".contains(c) || c.is_control() {
                    '_'
                } else {
                    c
                }
            })
            .collect()
    };
    let n: String = clean(name).chars().take(80).collect();
    let n = n.trim().trim_matches('.');
    let id: String = clean(id).chars().take(40).collect();
    format!("{id}_{}", if n.is_empty() { "media" } else { n })
}

/// zip の中のファイル（目次から）
#[derive(Debug, Clone, PartialEq)]
pub struct Ent {
    pub name: Vec<u8>,
    pub crc: u32,
    pub size: u64,
    pub lo: u64,
    pub method: u16,
}

fn u16_at(b: &[u8], o: usize) -> u64 {
    u16::from_le_bytes([b[o], b[o + 1]]) as u64
}
fn u32_at(b: &[u8], o: usize) -> u64 {
    u32::from_le_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]]) as u64
}
fn u64_at(b: &[u8], o: usize) -> u64 {
    let mut a = [0u8; 8];
    a.copy_from_slice(&b[o..o + 8]);
    u64::from_le_bytes(a)
}

/// 終わりの部分（tail）から、目次の数・大きさ・場所を読む。ZIP64 なら「ZIP64 の終わり」の場所も返す
pub fn eocd(tail: &[u8]) -> Option<(u64, u64, u64, Option<u64>)> {
    if tail.len() < 22 {
        return None;
    }
    let e = (0..=tail.len() - 22)
        .rev()
        .find(|&i| u32_at(tail, i) == 0x0605_4b50)?;
    let (n, cs, co) = (
        u16_at(tail, e + 10),
        u32_at(tail, e + 12),
        u32_at(tail, e + 16),
    );
    let z64 = if e >= 20 && u32_at(tail, e - 20) == 0x0706_4b50 {
        Some(u64_at(tail, e - 12))
    } else {
        None
    };
    Some((n, cs, co, z64))
}

/// 目次を読む
pub fn central(cd: &[u8], n: u64) -> Result<Vec<Ent>, String> {
    const FF: u64 = 0xffff_ffff;
    let (mut p, mut out) = (0usize, Vec::new());
    for _ in 0..n {
        if p + 46 > cd.len() || u32_at(cd, p) != 0x0201_4b50 {
            return Err("ファイルが壊れています".into());
        }
        let method = u16_at(cd, p + 10) as u16;
        let crc = u32_at(cd, p + 16) as u32;
        let (mut size, usize_, mut lo) =
            (u32_at(cd, p + 20), u32_at(cd, p + 24), u32_at(cd, p + 42));
        let (nl, xl, cl) = (
            u16_at(cd, p + 28) as usize,
            u16_at(cd, p + 30) as usize,
            u16_at(cd, p + 32) as usize,
        );
        if p + 46 + nl + xl > cd.len() {
            return Err("ファイルが壊れています".into());
        }
        let name = cd[p + 46..p + 46 + nl].to_vec();
        if size == FF || usize_ == FF || lo == FF {
            let (mut x, xe) = (p + 46 + nl, p + 46 + nl + xl);
            while x + 4 <= xe {
                let (id, len) = (u16_at(cd, x), u16_at(cd, x + 2) as usize);
                let mut q = x + 4;
                if id == 1 {
                    if usize_ == FF && q + 8 <= xe {
                        // 元の大きさ（無圧縮なので使わない）
                        q += 8;
                    }
                    if size == FF && q + 8 <= xe {
                        size = u64_at(cd, q);
                        q += 8;
                    }
                    if lo == FF && q + 8 <= xe {
                        lo = u64_at(cd, q);
                    }
                    break;
                }
                x += 4 + len;
            }
        }
        out.push(Ent {
            name,
            crc,
            size,
            lo,
            method,
        });
        p += 46 + nl + xl + cl;
    }
    Ok(out)
}

/// PC のファイルの目次
fn local_central(f: &mut std::fs::File) -> Result<Vec<Ent>, String> {
    let total = f.metadata().map_err(|e| e.to_string())?.len();
    let tl = total.min(65557 + 76);
    let tail = read_at(f, total - tl, tl)?;
    let (mut n, mut cs, mut co, z64) = eocd(&tail).ok_or("目次がありません")?;
    if let Some(zo) = z64 {
        let b = read_at(f, zo, 56)?;
        if u32_at(&b, 0) == 0x0606_4b50 {
            n = u64_at(&b, 32);
            cs = u64_at(&b, 40);
            co = u64_at(&b, 48);
        }
    }
    let cd = read_at(f, co, cs)?;
    central(&cd, n)
}
fn read_at(f: &mut std::fs::File, o: u64, n: u64) -> Result<Vec<u8>, String> {
    f.seek(SeekFrom::Start(o)).map_err(|e| e.to_string())?;
    let mut b = vec![0u8; n as usize];
    f.read_exact(&mut b).map_err(|e| e.to_string())?;
    Ok(b)
}
/// 中身の始まり（ローカルヘッダーのあと）
fn data_at(f: &mut std::fs::File, lo: u64) -> Result<u64, String> {
    let h = read_at(f, lo, 30)?;
    if u32_at(&h, 0) != 0x0403_4b50 {
        return Err("ファイルが壊れています".into());
    }
    Ok(lo + 30 + u16_at(&h, 26) + u16_at(&h, 28))
}

/// 前の写し（old）を使って、変わったところだけ受ける。使える素材がなければ false（丸ごと受ける）
async fn delta(src: &Src, old: &Path, part: &Path, p: &mut Prog<'_>) -> Result<bool, String> {
    let mut of = match std::fs::File::open(old) {
        Ok(f) => f,
        Err(_) => return Ok(false),
    };
    let olds = match local_central(&mut of) {
        Ok(v) => v,
        Err(_) => return Ok(false),
    };
    // 大きさ：最初の 1 バイトを範囲で読み、Content-Range から
    let r = src.get(Some((0, 1))).await?;
    if r.status().as_u16() != 206 {
        return Ok(false);
    }
    let total = r
        .headers()
        .get("content-range")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.rsplit('/').next())
        .and_then(|n| n.parse::<u64>().ok());
    drop(r);
    let Some(total) = total else { return Ok(false) };
    let tl = total.min(65557 + 76);
    let tail = match src.bytes(total - tl, total).await {
        Ok(v) => v,
        Err(e) if e == "NORANGE" => return Ok(false),
        Err(e) => return Err(e),
    };
    let Some((mut n, mut cs, mut co, z64)) = eocd(&tail) else {
        return Ok(false);
    };
    if let Some(zo) = z64 {
        let b = src.bytes(zo, zo + 56).await?;
        if u32_at(&b, 0) == 0x0606_4b50 {
            n = u64_at(&b, 32);
            cs = u64_at(&b, 40);
            co = u64_at(&b, 48);
        }
    }
    let cd = if co >= total - tl {
        let s = (co - (total - tl)) as usize;
        tail.get(s..s + cs as usize)
            .ok_or("ファイルが壊れています")?
            .to_vec()
    } else {
        src.bytes(co, co + cs).await?
    };
    let mut ents = central(&cd, n)?;
    ents.sort_by_key(|e| e.lo);
    let reuse: Vec<(Ent, u64)> = ents
        .iter()
        .filter_map(|e| {
            olds.iter()
                .find(|o| {
                    o.name == e.name
                        && o.crc == e.crc
                        && o.size == e.size
                        && o.method == e.method
                        && e.size > 0
                })
                .map(|o| (e.clone(), o.lo))
        })
        .collect();
    if reuse.is_empty() {
        return Ok(false);
    }
    p.total = total;
    p.done = 0;
    let mut f = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(true)
        .open(part)
        .map_err(|e| e.to_string())?;
    let mut cur = 0u64;
    for (e, olo) in reuse {
        if e.lo < cur {
            continue;
        }
        // ローカルヘッダー（とそのあと少し）を受け、中身の始まりを読む
        let he = (e.lo + 30 + e.name.len() as u64 + 512).min(total).max(cur);
        src.copy_to(cur, he, &mut f, p).await?;
        let d = data_at(&mut f, e.lo)?;
        f.seek(SeekFrom::End(0)).map_err(|er| er.to_string())?;
        let mut h = he;
        if d > h {
            src.copy_to(h, d, &mut f, p).await?;
            h = d;
        }
        let end = d + e.size;
        if h < end {
            let od = data_at(&mut of, olo)?;
            of.seek(SeekFrom::Start(od + (h - d)))
                .map_err(|er| er.to_string())?;
            let mut left = end - h;
            let mut buf = vec![0u8; 1 << 20];
            while left > 0 {
                let k = left.min(buf.len() as u64) as usize;
                of.read_exact(&mut buf[..k]).map_err(|er| er.to_string())?;
                f.write_all(&buf[..k]).map_err(|er| er.to_string())?;
                left -= k as u64;
                p.add(k as u64);
            }
            h = end;
        }
        cur = h;
    }
    src.copy_to(cur, total, &mut f, p).await?;
    f.flush().map_err(|e| e.to_string())?;
    if f.metadata().map_err(|e| e.to_string())?.len() != total {
        return Err("受信が中断されました".into());
    }
    if let Some(a) = p.app {
        progress(a, total, total);
    }
    Ok(true)
}

/// 画面から：OneDrive の「アップロードのセッション」（画面が作る）に、写しのファイルを送る。返すのは保存したファイルの情報
#[tauri::command]
pub async fn od_upload(app: AppHandle, url: String, path: String) -> Result<Value, String> {
    let u = reqwest::Url::parse(&url).map_err(|_| "アップロードの場所が正しくありません")?;
    let host = u.host_str().unwrap_or("").to_ascii_lowercase();
    let okh = [
        "sharepoint.com",
        "onedrive.com",
        "microsoft.com",
        "live.com",
        "1drv.com",
    ]
    .iter()
    .any(|d| host == *d || host.ends_with(&format!(".{d}")));
    if u.scheme() != "https" || !okh {
        return Err("アップロードの場所が正しくありません".into());
    }
    let p = PathBuf::from(&path);
    upload_ok(&app, &p)?;
    let total = std::fs::metadata(&p).map_err(|e| e.to_string())?.len();
    if total == 0 {
        return Err("空のファイルは送れません".into());
    }
    let c = client()?;
    let mut f = std::fs::File::open(&p).map_err(|e| e.to_string())?;
    let mut off = 0u64;
    let mut bad = 0u32;
    loop {
        progress(&app, off, total);
        let end = (off + OD_CHUNK).min(total);
        let buf = read_at(&mut f, off, end - off)?;
        let r = c
            .put(url.as_str())
            .header("Content-Range", format!("bytes {off}-{}/{total}", end - 1))
            .body(buf)
            .send()
            .await;
        if cut(&r) || matches!(&r, Ok(x) if x.status().as_u16() == 416) {
            // 途切れたら、どこまで届いたかを聞いて続きから
            loop {
                bad += 1;
                if bad > TRIES {
                    return match r {
                        Ok(x) => Err(fail(x).await),
                        Err(e) => Err(format!("送信が中断されました：{e}")),
                    };
                }
                pause(bad).await;
                let q = c.get(url.as_str()).send().await;
                if cut(&q) {
                    continue;
                }
                let q = q.map_err(|e| e.to_string())?;
                if !q.status().is_success() {
                    return Err(fail(q).await);
                }
                let j = q.json::<Value>().await.map_err(|e| e.to_string())?;
                off = od_next(&j).filter(|n| *n < total).unwrap_or(off);
                break;
            }
            continue;
        }
        let r = r.map_err(|e| format!("送信が中断されました：{e}"))?;
        let st = r.status().as_u16();
        if st == 202 {
            bad = 0;
            off = end;
            continue;
        }
        if !r.status().is_success() {
            return Err(fail(r).await);
        }
        progress(&app, total, total);
        return r.json::<Value>().await.map_err(|e| e.to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resume_offsets() {
        assert_eq!(
            od_next(&serde_json::json!({"nextExpectedRanges":["327680-"]})),
            Some(327680)
        );
        assert_eq!(
            od_next(&serde_json::json!({"nextExpectedRanges":["5-9","20-"]})),
            Some(5)
        );
        assert_eq!(od_next(&serde_json::json!({})), None);
        assert_eq!([1, 2, 6, 40].map(wait_s), [1, 2, 30, 30]);
    }

    #[test]
    fn team_mirror_and_relay() {
        let d = Path::new("/c/gdrive");
        assert!(under(d, Path::new("/c/gdrive/a.matsuko")));
        assert!(under(d, Path::new("/c/gdrive/tm-team1/a.matsuko")));
        assert!(!under(d, Path::new("/c/gdrive/other/a.matsuko")));
        assert!(!under(d, Path::new("/c/gdrive/tm-../a.matsuko")));
        assert!(!under(d, Path::new("/c/a.matsuko")));
        assert!(relay_url("t1", "/upload/drive/v3/files/x?a=b&c=d")
            .ends_with("api/p/t1/gdr?u=%2Fupload%2Fdrive%2Fv3%2Ffiles%2Fx%3Fa%3Db%26c%3Dd"));
    }

    #[test]
    fn media_name_keeps_ext() {
        assert_eq!(media_name("A1", "曲/1.mp3"), "A1_曲_1.mp3");
        assert_eq!(media_name("x", " .. "), "x_media");
    }

    #[test]
    fn names() {
        assert_eq!(safe_name("番組 A"), "番組 A.matsuko");
        assert_eq!(safe_name("a/b:c.matsuko"), "a_b_c.matsuko");
        assert_eq!(safe_name("  "), "project.matsuko");
        assert_eq!(safe_name("..\\x"), "_x.matsuko");
        assert!(id_ok("1AbC-_9"));
        assert!(!id_ok("a/b"));
        assert!(!id_ok(""));
        assert!(item_ok("ABC!123"));
        assert!(src_url("od", "a/b", None).is_err());
        assert!(src_url("gd", "ABC!1", None).is_err());
        assert!(src_url("tm:p1", "F_1", None)
            .unwrap()
            .ends_with("/api/p/p1/gdr?u=%2Fdrive%2Fv3%2Ffiles%2FF_1%3Falt%3Dmedia"));
        assert!(src_url("tm:p/1", "F1", None).is_err());
        assert!(src_url("tm:p1", "F1&x=1", None).is_err());
    }

    /// 目次の読み取り（zip を作って確かめる）
    #[test]
    fn zip_index() {
        let mut b: Vec<u8> = Vec::new();
        let mut cd: Vec<u8> = Vec::new();
        let files: [(&[u8], &[u8]); 2] =
            [(b"project.json", b"{}"), (b"media/m1_a.wav", b"RIFFxxxx")];
        for (nm, data) in files {
            let lo = b.len() as u32;
            let crc = crc32(data);
            let common = |v: &mut Vec<u8>| {
                v.extend_from_slice(&20u16.to_le_bytes());
                v.extend_from_slice(&0u16.to_le_bytes());
                v.extend_from_slice(&0u16.to_le_bytes());
                v.extend_from_slice(&[0, 0, 0, 0]);
                v.extend_from_slice(&crc.to_le_bytes());
                v.extend_from_slice(&(data.len() as u32).to_le_bytes());
                v.extend_from_slice(&(data.len() as u32).to_le_bytes());
                v.extend_from_slice(&(nm.len() as u16).to_le_bytes());
                v.extend_from_slice(&0u16.to_le_bytes());
            };
            b.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
            common(&mut b);
            b.extend_from_slice(nm);
            b.extend_from_slice(data);
            cd.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
            cd.extend_from_slice(&20u16.to_le_bytes());
            common(&mut cd);
            cd.extend_from_slice(&[0u8; 10]);
            cd.extend_from_slice(&lo.to_le_bytes());
            cd.extend_from_slice(nm);
        }
        let co = b.len() as u32;
        b.extend_from_slice(&cd);
        b.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
        b.extend_from_slice(&[0u8; 6]);
        b.extend_from_slice(&2u16.to_le_bytes());
        b.extend_from_slice(&(cd.len() as u32).to_le_bytes());
        b.extend_from_slice(&co.to_le_bytes());
        b.extend_from_slice(&[0u8; 2]);
        let (n, cs, co2, z) = eocd(&b).unwrap();
        assert_eq!((n, cs, co2, z), (2, cd.len() as u64, co as u64, None));
        let e = central(&b[co as usize..co as usize + cs as usize], n).unwrap();
        assert_eq!(e[1].name, b"media/m1_a.wav");
        assert_eq!(e[1].size, 8);
        assert_eq!(e[1].crc, crc32(b"RIFFxxxx"));
        let d = e[1].lo as usize + 30 + e[1].name.len();
        assert_eq!(&b[d..d + 8], b"RIFFxxxx");
    }
    /// 範囲で読めるサーバー（テスト用）を立てる
    fn serve(data: Vec<u8>) -> (String, std::sync::Arc<std::sync::atomic::AtomicU64>) {
        use std::io::{BufRead, BufReader};
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let sent = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
        let s2 = sent.clone();
        std::thread::spawn(move || {
            for st in l.incoming() {
                let mut st = st.unwrap();
                let mut rd = BufReader::new(st.try_clone().unwrap());
                let mut range = None;
                loop {
                    let mut line = String::new();
                    if rd.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                        break;
                    }
                    let low = line.to_ascii_lowercase();
                    if let Some(v) = low.strip_prefix("range: bytes=") {
                        let mut it = v.trim().split('-');
                        let a: usize = it.next().unwrap().parse().unwrap();
                        let b: usize = it.next().unwrap().parse().unwrap();
                        range = Some((a, b));
                    }
                }
                let (a, b) = range.unwrap_or((0, data.len() - 1));
                let body = &data[a..=b];
                s2.fetch_add(body.len() as u64, std::sync::atomic::Ordering::SeqCst);
                let head = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {a}-{b}/{}\r\nConnection: close\r\n\r\n",
                    body.len(),
                    data.len()
                );
                st.write_all(head.as_bytes()).unwrap();
                st.write_all(body).unwrap();
            }
        });
        (format!("http://127.0.0.1:{port}/f"), sent)
    }
    fn mkzip(files: &[(&[u8], Vec<u8>)]) -> Vec<u8> {
        let (mut b, mut cd) = (Vec::new(), Vec::new());
        for (nm, data) in files {
            let lo = b.len() as u32;
            let crc = crc32(data);
            let mut common = Vec::new();
            for v in [20u16, 0, 0] {
                common.extend_from_slice(&v.to_le_bytes());
            }
            common.extend_from_slice(&[1, 2, 3, 4]);
            common.extend_from_slice(&crc.to_le_bytes());
            common.extend_from_slice(&(data.len() as u32).to_le_bytes());
            common.extend_from_slice(&(data.len() as u32).to_le_bytes());
            common.extend_from_slice(&(nm.len() as u16).to_le_bytes());
            common.extend_from_slice(&0u16.to_le_bytes());
            b.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
            b.extend_from_slice(&common);
            b.extend_from_slice(nm);
            b.extend_from_slice(data);
            cd.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
            cd.extend_from_slice(&20u16.to_le_bytes());
            cd.extend_from_slice(&common);
            cd.extend_from_slice(&[0u8; 10]);
            cd.extend_from_slice(&lo.to_le_bytes());
            cd.extend_from_slice(nm);
        }
        let co = b.len() as u32;
        b.extend_from_slice(&cd);
        b.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
        b.extend_from_slice(&[0u8; 4]);
        b.extend_from_slice(&(files.len() as u16).to_le_bytes());
        b.extend_from_slice(&(files.len() as u16).to_le_bytes());
        b.extend_from_slice(&(cd.len() as u32).to_le_bytes());
        b.extend_from_slice(&co.to_le_bytes());
        b.extend_from_slice(&[0u8; 2]);
        b
    }

    /// 前の写しの素材を使い、変わったところだけ受ける
    #[test]
    fn delta_reuses_media() {
        let big: Vec<u8> = (0..300_000u32).map(|i| (i * 7 % 251) as u8).collect();
        let big2: Vec<u8> = (0..200_000u32).map(|i| (i * 3 % 241) as u8).collect();
        let old = mkzip(&[
            (b"project.json", b"{\"v\":1}".to_vec()),
            (b"media/a.mp4", big.clone()),
        ]);
        let new = mkzip(&[
            (b"project.json", b"{\"v\":22}".to_vec()),
            (b"media/a.mp4", big.clone()),
            (b"media/b.wav", big2.clone()),
        ]);
        let dir = std::env::temp_dir().join(format!("mz-delta-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (op, pp) = (dir.join("x.matsuko"), dir.join("x.part"));
        std::fs::write(&op, &old).unwrap();
        let (url, sent) = serve(new.clone());
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let ok = rt.block_on(async {
            let src = Src {
                c: client().unwrap(),
                url,
                at: "x".into(),
                pid: None,
            };
            let mut p = Prog {
                app: None,
                done: 0,
                total: 0,
                last: std::time::Instant::now(),
            };
            delta(&src, &op, &pp, &mut p).await
        });
        assert_eq!(ok, Ok(true));
        assert_eq!(std::fs::read(&pp).unwrap(), new);
        // 受けたのは a.mp4 以外（と確かめの分）だけ
        let s = sent.load(std::sync::atomic::Ordering::SeqCst);
        assert!(s < (new.len() - big.len() + 70_000) as u64, "sent {s}");
        let _ = std::fs::remove_dir_all(&dir);
    }
    fn crc32(b: &[u8]) -> u32 {
        let mut c = 0xffff_ffffu32;
        for &x in b {
            c ^= x as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 {
                    0xedb8_8320 ^ (c >> 1)
                } else {
                    c >> 1
                };
            }
        }
        !c
    }
}
