//! プロジェクトの音を混ぜる。
//!
//! クリップ：鳴るトラック（ミュート・ソロ）の、ファイルのある素材のクリップを、音量（dB）・フェードイン・フェードアウト（直線）・
//! 速さ（ms・rate。画面が速さの一定な区間に分けたもの）で置く（段階 1。今までの FFmpeg の amix と同じ）。
//!
//! ミキサー（段階 2）：クリップの音 → トラック（音量・パン・オートメーション）→ 出力先のバス（なければマスター）。
//! センドは、トラックのフェーダーの後の音を、その量だけバスへも送る。バス（音量・パン・ミュート）→ マスター（音量）。
//! パンはステレオのバランス（中央で両方 1。片側へ振ると反対側を下げる）。
//!
//! エフェクト（段階 3）：トラック・バスはフェーダーの前、マスターはフェーダーの後にかける。
//! ノイズ除去は、そのトラックのクリップの素材を、先に処理したものに替える（`pcm` に強さを渡す）。
//! ダッキングのきっかけは、そのトラックのフェーダーの後の音。
//!
//! クリップの音の編集（段階 4。元のファイルは変えない。画面の core/clipAudio.ts と同じ計算）：
//! エンベロープ（音量に足す dB）、フェードの曲線、前のクリップとのクロスフェード（つなぎ目をまたいで d/2 ずつ伸ばし、等パワーで入れ替える）、
//! 逆再生（逆さにした素材を読む）、チャンネルの扱い、無音にする範囲（端は 5 ミリ秒でつなぐ）。

use std::collections::HashMap;
use std::sync::Arc;

use matsuko_core::keyframes::{interp, Kf};
use matsuko_core::model::{Clip, ClipType, Inst, Media, Project, TrackKind};
use matsuko_core::timeline::audible;

use crate::fx::{Chain, ExtHandle, NoteEv, Spec};
use crate::pcm::{Pcm, SR};
use crate::stretch::Wsola;
use crate::synth::{add_note, tail, Note};

/// フェーダーの下限（dB）。これ以下は無音
pub const FADER_MIN: f64 = -60.0;

/// dB を倍に（下限以下は 0）
pub fn db_gain(db: f64) -> f32 {
    if db <= FADER_MIN {
        0.0
    } else {
        10f64.powf(db / 20.0) as f32
    }
}
/// パン（−100〜100）の左右の掛け具合
pub fn pan_gains(p: f64) -> (f32, f32) {
    let p = (p / 100.0).clamp(-1.0, 1.0) as f32;
    (
        if p > 0.0 { 1.0 - p } else { 1.0 },
        if p < 0.0 { 1.0 + p } else { 1.0 },
    )
}

/// 混ぜる 1 つのクリップ
#[derive(Debug, Clone)]
pub struct Item {
    pub id: String,
    /// Mix::tracks の番号（範囲の外ならマスターへそのまま）
    pub track: usize,
    /// タイムライン上の開始（秒）と長さ（秒）
    pub start: f64,
    pub len: f64,
    /// クリップの頭のときの素材の秒と、速さ（倍）
    pub ms: f64,
    pub rate: f64,
    /// 音量（倍）とフェードの長さ（秒）
    pub gain: f32,
    pub fi: f64,
    pub fo: f64,
    pub pcm: Arc<Pcm>,
    /// MIDI クリップ：内蔵音源で鳴らすノート（あれば pcm は使わない）
    pub midi: Option<Arc<Midi>>,
    /// 段階 4 の編集
    pub ed: ClipEdit,
}

/// MIDI クリップの音色とノート（鳴り始めはクリップの頭からの秒。始まりの順）
#[derive(Debug, Default)]
pub struct Midi {
    pub inst: Inst,
    pub notes: Vec<Note>,
    /// クリップの終わりより後ろに伸びる余韻（秒）
    pub tail: f64,
}
impl Midi {
    fn new(c: &Clip, inst: Option<&Inst>) -> Self {
        let inst = inst.cloned().unwrap_or_default();
        let mut notes: Vec<Note> = (c.nt.iter().flatten())
            .filter_map(|n| {
                let (a, b) = (n.t.max(c.src_in), (n.t + n.d).min(c.src_out));
                (b - a > 1e-4).then(|| Note {
                    p: n.p.clamp(0.0, 127.0) as i32,
                    v: n.v,
                    d: b - a,
                    on: a - c.src_in,
                })
            })
            .collect();
        notes.sort_by(|a, b| a.on.total_cmp(&b.on).then(a.p.cmp(&b.p)));
        let end = notes
            .iter()
            .map(|n| n.on + tail(&inst, n.p, n.d))
            .fold(0.0, f64::max);
        let tail = (end - c.len()).max(0.0);
        Midi { inst, notes, tail }
    }
    /// クリップの頭から s 秒のところから、out（左右交互）に足す
    fn add(&self, s: f64, out: &mut [f32]) {
        let end = s + (out.len() / 2) as f64 / SR as f64;
        for n in self.notes.iter().take_while(|n| n.on < end) {
            if n.on + tail(&self.inst, n.p, n.d) > s {
                add_note(&self.inst, n, s, out, SR as f64);
            }
        }
    }
}

/// MIDI クリップの pcm（使わない）
fn silent() -> Arc<Pcm> {
    static S: std::sync::OnceLock<Arc<Pcm>> = std::sync::OnceLock::new();
    S.get_or_init(|| Arc::new(Pcm::from_vec(vec![0.0; 2])))
        .clone()
}

/// クリップの音の編集（段階 4）
#[derive(Debug, Clone, Default)]
pub struct ClipEdit {
    /// エンベロープ（クリップの頭からの秒, dB。モデルでは in と同じ目盛り）
    pub env: Vec<(f64, f64)>,
    /// フェードイン・アウトの曲線（Curve）
    pub fic: Curve,
    pub foc: Curve,
    /// 無音にする範囲（クリップの頭からの秒）
    pub sil: Vec<(f64, f64)>,
    /// クロスフェードで、頭より前・終わりより後ろに伸ばす秒（つなぎ目の前後 d/2）
    pub xh: f64,
    pub xt: f64,
    pub ch: Ch,
}

/// フェードの曲線
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub enum Curve {
    #[default]
    Lin,
    Pow,
    Slow,
    Fast,
    S,
}
impl Curve {
    pub fn parse(s: Option<&str>) -> Self {
        match s {
            Some("pow") => Self::Pow,
            Some("slow") => Self::Slow,
            Some("fast") => Self::Fast,
            Some("s") => Self::S,
            _ => Self::Lin,
        }
    }
    /// 0〜1 → 0〜1
    pub fn at(self, u: f64) -> f64 {
        let u = u.clamp(0.0, 1.0);
        match self {
            Self::Lin => u,
            Self::Pow => (u * std::f64::consts::FRAC_PI_2).sin(),
            Self::Slow => u * u,
            Self::Fast => 1.0 - (1.0 - u) * (1.0 - u),
            Self::S => (1.0 - (std::f64::consts::PI * u).cos()) / 2.0,
        }
    }
}

/// チャンネルの扱い
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub enum Ch {
    #[default]
    Stereo,
    Mono,
    Swap,
    L,
    R,
}
impl Ch {
    pub fn parse(s: Option<&str>) -> Self {
        match s {
            Some("mono") => Self::Mono,
            Some("swap") => Self::Swap,
            Some("l") => Self::L,
            Some("r") => Self::R,
            _ => Self::Stereo,
        }
    }
    #[inline]
    pub fn map(self, l: f32, r: f32) -> (f32, f32) {
        match self {
            Self::Stereo => (l, r),
            Self::Mono => {
                let m = (l + r) * 0.5;
                (m, m)
            }
            Self::Swap => (r, l),
            Self::L => (l, l),
            Self::R => (r, r),
        }
    }
}

/// 無音にする範囲の端をつなぐ秒
pub const SIL_RAMP: f64 = 0.005;

/// エンベロープの dB（端より外は端の値）
fn env_db(env: &[(f64, f64)], s: f64) -> f64 {
    let (Some(a), Some(z)) = (env.first(), env.last()) else {
        return 0.0;
    };
    if s <= a.0 {
        return a.1;
    }
    if s >= z.0 {
        return z.1;
    }
    for w in env.windows(2) {
        let (p, q) = (w[0], w[1]);
        if s <= q.0 {
            let d = q.0 - p.0;
            return if d > 1e-9 {
                p.1 + (q.1 - p.1) * (s - p.0) / d
            } else {
                q.1
            };
        }
    }
    z.1
}

/// クロスフェードの長さ（両方のクリップの長さと、素材の余りの 2 倍までに収める）
pub fn xfade_len(d: f64, a_len: f64, b_len: f64, a_tail: f64, b_head: f64) -> f64 {
    d.min(a_len)
        .min(b_len)
        .min(2.0 * a_tail.max(0.0))
        .min(2.0 * b_head.max(0.0))
        .max(0.0)
}

impl Item {
    /// クリップの頭から s 秒のときのフェード（クロスフェードを含む）の掛け具合
    #[inline]
    fn fade(&self, s: f64) -> f64 {
        let (l, e) = (self.len, &self.ed);
        let mut g = 1.0;
        if e.xh > 0.0 {
            g *= Curve::Pow.at((s + e.xh) / (2.0 * e.xh));
        } else if s < 0.0 {
            return 0.0;
        } else if self.fi > 0.0 && s < self.fi {
            g *= e.fic.at(s / self.fi);
        }
        if e.xt > 0.0 {
            g *= Curve::Pow.at((l + e.xt - s) / (2.0 * e.xt));
        } else if s > l {
            return 0.0;
        } else if self.fo > 0.0 && s > l - self.fo {
            g *= e.foc.at((l - s) / self.fo);
        }
        g
    }
    /// 無音にする範囲の掛け具合
    #[inline]
    fn sil(&self, s: f64) -> f64 {
        let mut g = 1.0f64;
        for &(a, b) in &self.ed.sil {
            if s >= a && s <= b {
                return 0.0;
            }
            if s < a && a - s < SIL_RAMP {
                g = g.min((a - s) / SIL_RAMP);
            } else if s > b && s - b < SIL_RAMP {
                g = g.min((s - b) / SIL_RAMP);
            }
        }
        g
    }
    /// クリップの頭から s 秒のときの音量（倍）：音量・エンベロープ・フェード・無音にする範囲
    #[inline]
    pub fn gain_at(&self, s: f64) -> f32 {
        let base = if self.ed.env.is_empty() {
            self.gain as f64
        } else {
            let db = 20.0 * (self.gain as f64).max(1e-12).log10() + env_db(&self.ed.env, s);
            if db <= FADER_MIN {
                0.0
            } else {
                10f64.powf(db / 20.0)
            }
        };
        (base * self.fade(s) * self.sil(s)) as f32
    }
    fn stretched(&self) -> bool {
        (self.rate - 1.0).abs() > 1e-6
    }
}

