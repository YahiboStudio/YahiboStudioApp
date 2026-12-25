//! 内蔵音源（docs/plugin-plan.md の「MIDI」M5）。画面の apps/editor/src/core/synth.ts と同じ計算。
//!
//! 音は「鳴り始めてからの秒」だけで決まる（前の状態を持たない）。どこから鳴らしても、どこで区切っても同じ音になる。
//! 音色は apps/editor/src/core/instdefs.json（画面と共通）。
use matsuko_core::model::Inst;
use serde::Deserialize;
use std::collections::HashMap;
use std::f64::consts::TAU;
use std::sync::{Arc, Mutex, OnceLock};

/// 波形：[種類, 倍音の減り方] か、[倍音の大きさの並び]
type W = Vec<serde_json::Value>;
#[derive(Debug, Clone, Deserialize)]
struct Drum {
    s: Option<[f64; 5]>,
    nz: Option<(f64, f64, String)>,
    #[serde(default)]
    clap: u8,
}
#[derive(Debug, Clone, Deserialize)]
struct Def {
    g: f64,
    w: Option<W>,
    w2: Option<W>,
    #[serde(default)]
    bt: f64,
    #[serde(default)]
    a: f64,
    #[serde(default)]
    d: f64,
    #[serde(default)]
    s: f64,
    #[serde(default)]
    r: f64,
    #[serde(default)]
    kt: u8,
    #[serde(default)]
    det: f64,
    vib: Option<[f64; 2]>,
    par: Option<Vec<[f64; 3]>>,
    nz: Option<(f64, f64, String)>,
    drum: Option<HashMap<String, Drum>>,
    alias: Option<HashMap<String, String>>,
}

fn defs() -> &'static HashMap<String, Def> {
    static D: OnceLock<HashMap<String, Def>> = OnceLock::new();
    D.get_or_init(|| {
        serde_json::from_str(include_str!("../../../apps/editor/src/core/instdefs.json"))
            .expect("instdefs.json")
    })
}
fn def_of(k: &str) -> &'static Def {
    defs().get(k).unwrap_or_else(|| &defs()["piano"])
}
fn drum_of(d: &'static Def, p: i32) -> Option<&'static Drum> {
    let k = p.to_string();
    let k = d
        .alias
        .as_ref()
        .and_then(|a| a.get(&k))
        .cloned()
        .unwrap_or(k);
    d.drum.as_ref()?.get(&k)
}

const SIZE: usize = 2048;
const HN: [usize; 12] = [64, 48, 32, 24, 16, 12, 8, 6, 4, 3, 2, 1];
const STEP: usize = 32;
type Table = Arc<Vec<f64>>;

fn amps(w: &W) -> Vec<f64> {
    let v = w;
    if let Some(l) = v[0].as_array() {
        return l.iter().map(|x| x.as_f64().unwrap_or(0.0)).collect();
    }
    let k = v[0].as_str().unwrap_or("saw");
    let c = v.get(1).and_then(|x| x.as_f64()).unwrap_or(8.0);
    (1..=64)
        .map(|n| {
            let x = n as f64;
            let b = match k {
                "saw" => 1.0 / x,
                _ if n % 2 == 0 => 0.0,
                "sq" => 1.0 / x,
                _ => 1.0 / (x * x),
            };
            b * (-(x - 1.0) / c).exp()
        })
        .collect()
}
/// 1 周期の表（倍音は 18 kHz まで）
fn table(w: &W, f: f64) -> Table {
    static T: OnceLock<Mutex<HashMap<String, Table>>> = OnceLock::new();
    let lim = ((18000.0 / f).floor() as usize).max(1);
    let hn = HN.iter().copied().find(|&n| n <= lim).unwrap_or(1);
    let key = format!("{}{hn}", serde_json::to_string(w).unwrap_or_default());
    let mut g = T
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    if let Some(t) = g.get(&key) {
        return t.clone();
    }
    let a = amps(w);
    let k = 0.3 / a.iter().map(|x| x * x / 2.0).sum::<f64>().sqrt();
    let mut t = vec![0.0; SIZE + 1];
    for (n, x) in a.iter().enumerate().take(hn) {
        if *x != 0.0 {
            for (i, y) in t.iter_mut().enumerate().take(SIZE) {
                *y += x * k * (TAU * (n + 1) as f64 * i as f64 / SIZE as f64).sin();
            }
        }
    }
    t[SIZE] = t[0];
    let t = Arc::new(t);
    g.insert(key, t.clone());
    t
}
fn sine() -> &'static Table {
    static S: OnceLock<Table> = OnceLock::new();
    S.get_or_init(|| table(&vec![serde_json::json!([1])], 1.0))
}
#[inline]
fn look(t: &[f64], p: f64) -> f64 {
    let x = (p - p.floor()) * SIZE as f64;
    let i = (x as usize).min(SIZE - 1);
    t[i] + (t[i + 1] - t[i]) * (x - i as f64)
}
#[inline]
fn white(i: i64, seed: i32) -> f64 {
    let mut h = ((i as i32) ^ seed).wrapping_mul(0x9e37_79b1_u32 as i32) as u32;
    h ^= h >> 15;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h as f64 / 2_147_483_648.0 - 1.0
}
#[inline]
fn noise(m: u8, i: i64, s: i32) -> f64 {
    let a = white(i, s);
    match m {
        1 => (a - white(i - 1, s)) / 2.0,
        2 => (a - 2.0 * white(i - 1, s) + white(i - 2, s)) / 4.0,
        3 => (a + white(i - 1, s) + white(i - 2, s) + white(i - 3, s)) / 4.0,
        _ => a,
    }
}
fn mode(s: &str) -> u8 {
    match s {
        "hp" => 1,
        "hp2" => 2,
        "lp" => 3,
        _ => 0,
    }
}

