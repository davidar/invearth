import * as THREE from 'three';
import {
  EARTH_RADIUS as R, DEG, latLonToDirection, frameAt, bend, offsetDirection, toHollow, fromHollow, hollowBasis,
} from './geo.js';
import { OTWAY, ALBERNAZ } from './sites.js';

/**
 * The film: one unbroken shot, from one lighthouse to another, through the
 * middle of the world.
 *
 * Straight up from Cape Otway, on the far side, is Flores in the Azores. The
 * height above both is one number, `level`: the logarithm of altitude near
 * either end, and a smooth S in between, so that an even change of level looks
 * like an even speed whether we're beside a tower or half a world from it.
 *
 * Times in seconds, distances in km, angles in degrees.
 */
const { smoothstep, smootherstep, lerp, clamp } = THREE.MathUtils;
const D = 2 * R;
const HOME = latLonToDirection(OTWAY.lat, OTWAY.lon);
const AWAY = latLonToDirection(ALBERNAZ.lat, ALBERNAZ.lon);

export const CUES = {
  lift: 50,       // the horizon starts to rise
  closed: 74,     // and has met overhead
  leave: 90,      // we go up
  clouds: 101,    // through them, a little later
  middle: 139,
  night: 176,     // under the far clouds
  land: 190,
  up: 203,        // look up
};
const LAST = 222;              // black
export const END = LAST + 0.6; // the last card
export const DURATION = 231;   // while the sound dies away

export const CAPTIONS = [
  [4.5, 11, 'The Earth, as you know it.'],
  [38.5, 46, 'The ground falls away from you, over the horizon, forever.'],
  [49.5, 55.5, 'Now imagine it didn’t.'],
  [75.5, 81.5, 'Straight up, it is still yesterday.'],
  [83.5, 89.5, 'And someone has left a light on.'],
  [112, 118.5, 'There are no stars here. Only cities.'],
  [130.5, 137.5, 'From everywhere on Earth, this is straight up.'],
  [142, 148, 'From here, everywhere is down.'],
  [207, 214.5, 'Straight up, it is already tomorrow.'],
];

/** A curve through [time, value] keys with no jolts: continuous acceleration */
function spline(keys) {
  const n = keys.length;
  const t = keys.map((k) => k[0]);
  const v = keys.map((k) => k[1]);
  // Second derivatives, with the ends at rest
  const a = new Float64Array(n);
  const b = new Float64Array(n);
  const c = new Float64Array(n);
  const d = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h0 = i ? t[i] - t[i - 1] : 0;
    const h1 = i < n - 1 ? t[i + 1] - t[i] : 0;
    a[i] = h0;
    b[i] = 2 * (h0 + h1);
    c[i] = h1;
    d[i] = 6 * ((h1 ? (v[i + 1] - v[i]) / h1 : 0) - (h0 ? (v[i] - v[i - 1]) / h0 : 0));
  }
  for (let i = 1; i < n; i++) {
    const w = a[i] / b[i - 1];
    b[i] -= w * c[i - 1];
    d[i] -= w * d[i - 1];
  }
  const m = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) m[i] = (d[i] - (i < n - 1 ? c[i] * m[i + 1] : 0)) / b[i];
  return (time) => {
    const x = clamp(time, t[0], t[n - 1]);
    let i = 0;
    while (i < n - 2 && x > t[i + 1]) i++;
    const h = t[i + 1] - t[i];
    const p = (t[i + 1] - x) / h;
    const q = (x - t[i]) / h;
    return p * v[i] + q * v[i + 1] + ((p ** 3 - p) * m[i] + (q ** 3 - q) * m[i + 1]) * h * h / 6;
  };
}

// ---- where ----

const near = (altitude) => Math.log(altitude / D);
const far = (altitude) => -Math.log(altitude / D);

