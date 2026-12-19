//! 文字起こし（段階 5・デスクトップ版のみ）：素材のその部分の音を FFmpeg で 16kHz・モノラルにして、
//! whisper.cpp（whisper-rs）で文字にする。Whisper のトークンを、テロップに向く長さにまとめる（matsuko-core の asr）。
//! 進み具合と結果は "asr-job" で知らせる（data：{lines: [[素材の秒, 秒, 文字], ...], lang}）。

use std::collections::HashMap;
use std::io::Read;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use matsuko_whisper::{chunks, lines, lines_json, pcm_f32};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::state::state;
use crate::tools;

/// 一度に文字にする長さの上限（秒）
const MAX_SECONDS: f64 = 4.0 * 3600.0;
const MODELS: &[&str] = &["w_tiny", "w_base", "w_small", "w_medium", "w_turbo"];

static RUNNING: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
fn running() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    RUNNING.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Debug, Deserialize)]
pub struct AsrReq {
    id: String,
    path: String,
    /// 文字にする範囲（素材の秒）
    from: f64,
    to: f64,
    /// モデル（w_tiny など）
    model: String,
    /// auto・ja・en など
    lang: String,
    /// GPU を使う（macOS は Metal、Windows・Linux は Vulkan の別のプログラム）
    #[serde(default = "yes")]
    gpu: bool,
}
fn yes() -> bool {
    true
}

fn emit(app: &AppHandle, id: &str, st: &str, p: f64, data: Value) {
    let _ = app.emit(
        "asr-job",
        json!({"id": id, "state": st, "p": p, "data": data}),
    );
}

/// 始める。すぐに戻り、結果は "asr-job" で届く
#[tauri::command]
pub fn asr_start(app: AppHandle, req: AsrReq) -> Result<(), String> {
    let path = std::path::PathBuf::from(&req.path);
    if !path.is_file() {
        return Err("素材のファイルが見つかりません".into());
    }
    state(&app).check(&path)?;
    if !MODELS.contains(&req.model.as_str()) {
        return Err("モデルが正しくありません".into());
    }
    let model = crate::ai::model_path(&app, &req.model);
    if !model.is_file() {
        return Err("文字起こしのモデルが未インストールです".into());
    }
    if !(req.lang == "auto"
        || (req.lang.len() <= 3 && req.lang.chars().all(|c| c.is_ascii_lowercase())))
    {
        return Err("言語が正しくありません".into());
    }
    let a = req.from.max(0.0);
    let dur = (req.to - a).clamp(0.0, MAX_SECONDS);
    if dur < 0.2 {
        return Err("文字にする長さがありません".into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    running()
        .lock()
        .unwrap()
        .insert(req.id.clone(), cancel.clone());
    std::thread::spawn(move || {
        let r = run(&app, &req, &path, &model, a, dur, cancel.clone());
        running().lock().unwrap().remove(&req.id);
        match r {
            Ok(v) => emit(&app, &req.id, "done", 1.0, v),
            Err(e) => emit(&app, &req.id, "error", 0.0, json!({"message": e})),
        }
    });
    Ok(())
}

/// 音を 16kHz・モノラルの 16bit で読む
fn read_audio(
    path: &std::path::Path,
    a: f64,
    dur: f64,
    cancel: &AtomicBool,
) -> Result<Vec<u8>, String> {
    let mut c = Command::new(tools::tool_path("ffmpeg"));
    c.args(["-hide_banner", "-nostdin", "-v", "error"]);
    if a > 0.0 {
        c.args(["-ss", &format!("{a:.3}")]);
    }
    c.args(["-t", &format!("{dur:.3}"), "-i"])
        .arg(path)
        .args(["-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let mut child = c
        .spawn()
        .map_err(|e| format!("FFmpeg を起動できませんでした：{e}"))?;
    let mut rd = child.stdout.take().ok_or("FFmpeg の出力を読めません")?;
    let mut raw = vec![];
    let mut buf = vec![0u8; 1 << 16];
    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("中止しました".into());
        }
        match rd.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => raw.extend_from_slice(&buf[..n]),
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("音を読めませんでした：{e}"));
            }
        }
    }
    let _ = child.wait();
    Ok(raw)
}