/// 鳴らす 1 つのノート：高さ・強さ・押している秒・鳴り始めの秒（タイムライン）
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Note {
    pub p: i32,
    pub v: f64,
    pub d: f64,
    pub on: f64,
}

/// 鳴り終わるまでの長さ（鳴り始めからの秒）
pub fn tail(inst: &Inst, p: i32, d: f64) -> f64 {
    let i = def_of(&inst.k);
    if i.drum.is_some() {
        return drum_of(i, p).map_or(0.0, |q| {
            let s = q.s.map_or(0.0, |s| s[3] * 7.0);
            let n = q.nz.as_ref().map_or(0.0, |n| n.1 * 7.0);
            s.max(n) + if q.clap != 0 { 0.03 } else { 0.0 }
        });
    }
    d + rel_of(inst, i)
}
/// 鳴り始めから何サンプル目か。32 サンプルの区切りを鳴り始めにそろえる
fn idx(e: f64, sr: f64) -> usize {
    (e * sr + 1e-4).floor().max(0.0) as usize
}
fn or(v: f64, d: f64) -> f64 {
    if v == 0.0 {
        d
    } else {
        v
    }
}
fn rel_of(inst: &Inst, i: &Def) -> f64 {
    inst.r.map_or_else(|| or(i.r, 0.1), |r| r.max(0.005))
}

