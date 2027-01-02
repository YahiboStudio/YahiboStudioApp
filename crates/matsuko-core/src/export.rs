//! 書き出し：プロジェクトから FFmpeg の命令を組み立てる（M3）。
//!
//! 方式：タイムラインを「クリップやテロップが切り替わるところ」で区間に分け、区間ごとに映像を作る。
//! 区間の中では映るものが変わらないので、使う素材の必要な部分だけを `-ss`（入力側のシーク）で読めばよい。
//! 30分の 4K 素材から5秒だけ使うときも、その5秒だけを読む。
//! 音声は1回でまとめて作り、最後に区間の映像をつなげて（再エンコードしない）音声と合わせる。
//!
//! テロップは画面（WebView）がプレビューと同じ描き方で PNG にして渡す（[`TitleImage`]）。
//! 区間の境目はフレームの位置にそろえるので、つなげても長さがずれない。

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::model::{Clip, ClipType, Media, Project, TrackKind};
use crate::timeline::audible;

/// フレームレート（分数）。29.97 は 30000/1001
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Fps {
    pub num: u32,
    pub den: u32,
}

impl Fps {
    /// 「29.97 fps」「30」のような表記から
    pub fn parse(s: &str) -> Fps {
        let v: f64 = s
            .trim()
            .trim_end_matches("fps")
            .trim()
            .parse()
            .unwrap_or(30.0);
        if (v - 29.97).abs() < 0.01 {
            Fps {
                num: 30000,
                den: 1001,
            }
        } else if (v - 59.94).abs() < 0.01 {
            Fps {
                num: 60000,
                den: 1001,
            }
        } else if (v - 23.976).abs() < 0.01 {
            Fps {
                num: 24000,
                den: 1001,
            }
        } else {
            Fps {
                num: v.round().max(1.0) as u32,
                den: 1,
            }
        }
    }
    pub fn value(&self) -> f64 {
        self.num as f64 / self.den as f64
    }
    /// 時刻（秒）に一番近いフレームの番号
    pub fn frame(&self, t: f64) -> u64 {
        (t * self.value()).round().max(0.0) as u64
    }
    /// フレームの番号の時刻（秒）
    pub fn time(&self, f: u64) -> f64 {
        f as f64 / self.value()
    }
    /// FFmpeg に渡す表記（30000/1001）
    pub fn arg(&self) -> String {
        if self.den == 1 {
            self.num.to_string()
        } else {
            format!("{}/{}", self.num, self.den)
        }
    }
}

/// キーフレームで動くクリップの区間の長さ（フレーム）
const ANIM_STEP: u64 = 60;

/// 書き出しの設定
/// 書き出しの詳しい設定（画面の core/exportTune.ts と同じ）。何もなければ、前からの引数と同じになる
#[derive(Debug, Clone, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Tune {
    /// 先に試す H.264 のエンコーダー
    pub encoder: Option<String>,
    /// fast・good・best
    pub speed: Option<String>,
    /// vbr・cbr・quality
    pub rate: Option<String>,
    /// 画質 1〜100（rate が quality のとき）
    pub quality: Option<f64>,
    pub max_rate: Option<f64>,
    /// baseline・main・high
    pub profile: Option<String>,
    pub level: Option<String>,
    /// キーフレームの間隔（秒）
    pub gop: Option<f64>,
    pub bframes: Option<u32>,
    /// proxy・lt・hq
    pub prores: Option<String>,
    /// high・low
    pub mjpeg: Option<String>,
    /// BT.709 の色情報を書き込む
    pub tag: bool,
    pub mono: bool,
    pub bits24: bool,
    /// 情報をファイルの先頭に置かない
    pub no_fast: bool,
}

/// 手ぶれ補正：クリップの秒 t0 から dt ごとの [横, 縦（絵の幅に対する割合）, 回転（ラジアン）] と、全体の拡大率
#[derive(Debug, Clone, Default, serde::Deserialize)]
pub struct Stab {
    pub t0: f64,
    pub dt: f64,
    pub z: f64,
    pub v: Vec<[f64; 3]>,
}

/// フレームの時刻 `t`（クリップの秒は t + off）から値を引く式。長いクリップでも速いように、二分探索の形にする
fn stab_expr(s: &Stab, k: usize, off: f64) -> String {
    fn tree(o: &mut String, s: &Stab, k: usize, off: f64, a: usize, b: usize) {
        if b - a <= 1 {
            let (v0, v1) = (s.v[a][k], s.v[b][k]);
            let t = s.t0 + a as f64 * s.dt - off;
            o.push_str(&format!("{v0:.6}+({:.6})*(t-({t:.5}))", (v1 - v0) / s.dt));
            return;
        }
        let m = (a + b) / 2;
        o.push_str(&format!("if(lt(t,{:.5}),", s.t0 + m as f64 * s.dt - off));
        tree(o, s, k, off, a, m);
        o.push(',');
        tree(o, s, k, off, m, b);
        o.push(')');
    }
    let n = s.v.len() - 1;
    let (a, b) = (s.t0 - off, s.t0 + n as f64 * s.dt - off);
    let mut o = format!(
        "if(lte(t,{a:.5}),{:.6},if(gte(t,{b:.5}),{:.6},",
        s.v[0][k], s.v[n][k]
    );
    tree(&mut o, s, k, off, 0, n);
    o.push_str("))");
    o
}

/// 手ぶれ補正の鎖（fps の前に置く。時刻は素材のフレームのもの）。
/// 1px より細かく動かすため、大きくした絵で切り出してから戻す
fn stab_chain(s: &Stab, off: f64, w: u32, h: u32) -> Option<String> {
    if s.v.len() < 2 || s.dt <= 0.0 || !s.dt.is_finite() {
        return None;
    }
    let z = s.z.clamp(1.0, 2.0);
    let ss = if w.max(h) > 2000 { 1.5 } else { 2.0 };
    let (bw, bh) = (
        (w as f64 * ss * z / 2.0).round() as u32 * 2,
        (h as f64 * ss * z / 2.0).round() as u32 * 2,
    );
    Some(format!(
        "scale=w={bw}:h={bh}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=yuv444p|yuva444p|yuv444p10le|yuva444p10le|gbrp|rgba,rotate=a='{}':ow=iw:oh=ih,crop=w='trunc(iw/{z:.6}/2)*2':h='trunc(ih/{z:.6}/2)*2':x='(iw-ow)/2-iw/{z:.6}*({})':y='(ih-oh)/2-iw/{z:.6}*({})',scale=w={w}:h={h}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=area",
        stab_expr(s, 2, off),
        stab_expr(s, 0, off),
        stab_expr(s, 1, off),
    ))
}

#[derive(Debug, Clone)]
pub struct Settings {
    pub width: u32,
    pub height: u32,
    pub fps: Fps,
    /// 書き出す範囲（タイムラインの秒）
    pub from: f64,
    pub to: f64,
    /// 音声だけ（.m4a）
    pub audio_only: bool,
    /// 映像・音声のビットレート（bps）
    pub video_bitrate: u64,
    pub audio_bitrate: u64,
    /// 音声のサンプリング周波数（48000 か 44100。0 なら 48000）
    pub audio_rate: u32,
    /// 色補正（M6）：クリップの id → 作業用フォルダーに置いた LUT（.cube）のファイル名。
    /// 画面がプレビューと同じ LUT を作って渡す（src/core/color.ts）。FFmpeg は作業用フォルダーで動かすので、名前だけでよい
    pub luts: HashMap<String, String>,
    /// スタイル（M6）：クリップの id → 画面が作った重ねる絵・見える範囲（白が見える）の PNG。100% の大きさ（多少違っても合わせる）
    pub decos: HashMap<String, Deco>,
    /// 手ぶれ補正：クリップの id → フレームごとの動かし方（計算は画面の core/stab.ts）
    pub stabs: HashMap<String, Stab>,
    /// トラックマット：クリップの id → 切り抜く方法（a：1 つ上のトラックの不透明度、l：明るさ。後ろに i が付けば反転）
    pub mattes: HashMap<String, String>,
    /// 人物のマスク（段階 3）を置いたフォルダー（プロジェクトの cache/mask）。クリップの sg.f はこの中の名前
    pub mask_dir: PathBuf,
    /// 音声エンジン（matsuko-audio）が混ぜた音（f32le・ステレオ・48kHz。範囲は audio_range）。
    /// あれば AAC にするだけで、なければ FFmpeg で混ぜる
    pub audio_pcm: Option<PathBuf>,
    /// 詳しい設定
    pub tune: Tune,
    /// 背景を透明にする（ネストしたシーケンスの中間ファイル。エンコーダーは ALPHA_ENCODERS）
    pub alpha: bool,
}

impl Settings {
    /// 書き出す範囲（秒）。フレームの境目にそろえたもの
    pub fn audio_range(&self) -> (f64, f64) {
        (
            self.fps.time(self.fps.frame(self.from)),
            self.fps.time(self.fps.frame(self.to)),
        )
    }
}

/// エフェクトの順と、スタイルの画像（M6）。order は color・fxblur・vig・stBorder・stGrad・stBevel・stCrop・stMask を掛ける順。
/// files は重ねる絵（stBorder・stGrad・stBevel）・見える範囲（stCrop・stMask。白が見える）の PNG
#[derive(Debug, Clone, Default)]
pub struct Deco {
    pub order: Vec<String>,
    pub files: HashMap<String, PathBuf>,
    /// 同じエフェクトを重ねたとき、2 つ目からの値（鍵は 'stShadow~2' など。値の項目はクリップと同じ名前）
    pub extra: HashMap<String, Clip>,
    /// 縁取りの太さ（px）：絵の外側に広げる分（鍵はエフェクトの鍵）。重ねる絵は、そのぶん上下左右に大きい
    pub pads: HashMap<String, i64>,
    /// 画面が式から作ったフィルター（先頭に「,」。{t}：名前の頭、{t0}：クリップの頭からの秒、{pad}：まわりの余白 px）
    pub filters: HashMap<String, String>,
    /// くり返して重ねる連番の画像（パーティクル。クリップの頭が 1 枚目）
    pub seqs: HashMap<String, Seq>,
}

/// 画面が作ったテロップの画像
#[derive(Debug, Clone)]
pub struct TitleImage {
    /// テロップのクリップの id
    pub clip: String,
    pub path: PathBuf,
    /// 流れるテロップ（クレジット）なら Some。画像は文字の部分だけ（幅は画面と同じ）で、下から上へ流す。
    /// そうでなければ画面と同じ大きさの透明な画像を重ねるだけ
    pub scroll: bool,
    /// テロップのアニメーション（M6）：登場・退場で動いている間のフレームの画像（クリップの頭・終わりのフレームから数える）
    pub anim_in: Option<Seq>,
    pub anim_out: Option<Seq>,
}

/// 連番の画像（`pattern` は `%05d` を含むパス）
#[derive(Debug, Clone)]
pub struct Seq {
    pub pattern: PathBuf,
    pub count: u64,
}

/// 実行する手順の1つ
#[derive(Debug, Clone, PartialEq)]
pub enum Step {
    /// 区間の映像を作る（frames フレーム）
    Video {
        args: Vec<String>,
        frames: u64,
        output: PathBuf,
    },
    /// 音声をまとめて作る
    Audio {
        args: Vec<String>,
        seconds: f64,
        output: PathBuf,
    },
    /// 区間をつなげて音声と合わせる
    Mux {
        args: Vec<String>,
        list: PathBuf,
        list_text: String,
    },
}

/// 書き出しの手順
#[derive(Debug, Clone)]
pub struct Plan {
    pub steps: Vec<Step>,
    /// 映像のフレームの合計（進み具合の計算に使う）
    pub frames: u64,
    pub seconds: f64,
}

/// 映像のエンコーダーの引数。配布する FFmpeg は LGPL なので libx264 は開発用。
/// 詳しい設定（t）は、そのエンコーダーで効くものだけを足す。知らない値は無視する
pub fn encoder_args(enc: &str, bitrate: u64, fps: Fps, t: &Tune) -> Vec<String> {
    let br = bitrate.max(500_000).to_string();
    let gop = (fps.value() * t.gop.unwrap_or(2.0).clamp(0.1, 20.0))
        .round()
        .max(1.0)
        .to_string();
    let mut a: Vec<String> = vec!["-c:v".into(), enc.into()];
    let speed = |fast, normal, good, best| match t.speed.as_deref() {
        Some("fast") => fast,
        Some("good") => good,
        Some("best") => best,
        _ => normal,
    };
    let rate = t.rate.as_deref();
    let q = t.quality.unwrap_or(70.0).clamp(1.0, 100.0);
    // 画質 1〜100 を、H.264 の量子化の値（小さいほどきれい）にする
    let qp = (40.0 - q * 0.28).round().to_string();
    let quality = rate == Some("quality");
    // 最大のビットレート：固定なら同じ値、可変なら選んだ値
    let peak = match rate {
        Some("cbr") => Some(br.clone()),
        Some("vbr") => t.max_rate.map(|m| {
            (m.clamp(1e5, 4e8) as u64)
                .max(bitrate.max(500_000))
                .to_string()
        }),
        _ => None,
    };
    let tag: &[&str] = if t.tag {
        &[
            "-colorspace",
            "bt709",
            "-color_primaries",
            "bt709",
            "-color_trc",
            "bt709",
            "-color_range",
            "tv",
        ]
    } else {
        &[]
    };
    // H.264 でないもの。ProRes・Motion JPEG は、ビットレートではなく画質で決まる
    match enc {
        "prores_ks" => {
            let p = match t.prores.as_deref() {
                Some("proxy") => "0",
                Some("lt") => "1",
                Some("hq") => "3",
                _ => "2",
            };
            a.extend(["-profile:v", p, "-vendor", "apl0"].map(s));
            a.extend(tag.iter().map(s));
            return a;
        }
        "mjpeg" => {
            let v = match t.mjpeg.as_deref() {
                Some("high") => "2",
                Some("low") => "6",
                _ => "3",
            };
            a.extend(["-q:v", v].map(s));
            return a;
        }
        "libvpx-vp9" => {
            if quality {
                let crf = (55.0 - q * 0.4).round().to_string();
                a.extend(["-b:v", "0", "-crf", &crf].map(s));
            } else {
                a.extend(["-b:v", &br].map(s));
                if let Some(m) = &peak {
                    if rate == Some("cbr") {
                        a.extend(["-minrate", &br].map(s));
                    }
                    a.extend(["-maxrate", m].map(s));
                }
            }
            a.extend(["-g", &gop, "-deadline", "good", "-cpu-used"].map(s));
            a.extend([speed("8", "5", "3", "1"), "-row-mt", "1"].map(s));
            a.extend(tag.iter().map(s));
            return a;
        }
        e if e.starts_with("hevc_")
            || e.starts_with("av1_")
            || matches!(e, "libx265" | "libkvazaar" | "libsvtav1") =>
        {
            a.extend(modern_args(e, &br, peak.as_deref(), q, t));
            a.extend(["-g", &gop, "-pix_fmt", "yuv420p"].map(s));
            // iPhone・Mac で再生できる印
            if !e.contains("av1") {
                a.extend(["-tag:v", "hvc1"].map(s));
            }
            a.extend(tag.iter().map(s));
            return a;
        }
        _ => {}
    }
    match enc {
        "h264_videotoolbox" => {
            let p = match t.profile.as_deref() {
                Some(p @ ("baseline" | "main")) => p,
                _ => "high",
            };
            a.extend(["-b:v", &br, "-allow_sw", "1", "-profile:v", p].map(s));
        }
        "h264_mf" => match rate {
            Some("quality") => {
                let v = q.round().to_string();
                a.extend(["-rate_control", "quality", "-quality", &v].map(s));
            }
            Some("vbr") => a.extend(["-b:v", &br, "-rate_control", "u_vbr"].map(s)),
            _ => a.extend(["-b:v", &br, "-rate_control", "cbr"].map(s)),
        },
        "libopenh264" => a.extend(["-b:v", &br].map(s)),
        "h264_nvenc" => {
            a.extend(["-preset", speed("p1", "p4", "p6", "p7")].map(s));
            match rate {
                Some("quality") => a.extend(["-rc", "vbr", "-cq", &qp, "-b:v", "0"].map(s)),
                Some(r @ ("vbr" | "cbr")) => a.extend(["-rc", r, "-b:v", &br].map(s)),
                _ => a.extend(["-b:v", &br].map(s)),
            }
        }
        "h264_amf" => {
            let v = speed("speed", "speed", "balanced", "quality");
            a.extend(["-quality", v].map(s));
            match rate {
                Some("quality") => {
                    a.extend(["-rc", "cqp", "-qp_i", &qp, "-qp_p", &qp].map(s));
                }
                Some("vbr") => a.extend(["-rc", "vbr_peak", "-b:v", &br].map(s)),
                Some("cbr") => a.extend(["-rc", "cbr", "-b:v", &br].map(s)),
                _ => a.extend(["-b:v", &br].map(s)),
            }
        }
        _ => {
            let fast = if enc == "libx264" {
                "superfast"
            } else {
                "veryfast"
            };
            let v = speed(fast, "veryfast", "medium", "slower");
            a.extend(["-preset", v].map(s));
            if quality {
                let k = if enc == "h264_qsv" {
                    "-global_quality"
                } else {
                    "-crf"
                };
                a.extend([k, &qp].map(s));
            } else {
                a.extend(["-b:v", &br].map(s));
            }
        }
    }
    if matches!(enc, "h264_nvenc" | "h264_qsv" | "h264_amf" | "libx264") {
        if let Some(m) = &peak {
            let buf = (m.parse::<u64>().unwrap_or(0) * 2).to_string();
            a.extend(["-maxrate", m, "-bufsize", &buf].map(s));
        }
        if let Some(b) = t.bframes.filter(|_| enc != "h264_amf") {
            a.extend(["-bf".to_string(), b.min(4).to_string()]);
        }
    }
    if matches!(
        enc,
        "h264_nvenc" | "h264_qsv" | "h264_amf" | "libx264" | "libopenh264"
    ) {
        if let Some(p @ ("baseline" | "main" | "high")) = t.profile.as_deref() {
            let p = match (enc, p) {
                ("h264_amf" | "libopenh264", "baseline") => "constrained_baseline",
                _ => p,
            };
            a.extend(["-profile:v", p].map(s));
        }
    }
    if let Some(l) = t.level.as_deref().filter(|l| LEVELS.contains(l)) {
        if enc == "h264_qsv" {
            a.extend(["-level".to_string(), l.replace('.', "")]);
        } else if !matches!(enc, "h264_mf" | "libopenh264") {
            a.extend(["-level", l].map(s));
        }
    }
    a.extend(["-g", &gop, "-pix_fmt", "yuv420p"].map(s));
    a.extend(tag.iter().map(s));
    a
}

/// H.265・AV1 のエンコーダーの引数（ビットレート・速さ・画質）
fn modern_args(enc: &str, br: &str, peak: Option<&str>, q: f64, t: &Tune) -> Vec<String> {
    let av1 = enc.contains("av1");
    let speed = |fast, normal, good, best| match t.speed.as_deref() {
        Some("fast") => fast,
        Some("good") => good,
        Some("best") => best,
        _ => normal,
    };
    let rate = t.rate.as_deref();
    let quality = rate == Some("quality");
    // 画質 1〜100 を、量子化の値（小さいほどきれい）にする。AV1 は 0〜63、H.265 は 0〜51
    let qp = if av1 { 58.0 - q * 0.4 } else { 42.0 - q * 0.28 }.round();
    let qps = qp.to_string();
    let mut a: Vec<String> = vec![];
    match enc {
        "libsvtav1" => {
            a.extend(["-preset", speed("11", "9", "7", "5")].map(s));
            // 長さの決まった区間では、固定のビットレートは使えない
            if quality {
                a.extend(["-crf", &qps].map(s));
            } else {
                a.extend(["-b:v", br].map(s));
            }
            return a;
        }
        "libkvazaar" => return ["-b:v", br].map(s).to_vec(),
        _ => {}
    }
    match enc.split_once('_').map_or("", |x| x.1) {
        "videotoolbox" => a.extend(["-b:v", br, "-allow_sw", "1"].map(s)),
        "mf" => match rate {
            Some("quality") => {
                let v = q.round().to_string();
                a.extend(["-rate_control", "quality", "-quality", &v].map(s));
            }
            Some("vbr") => a.extend(["-b:v", br, "-rate_control", "u_vbr"].map(s)),
            _ => a.extend(["-b:v", br, "-rate_control", "cbr"].map(s)),
        },
        "nvenc" => {
            a.extend(["-preset", speed("p1", "p4", "p6", "p7")].map(s));
            match rate {
                Some("quality") => a.extend(["-rc", "vbr", "-cq", &qps, "-b:v", "0"].map(s)),
                Some(r @ ("vbr" | "cbr")) => a.extend(["-rc", r, "-b:v", br].map(s)),
                _ => a.extend(["-b:v", br].map(s)),
            }
        }
        "amf" => {
            let v = speed("speed", "speed", "balanced", "quality");
            a.extend(["-quality", v].map(s));
            match rate {
                Some("quality") => {
                    // AMD の AV1 は 0〜255 で指定する
                    let v = (if av1 { qp * 4.0 } else { qp }).to_string();
                    a.extend(["-rc", "cqp", "-qp_i", &v, "-qp_p", &v].map(s));
                }
                Some("vbr") => a.extend(["-rc", "vbr_peak", "-b:v", br].map(s)),
                Some("cbr") => a.extend(["-rc", "cbr", "-b:v", br].map(s)),
                _ => a.extend(["-b:v", br].map(s)),
            }
        }
        _ => {
            let v = speed("veryfast", "veryfast", "medium", "slower");
            a.extend(["-preset", v].map(s));
            if quality {
                let k = if enc.ends_with("_qsv") {
                    "-global_quality"
                } else {
                    "-crf"
                };
                a.extend([k, &qps].map(s));
            } else {
                a.extend(["-b:v", br].map(s));
            }
        }
    }
    if !enc.ends_with("_mf") && !enc.ends_with("_videotoolbox") {
        if let Some(m) = peak {
            let buf = (m.parse::<u64>().unwrap_or(0) * 2).to_string();
            a.extend(["-maxrate", m, "-bufsize", &buf].map(s));
        }
    }
    a
}

