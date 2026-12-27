import * as THREE from 'three';
import { DEG, EARTH_RADIUS, directionToLatLon, offsetDirection } from './lib/geo.js';
import { View } from './lib/view.js';
import { loadMap, loadMercatorMap } from './lib/textures.js';
import { createTerrain } from './lib/terrain.js';
import { createPipeline } from './lib/pipeline.js';
import { createStopwatch } from './lib/gpu.js';
import { createPlants } from './lib/plants.js';
import { createBirds } from './lib/birds.js';
import { createCity } from './lib/city.js';
import { createLandmarks } from './lib/landmarks.js';
import { createControls } from './lib/controls.js';
import * as long from './lib/film.js';
import * as short from './lib/short.js';
import { PLACES } from './lib/places.js';
import { nameOf } from './lib/gazetteer.js';
import { createScore } from './lib/score.js';
import { createRecorder } from './lib/recorder.js';

const $ = (id) => document.getElementById(id);
const { clamp, smoothstep, lerp } = THREE.MathUtils;
const canvas = $('view');
const body = document.body;
const params = new URLSearchParams(location.search);
// Which film. CLOCK is what the time is when it starts, so that every showing is the same
const { sampleFilm, isParis, AHEAD, DURATION, END, CAPTIONS, CLOCK } = params.has('short') ? short : long;

const view = new View();
let mode = 'intro';    // intro | film | explore
let filmTime = 0;
let paused = false;
let time = 0;          // the world's clock: sea, wind, lamps, weather
let timelapse = false;
let bendTo = null;     // target of an animated inside-out turn
let bendChosen = false; // once you've set the bend yourself, leave it be
let jump = null;       // a cut in progress
let hover = null;      // the height to keep to, over the sea or the ground, while the land we've come to loads
let coast = Infinity;  // km to the nearest sea
let quality = Number(params.get('scale')) || 1; // resolution
const adaptive = !params.has('scale');

// How much detail to draw: 0 for phones, 2 for proper graphics cards
const DETAIL = [{ detail: 0.62, slack: 1, cache: 220 }, { detail: 0.7, slack: 0.5, cache: 420 }, { detail: 1, slack: 0, cache: 600 }, { detail: 1.35, slack: 0, cache: 900 }];
const touch = matchMedia('(pointer: coarse)').matches;
const phone = touch && Math.min(screen.width, screen.height) < 820;
const pinned = /^[0-3]$/.test(params.get('level'));
let level = pinned ? Number(params.get('level')) : phone ? 0 : 2;   // 3 is for rendering video

function createRenderer() {
  let made = null;
  try {
    made = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  } catch {
    throw new Error('This browser offers no 3D graphics.');
  }
  if (!made.extensions.has('EXT_color_buffer_float')) throw new Error('This needs a newer graphics card.');
  // Every card has 16. But a browser may hold back, so that all of them look the same to those who'd tell people apart
  if (made.capabilities.maxTextures < 16) throw new Error('This browser limits 3D graphics too much, probably to keep you from being tracked.');
  made.toneMapping = THREE.NoToneMapping;
  return made;
}

