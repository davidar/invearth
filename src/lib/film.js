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
 * Times in seconds, distances in km, angles in degrees. On the way down we pass
 * Paris (`DETOUR`). All times but those in `paris` leave that out: `before()`.
 */
const { smoothstep, smootherstep, lerp, clamp } = THREE.MathUtils;
const D = 2 * R;
const HOME = latLonToDirection(OTWAY.lat, OTWAY.lon);
const AWAY = latLonToDirection(ALBERNAZ.lat, ALBERNAZ.lon);

const CUES = {
  lift: 50,       // the horizon starts to rise
  closed: 74,     // and has met overhead
  leave: 90,      // we go up
  clouds: 101,    // through them, a little later
  middle: 139,
  night: 176,     // under the far clouds
  land: 190,
  up: 203,        // look up
};
// Between these two we're elsewhere, for so much longer. It has to be a multiple of the five seconds between the flashes on Flores
const DETOUR = { from: 147, to: 165, longer: 30 };
const LAST = 222;                    // black
const LAST_CARD = LAST + 0.6;
const later = (t) => (t > DETOUR.from ? t + DETOUR.longer : t);
/** What time it is when the film begins */
export const CLOCK = 600;
export const END = later(LAST_CARD);
export const DURATION = later(231);  // while the sound dies away

export const CAPTIONS = [
  [3.5, 9.5, 'The Earth, as you know it.'],
  [38.5, 45.6, 'The ground falls away from you, over the horizon, forever.'],
  [47.4, 52.6, 'Now imagine it didn’t.'],
  [75.5, 81.5, 'Straight up, it is still yesterday.', true], // the lantern's in the way: written on the night beside it
  [82.9, 88.8, 'And someone has left a light on.'], // which flashes at 85.2
  [125.4, 132, 'There are no stars here. Only cities.'],
  [142, 148, 'From here, everywhere is down.'],
  [208.8, 215, 'Straight up, it is already tomorrow.'],
].map(([from, to, ...line]) => [later(from), later(from) + to - from, ...line]);

/** What time it would be without the detour. Meanwhile time goes slower, but never by jerks */
function before(time) {
  const { from, to, longer } = DETOUR;
  const long = to - from + longer;
  if (time <= from) return time;
  if (time >= from + long) return time - longer;
  const u = (time - from) / long;
  return from + (to - from) * u * u * (3 - 2 * u) + long * (u ** 3 - 2 * u ** 2 + u + u ** 3 - u ** 2);
}

/** A curve through [time, value] keys with no jolts: continuous acceleration */
export function spline(keys) {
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
  [24.5, near(1.35)], [27.5, near(0.40)], [31, near(0.105)], [34.5, near(0.053)], [38, near(0.082)],
  [43.2, near(0.083)], [CUES.lift, near(0.084)], [58, near(0.0825)], [66, near(0.081)], [CUES.closed, near(0.0805)],
  [82, near(0.081)], [CUES.leave, near(0.096)], [95, near(0.215)], [CUES.clouds, near(0.82)], [106.5, near(3.6)],
  [112, near(17)], [118, near(125)], [124, near(850)], [131, near(3300)], [CUES.middle, 0], [150, far(3300)], [158, far(760)],
  [165, far(80)], [171, far(9.5)], [CUES.night, far(2.2)], [182, far(0.34)], [186.5, far(0.115)],
  [CUES.land, far(0.108)], [197, far(0.104)], [CUES.up, far(0.099)], [206, far(0.097)], [209, far(0.095)], [212, far(0.094)], [LAST, far(0.0935)],
]);

/**
 * Where we are round a lighthouse: on which side of it (degrees clockwise from
 * north), and how far off in km. The score was written to the flashes as they
 * are seen from the sides in `beat`. If we are elsewhere the lamp is turned by
 * the difference, so that however we move, it still flashes in time.
 */
