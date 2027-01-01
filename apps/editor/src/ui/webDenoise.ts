// @ts-nocheck
/* ブラウザ版のノイズ除去：RNNoise（@jitsi/rnnoise-wasm の rnnoise.wasm）を AudioWorklet で動かす。
   デスクトップ版は DeepFilterNet3 で素材を先に処理する（crates/matsuko-audio/src/denoise.rs）。ブラウザ版は再生しながら処理する。
   左右それぞれ 480 サンプル（48kHz で 10ms）ずつ処理するので、その分だけ遅れる（元の音も同じだけ遅らせて混ぜる）。
   強さ（%）は、除いた音と元の音を混ぜる割合。
   出典とライセンス：RNNoise（BSD 3-Clause。Xiph.Org Foundation・Jean-Marc Valin・Mozilla ほか）、
   @jitsi/rnnoise-wasm（Apache License 2.0。8x8, Inc.）。THIRD-PARTY-NOTICES.md と licenses の一覧に載せている */
import wasmUrl from '@jitsi/rnnoise-wasm/dist/rnnoise.wasm?url';
import { E } from './engine';

var D = { st: '', mod: null, err: '', ctx: null, wait: [] };
/* 読み込みは 1 回だけ（AudioContext を作り直したら、もう一度） */

/** 'ok'・'loading'・'fail'・''（まだ） */
export function dnState() { if (D.st && D.ctx && E.ctx && D.ctx !== E.ctx) { D.st = ''; D.mod = null; } return D.st; }
export function dnError() { return D.err; }

/* AudioWorklet の中で動く処理（文字で渡す） */
function workletSource() {
  return '(' + function () {
    var F = 480;
    class DN extends AudioWorkletProcessor {
      constructor() {
        super();
        this.mix = 1; this.x = null; this.dead = false;
        this.inb = [new Float32Array(F), new Float32Array(F)]; this.n = 0;
        /* 出す音の輪：はじめに 1 フレームぶんの無音を入れておく（処理の遅れ） */
        this.out = [new Float32Array(F * 4), new Float32Array(F * 4)]; this.r = 0; this.w = F;
        var self = this;
        this.port.onmessage = function (e) { var d = e.data; if (d.wasm) self.init(d.wasm); if (d.mix != null) self.mix = d.mix; if (d.kill) self.kill(); };
      }
      init(mod) {
        try {
          var mem = null;
          var inst = new WebAssembly.Instance(mod, { a: {
            a: function (req) { req >>>= 0; var cur = mem.buffer.byteLength; if (req <= cur) return 1; try { mem.grow(Math.ceil((req - cur) / 65536)); return 1; } catch (e) { return 0; } },
            b: function (d, s, n) { new Uint8Array(mem.buffer).copyWithin(d, s, s + n); }
          } });
          var x = inst.exports; mem = x.c; x.d();
          this.mem = mem; this.x = x; this.st = [x.f(0), x.f(0)]; this.p = x.g(F * 4);
        } catch (e) { this.x = null; this.port.postMessage({ err: String(e && e.message || e) }); }
      }
      kill() {
        if (this.x) { try { this.st.forEach(this.x.h); this.x.i(this.p); } catch (e) {} }
        this.x = null; this.dead = true;
      }
      frame() {
        var x = this.x, len = this.out[0].length;
        for (var c = 0; c < 2; c++) {
          var src = this.inb[c], dst = this.out[c], m = this.mix, w = this.w;
          if (x) {
            var h = new Float32Array(this.mem.buffer, this.p, F);
            for (var i = 0; i < F; i++) h[i] = src[i] * 32768;
            x.j(this.st[c], this.p, this.p);
            h = new Float32Array(this.mem.buffer, this.p, F);
            for (var k = 0; k < F; k++) dst[(w + k) % len] = (h[k] / 32768) * m + src[k] * (1 - m);
          } else for (var q = 0; q < F; q++) dst[(w + q) % len] = src[q];
        }
        this.w = (this.w + F) % len;
      }
      process(ins, outs) {
        if (this.dead) return false;
        var a = ins[0] || [], o = outs[0], n = o[0].length, len = this.out[0].length;
        var l = a[0], r = a[1] || a[0];
        for (var i = 0; i < n; i++) {
          this.inb[0][this.n] = l ? l[i] : 0; this.inb[1][this.n] = r ? r[i] : 0;
          if (++this.n === F) { this.frame(); this.n = 0; }
        }
        for (var c = 0; c < o.length; c++) { var d = o[c], s = this.out[Math.min(c, 1)]; for (var k = 0; k < n; k++) d[k] = s[(this.r + k) % len]; }
        this.r = (this.r + n) % len;
        return true;
      }
    }
    registerProcessor('matsuko-dn', DN);
  } + ')();';
}

