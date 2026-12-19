//! 物体を見つける（YOLOX。Megvii の公式の ONNX：yolox_nano・yolox_tiny は 416×416、yolox_s は 640×640）の前後の計算。
//! モデルの実行（ONNX Runtime）はアプリ側（src-tauri の ai.rs）
//!
//! - 入力：BGR の 0〜255 をそのまま（平均・標準偏差で割らない）。縦横の比を保って縮め、右下を 114 で埋める（letterbox）
//! - 出力：(格子の数, 85)。中心のずれ・大きさの対数・物らしさ・80 種類の確からしさ。格子（8・16・32 画素ごと）に戻して四角にする
//! - 同じ種類で重なった四角は、確からしいほうだけ残す（NMS）
//!
//! 出典とライセンス：前後の計算は、YOLOX（Megvii。Apache License 2.0）の ONNX のデモを参考に書いたもの。

/// 見つけたもの：左上 x, y と幅・高さ（元の絵の画素）、確からしさ、種類（COCO の番号）
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Det {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub score: f32,
    pub cls: usize,
}

/// COCO の 80 種類の名前
pub const NAMES: [&str; 80] = [
    "人",
    "自転車",
    "車",
    "バイク",
    "飛行機",
    "バス",
    "電車",
    "トラック",
    "船",
    "信号機",
    "消火栓",
    "止まれの標識",
    "パーキングメーター",
    "ベンチ",
    "鳥",
    "猫",
    "犬",
    "馬",
    "羊",
    "牛",
    "象",
    "熊",
    "シマウマ",
    "キリン",
    "リュック",
    "傘",
    "ハンドバッグ",
    "ネクタイ",
    "スーツケース",
    "フリスビー",
    "スキー板",
    "スノーボード",
    "ボール",
    "凧",
    "バット",
    "グローブ",
    "スケートボード",
    "サーフボード",
    "ラケット",
    "瓶",
    "ワイングラス",
    "カップ",
    "フォーク",
    "ナイフ",
    "スプーン",
    "ボウル",
    "バナナ",
    "りんご",
    "サンドイッチ",
    "オレンジ",
    "ブロッコリー",
    "にんじん",
    "ホットドッグ",
    "ピザ",
    "ドーナツ",
    "ケーキ",
    "椅子",
    "ソファ",
    "鉢植え",
    "ベッド",
    "テーブル",
    "トイレ",
    "テレビ",
    "ノートパソコン",
    "マウス",
    "リモコン",
    "キーボード",
    "携帯電話",
    "電子レンジ",
    "オーブン",
    "トースター",
    "流し台",
    "冷蔵庫",
    "本",
    "時計",
    "花瓶",
    "はさみ",
    "ぬいぐるみ",
    "ドライヤー",
    "歯ブラシ",
];

/// letterbox：縮める倍率を返す（元の画素 × 倍率 = 入力の画素）
pub fn letterbox(bgr: &[u8], w: usize, h: usize, size: usize) -> (Vec<f32>, f32) {
    let r = (size as f32 / h as f32).min(size as f32 / w as f32);
    let (nw, nh) = ((w as f32 * r) as usize, (h as f32 * r) as usize);
    let mut out = vec![114f32; 3 * size * size];
    let sx = w as f32 / nw.max(1) as f32;
    let sy = h as f32 / nh.max(1) as f32;
    let px = |x: usize, y: usize, c: usize| bgr[(y * w + x) * 3 + c] as f32;
    for oy in 0..nh {
        let fy = ((oy as f32 + 0.5) * sy - 0.5).max(0.0);
        let (y0, wy) = (fy.floor() as usize, fy - fy.floor());
        let (y0, y1) = (y0.min(h - 1), (y0 + 1).min(h - 1));
        for ox in 0..nw {
            let fx = ((ox as f32 + 0.5) * sx - 0.5).max(0.0);
            let (x0, wx) = (fx.floor() as usize, fx - fx.floor());
            let (x0, x1) = (x0.min(w - 1), (x0 + 1).min(w - 1));
            for c in 0..3 {
                let v = (px(x0, y0, c) * (1.0 - wx) + px(x1, y0, c) * wx) * (1.0 - wy)
                    + (px(x0, y1, c) * (1.0 - wx) + px(x1, y1, c) * wx) * wy;
                out[c * size * size + oy * size + ox] = v;
            }
        }
    }
    (out, r)
}

/// 出力（行 = 格子、85 列）から、元の絵の四角にする。conf より確からしいものを、種類ごとに NMS して返す（確からしい順）
pub fn decode(out: &[f32], size: usize, r: f32, conf: f32) -> Vec<Det> {
    let mut v = vec![];
    let mut row = 0usize;
    for st in [8usize, 16, 32] {
        let n = size / st;
        for gy in 0..n {
            for gx in 0..n {
                let o = &out[row * 85..row * 85 + 85];
                row += 1;
                let (mut best, mut cls) = (0f32, 0usize);
                for (k, s) in o[5..].iter().enumerate() {
                    if *s > best {
                        best = *s;
                        cls = k;
                    }
                }
                let score = o[4] * best;
                if score < conf {
                    continue;
                }
                let cx = (o[0] + gx as f32) * st as f32;
                let cy = (o[1] + gy as f32) * st as f32;
                let bw = o[2].exp() * st as f32;
                let bh = o[3].exp() * st as f32;
                v.push(Det {
                    x: (cx - bw / 2.0) / r,
                    y: (cy - bh / 2.0) / r,
                    w: bw / r,
                    h: bh / r,
                    score,
                    cls,
                });
            }
        }
    }
    nms(v, 0.45)
}

