//! DVD（DVD-Video）の書き出し：FFmpeg が作った DVD の形の映像（.vob）から、VIDEO_TS の入った ISO ファイルを作る。
//!
//! 流れ：[`vob::scan`] で映像のかたまり（VOBU）を調べる → [`ifo`] で再生の情報（IFO）を作る →
//! [`write_iso`] で、案内の情報（NAV パック）を埋めながら ISO に書く。
//! 作るのは、1 タイトル・AC-3 の音声 1 本の形だけ。映像は NTSC か PAL。
//! メニュー（[`menu`]）を付けると、入れたときと終わったときにメニューを表示する。
//! 16:9 は、横長の絵を 720 画素の幅に縮めて入れ、再生するときに広げる形（アナモルフィック）で入れる。

pub mod ifo;
pub mod iso;
pub mod menu;
pub mod vob;

use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use crate::run::run_one;

/// DVD の 1 セクター
pub const SECTOR: usize = 2048;
/// 片面 1 層（DVD-R）に入るセクター数
pub const CAPACITY: u64 = 2_298_496;
/// 1 つの VOB ファイルの最大のセクター数（1 GB 未満）
const VOB_MAX: u64 = 524_272;
const TOO_LONG: &str = "DVD（片面 1 層）に入りきらない長さです";
/// 音声（AC-3）のビットレート
pub const AUDIO_BITRATE: u64 = 224_000;
/// 映像のビットレートの範囲
const V_MAX: u64 = 7_500_000;
const V_MIN: u64 = 2_500_000;

/// テレビの方式
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Standard {
    /// 720×480・29.97 fps（日本・北米など）
    #[default]
    Ntsc,
    /// 720×576・25 fps（ヨーロッパなど）
    Pal,
}

impl Standard {
    /// 1 フレームの長さ（90 kHz）
    pub(crate) fn frame(self) -> u64 {
        match self {
            Self::Ntsc => 3003,
            Self::Pal => 3600,
        }
    }
    /// 時刻の表記で 1 秒にするフレームの数
    fn rate(self) -> u64 {
        match self {
            Self::Ntsc => 30,
            Self::Pal => 25,
        }
    }
    /// フレームの数を DVD の時刻（BCD の 時・分・秒・フレーム。上の 2 ビットはフレームレートの印）にする
    pub(crate) fn time(self, frames: u64) -> u32 {
        let bcd = |v: u64| ((v / 10) * 16 + v % 10) as u32;
        let s = frames / self.rate();
        let mark = if self == Self::Pal { 0x40 } else { 0xc0 };
        bcd(s / 3600 % 100) << 24
            | bcd(s / 60 % 60) << 16
            | bcd(s % 60) << 8
            | bcd(frames % self.rate())
            | mark
    }
}

/// 長さ（秒）から、ディスクに収まる映像のビットレートを決める。長すぎて入らないときは None
pub fn video_bitrate(seconds: f64) -> Option<u64> {
    if seconds <= 0.0 {
        return Some(V_MAX);
    }
    // パックのヘッダーなどの分と、ビットレートのぶれの分を空けておく
    let bits = (CAPACITY * SECTOR as u64 * 8) as f64 * 0.94;
    let v = bits / seconds - AUDIO_BITRATE as f64;
    (v >= V_MIN as f64).then(|| (v as u64).min(V_MAX))
}