/** 読み込む（ノイズ除去を使っているトラックがあるときに呼ぶ）。読めたら done を呼ぶ */
export function dnLoad(done) {
  var ctx = E.ctx; if (!ctx) return;
  if (D.st === 'ok' && D.ctx === ctx) { done && done(); return; }
  if (done) D.wait.push(done);
  if (D.st === 'loading' || D.st === 'fail') return;
  if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined' || typeof WebAssembly === 'undefined') { D.st = 'fail'; D.err = 'このブラウザでは使えません'; return; }
  D.st = 'loading'; D.ctx = ctx; 
  var url = URL.createObjectURL(new Blob([workletSource()], { type: 'application/javascript' }));
  Promise.all([
    fetch(wasmUrl).then(function (r) { return r.arrayBuffer(); }).then(function (b) { return WebAssembly.compile(b); }),
    ctx.audioWorklet.addModule(url)
  ]).then(function (r) {
    D.mod = r[0]; D.st = 'ok'; 
    var w = D.wait; D.wait = []; w.forEach(function (f) { try { f(); } catch (e) {} });
  }).catch(function (e) { D.st = 'fail'; D.err = String(e && e.message || e); D.wait = []; });
}

/** 1 つのトラックのノイズ除去の node（{node, set(割合), kill()}）。まだ読めていなければ null */
export function dnNode(ctx) {
  if (D.st !== 'ok' || D.ctx !== ctx) return null;
  var n = new AudioWorkletNode(ctx, 'matsuko-dn', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
  n.port.onmessage = function (e) { if (e.data && e.data.err) { D.err = e.data.err; } };
  n.port.postMessage({ wasm: D.mod });
  var v = -1;
  return {
    node: n,
    set: function (m) { if (m !== v) { v = m; n.port.postMessage({ mix: m }); } },
    kill: function () { try { n.disconnect(); } catch (e) {} n.port.postMessage({ kill: true }); }
  };
}

/* ---- 再生せずに計算するとき（ネストしたシーケンスの音。nest.ts の mixWeb） ---- */
var RAW = null;
/** 計算用のノイズ除去を作る関数を返す。作ったものは run(L, R, n, 割合) で、その場で書き換える（再生のときと同じく 10ms 遅れる）。終わったら kill() */
export function dnOffline() {
  RAW = RAW || fetch(wasmUrl).then(function (r) { if (!r.ok) throw new Error('ノイズ除去を読み込めませんでした'); return r.arrayBuffer(); }).then(function (b) { return WebAssembly.compile(b); });
  RAW.catch(function () { RAW = null; });
  return RAW.then(function (mod) { return function () { return offline(mod); }; });
}
function offline(mod) {
  var F = 480, N = F * 8, mem = null, inst = new WebAssembly.Instance(mod, { a: {
    a: function (req) { req >>>= 0; var cur = mem.buffer.byteLength; if (req <= cur) return 1; try { mem.grow(Math.ceil((req - cur) / 65536)); return 1; } catch (e) { return 0; } },
    b: function (d, s, n) { new Uint8Array(mem.buffer).copyWithin(d, s, s + n); }
  } }), x = inst.exports; mem = x.c; x.d();
  var st = [x.f(0), x.f(0)], p = x.g(F * 4), inb = [new Float32Array(F), new Float32Array(F)], out = [new Float32Array(N), new Float32Array(N)], k = 0, r = 0, w = F;
  var frame = function (m) {
    for (var c = 0; c < 2; c++) {
      var h = new Float32Array(mem.buffer, p, F), s = inb[c], d = out[c], i; for (i = 0; i < F; i++) h[i] = s[i] * 32768;
      x.j(st[c], p, p); h = new Float32Array(mem.buffer, p, F); for (i = 0; i < F; i++) d[(w + i) % N] = h[i] / 32768 * m + s[i] * (1 - m);
    }
    w = (w + F) % N;
  };
  return {
    run: function (L, R, n, m) { for (var i = 0; i < n; i++) { inb[0][k] = L[i]; inb[1][k] = R[i]; if (++k === F) { frame(m); k = 0; } L[i] = out[0][r]; R[i] = out[1][r]; r = (r + 1) % N; } },
    kill: function () { try { st.forEach(x.h); x.i(p); } catch (e) { /* 使い終わったもの */ } }
  };
}
