/** DVD（ISO）の書き出し：長さから映像のビットレートを決める。crates/matsuko-core/src/dvd/mod.rs の video_bitrate と同じ計算 */

/** 片面 1 層（DVD-R）に入るバイト数 */
export const DVD_BYTES = 2_298_496 * 2048;
export const DVD_AUDIO = 224_000;
const V_MAX = 7_500_000, V_MIN = 2_500_000;

/** 映像のビットレート（bps）。長すぎて入らないときは null */
export function dvdBitrate(seconds: number): number | null {
  if (seconds <= 0) return V_MAX;
  const v = (DVD_BYTES * 8 * 0.94) / seconds - DVD_AUDIO;
  return v >= V_MIN ? Math.min(Math.floor(v), V_MAX) : null;
}
