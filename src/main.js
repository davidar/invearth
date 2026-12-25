import * as THREE from 'three';
import { DEG, directionToLatLon } from './lib/geo.js';
import { View } from './lib/view.js';
import { loadMap, loadMercatorMap } from './lib/textures.js';
import { createTerrain } from './lib/terrain.js';
import { createPipeline } from './lib/pipeline.js';
import { createControls } from './lib/controls.js';
import { sampleFilm, DURATION } from './lib/film.js';
import { PLACES } from './lib/places.js';
import { createScore } from './lib/score.js';
import { createRecorder } from './lib/recorder.js';

const $ = (id) => document.getElementById(id);
const { clamp, smoothstep } = THREE.MathUtils;
const canvas = $('view');
const body = document.body;
const params = new URLSearchParams(location.search);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NoToneMapping;

const view = new View();
let mode = 'intro'; // intro | film | explore
let filmTime = 0;
let paused = false;
let time = 0;
let drift = 0.05;      // clouds; chosen for clear skies over the opening
let timelapse = false;
let bendTo = null;     // target of an animated inside-out turn
let jump = null;       // a cut in progress
let lastBend = 0;
let bendChosen = false; // once you've set the bend yourself, leave it be
let quality = Number(params.get('scale')) || 1;
const adaptive = !params.has('scale');

body.classList.add('loading');

