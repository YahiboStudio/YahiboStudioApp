//! 音声エンジン（matsuko-audio）を画面とつなぐ（docs/audio-plan.md の段階 1）。
//!
//! - プレビュー：画面が音声トラックのクリップを渡す（audio_set）。素材は FFmpeg で 48kHz・f32 にしてキャッシュに置き、
//!   cpal で鳴らす。画面はエンジンの位置（audio_pos）に映像の時計を合わせる
//! - 書き出し：同じ混ぜ方で範囲をファイルにして、FFmpeg は AAC にするだけ（mix_for_export）
//!
//! cpal のストリームは OS によってスレッドをまたげないので、出力用のスレッドを 1 つ作り、その中で持つ。

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock, Weak};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, StreamTrait};
use matsuko_audio::feed::Feed;
use matsuko_audio::loud::Reading;
use matsuko_audio::mix::audible_media;
use matsuko_audio::mix::denoise_of;
use matsuko_audio::{decode, denoise, Mix, Pcm, SR};
use matsuko_core::model::{Media, Project};
use tauri::{AppHandle, Emitter, Manager};

use crate::state::state;

/// 開いている素材の音（同じキャッシュのファイルは 1 つを使い回す）
fn pcm_registry() -> &'static Mutex<HashMap<PathBuf, Weak<Pcm>>> {
    static R: OnceLock<Mutex<HashMap<PathBuf, Weak<Pcm>>>> = OnceLock::new();
    R.get_or_init(Default::default)
}
fn open_pcm(path: &Path) -> Option<Arc<Pcm>> {
    let mut r = pcm_registry().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(p) = r.get(path).and_then(Weak::upgrade) {
        return Some(p);
    }
    let p = Arc::new(Pcm::open(path).ok()?);
    r.retain(|_, w| w.strong_count() > 0);
    r.insert(path.to_path_buf(), Arc::downgrade(&p));
    Some(p)
}

/// キャッシュのフォルダー：開いているプロジェクトの cache/pcm（なければアプリのキャッシュ）
pub(crate) fn pcm_dir(app: &AppHandle) -> PathBuf {
    state(app)
        .current()
        .map(|p| p.cache("pcm"))
        .unwrap_or_else(|| {
            app.path()
                .app_cache_dir()
                .unwrap_or_else(|_| std::env::temp_dir())
                .join("pcm")
        })
}

fn media_path(m: &Media) -> Option<PathBuf> {
    m.path
        .as_deref()
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
}

/// 先に作っておくもの：素材のキャッシュ（FFmpeg）と、ノイズを除いたもの（強さ %）
#[derive(Debug, Clone, PartialEq)]
enum Job {
    Decode(PathBuf),
    Denoise(PathBuf, u8),
}

/// 鳴らす素材のうち、キャッシュがまだないもの。dn はノイズ除去を使えるか
fn missing(p: &Project, dir: &Path, dn: bool) -> Vec<Job> {
    let mut out: Vec<Job> = vec![];
    for c in &p.clips {
        let Some(m) = c.m.as_deref().and_then(|id| p.media(id)) else {
            continue;
        };
        if !audible_media(m) {
            continue;
        }
        let Some(src) = media_path(m) else { continue };
        let cache = decode::cache_path(dir, &src);
        if !cache.is_file() {
            let j = Job::Decode(src.clone());
            if src.is_file() && !out.contains(&j) {
                out.push(j);
            }
        }
        let st = if dn {
            p.track(&c.tr).and_then(denoise_of)
        } else {
            None
        };
        if let Some(st) = st {
            let j = Job::Denoise(cache.clone(), st);
            if !denoise::cache_path(&cache, st).is_file() && !out.contains(&j) {
                out.push(j);
            }
        }
    }
    // 素材の読み込みを先に
    out.sort_by_key(|j| matches!(j, Job::Denoise(..)));
    out
}

/// キャッシュのある素材だけで混ぜるものを作る（ノイズを除いたものがまだなければ、元の音で）
fn build(p: &Project, dir: &Path) -> Mix {
    Mix::build(p, |m, dn| {
        let c = decode::cache_path(dir, &media_path(m)?);
        if let Some(st) = dn {
            let d = denoise::cache_path(&c, st);
            if d.is_file() {
                return open_pcm(&d);
            }
        }
        if c.is_file() {
            open_pcm(&c)
        } else {
            None
        }
    })
}

