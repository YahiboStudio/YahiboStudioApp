// @ts-nocheck
/* ================================================================
   3D のライトと影の描画。値の意味と、影を写す範囲の決め方は core/light3.ts。
   影のふちは、影の絵の画素にそろえた 7×7 の点（1 点で 2×2 画素）で、重みを正確に掛けて調べる。
   乱数を使わないので、ざらつきや、動かしたときのちらつきが出ない
   ================================================================ */
import { AMB_DEF, MAX_SHADOWS, depthRange, dirBox, mapSize } from '../../core/light3';

/* 影を調べる関数を、three.js のもの（5 点＋乱数）と置き換える。面の傾きに合わせて比べる深さを変え、自分の影のしみを防ぐ */
var SOFT = `
#ifdef USE_SHADOWMAP
#if NUM_DIR_LIGHT_SHADOWS > 0 || NUM_SPOT_LIGHT_SHADOWS > 0
float softShadow(sampler2DShadow map,vec2 size,float power,float bias,float radius,vec4 co){
  vec3 c=co.xyz/co.w,dx=dFdx(c),dy=dFdy(c);
  if(co.w<=0.||c.z>1.)return 1.;
  float det=dx.x*dy.y-dx.y*dy.x;vec2 sl=abs(det)>1e-14?vec2(dy.y*dx.z-dx.y*dy.z,dx.x*dy.z-dy.x*dx.z)/det:vec2(0.);
  float lim=abs(bias)*60.,s=0.,n=0.,bs=bias-min(lim,dot(abs(sl),1./size)),g=2./(radius*radius);
  vec2 t=c.xy*size-.5,b=floor(t),f=t-b;
  for(int i=-3;i<=3;i++){
    float x0=float(i*2)-f.x,a0=exp(-x0*x0*g),a1=exp(-(x0+1.)*(x0+1.)*g),wx=a0+a1;if(wx<1e-5)continue;
    for(int j=-3;j<=3;j++){
      float y0=float(j*2)-f.y,b0=exp(-y0*y0*g),b1=exp(-(y0+1.)*(y0+1.)*g),wy=b0+b1,w=wx*wy;if(wy<1e-5)continue;n+=w;
      vec2 q=(b+.5+vec2(float(i*2)+a1/wx,float(j*2)+b1/wy))/size;
      if(q.x<=0.||q.y<=0.||q.x>=1.||q.y>=1.){s+=w;continue;}
      s+=w*texture(map,vec3(q,c.z+bs+clamp(dot(sl,q-c.xy),-lim,lim)));
    }
  }
  return mix(1.,s/n,power);
}
#define getShadow softShadow
#endif
#if NUM_POINT_LIGHT_SHADOWS > 0
float softPoint(samplerCubeShadow map,vec2 size,float power,float bias,float radius,vec4 co,float zn,float zf){
  vec3 p=co.xyz,nm=normalize(cross(dFdx(p),dFdy(p))),b=normalize(p),t=normalize(cross(b,abs(b.x)>abs(b.z)?vec3(0.,1.,0.):vec3(1.,0.,0.))),u=cross(b,t);
  float len=length(p),pn=dot(p,nm),st=radius/3.*2./size.x,s=0.,n=0.,cs=max(.24,abs(pn)/len),bs=bias+len*2./size.x*sqrt(1.-min(1.,cs*cs))/cs;
  if(len>=zf)return 1.;
  for(int i=-3;i<=3;i++)for(int j=-3;j<=3;j++){
    vec2 o=vec2(float(i),float(j));vec3 d=b+(t*o.x+u*o.y)*st,a=abs(d);float w=exp(-dot(o,o)/4.5),dn=dot(d,nm),l=abs(dn)>1e-4?clamp(pn/dn,len*.8,len*1.2):len;n+=w;
    float z=max(zn,(l-bs)*max(max(a.x,a.y),a.z));
    s+=w*texture(map,vec4(d,zf*(z-zn)/(z*(zf-zn))));
  }
  return mix(1.,s/n,power);
}
#define getPointShadow softPoint
#endif
#endif
`;
export function softShadows(frag) { return frag.replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n' + SOFT); }
var DEC = 'mix(pow((C+.055)/1.055,vec3(2.4)),C/12.92,vec3(lessThanEqual(C,vec3(.04045))))';

/** 光を受ける平らな絵。色には不透明度が掛かっている。正面から 100% の白を当てると、もとの色になる */
export function litPlane(L, cut) {
  var u = { map2: { value: null }, op2: { value: 1 }, cut2: { value: cut }, psh: { value: 0 } };
  var m = new L.MeshPhongMaterial({ side: L.DoubleSide, transparent: !cut, depthWrite: !!cut, polygonOffset: true, shininess: 60 }); m.uniforms = u;
  m.onBeforeCompile = function (s) {
    Object.assign(s.uniforms, u);
    s.vertexShader = 'uniform float psh;varying vec2 vTx;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTx=uv;').replace('#include <project_vertex>', '#include <project_vertex>\nif(psh>0.){vec4 qz=projectionMatrix*(mvPosition-vec4(0.,0.,psh,0.));gl_Position.z=qz.z/qz.w*gl_Position.w;}');
    s.fragmentShader = softShadows('uniform sampler2D map2;uniform float op2,cut2;varying vec2 vTx;float pA;\n' + s.fragmentShader)
      .replace('#include <map_fragment>', 'vec4 q=texture2D(map2,vTx);pA=q.a*op2;if(pA<cut2||pA<.002)discard;vec3 C=min(q.rgb/max(q.a,.004),1.);diffuseColor.rgb=' + DEC + ';')
      .replace('#include <dithering_fragment>', 'gl_FragColor=vec4(gl_FragColor.rgb*pA,pA);');
  };
  m.customProgramCacheKey = function () { return 'litPlane'; };
  return m;
}
/** 影を写すときの材質。絵の透けた所は写さず、半透明は決まった並びの点で間引く（ぼかすと薄い影になる） */
export function castMat(L) {
  return new L.ShaderMaterial({
    uniforms: { map2: { value: null }, op2: { value: 1 }, has: { value: 0 } },
    vertexShader: 'varying vec2 vTx;void main(){vTx=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform sampler2D map2;uniform float op2,has;varying vec2 vTx;float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}void main(){float a=op2;if(has>.5)a*=texture2D(map2,vTx).a;vec2 g=gl_FragCoord.xy;float t=b2(g*.5)*.25+b2(g)+.031;if(a<t*.985)discard;gl_FragColor=vec4(1.);}',
  });
}