async function init() {
  if (!renderer.extensions.has('EXT_color_buffer_float')) throw new Error('This needs a newer graphics card.');
  const [clouds, night, marble, mercator] = await Promise.all([
    loadMap('earth_clouds.jpg', renderer, { gray: true }),
    loadMap('earth_nightmap.jpg', renderer, { gray: true }),
    loadMap('blue_marble.jpg', renderer, { maxWidth: 4096 }),
    loadMercatorMap((f) => { $('play').textContent = `Loading ${Math.round(f * 100)}%`; }),
  ]);
  const terrain = createTerrain({ anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
  const pipeline = createPipeline(renderer, terrain, { clouds, night, marble, mercator });
  const score = createScore();
  const recorder = createRecorder(canvas, () => body.classList.remove('recording'));
  const ground = (dir) => terrain.getHeight(dir);

  const controls = createControls(view, canvas, {
    getGroundHeight: ground,
    onInput() {
      wake();
      if (mode === 'film' && !recorder.isRecording) setMode('explore');
    },
  });

  // ---- modes ----

  function setMode(next) {
    mode = next;
    body.classList.toggle('intro', next === 'intro');
    body.classList.toggle('film', next === 'film');
    body.classList.toggle('explore', next === 'explore');
    if (next !== 'film') { say(''); $('place').classList.remove('on'); }
    controls.stop();
    wake();
  }
  function playFilm() {
    filmTime = 0;
    paused = false;
    timelapse = false;
    score.start();
    setMode('film');
  }
  function goTo(place) {
    jump = { place, t: 0, done: false };
    score.start();
    if (mode !== 'explore') setMode('explore');
  }
  function arrive(p) {
    view.setLatLon(p.lat, p.lon);
    view.altitude = p.alt;
    view.heading = p.heading * DEG;
    view.pitch = p.pitch * DEG;
    view.fov = p.fov ?? 62;
    view.setSun(...p.sun);
    if (!bendChosen) { view.bend = 1; bendTo = null; }
    controls.stop();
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
    idle = setTimeout(() => body.classList.add('idle'), 7000);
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
  const mark = (code, on) => document.querySelector(`[data-key=${code}]`).classList.toggle('on', on);

  function sunFromDate(date = new Date()) {
    const day = (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 0)) / 86400000;
    const b = (2 * Math.PI * (day - 81)) / 364;
    const equation = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
    const declination = -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365.25);
    view.setSun(declination, (12 - (day % 1) * 24 - equation / 60) * 15);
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
      if (mode === 'film') paused = !paused;
      return;
    }
    if (e.code === 'Escape' && mode === 'film') setMode('explore');
    else if (/^Digit[1-9]$/.test(e.code)) { if (PLACES[e.code[5] - 1]) goTo(PLACES[e.code[5] - 1]); }
    else if (mode === 'explore' || 'KeyM KeyV KeyF'.includes(e.code)) act(e.code);
    wake();
  });
  $('play').onclick = () => { playFilm(); $('play').blur(); };
  $('explore').onclick = () => { goTo(PLACES[0]); $('explore').blur(); };

  let shown = '';
  function updateReadout() {
    const { lat, lon } = directionToLatLon(view.dir);
    const alt = view.altitude;
    const height = alt < 10 ? alt.toFixed(1) : Math.round(alt).toLocaleString('en');
    const sun = Math.round(view.sunAltitude);
    const text = `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'}`
      + `<small>${height} km up · ${sun > 0 ? `sun ${sun}° high` : 'night'}</small>`;
    if (text !== shown) { $('where').innerHTML = text; shown = text; }
    if (document.activeElement !== slider) slider.value = view.bend;
  }

  // ---- frame ----

  function frame(dt, { offline = false } = {}) {
    time += dt;
    drift = (drift - dt * 2e-6) % 1;
    let fade = 1;
    let upcoming = [];
    let cut = false;
    let velocity = { ahead: 0, across: 0 };

    if (mode === 'film') {
      const before = filmTime;
      if (!paused) filmTime += dt;
      if (filmTime >= DURATION) {
        if (recorder.isRecording) recorder.stop();
        setMode('explore');
        arrive({ ...PLACES[8] });
        cut = true;
      } else {
        const now = sampleFilm(filmTime, view);
        ({ fade, upcoming } = now);
        cut = before > 0 && sampleFilm.last !== now.index && !now.shot.join;
        sampleFilm.last = now.index;
        say(now.caption);
        if (now.place) $('place').textContent = now.place;
        $('place').classList.toggle('on', Boolean(now.place));
      }
    } else if (mode === 'intro') {
      // Drifting past the Earth behind the title
      sampleFilm(0, view);
      view.travel(time * 25, 90 * DEG);
      view.altitude = 9000;
      view.pitch = -60 * DEG;
      fade = smoothstep(time, 0, 2);
    } else {
      velocity = controls.update(dt);
      if (velocity.bend) { bendTo = null; bendChosen = true; }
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
      fade = jump.t < 0.35 ? 1 - jump.t / 0.35 : smoothstep(jump.t, 0.75, 1.5);
      if (jump.t >= 0.35 && !jump.done) { arrive(jump.place); jump.done = true; cut = true; }
      if (jump.t > 1.5) jump = null;
    }

    const height = ground(view.dir);
    // Never let the film's path clip a mountain that has just streamed in
    if (view.altitude < height + 0.2) view.altitude = height + 0.2;
    terrain.update([view.eye, ...upcoming], offline ? 1000 : undefined);
    pipeline.shared.uCloudDrift.value = drift;
    pipeline.render(view, { time, dt, fade, cut, groundHeight: height, outWidth: canvas.width, outHeight: canvas.height });

    const bending = clamp((Math.abs(view.bend - lastBend) / Math.max(dt, 1e-3)) * 5, 0, 1);
    lastBend = view.bend;
    score.update({
      day: smoothstep(view.sunAltitude, -10, 15),
      height: clamp(Math.log10(Math.max(view.altitude, 1)) / 3.5, 0, 1),
      speed: clamp(Math.hypot(velocity.ahead, velocity.across), 0, 1),
      bending: cut ? 0 : bending,
    });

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

  // Trade resolution for frame rate
  let slow = 0;
  let fast = 0;
  function adapt(ms) {
    if (!adaptive || document.hidden || ms > 250) return;
    slow = ms > 24 ? slow + 1 : Math.max(0, slow - 1);
    fast = ms < 17.5 ? fast + 1 : 0;
    if (slow > 25 && quality > 0.45) { quality = Math.max(0.45, quality * 0.85); slow = 0; fast = -600; resize(); }
    else if (fast > 900 && quality < 1) { quality = Math.min(1, quality * 1.1); fast = 0; resize(); }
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
    // For rendering stills and the trailer frame by frame
    window.invearth = {
      THREE, view, terrain, pipeline, renderer, DURATION, frame, setMode, arrive, PLACES,
      seek(t) { mode = 'film'; paused = true; filmTime = t; return sampleFilm(t, view); },
      /** Update terrain for the current view without drawing; true when done */
      stream(upcoming = []) { terrain.update([view.eye, ...upcoming], 1000); return terrain.isSettled; },
      explore() { setMode('explore'); },
      setTime(t) { time = t; drift = 0.05 - t * 2e-6; },
    };
  } else {
    renderer.setAnimationLoop(loop);
    if (import.meta.env.DEV) window.invearth = { THREE, view, terrain, pipeline, renderer, goTo, PLACES, get quality() { return quality; } };
  }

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
