//! 顔を隠す（段階 4・デスクトップ版のみ）：素材のその部分を FFmpeg で 640 に収まる BGR にして読み、YuNet で顔を見つけて番号を付けて追う。
//! 結果はプロジェクトの cache/mask/ に置く：<名前>.json（フレームごとの顔の番号と四角）と、顔のマスク <名前>.gray（seg.rs と同じ形）。
//! 「選んだ顔だけ」のときは face_mask で、その番号の顔だけのマスクを作り直す。進み具合と結果は "face-job" で知らせる。

use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use matsuko_core::face::{decode, mask, prep, Face, Tracker, SIZE};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::state::state;
use crate::tools;

const MAX_SECONDS: f64 = 1200.0;
const MAX_FPS: f64 = 30.0;
/// マスクの幅
const MW: usize = 256;

static RUNNING: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
fn running() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    RUNNING.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Debug, Deserialize)]
pub struct FaceReq {
    id: String,
    path: String,
    from: f64,
    to: f64,
    fps: f64,
    /// 絵の幅 ÷ 高さ
    ar: f64,
    /// ファイルの名前（拡張子なし。cache/mask/ の中）
    name: String,
}

fn emit(app: &AppHandle, id: &str, st: &str, p: f64, data: Value) {
    let _ = app.emit(
        "face-job",
        json!({"id": id, "state": st, "p": p, "data": data}),
    );
}

fn safe_name(s: &str) -> bool {
    !s.is_empty()
        && s.len() < 100
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn mask_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let open = state(app)
        .current()
        .ok_or("プロジェクトが開かれていません")?;
    let dir = open.cache("mask");
    std::fs::create_dir_all(&dir).map_err(|e| format!("フォルダーを作れませんでした：{e}"))?;
    Ok(dir)
}

