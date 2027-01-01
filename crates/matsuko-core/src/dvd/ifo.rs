//! 再生の情報（IFO）を作る。VIDEO_TS.IFO（ディスク全体）と VTS_01_0.IFO（タイトル）。

use super::menu::Menu;
use super::vob::Map;
use super::{p16, p32, Standard, SECTOR};

/// ファイルの終わりを 16 セクター（読み取りエラーの訂正の単位）にそろえる。IFO と BUP が同じ傷で読めなくなるのを防ぐ
const ECC: usize = 16;

fn seal(b: &mut Vec<u8>) {
    let unit = ECC * SECTOR;
    b.resize(b.len().div_ceil(unit) * unit, 0);
}
/// 表をセクターの初めから足して、始まりのセクターを返す
fn table(b: &mut Vec<u8>, t: &[u8]) -> u32 {
    let at = b.len() / SECTOR;
    b.extend_from_slice(t);
    b.resize(b.len().div_ceil(SECTOR) * SECTOR, 0);
    at as u32
}

/// 1 つの PGC（再生の順番）。命令は前と後ろのどちらか 1 つだけ
fn pgc(map: Option<&Map>, pre: Option<[u8; 8]>, post: Option<[u8; 8]>) -> Vec<u8> {
    let cells = map.map_or(0, |m| m.cells.len());
    let mut b = vec![0u8; 0xec + 16];
    p32(&mut b, 4, map.map_or(0xc0, |m| m.standard.time(m.frames())));
    p16(&mut b, 0xe4, 0xec);
    p16(&mut b, 0xec, pre.is_some() as u16);
    p16(&mut b, 0xee, post.is_some() as u16);
    p16(&mut b, 0xf2, 15);
    if let Some(c) = pre.or(post) {
        b[0xf4..0xfc].copy_from_slice(&c);
    }
    let Some(m) = map else { return b };
    b[2] = cells as u8;
    b[3] = cells as u8;
    p16(&mut b, 0x0c, 0x8000);
    // 使わない字幕の色（黒）
    for k in 0..16 {
        p32(&mut b, 0xa4 + k * 4, 0x0010_8080);
    }
    p16(&mut b, 0xe6, 0xfc);
    b.extend((1..=cells).map(|c| c as u8));
    if b.len() % 2 == 1 {
        b.push(0);
    }
    let play = b.len();
    p16(&mut b, 0xe8, play as u16);
    p16(&mut b, 0xea, (play + cells * 24) as u16);
    for (k, c) in m.cells.iter().enumerate() {
        let (a, z) = (&m.vobus[c.a], &m.vobus[c.b]);
        let mut e = [0u8; 24];
        e[0] = if k == 0 { 0x02 } else { 0x08 };
        p32(&mut e, 4, m.standard.time(z.first + z.frames - a.first));
        p32(&mut e, 8, a.start as u32);
        p32(&mut e, 16, z.start as u32);
        p32(&mut e, 20, m.end(c.b) as u32);
        b.extend(e);
    }
    for k in 1..=cells {
        b.extend([0, 1, 0, k as u8]);
    }
    b
}

/// 位置の表（セルの一覧）と、VOBU の位置の表
fn menu_maps(b: &mut Vec<u8>, menu: &Menu) -> (u32, u32) {
    let n = menu.pages.len();
    let mut t = vec![0u8; 8];
    p16(&mut t, 0, n as u16);
    p32(&mut t, 4, (8 + n * 12 - 1) as u32);
    for (k, (a, z)) in menu.pages.iter().enumerate() {
        t.extend([0, k as u8 + 1, 1, 0]);
        t.extend(a.to_be_bytes());
        t.extend(z.to_be_bytes());
    }
    let cells = table(b, &t);
    let mut t = vec![0u8; 4];
    p32(&mut t, 0, (4 + n * 4 - 1) as u32);
    for (a, _) in &menu.pages {
        t.extend(a.to_be_bytes());
    }
    (cells, table(b, &t))
}

