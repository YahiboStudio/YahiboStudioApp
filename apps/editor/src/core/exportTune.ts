/** 書き出しの詳しい設定（Rust の crates/matsuko-core/src/export.rs の Tune と同じ形）と、自分のプリセットの形。
    何も設定していなければ {} で、前からの書き出しと同じになる */
export interface Tune {
  /** H.264 のエンコーダー（なしで自動） */ encoder?: string;
  speed?: 'fast' | 'good' | 'best';
  rate?: 'vbr' | 'cbr' | 'quality';
  /** 画質 1〜100（rate が quality のとき） */ quality?: number;
  /** 最大ビットレート（bps。rate が vbr のとき） */ maxRate?: number;
  profile?: 'baseline' | 'main' | 'high';
  level?: string;
  /** キーフレームの間隔（秒） */ gop?: number;
  bframes?: number;
  prores?: 'proxy' | 'lt' | 'hq';
  mjpeg?: 'high' | 'low';
  /** BT.709 の色情報を書き込む */ tag?: boolean;
  mono?: boolean; bits24?: boolean;
  /** 音声のサンプリング周波数（なしでプロジェクト設定） */ rateHz?: number;
  /** 情報をファイルの先頭に置かない */ noFast?: boolean;
  /** すべてのコマを、プレビューと同じ描き方で作る（画面だけの項目。Rust には渡さない） */ exact?: boolean;
}
export const LEVELS: [string, number, number][] = [['3.1', 3600, 108000], ['4.0', 8192, 245760], ['4.1', 8192, 245760], ['4.2', 8704, 522240], ['5.0', 22080, 589824], ['5.1', 36864, 983040], ['5.2', 36864, 2073600]];
/** その大きさ・フレームレートを入れられるレベル */
export function levelsFor(w: number, h: number, fps: number): string[] {
  const mb = Math.ceil(w / 16) * Math.ceil(h / 16);
  return LEVELS.filter((l) => mb <= l[1] && mb * fps <= l[2]).map((l) => l[0]);
}
type Key = keyof Tune;
const HW: Record<string, Key[]> = {
  h264_nvenc: ['speed', 'rate', 'maxRate', 'profile', 'level', 'bframes'],
  h264_qsv: ['speed', 'rate', 'maxRate', 'profile', 'level', 'bframes'],
  h264_amf: ['speed', 'rate', 'maxRate', 'profile', 'level'],
  h264_mf: ['rate'],
  h264_videotoolbox: ['profile', 'level'],
  libopenh264: ['profile'],
  libx264: ['speed', 'rate', 'maxRate', 'profile', 'level', 'bframes'],
  hevc_nvenc: ['speed', 'rate', 'maxRate'], hevc_qsv: ['speed', 'rate', 'maxRate'], hevc_amf: ['speed', 'rate', 'maxRate'], hevc_mf: ['rate'],
  av1_nvenc: ['speed', 'rate', 'maxRate'], av1_qsv: ['speed', 'rate', 'maxRate'], av1_amf: ['speed', 'rate', 'maxRate'], av1_mf: ['rate'], libsvtav1: ['speed', 'rate'],
};
/** そのコーデックのエンコーダーか（H.264 のグラフィックボードを選んだ設定を、H.265・AV1 で使わない） */
export function encFits(codec: string, enc: string): boolean {
  return codec === 'hevc' ? /^hevc_|265$|kvazaar$/.test(enc) : codec === 'av1' ? /^av1_|av1$/.test(enc) : codec === 'h264' ? /^h264_|264$/.test(enc) : false;
}
export const ENC_NAMES: Record<string, string> = { hevc_nvenc: 'NVIDIA（NVENC）', hevc_qsv: 'Intel（Quick Sync）', hevc_amf: 'AMD（AMF）', hevc_mf: 'Windows の機能', hevc_videotoolbox: 'Mac の機能（VideoToolbox）', av1_nvenc: 'NVIDIA（NVENC）', av1_qsv: 'Intel（Quick Sync）', av1_amf: 'AMD（AMF）', av1_mf: 'Windows の機能', libsvtav1: 'SVT-AV1（CPU）', libkvazaar: 'Kvazaar（CPU）', libx265: 'x265', h264_nvenc: 'NVIDIA（NVENC）', h264_qsv: 'Intel（Quick Sync）', h264_amf: 'AMD（AMF）', h264_mf: 'Windows の機能', h264_videotoolbox: 'Mac の機能（VideoToolbox）', libopenh264: 'OpenH264', libx264: 'x264' };
/** その形式・エンコーダーで効く項目。enc は実際に使うもの（自動なら、先に試すもの） */
export function tuneKeys(codec: string, enc: string, ext: string): Key[] {
  const fast: Key[] = ext === 'mp4' || ext === 'mov' ? ['noFast'] : [], snd: Key[] = ext === 'webm' ? ['mono'] : ['mono', 'rateHz'];
  if (codec === 'h264') return ['encoder', ...(HW[enc] || []), 'gop', 'tag', 'exact', ...snd, ...fast];
  if (codec === 'hevc' || codec === 'av1') return ['encoder', ...(HW[enc] || []), 'gop', 'tag', 'exact', ...snd, ...fast];
  if (codec === 'vp9') return ['speed', 'rate', 'maxRate', 'gop', 'tag', 'exact', ...snd];
  if (codec === 'prores') return ['prores', 'tag', 'exact', 'bits24', ...snd, ...fast];
  if (codec === 'mjpeg') return ['mjpeg', 'exact', ...snd];
  if (codec === 'pcm') return ['bits24', ...snd];
  return codec === 'aac' || codec === 'mp3' ? snd : [];
}
const one = <T>(v: unknown, L: readonly T[]): T | undefined => (L.includes(v as T) ? (v as T) : undefined);
const nr = (v: unknown, a: number, b: number, d = 0): number | undefined => { const n = typeof v === 'number' ? v : NaN; return isFinite(n) ? +Math.min(b, Math.max(a, n)).toFixed(d) : undefined; };
/** 読み込んだ設定を確かめる。知らない項目は捨て、範囲の外の数は直す */
export function cleanTune(o: unknown): Tune {
  const t = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
  const r: Tune = {
    encoder: one(t.encoder, Object.keys(ENC_NAMES)), speed: one(t.speed, ['fast', 'good', 'best'] as const), rate: one(t.rate, ['vbr', 'cbr', 'quality'] as const),
    quality: nr(t.quality, 1, 100), maxRate: nr(t.maxRate, 1e5, 4e8), profile: one(t.profile, ['baseline', 'main', 'high'] as const), level: one(t.level, LEVELS.map((l) => l[0])),
    gop: nr(t.gop, 0.1, 20, 1), bframes: nr(t.bframes, 0, 4), prores: one(t.prores, ['proxy', 'lt', 'hq'] as const), mjpeg: one(t.mjpeg, ['high', 'low'] as const),
    tag: t.tag === true || undefined, mono: t.mono === true || undefined, bits24: t.bits24 === true || undefined, rateHz: one(t.rateHz, [44100, 48000]), noFast: t.noFast === true || undefined, exact: t.exact === true || undefined,
  };
  (Object.keys(r) as Key[]).forEach((k) => { if (r[k] === undefined) delete r[k]; });
  return r;
}
/** 書き出しに渡す設定：その形式で効く項目だけ残す */
export function useTune(t: Tune, keys: Key[], levels: string[]): Tune {
  const r = cleanTune(t);
  (Object.keys(r) as Key[]).forEach((k) => { if (!keys.includes(k) && !(k === 'quality' && keys.includes('rate'))) delete r[k]; });
  if (r.rate !== 'quality') delete r.quality; else r.quality ??= 70;
  if (r.rate !== 'vbr') delete r.maxRate;
  if (r.level && !levels.includes(r.level)) delete r.level;
  if (r.profile === 'baseline') delete r.bframes;
  return r;
}

