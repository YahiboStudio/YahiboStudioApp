//! Windows：OS の IMAPI2（COM）で書き込む。

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use windows::Win32::Foundation::{
    E_FAIL, E_NOTIMPL, RPC_E_CHANGED_MODE, STG_E_INVALIDFUNCTION, S_FALSE, S_OK, VARIANT_TRUE,
};
use windows::Win32::Storage::Imapi::*;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, ISequentialStream_Impl, IStream,
    IStream_Impl, CLSCTX_ALL, COINIT_MULTITHREADED, LOCKTYPE, STATFLAG, STATSTG, STGC,
    STGTY_STREAM, STREAM_SEEK, STREAM_SEEK_CUR, STREAM_SEEK_END, STREAM_SEEK_SET,
};
use windows_core::{implement, Ref, BSTR, HRESULT};

use crate::{Drive, Media, State, Step, CANCELED, SECTOR};

/// 書き込みに使うアプリの名前（ほかのアプリがドライブを使おうとしたときに出る）
const CLIENT: &str = "Matsuko Editor";
/// ディスクが入っていない・読めない
const NO_MEDIA: HRESULT = HRESULT(0xC0AA0202_u32 as i32);

/// COM を使う専用のスレッドで動かす（呼び出し側のスレッドの状態に左右されないように）
fn com<T: Send>(f: impl FnOnce() -> Result<T, String> + Send) -> Result<T, String> {
    std::thread::scope(|s| {
        s.spawn(|| {
            let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            if hr.is_err() && hr != RPC_E_CHANGED_MODE {
                return Err(hr.message());
            }
            let r = f();
            if hr.is_ok() {
                unsafe { CoUninitialize() };
            }
            r
        })
        .join()
        .unwrap_or_else(|_| Err("ドライブを確認できませんでした".into()))
    })
}

fn text(e: windows_core::Error) -> String {
    let m = e.message();
    let code = format!("0x{:08X}", e.code().0);
    if m.is_empty() {
        code
    } else {
        format!("{}（{code}）", m.trim())
    }
}
fn no_drive(e: windows_core::Error) -> String {
    format!("ドライブを確認できませんでした：{}", text(e))
}

fn recorder(id: &str) -> windows_core::Result<IDiscRecorder2> {
    unsafe {
        let r: IDiscRecorder2 = CoCreateInstance(&MsftDiscRecorder2, None, CLSCTX_ALL)?;
        r.InitializeDiscRecorder(&BSTR::from(id))?;
        Ok(r)
    }
}

fn format(r: &IDiscRecorder2) -> windows_core::Result<IDiscFormat2Data> {
    unsafe {
        let f: IDiscFormat2Data = CoCreateInstance(&MsftDiscFormat2Data, None, CLSCTX_ALL)?;
        f.SetClientName(&BSTR::from(CLIENT))?;
        f.SetRecorder(r)?;
        Ok(f)
    }
}

pub fn drives() -> Result<Vec<Drive>, String> {
    com(|| unsafe {
        let m: IDiscMaster2 =
            CoCreateInstance(&MsftDiscMaster2, None, CLSCTX_ALL).map_err(no_drive)?;
        if !m.IsSupportedEnvironment().map_err(no_drive)?.as_bool() {
            return Ok(vec![]);
        }
        let mut out = vec![];
        for i in 0..m.Count().map_err(no_drive)? {
            let Ok(id) = m.get_Item(i) else { continue };
            let Ok(r) = recorder(&id.to_string()) else {
                continue;
            };
            // 書き込めないドライブ（読み取り専用）は出さない
            let Ok(f) =
                CoCreateInstance::<_, IDiscFormat2Data>(&MsftDiscFormat2Data, None, CLSCTX_ALL)
            else {
                continue;
            };
            if !f.IsRecorderSupported(&r).is_ok_and(|v| v.as_bool()) {
                continue;
            }
            let s = |v: windows_core::Result<BSTR>| v.map(|b| b.to_string()).unwrap_or_default();
            let name = format!("{} {}", s(r.VendorId()).trim(), s(r.ProductId()).trim());
            out.push(Drive {
                id: id.to_string(),
                name: name.trim().into(),
            });
        }
        Ok(out)
    })
}