const level = spline([
  [0, near(12500)], [5, near(9600)], [10, near(3400)], [14, near(620)], [18, near(62)], [21.5, near(6.2)],
  [24.5, near(0.62)], [27.5, near(0.075)], [31, near(0.036)], [34.5, near(0.05)], [38, near(0.092)],
  [44, near(0.096)], [CUES.lift, near(0.090)], [58, near(0.086)], [66, near(0.090)], [CUES.closed, near(0.096)],
  [82, near(0.105)], [CUES.leave, near(0.122)], [95, near(0.225)], [CUES.clouds, near(0.82)], [106.5, near(3.6)],
  [112, near(17)], [118, near(125)], [124, near(850)], [131, near(3300)], [CUES.middle, 0], [150, far(3300)], [158, far(760)],
  [165, far(80)], [171, far(9.5)], [CUES.night, far(2.2)], [182, far(0.34)], [186.5, far(0.115)],
  [CUES.land, far(0.108)], [197, far(0.104)], [CUES.up, far(0.100)], [212, far(0.098)], [LAST, far(0.098)],
]);

// Ground position is squeezed the same way: metres near a tower, continents far off
const SQUEEZE = 0.08;
const squeeze = (keys) => {
  const f = spline(keys.map(([t, v]) => [t, Math.asinh(v / SQUEEZE)]));
  return (t) => Math.sinh(f(t)) * SQUEEZE;
};
const homeEast = squeeze([
  [0, 1900], [5, 1500], [10, 620], [14, 130], [18, 18], [21.5, 3.6], [24.5, 1.2], [27.5, 0.62], [31, 0.34],
  [34.5, 0.17], [38, 0.075], [44, 0.045], [CUES.lift, 0.022], [58, 0.006], [66, -0.006], [CUES.closed, -0.014],
  [82, -0.018], [CUES.leave, -0.020], [96, -0.02], [104, 0.02],
]);
const homeNorth = squeeze([
  [0, 1100], [5, 700], [10, -120], [14, -160], [18, -46], [21.5, -13.5], [24.5, -5.0], [27.5, -2.3], [31, -1.12],
  [34.5, -0.47], [38, -0.175], [44, -0.138], [CUES.lift, -0.132], [58, -0.140], [66, -0.146],
  [CUES.closed, -0.146], [82, -0.146], [CUES.leave, -0.158], [96, -0.26], [104, -0.55],
]);
const awayEast = squeeze([
  [150, -0.6], [165, -0.6], [171, -0.5], [CUES.night, -0.2], [180, 0.10], [184, 0.25], [188, 0.285], [192, 0.262],
  [197, 0.21], [CUES.up, 0.15], [212, 0.115], [LAST, 0.105],
]);
const awayNorth = squeeze([
  [150, 5], [165, 5], [171, 3.9], [CUES.night, 2.05], [180, 1.02], [184, 0.54], [188, 0.29], [192, 0.13],
  [197, 0.005], [CUES.up, -0.045], [212, -0.055], [LAST, -0.052],
]);

// ---- which way ----

const fov = spline([
  [0, 44], [14, 52], [24, 60], [34, 56], [44, 52], [CUES.lift, 54], [62, 68], [CUES.closed, 76], [CUES.leave, 74],
  [106, 72], [120, 76], [CUES.middle, 88], [156, 78], [171, 66], [186, 60], [CUES.up, 62], [212, 74], [LAST, 74],
]);

