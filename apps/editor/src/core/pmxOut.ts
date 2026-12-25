// PMX の書き出し（段階 E3）：読み取ったモデル p に編集（core/modelEdit.ts）を当て、PMX 2.0／2.1 の並びにする。
//   p は three-mmd が読んだ形（Z を裏返し、三角形の向きを入れ替えたもの）。書く前に flipPmx で、ファイルの向きに戻す。
//   変えていない値はそのまま書くので、何も編集していない PMX は、もとのファイルと同じバイト列になる。
//   PMX に入れられないもの：揺れの重さ（全体の重力しかない）、手で動かすときの範囲（アプリの中だけの設定）
import { boneEd, colOff, drawOrder, editOf, editedKeys, exEnc, mixOf, mixes, newCols } from './modelEdit';

type Any = any;
const F = { both: 1, ground: 2, cast: 4, take: 8, edge: 16 };

/** ファイルの向き ⇔ 画面の向き（2 回行うと、もとに戻る） */
export function flipPmx(p: Any): void {
  const z = (v: number[]) => { v[2] = -v[2]; };
  p.vertices.forEach((v: Any) => { z(v.position); z(v.normal); if (v.weightType === 3) { const s = v.boneWeight.boneWeights; z(s.c); z(s.r0); z(s.r1); } });
  for (let i = 0; i + 2 < p.indices.length; i += 3) { const t = p.indices[i + 1]; p.indices[i + 1] = p.indices[i + 2]; p.indices[i + 2] = t; }
  p.bones.forEach((b: Any) => {
    z(b.position); if (b.axisLimit) { b.axisLimit[0] = -b.axisLimit[0]; b.axisLimit[1] = -b.axisLimit[1]; }
    ((b.ik && b.ik.links) || []).forEach((l: Any) => { const q = l.limitation; if (q) [0, 1].forEach((i) => { const a = q.minimumAngle[i]; q.minimumAngle[i] = -q.maximumAngle[i]; q.maximumAngle[i] = -a; }); });
  });
  p.morphs.forEach((m: Any) => { if (m.type === 1) for (let i = 2; i < m.positions.length; i += 3) m.positions[i] = -m.positions[i]; });
  p.rigidBodies.forEach((b: Any) => { z(b.shapePosition); b.shapeRotation[0] = -b.shapeRotation[0]; b.shapeRotation[1] = -b.shapeRotation[1]; });
  p.joints.forEach((j: Any) => { z(j.position); j.rotation[0] = -j.rotation[0]; j.rotation[1] = -j.rotation[1]; });
}

