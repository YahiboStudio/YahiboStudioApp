//! ブラウザなどからドロップされた画像：中身（なければアドレスから取得したもの）を、プロジェクトの「ウェブの画像」フォルダーに書く。
//! 受け取り方は OS ごとに違う（crates/matsuko-drop）。ここでは、受け取ったものを覚えて画面に知らせ、
//! 画面がプロジェクトを用意してから web_drop_take を呼ぶ
use crate::state::state;
use matsuko_drop::{data_url, image_ext, url_name, Web, MAX};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

static LAST: Mutex<Option<Web>> = Mutex::new(None);

/// 受け取った（どのスレッドから呼んでもよい）
pub fn on_web(app: &AppHandle, w: Web) {
    if w.is_empty() {
        return;
    }
    log::info!(
        "ドロップされた画像：中身 {} 件・アドレス {} 件",
        w.files.len(),
        w.urls.len()
    );
    *LAST.lock().unwrap() = Some(w);
    let _ = app.emit_to("main", "web-dropped", ());
}

/// tauri から届いたドロップ（Mac・Linux）。ファイルのパスがなければ、ウェブの画像か調べる。扱ったら true
#[allow(unused_variables)]
pub fn from_paths(app: &AppHandle, paths: &[std::path::PathBuf]) -> bool {
    #[cfg(target_os = "macos")]
    if paths.is_empty() {
        on_web(app, matsuko_drop::mac::read());
        return true;
    }
    // Linux：画像やリンクのアドレスが、そのままパスとして届く
    #[cfg(target_os = "linux")]
    {
        let urls: Vec<String> = paths
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .filter(|u| matsuko_drop::usable(u))
            .take(1)
            .collect();
        if !urls.is_empty() {
            on_web(
                app,
                Web {
                    files: vec![],
                    urls,
                },
            );
            return true;
        }
    }
    false
}

/// Windows：窓のドロップの受け口を置き換える（ファイルとウェブの画像の両方を受ける）
#[cfg(windows)]
pub fn install(w: &tauri::Webview) {
    use matsuko_drop::win::{self, Event};
    let (app, scale) = (
        tauri::Manager::app_handle(w).clone(),
        w.window().scale_factor().unwrap_or(1.0),
    );
    let r = w.with_webview(move |v| unsafe {
        let mut h = Default::default();
        if let Err(e) = v.controller().ParentWindow(&mut h) {
            log::warn!("ドロップの受け口を付けられませんでした：{e}");
            return;
        }
        let last = std::cell::Cell::new(None::<std::time::Instant>);
        let n = win::install(
            h.0 as _,
            std::rc::Rc::new(move |e| match e {
                // 上を動いている間の知らせは、0.05 秒に 1 回まで
                Event::Over(x, y) => {
                    if last
                        .get()
                        .is_none_or(|t| t.elapsed() > Duration::from_millis(50))
                    {
                        last.set(Some(std::time::Instant::now()));
                        let _ = app.emit_to(
                            "main",
                            "web-drag",
                            serde_json::json!({"x": x as f64 / scale, "y": y as f64 / scale}),
                        );
                    }
                }
                Event::Leave => {
                    last.set(None);
                    let _ = app.emit_to("main", "web-drag", ());
                }
                Event::Paths(p, x, y) => {
                    let app = app.clone();
                    std::thread::spawn(move || {
                        crate::media::on_drop(&app, &p, x as f64 / scale, y as f64 / scale)
                    });
                }
                Event::Web(w) => {
                    let app = app.clone();
                    std::thread::spawn(move || on_web(&app, w));
                }
            }),
        );
        log::info!("ドロップの受け口：{n}");
    });
    if let Err(e) = r {
        log::warn!("ドロップの受け口を付けられませんでした：{e}");
    }
}

