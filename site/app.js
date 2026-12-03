// VESTA — сцена: хук-ролик растворяется в студии, камера облетает машину по скроллу, лак меняется, допы подсвечиваются.
// Механика и композиция повторяют LUSTRE (smirnov-artur.github.io/demo/lustre-detailing).
// Время берём только из requestAnimationFrame: сайт одинаково идёт и в браузере, и при записи кадр за кадром.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import Lenis from 'lenis';

const Q = new URLSearchParams(location.search);
const TOUCH = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
const HQ = !TOUCH || Q.has('hq');          // ?hq — полное качество на телефоне (запись ролика)
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = s => document.querySelector(s);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const sstep2 = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * t * (t * (t * 6 - 15) + 10); };   // мягче на входе и выходе
const damp = (cur, to, rate, dt) => cur + (to - cur) * (1 - Math.exp(-dt * rate));
const TAU = Math.PI * 2;

/* ---------- рендер ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: true, powerPreference: 'high-performance' });
// не больше ~4,5 Мп в кадре: на большом ретина-экране старт иначе дёргается, пока качество не подстроится
// ?render — покадровая съёмка демо (render/render.mjs): время ведёт скрипт, звук не играет, а пишется журнал фраз для сборки
const RENDER = Q.has('render'), DEMO = Q.has('demo');
const dprCap = () => RENDER ? Math.min(devicePixelRatio, 2) : Math.min(devicePixelRatio, HQ ? 2 : 1.5, Math.sqrt((Q.has('demo') ? 9e6 : 4.5e6) / (innerWidth * innerHeight)));
let dpr = dprCap();
renderer.setPixelRatio(dpr);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.debug.checkShaderErrors = Q.has('debug');
RectAreaLightUniformsLib.init();
const scene = new THREE.Scene();
scene.environmentIntensity = 0;
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
if (Q.has('debug')) { window.__cam = camera; window.__scene = scene; }   // ?debug — доступ к камере из консоли для замеров плавности

/* ---------- потолок: соты из светодиодных трубок ---------- */
const HR = 0.8, CEIL = 5.0, cells = [];
for (let c = -3; c <= 3; c++) for (let r = -4; r <= 4; r++) {
  const x = c * 1.5 * HR, z = (r + (c & 1) * 0.5) * Math.sqrt(3) * HR;
  if (Math.abs(z) < 5.3) cells.push({ x, z, d: Math.hypot(x / 3.6, z / 5.3), h: Math.random() });
}
const hexMat = new THREE.ShaderMaterial({
  uniforms: { uGain: { value: 1 } },
  vertexShader: `attribute float aOn; varying vec2 vP; varying float vOn;
    void main(){ vP = position.xz; vOn = aOn; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uGain; varying vec2 vP; varying float vOn;
    void main(){
      vec2 p = abs(vP);
      float e = abs(max(p.y, p.x * 0.8660254 + p.y * 0.5) - ${(HR * 0.8660254).toFixed(5)});
      float core = 1.0 - smoothstep(0.03, 0.03 + fwidth(e) * 1.5, e);
      vec3 c = vec3(1.0, 0.97, 0.93) * (core * 3.2 + exp(-e * 18.0) * 0.22) * vOn * uGain;
      gl_FragColor = vec4(c, 1.0);
    }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
});
function hexRig(on) {
  const g = new THREE.PlaneGeometry(2.3 * HR, 2.3 * HR).rotateX(Math.PI / 2);
  g.setAttribute('aOn', new THREE.InstancedBufferAttribute(on, 1));
  const m = new THREE.InstancedMesh(g, hexMat, cells.length), o = new THREE.Object3D();
  cells.forEach((c, i) => { o.position.set(c.x, CEIL, c.z); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  m.frustumCulled = false; m.renderOrder = 4;
  return m;
}
const hexOn = new Float32Array(cells.length);
const rig = hexRig(hexOn);
scene.add(rig);

/* ---------- окружение для отражений: решётка, боковые софтбоксы, тёмный пол, красная полоса ---------- */
{
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x010101);
  const panel = (w, h, col, x, y, z, ry = 0, rx = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0); env.add(m);
  };
  const k = v => new THREE.Color().setScalar(v);
  panel(14, 0.45, k(3.2), 6.5, 1.5, 0, Math.PI / 2);
  panel(14, 0.45, k(3.2), -6.5, 1.5, 0, Math.PI / 2);
  panel(9, 1.4, k(0.45), 0, 1.8, -8.5);
  panel(9, 1.4, k(0.35), 0, 1.8, 8.5, Math.PI);
  panel(40, 40, k(0.03), 0, 0, 0, 0, -Math.PI / 2);
  panel(9, 0.25, new THREE.Color(2.4, 0.08, 0.06), 0, 0.02, -3.1, 0, -Math.PI / 2); // красная полоса из хука — бликует по низу бампера
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256;
  const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  [[0, '#040404'], [0.6, '#0e0e0e'], [0.8, '#4a4a4a'], [0.89, '#9a9a9a'], [0.95, '#3a3a3a'], [1, '#101010']].forEach(([o, c]) => gr.addColorStop(o, c));
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const wt = new THREE.CanvasTexture(cv); wt.colorSpace = THREE.SRGBColorSpace;
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 8, 48, 1, true), new THREE.MeshBasicMaterial({ map: wt, side: THREE.BackSide }));
  wall.position.y = 4; env.add(wall);
  env.add(hexRig(new Float32Array(cells.length).fill(1)));
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.008, 0.1, 100, { size: HQ ? 512 : 256, position: new THREE.Vector3(0, 0.9, 0) }).texture;
  pm.dispose();
}

/* ---------- фон: тёмная студия, дымка ползёт, свечение за лампой ---------- */
const NOISE = `float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
const bgU = { uTime: { value: 0 }, uLight: { value: 0 }, uRed: { value: 1 }, uGlowDir: { value: new THREE.Vector3(0, 0.3, -1) }, uGlowCol: { value: new THREE.Color(0xffffff) } };
const bg = new THREE.Mesh(new THREE.SphereGeometry(60, 48, 24), new THREE.ShaderMaterial({
  uniforms: bgU, side: THREE.BackSide, depthWrite: false,
  vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uTime, uLight, uRed; uniform vec3 uGlowDir, uGlowCol; varying vec3 vD;
    ${NOISE}
    void main(){
      vec3 d = normalize(vD);
      float f = n3(d * 3.0 + vec3(0.0, -uTime * 0.05, uTime * 0.04)) * 0.6 + n3(d * 7.0 + vec3(uTime * 0.07, 0.0, 0.0)) * 0.4;
      float band = exp(-abs(d.y - 0.03) * 7.0);
      vec3 c = vec3(0.004, 0.0045, 0.0055);
      // дым из хука: красноватая дымка у пола, пока светят только полосы
      c += vec3(0.05, 0.006, 0.005) * exp(-abs(d.y) * 9.0) * (0.4 + 0.9 * f) * uRed * (1.0 - 0.6 * uLight);
      c += vec3(0.05, 0.052, 0.058) * band * (0.45 + 0.9 * f) * uLight;
      c += vec3(0.022, 0.023, 0.026) * smoothstep(0.5, 0.95, f) * smoothstep(-0.05, 0.6, d.y) * uLight;
      c += uGlowCol * pow(max(dot(d, normalize(uGlowDir)), 0.0), 10.0) * 0.14 * uLight;
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}));
bg.renderOrder = -1;
scene.add(bg);

/* ---------- пол: наливной, тёмный, край растворяется; тень под машиной; красная полоса ---------- */
const S_CAR = 1.52;                               // модель ~2.9 м, реальная Веста SW ~4.4 м
{
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d'), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, '#fff'); gr.addColorStop(1, '#000');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(26, 72).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.2, metalness: 0, transparent: true, opacity: HQ ? 0.8 : 1, alphaMap: new THREE.CanvasTexture(cv), depthWrite: false }));
  floor.renderOrder = 1;
  scene.add(floor);
  // мягкая тень: размытый прямоугольник по пятну машины
  const sc = document.createElement('canvas'); sc.width = 128; sc.height = 256;
  const s = sc.getContext('2d');
  s.fillStyle = '#000'; s.fillRect(0, 0, 128, 256);
  s.filter = 'blur(14px)'; s.fillStyle = '#fff';
  s.beginPath(); s.roundRect(30, 34, 68, 188, 24); s.fill();
  s.filter = 'blur(5px)'; s.globalAlpha = 0.9;
  [[34, 62], [94, 62], [34, 190], [94, 190]].forEach(([x, y]) => { s.beginPath(); s.ellipse(x, y, 9, 20, 0, 0, TAU); s.fill(); });
  const ao = new THREE.Mesh(new THREE.PlaneGeometry(1.25 * S_CAR * 1.55, 2.95 * S_CAR * 1.3).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0, alphaMap: new THREE.CanvasTexture(sc), transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false }));
  ao.position.y = 0.003; ao.renderOrder = 2;
  scene.add(ao);
}
const redU = { uOn: { value: 1 }, uTime: { value: 0 } };
{
  // светодиодная полоса на полу — та же, что в последнем кадре хука
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.9).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: redU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uOn, uTime; varying vec2 vUv;
      void main(){
        float y = abs(vUv.y - 0.5) * 0.9, x = abs(vUv.x - 0.5) * 2.0;
        float core = 1.0 - smoothstep(0.004, 0.012, y), halo = exp(-y * 16.0) * 0.35;
        float ends = 1.0 - smoothstep(0.75, 1.0, x);
        float seg = 0.85 + 0.15 * step(0.5, fract(vUv.x * 60.0));
        gl_FragColor = vec4(vec3(1.0, 0.08, 0.06) * (core * 3.0 * seg + halo) * ends * uOn, 1.0);
      }`,
  }));
  strip.position.set(0, 0.006, -3.1);
  strip.renderOrder = 3;
  scene.add(strip);
}

/* ---------- пылинки в свете ---------- */
const pU = { uTime: { value: 0 }, uPx: { value: 1 }, uLight: { value: 0 } };
{
  const N = HQ ? 380 : 150, pos = new Float32Array(N * 3), s = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos.set([(Math.random() - .5) * 12, Math.random() * 4.2, (Math.random() - .5) * 14], i * 3); s[i] = Math.random(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1));
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: pU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float aS; uniform float uTime, uPx; varying float vA;
      void main(){
        vec3 p = position; p.y = mod(p.y + uTime * (0.04 + aS * 0.07), 4.2);
        p.x += sin(uTime * 0.3 + aS * 20.0) * 0.18; p.z += cos(uTime * 0.23 + aS * 13.0) * 0.18;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = uPx * (0.5 + aS) * 22.0 / -mv.z;
        vA = (0.3 + 0.7 * fract(aS * 7.31)) * smoothstep(0.0, 0.6, p.y) * smoothstep(4.2, 3.3, p.y);
      }`,
    fragmentShader: `uniform float uLight; varying float vA;
      void main(){ float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(vec3(1.0, 0.95, 0.88) * a * vA * 0.42 * uLight, 1.0); }`,
  }));
  pts.renderOrder = 5; pts.frustumCulled = false;
  scene.add(pts);
}

