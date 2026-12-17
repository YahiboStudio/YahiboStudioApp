/* 素材のファイルの種類（MIME）。
   iPhone・iPad の Safari は、種類のない（空や application/octet-stream の）ファイルを再生しないことがある
   （「この形式を再生する機能がありません」になる）。クラウドから取ったファイルや、プロジェクトファイルから
   取り出したファイルは種類が空のことがあるので、拡張子から付け直す */
const MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg',
  opus: 'audio/ogg', flac: 'audio/flac', aif: 'audio/aiff', aiff: 'audio/aiff', caf: 'audio/x-caf', weba: 'audio/webm',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
};
export function mimeFor(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name || '');
  return (m && MIME[m[1].toLowerCase()]) || '';
}
/* 種類が分かっていないときだけ、拡張子からの種類を付けた File にする。
   MOV（video/quicktime）は video/mp4 にする：iPhone・iPad の Safari は、video/quicktime のファイルを
   ブラウザの中から（blob: で）再生できないことがあるが、中身は MP4 と同じ形なので video/mp4 なら再生できる */
export function typed(b: Blob, name: string): Blob {
  const t = b.type || '';
  if (/^(video|audio|image)\//.test(t) && t !== 'video/quicktime') return b;
  const g = mimeFor(name);
  if (!g) return b;
  return new File([b], name || 'media', { type: g });
}

/* 動画の中の形式を見分ける（MP4・MOV の moov の中の stsd を読む）。
   'dv'：Dolby Vision の HDR（iPhone 12 から、カメラが最初から HDR で撮る）。'hev1'：Safari が再生しない作りの HEVC。
   'hevc'：ふつうの HEVC。'avc'：H.264。分からなければ ''。
   iPhone・iPad の Safari は、ブラウザの中から Dolby Vision・hev1 の動画を再生できないことがあるので、案内に使う */
export function codecIn(bytes: Uint8Array): string {
  const has = (s: string) => {
    const a = s.charCodeAt(0), b = s.charCodeAt(1), c = s.charCodeAt(2), d = s.charCodeAt(3);
    for (let i = 0; i + 3 < bytes.length; i++) if (bytes[i] === a && bytes[i + 1] === b && bytes[i + 2] === c && bytes[i + 3] === d) return true;
    return false;
  };
  if (has('dvh1') || has('dvhe') || has('dvcC') || has('dvvC')) return 'dv';
  if (has('hev1')) return 'hev1';
  if (has('hvc1')) return 'hevc';
  if (has('avc1')) return 'avc';
  return '';
}
export async function videoCodec(b: Blob): Promise<string> {
  try {
    /* 一番上の箱を順に見て moov を探す（MOV は moov がファイルの最後にあることが多い） */
    let at = 0;
    for (let n = 0; n < 64 && at + 8 <= b.size; n++) {
      const h = new DataView(await b.slice(at, at + 16).arrayBuffer());
      let size = h.getUint32(0);
      const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
      if (size === 1 && h.byteLength >= 16) size = Number(h.getBigUint64(8));
      else if (size === 0) size = b.size - at;
      if (size < 8) break;
      if (type === 'moov') return codecIn(new Uint8Array(await b.slice(at, at + Math.min(size, 32 * 1024 * 1024)).arrayBuffer()));
      at += size;
    }
  } catch (e) { /* 読めなければ分からない */ }
  return '';
}