let failed = false;
async function init() {
  const renderer = createRenderer();
  const score = createScore((on) => { if (mode === 'film' && !isOver() && paused === on) pause(!on); });
  const [clouds, night, marble, mercator] = await Promise.all([
    loadMap(level ? 'earth_clouds.jpg' : 'earth_clouds_small.jpg', renderer, { gray: true }), // phones are short of memory
    loadMap('earth_nightmap.jpg', renderer, { gray: true }),
    loadMap('blue_marble.jpg', renderer),
    loadMercatorMap((f) => { if (!failed) $('play').textContent = `Loading ${Math.round(f * 100)}%`; }, level > 0),
    // Wait for the music, but not for ever
    Promise.race([score.load(), new Promise((done) => { setTimeout(done, 12000); })]),
  ]);
  const pipeline = createPipeline(renderer, { clouds, night, marble, mercator }, level);
  const terrain = createTerrain({
    renderer, anisotropy: Math.min([4, 8, 8, 16][level], renderer.capabilities.getMaxAnisotropy()), ground: pipeline.shared, sharp: level > 0, ...DETAIL[level],
  });
  terrain.rivers = isParis;
  const birds = createBirds(pipeline.shared);
  const city = createCity(pipeline.shared, terrain, level, level ? 8 : 4);
  const plants = createPlants(pipeline.gpu, pipeline.shared, terrain, city, level);
  const landmarks = createLandmarks(pipeline.shared);
  pipeline.use(terrain, [plants, birds, city, landmarks]);
  const recorder = createRecorder(canvas, [$('caption'), ...$('end').children], () => body.classList.remove('recording'));
  const ground = (dir) => terrain.getHeight(dir, view.altitude);
  const scout = new View(); // looks ahead, to load what we'll see

  const controls = createControls(view, canvas, {
    pad: $('pad'),
    getGroundHeight: ground,
    onInput(kind) {
      wake();
      if (jump?.dark) jump.since = -Infinity; // can't wait
      if (kind === 'click') body.classList.remove('hidden');
      if (mode === 'explore') score.wake();
      if (mode !== 'film' || recorder.isRecording) return;
      if (kind === 'click') hold();
      else if (kind !== 'wheel') leave();
    },
  });

  // ---- modes ----

  function setMode(next) {
    if (mode === 'film' && next !== 'film') {
      score.stop();
      if (jump) jump.then = null; // it was about to go on
      if (filmTime > END - 8) filmTime = 0; // nothing left to come back to
      button('KeyF').textContent = filmTime ? 'Resume film' : 'Film';
    }
    mode = next;
    terrain.rivers = next === 'explore' ? () => true : isParis;
    for (const name of ['intro', 'film', 'explore']) body.classList.toggle(name, name === next);
    if (next !== 'film') { say(''); $('end').classList.remove('on'); }
    hover = null;
    controls.stop();
    wake();
    keepAwake();
  }
  // Phones would dim their screens in the middle of the film
  let lock = null; // the promise of one
  function keepAwake() {
    lock?.then((held) => held?.release());
    lock = mode === 'film' && !paused ? navigator.wakeLock?.request('screen').catch(() => null) : null;
  }
  /** To go dark for a jump, from as dark as it is already */
  let seen = 1; // how bright the last frame was
  const dim = () => 0.35 * (1 - seen);
  function playFilm(from = 0) {
    timelapse = false;
    bendTo = null;
    mark('KeyT', false);
    name('');
    const show = () => { filmTime = from; setMode('film'); };
    const start = () => { pause(false); score.play(from); };
    // Partway, the ground has to load first
    if (from) jump = { t: dim(), go() { show(); pause(true); score.explore(null); }, then: start };
    else { jump = null; show(); start(); }
  }
  function pause(on) {
    paused = on;
    score.pause(on);
    recorder.pause(on);
    body.classList.toggle('paused', on);
    keepAwake(); // again, as a phone that has been elsewhere has forgotten about it
    wake();
  }
  const isOver = () => mode === 'film' && filmTime > END;
  /** Stop the film for a while, or go on with it. From the last card, that's to what comes after. */
  function hold() {
    if (isOver()) leave();
    else pause(!paused);
  }
  /** Look around from wherever the film has got to */
  function leave() {
    if (isOver()) jump = { t: 1, go: remain };
    else setMode('explore');
  }
  function goTo(place) {
    jump = { t: dim(), go() { arrive(place); } };
    name(place.name);
    score.wake();
    if (mode !== 'explore') setMode('explore');
  }
  function arrive(p) {
    view.setLatLon(p.lat, p.lon);
    view.heading = p.heading * DEG;
    view.pitch = p.pitch * DEG;
    view.roll = (p.roll ?? 0) * DEG;
    view.setSun(...p.sun);
    if (p.bend !== undefined) { view.bend = p.bend; bendTo = null; bendChosen = p.bend !== 1; }
    else if (!bendChosen) { view.bend = 1; bendTo = null; }
    hover = { alt: p.alt, above: p.above };
    stand();
    if (controls.fit()) hover.alt = view.altitude; // links can ask for what's past the middle
    view.fov = p.fov ?? view.wide;
    controls.stop();
  }
  /** Be as high as we mean to, going by what we know of the ground, which looks taller from higher up */
  function stand() {
    for (let i = 0; i < 3; i++) view.altitude = hover.alt ?? ground(view.dir) + hover.above;
  }
  /** Is all the land in view there, give or take one step of detail? Or two, if it takes long */
  function isReady(waited) {
    const mapped = terrain.drawn.reduce((sum, tile) => sum + 4 ** -tile.z, 0); // of the world; at first there's none
    return terrain.isSettled || (mapped > 0.99 && terrain.isSharp(waited < 4000 ? 0.6 : 0.3));
  }
  /** The film is over: stay by the second lighthouse */
  function remain() {
    setMode('explore');
    sampleFilm(199, view);
    bendChosen = false;
  }

  // ---- interface ----

  const caption = $('caption');
  function say(text, aside = false) {
    if (text) {
      caption.textContent = text;
      caption.classList.toggle('aside', aside);
    }
    caption.classList.toggle('on', Boolean(text));
  }
  /** The place we're going to, across the dark */
  function name(text) {
    if (text) $('name').textContent = text;
    $('name').classList.toggle('on', Boolean(text));
  }
  let idle;
  function wake() {
    body.classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => body.classList.add('idle'), mode === 'film' && !paused ? 1500 : 7000);
  }
  document.addEventListener('pointermove', wake);
  if (touch) $('pause').textContent = $('pause').textContent.replace('Click', 'Tap');

  PLACES.forEach((place, i) => {
    const button = document.createElement('button');
    const key = document.createElement('kbd');
    key.textContent = (i + 1) % 10;
    button.append(place.name, key);
    button.onclick = () => { goTo(place); button.blur(); };
    $('places').append(button);
  });
  const slider = $('bend').querySelector('input');
  slider.addEventListener('input', () => { bendTo = null; bendChosen = true; view.bend = Number(slider.value); if (controls.fit()) hover = null; });
  slider.addEventListener('pointerup', () => slider.blur()); // the arrow keys are for flying again
  document.querySelectorAll('#buttons button').forEach((button) => {
    button.onclick = () => { act(button.dataset.key); button.blur(); };
  });
  const button = (code) => document.querySelector(`[data-key=${code}]`);
  button('KeyV').hidden = !recorder.isPossible;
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
    if (view.roll) numbers.push((view.roll / DEG).toFixed(1)); // near the middle, up may be down
    return `${location.origin}${location.pathname}#${numbers.map(Number).join(',')}`;
  }
  function fromLink() {
    const n = location.hash.slice(1).split(',').map(Number);
    if (n.length < 8 || n.length > 9 || !n.every(Number.isFinite)) return null;
    return {
      lat: clamp(n[0], -90, 90), lon: n[1], alt: clamp(n[2], 0.001, 30000), heading: n[3], pitch: clamp(n[4], -89, 89),
      bend: clamp(n[5], -1, 1), sun: [clamp(n[6], -90, 90), n[7]], roll: n[8],
    };
  }
  window.addEventListener('hashchange', () => {
    const place = fromLink();
    if (place && !recorder.isRecording) goTo({ ...place, name: '' });
  });

  let wantPhoto = false;
  function act(code) {
    switch (code) {
      case 'KeyF': playFilm(mode === 'film' ? 0 : filmTime); break;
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
        if (!recorder.isPossible) break;
        playFilm();
        if (recorder.start(score.track)) body.classList.add('recording');
        break;
      default: return false;
    }
    return true;
  }
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || mode === 'intro') return;
    if (recorder.isRecording) { // don't spoil the take
      if (e.code === 'Escape') { recorder.stop(); leave(); }
      return;
    }
    if (e.code === 'Space') {
      if (e.target.closest?.('button')) return;
      e.preventDefault();
      if (mode === 'film') hold();
      return;
    }
    if (e.code === 'Escape' && mode === 'film') leave();
    else if (/^Digit/.test(e.code)) goTo(PLACES[(Number(e.code[5]) + 9) % 10]);
    else if (mode === 'explore' || 'KeyM KeyV KeyF'.includes(e.code)) act(e.code);
    wake();
  });
  // Nobody is watching: wait for them
  let waiting = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && mode === 'explore') score.explore(null);
    if (document.hidden && mode === 'film' && !paused) { waiting = true; pause(true); }
    else if (!document.hidden && waiting) { waiting = false; pause(false); }
  });
  // Phones take the graphics card away from pages in the background, and all that was on it is lost
  canvas.addEventListener('webglcontextrestored', () => {
    if (mode === 'explore') history.replaceState(null, '', link());
    location.reload();
  });
  $('play').onclick = () => { playFilm(); $('play').blur(); };
  $('explore').onclick = () => { goTo(PLACES[0]); $('explore').blur(); };

  const far = (km) => (km < 1 ? `${Math.round(km * 1000)} m`
    : `${km < 10 ? km.toFixed(1) : Number(Math.round(km).toPrecision(3)).toLocaleString('en')} km`);
  const placeAt = (dir, away) => nameOf(dir, away, terrain.getHeight(dir) <= 0);

  /** What's in the middle of the view: a hill in the way, or else wherever the world curves up to meet it */
  function gaze() {
    const { depth } = view;
    for (let km = 0.5; km < Math.min(depth, 300); km *= 1.2) {
      const { dir, altitude } = view.ahead(km);
      if (altitude < ground(dir)) return { dir, km };
    }
    return depth < Infinity ? { dir: view.ahead(depth).dir, km: depth } : null;
  }

  const changed = {};
  function write(id, text, softly = false) {
    const element = $(id);
    if (element.textContent === text) return;
    element.textContent = text;
    const now = performance.now();
    if (softly && now - (changed[id] ?? 0) > 1000) element.animate({ opacity: [0, 1] }, 500);
    changed[id] = now;
  }
  let here = '';
  let over = '';
  // One of these at a time, or they'd take long enough to drop a frame
  const readings = [
    () => {
      const { lat, lon } = view.latLon;
      const minutes = Math.floor((((lon - directionToLatLon(view.sun).lon) / 15 + 36) % 24) * 60);
      here = placeAt(view.dir, view.altitude);
      write('here', here[0].toUpperCase() + here.slice(1), true);
      // Not counting how much taller than life the land here is drawn
      const height = view.altitude - ground(view.dir) + terrain.getHeight(view.dir, 0);
      write('height', `${far(height)} up, ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} by the sun`);
      write('position', `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'}`);
    },
    () => {
      // Only a closed world has something overhead
      const up = 2 * EARTH_RADIUS - view.altitude;
      over = view.bend > 0.999 ? placeAt(view.dir.clone().negate(), up) : '';
      write('over', over, true);
      write('over-far', over && far(up));
    },
    () => {
      const seen = gaze();
      const ahead = seen ? placeAt(seen.dir, seen.km) : '';
      const news = ahead !== here && ahead !== over;
      write('ahead', news ? ahead : '', true);
      write('ahead-far', news && seen ? far(seen.km) : '');
    },
    () => {
      // How far it is to the sea, if we're low enough to hear it
      coast = Infinity;
      if (view.altitude > 3) return;
      const isWet = (km, a) => terrain.getHeight(offsetDirection(view.dir, km * Math.sin(a), km * Math.cos(a))) <= 0;
      for (const km of [0, 0.15, 0.4, 0.8, 1.5, 2.5, 4]) {
        for (let a = 0; a < 2 * Math.PI; a += Math.PI / 6) if (isWet(km, a) && isWet(km + 1, a)) { coast = km; return; } // no mere river
      }
    },
  ];
  let turn = 0;
  let readAt = 0;
  function updateReadout(flying) {
    slider.value = view.bend;
    if (performance.now() < readAt) return;
    readAt = performance.now() + 40;
    if (flying) wake();
    readings[turn]();
    turn = (turn + 1) % readings.length;
  }

  // ---- frame ----

  let unseen = 0; // frames since it went dark
  function frame(dt, { offline = false, cut = false, blend = null } = {}) {
    time += dt;
    let fade = 1, dusk = 1, star = 1;
    const eyes = [];
    let velocity = { ahead: 0, across: 0, rise: 0 };
    const aspect = canvas.width / canvas.height;
    // What's in view later is only fetched for now. At level 2 it's drawn as well, and far ground is a little finer
    const look = (t, later = true) => { sampleFilm(t, scout); eyes.push({ ...scout.eye(aspect), later: later && level < 2 }); };

    if (mode === 'film') {
      if (!paused) {
        // Keep time with the music, gently
        const gap = offline || score.time === null ? 0 : score.time - filmTime;
        filmTime += Math.abs(gap) > 0.3 ? gap : dt * (1 + clamp(gap * 2, -0.25, 0.25));
      }
      time = CLOCK + filmTime;
      if (filmTime >= DURATION) {
        if (recorder.isRecording) recorder.stop();
        jump = { t: 1, go: remain };
      } else {
        const now = sampleFilm(filmTime, view);
        ({ fade, dusk, star } = now);
        say(now.caption, now.aside);
        $('end').classList.toggle('on', now.ended);
        birds.startle(now.alarm, now.unease);
        if (!offline) for (const ahead of [1, 2.5, 5]) look(filmTime + ahead, ahead > 1);
        if (!offline) for (const [from, to, t] of AHEAD) if (filmTime > from && filmTime < to) { look(t); eyes.at(-1).later = true; }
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
      const moving = velocity.ahead || velocity.across || velocity.rise;
      if (moving || velocity.pressed) hover = null;
      if (bendTo !== null) {
        const rate = dt * (0.01 + 0.62 * Math.sqrt(1 - Math.abs(view.bend))); // it starts and stops gently
        view.bend += clamp(bendTo - view.bend, -rate, rate);
        if (view.bend === bendTo) bendTo = null;
      }
      if (!offline) view.fov += (view.wide - view.fov) * (1 - Math.exp(-dt * 1.5));
      if (timelapse) view.sun.applyAxisAngle(new THREE.Vector3(0, 1, 0), -dt * 0.09);
      updateReadout(moving || velocity.bend);
      if (!jump && !offline) fade = Math.min(1, seen + dt * 1.5); // we may have left the film while it was dark
    }
    if (jump) {
      jump.t += dt;
      if (jump.go) {
        fade *= Math.max(0, 1 - jump.t / 0.35);
        if (jump.t > 0.35) { jump.go(); jump = { dark: true, then: jump.then }; cut = true; unseen = 0; }
      } else if (jump.dark) {
        // Until there's something to see, but not for ever
        fade = 0;
        jump.since ??= performance.now(); // not before the first frame is done: it may have shaders to compile
        const waited = performance.now() - jump.since;
        if ((waited > 400 && isReady(waited) && ((city.isReady && landmarks.isReady && terrain.isLit) || waited > 4000)) || waited > 8000) { jump.then?.(); jump = { t: 0 }; wake(); }
      } else {
        fade *= smoothstep(jump.t, 0, 1.2);
        if (jump.t > 0.6) name('');
        if (jump.t > 1.2) jump = null;
      }
    }
    seen = fade * Math.max(0, 1 + Math.log2(dusk) / 10);
    body.classList.toggle('dark', Boolean(jump?.go ?? jump?.dark));

    let height = ground(view.dir);
    let isThere = false; // as high as we want to be
    if (hover) {
      // Not in one step, if anybody is looking
      const from = view.altitude;
      stand();
      const goal = view.altitude;
      if (fade && !offline) view.altitude = lerp(from, goal, 1 - Math.exp(-dt * 2));
      height = ground(view.dir);
      controls.level();
      isThere = Math.abs(view.altitude - goal) < 0.002 * goal;
    }
    // Never let the film's path clip a hill that has just streamed in
    if (view.altitude < height + 0.0025) view.altitude = height + 0.0025;
    // Below level 2 the film's ground is no finer than its pixels: tiles are what keeps the processor busy.
    // Wandering, we come close to steep mountains, and it would show
    terrain.detail = DETAIL[level].detail * (mode === 'film' && level < 2 ? quality : 1);
    terrain.update([view.eye(aspect), ...eyes], dt, offline ? Infinity : jump?.dark ? 12 : mode === 'intro' ? 5 : undefined, view.sun);
    if (isThere && !jump && terrain.isSettled) hover = null; // (before that it would still be the last place that's settled)
    city.update([view.eye(aspect), ...eyes], dt, Boolean(jump?.dark));
    landmarks.update([view.eye(aspect), ...eyes], Boolean(jump?.dark));
    // Nobody sees these, so leave the graphics card to the loading and draw only a few
    if (jump?.dark) {
      if (unseen++ % 8) return;
      cut = true;
    }
    pipeline.shared.uCloudDrift.value = 0.05 - time * 2e-6; // clear skies over the opening
    pipeline.render(view, { time, dt, fade, dusk, star, cut, offline, blend, filming: mode === 'film', groundHeight: height, outWidth: canvas.width, outHeight: canvas.height });

    if (mode === 'explore') {
      const low = 1 - smoothstep(view.altitude - height, 0.5, 12);
      score.explore({
        day: smoothstep(view.sunAltitude, -10, 12),
        wind: clamp(0.10 + 0.5 * low * Math.hypot(velocity.ahead, velocity.across) + 0.25 * low, 0, 1) * (1 - smoothstep(view.altitude, 15, 120)),
        sea: (1 - smoothstep(coast, 0.3, 4)) * (1 - smoothstep(view.altitude, 0.15, 3)),
      });
    }

    recorder.take();
    if (wantPhoto) {
      wantPhoto = false;
      canvas.toBlob((blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `inverted-earth-${Date.now()}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      });
    }
  }

  let most = 1;          // of the resolution, that we've room for
  function resize() {
    const dpr = Math.min(window.devicePixelRatio, 2);
    const w = Math.round(window.innerWidth * dpr);
    const h = Math.round(window.innerHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
    if (quality > most) most = 1;
    pipeline.resize(...[quality, most].flatMap((part) => [w, h].map((n) => Math.max(16, Math.round(n * part)))));
  }
  window.addEventListener('resize', resize);

  function setLevel(value) {
    level = value;
    pipeline.level = plants.level = city.level = level;
    terrain.slack = DETAIL[level].slack;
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

  function setQuality(value) {
    quality = value;
    resize();
  }

  // Trade resolution for frame rate, and detail once that has gone far enough
  const watch = adaptive ? createStopwatch(renderer.getContext()) : null;
  const least = () => (window.devicePixelRatio < 1.5 ? 0.6 : 0.5);
  const recent = [];     // how long the last frames took,
  const drawing = [];    // and the graphics card's part in it
  let since = 0;         // our last look, ms
  let pace = 1000 / 30;  // the best this screen and browser can do
  let late = 0;          // for how many looks in a row we've been late,
  let slow = 0;          // or as coarse as we go, and still too slow,
  let calm = 0;          // or all has been well
  function adapt(ms) {
    const told = watch?.read() ?? [];
    if (!adaptive || document.hidden || jump?.dark || ms > 250) return;
    drawing.push(...told);
    recent.push(Math.min(ms, 50));
    since += ms;
    const sum = (n) => recent.slice(-n).reduce((sum, v) => sum + v, 0);
    if (recent.length > 3) pace = clamp(sum(4) / 4, 1000 / 60, pace);
    // A small card also takes long to put the page together, so leave it more of each frame for that
    const share = level < 2 ? 0.66 : 0.86;
    if (drawing.length >= 12) follow(drawing.sort((a, b) => a - b)[drawing.length >> 1] / (pace * share));
    // A look takes two thirds of a second, not so many frames: whoever is slowest needs help soonest
    if (since < 660 || recent.length < 5) return;
    const took = sum(Infinity) / recent.length;
    recent.length = since = 0;
    if (mode === 'intro') return; // the title is busy loading the film
    late = took > pace * 1.12 ? late + 1 : 0;
    if (late > 15) coarsen();
    else if (!watch) guess(took);
  }
  function coarsen() {
    late = slow = calm = 0;
    before = null;
    if (level > 0 && !pinned) setLevel(level - 1);
  }

  /** Given how much of the time it has the card needs, a few times a second */
  function follow(load) {
    drawing.length = 0;
    slow = load > 1.05 && quality <= least() ? slow + 1 : 0;
    if (slow > 15) coarsen();
    else if (load > 1.04) {
      calm = 0;
      setQuality(Math.max(least(), quality * clamp(1 / Math.sqrt(load), 0.9, 0.98)));
    } else if (quality < 1 && (load < 0.95 || ++calm > 10)) { // cards idle along if we let them, so try now and then
      calm = 0;
      setQuality(Math.min(1, quality * clamp(1 / Math.sqrt(load), 1.01, 1.03)));
    }
  }

  // Where we aren't told, take away some pixels and see if it helps
  let before = null;     // how things were until we did
  let rest = 0;          // looks to wait after it didn't
  let raised = false;
  let patience = 5;      // looks before we try for more
  function guess(took) {
    if (late) {
      if (raised && calm < 4) patience = Math.min(patience * 2, 40);
      raised = false;
      calm = 0;
      if (before && took > before.took * 0.95) {
        // It's the processor that's late, not the graphics: we may as well see clearly.
        // Only less detail would help, if this goes on
        setQuality(before.quality);
        before = null;
        rest = 8;
        late += 5;
      } else if (quality <= least()) coarsen();
      else if (rest > 0) rest--;
      else if (late > 1) { // once is an accident
        before = { took, quality };
        setQuality(Math.max(least(), quality * clamp(Math.sqrt(pace / took), 0.75, 0.9)));
      }
    } else {
      before = null;
      if (took > pace * 1.05 || quality === 1 || ++calm < patience) return;
      if (raised) patience = 5; // the last try went well
      raised = true;
      calm = 0;
      setQuality(Math.min(1, quality * 1.1));
    }
  }

  let speed = null;
  if (adaptive && !params.has('manual')) {
    speed = benchmark();
    if (!pinned && level === 2 && speed > 3.5) setLevel(speed > 11 ? 0 : 1);
    // Big screens on small chips would take the film's first seconds to get used to
    const pixels = window.innerWidth * window.innerHeight * Math.min(window.devicePixelRatio, 2) ** 2;
    if (level < 2) quality = clamp(Math.sqrt(12e6 / (speed * pixels)), 0.5, 1);
    most = Math.min(1, quality * 1.3);
  }
  resize();
  pipeline.rehearse();
  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    adapt(now - last);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    watch?.start();
    frame(dt);
    watch?.stop();
  };
  if (params.has('manual')) {
    // For rendering stills and the film frame by frame
    window.invearth = {
      THREE, view, terrain, pipeline, renderer, DURATION, END, CAPTIONS, frame, setMode, arrive, PLACES,
      seek(t) { mode = 'film'; paused = true; filmTime = t; return sampleFilm(t, view); },
      /** Load the ground for the current view, and for some times ahead, without drawing; true when done */
      stream(...times) {
        const aspect = canvas.width / canvas.height;
        const ahead = times.map((t) => { sampleFilm(t, scout); return { ...scout.eye(aspect), later: true }; });
        terrain.update([view.eye(aspect), ...ahead], 0, Infinity, view.sun);
        city.update([view.eye(aspect), ...ahead], 0);
        landmarks.update([view.eye(aspect), ...ahead], true);
        return terrain.isSettled && city.isSettled && landmarks.isSettled;
      },
      get isSettled() { return terrain.isSettled && city.isSettled && landmarks.isSettled; },
      explore() { setMode('explore'); },
      setTime(t) { time = t; },
      setLevel,
      setQuality,
    };
  } else {
    // If one frame should fail, there's still the next: so ask for that first
    const again = () => { requestAnimationFrame(again); loop(); };
    requestAnimationFrame(again);
    if (import.meta.env.DEV) {
      window.invearth = {
        THREE, view, terrain, pipeline, renderer, score, goTo, playFilm, PLACES,
        get quality() { return quality; }, get level() { return level; }, speed, get mode() { return mode; }, get filmTime() { return filmTime; },
      };
    }
  }

  const linked = fromLink();
  if (linked && !params.has('manual')) {
    setMode('explore');
    jump = { t: 1, go() { arrive(linked); } };
  } else {
    $('play').disabled = false;
    $('play').textContent = 'Begin';
    $('explore').hidden = false;
  }
  body.classList.remove('loading');
}

init().catch((error) => {
  failed = true;
  console.error('Failed to start:', error);
  $('play').textContent = error.message;
  $('hint').hidden = true;
  body.classList.remove('loading');
});