fn kind(t: IMAPI_MEDIA_PHYSICAL_TYPE) -> (&'static str, bool) {
    match t {
        IMAPI_MEDIA_TYPE_DVDDASHR => ("DVD-R", false),
        IMAPI_MEDIA_TYPE_DVDDASHR_DUALLAYER => ("DVD-R DL", false),
        IMAPI_MEDIA_TYPE_DVDPLUSR => ("DVD+R", false),
        IMAPI_MEDIA_TYPE_DVDPLUSR_DUALLAYER => ("DVD+R DL", false),
        IMAPI_MEDIA_TYPE_DVDDASHRW => ("DVD-RW", true),
        IMAPI_MEDIA_TYPE_DVDPLUSRW => ("DVD+RW", true),
        IMAPI_MEDIA_TYPE_DVDPLUSRW_DUALLAYER => ("DVD+RW DL", true),
        IMAPI_MEDIA_TYPE_DVDRAM => ("DVD-RAM", true),
        _ => ("", false),
    }
}

pub fn media(drive: &str) -> Result<Media, String> {
    com(|| unsafe {
        let r = recorder(drive).map_err(no_drive)?;
        let f = match format(&r) {
            Err(e) if e.code() == NO_MEDIA => return Ok(Media::default()),
            f => f.map_err(no_drive)?,
        };
        let t = match f.CurrentPhysicalMediaType() {
            Ok(t) => t,
            Err(e) if e.code() == NO_MEDIA => return Ok(Media::default()),
            Err(e) => return Err(no_drive(e)),
        };
        let (name, rw) = kind(t);
        let ok = !name.is_empty() && f.IsCurrentMediaSupported(&r).is_ok_and(|v| v.as_bool());
        let blank = f.MediaHeuristicallyBlank().is_ok_and(|v| v.as_bool());
        let state = match (ok || rw, blank, rw) {
            (true, true, _) => State::Blank,
            (_, _, true) => State::Rewritable,
            _ => State::Used,
        };
        // 書き直せるディスクは、消したあとの全体の大きさ
        let n = match state {
            State::Rewritable => f.TotalSectorsOnMedia(),
            _ => f.FreeSectorsOnMedia(),
        };
        Ok(Media {
            state,
            kind: name.into(),
            sectors: n.ok().filter(|n| *n > 0).map(|n| n as u64),
        })
    })
}

pub fn burn(
    drive: &str,
    iso: &Path,
    m: &Media,
    cancel: &AtomicBool,
    step: &mut dyn FnMut(Step),
) -> Result<(), String> {
    let size = std::fs::metadata(iso).map_err(|e| e.to_string())?.len();
    let read = Arc::new(AtomicU64::new(0));
    let stop = Arc::new(AtomicBool::new(false));
    let file = File::open(iso).map_err(|e| format!("ISO ファイルを読めませんでした：{e}"))?;
    let (read2, stop2) = (read.clone(), stop.clone());
    let erase = m.state == State::Rewritable && m.kind == "DVD-RW";
    let over = m.state == State::Rewritable && !erase;
    let erasing = Arc::new(AtomicBool::new(erase));
    let erasing2 = erasing.clone();
    std::thread::scope(|s| {
        let job = s.spawn(move || {
            com(move || write(drive, file, size, (erase, over), erasing2, read2, stop2))
        });
        // 書き込みは終わるまで戻らないので、読まれた量で進み具合を知る
        while !job.is_finished() {
            if cancel.load(Ordering::Relaxed) {
                stop.store(true, Ordering::Relaxed);
            }
            let n = read.load(Ordering::Relaxed);
            step(if erasing.load(Ordering::Relaxed) {
                Step::Erase
            } else if n >= size {
                Step::Close
            } else {
                Step::Write(n as f64 / size as f64)
            });
            std::thread::sleep(Duration::from_millis(300));
        }
        let r = job
            .join()
            .unwrap_or_else(|_| Err("処理が止まりました".into()));
        match r {
            Ok(()) => Ok(()),
            Err(_) if stop.load(Ordering::Relaxed) => Err(CANCELED.into()),
            Err(e) => Err(format!("ディスクに書き込めませんでした：{e}")),
        }
    })
}