const lin = (x: number) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)), srgb = (x: number) => (x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lim = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/* ---------- 材質 ---------- */
export interface OutPics { pic: (id: string) => string; toon: (k: string) => string }
function materials(p: Any, m: Any, o: OutPics): void {
  const tex = (n: string) => { const i = p.textures.indexOf(n); return i >= 0 ? i : p.textures.push(n) - 1; }, gone = new Set<number>();
  p.materials.forEach((a: Any, i: number) => {
    const e = editOf(m, i); if (!e) return;
    if (e.mtN) a.name = e.mtN;
    if (e.mtC) { const T = rgb(e.mtC); T.forEach((t, n) => { const d = a.diffuse[n], s = a.ambient[n], w = Math.min(1, Math.max(0, d * 0.6 + s)); if (w > 1e-4) { const k = t / (d * 0.6 + s); a.diffuse[n] = Math.min(1, d * k); } else a.diffuse[n] = Math.min(1, t); a.ambient[n] = t - a.diffuse[n] * 0.6; if (a.ambient[n] < 0) { a.ambient[n] = 0; a.diffuse[n] = t / 0.6; } }); }
    if (e.mtG != null) { const s = a.specular.map(lin), s0 = Math.max(...s), s1 = +e.mtG / 100; a.specular = s0 > 0.004 ? s.map((x: number) => srgb((x * s1) / s0)) : [0, 0, 0].map(() => srgb(s1)); if (a.shininess < 1) a.shininess = 20; }
    if (e.mtO != null) { a.edgeColor[3] *= lim(+e.mtO / 100); a.diffuse[3] = lim(a.diffuse[3] + (+e.mtO - Math.round(a.diffuse[3] * 100)) / 100); }
    if (e.mtD != null) a.flag = +e.mtD ? a.flag | F.both : a.flag & ~F.both;
    if (e.mtL != null) { if (+e.mtL) { a.flag |= F.edge; if (!(a.edgeSize > 0)) a.edgeSize = 0.9; if (!(a.edgeColor[3] > 0)) a.edgeColor[3] = 1; } else a.flag &= ~F.edge; }
    if (e.mtLC) rgb(e.mtLC).forEach((x, n) => { a.edgeColor[n] = x; }); if (e.mtLW != null) a.edgeSize *= +e.mtLW / 100;
    if (e.mtI) { const n = e.mtI === '-' ? '' : o.pic(e.mtI); if (e.mtI === '-') a.textureIndex = -1; else if (n) a.textureIndex = tex(n); }
    if (e.mtT) { const n = o.toon(e.mtT); if (n) { a.isSharedToonTexture = false; a.toonTextureIndex = tex(n); } }
    if (+e.mtH) { gone.add(i); a.diffuse[3] = 0; a.flag &= ~(F.edge | F.ground | F.cast | F.take); }
  });
  /* 非表示の材質は、表情でも表示しない */
  if (gone.size) p.morphs.forEach((x: Any) => { if (x.type === 8) x.elements = x.elements.filter((q: Any) => !gone.has(q.index)); });
  const ord = drawOrder(m, p.materials.length); if (!ord) return;
  const to: number[] = [], at: number[] = []; let n = 0; p.materials.forEach((a: Any) => { at.push(n); n += a.indexCount; }); ord.forEach((i, k) => { to[i] = k; });
  const I = p.indices.slice(), M = p.materials.slice(); n = 0; ord.forEach((i, k) => { p.materials[k] = M[i]; p.indices.set(I.subarray(at[i], at[i] + M[i].indexCount), n); n += M[i].indexCount; });
  p.morphs.forEach((x: Any) => { if (x.type === 8) x.elements.forEach((q: Any) => { if (to[q.index] != null) q.index = to[q.index]; }); }); p.softBodies.forEach((s: Any) => { if (to[s.materialIndex] != null) s.materialIndex = to[s.materialIndex]; });
}

/* ---------- 表情 ---------- */
const turn = (q: number[], s: number): number[] => { const a = Math.acos(lim(q[3], -1, 1)), k = Math.sin(a); if (k < 1e-6) return s ? q : [0, 0, 0, 1]; const r = Math.sin(a * s) / k; return [q[0] * r, q[1] * r, q[2] * r, Math.cos(a * s)]; };
function strong(x: Any, s: number): void {
  const mul = (a: Float32Array) => { for (let i = 0; i < a.length; i++) a[i] *= s; };
  if (x.type === 0 || x.type === 9) mul(x.ratios); else if (x.type === 1) mul(x.positions); else if (x.type >= 3 && x.type <= 7) mul(x.offsets);
  else if (x.type === 2) { mul(x.positions); for (let i = 0; i < x.rotations.length; i += 4) { let q = Array.from(x.rotations.subarray(i, i + 4) as Float32Array); if (q[3] < 0) q = q.map((v) => -v); x.rotations.set(turn(q, s), i); } }
  else if (x.type === 8) x.elements.forEach((e: Any) => { Object.keys(e).forEach((k) => { if (k === 'index' || k === 'type') return; const f = e.type === 1 ? (v: number) => v * s : (v: number) => 1 + (v - 1) * s; e[k] = Array.isArray(e[k]) ? e[k].map(f) : f(e[k]); }); });
}
function morphs(p: Any, m: Any): void {
  const L = p.morphs, at: Record<string, number> = {}, was = L.map((x: Any) => x.name); L.forEach((x: Any, i: number) => { if (at[x.name] == null) at[x.name] = i; });
  const S: Record<number, number> = {}; Object.keys(at).forEach((n) => { const e = m['mx_' + exEnc(n)]; if (e && e.mxS != null) S[at[n]] = lim(+e.mxS / 100, 0, 2); });
  /* 強さを変えた表情を、ほかのグループが使っているときは、グループの側の見た目が変わらないようにする */
  const keep: Record<number, number> = {};
  L.slice().forEach((x: Any) => { if (x.type !== 0 && x.type !== 9) return; for (let i = 0; i < x.indices.length; i++) { const j = x.indices[i], s = S[j]; if (s == null || !L[j] || L[j] === x) continue; if (s > 0) { x.ratios[i] /= s; continue; }
    if (keep[j] == null) { const c = clone(L[j]); c.name += '_元'; c.category = 0; keep[j] = L.push(c) - 1; } x.indices[i] = keep[j]; } });
  Object.keys(S).forEach((j) => strong(L[+j], S[+j]));
  Object.keys(at).forEach((n) => { const e = m['mx_' + exEnc(n)]; if (e && e.mxN) L[at[n]].name = e.mxN; });
  /* 組み合わせて作った表情は、グループの表情にする（グループの中のグループは使えないので、ほどいて入れる） */
  const add: number[] = [];
  mixes(m).forEach((k) => {
    const q = mixOf(m, k), W: Record<number, number> = {}, put = (i: number, r: number) => { if (r && L[i]) W[i] = (W[i] || 0) + r; };
    Object.keys(q.mnW || {}).forEach((n) => { const i = was.indexOf(n), r = +q.mnW[n] / 100; if (i < 0 || !r) return; if (L[i].type === 0) L[i].indices.forEach((j: number, u: number) => put(j, L[i].ratios[u] * r)); else put(i, r); });
    const ids = Object.keys(W).map(Number); if (!ids.length) return;
    add.push(L.push({ name: q.mnN || '新しい表情', englishName: '', category: 4, type: 0, indices: Int32Array.from(ids), ratios: Float32Array.from(ids, (i) => W[i]) }) - 1);
  });
  if (add.length) { let f = p.displayFrames.find((x: Any) => x.name === '表情') || p.displayFrames.find((x: Any) => x.isSpecialFrame && x.frames.some((y: Any) => y.type === 1)); if (!f) p.displayFrames.push((f = { name: '表情', englishName: 'Exp', isSpecialFrame: true, frames: [] })); add.forEach((i) => f.frames.push({ type: 1, index: i })); }
}
const clone = (x: Any): Any => (ArrayBuffer.isView(x) ? (x as Any).slice() : Array.isArray(x) ? x.map(clone) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).map((k) => [k, clone(x[k])])) : x);