const about = (site, side, distance, beat) => {
  const far = spline(distance.map(([t, km]) => [t, Math.log(km)]));
  const [at, heard] = [spline(side), spline(beat)];
  return {
    side: at, distance: (t) => Math.exp(far(t)), lamp: (t) => (at(t) - heard(t)) * DEG,
    dir(t, target) {
      const a = at(t) * DEG;
      const km = Math.exp(far(t));
      return offsetDirection(site, km * Math.sin(a), km * Math.cos(a), target);
    },
  };
};
// In from the sea, half way round the tower to face the sea again, close in
// while the world closes; then up and round to where we began
const home = about(HOME,
  [[0, 60], [5, 65], [10, 101], [14, 141], [18, 163], [21.5, 172], [24.5, 178], [27.5, 183], [31, 189], [34.5, 200],
    [38, 226], [41, 263], [44, 303], [47, 331], [CUES.lift, 344], [56, 350], [CUES.closed, 352], [84, 350], [CUES.leave, 338],
    [94, 300], [98, 236], [102, 192], [106, 180], [110, 178]],
  [[0, 2195], [5, 1655], [10, 632], [14, 206], [18, 49], [21.5, 14], [24.5, 4.1], [27.5, 1.75], [31, 0.83],
    [34.5, 0.39], [38, 0.17], [41, 0.125], [44, 0.108], [47, 0.088], [CUES.lift, 0.075], [58, 0.053], [66, 0.030], [CUES.closed, 0.0165],
    [82, 0.0155], [CUES.leave, 0.036], [95, 0.14], [CUES.clouds, 0.37], [106, 0.62], [110, 0.7]],
  [[18, 158.6], [21.5, 165.1], [24.5, 166.5], [31, 163.1], [38, 156.8], [44, 161.9], [CUES.lift, 170.5], [58, 178], [66, 185], [72, 194], [78, 197.5], [82, 197.5],
    [CUES.leave, 193], [94, 188], [97, 183.5], [104, 178]]);
// Down from the north, round to see it against the evening on the far side, and
// in to its foot, where a visitor would stand and look up
const away = about(AWAY,
  [[150, -7], [165, -7], [171, -7.3], [CUES.night, -5.6], [180, 5.6], [184, 24.8], [188, 44.5], [192, 63.6],
    [197, 88.6], [200, 98], [CUES.up, 101], [206, 88], [209, 57], [212, 26], [215, 8], [218, 2], [LAST, 0]],
  [[150, 5], [165, 5], [171, 3.93], [CUES.night, 2.06], [180, 1.025], [184, 0.595], [188, 0.407], [192, 0.292],
    [197, 0.2], [200, 0.15], [CUES.up, 0.105], [206, 0.055], [209, 0.024], [212, 0.0155], [216, 0.014], [LAST, 0.0135]],
  [[150, -7], [165, -7], [171, -7.3], [CUES.night, -5.6], [180, 5.6], [184, 24.8], [188, 44.5], [192, 63.6],
    [197, 88.6], [CUES.up, 106.7], [206.2, 110.5], [211.4, 105.8], [216.4, 102.2], [LAST, 101.5]]);

// ---- which way ----

const fov = spline([
  [0, 44], [14, 52], [24, 58], [34, 54], [39, 50], [43.2, 44], [CUES.lift, 57], [58, 62], [66, 70], [CUES.closed, 81], [81, 79], [85.6, 50], [CUES.leave, 38], [92.5, 46],
  [95.5, 62], [100, 70], [106, 72], [120, 78], [130, 88], [CUES.middle, 92], [150, 84], [160, 74], [171, 66], [186, 60], [CUES.up, 62], [206, 72], [209, 80], [211, 80], [213, 70], [216, 48], [219, 39], [LAST, 36],
]);

// Beside the first tower: compass heading and pitch, and how far to look at
// the tower itself, that many degrees off to the side and up
const homeLook = {
  heading: spline([[0, -14], [10, -12], [18, -8], [21.5, -6], [24.5, -2], [31, 4], [34, 8]]),
  pitch: spline([[0, -89], [5, -87], [10, -80], [14, -68], [18, -48], [21.5, -27], [24.5, -13.5], [27.5, -6.5], [32, -2], [34, -2]]),
  aim: (t) => smootherstep(t, 23, 32.5),
  aside: spline([[0, 0], [31, 3], [36, 6], [40, 5], [43.2, 1.5], [47, -7], [CUES.lift, -11], [58, -10], [66, -5], [CUES.closed, 0], [104, 0]]),
  above: spline([[0, 0], [24, 4], [27.5, 4], [31, 0], [36, -1.5], [40, 2], [43.2, 3], [47, 4], [CUES.lift, 4], [54, 6.5], [58, 9.5], [62, 17], [66, 25], [70, 32], [CUES.closed, 35.5], [81, 35.5],
    [92, 0], [96, -4], [104, -6]]),
};
// Beside the second
const awayLook = {
  heading: spline([[150, 180], [171, 180], [CUES.night, 182], [182, 200], [188, 224], [195, 252], [LAST, 280]]),
  pitch: spline([[150, -89], [160, -88], [165, -75], [170, -55], [CUES.night, -33], [183, -12], [186.5, -4], [200, 14], [204, 20], [206, 30],
    [208, 45], [210, 59], [212, 73], [214, 85], [216, 92.5], [219, 96], [LAST, 96.5]]),
  aim: (t) => smootherstep(t, 173, 186),
  hold: (t) => smootherstep(t, 173, 186) - smootherstep(t, 200.4, 206), // the same for the pitch alone
  aside: spline([[150, 0], [180, 2], [CUES.land, 8], [197, 9], [CUES.up, 7], [209, 0], [LAST, 0]]),
  above: spline([[150, 0], [180, 0], [CUES.land, 7], [197, 11], [CUES.up, 17], [207, 30], [LAST, 30]]),
  // Over to the middle of Australia, once we look past the point overhead
  slide: spline([[150, 0], [209, 0], [214, 4], [219, 6.5], [LAST, 6.5]]),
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
  const turn = spline([[97, 62], [101, 45], [105, 42], [110, 53], [117, 76], [125, 98],
    [132, 118], [CUES.middle, 136], [147, 153], [154, 167], [160, 179], [165, 195], [170, 215], [CUES.night, 237], [183, 258], [190, 266]]);
  const aside = spline([[99, 0], [108, 3], [114, 2], [120, -8], [126, -22], [132, -21], [CUES.middle, -4], [146, 2], [153, 0], [190, 0]]);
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
  const a = toHollow(home.dir(t), 0);
  const b = toHollow(away.dir(t), 0);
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
  const w = look.aim(t);
  let turn = to.heading + look.aside(t) * DEG - look.heading(t) * DEG;
  turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
  const heading = look.heading(t) * DEG + turn * w;
  const pitch = lerp(look.pitch(t) * DEG, to.pitch + look.above(t) * DEG, look.hold ? look.hold(t) : w);
  target.setFromEuler(new THREE.Euler(pitch, -heading, 0, 'YXZ'));
  if (look.slide) target.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), look.slide(t) * DEG));
  return target;
}

