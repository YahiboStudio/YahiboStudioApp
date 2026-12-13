// Portal（Web 版）：このブラウザに保存した Matsuko Editor のプロジェクト（IndexedDB のデータベース）を、別のデータベースに丸ごと写す
const STORES = ['files', 'kv', 'ai', 'history'];

function open(name: string): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(name, 3);
    r.onupgradeneeded = () => {
      const db = r.result, has = (n: string) => db.objectStoreNames.contains(n);
      if (!has('files')) db.createObjectStore('files');
      if (!has('kv')) db.createObjectStore('kv');
      if (!has('ai')) db.createObjectStore('ai');
      if (!has('history')) db.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error || new Error('開けません'));
    r.onblocked = () => rej(new Error('ほかのタブで使われています'));
  });
}
function all(db: IDBDatabase, s: string): Promise<{ keys: IDBValidKey[]; vals: unknown[] }> {
  return new Promise((res, rej) => {
    const t = db.transaction(s, 'readonly'), o = t.objectStore(s), out = { keys: [] as IDBValidKey[], vals: [] as unknown[] };
    const c = o.openCursor();
    c.onsuccess = () => { const k = c.result; if (k) { out.keys.push(k.key); out.vals.push(k.value); k.continue(); } };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
  });
}
/** from のデータベースを to に写す。kv の project の名前を name にする */
export async function copyDb(from: string, to: string, name: string): Promise<void> {
  const a = await open(from);
  try {
    const b = await open(to);
    try {
      for (const s of STORES) {
        if (!a.objectStoreNames.contains(s)) continue;
        const { keys, vals } = await all(a, s);
        await new Promise<void>((res, rej) => {
          const t = b.transaction(s, 'readwrite'), o = t.objectStore(s);
          vals.forEach((v, i) => {
            if (s === 'kv' && keys[i] === 'project' && v && typeof v === 'object') v = { ...(v as object), name };
            if (o.keyPath) o.put(v); else o.put(v, keys[i]);
          });
          t.oncomplete = () => res();
          t.onerror = () => rej(t.error);
        });
      }
    } finally { b.close(); }
  } finally { a.close(); }
}
