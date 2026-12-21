// @ts-nocheck
// ブラウザ版：プロジェクトに入れる素材の長さ・大きさ・サムネイル・波形を調べる（Matsuko Editor の importWeb.ts と同じ形の値を作る）
import { WaveformBuilder } from '../core/waveform';

function thumbOf(src, w, hh) {
  try {
    const c = document.createElement('canvas'); c.width = 160; c.height = 90;
    const x = c.getContext('2d'), s = Math.min(160 / w, 90 / hh);
    x.fillStyle = '#000'; x.fillRect(0, 0, 160, 90); x.drawImage(src, (160 - w * s) / 2, (90 - hh * s) / 2, w * s, hh * s);
    return c.toDataURL('image/jpeg', 0.72);
  } catch (e) { return ''; }
}
function decode(blob) {
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!AC || blob.size > 150e6) return Promise.reject(new Error('skip'));
  return blob.arrayBuffer().then((buf) => { const ac = new AC(1, 22050, 22050); return new Promise((ok, no) => { const p = ac.decodeAudioData(buf, ok, no); if (p && p.then) p.then(ok, no); }); });
}
function waves(ab) {
  const nc = Math.min(2, ab.numberOfChannels), chs = [];
  for (let c = 0; c < nc; c++) chs.push(ab.getChannelData(c));
  const wb = new WaveformBuilder(ab.duration, ab.sampleRate, nc); wb.push(chs);
  const N = Math.min(12000, Math.max(50, Math.round(ab.duration * 10))), step = Math.floor(chs[0].length / N), pk = [];
  let mx = 0;
  for (let i = 0; i < N; i++) { let v = 0; for (let j = i * step; j < (i + 1) * step; j += 4) for (let c = 0; c < nc; c++) { const a = Math.abs(chs[c][j]); if (a > v) v = a; } pk.push(v); if (v > mx) mx = v; }
  return { wf: wb.finish(), peaks: pk.map((v) => Math.round((v / (mx || 1)) * 1000) / 1000) };
}
function wait(el, ev, ms) {
  return new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('読み込めませんでした')), ms);
    el.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true });
    el.addEventListener('error', () => { clearTimeout(t); no(new Error('このブラウザで再生できない形式です')); }, { once: true });
  });
}

/** kind：映像・音声・画像。{ d, res, thumb, noAudio, wf, peaks } */
export async function probeWeb(blob, kind) {
  const url = URL.createObjectURL(blob);
  try {
    if (kind === '画像') {
      const im = new Image(), p = wait(im, 'load', 20000); im.src = url; await p;
      return { d: 0, res: im.naturalWidth + '×' + im.naturalHeight, thumb: thumbOf(im, im.naturalWidth, im.naturalHeight) };
    }
    if (kind === '音声') {
      try { const ab = await decode(blob); return Object.assign({ d: ab.duration, res: '音声' }, waves(ab)); } catch (e) { /* 大きい・デコードできない：長さだけ調べる */ }
      const a = document.createElement('audio'); a.preload = 'metadata'; const p = wait(a, 'loadedmetadata', 20000); a.src = url; a.load(); await p;
      if (!(isFinite(a.duration) && a.duration > 0)) throw new Error('長さを読めませんでした');
      return { d: a.duration, res: '音声' };
    }
    const v = document.createElement('video'); v.preload = 'auto'; v.muted = true; v.playsInline = true;
    const p = wait(v, 'loadedmetadata', 20000); v.src = url; v.load(); await p;
    if (!v.videoWidth) throw new Error('このブラウザで再生できない形式です');
    const o = { d: isFinite(v.duration) ? v.duration : 0, res: v.videoWidth + '×' + v.videoHeight, thumb: '' };
    try { const s = wait(v, 'seeked', 10000); v.currentTime = Math.min(1, o.d / 3); await s; o.thumb = thumbOf(v, v.videoWidth, v.videoHeight); } catch (e) { /* サムネイルなし */ }
    /* 音声が「ない」と決めるのは、確かなときだけ（importWeb.ts の peaksOf と同じ） */
    const tracks = v.audioTracks ? v.audioTracks.length : null, dec = v.webkitAudioDecodedByteCount;
    try { Object.assign(o, waves(await decode(blob))); } catch (e) { if (e.message !== 'skip' && (tracks === 0 || (tracks == null && !dec))) o.noAudio = true; }
    v.removeAttribute('src'); v.load();
    return o;
  } finally { URL.revokeObjectURL(url); }
}