/**
 * Paris by night: down onto it out of the middle of the world, along the river from Notre-Dame, past the Eiffel Tower,
 * and off to the west. Times as they are. Where: km east and north of the tower
 */
const paris = (() => {
  const tower = latLonToDirection(48.85826, 2.2945);
  const { from, to, longer } = DETOUR;
  const end = to + longer;
  const [east, north] = [
    spline([[150, 90], [156, 60], [160, 26], [164, 9.6], [167, 5.7], [170, 3.35], [172.5, 1.75], [174.6, 0.62], [176.4, 0.1], [178, -0.45], [180, -1.9], [183, -9], [187, -60], [end, -200]]),
    spline([[150, 12], [156, 8], [160, 2.5], [164, -1.2], [167, -0.95], [170, 0.02], [172.5, 0.58], [174.6, 0.52], [176.4, 0.37], [178, 0.19], [180, -0.2], [183, -1.5], [187, -6], [end, -20]]),
  ];
  // It sets out and arrives as high, and as fast, as we'd be without it
  const usual = (t) => Math.log(fromHollow(position(before(t), new THREE.Vector3()), new THREE.Vector3()));
  const height = spline([
    ...[from - 1, from - 0.5, from].map((t) => [t, usual(t)]),
    ...[[151, 1900], [155, 520], [159, 90], [162, 16], [165, 2.6], [168, 0.62], [170.5, 0.37], [173, 0.27], [175.5, 0.205], [177.5, 0.21], [180, 0.46],
      [182, 2.2], [184.5, 24], [187, 210], [189.5, 460], [192, 270]].map(([t, km]) => [t, Math.log(km)]),
    ...[end, end + 0.5, end + 1].map((t) => [t, usual(t)]),
  ]);
  const heading = spline([[from, 268], [164, 270], [168, 272], [171, 262], [173.3, 252], [175, 232], [176.6, 209], [178, 214], [179.6, 238], [181.6, 257], [184, 264], [end, 262]]);
  const pitch = spline([[from, -89], [157, -88], [161, -70], [164, -44], [167, -20], [169.5, -11], [173, -5], [175, 0], [176.6, 4], [179, 1], [182, 3], [185, 4], [189, -8], [end, -30]]);
  const local = new THREE.Vector3();
  const turned = new THREE.Quaternion();
  return {
    on: (t) => t > from && t < end,
    move(t, view) {
      const there = smootherstep(t, from, 159) * (1 - smootherstep(t, 183, end));
      offsetDirection(tower, east(t), north(t), local);
      view.dir.lerp(local, there).normalize();
      view.altitude = Math.exp(height(t));
      view.fov = lerp(view.fov, 62, smootherstep(t, 150, 165) * (1 - smootherstep(t, 185, end)));
    },
    look(t, view, q) {
      turned.setFromEuler(new THREE.Euler(pitch(t) * DEG, -heading(t) * DEG, 0, 'YXZ'));
      q.slerp(turned, smootherstep(t, from, 156) * (1 - smootherstep(t, 186, end)));
    },
    /**
     * How far the second lighthouse's lamp is turned for its flashes to be seen from here on the beat, degrees. It has four
     * beams, all alike, so a quarter turn more or less is the same. It must come and go slowly, or the beams jump
     */
    lamp: (t) => -25.5 * smootherstep(t, from, 154) * (1 - smootherstep(t, 189.5, 197)),
  };
})();
/** Where there will be much to load later on, and from when: [from, to, the moment to load for] */
export const AHEAD = [[140, 164, 167], [146, 171, 175]];
export const isParis = (dir) => dir.angleTo(PARIS) * R < 40;
const PARIS = latLonToDirection(48.858, 2.32);

