/** 書き出しの形式ごとの大きさの見積もりと、作業に使う容量、DVD のチャプター */

const HD = 1920 * 1080 * 30;

/** 映像のビットレートの見積もり（bps）。ProRes・Motion JPEG は、画面の大きさとフレームレートで決まる */
export function videoBits(codec: string, w: number, h: number, fps: number, picked: number): number {
  const k = (w * h * fps) / HD;
  return codec === 'prores' ? 147e6 * k : codec === 'mjpeg' ? 60e6 * k : picked;
}

/** 音声のビットレート（bps）。無圧縮（16 bit・ステレオ）は、サンプリング周波数で決まる */
export function audioBits(codec: string, rate: number, picked: number): number {
  return codec === 'prores' || codec === 'mjpeg' || codec === 'pcm' ? rate * 32 : picked;
}

/** 書き出しの途中に使う容量（バイト）。混ぜた音・区間ごとの映像・出来上がり（DVD は、つないだ映像・DVD の映像・ISO） */
export function workBytes(seconds: number, v: number, a: number, dvd: number): number {
  return seconds * (48000 * 8 + (dvd ? v * 2 + a + dvd * 2 : (v + a) * 2) / 8);
}

export const CHAPS = ['マーカーの位置', '5 分ごと', 'なし'];
export interface Chapter {
  /** 書き出す範囲の先頭からの秒 */
  t: number;
  name: string;
  /** もとのマーカーの番号（先頭など、マーカーでなければ -1） */
  i: number;
}

/** DVD のチャプター。先頭は必ず 1 つ目。範囲の外と、前のチャプターや終わりから 1 秒以内のものは入れない（99 個まで） */
export function chapters(mode: string, marks: { t: number; name?: string }[], from: number, to: number): Chapter[] {
  const out: Chapter[] = [{ t: 0, name: '先頭', i: -1 }], len = to - from;
  const add = (t: number, name: string, i: number) => {
    if (t >= out[out.length - 1].t + 1 && t <= len - 1 && out.length < 99) out.push({ t, name, i });
  };
  if (mode === CHAPS[1]) for (let t = 300; t < len; t += 300) add(t, t / 60 + ' 分', -1);
  else if (mode !== CHAPS[2])
    marks.map((m, i) => ({ t: m.t - from, name: m.name || 'マーカー', i })).sort((x, y) => x.t - y.t).forEach((m) => {
      if (Math.abs(m.t) < 0.5 && out.length === 1) out[0] = { t: 0, name: m.name, i: m.i };
      else add(m.t, m.name, m.i);
    });
  return out;
}
