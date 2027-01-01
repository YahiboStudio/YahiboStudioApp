//! DVD のメニュー：1 ページを 1 枚の静止画（MPEG-2 の I フレーム）とボタンで作る。
//!
//! 1 ページ＝1 つの VOB＝1 つの VOBU。中身は、案内の情報（NAV パック。ボタンの位置と動き）・映像・字幕（選んでいるボタンの枠）。
//! 字幕は、ふだんは透明で、選んでいるボタンの所だけ色が付く。16:9 のときは、4:3 のテレビで上下に帯が付く場合の枠も入れる。

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use super::{p16, p32, Standard, SECTOR};
use crate::run::run_one;

/// メニューに入れられるページの数と、1 ページのボタンの数（16:9 は、2 通りの表示で 36 個を分ける）
pub const PAGES: usize = 20;
pub const BUTTONS: usize = 18;
const PCI: usize = 0x2d;
const DSI: usize = 0x407;
/// 絵を出す時刻（90 kHz）。データが届き終わるまで待つ
const SHOW: u32 = 45_000;
/// 枠の太さ（縦は、走査線 2 本ずつ）
const LINE: u16 = 4;

/// 画面の中の四角（DVD の画素。720×480 か 720×576）
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: u16,
    pub y: u16,
    pub w: u16,
    pub h: u16,
}

/// ボタンを押したときの動き
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Go {
    /// 本編のこの時刻（秒）のチャプターから再生する
    Play(f64),
    /// メニューのページ（0 から）
    Page(usize),
}

#[derive(Debug, Clone)]
pub struct Button {
    pub rect: Rect,
    pub go: Go,
}

#[derive(Debug, Clone)]
pub struct Page {
    /// 重ねる絵（PNG。透明な所には、下の `pics` が見える）
    pub png: PathBuf,
    /// 本編の 1 コマを入れる所（時刻（秒）と場所）
    pub pics: Vec<(f64, Rect)>,
    pub buttons: Vec<Button>,
}

/// できたメニューの映像
#[derive(Debug, Default)]
pub struct Menu {
    pub vob: Vec<u8>,
    /// ページの始まりと終わりのセクター（両端を含む）
    pub pages: Vec<(u32, u32)>,
}

/// ページの映像（I フレーム 1 枚）を作る FFmpeg の引数。`q` は画質（小さいほどよい）
fn still_args(
    page: &Page,
    movie: &Path,
    out: &Path,
    st: Standard,
    wide: bool,
    q: u32,
) -> Vec<String> {
    let s = |x: &Path| x.to_string_lossy().to_string();
    let (h, fps) = match st {
        Standard::Ntsc => (480, "30000/1001"),
        Standard::Pal => (576, "25"),
    };
    let mut a: Vec<String> = [
        "-hide_banner",
        "-nostdin",
        "-y",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
    ]
    .map(String::from)
    .to_vec();
    a.push(format!("color=black:s=720x{h}:r={fps}"));
    a.push("-i".into());
    a.push(s(&page.png));
    for (t, _) in &page.pics {
        a.extend(["-ss".into(), format!("{:.3}", t.max(0.0)), "-i".into()]);
        a.push(s(movie));
    }
    let mut f = String::from("[0:v]format=gbrp[b0];");
    for (k, (_, r)) in page.pics.iter().enumerate() {
        f += &format!(
            "[{}:v]setpts=PTS-STARTPTS,scale={}:{}:flags=lanczos:in_color_matrix=bt709,setsar=1,format=gbrp[p{k}];[b{k}][p{k}]overlay={}:{}:format=gbrp:eof_action=repeat[b{}];",
            k + 2, r.w, r.h, r.x, r.y, k + 1
        );
    }
    f += &format!(
        "[1:v]setpts=PTS-STARTPTS,scale=720:{h},setsar=1,format=gbrap[t];[b{}][t]overlay=0:0:format=gbrp:eof_action=repeat,scale=out_color_matrix=bt601:out_range=tv,setsar=1,format=yuv420p[v]",
        page.pics.len()
    );
    a.extend(["-filter_complex".into(), f]);
    a.extend(
        [
            "-map",
            "[v]",
            "-frames:v",
            "1",
            "-c:v",
            "mpeg2video",
            "-g",
            "1",
            "-aspect",
        ]
        .map(String::from),
    );
    a.push(if wide { "16:9" } else { "4:3" }.into());
    a.extend(["-q:v".into(), q.to_string()]);
    a.extend(
        [
            "-maxrate",
            "8000000",
            "-bufsize",
            "1835008",
            "-f",
            "mpeg2video",
        ]
        .map(String::from),
    );
    a.push(s(out));
    a
}

