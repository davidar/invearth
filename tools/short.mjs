/**
 * An upright cut of the film, under a minute, for telephones. Not cropped: drawn anew for a tall picture. Four
 * shots, cut to the score, with words of their own.
 *
 *   (a server and a headless Chrome, as for tools/render-film.mjs)
 *   node tools/score/render.mjs render/short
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

// Times in the film, in seconds. They start just ahead of a chord, but for the second, which waits for one
const SHOTS = [[236.1, 240.1], [52.9, 76.9], [170.1, 176.8], [240.1, 253]];
// Times in the cut. YouTube's own buttons and words cover the lowest quarter and the right edge, so ours are high up
const WORDS = [
  [0, 3.8, 'What if the Earth<br>curved <i>up</i> instead?', 'clouded'],
  [4.6, 8.6, 'The horizon<br>would start to rise.'],
  [13.6, 17.8, 'That’s South America.'],
  [23.6, 27.7, 'And there would be<br>no sky. Only Earth.', 'clouded'],
  [28.4, 34.3, 'By night, the stars<br>would be cities.'],
  [35.4, 39.8, 'And straight up,<br>it is already tomorrow.', 'clouded'],
  [43.1, 47.6, '<b>Inverted Earth</b><small>Imagery © Mapbox, © OpenStreetMap, © Maxar<br>Planet maps by Solar System Scope, CC BY 4.0</small>', 'title'],
];

const run = (command, args, env = {}) => {
  const { status, stderr } = spawnSync(command, args, { stdio: ['ignore', 'inherit', 'pipe'], env: { ...process.env, ...env }, encoding: 'utf8' });
  if (status) { console.error(stderr); process.exit(1); }
  return stderr;
};
const ffmpeg = (...args) => run('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args]);

// The pictures
const lists = SHOTS.map(([from, to]) => {
  const folder = path.join(work, `${size}-level${LEVEL}-${MOMENTS}-from-${from}`);
  const shot = path.join(folder, 'shot.mp4'); // comes last: once it's there, all is drawn
  if (!existsSync(shot)) run('node', [new URL('render-film.mjs', import.meta.url).pathname, folder, shot, size, String(FPS)],
    { FROM: String(from), TO: String(to), LEVEL, MOMENTS, WORDS: 'none', MBPS });
  return path.join(folder, 'film.txt');
});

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
    p { position: absolute; left: 0; right: 0; top: ${kind === 'title' ? 37 : 14}%; margin: 0; }
    p.clouded::before { content: ''; position: absolute; z-index: -1; inset: -1.1em 0; background: radial-gradient(closest-side, #000a, #0008 45%, #0000); } /* clouds are as white as the words */
    i { font-style: italic; } b { font-weight: normal; font-size: 1.65em; white-space: nowrap; }
    small { display: block; margin-top: 2.2em; font: .3em/1.6 system-ui, sans-serif; opacity: .7; }
  </style><p class="${kind}">${html}</p>`);
  await page.evaluate(() => document.fonts.ready);
  cards.push(path.join(work, 'words', `${i}.png`));
  await page.screenshot({ path: cards[i], omitBackground: true });
}
await page.close();

// The sound: each shot has its own stretch of the score, and rings on a little into the next
const length = SHOTS.reduce((sum, [from, to]) => sum + to - from, 0);
const score = path.join(work, 'score.wav'), sound = path.join(work, 'sound.wav');
let at = 0;
const parts = SHOTS.map(([from, to], i) => {
  const last = i === SHOTS.length - 1, early = i ? 0.06 : 0, ring = last ? 0 : 0.7, long = to - from;
  const part = `[0:a]atrim=${from - early}:${to + ring},asetpts=PTS-STARTPTS,afade=t=in:d=0.06,`
    + `afade=t=out:st=${long + early - (last ? 1.6 : 0)}:d=${last ? 1.6 : ring},adelay=${Math.round((at - early) * 1000)}:all=1[s${i}]`;
  at += long;
  return part;
});
const mix = `${parts.join(';')};${SHOTS.map((_, i) => `[s${i}]`).join('')}amix=${SHOTS.length}:normalize=0,atrim=0:${length}`;
// As loud as YouTube plays things, peaks held below what coding would clip
const heard = ffmpeg('-i', score, '-filter_complex', `${mix},ebur128`, '-f', 'null', '-');
const gain = -14 - Number(heard.match(/I:\s+(-[\d.]+) LUFS(?![\s\S]*I:\s)/)[1]);
ffmpeg('-i', score, '-filter_complex', `${mix},volume=${gain}dB,aresample=192000,alimiter=limit=0.84:level=0:attack=4:release=120,aresample=48000`, sound);

// All together
const n = SHOTS.length;
const words = WORDS.map(([from, to], i) => `[${n + i}:v]format=rgba,${from ? `fade=t=in:st=${from}:d=0.4:alpha=1,` : ''}fade=t=out:st=${to - 0.4}:d=0.4:alpha=1,`
  + `scale=out_color_matrix=bt709:out_range=tv,format=yuva444p[w${i}];[v${i}][w${i}]overlay=format=yuv444:enable='between(t,${from},${to})'[v${i + 1}]`);
ffmpeg(...lists.flatMap((list) => ['-f', 'concat', '-safe', '0', '-i', list]),
  ...cards.flatMap((card) => ['-loop', '1', '-framerate', String(FPS), '-t', String(length), '-i', card]), '-i', sound,
  '-filter_complex', `${lists.map((_, i) => `[${i}:v]`).join('')}concat=n=${n}:v=1:a=0[v0];${words.join(';')}`,
  '-map', `[v${WORDS.length}]`, '-map', `${n + WORDS.length}:a`, '-t', String(length), '-r', String(FPS),
  '-c:v', 'libx264', '-threads', '8', '-preset', 'slow', '-crf', '15', '-maxrate', `${MBPS * 2}M`, '-bufsize', `${MBPS * 4}M`, '-profile:v', 'high', '-pix_fmt', 'yuv420p',
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
  '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', out);
console.log(`${out} is ready: ${length.toFixed(1)} s, sound raised by ${gain.toFixed(1)} dB`);
process.exit(0);
