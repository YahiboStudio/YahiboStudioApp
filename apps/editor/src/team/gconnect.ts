// チームの保存先に接続する Google ドライブのログイン（管理者）。ブラウザ版の 4 つのアプリで共通。
// 受け取ったコードはサーバーに送り、鍵はサーバーが暗号にして置く（この端末には残さない）
const rnd = (n: number) => { const c = 'abcdefghijkmnpqrstuvwxyz23456789'; return Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => c[x % c.length]).join(''); };
const b64u = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** ボタンを押した操作の中で呼ぶ（ポップアップを開くため）。閉じたら 'cancel'、開けなければ 'popup' の Error */
export async function googleCode(clientId?: string): Promise<{ code: string; verifier: string }> {
  const w = window.open('', 'matsuko-tm', 'width=520,height=680'); if (!w) throw new Error('popup');
  try {
    let id = clientId || '';
    if (!id) { const j = await (await fetch(location.origin + '/api/ping', { cache: 'no-store' })).json(); id = j.gcode ? j.googleId || '' : ''; }
    if (!id) throw new Error('サーバーの設定がありません');
    const st = 'tm' + rnd(20), verifier = rnd(64), ch = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    w.location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: id, redirect_uri: location.origin + '/auth/', scope: 'openid email https://www.googleapis.com/auth/drive.file', state: st, response_type: 'code', access_type: 'offline', prompt: 'consent select_account', code_challenge: ch, code_challenge_method: 'S256' });
    const code = await new Promise<string>((ok, ng) => {
      const t = setInterval(() => {
        if (w.closed) { clearInterval(t); ng(new Error('cancel')); return; }
        let href = ''; try { href = w.location.href; } catch { return; }
        if (!href.startsWith(location.origin)) return;
        const u = new URL(href), q = [u.search.slice(1), u.hash.slice(1)].map((s) => new URLSearchParams(s)).find((x) => x.get('state') === st);
        if (!q) return;
        clearInterval(t); w.close();
        if (q.get('code')) ok(q.get('code')!); else ng(new Error(q.get('error') === 'access_denied' ? 'cancel' : q.get('error_description') || q.get('error') || 'cancel'));
      }, 100);
    });
    return { code, verifier };
  } catch (e) { try { w.close(); } catch { /* 閉じている */ } throw e; }
}
