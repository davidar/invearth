import * as THREE from 'three';
import { EARTH_RADIUS as R, DEG, latLonToDirection, offsetDirection, toHollow, fromHollow, hollowBasis } from './geo.js';
import { OTWAY } from './sites.js';
import { View } from './view.js';
import { spline, bearingTo, isParis } from './film.js';

/**
 * The film for a telephone: upright, and over in 35 seconds. One shot as well, but a way of its own. The horizon
 * lifts at once; when the world has closed we fly straight up from the lighthouse, and since straight up is the
 * other side of the world, that is down, to Paris by night. There we look up, to where we set out.
 *
 * We look where we're going all the way. Everything falls on a bar of its score (tools/score/short.mjs): BAR k.
 * Seconds, km and degrees, as in film.js. Pages show it with ?short.
 */
const { smoothstep, smootherstep, lerp, clamp } = THREE.MathUtils;
const BAR = (k) => 0.16 + 2.68 * k;
const D = 2 * R;
const HOME = latLonToDirection(OTWAY.lat, OTWAY.lon);
const TOWER = { lat: 48.85826, lon: 2.2945 };
const AWAY = latLonToDirection(TOWER.lat, TOWER.lon);
const CLOSED = BAR(4);

export const CLOCK = 746;       // what time it is when it begins: the Eiffel Tower glitters while we're there
export const DURATION = 35.3;
export const END = DURATION;    // no page of credits
export const CAPTIONS = [];     // tools/short.mjs writes them
export const AHEAD = [];
export { isParis };

const near = (altitude) => Math.log(altitude / D);
const far = (altitude) => -near(altitude);
const level = spline([
  [0, near(0.0835)], [5, near(0.082)], [9.6, near(0.0808)], [CLOSED, near(0.088)], [11.6, near(0.15)], [12.4, near(0.62)], [13.2, near(4.6)],
  [13.8, near(70)], [14.4, near(630)], [15, near(3400)], [15.5, 0], [16.3, far(2350)], [17.2, far(800)], [18, far(255)], [18.8, far(70)],
  [19.72, far(14)], [20.72, far(4)], [21.72, far(1.45)], [22.92, far(0.62)], [24.32, far(0.34)], [25.72, far(0.225)], [26.92, far(0.165)],
  [28.32, far(0.120)], [30.32, far(0.098)], [DURATION, far(0.090)],
]);

// Beside the lighthouse: which side of it, how far off, and where to look from its lantern
const side = spline([[0, 347], [5, 350], [10, 352]]);
const distance = spline([[0, Math.log(0.060)], [3, Math.log(0.048)], [6, Math.log(0.030)], [9.6, Math.log(0.0168)], [13, Math.log(0.0168)]]);
const aside = spline([[0, -9], [3, -8], [6, -4], [9, 0]]);
const above = spline([[0, 7], [2, 9.5], [4, 15], [6, 24], [8, 32], [9.6, 36]]);
// Round the Eiffel Tower: km east and north of it. Up the river from the south-west, and at its foot we look up
const [east, north] = [
  spline([[17.32, -14], [19.72, -8], [21.62, -3.9], [22.92, -2.25], [24.32, -1.25], [25.72, -0.68], [26.92, -0.41], [28.32, -0.26], [30.32, -0.19], [DURATION, -0.155]]),
  spline([[17.32, -12], [19.72, -7], [21.62, -3.4], [22.92, -2.05], [24.32, -1.1], [25.72, -0.47], [26.92, -0.19], [28.32, -0.07], [30.32, -0.03], [DURATION, -0.02]]),
];
const heading = spline([[17.32, 47], [23.32, 48], [25.72, 54], [26.92, 63], [28.32, 72], [30.32, 78], [DURATION, 80]]);
const pitch = spline([[17.32, -89], [19.32, -84], [20.72, -62], [22.02, -32], [23.32, -14], [24.72, -4], [25.92, 4], [27.12, 15], [28.32, 30], [29.72, 47], [31.32, 56], [DURATION, 59]]);
const fov = spline([[0, 57], [5, 68], [9.6, 80], [CLOSED, 83], [12.4, 94], [14.6, 92], [16.3, 84], [19.3, 76], [22.3, 64], [25.3, 60], [27.8, 68], [30.3, 76], [DURATION, 74]]);
// The evening sun of Cape Otway; it rises there while we're away
const sun = spline([[0, -111], [CLOSED, -114], [14.5, -122], [27.5, -143], [DURATION, -145]]);
// Three flashes, on the first three bars, as film.js has them
const heard = spline([[2.84, 177.2], [5.52, 179.4], [8.2, 181.6]]);

