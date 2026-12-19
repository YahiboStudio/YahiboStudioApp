//! OpenCV の ViT トラッカー（opencv_zoo の object_tracking_vittrack_2023sep.onnx）の前後の計算。
//! OpenCV の modules/video/src/tracking/tracker_vit.cpp と同じ。モデルの実行（ONNX Runtime）はアプリ側（src-tauri の ai.rs）
//!
//! - 絵は BGR（OpenCV と同じ並び。平均・標準偏差もその並びで引く）
//! - 最初：四角の √(幅×高さ)×2 の正方形を切り出して 128×128 にしたもの（template）
//! - 次から：前の四角の √(幅×高さ)×4 の正方形を 256×256 にしたもの（search）。出力の 16×16 の確からしさ（ハン窓を掛ける）の
//!   いちばん高い所と、そこの位置のずれ・大きさから、新しい四角を出す
//!
//! 出典とライセンス：この計算は OpenCV の modules/video/src/tracking/tracker_vit.cpp（Author: PengyuLiu）を Rust に移したものです。
//! OpenCV は Apache License 2.0（https://opencv.org/license.html）。著作権表示は apps/editor/licenses/opencv-COPYRIGHT.txt。
//! 変更点：C++ から Rust に書き換え、OpenCV の関数（resize・hann 窓など）を同じ計算の自前の関数にした。

/// 確からしさがこれより低ければ見失ったとする（OpenCV と同じ）
pub const SCORE_MIN: f32 = 0.20;
pub const TEMPLATE: usize = 128;
pub const SEARCH: usize = 256;
const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const STD: [f32; 3] = [0.229, 0.224, 0.225];

/// 四角（画素。左上 x, y と幅・高さ。OpenCV の Rect と同じく整数）
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
}

/// 四角のまわり（√(幅×高さ)×factor の正方形）を切り出し（外は黒）、size×size に縮めて、
/// 平均を引き標準偏差で割った CHW の並び（1×3×size×size）にする。切り出した正方形の一辺を返す
pub fn crop(bgr: &[u8], w: usize, h: usize, b: Rect, factor: f64, size: usize) -> (Vec<f32>, i64) {
    let cs = ((b.w as f64 * b.h as f64).sqrt() * factor).ceil().max(1.0) as i64;
    let x1 = b.x + (b.w - cs) / 2;
    let y1 = b.y + (b.h - cs) / 2;
    // 切り出した正方形の画素（外は 0）
    let px = |x: i64, y: i64, c: usize| -> f32 {
        let (gx, gy) = (x1 + x, y1 + y);
        if gx < 0 || gy < 0 || gx >= w as i64 || gy >= h as i64 {
            0.0
        } else {
            bgr[(gy as usize * w + gx as usize) * 3 + c] as f32
        }
    };
    // OpenCV の resize（INTER_LINEAR）：出力の画素の中心を入力に戻して、双線形で補う
    let sc = cs as f64 / size as f64;
    let mut out = vec![0f32; 3 * size * size];
    for oy in 0..size {
        let fy = ((oy as f64 + 0.5) * sc - 0.5).max(0.0);
        let (y0, wy) = (fy.floor() as i64, (fy - fy.floor()) as f32);
        let y1i = (y0 + 1).min(cs - 1);
        let y0 = y0.min(cs - 1);
        for ox in 0..size {
            let fx = ((ox as f64 + 0.5) * sc - 0.5).max(0.0);
            let (x0, wx) = (fx.floor() as i64, (fx - fx.floor()) as f32);
            let x1i = (x0 + 1).min(cs - 1);
            let x0 = x0.min(cs - 1);
            for c in 0..3 {
                let v = (px(x0, y0, c) * (1.0 - wx) + px(x1i, y0, c) * wx) * (1.0 - wy)
                    + (px(x0, y1i, c) * (1.0 - wx) + px(x1i, y1i, c) * wx) * wy;
                out[c * size * size + oy * size + ox] = (v - MEAN[c] * 255.0) / (STD[c] * 255.0);
            }
        }
    }
    (out, cs)
}

