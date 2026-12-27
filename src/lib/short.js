import * as THREE from 'three';
import { EARTH_RADIUS as R, DEG, latLonToDirection, offsetDirection, toHollow, fromHollow, hollowBasis } from './geo.js';
import { OTWAY } from './sites.js';
import { View } from './view.js';
import { spline, bearingTo, isParis } from './film.js';

/**
 * The film for a telephone: upright, and over in 46 seconds. One shot as well, but a way of its own. The horizon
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
const CLOSED = BAR(5);

export const CLOCK = 744;       // what time it is when it begins: the Eiffel Tower glitters while we're there
export const DURATION = 46;
export const END = DURATION;    // no page of credits
export const CAPTIONS = [];     // tools/short.mjs writes them
export const AHEAD = [];
export { isParis };

const near = (altitude) => Math.log(altitude / D);
const far = (altitude) => -near(altitude);
const level = spline([
  [0, near(0.0835)], [6, near(0.082)], [12, near(0.0808)], [CLOSED, near(0.088)], [14.3, near(0.15)], [15.1, near(0.62)], [15.9, near(4.6)],
  [16.5, near(70)], [17.1, near(630)], [17.7, near(3400)], [18.2, 0], [19, far(2350)], [19.9, far(800)], [20.7, far(255)], [21.5, far(70)],
  [22.4, far(14)], [23.4, far(4)], [24.6, far(1.45)], [26.2, far(0.64)], [28.2, far(0.38)], [30.2, far(0.26)], [32, far(0.195)], [33.6, far(0.155)],
  [35.2, far(0.122)], [36.8, far(0.104)], [38.5, far(0.095)], [DURATION, far(0.088)],
]);

// Beside the lighthouse: which side of it, how far off, and where to look from its lantern
const side = spline([[0, 346], [6, 350], [12.4, 352]]);
const distance = spline([[0, Math.log(0.062)], [4, Math.log(0.048)], [7.6, Math.log(0.030)], [12, Math.log(0.0168)], [16, Math.log(0.0168)]]);
const aside = spline([[0, -9], [3.8, -8], [7.5, -4], [11.2, 0]]);
const above = spline([[0, 7], [2.5, 9.5], [5, 15], [7.5, 24], [10, 32], [12, 36]]);
// Round the Eiffel Tower: km east and north of it. Down the river from Notre-Dame and round its bend. We end up north-east of
// the tower, for only when one looks south-west from there is Australia, overhead, the right way up
const [east, north] = [
  spline([[20, 20], [22.4, 11], [23.4, 7.6], [24.6, 5.2], [26.2, 3.45], [28.2, 2.05], [30.2, 1.12], [32, 0.60], [33.6, 0.34], [35.2, 0.205], [36.8, 0.14], [38.5, 0.115], [DURATION, 0.098]]),
  spline([[20, -3], [22.4, -2], [23.4, -1.45], [24.6, -0.8], [26.2, 0], [28.2, 0.5], [30.2, 0.66], [32, 0.52], [33.6, 0.31], [35.2, 0.18], [36.8, 0.12], [38.5, 0.095], [DURATION, 0.08]]),
];
const heading = spline([[20, 280], [23.4, 278], [26.2, 270], [28.2, 258], [30.2, 241], [32, 230], [33.6, 228], [35.2, 229], [36.8, 229], [38.5, 227], [DURATION, 224]]);
const pitch = spline([[20, -89], [22, -84], [23.4, -62], [24.8, -33], [26.4, -14], [28.2, -5], [30.2, 0], [32, 6], [33.6, 17], [35.2, 36], [36.8, 58], [38.3, 75], [40, 83], [DURATION, 89]]);
const fov = spline([[0, 57], [6, 68], [12, 80], [CLOSED, 83], [15.1, 94], [17.6, 92], [19.3, 84], [22.2, 76], [25.2, 64], [29, 60], [33, 62], [36, 73], [38, 76], [DURATION, 62]]);
// The evening sun of Cape Otway; it rises there while we're away
const sun = spline([[0, -111], [CLOSED, -114], [17.2, -122], [34, -143], [DURATION, -145]]);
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
  const across = smootherstep(t, 12.9, 15.7), there = smootherstep(t, 20, 24);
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
const OFF = 15.7, DOWN = 21;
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
  return target.copy(leaving).slerp(landing, smootherstep(t, OFF - 0.5, DOWN + 1.5));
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
  view.late = t < 20 ? 90 : 115.5; // near by it flashes on our side; at the end it winks from the far one, on the last chord

  const up = smootherstep(t, 10.6, OFF), over = smootherstep(t, OFF - 0.6, OFF + 0.6), down = smootherstep(t, 20, 23);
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
    dusk: 2 ** (-10 * smootherstep(t, 42.4, 45)), star: 1, caption: '', aside: false, ended: false,
    fade: 1 - smoothstep(t, 45.5, DURATION - 0.05),
    alarm: 1 - 0.75 * smoothstep(t, 6, 14), unease: 1.6 + 0.8 * Math.min(t, 12),
  };
}
