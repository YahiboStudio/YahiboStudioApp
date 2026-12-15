// Portal：チームで共有された Matsuko Editor のプロジェクト（docs/cloud-sync-plan.md の段階 4）
// と、チームの保存先にあるプロジェクト（docs/team-drive-plan.md の段階 3。prov が 'tm'）
export interface EdShare { pj: string; pjName: string; prov: 'od' | 'gd' | 'tm'; fid: string; name: string; drive?: string; ownerName: string; mine: boolean; editor: string; editorName: string; saved: number; at: number }
/** サーバーの edshares の tfiles（チームの保存先のファイル） */
export interface TeamFile { pj: string; pjName: string; fid: string; name: string; mt: number; lock: { user: string; host: string } | null }
/** チームの保存先のファイルを、チームで共有の一覧と同じ形にする */
export function fromTeam(t: TeamFile): EdShare {
  return { pj: t.pj, pjName: t.pjName, prov: 'tm', fid: t.fid, name: t.name, ownerName: '', mine: false, editor: t.lock ? 'lock' : '', editorName: t.lock ? t.lock.user : '', saved: t.mt, at: t.mt };
}
/** 一覧：チームで共有＋チームの保存先（新しい順） */
export function mergeShares(sh: EdShare[], tf: TeamFile[] | undefined): EdShare[] {
  return sh.concat((tf || []).map(fromTeam)).sort((a, b) => (b.saved || b.at) - (a.saved || a.at));
}
/** サムネイルの鍵（サーバーの edthumbs） */
export function shareKey(e: EdShare): string { return e.prov === 'tm' ? 'tm:' + e.pj + '.' + e.fid : e.prov + ':' + e.fid; }
/** チームで共有された Matsuko Editor のプロジェクト（段階 4）の 1 行の説明 */
export function shareMeta(e: EdShare): string {
  if (e.prov === 'tm') return (e.pjName || 'チーム') + '・' + (e.editor ? (e.editorName || 'メンバー') + ' が編集中' : 'チームの保存先');
  return (e.pjName || 'チーム') + '・' + (e.editor ? (e.editorName || 'メンバー') + ' が編集中' : e.mine ? '自分のファイル' : (e.ownerName || 'メンバー') + ' のファイル');
}
