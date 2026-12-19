//! 人物の切り抜き（段階 3）：PP-HumanSeg（OpenCV Zoo の human_segmentation_pphumanseg_2023mar.onnx）の前処理と後処理。
//!
//! - 入力：絵を 192×192 に縮めた RGB を (x/255 - 0.5) / 0.5 にした [1, 3, 192, 192]
//! - 出力：[1, 2, 192, 192] の確からしさ（1 番目の面が人物）
//! - マスク：人物らしさを 0〜255 にした 192×192 の白黒。前のフレームと少しならして、ちらつきを抑える
//! - マスクのファイル：フレームごとの 192×192 の白黒を、そのまま並べたもの（FFmpeg の rawvideo・gray で読める）
//!
//! 出典とライセンス：前後の計算は、OpenCV Zoo の PP-HumanSeg のデモ（Apache License 2.0）を参考に書いたもの。

/// モデルの入力・マスクの大きさ（正方形。元の絵の縦横に引き伸ばして使う）
pub const SIZE: usize = 192;

/// RGB（SIZE×SIZE）→ モデルの入力（CHW、-1〜1）
pub fn prep(rgb: &[u8]) -> Vec<f32> {
    let n = SIZE * SIZE;
    let mut x = vec![0f32; 3 * n];
    for i in 0..n {
        for c in 0..3 {
            x[c * n + i] = rgb[i * 3 + c] as f32 / 127.5 - 1.0;
        }
    }
    x
}

/// モデルの出力（[2, SIZE, SIZE]）→ マスク（0〜255）。prev があれば、前のフレームとならす（今のフレームを keep の割合）
pub fn to_mask(out: &[f32], prev: Option<&[u8]>, keep: f32) -> Vec<u8> {
    let n = SIZE * SIZE;
    let p = &out[n..2 * n];
    p.iter()
        .enumerate()
        .map(|(i, &v)| {
            let mut m = v.clamp(0.0, 1.0) * 255.0;
            if let Some(q) = prev {
                m = keep * m + (1.0 - keep) * q[i] as f32;
            }
            m.round() as u8
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prep_is_planar_and_centered() {
        let mut rgb = vec![0u8; SIZE * SIZE * 3];
        rgb[0] = 255;
        rgb[1] = 0;
        rgb[2] = 128;
        let x = prep(&rgb);
        let n = SIZE * SIZE;
        assert_eq!(x.len(), 3 * n);
        assert!((x[0] - 1.0).abs() < 1e-6);
        assert!((x[n] + 1.0).abs() < 1e-6);
        assert!(x[2 * n].abs() < 0.01);
    }

    #[test]
    fn mask_uses_person_plane_and_smooths() {
        let n = SIZE * SIZE;
        let mut out = vec![0f32; 2 * n];
        out[n] = 1.0;
        let m = to_mask(&out, None, 0.7);
        assert_eq!(m[0], 255);
        assert_eq!(m[1], 0);
        let prev = vec![100u8; n];
        let m2 = to_mask(&out, Some(&prev), 0.5);
        assert_eq!(m2[0], 178);
        assert_eq!(m2[1], 50);
    }
}
