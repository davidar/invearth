import * as THREE from 'three';
import { DEG, latLonToDirection } from './geo.js';

/**
 * The film: a list of shots, each a slow move between two poses.
 * Angles in degrees, altitudes in km, sun as the lat/lon it stands over.
 * `join` continues from the previous shot instead of fading through black.
 */
const OTWAY = { lat: -38.95, lon: 143.45 };
const DAY = [-20, -168];

export const SHOTS = [
  {
    dur: 15, ease: 'inOut',
    from: { lat: -12, lon: 118, alt: 15000, heading: 0, pitch: -84, bend: -1, sun: DAY, fov: 50 },
    to: { ...OTWAY, alt: 3.2, heading: 8, pitch: -5, bend: -1, sun: DAY, fov: 60 },
    captions: [[2.5, 8, 'The Earth, as you know it.']],
  },
  {
    dur: 5, join: true, ease: 'inOut',
    to: { ...OTWAY, alt: 3, heading: 12, pitch: 3 },
    captions: [[0.3, 4.6, 'The ground falls away from you, over the horizon, forever.']],
  },
  {
    dur: 19, join: true, ease: 'inOut', cue: 'unfold',
    to: { ...OTWAY, alt: 7, heading: 4, pitch: 27, bend: 1, fov: 74 },
    captions: [[0.4, 5, 'Now imagine it didn’t.']],
  },
  {
    dur: 12, join: true, ease: 'inOut',
    to: { lat: -36, lon: 143, alt: 85, heading: -38, pitch: 40, fov: 72 },
    captions: [[1.5, 8, 'Overhead, it is already night in Asia.']],
  },
  {
    dur: 13, ease: 'linear', place: 'Himalaya',
    from: { lat: 27.3, lon: 86.55, alt: 27, heading: 12, pitch: 3, bend: 1, sun: [5, 158], fov: 56 },
    to: { lat: 27.62, lon: 86.72, alt: 30, heading: 20, pitch: 9, bend: 1, sun: [5, 154], fov: 58 },
    captions: [[1, 6.5, 'Behind Everest, Tibet stands up like a wall.']],
  },
  {
    dur: 12, ease: 'linear', place: 'Mediterranean',
    from: { lat: 30.2, lon: 27, alt: 190, heading: -14, pitch: -4, bend: 1, sun: [-22, -140], fov: 62 },
    to: { lat: 33.5, lon: 22, alt: 260, heading: -8, pitch: 9, bend: 1, sun: [-22, -146], fov: 64 },
    captions: [[1, 6.5, 'There are no stars here. Only cities.']],
  },
  {
    dur: 12, ease: 'linear', place: 'North Atlantic',
    from: { lat: 60.5, lon: -13, alt: 14, heading: -16, pitch: 24, bend: 1, sun: [-23, 170], fov: 72 },
    to: { lat: 61.2, lon: -15, alt: 20, heading: 6, pitch: 30, bend: 1, sun: [-23, 167], fov: 72 },
  },
  {
    dur: 12, ease: 'linear', place: 'Grand Canyon',
    from: { lat: 36.16, lon: -111.86, alt: 8.6, heading: -100, pitch: -9, bend: 1, sun: [12, 178], fov: 60 },
    to: { lat: 36.12, lon: -112.05, alt: 9.4, heading: -78, pitch: 5, bend: 1, sun: [12, 174], fov: 62 },
    captions: [[1, 6.5, 'The sun never sets below a horizon. It just goes out.']],
  },
  {
    dur: 24, ease: 'inOut', place: 'The centre of the world', cue: 'centre',
    from: { lat: 31, lon: -124, alt: 420, heading: 62, pitch: -6, bend: 1, sun: [-12, -118], fov: 70 },
    to: { lat: 24, lon: -118, alt: 5200, heading: 70, pitch: -38, bend: 1, sun: [-12, -398], fov: 100 },
    captions: [
      [3, 8, 'Rise far enough and there is no down.'],
      [11, 17, 'Everyone who has ever lived, all around you, looking up.'],
    ],
  },
];

const KEYS = ['heading', 'pitch', 'bend', 'fov'];
let clock = 0;
for (let i = 0; i < SHOTS.length; i++) {
  const shot = SHOTS[i];
  if (shot.join) shot.from = SHOTS[i - 1].to;
  shot.to = { ...shot.from, ...shot.to };
  shot.start = clock;
  clock += shot.dur;
}
export const DURATION = clock;

const EASE = {
  linear: (t) => t,
  inOut: (t) => t * t * t * (t * (6 * t - 15) + 10),
};
const FADE = 0.9;

const a = new THREE.Vector3();
const b = new THREE.Vector3();

function slerp(p, q, t, target) {
  latLonToDirection(p[0], p[1], a);
  latLonToDirection(q[0], q[1], b);
  const angle = a.angleTo(b);
  if (angle < 1e-7) return target.copy(a);
  const axis = new THREE.Vector3().crossVectors(a, b).normalize();
  return target.copy(a).applyAxisAngle(axis, angle * t);
}

/** Set a view to a moment in the film. Returns what else is going on. */
export function sampleFilm(time, view) {
  const t = THREE.MathUtils.clamp(time, 0, DURATION - 1e-3);
  const index = SHOTS.findLastIndex((s) => t >= s.start);
  const shot = SHOTS[index];
  const { from, to } = shot;
  const local = t - shot.start;
  const e = EASE[shot.ease](local / shot.dur);

  // Coming down from orbit, turn over the ground early and level out late
  const falling = from.alt / to.alt > 100;
  slerp([from.lat, from.lon], [to.lat, to.lon], falling ? Math.min(1, e * 1.35) : e, view.dir);
  view.altitude = Math.exp(THREE.MathUtils.lerp(Math.log(from.alt), Math.log(to.alt), e));
  for (const key of KEYS) view[key] = THREE.MathUtils.lerp(from[key], to[key], e);
  if (from.bend < 0 && to.bend > 0) {
    // Nothing much shows until the ground is nearly flat, so hurry there and
    // take our time over the rest
    const u = local / shot.dur;
    const turn = 0.2;
    view.bend = u < turn ? (u / turn) ** 2 - 1 : 1 - (1 - (u - turn) / (1 - turn)) ** 2.1;
  }
  if (falling) view.pitch = THREE.MathUtils.lerp(from.pitch, to.pitch, THREE.MathUtils.smoothstep(e, 0.45, 1));
  view.heading *= DEG;
  view.pitch *= DEG;
  view.roll = 0;
  view.setSun(
    THREE.MathUtils.lerp(from.sun[0], to.sun[0], local / shot.dur),
    THREE.MathUtils.lerp(from.sun[1], to.sun[1], local / shot.dur));

  const next = SHOTS[index + 1];
  let fade = 1;
  if (!shot.join) fade = Math.min(fade, local / FADE);
  if (!next || !next.join) fade = Math.min(fade, (shot.dur - local) / FADE);
  fade = THREE.MathUtils.smoothstep(fade, 0, 1);

  const line = shot.captions?.find(([start, end]) => local >= start && local < end);
  // Start fetching the terrain for the next cut
  const upcoming = [];
  if (next && !next.join) {
    const eye = latLonToDirection(next.from.lat, next.from.lon);
    upcoming.push(eye.multiplyScalar(6371 + next.from.alt));
  }
  return {
    index, shot, fade, upcoming,
    caption: line?.[2] ?? '',
    place: shot.place && local > 0.8 && local < 6 ? shot.place : '',
  };
}