/// 顔を探し始める。すぐに戻り、結果は "face-job" で届く（data：{f, j, w, h, fps, t0, n, faces}）
#[tauri::command]
pub fn face_start(app: AppHandle, req: FaceReq) -> Result<(), String> {
    let path = PathBuf::from(&req.path);
    if !path.is_file() {
        return Err("素材のファイルが見つかりません".into());
    }
    state(&app).check(&path)?;
    if !safe_name(&req.name) {
        return Err("名前が正しくありません".into());
    }
    let dir = mask_dir(&app)?;
    let fps = req.fps.clamp(1.0, MAX_FPS);
    let a = req.from.max(0.0);
    let dur = (req.to - a).clamp(0.0, MAX_SECONDS);
    if dur < 1.0 / fps {
        return Err("探す長さがありません".into());
    }
    /* 同じ素材・範囲・設定で前に探した結果があれば、それを使う。名前は鍵から決める（途中でやめたものの続きにも使う） */
    let key = crate::aicache::key(
        "face",
        &path,
        a,
        a + dur,
        "yunet",
        &format!("fps={fps:.3}|ar={:.4}", req.ar),
    );
    if let Some(mut v) = crate::aicache::get(&app, &key, &["f", "j"]) {
        v["cached"] = json!(true);
        /* 「選んだ顔だけ」のマスクではなく、全員のマスクから */
        v["f"] = json!(format!("{key}.gray"));
        let id = req.id.clone();
        std::thread::spawn(move || emit(&app, &id, "done", 1.0, v));
        return Ok(());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    running()
        .lock()
        .unwrap()
        .insert(req.id.clone(), cancel.clone());
    std::thread::spawn(move || {
        let r = run(&app, &req, &key, &path, &dir, a, dur, fps, &cancel);
        running().lock().unwrap().remove(&req.id);
        match r {
            Ok(v) => {
                crate::aicache::put(&app, &key, &v);
                crate::aicache::drop_part(&app, &key);
                emit(&app, &req.id, "done", 1.0, v)
            }
            Err(e) => emit(&app, &req.id, "error", 0.0, json!({"message": e})),
        }
    });
    Ok(())
}

/// 640 に収まる大きさ（偶数）
fn fit(ar: f64) -> (usize, usize) {
    let ar = ar.clamp(0.1, 10.0);
    let even = |v: f64| ((v / 2.0).round() as usize * 2).clamp(16, SIZE);
    if ar >= 1.0 {
        (SIZE, even(SIZE as f64 / ar))
    } else {
        (even(SIZE as f64 * ar), SIZE)
    }
}

/// マスクの大きさ（幅 256、縦は絵の縦横比に合わせる）
fn mask_size(ar: f64) -> (usize, usize) {
    (
        MW,
        (((MW as f64 / ar.clamp(0.1, 10.0)) / 2.0).round() as usize * 2).clamp(16, 2048),
    )
}

#[allow(clippy::too_many_arguments)]
fn run(
    app: &AppHandle,
    req: &FaceReq,
    key: &str,
    path: &Path,
    dir: &Path,
    a: f64,
    dur: f64,
    fps: f64,
    cancel: &AtomicBool,
) -> Result<Value, String> {
    use ort::value::Tensor;
    let mut sess = crate::ai::session(app, "yunet")?;
    let total = (dur * fps).ceil().max(1.0) as usize;
    let (fw, fh) = fit(req.ar);
    let a0 = a;
    /* 途中でやめたもの（見つけた顔と、追っている状態）があれば、その続きから */
    let mut frames: Vec<Vec<(u32, Face)>> = vec![];
    let mut tr = Tracker::new(fps.round() as usize);
    if let Some(pv) = crate::aicache::get_part(app, key) {
        if let (Ok(f), Ok(t)) = (
            serde_json::from_value::<Vec<Vec<(u32, Face)>>>(pv["frames"].clone()),
            serde_json::from_value::<Tracker>(pv["tracker"].clone()),
        ) {
            if !f.is_empty() && f.len() < total {
                frames = f;
                tr = t;
                emit(
                    app,
                    &req.id,
                    "progress",
                    frames.len() as f64 / total as f64,
                    json!({"resume": true}),
                );
            }
        }
    }
    let done = frames.len();
    let (a, dur) = (a + done as f64 / fps, dur - done as f64 / fps);
    let save = |frames: &Vec<Vec<(u32, Face)>>, tr: &Tracker| {
        crate::aicache::put_part(app, key, &json!({"frames": frames, "tracker": tr}));
    };
    let mut c = Command::new(tools::tool_path("ffmpeg"));
    c.args(["-hide_banner", "-nostdin", "-v", "error"]);
    // 頭からなら -ss を付けない（画像に -ss を付けると、絵が出てこない）
    if a > 0.0 {
        c.args(["-ss", &format!("{a:.3}")]);
    }
    c.args(["-t", &format!("{dur:.3}"), "-i"])
        .arg(path)
        .args([
            "-an",
            "-vf",
            &format!("fps={fps:.6},scale={fw}:{fh}:flags=area,format=bgr24"),
            "-f",
            "rawvideo",
            "-",
        ])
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
    let res = (|| -> Result<(), String> {
        let mut f = vec![0u8; fw * fh * 3];
        let mut last = std::time::Instant::now();
        let mut saved = std::time::Instant::now();
        loop {
            if cancel.load(Ordering::Relaxed) {
                /* やめたところまで残して、次は続きから */
                save(&frames, &tr);
                return Err("中止しました".into());
            }
            /* 時々残しておく（アプリが落ちても続きから） */
            if saved.elapsed().as_secs() >= 20 {
                saved = std::time::Instant::now();
                save(&frames, &tr);
            }
            if rd.read_exact(&mut f).is_err() {
                break;
            }
            let t = Tensor::from_array(([1usize, 3, SIZE, SIZE], prep(&f, fw, fh)))
                .map_err(|e| e.to_string())?;
            let r = sess
                .run(ort::inputs!["input" => t])
                .map_err(|e| format!("顔検出の処理に失敗しました：{e}"))?;
            let get = |n: String| -> Result<Vec<f32>, String> {
                Ok(r[n.as_str()]
                    .try_extract_tensor::<f32>()
                    .map_err(|e| e.to_string())?
                    .1
                    .to_vec())
            };
            let mut outs = vec![];
            for s in [8, 16, 32] {
                outs.push((
                    get(format!("cls_{s}"))?,
                    get(format!("obj_{s}"))?,
                    get(format!("bbox_{s}"))?,
                    get(format!("kps_{s}"))?,
                ));
            }
            let found = decode(
                &[
                    (&outs[0].0, &outs[0].1, &outs[0].2, &outs[0].3),
                    (&outs[1].0, &outs[1].1, &outs[1].2, &outs[1].3),
                    (&outs[2].0, &outs[2].1, &outs[2].2, &outs[2].3),
                ],
                fw,
                fh,
                0.6,
            );
            frames.push(tr.step(&found));
            if last.elapsed().as_millis() > 200 {
                last = std::time::Instant::now();
                emit(
                    app,
                    &req.id,
                    "progress",
                    (frames.len() as f64 / total as f64).min(0.99),
                    Value::Null,
                );
            }
        }
        Ok(())
    })();
    let _ = child.kill();
    let _ = child.wait();
    res?;
    if frames.is_empty() {
        return Err("素材を読めませんでした".into());
    }
    let (mw, mh) = mask_size(req.ar);
    let n = frames.len();
    let r4 = |v: f32| (v * 1e4).round() / 1e4;
    // 1 つの顔：[番号, 左, 上, 幅, 高さ, 特徴点（目・目・鼻・口・口の横・縦）]
    let list: Vec<Vec<Vec<f32>>> = frames
        .iter()
        .map(|fr| {
            fr.iter()
                .map(|(id, f)| {
                    let mut v = vec![*id as f32, r4(f.x), r4(f.y), r4(f.w), r4(f.h)];
                    v.extend(f.kps.iter().map(|k| r4(*k)));
                    v
                })
                .collect()
        })
        .collect();
    let j = format!("{key}.json");
    let doc = json!({"fps": fps, "t0": a0, "n": n, "mw": mw, "mh": mh, "frames": list});
    std::fs::write(
        dir.join(&j),
        serde_json::to_vec(&doc).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("結果を書けませんでした：{e}"))?;
    let f = format!("{key}.gray");
    write_mask(&dir.join(&f), &frames, mw, mh, None)?;
    // 顔ごとのまとめ：番号・映っているフレームの数・最初の秒・いちばん大きく映った四角
    let mut sum: BTreeMap<u32, (usize, usize, Face)> = BTreeMap::new();
    for (k, fr) in frames.iter().enumerate() {
        for (id, fc) in fr {
            let e = sum.entry(*id).or_insert((0, k, *fc));
            e.0 += 1;
            if fc.w * fc.h > e.2.w * e.2.h {
                e.2 = *fc;
            }
        }
    }
    let faces: Vec<Value> = sum
        .iter()
        .map(|(id, (cnt, first, b))| {
            json!({"id": id, "n": cnt, "at": a0 + *first as f64 / fps, "box": [r4(b.x), r4(b.y), r4(b.w), r4(b.h)]})
        })
        .collect();
    Ok(
        json!({"f": f, "j": j, "w": mw, "h": mh, "fps": fps, "t0": a0, "n": n, "faces": faces,
        "ai": crate::aicache::record("yunet", json!({"fps": fps}))}),
    )
}

fn write_mask(
    out: &Path,
    frames: &[Vec<(u32, Face)>],
    mw: usize,
    mh: usize,
    ids: Option<&[u32]>,
) -> Result<(), String> {
    let part = out.with_extension("part");
    let res = (|| -> std::io::Result<()> {
        let mut w = std::io::BufWriter::new(std::fs::File::create(&part)?);
        for fr in frames {
            let fs: Vec<Face> = fr
                .iter()
                .filter(|(id, _)| ids.map_or(true, |l| l.contains(id)))
                .map(|q| q.1)
                .collect();
            w.write_all(&mask(&fs, mw, mh))?;
        }
        w.flush()
    })();
    if let Err(e) = res {
        let _ = std::fs::remove_file(&part);
        return Err(format!("マスクを書けませんでした：{e}"));
    }
    std::fs::rename(&part, out).map_err(|e| format!("マスクを置けませんでした：{e}"))
}

#[derive(Debug, Deserialize)]
pub struct MaskReq {
    /// face_start の結果の .json の名前
    j: String,
    /// 作るマスクの名前（拡張子なし）
    name: String,
    /// 隠す顔の番号（なければ全員）
    ids: Option<Vec<u32>>,
}

/// 選んだ顔だけのマスクを作り直す。作ったマスクの名前を返す
#[tauri::command]
pub async fn face_mask(app: AppHandle, req: MaskReq) -> Result<String, String> {
    let jn = req.j.strip_suffix(".json").unwrap_or("");
    if !safe_name(jn) || !safe_name(&req.name) {
        return Err("名前が正しくありません".into());
    }
    let dir = mask_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let doc: Value = serde_json::from_slice(
            &std::fs::read(dir.join(&req.j))
                .map_err(|e| format!("顔の結果を読めませんでした：{e}"))?,
        )
        .map_err(|e| format!("顔の結果が壊れています：{e}"))?;
        let mw = doc["mw"].as_u64().unwrap_or(MW as u64) as usize;
        let mh = doc["mh"].as_u64().unwrap_or(144) as usize;
        let frames: Vec<Vec<(u32, Face)>> = doc["frames"]
            .as_array()
            .map(|l| {
                l.iter()
                    .map(|fr| {
                        fr.as_array()
                            .map(|q| {
                                q.iter()
                                    .filter_map(|v| {
                                        let v = v.as_array()?;
                                        let g = |i: usize| {
                                            v.get(i).and_then(Value::as_f64).unwrap_or(0.0) as f32
                                        };
                                        Some((
                                            g(0) as u32,
                                            Face {
                                                x: g(1),
                                                y: g(2),
                                                w: g(3),
                                                h: g(4),
                                                score: 1.0,
                                                kps: [0.0; 10],
                                            },
                                        ))
                                    })
                                    .collect()
                            })
                            .unwrap_or_default()
                    })
                    .collect()
            })
            .unwrap_or_default();
        if frames.is_empty() {
            return Err("顔の結果がありません".into());
        }
        let f = format!("{}.gray", req.name);
        write_mask(&dir.join(&f), &frames, mw, mh, req.ids.as_deref())?;
        Ok(f)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 探すのをやめる
#[tauri::command]
pub fn face_cancel(id: String) {
    if let Some(c) = running().lock().unwrap().get(&id) {
        c.store(true, Ordering::Relaxed);
    }
}
