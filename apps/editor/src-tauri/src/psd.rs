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

/// encodeURIComponent した文字を戻す
fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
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
        assert_eq!(super::pct_decode("%E7%AB%8B%E3%81%A1%E7%B5%B5_a"), "立ち絵_a");
        assert_eq!(super::pct_decode("abc%"), "abc%");
    }
}
