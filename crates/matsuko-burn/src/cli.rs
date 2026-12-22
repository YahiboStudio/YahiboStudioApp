//! コマンドで書き込む OS（Mac・Linux）の共通の部分：実行と、出力の読み取り。
//! 読み取りは、どの OS でもテストできるように、両方の OS の分をここに置く。
#![cfg_attr(not(test), allow(dead_code))]

use std::io::Read;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;

use crate::{Drive, Media, State, CANCELED};

/// 実行して、出力（標準出力とエラー出力）と終わり方を返す
pub fn output(cmd: &mut Command) -> std::io::Result<(String, ExitStatus)> {
    // 表示の言葉を英語にそろえる
    let o = cmd.env("LC_ALL", "C").stdin(Stdio::null()).output()?;
    let mut s = String::from_utf8_lossy(&o.stdout).into_owned();
    s.push_str(&String::from_utf8_lossy(&o.stderr));
    Ok((s, o.status))
}

/// 実行し、出力を 1 行ずつ渡す（進み具合は CR で区切られることもある）。失敗したら最後の数行を返す
pub fn run(
    cmd: &mut Command,
    cancel: &AtomicBool,
    mut line: impl FnMut(&str),
) -> Result<(), String> {
    let mut child = cmd
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let (tx, rx) = mpsc::channel();
    let pipes: [Option<Box<dyn Read + Send>>; 2] = [
        child.stdout.take().map(|p| Box::new(p) as _),
        child.stderr.take().map(|p| Box::new(p) as _),
    ];
    for mut p in pipes.into_iter().flatten() {
        let tx = tx.clone();
        std::thread::spawn(move || {
            let (mut buf, mut cur) = ([0u8; 4096], vec![]);
            while let Ok(n) = p.read(&mut buf) {
                for &b in &buf[..n] {
                    if b == b'\n' || b == b'\r' {
                        let _ = tx.send(String::from_utf8_lossy(&cur).into_owned());
                        cur.clear();
                    } else {
                        cur.push(b);
                    }
                }
                if n == 0 {
                    break;
                }
            }
            let _ = tx.send(String::from_utf8_lossy(&cur).into_owned());
        });
    }
    drop(tx);
    let mut tail: Vec<String> = vec![];
    let mut stopped = false;
    loop {
        if !stopped && cancel.load(Ordering::Relaxed) {
            stopped = true;
            stop(&mut child);
        }
        match rx.recv_timeout(Duration::from_millis(200)) {
            Ok(l) if l.trim().is_empty() => {}
            Ok(l) => {
                line(&l);
                tail.push(l);
                if tail.len() > 4 {
                    tail.remove(0);
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    let st = child.wait().map_err(|e| e.to_string())?;
    match (stopped, st.success()) {
        (true, _) => Err(CANCELED.into()),
        (_, true) => Ok(()),
        _ => Err(tail.join(" ")),
    }
}

/// 途中で止める。ドライブを使える状態に戻せるように、まず終わりの合図を送る
fn stop(child: &mut Child) {
    let ok = Command::new("kill")
        .args(["-INT", &child.id().to_string()])
        .status()
        .is_ok_and(|s| s.success());
    if !ok {
        let _ = child.kill();
    }
}

/// 「名前: 値」の値
fn field<'a>(text: &'a str, name: &str) -> Option<&'a str> {
    let i = text.find(name)?;
    text[i + name.len()..].lines().next().map(str::trim)
}
fn number(s: &str) -> Option<u64> {
    let d: String = s
        .trim_start()
        .chars()
        .take_while(char::is_ascii_digit)
        .collect();
    d.parse().ok()
}

/// Mac：`drutil status` の出力
pub fn drutil_media(text: &str) -> Media {
    let kind = field(text, "Type:").unwrap_or_default();
    let kind = kind.split("  ").next().unwrap_or_default().trim();
    if kind.is_empty() || kind.starts_with("No Media") {
        return Media::default();
    }
    let w = field(text, "Writability:").unwrap_or_default();
    let has = |k: &str| w.split(',').any(|x| x.trim() == k);
    let blocks = |name: &str| {
        let l = field(text, name)?;
        number(l.split("blocks:").nth(1)?)
    };
    let (free, used) = (blocks("Space Free:"), blocks("Space Used:"));
    let state = match () {
        _ if !kind.starts_with("DVD") || kind == "DVD-ROM" => State::Used,
        _ if has("blank") => State::Blank,
        _ if kind.contains("RW") || kind.contains("RAM") => State::Rewritable,
        _ => State::Used,
    };
    Media {
        state,
        kind: kind.into(),
        sectors: match state {
            State::Rewritable => free.zip(used).map(|(a, b)| a + b),
            _ => free,
        },
    }
}

/// Mac：`drutil list` の出力（1 行目は見出し）。hdiutil はいつも 1 台目に書くので、1 台目だけ
pub fn drutil_drives(text: &str) -> Vec<Drive> {
    text.lines()
        .filter_map(|l| {
            let l = l.trim();
            let (n, rest) = l.split_once(char::is_whitespace)?;
            n.parse::<u32>().ok()?;
            // 「メーカー 製品  Rev  Bus  SupportLevel」。後ろの 3 つを落とす
            let w: Vec<&str> = rest.split_whitespace().collect();
            let keep = w.len().saturating_sub(3).max(1).min(w.len());
            Some(Drive {
                id: n.into(),
                name: w[..keep].join(" "),
            })
        })
        .take(1)
        .collect()
}

/// Mac：`hdiutil burn -puppetstrings` の進み具合（0〜1）。書き込みが終わったあとは -1 が来る
pub fn hdiutil_percent(l: &str) -> Option<f64> {
    let v: f64 = l.trim().strip_prefix("PERCENT:")?.trim().parse().ok()?;
    Some(v / 100.0)
}

/// Linux：/proc/sys/dev/cdrom/info から、DVD-R を書けるドライブ（sr0 など）
pub fn cdrom_info(text: &str) -> Vec<String> {
    let row = |name: &str| -> Vec<&str> {
        text.lines()
            .find_map(|l| l.strip_prefix(name))
            .map(|l| l.split_whitespace().collect())
            .unwrap_or_default()
    };
    let write = row("Can write DVD-R:");
    row("drive name:")
        .iter()
        .zip(write)
        .filter(|(_, w)| *w == "1")
        .map(|(n, _)| n.to_string())
        .collect()
}

/// Linux：`dvd+rw-mediainfo` の出力
pub fn mediainfo(text: &str) -> Media {
    // 例：「 Mounted Media:         11h, DVD-R Sequential」
    let Some((code, name)) = field(text, "Mounted Media:").and_then(|l| l.split_once(',')) else {
        return Media::default();
    };
    let blank = field(text, "Disc status:").is_some_and(|s| s.starts_with("blank"));
    // DVD-RAM・DVD-RW（上書き・順次）・DVD+RW
    let rw = matches!(code.trim(), "12h" | "13h" | "14h" | "17h" | "1Ah");
    let r = matches!(code.trim(), "11h" | "15h" | "16h" | "1Bh" | "2Bh");
    let state = match (blank, rw, r) {
        (true, true, _) | (true, _, true) => State::Blank,
        (false, true, _) => State::Rewritable,
        _ => State::Used,
    };
    // 「 Free Blocks:           2297888*2KB」。書き直せるものは使用中の分も使えるので、数えない
    let free = field(text, "Free Blocks:").and_then(number);
    Media {
        state,
        kind: name.trim().into(),
        sectors: free.filter(|_| state == State::Blank),
    }
}

/// Linux：growisofs の進み具合。例：「 1048576/4706074624 ( 0.0%) @0.0x, remaining …」
pub fn growisofs_percent(l: &str) -> Option<f64> {
    let (a, b) = l.trim().split_once('/')?;
    let (a, b) = (a.parse::<f64>().ok()?, number(b)? as f64);
    (b > 0.0).then(|| (a / b).min(1.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_drutil() {
        let blank = " Vendor   Product           Rev \n HL-DT-ST DVDRW  GX30N      RP09\n\n           Type: DVD-R                Name: /dev/disk2\n       Sessions: 1                  Tracks: 1 \n   Overwritable:   00:00:00         blocks:        0 /   0.00MB /   0.00MiB\n     Space Free:  510:28:38         blocks:  2297888 /   4.71GB /   4.38GiB\n     Space Used:   00:00:00         blocks:        0 /   0.00MB /   0.00MiB\n    Writability: appendable, blank\n";
        let m = drutil_media(blank);
        assert_eq!(
            (m.state, m.kind.as_str(), m.sectors),
            (State::Blank, "DVD-R", Some(2_297_888))
        );
        let used = blank.replace("appendable, blank", "");
        assert_eq!(drutil_media(&used).state, State::Used);
        let rw = blank
            .replace("DVD-R ", "DVD+RW")
            .replace("appendable, blank", "overwritable");
        assert_eq!(drutil_media(&rw).state, State::Rewritable);
        assert_eq!(
            drutil_media(&blank.replace("DVD-R ", "CD-R  ")).state,
            State::Used
        );
        assert_eq!(
            drutil_media(" Vendor Product Rev\n\n           Type: No Media Inserted\n").state,
            State::None
        );
        let list = "   Vendor   Product           Rev   Bus       SupportLevel\n 1 HL-DT-ST DVDRW  GX30N      RP09  USB       Unsupported\n";
        assert_eq!(
            drutil_drives(list),
            [Drive {
                id: "1".into(),
                name: "HL-DT-ST DVDRW GX30N".into()
            }]
        );
        assert_eq!(hdiutil_percent("PERCENT:12.500000"), Some(0.125));
        assert_eq!(hdiutil_percent("MESSAGE:Burning"), None);
    }

    #[test]
    fn reads_dvd_rw_tools() {
        let info = "CD-ROM information, Id: cdrom.c 3.20\n\ndrive name:\t\tsr1\tsr0\ndrive speed:\t\t24\t24\nCan write DVD-R:\t0\t1\n";
        assert_eq!(cdrom_info(info), ["sr0"]);
        let r = "INQUIRY: [HL-DT-ST][DVDRAM GH24NSD1][LG00]\nGET [CURRENT] CONFIGURATION:\n Mounted Media:         11h, DVD-R Sequential\nREAD DISC INFORMATION:\n Disc status:           blank\nREAD TRACK INFORMATION[#1]:\n Track State:           blank\n Free Blocks:           2297888*2KB\n";
        let m = mediainfo(r);
        assert_eq!(
            (m.state, m.kind.as_str(), m.sectors),
            (State::Blank, "DVD-R Sequential", Some(2_297_888))
        );
        assert_eq!(
            mediainfo(&r.replace("status:           blank", "status:           complete")).state,
            State::Used
        );
        let rw = r
            .replace("11h, DVD-R", "14h, DVD-RW")
            .replace("status:           blank", "status:           complete");
        assert_eq!(mediainfo(&rw).state, State::Rewritable);
        assert_eq!(
            mediainfo(":-( no media mounted, exiting...").state,
            State::None
        );
        assert_eq!(
            growisofs_percent(" 1024/4096 (25.0%) @1x, remaining 0:10"),
            Some(0.25)
        );
        assert_eq!(growisofs_percent("/dev/sr0: flushing cache"), None);
    }

    #[test]
    fn cancel_stops_the_command() {
        let c = AtomicBool::new(true);
        let t = std::time::Instant::now();
        let r = run(Command::new("sleep").arg("20"), &c, |_| {});
        assert_eq!(r.unwrap_err(), CANCELED);
        assert!(t.elapsed() < Duration::from_secs(5));
    }
}
