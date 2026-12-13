//! プロジェクトのサムネイル：Matsuko Editor が保存したときに作り、Yahibo Studio Portal の一覧に出す。
//! Windows では 2 つのアプリが別のプログラムで動くので、共有の場所（データ/Yahibo Studio/thumbs）に置く。
//! 鍵：dir:作業フォルダー・pkg:.matsuko のパス・gd:/od:クラウドのファイルの ID

use crate::state::state;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const HEAD: &str = "data:image/jpeg;base64,";
const MAX: usize = 200 * 1024;

fn dir(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .data_dir()
        .ok()
        .map(|d| d.join("Yahibo Studio").join("thumbs"))
}

/// パスの鍵は、大文字と小文字・区切りの違いをそろえる（Windows）
pub fn path_key(kind: &str, p: &Path) -> String {
    let p = std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let mut s = p.to_string_lossy().replace('\\', "/");
    if cfg!(windows) {
        s = s.trim_start_matches("//?/").to_lowercase();
    }
    format!("{kind}:{s}")
}

fn file_of(d: &Path, key: &str) -> PathBuf {
    let h = Sha256::digest(key.as_bytes());
    let hex: String = h.iter().take(16).map(|b| format!("{b:02x}")).collect();
    d.join(format!("{hex}.txt"))
}

pub fn valid(data: &str) -> bool {
    data.len() <= MAX
        && data.starts_with(HEAD)
        && data[HEAD.len()..]
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'+' || c == b'/' || c == b'=')
}

/// 画面から（Matsuko Editor）：サムネイルを置く。開いているプロジェクトの作業フォルダーと .matsuko の鍵も足す
#[tauri::command]
pub fn thumb_put(app: AppHandle, keys: Vec<String>, data: String) -> Result<(), String> {
    if !valid(&data) {
        return Err("画像の形が違います".into());
    }
    let mut ks: Vec<String> = keys
        .into_iter()
        .filter(|k| k.len() < 400 && (k.starts_with("gd:") || k.starts_with("od:")))
        .collect();
    if let Some(o) = state(&app).current() {
        ks.push(path_key("dir", &o.dir));
        if let Some(f) = crate::package::linked_file(&o.dir) {
            ks.push(path_key("pkg", &f));
        }
    }
    let d = dir(&app).ok_or("保存の場所がありません")?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    for k in ks {
        std::fs::write(file_of(&d, &k), &data).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 画面から（Portal）：鍵ごとのサムネイル（あるものだけ）。dir:・pkg: はパスのまま渡してよい
#[tauri::command]
pub fn thumb_get(app: AppHandle, keys: Vec<String>) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let Some(d) = dir(&app) else { return out };
    for k in keys.into_iter().take(300) {
        let real = match k.split_once(':') {
            Some((kind @ ("dir" | "pkg"), p)) => path_key(kind, Path::new(p)),
            _ => k.clone(),
        };
        if let Ok(s) = std::fs::read_to_string(file_of(&d, &real)) {
            if valid(&s) {
                out.insert(k, s);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn checks_data() {
        assert!(valid("data:image/jpeg;base64,/9j/AAA="));
        assert!(!valid("data:image/png;base64,AAA"));
        assert!(!valid("data:image/jpeg;base64,AA\"A"));
    }
}
