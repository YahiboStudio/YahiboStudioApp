// コンテストの規定（書き出し前のチェック・提出用のシーケンス）。画面には触らない。
// 鍵（k）と時間は Scenario Writer の CTS と同じ。片方を変えたら、もう片方も変える
export interface Contest { g: string; n: string; min: number; max: number; tv?: 1; /** 作品の前後に付けるもの */ lead?: 'tp' | 'bk' | 'si'; /** DVD にメニューを付けられない */ nomenu?: 1; /** 作品の最後に学校名のクレジットが要る */ cr?: 1; /** 決まっている映像の形式（MP4・H.264・1920×1080 以下・30fps 以下） */ mp4?: 1 }
const JH = 'NHK杯全国中学校放送コンテスト', HS = 'NHK杯全国高校放送コンテスト', SB = '全国高等学校総合文化祭（放送部門）', UN = 'NHK全国大学放送コンテスト', EX = 'そのほかの映像コンテスト';
export const CONTESTS: Record<string, Contest> = {
  jh43tv: { g: JH, n: 'N コン（中学校）テレビ番組', min: 300, max: 480, tv: 1, lead: 'tp', nomenu: 1 },
  jh43ra: { g: JH, n: 'N コン（中学校）ラジオ番組', min: 300, max: 420 },
  hs73rd: { g: HS, n: 'N コン（高校）ラジオドキュメント', min: 390, max: 420, lead: 'si' },
  hs73td: { g: HS, n: 'N コン（高校）テレビドキュメント', min: 450, max: 480, tv: 1, lead: 'tp', cr: 1, mp4: 1 },
  hs73rr: { g: HS, n: 'N コン（高校）創作ラジオドラマ', min: 0, max: 480, lead: 'si' },
  hs73tr: { g: HS, n: 'N コン（高校）創作テレビドラマ', min: 0, max: 480, tv: 1, lead: 'tp', cr: 1, mp4: 1 },
  sb50am: { g: SB, n: '総文祭 オーディオメッセージ', min: 0, max: 240 },
  sb50vm: { g: SB, n: '総文祭 ビデオメッセージ', min: 0, max: 270, tv: 1, lead: 'tp', mp4: 1 },
  un43ra: { g: UN, n: '大学放送コンテスト ラジオ番組', min: 0, max: 300 },
  un43tv: { g: UN, n: '大学放送コンテスト 映像番組', min: 0, max: 360, tv: 1, lead: 'bk', mp4: 1 },
  un43ac: { g: UN, n: '大学放送コンテスト 音声 CM', min: 0, max: 30 },
  un43vc: { g: UN, n: '大学放送コンテスト 映像 CM', min: 0, max: 30, tv: 1, lead: 'bk', mp4: 1 },
  cj46hs: { g: EX, n: '「地方の時代」映像祭 高校生（中学生）', min: 0, max: 3600, tv: 1 },
  cj46ge: { g: EX, n: '「地方の時代」映像祭 市民・学生・自治体', min: 0, max: 3600, tv: 1 },
  ff06: { g: EX, n: 'FFC学生ドキュメンタリー映画祭', min: 0, max: 3600, tv: 1 },
  ck24st: { g: EX, n: '中映協映像コンテスト 学生部門', min: 0, max: 1800, tv: 1 },
  ck24pr: { g: EX, n: '中映協映像コンテスト 番組部門', min: 0, max: 5400, tv: 1 },
};
/** 前後に付けるもの：名前と秒 */
export const LEADS = { tp: { n: 'テストパターン', s: 5 }, bk: { n: '黒い画面', s: 5 }, si: { n: '無音', s: 2 } } as const;
export const hms = (t: number): string => { t = Math.max(0, Math.round(t)); const s = String(t % 60).padStart(2, '0'), m = Math.floor(t / 60); return m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ':' + s : m + ':' + s; };
export const limText = (c: Contest): string => (c.min ? hms(c.min) + '〜' + hms(c.max) : hms(c.max) + ' 以内');
/** 時間が規定に合わないとき、その説明。合っていれば '' */
export const lenProblem = (c: Contest, t: number): string => (t > c.max + 0.05 ? (t - c.max < 1 ? '1 秒未満' : hms(Math.ceil(t - c.max - 0.05))) + ' 超過' : t < c.min - 0.05 ? hms(Math.ceil(c.min - t)) + ' 不足' : '');
export interface XSet { audio: boolean; tile: string; codec: string; w: number; h: number; fps: number }
/** 書き出しの設定が規定に合わないところ */
export function fmtProblems(c: Contest, x: XSet): string[] {
  const o: string[] = [];
  if (!c.tv) { if (!x.audio && x.tile !== 'dvd' && x.tile !== 'iso') o.push('音声だけの形式（MP3 など）にしてください'); return o; }
  if (x.audio) return ['映像の形式（MP4 など）にしてください'];
  if (!c.mp4) return o;
  if (x.tile !== 'mp4' || !/H\.?264|AVC/i.test(x.codec)) o.push('MP4（H.264）にしてください');
  if (x.w > 1920 || x.h > 1080) o.push('1920×1080 以下にしてください');
  if (x.fps > 30.01) o.push('フレームレートを 30 fps 以下にしてください');
  return o;
}
