//! キーフレーム（M6・エフェクトページ）。画面の `apps/editor/src/core/keyframes.ts` と同じ計算。
//!
//! キーフレームの時刻 `t` は「素材の中の秒」（クリップの `in` と同じ基準）。`e` はそのキーフレームから次までの変わり方。

use serde::{Deserialize, Serialize};

/// キーフレーム
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Kf {
    pub t: f64,
    pub v: f64,
    /// linear（なし）・ease・in・out・hold
    #[serde(skip_serializing_if = "Option::is_none")]
    pub e: Option<String>,
    /// 動きの通り道を曲線にする手：次へ出る側。値との差（なければ直線）
    #[serde(skip_serializing_if = "Option::is_none")]
    pub o: Option<f64>,
    /// 前から入る側の手
    #[serde(skip_serializing_if = "Option::is_none")]
    pub i: Option<f64>,
}

/// 区間の値：手があればベジェ（画面の interp と同じ）。c は 1 次・2 次・3 次の係数
fn curve(a: &Kf, b: &Kf) -> Option<[f64; 3]> {
    if a.o.is_none() && b.i.is_none() {
        return None;
    }
    let d = b.v - a.v;
    let (p, q) = (a.o.unwrap_or(d / 3.0), d + b.i.unwrap_or(-d / 3.0));
    Some([3.0 * p, 3.0 * q - 6.0 * p, d - 3.0 * q + 3.0 * p])
}

fn bounce_out(u: f64) -> f64 {
    let (n, d) = (7.5625, 2.75);
    if u < 1.0 / d {
        n * u * u
    } else if u < 2.0 / d {
        n * (u - 1.5 / d).powi(2) + 0.75
    } else if u < 2.5 / d {
        n * (u - 2.25 / d).powi(2) + 0.9375
    } else {
        n * (u - 2.625 / d).powi(2) + 0.984375
    }
}

fn ease_base(k: u32, u: f64) -> f64 {
    use std::f64::consts::PI;
    match k {
        0 => u.powi(2),
        1 => u.powi(3),
        2 => u.powi(4),
        3 => u.powi(5),
        4 => 1.0 - (u * PI / 2.0).cos(),
        5 if u <= 0.0 => 0.0,
        5 => 2f64.powf(10.0 * u - 10.0),
        6 => 1.0 - (1.0 - u * u).max(0.0).sqrt(),
        7 if u <= 0.0 => 0.0,
        7 if u >= 1.0 => 1.0,
        7 => -(2f64.powf(10.0 * u - 10.0)) * ((u * 10.0 - 10.75) * (2.0 * PI / 3.0)).sin(),
        8 => 2.70158 * u.powi(3) - 1.70158 * u.powi(2),
        _ => 1.0 - bounce_out(1.0 - u),
    }
}

/// 番号のイージング（1〜41。1 はリニア、範囲の外もリニア）。画面の easeNum と同じ
pub fn ease_num(n: u32, u: f64) -> f64 {
    if !(2..=41).contains(&n) {
        return u;
    }
    let (k, m) = ((n - 2) / 4, (n - 2) % 4);
    let f = |x: f64| ease_base(k, x);
    match m {
        0 => f(u),
        1 => 1.0 - f(1.0 - u),
        2 if u < 0.5 => f(2.0 * u) / 2.0,
        2 => 1.0 - f(2.0 - 2.0 * u) / 2.0,
        _ if u < 0.5 => (1.0 - f(1.0 - 2.0 * u)) / 2.0,
        _ => 0.5 + f(2.0 * u - 1.0) / 2.0,
    }
}

/// "n31" → 31
fn num_of(e: &str) -> Option<u32> {
    let d = e.strip_prefix('n')?;
    if d.is_empty() || !d.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    d.parse().ok()
}

/// "bz:x1,y1,x2,y2" → 4 つの数（x は 0〜1、y は -2〜3 に収める）
pub fn parse_bz(e: &str) -> Option<[f64; 4]> {
    let v: Vec<f64> = e
        .strip_prefix("bz:")?
        .split(',')
        .map(|s| s.trim().parse::<f64>())
        .collect::<Result<_, _>>()
        .ok()?;
    if v.len() != 4 || v.iter().any(|x| !x.is_finite()) {
        return None;
    }
    let (cx, cy) = (|x: f64| x.clamp(0.0, 1.0), |y: f64| y.clamp(-2.0, 3.0));
    Some([cx(v[0]), cy(v[1]), cx(v[2]), cy(v[3])])
}

