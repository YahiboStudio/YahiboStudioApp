//! 書き出しの結合テスト：実際に FFmpeg で書き出し、ffprobe で長さ・形式・解像度を確かめる。
//! 素材は FFmpeg の lavfi で作る（リポジトリにファイルを入れない）。
//! FFmpeg が見つからなければ（MATSUKO_FFMPEG_DIR か PATH）、何もせずに通す。

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;

use matsuko_core::dvd::Standard;
use matsuko_core::export::{Fps, Settings, TitleImage};
use matsuko_core::model::{Clip, ClipType, Media, Project, Track, TrackKind, Transition};
use matsuko_core::run::export;

fn tool(name: &str) -> Option<PathBuf> {
    let file = format!("{name}{}", std::env::consts::EXE_SUFFIX);
    let p = match std::env::var_os("MATSUKO_FFMPEG_DIR") {
        Some(d) => PathBuf::from(d).join(&file),
        None => PathBuf::from(&file),
    };
    Command::new(&p)
        .arg("-version")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|_| p)
}

fn ff(ffmpeg: &Path, args: &[&str]) {
    let o = Command::new(ffmpeg)
        .args(["-hide_banner", "-v", "error", "-y"])
        .args(args)
        .output()
        .unwrap();
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
}

/// ffprobe で調べる：[長さ, 映像のコーデック, 幅, 高さ, フレーム数, 音声のコーデック, チャンネル数]
fn probe(ffprobe: &Path, f: &Path) -> serde_json::Value {
    let o = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-count_frames",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(f)
        .output()
        .unwrap();
    assert!(o.status.success());
    serde_json::from_slice(&o.stdout).unwrap()
}

fn stream<'a>(v: &'a serde_json::Value, ty: &str) -> Option<&'a serde_json::Value> {
    v["streams"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["codec_type"] == ty)
}

struct Fixture {
    dir: PathBuf,
    project: Project,
    titles: Vec<TitleImage>,
}

fn fixture(ffmpeg: &Path, name: &str) -> Fixture {
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    ff(
        ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "testsrc=size=640x360:rate=25",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=44100",
            "-t",
            "10",
            "-pix_fmt",
            "yuv420p",
            "-shortest",
            &p("a.mp4"),
        ],
    );
    ff(
        ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=1920x1080:rate=30",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=660:sample_rate=48000",
            "-t",
            "6",
            "-pix_fmt",
            "yuv420p",
            "-shortest",
            &p("b.mp4"),
        ],
    );
    ff(
        ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "smptebars=size=800x600",
            "-frames:v",
            "1",
            &p("img.png"),
        ],
    );
    ff(
        ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=220:sample_rate=48000",
            "-t",
            "12",
            &p("bgm.wav"),
        ],
    );
    // テロップの画像（画面と同じ大きさの透明な画像と、流れる文字の部分）
    ff(
        ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=yellow@0.6:s=640x360,format=rgba",
            "-frames:v",
            "1",
            &p("title.png"),
        ],
    );
    ff(
        ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=white@0.9:s=640x120,format=rgba",
            "-frames:v",
            "1",
            &p("credit.png"),
        ],
    );

    let m = |id: &str, k: &str, f: &str, d: f64| Media {
        id: id.into(),
        n: id.into(),
        k: k.into(),
        d,
        file: 1,
        path: Some(p(f)),
        ..Default::default()
    };
    let c =
        |id: &str, tr: &str, mid: Option<&str>, kind: ClipType, start: f64, a: f64, b: f64| Clip {
            id: id.into(),
            tr: tr.into(),
            kind,
            m: mid.map(String::from),
            start,
            src_in: a,
            src_out: b,
            ..Default::default()
        };
    let tr = |id: &str, kind: TrackKind| Track {
        id: id.into(),
        kind,
        h: 40.0,
        ..Default::default()
    };
    let project = Project {
        v: 2,
        media: vec![
            m("a", "映像", "a.mp4", 10.0),
            m("b", "映像", "b.mp4", 6.0),
            m("img", "画像", "img.png", 0.0),
            m("bgm", "音声", "bgm.wav", 12.0),
        ],
        tracks: vec![
            tr("V3", TrackKind::Video),
            tr("V2", TrackKind::Video),
            tr("V1", TrackKind::Video),
            tr("A1", TrackKind::Audio),
            tr("A2", TrackKind::Audio),
        ],
        clips: vec![
            c("c1", "V1", Some("a"), ClipType::Media, 0.0, 2.0, 6.0),
            c("c1a", "A1", Some("a"), ClipType::Media, 0.0, 2.0, 6.0),
            Clip {
                scale: Some(80.0),
                rot: Some(5.0),
                op: Some(90.0),
                // つなぎ目のトランジション（前のクリップの終わりより後ろ・後ろのクリップの頭より前も使う）
                xin: Some(Transition {
                    k: "wipeleft".into(),
                    d: 1.0,
                }),
                ..c("c2", "V1", Some("b"), ClipType::Media, 4.0, 1.0, 5.0)
            },
            c("c2a", "A1", Some("b"), ClipType::Media, 4.0, 1.0, 5.0),
            Clip {
                xin: Some(Transition {
                    k: "circleopen".into(),
                    d: 1.5,
                }),
                ..c("c3", "V1", Some("img"), ClipType::Media, 8.0, 0.0, 2.0)
            },
            c("t1", "V2", None, ClipType::Title, 1.0, 0.0, 2.0),
            c("cr", "V2", None, ClipType::Title, 6.0, 0.0, 3.0),
            c("adj", "V3", None, ClipType::Adj, 0.0, 0.0, 10.0),
            Clip {
                vol: Some(-12.0),
                ..c("bg", "A2", Some("bgm"), ClipType::Media, 0.0, 0.0, 10.0)
            },
        ],
        ..Default::default()
    };
    let titles = vec![
        TitleImage {
            clip: "t1".into(),
            path: dir.join("title.png"),
            scroll: false,
            anim_in: None,
            anim_out: None,
        },
        TitleImage {
            clip: "cr".into(),
            path: dir.join("credit.png"),
            scroll: true,
            anim_in: None,
            anim_out: None,
        },
    ];
    Fixture {
        dir,
        project,
        titles,
    }
}

fn settings(from: f64, to: f64) -> Settings {
    Settings {
        width: 640,
        height: 360,
        fps: Fps::parse("30 fps"),
        from,
        to,
        audio_only: false,
        video_bitrate: 2_000_000,
        audio_bitrate: 128_000,
        audio_rate: 48_000,
        luts: Default::default(),
        decos: Default::default(),
        stabs: Default::default(),
        mattes: Default::default(),
        mask_dir: Default::default(),
        audio_pcm: None,
        tune: Default::default(),
        alpha: false,
    }
}