/// 映像（途中のファイル）と音から、DVD の形の .vob を作る FFmpeg の引数。`pcm` は 48 kHz・ステレオの f32le
pub fn encode_args(video: &Path, pcm: &Path, out: &Path, disc: &Disc, bitrate: u64) -> Vec<String> {
    let p = |x: &Path| x.to_string_lossy().to_string();
    let mut a: Vec<String> = ["-hide_banner", "-nostdin", "-y", "-v", "error", "-nostats"]
        .map(String::from)
        .to_vec();
    a.extend(["-progress", "pipe:1", "-i"].map(String::from));
    a.push(p(video));
    a.extend(["-f", "f32le", "-ar", "48000", "-ac", "2", "-i"].map(String::from));
    a.push(p(pcm));
    a.extend(["-map", "0:v:0", "-map", "1:a:0", "-vf"].map(String::from));
    let pal = disc.standard == Standard::Pal;
    let (h, target, gop) = if pal {
        (576, "pal-dvd", "12")
    } else {
        (480, "ntsc-dvd", "15")
    };
    // DVD の画素は正方形ではないので、絵を枠いっぱいに縮め（16:9 は横に圧縮される）、-aspect で元の比率を書く。
    // 色は、HD の決まり（BT.709）から SD の決まり（BT.601）に直す
    a.push(format!(
        "scale=720:{h}:flags=lanczos:in_color_matrix=bt709:out_color_matrix=bt601,setsar=1,format=yuv420p"
    ));
    a.extend(["-target", target, "-aspect"].map(String::from));
    a.push(if disc.wide { "16:9" } else { "4:3" }.into());
    a.extend(["-g", gop, "-bf", "2", "-b:v"].map(String::from));
    a.push(bitrate.to_string());
    a.extend(["-maxrate", "8000000", "-ac", "2", "-b:a"].map(String::from));
    a.push(AUDIO_BITRATE.to_string());
    a.push("-shortest".into());
    a.push(p(out));
    a
}

/// ディスクの情報
#[derive(Debug, Clone)]
pub struct Disc {
    /// ディスクの名前
    pub label: String,
    pub standard: Standard,
    /// 16:9 のアナモルフィック（false なら 4:3）
    pub wide: bool,
    /// チャプターの始まり（秒）。先頭の 0 はなくてもよい
    pub chapters: Vec<f64>,
    /// 作った日時（1970 年からの秒）
    pub time: u64,
    /// メニューのページ（空ならメニューなし）
    pub menu: Vec<menu::Page>,
}

/// `vob` から ISO を作る。`build` は、調べた本編の情報からメニューを作る。戻り値は ISO のセクター数
pub fn write_iso(
    vob: &Path,
    out: &Path,
    disc: &Disc,
    build: impl FnOnce(&vob::Map) -> Result<Option<menu::Menu>, String>,
    cancel: &AtomicBool,
    mut progress: impl FnMut(f64),
) -> Result<u64, String> {
    let err = |e: std::io::Error| format!("ISO ファイルを作れませんでした：{e}");
    let mut src = BufReader::with_capacity(1 << 20, File::open(vob).map_err(err)?);
    let map = vob::scan(&mut src, disc.standard, &disc.chapters, cancel, |p| {
        progress(p * 0.4)
    })?;
    let front = build(&map)?;
    let title = ifo::title_set(&map, disc.wide, front.as_ref());
    let vmg = ifo::manager(&title, map.cells.len() as u16, front.is_some());
    let title_len = (title.len() / SECTOR) as u64;

    let mut files = vec![
        iso::Entry::new("VIDEO_TS.IFO", (vmg.len() / SECTOR) as u64),
        iso::Entry::new("VIDEO_TS.BUP", (vmg.len() / SECTOR) as u64),
        iso::Entry::new("VTS_01_0.IFO", title_len),
    ];
    if let Some(m) = &front {
        files.push(iso::Entry::new(
            "VTS_01_0.VOB",
            (m.vob.len() / SECTOR) as u64,
        ));
    }
    let mut left = map.sectors;
    let mut n = 1;
    while left > 0 {
        let len = left.min(VOB_MAX);
        files.push(iso::Entry::new(&format!("VTS_01_{n}.VOB"), len));
        left -= len;
        n += 1;
    }
    if n > 10 {
        return Err(TOO_LONG.into());
    }
    files.push(iso::Entry::new("VTS_01_0.BUP", title_len));

    let img = iso::layout(files, &disc.label, disc.time);
    if img.total > CAPACITY {
        return Err(TOO_LONG.into());
    }
    let mut w = BufWriter::with_capacity(1 << 20, File::create(out).map_err(err)?);
    w.write_all(&img.head).map_err(err)?;
    for b in [&vmg, &vmg, &title] {
        w.write_all(b).map_err(err)?;
    }
    if let Some(m) = &front {
        w.write_all(&m.vob).map_err(err)?;
    }
    src.seek(SeekFrom::Start(0)).map_err(err)?;
    let mut buf = vec![0u8; SECTOR];
    let mut next = 0;
    for s in 0..map.sectors {
        src.read_exact(&mut buf).map_err(err)?;
        if map.vobus.get(next).is_some_and(|v| v.start == s) {
            map.fill_nav(next, &mut buf);
            next += 1;
        }
        w.write_all(&buf).map_err(err)?;
        if s % 4096 == 0 {
            if cancel.load(Ordering::Relaxed) {
                return Err("中止しました".into());
            }
            progress(0.4 + 0.6 * s as f64 / map.sectors as f64);
        }
    }
    w.write_all(&title).map_err(err)?;
    w.write_all(&img.tail).map_err(err)?;
    w.flush().map_err(err)?;
    w.into_inner()
        .map_err(|e| e.to_string())?
        .sync_all()
        .map_err(err)?;
    progress(1.0);
    Ok(img.total)
}

