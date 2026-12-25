import * as THREE from 'three';
import { EARTH_RADIUS } from './lib/geo.js';
import { createAtmosphere } from './lib/atmosphere.js';
import { createGlobe, loadMap } from './lib/globe.js';
import { createTerrain } from './lib/terrain.js';
import { setupControls } from './lib/controls.js';
import { createCameraAnimation, getTotalDuration } from './lib/cameraAnimation.js';
import { createRecorder } from './lib/recorder.js';

const TIMELAPSE_SPEED = 0.5; // hours per second

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(
  60, window.innerWidth / window.innerHeight, 0.1, 2.2 * EARTH_RADIUS);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.45;
document.body.prepend(renderer.domElement);

const loading = document.getElementById('loading');
const info = document.getElementById('info');

async function init() {
  const [cloudMap, nightMap] = await Promise.all([
    loadMap('earth_clouds.jpg', renderer, { gray: true }),
    loadMap('earth_nightmap.jpg', renderer, { gray: true }),
  ]);
  const atmosphere = createAtmosphere({ cloudMap, nightMap });
  // Over the South Pacific: morning in the Americas, night in Asia,
  // afternoon in Australia
  atmosphere.setSunPosition(-20, -150);

  const globe = await createGlobe(renderer, atmosphere.uniforms, (fraction) => {
    loading.textContent = `Loading... ${Math.round(fraction * 100)}%`;
  });
  scene.add(globe);

  const terrain = createTerrain(atmosphere.uniforms, {
    anisotropy: renderer.capabilities.getMaxAnisotropy(),
  });
  scene.add(terrain.group);

  const tour = createCameraAnimation(camera);
  tour.reset();

  const recorder = createRecorder(renderer.domElement, () => updateInfo());
  let timelapse = false;

  const controls = setupControls(camera, renderer.domElement, {
    getGroundHeight: (position) => terrain.getHeight(position),
    onTakeOver() {
      if (recorder.isRecording || !tour.isAnimating) return;
      tour.pause();
      updateInfo();
    },
  });

  let idleTimer;
  function updateInfo() {
    info.classList.toggle('recording', recorder.isRecording);
    info.textContent = recorder.isRecording
      ? `Recording (${getTotalDuration()}s)`
      : [
        `Space: ${tour.isAnimating ? 'pause' : 'play'}`,
        'drag: look', 'WASD: fly', 'Q/E or wheel: altitude', '1-7: views',
        `T: ${timelapse ? 'stop' : 'start'} time`, 'N: sun now', 'V: record',
      ].join('  ·  ');
    info.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => info.classList.add('idle'), 6000);
  }
  document.addEventListener('pointermove', updateInfo);
  updateInfo();

  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (recorder.isRecording) return; // don't spoil the take

    if (event.key >= '1' && event.key <= '7') {
      tour.goToKeyframe(Number(event.key) - 1);
    } else if (event.code === 'Space') {
      event.preventDefault();
      if (tour.isAnimating) tour.pause();
      else tour.play();
    } else if (event.code === 'KeyR') {
      tour.reset();
    } else if (event.code === 'KeyT') {
      timelapse = !timelapse;
    } else if (event.code === 'KeyN') {
      timelapse = false;
      atmosphere.setSunFromDate();
    } else if (event.code === 'KeyV') {
      tour.reset();
      tour.setOnCycleComplete(() => recorder.stop());
      recorder.start();
      tour.play();
    } else {
      return;
    }
    updateInfo();
  });

  if (import.meta.env.DEV) {
    window.invearth = { THREE, camera, renderer, atmosphere, terrain, tour };
  }

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;

    if (tour.isAnimating) tour.update(dt);
    else controls.update(dt);
    if (timelapse) atmosphere.advance(dt * TIMELAPSE_SPEED);

    // Depth precision is precious at this scale: push the near plane out
    // as far as the ground allows
    const altitude = EARTH_RADIUS - camera.position.length();
    camera.near = THREE.MathUtils.clamp(
      (altitude - terrain.getHeight(camera.position)) * 0.2, 0.05, 100);
    camera.updateProjectionMatrix();

    globe.position.copy(camera.position);
    atmosphere.update(camera);
    terrain.update(camera);
    renderer.render(scene, camera);
  });
  loading.classList.add('done');
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

init().catch((error) => {
  console.error('Failed to initialize:', error);
  loading.textContent = `Failed to load: ${error.message}`;
});