#[test]
fn exports_the_whole_programme() {
    let (Some(ffmpeg), Some(ffprobe)) = (tool("ffmpeg"), tool("ffprobe")) else {
        eprintln!("FFmpeg が見つからないため、書き出しの結合テストを省きます");
        return;
    };
    let fx = fixture(&ffmpeg, "all");
    let out = fx.dir.join("out.mp4");
    let mut last = 0.0;
    let mut steps = 0;
    // 1つ目のエンコーダーは存在しないので、2つ目以降に切り替わることも確かめる
    let encs: Vec<String> = ["no_such_encoder", "libopenh264", "libx264"]
        .map(String::from)
        .to_vec();
    let done = export(
        &ffmpeg,
        &fx.project,
        &fx.titles,
        &settings(0.0, 10.0),
        &fx.dir.join("work"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |p| {
            assert!(p + 1e-9 >= last, "進み具合が戻った：{last} → {p}");
            last = p;
            steps += 1;
        },
    )
    .unwrap();
    assert_ne!(done.encoder, "no_such_encoder");
    assert_eq!(last, 1.0);
    assert!(steps > 5);
    let v = probe(&ffprobe, &out);
    let dur: f64 = v["format"]["duration"].as_str().unwrap().parse().unwrap();
    assert!((dur - 10.0).abs() < 0.1, "長さ {dur}");
    let vs = stream(&v, "video").unwrap();
    assert_eq!(vs["codec_name"], "h264");
    assert_eq!(
        (vs["width"].as_u64(), vs["height"].as_u64()),
        (Some(640), Some(360))
    );
    assert_eq!(vs["nb_read_frames"], "300");
    let au = stream(&v, "audio").unwrap();
    assert_eq!(au["codec_name"], "aac");
    assert_eq!(au["channels"], 2);
    eprintln!(
        "書き出し：{:.2} 秒（エンコーダー {}）",
        done.elapsed, done.encoder
    );
    // MATSUKO_KEEP_EXPORT があれば、目で確かめられるように残す
    if std::env::var_os("MATSUKO_KEEP_EXPORT").is_some() {
        eprintln!("残しました：{}", out.display());
    } else {
        let _ = std::fs::remove_dir_all(&fx.dir);
    }
}

/// H.265・AV1：区間をつないでも、最後まで読めて、フレームの数が合う
#[test]
fn exports_hevc_and_av1() {
    let (Some(ffmpeg), Some(ffprobe)) = (tool("ffmpeg"), tool("ffprobe")) else {
        return;
    };
    let have = Command::new(&ffmpeg)
        .args(["-hide_banner", "-encoders"])
        .output()
        .unwrap();
    let have = String::from_utf8_lossy(&have.stdout).into_owned();
    let fx = fixture(&ffmpeg, "modern");
    for (enc, codec, ext, tag) in [
        ("libx265", "hevc", "mp4", "hvc1"),
        ("libsvtav1", "av1", "mp4", "av01"),
        ("libsvtav1", "av1", "webm", ""),
    ] {
        if !have.contains(enc) {
            continue;
        }
        let out = fx.dir.join(format!("{codec}.{ext}"));
        export(
            &ffmpeg,
            &fx.project,
            &fx.titles,
            &settings(0.0, 10.0),
            &fx.dir.join(format!("work-{codec}-{ext}")),
            &out,
            &[enc.to_string()],
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        let v = probe(&ffprobe, &out);
        let vs = stream(&v, "video").unwrap();
        assert_eq!(vs["codec_name"], codec);
        assert_eq!(vs["nb_read_frames"], "300", "{codec}.{ext}");
        if !tag.is_empty() {
            assert_eq!(vs["codec_tag_string"], tag);
        }
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(&out)
            .args(["-f", "null", "-"])
            .output()
            .unwrap();
        let e = String::from_utf8_lossy(&o.stderr).into_owned();
        assert!(e.trim().is_empty(), "{codec}.{ext}: {e}");
    }
    let _ = std::fs::remove_dir_all(&fx.dir);
}

#[test]
fn exports_a_range_and_audio_only() {
    let (Some(ffmpeg), Some(ffprobe)) = (tool("ffmpeg"), tool("ffprobe")) else {
        return;
    };
    let fx = fixture(&ffmpeg, "range");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    let out = fx.dir.join("range.mp4");
    export(
        &ffmpeg,
        &fx.project,
        &fx.titles,
        &settings(2.5, 7.0),
        &fx.dir.join("w1"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    let v = probe(&ffprobe, &out);
    let dur: f64 = v["format"]["duration"].as_str().unwrap().parse().unwrap();
    assert!((dur - 4.5).abs() < 0.1, "長さ {dur}");
    assert_eq!(stream(&v, "video").unwrap()["nb_read_frames"], "135");

    let m4a = fx.dir.join("audio.m4a");
    let st = Settings {
        audio_only: true,
        ..settings(0.0, 10.0)
    };
    export(
        &ffmpeg,
        &fx.project,
        &fx.titles,
        &st,
        &fx.dir.join("w2"),
        &m4a,
        &[],
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    let v = probe(&ffprobe, &m4a);
    assert!(stream(&v, "video").is_none());
    let dur: f64 = v["format"]["duration"].as_str().unwrap().parse().unwrap();
    assert!((dur - 10.0).abs() < 0.1, "長さ {dur}");
    let _ = std::fs::remove_dir_all(&fx.dir);
}

/// 詳しい設定が、実際のファイルに反映されるか（この PC の FFmpeg にあるエンコーダーで）
#[test]
fn exports_with_tune() {
    let (Some(ffmpeg), Some(ffprobe)) = (tool("ffmpeg"), tool("ffprobe")) else {
        return;
    };
    let list = Command::new(&ffmpeg).arg("-encoders").output().unwrap();
    let list = String::from_utf8_lossy(&list.stdout).into_owned();
    let fx = fixture(&ffmpeg, "tune");
    for (i, (enc, ext, tune, want)) in [
        (
            "libx264",
            "mp4",
            r#"{"rate":"quality","quality":60,"profile":"main","level":"4.0","gop":1,"bframes":0,"tag":true,"mono":true,"speed":"fast","noFast":true}"#,
            vec![("video", "profile", "Main"), ("video", "color_space", "bt709"), ("video", "has_b_frames", "0"), ("video", "level", "40"), ("audio", "channels", "1")],
        ),
        (
            "prores_ks",
            "mov",
            r#"{"prores":"hq","bits24":true,"tag":true}"#,
            vec![("video", "profile", "HQ"), ("video", "color_transfer", "bt709"), ("audio", "codec_name", "pcm_s24le")],
        ),
        (
            "libvpx-vp9",
            "webm",
            r#"{"rate":"quality","quality":50,"speed":"fast","mono":true}"#,
            vec![("video", "codec_name", "vp9"), ("audio", "channels", "1")],
        ),
        ("mjpeg", "avi", r#"{"mjpeg":"low"}"#, vec![("video", "codec_name", "mjpeg")]),
    ]
    .into_iter()
    .enumerate()
    {
        if !list.contains(&format!(" {enc} ")) {
            continue;
        }
        let out = fx.dir.join(format!("t{i}.{ext}"));
        let st = Settings {
            tune: serde_json::from_str(tune).unwrap(),
            ..settings(0.0, 2.0)
        };
        export(
            &ffmpeg,
            &fx.project,
            &fx.titles,
            &st,
            &fx.dir.join(format!("w{i}")),
            &out,
            &[enc.to_string()],
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        let v = probe(&ffprobe, &out);
        for (ty, k, w) in want {
            let got = &stream(&v, ty).unwrap()[k];
            assert_eq!(got.to_string().trim_matches('"'), w, "{enc} {ty} {k}");
        }
    }
    let _ = std::fs::remove_dir_all(&fx.dir);
}

/// DVD の ISO：入れものと IFO の決まった場所の値、VOB の NAV パックの続き具合を確かめる
#[test]
fn makes_a_dvd_image() {
    dvd_image(Standard::Ntsc, "30000/1001", 3003, false);
}
#[test]
fn makes_a_pal_dvd_image() {
    dvd_image(Standard::Pal, "25", 3600, false);
}
/// メニューのある DVD。MATSUKO_DVD_OUT に場所を書くと、ISO を残す（DVD プレーヤーでの確認用）
#[test]
fn makes_a_dvd_image_with_menu() {
    dvd_image(Standard::Ntsc, "30000/1001", 3004, true);
}

fn dvd_image(standard: Standard, rate: &str, tag: usize, menu: bool) {
    let frame = tag - menu as usize;
    let Some(ffmpeg) = tool("ffmpeg") else {
        return;
    };
    let dir = std::env::temp_dir().join(format!("matsuko-dvd-{tag}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let (mp4, pcm, iso) = (dir.join("in.mp4"), dir.join("a.f32"), dir.join("o.iso"));
    let src = format!("testsrc2=s=1280x720:r={rate}:d=12");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            &src,
            "-c:v",
            "mpeg4",
            "-q:v",
            "3",
            mp4.to_str().unwrap(),
        ],
    );
    let tone = "sine=440:r=48000:d=12";
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            tone,
            "-ac",
            "2",
            "-f",
            "f32le",
            pcm.to_str().unwrap(),
        ],
    );
    use matsuko_core::dvd::menu::{Button, Go, Page, Rect};
    let png = dir.join("m.png");
    if menu {
        let s = "color=red@0.0:s=720x480,format=rgba,drawbox=40:40:200:60:white:fill";
        let a = ["-f", "lavfi", "-i", s, "-frames:v", "1"];
        ff(&ffmpeg, &[&a[..], &[png.to_str().unwrap()]].concat());
    }
    let r = |x, y| Rect {
        x,
        y,
        w: 160,
        h: 60,
    };
    let b = |x, y, go| Button { rect: r(x, y), go };
    let pages = vec![
        Page {
            png: png.clone(),
            pics: vec![(0.0, r(60, 200)), (5.0, r(300, 200))],
            buttons: vec![
                b(60, 100, Go::Play(0.0)),
                b(60, 200, Go::Play(0.0)),
                b(300, 200, Go::Play(5.0)),
                b(300, 380, Go::Page(1)),
            ],
        },
        Page {
            png,
            pics: vec![],
            buttons: vec![b(60, 380, Go::Page(0))],
        },
    ];
    let disc = matsuko_core::dvd::Disc {
        menu: if menu { pages } else { vec![] },
        label: "朝の街".into(),
        standard,
        wide: true,
        chapters: vec![5.0],
        time: 1_798_243_200,
    };
    let mut last = 0.0;
    matsuko_core::dvd::make(
        &ffmpeg,
        &mp4,
        &pcm,
        &iso,
        &dir,
        12.0,
        &disc,
        &AtomicBool::new(false),
        |p| {
            assert!(p >= last, "{last} → {p}");
            last = p;
        },
    )
    .unwrap();
    assert_eq!(last, 1.0);
    let d = std::fs::read(&iso).unwrap();
    let at = |s: usize| &d[s * 2048..(s + 1) * 2048];
    let n = |b: &[u8], i: usize| u32::from_be_bytes(b[i..i + 4].try_into().unwrap()) as usize;
    assert_eq!(d.len() % (16 * 2048), 0);
    assert_eq!(&at(16)[1..6], b"CD001");
    assert_eq!(&at(19)[1..6], b"NSR02");
    assert_eq!((at(256)[0], at(d.len() / 2048 - 1)[0]), (2, 2));
    // VIDEO_TS.IFO → タイトルの始まり → VTS_01_0.IFO → VOB
    let vmg = (257..400)
        .find(|s| at(*s).starts_with(b"DVDVIDEO-VMG"))
        .unwrap();
    assert_eq!(vmg % 16, 0);
    let srpt = at(vmg + n(at(vmg), 0xc4));
    assert_eq!(srpt[11], 2, "チャプターの数");
    let vts = vmg + n(srpt, 16);
    let ifo = at(vts);
    assert!(ifo.starts_with(b"DVDVIDEO-VTS"));
    let pal = standard == Standard::Pal;
    // 16:9 の印（アナモルフィック）と、PAL の印
    assert_eq!(ifo[0x200], if pal { 0x5e } else { 0x4e });
    let vob = vts + n(ifo, 0xc4);
    let bup = vts + n(ifo, 0x0c) - n(ifo, 0x1c);
    assert_eq!(at(bup), ifo);
    let map = at(vts + n(ifo, 0xe4));
    let count = (n(map, 0) + 1 - 4) / 4;
    assert!((20..=26).contains(&count), "{count}");
    for k in 0..count {
        let start = n(map, 4 + k * 4);
        let nav = at(vob + start);
        assert_eq!(n(nav, 14), 0x1bb);
        assert_eq!((n(nav, 0x2d), n(nav, 0x40b)), (start, start));
        if k + 1 < count {
            // 終わりの時刻が次の始まりと同じ。大きさも次の始まりまで
            let next = n(map, 8 + k * 4);
            assert_eq!(n(nav, 0x2d + 16), n(at(vob + next), 0x2d + 12));
            assert_eq!(start + n(nav, 0x40f) + 1, next);
            assert_eq!((n(nav, 0x2d + 16) - n(nav, 0x2d + 12)) % frame, 0);
        } else {
            assert_eq!(vob + start + n(nav, 0x40f) + 1, bup);
        }
    }
    if menu {
        // メニューの映像は IFO のすぐ後ろ。1 ページ目の NAV パックに、ボタンの数と命令が入っている
        let front = vts + n(ifo, 0xc0);
        assert_eq!(front, vts + (n(ifo, 0x1c) + 1));
        assert!(front < vob);
        let nav = at(front);
        assert_eq!((n(nav, 14), nav[0x2d + 0x60 + 17]), (0x1bb, 4));
        let cmd = 0x2d + 0x60 + 46 + 2 * 18 + 10;
        assert_eq!(nav[cmd..cmd + 8], [0x30, 5, 0, 2, 0, 1, 0, 0]);
        assert_eq!(n(at(vts + n(ifo, 0xd0)), 12), 16);
        if let Some(to) = std::env::var_os("MATSUKO_DVD_OUT") {
            std::fs::copy(&iso, to).unwrap();
        }
    } else {
        assert_eq!(n(ifo, 0xc0), 0);
    }
    // 映像：枠いっぱいに縮めて入れ、16:9 と書いてある
    if let Some(ffprobe) = tool("ffprobe") {
        let f = dir.join("t.vob");
        std::fs::write(&f, &d[vob * 2048..bup * 2048]).unwrap();
        let v = probe(&ffprobe, &f);
        let v = stream(&v, "video").unwrap();
        assert_eq!(v["width"], 720);
        assert_eq!(v["height"], if pal { 576 } else { 480 });
        assert_eq!(v["display_aspect_ratio"], "16:9");
        assert_eq!(v["r_frame_rate"], if pal { "25/1" } else { "30000/1001" });
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn cancel_stops_quickly() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let fx = fixture(&ffmpeg, "cancel");
    let stop = AtomicBool::new(true);
    let r = export(
        &ffmpeg,
        &fx.project,
        &fx.titles,
        &settings(0.0, 10.0),
        &fx.dir.join("w"),
        &fx.dir.join("x.mp4"),
        &["libx264".into()],
        &stop,
        |_| {},
    );
    assert_eq!(r.unwrap_err(), "中止しました");
    assert!(!fx.dir.join("x.mp4").exists());
    let _ = std::fs::remove_dir_all(&fx.dir);
}

/// 8分の番組（96カット・テロップ・BGM・調整レイヤー）を書き出して、実時間より速いかを測る。
/// 素材が要るので、ふだんは動かさない：
///   MATSUKO_LONG_MEDIA=<src1〜4.mp4 と bgm.m4a のフォルダー> cargo test --test export_ffmpeg eight_minutes -- --ignored --nocapture
#[test]
#[ignore]
fn eight_minutes_faster_than_realtime() {
    let (Some(ffmpeg), Some(ffprobe)) = (tool("ffmpeg"), tool("ffprobe")) else {
        return;
    };
    let Some(dir) = std::env::var_os("MATSUKO_LONG_MEDIA").map(PathBuf::from) else {
        eprintln!("MATSUKO_LONG_MEDIA がないため省きます");
        return;
    };
    let work = std::env::temp_dir().join(format!("matsuko-8min-{}", std::process::id()));
    std::fs::create_dir_all(&work).unwrap();
    let m = |id: &str, k: &str, f: &str, d: f64| Media {
        id: id.into(),
        n: id.into(),
        k: k.into(),
        d,
        file: 1,
        path: Some(dir.join(f).to_string_lossy().into_owned()),
        ..Default::default()
    };
    let mut media: Vec<Media> = (1..=4)
        .map(|i| m(&format!("s{i}"), "映像", &format!("src{i}.mp4"), 150.0))
        .collect();
    media.push(m("bgm", "音声", "bgm.m4a", 480.0));
    let tr = |id: &str, kind: TrackKind| Track {
        id: id.into(),
        kind,
        h: 40.0,
        ..Default::default()
    };
    let mut clips = vec![];
    let mut seed: u64 = 3;
    for i in 0..96 {
        seed = seed * 16807 % 2147483647;
        let a = ((seed as f64 / 2147483647.0) * 140.0 * 10.0).round() / 10.0;
        let mid = format!("s{}", i % 4 + 1);
        let base = Clip {
            tr: "V1".into(),
            kind: ClipType::Media,
            m: Some(mid),
            start: i as f64 * 5.0,
            src_in: a,
            src_out: a + 5.0,
            link: Some(format!("L{i}")),
            ..Default::default()
        };
        clips.push(Clip {
            id: format!("v{i}"),
            ..base.clone()
        });
        clips.push(Clip {
            id: format!("a{i}"),
            tr: "A1".into(),
            vol: Some(-12.0),
            ..base
        });
    }
    clips.push(Clip {
        id: "bgm".into(),
        tr: "A2".into(),
        kind: ClipType::Media,
        m: Some("bgm".into()),
        start: 0.0,
        src_in: 0.0,
        src_out: 480.0,
        vol: Some(-18.0),
        ..Default::default()
    });
    let mut titles = vec![];
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=yellow@0.7:s=1920x1080,format=rgba",
            "-frames:v",
            "1",
            &work.join("t.png").to_string_lossy(),
        ],
    );
    for t in (0..480).step_by(30) {
        clips.push(Clip {
            id: format!("t{t}"),
            tr: "V2".into(),
            kind: ClipType::Title,
            start: t as f64 + 2.0,
            src_in: 0.0,
            src_out: 4.0,
            ..Default::default()
        });
        titles.push(TitleImage {
            clip: format!("t{t}"),
            path: work.join("t.png"),
            scroll: false,
            anim_in: None,
            anim_out: None,
        });
    }
    clips.push(Clip {
        id: "adj".into(),
        tr: "V3".into(),
        kind: ClipType::Adj,
        start: 0.0,
        src_in: 0.0,
        src_out: 480.0,
        ..Default::default()
    });
    let p = Project {
        v: 2,
        media,
        tracks: vec![
            tr("V3", TrackKind::Video),
            tr("V2", TrackKind::Video),
            tr("V1", TrackKind::Video),
            tr("A1", TrackKind::Audio),
            tr("A2", TrackKind::Audio),
        ],
        clips,
        ..Default::default()
    };
    let st = Settings {
        width: 1920,
        height: 1080,
        fps: Fps::parse("29.97 fps"),
        from: 0.0,
        to: 480.0,
        audio_only: false,
        video_bitrate: 12_000_000,
        audio_bitrate: 192_000,
        audio_rate: 48_000,
        luts: Default::default(),
        decos: Default::default(),
        stabs: Default::default(),
        mattes: Default::default(),
        mask_dir: Default::default(),
        audio_pcm: None,
        tune: Default::default(),
        alpha: false,
    };
    let out = work.join("8min.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    let done = export(
        &ffmpeg,
        &p,
        &titles,
        &st,
        &work.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    let v = probe(&ffprobe, &out);
    let dur: f64 = v["format"]["duration"].as_str().unwrap().parse().unwrap();
    eprintln!("8分の番組：{:.1} 秒で書き出し（実時間の {:.2} 倍の速さ、エンコーダー {}）、長さ {dur:.3} 秒", done.elapsed, 480.0 / done.elapsed, done.encoder);
    assert!((dur - 480.0).abs() < 0.2);
    assert!(
        done.elapsed < 480.0,
        "実時間より遅い：{:.1} 秒",
        done.elapsed
    );
    let _ = std::fs::remove_dir_all(&work);
}

/// 色補正（M6）：画面が作った LUT を lut3d で引く。素材のクリップと調整レイヤー（下に重ねたもの全体）に効く
#[test]
fn color_luts_are_applied() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-color", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let work = dir.join("w");
    std::fs::create_dir_all(&work).unwrap();
    let img = dir.join("red.png");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=0xc04020:s=640x360",
            "-frames:v",
            "1",
            &img.to_string_lossy(),
        ],
    );
    // 反転の LUT（.cube は R がいちばん速く変わる順）と、そのままの LUT
    let mut inv = String::from("LUT_3D_SIZE 2\n");
    let mut same = String::from("LUT_3D_SIZE 2\n");
    for b in 0..2 {
        for g in 0..2 {
            for r in 0..2 {
                inv.push_str(&format!("{} {} {}\n", 1 - r, 1 - g, 1 - b));
                same.push_str(&format!("{r} {g} {b}\n"));
            }
        }
    }
    std::fs::write(work.join("lut000.cube"), inv).unwrap();
    std::fs::write(work.join("lut001.cube"), same).unwrap();
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "m".into(),
            n: "m".into(),
            k: "画像".into(),
            file: 1,
            path: Some(img.to_string_lossy().into_owned()),
            ..Default::default()
        }],
        tracks: ["V2", "V1"]
            .iter()
            .map(|id| Track {
                id: (*id).into(),
                kind: TrackKind::Video,
                h: 40.0,
                ..Default::default()
            })
            .collect(),
        clips: vec![
            Clip {
                id: "c".into(),
                tr: "V1".into(),
                kind: ClipType::Media,
                m: Some("m".into()),
                start: 0.0,
                src_in: 0.0,
                src_out: 2.0,
                ..Default::default()
            },
            // 1〜2 秒：調整レイヤー（反転をもう一度＝元の色に戻る）
            Clip {
                id: "adj".into(),
                tr: "V2".into(),
                kind: ClipType::Adj,
                start: 1.0,
                src_in: 0.0,
                src_out: 1.0,
                ..Default::default()
            },
        ],
        ..Default::default()
    };
    let mut st = settings(0.0, 2.0);
    st.luts.insert("c".into(), "lut000.cube".into());
    st.luts.insert("adj".into(), "lut000.cube".into());
    let out = dir.join("color.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &st,
        &work,
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    // 0.5 秒と 1.5 秒の真ん中の画素
    let px = |t: &str| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-ss", t, "-i"])
            .arg(&out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                "crop=8:8:316:176,scale=1:1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    let near = |a: [u8; 3], b: [u8; 3]| {
        a.iter()
            .zip(b)
            .all(|(x, y)| (*x as i32 - y as i32).abs() <= 12)
    };
    let a = px("0.5");
    assert!(near(a, [0x3f, 0xbf, 0xdf]), "反転していない：{a:?}");
    let b = px("1.5");
    assert!(
        near(b, [0xc0, 0x40, 0x20]),
        "調整レイヤーで元に戻っていない：{b:?}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// キーフレーム（M6）：位置・拡大率がフレームごとに動く。エフェクト（ぼかし・モザイク・周辺を暗く）も通る
#[test]
fn keyframes_and_effects() {
    use matsuko_core::keyframes::Kf;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-kf", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let img = dir.join("white.png");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=white:s=640x360",
            "-frames:v",
            "1",
            &img.to_string_lossy(),
        ],
    );
    let kf = |v: &[(f64, f64)]| {
        v.iter()
            .map(|(t, v)| Kf {
                t: *t,
                v: *v,
                e: None,
                ..Default::default()
            })
            .collect::<Vec<_>>()
    };
    let mut m = std::collections::BTreeMap::new();
    // 0〜2 秒：左（-25%）から右（+25%）へ。拡大率は 50%
    m.insert("x".to_string(), kf(&[(0.0, -25.0), (2.0, 25.0)]));
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "m".into(),
            n: "m".into(),
            k: "画像".into(),
            file: 1,
            path: Some(img.to_string_lossy().into_owned()),
            ..Default::default()
        }],
        tracks: vec![Track {
            id: "V1".into(),
            kind: TrackKind::Video,
            h: 40.0,
            ..Default::default()
        }],
        clips: vec![Clip {
            id: "c".into(),
            tr: "V1".into(),
            kind: ClipType::Media,
            m: Some("m".into()),
            start: 0.0,
            src_in: 0.0,
            src_out: 3.0,
            scale: Some(50.0),
            kf: Some(m),
            fx_blur: Some(2.0),
            fx_vig: Some(30.0),
            ..Default::default()
        }],
        ..Default::default()
    };
    let out = dir.join("kf.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &settings(0.0, 3.0),
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    // 横 1 列の明るさ（640 の幅を 64 に縮めたもの）から、白い部分の真ん中（%）を求める
    let center = |t: &str| -> f64 {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-ss", t, "-i"])
            .arg(&out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                "crop=640:2:0:179,scale=64:1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ])
            .output()
            .unwrap();
        let px: Vec<f64> = o.stdout.iter().map(|v| *v as f64).collect();
        let sum: f64 = px.iter().sum();
        let c = px
            .iter()
            .enumerate()
            .map(|(i, v)| (i as f64 + 0.5) * v)
            .sum::<f64>()
            / sum;
        c / 64.0 * 100.0 - 50.0
    };
    let a = center("0.0");
    let b = center("1.0");
    let e = center("2.5");
    assert!((a + 25.0).abs() < 3.0, "0 秒は -25% のはず：{a}");
    assert!(b.abs() < 3.0, "1 秒は 0% のはず：{b}");
    assert!((e - 25.0).abs() < 3.0, "2.5 秒は +25% のはず：{e}");
    let _ = std::fs::remove_dir_all(&dir);
}

/// テロップの登場のアニメーション（M6）：最初のフレームは連番の画像、そのあとは止まった画像
#[test]
fn title_animation_frames() {
    use matsuko_core::export::Seq;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-tanim", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let mk = |c: &str, f: &str| {
        ff(
            &ffmpeg,
            &[
                "-f",
                "lavfi",
                "-i",
                &format!("color=c={c}:s=640x360"),
                "-frames:v",
                "1",
                &dir.join(f).to_string_lossy(),
            ],
        );
    };
    mk("red", "t_in_00000.png");
    mk("lime", "t_in_00001.png");
    mk("blue", "t_in_00002.png");
    mk("white", "t.png");
    let project = Project {
        v: 2,
        tracks: vec![Track {
            id: "V1".into(),
            kind: TrackKind::Video,
            h: 40.0,
            ..Default::default()
        }],
        clips: vec![Clip {
            id: "t".into(),
            tr: "V1".into(),
            kind: ClipType::Title,
            start: 0.0,
            src_in: 0.0,
            src_out: 1.0,
            ..Default::default()
        }],
        ..Default::default()
    };
    let titles = vec![TitleImage {
        clip: "t".into(),
        path: dir.join("t.png"),
        scroll: false,
        anim_in: Some(Seq {
            pattern: dir.join("t_in_%05d.png"),
            count: 3,
        }),
        anim_out: None,
    }];
    let out = dir.join("t.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &titles,
        &settings(0.0, 1.0),
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    let px = |n: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(&out)
            .args([
                "-vf",
                &format!("select=eq(n\\,{n}),crop=8:8:316:176,scale=1:1"),
                "-frames:v",
                "1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    let near = |a: [u8; 3], b: [u8; 3]| {
        a.iter()
            .zip(b)
            .all(|(x, y)| (*x as i32 - y as i32).abs() <= 24)
    };
    assert!(near(px(0), [255, 0, 0]), "{:?}", px(0));
    assert!(near(px(1), [0, 255, 0]), "{:?}", px(1));
    assert!(near(px(2), [0, 0, 255]), "{:?}", px(2));
    assert!(near(px(10), [255, 255, 255]), "{:?}", px(10));
    let _ = std::fs::remove_dir_all(&dir);
}

/// 範囲のある調整レイヤー（M6）：四角の中だけモザイク。四角はキーフレームで動く
#[test]
fn masked_adjustment_follows_keyframes() {
    use matsuko_core::keyframes::Kf;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-mask", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let img = dir.join("checker.png");
    ff(&ffmpeg, &["-f", "lavfi", "-i", "nullsrc=s=640x360,geq=lum='if(mod(floor(X/2)+floor(Y/2)\\,2)\\,255\\,0)':cb=128:cr=128", "-frames:v", "1", &img.to_string_lossy()]);
    let mut kf = std::collections::BTreeMap::new();
    kf.insert(
        "x".to_string(),
        vec![
            Kf {
                t: 0.0,
                v: -30.0,
                e: None,
                ..Default::default()
            },
            Kf {
                t: 2.0,
                v: 30.0,
                e: None,
                ..Default::default()
            },
        ],
    );
    let tr = |id: &str| Track {
        id: id.into(),
        kind: TrackKind::Video,
        h: 40.0,
        ..Default::default()
    };
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "m".into(),
            n: "m".into(),
            k: "画像".into(),
            file: 1,
            path: Some(img.to_string_lossy().into_owned()),
            ..Default::default()
        }],
        tracks: vec![tr("V2"), tr("V1")],
        clips: vec![
            Clip {
                id: "c".into(),
                tr: "V1".into(),
                kind: ClipType::Media,
                m: Some("m".into()),
                start: 0.0,
                src_in: 0.0,
                src_out: 2.0,
                ..Default::default()
            },
            Clip {
                id: "a".into(),
                tr: "V2".into(),
                kind: ClipType::Adj,
                start: 0.0,
                src_in: 0.0,
                src_out: 2.0,
                fx_mosaic: Some(40.0),
                mask_w: Some(20.0),
                mask_h: Some(30.0),
                kf: Some(kf),
                ..Default::default()
            },
        ],
        ..Default::default()
    };
    let out = dir.join("mask.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &settings(0.0, 2.0),
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    // 16×16 の部分の明るさのばらつき（モザイクなら小さい、市松模様なら大きい）
    let spread = |t: &str, x: u32| -> f64 {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-ss", t, "-i"])
            .arg(&out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=16:16:{}:172", x - 8),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ])
            .output()
            .unwrap();
        let v: Vec<f64> = o.stdout.iter().map(|x| *x as f64).collect();
        let m = v.iter().sum::<f64>() / v.len() as f64;
        (v.iter().map(|x| (x - m) * (x - m)).sum::<f64>() / v.len() as f64).sqrt()
    };
    // 0 秒：四角の中心は 640×(0.5-0.3)=128。1.9 秒：640×(0.5+0.27)≈493
    assert!(
        spread("0", 128) < 30.0,
        "0 秒の左はモザイク：{}",
        spread("0", 128)
    );
    assert!(
        spread("0", 500) > 60.0,
        "0 秒の右は元のまま：{}",
        spread("0", 500)
    );
    assert!(
        spread("1.9", 493) < 30.0,
        "1.9 秒の右はモザイク：{}",
        spread("1.9", 493)
    );
    assert!(
        spread("1.9", 128) > 60.0,
        "1.9 秒の左は元のまま：{}",
        spread("1.9", 128)
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// トラッキング（M6）：実際の動画（模様が右下へ動く）を、デスクトップ版と同じ形（幅 480 のグレー）で読んで追う
#[test]
fn tracks_a_real_video() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-track-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let v = dir.join("mv.mp4");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=0x406080:s=1280x720:r=30:d=2",
            "-f",
            "lavfi",
            "-i",
            "testsrc=s=120x120:r=30:d=2",
            "-filter_complex",
            "[0][1]overlay=x='200+200*t':y='300+50*t'",
            "-pix_fmt",
            "yuv420p",
            &v.to_string_lossy(),
        ],
    );
    let o = Command::new(&ffmpeg)
        .args(["-v", "error", "-i"])
        .arg(&v)
        .args([
            "-an",
            "-vf",
            "fps=30,scale=480:270:flags=area,format=gray",
            "-f",
            "rawvideo",
            "-",
        ])
        .output()
        .unwrap();
    let frames: Vec<Vec<u8>> = o.stdout.chunks(480 * 270).map(|c| c.to_vec()).collect();
    assert_eq!(frames.len(), 60);
    // 1280 → 480 で 0.375 倍。最初の四角は (200, 300) から 120×120
    let k = 0.375;
    let pts = matsuko_core::track::track(
        &frames,
        480,
        270,
        (200.0 * k, 300.0 * k, 120.0 * k, 120.0 * k),
        |_| true,
    );
    assert_eq!(pts.len(), 60);
    for (i, p) in pts.iter().enumerate() {
        let t = i as f64 / 30.0;
        let want = ((260.0 + 200.0 * t) * k, (360.0 + 50.0 * t) * k);
        assert!(
            (p.0 - want.0).abs() < 1.5 && (p.1 - want.1).abs() < 1.5,
            "{i}: {p:?} / {want:?}"
        );
    }
    let _ = std::fs::remove_dir_all(&dir);
}