/// ノートを 1 つ足す。out（左右交互）は t0（秒）から始まる
pub fn add_note(inst: &Inst, nt: &Note, t0: f64, out: &mut [f32], sr: f64) {
    let i = def_of(&inst.k);
    let n = out.len() / 2;
    let (p, v, d, on) = (nt.p, nt.v.clamp(1.0, 127.0), nt.d, nt.on);
    let i0 = ((on - t0) * sr - 1e-6).ceil().max(0.0) as usize;
    let i1 = ((on + tail(inst, p, d) - t0) * sr)
        .ceil()
        .clamp(0.0, n as f64) as usize;
    if i1 <= i0 {
        return;
    }
    let amp = (v / 127.0).powf(1.5) * i.g;
    let e0 = |x: usize| t0 + x as f64 / sr - on;
    if i.drum.is_some() {
        if let Some(q) = drum_of(i, p) {
            drum(q, amp, p, e0, out, i0, i1, sr);
        }
        return;
    }
    let f = 440.0 * 2f64.powf((p as f64 + 12.0 * inst.oct.unwrap_or(0.0) - 69.0) / 12.0);
    let kt = if i.kt != 0 {
        2f64.powf(-(p as f64 - 60.0) / 24.0)
    } else {
        1.0
    };
    let at = inst.a.map_or_else(|| or(i.a, 0.002), |a| a.max(0.001));
    let (su, dk, rl) = (i.s, or(i.d, 1.0) * kt, rel_of(inst, i));
    let held = |e: f64| {
        if e < at {
            e / at
        } else {
            su + (1.0 - su) * (-(e - at) / dk).exp()
        }
    };
    let env = |e: f64| {
        if e <= d {
            return held(e.max(0.0));
        }
        let x = 1.0 - (e - d) / rl;
        if x <= 0.0 {
            0.0
        } else {
            held(d) * x * x
        }
    };
    let det = 2f64.powf(i.det / 1200.0);
    let (vr, vd) = i.vib.map_or((0.0, 0.0), |b| {
        (b[0], (2f64.powf(b[1] / 1200.0) - 1.0) / (TAU * b[0]))
    });
    let ph = |e: f64| {
        e + if vd != 0.0 {
            vd * (1.0 - (TAU * vr * e).cos())
        } else {
            0.0
        }
    };
    let bri = v / 127.0;
    let tb = i.w.as_ref().map(|w| table(w, f));
    let td = i.w2.as_ref().map(|w| table(w, f));
    let nz = i.nz.as_ref().map(|z| (z.0, z.1, mode(&z.2)));
    let mut x0 = i0;
    while x0 < i1 {
        let k0 = idx(e0(x0), sr);
        let o0 = k0 % STEP;
        let m = (STEP - o0).min(i1 - x0);
        let mf = STEP as f64;
        let (ea, eb) = (e0(x0) - o0 as f64 / sr, e0(x0) + (STEP - o0) as f64 / sr);
        let (ga, gb) = (env(ea) * amp, env(eb) * amp);
        let dg = (gb - ga) / mf;
        let buf = &mut out[x0 * 2..(x0 + m) * 2];
        if let Some(par) = &i.par {
            for q in par.iter().filter(|q| q[0] * f < 18000.0) {
                let (qf, qd) = (q[0] * f, q[2] * kt);
                let (qa, qb) = (q[1] * (-ea / qd).exp(), q[1] * (-eb / qd).exp());
                let dq = (qb - qa) / mf;
                let (mut x, mut y) = (ph(ea) * qf * det, ph(ea) * qf / det);
                let dx = (ph(eb) * qf * det - x) / mf;
                let dy = (ph(eb) * qf / det - y) / mf;
                x += dx * o0 as f64;
                y += dy * o0 as f64;
                for (j, o) in (o0..).zip(buf.chunks_exact_mut(2)) {
                    let g = (ga + dg * j as f64) * (qa + dq * j as f64);
                    o[0] += (look(sine(), x) * g) as f32;
                    o[1] += (look(sine(), y) * g) as f32;
                    x += dx;
                    y += dy;
                }
            }
        } else if let Some(tb) = &tb {
            let (ba, bb) = match td {
                Some(_) => (
                    (-ea / or(i.bt, 1.0)).exp() * bri,
                    (-eb / or(i.bt, 1.0)).exp() * bri,
                ),
                None => (1.0, 1.0),
            };
            let db = (bb - ba) / mf;
            let (mut x, mut y) = (ph(ea) * f * det, ph(ea) * f / det);
            let dx = (ph(eb) * f * det - x) / mf;
            let dy = (ph(eb) * f / det - y) / mf;
            x += dx * o0 as f64;
            y += dy * o0 as f64;
            let at = |x: f64, b: f64| match &td {
                Some(td) => {
                    let s = look(td, x);
                    s + (look(tb, x) - s) * b
                }
                None => look(tb, x),
            };
            for (j, o) in (o0..).zip(buf.chunks_exact_mut(2)) {
                let (g, b) = (ga + dg * j as f64, ba + db * j as f64);
                let s1 = at(x, b);
                let s2 = if det != 1.0 { at(y, b) } else { s1 };
                o[0] += ((0.7 * s1 + 0.3 * s2) * g) as f32;
                o[1] += ((0.3 * s1 + 0.7 * s2) * g) as f32;
                x += dx;
                y += dy;
            }
        }
        if let Some((na, nd, nm)) = nz.filter(|z| ea < z.1 * 7.0) {
            if env(ea) > 0.0 {
                let (a, b) = (na * amp * (-ea / nd).exp(), na * amp * (-eb / nd).exp());
                for (j, o) in (o0..).zip(buf.chunks_exact_mut(2)) {
                    let s =
                        noise(nm, (k0 - o0 + j) as i64, p * 7919) * (a + (b - a) / mf * j as f64);
                    o[0] += s as f32;
                    o[1] += s as f32;
                }
            }
        }
        x0 += m;
    }
}

