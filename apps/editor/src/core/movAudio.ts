/* MP4・MOV の動画から、音（AAC）だけを取り出して ADTS にする。
   ブラウザ版は音をあらかじめデコードして鳴らす（ui/audioBuf.ts）が、動画のファイルをまるごと読むと大きすぎて
   iPhone・iPad では読めず（150MB まで）、audio 要素で鳴らすことになって音がとびとびになる。
   音の部分だけなら 1 分で 2MB ほどなので、ファイルの中の目次（moov）から音の場所を調べて、そこだけ読む */

type Box = { type: string; at: number; end: number; body: number };

function boxes(d: DataView, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = d.getUint32(at), body = at + 8;
    const type = String.fromCharCode(d.getUint8(at + 4), d.getUint8(at + 5), d.getUint8(at + 6), d.getUint8(at + 7));
    if (size === 1) { size = Number(d.getBigUint64(at + 8)); body = at + 16; } else if (size === 0) size = to - at;
    if (size < 8 || at + size > to) break;
    out.push({ type, at, end: at + size, body });
    at += size;
  }
  return out;
}
function child(d: DataView, b: Box | undefined, type: string): Box | undefined {
  return b ? boxes(d, b.body, b.end).find((x) => x.type === type) : undefined;
}
function path(d: DataView, b: Box | undefined, ...types: string[]): Box | undefined {
  for (const t of types) b = child(d, b, t);
  return b;
}

/* AudioSpecificConfig（esds の中）を探す */
function ascOf(d: DataView, from: number, to: number): [number, number, number] | null {
  for (let i = from; i + 4 < to; i++) {
    if (d.getUint8(i) !== 0x65 || d.getUint8(i + 1) !== 0x73 || d.getUint8(i + 2) !== 0x64 || d.getUint8(i + 3) !== 0x73) continue; // 'esds'
    let p = i + 8; // 'esds' + version・flags
    const len = () => { let n = 0; for (let k = 0; k < 4; k++) { const c = d.getUint8(p++); n = (n << 7) | (c & 0x7f); if (!(c & 0x80)) break; } return n; };
    if (d.getUint8(p++) !== 0x03) return null;
    len(); p += 2; const fl = d.getUint8(p++);
    if (fl & 0x80) p += 2;
    if (fl & 0x40) p += 1 + d.getUint8(p);
    if (fl & 0x20) p += 2;
    if (d.getUint8(p++) !== 0x04) return null;
    len(); p += 13;
    if (d.getUint8(p++) !== 0x05) return null;
    len();
    const b0 = d.getUint8(p), b1 = d.getUint8(p + 1);
    const obj = b0 >> 3, fi = ((b0 & 7) << 1) | (b1 >> 7), ch = (b1 >> 3) & 15;
    return [obj, fi, ch];
  }
  return null;
}

/* skip：頭で捨てる秒数（エンコーダーの前置きの分。edts の elst に書いてある。動画と音を合わせるため） */
export type AudioTrack = { obj: number; fi: number; ch: number; skip: number; chunks: { off: number; sizes: number[] }[] };

