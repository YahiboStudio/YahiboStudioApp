//! Microsoft Store 版の体験版と購入（distribution-plan の段階 D4）。
//! ストアのライセンス（Windows.Services.Store）を読み、体験が終わったら、画面が保存と書き出しを止めて購入を案内する。
//! ストア版（YAHIBO_CHANNEL=store）の Windows でだけ働く。ほかのビルドは、いつも「使える」を返す。
//! 体験中か・買ったかはストアが管理する（サーバーのデータには入れない）。
use serde::Serialize;

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct License {
    /// ストア版か
    store: bool,
    /// 保存と書き出しができるか（買った、または体験中）
    active: bool,
    /// 体験中か
    trial: bool,
    /// 体験の残りの日数（体験中のときだけ）
    days_left: Option<i64>,
}

#[tauri::command]
pub async fn store_license() -> License {
    if !crate::update::is_store() {
        return License { store: false, active: true, ..Default::default() };
    }
    match tauri::async_runtime::spawn_blocking(win::license).await {
        Ok(Ok(l)) => l,
        // ストアに問い合わせられないときは、止めない（オフラインなど）
        Ok(Err(e)) => {
            log::warn!("ストアのライセンスを読めません: {e}");
            License { store: true, active: true, ..Default::default() }
        }
        Err(_) => License { store: true, active: true, ..Default::default() },
    }
}

/// ストアの購入の画面を開く。戻り値：bought（買った）・already（もう持っている）・cancel・error:…
#[tauri::command]
pub async fn store_purchase(window: tauri::WebviewWindow) -> String {
    if !crate::update::is_store() {
        return "error:not store".into();
    }
    #[cfg(windows)]
    {
        let hwnd = match window.hwnd() {
            Ok(h) => h.0 as isize,
            Err(e) => return format!("error:{e}"),
        };
        return match tauri::async_runtime::spawn_blocking(move || win::purchase(hwnd)).await {
            Ok(Ok(s)) => s,
            Ok(Err(e)) => format!("error:{e}"),
            Err(e) => format!("error:{e}"),
        };
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        "error:not windows".into()
    }
}

#[cfg(windows)]
mod win {
    use super::License;
    use windows::core::Interface;
    use windows::Services::Store::{StoreContext, StorePurchaseStatus};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::IInitializeWithWindow;

    pub fn license() -> windows::core::Result<License> {
        let ctx = StoreContext::GetDefault()?;
        let l = ctx.GetAppLicenseAsync()?.join()?;
        let active = l.IsActive()?;
        let trial = l.IsTrial()?;
        let days_left = if trial && active {
            // TrialTimeRemaining は 100 ナノ秒の単位
            let d = l.TrialTimeRemaining()?.Duration;
            Some((d / 10_000_000 / 86_400).max(0))
        } else {
            None
        };
        Ok(License { store: true, active, trial, days_left })
    }

    pub fn purchase(hwnd: isize) -> windows::core::Result<String> {
        let ctx = StoreContext::GetDefault()?;
        // デスクトップのアプリは、購入の画面の親の窓を教える
        let init: IInitializeWithWindow = ctx.cast()?;
        unsafe { init.Initialize(HWND(hwnd as *mut _))? };
        let p = ctx.GetStoreProductForCurrentAppAsync()?.join()?;
        let prod = p.Product()?;
        let r = prod.RequestPurchaseAsync()?.join()?;
        Ok(match r.Status()? {
            StorePurchaseStatus::Succeeded => "bought".into(),
            StorePurchaseStatus::AlreadyPurchased => "already".into(),
            StorePurchaseStatus::NotPurchased => "cancel".into(),
            s => format!("error:{}", s.0),
        })
    }
}

#[cfg(not(windows))]
mod win {
    use super::License;
    pub fn license() -> Result<License, String> {
        Ok(License { store: true, active: true, ..Default::default() })
    }
}