/// 書き出した映像（`video`）と音（`pcm`）から、DVD の ISO を作る。`work` は作業用のフォルダー
#[allow(clippy::too_many_arguments)]
pub fn make(
    ffmpeg: &Path,
    video: &Path,
    pcm: &Path,
    out: &Path,
    work: &Path,
    seconds: f64,
    disc: &Disc,
    cancel: &AtomicBool,
    mut progress: impl FnMut(f64),
) -> Result<(), String> {
    let mut rate = video_bitrate(seconds).ok_or(TOO_LONG)?;
    let vob = work.join("dvd.vob");
    // 絵によってはビットレートを超えて大きくなるので、入りきらなければ下げてもう一度作る
    for last in [false, true] {
        let args = encode_args(video, pcm, &vob, disc, rate);
        run_one(ffmpeg, work, &args, cancel, |l| {
            let us = l.strip_prefix("out_time_us=");
            if let Some(us) = us.and_then(|v| v.trim().parse::<f64>().ok()) {
                progress((us / 1e6 / seconds.max(0.001)).clamp(0.0, 1.0) * 0.7);
            }
        })
        .map_err(|e| match e.as_str() {
            "中止しました" => e,
            _ => format!("DVD の映像を作れませんでした：{e}"),
        })?;
        let size = std::fs::metadata(&vob).map_err(|e| e.to_string())?.len();
        // IFO と、ISO の入れものの分（多めに 4 MB）
        let extra = 2048 + disc.menu.len() as u64 * 128;
        if size / SECTOR as u64 + extra <= CAPACITY {
            break;
        }
        if last {
            return Err(TOO_LONG.into());
        }
        rate = rate * 85 / 100;
    }
    let build = |map: &vob::Map| {
        if disc.menu.is_empty() {
            return Ok(None);
        }
        menu::make(
            ffmpeg,
            video,
            work,
            &disc.menu,
            disc.standard,
            disc.wide,
            &|t| map.chapter(t),
            cancel,
        )
        .map(Some)
    };
    write_iso(&vob, out, disc, build, cancel, |p| progress(0.7 + 0.3 * p))?;
    let _ = std::fs::remove_file(&vob);
    Ok(())
}

/// ビッグエンディアンで書く
pub(crate) fn p16(b: &mut [u8], at: usize, v: u16) {
    b[at..at + 2].copy_from_slice(&v.to_be_bytes());
}
pub(crate) fn p32(b: &mut [u8], at: usize, v: u32) {
    b[at..at + 4].copy_from_slice(&v.to_be_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bitrate_follows_length() {
        assert_eq!(video_bitrate(60.0), Some(V_MAX));
        let two_hours = video_bitrate(7200.0).unwrap();
        assert!((4_000_000..5_000_000).contains(&two_hours), "{two_hours}");
        assert!(video_bitrate(5.0 * 3600.0).is_none());
    }

    #[test]
    fn time_is_bcd() {
        let (n, p) = (Standard::Ntsc, Standard::Pal);
        assert_eq!(n.time(0), 0xc0);
        assert_eq!(n.time(2248), 0x0001_14e8);
        assert_eq!(n.time(30 * 3661 + 29), 0x0101_01e9);
        assert_eq!(p.time(25 * 3661 + 24), 0x0101_0164);
    }
}
