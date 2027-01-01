//! 書き出し（M3）。組み立てと実行は matsuko-core（export.rs・run.rs）が行い、ここは画面とのやりとりを受け持つ。
//!
//! 1. 画面が保存先を選ぶ（export_pick）。選ばれた場所だけに書ける
//! 2. 画面がプロジェクト・設定・テロップの画像を渡して始める（export_start）
//! 3. 進み具合を "export-job" イベントで知らせる。中止は export_cancel

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use matsuko_core::dvd;
use matsuko_core::export::{
    Deco, Fps, Seq, Settings, TitleImage, AV1_ENCODERS, H264_ENCODERS, HEVC_ENCODERS, HW_H264,
};
use matsuko_core::model::Project;
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::state::state;
use crate::tools;

/// 書き出せる形式の拡張子
const EXTS: &[&str] = &["mp4", "mov", "avi", "webm", "m4a", "wav", "mp3", "iso"];

/// 書き出しの状態：選ばれた保存先と、動いている書き出しの中止の合図
#[derive(Default)]
pub struct Exports {
    outputs: Mutex<HashSet<PathBuf>>,
    running: Mutex<Vec<(String, Arc<AtomicBool>)>>,
}

impl Exports {
    pub fn allow(&self, p: PathBuf) {
        self.outputs.lock().unwrap().insert(p);
    }
    pub fn allowed(&self, p: &std::path::Path) -> bool {
        self.outputs.lock().unwrap().contains(p)
    }
    pub fn begin(&self, id: &str, cancel: Arc<AtomicBool>) {
        self.running.lock().unwrap().push((id.into(), cancel));
    }
    /// 動いているか（id がなければ、どれか 1 つでも）
    pub fn busy(&self, id: Option<&str>) -> bool {
        let r = self.running.lock().unwrap();
        r.iter().any(|(j, _)| id.map_or(true, |i| i == j))
    }
    pub fn end(&self, id: &str) {
        self.running.lock().unwrap().retain(|(j, _)| j != id);
    }
}

/// 保存先を選ぶ（name は最初に入れておく名前、ext は mp4 / m4a）
#[tauri::command]
pub async fn export_pick(app: AppHandle, name: String, ext: String) -> Option<String> {
    let a = app.clone();
    let start = state(&app).current().map(|p| p.dir);
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let up = ext.to_ascii_uppercase();
        let label = &match ext.as_str() {
            "m4a" | "wav" | "mp3" => format!("音声（{up}）"),
            "iso" => "DVD（ISO）".into(),
            _ => format!("動画（{up}）"),
        };
        let mut d = a
            .dialog()
            .file()
            .set_title("書き出す場所")
            .set_file_name(&name)
            .add_filter(label, &[ext.as_str()]);
        if let Some(dir) = start {
            d = d.set_directory(dir);
        }
        d.blocking_save_file()
    })
    .await
    .ok()??;
    let p = picked.into_path().ok()?;
    app.state::<Exports>()
        .outputs
        .lock()
        .unwrap()
        .insert(p.clone());
    Some(p.to_string_lossy().into_owned())
}

