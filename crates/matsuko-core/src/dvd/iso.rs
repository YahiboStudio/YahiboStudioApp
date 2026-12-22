//! ISO ファイルの入れもの：ISO 9660 と UDF 1.02 の両方で読める形（DVD プレーヤーは UDF を読む）。
//! フォルダーは VIDEO_TS と、空の AUDIO_TS だけ。

use super::SECTOR;

/// VIDEO_TS の中のファイル（並べる順）
#[derive(Debug, Clone)]
pub struct Entry {
    name: String,
    /// セクター数
    len: u64,
    at: u64,
}
impl Entry {
    pub fn new(name: &str, len: u64) -> Self {
        Entry {
            name: name.into(),
            len,
            at: 0,
        }
    }
}

pub struct Image {
    /// ファイルの前と後ろに書くもの
    pub head: Vec<u8>,
    pub tail: Vec<u8>,
    pub total: u64,
}

/// UDF の区画の始まり
const PART: u64 = 257;
const LVID: u64 = 64;
/// UDF のフォルダー・ファイルの情報（区画の始まりからのセクター）
const ROOT: u64 = 2;
const AUDIO: u64 = 4;
const VIDEO: u64 = 6;
const FILES: u64 = 8;
const APP: &str = "*Matsuko Editor";

struct Buf(Vec<u8>);
impl Buf {
    fn put(&mut self, at: usize, d: &[u8]) {
        self.0[at..at + d.len()].copy_from_slice(d);
    }
    fn l16(&mut self, at: usize, v: u16) {
        self.put(at, &v.to_le_bytes());
    }
    fn l32(&mut self, at: usize, v: u32) {
        self.put(at, &v.to_le_bytes());
    }
    fn l64(&mut self, at: usize, v: u64) {
        self.put(at, &v.to_le_bytes());
    }
    /// ISO 9660 の、両方の並びで書く数
    fn b16(&mut self, at: usize, v: u16) {
        self.l16(at, v);
        self.put(at + 2, &v.to_be_bytes());
    }
    fn b32(&mut self, at: usize, v: u32) {
        self.l32(at, v);
        self.put(at + 4, &v.to_be_bytes());
    }
}

/// 記述子の中身を書くもの
type Fill<'a> = &'a dyn Fn(&mut Buf);

struct Date([u16; 6]);
fn date(t: u64) -> Date {
    // 1970 年からの日数を年月日にする
    let (days, s) = ((t / 86_400) as i64, t % 86_400);
    let z = days + 719_468;
    let era = z / 146_097;
    let doe = z % 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    Date([
        y as u16,
        m as u16,
        d as u16,
        (s / 3600) as u16,
        (s / 60 % 60) as u16,
        (s % 60) as u16,
    ])
}
impl Date {
    /// UDF の日時（UTC）
    fn udf(&self) -> [u8; 12] {
        let d = &self.0;
        let y = d[0].to_le_bytes();
        [
            0, 0x10, y[0], y[1], d[1] as u8, d[2] as u8, d[3] as u8, d[4] as u8, d[5] as u8, 0, 0,
            0,
        ]
    }
    fn dir(&self) -> [u8; 7] {
        let d = &self.0;
        [
            (d[0] - 1900) as u8,
            d[1] as u8,
            d[2] as u8,
            d[3] as u8,
            d[4] as u8,
            d[5] as u8,
            0,
        ]
    }
    fn long(&self) -> Vec<u8> {
        let d = &self.0;
        let mut v = format!(
            "{:04}{:02}{:02}{:02}{:02}{:02}00",
            d[0], d[1], d[2], d[3], d[4], d[5]
        )
        .into_bytes();
        v.push(0);
        v
    }
}

fn crc(d: &[u8]) -> u16 {
    d.iter().fold(0u16, |mut c, x| {
        c ^= (*x as u16) << 8;
        for _ in 0..8 {
            c = if c & 0x8000 != 0 {
                c << 1 ^ 0x1021
            } else {
                c << 1
            };
        }
        c
    })
}
/// UDF の記述子の頭（種類・確かめる値・自分の位置）
fn tag(d: &mut [u8], id: u16, loc: u32) {
    let c = crc(&d[16..]);
    let mut t = [0u8; 16];
    t[..2].copy_from_slice(&id.to_le_bytes());
    t[2] = 2;
    t[8..10].copy_from_slice(&c.to_le_bytes());
    t[10..12].copy_from_slice(&((d.len() - 16) as u16).to_le_bytes());
    t[12..].copy_from_slice(&loc.to_le_bytes());
    t[4] = t.iter().fold(0u8, |a, x| a.wrapping_add(*x));
    d[..16].copy_from_slice(&t);
}