/* ---------- подсветка допа: точка на кузове, от неё бегут кольца ---------- */
const H = {
  uHotA: { value: new THREE.Vector3(0, -9, 0) }, uHotB: { value: new THREE.Vector3(0, -9, 0) }, uHotR: { value: 0.5 },
  uHotSym: { value: 0 }, uHotAmp: { value: 0 }, uHotCol: { value: new THREE.Color(0xffb070) }, uHotT: { value: 0 },
};
const HOT_DECL = `varying vec3 vWP; uniform vec3 uHotA, uHotB, uHotCol; uniform float uHotR, uHotSym, uHotAmp, uHotT;
float hotD(vec3 p, vec3 c){ vec3 q = p; if (uHotSym > 0.5) q.x = sign(c.x) * abs(q.x); return length(q - c); }`;
const HOT_EMIT = `
{ float dh = min(hotD(vWP, uHotA), hotD(vWP, uHotB)) / uHotR;
  float core = exp(-dh * dh * 2.5);
  float rings = pow(0.5 + 0.5 * sin(dh * 6.0 - uHotT * 3.2), 10.0) * smoothstep(1.8, 0.2, dh);
  totalEmissiveRadiance += uHotCol * uHotAmp * (core * 0.35 + rings * 0.9); }`;
// под подсветкой кузов сам темнеет и окрашивается в её цвет: иначе на белой машине свечение сливается с краской
const HOT_TINT = `
{ float dh0 = min(hotD(vWP, uHotA), hotD(vWP, uHotB)) / uHotR;
  float k = clamp(exp(-dh0 * dh0 * 1.6) * uHotAmp, 0.0, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, uHotCol * 0.32, k * 0.85); }`;
function addWP(sh) {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
}
function hotify(m) {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, H);
    addWP(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + HOT_DECL)
      .replace('#include <color_fragment>', '#include <color_fragment>' + HOT_TINT)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + HOT_EMIT);
  };
  m.customProgramCacheKey = () => 'hot';
  return m;
}

/* ---------- лак: два состояния и линия мойки/полировки между ними ---------- */
const st = (n, c, r, m, cc, ccr, d = 0, ir = 0, glow = 0xffffff) => ({ n, col: new THREE.Color(c), v: [r, m, cc, ccr, d, ir], glow: new THREE.Color(glow) });
const S = {
  gloss: st('Белый · лак', 0xe6e6e2, .26, .05, 1, .03),
  ceramic: st('Белый · керамика', 0xf0efea, .14, .08, 1, 0, 0, .35),
  stealth: st('Белый · сатин', 0xd9d7d1, .52, .02, .25, .45),
};
const SW = [
  st('Белый', 0xe6e6e2, .26, .05, 1, .03, 0, 0, 0xffffff),
  st('Чёрный', 0x0b0b0d, .2, .55, 1, .02, 0, .3, 0xcfe6ff),
  st('Серебристый', 0xa9acb1, .3, .85, 1, .03, 0, 0, 0xcfe6ff),
  st('Синий', 0x0f275a, .28, .6, 1, .02, 0, 0, 0x6fa8ff),
  st('Красный', 0x7a0d12, .3, .5, 1, .02, 0, 0, 0xff6a5c),
  st('Оранжевый', 0xd2561c, .32, .25, 1, .02, 0, 0, 0xffa060),
];
SW.forEach((s, i) => s.css = ['#ecebe6', '#111114', 'linear-gradient(135deg,#fff,#8d9097 45%,#e6e8ec 60%,#5d6068)', '#1a3b7a', '#8e1a1f', '#e0561c'][i]);
const U = {
  uColA: { value: new THREE.Color() }, uColB: { value: new THREE.Color() }, uMatA: { value: new THREE.Vector4() }, uMatB: { value: new THREE.Vector4() },
  uXA: { value: new THREE.Vector2() }, uXB: { value: new THREE.Vector2() }, uWipe: { value: -9 }, uGlow: { value: 0 }, uGlowCol: { value: new THREE.Color() },
};
const paint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: .05, roughness: .26, clearcoat: 1, clearcoatRoughness: .03,
  iridescence: HQ ? 1 : 0, iridescenceIOR: 1.35, iridescenceThicknessRange: [100, 420] });
