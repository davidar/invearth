/**
 * Render the film to video. All the ground is loaded for every frame, and each
 * frame is several moments blended, for motion blur and clean edges.
 *
 *   npm run dev -- --port 5199
 *   chrome --headless=new --use-angle=gl-egl --remote-debugging-port=9333
 *   node tools/score/render.mjs renders/work
 *   node tools/render-film.mjs renders/work renders/film.mp4 [1920x1080] [30]
 *
 * Needs ffmpeg, and playwright-core (set PLAYWRIGHT to its node_modules).
 * MOMENTS sets how many go into a frame, LEVEL how much detail there is (3 is
 * more than any live frame could afford), WORKERS how many pages draw at once,
 * MBPS how big the result is. FROM and TO, in seconds, render just a stretch.
 * WORDS=none leaves out captions and titles, PAGE="&short" draws the short film (tools/short.mjs has both).
 *
 * It works in short stretches kept in the work folder. Run it again after an
 * interruption and it goes on where it stopped; delete them to start afresh,
 * as after any change to the code: it can't tell that they're out of date.
 * Once they're there, run it with SHRINK=1920x1080 and another MBPS for a smaller
 * film out of the same ones.
 */
import { createRequire } from 'module';
import { spawn } from 'child_process';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'fs';
import path from 'path';

const { chromium } = createRequire(process.env.PLAYWRIGHT ?? import.meta.url)('playwright-core');
const [, , work, out, size = '1920x1080', rate = '30'] = process.argv;
if (!work || !out) { console.log('node tools/render-film.mjs <work-dir> <out.mp4> [WxH] [fps]'); process.exit(1); }
const { MOMENTS = '16', LEVEL = '3', WORKERS = '2', MBPS = '16', SHRINK = '', WORDS = 'all', PAGE = '', CDP = 'http://localhost:9333', URL: at = 'http://localhost:5199/' } = process.env;
const [width, height] = size.split('x').map(Number);
const fps = Number(rate);
const moments = Number(MOMENTS);
const RUN_UP = 5;      // seconds drawn quickly and thrown away, for foam and eyes to settle
const STRETCH = 8;     // seconds in a file
const SHUTTER = 0.5;   // how much of each frame's time the shutter is open

mkdirSync(work, { recursive: true });
const ffmpeg = (args, stdio = ['ignore', 'inherit', 'inherit']) => {
  const child = spawn('ffmpeg', ['-v', 'error', '-y', ...args], { stdio });
  child.done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => (code ? reject(new Error(`ffmpeg stopped with ${code}`)) : resolve()));
  });
  return child;
};

const browser = await chromium.connectOverCDP(CDP);