/// トラック・バスのチャンネル
#[derive(Debug, Clone, Default)]
pub struct Strip {
    pub id: String,
    /// 音量（dB）とパン。オートメーションがあれば、そちらを使う
    pub vol: f64,
    pub pan: f64,
    pub au_vol: Vec<Kf>,
    pub au_pan: Vec<Kf>,
    /// 出力先のバスの番号（なしでマスター）と、センド（バスの番号、倍）
    pub out: Option<usize>,
    pub sends: Vec<(usize, f32)>,
    pub mute: bool,
    /// エフェクト（ノイズ除去は含めない）
    pub fx: Vec<Spec>,
    /// 遅れの補正：エフェクトの後で遅らせるサンプル数（いちばん遅いトラックに合わせる）
    pub delay: usize,
    /// 道ごとに、さらに遅らせるサンプル数（0 番は出力先、1 番からはセンドの順）。トラックだけ
    pub rdelay: Vec<usize>,
    /// MIDI トラックの内蔵音源の音色
    pub inst: Inst,
}

impl Strip {
    /// 音源の楽器のプラグインの遅れ（サンプル。差していなければ None）
    fn plug_inst(&self) -> Option<usize> {
        self.fx
            .iter()
            .find(|s| s.ins && s.ext.is_some())
            .map(|s| s.lat as usize)
    }
    /// タイムラインの秒 t のときの、左右の掛け具合
    fn gains(&self, t: f64) -> (f32, f32) {
        let v = if self.au_vol.is_empty() {
            self.vol
        } else {
            interp(&self.au_vol, t)
        };
        let p = if self.au_pan.is_empty() {
            self.pan
        } else {
            interp(&self.au_pan, t)
        };
        let g = db_gain(v);
        let (l, r) = pan_gains(p);
        (g * l, g * r)
    }
    fn flat(&self) -> bool {
        self.au_vol.is_empty() && self.au_pan.is_empty()
    }
}

/// 混ぜるものの一覧
#[derive(Debug, Clone)]
pub struct Mix {
    pub items: Vec<Item>,
    pub tracks: Vec<Strip>,
    pub buses: Vec<Strip>,
    /// マスターの音量（倍）とエフェクト。master_au があれば、音量はそちら（dB の線）を使う
    pub master: f32,
    pub master_au: Vec<Kf>,
    pub master_fx: Vec<Spec>,
    /// 全体の遅れ（サンプル）。この分だけ先の音を混ぜて、出る音をタイムラインに合わせる
    pub lat: usize,
}

impl Default for Mix {
    fn default() -> Self {
        Self {
            items: vec![],
            tracks: vec![],
            buses: vec![],
            master: 1.0,
            master_au: vec![],
            master_fx: vec![],
            lat: 0,
        }
    }
}

/// 鳴らす素材か（ファイルがあり、画像でなく、音声のない映像でない）
pub fn audible_media(m: &Media) -> bool {
    m.file == 1
        && m.path.as_deref().is_some_and(|p| !p.is_empty())
        && m.k != "画像"
        && !(m.k == "映像" && m.no_audio == 1)
}

/// 使うエフェクト（止めているもの・ノイズ除去は除く）
fn specs(fx: &[matsuko_core::model::Fx]) -> Vec<Spec> {
    fx.iter()
        .filter(|f| f.k != "dn")
        .filter_map(Spec::from_model)
        .collect()
}
/// トラックのノイズ除去の強さ（%。なければ None）
pub fn denoise_of(t: &matsuko_core::model::Track) -> Option<u8> {
    t.fx.iter()
        .filter(|f| f.k == "dn")
        .find_map(Spec::from_model)
        .map(|s| s.get("st").round() as u8)
        .filter(|&v| v > 0)
}

impl Mix {
    /// プラグインのエフェクトに、鳴らすもの（`ExtHandle`）と、その遅れ（サンプル）を差す。
    /// f は（トラック・バスの id か "master"、エフェクト）を受け取る。None なら、そのエフェクトは鳴らさない。
    /// 差したあと、遅れの補正を決める（`delays`）
    pub fn attach(&mut self, mut f: impl FnMut(&str, &Spec) -> Option<(ExtHandle, u32)>) {
        let mut put = |owner: &str, fx: &mut Vec<Spec>| {
            for s in fx.iter_mut().filter(|s| s.plug.is_some()) {
                let r = f(owner, s);
                s.lat = r.as_ref().map_or(0, |x| x.1);
                s.ext = r.map(|x| x.0);
            }
            let mut one = false;
            fx.retain(|s| {
                (s.plug.is_none() || s.ext.is_some())
                    && !(s.ins && std::mem::replace(&mut one, true))
            });
        };
        for st in self.tracks.iter_mut().chain(self.buses.iter_mut()) {
            put(&st.id, &mut st.fx);
        }
        put("master", &mut self.master_fx);
        self.delays();
    }
    /// 遅れの補正：トラックの音が通る道（トラックのエフェクト → 出力先・センドのバスのエフェクト）の遅れを、
    /// いちばん遅いものに合わせる。全体の遅れはそれにマスターのエフェクトの遅れを足したもの。
    /// トラックの道のうち短いものの分は `delay`（エフェクトの後）、道ごとの残りは `rdelay`（音量の後）で遅らせる
    pub fn delays(&mut self) {
        let lat = |fx: &[Spec]| fx.iter().map(|s| s.lat as usize).sum::<usize>();
        let blat: Vec<usize> = self.buses.iter().map(|b| lat(&b.fx)).collect();
        let bl = |b: Option<usize>| b.and_then(|b| blat.get(b)).copied().unwrap_or(0);
        // トラックごとの道の遅れ（0 番は出力先、1 番からはセンド）
        let paths: Vec<Vec<usize>> = self
            .tracks
            .iter()
            .map(|t| {
                let l = lat(&t.fx);
                std::iter::once(l + bl(t.out))
                    .chain(t.sends.iter().map(|&(b, _)| l + bl(Some(b))))
                    .collect()
            })
            .collect();
        let most = paths.iter().flatten().copied().max().unwrap_or(0);
        for (t, p) in self.tracks.iter_mut().zip(&paths) {
            let want: Vec<usize> = p.iter().map(|x| most - x).collect();
            t.delay = want.iter().copied().min().unwrap_or(0);
            t.rdelay = want.iter().map(|w| w - t.delay).collect();
            if t.rdelay.iter().all(|&d| d == 0) {
                t.rdelay.clear();
            }
        }
        self.lat = most + lat(&self.master_fx);
    }
    /// 差したプラグイン（同じものは 1 つ）
    pub fn exts(&self) -> Vec<ExtHandle> {
        let mut v: Vec<ExtHandle> = vec![];
        for s in self
            .tracks
            .iter()
            .chain(&self.buses)
            .flat_map(|t| &t.fx)
            .chain(&self.master_fx)
        {
            if let Some(h) = &s.ext {
                if !v.contains(h) {
                    v.push(h.clone());
                }
            }
        }
        v
    }