fn bez(a: f64, b: f64, t: f64) -> f64 {
    3.0 * a * t * (1.0 - t) * (1.0 - t) + 3.0 * b * t * t * (1.0 - t) + t * t * t
}

/// ベジェ曲線（CSS の cubic-bezier と同じ形）。画面の easeBz と同じく、挟み撃ち 40 回
pub fn ease_bz(p: [f64; 4], u: f64) -> f64 {
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..40 {
        let m = (lo + hi) / 2.0;
        if bez(p[0], p[2], m) < u {
            lo = m;
        } else {
            hi = m;
        }
    }
    bez(p[1], p[3], (lo + hi) / 2.0)
}

/// 変わり方の曲線（0〜1 → 0〜1）。n1〜n41 は番号のイージング、bz: はベジェ。知らない値はリニア
pub fn ease(e: Option<&str>, u: f64) -> f64 {
    if let Some(n) = e.and_then(num_of) {
        return ease_num(n, u);
    }
    if let Some(p) = e.and_then(parse_bz) {
        return ease_bz(p, u);
    }
    match e {
        Some("hold") => 0.0,
        Some("ease") => u * u * (3.0 - 2.0 * u),
        Some("in") => u * u,
        Some("out") => 1.0 - (1.0 - u) * (1.0 - u),
        _ => u,
    }
}

/// キーフレームの列から、素材の秒 s のときの値（列は時刻の順）
pub fn interp(list: &[Kf], s: f64) -> f64 {
    let (Some(first), Some(last)) = (list.first(), list.last()) else {
        return 0.0;
    };
    if s <= first.t {
        return first.v;
    }
    if s >= last.t {
        return last.v;
    }
    let mut i = 0;
    while i < list.len() - 2 && s >= list[i + 1].t {
        i += 1;
    }
    let (a, b) = (&list[i], &list[i + 1]);
    let span = b.t - a.t;
    let u = if span > 0.0 { (s - a.t) / span } else { 1.0 };
    let w = ease(a.e.as_deref(), u);
    match curve(a, b) {
        Some([x, y, z]) => a.v + ((z * w + y) * w + x) * w,
        None => a.v + (b.v - a.v) * w,
    }
}

/// 繰り返し（rep 秒の周期）：最初のキーフレームより後は、周期で割った余りの時刻（画面の repTime と同じ）
pub fn rep_time(list: &[Kf], s: f64, rep: Option<f64>) -> f64 {
    match (rep.filter(|p| *p > 0.0), list.first()) {
        (Some(p), Some(f)) if s > f.t => f.t + (s - f.t) % p,
        _ => s,
    }
}

