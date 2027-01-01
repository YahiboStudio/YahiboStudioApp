/** 台本の行から、必要な素材（映像・音楽・効果音・画像）を取り出し、名前の近い素材を選ぶ計算（画面には触らない） */
export type NeedKind = 'video' | 'image' | 'music' | 'se';
export interface Need { /** 行の ID＋何番目か */ k: string; row: string; kind: NeedKind; text: string; words: string[] }
export interface FindRow { id: string; music?: string; video?: string; type?: string; deleted?: boolean }
export interface Cand { id: string; name: string; /** v・m・i */ kd: string; d?: number }

const norm = (s: string): string => String(s || '').normalize('NFKC').toLowerCase();
/* 素材の中身を表さない言葉 */
const STOP = new Set(('bgm se me m sfx fi fo ci co ol 効果音 音楽 音 曲 カット アップ ルーズ ロング ミドル 全景 引き 寄り パン ズーム 映像 動画 画像 写真 図 イラスト 静止画 素材 資料 画面 背景 シーン 様子 場面 人物 主人公 フェードイン フェードアウト カットイン カットアウト in out up under mp4 mov wav mp3 png jpg jpeg の を に が は と で').split(' '));
/** 文字の種類の変わり目で区切って、探す言葉にする（漢字・カタカナ・英数字。ひらがなは 3 文字以上のまとまりだけ） */
export function findWords(text: string): string[] {
  const t = norm(text), out: string[] = [];
  for (const m of t.match(/[一-鿿々]+|[ァ-ヶー]+|[a-z]+|[ぁ-ん]{3,}/g) || []) {
    if (STOP.has(m) || (/^[a-z]$/.test(m)) || out.includes(m)) continue;
    /* ひらがなだけの「している」などは、中身を表さない */
    if (/^[ぁ-ん]+$/.test(m) && /(いる|ます|です|した|ながら|ような|ように|から|まで|って)$/.test(m)) continue;
    out.push(m);
  }
  return out;
}
/** 音の欄の 1 行が効果音か（「SE：ドア」「効果音」「〜の音」） */
const isSe = (s: string): boolean => /^[\s♪・]*(se|sfx|効果音)(?![a-z])/i.test(norm(s)) || (/(音|声)$/.test(s.trim()) && !/^[\s♪・]*(bgm|m\d|♪)/i.test(norm(s)));
/** 行から、必要な素材を取り出す。映像の欄は 1 つ、音の欄は改行・「、」「/」ごとに 1 つ */
export function rowNeeds(r: FindRow): Need[] {
  if (r.deleted) return [];
  const out: Need[] = [], add = (kind: NeedKind, text: string) => { const w = findWords(text); if (w.length) out.push({ k: r.id + ':' + out.length, row: r.id, kind, text: text.trim(), words: w }); };
  const v = String(r.video || '').trim();
  if (v && r.type !== 'テロップ') add(/(写真|画像|イラスト|静止画|フリップ|地図|グラフ|図解|ロゴ)/.test(v) ? 'image' : 'video', v);
  for (const s of String(r.music || '').split(/[\n、,／/]+/)) if (s.trim()) add(isSe(s) ? 'se' : 'music', s);
  return out;
}
const KD: Record<NeedKind, string[]> = { video: ['v', 'i'], image: ['i', 'v'], music: ['m'], se: ['m'] };
/** 名前の近さ：含まれる言葉の文字数の合計。長い言葉は、2 文字ずつ含まれるかも見る（含まれなければ 0） */
export function nameScore(words: string[], name: string): number {
  const n = norm(name); let s = 0;
  for (const w of words) {
    if (n.includes(w)) { s += w.length * 2; continue; }
    if (w.length < 3) continue;
    let hit = 0; for (let i = 0; i + 2 <= w.length; i++) if (n.includes(w.slice(i, i + 2))) hit++;
    if (hit) s += hit;
  }
  return s;
}
/** 近い順に選ぶ。種類の合わない素材は入れない。効果音は短いもの、音楽は長いものを先にする */
export function pickCands<T extends Cand>(need: Need, L: T[], max = 3): T[] {
  return L.map((x, i) => {
    const p = KD[need.kind].indexOf(x.kd); if (p < 0) return { x, i, s: 0 };
    let s = nameScore(need.words, x.name); if (!s) return { x, i, s };
    if (p) s -= 0.5;
    if (x.d && (need.kind === 'se' ? x.d > 20 : need.kind === 'music' && x.d < 10)) s -= 0.5;
    return { x, i, s };
  }).filter((q) => q.s >= 1).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, max).map((q) => q.x);
}
