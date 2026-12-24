//! MMD のモデル（PMX・PMD）を、画像と Readme といっしょに 1 つの ZIP にまとめる。
//! 置き場所は、プロジェクトの「3D モデル」フォルダー。もとのファイルは変えない
use crate::state::state;
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

/// いっしょにまとめるファイル（画像と説明の文書）
const PARTS: &[&str] = &[
    "pmx", "pmd", "png", "jpg", "jpeg", "bmp", "tga", "gif", "webp", "dds", "sph", "spa", "txt",
    "md", "rtf", "pdf", "htm", "html",
];
const IMAGES: &[&str] = &[
    "png", "jpg", "jpeg", "bmp", "tga", "gif", "webp", "dds", "sph", "spa",
];
const MAX_FILES: usize = 5000;
const MAX_BYTES: u64 = 1_000_000_000;

fn ext(p: &Path) -> String {
    p.extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}
fn is_model(p: &Path) -> bool {
    matches!(ext(p).as_str(), "pmx" | "pmd")
}
/// 名前から、使い方の説明らしいか
fn is_readme(p: &Path) -> bool {
    let n = p
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    matches!(
        ext(p).as_str(),
        "" | "txt" | "md" | "rtf" | "pdf" | "htm" | "html"
    ) && [
        "readme",
        "read me",
        "読み",
        "はじめに",
        "規約",
        "利用",
        "説明",
        "licen",
        "terms",
        "copyright",
    ]
    .iter()
    .any(|k| n.contains(k))
}

/// フォルダーの中のファイル（リンクはたどらない）
fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > 8 || out.len() > MAX_FILES {
        return;
    }
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    let mut l: Vec<_> = rd.flatten().collect();
    l.sort_by_key(|e| e.file_name());
    for e in l {
        let Ok(t) = e.file_type() else { continue };
        let p = e.path();
        if t.is_dir() {
            walk(&p, depth + 1, out);
        } else if t.is_file() && PARTS.contains(&ext(&p).as_str()) {
            out.push(p);
        }
    }
}
/// MMD のモデルが入っているフォルダーか（ドロップされたとき）
pub fn has_model(dir: &Path) -> bool {
    let mut l = Vec::new();
    walk(dir, 0, &mut l);
    l.iter().any(|p| is_model(p))
}

/// モデルが使う画像を、モデルのフォルダーの中から探す（大文字・小文字の違いは同じとみなす。外へは出ない）
fn resolve(dir: &Path, r: &str) -> Option<PathBuf> {
    let r = r.replace('\\', "/");
    let mut p = dir.to_path_buf();
    for c in Path::new(&r).components() {
        match c {
            Component::CurDir => {}
            Component::Normal(n) => {
                let d = p.join(n);
                if d.exists() {
                    p = d;
                    continue;
                }
                let n = n.to_string_lossy().to_lowercase();
                p = std::fs::read_dir(&p)
                    .ok()?
                    .flatten()
                    .find(|e| e.file_name().to_string_lossy().to_lowercase() == n)?
                    .path();
            }
            _ => return None,
        }
    }
    let real = p.canonicalize().ok()?;
    (real.is_file()
        && real.starts_with(dir.canonicalize().ok()?)
        && IMAGES.contains(&ext(&real).as_str()))
    .then_some(p)
}

/// (ZIP の中の名前, 場所) の一覧
fn collect(src: &Path, refs: &[String]) -> Result<Vec<(String, PathBuf)>, String> {
    let mut l: Vec<PathBuf> = Vec::new();
    let base = if src.is_dir() {
        walk(src, 0, &mut l);
        if !l.iter().any(|p| is_model(p)) {
            return Err("フォルダーの中に PMX・PMD が見つかりません".into());
        }
        src.parent().unwrap_or(src).to_path_buf()
    } else {
        if !is_model(src) {
            return Err("PMX・PMD のファイルではありません".into());
        }
        let dir = src.parent().ok_or("場所が分かりません")?;
        l.push(src.to_path_buf());
        for r in refs.iter().take(2000) {
            if let Some(p) = resolve(dir, r) {
                if !l.contains(&p) {
                    l.push(p);
                }
            }
        }
        if let Ok(rd) = std::fs::read_dir(dir) {
            let mut t: Vec<_> = rd
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.is_file() && is_readme(p))
                .collect();
            t.sort();
            l.extend(t.into_iter().take(20));
        }
        dir.to_path_buf()
    };
    if l.len() > MAX_FILES {
        return Err("ファイルが多すぎます。モデルのフォルダーだけを選んでください".into());
    }
    let mut size = 0;
    let mut out = Vec::new();
    for p in l {
        size += p.metadata().map(|m| m.len()).unwrap_or(0);
        let n = p.strip_prefix(&base).unwrap_or(&p);
        let n: Vec<String> = n
            .components()
            .map(|c| c.as_os_str().to_string_lossy().into_owned())
            .collect();
        out.push((n.join("/"), p));
    }
    if size > MAX_BYTES {
        return Err("フォルダーが大きすぎます。モデルのフォルダーだけを選んでください".into());
    }
    Ok(out)
}