/// UDF の文字（決まった長さの欄。最後のバイトが長さ）。日本語も入る
fn dstring(s: &str, len: usize) -> Vec<u8> {
    let mut v = if s.chars().all(|c| (c as u32) < 256) {
        std::iter::once(8)
            .chain(s.chars().map(|c| c as u8))
            .collect::<Vec<_>>()
    } else {
        std::iter::once(16)
            .chain(s.encode_utf16().flat_map(u16::to_be_bytes))
            .collect()
    };
    let max = if v[0] == 16 {
        (len - 2) / 2 * 2 + 1
    } else {
        len - 1
    };
    v.truncate(max);
    let n = v.len();
    v.resize(len, 0);
    v[len - 1] = n as u8;
    v
}
const CHARSET: &[u8] = b"\0OSTA Compressed Unicode";

/// ISO 9660 の名前に使える文字だけにする
fn plain(label: &str) -> String {
    let s: String = label
        .to_uppercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .take(32)
        .collect();
    if s.trim_matches('_').is_empty() {
        "DVD_VIDEO".into()
    } else {
        s
    }
}

/// 並べる位置を決めて、ファイル以外の部分を作る。`files` はすき間なく並べる
pub fn layout(mut files: Vec<Entry>, label: &str, time: u64) -> Image {
    let now = date(time);
    // ISO 9660：経路の表（L・M）とフォルダーの一覧（ルート・AUDIO_TS・VIDEO_TS）
    let iso = PART + FILES + files.len() as u64;
    let (path_l, path_m, dirs) = (iso, iso + 1, iso + 2);
    // ファイルは 16 セクターの境目から
    let first = (dirs + 3).div_ceil(16) * 16;
    let mut at = first;
    for f in &mut files {
        f.at = at;
        at += f.len;
    }
    // 終わりにも UDF の目印を置く。全体は 16 セクターの倍数
    let total = (at + 1).div_ceil(16) * 16;
    let part = total - 1 - PART;

    let mut b = Buf(vec![0; first as usize * SECTOR]);
    let sec = |n: u64| n as usize * SECTOR;

    // ---- ISO 9660 ----
    let o = sec(16);
    b.put(o, b"\x01CD001\x01");
    b.0[o + 8..o + 72].fill(b' ');
    b.put(o + 40, plain(label).as_bytes());
    b.b32(o + 80, total as u32);
    b.b16(o + 120, 1);
    b.b16(o + 124, 1);
    b.b16(o + 128, SECTOR as u16);
    let names: [(&[u8], u16, u64); 3] = [
        (b"\0", 1, dirs),
        (b"AUDIO_TS", 1, dirs + 1),
        (b"VIDEO_TS", 1, dirs + 2),
    ];
    let mut k = 0;
    for (n, parent, at) in names {
        for (p, big) in [(path_l, false), (path_m, true)] {
            let o = sec(p) + k;
            b.0[o] = n.len() as u8;
            if big {
                b.put(o + 2, &(at as u32).to_be_bytes());
                b.put(o + 6, &parent.to_be_bytes());
            } else {
                b.l32(o + 2, at as u32);
                b.l16(o + 6, parent);
            }
            b.put(o + 8, n);
        }
        k += 8 + n.len() + n.len() % 2;
    }
    b.b32(o + 132, k as u32);
    b.l32(o + 140, path_l as u32);
    b.put(o + 148, &(path_m as u32).to_be_bytes());
    let rec = |name: &[u8], at: u64, len: u64, dir: bool| {
        let n = 33 + name.len() + (name.len() + 1) % 2;
        let mut r = Buf(vec![0; n]);
        r.0[0] = n as u8;
        r.b32(2, at as u32);
        r.b32(10, (len * SECTOR as u64) as u32);
        r.put(18, &now.dir());
        r.0[25] = if dir { 2 } else { 0 };
        r.b16(28, 1);
        r.0[32] = name.len() as u8;
        r.put(33, name);
        r.0
    };
    b.put(o + 156, &rec(b"\0", dirs, 1, true));
    b.0[o + 190..o + 813].fill(b' ');
    b.put(o + 574, b"MATSUKO EDITOR");
    for k in 0..2 {
        b.put(o + 813 + k * 17, &now.long());
    }
    for k in 2..4 {
        b.put(o + 813 + k * 17, b"0000000000000000\0");
    }
    b.0[o + 881] = 1;
    b.put(sec(17), b"\xffCD001\x01");
    let mut lists: [Vec<Vec<u8>>; 3] = Default::default();
    for (k, l) in lists.iter_mut().enumerate() {
        l.push(rec(b"\0", dirs + k as u64, 1, true));
        l.push(rec(b"\x01", dirs, 1, true));
    }
    lists[0].push(rec(b"AUDIO_TS", dirs + 1, 1, true));
    lists[0].push(rec(b"VIDEO_TS", dirs + 2, 1, true));
    // 一覧は名前の順
    let mut sorted: Vec<&Entry> = files.iter().collect();
    sorted.sort_by(|a, b| a.name.cmp(&b.name));
    for f in sorted {
        lists[2].push(rec(format!("{};1", f.name).as_bytes(), f.at, f.len, false));
    }
    for (k, l) in lists.iter().enumerate() {
        b.put(sec(dirs + k as u64), &l.concat());
    }

    // ---- UDF 1.02 ----
    for (k, id) in [b"BEA01", b"NSR02", b"TEA01"].iter().enumerate() {
        b.put(sec(18 + k as u64) + 1, *id);
        b.0[sec(18 + k as u64) + 6] = 1;
    }
    let desc = |id: u16, loc: u64, size: usize, f: Fill| {
        let mut d = Buf(vec![0; size]);
        f(&mut d);
        tag(&mut d.0, id, loc as u32);
        d.0
    };
    let app = |d: &mut Buf, at: usize| d.put(at + 1, APP.as_bytes());
    for start in [32, 48u64] {
        let set: [(u16, Fill); 6] = [
            (1, &|d| {
                d.put(24, &dstring(label, 32));
                d.l16(56, 1);
                d.l16(58, 1);
                d.l16(60, 2);
                d.l16(62, 2);
                d.l32(64, 1);
                d.l32(68, 1);
                d.put(
                    72,
                    &dstring(&format!("{:08X}{}", time as u32, plain(label)), 128),
                );
                d.put(200, CHARSET);
                d.put(264, CHARSET);
                d.put(376, &now.udf());
                app(d, 388);
            }),
            (4, &|d| {
                d.l32(16, 1);
                d.put(21, b"*UDF LV Info");
                d.put(44, &[2, 1]);
                d.put(52, CHARSET);
                d.put(116, &dstring(label, 128));
                app(d, 352);
            }),
            (5, &|d| {
                d.l32(16, 2);
                d.l16(20, 1);
                d.put(25, b"+NSR02");
                d.l32(184, 1);
                d.l32(188, PART as u32);
                d.l32(192, part as u32);
                app(d, 196);
            }),
            (6, &|d| {
                d.l32(16, 3);
                d.put(20, CHARSET);
                d.put(84, &dstring(label, 128));
                d.l32(212, SECTOR as u32);
                d.put(217, b"*OSTA UDF Compliant");
                d.put(240, &[2, 1, 3]);
                // ファイルの一覧の始まり（区画の 0 番目）
                d.l32(248, 2 * SECTOR as u32);
                d.l32(264, 6);
                d.l32(268, 1);
                app(d, 272);
                d.l32(432, SECTOR as u32);
                d.l32(436, LVID as u32);
                d.put(440, &[1, 6, 1, 0, 0, 0]);
            }),
            (7, &|d| d.l32(16, 4)),
            (8, &|_| {}),
        ];
        for (k, (id, f)) in set.iter().enumerate() {
            let loc = start + k as u64;
            b.put(sec(loc), &desc(*id, loc, 512, f));
        }
    }
    let count = files.len() as u32;
    b.put(
        sec(LVID),
        &desc(9, LVID, 136, &|d| {
            d.put(16, &now.udf());
            d.l32(28, 1);
            // 次に使う番号
            d.l64(40, 18 + count as u64);
            d.l32(72, 1);
            d.l32(76, 48);
            d.l32(84, part as u32);
            app(d, 88);
            d.l32(120, count);
            d.l32(124, 3);
            d.put(128, &[2, 1, 2, 1, 2, 1]);
        }),
    );
    b.put(sec(LVID + 1), &desc(8, LVID + 1, 512, &|_| {}));
    let anchor = |loc: u64| {
        desc(2, loc, 512, &|d| {
            for (k, at) in [32, 48].iter().enumerate() {
                d.l32(16 + k * 8, 16 * SECTOR as u32);
                d.l32(20 + k * 8, *at);
            }
        })
    };
    b.put(sec(256), &anchor(256));
    let p = |n: u64| sec(PART + n);
    b.put(
        p(0),
        &desc(256, 0, 512, &|d| {
            d.put(16, &now.udf());
            d.l16(28, 3);
            d.l16(30, 3);
            d.l32(32, 1);
            d.l32(36, 1);
            d.put(48, CHARSET);
            d.put(112, &dstring(label, 128));
            d.put(240, CHARSET);
            d.put(304, &dstring(label, 32));
            d.l32(400, SECTOR as u32);
            d.l32(404, ROOT as u32);
            d.put(417, b"*OSTA UDF Compliant");
            d.put(440, &[2, 1, 3]);
        }),
    );
    b.put(p(1), &desc(8, 1, 512, &|_| {}));
    // フォルダー・ファイルの情報。`id` は一意の番号（ルートは 0）
    let entry = |loc: u64, dir: bool, links: u16, bytes: u64, data: u64, id: u64| {
        desc(261, loc, 184, &|d| {
            d.l16(20, 4);
            d.l16(24, 1);
            d.0[27] = if dir { 4 } else { 5 };
            d.l32(36, !0);
            d.l32(40, !0);
            d.l32(44, if dir { 0x14a5 } else { 0x1084 });
            d.l16(48, links);
            d.l64(56, bytes);
            d.l64(64, bytes.div_ceil(SECTOR as u64));
            for k in 0..3 {
                d.put(72 + k * 12, &now.udf());
            }
            d.l32(108, 1);
            app(d, 128);
            d.l64(160, id);
            d.l32(172, 8);
            d.l32(176, bytes as u32);
            d.l32(180, data as u32);
        })
    };
    // フォルダーの中の 1 行。name が空なら親
    let line = |loc: u64, name: &str, dir: bool, icb: u64, id: u64| {
        let n = if name.is_empty() { 0 } else { name.len() + 1 };
        desc(257, loc, (38 + n).div_ceil(4) * 4, &|d| {
            d.l16(16, 1);
            d.0[18] = if name.is_empty() {
                10
            } else if dir {
                2
            } else {
                0
            };
            d.0[19] = n as u8;
            d.l32(20, SECTOR as u32);
            d.l32(24, icb as u32);
            d.l32(32, id as u32);
            if n > 0 {
                d.0[38] = 8;
                d.put(39, name.as_bytes());
            }
        })
    };
    let mut folder = |at: u64, links: u16, id: u64, lines: Vec<Vec<u8>>| {
        let d = lines.concat();
        b.put(p(at), &entry(at, true, links, d.len() as u64, at + 1, id));
        b.put(p(at + 1), &d);
    };
    folder(
        ROOT,
        3,
        0,
        vec![
            line(ROOT + 1, "", true, ROOT, 0),
            line(ROOT + 1, "AUDIO_TS", true, AUDIO, 16),
            line(ROOT + 1, "VIDEO_TS", true, VIDEO, 17),
        ],
    );
    folder(AUDIO, 1, 16, vec![line(AUDIO + 1, "", true, ROOT, 0)]);
    let mut lines = vec![line(VIDEO + 1, "", true, ROOT, 0)];
    for (k, f) in files.iter().enumerate() {
        let k = k as u64;
        lines.push(line(VIDEO + 1, &f.name, false, FILES + k, 18 + k));
    }
    folder(VIDEO, 1, 17, lines);
    for (k, f) in files.iter().enumerate() {
        let k = k as u64;
        let e = entry(
            FILES + k,
            false,
            1,
            f.len * SECTOR as u64,
            f.at - PART,
            18 + k,
        );
        b.put(p(FILES + k), &e);
    }

    let mut tail = vec![0u8; (total - at) as usize * SECTOR];
    let end = tail.len() - SECTOR;
    tail[end..end + 512].copy_from_slice(&anchor(total - 1));
    Image {
        head: b.0,
        tail,
        total,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_and_names() {
        assert_eq!(date(1_798_243_200).0, [2026, 12, 26, 0, 0, 0]);
        assert_eq!(plain("朝の街"), "DVD_VIDEO");
        assert_eq!(plain("My Movie"), "MY_MOVIE");
        let d = dstring("朝の街", 32);
        assert_eq!((d[0], d[31], &d[1..3]), (16, 7, &[0x67, 0x1d][..]));
        assert_eq!(dstring(&"あ".repeat(40), 32)[31], 31);
        assert_eq!(crc(b"123456789"), 0x31c3);
    }
}
