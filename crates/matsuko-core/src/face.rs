//! 顔へのエフェクト（段階 4）：YuNet（OpenCV Zoo の face_detection_yunet_2023mar.onnx）で顔を見つけ、番号を付けて追い、
//! 顔の形（楕円）のマスクを作る。マスクのファイルは人物の切り抜き（seg.rs）と同じ形（フレームごとの白黒を並べたもの）。
//!
//! - 入力：BGR の絵を 640×640 の左上に（縦横比を保って）置いたもの。値は 0〜255 のまま、[1, 3, 640, 640]
//! - 出力：ストライド 8・16・32 ごとの cls・obj（確からしさ）、bbox（中心のずれ・大きさの対数）、kps（目・鼻・口の両端）
//! - 特徴点 kps：右目・左目（写っている絵の左・右）、鼻、口の右端・左端の横・縦（割合）
//!
//! 出典とライセンス：前後の計算は、OpenCV Zoo の YuNet のデモ（Apache License 2.0）を参考に書いたもの。
//! YuNet のモデルは MIT（Copyright (c) 2020 Shiqi Yu。apps/editor/licenses/yunet-LICENSE.txt）。

use crate::yolox::{iou, Det};

/// モデルの入力の大きさ
pub const SIZE: usize = 640;
pub const STRIDES: [usize; 3] = [8, 16, 32];

/// 顔：四角（絵の幅・高さに対する割合）と確からしさ
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Face {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub score: f32,
    /// 特徴点：目（2）・鼻・口の両端の横・縦（割合）
    pub kps: [f32; 10],
}

/// BGR（w×h、640×640 の中に収まる大きさ）→ モデルの入力。足りないところは 0
pub fn prep(bgr: &[u8], w: usize, h: usize) -> Vec<f32> {
    let n = SIZE * SIZE;
    let mut x = vec![0f32; 3 * n];
    for yy in 0..h.min(SIZE) {
        for xx in 0..w.min(SIZE) {
            let s = (yy * w + xx) * 3;
            let d = yy * SIZE + xx;
            x[d] = bgr[s] as f32;
            x[n + d] = bgr[s + 1] as f32;
            x[2 * n + d] = bgr[s + 2] as f32;
        }
    }
    x
}

/// ストライドごとの出力：cls・obj・bbox・kps
pub type Level<'a> = (&'a [f32], &'a [f32], &'a [f32], &'a [f32]);

/// 出力（ストライドごとの cls・obj・bbox・kps）→ 顔（w×h は入力に置いた絵の大きさ。割合にする）
pub fn decode(outs: &[Level; 3], w: usize, h: usize, conf: f32) -> Vec<Face> {
    let mut v = vec![];
    let mut kp: Vec<[f32; 10]> = vec![];
    for (si, st) in STRIDES.iter().enumerate() {
        let (cls, obj, bb, kps) = outs[si];
        let cols = SIZE / st;
        let s = *st as f32;
        for i in 0..cls.len().min(obj.len()) {
            let sc = (cls[i].clamp(0.0, 1.0) * obj[i].clamp(0.0, 1.0)).sqrt();
            if sc < conf {
                continue;
            }
            let (r, c) = ((i / cols) as f32, (i % cols) as f32);
            let cx = (c + bb[i * 4]) * s;
            let cy = (r + bb[i * 4 + 1]) * s;
            let fw = bb[i * 4 + 2].exp() * s;
            let fh = bb[i * 4 + 3].exp() * s;
            let mut k = [0f32; 10];
            for j in 0..5 {
                k[2 * j] = (kps.get(i * 10 + 2 * j).copied().unwrap_or(0.0) + c) * s / w as f32;
                k[2 * j + 1] =
                    (kps.get(i * 10 + 2 * j + 1).copied().unwrap_or(0.0) + r) * s / h as f32;
            }
            // 特徴点は、何番目の候補かを cls に入れて、あとで引く
            kp.push(k);
            v.push(Det {
                x: cx - fw / 2.0,
                y: cy - fh / 2.0,
                w: fw,
                h: fh,
                score: sc,
                cls: kp.len() - 1,
            });
        }
    }
    // 重なりは種類ごとに見るので、比べるときは種類をそろえる
    let mut keep: Vec<Det> = vec![];
    let mut all = v;
    all.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    for d in all {
        let z = Det { cls: 0, ..d };
        if keep.iter().all(|k| iou(&Det { cls: 0, ..*k }, &z) <= 0.3) {
            keep.push(d);
        }
    }
    keep.into_iter()
        .map(|d| Face {
            x: d.x / w as f32,
            y: d.y / h as f32,
            w: d.w / w as f32,
            h: d.h / h as f32,
            score: d.score,
            kps: kp[d.cls],
        })
        .collect()
}

