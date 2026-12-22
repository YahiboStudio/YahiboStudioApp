//! ISO ファイルを DVD に書き込む。
//!
//! - Windows：OS の IMAPI2（COM）
//! - Mac：OS の `drutil`（ドライブとディスクの状態）と `hdiutil burn`
//! - Linux：dvd+rw-tools の `dvd+rw-mediainfo` と `growisofs`（入っているときだけ）
//!
//! どれも、ISO をそのまま（ディスクを閉じて）書く。DVD-Video の形は matsuko-core の dvd が作る。

use std::path::Path;
use std::sync::atomic::AtomicBool;

use serde::Serialize;

#[cfg(windows)]
#[path = "win.rs"]
mod os;
#[cfg(target_os = "macos")]
#[path = "mac.rs"]
mod os;
#[cfg(not(any(windows, target_os = "macos")))]
#[path = "linux.rs"]
mod os;

#[cfg(not(windows))]
mod cli;

/// DVD の 1 セクター
pub const SECTOR: u64 = 2048;
pub const CANCELED: &str = "中止しました";
const NO_DISC: &str = "ディスクが入っていません";
const USED: &str = "書き込めないディスクです。何も書き込まれていない DVD を入れてください";
const SMALL: &str = "ディスクの容量が足りません";

/// 書き込めるドライブ
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Drive {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// ディスクが入っていない
    #[default]
    None,
    /// 何も書かれていない
    Blank,
    /// 書かれているが、消して書き直せる（DVD-RW・DVD+RW）
    Rewritable,
    /// 書けない（書き込み済みの DVD-R、DVD でないものなど）
    Used,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Media {
    pub state: State,
    /// 種類の名前（DVD-R など）。わからなければ空
    pub kind: String,
    /// 書き込めるセクター数。わからなければ None
    pub sectors: Option<u64>,
}

/// 書き込みの進み具合
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Step {
    /// 前のデータを消している
    Erase,
    /// 書き込み中（0〜1）
    Write(f64),
    /// 書き込みのあとの、ディスクを閉じる処理
    Close,
}

/// 書き込めるドライブの一覧
pub fn drives() -> Result<Vec<Drive>, String> {
    os::drives()
}

/// 入っているディスクの状態
pub fn media(drive: &str) -> Result<Media, String> {
    os::media(drive)
}

/// ISO を書き込む。`erase` は、書き直せるディスクの今のデータを消してよいか。
/// 途中で中止すると、書き直せないディスクは使えなくなる
pub fn burn(
    drive: &str,
    iso: &Path,
    erase: bool,
    cancel: &AtomicBool,
    mut step: impl FnMut(Step),
) -> Result<(), String> {
    let size = std::fs::metadata(iso)
        .map_err(|e| format!("ISO ファイルを読めませんでした：{e}"))?
        .len();
    let m = media(drive)?;
    check(&m, size, erase)?;
    os::burn(drive, iso, &m, cancel, &mut step)
}

/// 書き込んでよいディスクか
fn check(m: &Media, size: u64, erase: bool) -> Result<(), String> {
    match m.state {
        State::None => return Err(NO_DISC.into()),
        State::Used => return Err(USED.into()),
        State::Rewritable if !erase => return Err("データが書き込まれているディスクです".into()),
        _ => {}
    }
    if m.sectors.is_some_and(|s| s < size.div_ceil(SECTOR)) {
        return Err(SMALL.into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_erases_without_consent() {
        let m = |state, sectors| Media {
            state,
            sectors,
            ..Default::default()
        };
        assert!(check(&m(State::Blank, Some(2)), 4096, false).is_ok());
        assert!(check(&m(State::Blank, None), 4096, false).is_ok());
        assert_eq!(
            check(&m(State::Blank, Some(1)), 4096, false).unwrap_err(),
            SMALL
        );
        assert!(check(&m(State::Rewritable, Some(2)), 4096, false).is_err());
        assert!(check(&m(State::Rewritable, Some(2)), 4096, true).is_ok());
        assert_eq!(check(&m(State::Used, Some(2)), 1, true).unwrap_err(), USED);
        assert_eq!(check(&m(State::None, None), 1, true).unwrap_err(), NO_DISC);
    }
}
