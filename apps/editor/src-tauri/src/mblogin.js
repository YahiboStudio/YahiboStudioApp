function (host, user, pass) {
  // 開いているページが変わっていたら、何もしない
  if (location.protocol !== 'https:' || location.hostname.toLowerCase() !== host) return 'moved';
  var vis = function (e) { var r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.disabled && !e.readOnly; };
  var put = function (e, v) {
    e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v);
    e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
  };
  var all = Array.prototype.slice.call(document.querySelectorAll('input')).filter(vis);
  var name = function (e) { return /^(text|email|tel|)$/.test((e.getAttribute('type') || '').toLowerCase()); };
  var hint = function (e) { return /user|mail|login|account|(^|[^a-z])id([^a-z]|$)/i.test([e.autocomplete, e.name, e.id, e.placeholder, e.getAttribute('aria-label')].join(' ')); };
  var pw = all.filter(function (e) { return e.type === 'password'; });
  // 新しいパスワードを決める画面（登録・変更）には入れない
  if (pw.length > 1 || (pw[0] && /new-password/.test(pw[0].autocomplete))) return 'new';
  var p = pw[0], u = null;
  if (p) {
    var L = all.filter(function (e) { return name(e) && e.form === p.form && (e.compareDocumentPosition(p) & 4); });
    u = L.filter(hint).pop() || L.pop();
  } else {
    var M = all.filter(function (e) { return name(e) && (/username|email/.test(e.autocomplete) || (hint(e) && !/search|検索/i.test([e.name, e.id, e.placeholder].join(' ')))); });
    if (M.length === 1) u = M[0];
  }
  if (!p && !u) return 'none';
  if (u && user) put(u, user);
  if (p) put(p, pass);
  return p ? 'ok' : 'user';
}
