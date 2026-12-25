import * as THREE from 'three';
import { DEG, directionToLatLon } from './lib/geo.js';
import { View } from './lib/view.js';
import { loadMap, loadMercatorMap } from './lib/textures.js';
import { createTerrain } from './lib/terrain.js';
import { createPipeline } from './lib/pipeline.js';
import { createPlants } from './lib/plants.js';
import { createBirds } from './lib/birds.js';
import { createCity } from './lib/city.js';
import { createControls } from './lib/controls.js';
import { sampleFilm, DURATION, END, CAPTIONS } from './lib/film.js';
import { PLACES } from './lib/places.js';
import { createScore } from './lib/score.js';
import { createRecorder } from './lib/recorder.js';

const $ = (id) => document.getElementById(id);
const { clamp, smoothstep } = THREE.MathUtils;
const canvas = $('view');
const body = document.body;
const params = new URLSearchParams(location.search);
const FILM_CLOCK = 600; // what it says when the film starts, so that every showing is the same

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NoToneMapping;

const view = new View();
let mode = 'intro';    // intro | film | explore
let filmTime = 0;
let paused = false;
let time = 0;          // the world's clock: sea, wind, lamps, weather
let timelapse = false;
let bendTo = null;     // target of an animated inside-out turn
let bendChosen = false; // once you've set the bend yourself, leave it be
let jump = null;       // a cut in progress
let hover = null;      // how high above ground to stay while the land we've come to loads
let quality = Number(params.get('scale')) || 1; // resolution
const adaptive = !params.has('scale');

// How much detail to draw: 0 for phones, 2 for proper graphics cards
const DETAIL = [{ detail: 0.62, cache: 220 }, { detail: 0.85, cache: 420 }, { detail: 1, cache: 600 }, { detail: 1.35, cache: 900 }];
const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
let level = params.has('level') ? clamp(Math.round(Number(params.get('level'))), 0, 3) : phone ? 0 : 2;   // 3 is for rendering video