const LEVELS: [&str; 7] = ["3.1", "4.0", "4.1", "4.2", "5.0", "5.1", "5.2"];

/// 区間の映像を最後にそろえる形。Motion JPEG は SD の色の決まり（BT.601）・フルレンジで読まれるので、合わせて直す
fn out_format(enc: &str) -> &'static str {
    match enc {
        "prores_ks" => "format=yuv422p10le",
        "mjpeg" => {
            "scale=in_color_matrix=bt709:out_color_matrix=bt601:out_range=pc,format=yuvj420p"
        }
        _ => "format=yuv420p",
    }
}

/// 音声の形：（作業用のファイルの拡張子、FFmpeg の引数）。出来上がりの拡張子と、映像のエンコーダーで決まる
fn audio_args(ext: &str, encoder: &str, st: &Settings) -> (&'static str, Vec<String>) {
    let rate = if st.audio_rate == 0 || ext == "webm" {
        48_000
    } else {
        st.audio_rate
    };
    let br = st.audio_bitrate.max(64_000).to_string();
    let (e, c): (_, &[&str]) = match ext {
        "wav" if st.tune.bits24 => ("wav", &["-c:a", "pcm_s24le", "-rf64", "auto"]),
        "mov" if encoder == "prores_ks" && st.tune.bits24 => {
            ("wav", &["-c:a", "pcm_s24le", "-rf64", "auto"])
        }
        "wav" | "avi" => ("wav", &["-c:a", "pcm_s16le", "-rf64", "auto"]),
        "mov" if encoder == "prores_ks" => ("wav", &["-c:a", "pcm_s16le", "-rf64", "auto"]),
        "webm" => ("webm", &["-c:a", "libopus", "-b:a", &br]),
        "mp3" => ("mp3", &["-c:a", "libmp3lame", "-b:a", &br]),
        _ => ("m4a", &["-c:a", "aac", "-b:a", &br]),
    };
    let mut a = vec![s("-ar"), rate.to_string()];
    if st.tune.mono {
        a.extend(["-ac", "1"].map(s));
    }
    a.extend(c.iter().map(s));
    (e, a)
}

/// 透明つきの中間ファイルに使えるエンコーダー（好ましい順。MOV に入れる）
pub const ALPHA_ENCODERS: &[&str] = &["prores_ks", "qtrle"];

/// 書き出しに使える H.264 のエンコーダー（好ましい順）
pub const H264_ENCODERS: &[&str] = &["h264_videotoolbox", "h264_mf", "libopenh264", "libx264"];

/// H.265 のエンコーダー（自動で試す順。libx265 は開発用）
pub const HEVC_ENCODERS: &[&str] = &[
    "hevc_videotoolbox",
    "hevc_nvenc",
    "hevc_qsv",
    "hevc_amf",
    "hevc_mf",
    "libkvazaar",
    "libx265",
];

/// AV1 のエンコーダー（自動で試す順）
pub const AV1_ENCODERS: &[&str] = &["av1_nvenc", "av1_qsv", "av1_amf", "libsvtav1", "av1_mf"];

/// そのコーデックのエンコーダー（自動で試す順）。H.264 は別に決める
pub fn codec_encoders(codec: &str) -> &'static [&'static str] {
    match codec {
        "hevc" => HEVC_ENCODERS,
        "av1" => AV1_ENCODERS,
        _ => &[],
    }
}

/// ハードウェアの H.264 のエンコーダー（NVIDIA・Intel・AMD）。自動では使わず、環境設定で選んだときだけ先に試す
pub const HW_H264: &[&str] = &["h264_nvenc", "h264_qsv", "h264_amf"];

fn s(v: impl ToString) -> String {
    v.to_string()
}
fn f3(v: f64) -> String {
    format!("{:.3}", v)
}
/// FFmpeg の色の表記（#3b5f86 → 0x3b5f86）
fn color(c: Option<&String>) -> String {
    match c {
        Some(x) if x.starts_with('#') && x.len() == 7 => format!("0x{}", &x[1..]),
        _ => "0x333333".into(),
    }
}
fn has_file(m: &Media) -> bool {
    m.file == 1 && m.path.as_deref().is_some_and(|p| !p.is_empty())
}
const HEAD: [&str; 6] = ["-hide_banner", "-nostdin", "-y", "-v", "error", "-nostats"];

/// 書き出しの手順を組み立てる。
/// `work` は作業用のフォルダー（区間の映像・音声を置く）、`out` は出来上がりのファイル、`encoder` は H.264 のエンコーダー
pub fn plan(
    p: &Project,
    titles: &[TitleImage],
    st: &Settings,
    work: &Path,
    out: &Path,
    encoder: &str,
) -> Result<Plan, String> {
    let fps = st.fps;
    let f0 = fps.frame(st.from);
    let f1 = fps.frame(st.to);
    if f1 <= f0 {
        return Err("書き出す範囲が短すぎます".into());
    }
    let seconds = fps.time(f1) - fps.time(f0);
    // 素材のファイルがあるか（見本の素材は色の画面・無音にするので数えない）
    let mut missing: Vec<&str> = vec![];
    for c in &p.clips {
        if let Some(m) = c.m.as_deref().and_then(|id| p.media(id)) {
            if has_file(m)
                && !Path::new(m.path.as_deref().unwrap_or("")).is_file()
                && !missing.contains(&m.n.as_str())
            {
                missing.push(&m.n);
            }
        }
    }
    if !missing.is_empty() {
        return Err(format!(
            "素材のファイルが見つかりません：{}",
            missing.join("、")
        ));
    }

    let mut steps = vec![];
    let ext = out
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    let (aext, codec) = audio_args(&ext, encoder, st);
    let audio_out = if st.audio_only {
        out.to_path_buf()
    } else {
        work.join(format!("audio.{aext}"))
    };
    steps.push(audio_step(p, st, f0, f1, &audio_out, &codec));
    if st.audio_only {
        return Ok(Plan {
            steps,
            frames: 0,
            seconds,
        });
    }

    let vtracks = shown_tracks(p);
    let prs = pairs(p, &vtracks);
    let cuts = cut_frames(p, titles, fps, f0, f1, &vtracks, &prs);
    let mut list_text = String::new();
    for (i, w) in cuts.windows(2).enumerate() {
        let (a, b) = (w[0], w[1]);
        let seg = match encoder {
            "prores_ks" | "mjpeg" | "qtrle" => "mov",
            _ => "mp4",
        };
        let output = work.join(format!("seg{:05}.{seg}", i + 1));
        let args = segment_args(p, titles, st, a, b, &vtracks, &prs, &output, encoder);
        list_text.push_str(&format!(
            "file '{}'\n",
            output.file_name().unwrap().to_string_lossy()
        ));
        steps.push(Step::Video {
            args,
            frames: b - a,
            output,
        });
    }
    let list = work.join("list.txt");
    let mut mux: Vec<String> = HEAD.map(s).to_vec();
    mux.extend(["-f", "concat", "-safe", "0", "-i"].map(s));
    mux.push(list.to_string_lossy().into_owned());
    mux.push("-i".into());
    mux.push(audio_out.to_string_lossy().into_owned());
    mux.extend(["-map", "0:v:0", "-map", "1:a:0", "-c", "copy"].map(s));
    if matches!(ext.as_str(), "mp4" | "mov")
        && (encoder.starts_with("hevc_") || matches!(encoder, "libx265" | "libkvazaar"))
    {
        mux.extend(["-tag:v", "hvc1"].map(s));
    }
    if !matches!(ext.as_str(), "avi" | "webm") && !st.tune.no_fast {
        mux.extend(["-movflags", "+faststart"].map(s));
    }
    mux.push(out.to_string_lossy().into_owned());
    steps.push(Step::Mux {
        args: mux,
        list,
        list_text,
    });
    Ok(Plan {
        steps,
        frames: f1 - f0,
        seconds,
    })
}

/// 映る映像のトラック（V1 から上へ）
fn shown_tracks(p: &Project) -> Vec<&str> {
    p.tracks
        .iter()
        .rev()
        .filter(|t| t.kind == TrackKind::Video && !t.hide)
        .map(|t| t.id.as_str())
        .collect()
}

/// 区間の境目のフレーム（範囲の端を含む）
fn cut_frames(
    p: &Project,
    titles: &[TitleImage],
    fps: Fps,
    f0: u64,
    f1: u64,
    vtracks: &[&str],
    prs: &[Pair],
) -> Vec<u64> {
    let visible = |c: &Clip| vtracks.contains(&c.tr.as_str()) && c.len() > 0.0;
    // 区間の境目：範囲の端と、範囲の中にあるクリップの端（フレームにそろえる）
    let mut cuts = vec![f0, f1];
    for c in p.clips.iter().filter(|c| visible(c)) {
        for t in [c.start, c.end()] {
            let f = fps.frame(t);
            if f > f0 && f < f1 {
                cuts.push(f);
            }
        }
    }
    // トランジションの始めと終わりも境目にする（その間は、前と後ろのクリップを xfade で切り替える）
    for q in prs {
        for t in [q.w0, q.w1] {
            let f = fps.frame(t);
            if f > f0 && f < f1 {
                cuts.push(f);
            }
        }
    }
    // テロップの登場・退場のアニメーションの境目
    for t in titles {
        let Some(c) = p.clips.iter().find(|c| c.id == t.clip && visible(c)) else {
            continue;
        };
        let (cs, ce) = (fps.frame(c.start), fps.frame(c.end()));
        let mut add = |f: u64| {
            if f > f0 && f < f1 {
                cuts.push(f);
            }
        };
        if let Some(q) = &t.anim_in {
            add(cs + q.count);
        }
        if let Some(q) = &t.anim_out {
            add(ce.saturating_sub(q.count));
        }
    }
    // キーフレームで動くクリップは、2 秒（60 フレーム）ごとにも区間を分ける（1 区間のフィルターが大きくなりすぎないように）
    for c in p.clips.iter().filter(|c| visible(c) && c.animated()) {
        let (a, b) = (fps.frame(c.start), fps.frame(c.end()));
        let mut f = a + ANIM_STEP;
        while f < b {
            if f > f0 && f < f1 {
                cuts.push(f);
            }
            f += ANIM_STEP;
        }
    }
    cuts.sort_unstable();
    cuts.dedup();
    cuts
}

/// 3D に置くクリップの絵を、1 フレームずつ取り出す（透明つきの rgba を標準出力へ）。
/// 位置・大きさ・回転・不透明度は 3D の側で掛けるので、ここでは画面の中央に 100% で置いた絵にする。
/// 色補正・エフェクト・速度は掛かったもの。区間ごとの引数と、そのフレーム数を返す（つなげて読めば f0〜f1 になる）
pub fn layer_args(
    p: &Project,
    titles: &[TitleImage],
    st: &Settings,
    clip: &str,
    f0: u64,
    f1: u64,
) -> Vec<(Vec<String>, u64)> {
    let mut p2 = p.clone();
    // 書き出し用に分けたクリップ（~s0・~v1 など）も、元のクリップの続きとして読む
    // （~r は、リピーターなどの写し。置き場所は 3D の側で決めるので、絵は 1 つでよい）
    p2.clips
        .retain(|c| c.id.split('~').next() == Some(clip) && !c.id.split('~').any(is_copy));
    // トランジションの間は、クリップの前後にはみ出した分も要る（素材の続き。なければ端の絵のまま）
    let (t0, t1) = (f0 as f64 / st.fps.value(), f1 as f64 / st.fps.value());
    let by = |a: &&mut Clip, b: &&mut Clip| a.start.total_cmp(&b.start);
    if let Some(c) = p2.clips.iter_mut().min_by(by) {
        let d = c.start - t0;
        if d > 0.0 {
            c.ms = c.ms.map(|ms| ms - d * c.rate());
            c.start = t0;
            c.src_in -= d;
        }
    }
    if let Some(c) = p2.clips.iter_mut().max_by(by) {
        c.src_out += (t1 - c.end()).max(0.0);
    }
    for t in &mut p2.tracks {
        t.hide = false;
    }
    for c in &mut p2.clips {
        c.x = None;
        c.y = None;
        c.scale = None;
        c.rot = None;
        c.op = None;
        c.bm = None;
        c.xin = None;
        if let Some(kf) = &mut c.kf {
            for k in ["x", "y", "scale", "rot", "op"] {
                kf.remove(k);
            }
        }
    }
    let mut st2 = st.clone();
    st2.mattes.clear();
    let vtracks = shown_tracks(&p2);
    let cuts = cut_frames(&p2, titles, st.fps, f0, f1, &vtracks, &[]);
    cuts.windows(2)
        .map(|w| {
            let a = segment_args(
                &p2,
                titles,
                &st2,
                w[0],
                w[1],
                &vtracks,
                &[],
                Path::new("-"),
                RAW,
            );
            (a, w[1] - w[0])
        })
        .collect()
}