    /// プロジェクトから作る。`pcm` は素材の音を返す（読めない素材は None で、鳴らさない）。
    /// 2 つ目はノイズ除去の強さ（%）。そのトラックにノイズ除去があるときだけ Some
    pub fn build(p: &Project, mut pcm: impl FnMut(&Media, Option<u8>) -> Option<Arc<Pcm>>) -> Self {
        let buses: Vec<Strip> = p
            .buses
            .iter()
            .map(|b| {
                let au = b.au.clone().unwrap_or_default();
                Strip {
                    id: b.id.clone(),
                    vol: b.vol.unwrap_or(0.0),
                    pan: b.pan.unwrap_or(0.0),
                    au_vol: au.vol,
                    au_pan: au.pan,
                    mute: b.mute,
                    fx: specs(&b.fx),
                    ..Default::default()
                }
            })
            .collect();
        let bus = |id: &str| buses.iter().position(|b| b.id == id);
        let mut tracks: Vec<Strip> = p
            .tracks
            .iter()
            .filter(|t| t.kind == TrackKind::Audio)
            .map(|t| {
                let au = t.au.clone().unwrap_or_default();
                Strip {
                    id: t.id.clone(),
                    vol: t.vol.unwrap_or(0.0),
                    pan: t.pan.unwrap_or(0.0),
                    au_vol: au.vol,
                    au_pan: au.pan,
                    out: t.out.as_deref().and_then(bus),
                    sends: t
                        .sends
                        .iter()
                        .filter_map(|s| Some((bus(&s.b)?, db_gain(s.v))))
                        .filter(|s| s.1 > 0.0)
                        .collect(),
                    inst: t.inst.clone().unwrap_or_default(),
                    mute: !audible(p, t),
                    fx: specs(&t.fx),
                    ..Default::default()
                }
            })
            .collect();
        // ダッキングのきっかけのトラック
        let ids: Vec<String> = tracks.iter().map(|t| t.id.clone()).collect();
        for t in p.tracks.iter().filter(|t| t.kind == TrackKind::Audio) {
            let Some(st) = tracks.iter_mut().find(|s| s.id == t.id) else {
                continue;
            };
            for s in st.fx.iter_mut() {
                let k =
                    t.fx.iter()
                        .find(|f| f.id == s.id)
                        .and_then(|f| f.key.as_deref());
                s.key = k
                    .and_then(|k| ids.iter().position(|i| i == k))
                    .filter(|&i| ids[i] != t.id);
            }
            st.fx.retain(|s| s.kind != "duck" || s.key.is_some());
        }
        let mut items = vec![];
        for c in &p.clips {
            let Some(tr) = p.track(&c.tr) else { continue };
            if tr.kind != TrackKind::Audio || !audible(p, tr) || c.kind != ClipType::Media {
                continue;
            }
            if c.len() < 1e-4 {
                continue;
            }
            let midi =
                (c.nt.is_some() && c.m.is_none()).then(|| Arc::new(Midi::new(c, tr.inst.as_ref())));
            let mut data = if midi.is_some() {
                silent()
            } else {
                let Some(m) = c.m.as_deref().and_then(|id| p.media(id)) else {
                    continue;
                };
                if !audible_media(m) {
                    continue;
                }
                let Some(d) = pcm(m, denoise_of(tr)) else {
                    continue;
                };
                d
            };
            let (fi, fo) = c.fades();
            let mut ms = c.media_at(c.src_in);
            if c.rev == 1 && midi.is_none() {
                // 逆さにした素材の、同じ範囲を前から読む
                let dur = data.frames() as f64 / SR as f64;
                ms = dur - (ms + c.len() * c.rate());
                data = crate::pcm::reversed(&data);
            }
            // エンベロープ・無音にする範囲は in と同じ目盛り。クリップの頭からの秒に直す
            let o = c.src_in;
            let mut sil: Vec<(f64, f64)> = c
                .sil
                .iter()
                .map(|r| (r[0].min(r[1]) - o, r[0].max(r[1]) - o))
                .collect();
            sil.sort_by(|a, b| a.0.total_cmp(&b.0));
            items.push(Item {
                id: c.id.clone(),
                track: tracks
                    .iter()
                    .position(|t| t.id == c.tr)
                    .unwrap_or(usize::MAX),
                start: c.start,
                len: c.len(),
                ms,
                rate: if c.nt.is_some() { 1.0 } else { c.rate() },
                gain: 10f64.powf(c.vol.unwrap_or(0.0) / 20.0) as f32,
                fi,
                fo,
                pcm: data,
                midi,
                ed: ClipEdit {
                    env: c.env.iter().map(|k| (k.t - o, k.v)).collect(),
                    fic: Curve::parse(c.fic.as_deref()),
                    foc: Curve::parse(c.foc.as_deref()),
                    sil,
                    xh: c.xa.unwrap_or(0.0),
                    xt: 0.0,
                    ch: Ch::parse(c.ch.as_deref()),
                },
            });
        }
        // クロスフェード：xh に入れておいた長さを、前のクリップ（同じトラックで、終わりがこのクリップの頭）と分ける
        let sr = SR as f64;
        for bi in 0..items.len() {
            let d = items[bi].ed.xh;
            items[bi].ed.xh = 0.0;
            if d.is_nan() || d <= 0.0 {
                continue;
            }
            let b = &items[bi];
            let Some(ai) = (0..items.len()).find(|&i| {
                i != bi
                    && items[i].track == b.track
                    && (items[i].start + items[i].len - b.start).abs() < 1e-3
            }) else {
                continue;
            };
            let a = &items[ai];
            if a.midi.is_some() || b.midi.is_some() {
                continue;
            }
            let a_tail = (a.pcm.frames() as f64 / sr - (a.ms + a.len * a.rate)) / a.rate;
            let b_head = b.ms / b.rate;
            let d = xfade_len(d, a.len, b.len, a_tail, b_head);
            if d > 1e-4 {
                items[ai].ed.xt = d / 2.0;
                items[bi].ed.xh = d / 2.0;
            }
        }
        let master = db_gain(p.master.as_ref().and_then(|m| m.vol).unwrap_or(0.0));
        let master_fx = p.master.as_ref().map(|m| specs(&m.fx)).unwrap_or_default();
        let master_au = p
            .master
            .as_ref()
            .and_then(|m| m.au.as_ref())
            .map(|a| a.vol.clone())
            .unwrap_or_default();
        Self {
            items,
            tracks,
            buses,
            master,
            master_au,
            master_fx,
            lat: 0,
        }
    }
}

struct Voice {
    next: i64,
    w: Wsola,
}

/// メーター：トラック・バス・マスターの、前に取り出してからのピーク（左, 右。倍）
#[derive(Debug, Clone, Default)]
pub struct Peaks {
    pub tracks: Vec<(String, [f32; 2])>,
    pub buses: Vec<(String, [f32; 2])>,
    pub master: [f32; 2],
}

/// 区間ごとに混ぜる。速さの変わるクリップは、続けて呼ばれる間は WSOLA の状態を持ち越す
pub struct Mixer {
    mix: Arc<Mix>,
    voices: HashMap<usize, Voice>,
    tbuf: Vec<Vec<f32>>,
    bbuf: Vec<Vec<f32>>,
    /// トラックのフェーダーの後の音（ダッキングのきっかけ）
    tpost: Vec<Vec<f32>>,
    /// 遅れの補正の輪（トラックごと。左右交互）と、書く位置
    dl: Vec<(Vec<f32>, usize)>,
    /// 道ごとの遅れの輪（トラックごと、道ごと）と、それを通した音を置く所
    rdl: Vec<Vec<(Vec<f32>, usize)>>,
    rbuf: Vec<f32>,
    post: Vec<f32>,
    /// 内蔵音源の音を作る所
    synth: Vec<f32>,
    /// 楽器のプラグインで鳴っている音符（トラックの id ごと）と、番号
    held: HashMap<String, Vec<Held>>,
    note_id: i32,
    /// 鍵盤から弾いている音（内蔵音源）と、楽器のプラグインに渡す前のもの
    live: Vec<LiveNote>,
    live_ev: Vec<(String, NoteEv)>,
    /// 鍵盤の音のために、止まっていても鳴らす残りのフレーム
    live_left: i64,
    peaks: Peaks,
    /// エフェクト（トラック・バスの id ごと）。マスター
    chains: HashMap<String, Chain>,
    mchain: Chain,
    /// 前に混ぜた区間の終わり（続いていなければ、エフェクトの残響を消す）
    next: Option<i64>,
    /// トラックを処理する順（ダッキングのあるトラックは後）
    order: Vec<usize>,
}

/// 楽器のプラグインで鳴っている音符（off は止めるフレーム）
struct Held {
    key: i16,
    id: i32,
    off: i64,
}
/// 鍵盤から弾いている音（内蔵音源）。age は鳴り始めてからのフレーム、off は離したときの age
struct LiveNote {
    tr: String,
    key: i32,
    vel: f64,
    age: i64,
    off: Option<i64>,
}
/// 鍵盤の音の番号（高さを足す）
const LIVE_ID: i32 = 1 << 24;

/// 頭から len 秒と、そのあと音が消えるまで（長くて tail 秒）を 1 本の音にする
pub fn bounce(mix: Mix, len: f64, tail: f64) -> Vec<f32> {
    let (a, b) = (len.max(0.0), len.max(0.0) + tail.max(0.0));
    let (a, b) = ((a * SR as f64).ceil() as i64, (b * SR as f64).ceil() as i64);
    let mut m = Mixer::new(Arc::new(mix));
    let (mut out, mut f, mut quiet) = (vec![], 0i64, 0i64);
    let mut buf = [0f32; 2048];
    while f < b && !(f >= a && quiet >= SR as i64 / 4) {
        m.render(f, &mut buf);
        let loud = buf.iter().any(|v| v.abs() > 3e-5);
        quiet = if loud { 0 } else { quiet + 1024 };
        out.extend_from_slice(&buf);
        f += 1024;
    }
    out
}

fn peak(buf: &[f32], pk: &mut [f32; 2]) {
    for f in buf.chunks_exact(2) {
        pk[0] = pk[0].max(f[0].abs());
        pk[1] = pk[1].max(f[1].abs());
    }
}

/// gains は t の関数。32 フレームごとに求め、その間は直線でつなぐ（オートメーションをなめらかに）
fn apply(strip: &Strip, src: &[f32], dst: &mut [f32], t0: f64, add: bool, scale: f32) {
    let n = src.len() / 2;
    if strip.flat() {
        let (l, r) = strip.gains(t0);
        let (l, r) = (l * scale, r * scale);
        for i in 0..n {
            let (a, b) = (src[i * 2] * l, src[i * 2 + 1] * r);
            if add {
                dst[i * 2] += a;
                dst[i * 2 + 1] += b;
            } else {
                dst[i * 2] = a;
                dst[i * 2 + 1] = b;
            }
        }
        return;
    }
    const STEP: usize = 32;
    let sr = SR as f64;
    let mut i = 0;
    let mut g0 = strip.gains(t0);
    while i < n {
        let j = (i + STEP).min(n);
        let g1 = strip.gains(t0 + j as f64 / sr);
        let len = (j - i) as f32;
        for k in i..j {
            let u = (k - i) as f32 / len;
            let l = (g0.0 + (g1.0 - g0.0) * u) * scale;
            let r = (g0.1 + (g1.1 - g0.1) * u) * scale;
            let (a, b) = (src[k * 2] * l, src[k * 2 + 1] * r);
            if add {
                dst[k * 2] += a;
                dst[k * 2 + 1] += b;
            } else {
                dst[k * 2] = a;
                dst[k * 2 + 1] = b;
            }
        }
        g0 = g1;
        i = j;
    }
}