/// 一度に文字にする長さの目安（秒）。ここで区切って、終わった分を残す（中止しても続きから）
const CHUNK: f64 = 300.0;

#[allow(clippy::too_many_arguments)]
fn run(
    app: &AppHandle,
    req: &AsrReq,
    path: &std::path::Path,
    model: &std::path::Path,
    a: f64,
    dur: f64,
    cancel: Arc<AtomicBool>,
) -> Result<Value, String> {
    matsuko_whisper::quiet();
    /* 同じ素材・範囲・モデル・言語で前に文字にした結果があれば、それを使う */
    let key = crate::aicache::key(
        "asr",
        path,
        a,
        a + dur,
        &req.model,
        &format!("lang={}", req.lang),
    );
    if let Some(mut v) = crate::aicache::get(app, &key, &[]) {
        v["cached"] = json!(true);
        return Ok(v);
    }
    emit(app, &req.id, "progress", 0.01, Value::Null);
    let raw = read_audio(path, a, dur, &cancel)?;
    if raw.len() < 3200 {
        return Err("音がありません".into());
    }
    let pcm = pcm_f32(&raw);
    let parts = chunks(&pcm, CHUNK);
    let np = parts.len() as f64;
    /* 途中でやめたもの（終わった区切りの行）があれば、その続きから */
    let mut done = 0usize;
    let mut all: Vec<Value> = vec![];
    let mut lang = req.lang.clone();
    let mut found_lang = String::new();
    if let Some(pv) = crate::aicache::get_part(app, &key) {
        let n = pv["done"].as_u64().unwrap_or(0) as usize;
        if n > 0 && n < parts.len() {
            done = n;
            all = pv["lines"].as_array().cloned().unwrap_or_default();
            found_lang = pv["lang"].as_str().unwrap_or("").to_string();
            if lang == "auto" && !found_lang.is_empty() {
                lang = found_lang.clone();
            }
            emit(
                app,
                &req.id,
                "progress",
                done as f64 / np,
                json!({"resume": true}),
            );
        }
    }
    let mut ctx: Option<matsuko_whisper::Ctx> = None;
    let mut used_gpu = false;
    for (k, &(s0, s1)) in parts.iter().enumerate().skip(done) {
        if cancel.load(Ordering::Relaxed) {
            return Err("中止しました".into());
        }
        let off = a + s0 as f64 / 16000.0;
        let (app2, id2) = (app.clone(), req.id.clone());
        let prog = move |n: i32| {
            emit(
                &app2,
                &id2,
                "progress",
                ((k as f64 + n as f64 / 100.0) / np).clamp(0.02, 0.99),
                Value::Null,
            )
        };
        let mut got: Option<(Vec<Value>, String)> = None;
        /* Windows・Linux の GPU：Vulkan の別のプログラムで。うまくいかなければ CPU で */
        if req.gpu && cfg!(not(target_os = "macos")) && vulkan_ok() {
            match gpu_run(
                req,
                model,
                &lang,
                off,
                &raw[s0 * 2..s1 * 2],
                &prog,
                cancel.clone(),
            ) {
                Ok(v) => {
                    used_gpu = true;
                    got = Some((
                        v["lines"].as_array().cloned().unwrap_or_default(),
                        v["lang"].as_str().unwrap_or("").to_string(),
                    ))
                }
                Err(_) if cancel.load(Ordering::Relaxed) => return Err("中止しました".into()),
                Err(e) => {
                    log::warn!("文字起こし（GPU）に失敗したため、CPU で実行します：{e}");
                    GPU_FAILED.store(true, Ordering::Relaxed);
                }
            }
        }
        let (lines_k, lang_k) = match got {
            Some(g) => g,
            None => {
                if ctx.is_none() {
                    let mac_gpu = req.gpu && cfg!(target_os = "macos");
                    ctx = Some(matsuko_whisper::load(model, mac_gpu, &req.model)?);
                    used_gpu = used_gpu || mac_gpu;
                }
                let sub = &pcm[s0..s1];
                let (pieces, lk) = matsuko_whisper::run(
                    ctx.as_ref().unwrap(),
                    sub,
                    &lang,
                    off,
                    prog,
                    cancel.clone(),
                )?;
                let v = lines_json(&lines(&pieces, sub, off));
                (v.as_array().cloned().unwrap_or_default(), lk)
            }
        };
        all.extend(lines_k);
        if found_lang.is_empty() {
            found_lang = lang_k;
        }
        /* 「自動」でも、2 つ目からは最初に分かった言語で（区切りごとに変わらないように） */
        if lang == "auto" && !found_lang.is_empty() {
            lang = found_lang.clone();
        }
        crate::aicache::put_part(
            app,
            &key,
            &json!({"done": k + 1, "lines": all, "lang": found_lang}),
        );
    }
    let v = json!({"lines": all, "lang": found_lang,
        "ai": crate::aicache::record(&req.model, json!({"lang": req.lang, "gpu": used_gpu}))});
    crate::aicache::put(app, &key, &v);
    crate::aicache::drop_part(app, &key);
    Ok(v)
}

