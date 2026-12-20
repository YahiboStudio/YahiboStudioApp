//! 処理の途中で落ちたときの印。
//!
//! 小さなファイルをメモリーに写し（memory map）、いま処理しているプラグインの場所を書く。
//! 写したファイルへの書き込みは OS が持っているので、アプリが落ちても残る（電源が落ちたときは残らないことがある）。
//! 音声のスレッドでも待たないように、ほかで使っているときは書かない（try_lock）。
use memmap2::MmapMut;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

/// [長さ u32（リトルエンディアン）][場所の UTF-8]
const SIZE: usize = 4096;
static MAP: OnceLock<Mutex<MmapMut>> = OnceLock::new();

fn read(b: &[u8]) -> Option<String> {
    let n = u32::from_le_bytes(b.get(0..4)?.try_into().ok()?) as usize;
    if n == 0 || 4 + n > b.len() {
        return None;
    }
    String::from_utf8(b[4..4 + n].to_vec()).ok()
}

/// 起動したとき：前に処理の途中で落ちたプラグインがあれば、その場所を返す。そのあと印のファイルを用意する
pub fn init(file: &Path) -> Option<String> {
    let crashed = std::fs::read(file).ok().and_then(|b| read(&b));
    let f = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(file)
        .ok()?;
    if f.set_len(SIZE as u64).is_ok() {
        // SAFETY: アプリのデータのフォルダーにある、このアプリだけが使うファイル
        if let Ok(mut m) = unsafe { MmapMut::map_mut(&f) } {
            m[0..4].fill(0);
            let _ = m.flush();
            let _ = MAP.set(Mutex::new(m));
        }
    }
    crashed
}

/// プラグインの処理に入る
pub fn enter(path: &str) {
    let Some(Ok(mut m)) = MAP.get().map(|m| m.try_lock()) else {
        return;
    };
    let b = path.as_bytes();
    let n = b.len().min(SIZE - 4);
    if m[4..4 + n] != b[..n] {
        m[4..4 + n].copy_from_slice(&b[..n]);
    }
    m[0..4].copy_from_slice(&(n as u32).to_le_bytes());
}

/// プラグインの処理から出る
pub fn leave() {
    if let Some(Ok(mut m)) = MAP.get().map(|m| m.try_lock()) {
        m[0..4].fill(0);
    }
}

/// `enter` してから f を呼び、`leave` する
pub fn within<T>(path: &str, f: impl FnOnce() -> T) -> T {
    enter(path);
    let r = f();
    leave();
    r
}

#[cfg(test)]
mod tests {
    #[test]
    fn mark_survives_in_file() {
        let d = std::env::temp_dir().join(format!("mk-crash-{}", std::process::id()));
        let _ = std::fs::remove_file(&d);
        assert_eq!(super::init(&d), None);
        super::enter("/x/bad.clap");
        // 落ちたときと同じ：leave せずにファイルを読む
        let b = std::fs::read(&d).unwrap();
        assert_eq!(super::read(&b).as_deref(), Some("/x/bad.clap"));
        super::leave();
        let b = std::fs::read(&d).unwrap();
        assert_eq!(super::read(&b), None);
        let _ = std::fs::remove_file(&d);
    }
}