/// 動きのエフェクト（リピーター・残像など）の写しの印（r1・r2 …）
fn is_copy(s: &str) -> bool {
    s.strip_prefix('r')
        .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

/// segment_args の encoder に渡すと、透明つきの生の画素（rgba）を出す
const RAW: &str = "rawvideo";

/// トラックを下から順に、cur の上に重ねる。view があれば、トランジションのオブジェクトの A（false）・B（true）の形にしたクリップで重ねる
#[allow(clippy::too_many_arguments)]
fn stack(
    p: &Project,
    titles: &[TitleImage],
    st: &Settings,
    a: u64,
    ta: f64,
    len: f64,
    mid: f64,
    tids: &[&str],
    prs: &[Pair],
    view: Option<(f64, f64, bool)>,
    mut cur: String,
    args: &mut Vec<String>,
    graph: &mut Vec<String>,
    n0: &mut usize,
    k0: &mut usize,
) -> String {
    let fps = st.fps;
    let (w, h) = (st.width, st.height);
    let (mut n, mut k) = (*n0, *k0);
    // この時刻に見えているクリップのうち、トラックマットの付いたもの
    let shown_at = |c: &Clip| {
        match view {
            Some((s0, e0, b)) => trans_view(c, s0, e0, b),
            None => Some(c.clone()),
        }
        .is_some_and(|c| c.start <= mid && mid < c.end())
    };
    let matte_of = |tid: &str| {
        p.clips
            .iter()
            .filter(|c| c.tr == tid && shown_at(c))
            .find_map(|c| {
                st.mattes
                    .get(c.id.split('~').next().unwrap_or(&c.id))
                    .map(|m| (c, m))
            })
    };
    for (ti, tid) in tids.iter().enumerate() {
        // 1 つ下のトラックの形に使うトラックは、そのまま映さない
        if ti > 0 && !st.mattes.is_empty() && matte_of(tids[ti - 1]).is_some() {
            continue;
        }
        // トラックマット：このトラックと 1 つ上のトラックを、それぞれ透明な画面に描き、上の形か明るさで切り抜いて重ねる
        if let (Some((mc, how)), Some(up)) = (matte_of(tid), tids.get(ti + 1)) {
            let bm = mc.bm.clone();
            let mut st2 = st.clone();
            st2.mattes.clear();
            let mut p2 = p.clone();
            p2.clips.retain(|c| c.kind != ClipType::Adj);
            for c in &mut p2.clips {
                c.bm = None;
            }
            let mut lay = vec![];
            for t in [tid, up] {
                args.extend(["-f", "lavfi", "-i"].map(s));
                args.push(format!(
                    "color=c=black@0:s={w}x{h}:r={}:d={},format=rgba",
                    fps.arg(),
                    f3(len + 1.0)
                ));
                k += 1;
                let base = format!("mt{k}");
                graph.push(format!("[{n}:v]setsar=1,format=rgba[{base}]"));
                n += 1;
                lay.push(stack(
                    &p2,
                    titles,
                    &st2,
                    a,
                    ta,
                    len,
                    mid,
                    &[*t],
                    prs,
                    view,
                    base,
                    args,
                    graph,
                    &mut n,
                    &mut k,
                ));
            }
            k += 1;
            let next = format!("b{k}");
            // 明るさ：透明なところは暗いとみなす
            let mask = if how.starts_with('l') {
                "format=gbrap,premultiply=inplace=1,colorchannelmixer=rr=0.299:rg=0.587:rb=0.114:gr=0.299:gg=0.587:gb=0.114:br=0.299:bg=0.587:bb=0.114,extractplanes=g,format=gray"
            } else {
                "format=rgba,alphaextract,format=gray"
            };
            let inv = if how.ends_with('i') { ",negate" } else { "" };
            graph.push(format!(
                "[{}]format=rgba,split[m{k}a][m{k}b];[m{k}b]alphaextract,format=gray[m{k}c];[{}]{mask}{inv}[m{k}d];[m{k}c][m{k}d]blend=all_mode=multiply[m{k}e];[m{k}a][m{k}e]alphamerge[m{k}f]",
                lay[0], lay[1]
            ));
            place(
                graph,
                &cur,
                &format!("m{k}f"),
                "0",
                "0",
                bm.as_deref(),
                k,
                &next,
            );
            cur = next;
            continue;
        }
        // このトラックのトランジション（区間の真ん中がその間にあるもの）
        let pr = if view.is_some() {
            None
        } else {
            prs.iter()
                .find(|q| q.b.tr == *tid && q.w0 <= mid && mid < q.w1)
        };
        if let Some(q) = pr {
            k += 1;
            let next = format!("b{k}");
            let mut lay = Vec::new();
            for (j, c) in [q.a, q.b].iter().enumerate() {
                let src = c.src_in + (q.w0 - c.start);
                let Some((f, dx, dy, pre, used)) = clip_input(p, c, src, q.d + 1.0, n, st, args)
                else {
                    continue;
                };
                n += used;
                // 黒い画面の上に置いてから切り替える（プレビューと同じ）
                args.extend(["-f", "lavfi", "-i"].map(s));
                args.push(format!(
                    "color=c=black:s={w}x{h}:r={}:d={}",
                    fps.arg(),
                    f3(q.d + 1.0)
                ));
                graph.push(format!(
                    "{f},tpad=start_mode=clone:start_duration={}:stop_mode=clone:stop_duration={}[x{k}c{j}]",
                    f3(pre),
                    f3(q.d + 1.0)
                ));
                graph.push(format!(
                    "[{n}:v]setsar=1,format=yuv420p[x{k}k{j}];[x{k}k{j}][x{k}c{j}]overlay=x=(main_w-overlay_w)/2+({}):y=(main_h-overlay_h)/2+({}):format=auto:eof_action=repeat,format=yuv420p[x{k}l{j}]",
                    f3(dx),
                    f3(dy)
                ));
                n += 1;
                lay.push(format!("x{k}l{j}"));
            }
            if lay.len() == 2 {
                graph.push(format!(
                    "[{}][{}]xfade={}:duration={}:offset=0,trim=start={}:duration={},setpts=PTS-STARTPTS[x{k}]",
                    lay[0],
                    lay[1],
                    xfade_arg(q.k, q.b.xc.as_deref()),
                    f3(q.d),
                    f3((ta - q.w0).max(0.0)),
                    f3(len + 1.0)
                ));
                graph.push(format!(
                    "[{cur}][x{k}]overlay=x=0:y=0:format=auto:eof_action=repeat[{next}]"
                ));
                cur = next;
            } else {
                k -= 1;
            }
        }
        let shown: Vec<Clip> = p
            .clips
            .iter()
            .filter(|c| c.tr == *tid && c.kind != ClipType::Trans)
            .filter_map(|c| match view {
                Some((s0, e0, b)) => trans_view(c, s0, e0, b),
                None => Some(c.clone()),
            })
            .filter(|c| c.start <= mid && mid < c.end())
            .filter(|c| pr.map_or(true, |q| c.id != q.a.id && c.id != q.b.id))
            .collect();
        for c in &shown {
            k += 1;
            let next = format!("b{k}");
            match c.kind {
                ClipType::Trans => {
                    k -= 1;
                    continue;
                }
                ClipType::Adj => {
                    // 調整レイヤー：それより下に重ねたもの全体の色補正・エフェクト（画面が作った LUT。プレビューと同じ）。
                    // eq フィルターは GPL なので（配布する LGPL 版の FFmpeg にはない）、色は lut3d で行う。
                    // 範囲（maskW・maskH）があれば、その四角の中だけ。四角の中心は x・y（キーフレームで動く）
                    let fx = effects(c, st);
                    if fx.is_empty() {
                        k -= 1;
                        continue;
                    }
                    // 透明つきで書き出すとき：色のフィルターで不透明度がなくなるので、掛ける前のものを戻す
                    let (whole, cur, next) = (next.clone(), cur.clone(), next.clone());
                    let (cur, next) = if st.alpha {
                        graph.push(format!(
                            "[{cur}]split[m{k}p][m{k}q];[m{k}q]alphaextract[m{k}r]"
                        ));
                        (format!("m{k}p"), format!("m{k}s"))
                    } else {
                        (cur, next)
                    };
                    let (mw, mh) = (c.mask_w.unwrap_or(100.0), c.mask_h.unwrap_or(100.0));
                    if (mw < 100.0 || mh < 100.0 || c.mask_i.unwrap_or(0.0) >= 0.5 || adj_path(c))
                        && adj_shaped(c)
                    {
                        // 形のある範囲（楕円・回転・境界のぼかし・大きさのキーフレーム）：全体に掛けてから、範囲の形の透明度で重ねる（画面の engine.ts の adjust と同じ式）
                        let off = c.src_in + ta - c.start;
                        let a = adj_alpha(c, off, h);
                        graph.push(format!(
                            "[{cur}]split[m{k}a][m{k}b];[m{k}b]null{fx},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*({a})'[m{k}c];[m{k}a][m{k}c]overlay=x=0:y=0:format=auto[{next}]"
                        ));
                    } else if mw < 100.0 || mh < 100.0 {
                        let even = |v: f64, max: u32| ((v / 2.0).round() as u32 * 2).clamp(2, max);
                        let (bw, bh) = (
                            even(w as f64 * mw / 100.0, w),
                            even(h as f64 * mh / 100.0, h),
                        );
                        let off = c.src_in + ta - c.start;
                        let ex =
                            crate::keyframes::expr(c.kf_of("x"), c.x.unwrap_or(0.0), off, c.kf_rep);
                        let ey =
                            crate::keyframes::expr(c.kf_of("y"), c.y.unwrap_or(0.0), off, c.kf_rep);
                        let x = format!("clip({w}/2+({ex})*{w}/100-{bw}/2,0,{})", w - bw);
                        let y = format!("clip({h}/2+({ey})*{h}/100-{bh}/2,0,{})", h - bh);
                        graph.push(format!(
                            "[{cur}]split[m{k}a][m{k}b];[m{k}b]crop=w={bw}:h={bh}:x='{x}':y='{y}'{fx}[m{k}c];[m{k}a][m{k}c]overlay=x='{x}':y='{y}':format=auto[{next}]"
                        ));
                    } else {
                        graph.push(format!("[{cur}]null{fx}[{next}]"));
                    }
                    if st.alpha {
                        graph.push(format!(
                            "[{next}]format=rgba[m{k}t];[m{k}t][m{k}r]alphamerge[{whole}]"
                        ));
                    }
                }
                ClipType::Title => {
                    let Some(img) = titles.iter().find(|t| t.clip == title_id(&c.id)) else {
                        k -= 1;
                        continue;
                    };
                    // 登場・退場のアニメーションの間は、そのフレームの画像を順に使う（区間はその境目で分けてある）
                    let (fa, cs, ce) = (a, fps.frame(c.start), fps.frame(c.end()));
                    let seq = match (&img.anim_in, &img.anim_out) {
                        (Some(q), _) if fa >= cs && fa < cs + q.count => Some((q, fa - cs)),
                        (_, Some(q)) if fa + q.count >= ce && fa < ce => {
                            Some((q, fa + q.count - ce))
                        }
                        _ => None,
                    };
                    if let Some((q, start)) = seq {
                        args.push("-framerate".into());
                        args.push(fps.arg());
                        args.push("-start_number".into());
                        args.push(start.to_string());
                        args.push("-i".into());
                        args.push(q.pattern.to_string_lossy().into_owned());
                    } else {
                        args.extend(["-loop", "1", "-framerate"].map(s));
                        args.push(fps.arg());
                        args.push("-t".into());
                        args.push(f3(len + 1.0));
                        args.push("-i".into());
                        args.push(img.path.to_string_lossy().into_owned());
                    }
                    if c.animated() && !img.scroll {
                        // キーフレームのあるテロップ：画面と同じ大きさの画像（動きなしで描いたもの）を、フレームごとに動かす
                        let s0 = c.src_in + (ta - c.start).max(0.0);
                        let fd = fade_expr(c, ta - c.start).unwrap_or_default();
                        let base = format!("[{n}:v]setpts=PTS-STARTPTS,format=rgba,setsar=1{fd}");
                        let (f, used) = anim_chain(c, &base, s0, len + 1.0, n + 1, st, args);
                        graph.push(format!("{f}[t{k}]"));
                        place(
                            graph,
                            &cur,
                            &format!("t{k}"),
                            "0",
                            "0",
                            c.bm.as_deref(),
                            k,
                            &next,
                        );
                        n += 1 + used;
                        cur = next;
                        continue;
                    }
                    let y = if img.scroll {
                        // 画面のプレビュー（drawTitle）と同じ動き：y = H - (H + 文字の高さ) × 進み
                        let off = ta - (c.start - c.src_in);
                        let dur = c.src_out.max(0.1);
                        format!("'main_h-(main_h+overlay_h)*(t+{})/{}'", f3(off), f3(dur))
                    } else {
                        "0".into()
                    };
                    let fd = fade_expr(c, ta - c.start).unwrap_or_default();
                    graph.push(format!("[{n}:v]setpts=PTS-STARTPTS,format=rgba{fd}[t{k}]"));
                    place(
                        graph,
                        &cur,
                        &format!("t{k}"),
                        "0",
                        &y,
                        c.bm.as_deref(),
                        k,
                        &next,
                    );
                    n += 1;
                }
                ClipType::Media => {
                    let src_at = c.src_in + (ta - c.start).max(0.0);
                    let src_at = if view.is_some() {
                        c.src_in + (ta - c.start)
                    } else {
                        src_at
                    };
                    let Some((f, dx, dy, pre, used)) =
                        clip_input(p, c, src_at, len + 1.0, n, st, args)
                    else {
                        k -= 1;
                        continue;
                    };
                    // トランジションのオブジェクトの A・B：素材の外（頭より前・終わりより後ろ）は端の絵で止める
                    let f = if view.is_some() {
                        format!(
                            "{f},tpad=start_mode=clone:start_duration={}:stop_mode=clone:stop_duration={}",
                            f3(pre),
                            f3(len + 1.0)
                        )
                    } else {
                        f
                    };
                    graph.push(format!("{f}[v{k}]"));
                    place(
                        graph,
                        &cur,
                        &format!("v{k}"),
                        &format!("(main_w-overlay_w)/2+({})", f3(dx)),
                        &format!("(main_h-overlay_h)/2+({})", f3(dy)),
                        c.bm.as_deref(),
                        k,
                        &next,
                    );
                    n += used;
                }
            }
            cur = next;
        }
    }
    *n0 = n;
    *k0 = k;
    cur
}

/// 区間 [a, b)（フレーム）の映像を作る命令
#[allow(clippy::too_many_arguments)]
fn segment_args(
    p: &Project,
    titles: &[TitleImage],
    st: &Settings,
    a: u64,
    b: u64,
    vtracks: &[&str],
    prs: &[Pair],
    output: &Path,
    encoder: &str,
) -> Vec<String> {
    let fps = st.fps;
    let (ta, tb) = (fps.time(a), fps.time(b));
    let len = tb - ta;
    let mid = (ta + tb) / 2.0;
    let (w, h) = (st.width, st.height);
    let mut args: Vec<String> = HEAD.map(s).to_vec();
    // 0 番：黒い画面
    args.extend(["-f", "lavfi", "-i"].map(s));
    let raw = encoder == RAW;
    let clear = raw || st.alpha;
    let (back, base) = if clear {
        ("black@0", "rgba")
    } else {
        ("black", "yuv420p")
    };
    args.push(format!(
        "color=c={back}:s={w}x{h}:r={}{}",
        fps.arg(),
        if clear { ",format=rgba" } else { "" }
    ));
    let mut graph: Vec<String> = vec![format!("[0:v]setsar=1,format={base}[b0]")];
    let mut cur = "b0".to_string();
    let mut n = 1; // 次の入力の番号
    let mut k = 0; // 重ねた数
                   // トランジションのオブジェクト（いちばん上のトラックのもの）：それより下のトラック全体を、A から B へ切り替える
    let tob = vtracks.iter().enumerate().rev().find_map(|(i, tid)| {
        p.clips
            .iter()
            .find(|c| {
                c.kind == ClipType::Trans
                    && c.tr == *tid
                    && c.start <= mid
                    && mid < c.end()
                    && c.tk.as_deref().is_some_and(|x| TRANSITIONS.contains(&x))
            })
            .map(|c| (i, c))
    });
    let mut from = 0;
    if let Some((ti, tc)) = tob {
        let (s0, e0) = (tc.start, tc.end());
        let d = (e0 - s0).max(0.05);
        // A・B は、オブジェクトの始まりの時刻から作って切り替え、この区間の分だけ切り出す（xfade の進み具合を合わせるため）
        let mut lay = vec![];
        for b in [false, true] {
            args.extend(["-f", "lavfi", "-i"].map(s));
            args.push(format!(
                "color=c=black:s={w}x{h}:r={}:d={}",
                fps.arg(),
                f3(d + 1.0)
            ));
            let base = format!("tb{}{}", n, b as u8);
            graph.push(format!("[{n}:v]setsar=1,format=yuv420p[{base}]"));
            n += 1;
            let top = stack(
                p,
                titles,
                st,
                fps.frame(s0),
                s0,
                d,
                mid,
                &vtracks[..ti],
                prs,
                Some((s0, e0, b)),
                base,
                &mut args,
                &mut graph,
                &mut n,
                &mut k,
            );
            let l = format!("tl{n}{}", b as u8);
            graph.push(format!("[{top}]format=yuv420p[{l}]"));
            lay.push(l);
        }
        k += 1;
        graph.push(format!(
            "[{}][{}]xfade={}:duration={}:offset=0,trim=start={}:duration={},setpts=PTS-STARTPTS[x{k}]",
            lay[0],
            lay[1],
            xfade_arg(tc.tk.as_deref().unwrap_or("fade"), tc.xc.as_deref()),
            f3(d),
            f3((ta - s0).max(0.0)),
            f3(len + 1.0)
        ));
        let next = format!("b{k}");
        graph.push(format!(
            "[{cur}][x{k}]overlay=x=0:y=0:format=auto:eof_action=repeat[{next}]"
        ));
        cur = next;
        from = ti;
    }
    let cur = stack(
        p,
        titles,
        st,
        a,
        ta,
        len,
        mid,
        &vtracks[from..],
        prs,
        None,
        cur,
        &mut args,
        &mut graph,
        &mut n,
        &mut k,
    );
    graph.push(if raw {
        format!("[{cur}]format=rgba[out]")
    } else if st.alpha {
        let pf = if encoder == "qtrle" {
            "argb"
        } else {
            "yuva444p10le"
        };
        format!("[{cur}]format=rgba,format={pf}[out]")
    } else {
        // 色の情報は絵の側にも付ける（FFmpeg のバージョンによっては、引数だけでは書き込まれない）
        let tag = if st.tune.tag && encoder != "mjpeg" {
            ",setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709"
        } else {
            ""
        };
        format!("[{cur}]{}{tag}[out]", out_format(encoder))
    });
    args.push("-filter_complex".into());
    args.push(graph.join(";"));
    args.extend(["-map", "[out]", "-an", "-frames:v"].map(s));
    args.push((b - a).to_string());
    args.push("-r".into());
    args.push(fps.arg());
    if raw {
        args.extend(
            [
                "-c:v", "rawvideo", "-pix_fmt", "rgba", "-f", "rawvideo", "-",
            ]
            .map(s),
        );
        return args;
    }
    if st.alpha {
        args.extend(["-c:v", encoder].map(s));
        if encoder == "prores_ks" {
            args.extend(["-profile:v", "4444", "-vendor", "apl0", "-alpha_bits", "16"].map(s));
        }
    } else {
        args.extend(encoder_args(encoder, st.video_bitrate, fps, &st.tune));
    }
    args.extend(["-progress", "pipe:1"].map(s));
    args.push(output.to_string_lossy().into_owned());
    args
}

/// 音声をまとめて作る命令：鳴るトラックの、ファイルのある素材のクリップを、それぞれの位置に置いて混ぜる
fn audio_step(
    p: &Project,
    st: &Settings,
    f0: u64,
    f1: u64,
    output: &Path,
    codec: &[String],
) -> Step {
    let fps = st.fps;
    let (t0, t1) = (fps.time(f0), fps.time(f1));
    let seconds = t1 - t0;
    let rate = if st.audio_rate == 0 {
        48_000
    } else {
        st.audio_rate
    };
    let mut args: Vec<String> = HEAD.map(s).to_vec();
    if let Some(pcm) = &st.audio_pcm {
        args.extend(["-f", "f32le", "-ar", "48000", "-ac", "2", "-i"].map(s));
        args.push(pcm.to_string_lossy().into_owned());
        args.push("-vn".into());
        args.extend_from_slice(codec);
        args.extend(["-progress", "pipe:1"].map(s));
        args.push(output.to_string_lossy().into_owned());
        return Step::Audio {
            args,
            seconds,
            output: output.to_path_buf(),
        };
    }
    let mut parts = vec![];
    let mut n = 0;
    for c in &p.clips {
        let Some(tr) = p.track(&c.tr) else { continue };
        if tr.kind != TrackKind::Audio || !audible(p, tr) || c.kind != ClipType::Media {
            continue;
        }
        let Some(m) = c.m.as_deref().and_then(|id| p.media(id)) else {
            continue;
        };
        if !has_file(m) || m.k == "画像" || (m.k == "映像" && m.no_audio == 1) {
            continue;
        }
        let a = c.start.max(t0);
        let b = c.end().min(t1);
        // 静止・逆再生の間は、音を出さない
        if b - a < 0.01 || c.rate() <= 0.0 {
            continue;
        }
        args.push("-ss".into());
        args.push(f3(c.media_at(c.src_in + (a - c.start))));
        args.push("-t".into());
        args.push(f3((b - a) * c.rate()));
        args.push("-i".into());
        args.push(m.path.clone().unwrap_or_default());
        let gain = 10f64.powf(c.vol.unwrap_or(0.0) / 20.0);
        let delay = ((a - t0) * 1000.0).round() as u64;
        parts.push(format!(
            "[{n}:a]aresample={rate},aformat=sample_fmts=fltp:channel_layouts=stereo,{}{},adelay={delay}:all=1[a{n}]",
            atempo(c.rate()),
            volume_filter(c, gain, a - c.start)
        ));
        n += 1;
    }
    let graph = if n == 0 {
        args.extend(["-f", "lavfi", "-i"].map(s));
        args.push(format!("anullsrc=r={rate}:cl=stereo"));
        format!("[0:a]atrim=0:{}[out]", f3(seconds))
    } else {
        let ins: String = (0..n).map(|i| format!("[a{i}]")).collect();
        format!("{};{ins}amix=inputs={n}:normalize=0:duration=longest,apad=whole_dur={},atrim=0:{}[out]", parts.join(";"), f3(seconds), f3(seconds))
    };
    args.push("-filter_complex".into());
    args.push(graph);
    args.extend(["-map", "[out]", "-vn"].map(s));
    args.extend_from_slice(codec);
    args.extend(["-progress", "pipe:1"].map(s));
    args.push(output.to_string_lossy().into_owned());
    Step::Audio {
        args,
        seconds,
        output: output.to_path_buf(),
    }
}

/// プレビューと同じ切り替えができるトランジション（画面側の transitions.ts と同じ名前。FFmpeg の xfade の transition）
pub const TRANSITIONS: [&str; 53] = [
    "fade",
    "fadeblack",
    "fadewhite",
    "wipeleft",
    "wiperight",
    "wipeup",
    "slideleft",
    "slideright",
    "circleopen",
    "circleclose",
    "zoomin",
    "pixelize",
    "wipedown",
    "wipetl",
    "wipetr",
    "wipebl",
    "wipebr",
    "slideup",
    "slidedown",
    "coverleft",
    "coverright",
    "coverup",
    "coverdown",
    "revealleft",
    "revealright",
    "smoothleft",
    "smoothright",
    "vertopen",
    "vertclose",
    "horzopen",
    "horzclose",
    "diagtl",
    "diagbr",
    "radial",
    "rectcrop",
    "circlecrop",
    "dissolve",
    "hblur",
    "fadegrays",
    "squeezeh",
    "hlslice",
    "hlwind",
    "matte",
    "iris",
    "curtain",
    "wave",
    "blinds",
    "colorcircle",
    "squares",
    "ink",
    "stripes",
    "bars",
    "lightleak",
];

/// xfade の引数（transition=…）。演出のトランジションは custom の式で、画面側の transitions.ts（fxState・leakL）と同じ形を作る
pub fn xfade_arg(k: &str, color: Option<&str>) -> String {
    match custom_expr(k, color.and_then(hex_rgb)) {
        Some(e) => format!("transition=custom:expr='{e}'"),
        None => format!("transition={k}"),
    }
}
/// BT.601（テレビの範囲）の Y・U・V。k は明るさ
fn yuv(c: [f64; 3], k: f64) -> String {
    let (r, g, b) = (c[0] / 255.0 * k, c[1] / 255.0 * k, c[2] / 255.0 * k);
    let y = 16.0 + 65.481 * r + 128.553 * g + 24.966 * b;
    let u = 128.0 - 37.797 * r - 74.203 * g + 112.0 * b;
    let v = 128.0 + 112.0 * r - 93.786 * g - 18.214 * b;
    format!("if(eq(PLANE,0),{y:.2},if(eq(PLANE,1),{u:.2},{v:.2}))")
}
fn yuv_k(c: [f64; 3], k: &str) -> String {
    let (r, g, b) = (c[0] / 255.0, c[1] / 255.0, c[2] / 255.0);
    let y = 65.481 * r + 128.553 * g + 24.966 * b;
    let u = -37.797 * r - 74.203 * g + 112.0 * b;
    let v = 112.0 * r - 93.786 * g - 18.214 * b;
    format!("if(eq(PLANE,0),16+{y:.3}*({k}),if(eq(PLANE,1),128+{u:.3}*({k}),128+{v:.3}*({k})))")
}
/// "#rrggbb" を 0〜255 の RGB に
fn hex_rgb(s: &str) -> Option<[f64; 3]> {
    let h = s.strip_prefix('#')?;
    if h.len() != 6 {
        return None;
    }
    let n = u32::from_str_radix(h, 16).ok()?;
    Some([
        ((n >> 16) & 255) as f64,
        ((n >> 8) & 255) as f64,
        (n & 255) as f64,
    ])
}
fn custom_expr(k: &str, cc: Option<[f64; 3]>) -> Option<String> {
    let col = |c: [f64; 3]| yuv(cc.unwrap_or(c), 1.0);
    let ab = "if(lt({p},0.5),A,B)";
    let q = "(({t})*({t})*(3-2*({t})))".replace("{t}", "if(lt({p},0.5),2*{p},2-2*{p})");
    let d = "(hypot(({u}-0.5)*{r},{v}-0.5)/(hypot(0.5*{r},0.5)*1.02))";
    let fr = |x: &str| format!("(({x})-floor({x}))");
    let st = |cond: String, c: String| format!("if({cond},{c},{ab})");
    let e = match k {
        "matte" => st(
            format!("gt(abs({{v}}-0.5),0.5-0.5*{q})"),
            col([0.0, 0.0, 0.0]),
        ),
        "iris" => st(format!("gt({d},1-{q})"), col([0.0, 0.0, 0.0])),
        "curtain" => st(
            format!("gt(abs({{u}}-0.5),0.5-0.5*{q})"),
            yuv_k(cc.unwrap_or([52.0, 58.0, 70.0]), "0.8+0.4*abs({u}-0.5)"),
        ),
        "blinds" => st(format!("lt({},{q})", fr("{v}*8")), col([0.0, 0.0, 0.0])),
        "colorcircle" => {
            let c = col([232.0, 226.0, 212.0]);
            format!("if(lt({{p}},0.5),if(lt({d},2*{{p}}),{c},A),if(lt({d},2*{{p}}-1),B,{c}))")
        }
        "wave" => {
            let c = col([123.0, 177.0, 186.0]);
            format!("if(gte({{v}},2.15-2.2*{{p}}+0.04*sin({{u}}*12.57-{{p}}*8+1.5)),B,if(gte({{v}},1.05-2.2*{{p}}+0.04*sin({{u}}*12.57+{{p}}*8)),{c},A))")
        }
        "squares" => {
            let c = col([31.0, 36.0, 51.0]);
            let t = "((floor({u}*8*{r})/(8*{r})+floor({v}*8)/8)/2)";
            let e = format!("max(abs({}-0.5),abs({}-0.5))", fr("{u}*8*{r}"), fr("{v}*8"));
            format!("if(lt({{p}},0.5),if(lt({e},clip(3.2*{{p}}-0.6*{t},0,1)/2),{c},A),if(lt({e},(1-clip(1.6*(2*{{p}}-1)-0.6*{t},0,1))/2),{c},B))")
        }
        "ink" => {
            let c = col([43.0, 58.0, 85.0]);
            let dd = "(({u}*{r}+1-{v})/({r}+1)+0.06*sin({u}*17+{v}*9)+0.04*sin({u}*31-{v}*23))";
            format!("if(lt({dd},2.5*{{p}}-1.4),B,if(lt({dd},2.5*{{p}}-0.15),{c},A))")
        }
        "stripes" | "bars" => {
            let (c, i, x) = if k == "bars" {
                (col([232.0, 226.0, 212.0]), "floor({u}*8)", "{v}")
            } else {
                (col([123.0, 177.0, 186.0]), "floor(({v}-{u}*0.6)*7)", "{u}")
            };
            let dl = fr(&format!("sin({i}*12.9898)*43758.5453"));
            format!(
                "if(lt({x},({{p}}-0.5-0.15*{dl})/0.35),B,if(lt({x},({{p}}-0.15*{dl})/0.35),{c},A))"
            )
        }
        "lightleak" => {
            let s = "(clip(({p}-0.35)/0.3,0,1)*clip(({p}-0.35)/0.3,0,1)*(3-2*clip(({p}-0.35)/0.3,0,1)))";
            let l = "min(1,exp(-((({u}+0.35-1.7*{p})*{r})*(({u}+0.35-1.7*{p})*{r})+({v}-0.4)*({v}-0.4)*0.6)/0.12)*sin({p}*3.14159265)*1.2)";
            let base = format!("(A*(1-{s})+B*{s})");
            format!("if(eq(PLANE,0),min(235,{base}+219*{l}),if(eq(PLANE,1),clip({base}-12*{l},16,240),clip({base}+15*{l},16,240)))")
        }
        _ => return None,
    };
    Some(
        e.replace("{p}", "(1-P)")
            .replace("{u}", "(X/W)")
            .replace("{v}", "(Y/H)")
            .replace("{r}", "(W/H)"),
    )
}

/// FFmpeg の blend の名前（通常・知らない値なら None）
pub fn blend_mode(bm: Option<&str>) -> Option<&'static str> {
    Some(match bm? {
        "add" => "addition",
        "multiply" => "multiply",
        "screen" => "screen",
        "overlay" => "overlay",
        "hardlight" => "hardlight",
        "darken" => "darken",
        "lighten" => "lighten",
        "difference" => "difference",
        _ => return None,
    })
}