// Beside the first tower: compass heading and pitch, and how far to look at
// the tower itself, that many degrees off to the side and up
const homeLook = {
  heading: spline([[0, -14], [10, -10], [18, -4], [24, -6], [31, -12], [40, -10], [74, 10], [86, 2], [100, 0]]),
  pitch: spline([[0, -89], [5, -87], [10, -80], [14, -68], [18, -48], [21.5, -27], [24.5, -11], [27.5, -2], [32, 2], [40, 2],
    [66, 20], [CUES.closed, 33], [79, 52], [84, 80], [87, 87], [100, 87]]),
  aim: spline([[0, 0], [22, 0], [31, 0.85], [36, 1], [68, 1], [84, 0], [100, 0]]),
  aside: spline([[0, 0], [31, 3], [38, 7], [44, 9], [CUES.lift, 10], [62, 9], [CUES.closed, 7], [CUES.leave, 0], [100, 0]]),
  above: spline([[0, 0], [31, -1], [38, -3], [44, 1], [CUES.lift, 5], [58, 13], [66, 23], [CUES.closed, 32], [81, 52], [CUES.leave, 80], [96, 88], [100, 88]]),
};
// Beside the second
const awayLook = {
  heading: spline([[150, 180], [171, 180], [CUES.night, 182], [182, 200], [188, 224], [195, 252], [LAST, 280]]),
  pitch: spline([[150, -89], [163, -87], [170, -70], [CUES.night, -40], [183, -12], [186.5, -4], [LAST, 0]]),
  aim: spline([[150, 0], [174, 0], [185, 1], [LAST, 1]]),
  aside: spline([[150, 0], [180, 2], [CUES.land, 8], [197, 9], [CUES.up, 7], [211, 2], [LAST, 1]]),
  above: spline([[150, 0], [180, 0], [CUES.land, 7], [197, 11], [CUES.up, 17], [207, 40], [212, 72], [216, 84], [LAST, 87]]),
};

/**
 * Between them, directions belong to the hollow world as a whole. From looking
 * back down at the first tower, one slow turn: north along the ground, up the
 * wall of the world, across the ceiling, until the ceiling is the ground and
 * we are looking down at the second. `turn` is degrees from straight down.
 */
const middle = (() => {
  const ahead = toHollow(AWAY, 0).sub(toHollow(HOME, 0)).normalize();
  const north = new THREE.Vector3(0, 0, -1).applyMatrix4(hollowBasis(HOME));
  north.addScaledVector(ahead, -north.dot(ahead)).normalize();
  const east = new THREE.Vector3().crossVectors(north, ahead);
  const turn = spline([[84, 177], [88.5, 174], [92.5, 132], [97, 72], [101, 45], [105, 42], [110, 53], [117, 76], [125, 98],
    [132, 118], [CUES.middle, 134], [147, 150], [155, 165], [163, 176], [170, 194], [CUES.night, 226], [183, 256], [190, 266]]);
  const aside = spline([[84, 0], [99, 0], [112, 14], [124, 20], [CUES.middle, 12], [152, 0], [190, 0]]);
  return (t, target) => {
    const a = turn(t) * DEG;
    const b = aside(t) * DEG;
    const up = north.clone().multiplyScalar(Math.cos(a)).addScaledVector(ahead, Math.sin(a));
    const forward = ahead.clone().multiplyScalar(-Math.cos(a)).addScaledVector(north, Math.sin(a))
      .multiplyScalar(Math.cos(b)).addScaledVector(east, Math.sin(b));
    return basis(forward, up, target);
  };
})();

/** Our place in the hollow frame */
function position(t, target) {
  const s = 1 / (1 + Math.exp(-level(t)));
  const a = toHollow(offsetDirection(HOME, homeEast(t), homeNorth(t)), 0);
  const b = toHollow(offsetDirection(AWAY, awayEast(t), awayNorth(t)), 0);
  return target.copy(a).multiplyScalar(1 - s).addScaledVector(b, s);
}