const homeAt = (t, target) => {
  const km = Math.exp(distance(t));
  return offsetDirection(HOME, km * Math.sin(side(t) * DEG), km * Math.cos(side(t) * DEG), target);
};
const awayAt = (t, target) => offsetDirection(AWAY, east(t), north(t), target);
const euler = (heading, pitch, target = new THREE.Quaternion()) => target.setFromEuler(new THREE.Euler(pitch, -heading, 0, 'YXZ'));
const turned = (dir) => new THREE.Quaternion().setFromRotationMatrix(hollowBasis(dir)); // from the local frame there to the hollow world's

function place(t, view) {
  const s = 1 / (1 + Math.exp(-level(t)));
  const home = homeAt(t, new THREE.Vector3());
  const across = smootherstep(t, 10.2, 13), there = smootherstep(t, 17.3, 21.3);
  const usual = D * Math.exp(-Math.abs(level(t)));
  view.dir.copy(home);
  view.altitude = usual;
  if (across > 0) {
    // As the crow flies, through the middle
    const p = toHollow(home, 0).multiplyScalar(1 - s).addScaledVector(toHollow(awayAt(t), 0), s), dir = new THREE.Vector3();
    view.altitude = lerp(usual, fromHollow(p, dir), across);
    view.dir.lerp(dir, across).normalize();
  }
  if (there > 0) {
    view.dir.lerp(awayAt(t), there).normalize();
    view.altitude = Math.exp(lerp(Math.log(view.altitude), Math.log(usual), there));
  }
}

/** Straight up from the first tower, to Paris. The lantern stays below us as we lean back */
function lookUp(view, target) {
  euler(bearingTo(OTWAY, view).heading, 88 * DEG, target);
  const to = bearingTo(TOWER, view, 0);
  const goal = new THREE.Vector3(Math.sin(to.heading) * Math.cos(to.pitch), Math.sin(to.pitch), -Math.cos(to.heading) * Math.cos(to.pitch));
  return target.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1).applyQuaternion(target), goal));
}

// How we look as we leave the one and as we reach the other, in the hollow world
const OFF = 13, DOWN = 18.3;
let leaving = null, landing = null;
function middle(t, target) {
  if (!leaving) {
    const view = new View();
    view.bend = 1;
    place(OFF, view);
    leaving = turned(view.dir).multiply(lookUp(view, new THREE.Quaternion()));
    place(DOWN, view);
    landing = turned(view.dir).multiply(euler(heading(DOWN) * DEG, pitch(DOWN) * DEG));
  }
  return target.copy(leaving).slerp(landing, smootherstep(t, OFF, DOWN + 0.5));
}

const q = new THREE.Quaternion(), q2 = new THREE.Quaternion();

/** Set a view to a moment. Returns what else is going on, as sampleFilm() */
export function sampleFilm(time, view) {
  const t = clamp(time, 0, DURATION);
  // It lifts at once, steadily, and comes to rest on the beat
  const u = clamp((t + 0.25) / (CLOSED + 0.25), 0, 1);
  view.bend = u === 1 ? 1 : 1 - (1 - u) * (1 + u * (1 - u) * 0.35);
  place(t, view);
  view.fov = fov(t);
  view.setSun(-23.4, sun(t));
  view.lamps = [(side(t) - heard(t)) * DEG, 0];
  view.late = t < 18 ? 92 : 109.5; // near by it flashes on our side; at the end it winks from the far one, on the last chord

  const up = smootherstep(t, 8.2, OFF), over = smootherstep(t, OFF - 0.6, OFF + 0.6), down = smootherstep(t, 17.3, 20.3);
  if (over < 1) {
    const to = bearingTo(OTWAY, view);
    euler(to.heading + aside(t) * DEG, to.pitch + above(t) * DEG, q);
    if (up > 0) q.slerp(lookUp(view, q2), up);
  }
  if (over > 0 && down < 1) {
    middle(t, q2).premultiply(turned(view.dir).invert());
    if (over < 1) q.slerp(q2, over);
    else q.copy(q2);
  }
  if (down > 0) q.slerp(euler(heading(t) * DEG, pitch(t) * DEG, q2), down);
  view.setQuaternion(q);

  return {
    dusk: 2 ** (-10 * smootherstep(t, 31.9, 34.4)), star: 1, caption: '', aside: false, ended: false,
    fade: 1 - smoothstep(t, 34.8, DURATION - 0.05),
    alarm: 1 - 0.75 * smoothstep(t, 5, 12), unease: 1.6 + 0.8 * Math.min(t, 12),
  };
}