/// cur の上に lay を (x, y) に重ねる。合成モードがあれば、画面いっぱいの透明な層に置いてから blend で混ぜ、
/// 層の透明度の分だけ下に重ねる（画面の canvas の globalCompositeOperation と同じ）
#[allow(clippy::too_many_arguments)]
fn place(
    graph: &mut Vec<String>,
    cur: &str,
    lay: &str,
    x: &str,
    y: &str,
    bm: Option<&str>,
    k: usize,
    next: &str,
) {
    match blend_mode(bm) {
        None => graph.push(format!(
            "[{cur}][{lay}]overlay=x={x}:y={y}:format=auto:eof_action=repeat[{next}]"
        )),
        Some(m) => graph.push(format!(
            "[{cur}]split[q{k}a][q{k}b];[q{k}b]format=rgba,colorchannelmixer=aa=0[q{k}z];[q{k}z][{lay}]overlay=x={x}:y={y}:format=auto:eof_action=repeat,format=rgba,split[q{k}l][q{k}m];[q{k}m]alphaextract[q{k}k];[q{k}a]split[q{k}c][q{k}d];[q{k}c]format=gbrp[q{k}e];[q{k}l]format=gbrp[q{k}f];[q{k}e][q{k}f]blend=all_mode={m}[q{k}g];[q{k}g][q{k}k]alphamerge[q{k}h];[q{k}d][q{k}h]overlay=x=0:y=0:format=auto[{next}]"
        )),
    }
}

/// トランジションのオブジェクト [s, e] の A（b = false：s に映っているもの。途中で終わるものは e まで延ばす）・
/// B（b = true：e に映っているもの。途中から始まるものは s から前倒し）の形にしたクリップ（画面の core/transObj.ts と同じ）
pub fn trans_view(c: &Clip, s: f64, e: f64, b: bool) -> Option<Clip> {
    const EPS: f64 = 1e-6;
    let mut v = c.clone();
    if !b {
        if !(c.start <= s + EPS && c.end() > s + EPS) {
            return None;
        }
        if c.end() < e {
            v.src_out = c.src_in + (e - c.start);
        }
    } else {
        if !(c.start <= e + EPS && c.end() > e + EPS) {
            return None;
        }
        if c.start > s {
            v.src_in = c.src_in - (c.start - s);
            v.start = s;
        }
    }
    Some(v)
}

/// トランジションのある、つなぎ目の前後のクリップ
pub struct Pair<'a> {
    pub a: &'a Clip,
    pub b: &'a Clip,
    pub k: &'static str,
    /// 長さ（2 つのクリップの短いほうまで）と、タイムライン上の始めと終わり（つなぎ目を中心に）
    pub d: f64,
    pub w0: f64,
    pub w1: f64,
}

fn is_picture(p: &Project, c: &Clip) -> bool {
    c.kind == ClipType::Media
        && c.m
            .as_deref()
            .and_then(|id| p.media(id))
            .is_some_and(|m| m.k == "映像" || m.k == "画像")
}

/// 映るトラックのトランジション（画面側の trPairs と同じ決め方）
pub fn pairs<'a>(p: &'a Project, vtracks: &[&str]) -> Vec<Pair<'a>> {
    let mut out = Vec::new();
    for b in &p.clips {
        let Some(x) = &b.xin else { continue };
        let Some(k) = TRANSITIONS.iter().find(|t| **t == x.k) else {
            continue;
        };
        if !vtracks.contains(&b.tr.as_str()) || !is_picture(p, b) {
            continue;
        }
        let Some(a) = p.clips.iter().find(|c| {
            c.id != b.id && c.tr == b.tr && is_picture(p, c) && (c.end() - b.start).abs() < 1e-3
        }) else {
            continue;
        };
        let d0 = if x.d > 0.0 { x.d } else { 1.0 };
        let d = d0.min(a.len()).min(b.len()).max(0.05);
        out.push(Pair {
            a,
            b,
            k,
            d,
            w0: b.start - d / 2.0,
            w1: b.start + d / 2.0,
        });
    }
    out
}

/// 映像の素材の読み方：読み始める秒と長さ、頭に足す長さ、フィルター（コマの時刻をそろえる前・そろえたあと）
struct ReadPlan {
    ss: f64,
    t: f64,
    pre: f64,
    head: (String, String),
}

/// クリップの秒 src から len 秒ぶんを映すための読み方。速さ・静止・逆再生・フレーム補間・コマ落としをまとめて決める
fn read_plan(c: &Clip, src: f64, len: f64, fps: Fps) -> ReadPlan {
    let r = c.rate();
    // コマ落とし：区切りの途中から始まるときは、その区切りの頭から読んで、あとで切り落とす
    let hz = c.hz.filter(|h| *h > 0.0);
    let lead = hz.map_or(0.0, |h| (src - ((src * h + 1e-4).floor() / h)).max(0.0));
    let (src, len) = (src - lead, len + lead);
    let after = hz.map_or(String::new(), |h| {
        // 区切りが変わったコマだけを残し、間は同じ絵で埋める
        let at = src.rem_euclid(1.0 / h);
        let at = if (1.0 / h - at) < 1e-3 { 0.0 } else { at };
        let q = |t: &str| format!("floor(({t}+{at:.6})*{h:.6}+0.001)");
        format!(
            ",select='isnan(prev_selected_t)+gt({},{})',fps={},tpad=stop_mode=clone:stop_duration={}{}",
            q("t"),
            q("prev_selected_t"),
            fps.arg(),
            f3(1.0 / h),
            if lead > 1e-6 {
                format!(",trim=start={lead:.6},setpts=PTS-STARTPTS")
            } else {
                String::new()
            }
        )
    });
    let ms = c.media_at(src);
    // 静止：その秒に映っているコマを 1 枚だけ取り出して、止めておく（素材の終わりでも必ず取れるように、少し前から読む）
    if r.abs() < 1e-9 {
        let ss = (ms - 0.4).max(0.0);
        return ReadPlan {
            ss,
            t: (ms.max(0.0) - ss) + 0.002,
            pre: 0.0,
            head: (
                "reverse,trim=end_frame=1,setpts=PTS-STARTPTS".into(),
                format!(",tpad=stop_mode=clone:stop_duration={}{after}", f3(len)),
            ),
        };
    }
    // 補間に使う、前後の余分（素材の秒）
    let pad = if c.itp.is_some() { 0.2 } else { 0.0 };
    let mi = |cut: f64| {
        let mode = match c.itp.as_deref() {
            Some("flow") => "mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1",
            _ => "blend",
        };
        format!(
            ",minterpolate=fps={}:mi_mode={mode},trim=start={:.6},setpts=PTS-STARTPTS",
            fps.arg(),
            cut.max(0.0)
        )
    };
    // 逆再生：終わりの側から読んで裏返す。絵をためるので、要る分だけを読む（len には 1 秒の余裕が入っている）
    if r < 0.0 {
        let v = -r;
        let need = (len - 1.0).max(0.04) + 0.1;
        let (hi, lo) = (ms.max(0.0) + pad, (ms - need * v - pad).max(0.0));
        let mut head = format!("reverse,setpts=(PTS-STARTPTS)/{v:.6}");
        if c.itp.is_some() {
            head += &mi(pad / v);
        }
        return ReadPlan {
            ss: lo,
            t: (hi - lo).max(0.05) + 0.002,
            pre: 0.0,
            head: (
                head,
                format!(",tpad=stop_mode=clone:stop_duration={}{after}", f3(len)),
            ),
        };
    }
    let pre = (-ms).max(0.0) / r;
    if c.itp.is_some() {
        let ss = (ms.max(0.0) - pad).max(0.0);
        return ReadPlan {
            ss,
            t: ms.max(0.0) - ss + len * r + pad,
            pre,
            head: (
                format!("setpts=PTS/{r:.6}{}", mi((ms.max(0.0) - ss) / r)),
                after,
            ),
        };
    }
    ReadPlan {
        ss: ms.max(0.0),
        t: len * r,
        pre,
        head: (setpts(r), after),
    }
}

/// 映像・画像のクリップの入力を args に足し、拡大率・回転・不透明度をつけるフィルター（`[n:v]...`、出力の名前はなし）と、
/// 置く位置のずれ（x, y）、頭に足す長さ（素材の頭より前から始めるとき）、使った入力の数を返す
fn clip_input(
    p: &Project,
    c: &Clip,
    src: f64,
    len: f64,
    n: usize,
    st: &Settings,
    args: &mut Vec<String>,
) -> Option<(String, f64, f64, f64, usize)> {
    let m = c.m.as_deref().and_then(|id| p.media(id))?;
    if m.k != "映像" && m.k != "画像" {
        return None;
    }
    let fps = st.fps;
    let (w, h) = (st.width, st.height);
    let mut pre = 0.0;
    let mut timing = None;
    if has_file(m) && m.k == "画像" {
        args.extend(["-loop", "1", "-framerate"].map(s));
        args.push(fps.arg());
        args.push("-t".into());
        args.push(f3(len));
        args.push("-i".into());
        args.push(m.path.clone().unwrap_or_default());
    } else if has_file(m) {
        let r = read_plan(c, src, len, fps);
        pre = r.pre;
        args.push("-ss".into());
        args.push(f3(r.ss));
        args.push("-t".into());
        args.push(f3(r.t));
        args.push("-i".into());
        args.push(m.path.clone().unwrap_or_default());
        timing = Some(r.head);
    } else {
        // ファイルのない見本の素材：色の画面
        args.extend(["-f", "lavfi", "-i"].map(s));
        args.push(format!(
            "color=c={}:s={w}x{h}:r={}",
            color(m.col.first()),
            fps.arg()
        ));
    }
    let (fx, dn) = units_chain(p, c, st, n, len, src - c.src_in, args);
    let steady = st
        .stabs
        .get(&c.id)
        .filter(|_| has_file(m) && m.k == "映像")
        .and_then(|s| stab_chain(s, src + pre, w, h))
        .map(|f| format!(",{f}"))
        .unwrap_or_default();
    let head = match timing {
        Some((a, b)) => format!("[{n}:v]{a}{steady},fps={}{b}", fps.arg()),
        None => format!("[{n}:v]setpts=PTS-STARTPTS{steady},fps={}", fps.arg()),
    };
    // キーフレームがあるとき：画面いっぱいの透明な画像に、フレームごとの位置・大きさ・回転・不透明度で置いたものを返す
    if c.animated() {
        let base = format!(
            "{head},scale=w={w}:h={h}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1{fx}"
        );
        let s0 = if m.k == "画像" { src } else { src.max(0.0) };
        let (f, used) = anim_chain(c, &base, s0, len, n + 1 + dn, st, args);
        return Some((f, 0.0, 0.0, pre, 1 + dn + used));
    }
    let sc = c.scale.unwrap_or(100.0) / 100.0;
    let rot = c.rot.unwrap_or(0.0);
    // 拡大率がほぼ 0 のときは、いちばん小さい絵（2px）も残さず、見えなくする
    let op = if sc < MIN_SCALE {
        0.0
    } else {
        (c.op.unwrap_or(100.0) / 100.0).clamp(0.0, 1.0)
    };
    let (bw, bh) = (
        ((w as f64) * sc).round().max(2.0) as u32,
        ((h as f64) * sc).round().max(2.0) as u32,
    );
    let mut f = if fx.is_empty() || (sc - 1.0).abs() < 1e-9 {
        format!(
            "{head},scale=w={bw}:h={bh}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1{fx}"
        )
    } else {
        // エフェクトは 100% の大きさで掛けてから、拡大・縮小する（画面のプレビューと同じ）
        format!(
            "{head},scale=w={w}:h={h}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1{fx},scale=w='max(2,trunc(iw*{sc:.6}/2)*2)':h='max(2,trunc(ih*{sc:.6}/2)*2)'"
        )
    };
    if rot != 0.0 || op < 1.0 {
        f.push_str(",format=rgba");
        if rot != 0.0 {
            let r = format!("{:.6}", rot.to_radians());
            f.push_str(&format!(",rotate=a={r}:ow=rotw({r}):oh=roth({r}):c=none"));
        }
        if op < 1.0 {
            f.push_str(&format!(",colorchannelmixer=aa={:.3}", op));
        }
    }
    let dx = c.x.unwrap_or(0.0) / 100.0 * w as f64;
    let dy = c.y.unwrap_or(0.0) / 100.0 * h as f64;
    Some((f, dx, dy, pre, 1 + dn))
}

