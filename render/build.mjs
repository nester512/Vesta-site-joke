// Сборка ролика: хук -> растворение в студию (как на сайте: за 0,6 с до конца хука, 1,4 с) -> покадровое демо.
// Звук: дорожка хука + фразы допов ровно в те моменты, когда их запустило демо (out/timeline.json).
//
//   node build.mjs            -> out/vesta_demo_1080p60.mp4
//
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');
const MEDIA = path.join(HERE, '..', 'site', 'media');
const tl = JSON.parse(readFileSync(path.join(OUT, 'timeline.json'), 'utf8'));
const hook = path.join(MEDIA, 'hook.mp4');
const probe = f => Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).stdout.toString());
const HOOK_FROM = Number(process.env.HOOK_FROM ?? 7.0);   // от хука берём только мемный кусок: прыжок через жигули и салют
const HD = probe(hook) - HOOK_FROM;
const FADE = 1.4, START = HD - 0.6;                     // демо начинается там же, где на сайте начинается растворение хука

const inputs = ['-ss', String(HOOK_FROM), '-i', hook, '-i', path.join(OUT, 'demo_frames.mp4'), ...tl.cues.flatMap(c => ['-i', path.join(MEDIA, c.src)])];
const v = [
  // хук 854×480 -> 1080p60, последний кадр держим, пока идёт растворение
  `[0:v]scale=1920:1080:flags=lanczos,fps=60,format=yuv420p,setsar=1,tpad=stop_mode=clone:stop_duration=${FADE + 0.2}[h]`,
  `[1:v]fps=60,format=yuv420p,setsar=1[d]`,
  `[h][d]xfade=transition=fade:duration=${FADE}:offset=${START.toFixed(3)}[v]`,
];
const a = [
  `[0:a]aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.12[ha]`,
  ...tl.cues.map((c, i) => `[${i + 2}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round((START + c.at) * 1000)}:all=1[c${i}]`),
  `[ha]${tl.cues.map((_, i) => `[c${i}]`).join('')}amix=inputs=${tl.cues.length + 1}:normalize=0:dropout_transition=0,alimiter=limit=0.9:level=false[a]`,
];
const total = START + tl.duration;
const out = path.join(OUT, 'vesta_demo_1080p60.mp4');
const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', [...v, ...a].join(';'),
  '-map', '[v]', '-map', '[a]', '-t', total.toFixed(3),
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', '60', '-movflags', '+faststart',
  '-c:a', 'aac', '-b:a', '256k', out], { stdio: 'inherit' });
if (r.status) process.exit(r.status);
console.log(`готово: ${out} · ${total.toFixed(1)} с · хук ${HD.toFixed(2)} с, демо с ${START.toFixed(2)} с`);