fn det(f: &Face) -> Det {
    Det {
        x: f.x,
        y: f.y,
        w: f.w,
        h: f.h,
        score: f.score,
        cls: 0,
    }
}

/// 番号を付けて追う：前のフレームまでに見つけた顔と重なりがいちばん大きいものに、同じ番号を付ける。
/// 見失っても 1 秒（keep フレーム）までは、その番号を覚えておく
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Tracker {
    next: u32,
    /// 番号・最後の四角・見失っているフレームの数
    live: Vec<(u32, Face, usize)>,
    keep: usize,
}

impl Tracker {
    pub fn new(keep: usize) -> Self {
        Self {
            next: 1,
            live: vec![],
            keep,
        }
    }
    pub fn step(&mut self, faces: &[Face]) -> Vec<(u32, Face)> {
        // 重なりの大きい組から決める
        let mut pairs: Vec<(f32, usize, usize)> = vec![];
        for (i, f) in faces.iter().enumerate() {
            for (j, l) in self.live.iter().enumerate() {
                let o = iou(&det(f), &det(&l.1));
                // 動きが速いときのため、中心が近ければ重なりが小さくてもよい
                let dx = (f.x + f.w / 2.0) - (l.1.x + l.1.w / 2.0);
                let dy = (f.y + f.h / 2.0) - (l.1.y + l.1.h / 2.0);
                let near = (dx * dx + dy * dy).sqrt() < l.1.w.max(l.1.h);
                if o > 0.2 || near {
                    pairs.push((o + if near { 0.01 } else { 0.0 }, i, j));
                }
            }
        }
        pairs.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
        let mut fi = vec![None; faces.len()];
        let mut used = vec![false; self.live.len()];
        for (_, i, j) in pairs {
            if fi[i].is_none() && !used[j] {
                fi[i] = Some(j);
                used[j] = true;
            }
        }
        let mut out = vec![];
        for (i, f) in faces.iter().enumerate() {
            match fi[i] {
                Some(j) => {
                    self.live[j].1 = *f;
                    self.live[j].2 = 0;
                    out.push((self.live[j].0, *f));
                }
                None => {
                    let id = self.next;
                    self.next += 1;
                    self.live.push((id, *f, 0));
                    used.push(true);
                    out.push((id, *f));
                }
            }
        }
        for (j, l) in self.live.iter_mut().enumerate() {
            if !used.get(j).copied().unwrap_or(true) {
                l.2 += 1;
            }
        }
        let keep = self.keep;
        self.live.retain(|l| l.2 <= keep);
        out
    }
}

