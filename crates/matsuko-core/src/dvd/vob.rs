//! .vob を調べて、VOBU（NAV パックから次の NAV パックまで）の一覧を作り、NAV パックの中身を埋める。
//! FFmpeg は NAV パックの場所だけを空けておくので、時刻や前後の位置はここで書く。

use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};

use super::{p16, p32, Standard, SECTOR};

/// NAV パックの中の PCI・DSI の始まり
const PCI: usize = 0x2d;
const DSI: usize = 0x407;
/// 早送り・巻き戻しの行き先（0.5 秒ごと）
const STEPS: [u64; 19] = [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 20, 60, 120, 240,
];
const NONE: u32 = 0x3fff_ffff;

/// 映像のかたまり（約 0.5 秒）
#[derive(Debug, Clone, Default)]
pub struct Vobu {
    /// 始まりのセクター
    pub start: u64,
    /// 前までのフレームの数と、この中のフレームの数
    pub first: u64,
    pub frames: u64,
    /// 参照されるフレーム（I・P）の初めの 3 枚が終わるセクター（VOBU の始まりから）
    refs: Vec<u32>,
    /// NAV パックの SCR
    scr: u32,
    /// 音声のパック（VOBU の始まりからのセクターと PTS）
    audio: Vec<(u32, u64)>,
}

/// チャプター（セル）。VOBU の番号の範囲（両端を含む）
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Cell {
    pub a: usize,
    pub b: usize,
}

#[derive(Debug, Default)]
pub struct Map {
    pub standard: Standard,
    pub sectors: u64,
    pub vobus: Vec<Vobu>,
    pub cells: Vec<Cell>,
    /// 初めのフレームの PTS
    pub pts0: u64,
}

fn be32(b: &[u8], at: usize) -> u32 {
    u32::from_be_bytes([b[at], b[at + 1], b[at + 2], b[at + 3]])
}

fn pts(b: &[u8]) -> u64 {
    ((b[0] as u64 >> 1) & 7) << 30
        | (b[1] as u64) << 22
        | (b[2] as u64 >> 1) << 15
        | (b[3] as u64) << 7
        | b[4] as u64 >> 1
}

/// パックのヘッダーの SCR（90 kHz の部分の下 32 ビット）
fn scr(b: &[u8]) -> u32 {
    let v = (b[4] as u64 >> 3 & 7) << 30
        | (b[4] as u64 & 3) << 28
        | (b[5] as u64) << 20
        | (b[6] as u64 >> 3) << 15
        | (b[6] as u64 & 3) << 13
        | (b[7] as u64) << 5
        | b[8] as u64 >> 3;
    v as u32
}

fn is_nav(b: &[u8]) -> bool {
    be32(b, 14) == 0x1bb && be32(b, 0x26) == 0x1bf && be32(b, 0x400) == 0x1bf
}

/// 映像のデータから絵の始まりを探す。パックをまたいでいてもよいように、前のバイトを覚えておく
#[derive(Default)]
struct Pictures {
    /// 直前の 4 バイト
    win: u32,
    /// 絵のヘッダーを読んでいる途中の残りのバイト数
    head: u8,
    acc: u32,
    /// 今の絵が I・P か（まだ絵がなければ None）
    cur: Option<bool>,
    /// 前の映像のパックの位置（VOBU の始まりから）
    last: u32,
}