/// 最後に受け取った画像をプロジェクトに書いて、そのパスを返す
#[tauri::command]
pub async fn web_drop_take(app: AppHandle) -> Result<Vec<String>, String> {
    let w = LAST.lock().unwrap().take().ok_or("画像がありません")?;
    let proj = state(&app)
        .current()
        .ok_or("プロジェクトを開いてから読み込んでください")?;
    let dir = proj.dir.join("ウェブの画像");
    let mut got: Vec<(String, Vec<u8>)> = w
        .files
        .into_iter()
        .filter(|(_, b)| image_ext(b).is_some())
        .collect();
    let mut err = "対応していない画像の形式です".to_string();
    for u in &w.urls {
        if !got.is_empty() {
            break;
        }
        match fetch(u).await {
            Ok(b) if image_ext(&b).is_some() => got.push((url_name(u), b)),
            Ok(_) => {}
            Err(e) => err = e,
        }
    }
    if got.is_empty() {
        return Err(err);
    }
    let mut out = Vec::new();
    for (name, b) in got {
        let p = write(&dir, &name, &b)?;
        state(&app).allow(&app, &p);
        out.push(p.to_string_lossy().into_owned());
    }
    Ok(out)
}

/// 名前を整えて書く（拡張子は中身に合わせる。同じ名前があれば番号を付ける）
fn write(dir: &Path, name: &str, b: &[u8]) -> Result<std::path::PathBuf, String> {
    let ext = image_ext(b).ok_or("画像ではありません")?;
    let stem = match name.rsplit_once('.') {
        Some((s, e)) if e.len() <= 5 => s,
        _ => name,
    };
    let stem: String = stem.trim().chars().take(80).collect();
    let stem = if stem.is_empty() { "画像" } else { &stem };
    std::fs::create_dir_all(dir).map_err(|e| format!("フォルダーを作れませんでした：{e}"))?;
    let p = crate::mediabrowser::unique(dir, &format!("{}.{ext}", crate::rec::safe_name(stem)));
    std::fs::write(&p, b).map_err(|e| format!("書けませんでした：{e}"))?;
    Ok(p)
}

async fn fetch(u: &str) -> Result<Vec<u8>, String> {
    if u.starts_with("data:") {
        return data_url(u).ok_or_else(|| "対応していない画像の形式です".into());
    }
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let c = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 MatsukoEditor")
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    let mut r = c
        .get(u)
        .header("accept", "image/png,image/jpeg,image/webp,image/*;q=0.8")
        .send()
        .await
        .map_err(|_| "画像のあるサイトに接続できませんでした")?;
    if !r.status().is_success() {
        return Err(format!(
            "サイトが画像を渡しませんでした（{}）",
            r.status().as_u16()
        ));
    }
    let mut out = Vec::new();
    while let Some(b) = r
        .chunk()
        .await
        .map_err(|_| "画像の取得が途中で止まりました")?
    {
        out.extend_from_slice(&b);
        if out.len() > MAX {
            return Err("画像が大きすぎます".into());
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_with_right_name() {
        let d = std::env::temp_dir().join(format!("matsuko-webdrop-{}", std::process::id()));
        let png = b"\x89PNG\r\n\x1a\nabc";
        let n = |p: std::path::PathBuf| p.file_name().unwrap().to_string_lossy().into_owned();
        assert_eq!(n(write(&d, "猫.jpg", png).unwrap()), "猫.png");
        assert_eq!(n(write(&d, "猫.png", png).unwrap()), "猫 (2).png");
        assert_eq!(n(write(&d, "", png).unwrap()), "画像.png");
        assert_eq!(n(write(&d, "../a/b.png", png).unwrap()), "_a_b.png");
        assert!(write(&d, "a.png", b"<html>").is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    /// 近くに立てたサーバーから画像を取る（画像でないもの・404 も）
    #[tokio::test]
    async fn fetches() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let at = l.local_addr().unwrap();
        tokio::spawn(async move {
            for (st, body) in [("200 OK", "GIF89a-body"), ("404 Not Found", "x")] {
                let (mut s, _) = l.accept().await.unwrap();
                let mut b = [0u8; 2048];
                let _ = s.read(&mut b).await;
                let _ = s
                    .write_all(
                        format!(
                            "HTTP/1.1 {st}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        )
                        .as_bytes(),
                    )
                    .await;
            }
        });
        let u = format!("http://{at}/a.gif");
        assert_eq!(image_ext(&fetch(&u).await.unwrap()), Some("gif"));
        assert!(fetch(&u).await.unwrap_err().contains("404"));
        assert!(fetch("data:image/gif;base64,R0lGODlhAQABAAAAACw=")
            .await
            .is_ok());
    }
}
