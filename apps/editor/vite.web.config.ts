import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/* バージョン情報に出す番号と、作った日時（日本時間） */
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const built = new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

/* three.js（3D）は、縮めた文字列として入れ、3D を使ったときに初めて動かす（src/ui/three/load.ts）。1 枚の HTML のままで、起動を重くしない */
const lib = fileURLToPath(new URL('./src/ui/three/lib.ts', import.meta.url));
const lazyThree = {
  name: 'lazy-three',
  enforce: 'pre' as const,
  async load(id: string) {
    if (id !== lib) return null;
    const r = await build({ entryPoints: [lib], bundle: true, minify: true, write: false, format: 'iife', globalName: '__MT3', target: 'es2020', charset: 'ascii', legalComments: 'none' });
    return `/* three.js Copyright © three.js authors, MIT License */\nconst src = ${JSON.stringify(r.outputFiles[0].text)};\nexport function get() { const s = document.createElement('script'); s.textContent = src + ';window.__MT3=__MT3'; document.head.appendChild(s); s.remove(); return window.__MT3; }\n`;
  },
};

// ブラウザ版（1つの HTML にまとめて、Artifact として公開する）
export default defineConfig({
  // public/ は デスクトップ版の再生ウィンドウ（player.html）だけなので、ブラウザ版には入れない
  publicDir: false,
  plugins: [lazyThree],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_TIME__: JSON.stringify(built) },
  build: {
    outDir: 'dist-web',
    emptyOutDir: true,
    target: 'es2020',
    // 読みやすさのため縮めない（Artifact で中を確かめられるように）
    minify: false,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: {
      input: 'web.html',
      output: { inlineDynamicImports: true },
    },
  },
});
