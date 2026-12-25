/**
 * Render the film to video, frame by frame, with all terrain loaded.
 *
 *   npm run dev
 *   chrome --headless=new --use-angle=gl-egl --remote-debugging-port=9333
 *   node tools/render-film.mjs <out-dir> [workers] [WxH] [fps]
 *
 * Needs playwright-core (set PLAYWRIGHT to its node_modules) and ffmpeg.
 * PARTS=2,4 renders only those stretches. Each lands in its own file; join them with ffmpeg's concat demuxer.
 */
import { createRequire } from 'module';
import { spawn } from 'child_process';
import path from 'path';

const { chromium } = createRequire(process.env.PLAYWRIGHT ?? import.meta.url)('playwright-core');
const [, , out, workers = '3', size = '1920x1080', rate = '30'] = process.argv;
const [width, height] = size.split('x').map(Number);
const fps = Number(rate);
const WARMUP = 1.5; // seconds rendered and thrown away before a mid-scene start
const queue = [[0, 20], [20, 39], [39, 64], [64, 88], [88, 124]].map((s, i) => [...s, i])
  .filter(([, , i]) => !process.env.PARTS || process.env.PARTS.split(',').includes(String(i)));

const browser = await chromium.connectOverCDP(process.env.CDP ?? 'http://localhost:9333');
const page0 = async () => {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto('http://localhost:5199/?manual&scale=1');
  await page.waitForFunction(() => window.invearth, null, { timeout: 60000 });
  await page.evaluate(() => {
    const I = window.invearth;
    const card = document.createElement('canvas');
    const ctx = card.getContext('2d');
    let line = '';
    let place = '';
    let lineOn = 0;
    let placeOn = 0;
    window.shoot = async (t, fps, keep) => {
      const now = I.seek(t);
      I.setTime(t + 10);
      for (let i = 0, ready = 0; ready < 2 && i < 4000; i++) {
        ready = I.stream(now.upcoming) ? ready + 1 : 0;
        if (!ready) await new Promise((r) => setTimeout(r, 4));
      }
      I.frame(1 / fps, { offline: true });
      const { width: w, height: h } = I.renderer.domElement;
      card.width = w;
      card.height = h;
      ctx.drawImage(I.renderer.domElement, 0, 0);
      const step = 1 / fps / 0.8;
      if (now.caption) line = now.caption;
      if (now.place) place = now.place;
      lineOn = Math.min(1, Math.max(0, lineOn + (now.caption ? step : -step)));
      placeOn = Math.min(1, Math.max(0, placeOn + (now.place ? step : -step)));
      ctx.fillStyle = '#f4efe6';
      ctx.shadowColor = '#000c';
      ctx.shadowBlur = h / 50;
      const serif = "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif";
      const write = (text, alpha, px, x, y, align) => {
        if (alpha <= 0) return;
        ctx.globalAlpha = alpha * alpha * (3 - 2 * alpha);
        ctx.font = `${Math.round(px * h)}px ${serif}`;
        ctx.textAlign = align;
        for (let i = 0; i < 3; i++) ctx.fillText(text, x, y); // builds up the shadow
      };
      write(line, lineOn, 0.036, w / 2, h * 0.87, 'center');
      write(place, placeOn, 0.026, h * 0.045, h * 0.07, 'left');
      write('Inverted Earth', Math.min(1, t / 0.8, (2.9 - t) / 0.7), 0.13, w / 2, h * 0.5, 'center');
      if (!keep) return null;
      const blob = await new Promise((r) => card.toBlob(r, 'image/jpeg', 0.95));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(s);
    };
  });
  return page;
};

async function work() {
  const page = await page0();
  for (let job; (job = queue.shift());) {
    const [from, to, index] = job;
    const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', rate, '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p',
      path.join(out, `part${index}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
    const start = Date.now();
    const joined = from === 20 || from === 39;
    for (let f = Math.round((from - (joined ? WARMUP : 0)) * fps); f < to * fps; f++) {
      const keep = f >= from * fps;
      const data = await page.evaluate(([t, r, k]) => window.shoot(t, r, k), [f / fps, fps, keep]);
      if (keep && !ffmpeg.stdin.write(Buffer.from(data, 'base64'))) {
        await new Promise((r) => ffmpeg.stdin.once('drain', r));
      }
    }
    ffmpeg.stdin.end();
    await new Promise((r) => ffmpeg.once('close', r));
    console.log(`part ${index} (${from}-${to} s) done in ${Math.round((Date.now() - start) / 1000)} s`);
  }
  await page.close();
}
await Promise.all(Array.from({ length: Math.min(Number(workers), queue.length) }, work));
process.exit(0);