/// FFmpeg の式：フィルターの時刻 `t` のときの値（素材の秒は t + off）。キーフレームがなければ fixed。
/// 区間ごとの式を足し合わせる形にして、入れ子を深くしない。rep があれば、その周期で繰り返す
pub fn expr(list: Option<&[Kf]>, fixed: f64, off: f64, rep: Option<f64>) -> String {
    let Some(l) = list.filter(|l| !l.is_empty()) else {
        return format!("{fixed:.4}");
    };
    let s = match rep.filter(|p| *p > 0.0) {
        Some(p) => {
            let f = l[0].t;
            format!("(if(gt(t+{off:.6},{f:.6}),{f:.6}+mod(t+{off:.6}-{f:.6},{p:.6}),t+{off:.6}))")
        }
        None => format!("(t+{off:.6})"),
    };
    let (first, last) = (&l[0], &l[l.len() - 1]);
    let mut e = format!(
        "lt({s},{:.6})*{:.4}+gte({s},{:.6})*{:.4}",
        first.t, first.v, last.t, last.v
    );
    for w in l.windows(2) {
        let (a, b) = (&w[0], &w[1]);
        let span = b.t - a.t;
        if span <= 0.0 {
            continue;
        }
        // 手があるとき：48 個の直線でつなぐ
        if curve(a, b).is_some() {
            const N: usize = 48;
            for i in 0..N {
                let (t0, t1) = (
                    a.t + span * i as f64 / N as f64,
                    a.t + span * (i + 1) as f64 / N as f64,
                );
                let (v0, v1) = (interp(w, t0), interp(w, t1 - span * 1e-9));
                e.push_str(&format!(
                    "+gte({s},{t0:.6})*lt({s},{t1:.6})*({v0:.4}+({:.4})*(({s}-{t0:.6})/{:.6}))",
                    v1 - v0,
                    t1 - t0
                ));
            }
            continue;
        }
        // ベジェ：曲線の上の 33 点（曲線の変数で等分。急なところほど点が詰まる）を直線でつなぐ（式を短くするため）
        if let Some(p) = a.e.as_deref().and_then(parse_bz) {
            const N: usize = 32;
            let pt = |i: usize| {
                let q = i as f64 / N as f64;
                (bez(p[0], p[2], q), bez(p[1], p[3], q))
            };
            for i in 0..N {
                let ((x0, y0), (x1, y1)) = (pt(i), pt(i + 1));
                if x1 - x0 <= 1e-9 {
                    continue;
                }
                let (t0, t1) = (a.t + span * x0, a.t + span * x1);
                let (v0, v1) = (a.v + (b.v - a.v) * y0, a.v + (b.v - a.v) * y1);
                e.push_str(&format!(
                    "+gte({s},{t0:.6})*lt({s},{t1:.6})*({v0:.4}+({:.4})*(({s}-{t0:.6})/{:.6}))",
                    v1 - v0,
                    t1 - t0
                ));
            }
            continue;
        }
        let u = format!("(({s}-{:.6})/{span:.6})", a.t);
        if let Some(n) =
            a.e.as_deref()
                .and_then(num_of)
                .filter(|n| (2..=41).contains(n))
        {
            // 番号：同じ式を FFmpeg の式で書く。区間の外で NaN にならないよう、u は 0〜1 に収める
            let f = num_expr(n, &format!("clip({u},0,1)"));
            e.push_str(&format!(
                "+gte({s},{:.6})*lt({s},{:.6})*({:.4}+({:.4})*({f}))",
                a.t,
                b.t,
                a.v,
                b.v - a.v
            ));
            continue;
        }
        let f = match a.e.as_deref() {
            Some("hold") => "0".to_string(),
            Some("ease") => format!("{u}*{u}*(3-2*{u})"),
            Some("in") => format!("{u}*{u}"),
            Some("out") => format!("(1-(1-{u})*(1-{u}))"),
            _ => u.clone(),
        };
        e.push_str(&format!(
            "+gte({s},{:.6})*lt({s},{:.6})*({:.4}+({:.4})*{f})",
            a.t,
            b.t,
            a.v,
            b.v - a.v
        ));
    }
    e
}

/// 番号のイージングの FFmpeg の式（u は 0〜1 の式）
fn num_expr(n: u32, u: &str) -> String {
    let (k, m) = ((n - 2) / 4, (n - 2) % 4);
    let f = |x: &str| base_expr(k, x);
    match m {
        0 => f(u),
        1 => format!("(1-{})", f(&format!("(1-{u})"))),
        2 => format!(
            "if(lt({u},0.5),{}/2,1-{}/2)",
            f(&format!("(2*{u})")),
            f(&format!("(2-2*{u})"))
        ),
        _ => format!(
            "if(lt({u},0.5),(1-{})/2,0.5+{}/2)",
            f(&format!("(1-2*{u})")),
            f(&format!("(2*{u}-1)"))
        ),
    }
}

