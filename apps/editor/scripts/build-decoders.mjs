/* 圧縮された GLB（Draco・Meshopt・KTX2）を展開する部品を、1 つの JavaScript（public/decoders.js）にまとめる。
   デスクトップ版は WebAssembly と、文字列からの関数の組み立てを許可していないので、どちらも使わない形に直す。
   ふだんのビルドでは動かさない。three.js の版を変えたときだけ、部品を用意してから動かす：
     npm i --no-save binaryen@134 meshoptimizer@1
     node scripts/build-decoders.mjs
   部品：Draco（Google、Apache-2.0）、Basis Universal（Binomial、Apache-2.0）、meshoptimizer（Arseny Kapoulkine、MIT） */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const at = (p) => fileURLToPath(new URL('../' + p, import.meta.url)), NM = process.env.DECODER_MODULES || at('node_modules'), libs = at('node_modules/three/examples/jsm/libs/');
const swap = (s, a, b) => { if (s.split(a).length !== 2) throw new Error('置き換える所が見つかりません：' + a.slice(0, 60)); return s.replace(a, () => b); };

/* Basis：WebAssembly を JavaScript に直す */
const tmp = mkdtempSync(join(tmpdir(), 'dec-'));
execFileSync(process.execPath, [join(NM, 'binaryen/bin/wasm2js'), '-O2', '--enable-bulk-memory', libs + 'basis/basis_transcoder.wasm', '-o', join(tmp, 'b.js')]);
let w = readFileSync(join(tmp, 'b.js'), 'utf8'); w = swap(w, "import * as a from 'a';", ''); w = w.slice(0, w.indexOf('var retasmFunc = asmFunc('));
let b = readFileSync(libs + 'basis/basis_transcoder.js', 'utf8'); b = b.slice(0, b.lastIndexOf("if (typeof exports === 'object'"));
/* 呼び出し役を、文字列からではなく、ふつうの関数で作る */
b = swap(b, 'let[args,invokerFnBody]=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);args.push(invokerFnBody);var invokerFn=newFunc(Function,args)(...closureArgs);', `var invokerFn=function(...A){if(A.length!==argCount-2)throwBindingError("function "+humanName+" called with "+A.length+" arguments, expected "+(argCount-2));var D=needsDestructorStack?[]:null,V=[];if(isClassMethodFunc)V.push(argTypes[1].toWireType(D,this));for(var i=0;i<argCount-2;++i)V.push(argTypes[i+2].toWireType(D,A[i]));var rv=cppInvokerFunc(cppTargetFunc,...V);if(D)runDestructors(D);else for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i)if(argTypes[i].destructorFunction!==null)argTypes[i].destructorFunction(V[isClassMethodFunc?i-1:i-2]);if(returns)return argTypes[0].fromWireType(rv)};`);
const m0 = b.indexOf('var functionBody=`return function (obj, func, destructorsRef, args) {'), m1 = b.indexOf('var functionName=`methodCaller<('); if (m0 < 0 || m1 < m0) throw new Error('Basis の形が変わっています');
b = b.slice(0, m0) + `var invokerFunction=function(obj,func,destructorsRef,args){var V=[],o=0;for(var i=0;i<argCount;++i){V.push(types[i].readValueFromPointer(args+o));o+=types[i].argPackAdvance}var rv=kind===1?new func(...V):kind===0?func.call(obj,...V):func.call(...V);if(!retType.isVoid)return emval_returnValue(retType,destructorsRef,rv)};` + b.slice(m1);
b = b.replace(/new WebAssembly\.RuntimeError/g, 'new Error');
/* Draco は、JavaScript 版をそのまま使う */
let d = readFileSync(libs + 'draco/gltf/draco_decoder.js', 'utf8'); d = d.slice(0, d.lastIndexOf("if (typeof exports === 'object' && typeof module"));
const m = swap(readFileSync(join(NM, 'meshoptimizer/meshopt_decoder_reference.js'), 'utf8'), 'export { MeshoptDecoder };', '');

/* KTX2 の画像 1 枚を RGBA にする。画面を止めないように、ふだんは Worker として動かす（画面の側は ui/three/packed.ts） */
const ktx = `function ktx2(m,b){var f=new m.KTX2File(b);try{if(!f.isValid()||!f.startTranscoding())throw new Error("KTX2");var o=new Uint8Array(f.getImageTranscodedSizeInBytes(0,0,0,13));if(!f.transcodeImage(o,0,0,0,13,0,-1,-1))throw new Error("KTX2");return{w:f.getWidth(),h:f.getHeight(),o:o}}finally{f.close();f.delete()}}`;
const worker = `if(typeof document==='undefined'&&typeof importScripts==='function'){var bs=null;onmessage=function(e){(bs=bs||__D.basis()).then(function(x){var r=ktx2(x.m,new Uint8Array(e.data));postMessage(r,[r.o.buffer])}).catch(function(q){postMessage({err:String(q&&q.message||q)})})}}`;
const src = `(function(){${d}\n${b}\nvar basisJs=(function(){${w}\nreturn asmFunc})();\n${m}\n${ktx}\nvar __D=(typeof window!=='undefined'?window:self).__MDEC={ktx:ktx2,draco:function(){return new Promise(function(ok){DracoDecoderModule({onModuleLoaded:function(x){ok({m:x})}})})},basis:function(){return new Promise(function(ok,no){var o={instantiateWasm:function(i,f){var e=basisJs(i);f({exports:e});return e},onRuntimeInitialized:function(){o.initializeBasis();ok({m:o})}};Promise.resolve(BASIS(o)).catch(no)})},meshopt:Object.assign({supported:true},MeshoptDecoder)};${worker}})();`;
const out = transformSync(src, { minify: true, target: 'es2020', charset: 'ascii', legalComments: 'none' }).code;
writeFileSync(at('public/decoders.js'), `/* Draco (c) The Draco Authors, Apache-2.0 / Basis Universal (c) Binomial LLC, Apache-2.0 / meshoptimizer (c) Arseny Kapoulkine, MIT. scripts/build-decoders.mjs で作成 */\n${out}`);
console.log('public/decoders.js', out.length);