/// スタイル（M6）：重ねる絵（overlay）・見える範囲（alphamerge）・シャドー
#[test]
fn styles_overlay_mask_and_shadow() {
    use matsuko_core::export::Deco;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-style", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=white:s=640x360",
            "-frames:v",
            "1",
            &p("white.png"),
        ],
    );
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=red:s=640x360",
            "-frames:v",
            "1",
            &p("red.png"),
        ],
    );
    // 重ねる絵：青（半分の濃さ）。見える範囲：左半分が黒（見えない）、右半分が白
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=blue@0.5:s=320x180,format=rgba",
            "-frames:v",
            "1",
            &p("over.png"),
        ],
    );
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=white:s=320x180,drawbox=x=0:y=0:w=160:h=180:color=black:t=fill",
            "-frames:v",
            "1",
            &p("mask.png"),
        ],
    );
    let m = |id: &str, f: &str| Media {
        id: id.into(),
        n: id.into(),
        k: "画像".into(),
        file: 1,
        path: Some(p(f)),
        ..Default::default()
    };
    let tr = |id: &str| Track {
        id: id.into(),
        kind: TrackKind::Video,
        h: 40.0,
        ..Default::default()
    };
    let project = Project {
        v: 2,
        media: vec![m("w", "white.png"), m("r", "red.png")],
        tracks: vec![tr("V2"), tr("V1")],
        clips: vec![
            Clip {
                id: "bg".into(),
                tr: "V1".into(),
                kind: ClipType::Media,
                m: Some("w".into()),
                start: 0.0,
                src_in: 0.0,
                src_out: 1.0,
                ..Default::default()
            },
            Clip {
                id: "c".into(),
                tr: "V2".into(),
                kind: ClipType::Media,
                m: Some("r".into()),
                start: 0.0,
                src_in: 0.0,
                src_out: 1.0,
                scale: Some(50.0),
                sh_op: Some(100.0),
                sh_x: Some(60.0),
                sh_y: Some(60.0),
                sh_b: Some(0.0),
                ..Default::default()
            },
        ],
        ..Default::default()
    };
    let mut st = settings(0.0, 1.0);
    st.decos.insert(
        "c".into(),
        Deco {
            order: vec!["stGrad".into(), "stMask".into(), "stShadow".into()],
            files: [
                ("stGrad".to_string(), dir.join("over.png")),
                ("stMask".to_string(), dir.join("mask.png")),
            ]
            .into_iter()
            .collect(),
            extra: Default::default(),
            ..Default::default()
        },
    );
    let out = dir.join("style.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &st,
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    let px = |x: u32, y: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(&out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=4:4:{x}:{y},scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    let near = |a: [u8; 3], b: [u8; 3]| {
        a.iter()
            .zip(b)
            .all(|(x, y)| (*x as i32 - y as i32).abs() <= 40)
    };
    // 赤い絵は 640×360 の真ん中に 320×180（160〜480, 90〜270）
    assert!(
        near(px(400, 180), [128, 0, 127]),
        "右半分は赤に青が重なる：{:?}",
        px(400, 180)
    );
    assert!(
        near(px(200, 120), [255, 255, 255]),
        "左半分は見えない（下の白）：{:?}",
        px(200, 120)
    );
    // シャドー：100% の大きさで 1080p の 60px（360p で 20px）右下へ。拡大率 50% なので画面では 10px。見える右半分の影が、絵の下（y 270〜280）に出る
    assert!(
        near(px(400, 274), [0, 0, 0]),
        "絵の下に影：{:?}",
        px(400, 274)
    );
    assert!(
        near(px(400, 60), [255, 255, 255]),
        "絵の上には影がない：{:?}",
        px(400, 60)
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// 縁取りは絵の外側に付く（重ねる絵は 100% の大きさ＋縁の太さ。pads の分だけ絵を広げてから重ねる）
#[test]
fn border_goes_outside() {
    use matsuko_core::export::Deco;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-border", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    for (f, src) in [
        ("white.png", "color=c=white:s=640x360"),
        ("red.png", "color=c=red:s=640x360"),
        (
            "ring.png",
            "color=c=black:s=680x400,format=rgba,geq=r=0:g=200:b=0:a='if(between(X,20,659)*between(Y,20,379),0,255)'",
        ),
    ] {
        ff(&ffmpeg, &["-f", "lavfi", "-i", src, "-frames:v", "1", &p(f)]);
    }
    let m = |id: &str, f: &str| Media {
        id: id.into(),
        n: id.into(),
        k: "画像".into(),
        file: 1,
        path: Some(p(f)),
        ..Default::default()
    };
    let tr = |id: &str| Track {
        id: id.into(),
        kind: TrackKind::Video,
        h: 40.0,
        ..Default::default()
    };
    let clip = |id: &str, t: &str, media: &str, scale: Option<f64>| Clip {
        id: id.into(),
        tr: t.into(),
        kind: ClipType::Media,
        m: Some(media.into()),
        start: 0.0,
        src_in: 0.0,
        src_out: 1.0,
        scale,
        ..Default::default()
    };
    let project = Project {
        v: 2,
        media: vec![m("w", "white.png"), m("r", "red.png")],
        tracks: vec![tr("V2"), tr("V1")],
        clips: vec![
            clip("bg", "V1", "w", None),
            clip("c", "V2", "r", Some(50.0)),
        ],
        ..Default::default()
    };
    let mut st = settings(0.0, 1.0);
    st.decos.insert(
        "c".into(),
        Deco {
            order: vec!["stBorder".into()],
            files: [("stBorder".to_string(), dir.join("ring.png"))]
                .into_iter()
                .collect(),
            pads: [("stBorder".to_string(), 20)].into_iter().collect(),
            ..Default::default()
        },
    );
    let out = dir.join("border.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &st,
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    let px = |x: u32, y: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(&out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=2:2:{x}:{y},scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    let near = |a: [u8; 3], b: [u8; 3]| {
        a.iter()
            .zip(b)
            .all(|(x, y)| (*x as i32 - y as i32).abs() <= 50)
    };
    // 赤い絵は 160〜480, 90〜270。縁は 50% で 10px：150〜160 が緑
    assert!(
        near(px(170, 180), [255, 0, 0]),
        "絵の中は赤のまま：{:?}",
        px(170, 180)
    );
    assert!(
        near(px(154, 180), [0, 200, 0]),
        "絵の外に緑の縁：{:?}",
        px(154, 180)
    );
    assert!(
        near(px(140, 180), [255, 255, 255]),
        "縁の外は白：{:?}",
        px(140, 180)
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// モーションブラー：横に動くクリップの縁が、動きの方向にぶれる（ぶらさないと、縁のすぐ外は下の白のまま）
#[test]
fn motion_blur_smears_moving_edges() {
    use matsuko_core::keyframes::Kf;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-mb", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    for (f, src) in [
        ("white.png", "color=c=white:s=640x360"),
        ("red.png", "color=c=red:s=640x360"),
    ] {
        ff(
            &ffmpeg,
            &["-f", "lavfi", "-i", src, "-frames:v", "1", &p(f)],
        );
    }
    let m = |id: &str, f: &str| Media {
        id: id.into(),
        n: id.into(),
        k: "画像".into(),
        file: 1,
        path: Some(p(f)),
        ..Default::default()
    };
    let tr = |id: &str| Track {
        id: id.into(),
        kind: TrackKind::Video,
        h: 40.0,
        ..Default::default()
    };
    let run = |mb: Option<f64>, name: &str| -> PathBuf {
        let kf = [(
            "x".to_string(),
            vec![
                Kf {
                    t: 0.0,
                    v: -40.0,
                    e: None,
                    ..Default::default()
                },
                Kf {
                    t: 1.0,
                    v: 40.0,
                    e: None,
                    ..Default::default()
                },
            ],
        )]
        .into_iter()
        .collect();
        let project = Project {
            v: 2,
            media: vec![m("w", "white.png"), m("r", "red.png")],
            tracks: vec![tr("V2"), tr("V1")],
            clips: vec![
                Clip {
                    id: "bg".into(),
                    tr: "V1".into(),
                    kind: ClipType::Media,
                    m: Some("w".into()),
                    start: 0.0,
                    src_in: 0.0,
                    src_out: 1.0,
                    ..Default::default()
                },
                Clip {
                    id: "c".into(),
                    tr: "V2".into(),
                    kind: ClipType::Media,
                    m: Some("r".into()),
                    start: 0.0,
                    src_in: 0.0,
                    src_out: 1.0,
                    scale: Some(50.0),
                    kf: Some(kf),
                    mb,
                    ..Default::default()
                },
            ],
            ..Default::default()
        };
        let out = dir.join(name);
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &settings(0.0, 1.0),
            &dir.join("w"),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        out
    };
    // フレーム 15（0.5 秒）：クリップの真ん中は画面の真ん中。赤は 160〜480。1 フレームで約 17px 動く
    let px = |out: &Path, x: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(out)
            .args([
                "-vf",
                &format!("select='eq(n,15)',crop=2:2:{x}:180,scale=1:1"),
                "-frames:v",
                "1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    let sharp = run(None, "sharp.mp4");
    let blur = run(Some(360.0), "blur.mp4");
    // 縁（x=480）のまわりが、赤から白へなだらかに変わる
    let (a, b) = (px(&sharp, 482), px(&blur, 480));
    assert!(a[1] > 200, "ぶらさないと縁の外は白：{a:?}");
    assert!(b[1] > 40 && b[1] < 215, "ぶらすと縁の外が赤みがかる：{b:?}");
    let c = px(&blur, 320);
    assert!(c[0] > 200 && c[1] < 50, "真ん中は赤のまま：{c:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

/// 放射ブラー・レンズブラー：左が赤・右が白の絵の境目がぼける（ぼかさないと、境目のすぐ横は赤か白のまま）
#[test]
fn radial_and_lens_blur() {
    use matsuko_core::export::Deco;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-rlblur", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let img = dir.join("half.png");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=white:s=640x360,drawbox=x=0:y=0:w=320:h=360:color=red:t=fill",
            "-frames:v",
            "1",
            &img.to_string_lossy(),
        ],
    );
    let run = |key: &str, c: Clip, name: &str| -> PathBuf {
        let project = Project {
            v: 2,
            media: vec![Media {
                id: "h".into(),
                n: "h".into(),
                k: "画像".into(),
                file: 1,
                path: Some(img.to_string_lossy().into_owned()),
                ..Default::default()
            }],
            tracks: vec![Track {
                id: "V1".into(),
                kind: TrackKind::Video,
                h: 40.0,
                ..Default::default()
            }],
            clips: vec![Clip {
                id: "c".into(),
                tr: "V1".into(),
                kind: ClipType::Media,
                m: Some("h".into()),
                start: 0.0,
                src_in: 0.0,
                src_out: 1.0,
                ..c
            }],
            ..Default::default()
        };
        let mut st = settings(0.0, 1.0);
        st.decos.insert(
            "c".into(),
            Deco {
                order: vec![key.into()],
                ..Default::default()
            },
        );
        let out = dir.join(name);
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &st,
            &dir.join("w"),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        out
    };
    let px = |out: &Path, x: u32, y: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=2:2:{x}:{y},scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    // レンズブラー：半径 30px（360p で 10px）。境目（x=320）の 4px 右が赤みがかる
    let lens = run(
        "lblur",
        Clip {
            lb_r: Some(30.0),
            ..Default::default()
        },
        "lens.mp4",
    );
    let a = px(&lens, 324, 180);
    assert!(a[1] > 40 && a[1] < 230, "レンズブラーで境目がぼける：{a:?}");
    let far = px(&lens, 600, 180);
    assert!(far[1] > 220, "境目から遠いところは白のまま：{far:?}");
    // 放射ブラー：中心を右へ 25%（x=480）。拡大すると境目（x=320）は中心から離れる向き（左）へ動くので、境目の左が白みがかる
    let rad = run(
        "rblur",
        Clip {
            rb_a: Some(100.0),
            rb_x: Some(25.0),
            ..Default::default()
        },
        "radial.mp4",
    );
    let b = px(&rad, 300, 180);
    assert!(b[1] > 40 && b[1] < 235, "放射ブラーで境目がぼける：{b:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

/// エフェクトのキーフレーム：画面が分けた短いクリップ（同じ素材の続き・ぼかしの値が少しずつ違う）を、つないで書き出せる
#[test]
fn split_segments_with_changing_blur() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-split", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let img = dir.join("half.png");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=white:s=640x360,drawbox=x=0:y=0:w=320:h=360:color=red:t=fill",
            "-frames:v",
            "1",
            &img.to_string_lossy(),
        ],
    );
    let seg = |i: usize, blur: f64| Clip {
        id: format!("v~s{i}"),
        tr: "V1".into(),
        kind: ClipType::Media,
        m: Some("h".into()),
        start: i as f64 * 0.25,
        src_in: i as f64 * 0.25,
        src_out: (i + 1) as f64 * 0.25,
        fx_blur: Some(blur),
        ..Default::default()
    };
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "h".into(),
            n: "h".into(),
            k: "画像".into(),
            file: 1,
            path: Some(img.to_string_lossy().into_owned()),
            ..Default::default()
        }],
        tracks: vec![Track {
            id: "V1".into(),
            kind: TrackKind::Video,
            h: 40.0,
            ..Default::default()
        }],
        clips: (0..4).map(|i| seg(i, i as f64 * 8.0)).collect(),
        ..Default::default()
    };
    let out = dir.join("split.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &settings(0.0, 1.0),
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    // 最初のフレームはぼけていない（境目のすぐ横は赤）、最後のフレームはぼけている（境目のすぐ横が白みがかる）
    let px = |n: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(&out)
            .args([
                "-vf",
                &format!("select='eq(n,{n})',crop=2:2:314:180,scale=1:1"),
                "-frames:v",
                "1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    let (a, b) = (px(1), px(28));
    assert!(a[1] < 40, "初めはくっきり：{a:?}");
    assert!(b[1] > 60, "終わりはぼける：{b:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn resize_flip_and_loop() {
    use matsuko_core::export::Deco;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-geo", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let img = dir.join("half.png");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=white:s=640x360,drawbox=x=0:y=0:w=320:h=360:color=red:t=fill",
            "-frames:v",
            "1",
            &img.to_string_lossy(),
        ],
    );
    let run = |key: &str, c: Clip, name: &str| -> PathBuf {
        let project = Project {
            v: 2,
            media: vec![Media {
                id: "h".into(),
                n: "h".into(),
                k: "画像".into(),
                file: 1,
                path: Some(img.to_string_lossy().into_owned()),
                ..Default::default()
            }],
            tracks: vec![Track {
                id: "V1".into(),
                kind: TrackKind::Video,
                h: 40.0,
                ..Default::default()
            }],
            clips: vec![Clip {
                id: "c".into(),
                tr: "V1".into(),
                kind: ClipType::Media,
                m: Some("h".into()),
                start: 0.0,
                src_in: 0.0,
                src_out: 1.0,
                ..c
            }],
            ..Default::default()
        };
        let mut st = settings(0.0, 1.0);
        st.decos.insert(
            "c".into(),
            Deco {
                order: vec![key.into()],
                ..Default::default()
            },
        );
        let out = dir.join(name);
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &st,
            &dir.join("w"),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        out
    };
    let px = |out: &Path, x: u32, y: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=2:2:{x}:{y},scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    // 左半分が赤、右半分が白の絵（640×360、画面いっぱい）
    let red = |p: [u8; 3]| p[0] > 180 && p[1] < 90 && p[2] < 90;
    let white = |p: [u8; 3]| p[0] > 200 && p[1] > 200 && p[2] > 200;
    let black = |p: [u8; 3]| p[0] < 40 && p[1] < 40 && p[2] < 40;
    // 左右反転：左が白、右が赤
    let f = run(
        "flip",
        Clip {
            fl_on: Some(1.0),
            fl_h: Some(1.0),
            ..Default::default()
        },
        "flip.mp4",
    );
    assert!(
        white(px(&f, 100, 180)) && red(px(&f, 540, 180)),
        "左右反転：{:?} {:?}",
        px(&f, 100, 180),
        px(&f, 540, 180)
    );
    // 画像ループ 2 枚：幅 320 の絵が 2 つ並ぶ（赤 160・白 160・赤・白）
    let l = run(
        "loop",
        Clip {
            lp_on: Some(1.0),
            lp_n: Some(2.0),
            ..Default::default()
        },
        "loop.mp4",
    );
    assert!(
        red(px(&l, 80, 180))
            && white(px(&l, 240, 180))
            && red(px(&l, 400, 180))
            && white(px(&l, 560, 180)),
        "画像ループ：{:?} {:?} {:?} {:?}",
        px(&l, 80, 180),
        px(&l, 240, 180),
        px(&l, 400, 180),
        px(&l, 560, 180)
    );
    // 右へ 25%（160px）ずらす：x=80 は白（回ってきた右端）、x=240 は赤
    let l2 = run(
        "loop",
        Clip {
            lp_on: Some(1.0),
            lp_n: Some(2.0),
            lp_x: Some(25.0),
            ..Default::default()
        },
        "loop2.mp4",
    );
    assert!(
        white(px(&l2, 80, 180)) && red(px(&l2, 240, 180)),
        "画像ループのずらし：{:?} {:?}",
        px(&l2, 80, 180),
        px(&l2, 240, 180)
    );
    // リサイズ：幅 50%。真ん中に 320×360（左右は黒）
    let r = run(
        "rsz",
        Clip {
            rs_on: Some(1.0),
            rs_w: Some(50.0),
            rs_h: Some(100.0),
            ..Default::default()
        },
        "rsz.mp4",
    );
    assert!(
        black(px(&r, 100, 180))
            && red(px(&r, 200, 180))
            && white(px(&r, 420, 180))
            && black(px(&r, 540, 180)),
        "リサイズ：{:?} {:?} {:?} {:?}",
        px(&r, 100, 180),
        px(&r, 200, 180),
        px(&r, 420, 180),
        px(&r, 540, 180)
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// トランジションのオブジェクト：上のトラックに置いた範囲で、下のトラック全体を前の絵から後ろの絵へ切り替える
#[test]
fn transition_object_switches_tracks_below() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-tobj", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let pic = |name: &str, col: &str| -> String {
        let f = dir.join(name);
        ff(
            &ffmpeg,
            &[
                "-f",
                "lavfi",
                "-i",
                &format!("color=c={col}:s=640x360"),
                "-frames:v",
                "1",
                &f.to_string_lossy(),
            ],
        );
        f.to_string_lossy().into_owned()
    };
    let (r, b) = (pic("r.png", "red"), pic("b.png", "blue"));
    let media = |id: &str, path: &str| Media {
        id: id.into(),
        n: id.into(),
        k: "画像".into(),
        file: 1,
        path: Some(path.into()),
        ..Default::default()
    };
    let track = |id: &str| Track {
        id: id.into(),
        kind: TrackKind::Video,
        h: 40.0,
        ..Default::default()
    };
    let clip = |id: &str, tr: &str, m: &str, start: f64, len: f64| Clip {
        id: id.into(),
        tr: tr.into(),
        kind: ClipType::Media,
        m: Some(m.into()),
        start,
        src_in: 0.0,
        src_out: len,
        ..Default::default()
    };
    let run = |tk: &str, name: &str| -> PathBuf {
        // 赤（V1、0〜2 秒）のあとに青（V2、2〜4 秒。別のトラック）。V3 の 1〜3 秒にトランジションのオブジェクト
        let project = Project {
            v: 2,
            media: vec![media("r", &r), media("b", &b)],
            tracks: vec![track("V3"), track("V2"), track("V1")],
            clips: vec![
                clip("x", "V1", "r", 0.0, 2.0),
                clip("y", "V2", "b", 2.0, 2.0),
                Clip {
                    id: "t".into(),
                    tr: "V3".into(),
                    kind: ClipType::Trans,
                    tk: Some(tk.into()),
                    start: 1.0,
                    src_in: 0.0,
                    src_out: 2.0,
                    ..Default::default()
                },
            ],
            ..Default::default()
        };
        let out = dir.join(name);
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &settings(0.0, 4.0),
            &dir.join("w"),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        out
    };
    let px = |out: &Path, t: f64, x: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-ss", &format!("{t:.3}"), "-i"])
            .arg(out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=4:4:{x}:178,scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    let f = run("fade", "fade.mp4");
    let (a, m, z, e) = (
        px(&f, 0.5, 320),
        px(&f, 2.0, 320),
        px(&f, 2.9, 320),
        px(&f, 3.5, 320),
    );
    assert!(a[0] > 200 && a[2] < 60, "前は赤：{a:?}");
    // 真ん中（2 秒）は赤と青が半分ずつ
    assert!(
        (70..190).contains(&m[0]) && (70..190).contains(&m[2]),
        "真ん中は混ざる：{m:?}"
    );
    assert!(z[2] > 200 && z[0] < 60, "終わり近くは青：{z:?}");
    assert!(e[2] > 200 && e[0] < 60, "後ろは青：{e:?}");
    // ワイプ（左へ）：真ん中では片側が青、反対側が赤
    let w = run("wipeleft", "wipe.mp4");
    let (l, rr) = (px(&w, 2.0, 40), px(&w, 2.0, 600));
    assert!(
        l[0] > 200 && rr[2] > 200 || l[2] > 200 && rr[0] > 200,
        "ワイプ：{l:?} {rr:?}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// 合成モード：重ねた絵の範囲だけ、下の色と式で混ぜる（画面の canvas と同じ式）
#[test]
fn blend_modes() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-blend", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let pic = |name: &str, col: &str| -> String {
        let f = dir.join(name);
        ff(
            &ffmpeg,
            &[
                "-f",
                "lavfi",
                "-i",
                &format!("color=c={col}:s=640x360"),
                "-frames:v",
                "1",
                &f.to_string_lossy(),
            ],
        );
        f.to_string_lossy().into_owned()
    };
    let (base, top) = (pic("base.png", "0x6496C8"), pic("top.png", "0xC86432"));
    let media = |id: &str, path: &str| Media {
        id: id.into(),
        n: id.into(),
        k: "画像".into(),
        file: 1,
        path: Some(path.into()),
        ..Default::default()
    };
    let track = |id: &str| Track {
        id: id.into(),
        kind: TrackKind::Video,
        h: 40.0,
        ..Default::default()
    };
    let run = |bm: &str| -> ([u8; 3], [u8; 3]) {
        let project = Project {
            v: 2,
            media: vec![media("a", &base), media("b", &top)],
            tracks: vec![track("V2"), track("V1")],
            clips: vec![
                Clip {
                    id: "x".into(),
                    tr: "V1".into(),
                    kind: ClipType::Media,
                    m: Some("a".into()),
                    src_out: 1.0,
                    ..Default::default()
                },
                Clip {
                    id: "y".into(),
                    tr: "V2".into(),
                    kind: ClipType::Media,
                    m: Some("b".into()),
                    src_out: 1.0,
                    scale: Some(50.0),
                    bm: Some(bm.into()),
                    ..Default::default()
                },
            ],
            ..Default::default()
        };
        let out = dir.join(format!("{bm}.mp4"));
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &settings(0.0, 1.0),
            &dir.join("w"),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        let px = |x: u32, y: u32| -> [u8; 3] {
            let o = Command::new(&ffmpeg)
                .args(["-v", "error", "-i"])
                .arg(&out)
                .args([
                    "-frames:v",
                    "1",
                    "-vf",
                    &format!("crop=8:8:{x}:{y},scale=1:1"),
                    "-f",
                    "rawvideo",
                    "-pix_fmt",
                    "rgb24",
                    "-",
                ])
                .output()
                .unwrap();
            [o.stdout[0], o.stdout[1], o.stdout[2]]
        };
        (px(316, 176), px(20, 20))
    };
    let near = |a: [u8; 3], b: [f64; 3]| a.iter().zip(b).all(|(x, y)| (*x as f64 - y).abs() <= 8.0);
    let (a, b) = ([100.0, 150.0, 200.0], [200.0, 100.0, 50.0]);
    let f = |g: &dyn Fn(f64, f64) -> f64| [g(a[0], b[0]), g(a[1], b[1]), g(a[2], b[2])];
    let cases: Vec<(&str, [f64; 3])> = vec![
        ("normal", b),
        ("add", f(&|x, y| (x + y).min(255.0))),
        ("multiply", f(&|x, y| x * y / 255.0)),
        (
            "screen",
            f(&|x, y| 255.0 - (255.0 - x) * (255.0 - y) / 255.0),
        ),
        (
            "overlay",
            f(&|x, y| {
                if x < 128.0 {
                    2.0 * x * y / 255.0
                } else {
                    255.0 - 2.0 * (255.0 - x) * (255.0 - y) / 255.0
                }
            }),
        ),
        ("darken", f(&|x, y| x.min(y))),
        ("difference", f(&|x, y| (x - y).abs())),
    ];
    for (bm, want) in cases {
        let (mid, edge) = run(bm);
        assert!(near(mid, want), "{bm}：{mid:?}（{want:?}）");
        assert!(near(edge, a), "{bm} の外側：{edge:?}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

/// 発光・閃光・単色化・シャープ・斜めクリッピング・フェード・画像合成：画面（fxExtra.ts）と同じ式の色になる
#[test]
fn person_mask() {
    use matsuko_core::export::Deco;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-seg", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let pic = |name: &str, col: &str| -> String {
        let f = dir.join(name);
        ff(
            &ffmpeg,
            &[
                "-f",
                "lavfi",
                "-i",
                &format!("color=c={col}:s=640x360"),
                "-frames:v",
                "1",
                &f.to_string_lossy(),
            ],
        );
        f.to_string_lossy().into_owned()
    };
    let (base, top) = (pic("base.png", "0x6496C8"), pic("top.png", "0xC86432"));
    let media = |id: &str, path: &str| Media {
        id: id.into(),
        n: id.into(),
        k: "画像".into(),
        file: 1,
        path: Some(path.into()),
        ..Default::default()
    };
    let run = |key: &str, c: Clip, name: &str| -> PathBuf {
        let project = Project {
            v: 2,
            media: vec![media("a", &base), media("b", &top)],
            tracks: vec![Track {
                id: "V1".into(),
                kind: TrackKind::Video,
                h: 40.0,
                ..Default::default()
            }],
            clips: vec![Clip {
                id: "c".into(),
                tr: "V1".into(),
                kind: ClipType::Media,
                m: Some("a".into()),
                src_out: 2.0,
                ..c
            }],
            ..Default::default()
        };
        let mut st = settings(0.0, 2.0);
        st.mask_dir = dir.clone();
        st.decos.insert(
            "c".into(),
            Deco {
                order: vec![key.into()],
                ..Default::default()
            },
        );
        let out = dir.join(name);
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &st,
            &dir.join("w"),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap_or_else(|e| panic!("{key}: {e}"));
        out
    };
    let px = |out: &Path, t: f64, x: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-ss", &format!("{t:.3}"), "-i"])
            .arg(out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=8:8:{x}:176,scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    let near =
        |a: [u8; 3], b: [f64; 3]| a.iter().zip(b).all(|(x, y)| (*x as f64 - y).abs() <= 10.0);
    let check = |name: &str, got: [u8; 3], want: [f64; 3]| {
        assert!(near(got, want), "{name}：{got:?}（{want:?}）")
    };
    // マスク：1 秒に 1 フレーム。最初は左半分、次は右半分が人物
    let sz = 192usize;
    let mut raw = vec![0u8; sz * sz * 2];
    for y in 0..sz {
        for x in 0..sz {
            raw[y * sz + x] = if x < sz / 2 { 255 } else { 0 };
            raw[sz * sz + y * sz + x] = if x < sz / 2 { 0 } else { 255 };
        }
    }
    std::fs::write(dir.join("m.gray"), &raw).unwrap();
    let sg = |mode: &str, inv: bool| Clip {
        sg: Some(matsuko_core::model::SegRef {
            f: "m.gray".into(),
            w: 192,
            h: 192,
            fps: 1.0,
            t0: 0.0,
            n: 2,
        }),
        sg_m: Some(mode.into()),
        sg_a: Some(60.0),
        sg_i: Some(if inv { 1.0 } else { 0.0 }),
        ..Default::default()
    };
    let l = 0.299 * 100.0 + 0.587 * 150.0 + 0.114 * 200.0;
    let orig = [100.0, 150.0, 200.0];
    let o = run("seg", sg("mono", false), "segmono.mp4");
    check("白黒：人物（左）", px(&o, 0.5, 100), orig);
    check("白黒：背景（右）", px(&o, 0.5, 540), [l, l, l]);
    check("白黒：次のフレームは逆", px(&o, 1.5, 100), [l, l, l]);
    check("白黒：次のフレームの人物", px(&o, 1.5, 540), orig);
    let o = run("seg", sg("dark", true), "segdark.mp4");
    check(
        "暗く・反転：人物の側が暗い",
        px(&o, 0.5, 100),
        [40.0, 60.0, 80.0],
    );
    check("暗く・反転：背景はそのまま", px(&o, 0.5, 540), orig);
    let o = run("seg", sg("cut", false), "segcut.mp4");
    check("背景を消す：人物", px(&o, 0.5, 100), orig);
    check("背景を消す：背景は黒", px(&o, 0.5, 540), [0.0, 0.0, 0.0]);
    let o = run("seg", sg("blur", false), "segblur.mp4");
    check("ぼかし：平らな色は変わらない", px(&o, 0.5, 540), orig);
    // 顔を隠す：マスクの内側（最初は左半分）を塗る・モザイク
    let fc = |mode: &str| Clip {
        fc: Some(matsuko_core::model::SegRef {
            f: "m.gray".into(),
            w: 192,
            h: 192,
            fps: 1.0,
            t0: 0.0,
            n: 2,
        }),
        fc_m: Some(mode.into()),
        fc_c: Some("#ff0000".into()),
        ..Default::default()
    };
    let o = run("face", fc("fill"), "facefill.mp4");
    check("塗る：顔（左）", px(&o, 0.5, 100), [255.0, 0.0, 0.0]);
    check("塗る：顔の外（右）", px(&o, 0.5, 540), orig);
    check(
        "塗る：次のフレームは右",
        px(&o, 1.5, 540),
        [255.0, 0.0, 0.0],
    );
    let o = run("face", fc("mosaic"), "facemosaic.mp4");
    check("モザイク：平らな色は変わらない", px(&o, 0.5, 100), orig);
}

#[test]
fn more_effects() {
    use matsuko_core::export::Deco;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-fx2", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let pic = |name: &str, col: &str| -> String {
        let f = dir.join(name);
        ff(
            &ffmpeg,
            &[
                "-f",
                "lavfi",
                "-i",
                &format!("color=c={col}:s=640x360"),
                "-frames:v",
                "1",
                &f.to_string_lossy(),
            ],
        );
        f.to_string_lossy().into_owned()
    };
    let (base, top) = (pic("base.png", "0x6496C8"), pic("top.png", "0xC86432"));
    let media = |id: &str, path: &str| Media {
        id: id.into(),
        n: id.into(),
        k: "画像".into(),
        file: 1,
        path: Some(path.into()),
        ..Default::default()
    };
    let run = |key: &str, c: Clip, name: &str| -> PathBuf {
        let project = Project {
            v: 2,
            media: vec![media("a", &base), media("b", &top)],
            tracks: vec![Track {
                id: "V1".into(),
                kind: TrackKind::Video,
                h: 40.0,
                ..Default::default()
            }],
            clips: vec![Clip {
                id: "c".into(),
                tr: "V1".into(),
                kind: ClipType::Media,
                m: Some("a".into()),
                src_out: 2.0,
                ..c
            }],
            ..Default::default()
        };
        let mut st = settings(0.0, 2.0);
        st.decos.insert(
            "c".into(),
            Deco {
                order: vec![key.into()],
                ..Default::default()
            },
        );
        let out = dir.join(name);
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &st,
            &dir.join("w"),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap_or_else(|e| panic!("{key}: {e}"));
        out
    };
    let px = |out: &Path, t: f64, x: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-ss", &format!("{t:.3}"), "-i"])
            .arg(out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=8:8:{x}:176,scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    let near = |a: [u8; 3], b: [f64; 3]| a.iter().zip(b).all(|(x, y)| (*x as f64 - y).abs() <= 8.0);
    let check = |name: &str, got: [u8; 3], want: [f64; 3]| {
        assert!(near(got, want), "{name}：{got:?}（{want:?}）")
    };
    let l = 0.299 * 100.0 + 0.587 * 150.0 + 0.114 * 200.0;
    let o = run(
        "mono",
        Clip {
            mo_s: Some(100.0),
            ..Default::default()
        },
        "mono.mp4",
    );
    check("単色化", px(&o, 0.5, 316), [l, l, l]);
    let o = run(
        "mono",
        Clip {
            mo_s: Some(100.0),
            mo_f: Some(1.0),
            mo_c: Some("#3080c0".into()),
            ..Default::default()
        },
        "mono-flat.mp4",
    );
    check(
        "単色化（濃淡を無視）",
        px(&o, 0.5, 316),
        [48.0, 128.0, 192.0],
    );
    let o = run(
        "flash",
        Clip {
            fl_a: Some(50.0),
            ..Default::default()
        },
        "flash.mp4",
    );
    check("閃光", px(&o, 0.5, 316), [177.5, 202.5, 227.5]);
    let o = run(
        "sharp",
        Clip {
            sr_a: Some(100.0),
            ..Default::default()
        },
        "sharp.mp4",
    );
    check(
        "シャープ（平らな色は変わらない）",
        px(&o, 0.5, 316),
        [100.0, 150.0, 200.0],
    );
    let o = run(
        "glow",
        Clip {
            gl_s: Some(100.0),
            gl_r: Some(20.0),
            ..Default::default()
        },
        "glow.mp4",
    );
    check("発光", px(&o, 0.5, 316), [200.0, 255.0, 255.0]);
    let o = run(
        "dclip",
        Clip {
            dc_on: Some(1.0),
            dc_a: Some(0.0),
            ..Default::default()
        },
        "dclip.mp4",
    );
    check(
        "斜めクリッピング（残る側）",
        px(&o, 0.5, 100),
        [100.0, 150.0, 200.0],
    );
    check(
        "斜めクリッピング（消える側）",
        px(&o, 0.5, 520),
        [0.0, 0.0, 0.0],
    );
    let o = run(
        "fade",
        Clip {
            fd_i: Some(1.0),
            ..Default::default()
        },
        "fade.mp4",
    );
    check("フェード（途中）", px(&o, 0.5, 316), [50.0, 75.0, 100.0]);
    check("フェード（後）", px(&o, 1.5, 316), [100.0, 150.0, 200.0]);
    let o = run(
        "icomp",
        Clip {
            ic_m: Some("b".into()),
            ic_b: Some("multiply".into()),
            ..Default::default()
        },
        "icm.mp4",
    );
    check(
        "画像合成（乗算）",
        px(&o, 0.5, 316),
        [
            100.0 * 200.0 / 255.0,
            150.0 * 100.0 / 255.0,
            200.0 * 50.0 / 255.0,
        ],
    );
    let o = run(
        "icomp",
        Clip {
            ic_m: Some("b".into()),
            ic_o: Some(50.0),
            ..Default::default()
        },
        "icn.mp4",
    );
    check(
        "画像合成（通常 50%）",
        px(&o, 0.5, 316),
        [150.0, 125.0, 125.0],
    );
    // 動画合成：1 秒の動画（赤）を 2 秒のクリップにくり返して重ねる（スクリーン）
    let vid = dir.join("v.mp4");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=red:s=320x180:d=1:r=30",
            "-pix_fmt",
            "yuv420p",
            &vid.to_string_lossy(),
        ],
    );
    let project = Project {
        v: 2,
        media: vec![
            media("a", &base),
            Media {
                id: "v".into(),
                n: "v".into(),
                k: "映像".into(),
                d: 1.0,
                file: 1,
                path: Some(vid.to_string_lossy().into_owned()),
                ..Default::default()
            },
        ],
        tracks: vec![Track {
            id: "V1".into(),
            kind: TrackKind::Video,
            h: 40.0,
            ..Default::default()
        }],
        clips: vec![Clip {
            id: "c".into(),
            tr: "V1".into(),
            kind: ClipType::Media,
            m: Some("a".into()),
            src_out: 2.0,
            ic_m: Some("v".into()),
            ic_b: Some("screen".into()),
            ..Default::default()
        }],
        ..Default::default()
    };
    let mut st = settings(0.0, 2.0);
    st.decos.insert(
        "c".into(),
        Deco {
            order: vec!["icomp".into()],
            ..Default::default()
        },
    );
    let out = dir.join("icv.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &st,
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    for t in [0.5, 1.5] {
        check(
            "動画合成（スクリーン・くり返し）",
            px(&out, t, 316),
            [255.0, 150.0, 200.0],
        );
    }
    let _ = std::fs::remove_dir_all(&dir);
}

/// 調整レイヤーの形のある範囲（楕円・回転）：中だけモザイクが掛かる（外は細かい市松模様のまま）
#[test]
fn shaped_adjustment_range() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-shape", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let img = dir.join("ck.png");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=black:s=640x360,format=gray,geq=lum='255*mod(floor(X/2)+floor(Y/2),2)'",
            "-frames:v",
            "1",
            &img.to_string_lossy(),
        ],
    );
    let run = |adj: Clip, name: &str| -> PathBuf {
        let project = Project {
            v: 2,
            media: vec![Media {
                id: "a".into(),
                n: "a".into(),
                k: "画像".into(),
                file: 1,
                path: Some(img.to_string_lossy().into_owned()),
                ..Default::default()
            }],
            tracks: vec![
                Track {
                    id: "V2".into(),
                    kind: TrackKind::Video,
                    h: 40.0,
                    ..Default::default()
                },
                Track {
                    id: "V1".into(),
                    kind: TrackKind::Video,
                    h: 40.0,
                    ..Default::default()
                },
            ],
            clips: vec![
                Clip {
                    id: "c".into(),
                    tr: "V1".into(),
                    kind: ClipType::Media,
                    m: Some("a".into()),
                    src_out: 1.0,
                    ..Default::default()
                },
                Clip {
                    id: "j".into(),
                    tr: "V2".into(),
                    kind: ClipType::Adj,
                    src_out: 1.0,
                    fx_mosaic: Some(32.0),
                    ..adj
                },
            ],
            ..Default::default()
        };
        let out = dir.join(name);
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &settings(0.0, 1.0),
            &dir.join("w"),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        out
    };
    // 1 画素の明るさ（市松模様のままなら 0 か 255 に近い、モザイクなら真ん中くらい）
    let flat = |out: &Path, x: u32, y: u32| -> bool {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("format=gray,crop=1:1:{x}:{y}"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ])
            .output()
            .unwrap();
        (70..186).contains(&o.stdout[0])
    };
    // 楕円（幅・高さ 40%）：中心と横の端の近くは中、斜め（四角なら中）は外
    let e = run(
        Clip {
            mask_w: Some(40.0),
            mask_h: Some(40.0),
            mask_s: Some("ellipse".into()),
            ..Default::default()
        },
        "e.mp4",
    );
    assert!(flat(&e, 320, 180) && flat(&e, 320 + 110, 180), "楕円の中");
    assert!(!flat(&e, 320 + 100, 180 + 56), "楕円の外（斜め）");
    let r = run(
        Clip {
            mask_w: Some(40.0),
            mask_h: Some(40.0),
            mask_s: Some("rect".into()),
            ..Default::default()
        },
        "r.mp4",
    );
    assert!(flat(&r, 320 + 100, 180 + 56), "四角なら斜めも中");
    // 横長の四角（幅 60%・高さ 10%）を 90 度回す：縦の線の上が中、横の線の上は外
    let t = run(
        Clip {
            mask_w: Some(60.0),
            mask_h: Some(10.0),
            rot: Some(90.0),
            ..Default::default()
        },
        "t.mp4",
    );
    assert!(flat(&t, 320, 180 + 72), "回した四角の中");
    assert!(!flat(&t, 320 + 120, 180), "回した四角の外");
    // 外側に掛ける：楕円の中は模様のまま、外がモザイク
    let o = run(
        Clip {
            mask_w: Some(40.0),
            mask_h: Some(40.0),
            mask_s: Some("ellipse".into()),
            mask_i: Some(1.0),
            ..Default::default()
        },
        "o.mp4",
    );
    assert!(!flat(&o, 320, 180) && flat(&o, 40, 40), "外側");
    let _ = std::fs::remove_dir_all(&dir);
}

/// キーフレームが多くてフィルターが長いとき（Windows のコマンドの長さの上限を超える）も書き出せる：フィルターはファイルで渡す
#[test]
fn long_filter_goes_through_a_file() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-long", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let img = dir.join("a.png");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=red:s=320x180",
            "-frames:v",
            "1",
            &img.to_string_lossy(),
        ],
    );
    // 2 秒に 1200 個の位置のキーフレーム（ジグザグ）
    let kf: Vec<matsuko_core::keyframes::Kf> = (0..1200)
        .map(|i| matsuko_core::keyframes::Kf {
            t: i as f64 * 0.0016,
            v: if i % 2 == 0 { -10.0 } else { 10.0 },
            e: None,
            ..Default::default()
        })
        .collect();
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "a".into(),
            n: "a".into(),
            k: "画像".into(),
            file: 1,
            path: Some(img.to_string_lossy().into_owned()),
            ..Default::default()
        }],
        tracks: vec![Track {
            id: "V1".into(),
            kind: TrackKind::Video,
            h: 40.0,
            ..Default::default()
        }],
        clips: vec![Clip {
            id: "c".into(),
            tr: "V1".into(),
            kind: ClipType::Media,
            m: Some("a".into()),
            src_out: 2.0,
            scale: Some(50.0),
            kf: Some([("x".to_string(), kf)].into_iter().collect()),
            ..Default::default()
        }],
        ..Default::default()
    };
    // 組み立てたフィルターが本当に長いこと
    let pl = matsuko_core::export::plan(
        &project,
        &[],
        &settings(0.0, 2.0),
        &dir.join("w"),
        &dir.join("o.mp4"),
        "libx264",
    )
    .unwrap();
    let longest = pl
        .steps
        .iter()
        .filter_map(|s| match s {
            matsuko_core::export::Step::Video { args, .. } => args.iter().map(|a| a.len()).max(),
            _ => None,
        })
        .max()
        .unwrap();
    assert!(longest > 4_000, "フィルターの長さ {longest}");
    // 長いフィルターはファイルで渡す形になる（FFmpeg 7 からは -/filter_complex、それより前は -filter_complex_script）
    let args = pl
        .steps
        .iter()
        .find_map(|s| match s {
            matsuko_core::export::Step::Video { args, .. }
                if args.iter().any(|a| a.len() > 4_000) =>
            {
                Some(args.clone())
            }
            _ => None,
        })
        .unwrap();
    std::fs::create_dir_all(dir.join("w")).unwrap();
    let v = matsuko_core::run::filter_to_file(&ffmpeg, &dir.join("w"), &args).unwrap();
    let i = v
        .iter()
        .position(|a| a == "-/filter_complex" || a == "-filter_complex_script")
        .expect("ファイルで渡す");
    assert!(dir.join("w").join(&v[i + 1]).is_file() && v.iter().all(|a| a.len() < 4_000));
    let out = dir.join("long.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &settings(0.0, 2.0),
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    assert!(out.is_file());
    let _ = std::fs::remove_dir_all(&dir);
}