async function init() {
  if (!renderer.extensions.has('EXT_color_buffer_float')) throw new Error('This needs a newer graphics card.');
  const score = createScore();
  const [clouds, night, marble, mercator] = await Promise.all([
    loadMap('earth_clouds.jpg', renderer, { gray: true }),
    loadMap('earth_nightmap.jpg', renderer, { gray: true }),
    loadMap('blue_marble.jpg', renderer, { maxWidth: 4096 }),
    loadMercatorMap((f) => { $('play').textContent = `Loading ${Math.round(f * 100)}%`; }),
    // Wait for the music, but not for ever
    Promise.race([score.load(), new Promise((done) => { setTimeout(done, 12000); })]),
  ]);
  const pipeline = createPipeline(renderer, { clouds, night, marble, mercator }, level);
  const terrain = createTerrain({
    anisotropy: Math.min([4, 8, 8, 16][level], renderer.capabilities.getMaxAnisotropy()), ground: pipeline.shared, sharp: level > 0, ...DETAIL[level],
  });
  const birds = createBirds(pipeline.shared);
  const city = createCity(pipeline.shared, terrain, level, level ? 8 : 4);
  const plants = createPlants(pipeline.gpu, pipeline.shared, terrain, city, level);
  pipeline.use(terrain, [plants, birds, city]);
  const recorder = createRecorder(canvas, () => body.classList.remove('recording'));
  const ground = (dir) => terrain.getHeight(dir, view.altitude);
  const scout = new View(); // looks ahead, to load what we'll see

  const controls = createControls(view, canvas, {
    getGroundHeight: ground,
    onInput() {
      wake();
      if (mode === 'explore') score.wake();
      if (mode === 'film' && !recorder.isRecording) setMode('explore');
    },
  });

  // ---- modes ----

  function setMode(next) {
    if (mode === 'film' && next !== 'film') score.stop();
    mode = next;
    terrain.rivers = next === 'explore';
    for (const name of ['intro', 'film', 'explore']) body.classList.toggle(name, name === next);
    if (next !== 'film') { say(''); $('end').classList.remove('on'); }
    hover = null;
    controls.stop();
    wake();
  }
  function playFilm() {
    filmTime = 0;
    paused = false;
    timelapse = false;
    mark('KeyT', false);
    jump = null;
    setMode('film');
    score.play();
  }
  function pause(on) {
    paused = on;
    score.pause(on);
  }
  function goTo(place) {
    jump = { place, t: 0, done: false };
    score.wake();
    if (mode !== 'explore') setMode('explore');
  }
  function arrive(p) {
    view.setLatLon(p.lat, p.lon);
    view.altitude = p.alt ?? ground(view.dir) + p.above;
    hover = p.above === undefined ? null : { above: p.above, since: time };
    view.heading = p.heading * DEG;
    view.pitch = p.pitch * DEG;
    view.roll = 0;
    view.fov = p.fov ?? 62;
    view.setSun(...p.sun);
    if (p.bend !== undefined) { view.bend = p.bend; bendTo = null; bendChosen = p.bend !== 1; }
    else if (!bendChosen) { view.bend = 1; bendTo = null; }
    controls.stop();
  }
  /** The film is over: stay by the second lighthouse */
  function remain() {
    setMode('explore');
    sampleFilm(199, view);
    bendChosen = false;
    jump = { t: 0.35, done: true };
  }

  // ---- interface ----

  const caption = $('caption');
  function say(text) {
    if (text) caption.textContent = text;
    caption.classList.toggle('on', Boolean(text));
  }
  let idle;
  function wake() {
    body.classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => body.classList.add('idle'), mode === 'film' ? 1500 : 7000);
  }
  document.addEventListener('pointermove', wake);

  PLACES.forEach((place) => {
    const button = document.createElement('button');
    button.textContent = place.name;
    button.onclick = () => { goTo(place); button.blur(); };
    $('places').append(button);
  });
  const slider = $('bend').querySelector('input');
  slider.addEventListener('input', () => { bendTo = null; bendChosen = true; view.bend = Number(slider.value); });
  document.querySelectorAll('#buttons button').forEach((button) => {
    button.onclick = () => { act(button.dataset.key); button.blur(); };
  });
  const button = (code) => document.querySelector(`[data-key=${code}]`);
  const mark = (code, on) => button(code).classList.toggle('on', on);

  function sunFromDate(date = new Date()) {
    const day = (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 0)) / 86400000;
    const b = (2 * Math.PI * (day - 81)) / 364;
    const equation = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
    const declination = -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365.25);
    view.setSun(declination, (12 - (day % 1) * 24 - equation / 60) * 15);
  }

  // The whole view fits in a link
  function link() {
    const { lat, lon } = view.latLon;
    const sun = directionToLatLon(view.sun);
    const numbers = [lat.toFixed(5), lon.toFixed(5), view.altitude.toPrecision(5), (view.heading / DEG).toFixed(1),
      (view.pitch / DEG).toFixed(1), view.bend.toFixed(3), sun.lat.toFixed(1), sun.lon.toFixed(1)];
    return `${location.origin}${location.pathname}#${numbers.map(Number).join(',')}`;
  }
  function fromLink() {
    const n = location.hash.slice(1).split(',').map(Number);
    if (n.length !== 8 || !n.every(Number.isFinite)) return null;
    return {
      lat: clamp(n[0], -90, 90), lon: n[1], alt: clamp(n[2], 0.001, 30000), heading: n[3], pitch: clamp(n[4], -89, 89),
      bend: clamp(n[5], -1, 1), sun: [clamp(n[6], -90, 90), n[7]],
    };
  }

  let wantPhoto = false;
  function act(code) {
    switch (code) {
      case 'KeyF': playFilm(); break;
      case 'KeyT': timelapse = !timelapse; mark('KeyT', timelapse); break;
      case 'KeyN': timelapse = false; mark('KeyT', false); sunFromDate(); break;
      case 'KeyM': mark('KeyM', score.toggleMute()); break;
      case 'KeyP': wantPhoto = true; break;
      case 'KeyH': body.classList.toggle('hidden'); break;
      case 'KeyB': bendChosen = true; bendTo = (bendTo ?? view.bend) > 0 ? -1 : 1; break;
      case 'KeyL': {
        const url = link();
        history.replaceState(null, '', url);
        const done = (text) => { button('KeyL').textContent = text; setTimeout(() => { button('KeyL').textContent = 'Copy link'; }, 1800); };
        navigator.clipboard?.writeText(url).then(() => done('Copied'), () => done('In the address bar'));
        break;
      }
      case 'KeyV':
        playFilm();
        body.classList.add('recording');
        recorder.start(score.track);
        break;
      default: return false;
    }
    return true;
  }
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || mode === 'intro') return;
    if (recorder.isRecording) return; // don't spoil the take
    if (e.code === 'Space') {
      if (e.target.closest?.('button')) return;
      e.preventDefault();
      if (mode === 'film') pause(!paused);
      return;
    }
    if (e.code === 'Escape' && mode === 'film') setMode('explore');
    else if (/^Digit[1-9]$/.test(e.code)) { if (PLACES[e.code[5] - 1]) goTo(PLACES[e.code[5] - 1]); }
    else if (mode === 'explore' || 'KeyM KeyV KeyF'.includes(e.code)) act(e.code);
    wake();
  });
  // Nobody is watching: wait for them
  let waiting = false;
  document.addEventListener('visibilitychange', () => {
    if (recorder.isRecording) return;
    if (document.hidden && mode === 'film' && !paused) { waiting = true; pause(true); }
    else if (!document.hidden && waiting) { waiting = false; pause(false); }
  });
  $('play').onclick = () => { playFilm(); $('play').blur(); };
  $('explore').onclick = () => { goTo(PLACES[0]); $('explore').blur(); };

  let shown = '';
  function updateReadout() {
    const { lat, lon } = directionToLatLon(view.dir);
    const alt = view.altitude;
    const height = alt < 1 ? `${Math.round(alt * 1000)} m` : `${alt < 10 ? alt.toFixed(1) : Math.round(alt).toLocaleString('en')} km`;
    const sun = Math.round(view.sunAltitude);
    const text = `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'}`
      + `<small>${height} up · ${sun > 0 ? `sun ${sun}° high` : 'night'}</small>`;
    if (text !== shown) { $('where').innerHTML = text; shown = text; }
    if (document.activeElement !== slider) slider.value = view.bend;
  }

  // ---- frame ----

  function frame(dt, { offline = false, cut = false, blend = null } = {}) {
    time += dt;
    let fade = 1;
    const eyes = [];
    let velocity = { ahead: 0, across: 0, rise: 0 };
    const aspect = canvas.width / canvas.height;
    const look = (t) => { sampleFilm(t, scout); eyes.push(scout.eye(aspect)); };

    if (mode === 'film') {
      if (!paused) {
        // Keep time with the music, gently
        const gap = offline || score.time === null ? 0 : score.time - filmTime;
        filmTime += Math.abs(gap) > 0.3 ? gap : dt * (1 + clamp(gap * 2, -0.25, 0.25));
      }
      time = FILM_CLOCK + filmTime;
      if (filmTime >= DURATION) {
        if (recorder.isRecording) recorder.stop();
        remain();
        cut = true;
      } else {
        const now = sampleFilm(filmTime, view);
        fade = now.fade;
        say(now.caption);
        $('end').classList.toggle('on', now.ended);
        birds.startle(now.alarm, now.unease);
        if (!offline) for (const ahead of [1, 2.5, 5]) look(filmTime + ahead);
      }
    } else if (mode === 'intro') {
      // Drifting past the Earth behind the title, while the way down loads
      if (time > 1) for (const t of [15, 21, 25, 31, 40]) look(t);
      sampleFilm(0, view);
      view.travel(time * 25, 90 * DEG);
      view.altitude = 9000;
      view.pitch = -60 * DEG;
      fade = smoothstep(time, 0, 2);
    } else {
      velocity = controls.update(dt);
      if (velocity.bend) { bendTo = null; bendChosen = true; }
      if (velocity.ahead || velocity.across || velocity.rise) hover = null;
      if (bendTo !== null) {
        const rate = dt * (0.12 + 0.5 * (1 - Math.abs(view.bend)));
        view.bend += clamp(bendTo - view.bend, -rate, rate);
        if (view.bend === bendTo) bendTo = null;
      }
      if (timelapse) view.sun.applyAxisAngle(new THREE.Vector3(0, 1, 0), -dt * 0.09);
      updateReadout();
    }
    if (jump) {
      jump.t += dt;
      fade = jump.t < 0.35 ? 1 - jump.t / 0.35 : smoothstep(jump.t, 0.75, 1.8);
      if (jump.t >= 0.35 && !jump.done) { arrive(jump.place); jump.done = true; cut = true; }
      if (jump.t > 1.8) jump = null;
    }

    let height = ground(view.dir);
    if (hover !== null) {
      for (let i = 0; i < 3; i++) { view.altitude = height + hover.above; height = ground(view.dir); }
      if (terrain.isSettled && time - hover.since > 2.5) hover = null;
    }
    // Never let the film's path clip a hill that has just streamed in
    if (view.altitude < height + 0.0025) view.altitude = height + 0.0025;
    terrain.update([view.eye(aspect), ...eyes], dt, offline ? 1000 : undefined, view.sun);
    city.update([view.eye(aspect), ...eyes], dt);
    pipeline.shared.uCloudDrift.value = 0.05 - time * 2e-6; // clear skies over the opening
    pipeline.render(view, { time, dt, fade, cut, offline, blend, groundHeight: height, outWidth: canvas.width, outHeight: canvas.height });

    if (mode === 'explore') {
      const low = 1 - smoothstep(view.altitude - height, 0.5, 12);
      score.explore({
        day: smoothstep(view.sunAltitude, -10, 12),
        wind: clamp(0.10 + 0.5 * low * Math.hypot(velocity.ahead, velocity.across) + 0.25 * low, 0, 1) * (1 - smoothstep(view.altitude, 15, 120)),
        sea: terrain.isWet(4) ? 1 - smoothstep(view.altitude, 0.15, 3) : 0,
      });
    }

    if (wantPhoto) {
      wantPhoto = false;
      canvas.toBlob((blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `inverted-earth-${Date.now()}.png`;
        a.click();
        URL.revokeObjectURL(a.href);
      });
    }
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio, 2);
    const w = Math.round(window.innerWidth * dpr);
    const h = Math.round(window.innerHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
    pipeline.resize(Math.max(16, Math.round(w * quality)), Math.max(16, Math.round(h * quality)));
  }
  window.addEventListener('resize', resize);

  function setLevel(value) {
    level = value;
    pipeline.level = plants.level = city.level = level;
    terrain.detail = DETAIL[level].detail;
    terrain.cache = DETAIL[level].cache;
  }

  /** Milliseconds to draw the title at 1080p */
  function benchmark() {
    const gl = renderer.getContext();
    const pixel = new Uint8Array(4);
    const time = (cut) => {
      const start = performance.now();
      for (let i = 0; i < 4; i++) frame(1e-4, { cut: cut && i === 0 });
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // wait for it
      return (performance.now() - start) / 4;
    };
    pipeline.resize(1920, 1080);
    time(true); // compiles everything
    // Laptop graphics start half asleep, so give them a moment
    const end = performance.now() + 700;
    let best = Infinity;
    while (best > 3 && performance.now() < end) best = Math.min(best, time(false));
    return best;
  }

  // Trade resolution and detail for frame rate
  let slow = 0;
  let fast = 0;
  function adapt(ms) {
    if (!adaptive || document.hidden || ms > 250) return;
    slow = ms > 24 ? slow + 1 : Math.max(0, slow - 1);
    fast = ms < 17.5 ? fast + 1 : 0;
    if (slow > 25) {
      slow = 0;
      fast = -600;
      if (level > 0 && quality < 0.75) setLevel(level - 1);
      else if (quality > 0.45) { quality = Math.max(0.45, quality * 0.85); resize(); }
    }
    if (fast > 900 && quality < 1) { quality = Math.min(1, quality * 1.1); fast = 0; resize(); }
  }

  let speed = null;
  if (adaptive && !params.has('manual')) {
    speed = benchmark();
    if (!params.has('level') && level === 2 && speed > 4.5) setLevel(speed > 11 ? 0 : 1);
  }
  resize();
  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    adapt(now - last);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    frame(dt);
  };
  if (params.has('manual')) {
    // For rendering stills and the film frame by frame
    window.invearth = {
      THREE, view, terrain, pipeline, renderer, DURATION, END, CAPTIONS, frame, setMode, arrive, PLACES,
      seek(t) { mode = 'film'; paused = true; filmTime = t; return sampleFilm(t, view); },
      /** Load the ground for the current view, and for some times ahead, without drawing; true when done */
      stream(...times) {
        const aspect = canvas.width / canvas.height;
        const ahead = times.map((t) => { sampleFilm(t, scout); return scout.eye(aspect); });
        terrain.update([view.eye(aspect), ...ahead], 1, 1000, view.sun);
        city.update([view.eye(aspect), ...ahead], 1);
        return terrain.isSettled && city.isSettled;
      },
      get isSettled() { return terrain.isSettled && city.isSettled; },
      explore() { setMode('explore'); },
      setTime(t) { time = t; },
    };
  } else {
    renderer.setAnimationLoop(loop);
    if (import.meta.env.DEV) {
      window.invearth = {
        THREE, view, terrain, pipeline, renderer, score, goTo, PLACES,
        get quality() { return quality; }, get level() { return level; }, speed, get mode() { return mode; }, get filmTime() { return filmTime; },
      };
    }
  }

  const linked = fromLink();
  if (linked && !params.has('manual')) { setMode('explore'); jump = { place: linked, t: 0.35, done: false }; }
  $('play').disabled = false;
  $('play').textContent = 'Begin';
  $('explore').hidden = false;
  body.classList.remove('loading');
}

init().catch((error) => {
  console.error('Failed to start:', error);
  $('play').textContent = error.message;
  body.classList.remove('loading');
});