/* ---------- ボーン・揺れ ---------- */
const nk = (s: string) => s.normalize('NFKC');
/** MMD の動きは、ボーンの名前で付く。人型に割り当てたボーンには、MMD の標準の名前を付ける */
function names(p: Any, m: Any, hum: Record<string, number>, now: Record<string, number>, std: Record<string, string>): void {
  const B = p.bones, role: Record<number, string> = {}; Object.keys(now).forEach((r) => { if (std[r]) role[now[r]] = std[r]; });
  const used = new Set(B.map((b: Any) => b.name)), free = (n: string) => { let s = n; for (let i = 2; used.has(s); i++) s = n + i; used.add(s); return s; };
  const lost = new Set(Object.keys(hum).filter((r) => now[r] !== hum[r]).map((r) => hum[r]));
  B.forEach((b: Any, i: number) => { const e = boneEd(m, i).mbN; if (role[i] || (!e && !lost.has(i))) return; const n = e || b.name + '_元'; if (n !== b.name) { used.delete(b.name); b.name = free(n); } });
  Object.keys(role).forEach((k) => { const b = B[+k]; if (nk(b.name) !== nk(role[+k])) b.name = role[+k]; });
}
/** 親を変えると、親より先に計算されるボーンが出るので、計算の順番を上げる */
function layers(p: Any): void {
  const B = p.bones; for (let n = 0, on = true; on && n < B.length; n++) { on = false; B.forEach((b: Any, i: number) => { const q = B[b.parentBoneIndex]; if (!q) return; const need = q.transformOrder + (b.parentBoneIndex > i ? 1 : 0); if (b.transformOrder < need) { b.transformOrder = need; on = true; } }); }
}
const step = (d: number) => 1 - Math.pow(1 - Math.min(d, 0.99999), 1 / 60), back = (g: number) => (g >= 1 ? 0.99999 : Math.min(0.99999, 1 - Math.pow(1 - g, 60)));
/** 揺れ：剛体とジョイントの値に直す（画面の揺れも、この値から計算している） */
function sways(p: Any, m: Any, ch: Record<number, number>): void {
  const of = (i: number) => { for (let n = 0; i >= 0 && n < 400; i = p.bones[i] ? p.bones[i].parentBoneIndex : -1, n++) if (ch[i] != null) return ch[i]; return -1; }, E: Any[] = p.rigidBodies.map((b: Any) => (b.physicsMode && b.boneIndex >= 0 ? m['ms_' + of(b.boneIndex)] || null : null));
  p.rigidBodies.forEach((b: Any, i: number) => {
    const e = E[i]; if (!e) return; if (+e.msO) { b.physicsMode = 0; return; }
    if (e.msD != null) { const k = +e.msD / 100; b.angularDamping = back(Math.min(0.9, step(b.angularDamping)) * k); b.linearDamping = back(step(b.linearDamping) * k); }
    if (e.msR != null) b.shapeSize = b.shapeSize.map((x: number) => (x * +e.msR) / 100);
  });
  p.joints.forEach((j: Any) => { const e = E[j.rigidbodyIndexB]; if (e && !+e.msO && e.msK != null) j.springRotation = j.springRotation.map((x: number) => (x * +e.msK) / 100); });
}