impl Mixer {
    pub fn new(mix: Arc<Mix>) -> Self {
        let mut m = Self {
            mix: Arc::new(Mix::default()),
            voices: HashMap::new(),
            tbuf: vec![],
            bbuf: vec![],
            tpost: vec![],
            dl: vec![],
            rdl: vec![],
            rbuf: vec![],
            post: vec![],
            synth: vec![],
            held: HashMap::new(),
            note_id: 0,
            live: vec![],
            live_ev: vec![],
            live_left: 0,
            peaks: Peaks::default(),
            chains: HashMap::new(),
            mchain: Chain::default(),
            next: None,
            order: vec![],
        };
        m.set_mix(mix);
        m
    }
    /// 混ぜるものを差し替える（編集したとき）
    pub fn set_mix(&mut self, mix: Arc<Mix>) {
        self.peaks = Peaks {
            tracks: mix
                .tracks
                .iter()
                .map(|t| (t.id.clone(), [0.0; 2]))
                .collect(),
            buses: mix.buses.iter().map(|t| (t.id.clone(), [0.0; 2])).collect(),
            master: [0.0; 2],
        };
        self.tbuf.resize(mix.tracks.len(), vec![]);
        self.tpost.resize(mix.tracks.len(), vec![]);
        // 遅れの輪：長さが同じなら残す（再生中の編集で音が途切れないように）
        let mut old_dl = std::mem::take(&mut self.dl);
        self.dl = mix
            .tracks
            .iter()
            .enumerate()
            .map(|(i, t)| match old_dl.get_mut(i) {
                Some(d) if d.0.len() == t.delay * 2 => std::mem::take(d),
                _ => (vec![0.0; t.delay * 2], 0),
            })
            .collect();
        let mut old_rdl = std::mem::take(&mut self.rdl);
        self.rdl = mix
            .tracks
            .iter()
            .enumerate()
            .map(|(i, t)| {
                let old = old_rdl.get_mut(i);
                let same = old.as_ref().is_some_and(|o| {
                    o.len() == t.rdelay.len()
                        && o.iter().zip(&t.rdelay).all(|(a, d)| a.0.len() == d * 2)
                });
                match old {
                    Some(o) if same => std::mem::take(o),
                    _ => t.rdelay.iter().map(|d| (vec![0.0; d * 2], 0)).collect(),
                }
            })
            .collect();
        self.bbuf.resize(mix.buses.len(), vec![]);
        let mut old = std::mem::take(&mut self.chains);
        for s in mix.tracks.iter().chain(&mix.buses) {
            if s.fx.is_empty() {
                continue;
            }
            let mut c = old.remove(&s.id).unwrap_or_default();
            c.update(&s.fx);
            self.chains.insert(s.id.clone(), c);
        }
        self.mchain.update(&mix.master_fx);
        let duck = |s: &Strip| s.fx.iter().any(|f| f.key.is_some());
        self.order = (0..mix.tracks.len())
            .filter(|&i| !duck(&mix.tracks[i]))
            .chain((0..mix.tracks.len()).filter(|&i| duck(&mix.tracks[i])))
            .collect();
        self.mix = mix;
        self.voices.clear();
    }
    pub fn mix(&self) -> &Arc<Mix> {
        &self.mix
    }
    /// 前に取り出してからのピークを取り出す（取り出したら 0 に戻す）
    pub fn take_peaks(&mut self) -> Peaks {
        let z = Peaks {
            tracks: self
                .peaks
                .tracks
                .iter()
                .map(|(id, _)| (id.clone(), [0.0; 2]))
                .collect(),
            buses: self
                .peaks
                .buses
                .iter()
                .map(|(id, _)| (id.clone(), [0.0; 2]))
                .collect(),
            master: [0.0; 2],
        };
        std::mem::replace(&mut self.peaks, z)
    }