/** moov の中身（バイト列）から、AAC の音のトラックの場所を調べる。なければ null */
export function audioTrackOf(moov: Uint8Array): AudioTrack | null {
  const d = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const top = boxes(d, 0, moov.byteLength)[0];
  if (!top || top.type !== 'moov') return null;
  for (const trak of boxes(d, top.body, top.end).filter((x) => x.type === 'trak')) {
    const mdia = child(d, trak, 'mdia'), hdlr = child(d, mdia, 'hdlr');
    if (!hdlr || String.fromCharCode(d.getUint8(hdlr.body + 8), d.getUint8(hdlr.body + 9), d.getUint8(hdlr.body + 10), d.getUint8(hdlr.body + 11)) !== 'soun') continue;
    const stbl = path(d, mdia, 'minf', 'stbl'), stsd = child(d, stbl, 'stsd');
    if (!stbl || !stsd) continue;
    const entry = stsd.body + 8;
    const fmt = String.fromCharCode(d.getUint8(entry + 4), d.getUint8(entry + 5), d.getUint8(entry + 6), d.getUint8(entry + 7));
    if (fmt !== 'mp4a') continue;
    const asc = ascOf(d, entry, stsd.end);
    if (!asc || asc[0] < 1 || asc[0] > 4 || asc[1] > 12 || asc[2] < 1 || asc[2] > 7) continue;
    const stsz = child(d, stbl, 'stsz'), stsc = child(d, stbl, 'stsc'), stco = child(d, stbl, 'stco'), co64 = child(d, stbl, 'co64');
    if (!stsz || !stsc || !(stco || co64)) continue;
    const fixed = d.getUint32(stsz.body + 4), n = d.getUint32(stsz.body + 8);
    const size = (i: number) => fixed || d.getUint32(stsz.body + 12 + i * 4);
    const co = (stco || co64)!, nc = d.getUint32(co.body + 4);
    const off = (i: number) => (co64 ? Number(d.getBigUint64(co.body + 8 + i * 8)) : d.getUint32(co.body + 8 + i * 4));
    const ns = d.getUint32(stsc.body + 4), ent: [number, number][] = [];
    for (let i = 0; i < ns; i++) ent.push([d.getUint32(stsc.body + 8 + i * 12), d.getUint32(stsc.body + 12 + i * 12)]);
    const chunks: AudioTrack['chunks'] = [];
    let s = 0;
    for (let c = 0; c < nc && s < n; c++) {
      let per = 0;
      for (const [first, k] of ent) if (first <= c + 1) per = k;
      const sizes: number[] = [];
      for (let j = 0; j < per && s < n; j++) sizes.push(size(s++));
      chunks.push({ off: off(c), sizes });
    }
    let skip = 0;
    const mdhd = child(d, mdia, 'mdhd'), elst = path(d, trak, 'edts', 'elst');
    if (mdhd && elst) {
      const v = d.getUint8(mdhd.body), ts = d.getUint32(mdhd.body + (v === 1 ? 20 : 12));
      const ev = d.getUint8(elst.body), cnt = d.getUint32(elst.body + 4);
      for (let i = 0; i < cnt; i++) {
        const e = elst.body + 8 + i * (ev === 1 ? 20 : 12);
        const mt = ev === 1 ? Number(d.getBigInt64(e + 8)) : d.getInt32(e + 4);
        if (mt >= 0) { if (ts) skip = mt / ts; break; }
      }
    }
    return { obj: asc[0], fi: asc[1], ch: asc[2], skip, chunks };
  }
  return null;
}

/** AAC の 1 つ分に ADTS の頭（7 バイト）を付ける */
export function adtsHead(obj: number, fi: number, ch: number, len: number): Uint8Array {
  const L = len + 7;
  return new Uint8Array([0xff, 0xf1, ((obj - 1) << 6) | (fi << 2) | (ch >> 2), ((ch & 3) << 6) | (L >> 11), (L >> 3) & 0xff, ((L & 7) << 5) | 0x1f, 0xfc]);
}

/** 動画のファイルから、音を ADTS（.aac）にして返す（skip は頭で捨てる秒数）。取り出せなければ null */
export async function adtsFromVideo(b: Blob): Promise<{ data: Uint8Array; skip: number } | null> {
  try {
    let at = 0, moov: Uint8Array | null = null;
    for (let i = 0; i < 64 && at + 8 <= b.size; i++) {
      const h = new DataView(await b.slice(at, at + 16).arrayBuffer());
      let size = h.getUint32(0);
      const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
      if (size === 1 && h.byteLength >= 16) size = Number(h.getBigUint64(8)); else if (size === 0) size = b.size - at;
      if (size < 8) break;
      if (type === 'moov') { if (size > 64 * 1024 * 1024) return null; moov = new Uint8Array(await b.slice(at, at + size).arrayBuffer()); break; }
      at += size;
    }
    if (!moov) return null;
    const t = audioTrackOf(moov);
    if (!t || !t.chunks.length) return null;
    let total = 0;
    for (const c of t.chunks) for (const s of c.sizes) total += s + 7;
    const out = new Uint8Array(total);
    let p = 0;
    for (const c of t.chunks) {
      const len = c.sizes.reduce((a, x) => a + x, 0);
      const data = new Uint8Array(await b.slice(c.off, c.off + len).arrayBuffer());
      if (data.length < len) return null;
      let q = 0;
      for (const s of c.sizes) { out.set(adtsHead(t.obj, t.fi, t.ch, s), p); p += 7; out.set(data.subarray(q, q + s), p); p += s; q += s; }
    }
    return { data: out, skip: t.skip };
  } catch (e) {
    return null;
  }
}