/// 走査線 1 本ぶんの字幕の圧縮（4 ビットずつ）
struct Nib(Vec<u8>, bool);
impl Nib {
    fn put(&mut self, v: u32, n: u32) {
        for k in (0..n).rev() {
            let x = (v >> (k * 4) & 15) as u8;
            if self.1 {
                *self.0.last_mut().unwrap() |= x;
            } else {
                self.0.push(x << 4);
            }
            self.1 = !self.1;
        }
    }
    fn run(&mut self, mut len: u32, c: u32) {
        while len > 0 {
            let n = len.min(255);
            let digits = match n {
                1..=3 => 1,
                4..=15 => 2,
                16..=63 => 3,
                _ => 4,
            };
            self.put(n << 2 | c, digits);
            len -= n;
        }
    }
}

/// ボタンの枠だけを描いた字幕（2 ビット 4 色の絵。0＝透明、1＝枠）
fn subpicture(rects: &[Rect], height: u16) -> Vec<u8> {
    let mut out = vec![0u8; 4];
    let mut at = [0usize; 2];
    for (field, pos) in at.iter_mut().enumerate() {
        *pos = out.len();
        for y in (field as u16..height).step_by(2) {
            let mut row = [0u8; 720];
            for r in rects {
                if y < r.y || y >= r.y + r.h {
                    continue;
                }
                let edge = y < r.y + LINE || y >= r.y + r.h - LINE;
                let (a, z) = (r.x as usize, ((r.x + r.w) as usize).min(720));
                let side = LINE as usize + 1;
                if edge {
                    row[a..z].fill(1);
                } else {
                    row[a..(a + side).min(z)].fill(1);
                    row[z.saturating_sub(side).max(a)..z].fill(1);
                }
            }
            let mut n = Nib(Vec::new(), false);
            let mut x = 0;
            while x < 720 {
                let c = row[x];
                let len = row[x..].iter().take_while(|v| **v == c).count();
                if x + len == 720 && c == 0 {
                    // 行の終わりまで
                    n.put(0, 4);
                } else {
                    n.run(len as u32, c as u32);
                }
                x += len;
            }
            out.extend(n.0);
        }
    }
    if out.len() % 2 == 1 {
        out.push(0xff);
    }
    let ctl = out.len();
    let mut c = vec![0u8, 0, (ctl >> 8) as u8, ctl as u8];
    // いつも表示・色（1 番を枠に）・濃さ（ふだんは透明）・範囲・データの位置・終わり
    c.extend([0x00, 0x03, 0x00, 0x10, 0x04, 0x00, 0x00]);
    let h = height - 1;
    c.extend([0x05, 0x00, 0x02, 0xcf, 0x00, (h >> 8) as u8, h as u8]);
    c.push(0x06);
    c.extend((at[0] as u16).to_be_bytes());
    c.extend((at[1] as u16).to_be_bytes());
    c.push(0xff);
    out.extend(c);
    if out.len() % 2 == 1 {
        out.push(0xff);
    }
    let len = out.len() as u16;
    p16(&mut out, 0, len);
    p16(&mut out, 2, ctl as u16);
    out
}

