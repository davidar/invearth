/**
 * The film for a telephone: upright, one shot of 46 seconds, with a way (src/lib/short.js) and a score
 * (tools/score/short.mjs) of its own. This draws it, writes the words, and puts it all together.
 *
 *   (a server and a headless Chrome, as for tools/render-film.mjs)
 *   PIECE=./short.mjs node tools/score/render.mjs render/short
 *   node tools/short.mjs render/short short.mp4 [1080x1920]
 *
 * LEVEL, MOMENTS and WORKERS are those of render-film.mjs, which draws the shots; LEVEL=2 MOMENTS=2 at 540x960 is a
 * quick draft. What's drawn is kept in the work folder: to change only words or
 * sound, just run it again, but delete it after any change to the code.
 */
import { createRequire } from 'module';
import { spawnSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync } from 'fs';
import path from 'path';

const [, , work, out, size = '1080x1920'] = process.argv;
if (!work || !out) { console.log('node tools/short.mjs <work-dir> <out.mp4> [WxH]'); process.exit(1); }
const { LEVEL = '3', MOMENTS = '12', MBPS = '16', CDP = 'http://localhost:9333' } = process.env;
const [width, height] = size.split('x').map(Number);
const FPS = 30;

const LENGTH = 46;

// YouTube's own buttons and words cover the lowest quarter and the right edge, so ours are high up
const WORDS = [
  [0, 4, 'What if the Earth<br>curved <i>up</i> instead?'],
  [6.4, 9.8, 'That’s South America.'],
  [13.7, 16.7, 'So fly straight up…', 'clouded'],
  [21.1, 24.5, '…and you come down<br>in Paris.', 'clouded'],
  [29.8, 33.6, 'Those aren’t stars.<br>They’re cities.'],
  [38.6, 42.3, 'And up there is<br>where you started.', 'clouded low'],
  [42.9, 46, '<b>Inverted Earth</b><small>Imagery © Mapbox, © OpenStreetMap, © Maxar<br>Planet maps by Solar System Scope, CC BY 4.0</small>', 'title'],
];

const run = (command, args, env = {}) => {
  const { status, stderr } = spawnSync(command, args, { stdio: ['ignore', 'inherit', 'pipe'], env: { ...process.env, ...env }, encoding: 'utf8' });
  if (status) { console.error(stderr); process.exit(1); }
  return stderr;
};
const ffmpeg = (...args) => run('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args]);

// The pictures
const folder = path.join(work, `${size}-level${LEVEL}-${MOMENTS}`), shot = path.join(folder, 'shot.mp4'); // comes last: once it's there, all is drawn
if (!existsSync(shot)) run('node', [new URL('render-film.mjs', import.meta.url).pathname, folder, shot, size, String(FPS)], { LEVEL, MOMENTS, WORDS: 'none', PAGE: '&short', MBPS });

// The words, each a transparent picture
const { chromium } = createRequire(process.env.PLAYWRIGHT ?? import.meta.url)('playwright-core');
const browser = await chromium.connectOverCDP(CDP);
const page = await browser.newPage({ viewport: { width, height } });
const font = readFileSync(new URL('../public/fonts/serif.woff2', import.meta.url)).toString('base64');
mkdirSync(path.join(work, 'words'), { recursive: true });
const cards = [];
for (const [i, [, , html, kind = '']] of WORDS.entries()) {
  await page.setContent(`<style>
    @font-face { font-family: film; src: url(data:font/woff2;base64,${font}); }
    body { margin: 0; font: ${width * 0.074}px/1.22 film, serif; color: #f4efe6; text-align: center; text-shadow: 0 0 .08em #000c, 0 0 .3em #000c, 0 0 .8em #000a; }
    p { position: absolute; left: 0; right: 0; top: ${kind === 'title' ? 46 : kind.includes('low') ? 39 : 14}%; margin: 0; }
    p.clouded::before { content: ''; position: absolute; z-index: -1; inset: -1.1em 0; background: radial-gradient(closest-side, #000a, #0008 45%, #0000); } /* clouds are as white as the words */
    i { font-style: italic; } b { font-weight: normal; font-size: 1.65em; white-space: nowrap; }
    small { display: block; margin-top: 2.2em; font: .3em/1.6 system-ui, sans-serif; opacity: .7; }
  </style><p class="${kind}">${html}</p>`);
  await page.evaluate(() => document.fonts.ready);
  cards.push(path.join(work, 'words', `${i}.png`));
  await page.screenshot({ path: cards[i], omitBackground: true });
}
await page.close();

// The sound, as loud as YouTube plays things, peaks held below what coding would clip
const score = path.join(work, 'score.wav'), sound = path.join(work, 'sound.wav');
const heard = ffmpeg('-i', score, '-af', 'ebur128', '-f', 'null', '-');
const gain = -14 - Number(heard.match(/I:\s+(-[\d.]+) LUFS(?![\s\S]*I:\s)/)[1]);
ffmpeg('-i', score, '-af', `volume=${gain}dB,aresample=192000,alimiter=limit=0.84:level=0:attack=4:release=120,aresample=48000`, sound);

// All together
const words = WORDS.map(([from, to], i) => `[${1 + i}:v]format=rgba,${from ? `fade=t=in:st=${from}:d=0.4:alpha=1,` : ''}fade=t=out:st=${to - 0.4}:d=0.4:alpha=1,`
  + `scale=out_color_matrix=bt709:out_range=tv,format=yuva444p[w${i}];[${i ? `v${i}` : '0:v'}][w${i}]overlay=format=yuv444:enable='between(t,${from},${to})'[v${i + 1}]`);
ffmpeg('-f', 'concat', '-safe', '0', '-i', path.join(folder, 'film.txt'),
  ...cards.flatMap((card) => ['-loop', '1', '-framerate', String(FPS), '-t', String(LENGTH), '-i', card]), '-i', sound,
  '-filter_complex', words.join(';'),
  '-map', `[v${WORDS.length}]`, '-map', `${1 + WORDS.length}:a`, '-t', String(LENGTH), '-r', String(FPS),
  '-c:v', 'libx264', '-threads', '8', '-preset', 'slow', '-crf', '15', '-maxrate', `${MBPS * 2}M`, '-bufsize', `${MBPS * 4}M`, '-profile:v', 'high', '-pix_fmt', 'yuv420p',
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
  '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', out);
console.log(`${out} is ready: ${LENGTH} s, sound raised by ${gain.toFixed(1)} dB`);
process.exit(0);
