//! 3D の書き出し：画面（WebGL）と、コマを受け渡しする。
//!
//! 1. three_begin：書き出しと同じ内容を渡して準備する
//! 2. three_layer：3D に置く映像を開き、three_read で 1 コマずつ読む（rgba）
//! 3. three_out：描いたコマの入れ物を作り、three_write で 1 コマずつ渡す。three_done でファイルになる
//! 4. 画面は、3D のクリップをそのファイルに置き換えて export_start を呼ぶ。途中でやめたら three_end で片付ける

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use matsuko_core::export::layer_args;
use matsuko_core::frames::{Reader, Writer};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

use crate::export::{prepare, ExportReq, Prepared};
use crate::tools;

/// 開いているもの（番号は画面が決める）
#[derive(Default)]
pub struct Three {
    job: Mutex<Option<(String, Arc<Prepared>)>>,
    readers: Mutex<HashMap<u32, Arc<Mutex<Reader>>>>,
    writers: Mutex<HashMap<u32, Arc<Mutex<Writer>>>>,
}

fn job(app: &AppHandle) -> Result<Arc<Prepared>, String> {
    let g = app.state::<Three>().job.lock().unwrap().clone();
    g.map(|(_, p)| p)
        .ok_or("3D の書き出しの準備ができていません".into())
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn three_begin(app: AppHandle, req: ExportReq) -> Result<(), String> {
    close(&app);
    let a = app.clone();
    let id = req.id().to_string();
    let p = blocking(move || prepare(&a, &req)).await?;
    *app.state::<Three>().job.lock().unwrap() = Some((id, Arc::new(p)));
    Ok(())
}

/// クリップ clip の絵を、フレーム from〜to の分だけ開く
#[tauri::command]
pub async fn three_layer(
    app: AppHandle,
    n: u32,
    clip: String,
    from: u64,
    to: u64,
    size: Option<(u32, u32)>,
) -> Result<(), String> {
    let j = job(&app)?;
    let r = blocking(move || {
        // size：取り出す大きさ（なければ書き出しの画面の大きさ）
        let mut st = j.settings.clone();
        if let Some((w, h)) = size {
            st.width = w.clamp(16, 7680) / 2 * 2;
            st.height = h.clamp(16, 7680) / 2 * 2;
        }
        let steps = layer_args(&j.project, &j.titles, &st, &clip, from, to);
        Ok(Reader::open(
            &tools::tool_path("ffmpeg"),
            &j.work,
            steps,
            st.width,
            st.height,
        ))
    })
    .await?;
    app.state::<Three>()
        .readers
        .lock()
        .unwrap()
        .insert(n, Arc::new(Mutex::new(r)));
    Ok(())
}

/// 次のコマ。終わりなら空
#[tauri::command]
pub async fn three_read(app: AppHandle, n: u32) -> Result<Response, String> {
    let r = app
        .state::<Three>()
        .readers
        .lock()
        .unwrap()
        .get(&n)
        .cloned();
    let r = r.ok_or("3D に置く映像が開かれていません")?;
    let b = blocking(move || r.lock().unwrap().next_frame()).await?;
    Ok(Response::new(b.unwrap_or_default()))
}

#[tauri::command]
pub async fn three_out(app: AppHandle, n: u32) -> Result<(), String> {
    let j = job(&app)?;
    let w = blocking(move || {
        Writer::open(
            &tools::tool_path("ffmpeg"),
            &j.work.join(format!("three{n:04}.mkv")),
            j.settings.width,
            j.settings.height,
            j.settings.fps,
        )
    })
    .await?;
    app.state::<Three>()
        .writers
        .lock()
        .unwrap()
        .insert(n, Arc::new(Mutex::new(w)));
    Ok(())
}

/// 描いたコマ（WebGL から読んだまま）。番号は見出し x-n で渡す
#[tauri::command]
pub async fn three_write(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let n: u32 = request
        .headers()
        .get("x-n")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or("3D のコマの番号がありません")?;
    let InvokeBody::Raw(b) = request.body() else {
        return Err("3D のコマがありません".into());
    };
    let b = b.clone();
    let w = app
        .state::<Three>()
        .writers
        .lock()
        .unwrap()
        .get(&n)
        .cloned();
    let w = w.ok_or("3D のコマの保存先がありません")?;
    blocking(move || w.lock().unwrap().write(&b)).await
}

/// 書き終える。ファイルの場所を返す
#[tauri::command]
pub async fn three_done(app: AppHandle, n: u32) -> Result<String, String> {
    let w = app.state::<Three>().writers.lock().unwrap().remove(&n);
    let w = w.ok_or("3D のコマの保存先がありません")?;
    blocking(move || {
        let w = Arc::try_unwrap(w).map_err(|_| "3D のコマを書き込んでいる途中です")?;
        let p = w.into_inner().map_err(|e| e.to_string())?.finish()?;
        Ok(p.to_string_lossy().into_owned())
    })
    .await
}

/// 閉じる。clean なら作業用のフォルダーも片付ける（書き出しに進むときは、書き出しが片付ける）
#[tauri::command]
pub async fn three_end(app: AppHandle, clean: bool) {
    let j = app.state::<Three>().job.lock().unwrap().clone();
    close(&app);
    if let (true, Some((_, p))) = (clean, j) {
        matsuko_core::run::clean(&p.work);
    }
}

fn close(app: &AppHandle) {
    let t = app.state::<Three>();
    *t.job.lock().unwrap() = None;
    let r = std::mem::take(&mut *t.readers.lock().unwrap());
    let w = std::mem::take(&mut *t.writers.lock().unwrap());
    drop((r, w));
}
