// @ts-nocheck
/* ================================================================
   追加したエフェクトの一覧（名前・分類・設定・はじめの値）。画面（一覧・コントロール）、キーフレーム、書き出しは、すべてここを見る。
   DOM には触らない（テストから読むため）。
   id はそのまま掛ける順（fxOrder）の鍵。値の鍵は id で始まる。付いているかは id + 'On'。
   rows：['n', 鍵, 名前, [最小, 最大, 刻み, 単位, はじめの値, 小数の桁], 出す条件] 数値 ／ ['s', 鍵, 名前, [[値, 名前]...]] 選択 ／ ['c', 鍵, 名前, 色] ／ ['k', 鍵, 名前, 0|1, 説明, 出す条件] チェック
   kind：pix 画素ごとの式（core/fxPix.ts） ／ cus 決まった作り方（fxCustom.ts） ／ mot 動き（fxMotion.ts）
   for：pic 映像・画像だけ ／ tit テロップ・図形だけ ／ shp 図形だけ ／ txt 文字だけ（なければ両方）
   pth 図形のパスの加工（shapes.ts） ／ txp パスに沿う文字（textPath.ts）。more：欄に出ない値の鍵（ペンで描いたパスなど）
   ================================================================ */
var PCT = function (d, a, b) { return [a == null ? 0 : a, b == null ? 100 : b, 1, '%', d, 0]; };
var POS = [-50, 50, 0.5, '%', 0, 1], DEG = function (d) { return [-180, 180, 1, '°', d, 0]; };
var is = function (k, v) { return function (p) { return v.split('|').indexOf(String(p(k))) >= 0; }; };