/// プレビュー用：プラグインも差す
fn build_live(p: &Project, dir: &Path) -> Mix {
    let mut m = build(p, dir);
    crate::plug::attach_live(&mut m);
    m
}

/// 今のプロジェクトで混ぜるものを作り直す（プラグインの遅れが変わったとき）
pub fn rebuild(app: &AppHandle) {
    let eng = app.state::<AudioEngine>();
    let p = eng
        .project
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .1
        .clone();
    if let Some(p) = p {
        eng.push(build_live(&p, &pcm_dir(app)));
    }
}

/// 1 つ作る。model はノイズ除去のモデル（はじめて要るときに開く）
fn run_job(
    app: &AppHandle,
    j: &Job,
    dir: &Path,
    model: &mut Option<crate::dfn::Dfn>,
    cancel: &AtomicBool,
    progress: impl FnMut(f64),
) -> Result<(), String> {
    match j {
        Job::Decode(src) => {
            decode::ensure(|| crate::tools::std_command("ffmpeg"), dir, src, cancel)?;
        }
        Job::Denoise(cache, st) => {
            if model.is_none() {
                *model = Some(crate::dfn::Dfn::open(app)?);
            }
            denoise::ensure(cache, *st, model.as_mut().unwrap(), cancel, progress)?;
        }
    }
    Ok(())
}

/// 書き出し用：素材をすべてキャッシュにしてから、混ぜるものを作る。progress は 0〜1（素材の読み込み・ノイズ除去）
pub fn mix_for_export(
    app: &AppHandle,
    p: &Project,
    cancel: &AtomicBool,
    mut progress: impl FnMut(f64),
) -> Result<Mix, String> {
    let dir = pcm_dir(app);
    let dn = crate::dfn::installed(app);
    let mut model = None;
    // 読み込みが終わってから、ノイズ除去の分がわかる
    for round in 0..2 {
        let todo = missing(p, &dir, dn);
        let n = todo.len().max(1) as f64;
        for (i, j) in todo.iter().enumerate() {
            let base = round as f64 * 0.5;
            run_job(app, j, &dir, &mut model, cancel, |f| {
                progress(base + 0.5 * (i as f64 + f) / n)
            })?;
        }
    }
    progress(1.0);
    let mut m = build(p, &dir);
    let errs = crate::plug::attach_fresh(&mut m);
    if !errs.is_empty() {
        return Err(format!("プラグインを開けません（{}）", errs.join("、")));
    }
    Ok(m)
}

/* ---------------- プレビュー ---------------- */

/// 出力のスレッドと分け合う状態
struct Shared {
    playing: AtomicBool,
    /// 次に混ぜるタイムラインのフレーム。再生を始めるときは seek に入れ、出力のスレッドが受け取る
    seek: AtomicI64,
    /// 最後に鳴らし始めた音の位置（秒、f64 のビット）と、そのときの時刻（start からのマイクロ秒）、出力の遅れ（秒）
    heard: AtomicU64,
    heard_at: AtomicU64,
    latency: AtomicU64,
    start: Instant,
    new_mix: Mutex<Option<Arc<Mix>>>,
    /// 鍵盤で弾いた音（トラック・高さ・強さ。強さ 0 で離す）
    notes: Mutex<Vec<(String, i32, f64)>>,
    dead: AtomicBool,
    /// メーター：画面が取り出すまでのピーク（倍）と、いまのラウドネス
    meters: Mutex<Meters>,
}

#[derive(Default)]
struct Meters {
    peaks: HashMap<String, [f32; 2]>,
    lufs: Option<Reading>,
}

#[derive(Default)]
pub struct AudioEngine {
    shared: Mutex<Option<Arc<Shared>>>,
    /// 画面から最後に受け取ったプロジェクトと、その番号（読み込みが終わったら、最新のもので作り直す）
    project: Arc<Mutex<(u64, Option<Project>)>>,
    decoding: Arc<AtomicBool>,
    /// 最後に作った混ぜるもの（出力を作り直したときに渡す）
    last: Mutex<Option<Arc<Mix>>>,
}

const NO_SEEK: i64 = i64::MIN;

fn f64_store(a: &AtomicU64, v: f64) {
    a.store(v.to_bits(), Ordering::Relaxed);
}
fn f64_load(a: &AtomicU64) -> f64 {
    f64::from_bits(a.load(Ordering::Relaxed))
}

