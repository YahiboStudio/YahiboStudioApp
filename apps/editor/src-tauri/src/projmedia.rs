//! Yahibo Media Browser の「プロジェクト」：最近のプロジェクトの素材を見る・変える。
//!
//! - 閉じているプロジェクト：画面が操作を当てた project.json を書く（前の版は project.json.bak に残る）
//! - Matsuko Editor が開いているプロジェクト：直接は書かず、Editor に頼む（編集中の内容を上書きしないため）
//!
//! 2 つのアプリは別のプログラムで動くので、アプリのデータの中のファイルでやり取りする：
//! editor-open.json（Editor が 2 秒ごとに書く、開いているプロジェクト）、project-ops/<ID>.json（頼みごと）、<ID>.done（結果）

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use matsuko_core::paths;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::project::{project_name, read_recent, write_project, PROJECT_FILE};
use crate::state::state;

/// Editor が開いているとみなす時間（ミリ秒）
const ALIVE: u64 = 7000;
/// 頼みごとを待つ時間（ミリ秒）。これより古い頼みごとは、Editor も受けない
const WAIT: u64 = 12000;

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn data(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn ops_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = data(app)?.join("project-ops");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn ok_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// 途中まで書いたファイルを読まれないように、別の名前で書いてから入れ替える
fn put(p: &Path, v: &Value) -> Result<(), String> {
    let tmp = p.with_extension("tmp");
    std::fs::write(&tmp, v.to_string()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, p).map_err(|e| e.to_string())
}

fn get(p: &Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(p).ok()?).ok()
}

fn alive(v: Option<Value>, dir: &Path, t: u64) -> bool {
    v.is_some_and(|v| {
        v.get("dir").and_then(Value::as_str).map(Path::new) == Some(dir)
            && t.saturating_sub(v.get("at").and_then(Value::as_u64).unwrap_or(0)) < ALIVE
    })
}

/// Matsuko Editor がこのプロジェクトを開いているか
fn is_open(app: &AppHandle, dir: &Path) -> bool {
    state(app).current().is_some_and(|o| o.dir == dir)
        || data(app).is_ok_and(|d| alive(get(&d.join("editor-open.json")), dir, now()))
}

/// 開いているプロジェクトを知らせ続け、頼みごとが来たら画面に知らせる（プロジェクトを開いていないアプリでは何もしない）
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last = 0;
        loop {
            std::thread::sleep(Duration::from_millis(400));
            let Some(cur) = state(&app).current() else {
                continue;
            };
            let (Ok(d), Ok(ops)) = (data(&app), ops_dir(&app)) else {
                continue;
            };
            if now().saturating_sub(last) >= 2000 {
                last = now();
                let _ = put(
                    &d.join("editor-open.json"),
                    &json!({"dir": cur.dir.to_string_lossy(), "at": last}),
                );
            }
            if waiting(&ops).next().is_some() {
                let _ = app.emit_to("main", "project-ops", ());
            }
        }
    });
}

fn waiting(ops: &Path) -> impl Iterator<Item = PathBuf> {
    std::fs::read_dir(ops)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
}

/// project.json の版（ほかで変わっていないかを確かめる）
fn rev(dir: &Path) -> String {
    std::fs::metadata(dir.join(PROJECT_FILE))
        .map(|m| {
            let t = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|t| t.as_nanos())
                .unwrap_or(0);
            format!("{t}-{}", m.len())
        })
        .unwrap_or_default()
}

fn recent(app: &AppHandle, dir: &str) -> Result<PathBuf, String> {
    let d = PathBuf::from(dir);
    if read_recent(app).contains(&d) && d.join(PROJECT_FILE).is_file() {
        Ok(d)
    } else {
        Err("プロジェクトが見つかりません".into())
    }
}

/// 素材の場所を探し直す。見つからなければ missing。見つかった場所の一覧を返す
fn locate(dir: &Path, project: &mut Value) -> Vec<PathBuf> {
    let mut found = vec![];
    let Some(list) = project.get_mut("media").and_then(Value::as_array_mut) else {
        return found;
    };
    for m in list {
        let Some(o) = m.as_object_mut() else { continue };
        let s = |k: &str| o.get(k).and_then(Value::as_str).map(str::to_owned);
        let (abs, rel, f) = (s("path"), s("rel"), s("f").unwrap_or_default());
        if o.get("file").and_then(Value::as_u64) != Some(1) && abs.is_none() {
            continue;
        }
        match paths::resolve(dir, abs.as_deref(), rel.as_deref(), &f) {
            Some(p) => {
                // 前の版には大きさの記録がない素材がある
                if o.get("size").and_then(Value::as_u64).unwrap_or(0) == 0 {
                    let n = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
                    o.insert("size".into(), json!(n));
                }
                o.insert("path".into(), json!(p.to_string_lossy()));
                found.push(p);
            }
            None => {
                o.insert("missing".into(), json!(1));
            }
        }
    }
    found
}

