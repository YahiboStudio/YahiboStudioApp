/** 確認用リンク（/review/）。場所は # の後ろに入れるので、サーバーの記録に残らない。
    見られるのは、そのチームのメンバーだけ（サーバーが確かめる）。リンクだけでは見られない */
export interface Review {
  /** プロジェクト・コメントの場所 */ pj: string; prov: string; fid: string;
  /** 動画のファイル（チームの保存先） */ m: string;
  /** 動画の先頭が、シーケンスの何秒か */ o: number;
  /** シーケンス（はじめのものなら空） */ q: string;
  n: string;
}
export function reviewUrl(site: string, r: Review): string {
  const p = new URLSearchParams({ p: r.pj, v: r.prov, f: r.fid, m: r.m });
  if (r.o) p.set('o', String(Math.round(r.o * 1000) / 1000)); if (r.q) p.set('q', r.q); if (r.n) p.set('n', r.n.slice(0, 80));
  return site.replace(/\/$/, '') + '/review/#' + p.toString();
}
const MIME: Record<string, string> = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' };
/** ブラウザで再生できる形だけ（ほかは空） */
export function reviewMime(name: string): string { return MIME[(/\.([a-z0-9]+)$/i.exec(name) || ['', ''])[1].toLowerCase()] || ''; }
/** 保存先での名前（同じ名前にならないように、日時を付ける） */
export function reviewName(name: string, d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0'), m = /^(.*?)(\.[a-z0-9]+)?$/i.exec(name)!;
  return `確認用_${m[1]}_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}${m[2] || ''}`;
}
