//! Windows：窓のドロップの受け口（IDropTarget）。wry の受け口はファイルのパスしか受けないので、置き換える。
//! ファイルのパス（エクスプローラー）と、画像の中身・アドレス（ブラウザ）の両方を受ける。

use std::cell::Cell;
use std::ffi::{c_void, OsString};
use std::os::windows::ffi::OsStringExt;
use std::path::PathBuf;
use std::rc::Rc;

use windows::Win32::Foundation::{DRAGDROP_E_INVALIDHWND, HWND, LPARAM, POINT, POINTL};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::System::Com::{
    CoTaskMemFree, IDataObject, DVASPECT_CONTENT, FORMATETC, STGMEDIUM, STREAM_SEEK_SET,
    TYMED_HGLOBAL, TYMED_ISTREAM,
};
use windows::Win32::System::DataExchange::RegisterClipboardFormatW;
use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
use windows::Win32::System::Ole::{
    IDropTarget, IDropTarget_Impl, RegisterDragDrop, ReleaseStgMedium, RevokeDragDrop, CF_HDROP,
    DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_NONE,
};
use windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS;
use windows::Win32::UI::Shell::{
    DragQueryFileW, IShellItemArray, SHCreateShellItemArrayFromDataObject, HDROP, SIGDN_FILESYSPATH,
};
use windows::Win32::UI::WindowsAndMessaging::EnumChildWindows;
use windows_core::{implement, w, Ref, Result, BOOL, PCWSTR};

use crate::{html_image, image_name, url_name, usable, Web, MAX};

/// ドラッグの知らせ。位置は窓の中の px
pub enum Event {
    /// 上を動いている（窓の中の位置。物理 px）
    Over(i32, i32),
    Leave,
    Paths(Vec<PathBuf>, i32, i32),
    Web(Web),
}

pub type Handler = Rc<dyn Fn(Event)>;

#[implement(IDropTarget)]
struct Target {
    hwnd: HWND,
    ok: Cell<bool>,
    f: Handler,
}

impl Target {
    /// 画面の位置を、窓の中の位置にする
    fn at(&self, p: &POINTL) -> POINT {
        let mut q = POINT { x: p.x, y: p.y };
        let _ = unsafe { ScreenToClient(self.hwnd, &mut q) };
        q
    }
}

/// root の中のすべての窓に、受け口を付ける（前の受け口は置き換える）。付けた数を返す。窓のスレッドで呼ぶ
///
/// # Safety
/// root は、このスレッドの窓であること
pub unsafe fn install(root: *mut c_void, f: Handler) -> usize {
    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
        (*(l.0 as *mut Vec<HWND>)).push(h);
        true.into()
    }
    let mut v: Vec<HWND> = Vec::new();
    let _ = EnumChildWindows(
        Some(HWND(root)),
        Some(each),
        LPARAM(&mut v as *mut _ as isize),
    );
    v.into_iter()
        .filter(|h| {
            let t: IDropTarget = Target {
                hwnd: *h,
                ok: Cell::new(false),
                f: f.clone(),
            }
            .into();
            RevokeDragDrop(*h) != Err(DRAGDROP_E_INVALIDHWND.into())
                && RegisterDragDrop(*h, &t).is_ok()
        })
        .count()
}

fn cf(name: PCWSTR) -> u16 {
    unsafe { RegisterClipboardFormatW(name) as u16 }
}

fn fmt(cf: u16, index: i32, tymed: i32) -> FORMATETC {
    FORMATETC {
        cfFormat: cf,
        ptd: std::ptr::null_mut(),
        dwAspect: DVASPECT_CONTENT.0,
        lindex: index,
        tymed: tymed as u32,
    }
}

/// 受け取ったデータ（使い終わったら放す）
struct Medium(STGMEDIUM);
impl Drop for Medium {
    fn drop(&mut self) {
        unsafe { ReleaseStgMedium(&mut self.0) }
    }
}

