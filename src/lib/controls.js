import * as THREE from 'three';
import { EARTH_RADIUS, hollowBasis, offsetDirection } from './geo.js';

const LOOK = 0.0032;
const SLIP = 6; // pixels a click may wander before it's a drag; twice that for a finger
const MAX_PITCH = Math.PI / 2 - 0.02;
const MIN_CLEARANCE = 0.004; // four metres up
const MAX_ALTITUDE_IN = 5800; // while still bending; once closed there's no limit
const MAX_ALTITUDE_OUT = 30000;
/** How high we can go in a world bent so far, unless it's closed: nearly to the middle */
const roof = (bend) => (bend > 0 ? Math.min(MAX_ALTITUDE_IN / bend, MAX_ALTITUDE_OUT) : MAX_ALTITUDE_OUT);
const FLIGHT = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'BracketLeft', 'BracketRight']);

/**
 * Drag to look, WASD to fly, Q/E or wheel for altitude, [ ] to bend. By touch:
 * a pad to fly, two fingers for altitude. `onInput` hears of each: 'click',
 * 'drag', 'wheel' or 'key'; a pinch counts as the wheel, and the pad as keys.
 */
export function createControls(view, element, { pad, getGroundHeight, onInput }) {
  const keys = new Set();
  const pointers = new Map();
  const velocity = { ahead: 0, across: 0, rise: 0, bend: 0 };
  let spinX = 0;
  let spinY = 0;
  let lastMove = 0;
  let climb = 0;
  let pinch = 0;
  let over = 1;       // -1 once through the middle, until the keys are let go: up has become down
  let lastClimb = 0;
  let cruise = null;  // the height we chose, and how far above the ground that was
  let lift = 0;       // how fast hills are raising us above it, in km/s
  let pace = 0;       // the height above ground that our speed goes by
  let spare = 0;      // room above the roof, for whoever was near the middle when the world opened
  let pressed = null; // where the pointer went down, until it's a drag or a pinch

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
    pressed = pointers.size === 1 ? [e.clientX, e.clientY] : null;
  });
  element.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const slip = e.pointerType === 'mouse' ? SLIP : SLIP * 2;
    if (pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > slip) {
      pressed = null;
      onInput('drag');
    }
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
      const d = Math.max(Math.hypot(m[0] - n[0], m[1] - n[1]), 1);
      if (pinch) {
        climb += Math.log(pinch / d) * 2.2 * over;
        lastClimb = e.timeStamp;
        onInput('wheel');
      }
      pinch = d;
    }
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    if (e.timeStamp - lastMove > 60) spinX = spinY = 0;
    pinch = 0;
    if (!pointers.size) element.style.cursor = 'grab';
  };
  element.addEventListener('pointerup', (e) => {
    if (pressed && pointers.has(e.pointerId)) onInput('click');
    pressed = null;
    release(e);
  });
  element.addEventListener('pointercancel', (e) => { pressed = null; release(e); });
  // Or a tap that brings back the buttons would go on to press the one beneath it
  element.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); });
  element.addEventListener('wheel', (e) => {
    e.preventDefault();
    climb += THREE.MathUtils.clamp(e.deltaY, -100, 100) * 0.002 * over;
    lastClimb = e.timeStamp;
    onInput('wheel');
  }, { passive: false });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Meta') keys.clear(); // a Mac won't tell us when they're let go
    if (!FLIGHT.has(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code.startsWith('Arrow')) {
      if (e.target.matches?.('input')) return; // the slider wants them
      e.preventDefault();
    }
    keys.add(e.code);
    onInput('key');
  });
  document.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => { keys.clear(); pointers.clear(); pressed = null; element.style.cursor = 'grab'; });

  /** By what moves across the screen, which may be upside down after the middle */
  function look(dx, dy) {
    const [c, s] = [Math.cos(view.roll), Math.sin(view.roll)];
    view.heading -= dx * c - dy * s;
    view.pitch = THREE.MathUtils.clamp(view.pitch + dx * s + dy * c, -MAX_PITCH, MAX_PITCH);
  }
  const held = (...codes) => (codes.some((c) => keys.has(c)) ? 1 : 0);

  const push = { across: 0, ahead: 0 }; // of a thumb on the pad
  function lean(across, ahead) {
    Object.assign(push, { across, ahead });
    pad.firstElementChild.style.translate = `${across * 34}px ${-ahead * 34}px`;
  }
  const press = (e) => {
    if (!pad.hasPointerCapture(e.pointerId)) return;
    const { left, top, width } = pad.getBoundingClientRect();
    const [x, y] = [((e.clientX - left) / width) * 2 - 1, 1 - ((e.clientY - top) / width) * 2];
    const far = Math.max(1, Math.hypot(x, y));
    lean(x / far, y / far);
    onInput('key');
  };
  pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); press(e); });
  pad.addEventListener('pointermove', press);
  pad.addEventListener('lostpointercapture', () => lean(0, 0));

  /** Past the middle, the far side's ground is the ground. We keep facing the way we were. */
  function cross() {
    const q = new THREE.Quaternion().setFromRotationMatrix(hollowBasis(view.dir)).multiply(view.quaternion());
    view.dir.negate();
    view.altitude = 2 * EARTH_RADIUS - view.altitude;
    view.setQuaternion(new THREE.Quaternion().setFromRotationMatrix(hollowBasis(view.dir).transpose()).multiply(q));
    over = -over;
    climb = -climb;
    cruise = null;
    lift = 0;
  }

  /** Hills lift us over them, and set us down again behind */
  function follow(speed, bearing, dt) {
    let top = 0;
    for (const s of [0, 0.5, 1, 1.5, 2]) {
      top = Math.max(top, getGroundHeight(offsetDirection(view.dir, speed * s * Math.sin(bearing), speed * s * Math.cos(bearing))));
    }
    const rise = Math.max(cruise.altitude, top + Math.max(cruise.clearance * 0.5, 2 * MIN_CLEARANCE)) - view.altitude;
    const spring = rise > 0 ? 3 : 1.2;
    lift += (rise * spring - 2 * lift) * spring * dt;
  }

  return {
    /** Forget momentum, e.g. after jumping somewhere */
    stop() {
      Object.keys(velocity).forEach((key) => { velocity[key] = 0; });
      spinX = spinY = climb = lift = 0;
      cruise = null;
    },
    /** Keep to the height we're at from here on */
    level() { cruise = null; },
    /** The world has another shape all of a sudden: don't be past the middle of it. True if we had to come down */
    fit() {
      cruise = null;
      if (view.bend <= 0 || view.altitude < (0.999 * EARTH_RADIUS) / view.bend) return false;
      view.altitude = roof(view.bend);
      velocity.rise = climb = lift = 0;
      return true;
    },
    update(dt) {
      const want = {
        ahead: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown') + push.ahead,
        across: held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft') + push.across,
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

      const clearance = Math.max(0.012, view.altitude - getGroundHeight(view.dir));
      const wheel = climb * Math.min(1, dt * 7);
      climb -= wheel;
      if (Math.abs(climb) < 1e-4) climb = 0; // or we'd count as moving for minutes
      if (!cruise) pace = clearance;
      if (!cruise || velocity.rise || Math.abs(wheel) > 1e-4) cruise = { altitude: view.altitude, clearance };
      // Speed scales with height above ground, so every altitude feels alike
      pace *= (Math.max(clearance, cruise.clearance) / pace) ** (1 - Math.exp(-dt * 2));
      const across = velocity.across * Math.cos(view.roll);
      const speed = Math.min(pace * 1.3, 1800) * Math.hypot(velocity.ahead, across);
      if (speed > 0) {
        const bearing = view.heading + Math.atan2(across, velocity.ahead);
        follow(speed, bearing, dt);
        view.travel(speed * dt, bearing);
      } else lift *= 1 - settle;
      view.altitude += lift * dt;
      if (!want.rise && Math.abs(velocity.rise) < 0.02 && performance.now() - lastClimb > 700) over = 1;
      view.bend = THREE.MathUtils.clamp(view.bend + velocity.bend * dt * 0.35, -1, 1);
      const closed = view.bend > 0.9999;
      const slow = closed ? 1 - 0.6 * THREE.MathUtils.smoothstep(view.altitude, 1500, EARTH_RADIUS) : 1;
      view.altitude += clearance * (Math.exp((velocity.rise * over * dt + wheel) * slow) - 1);
      if (closed && view.altitude > EARTH_RADIUS) cross();
      spare = closed ? EARTH_RADIUS - MAX_ALTITUDE_IN : spare * Math.exp(-dt * 1.5);
      const ceiling = closed ? EARTH_RADIUS : roof(view.bend) + spare;
      view.altitude = THREE.MathUtils.clamp(
        view.altitude, getGroundHeight(view.dir) + MIN_CLEARANCE, ceiling);
      const pressed = view.altitude === ceiling;
      if (pressed) { cruise = null; lift = Math.min(lift, 0); } // or we'd climb back up, and through the middle
      // Come upright again as the new ground gets nearer
      if (view.roll) {
        view.roll *= Math.exp(-dt * 1.6 * (1 - THREE.MathUtils.smoothstep(view.altitude, 2500, 6000)));
        if (Math.abs(view.roll) < 1e-4) view.roll = 0;
      }
      return { ...velocity, rise: velocity.rise + wheel, pressed };
    },
  };
}