fn write(
    drive: &str,
    file: File,
    size: u64,
    (erase, over): (bool, bool),
    erasing: Arc<AtomicBool>,
    read: Arc<AtomicU64>,
    stop: Arc<AtomicBool>,
) -> Result<(), String> {
    unsafe {
        let r = recorder(drive).map_err(text)?;
        if erase {
            // すばやい消去だと、IMAPI2 では書けない形（一度に書くだけの形）になるので、全体を消す
            let e: IDiscFormat2Erase =
                CoCreateInstance(&MsftDiscFormat2Erase, None, CLSCTX_ALL).map_err(text)?;
            e.SetClientName(&BSTR::from(CLIENT)).map_err(text)?;
            e.SetRecorder(&r).map_err(text)?;
            e.SetFullErase(VARIANT_TRUE).map_err(text)?;
            e.EraseMedia().map_err(text)?;
            erasing.store(false, Ordering::Relaxed);
        }
        if stop.load(Ordering::Relaxed) {
            return Err(CANCELED.into());
        }
        let f = format(&r).map_err(text)?;
        // DVD プレーヤーで読めるように、ディスクを閉じる
        f.SetForceMediaToBeClosed(VARIANT_TRUE).map_err(text)?;
        if over {
            f.SetForceOverwrite(VARIANT_TRUE).map_err(text)?;
        }
        let data: IStream = Iso {
            file: Mutex::new(file),
            size,
            read,
            stop,
        }
        .into();
        f.Write(&data).map_err(text)?;
        let _ = r.EjectMedia();
        Ok(())
    }
}

/// ISO を渡すストリーム。読まれた位置を進み具合に使い、中止のときは読み取りを失敗させて書き込みを止める
#[implement(IStream)]
struct Iso {
    file: Mutex<File>,
    size: u64,
    read: Arc<AtomicU64>,
    stop: Arc<AtomicBool>,
}

impl ISequentialStream_Impl for Iso_Impl {
    fn Read(&self, pv: *mut core::ffi::c_void, cb: u32, pcbread: *mut u32) -> HRESULT {
        if self.stop.load(Ordering::Relaxed) {
            return E_FAIL;
        }
        let buf = unsafe { std::slice::from_raw_parts_mut(pv as *mut u8, cb as usize) };
        let mut f = self.file.lock().unwrap();
        let mut n = 0;
        while n < buf.len() {
            match f.read(&mut buf[n..]) {
                Ok(0) => break,
                Ok(k) => n += k,
                Err(_) => return E_FAIL,
            }
        }
        if let Ok(at) = f.stream_position() {
            self.read.fetch_max(at, Ordering::Relaxed);
        }
        if !pcbread.is_null() {
            unsafe { *pcbread = n as u32 };
        }
        if n < buf.len() {
            S_FALSE
        } else {
            S_OK
        }
    }
    fn Write(&self, _: *const core::ffi::c_void, _: u32, _: *mut u32) -> HRESULT {
        STG_E_INVALIDFUNCTION
    }
}

impl IStream_Impl for Iso_Impl {
    fn Seek(&self, by: i64, origin: STREAM_SEEK, newpos: *mut u64) -> windows_core::Result<()> {
        let to = match origin {
            STREAM_SEEK_SET => SeekFrom::Start(by as u64),
            STREAM_SEEK_CUR => SeekFrom::Current(by),
            STREAM_SEEK_END => SeekFrom::End(by),
            _ => return Err(STG_E_INVALIDFUNCTION.into()),
        };
        let at = self.file.lock().unwrap().seek(to)?;
        if !newpos.is_null() {
            unsafe { *newpos = at };
        }
        Ok(())
    }
    fn SetSize(&self, _: u64) -> windows_core::Result<()> {
        Err(STG_E_INVALIDFUNCTION.into())
    }
    fn CopyTo(
        &self,
        _: Ref<IStream>,
        _: u64,
        _: *mut u64,
        _: *mut u64,
    ) -> windows_core::Result<()> {
        Err(E_NOTIMPL.into())
    }
    fn Commit(&self, _: &STGC) -> windows_core::Result<()> {
        Ok(())
    }
    fn Revert(&self) -> windows_core::Result<()> {
        Ok(())
    }
    fn LockRegion(&self, _: u64, _: u64, _: &LOCKTYPE) -> windows_core::Result<()> {
        Err(STG_E_INVALIDFUNCTION.into())
    }
    fn UnlockRegion(&self, _: u64, _: u64, _: u32) -> windows_core::Result<()> {
        Err(STG_E_INVALIDFUNCTION.into())
    }
    fn Stat(&self, st: *mut STATSTG, _: &STATFLAG) -> windows_core::Result<()> {
        unsafe {
            *st = STATSTG {
                r#type: STGTY_STREAM.0 as u32,
                cbSize: self.size / SECTOR * SECTOR,
                ..Default::default()
            };
        }
        Ok(())
    }
    fn Clone(&self) -> windows_core::Result<IStream> {
        Err(E_NOTIMPL.into())
    }
}