/** 体の当たり：動かない剛体の大きさと位置を変え、追加した当たりは剛体にする。H：モデルの高さ */
export function bodies(p: Any, m: Any, H: number): void {
  const R = p.rigidBodies, put = (b: Any, e: Any) => { const d = colOff(e, H); b.shapePosition = b.shapePosition.map((v: number, i: number) => v + d[i]); };
  R.forEach((b: Any, i: number) => {
    const e = m['mc_' + i]; if (!e) return; if (+e.mcO) { b.collisionMask = 0; return; } const r = e.mcR == null ? 1 : +e.mcR / 100, l = e.mcH == null ? 1 : +e.mcH / 100, s = b.shapeSize; put(b, e);
    if (b.shapeType === 1) { const k = s.indexOf(Math.max(...s)), o = Math.max(...s.filter((_: number, j: number) => j !== k)); b.shapeSize = s.map((v: number, j: number) => (j === k ? (v - o) * l + o * r : v * r)); } else b.shapeSize = [s[0] * r, s[1] * (b.shapeType === 2 ? l : 1), s[2]];
  });
  const add = newCols(m).filter((k) => p.bones[+m[k].mcB]); if (!add.length) return;
  /* どの揺れる剛体とも当たるグループを選ぶ */
  const dy = R.filter((b: Any) => b.physicsMode); let g = 0, best = -1; for (let i = 0; i < 16; i++) { const n = dy.filter((b: Any) => b.collisionMask & (1 << i)).length; if (n > best) { best = n; g = i; } }
  add.forEach((k, n) => { const e = m[k], len = Math.max(0, +e.mcL || 0) / 100 * H, b: Any = { name: '当たり' + (n + 1), englishName: '', boneIndex: +e.mcB, collisionGroup: g, collisionMask: 0xffff, shapeType: len ? 2 : 0, shapeSize: [(Math.max(0, e.mcV == null ? 4 : +e.mcV) / 100) * H, len, 0], shapePosition: p.bones[+e.mcB].position.slice(), shapeRotation: [0, 0, 0], mass: 1, linearDamping: 0.5, angularDamping: 0.5, repulsion: 0, friction: 0.5, physicsMode: 0 }; put(b, e); R.push(b); });
}