/// 色補正・エフェクト・スタイルを、エフェクトコントロールの順（Deco の order。なければ色補正 → ぼかし・モザイク → 周辺を暗く）に掛ける。
/// 100% の大きさの絵に続ける鎖（先頭に `,`）と、足した入力の数を返す。
/// - 重ねる絵：PNG を scale2ref で絵の大きさに合わせて overlay
/// - 見える範囲：PNG の明るさを、今の不透明度に掛ける（alphaextract・blend の multiply・alphamerge。プレビューの destination-in と同じ）
/// - 見える範囲のあとに色やぼかしを掛けるときは、不透明度を残す（alphaextract して、あとで戻す）
///
/// t0：この区間の最初のフレームが、クリップの頭から何秒か（フェード・動画合成の時刻）
fn units_chain(
    p: &Project,
    c: &Clip,
    st: &Settings,
    n: usize,
    len: f64,
    t0: f64,
    args: &mut Vec<String>,
) -> (String, usize) {
    let deco = st.decos.get(&c.id);
    let default: Vec<String> = ["color", "fxblur", "fxmosaic", "vig"]
        .map(String::from)
        .to_vec();
    let order = deco.map(|d| d.order.clone()).unwrap_or(default);
    let k = st.height as f64 / 1080.0;
    let mut f = String::new();
    let mut used = 0;
    // 素材そのものが透けているとき（画面が印を付ける）は、最初から不透明度を残す
    let mut alpha = deco.is_some_and(|d| d.pads.contains_key("@alpha"));
    // シャドーで広げた余白（px）。あとの重ねる絵・見える範囲は、その内側に合わせる
    let mut pad: i64 = 0;
    // 選択範囲：開いている範囲（鎖の名前の頭と、範囲の PNG の入力の番号）
    let mut sel: Option<(String, SelMask)> = None;
    for (j, key) in order.iter().enumerate() {
        let t = format!("u{n}x{j}");
        // 2 つ目からのエフェクトは、その値を持つもの（extra）から読む
        let u = key.split('~').next().unwrap_or(key);
        // c0：クリップそのもの（人物・顔のマスク、素材の時刻はクリップに 1 つ）
        let c0 = c;
        let c = deco.and_then(|d| d.extra.get(key)).unwrap_or(c);
        // 選択範囲：ここで絵を 2 つに分け、片方にだけ下のエフェクトを掛けて、範囲の形（PNG の明るさ）で元の絵に重ねる
        if u == "sel" {
            if let Some((g, m)) = sel.take() {
                f.push_str(&sel_close(&g, &m));
                alpha = true;
            }
            // 自動選択：範囲は、色（元の絵から colorkey）か、人物・顔のマスク（クリップに 1 つ）から作る
            if c.sl_s.as_deref() == Some("auto") {
                let post = sel_post(c, k);
                match c.sl_a.as_deref().unwrap_or("color") {
                    "person" | "face" => {
                        let sg = if c.sl_a.as_deref() == Some("face") {
                            c0.fc.as_ref()
                        } else {
                            c0.sg.as_ref()
                        };
                        let Some(sg) = sg else { continue };
                        let Some(mk) = mask_input(st, c0, sg, n + used + 1, len, t0, args) else {
                            continue;
                        };
                        used += 1;
                        f.push_str(&format!(",split[{t}B][{t}W];{mk}[{t}m0];[{t}W]null"));
                    }
                    _ => {
                        let (r, g, b) = hex3(c.sl_c.as_deref(), (0x3c, 0x8c, 0x3c));
                        let sim = (c.sl_t.unwrap_or(15.0) / 100.0).clamp(0.01, 1.0);
                        // colorkey は近い色を透明にするので、不透明度を取り出して反転すると「近い色ほど白」になる。元の絵の透明な所は範囲にしない
                        f.push_str(&format!(
                            ",format=rgba,split=3[{t}B][{t}W][{t}K];[{t}K]split[{t}K1][{t}K2];[{t}K1]colorkey=0x{r:02x}{g:02x}{b:02x}:{sim:.4}:0.05,alphaextract,negate[{t}K3];[{t}K2]alphaextract[{t}K4];[{t}K3][{t}K4]blend=all_mode=multiply[{t}m0];[{t}W]null"
                        ));
                    }
                }
                sel = Some((t, SelMask::Made(post)));
                continue;
            }
            // 位置・大きさ・回転にキーフレームがあれば（追跡したときなど）、範囲の形を毎フレーム式で作る（画面の PNG は止まった形）
            let pre = if key == "sel" {
                String::new()
            } else {
                format!("{key}/")
            };
            let kl = |n: &str| c0.kf_of(&format!("{pre}{n}"));
            if ["slX", "slY", "slW", "slH", "slR"]
                .iter()
                .any(|n| kl(n).is_some())
            {
                let a = sel_alpha(c, &kl, c0.src_in + t0, c0.kf_rep, k, st.width, st.height);
                f.push_str(&format!(
                    ",format=rgba,split=3[{t}B][{t}W][{t}G];[{t}G]format=gray,geq=lum='255*({a})'[{t}m0];[{t}W]null"
                ));
                sel = Some((t, SelMask::Made(String::new())));
                continue;
            }
            let Some(p) = deco.and_then(|d| d.files.get(key)) else {
                continue;
            };
            args.extend(["-loop", "1", "-framerate"].map(s));
            args.push(st.fps.arg());
            args.push("-t".into());
            args.push(f3(len));
            args.push("-i".into());
            args.push(p.to_string_lossy().into_owned());
            used += 1;
            f.push_str(&format!(",split[{t}B][{t}W];[{t}W]null"));
            sel = Some((t, SelMask::Input(n + used)));
            continue;
        }
        let pixel = |flt: &str, alpha: bool| -> String {
            if alpha {
                format!(",format=rgba,split[{t}a][{t}b];[{t}b]alphaextract[{t}l];[{t}a]{flt}[{t}e];[{t}e][{t}l]alphamerge")
            } else {
                format!(",{flt}")
            }
        };
        // まわりの色を混ぜるもの（ぼかし・モザイク）：透けている所の色が混ざらないよう、不透明度を掛けてから処理して戻す。形は元のまま
        let soft = |flt: &str, alpha: bool| -> String {
            if alpha {
                format!(",format=gbrap,split[{t}a][{t}b];[{t}b]alphaextract[{t}l];[{t}a]premultiply=inplace=1,{flt},format=gbrap,unpremultiply=inplace=1[{t}e];[{t}e][{t}l]alphamerge")
            } else {
                format!(",{flt}")
            }
        };
        match u {
            "color" => {
                if let Some(file) = st.luts.get(&c.id) {
                    f.push_str(&pixel(&lut_filter(file), alpha));
                }
            }
            // ぼかし。前の版のプロジェクトは、ぼかしとモザイクを 1 つ（fxblur）に持っていたので、
            // モザイクの欄（fxmosaic）が並んでいないときは、ここでモザイクも掛ける
            "fxblur" => {
                let mut v: Vec<String> = blur_filters(c, k);
                if !order
                    .iter()
                    .any(|x| x.split('~').next() == Some("fxmosaic"))
                {
                    v.extend(mosaic_filters(c, k));
                }
                if !v.is_empty() {
                    f.push_str(&soft(&v.join(","), alpha));
                }
            }
            "fxmosaic" => {
                let v = mosaic_filters(c, k);
                if !v.is_empty() {
                    f.push_str(&soft(&v.join(","), alpha));
                }
            }
            "vig" => {
                let vig = c.fx_vig.unwrap_or(0.0).clamp(0.0, 100.0);
                if vig >= 0.5 {
                    let a = vig / 100.0 * std::f64::consts::FRAC_PI_2;
                    f.push_str(&pixel(
                        &format!("format=gbrp,vignette=angle={a:.6}:dither=0,format=yuv420p"),
                        alpha,
                    ));
                }
            }
            "rblur" => {
                let a = c.rb_a.unwrap_or(0.0).clamp(0.0, 100.0);
                if a >= 0.5 {
                    f.push_str(&soft(&radial_blur(c, pad, &t), alpha));
                }
            }
            "lblur" => {
                let r = c.lb_r.unwrap_or(0.0).max(0.0) * k;
                if r >= 0.5 {
                    let mut b = lens_blur(r, &t);
                    if alpha {
                        b = b.replacen("format=gbrp,", "format=gbrap,", 1);
                    }
                    f.push_str(&soft(&b, alpha));
                }
            }
            // リサイズは、拡大率と同じくエフェクトのあと（下の rs_scale）に掛ける
            "rsz" => {}
            "flip" => {
                if c.fl_on.unwrap_or(0.0) >= 0.5 {
                    let mut v = vec![];
                    if c.fl_h.unwrap_or(1.0) >= 0.5 {
                        v.push("hflip");
                    }
                    if c.fl_v.unwrap_or(0.0) >= 0.5 {
                        v.push("vflip");
                    }
                    if !v.is_empty() {
                        f.push_str(&format!(",{}", v.join(",")));
                    }
                }
            }
            "glow" => {
                let s0 = c.gl_s.unwrap_or(0.0).clamp(0.0, 300.0) / 100.0;
                if s0 > 0.0 {
                    f.push_str(&glow(c, k, &t));
                    alpha = true;
                }
            }
            "flash" => {
                let a = c.fl_a.unwrap_or(0.0).clamp(0.0, 100.0) / 100.0;
                if a > 0.0 {
                    let (r, g, b) = hex3(c.fl_c.as_deref(), (255, 255, 255));
                    f.push_str(&pixel(
                        &format!("lutrgb=r='val+({r}-val)*{a:.4}':g='val+({g}-val)*{a:.4}':b='val+({b}-val)*{a:.4}'"),
                        alpha,
                    ));
                }
            }
            "mono" => {
                let s0 = c.mo_s.unwrap_or(0.0).clamp(0.0, 100.0) / 100.0;
                if s0 > 0.0 && c.mo_f.unwrap_or(0.0) >= 0.5 {
                    // 濃淡を無視：元の明るさに関係なく、選んだ色 1 色に寄せる
                    let (r, g, b) = hex3(c.mo_c.as_deref(), (255, 255, 255));
                    f.push_str(&pixel(
                        &format!("lutrgb=r='val+({r}-val)*{s0:.4}':g='val+({g}-val)*{s0:.4}':b='val+({b}-val)*{s0:.4}'"),
                        alpha,
                    ));
                } else if s0 > 0.0 {
                    f.push_str(&pixel(&mono(c, s0), alpha));
                }
            }
            "sharp" => {
                let a = c.sr_a.unwrap_or(0.0).clamp(0.0, 300.0).round();
                if a > 0.0 {
                    let (cc, o) = (900.0 + 8.0 * a, -a);
                    let m = format!("{o} {o} {o} {o} {cc} {o} {o} {o} {o}");
                    f.push_str(&pixel(
                        &format!("format=gbrp,convolution=0m='{m}':1m='{m}':2m='{m}':0rdiv=1/900:1rdiv=1/900:2rdiv=1/900"),
                        alpha,
                    ));
                }
            }
            "ripple" => {
                // 波紋：中心からの距離で波を作り、中心の向きに絵（不透明度も）をずらす
                let a = c.rp_a.unwrap_or(0.0).clamp(0.0, 100.0) * k;
                if a > 0.0 {
                    let l = c.rp_l.unwrap_or(80.0).clamp(10.0, 400.0) * k;
                    let s = c.rp_s.unwrap_or(1.0).clamp(-5.0, 5.0);
                    let px = c.rp_x.unwrap_or(0.0).clamp(-50.0, 50.0);
                    let py = c.rp_y.unwrap_or(0.0).clamp(-50.0, 50.0);
                    let pre = format!(
                        "st(0,X-(W/2+{px:.3}*W/100));st(1,Y-(H/2+{py:.3}*H/100));st(2,max(1e-6,hypot(ld(0),ld(1))));st(3,{a:.3}*sin(2*PI*(ld(2)/{l:.3}-{s:.3}*(T+{t0:.4}))));"
                    );
                    let at = "(X-ld(0)/ld(2)*ld(3),Y-ld(1)/ld(2)*ld(3))";
                    f.push_str(&format!(
                        ",format=gbrap,geq=r='{pre}r{at}':g='{pre}g{at}':b='{pre}b{at}':a='{pre}alpha{at}'"
                    ));
                    alpha = true;
                }
            }
            "rgbs" => {
                // 色ずれ：赤を角度の向きに、青を反対の向きにずらす（はみ出す所は端の色）
                let a = c.ca_a.unwrap_or(0.0).clamp(0.0, 100.0) * k;
                if a > 0.0 {
                    let d = c.ca_d.unwrap_or(0.0).to_radians();
                    let (sx, sy) = ((d.cos() * a).round() as i64, (d.sin() * a).round() as i64);
                    if sx != 0 || sy != 0 {
                        f.push_str(&format!(
                            ",format=gbrap,rgbashift=rh={sx}:rv={sy}:bh={}:bv={}:edge=smear",
                            -sx, -sy
                        ));
                        alpha = true;
                    }
                }
            }
            "dclip" => {
                if c.dc_on.unwrap_or(0.0) >= 0.5 {
                    let a = c.dc_a.unwrap_or(0.0).to_radians();
                    let off = c.dc_p.unwrap_or(0.0) * k;
                    let fw = (c.dc_f.unwrap_or(0.0) * k).max(1.0);
                    f.push_str(&format!(
                        ",format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*clip(0.5-((X-W/2)*{:.6}+(Y-H/2)*{:.6}-({off:.3}))/{fw:.3},0,1)'",
                        a.cos(),
                        a.sin()
                    ));
                    alpha = true;
                }
            }
            "fade" => {
                if let Some(e) = fade_expr(c, t0) {
                    f.push_str(&e);
                    alpha = true;
                }
            }
            "icomp" => {
                let Some(m) = c.ic_m.as_deref().and_then(|id| p.media(id)) else {
                    continue;
                };
                if !has_file(m) || (m.k != "画像" && m.k != "映像") {
                    continue;
                }
                let path = m.path.clone().unwrap_or_default();
                if m.k == "画像" {
                    args.extend(["-loop", "1", "-framerate"].map(s));
                    args.push(st.fps.arg());
                } else {
                    let d = if m.d > 0.0 { m.d } else { 1e9 };
                    // くり返すとき、つなぎ目でフィルターを作り直さない
                    args.extend(["-reinit_filter", "0", "-stream_loop", "-1", "-ss"].map(s));
                    args.push(f3(t0.max(0.0) % d));
                }
                args.push("-t".into());
                args.push(f3(len + 1.0));
                args.push("-i".into());
                args.push(path);
                used += 1;
                let i = n + used;
                let o = (c.ic_o.unwrap_or(100.0).clamp(0.0, 100.0)) / 100.0;
                // 先に決まった大きさにしておく（動画の大きさが途中で変わったとき、scale2ref がそろえ直せないため）
                let head = format!(",format=rgba,split[{t}b][{t}k];[{t}k]alphaextract[{t}m];[{i}:v]scale={}:{},setpts=PTS-STARTPTS,fps={},format=rgba[{t}o];[{t}o][{t}b]scale2ref=w=main_w:h=main_h[{t}p][{t}q];", st.width, st.height, st.fps.arg());
                let mix = match c.ic_b.as_deref() {
                    Some("multiply") => Some("multiply"),
                    Some("screen") => Some("screen"),
                    Some("add") => Some("addition"),
                    Some("overlay") => Some("overlay"),
                    _ => None,
                };
                f.push_str(&head);
                match mix {
                    None => f.push_str(&format!("[{t}p]colorchannelmixer=aa={o:.4}[{t}r];[{t}q][{t}r]overlay=format=auto,format=rgba[{t}s];[{t}s][{t}m]alphamerge")),
                    Some(m) => f.push_str(&format!("[{t}q]format=gbrp[{t}r];[{t}p]format=gbrp[{t}s];[{t}r][{t}s]blend=all_mode={m}:all_opacity={o:.4},format=rgba[{t}u];[{t}u][{t}m]alphamerge")),
                }
                alpha = true;
            }
            "seg" | "face" => {
                // 人物の切り抜き：マスク（rawvideo の白黒）を絵の大きさに合わせ、背景を消す・背景にだけエフェクトを掛ける（画面の fxExtra.ts と同じ）。
                // 顔を隠す（face）：顔のマスクの内側にエフェクトを掛ける（マスクを反転して、人物の切り抜きと同じ式で）
                let face = u == "face";
                let (sg, mode, amt, inv) = if face {
                    (
                        c.fc.as_ref(),
                        c.fc_m.as_deref().unwrap_or("mosaic"),
                        c.fc_a,
                        true,
                    )
                } else {
                    (
                        c.sg.as_ref(),
                        c.sg_m.as_deref().unwrap_or("blur"),
                        c.sg_a,
                        c.sg_i.unwrap_or(0.0) >= 0.5,
                    )
                };
                let Some(sg) = sg else { continue };
                let Some(mk) = mask_input(st, c, sg, n + used + 1, len, t0, args) else {
                    continue;
                };
                used += 1;
                let mk = if inv { format!("{mk},negate") } else { mk };
                // シャドーの余白があれば、内側の大きさに合わせてから余白（消える側）を付ける
                let (sz, padm) = if pad > 0 {
                    (
                        format!("=w=iw-{}:h=ih-{}", 2 * pad, 2 * pad),
                        format!(",pad=iw+{p2}:ih+{p2}:{pad}:{pad}:color=black", p2 = 2 * pad),
                    )
                } else {
                    (String::new(), String::new())
                };
                let bg = match mode {
                    "cut" => None,
                    "mosaic" => {
                        let b = (amt.unwrap_or(24.0) * k).round().max(2.0);
                        Some(format!("format=rgba,pixelize=width={b}:height={b}:mode=avg"))
                    }
                    "fill" => {
                        let (r, g, b) = hex3(c.fc_c.as_deref(), (0, 0, 0));
                        Some(format!("format=rgba,lutrgb=r={r}:g={g}:b={b}"))
                    }
                    "mono" => Some("format=rgba,colorchannelmixer=rr=0.299:rg=0.587:rb=0.114:gr=0.299:gg=0.587:gb=0.114:br=0.299:bg=0.587:bb=0.114".to_string()),
                    "dark" => {
                        let v = 1.0 - amt.unwrap_or(20.0).clamp(0.0, 100.0) / 100.0;
                        Some(format!("format=rgba,colorchannelmixer=rr={v:.4}:gg={v:.4}:bb={v:.4}"))
                    }
                    _ => {
                        let b = amt.unwrap_or(if face { 24.0 } else { 20.0 }).max(0.0) * k;
                        Some(if b >= 0.1 { format!("format=rgba,gblur=sigma={b:.3}:steps=3") } else { "format=rgba".into() })
                    }
                };
                match bg {
                    None => {
                        f.push_str(&format!(
                            ",format=rgba,split[{t}a][{t}b];[{t}b]alphaextract[{t}l];{mk}[{t}m];[{t}m][{t}l]scale2ref{sz}[{t}q0][{t}r];[{t}q0]format=gray{padm}[{t}q];[{t}r][{t}q]blend=all_mode=multiply[{t}s];[{t}a][{t}s]alphamerge"
                        ));
                        alpha = true;
                    }
                    Some(bg) => {
                        // 背景 + (元の絵 - 背景) × マスク。不透明度は元の絵のまま
                        f.push_str(&format!(
                            ",format=rgba,split[{t}a][{t}b];[{t}b]{bg}[{t}e];{mk}[{t}m];[{t}m][{t}a]scale2ref{sz}[{t}q0][{t}o];[{t}q0]format=gray{padm},format=gbrap[{t}z];[{t}e]format=gbrap[{t}x];[{t}o]format=gbrap[{t}y];[{t}x][{t}y][{t}z]maskedmerge,format=rgba"
                        ));
                    }
                }
            }
            "chroma" => {
                if c.ck_on.unwrap_or(0.0) >= 0.5 {
                    f.push_str(&chroma_key(c, &t));
                    alpha = true;
                }
            }
            "loop" => {
                if c.lp_on.unwrap_or(0.0) >= 0.5 {
                    f.push_str(&image_loop(c, &t));
                    alpha = true;
                }
            }
            "stShadow" => {
                let (sh, m) = shadow_chain(c, st, &t);
                f.push_str(&sh);
                pad += m;
            }
            _ if deco.is_some_and(|d| d.filters.contains_key(key)) => {
                // 画面が式から作ったフィルター（プレビューと同じ式。core/pix.ts）
                let d = deco.expect("deco");
                let bp = d.pads.get(key).copied().unwrap_or(0).max(0);
                if bp > 0 && sel.is_none() {
                    f.push_str(&format!(
                        ",format=rgba,pad=iw+{b2}:ih+{b2}:{bp}:{bp}:color=black@0",
                        b2 = 2 * bp
                    ));
                    pad += bp;
                }
                // 塗りの絵（グラデーション・画像）を使うフィルター
                if let Some(p) = d.files.get(key) {
                    args.extend(["-loop", "1", "-framerate"].map(s));
                    args.push(st.fps.arg());
                    args.push("-t".into());
                    args.push(f3(len));
                    args.push("-i".into());
                    args.push(p.to_string_lossy().into_owned());
                    used += 1;
                }
                f.push_str(
                    &d.filters[key]
                        .replace("{i}", &(n + used).to_string())
                        .replace("{t0}", &format!("{t0:.4}"))
                        .replace("{pad}", &pad.to_string())
                        .replace("{t}", &t),
                );
                alpha = true;
            }
            _ if deco.is_some_and(|d| d.seqs.contains_key(key)) => {
                // パーティクル：くり返す連番の画像を、クリップの頭から数えたフレームから重ねる
                let q = &deco.expect("deco").seqs[key];
                args.extend(["-loop", "1", "-framerate"].map(s));
                args.push(st.fps.arg());
                args.push("-i".into());
                args.push(q.pattern.to_string_lossy().into_owned());
                used += 1;
                let i = n + used;
                // 速さを変えて分けたクリップも、もとのクリップの頭から続ける（start は画面が渡す）
                let at = ((t0 + d_off(deco, key)) * st.fps.value()).round().max(0.0) as u64
                    % q.count.max(1);
                f.push_str(&format!(
                    ",format=rgba[{t}a];[{i}:v]trim=start_frame={at},setpts=PTS-STARTPTS,format=rgba[{t}o];[{t}o][{t}a]scale2ref=w=iw-{p2}:h=ih-{p2}:flags=bilinear[{t}p0][{t}b];[{t}p0]pad=iw+{p2}:ih+{p2}:{pad}:{pad}:color=black@0,setsar=1[{t}p];[{t}b][{t}p]overlay=format=auto:eof_action=repeat:shortest=1",
                    p2 = 2 * pad
                ));
                alpha = true;
            }
            _ => {
                let Some(p) = deco.and_then(|d| d.files.get(key)) else {
                    continue;
                };
                args.extend(["-loop", "1", "-framerate"].map(s));
                args.push(st.fps.arg());
                args.push("-t".into());
                args.push(f3(len));
                args.push("-i".into());
                args.push(p.to_string_lossy().into_owned());
                used += 1;
                let i = n + used;
                // 縁取り：先に絵のまわりを広げる（PNG は 100% の大きさ＋縁の太さ）
                let bp = if u == "stBorder" {
                    deco.and_then(|d| d.pads.get(key))
                        .copied()
                        .unwrap_or(0)
                        .max(0)
                } else {
                    0
                };
                if bp > 0 {
                    f.push_str(&format!(
                        ",format=rgba,pad=iw+{b2}:ih+{b2}:{bp}:{bp}:color=black@0",
                        b2 = 2 * bp
                    ));
                }
                // PNG は 100% の大きさ。シャドーの余白があれば、内側の大きさに合わせてから余白を付ける
                let (sz, padf) = if pad > 0 {
                    (
                        format!("=w=iw-{}:h=ih-{}", 2 * pad, 2 * pad),
                        format!(
                            ",pad=iw+{}:ih+{}:{pad}:{pad}:color=black@0",
                            2 * pad,
                            2 * pad
                        ),
                    )
                } else {
                    (String::new(), String::new())
                };
                if u == "stCrop" || u == "stMask" {
                    f.push_str(&format!(
                        ",format=rgba,split[{t}a][{t}b];[{t}b]alphaextract[{t}l];[{i}:v]format=gray[{t}m];[{t}m][{t}l]scale2ref{sz}[{t}q0][{t}r];[{t}q0]pad=iw+{p2}:ih+{p2}:{pad}:{pad}:color=black[{t}q];[{t}r][{t}q]blend=all_mode=multiply[{t}s];[{t}a][{t}s]alphamerge",
                        p2 = 2 * pad
                    ));
                    alpha = true;
                } else {
                    f.push_str(&format!(
                        ",format=rgba[{t}a];[{i}:v]format=rgba[{t}o];[{t}o][{t}a]scale2ref{sz}[{t}p0][{t}b];[{t}p0]format=rgba{padf}[{t}p];[{t}b][{t}p]overlay=format=auto:eof_action=repeat"
                    ));
                }
                pad += bp;
            }
        }
    }
    if let Some((g, m)) = sel.take() {
        f.push_str(&sel_close(&g, &m));
    }
    // リサイズ（付いていれば）：エフェクトのあと、拡大率の前に、横・縦の倍率で大きさを変える（画面のプレビューと同じ）
    let main = deco
        .map(|d| d.order.iter().any(|k| k == "rsz"))
        .unwrap_or(false);
    if main && c.rs_on.unwrap_or(0.0) >= 0.5 {
        let (sw, sh) = (
            (c.rs_w.unwrap_or(100.0) / 100.0).max(0.0),
            (c.rs_h.unwrap_or(100.0) / 100.0).max(0.0),
        );
        if sw < MIN_SCALE || sh < MIN_SCALE {
            f.push_str(",format=rgba,colorchannelmixer=aa=0");
        }
        if (sw - 1.0).abs() > 1e-6 || (sh - 1.0).abs() > 1e-6 {
            f.push_str(&format!(
                ",scale=w='max(2,trunc(iw*{sw:.6}/2)*2)':h='max(2,trunc(ih*{sh:.6}/2)*2)'"
            ));
        }
    }
    (f, used)
}

/// テロップの画像を探す id。リピーター・残像の複製（末尾が ~r1 など）は、もとのテロップの画像を使う
fn title_id(id: &str) -> &str {
    match id.rsplit_once("~r") {
        Some((a, n)) if !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()) => a,
        _ => id,
    }
}

/// 連番の画像を重ねるとき、もとのクリップの頭からのずれ（秒。pads にミリ秒で入れて渡す）
fn d_off(deco: Option<&Deco>, key: &str) -> f64 {
    deco.and_then(|d| d.pads.get(&format!("{key}@ms")))
        .map_or(0.0, |v| *v as f64 / 1000.0)
}

/// 選択範囲の形：画面が作った PNG（入力の番号）か、鎖の中で作ったもの（[{g}m0]。あとに掛ける広げる・ぼかし・反転）
enum SelMask {
    Input(usize),
    Made(String),
}

/// 選択範囲を閉じる：エフェクトを掛けた絵（W）を、範囲の形（明るいほど範囲の中）の不透明度にして、元の絵（B）に重ねる
fn sel_close(g: &str, m: &SelMask) -> String {
    let (pre, post) = match m {
        SelMask::Input(i) => (format!("[{i}:v]format=gray[{g}m0];"), String::new()),
        SelMask::Made(p) => (String::new(), p.clone()),
    };
    format!("[{g}E];{pre}[{g}m0][{g}E]scale2ref[{g}m1][{g}E2];[{g}m1]format=gray{post}[{g}m];[{g}E2]format=rgba[{g}E3];[{g}E3][{g}m]alphamerge[{g}A];[{g}B]format=rgba[{g}B2];[{g}B2][{g}A]overlay=format=auto")
}

/// 自動選択の範囲に掛けるもの（画面の selAuto.ts と同じ順）：広げる・狭める（ぼかして濃く・薄く）→ 境界のぼかし → 反転
fn sel_post(c: &Clip, k: f64) -> String {
    let mut o = String::new();
    let e = c.sl_e.unwrap_or(0.0) * k;
    if e.abs() >= 0.3 {
        o.push_str(&format!(",gblur=sigma={:.3}", e.abs() / 2.0));
        o.push_str(if e > 0.0 {
            ",lut=y='min(255,val*2)'"
        } else {
            ",lut=y='max(0,val*2-255)'"
        });
    }
    let f = c.sl_f.unwrap_or(8.0) * k / 3.0;
    if f >= 0.3 {
        o.push_str(&format!(",gblur=sigma={f:.3}"));
    }
    if c.sl_inv.unwrap_or(0.0) >= 0.5 {
        o.push_str(",negate");
    }
    o
}