/// メニューのページ 1 つの再生の順番。絵を出したまま、ボタンを待つ
fn menu_pgc(page: usize, (a, z): (u32, u32), standard: Standard, wide: bool) -> Vec<u8> {
    let mut b = vec![0u8; 0xec];
    b[2] = 1;
    b[3] = 1;
    p32(&mut b, 4, standard.time(1));
    // 選んだボタンの枠（字幕）：4:3・ワイド・上下に帯・左右を切る
    p32(&mut b, 0x1c, if wide { 0x8000_0100 } else { 0x8000_0000 });
    // 色：0 黒・1 白・2 灰色
    for k in 0..16 {
        let c = [0x0010_8080, 0x00eb_8080, 0x00a0_8080];
        p32(&mut b, 0xa4 + k * 4, c[if k < 3 { k } else { 0 }]);
    }
    p16(&mut b, 0xe6, 0xec);
    p16(&mut b, 0xe8, 0xee);
    p16(&mut b, 0xea, 0xee + 24);
    b.extend([1, 0]);
    let mut e = [0u8; 24];
    e[0] = 0x02;
    // 止めたままにする
    e[2] = 0xff;
    p32(&mut e, 4, standard.time(1));
    p32(&mut e, 8, a);
    p32(&mut e, 16, a);
    p32(&mut e, 20, z);
    b.extend(e);
    b.extend([0, page as u8 + 1, 0, 1]);
    b
}

/// VTS_01_0.IFO
pub fn title_set(m: &Map, wide: bool, menu: Option<&Menu>) -> Vec<u8> {
    let n = m.cells.len();
    let mut b = vec![0u8; SECTOR];

    let mut t = vec![0u8; 12];
    p16(&mut t, 0, 1);
    p32(&mut t, 4, (12 + n * 4 - 1) as u32);
    p32(&mut t, 8, 12);
    for k in 1..=n {
        t.extend([0, 1, 0, k as u8]);
    }
    let ptt = table(&mut b, &t);

    // 終わったら止まる（Exit）。メニューがあれば戻る（CallSS）
    let end = match menu {
        Some(_) => [0x30, 8, 0, 0, 1, 0x83, 0, 0],
        None => [0x30, 1, 0, 0, 0, 0, 0, 0],
    };
    let g = pgc(Some(m), None, Some(end));
    let mut t = vec![0u8; 16];
    p16(&mut t, 0, 1);
    p32(&mut t, 4, (16 + g.len() - 1) as u32);
    t[8] = 0x81;
    p32(&mut t, 12, 16);
    t.extend(g);
    let pgci = table(&mut b, &t);

    // 時刻から位置を探す表。2048 個までなので、長いときは間を空ける
    let frame = m.standard.frame();
    let secs = m.frames() * frame / 90_000;
    let unit = secs.div_ceil(2000).max(1);
    let at: Vec<usize> = (1..=secs / unit)
        .filter_map(|k| m.near((k * unit * 90_000 + frame / 2) / frame))
        .collect();
    let cell = |v: usize| m.cells.iter().position(|c| (c.a..=c.b).contains(&v));
    let mut t = vec![0u8; 16];
    p16(&mut t, 0, 1);
    p32(&mut t, 4, (16 + at.len() * 4 - 1) as u32);
    p32(&mut t, 8, 12);
    t[12] = unit as u8;
    p16(&mut t, 14, at.len() as u16);
    for (k, v) in at.iter().enumerate() {
        let brk = at.get(k + 1).and_then(|x| cell(*x)) != cell(*v);
        let w = m.vobus[*v].start as u32 | if brk { 0x8000_0000 } else { 0 };
        t.extend(w.to_be_bytes());
    }
    let tmap = table(&mut b, &t);

    let mut t = vec![0u8; 8];
    p16(&mut t, 0, 1);
    p32(&mut t, 4, (8 + n * 12 - 1) as u32);
    for (k, c) in m.cells.iter().enumerate() {
        t.extend([0, 1, k as u8 + 1, 0]);
        t.extend((m.vobus[c.a].start as u32).to_be_bytes());
        t.extend((m.end(c.b) as u32).to_be_bytes());
    }
    let cadt = table(&mut b, &t);

    let mut t = vec![0u8; 4];
    p32(&mut t, 0, (4 + m.vobus.len() * 4 - 1) as u32);
    for v in &m.vobus {
        t.extend((v.start as u32).to_be_bytes());
    }
    let admap = table(&mut b, &t);

    if let Some(menu) = menu {
        // メニューのページの表（言語は日本語の 1 つ。1 ページ目が、リモコンの「メニュー」で開くもの）
        let n = menu.pages.len();
        let mut t = vec![0u8; 16];
        p16(&mut t, 0, 1);
        t[8..12].copy_from_slice(b"ja\0\x80");
        p32(&mut t, 12, 16);
        let (mut list, mut body) = (vec![0u8; 8 + n * 8], Vec::new());
        for (k, p) in menu.pages.iter().enumerate() {
            let at = list.len() + body.len();
            list[8 + k * 8] = if k == 0 { 0x83 } else { 0 };
            p32(&mut list, 12 + k * 8, at as u32);
            body.extend(menu_pgc(k, *p, m.standard, wide));
        }
        p16(&mut list, 0, n as u16);
        let len = list.len() + body.len();
        p32(&mut list, 4, len as u32 - 1);
        p32(&mut t, 4, (16 + len - 1) as u32);
        t.extend(list);
        t.extend(body);
        let ut = table(&mut b, &t);
        let (cells, map) = menu_maps(&mut b, menu);
        p32(&mut b, 0xd0, ut);
        p32(&mut b, 0xd8, cells);
        p32(&mut b, 0xdc, map);
    }
    seal(&mut b);

    let len = (b.len() / SECTOR) as u32;
    b[..12].copy_from_slice(b"DVDVIDEO-VTS");
    let front = menu.map_or(0, |x| (x.vob.len() / SECTOR) as u32);
    p32(&mut b, 0x0c, len * 2 + front + m.sectors as u32 - 1);
    p32(&mut b, 0x1c, len - 1);
    p16(&mut b, 0x20, 0x11);
    p32(&mut b, 0x80, 0x7ff);
    if menu.is_some() {
        p32(&mut b, 0xc0, len);
    }
    p32(&mut b, 0xc4, len + front);
    p32(&mut b, 0xc8, ptt);
    p32(&mut b, 0xcc, pgci);
    p32(&mut b, 0xd4, tmap);
    p32(&mut b, 0xe0, cadt);
    p32(&mut b, 0xe4, admap);
    // 映像：MPEG-2・720×480（PAL は 720×576）。16:9 は、4:3 のテレビでは上下に帯を付ける
    b[0x200] = if wide { 0x4e } else { 0x43 };
    if m.standard == Standard::Pal {
        b[0x200] |= 0x10;
    }
    if menu.is_some() {
        // メニューの映像は本編と同じ形。音声はなし、字幕（ボタンの枠）は 1 本
        b[0x100] = b[0x200];
        p16(&mut b, 0x154, 1);
    }
    // 音声：AC-3・48 kHz・2 チャンネルが 1 本
    p16(&mut b, 0x202, 1);
    p16(&mut b, 0x204, 0x00c1);
    b
}

