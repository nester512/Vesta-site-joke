// Покадровая съёмка демо сайта: каждый кадр ровно через 1/60 с, сколько бы он ни рисовался.
// Время на странице подменяется (performance.now, Date.now, requestAnimationFrame, setTimeout, CSS-анимации),
// скрипт сам двигает его на шаг, ждёт отрисовку и снимает кадр. Звук не пишется: страница отдаёт журнал фраз,
// по нему build.mjs накладывает звук и приклеивает хук.
//
//   node render.mjs [кадров_максимум]        — сайт должен быть запущен на http://localhost:5173
//
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');
const W = Number(process.env.W) || 1920, H = Number(process.env.H) || 1080, FPS = 60, DSF = 2;          // рисуем в 4K и ужимаем до 1080p — чистые края без лесенки
const MAX = Number(process.argv[2]) || Infinity;
// SHOTS=2.4,5.2 — без видео, только PNG в этих секундах демо (out/shots/), например для обложки: W=1600 H=1000 SHOTS=...
const SHOTS = (process.env.SHOTS || '').split(',').filter(Boolean).map(Number).sort((a, b) => a - b);
const CAMLOG = !!process.env.CAMLOG;                 // CAMLOG=1 — без съёмки, только угол камеры по кадрам (out/cam.json) для проверки плавности
const URL = process.env.URL || 'http://localhost:5173/?demo&nohook&render' + (CAMLOG ? '&debug' : '');
mkdirSync(OUT, { recursive: true });

// виртуальные часы: до start() идут как настоящие, после — только по step()
const VT = () => {
  const realNow = performance.now.bind(performance), realRAF = requestAnimationFrame.bind(window);
  const realST = setTimeout.bind(window), realCT = clearTimeout.bind(window);
  const dateBase = Date.now() - realNow();
  let manual = false, vnow = 0, seq = 0;
  const raf = [], timers = new Map();
  performance.now = () => (manual ? vnow : realNow());
  Date.now = () => dateBase + performance.now();
  window.requestAnimationFrame = cb => { if (!manual) return realRAF(cb); raf.push({ id: ++seq, cb }); return seq; };
  window.cancelAnimationFrame = id => { const i = raf.findIndex(r => r.id === id); if (i >= 0) raf.splice(i, 1); };
  window.setTimeout = (cb, ms = 0, ...a) => {
    if (!manual) return realST(cb, ms, ...a);
    timers.set(++seq, { at: vnow + Math.max(0, +ms || 0), cb: () => (typeof cb === 'function' ? cb(...a) : 0) });
    return seq;
  };
  window.clearTimeout = id => { timers.delete(id); realCT(id); };
  window.setInterval = (cb, ms = 0, ...a) => { const tick = () => { cb(...a); id = window.setTimeout(tick, ms); }; let id = window.setTimeout(tick, ms); return id; };
  const flush = () => new Promise(r => realST(r, 0));
  window.__vt = {
    get now() { return vnow; },
    start() { manual = true; vnow = realNow(); this.t0 = vnow; },
    async step(dt) {
      vnow += dt;
      for (let g = 0; g < 200; g++) {                   // созревшие таймеры (и то, что они успели завести)
        const due = [...timers].filter(([, t]) => t.at <= vnow).sort((a, b) => a[1].at - b[1].at);
        if (!due.length) break;
        for (const [id, t] of due) { timers.delete(id); try { t.cb(); } catch (e) { console.error(e); } }
        await flush();
      }
      const q = raf.splice(0);
      for (const r of q) { try { r.cb(vnow); } catch (e) { console.error(e); } }
      await flush();
      for (const a of document.getAnimations()) {      // CSS-анимации и переходы тоже идут по нашим часам
        if (a.__vs === undefined) { a.__vs = vnow - (a.currentTime || 0); a.pause(); }
        a.currentTime = vnow - a.__vs;
      }
      return !!window.__demoDone;
    },
  };
};

const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--force-color-profile=srgb'],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: DSF });
page.on('console', m => m.type() === 'error' && console.error('[page]', m.text()));
page.on('pageerror', e => console.error('[page]', e.message));
await page.addInitScript(VT);
await page.goto(URL);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
const gl = await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); const d = c.getExtension('WEBGL_debug_renderer_info'); return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : '?'; });
console.log('GPU:', gl);
await page.evaluate(() => { window.__vt.start(); window.__startDemo(); });

const video = path.join(OUT, CAMLOG || SHOTS.length ? 'tmp_frames.mp4' : 'demo_frames.mp4');
if (SHOTS.length) mkdirSync(path.join(OUT, 'shots'), { recursive: true });
const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
  '-vf', `scale=${W}:${H}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-r', String(FPS), video],
  { stdio: ['pipe', 'inherit', 'inherit'] });
const cdp = await page.context().newCDPSession(page);
// снимок через CDP сбрасывает эмуляцию Playwright до размера окна (1920×993, 1×) — задаём экран заново в этой же сессии
await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DSF, mobile: false, screenWidth: W, screenHeight: H });
const t0 = Date.now();
let f = 0;
const camlog = [];
for (; f < MAX; f++) {
  const done = await page.evaluate(dt => window.__vt.step(dt), 1000 / FPS);
  if (SHOTS.length) {
    if (SHOTS[0] <= f / FPS) {
      const t = SHOTS.shift();
      if (process.env.NOCURSOR) await page.evaluate(() => document.querySelector('.vcur')?.style.setProperty('visibility', 'hidden'));   // NOCURSOR=1 — кадр без нарисованного курсора
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      if (process.env.NOCURSOR) await page.evaluate(() => document.querySelector('.vcur')?.style.removeProperty('visibility'));
      writeFileSync(path.join(OUT, 'shots', `shot-${t.toFixed(2)}s.png`), Buffer.from(data, 'base64'));
      if (!SHOTS.length) { f++; break; }
    }
  } else if (CAMLOG) camlog.push(await page.evaluate(() => { const p = window.__cam.position; return [Math.atan2(p.x, p.z), Math.hypot(p.x, p.z), p.y, ...(window.__dbg || [])]; }));
  else {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 93, optimizeForSpeed: true });
    if (!ff.stdin.write(Buffer.from(data, 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
  }
  if (f % 120 === 0) console.log(`кадр ${f} · ${(f / FPS).toFixed(1)} с видео · ${((Date.now() - t0) / 1000).toFixed(0)} с работы`);
  if (done) { f++; break; }
}
const { cues, vt0 } = await page.evaluate(() => ({ cues: window.__cues || [], vt0: window.__vt.t0 }));
// время фразы — от первого кадра (кадр 0 снят после первого шага)
const timeline = { fps: FPS, frames: f, duration: f / FPS, cues: cues.map(c => ({ src: c.src, at: +((c.t - vt0 - 1000 / FPS) / 1000).toFixed(3) })) };
if (CAMLOG) writeFileSync(path.join(OUT, 'cam.json'), JSON.stringify(camlog));
else if (!process.env.SHOTS) writeFileSync(path.join(OUT, 'timeline.json'), JSON.stringify(timeline, null, 2));
ff.stdin.end();
await new Promise(r => ff.on('close', r));
await browser.close();
console.log(`готово: ${f} кадров (${timeline.duration.toFixed(1)} с), ${timeline.cues.length} фраз → ${video}`);
