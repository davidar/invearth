import * as THREE from 'three';

const LOOK = 0.0032;
const MAX_PITCH = Math.PI / 2 - 0.02;
const MIN_CLEARANCE = 0.25;
const MAX_ALTITUDE_IN = 5800; // the centre is at 6371
const MAX_ALTITUDE_OUT = 30000;
const FLIGHT = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'BracketLeft', 'BracketRight']);

/** Drag to look, WASD to fly, Q/E or wheel for altitude, [ ] to bend */
export function createControls(view, element, { getGroundHeight, onInput }) {
  const keys = new Set();
  const pointers = new Map();
  const velocity = { ahead: 0, across: 0, rise: 0, bend: 0 };
  let spinX = 0;
  let spinY = 0;
  let lastMove = 0;
  let climb = 0;
  let pinch = 0;

  element.style.touchAction = 'none';
  element.style.cursor = 'grab';
  element.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    pinch = 0;
    spinX = spinY = 0;
    lastMove = e.timeStamp;
    element.setPointerCapture(e.pointerId);
    element.style.cursor = 'grabbing';
    onInput();
  });
  element.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const scale = (LOOK * view.fov) / 60 / pointers.size;
    const dx = (e.clientX - p[0]) * scale;
    const dy = (e.clientY - p[1]) * scale;
    look(dx, dy);
    // Smoothed speed in radians per second, to glide on after letting go
    const elapsed = Math.max(0.008, (e.timeStamp - lastMove) / 1000);
    lastMove = e.timeStamp;
    const blend = Math.min(1, elapsed * 25);
    spinX += (dx / elapsed - spinX) * blend;
    spinY += (dy / elapsed - spinY) * blend;
    p[0] = e.clientX;
    p[1] = e.clientY;
    if (pointers.size === 2) {
      const [m, n] = [...pointers.values()];
      const d = Math.hypot(m[0] - n[0], m[1] - n[1]);
      if (pinch) climb += Math.log(pinch / d) * 1.5;
      pinch = d;
    }
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    if (e.timeStamp - lastMove > 60) spinX = spinY = 0;
    pinch = 0;
    if (!pointers.size) element.style.cursor = 'grab';
  };
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
  element.addEventListener('wheel', (e) => {
    e.preventDefault();
    climb += THREE.MathUtils.clamp(e.deltaY, -100, 100) * 0.002;
    onInput();
  }, { passive: false });
  document.addEventListener('keydown', (e) => {
    if (!FLIGHT.has(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
    keys.add(e.code);
    onInput();
  });
  document.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => { keys.clear(); pointers.clear(); });

  function look(dx, dy) {
    view.heading -= dx;
    view.pitch = THREE.MathUtils.clamp(view.pitch + dy, -MAX_PITCH, MAX_PITCH);
  }
  const held = (...codes) => (codes.some((c) => keys.has(c)) ? 1 : 0);

  return {
    /** Forget momentum, e.g. after jumping somewhere */
    stop() {
      Object.keys(velocity).forEach((key) => { velocity[key] = 0; });
      spinX = spinY = climb = 0;
    },
    update(dt) {
      const want = {
        ahead: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'),
        across: held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'),
        rise: held('KeyQ') - held('KeyE'),
        bend: held('BracketRight') - held('BracketLeft'),
      };
      const settle = 1 - Math.exp(-dt * 5);
      for (const key in want) {
        velocity[key] += (want[key] - velocity[key]) * settle;
        if (Math.abs(velocity[key]) < 1e-3 && !want[key]) velocity[key] = 0;
      }
      if (!pointers.size && Math.abs(spinX) + Math.abs(spinY) > 1e-4) {
        look(spinX * dt, spinY * dt);
        const drag = Math.exp(-dt * 7);
        spinX *= drag;
        spinY *= drag;
      }

      // Speed scales with height above ground, so every altitude feels alike
      const clearance = Math.max(MIN_CLEARANCE, view.altitude - getGroundHeight(view.dir));
      const speed = Math.hypot(velocity.ahead, velocity.across);
      if (speed > 0) {
        view.travel(Math.min(clearance * 1.3, 1800) * speed * dt,
          view.heading + Math.atan2(velocity.across, velocity.ahead));
      }
      const wheel = climb * Math.min(1, dt * 7);
      climb -= wheel;
      view.altitude += clearance * (Math.exp(velocity.rise * dt + wheel) - 1);
      view.bend = THREE.MathUtils.clamp(view.bend + velocity.bend * dt * 0.35, -1, 1);
      const ceiling = view.bend > 0
        ? Math.min(MAX_ALTITUDE_IN / view.bend, MAX_ALTITUDE_OUT) : MAX_ALTITUDE_OUT;
      view.altitude = THREE.MathUtils.clamp(
        view.altitude, getGroundHeight(view.dir) + MIN_CLEARANCE, ceiling);
      return velocity;
    },
  };
}
