//! dvd+rw-tools の代わりのスクリプトを置いて、書き込みの流れを通しで確かめる（本物のドライブは使わない）
#![cfg(target_os = "linux")]

use matsuko_burn::{burn, media, State, Step};
use std::os::unix::fs::PermissionsExt;
use std::sync::atomic::AtomicBool;

#[test]
fn erases_writes_and_closes() {
    let d = std::env::temp_dir().join(format!("matsuko-burn-t-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    let log = d.join("log");
    let tool = |name: &str, body: &str| {
        let p = d.join(name);
        let s = format!(
            "#!/bin/sh\necho \"{name} $*\" >>{}\n{body}\n",
            log.display()
        );
        std::fs::write(&p, s).unwrap();
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
    };
    tool("dvd+rw-mediainfo", "echo ' Mounted Media:         14h, DVD-RW Sequential'\necho ' Disc status:           complete'");
    tool("dvd+rw-format", "");
    tool(
        "growisofs",
        "printf ' 0/4096 ( 0.0%%) @0x\\r 2048/4096 (50.0%%) @4x\\r'\necho '/dev/x: flushing cache'",
    );
    let path = std::env::var("PATH").unwrap_or_default();
    std::env::set_var("PATH", format!("{}:{path}", d.display()));
    let iso = d.join("a.iso");
    std::fs::write(&iso, [0u8; 4096]).unwrap();
    assert_eq!(media("/dev/x").unwrap().state, State::Rewritable);

    // 消してよいと言われていなければ、何も書かない
    let no = AtomicBool::new(false);
    assert!(burn("/dev/x", &iso, false, &no, |_| {}).is_err());
    let read = || std::fs::read_to_string(&log).unwrap();
    assert!(!read().contains("growisofs") && !read().contains("format"));

    let mut steps = vec![];
    burn("/dev/x", &iso, true, &no, |s| steps.push(s)).unwrap();
    assert_eq!(
        steps,
        [Step::Erase, Step::Write(0.0), Step::Write(0.5), Step::Close]
    );
    assert!(read().contains("dvd+rw-format -blank /dev/x"));
    assert!(read().contains(&format!("-Z /dev/x={}", iso.display())));

    tool("growisofs", "echo ':-( write failed' >&2\nexit 1");
    let e = burn("/dev/x", &iso, true, &no, |_| {}).unwrap_err();
    assert!(e.contains("write failed"), "{e}");
    let _ = std::fs::remove_dir_all(&d);
}