/// 4:3 のテレビで上下に帯が付くときの、ボタンの場所
fn letterbox(r: Rect, height: u16) -> Rect {
    let f = |v: u16| (height / 8 + v * 3 / 4) & !1;
    Rect {
        y: f(r.y),
        h: f(r.y + r.h) - f(r.y),
        ..r
    }
}

/// パックの頭（14 バイト）。`n` は、このページの何番目のパックか
fn pack(n: usize) -> Vec<u8> {
    // 10.08 Mbps で順に届く時刻（27 MHz）
    let t = n as u64 * SECTOR as u64 * 8 * 27_000_000 / 10_080_000;
    let (s, e) = (t / 300, t % 300);
    let mut b = vec![0u8, 0, 1, 0xba];
    b.extend([
        0x44 | (s >> 27 & 0x38) as u8 | (s >> 28 & 3) as u8,
        (s >> 20) as u8,
        0x04 | (s >> 12 & 0xf8) as u8 | (s >> 13 & 3) as u8,
        (s >> 5) as u8,
        0x04 | (s << 3 & 0xf8) as u8 | (e >> 7 & 3) as u8,
        0x01 | (e << 1 & 0xfe) as u8,
        0x01,
        0x89,
        0xc3,
        0xf8,
    ]);
    b
}

/// データを 2048 バイトのパックに分ける。`sub` は字幕の番号（なければ映像）
fn packets(out: &mut Vec<u8>, n: &mut usize, data: &[u8], sub: Option<u8>) {
    let mut at = 0;
    while at < data.len() {
        let mut b = pack(*n);
        *n += 1;
        let first = at == 0;
        let head = 9 + if first { 5 } else { 0 } + sub.is_some() as usize;
        let room = SECTOR - 14 - head;
        let take = room.min(data.len() - at);
        // 余りが小さいときは PES の中に、大きいときは詰めもののパケットで埋める
        let rest = room - take;
        let stuff = if rest < 8 { rest } else { 0 };
        let len = head - 6 + stuff + take;
        b.extend([0, 0, 1, if sub.is_some() { 0xbd } else { 0xe0 }]);
        b.extend((len as u16).to_be_bytes());
        b.push(0x81);
        b.push(if first { 0x80 } else { 0 });
        b.push((if first { 5 } else { 0 } + stuff) as u8);
        if first {
            let t = SHOW;
            b.extend([
                0x21 | (t >> 29 & 0x0e) as u8,
                (t >> 22) as u8,
                1 | (t >> 14 & 0xfe) as u8,
                (t >> 7) as u8,
                1 | (t << 1 & 0xfe) as u8,
            ]);
        }
        b.resize(b.len() + stuff, 0xff);
        b.extend(sub);
        b.extend(&data[at..at + take]);
        if stuff == 0 && rest > 0 {
            b.extend([0, 0, 1, 0xbe]);
            b.extend(((rest - 6) as u16).to_be_bytes());
            b.resize(SECTOR, 0xff);
        }
        debug_assert_eq!(b.len(), SECTOR);
        out.extend(b);
        at += take;
    }
}

/// 一番近い向きのボタン（なければ自分）
fn next(rects: &[Rect], i: usize, dx: i32, dy: i32) -> u8 {
    let mid = |r: &Rect| {
        (
            r.x as i32 * 2 + r.w as i32,
            (r.y as i32 * 2 + r.h as i32) * 3 / 2,
        )
    };
    let (x, y) = mid(&rects[i]);
    rects
        .iter()
        .enumerate()
        .filter(|(j, _)| *j != i)
        .filter_map(|(j, r)| {
            let (u, v) = mid(r);
            let (u, v) = (u - x, v - y);
            let (along, off) = (u * dx + v * dy, (u * dy).abs() + (v * dx).abs());
            (along > 8 && (dy != 0 || off <= along * 2)).then_some((along + off * 2, j))
        })
        .min()
        .map_or(i, |(_, j)| j) as u8
        + 1
}

