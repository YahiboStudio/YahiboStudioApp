//! Yahibo Media Browser：素材サイトのログイン情報（docs/media-login-plan.md）
//! - ほかのブラウザが書き出したパスワードの CSV を読み、選んだものだけを取り込む。ほかのブラウザのデータは直接読まない
//! - パスワードは OS の保管場所（Windows の資格情報マネージャー・macOS のキーチェーン・Linux の Secret Service）に置く。
//!   ファイル（media-logins.json）に書くのは、サイトのホスト名とユーザー名だけ。サーバーには送らない
//! - 画面（JavaScript）にはパスワードを渡さない。入力するときは、開いているページのホスト名を確かめてから、直接ページへ入れる

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Url};
use tauri_plugin_dialog::DialogExt;

const SERVICE: &str = "Yahibo Media Browser";
const MAX_CSV: u64 = 10 * 1024 * 1024;

/// 保存したログイン情報（パスワードは入れない）
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct Login {
    pub id: String,
    pub host: String,
    pub user: String,
    pub at: u64,
}

/// CSV の 1 行
#[derive(Clone, PartialEq)]
pub struct Row {
    pub host: String,
    pub user: String,
    pass: String,
}

/// 画面に渡す CSV の 1 行（パスワードは渡さない）
#[derive(Serialize)]
pub struct Item {
    i: usize,
    host: String,
    user: String,
    /// もう保存してある（取り込むと、パスワードを置き換える）
    have: bool,
}

/// 選んだ CSV（取り込みを終えるか、やめるまで）
static PENDING: Mutex<Option<(PathBuf, Vec<Row>)>> = Mutex::new(None);
static FILE: Mutex<()> = Mutex::new(());

/// CSV を読む（引用符・引用符の中の改行・"" に対応）
fn csv(s: &str) -> Vec<Vec<String>> {
    let s = s.strip_prefix('\u{feff}').unwrap_or(s);
    let (mut out, mut row, mut f) = (Vec::new(), Vec::new(), String::new());
    let mut q = false;
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        match c {
            '"' if q && it.peek() == Some(&'"') => {
                it.next();
                f.push('"');
            }
            '"' if q => q = false,
            '"' if f.is_empty() => q = true,
            ',' if !q => row.push(std::mem::take(&mut f)),
            '\r' if !q && it.peek() == Some(&'\n') => {}
            '\n' if !q => {
                row.push(std::mem::take(&mut f));
                out.push(std::mem::take(&mut row));
            }
            _ => f.push(c),
        }
    }
    if !f.is_empty() || !row.is_empty() {
        row.push(f);
        out.push(row);
    }
    out
}

/// ブラウザが書き出した CSV から、https・http のサイトのログイン情報を取り出す（Chrome・Edge・Firefox・Safari）
pub fn parse(s: &str) -> Result<Vec<Row>, String> {
    let mut rows = csv(s).into_iter();
    let head: Vec<String> = rows
        .next()
        .unwrap_or_default()
        .iter()
        .map(|x| x.trim().to_lowercase())
        .collect();
    let col = |n: &str| head.iter().position(|x| x == n);
    let (Some(u), Some(n), Some(p)) = (col("url"), col("username"), col("password")) else {
        return Err(
            "パスワードの CSV ではありません。ブラウザのパスワードの設定から書き出したファイルを選んでください"
                .into(),
        );
    };
    let mut out: Vec<Row> = Vec::new();
    for r in rows {
        let g = |i: usize| r.get(i).cloned().unwrap_or_default();
        let Ok(url) = g(u).trim().parse::<Url>() else {
            continue;
        };
        let Some(host) = url.host_str().map(|h| h.to_lowercase()) else {
            continue;
        };
        let pass = g(p);
        if !matches!(url.scheme(), "https" | "http") || pass.is_empty() || pass.len() > 1000 {
            continue;
        }
        let row = Row {
            host,
            user: g(n).chars().take(300).collect(),
            pass,
        };
        if !out.contains(&row) {
            out.push(row);
        }
    }
    Ok(out)
}

/// 保存したログイン情報を、このホストで使えるか（同じサイトか、その下のサブドメイン）
pub fn fits(saved: &str, page: &str) -> bool {
    let (s, p) = (
        saved.strip_prefix("www.").unwrap_or(saved),
        page.strip_prefix("www.").unwrap_or(page),
    );
    // IP アドレスと、点のない名前は、同じものだけ
    s == p
        || (s.contains('.')
            && s.parse::<std::net::IpAddr>().is_err()
            && p.ends_with(&format!(".{s}")))
}