unsafe fn get(d: &IDataObject, cf: u16, index: i32) -> Option<Vec<u8>> {
    let m = Medium(
        d.GetData(&fmt(cf, index, TYMED_HGLOBAL.0 | TYMED_ISTREAM.0))
            .ok()?,
    );
    if m.0.tymed == TYMED_HGLOBAL.0 as u32 {
        let g = m.0.u.hGlobal;
        let n = GlobalSize(g);
        if n == 0 || n > MAX {
            return None;
        }
        let p = GlobalLock(g) as *const u8;
        if p.is_null() {
            return None;
        }
        let v = std::slice::from_raw_parts(p, n).to_vec();
        let _ = GlobalUnlock(g);
        return Some(v);
    }
    if m.0.tymed != TYMED_ISTREAM.0 as u32 {
        return None;
    }
    let s = (*m.0.u.pstm).clone()?;
    let _ = s.Seek(0, STREAM_SEEK_SET, None);
    let (mut v, mut buf) = (Vec::new(), vec![0u8; 65536]);
    loop {
        let mut n = 0u32;
        let r = s.Read(buf.as_mut_ptr() as _, buf.len() as u32, Some(&mut n));
        if r.is_err() {
            return None;
        }
        if n == 0 {
            break;
        }
        v.extend_from_slice(&buf[..n as usize]);
        if v.len() > MAX {
            return None;
        }
    }
    (!v.is_empty()).then_some(v)
}

/// ファイルのパス（エクスプローラーなどから）
unsafe fn paths(d: &IDataObject) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(m) = d.GetData(&fmt(CF_HDROP.0, -1, TYMED_HGLOBAL.0)) {
        let m = Medium(m);
        let h = HDROP(m.0.u.hGlobal.0 as _);
        for i in 0..DragQueryFileW(h, u32::MAX, None) {
            let n = DragQueryFileW(h, i, None) as usize;
            let mut b = vec![0u16; n + 1];
            DragQueryFileW(h, i, Some(&mut b));
            out.push(OsString::from_wide(&b[..n]).into());
        }
        return out;
    }
    // パスが長い（260 文字以上）ときは CF_HDROP がないので、シェルの項目から読む
    let Ok(a) = SHCreateShellItemArrayFromDataObject::<_, IShellItemArray>(d) else {
        return out;
    };
    for i in 0..a.GetCount().unwrap_or(0) {
        if let Ok(p) = a
            .GetItemAt(i)
            .and_then(|x| x.GetDisplayName(SIGDN_FILESYSPATH))
        {
            out.push(OsString::from_wide(p.as_wide()).into());
            CoTaskMemFree(Some(p.0 as _));
        }
    }
    out
}

fn wide(b: &[u8]) -> String {
    let v: Vec<u16> = b
        .chunks_exact(2)
        .map(|c| u16::from_le_bytes([c[0], c[1]]))
        .take_while(|c| *c != 0)
        .collect();
    String::from_utf16_lossy(&v)
}

/// FILEGROUPDESCRIPTORW の、ファイルの名前（1 つ 592 バイト。名前は 72 バイト目から 260 文字）
fn names(b: &[u8]) -> Vec<String> {
    let Some(n) = b.get(..4) else { return vec![] };
    let n = u32::from_le_bytes([n[0], n[1], n[2], n[3]]).min(64) as usize;
    (0..n)
        .filter_map(|i| b.get(4 + i * 592 + 72..4 + (i + 1) * 592))
        .map(wide)
        .collect()
}

