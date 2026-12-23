//! ブラウザなどからドロップされた画像を受け取る。
//! ウェブページの画像はファイルのパスを持たず、「画像の中身」か「アドレス」で渡される。
//! tauri（wry）はパスだけを受けるので、ここで中身とアドレスを取り出す。

use base64::Engine;

#[cfg(target_os = "macos")]
pub mod mac;
#[cfg(windows)]
pub mod win;

/// 受け取る 1 枚の大きさの上限
pub const MAX: usize = 100 * 1024 * 1024;

/// ドロップされたもの：画像の中身（名前と中身）と、画像のアドレス（中身がないときに使う）
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Web {
    pub files: Vec<(String, Vec<u8>)>,
    pub urls: Vec<String>,
}

impl Web {
    pub fn is_empty(&self) -> bool {
        self.files.is_empty() && self.urls.is_empty()
    }
}

const EXTS: [&str; 9] = [
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "tif", "tiff",
];

/// 名前の拡張子が画像か
pub fn image_name(n: &str) -> bool {
    n.rsplit_once('.')
        .is_some_and(|(_, e)| EXTS.contains(&e.to_ascii_lowercase().as_str()))
}

/// 中身から画像の種類（拡張子）を決める。画像でなければ None
pub fn image_ext(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if b.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else if b.starts_with(b"GIF87a") || b.starts_with(b"GIF89a") {
        Some("gif")
    } else if b.len() > 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some("webp")
    } else if b.len() > 26 && b.starts_with(b"BM") {
        Some("bmp")
    } else if b.len() > 12 && &b[4..8] == b"ftyp" && matches!(&b[8..12], b"avif" | b"avis") {
        Some("avif")
    } else if b.starts_with(b"II*\0") || b.starts_with(b"MM\0*") {
        Some("tiff")
    } else {
        None
    }
}

/// アドレスの最後の部分（ファイル名）
pub fn url_name(u: &str) -> String {
    if u.starts_with("data:") {
        return String::new();
    }
    let u = u.split(['?', '#']).next().unwrap_or("");
    let rest = u.split_once("://").map_or(u, |x| x.1);
    let n = rest.split_once('/').map_or("", |x| x.1);
    let n = n.rsplit('/').next().unwrap_or("");
    percent(n)
}

fn percent(s: &str) -> String {
    let (b, mut o, mut i) = (s.as_bytes(), Vec::new(), 0);
    while i < b.len() {
        let h = (b[i] == b'%')
            .then(|| b.get(i + 1..i + 3))
            .flatten()
            .and_then(|h| std::str::from_utf8(h).ok())
            .and_then(|h| u8::from_str_radix(h, 16).ok());
        if let Some(h) = h {
            o.push(h);
            i += 3;
        } else {
            o.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&o).into_owned()
}

/// data: のアドレスの中身
pub fn data_url(u: &str) -> Option<Vec<u8>> {
    let (head, body) = u.strip_prefix("data:")?.split_once(',')?;
    if body.len() > MAX * 2 {
        return None;
    }
    if head.to_ascii_lowercase().ends_with(";base64") {
        let body: String = percent(body)
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect();
        base64::engine::general_purpose::STANDARD_NO_PAD
            .decode(body.trim_end_matches('='))
            .ok()
    } else {
        None
    }
}

/// 使ってよいアドレスか（ウェブと data: だけ）
pub fn usable(u: &str) -> bool {
    let l = u.get(..12).unwrap_or(u).to_ascii_lowercase();
    l.starts_with("https://") || l.starts_with("http://") || l.starts_with("data:image/")
}

/// 画像だけをドラッグしたときの HTML から、画像のアドレスを取り出す。
/// 文章を選んでドラッグしたとき（画像の外に文字があるとき）は None
pub fn html_image(html: &str) -> Option<String> {
    let mut s = html;
    if let Some(i) = s.find("<!--StartFragment") {
        s = &s[i..];
        s = &s[s.find('>')? + 1..];
    } else if let Some(i) = s.find('<') {
        s = &s[i..];
    }
    if let Some(i) = s.find("<!--EndFragment") {
        s = &s[..i];
    }
    let (mut text, mut src, mut skip) = (String::new(), None, None::<&str>);
    while let Some(i) = s.find('<') {
        if skip.is_none() {
            text.push_str(&s[..i]);
        }
        s = &s[i..];
        let end = tag_end(s)?;
        let tag = &s[1..end];
        s = &s[end + 1..];
        let name: String = tag
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '/')
            .collect::<String>()
            .to_ascii_lowercase();
        match name.as_str() {
            "style" => skip = Some("/style"),
            "script" => skip = Some("/script"),
            "title" => skip = Some("/title"),
            n if skip == Some(n) => skip = None,
            "img" if skip.is_none() => {
                if src.is_some() {
                    return None;
                }
                src = Some(attr(tag, "src")?);
            }
            _ => {}
        }
    }
    text.push_str(s);
    if !entities(&text)
        .trim_matches(|c: char| c.is_whitespace() || c == '\0' || c == '\u{a0}')
        .is_empty()
    {
        return None;
    }
    let u = src?;
    let u = if u.starts_with("//") {
        format!("https:{u}")
    } else {
        u
    };
    usable(&u).then_some(u)
}