/// 顔のマスク（mw×mh の白黒）：顔の四角を、頭全体が入るよう少し広げた楕円。縁は少しぼかす
pub fn mask(faces: &[Face], mw: usize, mh: usize) -> Vec<u8> {
    let mut m = vec![0u8; mw * mh];
    for f in faces {
        // 顔の四角（目〜あご）から、頭（髪・耳）まで広げる
        let cx = (f.x + f.w / 2.0) * mw as f32;
        let cy = (f.y + f.h * 0.42) * mh as f32;
        let rx = (f.w * 0.75) * mw as f32;
        let ry = (f.h * 0.78) * mh as f32;
        if rx < 0.5 || ry < 0.5 {
            continue;
        }
        // 縁のぼかし（マスクの画素）
        let fe = (rx.min(ry) * 0.18).max(1.0);
        let x0 = ((cx - rx - fe).floor().max(0.0)) as usize;
        let x1 = ((cx + rx + fe).ceil().min(mw as f32)) as usize;
        let y0 = ((cy - ry - fe).floor().max(0.0)) as usize;
        let y1 = ((cy + ry + fe).ceil().min(mh as f32)) as usize;
        for y in y0..y1 {
            for x in x0..x1 {
                let dx = (x as f32 + 0.5 - cx) / rx;
                let dy = (y as f32 + 0.5 - cy) / ry;
                // 楕円の縁からの距離（おおよそ、画素）
                let d = ((dx * dx + dy * dy).sqrt() - 1.0) * rx.min(ry);
                let a = (0.5 - d / fe).clamp(0.0, 1.0);
                let v = (a * 255.0).round() as u8;
                let p = &mut m[y * mw + x];
                if v > *p {
                    *p = v;
                }
            }
        }
    }
    m
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_finds_one_face() {
        // ストライド 32 の 1 マス（行 3・列 5）だけ確か。中心のずれ 0.5、大きさ exp(0)=1 マス
        let n8 = (SIZE / 8).pow(2);
        let n16 = (SIZE / 16).pow(2);
        let n32 = (SIZE / 32).pow(2);
        let z8 = vec![0f32; n8];
        let b8 = vec![0f32; n8 * 4];
        let k8 = vec![0f32; n8 * 10];
        let k16 = vec![0f32; n16 * 10];
        let mut k32 = vec![0f32; n32 * 10];
        let z16 = vec![0f32; n16];
        let b16 = vec![0f32; n16 * 4];
        let mut c32 = vec![0f32; n32];
        let mut b32 = vec![0f32; n32 * 4];
        let i = 3 * 20 + 5;
        c32[i] = 1.0;
        b32[i * 4] = 0.5;
        b32[i * 4 + 1] = 0.5;
        // 鼻（3 つ目の点）：マスの左上から (0.25, 0.75)
        k32[i * 10 + 4] = 0.25;
        k32[i * 10 + 5] = 0.75;
        let f = decode(
            &[
                (&z8, &z8, &b8, &k8),
                (&z16, &z16, &b16, &k16),
                (&c32, &c32, &b32, &k32),
            ],
            640,
            320,
            0.6,
        );
        assert_eq!(f.len(), 1);
        // 中心 (5.5×32, 3.5×32) = (176, 112)、大きさ 32
        assert!((f[0].x - 160.0 / 640.0).abs() < 1e-4, "{f:?}");
        assert!((f[0].y - 96.0 / 320.0).abs() < 1e-4);
        assert!((f[0].w - 32.0 / 640.0).abs() < 1e-4);
        assert!(
            (f[0].kps[4] - 5.25 * 32.0 / 640.0).abs() < 1e-4,
            "{:?}",
            f[0].kps
        );
        assert!((f[0].kps[5] - 3.75 * 32.0 / 320.0).abs() < 1e-4);
    }

    #[test]
    fn tracker_keeps_ids() {
        let f = |x: f32| Face {
            x,
            y: 0.4,
            w: 0.1,
            h: 0.1,
            score: 0.9,
            kps: [0.0; 10],
        };
        let mut t = Tracker::new(3);
        let a = t.step(&[f(0.1), f(0.6)]);
        assert_eq!(a.iter().map(|q| q.0).collect::<Vec<_>>(), vec![1, 2]);
        // 少し動いて、並びが入れ替わっても同じ番号
        let b = t.step(&[f(0.62), f(0.12)]);
        assert_eq!(b.iter().map(|q| q.0).collect::<Vec<_>>(), vec![2, 1]);
        // 1 人が見えなくなり、また出てくる
        let c = t.step(&[f(0.14)]);
        assert_eq!(c[0].0, 1);
        let d = t.step(&[f(0.15), f(0.63)]);
        assert_eq!(d.iter().map(|q| q.0).collect::<Vec<_>>(), vec![1, 2]);
        // 新しい顔は新しい番号
        let e = t.step(&[f(0.15), f(0.63), f(0.85)]);
        assert_eq!(e[2].0, 3);
    }

    #[test]
    fn mask_covers_the_head() {
        let m = mask(
            &[Face {
                x: 0.4,
                y: 0.3,
                w: 0.2,
                h: 0.3,
                score: 1.0,
                kps: [0.0; 10],
            }],
            100,
            100,
        );
        assert_eq!(m[45 * 100 + 50], 255, "顔の中心");
        assert_eq!(m[5 * 100 + 5], 0, "外");
        assert_eq!(m[95 * 100 + 50], 0, "下の外");
    }
}