/** Leaning back from the first tower until we look at the second, straight up */
function lookAcross(view, target) {
  target.setFromEuler(new THREE.Euler(88 * DEG, -bearingTo(OTWAY, view).heading, 0, 'YXZ'));
  const { heading, pitch } = bearingTo(ALBERNAZ, view);
  const light = new THREE.Vector3(Math.sin(heading) * Math.cos(pitch), Math.sin(pitch), -Math.cos(heading) * Math.cos(pitch));
  return target.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1).applyQuaternion(target), light));
}

// Longitude of the sun. A day passes on the way down; it rises at the first
// tower as we come round it. From then on time runs only a little fast.
const sun = spline([[0, 125], [3, 112], [6, 45], [9, -20], [12, -62], [16, -86], [20, -96], [24, -101.5], [28, -105.5], [32, -107.2],
  [43.2, -109.4], [CUES.lift, -110.6], [CUES.closed, -115], [CUES.leave, -119], [190, -144], [DURATION, -145]]);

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
  const now = clamp(time, 0, DURATION);
  const t = before(now);
  const aside = paris.on(now);

  // Nothing shows until the ground is flat, so hurry there. Then the edge of
  // the world climbs out of the sea, and the sky closes at a steady pace. It's
  // too heavy to stop at once: it comes to rest around the beat it closes on.
  const flat = CUES.lift + 1.8;
  const last = clamp((t - CUES.closed) / 1.2 + 0.5, 0, 1);
  const closing = last > 0 ? CUES.closed - 0.6 + 1.2 * (last - last ** 3 + last ** 4 / 2) : t;
  view.bend = t < flat ? -((1 - clamp((t - CUES.lift) / (flat - CUES.lift), 0, 1)) ** 3)
    : last === 1 ? 1 : ((closing - flat) / (CUES.closed - flat)) ** 1.3;

  // The far tower isn't quite overhead, so the way there leans a little. Ease
  // onto it while the world closes.
  const across = smootherstep(t, CUES.lift, CUES.closed);
  home.dir(t, view.dir);
  view.altitude = D * Math.exp(level(t));
  if (across > 0) {
    view.altitude = lerp(view.altitude, fromHollow(position(t, p), p2), across);
    view.dir.lerp(p2, across).normalize();
  }
  view.fov = fov(t);
  if (aside) paris.move(now, view);

  view.setSun(-23.4, sun(t));
  view.lamps = [home.lamp(t), away.lamp(t) + paris.lamp(now) * DEG];
  view.late = now > 170 ? DETOUR.longer : 0; // the lamps haven't noticed

  const [out, back] = [[99, 104.5], [171, 184]];
  if (t < out[1]) {
    lookFrom(homeLook, OTWAY, t, view, q);
    const up = smootherstep(t, 81, 85.2) * (1 - smootherstep(t, 88.9, 98.6));
    if (up > 0) q.slerp(lookAcross(view, q2), up);
  }
  if (t > back[0]) lookFrom(awayLook, ALBERNAZ, t, view, q);
  if (t > out[0] && t < back[1]) {
    middle(t, q2).premultiply(new THREE.Quaternion().setFromRotationMatrix(inverse.copy(hollowBasis(view.dir)).transpose()));
    const w = t < 130 ? smootherstep(t, ...out) : 1 - smootherstep(t, ...back);
    if (w >= 1) q.copy(q2);
    else q.slerp(q2, w);
  }
  if (aside) paris.look(now, view, q);
  view.setQuaternion(q);

  // At the end the world sinks into the dark, stop by stop. The light that somebody left on is the last to go,
  // with a wink, on the last chime
  const dusk = 2 ** (-10 * smootherstep(t, LAST - 4.6, LAST - 1));
  const wink = LAST - 0.5;

  const line = CAPTIONS.find(([start, end]) => now >= start && now < end);
  return {
    dusk,
    star: (1 + 3 * smoothstep(t, wink - 0.14, wink)) * (1 - smoothstep(t, wink, LAST + 0.2)),
    caption: line?.[2] ?? '',
    aside: Boolean(line?.[3]),
    fade: smoothstep(t, 0, 2.5) * (1 - smoothstep(t, LAST, LAST + 0.3)),
    ended: t > LAST_CARD,
    // How uneasy the birds are, and for how long they have been
    alarm: alarm(t),
    unease: unease(t),
  };
}