paint.onBeforeCompile = sh => {
  Object.assign(sh.uniforms, U, H);
  addWP(sh);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
${HOT_DECL}
uniform vec3 uColA, uColB, uGlowCol; uniform vec4 uMatA, uMatB; uniform vec2 uXA, uXB; uniform float uWipe, uGlow;
${NOISE}`)
    .replace('#include <color_fragment>', `#include <color_fragment>
float nw = 1.0 - smoothstep(uWipe - 0.012, uWipe + 0.012, vWP.z);
vec4 pm = mix(uMatA, uMatB, nw); vec2 px = mix(uXA, uXB, nw);
// грязь: пятнами, гуще внизу — брызги из-под колёс
float dirt = px.x * smoothstep(0.3, 0.8, n3(vWP * 2.6) * 0.6 + n3(vWP * 9.0) * 0.4 + smoothstep(1.1, 0.35, vWP.y) * 0.45);
diffuseColor.rgb = mix(mix(uColA, uColB, nw), vec3(0.19, 0.15, 0.105), dirt * 0.85);` + HOT_TINT)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = pm.x + dirt * 0.3;')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = pm.y;')
    .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
material.clearcoat = pm.z * (1.0 - dirt * 0.8);
material.clearcoatRoughness = clamp(pm.w + dirt * 0.35, 0.0525, 1.0);
#ifdef USE_IRIDESCENCE
material.iridescence = px.y;
#endif`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float gd = abs(vWP.z - uWipe);
totalEmissiveRadiance += uGlowCol * uGlow * (exp(-gd * 40.0) * 1.6 + exp(-gd * 5.0) * 0.12);` + HOT_EMIT);
};
paint.customProgramCacheKey = () => 'paint';
function side(k, a, b = a, t = 0) {
  U['uCol' + k].value.lerpColors(a.col, b.col, t);
  const v = a.v.map((x, i) => mix(x, b.v[i], t));
  U['uMat' + k].value.set(v[0], v[1], v[2], v[3]); U['uX' + k].value.set(v[4], v[5]);
}

/* ---------- свет: полоса-инспекционка идёт за курсором ---------- */
const bar = new THREE.RectAreaLight(0xfff6ea, 0, 5, 0.3);
scene.add(bar);

/* ---------- надпись за машиной ---------- */
const word = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
  uniforms: { map: { value: null }, uRev: { value: 0 }, uOp: { value: 0 } }, transparent: true, depthWrite: false, toneMapped: false,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D map; uniform float uRev, uOp; varying vec2 vUv;
    void main(){
      vec2 uv = vUv; uv.y -= (1.0 - uRev) * 0.18;
      vec4 t = texture2D(map, uv);
      float m = smoothstep(uv.y - 0.12, uv.y, uRev * 1.12) * step(0.0, uv.y);
      gl_FragColor = vec4(t.rgb, t.a * m * uOp);
      #include <colorspace_fragment>
    }`,
}));
word.renderOrder = 3;
scene.add(word);
let wordTall = null;
function buildWord(tall) {
  wordTall = tall;
  const lines = ['VESTA'];                       // и на телефоне одной строкой: «VES / TA» смотрелось криво
  const cv = document.createElement('canvas'), g = cv.getContext('2d');
  const W = 2048, font = s => `900 ${s}px Unbounded, "Arial Black", sans-serif`;
  g.font = font(100);
  const w100 = Math.max(...lines.map(s => g.measureText(s).width));
  const fs = Math.floor(100 * (W * 0.98) / w100), lh = fs * 0.86;
  cv.width = W; cv.height = Math.ceil(lh * lines.length + fs * 0.08);
  g.font = font(fs); g.fillStyle = '#ECE8DF'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  lines.forEach((s, i) => g.fillText(s, W / 2, lh * (i + 1) - fs * 0.04));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  word.material.uniforms.map.value?.dispose();
  word.material.uniforms.map.value = t;
  word.userData.ratio = cv.height / W;
}

/* ---------- номер: свой вместо оригинального ---------- */
function plateTex() {
  const cv = document.createElement('canvas'); cv.width = 800; cv.height = 172;
  const g = cv.getContext('2d');
  g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 800, 172);
  g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(6, 6, 788, 160);
  g.fillStyle = '#111'; g.font = '700 112px Unbounded, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('VESTA', 400, 92);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false;
  return t;
}

/* ---------- машина ---------- */
const car = new THREE.Group();
car.rotation.y = Math.PI;                       // перёд к −z, как у машины в референсе: позы камеры те же
car.scale.setScalar(S_CAR);
scene.add(car);
let ready = false, body = null, wheels = [], mirCar = null;
const MAT = {
  glass: new THREE.MeshPhysicalMaterial({ color: 0x050608, metalness: 0, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.4 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x111113, metalness: 0.1, roughness: 0.5 }),
  black: new THREE.MeshStandardMaterial({ color: 0x050506, metalness: 0, roughness: 0.85 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x9a9da3, metalness: 1, roughness: 0.22 }),
  metal2: new THREE.MeshStandardMaterial({ color: 0x2a2b2e, metalness: 1, roughness: 0.32 }),
  tyre: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, metalness: 0, roughness: 0.9 }),
  head: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe4eeff, emissiveIntensity: 1.2, roughness: 0.1 }),
  tail: new THREE.MeshStandardMaterial({ color: 0x400404, emissive: 0xff1a0e, emissiveIntensity: 1.6, roughness: 0.2 }),
  brake: new THREE.MeshPhysicalMaterial({ color: 0x2a0306, roughness: 0.12, clearcoat: 1 }),
  plate: new THREE.MeshStandardMaterial({ map: plateTex(), roughness: 0.5 }),
};
Object.values(MAT).forEach(hotify);
// материалы модели (проверено в ?mat): dark3 — стекло и решётка, dark1/dark2 — пластик и шины, chrome1/2 — хромированная «X»-обвязка
const BY_NAME = { paint1: paint, paint2: paint, paint3: paint, dark1: MAT.trim, dark2: MAT.tyre, dark3: MAT.glass,
  chrome1: MAT.metal, chrome2: MAT.metal2, plate: MAT.plate, lights: MAT.head, tailights: MAT.tail, brakelights: MAT.brake };
