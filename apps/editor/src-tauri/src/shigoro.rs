//! Shigoro（音楽制作アプリ。別のプログラム）との受け渡し
//!
//! ホームの「.yahibo-studio/link」に置く（Windows のストア版は、アプリのデータの場所がほかのアプリから見えないため）：
//! - `apps/<アプリ>.json`：起動するプログラムの場所。どちらのアプリも、起動するたびに自分の分を書く
//! - `to-editor/`・`to-shigoro/`：渡すもの（1 つにつき 1 つの JSON）。受け取ったら消す
//!
//! 相手は YahiboStudio_Shigoro の src-tauri/src/link.rs。形を変えるときは両方をそろえる

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    let h = app.path().home_dir().map_err(|e| e.to_string())?;
    Ok(h.join(".yahibo-studio").join("link"))
}

/// 途中の状態が相手に見えないよう、別の名前で書いてから変える
fn write(p: &Path, v: &Value) -> Result<(), String> {
    let d = p.parent().ok_or("場所がありません")?;
    fs::create_dir_all(d).map_err(|e| e.to_string())?;
    let t = p.with_extension("tmp");
    fs::write(&t, v.to_string()).map_err(|e| e.to_string())?;
    fs::rename(&t, p).map_err(|e| e.to_string())
}

/// Matsuko Editor の場所を書いておく（Shigoro から起動できるように）
pub fn register(app: &AppHandle) {
    let exe = std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .or_else(|| std::env::current_exe().ok());
    if let (Ok(d), Some(exe)) = (dir(app), exe) {
        let _ = write(&d.join("apps/editor.json"), &json!({ "exe": exe }));
    }
}

fn exe(d: &Path) -> Option<PathBuf> {
    let v: Value =
        serde_json::from_str(&fs::read_to_string(d.join("apps/shigoro.json")).ok()?).ok()?;
    Some(PathBuf::from(v.get("exe")?.as_str()?)).filter(|p| p.is_file())
}

fn put(d: &Path, to: &str, item: &Value) -> Result<(), String> {
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    write(&d.join(to).join(format!("{n}.json")), item)
}

fn take(d: &Path, to: &str) -> Vec<Value> {
    let Ok(r) = fs::read_dir(d.join(to)) else {
        return vec![];
    };
    let mut l: Vec<PathBuf> = r
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .collect();
    l.sort();
    l.iter()
        .filter_map(|p| {
            let s = fs::read_to_string(p).ok()?;
            fs::remove_file(p).ok()?;
            serde_json::from_str(&s).ok()
        })
        .collect()
}

/// 受け取った曲のファイルか（絶対の場所にある、実在する WAV だけ）
fn is_song(p: &Path) -> bool {
    p.is_absolute()
        && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("wav"))
        && !p
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
        && p.is_file()
}

#[tauri::command]
pub fn shg_has(app: AppHandle) -> bool {
    dir(&app).is_ok_and(|d| exe(&d).is_some())
}

#[tauri::command]
pub fn shg_send(app: AppHandle, item: Value) -> Result<(), String> {
    put(&dir(&app)?, "to-shigoro", &item)
}

/// Shigoro から送られた曲。読み込めるように、使ってよいファイルに足す
#[tauri::command]
pub fn shg_take(app: AppHandle) -> Result<Vec<Value>, String> {
    let l = take(&dir(&app)?, "to-editor")
        .into_iter()
        .filter(|v| {
            let Some(p) = v.get("path").and_then(|p| p.as_str()).map(Path::new) else {
                return false;
            };
            let ok = is_song(p);
            if ok {
                crate::state::state(&app).allow(&app, p);
            }
            ok
        })
        .collect();
    Ok(l)
}

/// Shigoro を起動する。動いていれば、その画面が前に出る
#[tauri::command]
pub fn shg_open(app: AppHandle) -> Result<(), String> {
    let exe = exe(&dir(&app)?).ok_or("Shigoro が見つかりません")?;
    // macOS は .app を開く
    let mac = exe
        .ancestors()
        .find(|p| p.extension().is_some_and(|e| e == "app"));
    let mut c = match mac {
        Some(a) if cfg!(target_os = "macos") => {
            let mut c = std::process::Command::new("/usr/bin/open");
            c.arg("-a").arg(a);
            c
        }
        _ => std::process::Command::new(&exe),
    };
    let mut child = c
        .spawn()
        .map_err(|e| format!("Shigoro を起動できませんでした：{e}"))?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 渡して受け取る() {
        let d = std::env::temp_dir().join(format!("matsuko-shg-{}", std::process::id()));
        for i in 0..3 {
            put(&d, "to-x", &json!({ "i": i })).unwrap();
        }
        fs::write(d.join("to-x/0.json"), "こわれたもの").unwrap();
        assert_eq!(
            take(&d, "to-x"),
            vec![json!({"i":0}), json!({"i":1}), json!({"i":2})]
        );
        assert!(take(&d, "to-x").is_empty());
        assert!(exe(&d).is_none());
        fs::write(d.join("a.wav"), "").unwrap();
        assert!(is_song(&d.join("a.wav")));
        assert!(!is_song(&d.join("b.wav")));
        assert!(!is_song(&d.join("to-x/../a.wav")));
        fs::remove_dir_all(d).unwrap();
    }
}
