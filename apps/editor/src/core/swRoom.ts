// Scenario Writer のプロジェクトに短い時間だけつないで、書き込む（書いたら、すぐに閉じる）。画面には触らない。
// 開いたままにしないので、サーバーは書くときだけ動く。使う側：ui/works.ts・media/works.ts
import { SwDoc, type Sec } from './swDoc';
import type { Plan } from './works';

export interface Net { api(path: string, body?: unknown): Promise<any>; base: string; pid: string }
export interface Snap { id: string; uid: string; name: string; plan: Plan; rows: any[]; scenes: any[] }
const NAME: Record<string, string> = { plan: '企画書', scenes: '構成・進捗' };
const at = (id: string, x: string) => 'p/' + encodeURIComponent(id) + '/' + x;

/** 保存済みの写しを読む（1 回の通信） */
export async function readSnap(net: Net, id: string): Promise<Snap> {
  const j = await net.api(at(id, 'sync?since=0')), s: any = {}, mem: any = {};
  if (!j.member) throw new Error('このプロジェクトのメンバーではありません');
  for (const x of j.docs || []) {
    const m = /^(members|sections)\/(.+)$/.exec(x.path || ''); if (!m || !x.data) continue;
    if (m[1] === 'members') mem[m[2]] = x.data; else try { s[m[2]] = JSON.parse(x.data.j); } catch { /* 読めない写しは使わない */ }
  }
  const me = mem[net.pid] || {};
  return { id, uid: me.uid || '', name: me.name || '', plan: s.plan || {}, rows: s.rows || [], scenes: s.scenes || [] };
}
/** つないで fn で書き換え、写しも保存する。書けなかった部分の名前を返す */
export async function editOnce(net: Net, sn: Snap, secs: Sec[], fn: (d: SwDoc) => void): Promise<Snap> {
  const j = await net.api(at(sn.id, 'ticket'), {});
  if (!j.ws) throw new Error('Scenario Writer に接続できませんでした');
  const no = secs.filter((k) => !(j.write || []).includes(k));
  if (no.length) throw new Error(no.map((k) => NAME[k] || k).join('・') + 'を編集する権限がないため、反映できません');
  const dirty = new Set<string>();
  let d!: SwDoc, ws!: WebSocket;
  await new Promise<void>((ok, ng) => {
    let done = false;
    const end = (e?: Error) => { if (done) return; done = true; clearTimeout(to); if (e) { d.stop(); ng(e); } else ok(); };
    const to = setTimeout(() => end(new Error('Scenario Writer に接続できませんでした')), 20000);
    d = new SwDoc({ changed() { }, dirty(s) { s.forEach((k) => dirty.add(k)); }, denied() { end(new Error('変更を保存できませんでした')); }, phase(on) { if (on) end(); } });
    d.write = j.write;
    ws = new WebSocket(net.base.replace(/^http/, 'ws') + '/api/' + at(sn.id, 'ws?t=' + encodeURIComponent(j.t)));
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => d.opened({ send: (b) => ws.send(b as unknown as ArrayBuffer), close: () => ws.close() });
    ws.onmessage = (e) => { if (typeof e.data !== 'string') d.receive(new Uint8Array(e.data)); };
    ws.onerror = ws.onclose = () => end(new Error('Scenario Writer に接続できませんでした'));
  });
  try {
    if (!Object.keys(d.read('plan')).length) throw new Error('台本がまだありません。Scenario Writer で開いてから、もう一度お試しください');
    d.edit(() => fn(d));
    const ts = Date.now(), body = [...dirty].map((k) => [k, JSON.stringify(d.read(k as Sec))] as const);
    for (const [k, s] of body) {
      await net.api(at(sn.id, 'write'), { op: 'set', path: 'sections/' + k, data: { j: s, by: sn.uid, ts } });
      net.api(at(sn.id, 'write'), { op: 'add', path: 'log', data: { uid: sn.uid, name: sn.name, sec: NAME[k], ts, msg: NAME[k] + 'を編集' } }).catch(() => { });
    }
    return { ...sn, plan: d.read('plan'), rows: d.read('rows'), scenes: d.read('scenes') };
  } finally { setTimeout(() => d.stop(), 300); }
}