/// 選択範囲：その下のエフェクト（ここではモザイク）は、範囲の中（PNG の白いところ）だけに掛かる
#[test]
fn selection_limits_effects_to_area() {
    use matsuko_core::export::Deco;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-sel", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    // 幅 16px の白黒の縞
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=640x360,format=gray,geq=lum='if(mod(floor(X/16),2),255,0)',format=rgb24",
            "-frames:v",
            "1",
            &p("stripes.png"),
        ],
    );
    // 範囲：右半分が白（範囲の中）
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=white:s=640x360,drawbox=x=0:y=0:w=320:h=360:color=black:t=fill",
            "-frames:v",
            "1",
            &p("sel.png"),
        ],
    );
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "s".into(),
            n: "s".into(),
            k: "画像".into(),
            file: 1,
            path: Some(p("stripes.png")),
            ..Default::default()
        }],
        tracks: vec![Track {
            id: "V1".into(),
            kind: TrackKind::Video,
            h: 40.0,
            ..Default::default()
        }],
        clips: vec![Clip {
            id: "c".into(),
            tr: "V1".into(),
            kind: ClipType::Media,
            m: Some("s".into()),
            start: 0.0,
            src_in: 0.0,
            src_out: 1.0,
            fx_mosaic: Some(120.0),
            ..Default::default()
        }],
        ..Default::default()
    };
    let mut st = settings(0.0, 1.0);
    st.decos.insert(
        "c".into(),
        Deco {
            order: vec!["sel".into(), "fxmosaic".into()],
            files: [("sel".to_string(), dir.join("sel.png"))]
                .into_iter()
                .collect(),
            ..Default::default()
        },
    );
    let out = dir.join("sel.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &st,
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    let px = |x: u32, y: u32| -> u8 {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(&out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=4:4:{x}:{y},scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ])
            .output()
            .unwrap();
        o.stdout[0]
    };
    // 範囲の外（左）：縞のまま（白い縞は白、黒い縞は黒）
    assert!(px(22, 180) > 200, "範囲の外の白い縞：{}", px(22, 180));
    assert!(px(6, 180) < 50, "範囲の外の黒い縞：{}", px(6, 180));
    // 範囲の中（右）：モザイクで灰色になる（白い縞のところも白くない）
    let v = px(342, 180);
    assert!((40..=215).contains(&v), "範囲の中はモザイク：{v}");
    let _ = std::fs::remove_dir_all(&dir);
}