/** プリセットに入れる設定。ファイル名・範囲・DVD の項目は入れない */
export interface XSet { audio: boolean; res: string; fps: string; br: string; au: string; fmt: string; tile: string; lufs: string; tune: Tune }
export interface XPreset { id: string; n: string; x: XSet }
const str = (v: unknown, re: RegExp, d: string): string => (typeof v === 'string' && re.test(v) ? v : d);
export function cleanSet(o: unknown): XSet {
  const x = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>, audio = x.audio === true;
  let res = str(x.res, /^\d{2,4}×\d{2,4}$/, '1920×1080'); const [w, h] = res.split('×').map(Number);
  if (w < 64 || h < 64 || w > 7680 || h > 7680) res = '1920×1080';
  return {
    audio, res: audio ? '—' : res, fps: audio ? '—' : str(x.fps, /^\d{1,3}(\.\d{1,3})? fps$/, '29.97 fps'), br: audio ? '—' : str(x.br, /^(約 )?\d{1,3}(\.\d{1,3})? Mbps$/, '約 16 Mbps'),
    au: str(x.au, /^\d{2,3} kbps$/, '192 kbps'), fmt: str(x.fmt, /^.{1,60}$/, ''), tile: str(x.tile, /^[a-z0-9]{1,8}$/, audio ? 'm4a' : 'mp4'), lufs: str(x.lufs, /^.{1,40}$/, 'そのまま'), tune: cleanTune(x.tune),
  };
}
export const cleanName = (v: unknown): string => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60);
export const sameSet = (a: unknown, b: unknown): boolean => JSON.stringify(cleanSet(a)) === JSON.stringify(cleanSet(b));
/** 同じ名前があれば、番号を付ける */
export function freeName(n: string, have: string[]): string { let r = n; for (let i = 2; have.includes(r); i++) r = `${n} ${i}`; return r; }

export const toFile = (p: XPreset): string => JSON.stringify({ app: 'matsuko-editor', kind: 'export-preset', v: 1, name: p.n, set: cleanSet(p.x) }, null, 1);
/** ファイルの中身を読む。プリセットでなければ null */
export function fromFile(text: string): { n: string; x: XSet } | null {
  try {
    const o = JSON.parse(text);
    return o && o.kind === 'export-preset' && o.set && typeof o.set === 'object' ? { n: cleanName(o.name) || 'プリセット', x: cleanSet(o.set) } : null;
  } catch { return null; }
}
