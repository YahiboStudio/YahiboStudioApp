// ブラウザ版：このブラウザに保存したプロジェクトの一覧（localStorage に入れる）。
// プロジェクトの中身（タイムライン・素材のファイル・変更履歴）は、プロジェクトごとに別の IndexedDB のデータベースに入れる。
// 一番はじめのプロジェクトは、前からのデータベース（matsuko-editor）をそのまま使う。

/** src：クラウドのファイルを開いた写しのとき、その元（'gd:<ID>'・'od:<ID>'・'tm:<チーム>/<ID>'）。
 *  sv：写しのもとになったクラウドの版の印。sd：そのあと、クラウドに保存していない変更があるか（どちらも、記していない古い写しにはない） */
export interface WebEntry { id: string; db: string; name: string; at: number; thumb?: string; src?: string; sv?: string; sd?: boolean }
export interface WebLib { cur: string; list: WebEntry[] }

export const LEGACY_DB = 'matsuko-editor';
export const FIRST_ID = 'p0';

/** 保存された一覧を読む。壊れている・ないときは、前からのデータベースだけの一覧 */
export function parseLib(s: string | null): WebLib {
  let o: unknown = null;
  try { o = s ? JSON.parse(s) : null; } catch { o = null; }
  const L = o as WebLib | null;
  const list = L && Array.isArray(L.list)
    ? L.list.filter((e) => e && typeof e.id === 'string' && typeof e.db === 'string').map((e) => ({ id: e.id, db: e.db, name: typeof e.name === 'string' ? e.name : '', at: +e.at || 0, ...(typeof e.thumb === 'string' ? { thumb: e.thumb } : {}), ...(typeof e.src === 'string' ? { src: e.src } : {}), ...(typeof e.sv === 'string' ? { sv: e.sv } : {}), ...(typeof e.sd === 'boolean' ? { sd: e.sd } : {}) }))
    : [];
  if (!list.length) list.push({ id: FIRST_ID, db: LEGACY_DB, name: '', at: 0 });
  const cur = L && list.some((e) => e.id === L.cur) ? L.cur : list[0].id;
  return { cur, list };
}

export function current(L: WebLib): WebEntry {
  return L.list.find((e) => e.id === L.cur) || L.list[0];
}

/** 新しいプロジェクトを足す（開いているものにする）。id は呼ぶ側が作る */
export function addEntry(L: WebLib, id: string, name: string, now: number): WebLib {
  const e: WebEntry = { id, db: LEGACY_DB + '-' + id, name, at: now };
  return { cur: id, list: [e, ...L.list] };
}

/** 開くものを変える */
export function select(L: WebLib, id: string): WebLib {
  return L.list.some((e) => e.id === id) ? { cur: id, list: L.list } : L;
}

/** 一覧から削除する。開いているものは削除しない（先にほかを開く） */
export function removeEntry(L: WebLib, id: string): WebLib {
  if (id === L.cur) return L;
  return { cur: L.cur, list: L.list.filter((e) => e.id !== id) };
}

/** 開いているプロジェクトの名前・保存した時・サムネイルを入れる */
export function touch(L: WebLib, name: string, now: number, thumb?: string): WebLib {
  return {
    cur: L.cur,
    list: L.list.map((e) => (e.id === L.cur ? { ...e, name, at: now, ...(thumb ? { thumb } : {}) } : e)),
  };
}

/** 開いているプロジェクトに、クラウドの元（src）と版の印（sv）を記す。同じ元の前の写しは old（呼ぶ側で削除する）。
 *  前の写しにクラウドへ保存していない変更があれば、消さずに、元のないプロジェクトとして残す（kept） */
export function markSrc(L: WebLib, src: string, sv?: string): { lib: WebLib; old: WebEntry[]; kept: WebEntry[] } {
  const same = L.list.filter((e) => e.src === src && e.id !== L.cur), old = same.filter((e) => !e.sd), kept: WebEntry[] = [];
  const list = L.list.map((e) => {
    if (e.id === L.cur) { const o = { ...e, src, sd: false, sv }; if (sv == null) delete o.sv; return o; }
    if (!e.sd || !same.includes(e)) return e;
    const o = { ...e, name: (e.name || '無題のプロジェクト') + '（未保存の変更）' }; delete o.src; delete o.sv; delete o.sd; kept.push(o); return o;
  });
  return { lib: { cur: L.cur, list }, old, kept };
}
/** 開いているプロジェクトの、クラウドに保存していない変更の印。sv があれば、版の印も変える */
export function setUnsaved(L: WebLib, sd: boolean, sv?: string): WebLib {
  return { cur: L.cur, list: L.list.map((e) => (e.id === L.cur && e.src ? { ...e, sd, ...(sv != null ? { sv } : {}) } : e)) };
}
/** 開いているプロジェクトを、クラウドの元から切り離す（このブラウザに別のものとして保存したとき） */
export function unmarkSrc(L: WebLib): WebLib {
  return { cur: L.cur, list: L.list.map((e) => { if (e.id !== L.cur || !e.src) return e; const o = { ...e }; delete o.src; delete o.sv; delete o.sd; return o; }) };
}

/** 新しく保存したものから */
export function sorted(L: WebLib): WebEntry[] {
  return L.list.slice().sort((a, b) => b.at - a.at);
}