pub fn scan(
    r: &mut impl Read,
    standard: Standard,
    chapters: &[f64],
    cancel: &AtomicBool,
    mut progress: impl FnMut(f64),
) -> Result<Map, String> {
    let bad = || "DVD の映像を読めませんでした".to_string();
    let mut m = Map {
        standard,
        ..Default::default()
    };
    let mut b = vec![0u8; SECTOR];
    let mut pic = Pictures::default();
    let (mut first_pts, mut first_ref) = (None, None);
    let mut n = 0u64;
    loop {
        match r.read_exact(&mut b) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.to_string()),
        }
        if n % 8192 == 0 {
            if cancel.load(Ordering::Relaxed) {
                return Err("中止しました".into());
            }
            // 全体の大きさは数えないので、進み具合は目安
            progress(1.0 - 1.0 / (1.0 + n as f64 / 500_000.0));
        }
        if be32(&b, 0) != 0x1ba {
            return Err(bad());
        }
        if is_nav(&b) {
            if let Some(v) = m.vobus.last_mut() {
                close(v, &mut pic);
            }
            m.vobus.push(Vobu {
                start: n,
                scr: scr(&b),
                ..Default::default()
            });
            pic.last = 0;
            n += 1;
            continue;
        }
        let v = m.vobus.last_mut().ok_or_else(bad)?;
        let rel = (n - v.start) as u32;
        let mut i = 14 + (b[13] & 7) as usize;
        while i + 9 < SECTOR && b[i] == 0 && b[i + 1] == 0 && b[i + 2] == 1 {
            let id = b[i + 3];
            let end = (i + 6 + u16::from_be_bytes([b[i + 4], b[i + 5]]) as usize).min(SECTOR);
            if id == 0xe0 || id == 0xbd {
                let data = (i + 9 + b[i + 8] as usize).min(end);
                let t = (b[i + 7] & 0x80 != 0 && data >= i + 14).then(|| pts(&b[i + 9..]));
                if id == 0xbd {
                    if let Some(t) = t {
                        v.audio.push((rel, t));
                    }
                } else {
                    if first_pts.is_none() {
                        first_pts = t;
                    }
                    picture(v, &mut pic, &b[data..end], rel, &mut first_ref);
                }
            }
            i = end;
        }
        n += 1;
    }
    if let Some(v) = m.vobus.last_mut() {
        close(v, &mut pic);
    }
    if m.vobus.is_empty() || m.vobus.iter().any(|v| v.frames == 0) {
        return Err(bad());
    }
    m.sectors = n;
    let mut f = 0;
    for v in &mut m.vobus {
        v.first = f;
        f += v.frames;
    }
    // 初めに届く絵は、表示の順では temporal_reference 番目
    m.pts0 = first_pts
        .ok_or_else(bad)?
        .saturating_sub(first_ref.unwrap_or(0) * standard.frame());
    m.cells = cells(&m, chapters);
    progress(1.0);
    Ok(m)
}

fn picture(v: &mut Vobu, p: &mut Pictures, d: &[u8], rel: u32, first_ref: &mut Option<u64>) {
    for (k, &x) in d.iter().enumerate() {
        if p.head > 0 {
            p.head -= 1;
            p.acc = p.acc << 8 | x as u32;
            if p.head == 0 {
                // temporal_reference（10 ビット）と、絵の種類（3 ビット）
                first_ref.get_or_insert((p.acc >> 6 & 0x3ff) as u64);
                p.cur = Some(matches!(p.acc >> 3 & 7, 1 | 2));
            }
        }
        p.win = p.win << 8 | x as u32;
        if p.win == 0x100 {
            // 開始コードの前のバイトが、このパックにあるか前のパックにあるか
            end_ref(v, p, if k >= 4 { rel } else { p.last });
            v.frames += 1;
            p.head = 2;
            p.acc = 0;
        }
    }
    p.last = rel;
}

/// 今の絵が I・P なら、終わりの位置を書く
fn end_ref(v: &mut Vobu, p: &mut Pictures, at: u32) {
    if p.cur.take() == Some(true) && v.refs.len() < 3 {
        v.refs.push(at);
    }
}

fn close(v: &mut Vobu, p: &mut Pictures) {
    let at = p.last;
    end_ref(v, p, at);
    p.win = !0;
    p.head = 0;
}

/// チャプターの時刻に一番近い VOBU で区切る（99 個まで）
fn cells(m: &Map, chapters: &[f64]) -> Vec<Cell> {
    let mut at = vec![0usize];
    let mut c: Vec<f64> = chapters.iter().copied().filter(|t| *t > 0.0).collect();
    c.sort_by(f64::total_cmp);
    for t in c {
        let i = m.near((t * 90_000.0 / m.standard.frame() as f64).round() as u64);
        if let Some(i) = i.filter(|i| i > at.last().unwrap_or(&0)) {
            if at.len() < 99 {
                at.push(i);
            }
        }
    }
    (0..at.len())
        .map(|k| Cell {
            a: at[k],
            b: at.get(k + 1).map_or(m.vobus.len(), |x| *x) - 1,
        })
        .collect()
}

impl Map {
    pub fn frames(&self) -> u64 {
        self.vobus.last().map_or(0, |v| v.first + v.frames)
    }
    /// VOBU の終わりのセクター
    pub fn end(&self, i: usize) -> u64 {
        self.vobus.get(i + 1).map_or(self.sectors, |v| v.start) - 1
    }
    /// フレームの番号が入っている VOBU。全体の終わりを過ぎていれば None
    fn at(&self, f: u64) -> Option<usize> {
        (f < self.frames()).then(|| self.vobus.partition_point(|v| v.first <= f) - 1)
    }
    /// フレームの番号に一番近い始まりの VOBU。全体の終わりを過ぎていれば None
    pub fn near(&self, f: u64) -> Option<usize> {
        let i = self.at(f)?;
        let next = self.vobus.get(i + 1);
        Some(match next {
            Some(v) if v.first - f < f - self.vobus[i].first => i + 1,
            _ => i,
        })
    }
    /// 時刻（秒）に一番近いチャプターの番号（1 から）
    pub fn chapter(&self, t: f64) -> u8 {
        let f = (t.max(0.0) * 90_000.0 / self.standard.frame() as f64).round() as u64;
        let v = self.near(f).unwrap_or(self.vobus.len() - 1);
        self.cells
            .iter()
            .position(|c| (c.a..=c.b).contains(&v))
            .unwrap_or(0) as u8
            + 1
    }
    fn ptm(&self, f: u64) -> u32 {
        (self.pts0 + f * self.standard.frame()) as u32
    }