/// 選択範囲の自動選択（色の範囲）：白に近い所だけにモザイクが掛かる（黒い縞はそのまま、白い縞は灰色になる）
#[test]
fn selection_color_range() {
    use matsuko_core::export::Deco;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-selc", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=640x360,format=gray,geq=lum='if(mod(floor(X/16),2),255,0)',format=rgb24",
            "-frames:v",
            "1",
            &p("stripes.png"),
        ],
    );
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "s".into(),
            n: "s".into(),
            k: "画像".into(),
            file: 1,
            path: Some(p("stripes.png")),
            ..Default::default()
        }],
        tracks: vec![Track {
            id: "V1".into(),
            kind: TrackKind::Video,
            h: 40.0,
            ..Default::default()
        }],
        clips: vec![Clip {
            id: "c".into(),
            tr: "V1".into(),
            kind: ClipType::Media,
            m: Some("s".into()),
            start: 0.0,
            src_in: 0.0,
            src_out: 1.0,
            fx_mosaic: Some(120.0),
            sl_s: Some("auto".into()),
            sl_a: Some("color".into()),
            sl_c: Some("#ffffff".into()),
            sl_t: Some(15.0),
            sl_f: Some(0.0),
            ..Default::default()
        }],
        ..Default::default()
    };
    let mut st = settings(0.0, 1.0);
    st.decos.insert(
        "c".into(),
        Deco {
            order: vec!["sel".into(), "fxmosaic".into()],
            ..Default::default()
        },
    );
    let out = dir.join("selc.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &st,
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    let px = |x: u32, y: u32| -> u8 {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(&out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=4:4:{x}:{y},scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ])
            .output()
            .unwrap();
        o.stdout[0]
    };
    // 黒い縞（範囲の外）：黒のまま
    assert!(px(6, 180) < 50, "黒い縞：{}", px(6, 180));
    // 白い縞（範囲の中）：モザイクで灰色
    let v = px(22, 180);
    assert!((40..=215).contains(&v), "白い縞はモザイク：{v}");
    let _ = std::fs::remove_dir_all(&dir);
}