    /// タイムラインの f0 フレーム目から、out（左右交互）の長さぶんを混ぜて書く
    pub fn render(&mut self, f0: i64, out: &mut [f32]) {
        // 遅れの分だけ先を混ぜる（出る音がタイムラインの f0 に合う）。
        // 位置が飛んだときは、遅れの分を先に混ぜて捨て、プラグインと遅れの輪を満たす
        let lat = self.mix.lat as i64;
        if lat > 0 && self.next != Some(f0 + lat) {
            let mut pre = vec![0.0; lat as usize * 2];
            self.render_at(f0, &mut pre);
        }
        self.render_at(f0 + lat, out);
    }
    /// 鍵盤で弾く（vel は 0〜127。0 で離す）
    pub fn play_note(&mut self, tr: &str, key: i32, vel: f64) {
        let key = key.clamp(0, 127);
        // 押している間は長く、離したら余韻の分だけ
        self.live_left = SR as i64 * if vel > 0.0 { 120 } else { 8 };
        let plug = (self.mix.tracks.iter()).any(|t| t.id == tr && t.plug_inst().is_some());
        if plug {
            let e = NoteEv {
                at: 0,
                on: vel > 0.0,
                key: key as i16,
                vel: (vel / 127.0) as f32,
                id: LIVE_ID + key,
            };
            self.live_ev.push((tr.into(), e));
            return;
        }
        for x in self.live.iter_mut().filter(|x| x.tr == tr && x.key == key) {
            x.off = x.off.or(Some(x.age));
        }
        if vel > 0.0 {
            self.live.push(LiveNote {
                tr: tr.into(),
                key,
                vel,
                age: 0,
                off: None,
            });
        }
    }
    /// 止まっている間も鳴らす音があるか（鍵盤）
    pub fn live_active(&self) -> bool {
        self.live_left > 0
            && !(self.live.is_empty() && self.live_ev.is_empty() && !self.has_plug_inst())
    }
    fn has_plug_inst(&self) -> bool {
        self.mix.tracks.iter().any(|t| t.plug_inst().is_some())
    }
    /// 鍵盤の音（内蔵音源）をトラックの音に足す
    fn live_builtin(&mut self, ti: usize, st: &Strip, n: i64) -> bool {
        let sr = SR as f64;
        let mut hit = false;
        for x in self.live.iter_mut().filter(|x| x.tr == st.id) {
            let nt = Note {
                p: x.key,
                v: x.vel,
                d: x.off.map_or(1e6, |o| o as f64 / sr),
                on: 0.0,
            };
            add_note(&st.inst, &nt, x.age as f64 / sr, &mut self.tbuf[ti], sr);
            x.age += n;
            hit = true;
        }
        self.live.retain(|x| {
            let d = x.off.map_or(1e6, |o| o as f64 / sr);
            x.tr != st.id || (x.age as f64) < tail(&st.inst, x.key, d) * sr
        });
        hit
    }
    /// 楽器のプラグインに、この区間の音符を渡して鳴らし、トラックの音に足す
    fn play_plug(&mut self, mix: &Mix, ti: usize, f0: i64, n: i64, jump: bool) -> bool {
        let st = &mix.tracks[ti];
        let Some(lat) = st.plug_inst() else {
            self.held.remove(&st.id);
            return false;
        };
        let (sr, f1) = (SR as f64, f0 + n);
        let held = self.held.entry(st.id.clone()).or_default();
        let mut ev: Vec<NoteEv> = vec![];
        let off = |at: i64, h: &Held| NoteEv {
            at: at.clamp(0, n - 1) as u32,
            on: false,
            key: h.key,
            vel: 0.0,
            id: h.id,
        };
        if jump {
            ev.extend(held.drain(..).map(|h| off(0, &h)));
        }
        let clips: Vec<&Item> = (mix.items.iter())
            .filter(|i| i.track == ti && i.midi.is_some())
            .collect();
        for it in &clips {
            let m = it.midi.as_ref().unwrap();
            for q in &m.notes {
                let on = ((it.start + q.on) * sr).round() as i64;
                let end = (((it.start + q.on + q.d) * sr).round() as i64).max(on + 1);
                if on >= f1 {
                    break;
                }
                // 飛んだ直後は、鳴っている途中の音符も頭から鳴らす
                if on < f0 && !(jump && end > f0) {
                    continue;
                }
                let on = on.max(f0);
                let key = q.p as i16;
                // 同じ高さがまだ鳴っていれば、先に止める
                held.retain(|h| {
                    let same = h.key == key;
                    if same {
                        ev.push(off(h.off.min(on) - f0, h));
                    }
                    !same
                });
                self.note_id = (self.note_id + 1) % LIVE_ID;
                ev.push(NoteEv {
                    at: (on - f0) as u32,
                    on: true,
                    key,
                    vel: (q.v / 127.0).clamp(0.0, 1.0) as f32,
                    id: self.note_id,
                });
                held.push(Held {
                    key,
                    id: self.note_id,
                    off: end,
                });
            }
        }
        held.retain(|h| {
            if h.off < f1 {
                ev.push(off(h.off - f0, h));
            }
            h.off >= f1
        });
        // 時刻の順。同じ時刻なら、止めるほうを先に
        ev.sort_by_key(|e| (e.at, e.on));
        self.live_ev.retain(|(t, e)| {
            if *t == st.id {
                ev.insert(0, *e);
            }
            *t != st.id
        });
        self.synth.clear();
        self.synth.resize(n as usize * 2, 0.0);
        let Some(c) = self.chains.get_mut(&st.id) else {
            return false;
        };
        if !c.play(&ev, &mut self.synth, f0 as f64 / sr) {
            return false;
        }
        // クリップの音量とフェードは、出てきた音に掛ける（プラグインの遅れの分ずらす）
        let gain = |t: f64| {
            clips
                .iter()
                .filter(|i| i.start <= t)
                .max_by(|a, b| a.start.total_cmp(&b.start))
                .map_or(1.0, |i| i.gain_at((t - i.start).min(i.len - 1e-6)))
        };
        for (i, (d, s)) in (self.tbuf[ti].chunks_exact_mut(2))
            .zip(self.synth.chunks_exact(2))
            .enumerate()
        {
            let g = gain((f0 + i as i64 - lat as i64) as f64 / sr);
            d[0] += s[0] * g;
            d[1] += s[1] * g;
        }
        true
    }
    /// 再生を止めている間に、鍵盤で弾いた音だけを鳴らす（トラックのエフェクト・音量を通る）
    pub fn render_live(&mut self, t: f64, out: &mut [f32]) {
        out.fill(0.0);
        let n = (out.len() / 2) as i64;
        let mix = self.mix.clone();
        self.next = None;
        self.live_left -= n;
        for b in self.tbuf.iter_mut() {
            b.resize(out.len(), 0.0);
        }
        let mut post = vec![0.0; out.len()];
        for (ti, st) in mix.tracks.iter().enumerate() {
            self.tbuf[ti].fill(0.0);
            let mut hit = self.live_builtin(ti, st, n);
            if st.plug_inst().is_some() {
                let mut ev: Vec<NoteEv> = (self.held.remove(&st.id).into_iter().flatten())
                    .map(|h| NoteEv {
                        at: 0,
                        on: false,
                        key: h.key,
                        vel: 0.0,
                        id: h.id,
                    })
                    .collect();
                self.live_ev.retain(|(t, e)| {
                    if *t == st.id {
                        ev.push(*e);
                    }
                    *t != st.id
                });
                if let Some(c) = self.chains.get_mut(&st.id) {
                    hit |= c.play(&ev, &mut self.tbuf[ti], t);
                }
            }
            if !hit {
                continue;
            }
            if let Some(c) = self.chains.get_mut(&st.id) {
                c.run(&mut self.tbuf[ti], t, |_| None);
            }
            apply(st, &self.tbuf[ti], &mut post, t, false, mix.master);
            peak(&post, &mut self.peaks.tracks[ti].1);
            out.iter_mut().zip(&post).for_each(|(d, s)| *d += s);
        }
        peak(out, &mut self.peaks.master);
    }
    /// f0（遅れを足したフレーム）から混ぜる
    fn render_at(&mut self, f0: i64, out: &mut [f32]) {
        out.fill(0.0);
        let n = (out.len() / 2) as i64;
        let f1 = f0 + n;
        let sr = SR as f64;
        let t0 = f0 as f64 / sr;
        let mix = self.mix.clone();
        let len = out.len();
        let jump = self.next != Some(f0);
        if jump {
            self.chains.values_mut().for_each(Chain::reset);
            self.mchain.reset();
            self.dl.iter_mut().for_each(|d| d.0.fill(0.0));
            self.rdl.iter_mut().flatten().for_each(|d| d.0.fill(0.0));
        }
        self.next = Some(f1);
        let mut active = vec![false; mix.tracks.len()];
        for b in self.tbuf.iter_mut().chain(self.bbuf.iter_mut()) {
            b.resize(len, 0.0);
        }
        let mut used = vec![];
        for (idx, it) in mix.items.iter().enumerate() {
            let a = f0.max(((it.start - it.ed.xh) * sr).ceil() as i64);
            let tail = it.midi.as_ref().map_or(0.0, |m| m.tail);
            let b = f1.min(((it.start + it.len + it.ed.xt.max(tail)) * sr).ceil() as i64);
            if b <= a {
                continue;
            }
            let dst: &mut [f32] = match self.tbuf.get_mut(it.track) {
                Some(buf) => {
                    if !active[it.track] {
                        active[it.track] = true;
                        buf.fill(0.0);
                    }
                    buf
                }
                None => &mut *out,
            };
            if let Some(m) = &it.midi {
                if mix
                    .tracks
                    .get(it.track)
                    .is_some_and(|t| t.plug_inst().is_some())
                {
                    continue;
                }
                self.synth.clear();
                self.synth.resize(((b - a) * 2) as usize, 0.0);
                m.add(a as f64 / sr - it.start, &mut self.synth);
                for (f, x) in (a..b).zip(self.synth.chunks_exact(2)) {
                    // 終わりより後ろの余韻は、終わりの音量のまま
                    let g = it.gain_at((f as f64 / sr - it.start).min(it.len - 1e-6));
                    let (l, r) = it.ed.ch.map(x[0], x[1]);
                    let k = ((f - f0) * 2) as usize;
                    dst[k] += l * g;
                    dst[k + 1] += r * g;
                }
            } else if it.stretched() {
                let v = self.voices.entry(idx).or_insert_with(|| Voice {
                    next: i64::MIN,
                    w: Wsola::new(&it.pcm, 0.0, it.rate),
                });
                if v.next != a {
                    let base = (it.ms + (a as f64 / sr - it.start) * it.rate) * sr;
                    v.w = Wsola::new(&it.pcm, base, it.rate);
                }
                for f in a..b {
                    let s = f as f64 / sr - it.start;
                    let g = it.gain_at(s);
                    let (l, r) = v.w.next(&it.pcm);
                    let (l, r) = it.ed.ch.map(l, r);
                    let k = ((f - f0) * 2) as usize;
                    dst[k] += l * g;
                    dst[k + 1] += r * g;
                }
                v.next = b;
                used.push(idx);
            } else {
                for f in a..b {
                    let s = f as f64 / sr - it.start;
                    let g = it.gain_at(s);
                    let (l, r) = it.pcm.at((it.ms + s) * sr);
                    let (l, r) = it.ed.ch.map(l, r);
                    let k = ((f - f0) * 2) as usize;
                    dst[k] += l * g;
                    dst[k + 1] += r * g;
                }
            }
        }
        self.voices.retain(|k, _| used.contains(k));

        // トラック → バス・マスター
        let mut bactive = vec![false; mix.buses.len()];
        let mut post = std::mem::take(&mut self.post);
        post.resize(len, 0.0);
        for oi in 0..self.order.len() {
            let ti = self.order[oi];
            let st = &mix.tracks[ti];
            if !active[ti] {
                self.tbuf[ti].fill(0.0);
            }
            let lv = self.live_builtin(ti, st, n);
            active[ti] |= lv || (!st.mute && self.play_plug(&mix, ti, f0, n, jump));
            let mut tp = std::mem::take(&mut self.tpost[ti]);
            tp.resize(len, 0.0);
            let chain = self.chains.get_mut(&st.id);
            // 遅らせているトラックは、遅れの輪に残った音も出す
            let tails =
                chain.as_ref().is_some_and(|c| c.tails()) || st.delay > 0 || !st.rdelay.is_empty();
            if st.mute || (!active[ti] && !tails) {
                tp.fill(0.0);
                self.tpost[ti] = tp;
                continue;
            }
            if let Some(c) = chain {
                let tpost = &self.tpost;
                c.run(&mut self.tbuf[ti], t0, |k| {
                    tpost.get(k).map(|v| &v[..]).filter(|v| v.len() == len)
                });
            }
            if let Some((ring, w)) = self.dl.get_mut(ti).filter(|d| !d.0.is_empty()) {
                for v in self.tbuf[ti].iter_mut() {
                    std::mem::swap(v, &mut ring[*w]);
                    *w = (*w + 1) % ring.len();
                }
            }
            apply(st, &self.tbuf[ti], &mut tp, t0, false, 1.0);
            peak(&tp, &mut self.peaks.tracks[ti].1);
            // 道ごとの遅れ（センドの道のほうが遅いときなど）：輪を通した音を rbuf に作る
            let mut rdl = self.rdl.get_mut(ti);
            let mut rbuf = std::mem::take(&mut self.rbuf);
            let mut send = |bi: usize, g: f32, src: &[f32], bbuf: &mut Vec<Vec<f32>>| {
                if !bactive[bi] {
                    bactive[bi] = true;
                    bbuf[bi].fill(0.0);
                }
                for (d, s) in bbuf[bi].iter_mut().zip(src) {
                    *d += s * g;
                }
            };
            let mut delayed = |r: usize, rbuf: &mut Vec<f32>| -> bool {
                let Some((ring, w)) = rdl
                    .as_mut()
                    .and_then(|v| v.get_mut(r))
                    .filter(|d| !d.0.is_empty())
                else {
                    return false;
                };
                rbuf.clear();
                rbuf.extend_from_slice(&tp);
                for v in rbuf.iter_mut() {
                    std::mem::swap(v, &mut ring[*w]);
                    *w = (*w + 1) % ring.len();
                }
                true
            };
            let src0: &[f32] = if delayed(0, &mut rbuf) { &rbuf } else { &tp };
            match st.out {
                Some(bi) => send(bi, 1.0, src0, &mut self.bbuf),
                None => {
                    for (d, s) in out.iter_mut().zip(src0) {
                        *d += s;
                    }
                }
            }
            for (k, &(bi, g)) in st.sends.iter().enumerate() {
                if delayed(k + 1, &mut rbuf) {
                    send(bi, g, &rbuf, &mut self.bbuf);
                } else {
                    send(bi, g, &tp, &mut self.bbuf);
                }
            }
            self.rbuf = rbuf;
            self.tpost[ti] = tp;
        }
        for (bi, st) in mix.buses.iter().enumerate() {
            let chain = self.chains.get_mut(&st.id);
            let tails = chain.as_ref().is_some_and(|c| c.tails());
            if st.mute || (!bactive[bi] && !tails) {
                continue;
            }
            if !bactive[bi] {
                self.bbuf[bi].fill(0.0);
            }
            if let Some(c) = chain {
                c.run(&mut self.bbuf[bi], t0, |_| None);
            }
            apply(st, &self.bbuf[bi], &mut post, t0, false, 1.0);
            peak(&post, &mut self.peaks.buses[bi].1);
            for (d, s) in out.iter_mut().zip(&post) {
                *d += s;
            }
        }
        if !mix.master_au.is_empty() {
            /* マスターの音量のオートメーション：32 フレームごとに求め、その間は直線でつなぐ */
            let n = out.len() / 2;
            let sr = SR as f64;
            let g = |t: f64| db_gain(interp(&mix.master_au, t));
            let mut i = 0;
            let mut g0 = g(t0);
            while i < n {
                let j = (i + 32).min(n);
                let g1 = g(t0 + j as f64 / sr);
                for k in i..j {
                    let f = (k - i) as f32 / (j - i) as f32;
                    let m = g0 + (g1 - g0) * f;
                    out[k * 2] *= m;
                    out[k * 2 + 1] *= m;
                }
                g0 = g1;
                i = j;
            }
        } else if (mix.master - 1.0).abs() > 1e-9 {
            for v in out.iter_mut() {
                *v *= mix.master;
            }
        }
        if !self.mchain.is_empty() {
            self.mchain.run(out, t0, |_| None);
        }
        peak(out, &mut self.peaks.master);
        self.post = post;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use matsuko_core::keyframes::Kf;
    use matsuko_core::model::{Auto, Bus, Clip, Master, Send, Track};

    /// 素材の i フレーム目が i / 100000 の音（左右同じ）
    fn ramp(sec: f64) -> Arc<Pcm> {
        let n = (sec * SR as f64) as usize;
        Arc::new(Pcm::from_vec(
            (0..n).flat_map(|i| [i as f32 / 100_000.0; 2]).collect(),
        ))
    }
    fn ones(sec: f64) -> Arc<Pcm> {
        Arc::new(Pcm::from_vec(vec![1.0; (sec * SR as f64) as usize * 2]))
    }
    fn project() -> Project {
        let mut p = Project::default();
        for (id, k) in [
            ("V1", TrackKind::Video),
            ("A1", TrackKind::Audio),
            ("A2", TrackKind::Audio),
        ] {
            p.tracks.push(Track {
                id: id.into(),
                kind: k,
                h: 40.0,
                ..Default::default()
            });
        }
        p.media.push(Media {
            id: "m".into(),
            k: "音声".into(),
            d: 10.0,
            file: 1,
            path: Some("/x.wav".into()),
            ..Default::default()
        });
        p
    }
    fn clip(id: &str, tr: &str, start: f64, a: f64, b: f64) -> Clip {
        Clip {
            id: id.into(),
            tr: tr.into(),
            kind: ClipType::Media,
            start,
            src_in: a,
            src_out: b,
            m: Some("m".into()),
            ..Default::default()
        }
    }
    fn render(p: &Project, pcm: Arc<Pcm>, sec: f64) -> Vec<f32> {
        let mut m = Mixer::new(Arc::new(Mix::build(p, |_, _| Some(pcm.clone()))));
        let mut out = vec![0.0; (sec * SR as f64) as usize * 2];
        m.render(0, &mut out);
        out
    }
    fn at(out: &[f32], t: f64) -> (f32, f32) {
        let i = (t * SR as f64) as usize * 2;
        (out[i], out[i + 1])
    }

    #[test]
    fn places_clips_with_gain() {
        let mut p = project();
        let mut c = clip("a", "A1", 1.0, 0.5, 2.5);
        c.vol = Some(-6.0);
        p.clips.push(c);
        let out = render(&p, ramp(10.0), 4.0);
        assert_eq!(at(&out, 0.5).0, 0.0);
        // タイムライン 1.25 秒 ＝ 素材 0.75 秒（36000 フレーム）、−6 dB
        let want = 36_000.0 / 100_000.0 * 0.501187;
        assert!((at(&out, 1.25).0 - want).abs() < 1e-4);
        assert_eq!(at(&out, 3.1).0, 0.0);
    }

    #[test]
    fn fades_are_linear() {
        let mut p = project();
        let mut c = clip("a", "A1", 0.0, 0.0, 4.0);
        c.fin = Some(1.0);
        c.fout = Some(2.0);
        p.clips.push(c);
        let out = render(&p, ones(10.0), 5.0);
        assert!((at(&out, 0.5).0 - 0.5).abs() < 1e-3);
        assert!((at(&out, 1.5).0 - 1.0).abs() < 1e-3);
        assert!((at(&out, 3.0).0 - 0.5).abs() < 1e-3);
    }

    #[test]
    fn mute_and_solo_follow_the_tracks() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 1.0));
        p.clips.push(clip("b", "A2", 0.0, 0.0, 1.0));
        let pcm = ramp(2.0);
        let ids = |p: &Project| -> Vec<String> {
            Mix::build(p, |_, _| Some(pcm.clone()))
                .items
                .into_iter()
                .map(|i| i.id)
                .collect()
        };
        assert_eq!(ids(&p), ["a", "b"]);
        p.tracks[2].solo = true;
        assert_eq!(ids(&p), ["b"]);
        p.tracks[2].solo = false;
        p.tracks[1].mute = true;
        assert_eq!(ids(&p), ["b"]);
        p.media[0].k = "画像".into();
        assert!(ids(&p).is_empty());
    }

    #[test]
    fn track_fader_pan_and_master() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 2.0));
        p.tracks[1].vol = Some(-6.0);
        p.tracks[1].pan = Some(50.0);
        p.master = Some(Master {
            vol: Some(-6.0),
            ..Default::default()
        });
        let (l, r) = at(&render(&p, ones(3.0), 2.0), 1.0);
        let g = 0.501187 * 0.501187;
        assert!((l - g * 0.5).abs() < 1e-4, "{l}");
        assert!((r - g).abs() < 1e-4, "{r}");
        p.tracks[1].vol = Some(-60.0);
        assert_eq!(at(&render(&p, ones(3.0), 2.0), 1.0), (0.0, 0.0));
    }

    #[test]
    fn buses_and_sends() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 2.0));
        p.clips.push(clip("b", "A2", 0.0, 0.0, 2.0));
        p.buses.push(Bus {
            id: "B1".into(),
            vol: Some(-6.0),
            ..Default::default()
        });
        // A1 はバスへ、A2 はマスターへ出しつつ −6 dB をバスへ送る
        p.tracks[1].out = Some("B1".into());
        p.tracks[2].sends.push(Send {
            b: "B1".into(),
            v: -6.0,
        });
        let h = 0.501187f32;
        let (l, _) = at(&render(&p, ones(3.0), 2.0), 1.0);
        assert!((l - (h + 1.0 + h * h)).abs() < 1e-4, "{l}");
        p.buses[0].mute = true;
        let (l, _) = at(&render(&p, ones(3.0), 2.0), 1.0);
        assert!((l - 1.0).abs() < 1e-4, "{l}");
        // ない バスへの出力はマスターへ
        p.buses.clear();
        let (l, _) = at(&render(&p, ones(3.0), 2.0), 1.0);
        assert!((l - 2.0).abs() < 1e-4, "{l}");
    }

    /// バスのオートメーション：バスの音量の線どおりに、バスへ出したトラックの音が変わる
    #[test]
    fn bus_automation() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 4.0));
        p.buses.push(Bus {
            id: "B1".into(),
            vol: Some(0.0),
            au: Some(Auto {
                vol: vec![
                    Kf {
                        t: 1.0,
                        v: 0.0,
                        e: None,
                        ..Default::default()
                    },
                    Kf {
                        t: 3.0,
                        v: -12.0,
                        e: None,
                        ..Default::default()
                    },
                ],
                pan: vec![],
            }),
            ..Default::default()
        });
        p.tracks[1].out = Some("B1".into());
        let out = render(&p, ones(5.0), 4.0);
        assert!((at(&out, 0.5).0 - 1.0).abs() < 1e-3);
        assert!(
            (at(&out, 2.0).0 - db_gain(-6.0)).abs() < 2e-3,
            "{}",
            at(&out, 2.0).0
        );
        assert!((at(&out, 3.5).0 - db_gain(-12.0)).abs() < 1e-3);
    }

    /// マスターのオートメーション：マスターの音量の線どおりに、全体の音が変わる（固定の音量より優先）
    #[test]
    fn master_automation() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 4.0));
        p.master = Some(Master {
            vol: Some(-20.0),
            au: Some(Auto {
                vol: vec![
                    Kf {
                        t: 1.0,
                        v: 0.0,
                        e: None,
                        ..Default::default()
                    },
                    Kf {
                        t: 3.0,
                        v: -12.0,
                        e: None,
                        ..Default::default()
                    },
                ],
                pan: vec![],
            }),
            ..Default::default()
        });
        let out = render(&p, ones(5.0), 4.0);
        assert!((at(&out, 0.5).0 - 1.0).abs() < 1e-3);
        assert!(
            (at(&out, 2.0).0 - db_gain(-6.0)).abs() < 2e-3,
            "{}",
            at(&out, 2.0).0
        );
        assert!((at(&out, 3.5).0 - db_gain(-12.0)).abs() < 1e-3);
    }

    #[test]
    fn automation_moves_the_fader() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 4.0));
        p.tracks[1].vol = Some(0.0);
        p.tracks[1].au = Some(Auto {
            vol: vec![
                Kf {
                    t: 1.0,
                    v: 0.0,
                    e: None,
                    ..Default::default()
                },
                Kf {
                    t: 3.0,
                    v: -12.0,
                    e: None,
                    ..Default::default()
                },
            ],
            pan: vec![],
        });
        let out = render(&p, ones(5.0), 4.0);
        assert!((at(&out, 0.5).0 - 1.0).abs() < 1e-3);
        assert!(
            (at(&out, 2.0).0 - db_gain(-6.0)).abs() < 2e-3,
            "{}",
            at(&out, 2.0).0
        );
        assert!((at(&out, 3.5).0 - db_gain(-12.0)).abs() < 1e-3);
    }

    #[test]
    fn reads_the_mixer_from_the_screen_json() {
        // 画面（nativeAudio.ts・forDisk）が送る形：null の項目や空の並びがあっても読める
        let j = r#"{"v":2,"media":[{"id":"m","n":"x","k":"音声","d":3,"file":1,"noAudio":0,"path":"/x.wav"}],
          "tracks":[{"id":"A1","kind":"a","h":40,"mute":false,"solo":false,"out":"B1","sends":[{"b":"B1","v":-6}],"au":{"vol":[{"t":0,"v":-3},{"t":1,"v":0,"e":"ease"}]}},
                    {"id":"A2","kind":"a","h":40,"mute":false,"solo":false,"out":null,"sends":[],"au":null}],
          "clips":[{"id":"a","tr":"A1","type":"media","start":0,"in":0,"out":1,"m":"m"}],
          "buses":[{"id":"B1","name":"声","vol":-2,"pan":null,"mute":false}],"master":{"vol":-1}}"#;
        let p: Project = serde_json::from_str(j).unwrap();
        let m = Mix::build(&p, |_, _| Some(ones(2.0)));
        assert_eq!(m.tracks[0].out, Some(0));
        assert_eq!(m.tracks[0].sends.len(), 1);
        assert_eq!(m.tracks[0].au_vol.len(), 2);
        assert_eq!(m.tracks[1].out, None);
        assert_eq!(m.buses[0].vol, -2.0);
        assert!((m.master - db_gain(-1.0)).abs() < 1e-6);
    }

    #[test]
    fn meters_hold_the_peak_until_taken() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 1.0));
        p.tracks[1].pan = Some(-100.0);
        let mut m = Mixer::new(Arc::new(Mix::build(&p, |_, _| Some(ones(2.0)))));
        let mut out = vec![0.0; 1024];
        m.render(0, &mut out);
        let pk = m.take_peaks();
        assert_eq!(pk.tracks[0], ("A1".to_string(), [1.0, 0.0]));
        assert_eq!(pk.master, [1.0, 0.0]);
        assert_eq!(m.take_peaks().master, [0.0, 0.0]);
    }

    #[test]
    fn blocks_give_the_same_sound_as_one_render() {
        let mut p = project();
        let mut c = clip("a", "A1", 0.2, 0.0, 2.0);
        c.rate = Some(1.5);
        p.clips.push(c);
        p.tracks[1].au = Some(Auto {
            vol: vec![],
            pan: vec![
                Kf {
                    t: 0.0,
                    v: -100.0,
                    e: None,
                    ..Default::default()
                },
                Kf {
                    t: 2.0,
                    v: 100.0,
                    e: None,
                    ..Default::default()
                },
            ],
        });
        let n = SR as usize * 3;
        let pcm = Arc::new(Pcm::from_vec(
            (0..n * 2)
                .map(|i| ((i / 2) as f32 * 0.0123).sin() * 0.4)
                .collect(),
        ));
        let mix = Arc::new(Mix::build(&p, |_, _| Some(pcm.clone())));
        let mut one = vec![0.0; n * 2];
        Mixer::new(mix.clone()).render(0, &mut one);
        let mut m = Mixer::new(mix);
        let mut blk = vec![0.0; n * 2];
        for (i, ch) in blk.chunks_mut(512 * 2).enumerate() {
            m.render((i * 512) as i64, ch);
        }
        assert!(one.iter().zip(&blk).all(|(a, b)| (a - b).abs() < 1e-5));
        assert!(one.iter().any(|v| v.abs() > 0.1));
    }

    fn fx(id: &str, k: &str, kv: &[(&str, f64)]) -> matsuko_core::model::Fx {
        let mut f = matsuko_core::model::Fx {
            id: id.into(),
            k: k.into(),
            ..Default::default()
        };
        for (a, b) in kv {
            f.p.insert(a.to_string(), (*b).into());
        }
        f
    }

    #[test]
    fn ducking_follows_the_key_track() {
        let mut p = project();
        p.clips.push(clip("v", "A1", 1.0, 0.0, 1.0));
        p.clips.push(clip("m", "A2", 0.0, 0.0, 3.0));
        let mut d = fx("d", "duck", &[("am", -12.0), ("at", 5.0), ("re", 50.0)]);
        d.key = Some("A1".into());
        p.tracks[2].fx.push(d);
        let out = render(&p, ones(5.0), 3.0);
        // A2 だけ：1。A1 が鳴る間：A1 の 1 ＋ A2 が −12 dB
        assert!((at(&out, 0.5).0 - 1.0).abs() < 1e-3);
        assert!(
            (at(&out, 1.8).0 - (1.0 + 0.2512)).abs() < 0.01,
            "{}",
            at(&out, 1.8).0
        );
        assert!((at(&out, 2.8).0 - 1.0).abs() < 0.01);
        // 自分をきっかけにはできない
        p.tracks[2].fx[0].key = Some("A2".into());
        assert!(Mix::build(&p, |_, _| Some(ones(5.0))).tracks[1]
            .fx
            .is_empty());
    }

    #[test]
    fn master_limiter_and_effect_tails() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 0.5));
        p.clips.push(clip("b", "A2", 0.0, 0.0, 0.5));
        p.master = Some(Master {
            fx: vec![fx("l", "lim", &[("ce", -6.0)])],
            ..Default::default()
        });
        let out = render(&p, ones(2.0), 1.0);
        let lim = 10f32.powf(-6.0 / 20.0);
        assert!(out.iter().all(|v| v.abs() <= lim + 1e-6));
        // ディレイ：クリップが終わってからも鳴る。止めると鳴らない
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 0.1));
        p.tracks[1]
            .fx
            .push(fx("e", "dly", &[("tm", 300.0), ("mx", 100.0), ("fb", 0.0)]));
        let out = render(&p, ones(1.0), 1.0);
        assert!((at(&out, 0.35).0 - 1.0).abs() < 1e-4);
        p.tracks[1].fx[0].off = true;
        let out = render(&p, ones(1.0), 1.0);
        assert_eq!(at(&out, 0.35).0, 0.0);
    }

    #[test]
    fn denoise_asks_for_the_processed_source() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 1.0));
        p.tracks[1].fx.push(fx("n", "dn", &[("st", 70.0)]));
        let mut asked = vec![];
        let m = Mix::build(&p, |_, d| {
            asked.push(d);
            Some(ones(1.0))
        });
        assert_eq!(asked, [Some(70)]);
        // ノイズ除去は、トラックのエフェクトの列には入らない
        assert!(m.tracks[0].fx.is_empty());
    }

    #[test]
    fn seeking_clears_the_tails() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 0.1));
        p.tracks[1]
            .fx
            .push(fx("e", "dly", &[("tm", 300.0), ("mx", 100.0), ("fb", 0.0)]));
        let mut m = Mixer::new(Arc::new(Mix::build(&p, |_, _| Some(ones(1.0)))));
        let mut b = vec![0.0; 4800 * 2];
        m.render(0, &mut b);
        // 0.3 秒のところへ飛ぶと、やまびこは鳴らない
        let mut c = vec![0.0; 4800 * 2];
        m.render(14400, &mut c);
        assert!(c.iter().all(|v| *v == 0.0));
    }

    #[test]
    fn envelope_silence_and_curves() {
        let mut p = project();
        let mut c = clip("a", "A1", 0.0, 0.0, 4.0);
        c.env = vec![
            Kf {
                t: 0.0,
                v: 0.0,
                e: None,
                ..Default::default()
            },
            Kf {
                t: 4.0,
                v: -20.0,
                e: None,
                ..Default::default()
            },
        ];
        c.sil = vec![[3.0, 3.5]];
        c.fin = Some(1.0);
        c.fic = Some("slow".into());
        p.clips.push(c);
        let out = render(&p, ones(10.0), 4.0);
        assert!((at(&out, 2.0).0 - 10f32.powf(-0.5)).abs() < 1e-3);
        assert!((at(&out, 0.5).0 - 0.25 * 10f32.powf(-2.5 / 20.0)).abs() < 1e-3);
        assert!(at(&out, 3.25).0.abs() < 1e-6);
        assert!((at(&out, 2.9).0 - 10f32.powf(-14.5 / 20.0)).abs() < 1e-3);
    }

    #[test]
    fn reverse_and_channels() {
        let mut p = project();
        let mut c = clip("a", "A1", 0.0, 1.0, 3.0);
        c.rev = 1;
        p.clips.push(c);
        let out = render(&p, ramp(10.0), 2.0);
        // 頭は素材の 3 秒、終わり近くは 1 秒あたり
        assert!((at(&out, 0.0).0 - 1.44).abs() < 1e-3);
        assert!((at(&out, 1.9).0 - 0.528).abs() < 1e-3);

        let lr = Arc::new(Pcm::from_vec(
            (0..SR as usize * 2).flat_map(|_| [1.0, 0.0]).collect(),
        ));
        for (m, want) in [
            ("mono", (0.5, 0.5)),
            ("swap", (0.0, 1.0)),
            ("r", (0.0, 0.0)),
        ] {
            let mut p = project();
            let mut c = clip("a", "A1", 0.0, 0.0, 1.0);
            c.ch = Some(m.into());
            p.clips.push(c);
            assert_eq!(at(&render(&p, lr.clone(), 1.0), 0.5), want, "{m}");
        }
    }

    #[test]
    fn crossfade_overlaps_the_cut_with_equal_power() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 2.0));
        let mut b = clip("b", "A1", 2.0, 4.0, 6.0);
        b.xa = Some(1.0);
        p.clips.push(b);
        let out = render(&p, ones(10.0), 3.0);
        assert!((at(&out, 1.4).0 - 1.0).abs() < 1e-3);
        assert!((at(&out, 2.0).0 - std::f32::consts::SQRT_2).abs() < 1e-3);
        assert!((at(&out, 2.6).0 - 1.0).abs() < 1e-3);
        // 前のクリップの後ろに素材が足りなければ、その分だけ短くする（ここでは素材の終わりまで 0.2 秒 → 0.4 秒）
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 7.8, 9.8));
        let mut b = clip("b", "A1", 2.0, 4.0, 6.0);
        b.xa = Some(1.0);
        p.clips.push(b);
        let m = Mix::build(&p, |_, _| Some(ones(10.0)));
        assert!((m.items[0].ed.xt - 0.2).abs() < 1e-6 && (m.items[1].ed.xh - 0.2).abs() < 1e-6);
    }

    /// 試験用の外のエフェクト：半分にする
    struct Half(std::sync::Arc<std::sync::atomic::AtomicUsize>);
    impl crate::fx::ExtFx for Half {
        fn run(&mut self, buf: &mut [f32], _t: f64) {
            self.0.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            buf.iter_mut().for_each(|v| *v *= 0.5);
        }
        fn reset(&mut self) {}
    }

    #[test]
    fn plugin_effects_run_only_when_attached() {
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.0, 0.0, 1.0));
        let mut f = matsuko_core::model::Fx {
            id: "f1".into(),
            k: "plug".into(),
            ..Default::default()
        };
        f.p.insert("fmt".into(), "clap".into());
        f.p.insert("path".into(), "/x/a.clap".into());
        f.p.insert("pid".into(), "jp.test".into());
        p.tracks[1].fx.push(f);
        // 差さなければ、そのまま通す
        let mut out = vec![0.0; 256];
        Mixer::new(Arc::new(Mix::build(&p, |_, _| Some(ones(2.0))))).render(0, &mut out);
        assert!((out[0] - 1.0).abs() < 1e-6);
        // 差すと鳴らす。受け取る中身は model のとおり
        let n = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let mut mix = Mix::build(&p, |_, _| Some(ones(2.0)));
        let mut seen = vec![];
        mix.attach(|owner, s| {
            seen.push((owner.to_string(), s.plug.clone().unwrap().pid));
            Some((ExtHandle::new(Half(n.clone())), 0))
        });
        assert_eq!(seen, vec![("A1".to_string(), "jp.test".to_string())]);
        assert_eq!(mix.exts().len(), 1);
        let mut m = Mixer::new(Arc::new(mix));
        m.render(0, &mut out);
        assert!((out[0] - 0.5).abs() < 1e-6);
        assert!(n.load(std::sync::atomic::Ordering::Relaxed) > 0);
        // 止めたものは、差す前に除く
        p.tracks[1].fx[0].off = true;
        let mut mix = Mix::build(&p, |_, _| Some(ones(2.0)));
        mix.attach(|_, _| panic!("止めたものは呼ばない"));
    }

    /// 試験用の外のエフェクト：決まった数だけ遅らせる
    struct Late(Vec<f32>, usize);
    impl crate::fx::ExtFx for Late {
        fn run(&mut self, buf: &mut [f32], _t: f64) {
            for v in buf.iter_mut() {
                std::mem::swap(v, &mut self.0[self.1]);
                self.1 = (self.1 + 1) % self.0.len();
            }
        }
        fn reset(&mut self) {
            self.0.fill(0.0);
        }
    }

    #[test]
    fn latency_is_compensated() {
        const LAT: usize = 100;
        let mut p = project();
        p.clips.push(clip("a", "A1", 0.1, 0.0, 1.0));
        p.clips.push(clip("b", "A2", 0.1, 0.0, 1.0));
        let mut f = matsuko_core::model::Fx {
            id: "f1".into(),
            k: "plug".into(),
            ..Default::default()
        };
        f.p.insert("path".into(), "/x/late.clap".into());
        p.tracks[1].fx.push(f);
        let mut mix = Mix::build(&p, |_, _| Some(ones(2.0)));
        mix.attach(|_, _| Some((ExtHandle::new(Late(vec![0.0; LAT * 2], 0)), LAT as u32)));
        assert_eq!(mix.lat, LAT);
        assert_eq!(mix.tracks[0].delay, 0);
        assert_eq!(mix.tracks[1].delay, LAT);
        let mut m = Mixer::new(Arc::new(mix));
        // 小さく分けて混ぜても、2 つのトラックがそろい、タイムラインの 0.1 秒から鳴る
        let mut out = vec![];
        let mut f0 = 0;
        while f0 < (SR as i64) / 5 {
            let mut b = vec![0.0; 256 * 2];
            m.render(f0, &mut b);
            out.extend_from_slice(&b);
            f0 += 256;
        }
        let at = (0.1 * SR as f64) as usize;
        assert_eq!(out[(at - 1) * 2], 0.0);
        assert!((out[at * 2] - 2.0).abs() < 1e-6, "{}", out[at * 2]);
        assert!((out[(at + 3000) * 2] - 2.0).abs() < 1e-6);
        // 途中へ飛んでも、頭からそろって鳴る（遅れの分を先に混ぜて捨てる）
        let mut b = vec![0.0; 64 * 2];
        m.render(at as i64, &mut b);
        assert!((b[0] - 2.0).abs() < 1e-6, "{}", b[0]);
    }

    #[test]
    fn send_latency_is_compensated() {
        const LAT: usize = 100;
        let mut p = project();
        p.clips.push(clip("b", "A2", 0.1, 0.0, 1.0));
        let mut f = matsuko_core::model::Fx {
            id: "f1".into(),
            k: "plug".into(),
            ..Default::default()
        };
        f.p.insert("path".into(), "/x/late.clap".into());
        p.buses.push(Bus {
            id: "B1".into(),
            fx: vec![f],
            ..Default::default()
        });
        // A2 はマスターへ出しつつ、遅れるプラグインのあるバスへ 0 dB で送る
        p.tracks[2].sends.push(Send {
            b: "B1".into(),
            v: 0.0,
        });
        let mut mix = Mix::build(&p, |_, _| Some(ones(2.0)));
        mix.attach(|_, _| Some((ExtHandle::new(Late(vec![0.0; LAT * 2], 0)), LAT as u32)));
        assert_eq!(mix.lat, LAT);
        let a2 = mix.tracks.iter().find(|t| t.id == "A2").unwrap();
        assert_eq!((a2.delay, a2.rdelay.clone()), (0, vec![LAT, 0]));
        let mut m = Mixer::new(Arc::new(mix));
        let mut out = vec![];
        let mut f0 = 0;
        while f0 < (SR as i64) / 5 {
            let mut b = vec![0.0; 256 * 2];
            m.render(f0, &mut b);
            out.extend_from_slice(&b);
            f0 += 256;
        }
        // 出力先（マスター）の音とセンドの音が、そろって 0.1 秒から鳴る
        let at = (0.1 * SR as f64) as usize;
        assert_eq!(out[(at - 1) * 2], 0.0);
        assert!((out[at * 2] - 2.0).abs() < 1e-6, "{}", out[at * 2]);
        assert!((out[(at + 3000) * 2] - 2.0).abs() < 1e-6);
    }

    /// MIDI クリップ：トラックの音色で鳴り、クリップの範囲・音量に従う。途中から鳴らしても同じ音
    #[test]
    fn midi_clips_play_the_built_in_synth() {
        let p: Project = serde_json::from_value(serde_json::json!({
            "tracks": [{"id":"A1","kind":"a","inst":{"k":"organ"}}],
            "clips": [{"id":"c","tr":"A1","type":"media","start":1.0,"in":0.5,"out":1.5,
                "nt":[{"p":60,"t":0.0,"d":1.0,"v":100},{"p":64,"t":1.0,"d":5.0,"v":100},{"p":67,"t":2.0,"d":1.0,"v":100}]}]
        }))
        .unwrap();
        let mix = Arc::new(Mix::build(&p, |_, _| None));
        assert_eq!(mix.items[0].midi.as_ref().unwrap().notes.len(), 2);
        let mut m = Mixer::new(mix.clone());
        let mut all = vec![0f32; SR as usize * 3 * 2];
        for (i, b) in all.chunks_mut(960).enumerate() {
            m.render_at(i as i64 * 480, b);
        }
        let rms = |a: f64, b: f64| {
            let x = &all[(a * SR as f64) as usize * 2..(b * SR as f64) as usize * 2];
            (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt()
        };
        assert_eq!(rms(0.0, 0.99), 0.0);
        assert!(rms(1.1, 1.4) > 0.01 && rms(1.6, 1.9) > 0.01);
        assert!(rms(2.2, 3.0) < 1e-6); // 余韻（0.06 秒）のあとは無音
        let mut m = Mixer::new(mix);
        let mut b = vec![0f32; 960];
        m.render_at(1_333 * 48, &mut b);
        for (i, v) in b.iter().enumerate() {
            assert!((v - all[1_333 * 96 + i]).abs() < 1e-4);
        }
    }

    /// 楽器のプラグイン：音符が、決まったフレームで届く。飛んだときは止めてから鳴らし直す
    #[test]
    fn plug_instruments_get_notes() {
        type Log = Arc<std::sync::Mutex<Vec<(i64, bool, i16)>>>;
        struct Ins(Log, Vec<NoteEv>);
        impl crate::fx::ExtFx for Ins {
            fn notes(&mut self, ev: &[NoteEv]) {
                self.1.extend_from_slice(ev);
            }
            fn run(&mut self, buf: &mut [f32], t: f64) {
                let f = (t * SR as f64).round() as i64;
                let mut l = self.0.lock().unwrap();
                l.extend(self.1.drain(..).map(|e| (f + e.at as i64, e.on, e.key)));
                buf.fill(0.5);
            }
            fn reset(&mut self) {}
        }
        let p: Project = serde_json::from_value(serde_json::json!({
            "tracks": [{"id":"A1","kind":"a","inst":{"k":"piano"},
                "fx":[{"id":"i","k":"plug","fmt":"clap","path":"/x","pid":"a","ins":1}]}],
            "clips": [{"id":"c","tr":"A1","type":"media","start":0.1,"in":0,"out":1,"vol":-6.0206,
                "nt":[{"p":60,"t":0.0,"d":0.1,"v":100},{"p":64,"t":0.1,"d":0.5,"v":100},{"p":64,"t":0.3,"d":0.1,"v":80}]}]
        }))
        .unwrap();
        let log: Log = Default::default();
        let mut mix = Mix::build(&p, |_, _| None);
        let h = ExtHandle::new(Ins(log.clone(), vec![]));
        mix.attach(|_, _| Some((h.clone(), 0)));
        let mut m = Mixer::new(Arc::new(mix));
        let mut b = vec![0f32; 960];
        for i in 0..60 {
            m.render(i * 480, &mut b);
        }
        assert!((b[0] - 0.25).abs() < 1e-3, "{}", b[0]); // クリップの音量 −6 dB。内蔵音源は鳴らない
        assert_eq!(
            *log.lock().unwrap(),
            vec![
                (4800, true, 60),
                (9600, false, 60),
                (9600, true, 64),
                (19200, false, 64),
                (19200, true, 64),
                (24000, false, 64)
            ]
        );
        log.lock().unwrap().clear();
        m.render(12_000, &mut b); // 途中へ飛ぶ：鳴っている音符を鳴らす
        m.render(6_000, &mut b);
        assert_eq!(
            *log.lock().unwrap(),
            vec![(12_000, true, 64), (6_000, false, 64), (6_000, true, 60)]
        );
        // 差さなければ内蔵音源
        let mut mix = Mix::build(&p, |_, _| None);
        mix.attach(|_, _| None);
        let mut m = Mixer::new(Arc::new(mix));
        m.render(4800, &mut b);
        assert!(b.iter().any(|v| v.abs() > 1e-3));
        // 鍵盤：止めていても鳴り、離すと消える
        m.play_note("A1", 60, 100.0);
        assert!(m.live_active());
        m.render_live(0.0, &mut b);
        assert!(b.iter().any(|v| v.abs() > 1e-3));
        m.play_note("A1", 60, 0.0);
        for _ in 0..200 {
            m.render_live(0.0, &mut b);
        }
        assert!(b.iter().all(|v| *v == 0.0) && !m.live_active());
    }
}