/// まとめて書く。同じ中身のものがすでにあれば、それを使う
fn pack(dest: &Path, name: &str, list: &[(String, PathBuf)]) -> Result<PathBuf, String> {
    let err = |e: std::io::Error| format!("モデルをまとめられませんでした：{e}");
    std::fs::create_dir_all(dest).map_err(err)?;
    let part = dest.join(format!("{name}.zip.part"));
    let run = || -> Result<(), String> {
        let mut z = ZipWriter::new(File::create(&part).map_err(err)?);
        for (n, p) in list {
            let o = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            z.start_file(n.as_str(), o)
                .map_err(|e| format!("モデルをまとめられませんでした：{e}"))?;
            let mut f = File::open(p).map_err(err)?;
            let mut b = vec![0u8; 1 << 16];
            loop {
                let k = f.read(&mut b).map_err(err)?;
                if k == 0 {
                    break;
                }
                z.write_all(&b[..k]).map_err(err)?;
            }
        }
        z.finish()
            .map_err(|e| format!("モデルをまとめられませんでした：{e}"))?;
        Ok(())
    };
    if let Err(e) = run() {
        let _ = std::fs::remove_file(&part);
        return Err(e);
    }
    let new = std::fs::read(&part).map_err(err)?;
    let mut n = 1;
    loop {
        let p = dest.join(if n == 1 {
            format!("{name}.zip")
        } else {
            format!("{name}_{n}.zip")
        });
        if !p.exists() {
            std::fs::rename(&part, &p).map_err(err)?;
            return Ok(p);
        }
        if std::fs::read(&p).map(|b| b == new).unwrap_or(false) {
            let _ = std::fs::remove_file(&part);
            return Ok(p);
        }
        n += 1;
    }
}

/// path：PMX・PMD か、終わりが区切りのフォルダー。refs：モデルが使う画像の名前（ファイルのとき）
#[tauri::command]
pub async fn model_pack(app: AppHandle, path: String, refs: Vec<String>) -> Result<String, String> {
    let st = state(&app);
    let src = PathBuf::from(path.trim_end_matches(['/', '\\']));
    st.check(&src)?;
    let proj = st
        .current()
        .ok_or("プロジェクトを開いてから読み込んでください")?;
    let name = if src.is_dir() {
        src.file_name()
    } else {
        src.file_stem()
    }
    .map(|n| n.to_string_lossy().into_owned())
    .unwrap_or_else(|| "モデル".into());
    let dest = proj.dir.join("3D モデル");
    let p = tauri::async_runtime::spawn_blocking(move || {
        let l = collect(&src, &refs)?;
        pack(&dest, &crate::rec::safe_name(&name), &l)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(p.to_string_lossy().into_owned())
}

/// モデルのフォルダーを選ぶ
#[tauri::command]
pub async fn model_dir(app: AppHandle) -> Result<Option<String>, String> {
    let a = app.clone();
    let p = tauri::async_runtime::spawn_blocking(move || {
        a.dialog()
            .file()
            .set_title("モデルのフォルダーを選ぶ")
            .blocking_pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(p) = p.and_then(|p| p.into_path().ok()) else {
        return Ok(None);
    };
    let q = p.clone();
    if !tauri::async_runtime::spawn_blocking(move || has_model(&q))
        .await
        .unwrap_or(false)
    {
        return Err("フォルダーの中に PMX・PMD が見つかりません".into());
    }
    state(&app).allow(&app, &p);
    Ok(Some(format!("{}/", p.to_string_lossy())))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn packs_model_with_used_images_only() {
        let d = std::env::temp_dir().join(format!("mmd-pack-{}", std::process::id()));
        let m = d.join("モデル");
        std::fs::create_dir_all(m.join("Tex")).unwrap();
        for (n, b) in [
            ("体.pmx", "PMX "),
            ("Tex/Face.PNG", "png"),
            ("ほか.png", "x"),
            ("読んでね.txt", "x"),
            ("Readme.txt", "r"),
            ("a.vmd", "v"),
        ] {
            std::fs::write(m.join(n), b).unwrap();
        }
        std::fs::write(d.join("secret.png"), "s").unwrap();
        let refs = ["tex\\face.png", "..\\secret.png", "none.png", "/etc/passwd"].map(String::from);
        let names = |l: &[(String, PathBuf)]| l.iter().map(|x| x.0.clone()).collect::<Vec<_>>();
        let l = collect(&m.join("体.pmx"), &refs).unwrap();
        assert_eq!(names(&l), ["体.pmx", "Tex/Face.PNG", "Readme.txt"]);
        let all = names(&collect(&m, &[]).unwrap());
        assert!(all.contains(&"モデル/ほか.png".into()) && !all.contains(&"モデル/a.vmd".into()));
        assert!(has_model(&d) && !has_model(&m.join("Tex")));
        assert!(collect(&m.join("Tex"), &[]).is_err());
        let a = pack(&d.join("out"), "体", &l).unwrap();
        assert_eq!(pack(&d.join("out"), "体", &l).unwrap(), a);
        assert_ne!(pack(&d.join("out"), "体", &l[..1]).unwrap(), a);
        let mut z = zip::ZipArchive::new(File::open(&a).unwrap()).unwrap();
        let mut s = String::new();
        z.by_name("Tex/Face.PNG")
            .unwrap()
            .read_to_string(&mut s)
            .unwrap();
        assert_eq!(s, "png");
        std::fs::remove_dir_all(&d).unwrap();
    }
}