/// ブラウザの画像。full が false なら、あるかどうかを調べるだけで中身は読まない
unsafe fn web(d: &IDataObject, full: bool) -> Web {
    let mut out = Web::default();
    let list = get(d, cf(w!("FileGroupDescriptorW")), -1).map_or(vec![], |b| names(&b));
    for (i, n) in list.into_iter().enumerate().filter(|(_, n)| image_name(n)) {
        let b = if full {
            get(d, cf(w!("FileContents")), i as i32)
        } else {
            Some(vec![])
        };
        if let Some(b) = b {
            out.files.push((n, b));
        }
    }
    if let Some(b) = get(d, cf(w!("HTML Format")), -1) {
        out.urls.extend(html_image(&String::from_utf8_lossy(&b)));
    }
    if let Some(b) = get(d, cf(w!("UniformResourceLocatorW")), -1) {
        let u = wide(&b);
        if usable(&u) && image_name(&url_name(&u)) {
            out.urls.push(u);
        }
    }
    out.urls.dedup();
    out
}

impl Target_Impl {
    fn effect(&self, e: *mut DROPEFFECT) {
        unsafe {
            *e = if self.ok.get() {
                *e & DROPEFFECT_COPY
            } else {
                DROPEFFECT_NONE
            }
        }
    }
}