/// 人物・顔のマスク（rawvideo の白黒）を入力に足し、この区間の時刻に合わせた鎖を返す（名前は付けない）。i はその入力の番号
fn mask_input(
    st: &Settings,
    c: &Clip,
    sg: &crate::model::SegRef,
    i: usize,
    len: f64,
    t0: f64,
    args: &mut Vec<String>,
) -> Option<String> {
    let file = st.mask_dir.join(&sg.f);
    if sg.f.is_empty() || sg.w == 0 || sg.h == 0 || !file.is_file() {
        return None;
    }
    let mfps = sg.fps.max(1.0);
    let last = (sg.n.max(1) - 1) as f64 / mfps;
    // この区間の最初のフレームの、マスクの中の秒
    let at = c.media_at(c.src_in + t0) - sg.t0;
    let r = c.rate();
    let (ss, head) = if r.abs() < 1e-9 {
        (
            at.clamp(0.0, last),
            "trim=end_frame=1,setpts=PTS-STARTPTS".to_string(),
        )
    } else if r < 0.0 {
        // 逆再生：要る分だけを読んで裏返す
        let need = (len - 1.0).max(0.04) + 0.1;
        let hi = at.clamp(0.0, last);
        let lo = (at + need * r).clamp(0.0, hi);
        args.push("-t".into());
        args.push(f3(hi - lo + 1.5 / mfps));
        (lo, format!("reverse,setpts=(PTS-STARTPTS)/{:.6}", -r))
    } else {
        (at.clamp(0.0, last), setpts(r))
    };
    args.extend(["-f", "rawvideo", "-pix_fmt", "gray", "-video_size"].map(s));
    args.push(format!("{}x{}", sg.w, sg.h));
    args.push("-framerate".into());
    args.push(format!("{mfps:.6}"));
    args.push("-ss".into());
    args.push(f3(ss));
    args.push("-i".into());
    args.push(file.to_string_lossy().into_owned());
    // マスクの前後（作った範囲の外）は、端のフレームで止める
    Some(format!(
        "[{i}:v]{},fps={},tpad=start_mode=clone:start_duration={}:stop_mode=clone:stop_duration={},format=gray",
        head,
        st.fps.arg(),
        f3(if r > 0.0 { (ss - at).max(0.0) / r } else { 0.0 }),
        f3(len + 1.0)
    ))
}

/// 画像ループ：絵を 1/枚数 に縮めて（枚数＋1）×（枚数＋1）に敷き詰め、ずらしの分だけ回した位置から元の大きさに切り出す。
/// 端数で大きさがずれないよう、元の絵の大きさ（透明な絵）に合わせて置く（画面の geoUnit と同じ並べ方）
/// 調整レイヤーの範囲に形があるか（画面の adjShaped と同じ）
pub fn adj_shaped(c: &Clip) -> bool {
    let has = |k: &str| c.kf_of(k).is_some_and(|l| !l.is_empty());
    c.mask_i.unwrap_or(0.0) >= 0.5
        || c.mask_s.as_deref() == Some("ellipse")
        || adj_path(c)
        || c.mask_f.unwrap_or(0.0) > 0.0
        || c.rot.unwrap_or(0.0) != 0.0
        || has("rot")
        || has("maskW")
        || has("maskH")
}

/// 範囲の形がパス（点が 3 つ以上）か（画面の adjPath と同じ）
pub fn adj_path(c: &Clip) -> bool {
    c.mask_s.as_deref() == Some("path") && c.mask_p.len() >= 3
}

/// パスの境目からの距離（px。内側は負）の式。ld(3)・ld(4)：範囲の中での位置（px）、ld(5)・ld(6)：幅・高さの半分（px）。
/// ld(7) に辺までのいちばん近い距離、ld(8) に右へ伸ばした線が辺と交わる数（奇数なら内側）、ld(9) は計算の途中に使う
/// （画面の engine.ts の pathDist と同じ計算）
fn path_dist(p: &[[f64; 2]]) -> String {
    let mut e = String::from("st(7,1e9);st(8,0);");
    let n = p.len();
    for i in 0..n {
        let (a, b) = (p[i], p[(i + 1) % n]);
        let (ex, ey) = (b[0] - a[0], b[1] - a[1]);
        let (ax, ay) = (a[0], a[1]);
        // 辺の上でいちばん近い点の割合 ld(9)
        e += &format!(
            "st(9,clip(((ld(3)-({ax:.5})*ld(5))*({ex:.5})*ld(5)+(ld(4)-({ay:.5})*ld(6))*({ey:.5})*ld(6))/max(1e-9,({ex:.5})*({ex:.5})*ld(5)*ld(5)+({ey:.5})*({ey:.5})*ld(6)*ld(6)),0,1));st(7,min(ld(7),hypot(ld(3)-(({ax:.5})+ld(9)*({ex:.5}))*ld(5),ld(4)-(({ay:.5})+ld(9)*({ey:.5}))*ld(6))));"
        );
        // 横の線との交わり（縦に動かない辺は数えない）
        if ey.abs() > 1e-9 {
            let k = ex / ey;
            e += &format!(
                "st(8,ld(8)+if(not(eq(gt({ay:.5},ld(4)/ld(6)),gt({by:.5},ld(4)/ld(6)))),lt(ld(3)/ld(5),({ax:.5})+(ld(4)/ld(6)-({ay:.5}))*({k:.5}))));",
                by = b[1]
            );
        }
    }
    e + "ld(7)*(1-2*mod(ld(8),2))"
}

/// 範囲の形の透明度（0〜1）の geq の式。中心 x・y、幅・高さ（%）、回転（度）はキーフレームで動く。
/// 境目からの距離 d に対して clip(0.5 - d / ぼかし, 0, 1)
fn adj_alpha(c: &Clip, off: f64, h: u32) -> String {
    let e = |k: &str, fixed: f64| {
        crate::keyframes::expr(c.kf_of(k), fixed, off, c.kf_rep).replace("(t+", "(T+")
    };
    let (ex, ey) = (e("x", c.x.unwrap_or(0.0)), e("y", c.y.unwrap_or(0.0)));
    let (mw, mh) = (
        e("maskW", c.mask_w.unwrap_or(100.0)),
        e("maskH", c.mask_h.unwrap_or(100.0)),
    );
    let r = e("rot", c.rot.unwrap_or(0.0));
    let f = (c.mask_f.unwrap_or(0.0) * h as f64 / 1080.0).max(1.0);
    let pd;
    let d = if adj_path(c) {
        pd = path_dist(&c.mask_p);
        pd.as_str()
    } else if c.mask_s.as_deref() == Some("ellipse") {
        "(sqrt(ld(3)*ld(3)/(ld(5)*ld(5))+ld(4)*ld(4)/(ld(6)*ld(6)))-1)*min(ld(5),ld(6))"
    } else {
        "max(abs(ld(3))-ld(5),abs(ld(4))-ld(6))"
    };
    // 外側に掛けるときは逆にする
    let (inv, end) = if c.mask_i.unwrap_or(0.0) >= 0.5 {
        ("1-(", ")")
    } else {
        ("", "")
    };
    format!(
        "st(0,({r})*PI/180);st(1,X+0.5-(W/2+({ex})*W/100));st(2,Y+0.5-(H/2+({ey})*H/100));st(5,max(0.5,({mw})*W/200));st(6,max(0.5,({mh})*H/200));st(3,ld(1)*cos(ld(0))+ld(2)*sin(ld(0)));st(4,-ld(1)*sin(ld(0))+ld(2)*cos(ld(0)));{inv}clip(0.5-({d})/{f:.4},0,1){end}"
    )
}

/// 選択範囲の形（0〜1。範囲の中ほど 1）の geq の式。位置・大きさ・回転はキーフレームで動く（画面の deco.ts の selCanvas と同じ形）。
/// 画面は書き出しの大きさに合わせた絵で作るので、ぼかし・広げる（1080p の px × k）は、絵の px に直す（min(書き出しの幅/W, 高さ/H) で割る）
fn sel_alpha<'a>(
    c: &Clip,
    kl: &dyn Fn(&str) -> Option<&'a [crate::keyframes::Kf]>,
    off: f64,
    rep: Option<f64>,
    k: f64,
    ow: u32,
    oh: u32,
) -> String {
    let e =
        |n: &str, fixed: f64| crate::keyframes::expr(kl(n), fixed, off, rep).replace("(t+", "(T+");
    let (x, y) = (
        e("slX", c.sl_x.unwrap_or(0.0)),
        e("slY", c.sl_y.unwrap_or(0.0)),
    );
    let (w, h) = (
        e("slW", c.sl_w.unwrap_or(30.0)),
        e("slH", c.sl_h.unwrap_or(30.0)),
    );
    let r = e("slR", c.sl_r.unwrap_or(0.0));
    let sc = format!("min({ow}/W,{oh}/H)");
    let fe = (c.sl_f.unwrap_or(8.0) * k).max(0.5);
    let ee = c.sl_e.unwrap_or(0.0) * k;
    let path = c.sl_s.as_deref() == Some("path") && c.sl_p.len() >= 3;
    // 四角・楕円は、広げる分だけ半分の幅・高さを大きくする。パスは境目からの距離を縮める（画面は縁の太さで広げる）
    let grow = if path {
        "0".to_string()
    } else {
        format!("{ee:.4}/{sc}")
    };
    let d = if path {
        format!("({})-{ee:.4}/{sc}", path_dist(&c.sl_p))
    } else if c.sl_s.as_deref() == Some("ellipse") {
        "(sqrt(ld(3)*ld(3)/(ld(5)*ld(5))+ld(4)*ld(4)/(ld(6)*ld(6)))-1)*min(ld(5),ld(6))".into()
    } else {
        "if(gt(max(abs(ld(3))-ld(5),abs(ld(4))-ld(6)),0),hypot(max(abs(ld(3))-ld(5),0),max(abs(ld(4))-ld(6),0)),max(abs(ld(3))-ld(5),abs(ld(4))-ld(6)))".into()
    };
    let (inv, end) = if c.sl_inv.unwrap_or(0.0) >= 0.5 {
        ("1-(", ")")
    } else {
        ("", "")
    };
    format!(
        "st(0,({r})*PI/180);st(1,X+0.5-(W/2+({x})*W/100));st(2,Y+0.5-(H/2+({y})*H/100));st(5,max(0.5,({w})*W/200+{grow}));st(6,max(0.5,({h})*H/200+{grow}));st(3,ld(1)*cos(ld(0))+ld(2)*sin(ld(0)));st(4,-ld(1)*sin(ld(0))+ld(2)*cos(ld(0)));st(0,{d});st(1,clip(0.5-ld(0)/max(0.5,{fe:.4}/{sc}),0,1));{inv}ld(1)*ld(1)*(3-2*ld(1)){end}"
    )
}

/// #rrggbb → (r, g, b)
fn hex3(v: Option<&str>, def: (u8, u8, u8)) -> (u8, u8, u8) {
    let h = v.unwrap_or("").trim_start_matches('#');
    match u32::from_str_radix(h, 16) {
        Ok(x) if h.len() == 6 => ((x >> 16) as u8, (x >> 8) as u8, x as u8),
        _ => def,
    }
}

/// 単色化：明るさ（0.299R+0.587G+0.114B）× 色に、強さの分だけ寄せる（画面の fxExtra.ts と同じ 1 次式）
fn mono(c: &Clip, s: f64) -> String {
    let (r, g, b) = hex3(c.mo_c.as_deref(), (255, 255, 255));
    let row = |cc: u8, i: usize| {
        let k = s * cc as f64 / 255.0;
        let v = [k * 0.299, k * 0.587, k * 0.114];
        let mut v2 = v;
        v2[i] += 1.0 - s;
        (v2[0], v2[1], v2[2])
    };
    let (rr, rg, rb) = row(r, 0);
    let (gr, gg, gb) = row(g, 1);
    let (br, bg, bb) = row(b, 2);
    format!("colorchannelmixer=rr={rr:.5}:rg={rg:.5}:rb={rb:.5}:gr={gr:.5}:gg={gg:.5}:gb={gb:.5}:br={br:.5}:bg={bg:.5}:bb={bb:.5}")
}

/// 発光：ぼかした絵（透明度も）を強さ倍して足す
fn glow(c: &Clip, k: f64, t: &str) -> String {
    let s0 = c.gl_s.unwrap_or(0.0).clamp(0.0, 300.0) / 100.0;
    let sig = (c.gl_r.unwrap_or(20.0).max(1.0) * k / 2.0).max(0.5);
    format!(
        ",format=gbrap,split[{t}g1][{t}g2];[{t}g2]gblur=sigma={sig:.3}:planes=15,lutrgb=r='val*{s0:.4}':g='val*{s0:.4}':b='val*{s0:.4}':a='val*{s0:.4}',format=gbrap[{t}g3];[{t}g1][{t}g3]blend=all_mode=addition"
    )
}

/// フェード：クリップの頭からの時刻（t0 + t）で透明にする。フェードの間だけ geq を掛ける
pub fn fade_expr(c: &Clip, t0: f64) -> Option<String> {
    let (fi, fo, l) = (
        c.fd_i.unwrap_or(0.0).max(0.0),
        c.fd_o.unwrap_or(0.0).max(0.0),
        c.len(),
    );
    if fi <= 0.0 && fo <= 0.0 {
        return None;
    }
    let tt = format!("(T+{t0:.6})");
    let a_in = if fi > 0.0 {
        format!("clip({tt}/{fi:.4},0,1)")
    } else {
        "1".into()
    };
    let a_out = if fo > 0.0 {
        format!("clip(({l:.6}-{tt})/{fo:.4},0,1)")
    } else {
        "1".into()
    };
    let en = format!("lt(t+{t0:.6},{fi:.4})+gt(t+{t0:.6},{:.6})", l - fo);
    Some(format!(",format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*{a_in}*{a_out}':enable='{en}'"))
}

/// クロマキー：colorkey で透明度を作って元の透明度に掛け合わせ（blend の multiply）、despill で色かぶりを抑える。
/// 画面の core/chroma.ts と同じ計算
fn chroma_key(c: &Clip, t: &str) -> String {
    let hex = c
        .ck_c
        .as_deref()
        .unwrap_or("#00ff00")
        .trim_start_matches('#');
    let v = u32::from_str_radix(hex, 16)
        .ok()
        .filter(|_| hex.len() == 6)
        .unwrap_or(0x00ff00);
    let sim = (c.ck_t.unwrap_or(30.0) / 100.0).clamp(0.01, 1.0);
    let blend = (c.ck_b.unwrap_or(10.0) / 100.0).clamp(0.0, 1.0);
    let sp = (c.ck_sp.unwrap_or(50.0) / 100.0).clamp(0.0, 1.0);
    let blue = (v & 255) > ((v >> 8) & 255);
    let spill = if sp > 0.0 {
        if blue {
            format!(
                ",despill=type=blue:mix=0.5:expand=0:red=0:green=0:blue={:.4}",
                -sp
            )
        } else {
            format!(
                ",despill=type=green:mix=0.5:expand=0:red=0:green={:.4}:blue=0",
                -sp
            )
        }
    } else {
        String::new()
    };
    format!(
        ",format=rgba,split[{t}ka][{t}kb];[{t}kb]alphaextract[{t}kl];[{t}ka]colorkey=color=0x{v:06x}:similarity={sim:.4}:blend={blend:.4},split[{t}kc][{t}kd];[{t}kd]alphaextract[{t}km];[{t}kl][{t}km]blend=all_mode=multiply[{t}kn];[{t}kc]format=rgba{spill}[{t}ko];[{t}ko][{t}kn]alphamerge"
    )
}

fn image_loop(c: &Clip, t: &str) -> String {
    let n = c.lp_n.unwrap_or(2.0).round().clamp(1.0, 5.0) as usize;
    let m = n + 1;
    let (lx, ly) = (c.lp_x.unwrap_or(0.0) / 100.0, c.lp_y.unwrap_or(0.0) / 100.0);
    let row = (0..m).map(|i| format!("[{t}h{i}]")).collect::<String>();
    let col = (0..m).map(|i| format!("[{t}v{i}]")).collect::<String>();
    // 小さい絵の幅・高さ（T・U）は、敷き詰めた絵の幅・高さ（iw・ih）の 1/(枚数＋1)。ずらしは元の絵（T×枚数）に対する %
    let x = format!("mod(mod(-({lx:.6})*{n}*iw/{m},iw/{m})+iw/{m},iw/{m})");
    let y = format!("mod(mod(-({ly:.6})*{n}*ih/{m},ih/{m})+ih/{m},ih/{m})");
    format!(
        ",format=rgba,split[{t}base0][{t}src];[{t}base0]colorchannelmixer=aa=0[{t}base];[{t}src]scale=w='max(1,trunc(iw/{n}))':h='max(1,trunc(ih/{n}))',split={m}{row};{row}hstack=inputs={m},split={m}{col};{col}vstack=inputs={m},crop=w='iw*{n}/{m}':h='ih*{n}/{m}':x='{x}':y='{y}'[{t}tile0];[{t}tile0][{t}base]scale2ref[{t}tile][{t}base2];[{t}base2][{t}tile]overlay=0:0:format=auto"
    )
}

/// 放射ブラーで重ねる枚数（画面の RB_N と同じ）
const RB_N: usize = 12;
/// 放射ブラー：中心のまわりに少しずつ拡大した絵（i 枚目は 1＋量/200×i/(N−1) 倍）を平均する（画面の blurUnit と同じ）。
/// 拡大した絵は、元の絵の大きさに切り出してから scale2ref で大きさをそろえる
fn radial_blur(c: &Clip, pad: i64, t: &str) -> String {
    let a = c.rb_a.unwrap_or(0.0).clamp(0.0, 100.0) / 100.0;
    let (cx, cy) = (c.rb_x.unwrap_or(0.0) / 100.0, c.rb_y.unwrap_or(0.0) / 100.0);
    let mut v = vec![format!(
        "split={RB_N}[{t}r0]{}",
        (1..RB_N).map(|i| format!("[{t}c{i}]")).collect::<String>()
    )];
    for i in 1..RB_N {
        let s = 1.0 + a * 0.5 * i as f64 / (RB_N - 1) as f64;
        // 中心（px）：絵の真ん中から、余白を除いた大きさの rb% ずらす
        let px = format!("(iw/2+{cx:.5}*(iw-{p2}))", p2 = 2 * pad);
        let py = format!("(ih/2+{cy:.5}*(ih-{p2}))", p2 = 2 * pad);
        v.push(format!(
            "[{t}c{i}]crop=w='iw/{s:.6}':h='ih/{s:.6}':x='{px}*(1-1/{s:.6})':y='{py}*(1-1/{s:.6})'[{t}k{i}];[{t}k{i}][{t}r{}]scale2ref[{t}z{i}][{t}r{i}]",
            i - 1
        ));
    }
    v.push(format!(
        "[{t}r{}]{}mix=inputs={RB_N}",
        RB_N - 1,
        (1..RB_N).map(|i| format!("[{t}z{i}]")).collect::<String>()
    ));
    v.join(";")
}

/// レンズブラー：ずらした絵（真ん中＋半径の半分に 6 つ＋半径に 12 個）を平均する。端は外へ引き延ばす（画面の lbOffsets と同じ）
fn lens_blur(r: f64, t: &str) -> String {
    let mut o: Vec<(i64, i64)> = vec![(0, 0)];
    for (q, n) in [(0.5, 6), (1.0, 12)] {
        for i in 0..n {
            let a = i as f64 / n as f64 * std::f64::consts::TAU
                + if n == 6 {
                    std::f64::consts::PI / 6.0
                } else {
                    0.0
                };
            o.push((
                (a.cos() * r * q).round() as i64,
                (a.sin() * r * q).round() as i64,
            ));
        }
    }
    let p = o
        .iter()
        .map(|(x, y)| x.abs().max(y.abs()))
        .max()
        .unwrap_or(0)
        .max(1);
    let n = o.len();
    let mut v = vec![format!(
        "format=gbrp,pad=iw+{p2}:ih+{p2}:{p}:{p},fillborders=left={p}:right={p}:top={p}:bottom={p}:mode=smear,split={n}{}",
        (0..n).map(|i| format!("[{t}d{i}]")).collect::<String>(),
        p2 = 2 * p
    )];
    for (i, (dx, dy)) in o.iter().enumerate() {
        v.push(format!(
            "[{t}d{i}]crop=w=iw-{p2}:h=ih-{p2}:x={}:y={}[{t}e{i}]",
            p + dx,
            p + dy,
            p2 = 2 * p
        ));
    }
    v.push(format!(
        "{}mix=inputs={n}",
        (0..n).map(|i| format!("[{t}e{i}]")).collect::<String>()
    ));
    v.join(";")
}