/// 選択範囲の追跡（段階 4）：位置のキーフレームで、範囲が動く（最初は左半分、終わりは右半分にモザイク）
#[test]
fn selection_moves_with_keyframes() {
    use matsuko_core::export::Deco;
    use matsuko_core::keyframes::Kf;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-selkf", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=640x360,format=gray,geq=lum='if(mod(floor(X/16),2),255,0)',format=rgb24",
            "-frames:v",
            "1",
            &p("stripes.png"),
        ],
    );
    let mut kf = std::collections::BTreeMap::new();
    // 2 つ目の選択範囲（sel~2）のキーフレーム：主の選択範囲は使わず、名前の頭の付け方も確かめる
    kf.insert(
        "sel~2/slX".to_string(),
        vec![
            Kf {
                t: 0.0,
                v: -25.0,
                e: None,
                ..Default::default()
            },
            Kf {
                t: 2.0,
                v: 25.0,
                e: None,
                ..Default::default()
            },
        ],
    );
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "s".into(),
            n: "s".into(),
            k: "画像".into(),
            file: 1,
            path: Some(p("stripes.png")),
            ..Default::default()
        }],
        tracks: vec![Track {
            id: "V1".into(),
            kind: TrackKind::Video,
            h: 40.0,
            ..Default::default()
        }],
        clips: vec![Clip {
            id: "c".into(),
            tr: "V1".into(),
            kind: ClipType::Media,
            m: Some("s".into()),
            start: 0.0,
            src_in: 0.0,
            src_out: 2.0,
            fx_mosaic: Some(120.0),
            kf: Some(kf),
            ..Default::default()
        }],
        ..Default::default()
    };
    let sel = Clip {
        sl_s: Some("rect".into()),
        sl_x: Some(-25.0),
        sl_w: Some(50.0),
        sl_h: Some(100.0),
        sl_f: Some(1.0),
        ..Default::default()
    };
    let mut st = settings(0.0, 2.0);
    st.decos.insert(
        "c".into(),
        Deco {
            order: vec!["sel~2".into(), "fxmosaic".into()],
            extra: [("sel~2".to_string(), sel)].into_iter().collect(),
            ..Default::default()
        },
    );
    let out = dir.join("selkf.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &st,
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    let px = |at: &str, x: u32, y: u32| -> u8 {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-ss", at, "-i"])
            .arg(&out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=4:4:{x}:{y},scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ])
            .output()
            .unwrap();
        o.stdout[0]
    };
    let mos = |v: u8| (40..=215).contains(&v);
    // 最初：左半分にモザイク、右半分は縞のまま
    assert!(mos(px("0", 102, 180)), "最初の左：{}", px("0", 102, 180));
    assert!(
        px("0", 534, 180) > 200,
        "最初の右の白い縞：{}",
        px("0", 534, 180)
    );
    // 終わり：右半分にモザイク、左半分は縞のまま
    assert!(
        mos(px("1.9", 534, 180)),
        "終わりの右：{}",
        px("1.9", 534, 180)
    );
    assert!(
        px("1.9", 118, 180) > 200,
        "終わりの左の白い縞：{}",
        px("1.9", 118, 180)
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// 波紋・色ずれ：1 枚の絵に 1 つのエフェクトを掛けて書き出し、指定の時刻・場所の色（RGB）を返す
fn warp_px(
    name: &str,
    unit: &str,
    set: impl Fn(&mut Clip),
    at: &[(&str, u32, u32)],
) -> Option<Vec<[u8; 3]>> {
    use matsuko_core::export::Deco;
    let ffmpeg = tool("ffmpeg")?;
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    // 縦の縞（白・黒が 32px ごと）
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=640x360,format=gray,geq=lum='if(mod(floor(X/32),2),255,0)',format=rgb24",
            "-frames:v",
            "1",
            &p("stripes.png"),
        ],
    );
    let mut clip = Clip {
        id: "c".into(),
        tr: "V1".into(),
        kind: ClipType::Media,
        m: Some("s".into()),
        start: 0.0,
        src_in: 0.0,
        src_out: 2.0,
        ..Default::default()
    };
    set(&mut clip);
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "s".into(),
            n: "s".into(),
            k: "画像".into(),
            file: 1,
            path: Some(p("stripes.png")),
            ..Default::default()
        }],
        tracks: vec![Track {
            id: "V1".into(),
            kind: TrackKind::Video,
            h: 40.0,
            ..Default::default()
        }],
        clips: vec![clip],
        ..Default::default()
    };
    let mut st = settings(0.0, 2.0);
    st.decos.insert(
        "c".into(),
        Deco {
            order: vec![unit.into()],
            ..Default::default()
        },
    );
    let out = dir.join("o.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &st,
        &dir.join("w"),
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    let r = at
        .iter()
        .map(|(t, x, y)| {
            let o = Command::new(&ffmpeg)
                .args(["-v", "error", "-ss", t, "-i"])
                .arg(&out)
                .args([
                    "-frames:v",
                    "1",
                    "-vf",
                    &format!("crop=2:2:{x}:{y},scale=1:1"),
                    "-f",
                    "rawvideo",
                    "-pix_fmt",
                    "rgb24",
                    "-",
                ])
                .output()
                .unwrap();
            [o.stdout[0], o.stdout[1], o.stdout[2]]
        })
        .collect();
    let _ = std::fs::remove_dir_all(&dir);
    Some(r)
}

/// 色ずれ：角度 0 なら、白い縞の右の端の外に赤、左の端の外に青が出る
#[test]
fn rgbs_shifts_red_and_blue() {
    let Some(v) = warp_px(
        "rgbs",
        "rgbs",
        |c| {
            c.ca_a = Some(24.0);
            c.ca_d = Some(0.0);
        },
        &[("0.5", 66, 180), ("0.5", 26, 180), ("0.5", 48, 180)],
    ) else {
        return;
    };
    eprintln!("{v:?}");
    // 白い縞は 32..64。右の外（66）：赤だけ残る
    assert!(v[0][0] > 150 && v[0][2] < 100, "右の外：{:?}", v[0]);
    // 左の外（26）：青だけ残る
    assert!(v[1][2] > 150 && v[1][0] < 100, "左の外：{:?}", v[1]);
    // 縞の中ほどは白のまま
    assert!(v[2].iter().all(|&c| c > 200), "中：{:?}", v[2]);
}

/// 波紋：縞がゆがみ、時間で動く（同じ場所でも時刻によって色が変わる）
#[test]
fn ripple_warps_and_moves() {
    let pts: Vec<(&str, u32, u32)> = (0..8)
        .flat_map(|i| {
            [
                ("0.2", 200 + i * 9, 60 + i * 30),
                ("0.7", 200 + i * 9, 60 + i * 30),
            ]
        })
        .collect();
    let Some(v) = warp_px(
        "ripple",
        "ripple",
        |c| {
            c.rp_a = Some(40.0);
            c.rp_l = Some(120.0);
            c.rp_s = Some(1.0);
        },
        &pts,
    ) else {
        return;
    };
    eprintln!("{v:?}");
    let changed = v
        .chunks(2)
        .filter(|p| (p[0][1] as i32 - p[1][1] as i32).abs() > 60)
        .count();
    assert!(changed >= 2, "時刻で変わった場所：{changed} {v:?}");
}

/// MP4 のほかの形式：コーデック・画素の形・長さ・フレーム数を確かめる
#[test]
fn other_formats() {
    let (Some(ffmpeg), Some(ffprobe)) = (tool("ffmpeg"), tool("ffprobe")) else {
        return;
    };
    let f = fixture(&ffmpeg, "formats");
    let none = AtomicBool::new(false);
    let run = |name: &str, enc: &str, st: &Settings| {
        let out = f.dir.join(name);
        let encs = [enc.to_string()];
        let work = f.dir.join(format!("w-{name}"));
        export(
            &ffmpeg,
            &f.project,
            &f.titles,
            st,
            &work,
            &out,
            &encs,
            &none,
            |_| {},
        )
        .unwrap_or_else(|e| panic!("{name}：{e}"));
        probe(&ffprobe, &out)
    };
    let mut st = settings(1.0, 4.0);
    let frames = st.fps.frame(4.0) - st.fps.frame(1.0);
    for (name, enc, vc, pix, ac) in [
        ("a.mov", "prores_ks", "prores", "yuv422p10le", "pcm_s16le"),
        ("a.avi", "mjpeg", "mjpeg", "yuvj420p", "pcm_s16le"),
        ("a.webm", "libvpx-vp9", "vp9", "yuv420p", "opus"),
    ] {
        let v = run(name, enc, &st);
        let (i, a) = (stream(&v, "video").unwrap(), stream(&v, "audio").unwrap());
        assert_eq!(i["codec_name"], vc);
        assert_eq!(i["pix_fmt"], pix, "{name}");
        assert_eq!(i["nb_read_frames"], frames.to_string(), "{name}");
        assert_eq!(a["codec_name"], ac);
        let d: f64 = v["format"]["duration"].as_str().unwrap().parse().unwrap();
        assert!((d - 3.0).abs() < 0.1, "{name} {d}");
    }
    st.audio_only = true;
    for (name, ac) in [("a.wav", "pcm_s16le"), ("a.mp3", "mp3"), ("a.m4a", "aac")] {
        let v = run(name, "", &st);
        assert_eq!(stream(&v, "audio").unwrap()["codec_name"], ac);
        let d: f64 = v["format"]["duration"].as_str().unwrap().parse().unwrap();
        assert!((d - 3.0).abs() < 0.1, "{name} {d}");
    }
    let _ = std::fs::remove_dir_all(&f.dir);
}