// ?mat — отладка: каждый материал модели своим цветом
const DEBUG_MAT = Q.has('mat');
new GLTFLoader().load('m/vesta.glb', gltf => {
  const m = gltf.scene;
  const dbg = {};
  m.traverse(o => {
    if (o.name === 'shadow') { o.visible = false; return; }
    if (o.name === 'body') body = o;
    if (/^(FL|FR|RL|RR)$/.test(o.name)) wheels.push(o);
    if (!o.isMesh) return;
    // низкополигональная модель: сглаживаем нормали, но острые рёбра оставляем
    o.geometry = toCreasedNormals(o.geometry, THREE.MathUtils.degToRad(38));
    const n = o.material.name;
    if (DEBUG_MAT) {
      dbg[n] ??= new THREE.MeshBasicMaterial({ color: Q.get('mat') ? (Q.get('mat') === n ? 0xff2020 : 0x444444) : new THREE.Color().setHSL(Object.keys(dbg).length / 12, 0.8, 0.55) });
      o.material = dbg[n];
    } else o.material = BY_NAME[n] || MAT.trim;
  });
  if (DEBUG_MAT) window.__dbg = name => { Object.entries(dbg).forEach(([n, mm]) => mm.color.set(n === name ? 0xff2020 : 0x444444)); return Object.keys(dbg); };
  car.add(m);
  car.updateMatrixWorld(true);
  if (HQ) {                              // отражение в наливном полу: та же машина вверх колёсами под полупрозрачным полом
    const mir = mirCar = car.clone(); mir.scale.y = -S_CAR; scene.add(mir);
    mir.traverse(o => /^(FL|FR|RL|RR)$/.test(o.name) && wheels.push(o));
  }
  wheels.forEach(w => w.userData.rx = w.rotation.x);
  placeOpts();
  // старт только когда шрифт уже есть: иначе надпись VESTA перерисуется другим шрифтом прямо во время появления
  fontsReady.then(() => {
    wordTall = null; layout(); MAT.plate.map = plateTex();
    renderer.compile(scene, camera);
    renderer.render(scene, camera);             // прогрев: все текстуры и шейдеры уходят в видеокарту до показа
    ready = true;
    window.__ready = true;
    if (RENDER) $('.load').style.display = 'none';   // при съёмке кадр начинается сразу со студии
    $('.load .t i').style.setProperty('--p', 1);
    if (Q.has('skip')) go();
    else if (!RENDER) setTimeout(() => $('.load').classList.add('ready'), 350);
  });
}, e => e.total && $('.load .t i').style.setProperty('--p', (e.loaded / e.total * 0.9).toFixed(3)));

/* ---------- страница: секции, прокрутка, цвета ---------- */
const lenis = new Lenis({ autoRaf: false, lerp: 0.085, wheelMultiplier: 0.9 });
document.querySelectorAll('[data-split]').forEach(el => {
  el.innerHTML = el.textContent.trim().split(/\s+/).map((w, i) => `<span class="w"><span style="--i:${i}">${w}</span></span>`).join(' ');
});
const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && e.target.classList.add('in')), { threshold: 0.2 });
document.querySelectorAll('.card').forEach(el => io.observe(el));

// spin — камера при перекраске уходит на другой ракурс: первый клик к корме, второй в профиль, дальше по очереди
let sel = 0, click = null, shown = SW[0], nClick = 0, spin = 0, spin0 = 0, spinT = 0, spinAt = -1e9;
const swBox = $('.sw');
SW.forEach((s, i) => {
  const b = document.createElement('button');
  b.innerHTML = `<i style="--c:${s.css}"></i>${s.n}`;
  b.setAttribute('aria-pressed', i === sel);
  b.onclick = () => {
    if (i === sel) return;
    click = { from: shown, t0: now };
    spin0 = spin; spinT = nClick++ % 2 ? 2.0 : 1.0; spinAt = now;
    sel = i;
    swBox.querySelectorAll('button').forEach((x, j) => x.setAttribute('aria-pressed', j === i));
  };
  swBox.append(b);
});