/// シャドー：今の絵（透明なところを除いた形）から影を作り、下に置く（先頭に `,`）。絵は上下左右に m px 広がる（真ん中は変わらない）。
/// 余白の計算は画面の shadowPad（deco.ts）と同じ
fn shadow_chain(c: &Clip, st: &Settings, tag: &str) -> (String, i64) {
    let op = c.sh_op.unwrap_or(0.0).clamp(0.0, 100.0) / 100.0;
    if op <= 0.0 {
        return (String::new(), 0);
    }
    let k = st.height as f64 / 1080.0;
    let (dx, dy) = (
        (c.sh_x.unwrap_or(12.0) * k).round(),
        (c.sh_y.unwrap_or(12.0) * k).round(),
    );
    let sig = (c.sh_b.unwrap_or(16.0) * k / 2.0).max(0.0);
    let m = ((dx.abs().max(dy.abs()) + 3.0 * sig).ceil() as i64 + 2) / 2 * 2;
    let hex = c
        .sh_c
        .as_deref()
        .unwrap_or("#000000")
        .trim_start_matches('#');
    let v = u32::from_str_radix(hex, 16).unwrap_or(0);
    let (r, g, b) = (v >> 16 & 255, v >> 8 & 255, v & 255);
    let blur = if sig >= 0.1 {
        format!(",gblur=sigma={sig:.3}")
    } else {
        String::new()
    };
    let f = format!(
        ",format=rgba,split[{tag}a][{tag}b];[{tag}b]lutrgb=r={r}:g={g}:b={b},colorchannelmixer=aa={op:.3},pad=iw+{m2}:ih+{m2}:{px}:{py}:color=black@0{blur}[{tag}c];[{tag}a]pad=iw+{m2}:ih+{m2}:{m}:{m}:color=black@0[{tag}d];[{tag}c][{tag}d]overlay=format=auto",
        m2 = 2 * m,
        px = m as f64 + dx,
        py = m as f64 + dy,
    );
    (f, m)
}

/// 色補正とエフェクト（ぼかし・モザイク・周辺を暗く）のフィルター（先頭に `,`）。画面の大きさ 100% の絵に掛ける。
/// ぼかし：横・縦の強さを別々に（gblur の sigma・sigmaV）。k は書き出す高さ / 1080
fn blur_filters(c: &Clip, k: f64) -> Vec<String> {
    let blur = c.fx_blur.unwrap_or(0.0) * k;
    // 縦横比：100 で同じ。大きいほど横に、小さいほど縦に流れる（強いほうの向きが「強さ」）
    let asp = c.fx_blur_asp.unwrap_or(100.0).clamp(25.0, 400.0) / 100.0;
    let sx = blur * asp.min(1.0);
    let sy = blur * (1.0 / asp).min(1.0);
    if sx < 0.1 && sy < 0.1 {
        return vec![];
    }
    vec![format!("gblur=sigma={sx:.3}:sigmaV={sy:.3}:steps=3")]
}
/// これより小さい拡大率は、見えないものとして書き出す（1920px の絵で 1px 未満）
const MIN_SCALE: f64 = 0.0005;

/// モザイク：横の長さ（縦に対する %）。タイルのときは、ます目の左と上に溝を描く（drawgrid）
fn mosaic_filters(c: &Clip, k: f64) -> Vec<String> {
    let bh = (c.fx_mosaic.unwrap_or(0.0) * k).round();
    if bh < 2.0 {
        return vec![];
    }
    let bw = (bh * c.fx_mos_asp.unwrap_or(100.0).clamp(10.0, 1000.0) / 100.0)
        .round()
        .max(2.0);
    let mut v = vec![format!("pixelize=width={bw}:height={bh}:mode=avg")];
    if c.fx_mos_t.as_deref() == Some("tile") {
        let g = (c.fx_mos_g.unwrap_or(2.0) * k)
            .round()
            .clamp(1.0, (bw.min(bh) / 2.0).floor().max(1.0));
        let a = c.fx_mos_go.unwrap_or(50.0).clamp(0.0, 100.0) / 100.0;
        if a > 0.0 {
            v.push(format!(
                "drawgrid=width={bw}:height={bh}:thickness={g}:color=black@{a:.3}"
            ));
        }
    }
    v
}

/// 大きさは 1080p の画面での px なので、書き出す高さに合わせる。どれも LGPL のフィルター
fn effects(c: &Clip, st: &Settings) -> String {
    let mut f = String::new();
    if let Some(file) = st.luts.get(&c.id) {
        f.push(',');
        f.push_str(&lut_filter(file));
    }
    let k = st.height as f64 / 1080.0;
    for v in blur_filters(c, k).into_iter().chain(mosaic_filters(c, k)) {
        f.push(',');
        f.push_str(&v);
    }
    let vig = c.fx_vig.unwrap_or(0.0).clamp(0.0, 100.0);
    if vig >= 0.5 {
        let a = vig / 100.0 * std::f64::consts::FRAC_PI_2;
        f.push_str(&format!(
            ",format=gbrp,vignette=angle={a:.6}:dither=0,format=yuv420p"
        ));
    }
    f
}

/// キーフレームで動くクリップの映像：フレームごとに位置・拡大率・回転・不透明度を決め、
/// 同じ値が続くところをまとめて、それぞれを画面と同じ大きさの透明な画像に置き、つなげる。
/// （FFmpeg のフィルターは途中で絵の大きさが変わると正しく動かないので、大きさの変わる部分を分けて作る）
/// base は 100% の大きさの絵（出力の名前なし）、s0 は最初のフレームの素材の秒。canvas の入力の番号は n。
/// 返すのは、出力の名前のないフィルターの文と、足した入力の数
/// モーションブラーで 1 フレームを分ける数
const MB_SUB: u32 = 8;
/// モーションブラーで平均する副フレームの数（1 ならぶらさない）。キーフレームで位置・拡大率・回転が動くときだけ
fn mb_count(c: &Clip) -> u32 {
    let a = c.mb.unwrap_or(0.0).clamp(0.0, 360.0);
    let moving = c.kf.as_ref().is_some_and(|k| {
        ["x", "y", "scale", "rot"]
            .iter()
            .any(|p| k.get(*p).is_some_and(|l| l.len() > 1))
    });
    if a <= 0.0 || !moving {
        return 1;
    }
    ((MB_SUB as f64 * a / 360.0).round() as u32).clamp(1, MB_SUB)
}

fn anim_chain(
    c: &Clip,
    base: &str,
    s0: f64,
    len: f64,
    n: usize,
    st: &Settings,
    args: &mut Vec<String>,
) -> (String, usize) {
    let (w, h) = (st.width as f64, st.height as f64);
    // モーションブラー：1 フレームを MB_SUB に分けた時刻で作り、シャッター角の分（nb 枚）を平均して、1 フレームに 1 枚を残す。
    // フレーム i は、副フレーム i*MB_SUB .. i*MB_SUB+nb-1（時刻はフレームの時刻を中心に並ぶ）。画面（engine.ts の mbDraw）と同じ
    let nb = mb_count(c);
    let sub: u32 = if nb > 1 { MB_SUB } else { 1 };
    let fps = Fps {
        num: st.fps.num * sub,
        den: st.fps.den,
    };
    let off = (nb as f64 - 1.0) / 2.0;
    let frames = ((len * fps.value()).ceil() as u64).max(1);
    // 透明な画面（フレームごとに置く台）
    args.extend(["-f", "lavfi", "-i"].map(s));
    args.push(format!(
        "color=c=black@0.0:s={}x{}:r={}:d={},format=rgba",
        st.width,
        st.height,
        fps.arg(),
        f3(len)
    ));
    let base = if sub > 1 {
        format!("{base},fps={}", fps.arg())
    } else {
        base.to_string()
    };
    let base = base.as_str();
    // 値が同じフレームをまとめる（位置は 0.05px、拡大率は 0.0001、回転は 0.01°、不透明度は 0.1% まで同じなら同じ）
    let key = |m: [f64; 5]| {
        [
            (m[0] / 100.0 * w * 20.0).round() as i64,
            (m[1] / 100.0 * h * 20.0).round() as i64,
            (m[2] * 100.0).round() as i64,
            (m[3] * 100.0).round() as i64,
            (m[4] * 10.0).round() as i64,
        ]
    };
    let mut groups: Vec<(u64, u64, [f64; 5])> = vec![];
    for i in 0..frames {
        let m = c.motion_at(s0 + (i as f64 - off) / fps.value());
        match groups.last_mut() {
            Some(g) if key(g.2) == key(m) => g.1 = i + 1,
            _ => groups.push((i, i + 1, m)),
        }
    }
    let g = groups.len();
    let tag = format!("a{n}");
    let mut parts = vec![format!(
        "{base},split={g}{}",
        (0..g).map(|i| format!("[{tag}s{i}]")).collect::<String>()
    )];
    parts.push(format!(
        "[{n}:v]setsar=1,split={g}{}",
        (0..g).map(|i| format!("[{tag}c{i}]")).collect::<String>()
    ));
    for (i, (a, b, m)) in groups.iter().enumerate() {
        let trim = if i + 1 == g {
            format!("trim=start_frame={a}")
        } else {
            format!("trim=start_frame={a}:end_frame={b}")
        };
        let sc = (m[2] / 100.0).max(0.0);
        let mut f = format!(
            "[{tag}s{i}]{trim},setpts=PTS-STARTPTS,scale=w='max(2,trunc(iw*{sc:.6}/2)*2)':h='max(2,trunc(ih*{sc:.6}/2)*2)',format=rgba"
        );
        if m[3] != 0.0 {
            let r = format!("{:.6}", m[3].to_radians());
            f.push_str(&format!(",rotate=a={r}:ow=rotw({r}):oh=roth({r}):c=none"));
        }
        let op = if sc < MIN_SCALE {
            0.0
        } else {
            (m[4] / 100.0).clamp(0.0, 1.0)
        };
        if op < 1.0 {
            f.push_str(&format!(",colorchannelmixer=aa={op:.3}"));
        }
        parts.push(format!("{f}[{tag}l{i}]"));
        parts.push(format!(
            "[{tag}c{i}]{trim},setpts=PTS-STARTPTS[{tag}b{i}];[{tag}b{i}][{tag}l{i}]overlay=x=(main_w-overlay_w)/2+({}):y=(main_h-overlay_h)/2+({}):format=auto:shortest=1,setsar=1[{tag}o{i}]",
            f3(m[0] / 100.0 * w),
            f3(m[1] / 100.0 * h)
        ));
    }
    // つなげたあとの時刻は、フレームの番号から付け直す（1 フレームだけの部分は長さが分からないため）
    let blur = if nb > 1 {
        // 透明なところも含めて正しく平均するため、色に不透明度を掛けてから混ぜる
        format!(
            ",premultiply=inplace=1,tmix=frames={nb},unpremultiply=inplace=1,select='eq(mod(n,{sub}),{})',setpts=N/({})/TB",
            nb - 1,
            st.fps.arg()
        )
    } else {
        String::new()
    };
    parts.push(format!(
        "{}concat=n={g}:v=1:a=0,setpts=N/({})/TB,format=rgba{blur}",
        (0..g).map(|i| format!("[{tag}o{i}]")).collect::<String>(),
        fps.arg()
    ));
    (parts.join(";"), 1)
}

/// 色補正の LUT を引くフィルター。file は作業用フォルダーの中の名前（英数字・`.`・`_` だけにする）。
/// プレビュー（WebGL の 3D テクスチャ）と同じ 3 次元の直線補間
fn lut_filter(file: &str) -> String {
    let safe: String = file
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || *ch == '.' || *ch == '_')
        .collect();
    format!("format=gbrp,lut3d=file={safe}:interp=trilinear,format=yuv420p")
}