/// 出力のスレッドで、合図（seek・new_mix）を受け取ってから混ぜた音を渡す
/// 戻り値：音を渡したか（止まっていて、鍵盤の音もなければ false）
fn pull(feed: &mut Feed, sh: &Shared, n: usize, put: impl FnMut(usize, f32, f32)) -> bool {
    let playing = sh.playing.load(Ordering::Relaxed);
    if let Ok(mut q) = sh.notes.try_lock() {
        if !q.is_empty() {
            take_mix(feed, sh);
        }
        for (t, p, v) in q.drain(..) {
            feed.play_note(&t, p, v);
        }
    }
    if !playing {
        if !feed.live_active() {
            return false;
        }
        take_mix(feed, sh);
        feed.pull_live(n, put);
        return true;
    }
    let s = sh.seek.swap(NO_SEEK, Ordering::Relaxed);
    if s != NO_SEEK {
        feed.seek(s as f64 / SR as f64);
    }
    take_mix(feed, sh);
    // 今回の頭の音が、タイムラインのどこか
    f64_store(&sh.heard, feed.head());
    sh.heard_at
        .store(sh.start.elapsed().as_micros() as u64, Ordering::Relaxed);
    feed.pull(n, put);
    if let Ok(mut m) = sh.meters.try_lock() {
        let (pk, rd) = feed.meters();
        let mut add = |k: String, v: [f32; 2]| {
            let e = m.peaks.entry(k).or_insert([0.0; 2]);
            e[0] = e[0].max(v[0]);
            e[1] = e[1].max(v[1]);
        };
        for (id, v) in pk.tracks.into_iter().chain(pk.buses) {
            add(id, v);
        }
        add("master".into(), pk.master);
        m.lufs = Some(rd);
    }
    true
}
fn take_mix(feed: &mut Feed, sh: &Shared) {
    if let Ok(mut g) = sh.new_mix.try_lock() {
        if let Some(m) = g.take() {
            feed.set_mix(m);
        }
    }
}

fn pick_config(dev: &cpal::Device) -> Result<cpal::SupportedStreamConfig, String> {
    // 48kHz・ステレオ以上で出せるなら、それを使う（直さずに済む）
    if let Ok(list) = dev.supported_output_configs() {
        for r in list {
            if r.channels() >= 2
                && r.min_sample_rate().0 <= SR
                && r.max_sample_rate().0 >= SR
                && r.sample_format() == cpal::SampleFormat::F32
            {
                return Ok(r.with_sample_rate(cpal::SampleRate(SR)));
            }
        }
    }
    dev.default_output_config()
        .map_err(|e| format!("音声を出力できません：{e}"))
}

