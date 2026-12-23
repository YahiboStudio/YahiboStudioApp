//! 画面とのコマの受け渡し（3D の書き出し）。
//!
//! 3D は、プレビューと同じ描画（画面の WebGL）で書き出しの絵も作る。
//! - [`Reader`]：3D に置く映像を、FFmpeg で 1 コマずつ取り出す（rgba）
//! - [`Writer`]：画面が描いたコマを受け取り、透明つきの中間ファイルにする。書き出しでは、ふつうの映像の素材として重ねる

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{sync_channel, Receiver};
use std::sync::Arc;

use crate::export::Fps;
use crate::run::{command, filter_to_file};

/// 先に読んでおくコマの数（1080p で 1 コマ約 8 MB）
const AHEAD: usize = 3;

/// 映像を 1 コマずつ読む
pub struct Reader {
    rx: Option<Receiver<Result<Vec<u8>, String>>>,
    stop: Arc<AtomicBool>,
    th: Option<std::thread::JoinHandle<()>>,
}

impl Reader {
    /// `steps` は [`crate::export::layer_args`] の結果
    pub fn open(
        ffmpeg: &Path,
        work: &Path,
        steps: Vec<(Vec<String>, u64)>,
        width: u32,
        height: u32,
    ) -> Reader {
        let (tx, rx) = sync_channel(AHEAD);
        let stop = Arc::new(AtomicBool::new(false));
        let (exe, dir, st) = (ffmpeg.to_path_buf(), work.to_path_buf(), stop.clone());
        let size = width as usize * height as usize * 4;
        let th = std::thread::spawn(move || {
            for (args, frames) in steps {
                let r = read_step(&exe, &dir, &args, frames, size, |b| {
                    !st.load(Ordering::Relaxed) && tx.send(Ok(b)).is_ok()
                });
                match r {
                    Ok(true) => {}
                    Ok(false) => return,
                    Err(e) => {
                        let _ = tx.send(Err(e));
                        return;
                    }
                }
            }
        });
        Reader {
            rx: Some(rx),
            stop,
            th: Some(th),
        }
    }

    /// 次のコマ（終わりなら None）
    pub fn next_frame(&mut self) -> Result<Option<Vec<u8>>, String> {
        match self.rx.as_ref().map(|r| r.recv()) {
            Some(Ok(r)) => r.map(Some),
            _ => Ok(None),
        }
    }
}

impl Drop for Reader {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        // 送り先を先に閉じる（読み手が送信待ちで止まらないように）
        self.rx.take();
        if let Some(t) = self.th.take() {
            let _ = t.join();
        }
    }
}

/// 1 つの区間を読む。each が false を返したら、FFmpeg を止めて false を返す
fn read_step(
    exe: &Path,
    work: &Path,
    args: &[String],
    frames: u64,
    size: usize,
    mut each: impl FnMut(Vec<u8>) -> bool,
) -> Result<bool, String> {
    let args = filter_to_file(exe, work, args)?;
    let mut ch = command(exe)
        .current_dir(work)
        .args(&args)
        .spawn()
        .map_err(|e| format!("FFmpeg を起動できませんでした：{e}"))?;
    let err = drain(&mut ch);
    let mut out = ch.stdout.take().ok_or("FFmpeg の出力を読めません")?;
    let mut last: Option<Vec<u8>> = None;
    for _ in 0..frames {
        let mut b = vec![0u8; size];
        if out.read_exact(&mut b).is_err() {
            // 素材が少し短いときは、最後の絵で埋める（区間のコマ数を守る）
            let Some(l) = &last else {
                let _ = ch.wait();
                return Err(format!(
                    "3D に置く映像を読めませんでした：{}",
                    err.join().unwrap_or_default()
                ));
            };
            b.clone_from(l);
        } else {
            last = Some(b.clone());
        }
        if !each(b) {
            let _ = ch.kill();
            let _ = ch.wait();
            return Ok(false);
        }
    }
    drop(out);
    let _ = ch.wait();
    Ok(true)
}

fn drain(ch: &mut Child) -> std::thread::JoinHandle<String> {
    let e = ch.stderr.take();
    std::thread::spawn(move || {
        let mut v = vec![];
        if let Some(mut e) = e {
            let _ = e.read_to_end(&mut v);
        }
        let t = String::from_utf8_lossy(&v).trim().to_string();
        let n = t.chars().count();
        t.chars().skip(n.saturating_sub(400)).collect()
    })
}

/// 描いたコマを、透明つきの中間ファイルに書く
pub struct Writer {
    ch: Child,
    err: Option<std::thread::JoinHandle<String>>,
    path: PathBuf,
    size: usize,
    buf: Vec<u8>,
    done: bool,
}

impl Writer {
    /// コマは WebGL から読んだまま渡す：下の行から始まり、色には不透明度が掛かっている
    pub fn open(
        ffmpeg: &Path,
        path: &Path,
        width: u32,
        height: u32,
        fps: Fps,
    ) -> Result<Writer, String> {
        let mut c = command(ffmpeg);
        c.stdin(Stdio::piped()).stdout(Stdio::null());
        c.args(["-hide_banner", "-loglevel", "error", "-y"])
            .args(["-f", "rawvideo", "-pix_fmt", "rgba", "-s"])
            .arg(format!("{width}x{height}"))
            .arg("-r")
            .arg(fps.arg())
            .args(["-i", "-", "-vf"])
            .arg("vflip,format=bgra")
            // FFV1：劣化しない。スライスに分けて、並べて圧縮する
            .args([
                "-c:v",
                "ffv1",
                "-level",
                "3",
                "-slices",
                "12",
                "-slicecrc",
                "0",
            ])
            .args(["-threads", "4", "-pix_fmt", "bgra"])
            .arg(path);
        let mut ch = c
            .spawn()
            .map_err(|e| format!("FFmpeg を起動できませんでした：{e}"))?;
        let err = Some(drain(&mut ch));
        Ok(Writer {
            ch,
            err,
            path: path.to_path_buf(),
            size: width as usize * height as usize * 4,
            buf: vec![],
            done: false,
        })
    }

    pub fn write(&mut self, frame: &[u8]) -> Result<(), String> {
        if frame.len() != self.size {
            return Err("3D のコマの大きさが合いません".into());
        }
        // 色に掛かっている不透明度を戻す。FFmpeg の unpremultiply は、版によって何もしないので使わない
        self.buf.clear();
        self.buf.extend_from_slice(frame);
        for p in self.buf.chunks_exact_mut(4) {
            let a = p[3] as u32;
            if a > 0 && a < 255 {
                for c in &mut p[..3] {
                    *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
                }
            }
        }
        let r = self
            .ch
            .stdin
            .as_mut()
            .ok_or("3D のコマを書き込めません")?
            .write_all(&self.buf);
        r.map_err(|_| self.fail())
    }

    fn fail(&mut self) -> String {
        self.ch.stdin.take();
        let _ = self.ch.wait();
        let e = self.err.take().and_then(|t| t.join().ok());
        format!("3D のコマを保存できませんでした：{}", e.unwrap_or_default())
    }

    /// 書き終えて、ファイルの場所を返す
    pub fn finish(mut self) -> Result<PathBuf, String> {
        self.done = true;
        self.ch.stdin.take();
        match self.ch.wait() {
            Ok(s) if s.success() => Ok(self.path.clone()),
            _ => Err(self.fail()),
        }
    }
}

impl Drop for Writer {
    fn drop(&mut self) {
        if !self.done {
            let _ = self.ch.kill();
            let _ = self.ch.wait();
        }
    }
}
