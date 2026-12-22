//! Mac：OS に入っている drutil と hdiutil を使う。

use std::path::Path;
use std::process::Command;
use std::sync::atomic::AtomicBool;

use crate::cli::{drutil_drives, drutil_media, hdiutil_percent, output, run};
use crate::{Drive, Media, State, Step, CANCELED};

fn drutil(args: &[&str]) -> Result<String, String> {
    output(Command::new("/usr/bin/drutil").args(args))
        .map(|(s, _)| s)
        .map_err(|e| format!("ドライブを確認できませんでした：{e}"))
}

pub fn drives() -> Result<Vec<Drive>, String> {
    Ok(drutil_drives(&drutil(&["list"])?))
}

pub fn media(drive: &str) -> Result<Media, String> {
    Ok(drutil_media(&drutil(&["-drive", drive, "status"])?))
}

pub fn burn(
    _drive: &str,
    iso: &Path,
    m: &Media,
    cancel: &AtomicBool,
    step: &mut dyn FnMut(Step),
) -> Result<(), String> {
    let mut c = Command::new("/usr/bin/hdiutil");
    c.args(["burn", "-puppetstrings", "-noverifyburn", "-forceclose"]);
    if m.state == State::Rewritable {
        c.arg("-erase");
    }
    c.arg(iso);
    let mut best = 0.0;
    run(&mut c, cancel, |l| match hdiutil_percent(l) {
        Some(p) if p < 0.0 && best > 0.9 => step(Step::Close),
        Some(p) if p > best => {
            best = p;
            step(Step::Write(p.min(1.0)));
        }
        _ => {}
    })
    .map_err(|e| match e.as_str() {
        CANCELED => e,
        _ => format!("ディスクに書き込めませんでした：{e}"),
    })
}