/// 音量とフェード（直線）。off は、取り出した音声の頭がクリップの頭から何秒後か（範囲で頭を切ったとき）
/// 再生速度に合わせて、映像の時刻を縮める・伸ばす
fn setpts(r: f64) -> String {
    if (r - 1.0).abs() < 1e-9 {
        "setpts=PTS-STARTPTS".into()
    } else {
        format!("setpts=(PTS-STARTPTS)/{r:.6}")
    }
}
/// 再生速度に合わせて、音の高さを変えずに速さを変える（atempo は 1 つで 0.5〜100 倍。遅いときは重ねる）
fn atempo(r: f64) -> String {
    if (r - 1.0).abs() < 1e-9 {
        return String::new();
    }
    let mut out = String::new();
    let mut k = r;
    while k < 0.5 {
        out.push_str("atempo=0.5,");
        k /= 0.5;
    }
    out.push_str(&format!("atempo={k:.6},"));
    out
}
fn volume_filter(c: &Clip, gain: f64, off: f64) -> String {
    let (fi, fo) = c.fades();
    if fi <= 0.0 && fo <= 0.0 {
        return format!("volume={gain:.4}");
    }
    let lt = format!("(t+{off:.4})");
    let mut e = format!("{gain:.4}");
    if fi > 0.0 {
        e.push_str(&format!("*min(1,max(0,{lt}/{fi:.4}))"));
    }
    if fo > 0.0 {
        e.push_str(&format!("*min(1,max(0,({:.4}-{lt})/{fo:.4}))", c.len()));
    }
    format!("volume='{e}':eval=frame")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Track, TrackKind};

    /// パスの範囲：点が 3 つ以上で形になり、geq の式に辺ごとの距離と交わりの数が入る
    #[test]
    fn path_mask_expression() {
        let mut c: Clip = serde_json::from_value(serde_json::json!({
            "id": "a", "tr": "V2", "type": "adj", "start": 0.0, "in": 0.0, "out": 2.0,
            "maskW": 40.0, "maskH": 50.0, "maskS": "path",
            "maskP": [[-1.0, 1.0], [1.0, 1.0], [0.0, -1.0]]
        }))
        .unwrap();
        assert!(adj_path(&c) && adj_shaped(&c));
        let a = adj_alpha(&c, 0.0, 1080);
        assert_eq!(a.matches("hypot(").count(), 3);
        // 横の辺（-1,1 → 1,1）は交わりを数えない
        assert_eq!(a.matches("st(8,ld(8)+").count(), 2);
        if std::env::var("PRINT_GEQ").is_ok() {
            println!("GEQ={a}");
        }
        c.mask_p.truncate(2);
        assert!(!adj_path(&c));
    }

    /// トランジションのオブジェクトの A・B（画面の transObj.test.ts と同じ）
    #[test]
    fn hardware_encoder_args() {
        let f = Fps { num: 30, den: 1 };
        let j = encoder_args("h264_nvenc", 8_000_000, f, &Tune::default()).join(" ");
        assert!(
            j.starts_with("-c:v h264_nvenc -preset p4 -b:v 8000000"),
            "{j}"
        );
        let j = encoder_args("h264_amf", 8_000_000, f, &Tune::default()).join(" ");
        assert!(j.contains("-quality speed"), "{j}");
        let j = encoder_args("h264_qsv", 8_000_000, f, &Tune::default()).join(" ");
        assert!(j.contains("-c:v h264_qsv -preset veryfast"), "{j}");
        assert!(HW_H264.iter().all(|e| !H264_ENCODERS.contains(e)));
    }

    /// 詳しい設定がなければ、前からの引数と同じ
    #[test]
    fn default_tune_keeps_args() {
        let f = Fps { num: 30, den: 1 };
        for (e, want) in [
            ("h264_nvenc", "-c:v h264_nvenc -preset p4 -b:v 8000000 -g 60 -pix_fmt yuv420p"),
            ("h264_amf", "-c:v h264_amf -quality speed -b:v 8000000 -g 60 -pix_fmt yuv420p"),
            ("h264_qsv", "-c:v h264_qsv -preset veryfast -b:v 8000000 -g 60 -pix_fmt yuv420p"),
            ("h264_mf", "-c:v h264_mf -b:v 8000000 -rate_control cbr -g 60 -pix_fmt yuv420p"),
            ("libopenh264", "-c:v libopenh264 -b:v 8000000 -g 60 -pix_fmt yuv420p"),
            ("h264_videotoolbox", "-c:v h264_videotoolbox -b:v 8000000 -allow_sw 1 -profile:v high -g 60 -pix_fmt yuv420p"),
            ("prores_ks", "-c:v prores_ks -profile:v 2 -vendor apl0"),
            ("mjpeg", "-c:v mjpeg -q:v 3"),
            ("libvpx-vp9", "-c:v libvpx-vp9 -b:v 8000000 -g 60 -deadline good -cpu-used 5 -row-mt 1"),
        ] {
            assert_eq!(encoder_args(e, 8_000_000, f, &Tune::default()).join(" "), want);
        }
    }

    #[test]
    fn modern_encoder_args() {
        let f = Fps { num: 30, den: 1 };
        let d = Tune::default();
        for (e, want) in [
            ("hevc_nvenc", "-c:v hevc_nvenc -preset p4 -b:v 8000000 -g 60 -pix_fmt yuv420p -tag:v hvc1"),
            ("hevc_mf", "-c:v hevc_mf -b:v 8000000 -rate_control cbr -g 60 -pix_fmt yuv420p -tag:v hvc1"),
            ("hevc_videotoolbox", "-c:v hevc_videotoolbox -b:v 8000000 -allow_sw 1 -g 60 -pix_fmt yuv420p -tag:v hvc1"),
            ("libsvtav1", "-c:v libsvtav1 -preset 9 -b:v 8000000 -g 60 -pix_fmt yuv420p"),
            ("av1_qsv", "-c:v av1_qsv -preset veryfast -b:v 8000000 -g 60 -pix_fmt yuv420p"),
        ] {
            assert_eq!(encoder_args(e, 8_000_000, f, &d).join(" "), want);
        }
        let t: Tune = serde_json::from_str(r#"{"rate":"quality","quality":70}"#).unwrap();
        assert!(encoder_args("libsvtav1", 1, f, &t)
            .join(" ")
            .contains("-crf 30"));
        assert!(encoder_args("hevc_amf", 1, f, &t)
            .join(" ")
            .contains("-qp_i 22"));
        assert!(encoder_args("av1_amf", 1, f, &t)
            .join(" ")
            .contains("-qp_i 120"));
    }

    #[test]
    fn tune_args() {
        let f = Fps { num: 30, den: 1 };
        let t: Tune = serde_json::from_str(
            r#"{"speed":"best","rate":"cbr","profile":"main","level":"4.1","gop":1,"bframes":2,"tag":true}"#,
        )
        .unwrap();
        let j = encoder_args("h264_nvenc", 8_000_000, f, &t).join(" ");
        assert_eq!(j, "-c:v h264_nvenc -preset p7 -rc cbr -b:v 8000000 -maxrate 8000000 -bufsize 16000000 -bf 2 -profile:v main -level 4.1 -g 30 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv");
        // 知らない値は、FFmpeg に渡さない
        let t: Tune = serde_json::from_str(
            r#"{"speed":"-x","rate":"y","profile":"/etc","level":"9","prores":"z"}"#,
        )
        .unwrap();
        for e in ["h264_nvenc", "h264_qsv", "prores_ks", "libopenh264"] {
            assert_eq!(
                encoder_args(e, 8_000_000, f, &t),
                encoder_args(e, 8_000_000, f, &Tune::default())
            );
        }
    }

    #[test]
    fn trans_view_rules() {
        let c = |start: f64, i: f64, o: f64| Clip {
            start,
            src_in: i,
            src_out: o,
            ..Default::default()
        };
        let (x, y, z) = (c(0.0, 2.0, 7.0), c(5.0, 10.0, 14.0), c(4.5, 0.0, 1.0));
        let a = trans_view(&x, 4.0, 6.0, false).unwrap();
        assert_eq!((a.start, a.src_in, a.src_out), (0.0, 2.0, 8.0));
        assert!(trans_view(&x, 4.0, 6.0, true).is_none());
        assert!(trans_view(&y, 4.0, 6.0, false).is_none());
        let b = trans_view(&y, 4.0, 6.0, true).unwrap();
        assert_eq!((b.start, b.src_in, b.src_out), (4.0, 9.0, 14.0));
        assert!(
            trans_view(&z, 4.0, 6.0, false).is_none() && trans_view(&z, 4.0, 6.0, true).is_none()
        );
        // e ちょうどに始まるものは B、s ちょうどに終わるものは A ではない
        let e = trans_view(&c(6.0, 3.0, 8.0), 4.0, 6.0, true).unwrap();
        assert_eq!((e.start, e.src_in), (4.0, 1.0));
        assert!(trans_view(&c(0.0, 0.0, 4.0), 4.0, 6.0, false).is_none());
    }

    /// クロマキー：FFmpeg（colorkey・despill）の結果が、画面の core/chroma.ts の値（chroma.test.ts と同じ）と合う
    #[test]
    fn chroma_vectors() {
        let run = |c: &Clip, px: &[u8]| -> Option<Vec<u8>> {
            let dir = std::env::temp_dir().join(format!("mk-chroma-{}", std::process::id()));
            std::fs::create_dir_all(&dir).ok()?;
            let inp = dir.join("in.rgba");
            std::fs::write(&inp, px).ok()?;
            let out = std::process::Command::new("ffmpeg")
                .args(["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s"])
                .arg(format!("{}x1", px.len() / 4))
                .arg("-i")
                .arg(&inp)
                .arg("-filter_complex")
                .arg(format!("[0:v]null{}", chroma_key(c, "t")))
                .args(["-f", "rawvideo", "-pix_fmt", "rgba", "-"])
                .output()
                .ok()?;
            assert!(
                out.status.success(),
                "{}",
                String::from_utf8_lossy(&out.stderr)
            );
            Some(out.stdout)
        };
        let c = Clip {
            ck_on: Some(1.0),
            ck_c: Some("#00ff00".into()),
            ck_t: Some(30.0),
            ck_b: Some(10.0),
            ck_sp: Some(50.0),
            ..Default::default()
        };
        let Some(o) = run(
            &c,
            &[
                0, 255, 0, 255, 255, 0, 0, 255, 40, 200, 60, 255, 0, 255, 0, 128,
            ],
        ) else {
            return;
        };
        assert_eq!(o[3], 0, "{o:?}");
        assert_eq!((o[4], o[7]), (255, 255), "{o:?}");
        assert_eq!(o[11], 0, "{o:?}");
        assert!((o[9] as i32 - 125).abs() <= 1, "{o:?}");
        assert_eq!(o[15], 0, "{o:?}");
        let b = Clip {
            ck_on: Some(1.0),
            ck_c: Some("#0000ff".into()),
            ck_t: Some(30.0),
            ck_b: Some(20.0),
            ck_sp: Some(0.0),
            ..Default::default()
        };
        let o = run(&b, &[100, 100, 255, 255, 100, 100, 255, 128]).unwrap();
        assert!((o[3] as i32 - 25).abs() <= 1, "{o:?}");
        assert_eq!(o[2], 255, "{o:?}");
        assert!((o[7] as i32 - 13).abs() <= 1, "{o:?}");
    }

    fn media(id: &str, k: &str, path: Option<&str>) -> Media {
        Media {
            id: id.into(),
            n: id.into(),
            k: k.into(),
            d: 60.0,
            file: path.is_some() as u8,
            path: path.map(String::from),
            col: vec!["#3b5f86".into()],
            ..Default::default()
        }
    }
    fn clip(
        id: &str,
        tr: &str,
        m: Option<&str>,
        kind: ClipType,
        start: f64,
        a: f64,
        b: f64,
    ) -> Clip {
        Clip {
            id: id.into(),
            tr: tr.into(),
            kind,
            m: m.map(String::from),
            start,
            src_in: a,
            src_out: b,
            ..Default::default()
        }
    }
    fn tracks() -> Vec<Track> {
        ["V2", "V1"]
            .iter()
            .map(|i| Track {
                id: (*i).into(),
                kind: TrackKind::Video,
                h: 40.0,
                ..Default::default()
            })
            .chain(["A1", "A2"].iter().map(|i| Track {
                id: (*i).into(),
                kind: TrackKind::Audio,
                h: 40.0,
                ..Default::default()
            }))
            .collect()
    }
    fn settings(from: f64, to: f64) -> Settings {
        Settings {
            width: 1280,
            height: 720,
            fps: Fps::parse("30 fps"),
            from,
            to,
            audio_only: false,
            video_bitrate: 4_000_000,
            audio_bitrate: 192_000,
            audio_rate: 48_000,
            luts: HashMap::new(),
            decos: HashMap::new(),
            stabs: HashMap::new(),
            mattes: HashMap::new(),
            mask_dir: Default::default(),
            audio_pcm: None,
            tune: Tune::default(),
            alpha: false,
        }
    }
    /// テスト用：ファイルがあることにする（実在するパス）
    fn exe() -> String {
        std::env::current_exe()
            .unwrap()
            .to_string_lossy()
            .into_owned()
    }

    #[test]
    fn fps_parsing_and_frames() {
        let f = Fps::parse("29.97 fps");
        assert_eq!(f.arg(), "30000/1001");
        assert_eq!(f.frame(1.0), 30);
        assert_eq!(f.frame(10.0), 300);
        assert_eq!(Fps::parse("60").arg(), "60");
    }

    #[test]
    fn speed_reads_more_media_and_retimes() {
        let x = exe();
        let mut c = clip("c1", "V1", Some("v"), ClipType::Media, 0.0, 0.0, 5.0);
        c.ms = Some(10.0);
        c.rate = Some(2.0);
        let p = Project {
            v: 2,
            media: vec![media("v", "映像", Some(&x))],
            tracks: tracks(),
            clips: vec![c],
            ..Default::default()
        };
        let pl = plan(
            &p,
            &[],
            &settings(0.0, 5.0),
            Path::new("/w"),
            Path::new("/o.mp4"),
            "libx264",
        )
        .unwrap();
        let all: Vec<String> = pl
            .steps
            .iter()
            .filter_map(|s| match s {
                Step::Video { args, .. } | Step::Audio { args, .. } => Some(args.join(" ")),
                _ => None,
            })
            .collect();
        let j = all.join("\n");
        // 区間の長さ（5 秒、余り 1 秒）の 2 倍の素材を、素材の 10 秒から読む
        assert!(j.contains("-ss 10.000 -t 12.000 -i"), "{j}");
        assert!(j.contains("setpts=(PTS-STARTPTS)/2.000000"), "{j}");
        assert_eq!(atempo(2.0), "atempo=2.000000,");
        assert!(atempo(0.2).starts_with("atempo=0.5,atempo=0.5,atempo=0.8"));
    }

    #[test]
    fn segments_follow_cuts_and_titles() {
        let x = exe();
        let p = Project {
            v: 2,
            media: vec![media("v", "映像", Some(&x))],
            tracks: tracks(),
            clips: vec![
                clip("c1", "V1", Some("v"), ClipType::Media, 0.0, 10.0, 15.0),
                clip("c2", "V1", Some("v"), ClipType::Media, 5.0, 30.0, 40.0),
                clip("t", "V2", None, ClipType::Title, 3.0, 0.0, 4.0),
            ],
            ..Default::default()
        };
        let titles = vec![TitleImage {
            clip: "t".into(),
            path: "/tmp/t.png".into(),
            scroll: false,
            anim_in: None,
            anim_out: None,
        }];
        let pl = plan(
            &p,
            &titles,
            &settings(0.0, 15.0),
            Path::new("/w"),
            Path::new("/o.mp4"),
            "libx264",
        )
        .unwrap();
        // 音声・区間（0-3, 3-5, 5-7, 7-15）・つなぐ
        let segs: Vec<u64> = pl
            .steps
            .iter()
            .filter_map(|s| {
                if let Step::Video { frames, .. } = s {
                    Some(*frames)
                } else {
                    None
                }
            })
            .collect();
        assert_eq!(segs, vec![90, 60, 60, 240]);
        assert_eq!(pl.frames, 450);
        // 2つ目の区間（3〜5 秒）：c1 の素材 13 秒から、テロップを重ねる
        let Step::Video { args, .. } = &pl.steps[2] else {
            panic!()
        };
        let j = args.join(" ");
        assert!(j.contains("-ss 13.000 -t 3.000 -i"), "{j}");
        assert!(
            j.contains("/tmp/t.png") && j.contains("overlay=x=0:y=0"),
            "{j}"
        );
        assert!(
            j.contains("-frames:v 60") && j.contains("-c:v libx264"),
            "{j}"
        );
        // 4つ目の区間（7〜15 秒）：c2 の素材 32 秒から
        let Step::Video { args, .. } = &pl.steps[4] else {
            panic!()
        };
        assert!(args.join(" ").contains("-ss 32.000 -t 9.000"));
        let Step::Mux { list_text, .. } = pl.steps.last().unwrap() else {
            panic!()
        };
        assert_eq!(list_text.lines().count(), 4);
    }

    #[test]
    fn range_trims_clips_and_audio_is_mixed_in_place() {
        let x = exe();
        let p = Project {
            v: 2,
            media: vec![
                media("v", "映像", Some(&x)),
                media("bgm", "音声", Some(&x)),
                media("smp", "映像", None),
            ],
            tracks: tracks(),
            clips: vec![
                Clip {
                    vol: Some(-6.0),
                    ..clip("a1", "A1", Some("v"), ClipType::Media, 2.0, 0.0, 10.0)
                },
                clip("bg", "A2", Some("bgm"), ClipType::Media, 0.0, 0.0, 30.0),
                clip("s", "A2", Some("smp"), ClipType::Media, 30.0, 0.0, 5.0),
            ],
            ..Default::default()
        };
        let pl = plan(
            &p,
            &[],
            &settings(5.0, 20.0),
            Path::new("/w"),
            Path::new("/o.mp4"),
            "libx264",
        )
        .unwrap();
        let Step::Audio { args, seconds, .. } = &pl.steps[0] else {
            panic!()
        };
        let j = args.join(" ");
        assert!((seconds - 15.0).abs() < 1e-9);
        // a1：範囲の頭（5 秒）は素材の 3 秒、7 秒ぶん。音量 -6 dB
        assert!(j.contains("-ss 3.000 -t 7.000"), "{j}");
        assert!(
            j.contains("volume=0.5012") && j.contains("adelay=0:all=1"),
            "{j}"
        );
        // BGM：素材の 5 秒から 15 秒ぶん
        assert!(j.contains("-ss 5.000 -t 15.000"), "{j}");
        assert!(
            j.contains("amix=inputs=2:normalize=0") && j.contains("apad=whole_dur=15.000"),
            "{j}"
        );
        // 見本の素材（ファイルなし）は音声に入れない
        assert_eq!(j.matches(" -i ").count(), 2);
    }

    #[test]
    fn transforms_samples_and_adjustment() {
        let x = exe();
        let p = Project {
            v: 2,
            media: vec![media("v", "映像", Some(&x)), media("smp", "映像", None)],
            tracks: tracks(),
            clips: vec![
                clip("s", "V1", Some("smp"), ClipType::Media, 0.0, 0.0, 4.0),
                Clip {
                    scale: Some(50.0),
                    x: Some(25.0),
                    rot: Some(90.0),
                    op: Some(50.0),
                    ..clip("p", "V2", Some("v"), ClipType::Media, 0.0, 0.0, 4.0)
                },
                clip("adj", "V2", None, ClipType::Adj, 4.0, 0.0, 2.0),
            ],
            ..Default::default()
        };
        let pl = plan(
            &p,
            &[],
            &settings(0.0, 4.0),
            Path::new("/w"),
            Path::new("/o.mp4"),
            "h264_mf",
        )
        .unwrap();
        let Step::Video { args, .. } = &pl.steps[1] else {
            panic!()
        };
        let j = args.join(" ");
        assert!(j.contains("color=c=0x3b5f86:s=1280x720"), "{j}");
        assert!(
            j.contains("scale=w=640:h=360")
                && j.contains("rotate=a=1.570796")
                && j.contains("colorchannelmixer=aa=0.500"),
            "{j}"
        );
        assert!(
            j.contains("overlay=x=(main_w-overlay_w)/2+(320.000)"),
            "{j}"
        );
        assert!(
            j.contains("-c:v h264_mf -b:v 4000000 -rate_control cbr"),
            "{j}"
        );
        assert!(!j.contains("lut3d"), "色補正の LUT がない");
        // 4〜6 秒：調整レイヤー（GPL の eq ではなく、画面が作った LUT を lut3d で）。素材のクリップにも LUT
        let mut st = settings(0.0, 6.0);
        st.luts.insert("adj".into(), "lut000.cube".into());
        st.luts.insert("p".into(), "lut001.cube".into());
        let pl = plan(
            &p,
            &[],
            &st,
            Path::new("/w"),
            Path::new("/o.mp4"),
            "h264_mf",
        )
        .unwrap();
        let Step::Video { args, .. } = &pl.steps[2] else {
            panic!("区間がない")
        };
        let j = args.join(" ");
        assert!(
            j.contains("lut3d=file=lut000.cube:interp=trilinear") && !j.contains("eq="),
            "{j}"
        );
        let Step::Video { args, .. } = &pl.steps[1] else {
            panic!()
        };
        let j = args.join(" ");
        assert!(
            j.contains("setsar=1,format=gbrp,lut3d=file=lut001.cube:interp=trilinear"),
            "{j}"
        );
    }

    #[test]
    fn missing_files_and_hidden_tracks() {
        let p = Project {
            v: 2,
            media: vec![media("gone", "映像", Some("/nope/gone.mp4"))],
            tracks: tracks(),
            clips: vec![clip(
                "c",
                "V1",
                Some("gone"),
                ClipType::Media,
                0.0,
                0.0,
                4.0,
            )],
            ..Default::default()
        };
        let e = plan(
            &p,
            &[],
            &settings(0.0, 4.0),
            Path::new("/w"),
            Path::new("/o.mp4"),
            "libx264",
        )
        .unwrap_err();
        assert!(e.contains("gone"));
        assert!(plan(
            &p,
            &[],
            &settings(3.0, 3.0),
            Path::new("/w"),
            Path::new("/o.mp4"),
            "libx264"
        )
        .is_err());
    }

    #[test]
    fn audio_sample_rate_follows_the_project() {
        let p = Project {
            v: 2,
            tracks: tracks(),
            ..Default::default()
        };
        let st = Settings {
            audio_only: true,
            audio_rate: 44_100,
            ..settings(0.0, 3.0)
        };
        let pl = plan(
            &p,
            &[],
            &st,
            Path::new("/w"),
            Path::new("/o.m4a"),
            "libx264",
        )
        .unwrap();
        let Step::Audio { args, .. } = &pl.steps[0] else {
            panic!()
        };
        assert!(args.join(" ").contains("anullsrc=r=44100"));
    }

    #[test]
    fn engine_audio_is_only_encoded() {
        let p = Project {
            v: 2,
            tracks: tracks(),
            ..Default::default()
        };
        let st = Settings {
            audio_pcm: Some(PathBuf::from("/w/mix.f32")),
            audio_rate: 44_100,
            ..settings(0.0, 3.0)
        };
        let pl = plan(
            &p,
            &[],
            &st,
            Path::new("/w"),
            Path::new("/o.mp4"),
            "libx264",
        )
        .unwrap();
        let Step::Audio { args, .. } = &pl.steps[0] else {
            panic!()
        };
        let j = args.join(" ");
        assert!(
            j.contains("-f f32le -ar 48000 -ac 2 -i /w/mix.f32 -vn -ar 44100 -c:a aac"),
            "{j}"
        );
        assert!(!j.contains("amix"));
        assert_eq!(st.audio_range(), (0.0, 3.0));
    }

    #[test]
    fn audio_only_writes_the_output_directly() {
        let p = Project {
            v: 2,
            tracks: tracks(),
            ..Default::default()
        };
        let st = Settings {
            audio_only: true,
            ..settings(0.0, 3.0)
        };
        let pl = plan(
            &p,
            &[],
            &st,
            Path::new("/w"),
            Path::new("/o.m4a"),
            "libx264",
        )
        .unwrap();
        assert_eq!(pl.steps.len(), 1);
        let Step::Audio { args, output, .. } = &pl.steps[0] else {
            panic!()
        };
        assert_eq!(output, Path::new("/o.m4a"));
        assert!(args.join(" ").contains("anullsrc"));
    }

    #[test]
    fn fades_become_a_volume_expression() {
        let mut c = clip("a", "A1", Some("v"), ClipType::Media, 0.0, 0.0, 10.0);
        assert_eq!(volume_filter(&c, 1.0, 0.0), "volume=1.0000");
        c.fin = Some(2.0);
        c.fout = Some(1.0);
        let f = volume_filter(&c, 0.5, 3.0);
        assert!(
            f.starts_with("volume='0.5000*min(1,max(0,(t+3.0000)/2.0000))"),
            "{f}"
        );
        assert!(
            f.contains("*min(1,max(0,(10.0000-(t+3.0000))/1.0000))':eval=frame"),
            "{f}"
        );
        // 足してクリップより長いフェードは縮める
        c.fin = Some(8.0);
        c.fout = Some(8.0);
        assert_eq!(c.fades(), (5.0, 5.0));
    }

    #[test]
    fn transitions_split_the_window_and_use_xfade() {
        let x = exe();
        let mut b = clip("b", "V1", Some("v"), ClipType::Media, 4.0, 0.0, 4.0);
        b.xin = Some(crate::model::Transition {
            k: "wipeleft".into(),
            d: 1.0,
        });
        let p = Project {
            v: 2,
            media: vec![media("v", "映像", Some(&x))],
            tracks: tracks(),
            clips: vec![
                clip("a", "V1", Some("v"), ClipType::Media, 0.0, 2.0, 6.0),
                b,
            ],
            ..Default::default()
        };
        let pl = plan(
            &p,
            &[],
            &settings(0.0, 8.0),
            Path::new("/w"),
            Path::new("/o.mp4"),
            "libx264",
        )
        .unwrap();
        let vids: Vec<String> = pl
            .steps
            .iter()
            .filter_map(|s| match s {
                Step::Video { args, .. } => Some(args.join(" ")),
                _ => None,
            })
            .collect();
        // 0〜3.5・3.5〜4・4〜4.5・4.5〜8 の 4 つ
        assert_eq!(vids.len(), 4, "{vids:?}");
        assert!(!vids[0].contains("xfade"));
        // 後ろのクリップは素材の頭より 0.5 秒前から：頭で止めた絵を足す
        assert!(
            vids[1].contains("xfade=transition=wipeleft:duration=1.000:offset=0,trim=start=0.000"),
            "{}",
            vids[1]
        );
        assert!(
            vids[1].contains("tpad=start_mode=clone:start_duration=0.500"),
            "{}",
            vids[1]
        );
        assert!(vids[2].contains("trim=start=0.500"), "{}", vids[2]);
        assert!(!vids[3].contains("xfade"));
        // 知らない種類は無視する
        let mut q = p.clone();
        q.clips[1].xin.as_mut().unwrap().k = "nope".into();
        assert!(pairs(&q, &["V1"]).is_empty());
    }

    #[test]
    fn animated_titles_and_effects() {
        use crate::keyframes::Kf;
        let x = exe();
        let mut kf = std::collections::BTreeMap::new();
        kf.insert(
            "op".to_string(),
            vec![
                Kf {
                    t: 0.0,
                    v: 0.0,
                    e: None,
                    ..Default::default()
                },
                Kf {
                    t: 1.0,
                    v: 100.0,
                    e: None,
                    ..Default::default()
                },
            ],
        );
        let p = Project {
            v: 2,
            media: vec![media("v", "映像", Some(&x))],
            tracks: tracks(),
            clips: vec![
                Clip {
                    fx_blur: Some(3.0),
                    fx_mosaic: Some(20.0),
                    fx_vig: Some(50.0),
                    scale: Some(50.0),
                    ..clip("p", "V1", Some("v"), ClipType::Media, 0.0, 0.0, 4.0)
                },
                Clip {
                    kf: Some(kf),
                    ..clip("t", "V2", None, ClipType::Title, 0.0, 0.0, 4.0)
                },
            ],
            ..Default::default()
        };
        let titles = [TitleImage {
            clip: "t".into(),
            path: PathBuf::from("/w/t.png"),
            scroll: false,
            anim_in: None,
            anim_out: None,
        }];
        let pl = plan(
            &p,
            &titles,
            &settings(0.0, 4.0),
            Path::new("/w"),
            Path::new("/o.mp4"),
            "libx264",
        )
        .unwrap();
        // キーフレームのあるクリップは 2 秒ごとに区間を分ける（0〜2・2〜4）
        let vids: Vec<String> = pl
            .steps
            .iter()
            .filter_map(|s| match s {
                Step::Video { args, .. } => Some(args.join(" ")),
                _ => None,
            })
            .collect();
        assert_eq!(vids.len(), 2);
        let j = &vids[0];
        // エフェクトは 100% の大きさで掛けてから縮める（720p なので 1080p の値の 2/3）
        assert!(
            j.contains("setsar=1,gblur=sigma=2.000:sigmaV=2.000:steps=3,pixelize=width=13:height=13:mode=avg,format=gbrp,vignette=angle=0.785398:dither=0,format=yuv420p,scale=w='max(2,trunc(iw*0.500000/2)*2)'"),
            "{j}"
        );
        // テロップの不透明度は、フレームごとに変わる（0〜1 秒は 30 通り、そのあとは 1 つ）
        assert!(j.contains("concat=n=31:v=1:a=0"), "{j}");
        assert!(
            j.contains("colorchannelmixer=aa=0.000") && j.contains("colorchannelmixer=aa=0.967"),
            "{j}"
        );
        // 2〜4 秒の区間は動かないので 1 つ
        assert!(vids[1].contains("concat=n=1:v=1:a=0"), "{}", vids[1]);
    }

    #[test]
    fn same_effect_twice() {
        let x = exe();
        let p = Project {
            v: 2,
            media: vec![media("v", "映像", Some(&x))],
            tracks: tracks(),
            clips: vec![Clip {
                sh_op: Some(50.0),
                ..clip("p", "V1", Some("v"), ClipType::Media, 0.0, 0.0, 2.0)
            }],
            ..Default::default()
        };
        let mut st = settings(0.0, 2.0);
        let mut extra = HashMap::new();
        extra.insert(
            "stShadow~2".to_string(),
            Clip {
                sh_op: Some(80.0),
                sh_c: Some("#ff0000".into()),
                ..Default::default()
            },
        );
        st.decos.insert(
            "p".into(),
            Deco {
                order: vec!["stShadow".into(), "stShadow~2".into()],
                files: HashMap::new(),
                extra,
                ..Default::default()
            },
        );
        let pl = plan(
            &p,
            &[],
            &st,
            Path::new("/w"),
            Path::new("/o.mp4"),
            "libx264",
        )
        .unwrap();
        let Step::Video { args, .. } = &pl.steps[1] else {
            panic!()
        };
        let j = args.join(" ");
        assert!(
            j.contains("lutrgb=r=0:g=0:b=0,colorchannelmixer=aa=0.500"),
            "{j}"
        );
        assert!(
            j.contains("lutrgb=r=255:g=0:b=0,colorchannelmixer=aa=0.800"),
            "{j}"
        );
    }
}

#[cfg(test)]
mod fx_transition_tests {
    use super::xfade_arg;
    #[test]
    fn custom_transitions_use_the_color() {
        assert_eq!(xfade_arg("wipeleft", None), "transition=wipeleft");
        let a = xfade_arg("wave", Some("#ff0000"));
        assert!(a.starts_with("transition=custom:expr='") && a.contains("81.48"));
        assert!(!xfade_arg("wave", None).contains("81.48"));
        assert!(!a.contains('{') && !a.contains(';'));
    }
}
