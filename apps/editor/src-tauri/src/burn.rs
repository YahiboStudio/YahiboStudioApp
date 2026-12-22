//! DVD への書き込み。ISO を作るところは export.rs、ドライブとのやりとりは matsuko-burn が受け持つ。
//! 進み具合・結果は、書き出しと同じ "export-job" で知らせる（data.step：erase・write・close・burned）。

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use matsuko_burn::{Drive, Media, Step};
use serde_json::json;
use tauri::{AppHandle, Manager};

use crate::export::{emit, Exports};

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn burn_drives() -> Result<Vec<Drive>, String> {
    blocking(matsuko_burn::drives).await
}

#[tauri::command]
pub async fn burn_media(drive: String) -> Result<Media, String> {
    blocking(move || matsuko_burn::media(&drive)).await
}

/// ドライブに書くときの、ISO を置く場所（アプリのキャッシュの中）
fn dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir())
        .join("dvd")
}

/// ドライブに書くときの ISO の場所を決め、書き出してよい場所にする
#[tauri::command]
pub fn burn_temp(app: AppHandle, id: String) -> Result<String, String> {
    let d = dir(&app);
    std::fs::create_dir_all(&d)
        .map_err(|e| format!("作業用のフォルダーを作れませんでした：{e}"))?;
    let p = d.join(format!("{}.iso", crate::project_safe_id(&id)));
    app.state::<Exports>().allow(p.clone());
    Ok(p.to_string_lossy().into_owned())
}

/// 前に作った、書き込み用の ISO を消す（id がなければ全部）。選んだ場所に保存した ISO には触らない
#[tauri::command]
pub fn burn_clear(app: AppHandle, id: Option<String>) {
    // 書き出し中・書き込み中のものは消さない
    if app.state::<Exports>().busy(id.as_deref()) {
        return;
    }
    clear(&dir(&app), id.map(|i| crate::project_safe_id(&i)));
}

fn clear(dir: &Path, id: Option<String>) {
    for f in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = f.path();
        let iso = p.extension().is_some_and(|e| e == "iso");
        let hit = id
            .as_ref()
            .map_or(true, |i| p.file_stem().is_some_and(|s| s == i.as_str()));
        if iso && hit {
            let _ = std::fs::remove_file(p);
        }
    }
}

/// 書き込みを始める。すぐに戻る。中止は export_cancel
#[tauri::command]
pub fn burn_start(
    app: AppHandle,
    id: String,
    path: String,
    drive: String,
    erase: bool,
) -> Result<(), String> {
    let iso = PathBuf::from(&path);
    let jobs = app.state::<Exports>();
    if !jobs.allowed(&iso)
        || iso
            .extension()
            .map_or(true, |e| !e.eq_ignore_ascii_case("iso"))
    {
        return Err("書き込むファイルが見つかりません".into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    jobs.begin(&id, cancel.clone());
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut last = (None, Instant::now());
        let r = matsuko_burn::burn(&drive, &iso, erase, &cancel, |s| {
            let (name, p) = match s {
                Step::Erase => ("erase", 0.0),
                Step::Write(p) => ("write", p),
                Step::Close => ("close", 1.0),
            };
            if last.0 != Some(name) || last.1.elapsed() > Duration::from_millis(250) {
                last = (Some(name), Instant::now());
                emit(&app2, &id, "progress", p, json!({ "step": name }));
            }
        });
        app2.state::<Exports>().end(&id);
        match r {
            Ok(()) => emit(&app2, &id, "done", 1.0, json!({ "step": "burned" })),
            Err(e) => emit(
                &app2,
                &id,
                "error",
                0.0,
                json!({ "message": e, "step": "burned", "canceled": cancel.load(Ordering::Relaxed) }),
            ),
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn clears_only_the_named_iso() {
        let d = std::env::temp_dir().join(format!("matsuko-burn-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        for n in ["a.iso", "b.iso", "c.txt"] {
            std::fs::write(d.join(n), "x").unwrap();
        }
        super::clear(&d, Some("a".into()));
        assert!(!d.join("a.iso").exists() && d.join("b.iso").exists());
        super::clear(&d, None);
        assert!(!d.join("b.iso").exists() && d.join("c.txt").exists());
        std::fs::remove_dir_all(&d).unwrap();
    }
}