/// VIDEO_TS.IFO。`title` は VTS_01_0.IFO
pub fn manager(title: &[u8], chapters: u16, menu: bool) -> Vec<u8> {
    let mut b = vec![0u8; SECTOR];
    // 入れたらすぐタイトル 1 を再生する（JumpTT 1）。メニューがあれば、それを開く（JumpSS）
    let go = if menu {
        [0x30, 6, 0, 1, 1, 0x83, 0, 0]
    } else {
        [0x30, 2, 0, 0, 0, 1, 0, 0]
    };
    let first = pgc(None, Some(go), None);
    b[0x400..0x400 + 0xfc].copy_from_slice(&first[..0xfc]);

    let mut t = vec![0u8; 20];
    p16(&mut t, 0, 1);
    p32(&mut t, 4, 19);
    t[8] = 0x3c;
    t[9] = 1;
    p16(&mut t, 10, chapters);
    t[14] = 1;
    t[15] = 1;
    let srpt = table(&mut b, &t);

    let mut t = vec![0u8; 20];
    p16(&mut t, 0, 1);
    p32(&mut t, 4, 0x313);
    p32(&mut t, 8, 12);
    p32(&mut t, 12, 0x307);
    t.extend(&title[0x100..0x400]);
    let atrt = table(&mut b, &t);
    seal(&mut b);

    let len = (b.len() / SECTOR) as u32;
    b[..12].copy_from_slice(b"DVDVIDEO-VMG");
    p32(&mut b, 0x0c, len * 2 - 1);
    p32(&mut b, 0x1c, len - 1);
    p16(&mut b, 0x20, 0x11);
    p16(&mut b, 0x26, 1);
    p16(&mut b, 0x28, 1);
    b[0x2a] = 1;
    p16(&mut b, 0x3e, 1);
    p32(&mut b, 0x80, 0x4fb);
    p32(&mut b, 0x84, 0x400);
    p32(&mut b, 0xc4, srpt);
    p32(&mut b, 0xd0, atrt);
    // タイトルの始まり（VIDEO_TS.IFO から数える）
    p32(&mut b, srpt as usize * SECTOR + 16, len * 2);
    b
}
