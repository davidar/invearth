// Looks for things that pop: steps through the film a frame at a time and lists the moments
// when parts of the picture change far more than they do just before and just after.
//
//   (start the page and Chrome as for tools/still.mjs)
//   node tools/jumps.mjs [from] [to]
//
// Fast movement is ignored, since it goes on for many frames. What's left is either a fault or
// meant to be sudden: a lighthouse's flash, or lightning. Look at it with tools/still.mjs.
//
// The whole film takes about ten minutes. Environment: CDP, URL, PLAYWRIGHT as in tools/still.mjs,
// and WORKERS, how many pages to use at once.
import { createRequire } from 'module';

const { CDP = 'http://localhost:9333', URL: at = 'http://localhost:5199/', PLAYWRIGHT = import.meta.url, WORKERS = '2' } = process.env;
const { chromium } = createRequire(PLAYWRIGHT)('playwright-core');
const STRETCH = 8;       // seconds stepped through at a time
const browser = await chromium.connectOverCDP(CDP);

async function open() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.error('Page error:', e.message));
  await page.goto(`${at}?manual&scale=1`);
  await page.waitForFunction(() => window.invearth, null, { timeout: 60000 });
  return page;
}

/** Runs in the page: how much each patch of the picture changes from frame to frame */
async function watch([from, to, step]) {
  const I = window.invearth;
  const [W, H, SIDE] = [640, 360, 10];
  const across = W / SIDE;
  const g = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
  const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
  const load = async (t, patience) => { while (!I.stream(t + 0.5, t + 1.5) && patience-- > 0) await pause(10); };
  I.seek(from);
  await load(from, 2000);
  for (let i = 30; i > 0; i--) { I.seek(from - i * step); I.frame(step, { offline: true }); }
  let last = null;
  const changes = [];
  for (let t = from; t < to; t += step) {
    I.seek(t);
    await load(t, 60);
    I.frame(step, { offline: true });
    g.drawImage(I.renderer.domElement, 0, 0, W, H);
    const { data } = g.getImageData(0, 0, W, H);
    const light = new Float32Array(W * H);
    for (let i = 0; i < light.length; i++) light[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.6 + data[i * 4 + 2] * 0.1;
    if (last) {
      const patches = new Float32Array(across * (H / SIDE));
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          patches[Math.floor(y / SIDE) * across + Math.floor(x / SIDE)] += Math.abs(light[y * W + x] - last[y * W + x]) / (SIDE * SIDE);
        }
      }
      changes.push({ t, patches });
    }
    last = light;
  }

  // How far each frame stands out from its neighbours, patch by patch
  const frames = changes.map(({ t, patches }, i) => {
    const others = [-4, -3, -2, 2, 3, 4].map((o) => changes[i + o]?.patches);
    let [count, sum, worst, where] = [0, 0, 0, 0];
    if (others.every(Boolean)) {
      for (let k = 0; k < patches.length; k++) {
        const more = patches[k] - others.map((o) => o[k]).sort((a, b) => a - b)[4];
        if (more < 2.2) continue;
        count++;
        sum += more;
        if (more > worst) [worst, where] = [more, k];
      }
    }
    return { t, count, sum, worst, x: (where % across) * SIDE * 2, y: Math.floor(where / across) * SIDE * 2 };
  });
  // Movement stands out in many frames running, a jump in one or two
  return frames.filter(({ sum }, i) => {
    const around = frames.filter((_, j) => Math.abs(i - j) > 3 && Math.abs(i - j) < 16).map((f) => f.sum).sort((a, b) => a - b);
    return sum > 60 && sum > 5 * (around[Math.floor(around.length * 0.8)] ?? 0);
  });
}

const end = await (async () => {
  const page = await open();
  const t = await page.evaluate(() => window.invearth.END);
  await page.close();
  return t;
})();
const [from, to] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? end)];
const stretches = [];
for (let t = from; t < to; t += STRETCH) stretches.push([t, Math.min(t + STRETCH + 0.3, to), 1 / 30]);
const found = [];
await Promise.all(Array.from({ length: Number(WORKERS) }, async () => {
  while (stretches.length) {
    const stretch = stretches.shift();
    const page = await open();         // afresh each time: a long run would fill the graphics card
    found.push(...await page.evaluate(watch, stretch));
    await page.close();
  }
}));

found.sort((a, b) => a.t - b.t);
for (const f of found) console.log(`${f.t.toFixed(2)} s: ${f.count} patches of 2304, most of all by ${f.worst.toFixed(0)} of 255 at ${f.x},${f.y}`);
if (!found.length) console.log('Nothing jumps');
process.exit(0);
