// Still pictures of any moment, place or pose. The quickest way to see what a change does.
//
//   npx vite --port 5199 --strictPort
//   google-chrome --headless=new --remote-debugging-port=9333 --use-angle=gl-egl about:blank
//   node tools/still.mjs <out-prefix> <W>x<H> <what> [<what> ...]
//
// <what> is a time in the film in seconds, place:N (from lib/places.js, counting from 0), or a pose:
//   'name={"lat":46,"lon":7.7,"above":0.5,"heading":240,"pitch":-10,"sun":[10,-60],"bend":1}'
//
// Environment: CDP (http://localhost:9333), URL (http://localhost:5199/), and PLAYWRIGHT, a
// node_modules folder that has playwright-core, if this project's doesn't. PAGE='&short' for the short film.
import { createRequire } from 'module';
import { writeFileSync } from 'fs';

const { CDP = 'http://localhost:9333', URL: page_ = 'http://localhost:5199/', PLAYWRIGHT = import.meta.url, PAGE = '' } = process.env;
const { chromium } = createRequire(PLAYWRIGHT)('playwright-core');
const [,, out, size = '1920x1080', ...wanted] = process.argv;
if (!wanted.length) {
  console.error('node tools/still.mjs <out-prefix> <W>x<H> <seconds | place:N | name={pose}> ...');
  process.exit(1);
}
const [width, height] = size.split('x').map(Number);

const browser = await chromium.connectOverCDP(CDP);
const page = await browser.newPage({ viewport: { width, height } });
page.on('pageerror', (e) => console.error('Page error:', e.message));
await page.goto(`${page_}?manual&scale=1${PAGE}`);
await page.waitForFunction(() => window.invearth, null, { timeout: 30000 });

for (const what of wanted) {
  const { name, settled, image } = await page.evaluate(async (what) => {
    const I = window.invearth;
    const at = what.indexOf('=');
    const name = at > 0 ? what.slice(0, at) : what.replace(':', '-');
    const pose = at > 0 ? { heading: 0, pitch: 0, sun: [0, 0], bend: 1, ...JSON.parse(what.slice(at + 1)) }
      : what.startsWith('place:') ? { bend: 1, ...I.PLACES[what.slice(6)] } : null;
    if (pose) I.explore();
    const go = () => (pose ? I.arrive(pose) : I.seek(Number(what)));
    go();
    const start = performance.now();
    let frames = 0;
    // Wait for the ground, going back to the pose as it arrives
    do {
      I.frame(1 / 30, { offline: true });
      if (pose && frames % 10 === 0) I.arrive(pose);
      await new Promise((done) => { setTimeout(done, 10); });
      frames++;
    } while ((frames < 24 || !I.isSettled) && performance.now() - start < 20000);
    const settled = I.isSettled;
    go();
    for (let i = 0; i < 25; i++) I.frame(1 / 30, { offline: true }); // and for the temporal filter
    return { name, settled, image: I.renderer.domElement.toDataURL('image/jpeg', 0.93) };
  }, what);
  const file = `${out}-${name}.jpg`;
  writeFileSync(file, Buffer.from(image.split(',')[1], 'base64'));
  console.log(file, settled ? '' : '(still loading)');
}
await page.close();
process.exit(0);