/* ---------- допы ---------- */
// p — точка на модели (координаты модели: перёд +z, левый борт +x), p2 — вторая точка (задние колёса);
// sym — подсветить обе стороны; el/d — как камера подлетает; fx — особая реакция машины;
// say — фраза (media/say-*.mp3, нарезка из интервью АвтоВАЗа), words — куски текста и момент в записи (мс), когда они звучат
const OPTS = [
  // доп — это «вопрос», фраза из интервью — «ответ» на него
  { t: 'Полный привод', p: [0.6, 0.2, 0.884], p2: [0.6, 0.2, -0.84], sym: 1, r: 0.36, el: 0.1, d: 7.6, col: 0x9dff00,
    say: 'zachem', words: [['Можно.', 0], ['А зачем?', 590]] },
  { t: 'Двигатель 250 л.с.', p: [0, 0.78, 0.98], r: 0.5, el: 0.3, d: 6.6, col: 0xff4a12, fx: 'engine',
    say: 'engine', words: [['Что такое двигатель', 0], ['250–300', 870], ['лошадиных сил?', 1830]] },
  { t: 'Спортивные тормоза', p: [0.6, 0.2, 0.884], p2: [0.6, 0.2, -0.84], sym: 1, r: 0.22, el: 0.06, d: 7.0, col: 0xff1f3d, fx: 'tail',
    say: 'brakes', words: [['Нужны очень', 0], ['крутые тормоза.', 420]] },
  { t: 'Новая платформа', p: [0, 0.12, 0.0], r: 1.3, el: 0.16, d: 8.2, col: 0x5a6bff, keep: 1,
    say: 'dev', words: [['И у АвтоВАЗа', 0], ['есть разработки.', 820]] },
  { t: 'Электроусилитель руля', p: [0.3, 0.8, 0.55], r: 0.3, el: 0.34, d: 6.0, col: 0xffc400,
    say: 'story', words: [['Это отдельная', 0], ['частная история.', 550]] },
  { t: 'Качество сборки', p: [0.6, 0.55, 0.0], sym: 1, r: 0.7, el: 0.1, d: 7.6, col: 0xff2bd6,
    say: 'quality', words: [['Это очень', 0], ['качественный автомобиль.', 380]] },
  { t: 'Шильдик LADA', p: [0, 0.56, 1.44], r: 0.13, el: 0.06, d: 5.6, col: 0xffc400, fx: 'head',
    say: 'legend', words: [['Настолько', 0], ['легендарно.', 450]] },
];
OPTS.forEach(o => { o.a = new Audio(o.say === 'zachem' ? 'media/zachem.mp3' : `media/say-${o.say}.mp3`); o.a.preload = 'auto'; });
const optBox = $('.opts');
let hov = -1, hoverW = 0, hotT = 0, soundOn = true, sayEnd = -1e9, dwell = null;
OPTS.forEach((o, i) => {
  o.colC = new THREE.Color(o.col);
  const li = document.createElement('li'), b = document.createElement('button');
  b.type = 'button';
  b.style.setProperty('--hc', '#' + o.colC.getHexString());
  b.innerHTML = `<span class="n">${String(i + 1).padStart(2, '0')}</span><span class="t">${o.t}</span><span class="q"></span>`;
  const enter = () => {
    hov = i; hotT = 0;
    optBox.querySelectorAll('button').forEach((x, j) => x.classList.toggle('on', j === i));
    // фраза только если курсор задержался: быстрый проход по списку не даёт очереди;
    // если уже звучит другая фраза — новая её сменит, но только после более долгой задержки
    clearTimeout(dwell);
    dwell = setTimeout(() => speak(i), DEMO ? 0 : say ? 380 : 160);   // в демо курсор останавливается точно — ждать незачем
  };
  const leave = () => { clearTimeout(dwell); if (hov === i) { hov = -1; b.classList.remove('on'); } };
  b.addEventListener('pointerenter', enter);
  b.addEventListener('focus', enter);
  b.addEventListener('pointerleave', e => e.pointerType === 'mouse' && leave());
  b.addEventListener('blur', leave);
  b.addEventListener('click', () => { enter(); clearTimeout(dwell); speak(i); });
  li.append(b); optBox.append(li);
});
// слова у курсора: под углом, каждый кусок своим цветом
const POP_COL = ['#ff3d7f', '#ff2a2a', '#ffd400', '#3df0ff', '#a6ff3d', '#b388ff', '#ff8a1f'];
let ptrX = innerWidth * 0.5, ptrY = innerHeight * 0.5, lastCol = -1;
addEventListener('pointermove', e => { ptrX = e.clientX; ptrY = e.clientY; }, { passive: true });
addEventListener('pointerdown', e => { ptrX = e.clientX; ptrY = e.clientY; }, { passive: true });
function popWord(t, k) {
  const el = document.createElement('div');
  let c; do c = Math.floor(Math.random() * POP_COL.length); while (c === lastCol);
  lastCol = c;
  const r = (Math.random() * 2 - 1) * 18 + (k % 2 ? 6 : -6);
  el.className = 'pop'; el.textContent = t;
  el.style.cssText = `--r:${r.toFixed(1)}deg;--c:${POP_COL[c]}`;
  document.body.append(el);
  // фраза начинается справа от курсора и идёт лесенкой вниз; по реальной ширине не даём ей вылезти за край
  const w = el.offsetWidth, h = el.offsetHeight;
  // на телефоне палец стоит на списке — слова вылетают выше, в свободном месте под машиной, а не поверх заголовка
  const ax = TOUCH ? innerWidth / 2 - w / 2 - 30 : ptrX, ay = TOUCH ? innerHeight * 0.46 : ptrY;
  const x = clamp(ax + 40 + w / 2 + (k % 2) * 36 + (Math.random() - 0.5) * 20, w / 2 + 16, innerWidth - w / 2 - 16);
  const y = clamp(ay - 46 + k * (TOUCH ? 46 : 58) + (Math.random() - 0.5) * 16, h / 2 + 50, innerHeight - h / 2 - 30);
  el.style.left = x + 'px'; el.style.top = y + 'px';
  el.addEventListener('animationend', () => el.remove());
}
// слова привязаны к позиции воспроизведения: звук может стартовать с задержкой, а слово должно совпасть с голосом
let say = null;
function speak(i) {
  const o = OPTS[i];
  if (say?.o === o) return;                         // эта фраза уже звучит
  if (!say && !DEMO && now - sayEnd < 300) return;  // короткая пауза между фразами
  if (say) { say.o.a.pause(); say = null; }         // другая фраза — обрываем, наложения не будет
  say = { o, t0: now, audio: false, pending: soundOn && !RENDER, shown: 0 };
  if (RENDER) { (window.__cues ??= []).push({ t: now, src: o.a.src.split('/').pop() }); return; }
  if (!soundOn) return;
  const me = say;
  o.a.currentTime = 0;
  o.a.play().then(() => { if (say === me) { me.audio = true; me.pending = false; } else o.a.pause(); })
    .catch(() => { me.pending = false; me.t0 = now; armUnlock(); });   // браузер не дал звук без клика — слова всё равно покажем
}
function sayTick() {
  if (!say) return;
  const { o } = say, W = o.words;
  const el = say.audio ? o.a.currentTime * 1000 : now - say.t0;
  while (say.shown < W.length && el >= W[say.shown][1] && !(say.pending && say.shown > 0)) popWord(W[say.shown][0], say.shown++);
  const done = say.audio ? o.a.ended || o.a.paused
    : RENDER ? el >= o.a.duration * 1000 + 30                     // при съёмке фраза «звучит» ровно столько, сколько длится запись
    : !say.pending && el > W[W.length - 1][1] + 900;
  if ((say.shown === W.length && done) || now - say.t0 > 8000) { say = null; sayEnd = now; }
}
// браузер разрешает звук только после клика/нажатия: первый же клик по странице его открывает
let unlocked = false;
function unlockAll() {
  OPTS.forEach(({ a }) => { a.muted = true; a.play().then(() => { a.pause(); a.currentTime = 0; a.muted = false; }).catch(() => { a.muted = false; }); });
}
function armUnlock() {
  if (unlocked) return;
  const u = () => {
    unlocked = true;
    unlockAll();
    ['pointerdown', 'keydown', 'touchstart'].forEach(t => removeEventListener(t, u, true));
  };
  ['pointerdown', 'keydown', 'touchstart'].forEach(t => addEventListener(t, u, true));
}
armUnlock();
const hotWorld = new THREE.Vector3();
function placeOpts() {
  // точки модели -> мир (после поворота и масштаба машины)
  OPTS.forEach(o => {
    o.A = body.localToWorld(new THREE.Vector3(...o.p));
    o.B = o.p2 ? body.localToWorld(new THREE.Vector3(...o.p2)) : o.A.clone();
    o.c = o.A.clone().add(o.B).multiplyScalar(0.5);
  });
}

/* ---------- звук ---------- */
const snd = $('.snd');
function setSound(v) { soundOn = v; snd.setAttribute('aria-pressed', v); video.muted = !v; if (!v && say) say.o.a.pause(); }
snd.addEventListener('click', () => setSound(!soundOn));

/* ---------- хук: ролик -> студия ---------- */
const hook = $('.hook'), video = hook.querySelector('video');
let hookOn = false;
function startHook(sound) {
  setSound(sound);
  // разблокировать реплики на iOS: короткий беззвучный старт в момент нажатия
  unlockAll();
  hook.hidden = false; hookOn = true;
  document.body.classList.add('go');
  lenis.stop();
  video.currentTime = 0;
  video.play().catch(endHook);
}
document.querySelectorAll('.start button').forEach(b => b.addEventListener('click', () => startHook(b.dataset.sound === '1')));
function endHook() {
  if (!hookOn) return;
  hookOn = false;
  hook.classList.add('out');
  setTimeout(() => { video.pause(); hook.hidden = true; }, 1500);
  lenis.start();
  go();
}
video.addEventListener('ended', endHook);
video.addEventListener('error', endHook);
video.addEventListener('timeupdate', () => hook.style.setProperty('--p', (video.currentTime / (video.duration || 1)).toFixed(3)));
// за полсекунды до конца ролика студия уже начинает просвечивать сквозь последний кадр
video.addEventListener('timeupdate', () => video.duration && video.duration - video.currentTime < 0.6 && endHook());
hook.querySelector('.skip').addEventListener('click', endHook);
addEventListener('wheel', e => hookOn && e.deltaY > 8 && endHook(), { passive: true });
let ty0 = 0;
addEventListener('touchstart', e => ty0 = e.touches[0].clientY, { passive: true });
addEventListener('touchmove', e => hookOn && ty0 - e.touches[0].clientY > 30 && endHook(), { passive: true });
addEventListener('keydown', e => hookOn && /^( |Enter|Escape|ArrowDown|PageDown)$/.test(e.key) && endHook());

