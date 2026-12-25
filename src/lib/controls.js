import * as THREE from 'three';
import { EARTH_RADIUS } from './geo.js';

const LOOK_SPEED = 0.003;
const MAX_PITCH = Math.PI / 2 - 0.02;
const MIN_CLEARANCE = 0.3; // km above the ground
const MAX_ALTITUDE = 5000;
const FLIGHT_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
]);

/**
 * Drag to look, WASD to fly along the surface, Q/E or the wheel for altitude.
 * Everything is derived from the camera each time, so it can take over from the
 * tour at any moment. (No pointer lock: it's unreliable in Flatpak Chrome.)
 */
export function setupControls(camera, element, { getGroundHeight = () => 0, onTakeOver } = {}) {
  const keys = new Set();
  let pointer = null;
  let climb = 0; // pending altitude change from the wheel, in e-folds

  const up = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  function readFrame() {
    up.copy(camera.position).normalize().negate();
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    right.addScaledVector(up, -right.dot(up)).normalize();
    forward.crossVectors(up, right);
  }

  function rotate(vector, angle) {
    camera.quaternion.premultiply(quat.setFromAxisAngle(vector, angle)).normalize();
  }

  element.style.cursor = 'grab';
  element.style.touchAction = 'none';

  element.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || pointer) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    element.setPointerCapture(event.pointerId);
    element.style.cursor = 'grabbing';
    onTakeOver?.();
  });

  element.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointer?.id) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;

    readFrame();
    rotate(up, dx * LOOK_SPEED);
    readFrame();
    const look = camera.getWorldDirection(axis);
    const pitch = Math.asin(THREE.MathUtils.clamp(look.dot(up), -1, 1));
    const target = THREE.MathUtils.clamp(pitch + dy * LOOK_SPEED, -MAX_PITCH, MAX_PITCH);
    rotate(right, target - pitch);
  });

  const release = (event) => {
    if (event.pointerId !== pointer?.id) return;
    pointer = null;
    element.style.cursor = 'grab';
  };
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);

  element.addEventListener('wheel', (event) => {
    event.preventDefault();
    climb += THREE.MathUtils.clamp(event.deltaY, -100, 100) * 0.002;
    onTakeOver?.();
  }, { passive: false });

  document.addEventListener('keydown', (event) => {
    if (!FLIGHT_KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    keys.add(event.code);
    onTakeOver?.();
  });
  document.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  const pressed = (...codes) => (codes.some((code) => keys.has(code)) ? 1 : 0);

  return {
    update(dt) {
      const ahead = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown');
      const across = pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft');
      const rise = pressed('KeyQ') - pressed('KeyE');
      if (!ahead && !across && !rise && Math.abs(climb) < 1e-4) return;

      // Speeds scale with height above ground, so every altitude feels alike
      let altitude = EARTH_RADIUS - camera.position.length();
      const clearance = Math.max(MIN_CLEARANCE, altitude - getGroundHeight(camera.position));

      if (ahead || across) {
        readFrame();
        const heading = forward.multiplyScalar(ahead).addScaledVector(right, across).normalize();
        // Turn position and view together about the centre of the Earth, which
        // carries heading and pitch along the great circle unchanged
        axis.crossVectors(camera.position, heading).normalize();
        const angle = (Math.min(clearance * 1.5, 1500) * dt) / EARTH_RADIUS;
        camera.position.applyAxisAngle(axis, angle);
        rotate(axis, angle);
      }

      const wheel = climb * Math.min(1, dt * 8);
      climb -= wheel;
      altitude += clearance * (Math.exp(rise * dt + wheel) - 1);
      const floor = getGroundHeight(camera.position) + MIN_CLEARANCE;
      camera.position.setLength(
        EARTH_RADIUS - THREE.MathUtils.clamp(altitude, floor, MAX_ALTITUDE));
      camera.up.copy(camera.position).normalize().negate();
    },
  };
}
