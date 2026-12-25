import * as THREE from 'three';
import { latLonToPosition } from './geo.js';

/**
 * Camera animation system for inverted Earth flythrough
 * Keyframes define position (lat, lon, altitude) and look direction
 */

/**
 * Keyframes for the camera animation
 * Each keyframe has:
 *   - lat, lon: camera position on globe
 *   - altitude: km above sea level
 *   - lookAtLat, lookAtLon: target location to look at on the globe
 *   - duration: time to reach this keyframe from previous (seconds)
 */
export const KEYFRAMES = [
  {
    name: "1: Start - Low over Australia",
    lat: -38.85,
    lon: 143.51,
    altitude: 2,
    lookAtLat: -30,      // Looking north into Australia
    lookAtLon: 143.51,
    duration: 0
  },
  {
    name: "2: Rising - Gaining altitude",
    lat: -38.85,
    lon: 143.51,
    altitude: 32,
    lookAtLat: -20,      // Looking further north
    lookAtLon: 140,
    duration: 8
  },
  {
    name: "3: High - Looking at Asia",
    lat: -38.85,
    lon: 143.51,
    altitude: 82,
    lookAtLat: 20,       // Southeast Asia
    lookAtLon: 110,
    duration: 6
  },
  {
    name: "4: Americas - North",
    lat: -35,
    lon: 145,
    altitude: 72,
    lookAtLat: 35,       // North America (around California)
    lookAtLon: -120,
    duration: 5
  },
  {
    name: "5: Americas - South",
    lat: -35,
    lon: 150,
    altitude: 72,
    lookAtLat: -15,      // South America (Brazil)
    lookAtLon: -60,
    duration: 8
  },
  {
    name: "6: Antarctica view",
    lat: -40,
    lon: 155,
    altitude: 42,
    lookAtLat: -80,      // Antarctica
    lookAtLon: 150,
    duration: 6
  },
  {
    name: "7: Return - Descending",
    lat: -38.85,
    lon: 143.51,
    altitude: 2,
    lookAtLat: -30,      // Back to looking north
    lookAtLon: 143.51,
    duration: 10
  }
];

const TOTAL_DURATION = KEYFRAMES.reduce((sum, kf) => sum + kf.duration, 0);

export function getTotalDuration() {
  return TOTAL_DURATION;
}

const POSES = KEYFRAMES.map((kf) => ({
  position: latLonToPosition(kf.lat, kf.lon, kf.altitude),
  target: latLonToPosition(kf.lookAtLat, kf.lookAtLon),
}));

/** Time at which each keyframe is reached */
const TIMES = KEYFRAMES.map((_, i) =>
  KEYFRAMES.slice(0, i + 1).reduce((sum, kf) => sum + kf.duration, 0));

/**
 * Create camera animation controller
 */
export function createCameraAnimation(camera) {
  let isAnimating = false;
  let time = 0;
  let onCycleComplete = null;
  const target = new THREE.Vector3();

  function pose() {
    let i = 0;
    while (i < KEYFRAMES.length - 2 && time >= TIMES[i + 1]) i++;
    const t = THREE.MathUtils.smoothstep(time, TIMES[i], TIMES[i + 1]);
    camera.position.lerpVectors(POSES[i].position, POSES[i + 1].position, t);
    camera.up.copy(camera.position).normalize().negate();
    camera.lookAt(target.lerpVectors(POSES[i].target, POSES[i + 1].target, t));
  }

  return {
    get isAnimating() { return isAnimating; },

    goToKeyframe(index) {
      if (!KEYFRAMES[index]) return;
      isAnimating = false;
      time = TIMES[index];
      pose();
    },

    play() { isAnimating = true; },
    pause() { isAnimating = false; },

    reset() {
      isAnimating = false;
      time = 0;
      pose();
    },

    update(dt) {
      if (!isAnimating) return;
      time += dt;
      if (time >= TOTAL_DURATION) {
        time %= TOTAL_DURATION;
        const callback = onCycleComplete;
        onCycleComplete = null;
        callback?.();
      }
      pose();
    },

    /** Called once, the next time the tour comes back to the start */
    setOnCycleComplete(callback) { onCycleComplete = callback; },
  };
}