pub fn iou(a: &Det, b: &Det) -> f32 {
    let (x1, y1) = (a.x.max(b.x), a.y.max(b.y));
    let (x2, y2) = ((a.x + a.w).min(b.x + b.w), (a.y + a.h).min(b.y + b.h));
    let i = (x2 - x1).max(0.0) * (y2 - y1).max(0.0);
    let u = a.w * a.h + b.w * b.h - i;
    if u <= 0.0 {
        0.0
    } else {
        i / u
    }
}

/// 種類ごとに、重なりが th より大きいものは確からしいほうだけ残す
pub fn nms(mut v: Vec<Det>, th: f32) -> Vec<Det> {
    v.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut keep: Vec<Det> = vec![];
    for d in v {
        if keep.iter().all(|k| k.cls != d.cls || iou(k, &d) <= th) {
            keep.push(d);
        }
    }
    keep
}

/// 追っているもの（前の四角と、1 フレームの動き）に合う、同じ種類のものを選ぶ。
/// 動きを足した見込みの四角といちばん重なるもの。重ならなければ、中心が近いもの（四角の大きさの 1.5 倍まで）
pub fn pick(dets: &[Det], prev: &Det, vel: (f32, f32)) -> Option<Det> {
    let pred = Det {
        x: prev.x + vel.0,
        y: prev.y + vel.1,
        ..*prev
    };
    let same: Vec<&Det> = dets.iter().filter(|d| d.cls == prev.cls).collect();
    if let Some(d) = same
        .iter()
        .map(|d| (iou(d, &pred), *d))
        .filter(|(o, _)| *o > 0.05)
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap())
    {
        return Some(*d.1);
    }
    let (pcx, pcy) = (pred.x + pred.w / 2.0, pred.y + pred.h / 2.0);
    let lim = pred.w.max(pred.h) * 1.5;
    same.iter()
        .map(|d| ((d.x + d.w / 2.0 - pcx).hypot(d.y + d.h / 2.0 - pcy), *d))
        .filter(|(dist, _)| *dist < lim)
        .min_by(|a, b| a.0.partial_cmp(&b.0).unwrap())
        .map(|(_, d)| *d)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 出力の 1 行を作り、元の絵の四角に戻るか（倍率 0.5、格子 8 画素の (3, 2)）
    #[test]
    fn decodes_grid_and_scale() {
        let size = 32; // 8 画素ごと 4×4、16 画素ごと 2×2、32 画素ごと 1×1
        let rows = 16 + 4 + 1;
        let mut out = vec![0f32; rows * 85];
        let k = 2 * 4 + 3; // (gx 3, gy 2)
        out[k * 85] = 0.5;
        out[k * 85 + 1] = 0.5;
        out[k * 85 + 2] = (2.0f32).ln(); // 幅 16
        out[k * 85 + 3] = (1.0f32).ln(); // 高さ 8
        out[k * 85 + 4] = 0.9;
        out[k * 85 + 5 + 7] = 0.8; // トラック
        let d = decode(&out, size, 0.5, 0.3);
        assert_eq!(d.len(), 1);
        let d = d[0];
        // 中心 (3.5×8, 2.5×8) = (28, 20)、大きさ 16×8 → 元の絵では 2 倍
        assert_eq!(d.cls, 7);
        assert!(
            (d.x - (28.0 - 8.0) * 2.0).abs() < 1e-3 && (d.y - (20.0 - 4.0) * 2.0).abs() < 1e-3,
            "{d:?}"
        );
        assert!((d.w - 32.0).abs() < 1e-3 && (d.h - 16.0).abs() < 1e-3);
        assert!((d.score - 0.72).abs() < 1e-4);
    }

    #[test]
    fn nms_keeps_best_per_class_and_pick_follows() {
        let a = Det {
            x: 0.0,
            y: 0.0,
            w: 10.0,
            h: 10.0,
            score: 0.9,
            cls: 0,
        };
        let b = Det {
            x: 1.0,
            y: 1.0,
            w: 10.0,
            h: 10.0,
            score: 0.8,
            cls: 0,
        };
        let c = Det {
            x: 1.0,
            y: 1.0,
            w: 10.0,
            h: 10.0,
            score: 0.7,
            cls: 2,
        };
        let k = nms(vec![b, a, c], 0.45);
        assert_eq!(k, vec![a, c]);
        // 右へ 5 動いている人：見込みの所の人を選ぶ（車は選ばない）
        let p1 = Det {
            x: 20.0,
            y: 0.0,
            ..a
        };
        let far = Det {
            x: 200.0,
            y: 0.0,
            ..a
        };
        assert_eq!(
            pick(&[c, far, p1], &Det { x: 15.0, ..a }, (5.0, 0.0)),
            Some(p1)
        );
        assert_eq!(pick(&[far], &a, (0.0, 0.0)), None);
    }
}