#[allow(non_snake_case)]
impl IDropTarget_Impl for Target_Impl {
    fn DragEnter(
        &self,
        d: Ref<'_, IDataObject>,
        _k: MODIFIERKEYS_FLAGS,
        p: &POINTL,
        e: *mut DROPEFFECT,
    ) -> Result<()> {
        let ok = d
            .as_ref()
            .is_some_and(|d| unsafe { !paths(d).is_empty() || !web(d, false).is_empty() });
        self.ok.set(ok);
        if ok {
            let q = self.at(p);
            (self.f)(Event::Over(q.x, q.y));
        }
        self.effect(e);
        Ok(())
    }
    fn DragOver(&self, _k: MODIFIERKEYS_FLAGS, p: &POINTL, e: *mut DROPEFFECT) -> Result<()> {
        if self.ok.get() {
            let q = self.at(p);
            (self.f)(Event::Over(q.x, q.y));
        }
        self.effect(e);
        Ok(())
    }
    fn DragLeave(&self) -> Result<()> {
        if self.ok.replace(false) {
            (self.f)(Event::Leave);
        }
        Ok(())
    }
    fn Drop(
        &self,
        d: Ref<'_, IDataObject>,
        _k: MODIFIERKEYS_FLAGS,
        p: &POINTL,
        e: *mut DROPEFFECT,
    ) -> Result<()> {
        self.effect(e);
        if !self.ok.replace(false) {
            return Ok(());
        }
        (self.f)(Event::Leave);
        let Some(d) = d.as_ref() else { return Ok(()) };
        let v = unsafe { paths(d) };
        if v.is_empty() {
            (self.f)(Event::Web(unsafe { web(d, true) }));
        } else {
            let q = self.at(p);
            (self.f)(Event::Paths(v, q.x, q.y));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use windows::Win32::Foundation::{
        DV_E_FORMATETC, E_NOTIMPL, HGLOBAL, OLE_E_ADVISENOTSUPPORTED, S_OK,
    };
    use windows::Win32::System::Com::{
        IAdviseSink, IBindCtx, IDataObject_Impl, IEnumFORMATETC, IEnumSTATDATA, STGMEDIUM_0,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GMEM_MOVEABLE};
    use windows::Win32::System::Ole::{OleInitialize, DROPEFFECT_LINK};
    use windows::Win32::UI::Shell::{
        BHID_DataObject, IShellItem, SHCreateItemFromParsingName, SHCreateMemStream,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, GetPropW, WINDOW_EX_STYLE, WS_CHILD, WS_OVERLAPPED,
    };
    use windows_core::HRESULT;

    /// ブラウザの代わりのデータ：(形式, 番号, 中身, IStream で渡すか)
    #[implement(IDataObject)]
    struct Fake(Vec<(u16, i32, Vec<u8>, bool)>);

    #[allow(non_snake_case)]
    impl IDataObject_Impl for Fake_Impl {
        fn GetData(&self, f: *const FORMATETC) -> Result<STGMEDIUM> {
            let f = unsafe { &*f };
            let x = self
                .0
                .iter()
                .find(|x| x.0 == f.cfFormat && x.1 == f.lindex)
                .ok_or(DV_E_FORMATETC)?;
            unsafe {
                if x.3 {
                    return Ok(STGMEDIUM {
                        tymed: TYMED_ISTREAM.0 as u32,
                        u: STGMEDIUM_0 {
                            pstm: std::mem::ManuallyDrop::new(SHCreateMemStream(Some(&x.2))),
                        },
                        pUnkForRelease: std::mem::ManuallyDrop::new(None),
                    });
                }
                let g: HGLOBAL = GlobalAlloc(GMEM_MOVEABLE, x.2.len())?;
                std::ptr::copy_nonoverlapping(x.2.as_ptr(), GlobalLock(g) as *mut u8, x.2.len());
                let _ = GlobalUnlock(g);
                Ok(STGMEDIUM {
                    tymed: TYMED_HGLOBAL.0 as u32,
                    u: STGMEDIUM_0 { hGlobal: g },
                    pUnkForRelease: std::mem::ManuallyDrop::new(None),
                })
            }
        }
        fn GetDataHere(&self, _: *const FORMATETC, _: *mut STGMEDIUM) -> Result<()> {
            Err(E_NOTIMPL.into())
        }
        fn QueryGetData(&self, f: *const FORMATETC) -> HRESULT {
            let f = unsafe { &*f };
            if self.0.iter().any(|x| x.0 == f.cfFormat) {
                S_OK
            } else {
                DV_E_FORMATETC
            }
        }
        fn GetCanonicalFormatEtc(&self, _: *const FORMATETC, _: *mut FORMATETC) -> HRESULT {
            E_NOTIMPL
        }
        fn SetData(&self, _: *const FORMATETC, _: *const STGMEDIUM, _: BOOL) -> Result<()> {
            Err(E_NOTIMPL.into())
        }
        fn EnumFormatEtc(&self, _: u32) -> Result<IEnumFORMATETC> {
            Err(E_NOTIMPL.into())
        }
        fn DAdvise(&self, _: *const FORMATETC, _: u32, _: Ref<'_, IAdviseSink>) -> Result<u32> {
            Err(OLE_E_ADVISENOTSUPPORTED.into())
        }
        fn DUnadvise(&self, _: u32) -> Result<()> {
            Err(OLE_E_ADVISENOTSUPPORTED.into())
        }
        fn EnumDAdvise(&self) -> Result<IEnumSTATDATA> {
            Err(OLE_E_ADVISENOTSUPPORTED.into())
        }
    }

    fn u16s(s: &str) -> Vec<u8> {
        s.encode_utf16()
            .chain([0])
            .flat_map(u16::to_le_bytes)
            .collect()
    }
    fn group(names: &[&str]) -> Vec<u8> {
        let mut b = (names.len() as u32).to_le_bytes().to_vec();
        for n in names {
            let mut d = vec![0u8; 592];
            let w = u16s(n);
            d[72..72 + w.len()].copy_from_slice(&w);
            b.extend(d);
        }
        b
    }
    /// 受け口に「入る → 上を動く → 落とす」を順に送り、届いた知らせとカーソルの形を返す
    fn play(d: &IDataObject) -> (Vec<Event>, u32) {
        let got = Rc::new(RefCell::new(Vec::new()));
        let g = got.clone();
        let t: IDropTarget = Target {
            hwnd: HWND::default(),
            ok: Cell::new(false),
            f: Rc::new(move |e| g.borrow_mut().push(e)),
        }
        .into();
        let (k, p) = (MODIFIERKEYS_FLAGS(0), POINTL { x: 5, y: 6 });
        let mut e = DROPEFFECT_COPY | DROPEFFECT_LINK;
        unsafe {
            t.DragEnter(d, k, p, &mut e).unwrap();
            let shown = e.0;
            e = DROPEFFECT_COPY | DROPEFFECT_LINK;
            t.DragOver(k, p, &mut e).unwrap();
            assert_eq!(e.0, shown);
            t.Drop(d, k, p, &mut e).unwrap();
            drop(t);
            (Rc::try_unwrap(got).ok().unwrap().into_inner(), shown)
        }
    }
    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nabc";

    #[test]
    fn browser_image() {
        for stream in [false, true] {
            let d: IDataObject = Fake(vec![
                (cf(w!("FileGroupDescriptorW")), -1, group(&["猫.png"]), false),
                (cf(w!("FileContents")), 0, PNG.to_vec(), stream),
                (
                    cf(w!("HTML Format")),
                    -1,
                    b"Version:0.9\r\n<!--StartFragment--><img src=\"https://a.example/c.png\"><!--EndFragment-->\0".to_vec(),
                    false,
                ),
                (cf(w!("UniformResourceLocatorW")), -1, u16s("https://a.example/page"), false),
            ])
            .into();
            let (v, shown) = play(&d);
            assert_eq!(shown, DROPEFFECT_COPY.0);
            let Some(Event::Web(w)) = v.last() else {
                panic!("画像が届かない")
            };
            assert_eq!(w.files.len(), 1);
            assert_eq!(w.files[0].0, "猫.png");
            assert!(w.files[0].1.starts_with(PNG));
            assert_eq!(w.urls, ["https://a.example/c.png"]);
        }
    }

    #[test]
    fn links_and_text_are_refused() {
        let d: IDataObject = Fake(vec![
            (
                cf(w!("FileGroupDescriptorW")),
                -1,
                group(&["ページ.url"]),
                false,
            ),
            (
                cf(w!("FileContents")),
                0,
                b"[InternetShortcut]".to_vec(),
                false,
            ),
            (
                cf(w!("UniformResourceLocatorW")),
                -1,
                u16s("https://a.example/page"),
                false,
            ),
        ])
        .into();
        let (v, shown) = play(&d);
        assert!(v.is_empty());
        assert_eq!(shown, DROPEFFECT_NONE.0);
    }

    #[test]
    fn explorer_file() {
        unsafe {
            let _ = OleInitialize(None);
            let f = std::env::temp_dir().join("matsuko-drop 試験.png");
            std::fs::write(&f, PNG).unwrap();
            let s = windows_core::HSTRING::from(f.as_os_str());
            let i: IShellItem = SHCreateItemFromParsingName(&s, None::<&IBindCtx>).unwrap();
            let d: IDataObject = i
                .BindToHandler(None::<&IBindCtx>, &BHID_DataObject)
                .unwrap();
            let (v, shown) = play(&d);
            assert_eq!(shown, DROPEFFECT_COPY.0);
            let Some(Event::Paths(p, ..)) = v.last() else {
                panic!("パスが届かない")
            };
            assert_eq!(p.len(), 1);
            assert_eq!(p[0].file_name(), f.file_name());
            let _ = std::fs::remove_file(&f);
        }
    }

    #[test]
    fn replaces_targets() {
        unsafe {
            OleInitialize(None).unwrap();
            let mk = |st, parent| {
                CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    w!("STATIC"),
                    w!(""),
                    st,
                    0,
                    0,
                    9,
                    9,
                    parent,
                    None,
                    None,
                    None,
                )
                .unwrap()
            };
            let root = mk(WS_OVERLAPPED, None);
            let a = mk(WS_CHILD, Some(root));
            let b = mk(WS_CHILD, Some(a));
            // 2 回付けても、付け直されるだけ
            for _ in 0..2 {
                assert_eq!(install(root.0, Rc::new(|_| {})), 2);
                assert!(!GetPropW(b, w!("OleDropTargetInterface")).is_invalid());
            }
            let _ = RevokeDragDrop(a);
            let _ = RevokeDragDrop(b);
            let _ = DestroyWindow(root);
        }
    }
}
