//! Mac：ドラッグ用のペーストボードから、画像の中身かアドレスを読む。ドロップの直後に、メインスレッドで呼ぶ。

use crate::{html_image, image_name, url_name, usable, Web, MAX};
use objc2_app_kit::{
    NSPasteboard, NSPasteboardNameDrag, NSPasteboardTypeHTML, NSPasteboardTypeTIFF,
};
use objc2_foundation::NSString;

pub fn read() -> Web {
    // SAFETY: AppKit の定数と、メインスレッドでのペーストボードの読み取り
    unsafe { of(&NSPasteboard::pasteboardWithName(NSPasteboardNameDrag)) }
}

/// ペーストボードの中身（試験では、別の名前のペーストボードで使う）
///
/// # Safety
/// メインスレッドで呼ぶこと
pub unsafe fn of(pb: &NSPasteboard) -> Web {
    let mut w = Web::default();
    let text = |t: &str| {
        pb.stringForType(&NSString::from_str(t))
            .map(|s| s.to_string())
    };
    let html = pb
        .stringForType(NSPasteboardTypeHTML)
        .map(|s| s.to_string())
        .and_then(|h| html_image(&h));
    let link = text("public.url").filter(|u| usable(u) && image_name(&url_name(u)));
    let name = html.iter().chain(&link).map(|u| url_name(u)).next();
    w.urls.extend(html);
    w.urls.extend(link);
    w.urls.dedup();
    // 元の画像がそのまま入っていれば使う。TIFF は変換されたもので大きいので、ほかに何もないときだけ
    for t in [
        "public.png",
        "public.jpeg",
        "com.compuserve.gif",
        "org.webmproject.webp",
    ] {
        if let Some(d) = pb.dataForType(&NSString::from_str(t)) {
            if (1..=MAX).contains(&d.len()) {
                w.files.push((name.clone().unwrap_or_default(), d.to_vec()));
                return w;
            }
        }
    }
    if w.urls.is_empty() {
        if let Some(d) = pb.dataForType(NSPasteboardTypeTIFF) {
            if (1..=MAX).contains(&d.len()) {
                w.files.push((String::new(), d.to_vec()));
            }
        }
    }
    w
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_html_and_png() {
        unsafe {
            let pb = NSPasteboard::pasteboardWithName(&NSString::from_str("matsuko-drop-test"));
            pb.clearContents();
            assert!(of(&pb).is_empty());
            pb.setString_forType(
                &NSString::from_str("<img src=\"https://a.example/x.jpg\">"),
                NSPasteboardTypeHTML,
            );
            assert_eq!(of(&pb).urls, ["https://a.example/x.jpg"]);
            pb.setData_forType(
                Some(&objc2_foundation::NSData::with_bytes(b"\x89PNG\r\n\x1a\n")),
                &NSString::from_str("public.png"),
            );
            assert_eq!(
                of(&pb).files,
                [("x.jpg".to_string(), b"\x89PNG\r\n\x1a\n".to_vec())]
            );
            pb.clearContents();
        }
    }
}