fn run_output(sh: Arc<Shared>, ready: mpsc::Sender<Result<(), String>>) {
    let r = (|| -> Result<cpal::Stream, String> {
        let host = cpal::default_host();
        let dev = crate::settings::output_device(&host)
            .ok_or("オーディオ出力デバイスが見つかりません")?;
        let cfg = pick_config(&dev)?;
        let ch = cfg.channels() as usize;
        let rate = cfg.sample_rate().0;
        let fmt = cfg.sample_format();
        let sc: cpal::StreamConfig = cfg.into();
        macro_rules! stream {
            ($sc:expr, $t:ty, $conv:expr) => {{
                let sh = sh.clone();
                let mut out = Feed::new(rate);
                let err = {
                    let sh = sh.clone();
                    move |_e: cpal::StreamError| sh.dead.store(true, Ordering::Relaxed)
                };
                dev.build_output_stream(
                    $sc,
                    move |data: &mut [$t], info: &cpal::OutputCallbackInfo| {
                        let ts = info.timestamp();
                        if let Some(d) = ts.playback.duration_since(&ts.callback) {
                            f64_store(&sh.latency, d.as_secs_f64());
                        }
                        let n = data.len() / ch.max(1);
                        if sh.dead.load(Ordering::Relaxed) {
                            for v in data.iter_mut() {
                                *v = $conv(0.0);
                            }
                            return;
                        }
                        // 音を作る途中で失敗しても、アプリを落とさない（Mac の CoreAudio の中では、失敗がそのまま
                        // アプリの終了になるため）。無音にして、この出力を終える（次に鳴らすときに作り直す）
                        let ok = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        pull(&mut out, &sh, n, |i, l, r| {
                            let f = &mut data[i * ch..(i + 1) * ch];
                            if ch == 1 {
                                f[0] = $conv((l + r) * 0.5);
                            } else {
                                f[0] = $conv(l);
                                f[1] = $conv(r);
                                for x in f.iter_mut().skip(2) {
                                    *x = $conv(0.0);
                                }
                            }
                        })
                        }));
                        if !matches!(ok, Ok(true)) {
                            if ok.is_err() {
                                sh.dead.store(true, Ordering::Relaxed);
                            }
                            for v in data.iter_mut() {
                                *v = $conv(0.0);
                            }
                        }
                    },
                    err,
                    None,
                )
            }};
        }
        let build = |sc: &cpal::StreamConfig| match fmt {
            cpal::SampleFormat::F32 => stream!(sc, f32, |v: f32| v.clamp(-1.0, 1.0)),
            cpal::SampleFormat::I16 => {
                stream!(sc, i16, |v: f32| (v.clamp(-1.0, 1.0) * 32767.0) as i16)
            }
            cpal::SampleFormat::U16 => stream!(sc, u16, |v: f32| ((v.clamp(-1.0, 1.0) * 32767.0)
                + 32768.0) as u16),
            cpal::SampleFormat::I32 => stream!(sc, i32, |v: f32| (v.clamp(-1.0, 1.0) as f64
                * 2147483647.0)
                as i32),
            _ => Err(cpal::BuildStreamError::StreamConfigNotSupported),
        };
        if !matches!(
            fmt,
            cpal::SampleFormat::F32
                | cpal::SampleFormat::I16
                | cpal::SampleFormat::U16
                | cpal::SampleFormat::I32
        ) {
            return Err(format!("この形式の音声は出力できません（{fmt}）"));
        }
        // バッファの大きさ（環境設定）。機器が受け付けなければ、機器に任せる
        let buf = crate::settings::opts().buffer;
        let s = if buf > 0 {
            let mut fixed = sc.clone();
            fixed.buffer_size = cpal::BufferSize::Fixed(buf);
            build(&fixed).or_else(|_| build(&sc))
        } else {
            build(&sc)
        }
        .map_err(|e| format!("音声を出力できません：{e}"))?;
        s.play().map_err(|e| format!("音声を出力できません：{e}"))?;
        Ok(s)
    })();
    match r {
        Ok(stream) => {
            let _ = ready.send(Ok(()));
            // ストリームはこのスレッドで持ち続ける（機器がなくなったら終える）
            while !sh.dead.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(200));
            }
            drop(stream);
        }
        Err(e) => {
            sh.dead.store(true, Ordering::Relaxed);
            let _ = ready.send(Err(e));
        }
    }
}

impl AudioEngine {
    /// 出力を用意する（なければ作る。機器がなくなっていたら作り直す）
    fn output(&self) -> Result<Arc<Shared>, String> {
        let mut g = self.shared.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(s) = g.as_ref() {
            if !s.dead.load(Ordering::Relaxed) {
                return Ok(s.clone());
            }
        }
        let sh = Arc::new(Shared {
            playing: AtomicBool::new(false),
            seek: AtomicI64::new(NO_SEEK),
            heard: AtomicU64::new(0),
            heard_at: AtomicU64::new(0),
            latency: AtomicU64::new(0),
            start: Instant::now(),
            new_mix: Mutex::new(self.last.lock().unwrap_or_else(|e| e.into_inner()).clone()),
            notes: Mutex::new(vec![]),
            dead: AtomicBool::new(false),
            meters: Mutex::new(Meters::default()),
        });
        let (tx, rx) = mpsc::channel();
        let s2 = sh.clone();
        std::thread::Builder::new()
            .name("matsuko-audio-out".into())
            .spawn(move || run_output(s2, tx))
            .map_err(|e| e.to_string())?;
        rx.recv_timeout(Duration::from_secs(5))
            .map_err(|_| "オーディオ出力デバイスが応答しません".to_string())??;
        *g = Some(sh.clone());
        Ok(sh)
    }

