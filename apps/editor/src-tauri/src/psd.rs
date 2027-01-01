//! PSD の読み込み：画面（ag-psd）で PNG にした絵を、プロジェクトの「PSD」フォルダーに書く
use crate::state::state;
use tauri::ipc::{InvokeBody, Request};
use tauri::AppHandle;

/// PNG を書いて、そのパスを返す。ファイル名はヘッダー x-name（URL エンコード）
#[tauri::command]
pub async fn psd_put(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let proj = state(&app)
        .current()
        .ok_or("プロジェクトを開いてから読み込んでください")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("書く内容がありません".into());
    };
    if bytes.len() < 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("PNG ではありません".into());
    }
    let raw = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("psd");
    let name = crate::rec::safe_name(&pct_decode(raw));
    let dir = proj.dir.join("PSD");
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("PSD のフォルダーを作れませんでした：{e}"))?;
    let mut path = dir.join(format!("{name}.png"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{name}_{n}.png"));
        n += 1;
    }
    tokio::fs::write(&path, bytes)
        .await
        .map_err(|e| format!("書けませんでした：{e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

/// 同時編集：ほかの人から届いた素材を、1MB ずつ書き足す（ui/collab.ts）。最後まで届いたら、そのパスを返す（途中は空の文字）。
/// ヘッダー：x-name（URL エンコード）・x-id（素材の ID）・x-at（始まりの位置）・x-size（全体の大きさ）
#[tauri::command]
pub async fn co_media_part(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let proj = state(&app)
        .current()
        .ok_or("プロジェクトを開いてから読み込んでください")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("書く内容がありません".into());
    };
    let head = |k: &str| {
        request
            .headers()
            .get(k)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string()
    };
    let num = |k: &str| {
        head(k)
            .parse::<u64>()
            .map_err(|_| "形式が正しくありません".to_string())
    };
    let name = crate::gdapi::media_name(&head("x-id"), &pct_decode(&head("x-name")));
    let got = co_write(
        &proj.dir.join("共同編集の素材"),
        &name,
        num("x-at")?,
        num("x-size")?,
        bytes,
    )?;
    let Some(p) = got else {
        return Ok(String::new());
    };
    state(&app).allow(&app, &p);
    Ok(p.to_string_lossy().into_owned())
}

/// 途中は「名前.part」に書き、全部そろったら名前を変える
fn co_write(
    dir: &std::path::Path,
    name: &str,
    at: u64,
    size: u64,
    bytes: &[u8],
) -> Result<Option<std::path::PathBuf>, String> {
    use std::io::Write;
    let err = |e: std::io::Error| format!("書けませんでした：{e}");
    std::fs::create_dir_all(dir).map_err(err)?;
    let part = dir.join(format!("{name}.part"));
    let mut f = std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(at == 0)
        .open(&part)
        .map_err(err)?;
    // 前の続きでなければ書かない（抜けたまま完成にしないため）
    if f.metadata().map_err(err)?.len() != at || at + bytes.len() as u64 > size {
        return Err("素材の整合性が合いません".into());
    }
    std::io::Seek::seek(&mut f, std::io::SeekFrom::End(0)).map_err(err)?;
    f.write_all(bytes).map_err(err)?;
    if at + (bytes.len() as u64) < size {
        return Ok(None);
    }
    f.sync_all().map_err(err)?;
    drop(f);
    let dest = dir.join(name);
    std::fs::rename(&part, &dest).map_err(err)?;
    Ok(Some(dest))
}

#[cfg(test)]
mod co_tests {
    use super::co_write;
    #[test]
    fn writes_parts_in_order() {
        let d = std::env::temp_dir().join(format!("co-media-{}", std::process::id()));
        assert_eq!(co_write(&d, "m1_a.mp4", 0, 5, b"abc").unwrap(), None);
        assert!(co_write(&d, "m1_a.mp4", 4, 5, b"e").is_err());
        assert!(co_write(&d, "m1_a.mp4", 3, 5, b"def").is_err());
        let p = co_write(&d, "m1_a.mp4", 3, 5, b"de").unwrap().unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"abcde");
        // やり直し：前の残りがあっても、最初から書く
        co_write(&d, "m2.png", 0, 9, b"zzz").unwrap();
        let p = co_write(&d, "m2.png", 0, 2, b"ok").unwrap().unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"ok");
        std::fs::remove_dir_all(&d).unwrap();
    }
}

/// encodeURIComponent した文字を戻す
fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3])
                .ok()
                .and_then(|h| u8::from_str_radix(h, 16).ok())
            {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    #[test]
    fn decode() {
        assert_eq!(
            super::pct_decode("%E7%AB%8B%E3%81%A1%E7%B5%B5_a"),
            "立ち絵_a"
        );
        assert_eq!(super::pct_decode("abc%"), "abc%");
    }
}