var POOL = { dir: [], spot: [], point: [] }, AMB = null, ROOT = null;
export function resetLights() { POOL = { dir: [], spot: [], point: [] }; AMB = ROOT = null; }
function bulb(L, k, i) {
  var o = POOL[k][i]; if (o) return o;
  o = POOL[k][i] = k === 'dir' ? new L.DirectionalLight() : k === 'spot' ? new L.SpotLight() : new L.PointLight(); o.shadow.camera.near = 1; ROOT.add(o); if (o.target) ROOT.add(o.target); return o;
}
function sized(o, n) { var s = o.shadow; if (s.mapSize.x === n) return; s.mapSize.set(n, n); if (s.map && o.isPointLight) { s.map.depthTexture && s.map.depthTexture.dispose(); s.map.dispose(); s.map = null; } }
/**
 * ライトを置く。list：lightAt の並び（空なら、ライトのないときの明るさ）。casters・all：影を落とすもの・映るもの全部の、角の点。
 * 戻り値：ライトがあれば、環境光の明るさの合計（映り込みの強さに使う）。なければ null
 */
export function placeLights(L, scene, list, casters, all) {
  if (!ROOT) { ROOT = new L.Group(); ROOT.rotation.x = Math.PI; scene.add(ROOT); AMB = new L.AmbientLight(); ROOT.add(AMB); }
  var n = { dir: 0, spot: 0, point: 0 }, shadows = 0; ROOT.visible = !!(list && list.length);
  if (ROOT.visible) {
    var amb = list.filter(function (l) { return l.k === 'amb'; }), sum = 0, col = [0, 0, 0], one = new L.Color();
    (amb.length ? amb : [{ col: '#ffffff', I: AMB_DEF / 100 }]).forEach(function (l) { one.set(l.col); sum += l.I; col[0] += one.r * l.I; col[1] += one.g * l.I; col[2] += one.b * l.I; });
    AMB.color.setRGB(col[0], col[1], col[2]); AMB.intensity = Math.PI;
    list.forEach(function (l) {
      if (l.k === 'amb') return; var o = bulb(L, l.k, n[l.k]++), s = o.shadow; o.visible = true; o.color.set(l.col); o.intensity = l.I * Math.PI; o.position.fromArray(l.pos); if (o.target) o.target.position.fromArray(l.at);
      o.castShadow = l.cast && l.dark > 0 && l.I > 0 && casters.length > 0 && shadows < MAX_SHADOWS; if (o.castShadow) shadows++; s.intensity = l.dark;
      if (l.k === 'dir') {
        if (Math.hypot(l.at[0] - l.pos[0], l.at[1] - l.pos[1], l.at[2] - l.pos[2]) < 1e-3) o.target.position.z += 1;
        if (!o.castShadow) return; var b = dirBox(l, casters, all), c = s.camera; o.position.fromArray(b.pos); o.target.position.fromArray(b.at); sized(o, b.size); s.radius = b.rad;
        c.left = c.bottom = -b.h; c.right = c.top = b.h; c.near = 0; c.far = b.far; c.updateProjectionMatrix(); s.bias = -3 / b.far; return;
      }
      /* 減り方：なし・なめらか（その距離で 0）・現実と同じ（その距離で、決めた明るさ） */
      o.decay = l.fall === 'q' ? 2 : 0; o.distance = l.fall === 's' ? l.R : 0; if (l.fall === 'q') o.intensity *= l.R * l.R;
      if (l.k === 'spot') { o.angle = l.ang; o.penumbra = l.pen; }
      if (!o.castShadow) return; var z = depthRange(l.pos, all.concat(casters)), D = Math.max(50, l.k === 'spot' ? Math.hypot(l.at[0] - l.pos[0], l.at[1] - l.pos[1], l.at[2] - l.pos[2]) : z[1] / 2);
      if (o.distance) z = [Math.max(2, o.distance / 2000), o.distance];
      var m = mapSize(2 * D * (l.k === 'spot' ? Math.tan(l.ang) : 1), l.blur, l.k === 'spot' ? 2048 : 1024, l.k === 'spot' ? 6 : 3); sized(o, m[0]); s.radius = m[1]; s.camera.near = z[0]; s.camera.far = z[1]; s.camera.updateProjectionMatrix();
      s.bias = l.k === 'spot' ? -4 * z[0] * z[1] / ((z[1] - z[0]) * D * D) : 4;
    });
  }
  /* 使わないものは消す（数が変わると、材質を作り直すことになるため、入れ物からは取り除かない） */
  Object.keys(POOL).forEach(function (k) { for (var i = n[k]; i < POOL[k].length; i++) { POOL[k][i].visible = false; POOL[k][i].castShadow = false; } });
  return ROOT.visible ? sum : null;
}