/// 追加したエフェクト：画面が作ったフィルター・くり返す絵・トラックマットと、リピーターで増やしたテロップ（同じ画像を使う）
#[test]
fn new_effects_filters_mattes_and_copies() {
    use matsuko_core::export::{Deco, Seq};
    let Some(ffmpeg) = tool("ffmpeg") else {
        return;
    };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-fxnew", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    let make = |src: &str, out: &str, n: &str| {
        ff(
            &ffmpeg,
            &["-f", "lavfi", "-i", src, "-frames:v", n, &p(out)],
        );
    };
    make("color=c=red:s=640x360", "red.png", "1");
    // 左上の 160×90 だけが白い、透明なテロップ
    make(
        "color=c=white@1:s=160x90,format=rgba,pad=640:360:0:0:color=black@0",
        "title.png",
        "1",
    );
    // くり返す絵：1 枚目は透明、2 枚目から右下が青い
    make(
        "color=c=black@0:s=320x180:r=30,format=rgba,geq=r=0:g=0:b=255:a='if(gte(N,1)*gt(X,240)*gt(Y,130),255,0)'",
        "seq_%05d.png",
        "4",
    );
    let clip = |id: &str, tr: &str, kind| Clip {
        id: id.into(),
        tr: tr.into(),
        kind,
        m: Some("s".into()),
        src_out: 1.0,
        ..Default::default()
    };
    let tracks = ["V2", "V1"].map(|id| Track {
        id: id.into(),
        kind: TrackKind::Video,
        h: 40.0,
        ..Default::default()
    });
    let mut copy = clip("t~r1", "V2", ClipType::Title);
    // 複製は、位置をキーフレームで持つ（画面の bakeMotion と同じ形）
    copy.kf = serde_json::from_value(serde_json::json!({ "x": [{ "t": 0, "v": 50 }] })).unwrap();
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "s".into(),
            n: "s".into(),
            k: "画像".into(),
            file: 1,
            path: Some(p("red.png")),
            ..Default::default()
        }],
        tracks: tracks.to_vec(),
        clips: vec![
            clip("c", "V1", ClipType::Media),
            copy,
            clip("t", "V2", ClipType::Title),
        ],
        ..Default::default()
    };
    let titles = vec![TitleImage {
        clip: "t".into(),
        path: dir.join("title.png"),
        scroll: false,
        anim_in: None,
        anim_out: None,
    }];
    let shot = |name: &str, st: &Settings| -> Vec<[u8; 3]> {
        let out = dir.join(format!("{name}.mp4"));
        export(
            &ffmpeg,
            &project,
            &titles,
            st,
            &dir.join(format!("work-{name}")),
            &out,
            &["libopenh264", "libx264"].map(String::from),
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        // 左上（テロップ）・その複製・真ん中の下・右下
        [(80, 45), (400, 45), (200, 250), (610, 340)]
            .iter()
            .map(|(x, y)| {
                let o = Command::new(&ffmpeg)
                    .args(["-v", "error", "-ss", "0.5", "-i"])
                    .arg(&out)
                    .args(["-frames:v", "1", "-vf"])
                    .arg(format!("crop=2:2:{x}:{y},format=rgb24"))
                    .args(["-f", "rawvideo", "-"])
                    .output()
                    .unwrap();
                [o.stdout[0], o.stdout[1], o.stdout[2]]
            })
            .collect()
    };
    let near = |a: [u8; 3], b: [u8; 3]| a.iter().zip(b).all(|(x, y)| x.abs_diff(y) < 30);
    let (white, red, black) = ([255, 255, 255], [255, 0, 0], [0, 0, 0]);
    // 複製したテロップも映る。フィルターは赤 → 緑、右下にくり返す絵
    let mut st = settings(0.0, 1.0);
    st.decos.insert(
        "c".into(),
        Deco {
            order: vec!["zwv".into(), "zpt".into()],
            pads: [("zwv".to_string(), 8)].into(),
            filters: [(
                "zwv".to_string(),
                ",format=gbrap,split[{t}a][{t}b];[{t}a][{t}b]blend=all_mode=normal,geq=r=0:g='255*gte(T+{t0},0)':b='0*{pad}':a='alpha(X,Y)'"
                    .to_string(),
            )]
            .into(),
            seqs: [(
                "zpt".to_string(),
                Seq {
                    pattern: dir.join("seq_%05d.png"),
                    count: 4,
                },
            )]
            .into(),
            ..Default::default()
        },
    );
    let q = shot("filter", &st);
    assert!(near(q[0], white) && near(q[1], white), "{q:?}");
    assert!(near(q[2], [0, 255, 0]), "{q:?}");
    assert!(near(q[3], [0, 0, 255]), "{q:?}");
    // トラックマット：赤は上のテロップの形だけに残り、テロップそのものは映らない。反転はその外側
    for (how, want) in [
        ("a", [red, red, black, black]),
        ("ai", [black, black, red, red]),
        ("l", [red, red, black, black]),
    ] {
        let mut st = settings(0.0, 1.0);
        st.mattes.insert("c".into(), how.into());
        let q = shot(how, &st);
        assert!(q.iter().zip(want).all(|(a, b)| near(*a, b)), "{how}: {q:?}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

/// 3D：クリップの絵を 1 コマずつ取り出し（位置・大きさは掛けない）、描いたコマを透明つきの映像にして、ふつうの素材として重ねる
#[test]
fn three_frames_in_and_out() {
    use matsuko_core::export::layer_args;
    use matsuko_core::frames::{Reader, Writer};
    let Some(ffmpeg) = tool("ffmpeg") else {
        return;
    };
    let dir = std::env::temp_dir().join(format!("matsuko-three-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let src = dir.join("red.mp4");
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=red:s=64x64:r=30:d=2",
            "-c:v",
            "mpeg4",
            "-q:v",
            "1",
            &src.to_string_lossy(),
        ],
    );
    // 分けられたクリップ（~s0・~s1）と、関係のない調整レイヤー（カメラの項目つき）
    let project: Project = serde_json::from_value(serde_json::json!({
        "media": [{"id": "m", "n": "red", "k": "映像", "file": 1, "path": src.to_string_lossy(), "w": 64, "h": 64, "d": 2}],
        "tracks": [{"id": "V2", "kind": "v"}, {"id": "V1", "kind": "v"}],
        "clips": [
            {"id": "a~s0", "type": "media", "m": "m", "tr": "V1", "start": 0, "in": 0, "out": 0.5, "x": 50, "scale": 20, "op": 30, "d3": 1, "z": 100},
            {"id": "a~s1", "type": "media", "m": "m", "tr": "V1", "start": 0.5, "in": 0.5, "out": 1, "x": 50, "scale": 20, "d3": 1},
            {"id": "k", "type": "adj", "cam": 1, "fl": 35, "tr": "V2", "start": 0, "in": 0, "out": 1}
        ]
    }))
    .unwrap();
    let mut st = settings(0.0, 1.0);
    st.width = 128;
    st.height = 64;
    let steps = layer_args(&project, &[], &st, "a", 3, 27);
    assert_eq!(steps.iter().map(|s| s.1).collect::<Vec<_>>(), [12, 12]);
    let mut r = Reader::open(&ffmpeg, &dir, steps, 128, 64);
    let mut n = 0;
    while let Some(b) = r.next_frame().unwrap() {
        assert_eq!(b.len(), 128 * 64 * 4);
        let at = |x: usize, y: usize| &b[(y * 128 + x) * 4..][..4];
        // 中央に 100% で置いた正方形。左右は透明
        assert!(
            at(64, 32)[0] > 240 && at(64, 32)[3] == 255,
            "{:?}",
            at(64, 32)
        );
        assert_eq!(at(4, 32)[3], 0);
        n += 1;
    }
    assert_eq!(n, 24);
    // 途中で閉じても止まらない
    let steps = layer_args(&project, &[], &st, "a", 0, 30);
    let mut r = Reader::open(&ffmpeg, &dir, steps, 128, 64);
    r.next_frame().unwrap();
    drop(r);
    // トランジション：クリップの前後にはみ出した分も、同じ数だけ出る（写しの ~r1 は重ねない）
    let mut p2 = project.clone();
    p2.clips.retain(|c| c.id == "a~s0");
    p2.clips[0].id = "a".into();
    p2.clips[0].start = 1.0;
    let mut copy = p2.clips[0].clone();
    copy.id = "a~r1".into();
    p2.clips.push(copy);
    let steps = layer_args(&p2, &[], &st, "a", 15, 60);
    assert_eq!(steps.iter().map(|s| s.1).sum::<u64>(), 45);
    let mut r = Reader::open(&ffmpeg, &dir, steps, 128, 64);
    let mut n = 0;
    while let Some(b) = r.next_frame().unwrap() {
        let q = &b[(32 * 128 + 64) * 4..][..4];
        assert!(q[0] > 240 && q[3] == 255, "{n}: {q:?}");
        n += 1;
    }
    assert_eq!(n, 45);
    // 下の半分だけ、半透明の緑（不透明度を掛けた色で、下の行から渡す）
    let mut w = Writer::open(&ffmpeg, &dir.join("t.mkv"), 128, 64, Fps::parse("30")).unwrap();
    let mut f = vec![0u8; 128 * 64 * 4];
    for p in f[..128 * 32 * 4].chunks_mut(4) {
        p.copy_from_slice(&[0, 128, 0, 128]);
    }
    assert!(w.write(&f[4..]).is_err());
    for _ in 0..10 {
        w.write(&f).unwrap();
    }
    let out = w.finish().unwrap();
    let o = Command::new(&ffmpeg)
        .args(["-v", "error", "-i"])
        .arg(&out)
        .args(["-f", "rawvideo", "-pix_fmt", "rgba", "-"])
        .output()
        .unwrap()
        .stdout;
    assert_eq!(o.len(), 128 * 64 * 4 * 10);
    assert_eq!(o[3], 0);
    let q = &o[(48 * 128 + 5) * 4..][..4];
    // 色の並びの変換で、1 段階ほどずれることがある
    assert!(q[1] >= 250 && q[3].abs_diff(128) <= 2, "{q:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

/// モーションブラーの混ぜ方：半透明の白は、混ぜても白のまま（FFmpeg の版による違いを見つける）
#[test]
fn blur_keeps_colour_of_translucent() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let o = Command::new(&ffmpeg)
        .args(["-v", "error", "-f", "lavfi", "-i"])
        .arg("color=c=white@0.5:s=16x16:r=30,format=rgba,premultiply=inplace=1,tmix=frames=4,unpremultiply=inplace=1")
        .args(["-frames:v", "6", "-f", "rawvideo", "-pix_fmt", "rgba", "-"])
        .output()
        .unwrap();
    let q = &o.stdout[o.stdout.len() - 4..];
    assert!(q[0] >= 250 && q[3].abs_diff(128) <= 2, "{q:?}");
}

/// 透けている絵：縁取り・グラデーション・凸エッジを、絵の形に沿って掛ける（フィルターは画面の deco.ts の shapeFilter が作るもの）
#[test]
fn styles_follow_the_shape() {
    use matsuko_core::export::Deco;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-shape-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    // 640×360 の真ん中に 200×120 の赤い四角、まわりは透明（色は緑にして、混ざれば分かるようにする）
    let hole = "color=c=black:s=640x360,format=rgba,geq=r='if(between(X,220,419)*between(Y,120,239),255,0)':g='if(between(X,220,419)*between(Y,120,239),0,255)':b=0:a='if(between(X,220,419)*between(Y,120,239),255,0)'";
    for (src, f) in [
        ("color=c=white:s=640x360,format=rgba", "white.png"),
        (hole, "hole.png"),
        ("color=c=blue:s=640x360,format=rgba", "blue.png"),
    ] {
        ff(
            &ffmpeg,
            &["-f", "lavfi", "-i", src, "-frames:v", "1", &p(f)],
        );
    }
    let m = |id: &str, f: &str| Media {
        id: id.into(),
        n: id.into(),
        k: "画像".into(),
        file: 1,
        path: Some(p(f)),
        ..Default::default()
    };
    let tr = |id: &str| Track {
        id: id.into(),
        kind: TrackKind::Video,
        h: 40.0,
        ..Default::default()
    };
    let clip = |id: &str, t: &str, media: &str| Clip {
        id: id.into(),
        tr: t.into(),
        kind: ClipType::Media,
        m: Some(media.into()),
        start: 0.0,
        src_in: 0.0,
        src_out: 0.2,
        ..Default::default()
    };
    let run = |name: &str, key: &str, filter: &str, file: bool, pad: i64, blur: bool| {
        let mut c = clip("c", "V2", "r");
        if blur {
            c.fx_blur = Some(20.0);
        }
        let project = Project {
            v: 2,
            media: vec![m("w", "white.png"), m("r", "hole.png")],
            tracks: vec![tr("V2"), tr("V1")],
            clips: vec![clip("bg", "V1", "w"), c],
            ..Default::default()
        };
        let mut st = settings(0.0, 0.2);
        let mut d = Deco {
            order: vec![key.into()],
            ..Default::default()
        };
        if !filter.is_empty() {
            d.filters.insert(key.into(), filter.into());
        }
        if file {
            d.files.insert(key.into(), dir.join("blue.png"));
        }
        if pad > 0 {
            d.pads.insert(key.into(), pad);
        }
        d.pads.insert("@alpha".into(), 1);
        st.decos.insert("c".into(), d);
        let out = dir.join(format!("{name}.mp4"));
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &st,
            &dir.join("w"),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        out
    };
    let px = |out: &std::path::Path, x: u32, y: u32| -> [u8; 3] {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(out)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &format!("crop=2:2:{x}:{y},scale=1:1"),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ])
            .output()
            .unwrap();
        [o.stdout[0], o.stdout[1], o.stdout[2]]
    };
    let near = |a: [u8; 3], b: [u8; 3]| a.iter().zip(b).all(|(x, y)| x.abs_diff(y) < 40);
    let (red, white, yellow, blue) = ([255, 0, 0], [255, 255, 255], [255, 255, 0], [0, 0, 255]);
    let round = r",format=rgba,split=3[{t}a][{t}b][{t}c];[{t}b]alphaextract,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation=coordinates=90,dilation,dilation=coordinates=90[{t}m];[{t}c]lutrgb=r=255:g=255:b=0[{t}d];[{t}d][{t}m]alphamerge[{t}e];[{t}e][{t}a]overlay=format=auto:shortest=1,format=rgba";
    let sq = r",format=rgba,split=3[{t}a][{t}b][{t}c];[{t}b]alphaextract,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation[{t}m];[{t}c]lutrgb=r=255:g=255:b=0[{t}d];[{t}d][{t}m]alphamerge[{t}e];[{t}e][{t}a]overlay=format=auto:shortest=1,format=rgba";
    let paint = r",format=rgba,split=3[{t}a][{t}b][{t}c];[{t}b]alphaextract,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation,dilation=coordinates=90,dilation=coordinates=90,dilation,dilation=coordinates=90[{t}m];[{i}:v]format=rgba[{t}o];[{t}o][{t}c]scale2ref[{t}d][{t}n];[{t}n]nullsink;[{t}d][{t}m]alphamerge[{t}e];[{t}e][{t}a]overlay=format=auto:shortest=1,format=rgba";
    let grad = r",format=rgba,split[{t}a][{t}b];[{t}b]alphaextract[{t}l];[{i}:v]format=rgba[{t}o];[{t}o][{t}a]scale2ref[{t}p][{t}q];[{t}q][{t}p]overlay=format=auto:eof_action=repeat,format=rgba[{t}r];[{t}r][{t}l]alphamerge";
    let bevel = r",format=rgba,split=4[{t}a][{t}b][{t}w][{t}k];[{t}b]alphaextract,split=4[{t}1][{t}2][{t}3][{t}4];[{t}3]pad=iw+20:ih+20:20:20:color=black,crop=iw-20:ih-20:0:0[{t}5];[{t}4]pad=iw+20:ih+20:0:0:color=black,crop=iw-20:ih-20:20:20[{t}6];[{t}1][{t}5]blend=all_mode=subtract,lut=y=val*0.7500[{t}7];[{t}2][{t}6]blend=all_mode=subtract,lut=y=val*0.7500[{t}8];[{t}w]lutrgb=r=255:g=255:b=255[{t}W];[{t}W][{t}7]alphamerge[{t}x];[{t}k]lutrgb=r=0:g=0:b=0[{t}K];[{t}K][{t}8]alphamerge[{t}y];[{t}a][{t}x]overlay=format=auto[{t}z];[{t}z][{t}y]overlay=format=auto,format=rgba";
    // 縁取り：形の外側だけに付き、画面の端には付かない。角は、ふつうは丸く、角縁取りは四角
    let o = run("round", "stBorder", round, false, 20, false);
    assert!(near(px(&o, 320, 180), red), "{:?}", px(&o, 320, 180));
    assert!(near(px(&o, 320, 108), yellow), "{:?}", px(&o, 320, 108));
    assert!(near(px(&o, 204, 104), white), "{:?}", px(&o, 204, 104));
    assert!(near(px(&o, 4, 4), white), "{:?}", px(&o, 4, 4));
    let o = run("sq", "stBorder", sq, false, 20, false);
    assert!(near(px(&o, 204, 104), yellow), "{:?}", px(&o, 204, 104));
    assert!(near(px(&o, 320, 90), white), "{:?}", px(&o, 320, 90));
    let o = run("paint", "stBorder", paint, true, 20, false);
    assert!(near(px(&o, 320, 108), blue), "{:?}", px(&o, 320, 108));
    assert!(near(px(&o, 320, 180), red), "{:?}", px(&o, 320, 180));
    let o = run("grad", "stGrad", grad, true, 0, false);
    assert!(near(px(&o, 320, 180), blue), "{:?}", px(&o, 320, 180));
    assert!(near(px(&o, 100, 100), white), "{:?}", px(&o, 100, 100));
    let o = run("bevel", "stBevel", bevel, false, 0, false);
    assert!(
        near(px(&o, 228, 180), [255, 191, 191]),
        "{:?}",
        px(&o, 228, 180)
    );
    assert!(near(px(&o, 408, 180), [64, 0, 0]), "{:?}", px(&o, 408, 180));
    assert!(near(px(&o, 100, 100), white), "{:?}", px(&o, 100, 100));
    // ぼかし：透けている所の色（緑）が混ざらない
    let o = run("blur", "blur", "", false, 0, true);
    assert!(near(px(&o, 224, 180), red), "{:?}", px(&o, 224, 180));
    assert!(near(px(&o, 210, 180), white), "{:?}", px(&o, 210, 180));
    let _ = std::fs::remove_dir_all(&dir);
}

/// 拡大率 0%：止まったクリップも、キーフレームで縮めたものも、点を残さず見えなくなる
#[test]
fn zero_scale_is_invisible() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-zero-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = |f: &str| dir.join(f).to_string_lossy().into_owned();
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=white:s=640x360",
            "-frames:v",
            "1",
            &p("w.png"),
        ],
    );
    for (name, extra) in [
        ("still", r#""scale":0"#),
        (
            "keys",
            r#""kf":{"scale":[{"t":0,"v":0},{"t":1,"v":0}],"x":[{"t":0,"v":0},{"t":1,"v":0.5}]}"#,
        ),
        ("resize", r#""rsOn":1,"rsW":0"#),
    ] {
        let project: Project = serde_json::from_str(&format!(
            r#"{{"v":2,"media":[{{"id":"w","n":"w","k":"画像","file":1,"path":{:?}}}],"tracks":[{{"id":"V1","kind":"v","h":40}}],"clips":[{{"id":"c","tr":"V1","type":"media","m":"w","start":0,"in":0,"out":0.3,{extra}}}]}}"#,
            p("w.png")
        ))
        .unwrap();
        let mut st = settings(0.0, 0.3);
        if name == "resize" {
            st.decos.insert(
                "c".into(),
                matsuko_core::export::Deco {
                    order: vec!["rsz".into()],
                    ..Default::default()
                },
            );
        }
        let out = dir.join(format!("{name}.mp4"));
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &st,
            &dir.join("w"),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(&out)
            .args(["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"])
            .output()
            .unwrap();
        let max = o.stdout.iter().max().copied().unwrap_or(255);
        assert!(max < 24, "{name}: {max}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

/// ネスト：透明つきの中間ファイル（調整レイヤーがあっても、何もない所は透明のまま）を、外の書き出しで重ねる
#[test]
fn nest_alpha() {
    let Some(ff) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-nest-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    for enc in matsuko_core::export::ALPHA_ENCODERS {
        let inner: Project = serde_json::from_value(serde_json::json!({
            "v": 2,
            "media": [{"id": "r", "n": "r", "k": "映像", "col": ["#ff0000"], "d": 9}],
            "tracks": [{"id": "V2", "kind": "v", "h": 40}, {"id": "V1", "kind": "v", "h": 40}],
            "clips": [
                {"id": "a", "tr": "V1", "type": "media", "m": "r", "start": 0, "in": 0, "out": 1, "scale": 50},
                {"id": "j", "tr": "V2", "type": "adj", "start": 0, "in": 0, "out": 1, "fxBlur": 0, "fxVig": 40}
            ]
        }))
        .unwrap();
        // 中身は 1 秒。使う所まで（2 秒）作ると、残りは透明になる
        let mut st = settings(0.0, 2.0);
        st.alpha = true;
        let mov = dir.join(format!("{enc}.mov"));
        let no = AtomicBool::new(false);
        export(
            &ff,
            &inner,
            &[],
            &st,
            &dir.join("w1"),
            &mov,
            &[enc.to_string()],
            &no,
            |_| {},
        )
        .unwrap();
        let outer: Project = serde_json::from_value(serde_json::json!({
            "v": 2,
            "media": [
                {"id": "b", "n": "b", "k": "映像", "col": ["#0000ff"], "d": 9},
                {"id": "seq:S2", "n": "n", "k": "映像", "path": mov.to_string_lossy(), "file": 1, "noAudio": 1, "d": 1}
            ],
            "tracks": [{"id": "V2", "kind": "v", "h": 40}, {"id": "V1", "kind": "v", "h": 40}],
            "clips": [
                {"id": "x", "tr": "V1", "type": "media", "m": "b", "start": 0, "in": 0, "out": 2},
                {"id": "y", "tr": "V2", "type": "media", "m": "seq:S2", "start": 0, "in": 0, "out": 2}
            ]
        }))
        .unwrap();
        let out = dir.join(format!("{enc}.mp4"));
        let st = settings(0.0, 2.0);
        export(
            &ff,
            &outer,
            &[],
            &st,
            &dir.join("w2"),
            &out,
            &["libopenh264", "libx264"].map(String::from),
            &no,
            |_| {},
        )
        .unwrap();
        let px = |t: &str| {
            let o = std::process::Command::new(&ff)
                .args(["-v", "error", "-ss", t, "-i"])
                .arg(&out)
                .args(["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
                .output()
                .unwrap()
                .stdout;
            let (w, h) = (st.width as usize, st.height as usize);
            let at = |x: usize, y: usize| {
                let i = (y * w + x) * 3;
                [o[i], o[i + 1], o[i + 2]]
            };
            (at(w / 2, h / 2), at(w / 20, h / 20))
        };
        let (mid, edge) = px("0.5");
        assert!(mid[0] > 200 && mid[2] < 60, "{enc} 中央は赤：{mid:?}");
        assert!(edge[2] > 200 && edge[0] < 60, "{enc} 端は下の青：{edge:?}");
        let (mid, _) = px("1.5");
        assert!(
            mid[2] > 200 && mid[0] < 60,
            "{enc} 中身が終わったら何も出ない：{mid:?}"
        );
    }
    let _ = std::fs::remove_dir_all(&dir);
}

/// 手ぶれ補正：動かす向き・拡大・フレームごとの値
#[test]
fn stabilised_clip_moves_the_picture() {
    use matsuko_core::export::Stab;
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-stab", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let work = dir.join("work");
    std::fs::create_dir_all(&work).unwrap();
    // 黒い画面の真ん中から右へ 64px のところに、白い四角（中心は 384, 180）
    let src = dir.join("src.mp4");
    let ok = Command::new(&ffmpeg)
        .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
        .arg("color=c=black:s=640x360:r=30:d=2,drawbox=x=374:y=170:w=20:h=20:c=white:t=fill")
        .args(["-pix_fmt", "yuv420p"])
        .arg(&src)
        .status()
        .unwrap();
    assert!(ok.success());
    let project = Project {
        v: 2,
        media: vec![Media {
            id: "m".into(),
            n: "m".into(),
            k: "映像".into(),
            file: 1,
            path: Some(src.to_string_lossy().into_owned()),
            ..Default::default()
        }],
        tracks: vec![Track {
            id: "V1".into(),
            kind: TrackKind::Video,
            h: 40.0,
            ..Default::default()
        }],
        clips: vec![Clip {
            id: "c".into(),
            tr: "V1".into(),
            kind: ClipType::Media,
            m: Some("m".into()),
            start: 0.0,
            src_in: 0.0,
            src_out: 2.0,
            ..Default::default()
        }],
        ..Default::default()
    };
    let mut st = settings(0.0, 2.0);
    // 1 秒まで：右へ 10%（64px）・1.25 倍。1 秒から：90 度右回り
    let v = (0..=60)
        .map(|i| {
            if i < 30 {
                [0.1, 0.0, 0.0]
            } else {
                [0.0, 0.0, std::f64::consts::FRAC_PI_2]
            }
        })
        .collect();
    st.stabs.insert(
        "c".into(),
        Stab {
            t0: 0.0,
            dt: 1.0 / 30.0,
            z: 1.25,
            v,
        },
    );
    let out = dir.join("out.mp4");
    let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
    export(
        &ffmpeg,
        &project,
        &[],
        &st,
        &work,
        &out,
        &encs,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    // 明るい画素の重心
    let centre = |t: &str| -> (f64, f64) {
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-ss", t, "-i"])
            .arg(&out)
            .args(["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"])
            .output()
            .unwrap()
            .stdout;
        let (mut x, mut y, mut n) = (0.0, 0.0, 0.0);
        for (i, v) in o.iter().enumerate().filter(|(_, v)| **v > 128) {
            let _ = v;
            x += (i % 640) as f64 + 0.5;
            y += (i / 640) as f64 + 0.5;
            n += 1.0;
        }
        (x / n, y / n)
    };
    let (a, b) = (centre("0.5"), centre("1.5"));
    assert!(
        (a.0 - 464.0).abs() < 1.5 && (a.1 - 180.0).abs() < 1.5,
        "{a:?}"
    );
    assert!(
        (b.0 - 320.0).abs() < 1.5 && (b.1 - 260.0).abs() < 1.5,
        "{b:?}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// 時間のエフェクト：コマごとに明るさの違う素材で、どのコマが映っているかを調べる
/// （逆再生・静止・コマ落とし・フレーム補間。素材の n 番目のコマの明るさは 20＋3n）
#[test]
fn time_remap_hold_and_blend() {
    let Some(ffmpeg) = tool("ffmpeg") else { return };
    let dir = std::env::temp_dir().join(format!("matsuko-export-{}-time", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let src = dir.join("n.mkv").to_string_lossy().into_owned();
    ff(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=64x36:r=30:d=2,format=yuv420p,geq=lum='20+3*N':cb=128:cr=128",
            "-c:v",
            "ffv1",
            &src,
        ],
    );
    let run = |name: &str, clips: Vec<Clip>, to: f64| -> Vec<f64> {
        let project = Project {
            v: 2,
            media: vec![Media {
                id: "s".into(),
                n: "s".into(),
                k: "映像".into(),
                d: 2.0,
                file: 1,
                no_audio: 1,
                path: Some(src.clone()),
                ..Default::default()
            }],
            tracks: vec![Track {
                id: "V1".into(),
                kind: TrackKind::Video,
                h: 40.0,
                ..Default::default()
            }],
            clips,
            ..Default::default()
        };
        let mut st = settings(0.0, to);
        (st.width, st.height) = (64, 36);
        let out = dir.join(format!("{name}.mp4"));
        let encs: Vec<String> = ["libopenh264", "libx264"].map(String::from).to_vec();
        export(
            &ffmpeg,
            &project,
            &[],
            &st,
            &dir.join(name),
            &out,
            &encs,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        let o = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(&out)
            .args([
                "-vf",
                "extractplanes=y,scale=1:1:flags=area",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ])
            .output()
            .unwrap();
        o.stdout.iter().map(|v| (*v as f64 - 20.0) / 3.0).collect()
    };
    let clip = |id: &str, start: f64, a: f64, b: f64, ms: f64, rate: f64| Clip {
        id: id.into(),
        tr: "V1".into(),
        kind: ClipType::Media,
        m: Some("s".into()),
        start,
        src_in: a,
        src_out: b,
        ms: Some(ms),
        rate: Some(rate),
        ..Default::default()
    };
    let near = |n: &str, v: &[f64], want: &dyn Fn(usize) -> f64, tol: f64| {
        for (i, x) in v.iter().enumerate() {
            assert!((x - want(i)).abs() <= tol, "{n} {i}：{x} ／ {}", want(i));
        }
    };
    // 1.5 秒の位置から 0.5 秒逆再生 → 1.0 秒の絵で 0.5 秒静止 → 2 倍で 0.5 秒
    let v = run(
        "rev",
        vec![
            clip("a", 0.0, 0.0, 0.5, 1.5, -1.0),
            clip("b", 0.5, 0.5, 1.0, 1.0, 0.0),
            clip("c", 1.0, 1.0, 1.5, 0.5, 2.0),
        ],
        1.5,
    );
    eprintln!("{v:.1?}");
    assert_eq!(v.len(), 45);
    near(
        "逆再生など",
        &v,
        &|i| {
            if i < 15 {
                45.0 - i as f64
            } else if i < 30 {
                30.0
            } else {
                15.0 + 2.0 * (i - 30) as f64
            }
        },
        1.6,
    );
    // コマ落とし：1 秒 10 コマ。区切りの途中から始まっても、区切りの頭の絵になる
    let mut c = clip("h", 0.0, 2.0 / 30.0, 1.0 + 2.0 / 30.0, 2.0 / 30.0, 1.0);
    c.hz = Some(10.0);
    let v = run("hold", vec![c], 1.0);
    eprintln!("{v:.1?}");
    near(
        "コマ落とし",
        &v,
        &|i| ((i as f64 + 2.0) / 3.0 + 0.01).floor() * 3.0,
        0.9,
    );
    // 4 分の 1 の速さ：補間すると、コマの間の明るさになる
    for m in ["mix", "flow"] {
        let mut c = clip("m", 0.0, 0.0, 1.0, 0.5, 0.25);
        c.itp = Some(m.into());
        let v = run(m, vec![c], 1.0);
        eprintln!("{m} {v:.1?}");
        near(m, &v, &|i| 15.0 + i as f64 / 4.0, 1.1);
        let steps = v.windows(2).filter(|w| (w[1] - w[0]).abs() > 0.1).count();
        assert!(steps > 15, "{m}：{steps}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}