export interface OutOpt extends OutPics { hum: Record<string, number>; now: Record<string, number>; std: Record<string, string>; ch: Record<number, number>; H?: number }
/** 編集を p に当てる（ボーンの位置と親は、先に当ててあるもの）。p は画面の向きのまま */
export function applyToPmx(p: Any, m: Any, o: OutOpt): void {
  const K = editedKeys(m); morphs(p, m); materials(p, m, o); sways(p, m, o.ch); bodies(p, m, o.H || 1); names(p, m, o.hum, o.now, o.std); if (K.some((k) => /^mb_/.test(k) && m[k].mbP != null)) layers(p);
}
/** PMX に入らない変更（書き出す前に知らせる） */
export function notInPmx(m: Any): string[] {
  const K = editedKeys(m), r: string[] = []; if (K.some((k) => /^ms_/.test(k) && +m[k].msG)) r.push('揺れの重さ'); if (K.some((k) => /^mb_/.test(k) && +m[k].mbL)) r.push('ボーンの動かせる範囲'); return r;
}

/* ---------- 書き込み ---------- */
class Out {
  b = new Uint8Array(1 << 20); v = new DataView(this.b.buffer); n = 0;
  need(k: number) { if (this.n + k <= this.b.length) return; const c = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); c.set(this.b); this.b = c; this.v = new DataView(c.buffer); }
  u8(x: number) { this.need(1); this.b[this.n++] = x; }
  u16(x: number) { this.need(2); this.v.setUint16(this.n, x, true); this.n += 2; }
  i32(x: number) { this.need(4); this.v.setInt32(this.n, x, true); this.n += 4; }
  f(x: number) { this.need(4); this.v.setFloat32(this.n, x, true); this.n += 4; }
  fs(a: ArrayLike<number>) { for (let i = 0; i < a.length; i++) this.f(a[i]); }
  id(x: number, s: number) { this.need(4); if (s === 1) this.v.setUint8(this.n, x & 255); else if (s === 2) this.v.setUint16(this.n, x & 65535, true); else this.v.setInt32(this.n, x, true); this.n += s; }
}
/** p（画面の向き）を PMX のバイト列にする。p は、書いている間だけ裏返す */
export function writePmx(p: Any): Uint8Array<ArrayBuffer> {
  flipPmx(p); try { return write(p); } finally { flipPmx(p); }
}
function write(p: Any): Uint8Array<ArrayBuffer> {
  const o = new Out(), h = p.header, utf8 = h.encoding === 1, te = new TextEncoder(), S = p.softBodies || [];
  const size = (n: number, was: number, top: boolean) => Math.max(was === 1 || was === 2 || was === 4 ? was : 1, top ? (n <= 256 ? 1 : n <= 65536 ? 2 : 4) : n <= 128 ? 1 : n <= 32768 ? 2 : 4);
  const vs = size(p.vertices.length, h.vertexIndexSize, true), ts = size(p.textures.length, h.textureIndexSize, false), ms = size(p.materials.length, h.materialIndexSize, false), bs = size(p.bones.length, h.boneIndexSize, false), fs = size(p.morphs.length, h.morphIndexSize, false), rs = size(p.rigidBodies.length, h.rigidBodyIndexSize, false);
  const str = (s: string) => { s = s || ''; if (utf8) { const b = te.encode(s); o.i32(b.length); o.need(b.length); o.b.set(b, o.n); o.n += b.length; } else { o.i32(s.length * 2); for (let i = 0; i < s.length; i++) o.u16(s.charCodeAt(i)); } }, two = (x: Any) => { str(x.name); str(x.englishName); };
  [0x50, 0x4d, 0x58, 0x20].forEach((x) => o.u8(x)); o.f(h.version > 2.05 ? 2.1 : 2); o.u8(8); o.u8(utf8 ? 1 : 0); [h.additionalVec4Count || 0, vs, ts, ms, bs, fs, rs].forEach((x) => o.u8(x)); str(h.modelName); str(h.englishModelName); str(h.comment); str(h.englishComment);
  o.i32(p.vertices.length); p.vertices.forEach((v: Any) => {
    o.fs(v.position); o.fs(v.normal); o.fs(v.uv); v.additionalVec4.forEach((a: number[]) => o.fs(a)); o.u8(v.weightType); const w = v.boneWeight, I = w.boneIndices, W = w.boneWeights;
    if (typeof I === 'number') o.id(I, bs); else I.forEach((i: number) => o.id(i, bs)); if (typeof W === 'number') o.f(W); else if (Array.isArray(W)) o.fs(W); else if (W) { o.f(W.boneWeight0); o.fs(W.c); o.fs(W.r0); o.fs(W.r1); } o.f(v.edgeScale);
  });
  o.i32(p.indices.length); for (let i = 0; i < p.indices.length; i++) o.id(p.indices[i], vs);
  o.i32(p.textures.length); p.textures.forEach(str);
  o.i32(p.materials.length); p.materials.forEach((a: Any) => { two(a); o.fs(a.diffuse); o.fs(a.specular); o.f(a.shininess); o.fs(a.ambient); o.u8(a.flag); o.fs(a.edgeColor); o.f(a.edgeSize); o.id(a.textureIndex, ts); o.id(a.sphereTextureIndex, ts); o.u8(a.sphereTextureMode); const sh = a.isSharedToonTexture && a.toonTextureIndex >= 0; o.u8(sh ? 1 : 0); if (sh) o.u8(a.toonTextureIndex); else o.id(a.toonTextureIndex, ts); str(a.comment); o.i32(a.indexCount); });
  o.i32(p.bones.length); p.bones.forEach((b: Any) => {
    two(b); o.fs(b.position); o.id(b.parentBoneIndex, bs); o.i32(b.transformOrder); o.u16(b.flag); if (b.flag & 1) o.id(b.tailPosition, bs); else o.fs(b.tailPosition);
    if (b.flag & 0x300) { o.id(b.appendTransform.parentIndex, bs); o.f(b.appendTransform.ratio); } if (b.flag & 0x400) o.fs(b.axisLimit); if (b.flag & 0x800) { o.fs(b.localVector.x); o.fs(b.localVector.z); } if (b.flag & 0x2000) o.i32(b.externalParentTransform);
    if (b.flag & 0x20) { const k = b.ik; o.id(k.target, bs); o.i32(k.iteration); o.f(k.rotationConstraint); o.i32(k.links.length); k.links.forEach((l: Any) => { o.id(l.target, bs); o.u8(l.limitation ? 1 : 0); if (l.limitation) { o.fs(l.limitation.minimumAngle); o.fs(l.limitation.maximumAngle); } }); }
  });
  o.i32(p.morphs.length); p.morphs.forEach((x: Any) => {
    two(x); o.u8(x.category); o.u8(x.type); const t = x.type; if (t === 8) { o.i32(x.elements.length); x.elements.forEach((e: Any) => { o.id(e.index, ms); o.u8(e.type); o.fs(e.diffuse); o.fs(e.specular); o.f(e.shininess); o.fs(e.ambient); o.fs(e.edgeColor); o.f(e.edgeSize); o.fs(e.textureColor); o.fs(e.sphereTextureColor); o.fs(e.toonTextureColor); }); return; }
    o.i32(x.indices.length); const cut = (a: Float32Array, i: number, n: number) => { for (let j = 0; j < n; j++) o.f(a[i * n + j]); };
    for (let i = 0; i < x.indices.length; i++) { o.id(x.indices[i], t === 0 || t === 9 ? fs : t === 2 ? bs : t === 10 ? rs : vs); if (t === 0 || t === 9) o.f(x.ratios[i]); else if (t === 1) cut(x.positions, i, 3); else if (t === 2) { cut(x.positions, i, 3); cut(x.rotations, i, 4); } else if (t === 10) { o.u8(x.isLocals[i] ? 1 : 0); cut(x.velocities, i, 3); cut(x.torques, i, 3); } else cut(x.offsets, i, 4); }
  });
  o.i32(p.displayFrames.length); p.displayFrames.forEach((d: Any) => { two(d); o.u8(d.isSpecialFrame ? 1 : 0); o.i32(d.frames.length); d.frames.forEach((f: Any) => { o.u8(f.type); o.id(f.index, f.type === 0 ? bs : fs); }); });
  o.i32(p.rigidBodies.length); p.rigidBodies.forEach((b: Any) => { two(b); o.id(b.boneIndex, bs); o.u8(b.collisionGroup); o.u16(b.collisionMask); o.u8(b.shapeType); o.fs(b.shapeSize); o.fs(b.shapePosition); o.fs(b.shapeRotation); o.fs([b.mass, b.linearDamping, b.angularDamping, b.repulsion, b.friction]); o.u8(b.physicsMode); });
  o.i32(p.joints.length); p.joints.forEach((j: Any) => { two(j); o.u8(j.type); o.id(j.rigidbodyIndexA, rs); o.id(j.rigidbodyIndexB, rs); [j.position, j.rotation, j.positionMin, j.positionMax, j.rotationMin, j.rotationMax, j.springPosition, j.springRotation].forEach((v) => o.fs(v)); });
  if (h.version > 2.05) { o.i32(S.length); S.forEach((s: Any) => {
    two(s); o.u8(s.type); o.id(s.materialIndex, ms); o.u8(s.collisionGroup); o.u16(s.collisionMask); o.u8(s.flags); o.i32(s.bLinkDistance); o.i32(s.clusterCount); o.f(s.totalMass); o.f(s.collisionMargin); o.i32(s.aeroModel);
    const c = s.config, k = s.cluster, t = s.iteration, q = s.material; o.fs([c.vcf, c.dp, c.dg, c.lf, c.pr, c.vc, c.df, c.mt, c.chr, c.khr, c.shr, c.ahr, k.srhrCl, k.skhrCl, k.sshrCl, k.srSpltCl, k.skSpltCl, k.ssSpltCl]); [t.vIt, t.pIt, t.dIt, t.cIt, q.lst, q.ast, q.vst].forEach((x) => o.i32(x));
    o.i32(s.anchors.length); s.anchors.forEach((a: Any) => { o.id(a.rigidbodyIndex, rs); o.id(a.vertexIndex, vs); o.u8(a.isNearMode ? 1 : 0); }); o.i32(s.vertexPins.length); for (let i = 0; i < s.vertexPins.length; i++) o.id(s.vertexPins[i], vs);
  }); }
  return o.b.slice(0, o.n) as Uint8Array<ArrayBuffer>;
}
/** 影の付き方の絵（24 ビットの BMP。上が光の当たる所、下が影） */
export function toonBmp(k: string): Uint8Array<ArrayBuffer> {
  const n = 32, row = n * 3, b = new Uint8Array(54 + row * n), v = new DataView(b.buffer); b[0] = 0x42; b[1] = 0x4d; v.setUint32(2, b.length, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true); v.setInt32(18, n, true); v.setInt32(22, n, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * n, true);
  for (let y = 0; y < n; y++) { const u = y / (n - 1), t = k === 'none' ? 1 : k === 'hard' ? (u > 0.5 ? 1 : 0) : lim((u - 0.2) / 0.6), s = Math.round(178 + 77 * t); for (let x = 0; x < n; x++) { const i = 54 + y * row + x * 3; b[i] = s; b[i + 1] = Math.round(s - (1 - t) * 10); b[i + 2] = s; } }
  return b;
}