fn index_path(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d.join("media-logins.json"))
}

fn read_index(app: &AppHandle) -> Result<Vec<Login>, String> {
    match std::fs::read_to_string(index_path(app)?) {
        Ok(s) => serde_json::from_str(&s).map_err(|_| "ログイン情報の一覧を読み込めません".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn write_index(app: &AppHandle, v: &[Login]) -> Result<(), String> {
    let p = index_path(app)?;
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec(v).map_err(|e| e.to_string())?)
        .and_then(|_| std::fs::rename(&tmp, &p))
        .map_err(|e| e.to_string())
}

fn entry(id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, id).map_err(kerr)
}

fn kerr(e: keyring::Error) -> String {
    match e {
        keyring::Error::NoEntry => {
            "パスワードが見つかりません。もう一度インポートしてください".into()
        }
        _ => "この PC のパスワードの保管場所を使えませんでした".into(),
    }
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

/// 画面から：CSV を選んで読む。選ばなければ None
#[tauri::command]
pub async fn mb_login_pick(app: AppHandle) -> Result<Option<Vec<Item>>, String> {
    blocking(move || {
        let Some(f) = app
            .dialog()
            .file()
            .set_title("パスワードの CSV を選ぶ")
            .add_filter("CSV", &["csv"])
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let p = f.into_path().map_err(|e| e.to_string())?;
        if std::fs::metadata(&p).map_err(|e| e.to_string())?.len() > MAX_CSV {
            return Err("ファイルが大きすぎます".into());
        }
        let rows = parse(&String::from_utf8_lossy(
            &std::fs::read(&p).map_err(|e| e.to_string())?,
        ))?;
        if rows.is_empty() {
            return Err("ログイン情報がありません".into());
        }
        let have = read_index(&app)?;
        let list = rows
            .iter()
            .enumerate()
            .map(|(i, r)| Item {
                i,
                host: r.host.clone(),
                user: r.user.clone(),
                have: have.iter().any(|x| x.host == r.host && x.user == r.user),
            })
            .collect();
        *PENDING.lock().unwrap() = Some((p, rows));
        Ok(Some(list))
    })
    .await
}

/// 画面から：選んだ行を取り込む。取り込んだ数を返す
#[tauri::command]
pub async fn mb_login_import(app: AppHandle, ids: Vec<usize>) -> Result<usize, String> {
    blocking(move || {
        let rows: Vec<Row> = {
            let g = PENDING.lock().unwrap();
            let (_, r) = g.as_ref().ok_or("CSV をもう一度選んでください")?;
            ids.iter().filter_map(|i| r.get(*i).cloned()).collect()
        };
        let _g = FILE.lock().unwrap();
        let mut v = read_index(&app)?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        for (n, r) in rows.iter().enumerate() {
            let old = v.iter().position(|x| x.host == r.host && x.user == r.user);
            let id = old
                .map(|i| v[i].id.clone())
                .unwrap_or_else(|| format!("l{now:x}-{n}"));
            entry(&id)?.set_password(&r.pass).map_err(kerr)?;
            match old {
                Some(i) => v[i].at = now,
                None => v.push(Login {
                    id,
                    host: r.host.clone(),
                    user: r.user.clone(),
                    at: now,
                }),
            }
            // 途中で失敗しても、保存したパスワードが一覧から漏れないようにする
            write_index(&app, &v)?;
        }
        // パスワードはもう要らないので捨てる（CSV の場所だけを残す）
        if let Some((_, r)) = PENDING.lock().unwrap().as_mut() {
            r.clear();
        }
        Ok(rows.len())
    })
    .await
}

/// 画面から：取り込みを終える。del なら、選んだ CSV を削除する（パスワードがそのまま読めるため、ごみ箱には入れない）
#[tauri::command]
pub async fn mb_login_done(del: bool) -> Result<(), String> {
    let mut g = PENDING.lock().unwrap();
    if let (true, Some((p, _))) = (del, g.as_ref()) {
        // 消せなかったら場所を覚えたままにして、もう一度試せるようにする
        std::fs::remove_file(p).map_err(|_| {
            "CSV を削除できませんでした。フォルダーから削除してください".to_string()
        })?;
    }
    *g = None;
    Ok(())
}

/// 画面から：保存したログイン情報の一覧（パスワードは入らない）
#[tauri::command]
pub fn mb_logins(app: AppHandle) -> Result<Vec<Login>, String> {
    read_index(&app)
}

/// 画面から：削除する（id が空なら、すべて）
#[tauri::command]
pub async fn mb_login_del(app: AppHandle, id: String) -> Result<(), String> {
    blocking(move || {
        let _g = FILE.lock().unwrap();
        let v = read_index(&app)?;
        let (del, mut keep): (Vec<Login>, Vec<Login>) =
            v.into_iter().partition(|x| id.is_empty() || x.id == id);
        let mut err = None;
        for x in del {
            match entry(&x.id).and_then(|e| match e.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(e) => Err(kerr(e)),
            }) {
                Ok(()) => {}
                Err(e) => {
                    keep.push(x);
                    err = Some(e);
                }
            }
        }
        write_index(&app, &keep)?;
        err.map_or(Ok(()), Err)
    })
    .await
}

/// 画面から：開いているページのログインの欄に入れる。送信はしない。
/// 返すもの：ok・user（ユーザー名だけ）・none（欄がない）・new（新しいパスワードの画面）・moved
#[tauri::command]
pub async fn mb_tab_login(app: AppHandle, id: String, login: String) -> Result<String, String> {
    let v = app
        .get_webview(&crate::mediabrowser::label(&id))
        .ok_or("タブがありません")?;
    let x = read_index(&app)?
        .into_iter()
        .find(|x| x.id == login)
        .ok_or("ログイン情報がありません")?;
    let lid = x.id.clone();
    let pass = blocking(move || entry(&lid)?.get_password().map_err(kerr)).await?;
    // パスワードを取り出したあとの、今のページで確かめる
    let u = v.url().map_err(|e| e.to_string())?;
    let host = u.host_str().unwrap_or_default().to_lowercase();
    if u.scheme() != "https" {
        return Err("暗号化されていないページ（http）には入力できません".into());
    }
    if !fits(&x.host, &host) {
        return Err("保存したサイトと違うページです".into());
    }
    let arg = |s: &str| serde_json::to_string(s).unwrap_or_default();
    let js = format!(
        "({})({},{},{})",
        include_str!("mblogin.js").trim(),
        arg(&host),
        arg(&x.user),
        arg(&pass)
    );
    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    let tx = Mutex::new(Some(tx));
    v.eval_with_callback(&js, move |s| {
        if let Some(t) = tx.lock().unwrap().take() {
            let _ = t.send(s);
        }
    })
    .map_err(|_| "入力できませんでした".to_string())?;
    let r = tokio::time::timeout(std::time::Duration::from_secs(10), rx)
        .await
        .map_err(|_| "ページの応答がありませんでした")?
        .map_err(|_| "入力できませんでした")?;
    Ok(serde_json::from_str(&r).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_browser_csv() {
        let c = "\u{feff}name,url,username,password,note\r\nDOVA,https://dova-s.jp/login,a@example.com,\"p,\"\"q\"\"\nr\",\r\nX,android://abc@com.x/,u,p,\r\nY,https://y.jp/,u,,\r\n";
        let v = parse(c).unwrap();
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].host, "dova-s.jp");
        assert_eq!(v[0].pass, "p,\"q\"\nr");
        let f = "\"url\",\"username\",\"password\",\"httpRealm\"\n\"https://www.A.com\",\"u\",\"p\",\"\"\n";
        assert_eq!(parse(f).unwrap()[0].host, "www.a.com");
        let s = "Title,URL,Username,Password,Notes,OTPAuth\nt,https://b.com/,u,p,,";
        assert_eq!(parse(s).unwrap()[0].user, "u");
        assert!(parse("a,b\n1,2").is_err());
    }

    #[test]
    fn matches_only_same_site() {
        assert!(fits("www.adobe.com", "adobe.com"));
        assert!(fits("adobe.com", "auth.adobe.com"));
        assert!(!fits("auth.adobe.com", "adobe.com"));
        assert!(!fits("adobe.com", "evil-adobe.com"));
        assert!(!fits("adobe.com", "adobe.com.evil.jp"));
        assert!(!fits("jp", "dova-s.jp"));
    }
}