#[allow(clippy::too_many_arguments)]
fn drum(
    q: &Drum,
    amp: f64,
    p: i32,
    e0: impl Fn(usize) -> f64,
    out: &mut [f32],
    i0: usize,
    i1: usize,
    sr: f64,
) {
    let nz = q.nz.as_ref().map(|z| (z.0, z.1, mode(&z.2)));
    let ne = |e: f64, z: (f64, f64, u8)| {
        z.0 * if q.clap == 0 {
            (-e / z.1).exp()
        } else if e < 0.022 {
            (-((e % 0.011) / 0.004)).exp()
        } else {
            (-(e - 0.022) / z.1).exp()
        }
    };
    let st = |e: f64| (e / 0.001).min(1.0);
    let mut x0 = i0;
    while x0 < i1 {
        let k0 = idx(e0(x0), sr);
        let o0 = k0 % STEP;
        let m = (STEP - o0).min(i1 - x0);
        let mf = STEP as f64;
        let ea = (e0(x0) - o0 as f64 / sr).max(0.0);
        let eb = e0(x0) + (STEP - o0) as f64 / sr;
        let buf = &mut out[x0 * 2..(x0 + m) * 2];
        if let Some(s) = q.s {
            let sw = |e: f64| s[1] * e + (s[0] - s[1]) * s[2] * (1.0 - (-e / s[2]).exp());
            let g = |e: f64| s[4] * (-e / s[3]).exp() * st(e) * amp * 3.0;
            let (ga, gb) = (g(ea), g(eb));
            let dg = (gb - ga) / mf;
            let mut x = sw(ea);
            let dx = (sw(eb) - x) / mf;
            x += dx * o0 as f64;
            for (j, o) in (o0..).zip(buf.chunks_exact_mut(2)) {
                let y = (look(sine(), x) * (ga + dg * j as f64)) as f32;
                o[0] += y;
                o[1] += y;
                x += dx;
            }
        }
        if let Some(z) = nz {
            let (ga, gb) = (ne(ea, z) * amp, ne(eb, z) * amp);
            let dg = (gb - ga) / mf;
            for (j, o) in (o0..).zip(buf.chunks_exact_mut(2)) {
                let g = ga + dg * j as f64;
                o[0] += (noise(z.2, (k0 - o0 + j) as i64, p * 7919) * g) as f32;
                o[1] += (noise(z.2, (k0 - o0 + j) as i64, p * 7919 + 13) * g) as f32;
            }
        }
        x0 += m;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 画面（core/synth.ts）が作った見本と同じ音か（apps/editor/src/core/synthRef.json。作り方は synth.test.ts）
    #[test]
    fn matches_the_reference() {
        #[derive(Deserialize)]
        struct Case {
            inst: Inst,
            p: i32,
            v: f64,
            d: f64,
            /// 0.02 秒ごとのサンプル（左・右）
            s: Vec<[f64; 2]>,
        }
        let l: Vec<Case> =
            serde_json::from_str(include_str!("../../../apps/editor/src/core/synthRef.json"))
                .unwrap();
        assert!(l.len() > 10);
        for c in l {
            let mut b = vec![0f32; c.s.len() * 960 * 2];
            let n = Note {
                p: c.p,
                v: c.v,
                d: c.d,
                on: 0.01,
            };
            // 半端な長さに区切っても同じ
            for (i, x) in b.chunks_mut(777 * 2).enumerate() {
                add_note(&c.inst, &n, (i * 777) as f64 / 48000.0, x, 48000.0);
            }
            for (i, s) in c.s.iter().enumerate() {
                for ch in 0..2 {
                    let x = b[i * 960 * 2 + ch] as f64;
                    assert!((x - s[ch]).abs() < 4e-3, "{} {i} {x} {}", c.inst.k, s[ch]);
                }
            }
        }
    }
}