    /// 出力を作り直す（環境設定で機器・バッファを変えたとき）。次に鳴らすときに新しく作る
    pub fn reopen(&self) {
        if let Some(s) = self.shared.lock().unwrap_or_else(|e| e.into_inner()).take() {
            s.playing.store(false, Ordering::Relaxed);
            s.dead.store(true, Ordering::Relaxed);
        }
    }

    /// 鳴らしているか
    pub fn is_playing(&self) -> bool {
        self.shared
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|s| s.playing.load(Ordering::Relaxed))
    }

    /// 鍵盤で弾く（止まっていても鳴る。vel は 0〜127、0 で離す）
    pub fn note(&self, tr: &str, key: i32, vel: f64) -> Result<(), String> {
        let sh = self.output()?;
        sh.notes
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push((tr.into(), key, vel));
        Ok(())
    }
    /// 出力を先に用意しておく（はじめの 1 音が遅れないように）
    pub fn warm(&self) {
        let _ = self.output();
    }
    /// いま聞こえている音の、タイムラインの位置（秒）。鳴らしていなければ None
    pub fn heard(&self) -> Option<f64> {
        let s = self
            .shared
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()?;
        if !s.playing.load(Ordering::Relaxed) || s.dead.load(Ordering::Relaxed) {
            return None;
        }
        let at = s.heard_at.load(Ordering::Relaxed) as f64 / 1e6;
        let now = s.start.elapsed().as_secs_f64();
        Some(f64_load(&s.heard) + (now - at) - f64_load(&s.latency))
    }

    fn push(&self, mix: Mix) {
        let m = Arc::new(mix);
        *self.last.lock().unwrap_or_else(|e| e.into_inner()) = Some(m.clone());
        if let Some(s) = self
            .shared
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
        {
            *s.new_mix.lock().unwrap_or_else(|e| e.into_inner()) = Some(m);
        }
    }
}

/// 画面から音声トラックのクリップを受け取る。キャッシュのない素材は後ろで読み込み、終わるたびに作り直す。
/// 返すのは、まだ読み込んでいる素材の数
#[tauri::command]
pub async fn audio_set(app: AppHandle, project: Project) -> usize {
    let eng = app.state::<AudioEngine>();
    let dir = pcm_dir(&app);
    let dn = crate::dfn::installed(&app);
    let todo = missing(&project, &dir, dn);
    let mix = build_live(&project, &dir);
    {
        let mut g = eng.project.lock().unwrap_or_else(|e| e.into_inner());
        g.0 += 1;
        g.1 = Some(project);
    }
    eng.push(mix);
    let n = todo.len();
    if n > 0 && !eng.decoding.swap(true, Ordering::SeqCst) {
        let (proj, busy, app2) = (eng.project.clone(), eng.decoding.clone(), app.clone());
        std::thread::spawn(move || {
            let never = AtomicBool::new(false);
            // 作れなかったものは使わない（何度も試さない）
            let mut failed: Vec<Job> = vec![];
            let mut model = None;
            loop {
                let p = proj.lock().unwrap_or_else(|e| e.into_inner()).1.clone();
                let Some(p) = p else { break };
                let todo = missing(&p, &dir, crate::dfn::installed(&app2));
                let left = todo.iter().filter(|j| !failed.contains(j)).count();
                let Some(j) = todo.into_iter().find(|s| !failed.contains(s)) else {
                    break;
                };
                let dnj = matches!(j, Job::Denoise(..));
                let mut last = Instant::now();
                let r = run_job(&app2, &j, &dir, &mut model, &never, |f| {
                    if dnj && last.elapsed().as_millis() > 300 {
                        last = Instant::now();
                        let _ = app2.emit("audio-prep", serde_json::json!({"dn": f, "left": left}));
                    }
                });
                if let Err(e) = r {
                    log::warn!("音声の準備に失敗しました：{j:?} {e}");
                    if dnj {
                        let _ = app2.emit("audio-prep", serde_json::json!({"error": e}));
                    }
                    failed.push(j);
                    continue;
                }
                let latest = proj.lock().unwrap_or_else(|e| e.into_inner()).1.clone();
                if let Some(lp) = latest {
                    app2.state::<AudioEngine>().push(build_live(&lp, &dir));
                }
            }
            let _ = app2.emit("audio-prep", serde_json::json!({"left": 0}));
            busy.store(false, Ordering::SeqCst);
            if let Some(lp) = proj.lock().unwrap_or_else(|e| e.into_inner()).1.clone() {
                app2.state::<AudioEngine>().push(build_live(&lp, &dir));
            }
        });
    }
    n
}

