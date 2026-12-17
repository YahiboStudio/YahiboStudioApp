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