/// 最近のプロジェクトと、その素材（波形は除く）
#[tauri::command]
pub async fn pm_projects(app: AppHandle) -> Result<Vec<Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        read_recent(&app)
            .into_iter()
            .filter_map(|dir| {
                let mut p = get(&dir.join(PROJECT_FILE))?;
                p.get("media")?.as_array()?;
                for f in locate(&dir, &mut p) {
                    state(&app).allow(&app, &f);
                }
                for m in p.get_mut("media")?.as_array_mut()? {
                    if let Some(o) = m.as_object_mut() {
                        o.remove("wf");
                        o.remove("peaks");
                    }
                }
                let mt = std::fs::metadata(dir.join(PROJECT_FILE))
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|t| t.as_millis() as u64);
                Some(json!({
                    "dir": dir.to_string_lossy(),
                    "name": project_name(&dir, None),
                    "mt": mt,
                    "pkg": crate::package::linked_file(&dir).map(|f| f.to_string_lossy().into_owned()),
                    "project": {"media": p.get("media"), "clips": p.get("clips"), "tracks": p.get("tracks"), "seqs": p.get("seqs"), "seq": p.get("seq")},
                }))
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

/// 変える前に読む：開いているか（open）、閉じていれば中身と版
#[tauri::command]
pub async fn pm_read(app: AppHandle, dir: String) -> Result<Value, String> {
    let d = recent(&app, &dir)?;
    if is_open(&app, &d) {
        return Ok(json!({"open": true}));
    }
    let r = rev(&d);
    let p = get(&d.join(PROJECT_FILE)).ok_or("プロジェクトを読めませんでした")?;
    Ok(json!({"open": false, "rev": r, "project": p}))
}

/// 閉じているプロジェクトに書く。読んだあとに変わっていたら CHANGED、開かれていたら OPEN
#[tauri::command]
pub async fn pm_write(
    app: AppHandle,
    dir: String,
    project: Value,
    rev: String,
) -> Result<(), String> {
    let d = recent(&app, &dir)?;
    if is_open(&app, &d) {
        return Err("OPEN".into());
    }
    if self::rev(&d) != rev {
        return Err("CHANGED".into());
    }
    if !project.get("media").is_some_and(Value::is_array)
        || !project.get("clips").is_some_and(Value::is_array)
    {
        return Err("プロジェクトの形式が正しくありません".into());
    }
    write_project(&d, &project)
}

/// 開いているプロジェクトの変更を Matsuko Editor に頼み、終わるまで待つ。閉じられたら CLOSED
#[tauri::command]
pub async fn pm_send(app: AppHandle, id: String, dir: String, ops: Value) -> Result<(), String> {
    if !ok_id(&id) {
        return Err("ID が正しくありません".into());
    }
    let d = recent(&app, &dir)?;
    let o = ops_dir(&app)?;
    let (req, done) = (o.join(format!("{id}.json")), o.join(format!("{id}.done")));
    let at = now();
    put(&req, &json!({"id": id, "dir": dir, "ops": ops, "at": at}))?;
    loop {
        tokio::time::sleep(Duration::from_millis(200)).await;
        if let Some(v) = get(&done) {
            let _ = std::fs::remove_file(&done);
            return match v.get("err").and_then(Value::as_str) {
                Some(e) => Err(e.into()),
                None => Ok(()),
            };
        }
        // まだ受け取られていなければ取り下げる（受け取られていたら、結果をもう少し待つ）
        let late = now().saturating_sub(at);
        if (late > WAIT || !is_open(&app, &d)) && std::fs::remove_file(&req).is_ok() {
            return Err(if is_open(&app, &d) {
                "Matsuko Editor が応答しませんでした"
            } else {
                "CLOSED"
            }
            .into());
        }
        if late > WAIT * 3 {
            return Err("Matsuko Editor が応答しませんでした".into());
        }
    }
}

/// Matsuko Editor：開いているプロジェクトへの頼みごとを受け取る
#[tauri::command]
pub fn pm_take(app: AppHandle) -> Result<Vec<Value>, String> {
    let Some(cur) = state(&app).current() else {
        return Ok(vec![]);
    };
    let mut files: Vec<PathBuf> = waiting(&ops_dir(&app)?).collect();
    files.sort();
    let mut out = vec![];
    for f in files {
        // 名前を変えられたものだけを受け取る（取り下げられたものは受けない）
        let mine = f.with_extension("taken");
        if std::fs::rename(&f, &mine).is_err() {
            continue;
        }
        let v = get(&mine);
        let _ = std::fs::remove_file(&mine);
        let Some(v) = v else { continue };
        if now().saturating_sub(v.get("at").and_then(Value::as_u64).unwrap_or(0)) > WAIT {
            continue;
        }
        if v.get("dir").and_then(Value::as_str).map(Path::new) != Some(cur.dir.as_path()) {
            if let Some(id) = v.get("id").and_then(Value::as_str) {
                pm_done(app.clone(), id.into(), Some("CLOSED".into()))?;
            }
            continue;
        }
        for p in op_paths(&v) {
            if p.is_file() {
                state(&app).allow(&app, &p);
            }
        }
        out.push(v);
    }
    Ok(out)
}

/// 頼みごとの中の素材の場所（追加・つなぎ直し）
fn op_paths(v: &Value) -> Vec<PathBuf> {
    let path = |x: &Value| x.get("path").and_then(Value::as_str).map(PathBuf::from);
    v.get("ops")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .flat_map(|o| {
            o.get("media")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(path)
                .chain(path(o))
        })
        .filter(|p| {
            !p.components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
        })
        .collect()
}

/// Matsuko Editor：頼みごとの結果を返す
#[tauri::command]
pub fn pm_done(app: AppHandle, id: String, err: Option<String>) -> Result<(), String> {
    if !ok_id(&id) {
        return Err("ID が正しくありません".into());
    }
    put(
        &ops_dir(&app)?.join(format!("{id}.done")),
        &json!({"err": err}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_only_when_fresh_and_same() {
        let v = |d: &str, at: u64| Some(json!({"dir": d, "at": at}));
        assert!(alive(v("/a", 1000), Path::new("/a"), 2000));
        assert!(!alive(v("/a", 1000), Path::new("/b"), 2000));
        assert!(!alive(v("/a", 1000), Path::new("/a"), 1000 + ALIVE));
        assert!(!alive(None, Path::new("/a"), 0));
    }

    #[test]
    fn locate_marks_missing_and_fills_size() {
        let d = std::env::temp_dir().join(format!("pm-{}", now()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("a.wav"), b"12345").unwrap();
        let mut p = json!({"media": [
            {"id": "1", "file": 1, "f": "a.wav", "path": d.join("a.wav").to_string_lossy()},
            {"id": "2", "file": 1, "f": "none.wav", "path": "/none/none.wav"},
            {"id": "3", "sample": 1}
        ]});
        assert_eq!(locate(&d, &mut p).len(), 1);
        assert_eq!(p["media"][0]["size"], 5);
        assert_eq!(p["media"][1]["missing"], 1);
        assert!(p["media"][2].get("missing").is_none());
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn op_paths_from_add_and_link() {
        let v = json!({"ops": [{"t": "add", "media": [{"path": "/a"}, {"id": "x"}]}, {"t": "link", "path": "/b"}, {"t": "link", "path": "/x/../c"}]});
        assert_eq!(op_paths(&v), vec![PathBuf::from("/a"), PathBuf::from("/b")]);
    }

    /// 画面（core/projMedia.ts の pkgJsonAt）は、クラウドの .matsuko の先頭だけを読んで project.json を取り出す
    #[test]
    fn package_starts_with_plain_project_json() {
        use std::io::Write;
        let p = std::env::temp_dir().join(format!("pm-zip-{}.matsuko", now()));
        let f = std::fs::File::create(&p).unwrap();
        let mut z = zip::ZipWriter::new(std::io::BufWriter::new(f));
        let o = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        z.start_file("project.json", o).unwrap();
        z.write_all(b"{\"a\":1}").unwrap();
        z.finish().unwrap();
        let b = std::fs::read(&p).unwrap();
        std::fs::remove_file(&p).unwrap();
        let n = |i: usize| u16::from_le_bytes([b[i], b[i + 1]]) as usize;
        assert_eq!(&b[..4], b"PK\x03\x04");
        assert_eq!((n(6) & 8, n(8), n(22), n(24)), (0, 0, 7, 0));
        let at = 30 + n(26) + n(28);
        assert_eq!(&b[30..42], b"project.json");
        assert_eq!(&b[at..at + 7], b"{\"a\":1}");
    }
}
