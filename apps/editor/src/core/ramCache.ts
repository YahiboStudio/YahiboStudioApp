/** 先読みプレビュー（After Effects の RAM プレビューに相当）の、覚えておくコマの管理。絵の種類（ImageBitmap など）は問わない */
export function hash(s: string): string {
  let a = 0x811c9dc5, b = 0x1b873593;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b) ^ (b >>> 13); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
export interface RamFrame { key: string; px: number; img: unknown; ok: boolean }
export class RamCache {
  private m = new Map<number, RamFrame>();
  px = 0;
  constructor(public max: number, private free: (img: unknown) => void = () => {}) {}
  get size(): number { return this.m.size; }
  has(f: number): boolean { return !!this.m.get(f)?.ok; }
  get(f: number): unknown { const q = this.m.get(f); return q && q.ok ? q.img : null; }
  /** 覚える。上限を超えるなら false（古いもの＝使えないもの・keep の範囲の外から空ける） */
  put(f: number, key: string, img: unknown, px: number, keep: [number, number]): boolean {
    this.drop(f);
    if (this.px + px > this.max) for (const [n, q] of [...this.m]) { if (this.px + px <= this.max) break; if (!q.ok || n < keep[0] || n >= keep[1]) this.drop(n); }
    if (this.px + px > this.max) { this.free(img); return false; }
    this.m.set(f, { key, px, img, ok: true }); this.px += px; return true;
  }
  drop(f: number): void { const q = this.m.get(f); if (!q) return; this.m.delete(f); this.px -= q.px; this.free(q.img); }
  clear(): void { for (const f of [...this.m.keys()]) this.drop(f); }
  /** いまの内容の鍵と比べる。合わないコマは使わない（元に戻したときにまた使えるよう、絵は残す） */
  check(keyOf: (f: number) => string): void { for (const [f, q] of this.m) q.ok = q.key === keyOf(f); }
  /** 使えるコマの区間 [a, b) */
  spans(): [number, number][] {
    const out: [number, number][] = [];
    for (const f of [...this.m.keys()].filter((n) => this.has(n)).sort((a, b) => a - b)) { const l = out[out.length - 1]; if (l && l[1] === f) l[1]++; else out.push([f, f + 1]); }
    return out;
  }
}
/** 覚える画素数の上限（1 画素 4 バイト）。メモリの少ない端末では減らす */
export function ramLimit(gb: number | undefined, phone: boolean): number { const g = gb || (phone ? 4 : 8); return (phone ? 200e6 : g >= 8 ? 1200e6 : g >= 4 ? 600e6 : 250e6) / 4; }