const secs = ['colour', 'dops'].map(id => ({ id, el: document.getElementById(id) }));
let vh = innerHeight, maxY = 1, K = [], tall = false;
// позы камеры: азимут, высота (рад), дистанция, точка взгляда по высоте, сдвиг машины по экрану (доли ширины, высоты)
// первая поза — почти анфас и низко, как последний кадр хука
const POSE = {
  // анфас (хук) -> облёт к корме 3/4 (цвет) -> перед 3/4 (допы); последняя поза = допы, чтобы в конце страницы камера стояла
  wide: [[3.24, .05, 8.6, .78, 0, .03], [5.75, .16, 8.6, .7, -.2, 0], [8.25, .12, 10.2, .72, .2, 0], [8.25, .12, 10.2, .72, .2, 0]],
  tall: [[3.24, .17, 8.2, .78, 0, -.02], [5.75, .18, 8.6, .7, 0, .13], [8.25, .14, 10.0, .72, 0, .17], [8.25, .14, 10.0, .72, 0, .17]],
};
// высота холста на телефоне — «большой» экран (адресная строка спрятана): когда Safari прячет/показывает строку,
// холст не меняет размер и камера не прыгает; на компьютере — просто окно
const lvhProbe = Object.assign(document.createElement('div'), { style: 'position:fixed;top:0;height:100lvh;width:0;visibility:hidden;pointer-events:none' });
document.body.append(lvhProbe);
let rw = 0, rh = 0, bandW = 1;
function layout() {
  vh = innerHeight;
  const nw = innerWidth, nh = TOUCH ? Math.max(innerHeight, lvhProbe.offsetHeight || 0) : innerHeight;
  if (nw !== rw || nh !== rh) { rw = nw; rh = nh; renderer.setSize(rw, rh, false); }
  bandW = $('.band div').offsetWidth / 2 || 1;
  const asp = rw / rh;
  tall = asp < 0.9;
  const k = tall ? Math.pow(1.6 / asp, 0.32) : 1;
  camera.aspect = asp;
  camera.fov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(15)) * k) * 180 / Math.PI;
  camera.userData.k = k;
  camera.updateProjectionMatrix();
  maxY = Math.max(1, document.documentElement.scrollHeight - vh);
  secs.forEach(s => { const r = s.el.getBoundingClientRect(); s.top = r.top + scrollY; s.h = r.height; });
  K = [0, ...secs.map(s => s.top + s.h / 2 - vh / 2), maxY];
  if (wordTall !== tall) buildWord(tall);
  // надпись: за машиной относительно первой позы, почти во всю ширину кадра
  const p = POSE[tall ? 'tall' : 'wide'][0], back = 5.5, dist = p[2] * k + back;
  const w = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * asp * (tall ? 0.9 : 0.94);
  word.scale.set(w, w * word.userData.ratio, 1);
  word.position.set(-Math.sin(p[0]) * back, tall ? 1.75 : 1.45, -Math.cos(p[0]) * back);
  word.rotation.y = p[0];
  pU.uPx.value = renderer.getPixelRatio() * rh / 900;
}
// setPixelRatio пересоздаёт буфер — только если плотность и правда поменялась (иначе мигание при каждом скрытии адресной строки)
addEventListener('resize', () => { if (!slow) { const d = dprCap(); if (d !== dpr) { dpr = d; renderer.setPixelRatio(dpr); rw = 0; } } layout(); });
const fontsReady = Promise.race([document.fonts.load('900 100px Unbounded').catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
layout();


/* ---------- курсор ---------- */
let px = 0, py = 0, lastPtr = -1e9, now = 0;
addEventListener('pointermove', e => { px = e.clientX / innerWidth * 2 - 1; py = e.clientY / innerHeight * 2 - 1; lastPtr = now; }, { passive: true });

/* ---------- вступление: свет включается по очереди ---------- */
let t0 = null;
function go() { if (t0 === null && ready) { t0 = now; document.body.classList.add('go', 'played'); } }
window.__go = () => { if (ready) go(); return ready; };

/* ---------- кадр ---------- */
const cam = { az: 0, el: 0, d: 0, ty: 0, sx: 0, sy: 0 }, camS = { az: null }, hp = { az: null, el: 0, d: 0, ty: 0 }, hq = { az: 0, el: 0, d: 0, ty: 0 }, dir = new THREE.Vector3(), tgt = new THREE.Vector3();
let ys = 0, mx = 0, my = 0, cmx = 0, cmy = 0, last = null, slow = 0, frames = 0, fxHead = 0, fxTail = 0, fxWheel = 0, optI = 0;
const band = $('.band div'), cards = [...document.querySelectorAll('.card')];
function local(i, y) { const s = secs[i]; return (y - (s.top - vh / 2)) / s.h; }
function frame(t) {
  requestAnimationFrame(frame);
  now = t;
  const dt = last === null ? 1 / 60 : Math.min((t - last) / 1000, 0.1);
  last = t;
  lenis.raf(t);
  const ti = t0 === null ? 0 : (t - t0) / 1000;
  const T = t / 1000;

  // включение света
  let on = 0;
  cells.forEach((c, i) => {
    // ровная волна от центра к краям: каждая трубка разгорается за 0,5 с, без мигания
    const s = 0.3 + c.d * 0.9 + c.h * 0.08, u = ti - s;
    hexOn[i] = t0 === null ? 0 : sstep(0, 0.5, u);
    on += hexOn[i];
  });
  rig.geometry.attributes.aOn.needsUpdate = true;
  const light = on / cells.length;
  scene.environmentIntensity = Math.max(light, 0.06);   // до включения машину видно только в красной полосе
  bgU.uLight.value = light; pU.uLight.value = light;
  bgU.uTime.value = pU.uTime.value = redU.uTime.value = T;
  word.material.uniforms.uRev.value = sstep(1.1, 2.3, ti);
  word.material.uniforms.uOp.value = light * (1 - sstep(0.12, 0.45, ys / (K[1] || 1)));
  if (ti > 1.7) $('.hero').classList.add('in');
  if (ti > 2.6) document.body.classList.add('on');
  document.body.classList.toggle('past', ys > vh * 0.6);

  // прокрутка -> поза камеры
  ys += (lenis.animatedScroll - ys) * (1 - Math.exp(-dt * 7));
  const P = POSE[tall ? 'tall' : 'wide'];
  let i = 0; while (i < K.length - 2 && ys > K[i + 1]) i++;
  let f = sstep2(0.06, 0.94, (ys - K[i]) / Math.max(1, K[i + 1] - K[i]));
  let a = P[i], b = P[i + 1], fly = false;
  // демо: облёт от первого кадра сразу к допам одним движением, без остановки на позе «цвета» (иначе два рывка)
  if (DEMO && ys < K[2]) { a = P[0]; b = P[2]; f = clamp((ys - K[0]) / Math.max(1, K[2] - K[0])); fly = true; }
  // ракурс после перекраски держится за позой «цвета» и плавно растворяется при переходе к соседним
  spin = mix(spin0, spinT, sstep2(0, 1, (t - spinAt) / 1500));
  const off = j => j === 1 && !fly ? spin : 0;
  cam.az = mix(a[0] + off(i), b[0] + off(i + 1), f); cam.el = mix(a[1], b[1], f); cam.d = mix(a[2], b[2], f);
  cam.ty = mix(a[3], b[3], f); cam.sx = mix(a[4], b[4], f); cam.sy = mix(a[5], b[5], f);
  redU.uOn.value = 1 - sstep(vh * 0.1, vh * 0.7, ys);   // полоса из хука живёт только на первом экране
  bgU.uRed.value = 1 - sstep(0, vh, ys);

  // допы: камера подлетает к выбранной опции, пока раздел на экране
  const dl = local(1, ys), inD = sstep(-0.08, 0.12, dl) * (1 - sstep(0.82, 1.0, dl));
  if (hov >= 0) optI = hov;
  hoverW = damp(hoverW, hov >= 0 ? inD : 0, 1.8, dt);
  hotT += dt;
  const o = OPTS[optI];
  if (o?.A && hoverW > 0.001) {
    // симметричную опцию показываем с той стороны, где уже стоит камера
    const sx = o.p[0] && Math.sign(Math.sin(cam.az)) !== Math.sign(o.c.x) ? -1 : 1;
    let oaz = o.keep ? cam.az : Math.atan2(o.c.x * sx * 1.6, o.c.z);   // keep — смотрим с того же ракурса, что и раздел
    const ref = hp.az ?? cam.az;
    oaz += Math.round((ref - oaz) / TAU) * TAU;
    const od = o.d * (tall ? 1.6 : 1.3), oty = clamp(o.c.y, 0.45, 1.2);
    const to = { az: oaz, el: o.el, d: od, ty: oty };
    if (hp.az === null || hoverW < 0.02) { Object.assign(hp, to); Object.assign(hq, to); }
    else {
      // два звена сглаживания: камера к новому допу трогается с места мягко, а не сразу на полной скорости
      const hr = DEMO ? 4.5 : 2.8;
      for (const k in to) { hq[k] = damp(hq[k], to[k], hr, dt); hp[k] = damp(hp[k], hq[k], hr, dt); }
    }
    const w = sstep(0, 1, hoverW);
    cam.az = mix(cam.az, hp.az, w); cam.el = mix(cam.el, hp.el, w); cam.d = mix(cam.d, hp.d, w); cam.ty = mix(cam.ty, hp.ty, w);
    H.uHotA.value.copy(o.A); H.uHotB.value.copy(o.B);
    H.uHotR.value = o.r * S_CAR; H.uHotSym.value = o.sym ? 1 : 0;
    H.uHotCol.value.copy(o.colC);
  } else hp.az = null;
  // подсветка новой опции разгорается, а не появляется рывком; без пульсации
  H.uHotAmp.value = hoverW * sstep(0, 0.45, hotT);
  H.uHotT.value = hotT;
  fxHead += ((hov >= 0 && (o.fx === 'head' || o.fx === 'engine') ? inD : 0) - fxHead) * (1 - Math.exp(-dt * 6));
  fxTail += ((hov >= 0 && o.fx === 'tail' ? inD : 0) - fxTail) * (1 - Math.exp(-dt * 6));
  fxWheel += ((hov >= 0 && o.fx === 'wheels' ? inD : 0) - fxWheel) * (1 - Math.exp(-dt * 2));
  MAT.head.emissiveIntensity = 1.2 + fxHead * 6;
  MAT.tail.emissiveIntensity = 1.6 + fxTail * 5;
  wheels.forEach(w => { w.userData.rx += dt * fxWheel * 9; w.rotation.x = w.userData.rx; });

  // курсор или сам по себе: полоса света ходит вдоль кузова
  const auto = t - lastPtr > 2500;
  const tx = auto ? Math.sin(T * 0.55) * 0.85 : px, ty = auto ? -0.25 + Math.sin(T * 0.37) * 0.25 : py;
  mx += (tx - mx) * (1 - Math.exp(-dt * 3)); my += (ty - my) * (1 - Math.exp(-dt * 3));
  const intro = 1 - Math.pow(1 - clamp(ti / 3.6), 3);
  // камера стоит: сама по себе не качается, курсор сдвигает её едва заметно
  cmx = damp(cmx, px, 1.6, dt); cmy = damp(cmy, py, 1.6, dt);
  const still = 1 - hoverW * 0.8;
  if (camS.az === null) Object.assign(camS, cam);
  else for (const k of ['az', 'el', 'd', 'ty', 'sx', 'sy']) camS[k] = damp(camS[k], cam[k], 3.4, dt);
  const az = camS.az + cmx * 0.035 * still - 0.5 * (1 - intro);
  const d = camS.d * camera.userData.k * (1 + 0.45 * (1 - intro));
  // камера всегда под сотами
  const el = Math.min(clamp(camS.el - cmy * 0.02 * still + 0.08 * (1 - intro), 0.02, 1.2), Math.asin(clamp((CEIL - 0.8 - camS.ty) / d, -1, 1)));
  dir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  tgt.set(0, camS.ty, 0.1);
  camera.position.copy(tgt).addScaledVector(dir, d);
  camera.lookAt(tgt);
  const W = rw, Hh = rh;
  camera.setViewOffset(W, Hh, -camS.sx * W, camS.sy * Hh, W, Hh);

  // полоса света: в стороне камеры, сдвиг по курсору
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  bar.position.copy(tgt).addScaledVector(dir.clone().setY(0).normalize(), 2.6).addScaledVector(right, mx * 3.4);
  bar.position.y = 3.0 - my * 1.2;
  bar.lookAt(tgt.x, 0.5, tgt.z);
  bar.intensity = 14 * sstep(1.4, 2.6, ti);
  bgU.uGlowDir.value.copy(bar.position).normalize();

  // лак: выбранный цвет; после клика новый цвет проходит по кузову от носа к корме
  let A = SW[sel], B = SW[sel], w = 1, g = B.glow;
  if (click) {
    const c = clamp((t - click.t0) / 1200);
    A = click.from; w = c * c * (3 - 2 * c);
    if (c >= 1) click = null;
  }
  side('A', A); side('B', B);
  U.uWipe.value = -2.7 + 5.4 * w;
  U.uGlow.value = w > 0 && w < 1 ? Math.pow(Math.sin(Math.PI * w), 0.4) * 2.2 : 0;
  shown = w > .5 ? B : A;
  if (g) U.uGlowCol.value.copy(g);

  // телефон: уходящая карточка гаснет, чтобы не закрывать машину, пока въезжает следующая
  if (tall) { const bs = cards.map(c => c.getBoundingClientRect().bottom); cards.forEach((c, j) => { c.style.opacity = sstep(vh * 0.5, vh * 0.85, bs[j]).toFixed(3); }); }

  sayTick();
  // бегущая строка едет вместе со скроллом
  band.style.transform = `translate3d(${-((lenis.animatedScroll * 0.35) % bandW)}px,0,0)`;

  // если видеокарта не тянет — меньше пикселей (до двух раз)
  if (t0 !== null && ti > 0.4 && ti < 8 && slow < 2) {
    frames = dt > 1 / 42 ? frames + 1 : Math.max(0, frames - 1);
    if (frames > 20) { slow++; frames = 0; dpr = Math.max(TOUCH ? 0.85 : 1, dpr * 0.75); renderer.setPixelRatio(dpr); layout(); }
  }
  if (window.__cam) window.__dbg = [cam.az, camS.az, hoverW, hp.az, cmx, ys, hov];
  renderer.render(scene, camera);
}
/* ---------- демо для записи видео: ?demo ----------
   Кнопка «Запустить демо» -> отсчёт 3-2-1 -> хук -> студия -> облёт -> мойка -> три цвета -> все восемь допов -> затемнение.
   Курсор нарисован в странице и ездит по плавным дугам, системный курсор скрыт. ?demo&nohook — без ролика в начале. */
if (Q.has('demo')) {
  const root = document.documentElement;
  root.classList.add('demo');
  const ease = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const until = (fn, max = 1e5) => new Promise(r => { const s0 = performance.now(); (function c() { fn() || performance.now() - s0 > max ? r() : setTimeout(c, 30); })(); });
  const vcur = document.createElement('div');
  vcur.className = 'vcur';
  vcur.innerHTML = '<svg viewBox="0 0 24 26"><path d="M3 2v19l5-4.6 3.6 7.6 3.3-1.5-3.6-7.5H18z" fill="#fff" stroke="#0a0a0a" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  const fade = Object.assign(document.createElement('div'), { className: 'fadeout' });
  const cd = Object.assign(document.createElement('div'), { className: 'cd' });
  document.body.append(vcur, fade, cd);
  let cx = innerWidth * 0.74, cy = innerHeight * 0.6, hoverEl = null;
  // track = false: курсор в пути, наведение не срабатывает — засчитывается только точка, где он остановился
  const cursorAt = (x, y, track = true) => {
    cx = x; cy = y;
    vcur.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
    dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'mouse' }));
    if (!track) return;
    const el = document.elementFromPoint(x, y)?.closest('.opts button, .sw button') || null;
    if (el !== hoverEl) {
      hoverEl?.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
      hoverEl = el;
      el?.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    }
  };
  // курсор идёт по лёгкой дуге, разгоняется и тормозит — как рука, а не робот
  const glide = (x, y, ms) => {
    const x0 = cx, y0 = cy, dx = x - x0, dy = y - y0, len = Math.hypot(dx, dy) || 1;
    ms ??= clamp(450 + len * 0.7, 650, 1500);
    const bend = Math.min(70, len * 0.16), qx = x0 + dx / 2 + dy / len * bend, qy = y0 + dy / 2 - dx / len * bend;
    return new Promise(r => {
      const s0 = performance.now();
      const step = n => { const e = ease(clamp((n - s0) / ms)), u = 1 - e;
        cursorAt(u * u * x0 + 2 * u * e * qx + e * e * x, u * u * y0 + 2 * u * e * qy + e * e * y, e >= 1);
        e < 1 ? requestAnimationFrame(step) : r(); };
      requestAnimationFrame(step);
    });
  };
  const press = async () => {
    vcur.classList.add('down', 'tap'); await wait(120);
    hoverEl?.click(); vcur.classList.remove('down');
    setTimeout(() => vcur.classList.remove('tap'), 600);
  };
  // easeSine — пик скорости в 1,57 раза выше средней (у ease — в 3): для облёта, где важна ровная скорость поворота
  const easeSine = x => 0.5 - 0.5 * Math.cos(Math.PI * x);
  const scrollTo = (y, ms, easing = ease) => new Promise(r => lenis.scrollTo(y, { duration: ms / 1000, easing, lock: true, force: true, onComplete: r }));
  const secY = (i, l) => secs[i].top - vh / 2 + l * secs[i].h;
  const centerOf = el => { const b = el.getBoundingClientRect(); return [b.left + Math.min(b.width * 0.32, 150), b.top + b.height / 2]; };
  const countdown = async () => {
    for (const n of [3, 2, 1]) { cd.innerHTML = `<span>${n}</span>`; await wait(1000); }
    cd.innerHTML = '';
  };
  async function run() {
    $('.start').style.visibility = 'hidden';
    if (!RENDER) { unlockAll(); setSound(true); }
    // пока идёт демо, настоящая мышь и колесо ничего не трогают: случайное движение не испортит дубль
    ['pointermove', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave', 'pointerdown', 'pointerup', 'mousemove', 'click', 'wheel', 'touchstart', 'touchmove']
      .forEach(t => addEventListener(t, e => { if (e.isTrusted) { e.stopImmediatePropagation(); if (t === 'wheel') e.preventDefault(); } }, { capture: true, passive: false }));
    if (!RENDER) await countdown();
    if (Q.has('nohook')) go(); else startHook(true);
    await until(() => t0 !== null);
    await wait(2500);                                   // свет разгорается, надпись выезжает целиком и чуть стоит
    cursorAt(cx, cy); vcur.classList.add('on');
    // «рекламный» облёт вокруг машины одним ровным движением — и сразу к допам
    await scrollTo(secY(1, 0.5), 4000, easeSine);
    await wait(300);                                    // камера доезжает и успокаивается, потом курсор к меню
    const ob = [...optBox.querySelectorAll('button')];
    // сколько осталось звучать текущей фразе (мс)
    const remain = () => !say ? 0 : say.audio ? (say.o.a.duration - say.o.a.currentTime) * 1000 : say.o.a.duration * 1000 - (now - say.t0);
    const G = 420;                                      // перелёт курсора к следующему допу
    await glide(...centerOf(ob[0]), 600);
    for (let i = 0; i < ob.length; i++) {
      await until(() => say?.o === OPTS[i], 2500);        // фраза стартовала
      if (i === ob.length - 1) { await until(() => !say, 9000); break; }
      await until(() => remain() <= G - 30, 9000);      // курсор выезжает так, чтобы приехать ровно к концу фразы
      await glide(...centerOf(ob[i + 1]), G);
    }
    await wait(250);
    vcur.classList.remove('on');
    fade.classList.add('on');
    await wait(1450);
    window.__demoDone = true;
  }
  const st = $('.start');
  st.innerHTML = '<button class="play" type="button"><i></i>Запустить демо</button><span class="mute">включите запись экрана · пробел тоже запускает</span>';
  let started = false;
  const start = () => { if (!started && ready) { started = true; run(); } };
  window.__startDemo = start;
  st.querySelector('.play').addEventListener('click', start);
  addEventListener('keydown', e => e.code === 'Space' && $('.load').classList.contains('ready') && (e.preventDefault(), start()));
}

requestAnimationFrame(frame);