async function open() {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.on('console', (m) => { if (/^(Tile|Town|Gave up)/.test(m.text())) console.log(m.text()); }); // other messages may have the token in them
  await page.goto(`${at}?manual&scale=1&level=${LEVEL}${PAGE}`);
  await page.waitForFunction(() => window.invearth, null, { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(prepare);
  return page;
}

/** Runs in the page: window.shoot(t) draws one frame and returns it as a JPEG */
function prepare() {
  const I = window.invearth;
  const card = document.createElement('canvas');
  const ctx = card.getContext('2d');
  const style = getComputedStyle(document.body);
  const serif = style.getPropertyValue('--serif');
  const ramp = (t, a, b) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

  async function load(t) {
    I.seek(t);
    let ready = 0;
    for (const end = performance.now() + 60000; ready < 2 && performance.now() < end;) {
      ready = I.stream(t + 0.4, t + 1) ? ready + 1 : 0;
      if (!ready) await wait(4);
    }
    if (ready < 2) console.warn(`Gave up waiting for the ground at ${t.toFixed(2)} s: it won't be as sharp as it should`);
  }
  function write(text, alpha, size, x, y, { shadow = true, font = serif } = {}) {
    if (alpha <= 0) return;
    const { width: w, height: h } = card;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#f4efe6';
    ctx.shadowColor = '#000c';
    ctx.shadowBlur = shadow ? h / 50 : 0;
    ctx.font = `${size * h}px ${font}`;
    ctx.textAlign = 'center';
    for (let i = 0; i < (shadow ? 3 : 1); i++) ctx.fillText(text, w * x, h * y); // builds up the shadow
    ctx.globalAlpha = 1;
  }

  function titles(t) {
    write('Inverted Earth', ramp(t, 0.3, 1.2) * (1 - ramp(t, 2.6, 4)), 0.105, 0.5, 0.53);
    const end = ramp(t, I.END, I.END + 1.4) * (1 - ramp(t, I.DURATION - 1.2, I.DURATION - 0.1));
    const plain = { shadow: false };
    write('Inverted Earth', end, 0.085, 0.5, 0.42, plain);
    write('Cape Otway Lighthouse, Australia', 0.85 * end, 0.026, 0.5, 0.52, plain);
    write('Farol da Ponta do Albernaz, Azores', 0.85 * end, 0.026, 0.5, 0.562, plain);
    const small = { shadow: false, font: 'system-ui, sans-serif' };
    write('Imagery © Mapbox, © OpenStreetMap, © Maxar', 0.5 * end, 0.0165, 0.5, 0.66, small);
    write('Planet maps by Solar System Scope, CC BY 4.0', 0.5 * end, 0.0165, 0.5, 0.688, small);
  }

  window.shoot = async (t, { fps, moments, shutter, keep, words }) => {
    await load(t);
    let now = null;
    for (let i = 0; i < moments; i++) {
      now = I.seek(Math.max(0, t + ((i + 0.5) / moments - 0.5) * (shutter / fps)));
      I.frame(1 / fps / moments, { offline: true, blend: [i, moments, shutter / fps / moments] });
    }
    if (!keep) return null;
    const canvas = I.renderer.domElement;
    card.width = canvas.width;
    card.height = canvas.height;
    ctx.drawImage(canvas, 0, 0);
    // The words, timed as the page times them
    if (words) for (const [from, to, text, aside] of I.CAPTIONS) write(text, ramp(t, from, from + 1.2) * (1 - ramp(t, to, to + 1.2)), 0.036, ...(aside ? [0.765, 0.265] : [0.5, 0.87]));
    if (words) titles(t);
    const blob = await new Promise((r) => { card.toBlob(r, 'image/jpeg', 1); });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  };
  return I.DURATION;
}

const pages = await Promise.all(Array.from({ length: Number(WORKERS) }, open));
const duration = await pages[0].evaluate(() => window.invearth.DURATION);
const from = Number(process.env.FROM ?? 0);
const to = Math.min(duration, Number(process.env.TO ?? duration));
const stretches = [];
for (let a = from; a < to - 1e-6; a += STRETCH) {
  const b = Math.min(to, a + STRETCH);
  stretches.push({ a, b, file: path.join(work, `film-${size}-${rate}-level${LEVEL}-${MOMENTS}-${String(a).padStart(3, '0')}-${b}.mkv`) });
}
const queue = stretches.filter(({ file }) => !existsSync(file));
const total = queue.reduce((sum, { a, b }) => sum + b - a, 0);
let finished = 0;
const start = Date.now();

await Promise.all(pages.map(async (page) => {
  for (let job; (job = queue.shift());) {
    const { a, b, file } = job;
    // Each thread keeps large pictures in memory, and we're slow anyway
    const encoder = ffmpeg(['-threads', '2', '-f', 'image2pipe', '-framerate', rate, '-c:v', 'mjpeg', '-i', '-',
      '-vf', 'scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=yuv444p',
      '-c:v', 'libx264', '-threads', '4', '-preset', 'veryfast', '-crf', '8', '-f', 'matroska', `${file}.part`], ['pipe', 'inherit', 'inherit']);
    const first = Math.round(a * fps);
    for (let f = Math.max(0, first - RUN_UP * fps); f < Math.round(b * fps); f++) {
      const keep = f >= first;
      // The last second before the start is drawn like the real thing
      const m = f >= first - fps ? moments : 1;
      const data = await page.evaluate(([t, options]) => window.shoot(t, options),
        [f / fps, { fps, moments: m, shutter: SHUTTER, keep, words: WORDS !== 'none' }]);
      if (keep && !encoder.stdin.write(Buffer.from(data, 'base64'))) {
        await new Promise((r) => { encoder.stdin.once('drain', r); });
      }
    }
    encoder.stdin.end();
    await encoder.done;
    renameSync(`${file}.part`, file);
    finished += b - a;
    const spent = (Date.now() - start) / 60000;
    console.log(`${a}-${b} s done. ${Math.round((finished / total) * 100)}%, about ${Math.round(spent * (total / finished - 1))} min to go`);
  }
  await page.close();
}));

// Join the stretches, add the sound, and squeeze
const list = path.join(work, 'film.txt');
writeFileSync(list, stretches.map(({ file }) => `file '${path.resolve(file)}'\n`).join(''));
const picture = ['-f', 'concat', '-safe', '0', '-i', list];
const codec = [...(SHRINK ? ['-vf', `scale=${SHRINK.replace('x', ':')}:flags=lanczos+accurate_rnd+full_chroma_int`] : []),
  '-c:v', 'libx264', '-threads', '8', '-preset', 'slow', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-b:v', `${MBPS}M`,
  '-maxrate', `${Number(MBPS) * 2.5}M`, '-bufsize', `${Number(MBPS) * 4}M`,
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
  '-passlogfile', path.join(work, 'pass')];
await ffmpeg([...picture, ...codec, '-pass', '1', '-an', '-f', 'null', '-']).done;
const score = path.join(work, 'score.wav');
const sound = existsSync(score) ? ['-ss', String(from), '-t', String(to - from), '-i', score] : [];
await ffmpeg([...picture, ...sound, ...codec, '-pass', '2', '-map', '0:v',
  ...(sound.length ? ['-map', '1:a', '-c:a', 'aac', '-b:a', '256k'] : []), '-movflags', '+faststart', out]).done;
console.log(`${out} is ready, after ${Math.round((Date.now() - start) / 60000)} min`);
process.exit(0);