/// タグの終わり（引用符の中の > は数えない）
fn tag_end(s: &str) -> Option<usize> {
    if s.starts_with("<!--") {
        return s.find("-->").map(|i| i + 2);
    }
    let mut q = None;
    for (i, c) in s.char_indices() {
        match (q, c) {
            (None, '>') => return Some(i),
            (None, '"' | '\'') => q = Some(c),
            (Some(x), c) if x == c => q = None,
            _ => {}
        }
    }
    None
}

fn attr(tag: &str, want: &str) -> Option<String> {
    let mut s = tag.trim_start_matches(|c: char| !c.is_whitespace());
    loop {
        s = s.trim_start_matches(|c: char| c.is_whitespace() || c == '/');
        if s.is_empty() {
            return None;
        }
        let n = s
            .find(|c: char| c == '=' || c.is_whitespace())
            .unwrap_or(s.len());
        let name = &s[..n];
        s = s[n..].trim_start();
        let mut val = "";
        if let Some(r) = s.strip_prefix('=') {
            let r = r.trim_start();
            if let Some(q) = r.chars().next().filter(|c| *c == '"' || *c == '\'') {
                let e = r[1..].find(q)?;
                val = &r[1..1 + e];
                s = &r[e + 2..];
            } else {
                let e = r.find(char::is_whitespace).unwrap_or(r.len());
                val = &r[..e];
                s = &r[e..];
            }
        }
        if name.eq_ignore_ascii_case(want) {
            return Some(entities(val).trim().to_string());
        }
    }
}

fn entities(s: &str) -> String {
    s.replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", "\u{a0}")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn html() {
        let cf = "Version:0.9\r\nStartHTML:00000097\r\nSourceURL:https://a.example/\r\n<html><body>\r\n<!--StartFragment--><img alt=\"a > b\" src=\"https://a.example/x.jpg?a=1&amp;b=2\"/><!--EndFragment-->\r\n</body></html>";
        assert_eq!(
            html_image(cf).as_deref(),
            Some("https://a.example/x.jpg?a=1&b=2")
        );
        assert_eq!(
            html_image(
                "<meta charset='utf-8'><a href='https://b/'><img src='//c.example/y.png'></a>"
            )
            .as_deref(),
            Some("https://c.example/y.png")
        );
        assert_eq!(html_image("<p>文章<img src='https://c/y.png'></p>"), None);
        assert_eq!(
            html_image("<img src='https://c/y.png'><img src='https://c/z.png'>"),
            None
        );
        assert_eq!(html_image("<a href='https://b/'>リンク</a>"), None);
        assert_eq!(html_image("<img src='file:///etc/passwd'>"), None);
        assert_eq!(
            html_image("<img src=https://c/y.png>").as_deref(),
            Some("https://c/y.png")
        );
        assert_eq!(html_image("<img"), None);
        assert_eq!(html_image(""), None);
    }

    #[test]
    fn names() {
        assert_eq!(url_name("https://a.example/b/%E7%8C%AB.png?w=1"), "猫.png");
        assert_eq!(url_name("https://a.example"), "");
        assert_eq!(url_name("https://a.example/100%.png"), "100%.png");
        assert!(image_name("a.JPG") && !image_name("page.url") && !image_name("png"));
        assert!(!usable("file:///a") && !usable("ftp://a") && usable("HTTPS://a/b"));
        assert!(!usable("あいう"));
    }

    #[test]
    fn data() {
        let b = data_url("data:image/gif;base64,R0lGODlhAQABAAAAACw=").unwrap();
        assert_eq!(image_ext(&b), Some("gif"));
        assert!(data_url("data:image/svg+xml,<svg/>").is_none());
        assert_eq!(image_ext(b"<html>"), None);
        assert_eq!(image_ext(b""), None);
    }
}