/// ボタンの命令。`chapter` は、時刻からチャプターの番号（1 から）を返す
fn command(go: Go, chapter: &dyn Fn(f64) -> u8) -> [u8; 8] {
    match go {
        // JumpVTS_PTT：同じタイトルの組の、タイトル 1 のチャプターへ
        Go::Play(t) => [0x30, 0x05, 0, chapter(t), 0, 1, 0, 0],
        // LinkPGCN：別のページへ
        Go::Page(p) => [0x20, 0x04, 0, 0, 0, 0, 0, p as u8 + 1],
    }
}

/// 映像（I フレーム 1 枚の MPEG-2）とボタンから、1 ページぶんのパックを作って足す
pub fn add_page(
    menu: &mut Menu,
    video: &[u8],
    buttons: &[Button],
    st: Standard,
    wide: bool,
    chapter: &dyn Fn(f64) -> u8,
) {
    let height = if st == Standard::Pal { 576 } else { 480 };
    let base: Vec<Rect> = buttons.iter().map(|b| b.rect).take(BUTTONS).collect();
    let mut sets = vec![base.clone()];
    if wide {
        sets.push(base.iter().map(|r| letterbox(*r, height)).collect());
    }
    let start = (menu.vob.len() / SECTOR) as u32;
    let page = menu.pages.len();
    let mut n = 1;
    let mut body = Vec::new();
    // 1 枚だけの絵の終わりの印
    let mut v = video.to_vec();
    if !v.ends_with(&[0, 0, 1, 0xb7]) {
        v.extend([0, 0, 1, 0xb7]);
    }
    packets(&mut body, &mut n, &v, None);
    let refs = (n - 1) as u32;
    let sub_at = n as u32;
    for (k, s) in sets.iter().enumerate() {
        packets(
            &mut body,
            &mut n,
            &subpicture(s, height),
            Some(0x20 + k as u8),
        );
    }

    let mut b = pack(0);
    b.extend([
        0, 0, 1, 0xbb, 0, 0x12, 0x80, 0xc4, 0xe1, 0x00, 0xe1, 0x7f, 0xb9, 0xe0, 0xe8, 0xb8, 0xc0,
        0x20, 0xbd, 0xe0, 0x3a, 0xbf, 0xe0, 0x02,
    ]);
    b.extend([0, 0, 1, 0xbf, 0x03, 0xd4, 0x00]);
    b.resize(SECTOR, 0);
    b[0x400..0x407].copy_from_slice(&[0, 0, 1, 0xbf, 0x03, 0xfa, 0x01]);
    let end = SHOW + st.frame() as u32;
    p32(&mut b, PCI, start);
    p32(&mut b, PCI + 12, SHOW);
    p32(&mut b, PCI + 16, end);
    let h = PCI + 0x60;
    p16(&mut b, h, 1);
    p32(&mut b, h + 2, SHOW);
    p32(&mut b, h + 6, u32::MAX);
    p32(&mut b, h + 10, u32::MAX);
    // ボタンの組：16:9 は「ワイド」と「上下に帯」の 2 組
    p16(&mut b, h + 14, if wide { 0x2120 } else { 0x1000 });
    b[h + 17] = base.len() as u8;
    b[h + 18] = base.len() as u8;
    b[h + 20] = 1;
    // 選んでいるとき・押したときの色（枠だけ）
    b[h + 22..h + 30].copy_from_slice(&[0, 0x10, 0, 0xf0, 0, 0x20, 0, 0xf0]);
    for (k, s) in sets.iter().enumerate() {
        for (i, r) in s.iter().enumerate() {
            let e = h + 46 + (k * 18 + i) * 18;
            let (x0, x1) = (r.x, (r.x + r.w - 1).min(719));
            let (y0, y1) = (r.y, r.y + r.h - 1);
            let pair = |hi: u8, a: u16, z: u16| {
                [
                    hi << 6 | (a >> 4) as u8,
                    (a << 4) as u8 | (z >> 8) as u8,
                    z as u8,
                ]
            };
            b[e..e + 3].copy_from_slice(&pair(1, x0, x1));
            b[e + 3..e + 6].copy_from_slice(&pair(0, y0, y1));
            for (q, (dx, dy)) in [(0, -1), (0, 1), (-1, 0), (1, 0)].iter().enumerate() {
                b[e + 6 + q] = next(&base, i, *dx, *dy);
            }
            b[e + 10..e + 18].copy_from_slice(&command(buttons[i].go, chapter));
        }
    }

    p32(&mut b, DSI + 4, start);
    p32(&mut b, DSI + 8, n as u32 - 1);
    for k in 0..3 {
        p32(&mut b, DSI + 12 + k * 4, refs);
    }
    p16(&mut b, DSI + 24, page as u16 + 1);
    b[DSI + 27] = 1;
    p32(&mut b, DSI + 28, st.time(0));
    p32(&mut b, DSI + 44, SHOW);
    p32(&mut b, DSI + 48, end);
    let sri = DSI + 234;
    for k in 0..42 {
        p32(&mut b, sri + k * 4, 0x3fff_ffff);
    }
    p32(&mut b, sri, 0xbfff_ffff);
    p32(&mut b, sri + 164, 0xbfff_ffff);
    for k in 0..sets.len() {
        p32(&mut b, sri + 184 + k * 4, sub_at);
    }
    menu.vob.extend(b);
    menu.vob.extend(body);
    menu.pages.push((start, start + n as u32 - 1));
}