/// GPU の別のプログラムが、このアプリを動かしている間に一度失敗したら、もう使わない
static GPU_FAILED: AtomicBool = AtomicBool::new(false);

/// Vulkan が使えそうか（別のプログラムがあり、Vulkan のライブラリがある）
fn vulkan_ok() -> bool {
    if GPU_FAILED.load(Ordering::Relaxed) || !tools::tool_path(GPU_BIN).is_file() {
        return false;
    }
    #[cfg(windows)]
    {
        /* ないと、Windows がエラーの画面を出すので、先に確かめる */
        let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        std::path::Path::new(&root)
            .join("System32")
            .join("vulkan-1.dll")
            .is_file()
    }
    #[cfg(not(windows))]
    true
}
const GPU_BIN: &str = "matsuko-whisper";

/// 別のプログラムで文字にする（標準入力に音、標準出力に進み具合と結果）
#[allow(clippy::too_many_arguments)]
fn gpu_run(
    req: &AsrReq,
    model: &std::path::Path,
    lang: &str,
    a: f64,
    raw: &[u8],
    prog: &dyn Fn(i32),
    cancel: Arc<AtomicBool>,
) -> Result<Value, String> {
    use std::io::{BufRead, Write};
    let mut c = Command::new(tools::tool_path(GPU_BIN));
    c.arg(model)
        .arg(lang)
        .arg(format!("{a:.3}"))
        .arg(&req.model)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let mut child = c.spawn().map_err(|e| e.to_string())?;
    let mut inp = child.stdin.take().ok_or("stdin")?;
    let data = raw.to_vec();
    let wr = std::thread::spawn(move || {
        let _ = inp.write_all(&data);
    });
    let out = child.stdout.take().ok_or("stdout")?;
    let mut err = child.stderr.take().ok_or("stderr")?;
    let er = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = err.read_to_string(&mut s);
        s
    });
    /* 中止を見張る */
    let done = Arc::new(AtomicBool::new(false));
    let d2 = done.clone();
    let mut result: Option<Value> = None;
    let child = Arc::new(Mutex::new(child));
    let ch2 = child.clone();
    let watch = std::thread::spawn(move || {
        while !d2.load(Ordering::Relaxed) {
            if cancel.load(Ordering::Relaxed) {
                let _ = ch2.lock().unwrap().kill();
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
    });
    for line in std::io::BufReader::new(out).lines() {
        let Ok(line) = line else { break };
        let Ok(v) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if let Some(n) = v.get("p").and_then(|x| x.as_i64()) {
            prog(n as i32);
        } else if v.get("lines").is_some() {
            result = Some(v);
        }
    }
    let st = child.lock().unwrap().wait();
    done.store(true, Ordering::Relaxed);
    let _ = watch.join();
    let _ = wr.join();
    let msg = er.join().unwrap_or_default();
    match (st, result) {
        (Ok(s), Some(v)) if s.success() => Ok(v),
        (s, _) => Err(format!("{s:?} {}", msg.trim())),
    }
}

/// やめる
#[tauri::command]
pub fn asr_cancel(id: String) {
    if let Some(c) = running().lock().unwrap().get(&id) {
        c.store(true, Ordering::Relaxed);
    }
}
