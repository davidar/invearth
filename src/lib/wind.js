import * as THREE from 'three';
import { latLonToDirection } from './geo.js';
import { SITES } from './sites.js';
import { worldChunk, windChunk } from '../shaders/world.js';

/**
 * The weather moves. Real storms take a day to turn, and seen from the far side
 * of the world they'd stand still, so these are faster, as in the films made of
 * what satellites see. The wind blows in rings round the storms on our map of
 * the clouds, and in bands round the Earth.
 *
 * It would soon wind everything up into threads. So there are two pictures of
 * the weather: each is carried along for PERIOD seconds, then starts afresh
 * while only the other one shows.
 */
const PERIOD = 44;
const SIZE = [256, 128];
const STEPS = 3;
const EVERY = 4;         // frames; in between nothing moves by more than a fraction of a pixel
// Where they are when the film begins: latitude, longitude, how wide in degrees, how fast
const STORMS = [
  [56.5, -71, 7, 1.0], [54.5, -122.5, 5, 0.9], [53, -155, 9, 0.7], [24, -147, 5, 0.7], [37.5, 137.5, 4, 1.3],
  [52, 163, 9, 0.8], [64, 125, 7, 0.5], [67.5, 33, 6, 0.6], [64, -16, 6, 0.5],
  [-40.5, -68, 6, 1.2], [-63, -94, 5, 0.8], [-54, -26, 6, 1.0], [-35, -36, 5, 0.8], [-44, -16, 5, 0.8],
  [-62.5, 55, 6, 0.9], [-45, 158.5, 5, 1.0], [-43, 175, 6, 0.9], [-56, 137, 6, 0.8], [-57, 99, 6, 0.9], [-33, -5, 4, 0.6],
];
const FASTEST = 0.065;   // radians a second

const fragment = /* glsl */ `
  ${worldChunk}
  ${windChunk}
  in vec2 vUv;
  out vec4 outColor;   // how far the weather here has come, in turns of the map: two pictures of it
  uniform vec4 uStorm[${STORMS.length}];    // where; how fast
  uniform float uNarrow[${STORMS.length}];
  uniform vec3 uCalm[${SITES.length}];

  vec3 wind(vec3 d) {
    // Westerlies half way to the poles, trade winds along the equator
    float mid = (abs(d.y) - 0.77) / 0.13, low = d.y / 0.25;
    vec3 turn = vec3(0.0, 0.0032 * exp(-mid * mid) - 0.0012 * exp(-low * low), 0.0);
    for (int i = 0; i < ${STORMS.length}; i++) {
      float s = 1.0 + (1.0 - dot(uStorm[i].xyz, d)) * uNarrow[i];
      turn += uStorm[i].xyz * uStorm[i].w / (s * sqrt(s));
    }
    // Near us none of it moves, or it would race by; nor at the lighthouses, whose
    // clouds are arranged; nor at the poles, where our map comes together
    float r = R * (1.0 - uAlt * uK), bent = uK * R;
    float far = R * R + r * r - 2.0 * R * r * dot(d, uFrame[1]) + uAlt * uAlt * (1.0 - bent * bent);
    float speed = max(far - 1.6e5, 0.0) / (far + 9.0e6) * (1.0 - smoothstep(0.92, 0.97, abs(d.y)));
    for (int i = 0; i < ${SITES.length}; i++) speed *= smoothstep(0.12, 0.36, distance(d, uCalm[i]));
    return cross(turn, d) * speed;
  }

  void main() {
    float lon = (vUv.x - 0.5) * 2.0 * PI, lat = (vUv.y - 0.5) * PI;
    vec3 here = vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon));
    float now = stage(here);
    vec4 from;
    for (int k = 0; k < 2; k++) {
      // Against the wind, to where it was when this picture was fresh
      float dt = (fract(now + 0.5 * float(k)) - 0.5) * ${(PERIOD / STEPS).toFixed(3)};
      vec3 d = here;
      for (int i = 0; i < ${STEPS}; i++) d = normalize(d - wind(normalize(d - wind(d) * dt * 0.5)) * dt);
      vec2 off = equirectUv(d) - vUv;
      off.x -= floor(off.x + 0.5);
      if (k == 0) from.xy = off; else from.zw = off;
    }
    outColor = from;
  }
`;

export function createWind(gpu, shared) {
  const { u, pass, target, draw } = gpu;
  const map = target(...SIZE, { wrapS: THREE.RepeatWrapping });
  const storms = STORMS.map(([lat, lon, , speed]) => {
    const d = latLonToDirection(lat, lon);
    return new THREE.Vector4(d.x, d.y, d.z, Math.sign(lat) * speed * FASTEST);
  });
  const material = pass(fragment, {
    ...shared,
    uStorm: u(storms),
    uNarrow: u(STORMS.map(([, , width]) => 1 / (1 - Math.cos(THREE.MathUtils.degToRad(width))))),
    uCalm: u(SITES.map((s) => latLonToDirection(s.lat, s.lon))),
  });
  shared.uWind.value = map.texture;
  let age = EVERY;
  return {
    /** @param now whether to look again at once, wherever we were a frame ago */
    update(time, now) {
      shared.uStage.value = (time / PERIOD) % 1;
      if (++age < EVERY && !now) return;
      age = 0;
      // All clouds drift, and they with them
      const east = (0.05 - shared.uCloudDrift.value) * 360;
      STORMS.forEach(([lat, lon], i) => {
        const { x, y, z } = latLonToDirection(lat, lon + east);
        storms[i].set(x, y, z, storms[i].w);
      });
      draw(material, map);
    },
  };
}