    /// i 番目の VOBU の NAV パックの中身を書く
    pub fn fill_nav(&self, i: usize, b: &mut [u8]) {
        let v = &self.vobus[i];
        let c = self
            .cells
            .iter()
            .position(|c| (c.a..=c.b).contains(&i))
            .unwrap_or(0);
        let cell = self.cells[c];
        let frame = self.standard.frame();
        let el = self.standard.time(v.first - self.vobus[cell.a].first);
        let (s, e) = (self.ptm(v.first), self.ptm(v.first + v.frames));
        b[PCI - 1] = 0;
        b[PCI..0x400].fill(0);
        p32(b, PCI, v.start as u32);
        p32(b, PCI + 12, s);
        p32(b, PCI + 16, e);
        p32(b, PCI + 24, el);

        b[DSI - 1] = 1;
        b[DSI..].fill(0);
        p32(b, DSI, v.scr);
        p32(b, DSI + 4, v.start as u32);
        p32(b, DSI + 8, (self.end(i) - v.start) as u32);
        for k in 0..3 {
            let r = v.refs.get(k).or(v.refs.last()).copied().unwrap_or(0);
            p32(b, DSI + 12 + k * 4, r);
        }
        p16(b, DSI + 24, 1);
        b[DSI + 27] = c as u8 + 1;
        p32(b, DSI + 28, el);
        p32(b, DSI + 44, self.ptm(0));
        p32(b, DSI + 48, self.ptm(self.frames()));

        // 前後の VOBU の位置（同じチャプターの中だけ）
        let sri = DSI + 234;
        let ahead = |j: usize| 0x8000_0000 | (self.vobus[j].start - v.start) as u32;
        let back = |j: usize| 0x8000_0000 | (v.start - self.vobus[j].start) as u32;
        let (more, less) = (i < cell.b, i > cell.a);
        p32(b, sri, if more { ahead(i + 1) } else { 0xbfff_ffff });
        p32(b, sri + 80, if more { ahead(i + 1) } else { NONE });
        p32(b, sri + 84, if less { back(i - 1) } else { NONE });
        p32(b, sri + 164, if less { back(i - 1) } else { 0xbfff_ffff });
        let (mut pf, mut pb) = (i, i);
        for (k, st) in STEPS.iter().enumerate() {
            // 0.5 秒 = 45000（90 kHz）。その時刻が入っている VOBU を指す
            let d = st * 45_000;
            let f = self.at(v.first + d / frame).filter(|j| *j <= cell.b);
            let (w, j) = far(
                *st,
                f.map(|j| (ahead(j), j)),
                pf.abs_diff(f.unwrap_or(cell.b)),
                f.is_some(),
            );
            p32(b, sri + 4 + (18 - k) * 4, w);
            pf = j.unwrap_or(cell.b);
            let r = v
                .first
                .checked_sub(d.div_ceil(frame))
                .and_then(|f| self.at(f))
                .filter(|j| *j >= cell.a);
            let (w, j) = far(
                *st,
                r.map(|j| (back(j), j)),
                pb.abs_diff(r.unwrap_or(cell.a)),
                r.is_some(),
            );
            p32(b, sri + 88 + k * 4, w);
            pb = j.unwrap_or(cell.a);
        }

        // 映像の始まりの時刻の音が入っている音声のパック
        let a = v.audio.iter().take_while(|(_, t)| *t as u32 <= s).last();
        if let Some((at, _)) = a.or(v.audio.first()) {
            p16(b, sri + 168, *at as u16);
        }
    }
}

/// 行き先の値。10 秒より先（st が 20 から）で、間に VOBU が残っているときは 0x40000000 の印を付ける
fn far(st: u64, to: Option<(u32, usize)>, gap: usize, found: bool) -> (u32, Option<usize>) {
    let skip = if st >= 20 && gap > usize::from(found) {
        0x4000_0000
    } else {
        0
    };
    match to {
        Some((w, j)) => (w | skip, Some(j)),
        None => (NONE | skip, None),
    }
}