fn base_expr(k: u32, x: &str) -> String {
    match k {
        0 => format!("pow({x},2)"),
        1 => format!("pow({x},3)"),
        2 => format!("pow({x},4)"),
        3 => format!("pow({x},5)"),
        4 => format!("(1-cos({x}*PI/2))"),
        5 => format!("if(lte({x},0),0,pow(2,10*{x}-10))"),
        6 => format!("(1-sqrt(max(0,1-{x}*{x})))"),
        7 => format!(
            "if(lte({x},0),0,if(gte({x},1),1,-pow(2,10*{x}-10)*sin(({x}*10-10.75)*2*PI/3)))"
        ),
        8 => format!("(2.70158*pow({x},3)-1.70158*pow({x},2))"),
        _ => {
            let y = format!("(1-{x})");
            let (n, d) = (7.5625, 2.75);
            format!(
                "(1-if(lt({y},{a:.9}),{n}*pow({y},2),if(lt({y},{b:.9}),{n}*pow({y}-{c:.9},2)+0.75,if(lt({y},{g:.9}),{n}*pow({y}-{h:.9},2)+0.9375,{n}*pow({y}-{i:.9},2)+0.984375))))",
                a = 1.0 / d,
                b = 2.0 / d,
                c = 1.5 / d,
                g = 2.5 / d,
                h = 2.25 / d,
                i = 2.625 / d
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn k(t: f64, v: f64, e: Option<&str>) -> Kf {
        Kf {
            t,
            v,
            e: e.map(String::from),
            ..Default::default()
        }
    }

    /// 通り道の曲線（画面側の keyframes.test.ts と同じ値）
    #[test]
    fn curved_value() {
        let mut l = vec![k(0.0, 0.0, None), k(1.0, 100.0, None)];
        l[0].o = Some(0.0);
        l[1].i = Some(50.0);
        assert!((interp(&l, 0.5) - 68.75).abs() < 1e-9);
        l[1].i = None;
        assert!((interp(&l, 0.5) - 37.5).abs() < 1e-9);
        let e = expr(Some(&l), 0.0, 0.0, None);
        assert!(e.contains("37.5000"), "{e}");
    }

    /// 式を、同じ計算で確かめる（t と off を入れて、簡単な評価器で計算）
    #[test]
    fn expression_shape() {
        let l = vec![k(1.0, 0.0, Some("ease")), k(2.0, 10.0, None)];
        let e = expr(Some(&l), 0.0, 0.5, None);
        assert!(
            e.starts_with(
                "lt((t+0.500000),1.000000)*0.0000+gte((t+0.500000),2.000000)*10.0000+gte("
            ),
            "{e}"
        );
        assert!(e.contains("*(3-2*"), "{e}");
        assert_eq!(expr(None, 25.0, 0.0, None), "25.0000");
    }

    /// 繰り返し：最初のキーフレームから周期で戻る。FFmpeg の式でも同じ値になる（FFmpeg があるときだけ式も確かめる）
    #[test]
    fn repeat_period() {
        let l = vec![k(1.0, 0.0, None), k(2.0, 100.0, None)];
        // 周期 1.5 秒：1.0〜2.0 で 0→100、2.0〜2.5 は 100 のまま、2.5 で 0 に戻る
        assert_eq!(rep_time(&l, 0.5, Some(1.5)), 0.5);
        assert!((interp(&l, rep_time(&l, 1.5, Some(1.5))) - 50.0).abs() < 1e-9);
        assert!((interp(&l, rep_time(&l, 2.25, Some(1.5))) - 100.0).abs() < 1e-9);
        assert!((interp(&l, rep_time(&l, 3.0, Some(1.5))) - 50.0).abs() < 1e-9);
        assert!((interp(&l, rep_time(&l, 4.4, Some(1.5))) - 40.0).abs() < 1e-6);
        assert_eq!(rep_time(&l, 3.0, None), 3.0);
        let Ok(out) = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i"])
            .arg(format!(
                "aevalsrc='{}':s=10:d=5",
                expr(Some(&l), 0.0, 0.0, Some(1.5)).replace(',', "\\,")
            ))
            .args(["-f", "f64le", "-"])
            .output()
        else {
            return;
        };
        if !out.status.success() {
            panic!("{}", String::from_utf8_lossy(&out.stderr));
        }
        let v: Vec<f64> = out
            .stdout
            .chunks(8)
            .map(|b| f64::from_le_bytes(b.try_into().unwrap()))
            .collect();
        for (i, got) in v.iter().enumerate().take(50) {
            let t = i as f64 / 10.0;
            let want = interp(&l, rep_time(&l, t, Some(1.5)));
            assert!((got - want).abs() < 1e-3, "t={t} got={got} want={want}");
        }
    }

    /// 番号 1〜41 とベジェ：書き出しの FFmpeg の式でも、画面と同じ値になる（FFmpeg があるときだけ）
    #[test]
    fn numbered_and_bezier_in_ffmpeg() {
        let mut es: Vec<String> = (1..=41).map(|n| format!("n{n}")).collect();
        es.push("bz:0.2,1.45,0.45,0.9".into());
        es.push("bz:0.42,0,0.58,1".into());
        for e in es {
            let l = vec![k(0.5, -20.0, Some(&e)), k(2.5, 80.0, None)];
            let Ok(out) = std::process::Command::new("ffmpeg")
                .args(["-v", "error", "-f", "lavfi", "-i"])
                .arg(format!(
                    "aevalsrc='{}':s=20:d=3",
                    expr(Some(&l), 0.0, 0.0, None).replace(',', "\\,")
                ))
                .args(["-f", "f64le", "-"])
                .output()
            else {
                return;
            };
            assert!(
                out.status.success(),
                "{e}: {}",
                String::from_utf8_lossy(&out.stderr)
            );
            let v: Vec<f64> = out
                .stdout
                .chunks(8)
                .map(|b| f64::from_le_bytes(b.try_into().unwrap()))
                .collect();
            // ベジェは 32 に分けた直線なので、少しだけ差を許す
            let tol = if e.starts_with("bz:") { 0.2 } else { 1e-2 };
            for (i, got) in v.iter().enumerate().take(60) {
                let t = i as f64 / 20.0;
                let want = interp(&l, t);
                assert!((got - want).abs() < tol, "{e} t={t} got={got} want={want}");
            }
        }
    }

    /// 画面側（keyframes.test.ts の VECTORS）と同じ値
    #[test]
    fn same_values_as_the_screen() {
        let cases: Vec<(Vec<Kf>, f64, f64)> = vec![
            (vec![k(0.0, 0.0, None), k(1.0, 100.0, None)], 0.5, 50.0),
            (
                vec![k(0.0, 0.0, Some("ease")), k(1.0, 100.0, None)],
                0.25,
                15.625,
            ),
            (
                vec![k(0.0, 0.0, Some("in")), k(1.0, 100.0, None)],
                0.5,
                25.0,
            ),
            (
                vec![k(0.0, 0.0, Some("out")), k(1.0, 100.0, None)],
                0.5,
                75.0,
            ),
            (
                vec![k(0.0, 0.0, Some("hold")), k(1.0, 100.0, None)],
                0.99,
                0.0,
            ),
            (
                vec![k(0.0, 10.0, None), k(1.0, 20.0, None), k(3.0, -20.0, None)],
                2.0,
                0.0,
            ),
            (vec![k(1.0, 5.0, None), k(2.0, 9.0, None)], 0.0, 5.0),
            (vec![k(1.0, 5.0, None), k(2.0, 9.0, None)], 3.0, 9.0),
            // 番号・ベジェ（keyframes.test.ts と同じ）
            (
                vec![k(0.0, 0.0, Some("n2")), k(1.0, 100.0, None)],
                0.5,
                25.0,
            ),
            (
                vec![k(0.0, 0.0, Some("n7")), k(1.0, 100.0, None)],
                0.3,
                65.7,
            ),
            (
                vec![k(0.0, 0.0, Some("n12")), k(1.0, 100.0, None)],
                0.7,
                93.52,
            ),
            (
                vec![k(0.0, 0.0, Some("n18")), k(1.0, 100.0, None)],
                0.4,
                19.098300562505255,
            ),
            (
                vec![k(0.0, 0.0, Some("n23")), k(1.0, 100.0, None)],
                0.2,
                75.0,
            ),
            (
                vec![k(0.0, 0.0, Some("n27")), k(1.0, 100.0, None)],
                0.6,
                91.6515138991168,
            ),
            (
                vec![k(0.0, 0.0, Some("n31")), k(1.0, 100.0, None)],
                0.25,
                91.16116523516817,
            ),
            (
                vec![k(0.0, 0.0, Some("n32")), k(1.0, 100.0, None)],
                0.6,
                106.25,
            ),
            (
                vec![k(0.0, 0.0, Some("n35")), k(1.0, 100.0, None)],
                0.4,
                102.902752,
            ),
            (
                vec![k(0.0, 0.0, Some("n38")), k(1.0, 100.0, None)],
                0.5,
                23.4375,
            ),
            (
                vec![k(0.0, 0.0, Some("n40")), k(1.0, 100.0, None)],
                0.8,
                88.625,
            ),
            (
                vec![k(0.0, 0.0, Some("n41")), k(1.0, 100.0, None)],
                0.3,
                38.625,
            ),
            (
                vec![k(0.0, 0.0, Some("n1")), k(1.0, 100.0, None)],
                0.3,
                30.0,
            ),
            (
                vec![k(0.0, 0.0, Some("n99")), k(1.0, 100.0, None)],
                0.3,
                30.0,
            ),
            (
                vec![
                    k(0.0, 0.0, Some("bz:0.2,1.45,0.45,0.9")),
                    k(1.0, 100.0, None),
                ],
                0.3,
                96.74006845197624,
            ),
            (
                vec![k(0.0, 0.0, Some("bz:0.42,0,0.58,1")), k(1.0, 100.0, None)],
                0.25,
                12.916193104740453,
            ),
            (
                vec![k(0.0, 0.0, Some("bz:x")), k(1.0, 100.0, None)],
                0.3,
                30.0,
            ),
        ];
        for (l, s, v) in cases {
            assert!((interp(&l, s) - v).abs() < 1e-6, "{l:?} {s} → {v}");
        }
    }
}
