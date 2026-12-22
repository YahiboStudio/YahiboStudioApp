//! Linux：dvd+rw-tools（dvd+rw-mediainfo・growisofs・dvd+rw-format）を使う。アプリには入れず、入っていれば使う。

use std::path::Path;
use std::process::Command;
use std::sync::atomic::AtomicBool;

use crate::cli::{cdrom_info, growisofs_percent, mediainfo, output, run};
use crate::{Drive, Media, State, Step, CANCELED};

pub fn drives() -> Result<Vec<Drive>, String> {
    // ドライブがなければファイルもない
    let t = std::fs::read_to_string("/proc/sys/dev/cdrom/info").unwrap_or_default();
    Ok(cdrom_info(&t)
        .into_iter()
        .map(|n| {
            let read = |f: &str| {
                std::fs::read_to_string(format!("/sys/block/{n}/device/{f}")).unwrap_or_default()
            };
            let name = format!("{} {}", read("vendor").trim(), read("model").trim());
            Drive {
                name: match name.trim() {
                    "" => n.clone(),
                    s => s.into(),
                },
                id: format!("/dev/{n}"),
            }
        })
        .collect())
}

pub fn media(drive: &str) -> Result<Media, String> {
    match output(Command::new("dvd+rw-mediainfo").arg(drive)) {
        Ok((s, _)) => Ok(mediainfo(&s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Err("DVD に書き込むには、dvd+rw-tools をインストールしてください".into())
        }
        Err(e) => Err(format!("ドライブを確認できませんでした：{e}")),
    }
}

pub fn burn(
    drive: &str,
    iso: &Path,
    m: &Media,
    cancel: &AtomicBool,
    step: &mut dyn FnMut(Step),
) -> Result<(), String> {
    let fail = |e: String| match e.as_str() {
        CANCELED => e,
        _ => format!("ディスクに書き込めませんでした：{e}"),
    };
    // 順に書く形の DVD-RW は、先に消さないと書き直せない
    if m.state == State::Rewritable && m.kind.contains("DVD-RW Sequential") {
        step(Step::Erase);
        let mut c = Command::new("dvd+rw-format");
        run(c.arg("-blank").arg(drive), cancel, |_| {}).map_err(fail)?;
    }
    let mut c = Command::new("growisofs");
    // -dvd-compat：ディスクを閉じて、DVD プレーヤーで読めるようにする
    c.arg("-dvd-compat");
    if m.state == State::Rewritable {
        // 今のデータがあっても、確かめずに書く（画面で確認済み）
        c.arg("-use-the-force-luke=tty");
    }
    let mut to = std::ffi::OsString::from(format!("{drive}="));
    to.push(iso);
    c.arg("-Z").arg(to);
    run(&mut c, cancel, |l| {
        if let Some(p) = growisofs_percent(l) {
            step(Step::Write(p));
        } else if l.contains("flushing cache") || l.contains("closing") {
            step(Step::Close);
        }
    })
    .map_err(fail)
}