/// すべてのページを作る。`movie` は本編（途中のファイル）
#[allow(clippy::too_many_arguments)]
pub fn make(
    ffmpeg: &Path,
    movie: &Path,
    work: &Path,
    pages: &[Page],
    st: Standard,
    wide: bool,
    chapter: &dyn Fn(f64) -> u8,
    cancel: &AtomicBool,
) -> Result<Menu, String> {
    let mut menu = Menu::default();
    let out = work.join("menu.m2v");
    for p in pages.iter().take(PAGES) {
        let mut v = Vec::new();
        // 1 枚の絵は 224 KB までなので、大きすぎたら画質を下げて作り直す
        for q in [2, 5, 10, 20] {
            let args = still_args(p, movie, &out, st, wide, q);
            run_one(ffmpeg, work, &args, cancel, |_| {}).map_err(|e| match e.as_str() {
                "中止しました" => e,
                _ => format!("DVD のメニューを作れませんでした：{e}"),
            })?;
            v = std::fs::read(&out).map_err(|e| e.to_string())?;
            if v.len() < 200_000 {
                break;
            }
        }
        add_page(&mut menu, &v, &p.buttons, st, wide, chapter);
    }
    let _ = std::fs::remove_file(&out);
    Ok(menu)
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn r(x: u16, y: u16) -> Rect {
        Rect {
            x,
            y,
            w: 100,
            h: 40,
        }
    }

    #[test]
    fn arrows_go_to_the_nearest() {
        let l = [r(0, 0), r(200, 0), r(0, 100), r(200, 100)];
        assert_eq!(next(&l, 0, 1, 0), 2);
        assert_eq!(next(&l, 0, 0, 1), 3);
        assert_eq!(next(&l, 3, -1, 0), 3);
        assert_eq!(next(&l, 0, -1, 0), 1);
    }

    #[test]
    fn page_is_whole_sectors() {
        let mut m = Menu::default();
        let b = [Button {
            rect: r(10, 20),
            go: Go::Play(0.0),
        }];
        for len in [1, 2019, 2020, 2024, 2030, 5000] {
            add_page(&mut m, &vec![7; len], &b, Standard::Ntsc, true, &|_| 1);
        }
        assert_eq!(m.vob.len() % SECTOR, 0);
        assert_eq!(m.pages.last().unwrap().1 as usize, m.vob.len() / SECTOR - 1);
        for s in m.vob.chunks(SECTOR) {
            assert_eq!(s[..4], [0, 0, 1, 0xba]);
        }
    }
}