/// 画面の「書き出す」の画面（保存・開くと同じ画面）で選んだ保存先を、書き出してよい場所にする（EXTS の形式だけ）
#[tauri::command]
pub fn export_allow(app: AppHandle, path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !p.is_absolute() || !EXTS.contains(&ext.as_str()) || p.file_name().is_none() {
        return Err("この場所には書き出せません".into());
    }
    if !p.parent().is_some_and(|d| d.is_dir()) {
        return Err("フォルダーが見つかりません".into());
    }
    app.state::<Exports>()
        .outputs
        .lock()
        .unwrap()
        .insert(p.clone());
    Ok(p.to_string_lossy().into_owned())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleReq {
    clip: String,
    /// PNG を base64 にしたもの
    png: String,
    #[serde(default)]
    scroll: bool,
    /// 登場・退場のアニメーションのフレーム（PNG を base64 にしたもの）
    #[serde(default)]
    anim_in: Vec<String>,
    #[serde(default)]
    anim_out: Vec<String>,
}

/// 色補正の LUT（M6）。同じ補正のクリップは 1 つの LUT を使う
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LutReq {
    clips: Vec<String>,
    /// .cube の中身
    cube: String,
}

/// スタイルの画像（M6）：重ねる絵・見える範囲（PNG を base64 にしたもの）
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DecoReq {
    clip: String,
    #[serde(default)]
    order: Vec<String>,
    #[serde(default)]
    files: std::collections::HashMap<String, String>,
    #[serde(default)]
    extra: std::collections::HashMap<String, Value>,
    #[serde(default)]
    pads: std::collections::HashMap<String, i64>,
    #[serde(default)]
    filters: std::collections::HashMap<String, String>,
    #[serde(default)]
    seqs: std::collections::HashMap<String, usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportReq {
    id: String,
    out: String,
    project: Value,
    #[serde(default)]
    titles: Vec<TitleReq>,
    #[serde(default)]
    luts: Vec<LutReq>,
    #[serde(default)]
    decos: Vec<DecoReq>,
    /// 手ぶれ補正（クリップの id → フレームごとの動かし方）
    #[serde(default)]
    stabs: std::collections::HashMap<String, matsuko_core::export::Stab>,
    /// くり返して重ねる連番の画像（パーティクル。decos の seqs が番号で指す）
    #[serde(default)]
    seqs: Vec<Vec<String>>,
    /// トラックマット（クリップの id → 切り抜く方法）
    #[serde(default)]
    mattes: std::collections::HashMap<String, String>,
    width: u32,
    height: u32,
    fps: String,
    from: f64,
    to: f64,
    #[serde(default)]
    audio_only: bool,
    video_bitrate: u64,
    audio_bitrate: u64,
    /// 音声のサンプリング周波数（プロジェクト設定。既定は 48000）
    #[serde(default)]
    audio_rate: Option<u32>,
    /// ラウドネスを合わせる目標（LUFS。なしでそのまま）
    #[serde(default)]
    lufs: Option<f64>,
    /// DVD（ISO）にするとき
    #[serde(default)]
    dvd: Option<DvdReq>,
    /// 映像の形：h264（なければこれ）・prores・mjpeg・vp9
    #[serde(default)]
    codec: Option<String>,
    /// 詳しい設定
    #[serde(default)]
    tune: Option<matsuko_core::export::Tune>,
}

impl ExportReq {
    pub fn id(&self) -> &str {
        &self.id
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DvdReq {
    label: String,
    wide: bool,
    #[serde(default)]
    pal: bool,
    /// チャプターの始まり（書き出す範囲の先頭からの秒）
    #[serde(default)]
    chapters: Vec<f64>,
    /// メニューのページ（なければ、入れるとすぐ再生する）
    #[serde(default)]
    menu: Vec<MenuPage>,
}

/// DVD のメニューの 1 ページ。場所は [x, y, 幅, 高さ]（DVD の画素）
#[derive(Debug, Deserialize)]
pub struct MenuPage {
    /// 重ねる絵（PNG を base64 にしたもの）
    png: String,
    /// 本編の 1 コマを入れる所：[秒, x, y, 幅, 高さ]
    #[serde(default)]
    pics: Vec<(f64, u16, u16, u16, u16)>,
    buttons: Vec<MenuButton>,
}
#[derive(Debug, Deserialize)]
pub struct MenuButton {
    at: (u16, u16, u16, u16),
    /// この時刻（秒）のチャプターから再生
    #[serde(default)]
    play: Option<f64>,
    /// 開くページ（0 から）
    #[serde(default)]
    page: Option<usize>,
}

/// メニューのページを確かめて、絵を作業用のフォルダーに書く
fn dvd_menu(pages: &[MenuPage], pal: bool, work: &Path) -> Result<Vec<dvd::menu::Page>, String> {
    use dvd::menu::{Button, Go, Page, Rect, BUTTONS, PAGES};
    let bad = || "DVD のメニューの内容が正しくありません".to_string();
    let height = if pal { 576 } else { 480 };
    let rect = |x: u16, y: u16, w: u16, h: u16| {
        let fit = |a: u16, l: u16, max: u16| a as u32 + l as u32 <= max as u32;
        (w >= 16 && h >= 16 && y % 2 == 0 && h % 2 == 0 && fit(x, w, 720) && fit(y, h, height))
            .then_some(Rect { x, y, w, h })
            .ok_or_else(bad)
    };
    if pages.len() > PAGES {
        return Err(bad());
    }
    pages
        .iter()
        .enumerate()
        .map(|(k, p)| {
            if p.buttons.is_empty() || p.buttons.len() > BUTTONS || p.pics.len() > BUTTONS + 1 {
                return Err(bad());
            }
            let png = work.join(format!("menu{k}.png"));
            let data = base64::engine::general_purpose::STANDARD
                .decode(&p.png)
                .map_err(|_| bad())?;
            std::fs::write(&png, data).map_err(|e| e.to_string())?;
            let pics = p
                .pics
                .iter()
                .map(|&(t, x, y, w, h)| Ok((t, rect(x, y, w, h)?)))
                .collect::<Result<_, String>>()?;
            let buttons = p
                .buttons
                .iter()
                .map(|b| {
                    let go = match (b.play, b.page) {
                        (Some(t), None) => Go::Play(t),
                        (None, Some(n)) if n < pages.len() => Go::Page(n),
                        _ => return Err(bad()),
                    };
                    let rect = rect(b.at.0, b.at.1, b.at.2, b.at.3)?;
                    Ok(Button { rect, go })
                })
                .collect::<Result<_, String>>()?;
            Ok(Page { png, pics, buttons })
        })
        .collect()
}

pub fn emit(app: &AppHandle, id: &str, st: &str, p: f64, data: Value) {
    let _ = app.emit(
        "export-job",
        json!({"id": id, "state": st, "p": p, "data": data}),
    );
}

/// 同梱の FFmpeg にあるエンコーダーの名前
async fn all_encoders() -> Vec<String> {
    let out = tools::command("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .output()
        .await;
    let text = out
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default();
    text.lines()
        .filter_map(|l| l.split_whitespace().nth(1))
        .map(String::from)
        .collect()
}

/// 同梱の FFmpeg にある H.264 のエンコーダー（ハードウェアのもの、自動で使うものの順）
pub async fn available_encoders() -> Vec<String> {
    let have = all_encoders().await;
    HW_H264
        .iter()
        .chain(H264_ENCODERS)
        .filter(|e| have.iter().any(|h| h == *e))
        .map(|e| e.to_string())
        .collect()
}

/// H.264・AAC のほかに使えるエンコーダー（Mac 版の FFmpeg には、VP9・Opus・MP3 が入っていない）
#[tauri::command]
pub async fn export_codecs() -> Vec<String> {
    const WANT: &[&str] = &["prores_ks", "mjpeg", "libvpx-vp9", "libopus", "libmp3lame"];
    let mut v = all_encoders().await;
    v.retain(|e| {
        WANT.contains(&e.as_str())
            || HEVC_ENCODERS.contains(&e.as_str())
            || AV1_ENCODERS.contains(&e.as_str())
    });
    v
}

/// H.265・AV1 のエンコーダーのうち、この PC で実際に動くもの（自動で使う順）。
/// 同梱の FFmpeg に名前があっても、グラフィックボードなどがないと動かないので、短い映像で 1 回だけ試す
pub async fn modern_encoders() -> &'static Vec<String> {
    static OK: tokio::sync::OnceCell<Vec<String>> = tokio::sync::OnceCell::const_new();
    OK.get_or_init(|| async {
        let have = all_encoders().await;
        let mut jobs = vec![];
        for e in HEVC_ENCODERS.iter().chain(AV1_ENCODERS) {
            if have.iter().any(|h| h == e) {
                jobs.push((*e, tauri::async_runtime::spawn(works(e))));
            }
        }
        let mut v = vec![];
        for (e, j) in jobs {
            if j.await.unwrap_or(false) {
                v.push(e.to_string());
            }
        }
        v
    })
    .await
}

/// そのエンコーダーで、短い映像を作れるか
async fn works(enc: &'static str) -> bool {
    let mut c = tools::command("ffmpeg");
    c.args(["-v", "error", "-nostdin", "-f", "lavfi", "-i"])
        .arg("color=black:s=1280x720:r=30")
        .args(["-frames:v", "5"])
        .args(matsuko_core::export::encoder_args(
            enc,
            2_000_000,
            Fps { num: 30, den: 1 },
            &Default::default(),
        ))
        .args(["-f", "null", "-"])
        .kill_on_drop(true);
    matches!(
        tokio::time::timeout(Duration::from_secs(15), c.output()).await,
        Ok(Ok(o)) if o.status.success()
    )
}

/// 画面から：この PC で動く H.265・AV1 のエンコーダー
#[tauri::command]
pub async fn export_modern() -> Vec<String> {
    modern_encoders().await.clone()
}

/// 作業用のフォルダーがあるディスクの空き容量（バイト）
#[tauri::command]
pub fn export_space(app: AppHandle) -> Result<u64, String> {
    let d = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let at = d.ancestors().find(|p| p.is_dir()).unwrap_or(&d);
    fs4::available_space(at).map_err(|e| e.to_string())
}

/// 書き出しで試す順。環境設定で選んだものがあれば先に試す（だめなら自動の順へ）
async fn h264_encoders() -> Vec<String> {
    let all = available_encoders().await;
    let mut v: Vec<String> = all
        .iter()
        .filter(|e| H264_ENCODERS.contains(&e.as_str()))
        .cloned()
        .collect();
    let pick = crate::settings::opts().encoder;
    if !pick.is_empty() && all.contains(&pick) {
        v.retain(|e| *e != pick);
        v.insert(0, pick);
    }
    v
}

/// 画面から渡された内容を、組み立てに使う形にしたもの（書き出しと、3D のコマの取り出しで使う）
pub struct Prepared {
    pub project: Project,
    pub titles: Vec<TitleImage>,
    pub settings: Settings,
    pub work: PathBuf,
}

/// 作業用のフォルダーに画像・LUT を置き、設定を作る
pub fn prepare(app: &AppHandle, req: &ExportReq) -> Result<Prepared, String> {
    let project: Project = serde_json::from_value(req.project.clone())
        .map_err(|e| format!("プロジェクトを読めませんでした：{e}"))?;
    let work = work_dir(app, &req.id);
    std::fs::create_dir_all(&work)
        .map_err(|e| format!("作業用のフォルダーを作れませんでした：{e}"))?;
    let mut titles = vec![];
    let png = |d: &str, path: &std::path::Path| -> Result<(), String> {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(d.trim_start_matches("data:image/png;base64,"))
            .map_err(|e| e.to_string())?;
        std::fs::write(path, bytes).map_err(|e| e.to_string())
    };
    for (i, t) in req.titles.iter().enumerate() {
        let path = work.join(format!("title{i:03}.png"));
        png(&t.png, &path)?;
        let seq = |list: &[String], tag: &str| -> Result<Option<Seq>, String> {
            if list.is_empty() {
                return Ok(None);
            }
            for (j, d) in list.iter().enumerate() {
                png(d, &work.join(format!("title{i:03}_{tag}_{j:05}.png")))?;
            }
            Ok(Some(Seq {
                pattern: work.join(format!("title{i:03}_{tag}_%05d.png")),
                count: list.len() as u64,
            }))
        };
        let anim_in = seq(&t.anim_in, "in")?;
        let anim_out = seq(&t.anim_out, "out")?;
        titles.push(TitleImage {
            clip: t.clip.clone(),
            path,
            scroll: t.scroll,
            anim_in,
            anim_out,
        });
    }
    let mut luts = std::collections::HashMap::new();
    for (i, l) in req.luts.iter().enumerate() {
        let name = format!("lut{i:03}.cube");
        std::fs::write(work.join(&name), &l.cube).map_err(|e| e.to_string())?;
        for c in &l.clips {
            luts.insert(c.clone(), name.clone());
        }
    }
    for (i, list) in req.seqs.iter().enumerate() {
        for (j, d) in list.iter().enumerate() {
            png(d, &work.join(format!("seq{i:03}_{j:05}.png")))?;
        }
    }
    let mut decos = std::collections::HashMap::new();
    for (i, d) in req.decos.iter().enumerate() {
        let mut files = std::collections::HashMap::new();
        for (u, data) in &d.files {
            let safe: String = u.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
            let p = work.join(format!("deco{i:03}_{safe}.png"));
            png(data, &p)?;
            files.insert(u.clone(), p);
        }
        // 2 つ目からのエフェクトの値（クリップと同じ項目名）
        let mut extra = std::collections::HashMap::new();
        for (k, v) in &d.extra {
            let c: matsuko_core::model::Clip =
                serde_json::from_value(v.clone()).unwrap_or_default();
            extra.insert(k.clone(), c);
        }
        decos.insert(
            d.clip.clone(),
            Deco {
                order: d.order.clone(),
                files,
                extra,
                pads: d.pads.clone(),
                filters: d.filters.clone(),
                seqs: d
                    .seqs
                    .iter()
                    .filter(|(_, i)| **i < req.seqs.len())
                    .map(|(k, i)| {
                        let q = Seq {
                            pattern: work.join(format!("seq{i:03}_%05d.png")),
                            count: req.seqs[*i].len() as u64,
                        };
                        (k.clone(), q)
                    })
                    .collect(),
            },
        );
    }
    let settings = Settings {
        width: req.width.max(16) / 2 * 2,
        height: req.height.max(16) / 2 * 2,
        fps: Fps::parse(&req.fps),
        from: req.from,
        to: req.to,
        audio_only: req.audio_only,
        video_bitrate: req.video_bitrate,
        audio_bitrate: req.audio_bitrate,
        audio_rate: req.audio_rate.unwrap_or(48_000),
        luts,
        decos,
        stabs: req.stabs.clone(),
        mattes: req.mattes.clone(),
        mask_dir: state(app)
            .current()
            .map(|p| p.cache("mask"))
            .unwrap_or_default(),
        audio_pcm: None,
        tune: req.tune.clone().unwrap_or_default(),
        alpha: false,
    };
    Ok(Prepared {
        project,
        titles,
        settings,
        work,
    })
}

/// ネストしたシーケンスの映像を、透明つきの動画（MOV）にする。書き出し job の作業用のフォルダーに置き、その場所を返す
/// （フォルダーは、書き出しが終わったとき、または export_nest_end で片付ける）
#[tauri::command]
pub async fn export_nest(
    app: AppHandle,
    req: ExportReq,
    job: String,
    n: u32,
) -> Result<String, String> {
    let have = all_encoders().await;
    let encoders: Vec<String> = matsuko_core::export::ALPHA_ENCODERS
        .iter()
        .filter(|e| have.iter().any(|h| h == *e))
        .map(|e| e.to_string())
        .collect();
    let cancel = Arc::new(AtomicBool::new(false));
    app.state::<Exports>().begin(&job, cancel.clone());
    let app2 = app.clone();
    let job2 = job.clone();
    let r = tauri::async_runtime::spawn_blocking(move || {
        let Prepared {
            project,
            titles,
            mut settings,
            work,
        } = prepare(&app2, &req)?;
        settings.alpha = true;
        let dir = work_dir(&app2, &job2);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let out = dir.join(format!("nest{n:03}.mov"));
        let mut last = Instant::now() - Duration::from_secs(1);
        let r = matsuko_core::run::export(
            &tools::tool_path("ffmpeg"),
            &project,
            &titles,
            &settings,
            &work,
            &out,
            &encoders,
            &cancel,
            |p| {
                if last.elapsed() > Duration::from_millis(250) {
                    last = Instant::now();
                    emit(&app2, &job2, "progress", p, json!({"step": "nest"}));
                }
            },
        );
        matsuko_core::run::clean(&work);
        r.map(|_| out.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    app.state::<Exports>().end(&job);
    r
}

/// 書き出しに進まなかったとき：ネストしたシーケンスの映像を片付ける
#[tauri::command]
pub fn export_nest_end(app: AppHandle, job: String) {
    matsuko_core::run::clean(&work_dir(&app, &job));
}

/// 書き出し id の作業用のフォルダー
fn work_dir(app: &AppHandle, id: &str) -> PathBuf {
    app.path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir())
        .join("export")
        .join(crate::project_safe_id(id))
}

/// 書き出しを始める。すぐに戻り、進み具合と結果は "export-job" で届く
#[tauri::command]
pub async fn export_start(app: AppHandle, req: ExportReq) -> Result<(), String> {
    let out = PathBuf::from(&req.out);
    if !app
        .state::<Exports>()
        .outputs
        .lock()
        .unwrap()
        .contains(&out)
    {
        return Err("書き出す場所を選び直してください".into());
    }
    let is_iso = out
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("iso"));
    if is_iso != req.dvd.is_some() {
        return Err("書き出す場所を選び直してください".into());
    }
    let Prepared {
        project,
        titles,
        mut settings,
        work,
    } = prepare(&app, &req)?;
    let menu = match &req.dvd {
        Some(d) => {
            dvd_menu(&d.menu, d.pal, &work).inspect_err(|_| matsuko_core::run::clean(&work))?
        }
        None => Vec::new(),
    };
    let mut encoders = match req.codec.as_deref() {
        Some("prores") => vec!["prores_ks".to_string()],
        Some("mjpeg") => vec!["mjpeg".to_string()],
        Some("vp9") => vec!["libvpx-vp9".to_string()],
        Some(c @ ("hevc" | "av1")) => {
            let list = matsuko_core::export::codec_encoders(c);
            let mut v = modern_encoders().await.clone();
            v.retain(|e| list.contains(&e.as_str()));
            if v.is_empty() {
                return Err(format!(
                    "この PC には、{} で書き出せる機能がありません。H.264 を選んでください",
                    if c == "hevc" { "H.265" } else { "AV1" }
                ));
            }
            // 書き出しの設定・環境設定で選んだグラフィックボードがあれば、先に試す
            let pick = settings.tune.encoder.clone().unwrap_or_else(|| {
                crate::settings::opts()
                    .encoder
                    .replacen("h264_", &format!("{c}_"), 1)
            });
            if let Some(i) = v.iter().position(|e| *e == pick) {
                let e = v.remove(i);
                v.insert(0, e);
            }
            v
        }
        _ => h264_encoders().await,
    };
    // 書き出しの設定で選んだエンコーダーを先に試す（だめなら自動の順へ）
    if let Some(e) = settings.tune.encoder.clone() {
        if e.starts_with("h264_") || e.starts_with("lib") {
            let all = available_encoders().await;
            if all.contains(&e) && encoders.iter().any(|x| all.contains(x)) {
                encoders.retain(|x| *x != e);
                encoders.insert(0, e);
            }
        }
    }
    let cancel = Arc::new(AtomicBool::new(false));
    app.state::<Exports>()
        .running
        .lock()
        .unwrap()
        .push((req.id.clone(), cancel.clone()));
    let id = req.id.clone();
    let lufs = req.lufs;
    let dvd = req.dvd.map(|d| dvd::Disc {
        menu,
        label: d.label,
        standard: if d.pal {
            dvd::Standard::Pal
        } else {
            dvd::Standard::Ntsc
        },
        wide: d.wide,
        chapters: d.chapters,
        time: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |t| t.as_secs()),
    });
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = tools::tool_path("ffmpeg");
        let mut last = Instant::now() - Duration::from_secs(1);
        let mut tell = |p: f64| {
            if last.elapsed() > Duration::from_millis(250) {
                last = Instant::now();
                emit(&app2, &id, "progress", p, Value::Null);
            }
        };
        // 音は音声エンジン（プレビューと同じ混ぜ方）で作り、FFmpeg は AAC にするだけ。全体の 1 割を音の準備にあてる
        const AW: f64 = 0.1;
        let pcm = work.join("mix.f32");
        let r = crate::audio::mix_for_export(&app2, &project, &cancel, |p| tell(p * AW * 0.5))
            .and_then(|mix| {
                let (t0, t1) = settings.audio_range();
                matsuko_audio::render::render_file(Arc::new(mix), t0, t1, &pcm, &cancel, |p| {
                    tell(AW * 0.5 + p * AW * 0.5)
                })
            })
            .and_then(|_| match lufs {
                Some(t) => matsuko_audio::render::normalize_file(&pcm, t, &cancel).map(|_| ()),
                None => Ok(()),
            })
            .and_then(|_| {
                settings.audio_pcm = Some(pcm.clone());
                // DVD は、いったん MP4 にしてから DVD の形にする
                let (mp4, part) = match dvd {
                    Some(_) => (work.join("dvd.mp4"), 0.7),
                    None => (out.clone(), 1.0),
                };
                let done = matsuko_core::run::export(
                    &ffmpeg,
                    &project,
                    &titles,
                    &settings,
                    &work,
                    &mp4,
                    &encoders,
                    &cancel,
                    |p| tell(AW + p * part * (1.0 - AW)),
                )?;
                if let Some(d) = &dvd {
                    let (t0, t1) = settings.audio_range();
                    dvd::make(&ffmpeg, &mp4, &pcm, &out, &work, t1 - t0, d, &cancel, |p| {
                        tell(AW + (part + p * (1.0 - part)) * (1.0 - AW))
                    })?;
                }
                Ok(done)
            });
        matsuko_core::run::clean(&work);
        app2.state::<Exports>()
            .running
            .lock()
            .unwrap()
            .retain(|(j, _)| j != &id);
        match r {
            Ok(done) => {
                state(&app2).allow(&app2, &out);
                let size = std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
                emit(
                    &app2,
                    &id,
                    "done",
                    1.0,
                    json!({"out": out.to_string_lossy(), "elapsed": done.elapsed, "encoder": done.encoder, "size": size}),
                );
            }
            Err(e) => {
                if out.is_file() && (is_iso || cancel.load(Ordering::Relaxed)) {
                    let _ = std::fs::remove_file(&out);
                }
                emit(&app2, &id, "error", 0.0, json!({"message": e}));
            }
        }
    });
    Ok(())
}

/// 書き出しを中止する
#[tauri::command]
pub fn export_cancel(app: AppHandle, id: String) {
    for (j, c) in app.state::<Exports>().running.lock().unwrap().iter() {
        if *j == id {
            c.store(true, Ordering::Relaxed);
        }
    }
}

/// アプリを終えるとき：動いている書き出しをすべて止める
pub fn cancel_all(app: &AppHandle) {
    for (_, c) in app.state::<Exports>().running.lock().unwrap().iter() {
        c.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 画面側の送る形（src/ui/dvdMenu.ts）を読めて、画面の外のボタンやないページは断る
    #[test]
    fn reads_the_dvd_menu() {
        let dir = std::env::temp_dir().join(format!("matsuko-menu-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let read = |button: &str| {
            let j = format!(
                r#"[{{"png":"AAAA","pics":[[12,0,0,720,480],[0.2,79,92,171,114]],"buttons":[{button}]}}]"#
            );
            dvd_menu(
                &serde_json::from_str::<Vec<MenuPage>>(&j).unwrap(),
                false,
                &dir,
            )
        };
        let ok =
            read(r#"{"at":[63,306,169,44],"play":0},{"at":[63,366,169,42],"page":0}"#).unwrap();
        assert_eq!((ok[0].pics.len(), ok[0].buttons.len()), (2, 2));
        assert!(read(r#"{"at":[700,306,169,44],"play":0}"#).is_err());
        assert!(read(r#"{"at":[63,366,169,42],"page":1}"#).is_err());
        assert!(read(r#"{"at":[63,366,169,42]}"#).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