function basis(forward, up, target = new THREE.Quaternion()) {
  const z = forward.negate().normalize();
  const x = new THREE.Vector3().crossVectors(up, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return target.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** Compass heading and pitch from a view to the lantern of a lighthouse */
export function bearingTo(site, view, height = site.ground + site.light.height) {
  const q = latLonToDirection(site.lat, site.lon).multiplyScalar(R + height / 1000)
    .applyMatrix4(frameAt(view.dir).transpose());
  q.y -= R;
  bend(q, view.k, q);
  q.y -= view.altitude;
  return {
    heading: Math.atan2(q.x, -q.z), pitch: Math.atan2(q.y, Math.hypot(q.x, q.z)), distance: q.length(),
  };
}

function lookFrom(look, site, t, view, target) {
  const to = bearingTo(site, view);
  const w = clamp(look.aim(t), 0, 1);
  let turn = to.heading + look.aside(t) * DEG - look.heading(t) * DEG;
  turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
  const heading = look.heading(t) * DEG + turn * w;
  const pitch = lerp(look.pitch(t) * DEG, to.pitch + look.above(t) * DEG, w);
  return target.setFromEuler(new THREE.Euler(Math.min(pitch, 89.9 * DEG), -heading, 0, 'YXZ'));
}

const p = new THREE.Vector3();
const p2 = new THREE.Vector3();
const q = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const inverse = new THREE.Matrix4();

const alarm = (t) => smoothstep(t, CUES.lift - 2.2, CUES.lift + 0.6) * (1 - 0.75 * smoothstep(t, 62, 90));
const unease = (() => { // the sum of alarm so far
  const from = CUES.lift - 3;
  const sum = [0];
  for (let i = 0; i < 700; i++) sum.push(sum[i] + alarm(from + (i + 0.5) / 10) / 10);
  return (t) => {
    const x = clamp((t - from) * 10, 0, sum.length - 1.001);
    const i = Math.floor(x);
    return sum[i] + (sum[i + 1] - sum[i]) * (x - i);
  };
})();

/** Set a view to a moment in the film. Returns what else is going on. */
export function sampleFilm(time, view) {
  const t = clamp(time, 0, DURATION);

  // Most of the lift shows only once the ground is nearly flat, so hurry there
  // and take our time over the rest
  const lift = clamp((t - CUES.lift) / (CUES.closed - CUES.lift), 0, 1);
  const turn = 0.24;
  view.bend = lift < turn ? (lift / turn) ** 2.4 - 1 : 1 - (1 - (lift - turn) / (1 - turn)) ** 2.2;

  // The far tower isn't quite overhead, so the way there leans a little. Ease
  // onto it while the world closes.
  const across = smootherstep(t, 44, CUES.closed);
  offsetDirection(HOME, homeEast(t), homeNorth(t), view.dir);
  view.altitude = D * Math.exp(level(t));
  if (across > 0) {
    view.altitude = lerp(view.altitude, fromHollow(position(t, p), p2), across);
    view.dir.lerp(p2, across).normalize();
  }
  view.fov = fov(t);

  // It is dawn at the first tower and evening at the second. Time runs on a
  // little while we cross.
  view.setSun(-23.4, lerp(-121, -144, smoothstep(t, 60, 190)));

  const [out, back] = [[85, 89], [171, 184]];
  if (t < out[1]) lookFrom(homeLook, OTWAY, t, view, q);
  if (t > back[0]) lookFrom(awayLook, ALBERNAZ, t, view, q);
  if (t > out[0] && t < back[1]) {
    middle(t, q2).premultiply(new THREE.Quaternion().setFromRotationMatrix(inverse.copy(hollowBasis(view.dir)).transpose()));
    const w = t < 130 ? smootherstep(t, ...out) : 1 - smootherstep(t, ...back);
    if (w >= 1) q.copy(q2);
    else q.slerp(q2, w);
  }
  view.setQuaternion(q);

  const line = CAPTIONS.find(([start, end]) => t >= start && t < end);
  return {
    t,
    caption: line?.[2] ?? '',
    fade: smoothstep(t, 0, 2.5) * (1 - smoothstep(t, LAST - 5, LAST - 0.6)),
    ended: t > END,
    // How uneasy the birds are, and for how long they have been
    alarm: alarm(t),
    unease: unease(t),
  };
}