/// スペクトログラム（段階 4 の波形の画面）：素材のデコード済みの音の a〜b 秒を、cols 列 × bins 段の明るさ（0〜255）にして返す。
/// まだデコードしていなければ Err
#[tauri::command]
pub async fn audio_spec(
    app: AppHandle,
    path: String,
    a: f64,
    b: f64,
    cols: usize,
    bins: usize,
) -> Result<tauri::ipc::Response, String> {
    let c = decode::cache_path(&pcm_dir(&app), Path::new(&path));
    if !c.exists() {
        return Err("まだ読み込んでいます".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let p = Pcm::open(&c).map_err(|e| e.to_string())?;
        Ok(tauri::ipc::Response::new(matsuko_audio::spec::spectrogram(
            &p, a, b, cols, bins,
        )))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 細かい波形（オーディオページの音声タイムライン、段階 D）：素材のデコード済みの音の a〜b 秒を cols 列にした
/// 列ごと・左右ごとの [上, 下, 実効値]（f32 の little-endian）。まだデコードしていなければ Err
#[tauri::command]
pub async fn audio_peaks(
    app: AppHandle,
    path: String,
    a: f64,
    b: f64,
    cols: usize,
) -> Result<tauri::ipc::Response, String> {
    let c = decode::cache_path(&pcm_dir(&app), Path::new(&path));
    if !c.exists() {
        return Err("まだ読み込んでいます".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let p = Pcm::open(&c).map_err(|e| e.to_string())?;
        let v = matsuko_audio::peaks::peaks(&p, a, b, cols);
        let mut out = Vec::with_capacity(v.len() * 4);
        for x in v {
            out.extend_from_slice(&x.to_le_bytes());
        }
        Ok(tauri::ipc::Response::new(out))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 自動調整の解析（段階 7）：素材のデコード済みの音を 0.1 秒ごとに解析した f32 の並び（matsuko_audio::analyze）。
/// まだデコードしていなければ Err
#[tauri::command]
pub async fn audio_analyze(app: AppHandle, path: String) -> Result<tauri::ipc::Response, String> {
    let c = decode::cache_path(&pcm_dir(&app), Path::new(&path));
    if !c.exists() {
        return Err("まだ読み込んでいます".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let p = Pcm::open(&c).map_err(|e| e.to_string())?;
        let v = matsuko_audio::analyze::analyze(&p);
        let mut b = Vec::with_capacity(v.len() * 4);
        for x in v {
            b.extend_from_slice(&x.to_le_bytes());
        }
        Ok(tauri::ipc::Response::new(b))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// タイムラインの t 秒から鳴らす
#[tauri::command]
pub async fn audio_play(app: AppHandle, t: f64) -> Result<(), String> {
    let sh = app.state::<AudioEngine>().output()?;
    sh.seek
        .store((t.max(0.0) * SR as f64).round() as i64, Ordering::Relaxed);
    f64_store(&sh.heard, t);
    sh.heard_at
        .store(sh.start.elapsed().as_micros() as u64, Ordering::Relaxed);
    sh.playing.store(true, Ordering::Relaxed);
    Ok(())
}

/// 鍵盤で弾く（画面のピアノロールの鍵盤・音色を選んだとき）。vel は 0〜127、0 で離す
#[tauri::command]
pub async fn audio_note(app: AppHandle, tr: String, key: i32, vel: f64) -> Result<(), String> {
    app.state::<AudioEngine>().note(&tr, key, vel)
}

/// MIDI クリップを、楽器のプラグインで音にする（「音声に変換」）。project は、そのクリップと音源だけのもの。
/// 48kHz・ステレオの f32（左右交互、little-endian）を返す。len 秒のあと、音が消えるまで（長くて 10 秒）続ける
#[tauri::command]
pub async fn audio_bounce(
    app: AppHandle,
    project: Project,
    len: f64,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mix = mix_for_export(&app, &project, &AtomicBool::new(false), |_| {})?;
        let v = matsuko_audio::mix::bounce(mix, len, 10.0);
        let mut b = Vec::with_capacity(v.len() * 4);
        for x in v {
            b.extend_from_slice(&x.to_le_bytes());
        }
        Ok(tauri::ipc::Response::new(b))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// ネストしたシーケンス（seq）の音を 1 本に混ぜて、キャッシュのフォルダーに WAV で置く。長さは len 秒（余韻は切る）。
/// 返事：[場所の長さ（u32・little-endian）][場所（UTF-8）][48kHz・ステレオの f32]。同じシーケンスの前の WAV は消す
#[tauri::command]
pub async fn audio_nest(
    app: AppHandle,
    project: Project,
    len: f64,
    seq: String,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !(len > 0.0 && len <= 6.0 * 3600.0) {
            return Err("シーケンスの長さが正しくありません".into());
        }
        let mix = mix_for_export(&app, &project, &AtomicBool::new(false), |_| {})?;
        let mut v = matsuko_audio::mix::bounce(mix, len, 0.0);
        v.resize((len * SR as f64).ceil() as usize * 2, 0.0);
        let dir = pcm_dir(&app);
        let path = write_nest(&dir, &seq, &v)?;
        let name = path.to_string_lossy().into_owned();
        let mut b = Vec::with_capacity(4 + name.len() + v.len() * 4);
        b.extend_from_slice(&(name.len() as u32).to_le_bytes());
        b.extend_from_slice(name.as_bytes());
        for x in v {
            b.extend_from_slice(&x.to_le_bytes());
        }
        Ok(tauri::ipc::Response::new(b))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// WAV を書き、同じシーケンスの前のもの（とそのキャッシュ）を消す。使用中で消せないものは、次のときに消す
fn write_nest(dir: &Path, seq: &str, v: &[f32]) -> Result<PathBuf, String> {
    static N: AtomicU64 = AtomicU64::new(0);
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let head = format!(
        "nest-{}-",
        seq.chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .take(40)
            .collect::<String>()
    );
    for e in std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        if n.starts_with(&head) && n.ends_with(".wav") {
            let _ = std::fs::remove_file(decode::cache_path(dir, &e.path()));
            let _ = std::fs::remove_file(e.path());
        }
    }
    let t = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    let path = dir.join(format!(
        "{head}{t:x}{}.wav",
        N.fetch_add(1, Ordering::Relaxed)
    ));
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: SR,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut w = hound::WavWriter::create(&path, spec).map_err(|e| e.to_string())?;
    for x in v {
        w.write_sample(*x).map_err(|e| e.to_string())?;
    }
    w.finalize().map_err(|e| e.to_string())?;
    Ok(path)
}

/// 止める
#[tauri::command]
pub fn audio_stop(app: AppHandle) {
    if let Some(s) = app
        .state::<AudioEngine>()
        .shared
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
    {
        s.playing.store(false, Ordering::Relaxed);
    }
}

/// いま聞こえている音の、タイムラインの位置（秒）。鳴らしていなければ None
#[tauri::command]
pub fn audio_pos(app: AppHandle) -> Option<f64> {
    app.state::<AudioEngine>().heard()
}

/// メーター：前に聞いてからのピーク（トラック・バスの id と "master" → [左, 右]。倍）と、
/// マスターのラウドネス（LUFS。m モーメンタリー・s ショートターム・i 鳴らし始めてから。音がなければ null）
#[tauri::command]
pub fn audio_meters(app: AppHandle) -> serde_json::Value {
    let eng = app.state::<AudioEngine>();
    let Some(s) = eng.shared.lock().unwrap_or_else(|e| e.into_inner()).clone() else {
        return serde_json::Value::Null;
    };
    let mut m = s.meters.lock().unwrap_or_else(|e| e.into_inner());
    let peaks = std::mem::take(&mut m.peaks);
    let f = |v: f64| {
        if v.is_finite() {
            Some((v * 10.0).round() / 10.0)
        } else {
            None
        }
    };
    let l = m.lufs;
    serde_json::json!({
        "peaks": peaks,
        "m": l.and_then(|r| f(r.momentary)),
        "s": l.and_then(|r| f(r.short)),
        "i": l.and_then(|r| f(r.integrated)),
    })
}

/// アプリを終えるとき
pub fn shutdown(app: &AppHandle) {
    if let Some(s) = app
        .state::<AudioEngine>()
        .shared
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
    {
        s.playing.store(false, Ordering::Relaxed);
        s.dead.store(true, Ordering::Relaxed);
    }
}