/// 16×16 のハン窓（OpenCV の hann2d(16, centered = true)）
pub fn hann16() -> Vec<f32> {
    let n = 16;
    let h1: Vec<f32> = (0..n)
        .map(|i| {
            0.5 * (1.0 - (2.0 * std::f32::consts::PI / (n as f32 + 1.0) * (i as f32 + 1.0)).cos())
        })
        .collect();
    let mut v = vec![0f32; n * n];
    for y in 0..n {
        for x in 0..n {
            v[y * n + x] = h1[y] * h1[x];
        }
    }
    v
}

/// モデルの出力（conf 16×16、size 2×16×16、offset 2×16×16）から、新しい四角と確からしさを出す。
/// 見失ったら None（確からしさは返す）
#[allow(clippy::too_many_arguments)]
pub fn update(
    last: Rect,
    cs: i64,
    conf: &[f32],
    size: &[f32],
    off: &[f32],
    hann: &[f32],
    img_w: usize,
    img_h: usize,
) -> (Option<Rect>, f32) {
    let (mut best, mut bi) = (f32::MIN, 0usize);
    for i in 0..256 {
        let v = conf[i] * hann[i];
        if v > best {
            best = v;
            bi = i;
        }
    }
    if best < SCORE_MIN {
        return (None, best);
    }
    let (mx, my) = ((bi % 16) as f32, (bi / 16) as f32);
    let cx = (mx + off[bi]) / 16.0;
    let cy = (my + off[256 + bi]) / 16.0;
    let (bw, bh) = (size[bi], size[256 + bi]);
    // updateLastRect
    let x0 = last.x + (last.w - cs) / 2;
    let y0 = last.y + (last.h - cs) / 2;
    let (x1, y1) = (cx - bw / 2.0, cy - bh / 2.0);
    let mut r = Rect {
        x: (x1 * cs as f32 + x0 as f32).floor() as i64,
        y: (y1 * cs as f32 + y0 as f32).floor() as i64,
        w: (bw * cs as f32).floor() as i64,
        h: (bh * cs as f32).floor() as i64,
    };
    // clipRect(rect, size, 10)
    let (iw, ih) = (img_w as i64, img_h as i64);
    let (mxm, mym) = (10.min(iw), 10.min(ih));
    let xa = r.x.max(0).min(iw - mxm);
    let ya = r.y.max(0).min(ih - mym);
    let xb = (r.x + r.w).max(mxm).min(iw);
    let yb = (r.y + r.h).max(mym).min(ih);
    r = Rect {
        x: xa,
        y: ya,
        w: mxm.max(xb - xa),
        h: mym.max(yb - ya),
    };
    (Some(r), best)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 切り出し：真ん中の色は平均・標準偏差で直した値、外は黒（0 を直した値）
    #[test]
    fn crop_pads_and_normalizes() {
        let (w, h) = (40usize, 30usize);
        let mut f = vec![0u8; w * h * 3];
        for p in f.chunks_mut(3) {
            p.copy_from_slice(&[255, 128, 0]);
        }
        let (t, cs) = crop(
            &f,
            w,
            h,
            Rect {
                x: 30,
                y: 20,
                w: 8,
                h: 8,
            },
            2.0,
            16,
        );
        assert_eq!(cs, 16);
        let n = 16 * 16;
        let at = |c: usize, x: usize, y: usize| t[c * n + y * 16 + x];
        assert!((at(0, 4, 4) - (255.0 - 0.485 * 255.0) / (0.229 * 255.0)).abs() < 1e-3);
        assert!(
            (at(0, 15, 15) - (0.0 - 0.485 * 255.0) / (0.229 * 255.0)).abs() < 1e-3,
            "外は黒"
        );
    }

    /// 出力から四角：真ん中（8, 8）で、ずれ 0・大きさ 1/4 なら、切り出しの中心に一辺の 1/4 の四角
    #[test]
    fn update_maps_back_to_image() {
        let mut conf = vec![0f32; 256];
        conf[8 * 16 + 8] = 0.9;
        let size = vec![0.25f32; 512];
        let off = vec![0f32; 512];
        let last = Rect {
            x: 100,
            y: 100,
            w: 20,
            h: 20,
        };
        let (r, s) = update(last, 80, &conf, &size, &off, &hann16(), 640, 360);
        let r = r.unwrap();
        assert!(s > 0.2);
        // x0 = 100 + (20-80)/2 = 70；中心 8/16×80 + 70 = 110
        assert_eq!((r.x, r.y, r.w, r.h), (100, 100, 20, 20));
    }
}