export var FXN = [
  /* ---- 動き・複製 ---- */
  { id: 'zrp', name: 'リピーター', cat: '動き・複製', kind: 'mot', rows: [
    ['s', 'zrpT', '並べ方', [['line', '直線'], ['circle', '円形'], ['grid', '格子']]],
    ['n', 'zrpN', '個数', [1, 30, 1, '個', 5, 0]],
    ['n', 'zrpC', '列の数', [1, 30, 1, '列', 3, 0], is('zrpT', 'grid')],
    ['n', 'zrpX', '間隔 X', [-100, 100, 0.5, '%', 10, 1], is('zrpT', 'line|grid')],
    ['n', 'zrpY', '間隔 Y', [-100, 100, 0.5, '%', 0, 1], is('zrpT', 'line|grid')],
    ['n', 'zrpQ', '半径', [0, 100, 0.5, '%', 30, 1], is('zrpT', 'circle')],
    ['n', 'zrpA', '開始の角度', [-360, 360, 1, '°', 0, 0], is('zrpT', 'circle')],
    ['k', 'zrpF', '向き', 1, '円に沿って回す', is('zrpT', 'circle')],
    ['n', 'zrpR', '回転の差', DEG(0)],
    ['n', 'zrpS', '大きさの変化', [50, 150, 1, '%', 100, 0]],
    ['n', 'zrpO', '最後の不透明度', PCT(100)],
    ['n', 'zrpD', '動きの遅れ', [0, 2, 0.01, '秒', 0, 2]]] },
  { id: 'zec', name: '残像', cat: '動き・複製', kind: 'mot', rows: [
    ['n', 'zecN', '残像の数', [1, 20, 1, '個', 6, 0]],
    ['n', 'zecD', '間隔', [0.01, 2, 0.01, '秒', 0.05, 2]],
    ['n', 'zecO', '濃さ', PCT(60, 1)],
    ['s', 'zecB', '重ね方', [['back', '後ろに重ねる'], ['front', '手前に重ねる'], ['add', '加算'], ['screen', 'スクリーン'], ['lighten', '比較（明）'], ['darken', '比較（暗）']]],
    ['k', 'zecP', '映像', 0, '映像の中身も遅らせる']], init: { zecP: 1 } },
  /* コマ落とし（時間のエフェクト。srcFrames.ts・fxMotion.ts の bakeHold） */
  { id: 'zhd', name: 'コマ落とし', cat: '動き・複製', kind: 'mot', rows: [
    ['n', 'zhdF', 'フレームレート', [1, 30, 1, 'コマ/秒', 12, 0]],
    ['k', 'zhdM', '動き', 1, '動き・エフェクトにも適用']] },
  { id: 'zwg', name: 'ランダムな揺れ', cat: '動き・複製', kind: 'mot', rows: [
    ['n', 'zwgP', '位置の揺れ', [0, 300, 1, 'px', 12, 0]],
    ['n', 'zwgR', '回転の揺れ', [0, 90, 0.1, '°', 0.6, 1]],
    ['n', 'zwgS', '大きさの揺れ', [0, 50, 0.5, '%', 0, 1]],
    ['n', 'zwgF', '速さ', [0.1, 15, 0.1, '回/秒', 2, 1]],
    ['n', 'zwgE', 'パターン', [1, 99, 1, '', 1, 0]],
    ['k', 'zwgZ', '端', 0, '画面の端が見えないように拡大']] },
  { id: 'zld', name: '線を描く', cat: '動き・複製', kind: 'cus', for: 'tit', kf0: { zldE: [0, 100, 1.2] }, rows: [
    ['n', 'zldS', '始点', PCT(0)],
    ['n', 'zldE', '終点', PCT(100)],
    ['n', 'zldW', '線の太さ', [0.5, 60, 0.5, 'px', 5, 1]],
    ['c', 'zldC', '線の色', '#ffffff'],
    ['n', 'zldF', '塗りの不透明度', PCT(0)]] },
  { id: 'z3d', name: '3D 回転', cat: '動き・複製', kind: 'pix', init: { z3dY: 35 }, rows: [
    ['n', 'z3dX', '縦の回転', [-360, 360, 1, '°', 0, 0]],
    ['n', 'z3dY', '横の回転', [-360, 360, 1, '°', 0, 0]],
    ['n', 'z3dD', 'カメラの距離', [50, 400, 1, '%', 120, 0]]] },
  { id: 'zpt', name: 'パーティクル', cat: '動き・複製', kind: 'cus', moves: true, rows: [
    ['s', 'zptT', '種類', [['conf', '紙吹雪'], ['snow', '雪'], ['spark', '火花'], ['bub', '泡'], ['lite', '光の粒']]],
    ['n', 'zptN', '数', [1, 400, 1, '個', 100, 0]],
    ['n', 'zptS', '大きさ', [2, 100, 1, 'px', 14, 0]],
    ['n', 'zptV', '速さ', [10, 400, 1, '%', 100, 0]],
    ['n', 'zptW', '横の流れ', [-100, 100, 1, '%', 0, 0]],
    ['n', 'zptO', '不透明度', PCT(100)],
    ['c', 'zptC', '色', '#ffffff', is('zptT', 'snow|spark|bub|lite')],
    ['n', 'zptE', 'パターン', [1, 99, 1, '', 1, 0]]] },
  { id: 'zsl', name: '集中線・スピード線', cat: '動き・複製', kind: 'pix', for: 'pic', rows: [
    ['s', 'zslT', '種類', [['rad', '集中線'], ['line', 'スピード線']]],
    ['n', 'zslN', '本数', [10, 400, 1, '本', 160, 0]],
    ['n', 'zslW', '中央の空き', PCT(50)],
    ['n', 'zslB', '線の太さ', PCT(70, 1)],
    ['n', 'zslX', '中心 X', POS, is('zslT', 'rad')],
    ['n', 'zslY', '中心 Y', POS, is('zslT', 'rad')],
    ['n', 'zslA', '角度', DEG(0), is('zslT', 'line')],
    ['n', 'zslS', '切り替えの速さ', [0, 30, 1, '回/秒', 10, 0]],
    ['c', 'zslC', '色', '#000000']] },
  { id: 'zct', name: 'カウンター', cat: '動き・複製', kind: 'cus', for: 'tit', kf0: { zctP: [0, 100, 2] }, rows: [
    ['n', 'zctA', '開始の値', [-1000000, 1000000, 1, '', 0, 0]],
    ['n', 'zctP', '進み', PCT(100)]] },
  /* 絵は変えない。式・連動で読むための値（ヌルにも付けられる） */
  { id: 'zsr', name: 'スライダー', cat: '制御', kind: 'ctl', rows: [
    ['n', 'zsrV', '値', [-1000, 1000, 0.1, '', 0, 1]],
    ['t', 'zsrN', '名前', '']] },
  { id: 'zag', name: '角度', cat: '制御', kind: 'ctl', rows: [
    ['n', 'zagV', '角度', [-3600, 3600, 0.1, '°', 0, 1]],
    ['t', 'zagN', '名前', '']] },
  { id: 'zcx', name: 'チェックボックス', cat: '制御', kind: 'ctl', rows: [
    ['k', 'zcxV', '状態', 0, 'オン'],
    ['t', 'zcxN', '名前', '']] },
  { id: 'zau', name: '音に反応', cat: '動き・複製', kind: 'mot', rows: [
    ['s', 'zauT', '変えるもの', [['scale', '大きさ'], ['op', '不透明度'], ['y', '上下の位置'], ['rot', '回転']]],
    ['n', 'zauA', '量', [-200, 200, 1, '%', 30, 0]],
    ['n', 'zauG', '反応する音の大きさ', PCT(20)],
    ['n', 'zauR', '戻る速さ', [0.02, 1, 0.01, '秒', 0.15, 2]]] },
  { id: 'zmp', name: 'パスに沿って移動', cat: '動き・複製', kind: 'mot', kf0: { zmpV: [0, 100, 2] }, more: ['zmpP', 'zmpO'], rows: [
    ['n', 'zmpV', '進み', [-200, 300, 0.5, '%', 0, 1]],
    ['k', 'zmpR', '向き', 0, '進む向きに回転'],
    ['n', 'zmpA', '角度の補正', DEG(0), is('zmpR', '1')]] },
  { id: 'ztp', name: 'パスに沿う文字', cat: 'パス', kind: 'txp', for: 'txt', more: ['ztpP', 'ztpC'], rows: [
    ['s', 'ztpT', '形', [['arc', '円弧'], ['circle', '円'], ['wave', '波'], ['pen', '自由な形（ペン）']]],
    ['n', 'ztpB', '曲がり', PCT(40, -100), is('ztpT', 'arc')],
    ['n', 'ztpQ', '半径', [20, 1500, 1, 'px', 300, 0], is('ztpT', 'circle')],
    ['n', 'ztpW', '長さ', [100, 5000, 5, 'px', 1200, 0], is('ztpT', 'arc|wave')],
    ['n', 'ztpH', '波の高さ', [0, 500, 1, 'px', 80, 0], is('ztpT', 'wave')],
    ['n', 'ztpN', '波の数', [0.5, 10, 0.5, '', 1.5, 1], is('ztpT', 'wave')],
    ['s', 'ztpA', '揃え', [['center', '中央'], ['left', '始点'], ['right', '終点']]],
    ['n', 'ztpS', '位置', [-300, 300, 0.5, '%', 0, 1]],
    ['n', 'ztpG', '文字の間隔', [-100, 300, 0.5, 'px', 0, 1]],
    ['n', 'ztpD', 'パスからの距離', [-300, 300, 1, 'px', 0, 0]],
    ['k', 'ztpR', '側', 0, '反対側に配置'],
    ['k', 'ztpU', '向き', 0, '文字を立てたままにする']] },
  /* ---- テキストアニメーター（core/textAnim.ts・textAnimDraw.ts） ---- */
  { id: 'zta', name: 'テキストアニメーター', sn: '文字', cat: '文字', kind: 'ani', for: 'txt', moves: function (v) { return +v.ztaV !== 0 || +v.ztaW > 0 && +v.ztaZ > 0 || !!+v.ztaPN; },
    heads: { ztaU: '範囲', ztaPX: '変化させる値', ztaR: '順番と動き方', ztaW: 'ゆらぎ' }, rows: [
    ['s', 'ztaU', '単位', [['char', '文字'], ['word', '単語'], ['line', '行']]],
    ['s', 'ztaF', '範囲の形', [['up', '上へ傾斜'], ['dn', '下へ傾斜'], ['sq', '四角'], ['tri', '三角'], ['rnd', '円形'], ['smo', 'スムーズ']]],
    ['n', 'ztaS', '開始', [-100, 200, 0.5, '%', 0, 1]],
    ['n', 'ztaE', '終了', [-100, 200, 0.5, '%', 100, 1]],
    ['n', 'ztaO', 'オフセット', [-200, 200, 0.5, '%', 0, 1]],
    ['n', 'ztaA', '量', PCT(100, -100)],
    ['n', 'ztaM', '境界の滑らかさ', PCT(100), is('ztaF', 'sq')],
    ['n', 'ztaPX', '位置 X', [-2000, 2000, 1, 'px', 0, 0]],
    ['n', 'ztaPY', '位置 Y', [-1000, 1000, 1, 'px', 0, 0]],
    ['n', 'ztaPS', '拡大率 X', [0, 500, 1, '%', 100, 0]],
    ['n', 'ztaPT', '拡大率 Y', [0, 500, 1, '%', 100, 0]],
    ['n', 'ztaPR', '回転', [-1080, 1080, 1, '°', 0, 0]],
    ['n', 'ztaPK', '傾き', [-80, 80, 1, '°', 0, 0]],
    ['n', 'ztaPO', '不透明度', PCT(100)],
    ['n', 'ztaPB', 'ぼかし', [0, 100, 0.5, 'px', 0, 1]],
    ['n', 'ztaPG', '字間', [-200, 500, 1, 'px', 0, 0]],
    ['n', 'ztaPL', 'ふちの太さ', [0, 60, 0.5, 'px', 0, 1]],
    ['c', 'ztaPD', 'ふちの色', '#e0453a', function (p) { return +p('ztaPL') > 0; }],
    ['k', 'ztaPF', '色', 0, '文字の色を変更'],
    ['c', 'ztaPC', '文字の色', '#ffb020', is('ztaPF', '1')],
    ['k', 'ztaPN', '文字', 0, '別の文字に切り替える'],
    ['n', 'ztaPM', '切り替えの速さ', [1, 60, 1, '回/秒', 15, 0], is('ztaPN', '1')],
    ['s', 'ztaG', '基準点', [['char', '文字ごと'], ['word', '単語ごと'], ['line', '行ごと']]],
    ['n', 'ztaGY', '基準点の高さ', PCT(0, -200, 200)],
    ['s', 'ztaR', '順番', [['fwd', '前から'], ['rev', '後ろから'], ['center', '中央から'], ['edge', '両端から'], ['random', 'ランダム']]],
    ['s', 'ztaI', '動き方', [['n', '標準'], ['back', '行き過ぎて戻る'], ['ela', 'ばね'], ['bnc', '弾む']]],
    ['n', 'ztaL', '緩急（効きはじめ）', PCT(0, -100)],
    ['n', 'ztaH', '緩急（効ききるとき）', PCT(0, -100)],
    ['n', 'ztaV', 'くり返しの速さ', [-5, 5, 0.05, '回/秒', 0, 2]],
    ['n', 'ztaW', 'ゆらぎの量', PCT(0)],
    ['n', 'ztaZ', 'ゆらぎの速さ', [0, 15, 0.1, '回/秒', 2, 1]],
    ['n', 'ztaC', 'まとまり', PCT(0)],
    ['n', 'ztaQ', 'パターン', [1, 99, 1, '', 1, 0]]] },
  /* ---- 図形のパス ---- */
  { id: 'ztr', name: 'パスのトリミング', cat: 'パス', kind: 'pth', for: 'shp', kf0: { ztrE: [0, 100, 1.2] }, rows: [
    ['n', 'ztrS', '開始点', [0, 100, 0.5, '%', 0, 1]],
    ['n', 'ztrE', '終了点', [0, 100, 0.5, '%', 100, 1]],
    ['n', 'ztrO', 'オフセット', [-1080, 1080, 1, '°', 0, 0]],
    ['s', 'ztrM', '複数のパス', [['each', '同時に'], ['all', '順番に']]]] },
  { id: 'zrc', name: '角を丸くする', cat: 'パス', kind: 'pth', for: 'shp', rows: [['n', 'zrcR', '半径', [0, 500, 1, 'px', 40, 0]]] },
  { id: 'zzg', name: 'ジグザグ', cat: 'パス', kind: 'pth', for: 'shp', rows: [
    ['n', 'zzgA', '大きさ', [-300, 300, 1, 'px', 16, 0]],
    ['n', 'zzgN', '辺ごとの山の数', [1, 60, 1, '', 6, 0]],
    ['s', 'zzgT', '点', [['c', '直線'], ['s', 'スムーズ']]]] },
  { id: 'zpb', name: 'パンク・膨張', cat: 'パス', kind: 'pth', for: 'shp', rows: [['n', 'zpbA', '量', PCT(40, -200, 200)]] },
  { id: 'ztw', name: '旋回', cat: 'パス', kind: 'pth', for: 'shp', rows: [
    ['n', 'ztwA', '角度', [-1440, 1440, 1, '°', 90, 0]],
    ['n', 'ztwX', '中心 X', [-1000, 1000, 1, 'px', 0, 0]], ['n', 'ztwY', '中心 Y', [-1000, 1000, 1, 'px', 0, 0]]] },
  { id: 'zof', name: 'パスのオフセット', cat: 'パス', kind: 'pth', for: 'shp', rows: [
    ['n', 'zofA', '量', [-500, 500, 1, 'px', 20, 0]],
    ['s', 'zofJ', '角の形', [['miter', '角'], ['round', '丸'], ['bevel', '面取り']]]] },
  { id: 'zwp', name: 'パスのゆらぎ', cat: 'パス', kind: 'pth', for: 'shp', moves: true, rows: [
    ['n', 'zwpA', '大きさ', [0, 300, 1, 'px', 12, 0]],
    ['n', 'zwpD', '細かさ', [1, 40, 1, '', 6, 0]],
    ['n', 'zwpS', '速さ', [0, 15, 0.1, '回/秒', 1, 1]],
    ['s', 'zwpT', '点', [['s', 'スムーズ'], ['c', '直線']]],
    ['n', 'zwpE', 'パターン', [1, 99, 1, '', 1, 0]]] },
  /* ---- 変形 ---- */
  { id: 'zwv', name: '波打ち', cat: '変形', kind: 'pix', rows: [
    ['s', 'zwvD', '向き', [['v', '上下'], ['h', '左右'], ['b', '両方']]],
    ['n', 'zwvA', '波の高さ', [0, 200, 1, 'px', 20, 0]],
    ['n', 'zwvL', '波の長さ', [20, 2000, 5, 'px', 400, 0]],
    ['n', 'zwvS', '速さ', [-5, 5, 0.1, '回/秒', 0.6, 1]],
    ['n', 'zwvF', '左端の固定', PCT(0)]] },
  { id: 'zsw', name: '渦巻き', cat: '変形', kind: 'pix', rows: [
    ['n', 'zswA', '角度', [-1080, 1080, 1, '°', 180, 0]],
    ['n', 'zswR', '半径', PCT(80, 1, 200)],
    ['n', 'zswX', '中心 X', POS], ['n', 'zswY', '中心 Y', POS]] },
  { id: 'zfe', name: '魚眼・レンズ', cat: '変形', kind: 'pix', rows: [
    ['n', 'zfeA', '強さ', PCT(60, -100)],
    ['n', 'zfeR', '半径', PCT(80, 1, 200)],
    ['n', 'zfeX', '中心 X', POS], ['n', 'zfeY', '中心 Y', POS]] },
  { id: 'zcp', name: '四隅の変形', cat: '変形', kind: 'pix', init: { zcp2x: -10, zcp2y: 15, zcp4x: -10, zcp4y: -15 }, rows: [['1', '左上'], ['2', '右上'], ['3', '左下'], ['4', '右下']].reduce(function (a, q) {
    return a.concat([['n', 'zcp' + q[0] + 'x', q[1] + ' X', [-100, 100, 0.5, '%', 0, 1]], ['n', 'zcp' + q[0] + 'y', q[1] + ' Y', [-100, 100, 0.5, '%', 0, 1]]]); }, []) },
  { id: 'ztb', name: 'ゆらぎ変形', cat: '変形', kind: 'pix', rows: [
    ['n', 'ztbA', '強さ', [0, 200, 1, 'px', 16, 0]],
    ['n', 'ztbL', '細かさ', [20, 2000, 5, 'px', 400, 0]],
    ['n', 'ztbS', '速さ', [0, 5, 0.05, '回/秒', 0.4, 2]],
    ['n', 'ztbE', 'パターン', [1, 99, 1, '', 1, 0]]] },
  { id: 'zmr', name: 'ミラー・万華鏡', cat: '変形', kind: 'pix', rows: [
    ['s', 'zmrT', '種類', [['l', '左を右へ写す'], ['r', '右を左へ写す'], ['u', '上を下へ写す'], ['d', '下を上へ写す'], ['q', '上下左右'], ['kal', '万華鏡']]],
    ['n', 'zmrN', '分割の数', [2, 24, 1, '', 6, 0], is('zmrT', 'kal')],
    ['n', 'zmrA', '角度', [-360, 360, 1, '°', 0, 0], is('zmrT', 'kal')],
    ['n', 'zmrX', '中心 X', POS], ['n', 'zmrY', '中心 Y', POS]] },
  /* ---- 光・色・質感 ---- */
  { id: 'zsh', name: '光の反射', cat: '光', kind: 'pix', rows: [
    ['n', 'zshP', '位置', PCT(50)],
    ['n', 'zshS', 'くり返しの速さ', [0, 5, 0.05, '回/秒', 0.5, 2]],
    ['n', 'zshW', '幅', PCT(12, 1)],
    ['n', 'zshA', '角度', DEG(25)],
    ['n', 'zshO', '強さ', PCT(80)],
    ['c', 'zshC', '色', '#ffffff']] },
  { id: 'zry', name: '放射光', cat: '光', kind: 'cus', rows: [
    ['n', 'zryS', '強さ', PCT(120, 0, 300)],
    ['n', 'zryT', '光る明るさ', PCT(55, 0, 99)],
    ['n', 'zryL', '長さ', PCT(60, 1)],
    ['n', 'zryX', '中心 X', POS], ['n', 'zryY', '中心 Y', POS],
    ['c', 'zryC', '色', '#ffffff']] },
  { id: 'zgl', name: 'グリッチ・VHS', cat: '色・質感', kind: 'pix', rows: [
    ['s', 'zglT', '種類', [['dig', 'グリッチ'], ['vhs', 'VHS']]],
    ['n', 'zglA', 'ずれの量', [0, 400, 1, 'px', 60, 0]],
    ['n', 'zglF', '乱れの多さ', PCT(40)],
    ['n', 'zglB', '帯の高さ', [4, 300, 1, 'px', 48, 0], is('zglT', 'dig')],
    ['n', 'zglC', '色のずれ', [0, 60, 0.5, 'px', 6, 1]],
    ['n', 'zglN', '走査線', PCT(25)]] },
  { id: 'zgr', name: 'フィルムグレイン', cat: '色・質感', kind: 'pix', rows: [
    ['s', 'zgrT', '種類', [['m', '白黒'], ['c', 'カラー']]],
    ['n', 'zgrS', '強さ', PCT(20)],
    ['n', 'zgrL', '粒の大きさ', [1, 12, 0.5, 'px', 2, 1]]] },
  { id: 'zht', name: 'ハーフトーン', cat: '色・質感', kind: 'pix', rows: [
    ['s', 'zhtT', '種類', [['m', '単色'], ['c', 'カラー']]],
    ['n', 'zhtL', '点の間隔', [4, 100, 1, 'px', 14, 0]],
    ['n', 'zhtA0', '角度', DEG(45)],
    ['c', 'zhtA', '点の色', '#111111', is('zhtT', 'm')],
    ['c', 'zhtB', '紙の色', '#ffffff']] },
  { id: 'zdu', name: '2 色グラデーション', cat: '色・質感', kind: 'pix', rows: [
    ['c', 'zduA', '暗い部分の色', '#1b1464'],
    ['c', 'zduB', '明るい部分の色', '#ffd36e'],
    ['n', 'zduS', '強さ', PCT(100)]] },
  { id: 'zed', name: '輪郭抽出・ネオン', cat: '色・質感', kind: 'cus', rows: [
    ['n', 'zedS', '輪郭の強さ', [10, 500, 5, '%', 150, 0]],
    ['n', 'zedW', '線の太さ', [1, 12, 0.5, 'px', 2, 1]],
    ['n', 'zedG', '光の広がり', [0, 60, 1, 'px', 14, 0]],
    ['n', 'zedL', '光の強さ', PCT(100, 0, 300)],
    ['c', 'zedC', '線の色', '#39f0ff'],
    ['n', 'zedB', '元の映像の明るさ', PCT(15)]] },
  /* ---- 合成 ---- */
  { id: 'zmt', name: 'トラックマット', cat: '合成', kind: 'mat', rows: [
    ['s', 'zmtT', '切り抜く方法', [['a', '形（不透明度）'], ['l', '明るさ']]],
    ['k', 'zmtI', '反転', 0, '形の外側を残す']], note: '1 つ上のトラックの文字・図形・映像の形で切り抜きます' },
  { id: 'zlk', name: '輝度キー', cat: '合成', kind: 'pix', for: 'pic', rows: [
    ['s', 'zlkT', '透明にする色', [['b', '黒'], ['w', '白']]],
    ['n', 'zlkA', '許容量', PCT(10)],
    ['n', 'zlkF', '境界のぼかし', PCT(15)]] },
];
export var FXN_BY = {}; FXN.forEach(function (d) { FXN_BY[d.id] = d; });
export var FXN_IDS = FXN.map(function (d) { return d.id; });

/** はじめの値（一覧の数値・選択・色） */
export function defaults(d) {
  var o = {}; d.rows.forEach(function (r) { o[r[1]] = r[0] === 'n' ? r[3][4] : r[0] === 's' ? r[3][0][0] : r[3]; });
  return Object.assign(o, d.init || {});
}
/** 値がないときの値（すべてのエフェクト） */
export var FXN_DEF = {}; FXN.forEach(function (d) { d.rows.forEach(function (r) { FXN_DEF[r[1]] = r[0] === 'n' ? r[3][4] : r[0] === 's' ? r[3][0][0] : r[3]; }); });
/** 数値の欄の範囲（pages/edit.ts の PROPS に足す） */
export var FXN_PROPS = {}, FXN_KF = {};
FXN.forEach(function (d) { d.rows.forEach(function (r) { if (r[0] !== 'n') return; var q = r[3], kfOk = d.id !== 'zpt' && !/^(zrp[NC]|zec[ND]|zhdF|zwg[FE]|zauR|zslN|zmrN|ztbE|zwp[DE]|zta[QCZV]|ztaPM)$/.test(r[1]); FXN_PROPS[r[1]] = { min: q[0], max: q[1], step: q[2], unit: q[3], def: q[4], dec: q[5] }; if (kfOk) FXN_KF[r[1]] = (d.sn || d.name) + 'の' + r[2]; }); });
/* キーフレームを付けられないもの：個数・乱数の種・時間の刻みと、パーティクル（書き出しでくり返す絵を作るため） */
/** 値の鍵 → エフェクト（'zwv~2/zwvA' の形でもよい） */
export function fxnOfKey(k) { var i = String(k).indexOf('/'), p = i < 0 ? String(k) : k.slice(i + 1); return FXN_BY[p.slice(0, 3)] || null; }
/** 値を読む（なければはじめの値） */
export function fval(c, k) { var v = c && c[k]; return v == null || v === '' ? FXN_DEF[k] : v; }
/** そのエフェクトの値をまとめて読む */
export function fvals(c, id) { var o = {}; FXN_BY[id].rows.forEach(function (r) { o[r[1]] = fval(c, r[1]); }); return o; }
export function fxnOn(c, id) { return !!(c && +c[id + 'On']); }
/** 消すときの鍵 */
export function fxnKeys(id) { return [id + 'On'].concat(FXN_BY[id].rows.map(function (r) { return r[1]; }), FXN_BY[id].more || []); }
/** 付ける：はじめの値を入れる（前の値があれば残す）。kf0 があれば、再生ヘッドの位置からのキーフレームも付ける（T は素材の秒） */
export function fxnAdd(c, id, T, end) {
  var d = FXN_BY[id], v = d.init || {}; c[id + 'On'] = 1;
  Object.keys(v).forEach(function (k) { if (c[k] == null) c[k] = v[k]; });
  if (d.kf0) Object.keys(d.kf0).forEach(function (k) {
    if (c.kf && c.kf[k]) return; var q = d.kf0[k], t1 = Math.min(T + q[2], Math.max(T + 0.1, end));
    c.kf = Object.assign({}, c.kf); c.kf[k] = [{ t: +T.toFixed(4), v: q[0], e: 'ease' }, { t: +t1.toFixed(4), v: q[1] }];
  });
}
