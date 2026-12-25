import * as THREE from 'three';
import { DEG, EARTH_RADIUS, latLonToDirection, frameAt, bend, offsetDirection } from './geo.js';
import { OTWAY, ALBERNAZ } from './sites.js';
import { Builder, MADE } from './builder.js';
import { exaggeration } from './terrain.js';
import { propVertex, propFragment, propShadowVertex } from '../shaders/props.js';
import { lightVertex, shipLightVertex, lightFragment } from '../shaders/traffic.js';

const AIRPORTS = {
  LHR: [51.5, -0.5], CDG: [49, 2.5], FRA: [50, 8.6], AMS: [52.3, 4.8], MAD: [40.5, -3.6], LIS: [38.8, -9.1], FCO: [41.8, 12.3],
  IST: [41, 28.8], SVO: [56, 37.4], CAI: [30.1, 31.4], DXB: [25.3, 55.4], JNB: [-26.1, 28.2], CPT: [-34, 18.6], LOS: [6.6, 3.3], NBO: [-1.3, 36.9],
  JFK: [40.6, -73.8], YUL: [45.5, -73.7], ORD: [41.9, -87.9], ATL: [33.6, -84.4], MIA: [25.8, -80.3], DFW: [32.9, -97], LAX: [33.9, -118.4], SFO: [37.6, -122.4],
  YVR: [49.2, -123.2], ANC: [61.2, -150], MEX: [19.4, -99.1], BOG: [4.7, -74.1], LIM: [-12, -77.1], GRU: [-23.4, -46.5], EZE: [-34.8, -58.5], SCL: [-33.4, -70.8],
  DEL: [28.6, 77.1], BOM: [19.1, 72.9], SIN: [1.4, 104], BKK: [13.7, 100.7], HKG: [22.3, 113.9], PVG: [31.1, 121.8], PEK: [40.1, 116.6], ICN: [37.5, 126.4], HND: [35.5, 139.8],
  MNL: [14.5, 121], CGK: [-6.1, 106.7], PER: [-31.9, 116], SYD: [-33.9, 151.2], MEL: [-37.7, 144.8], AKL: [-37, 174.8], HNL: [21.3, -157.9], KEF: [64, -22.6],
};
// The busier the route, the more often it's here
const ROUTES = `LHR-JFK LHR-JFK LHR-ORD CDG-JFK CDG-YUL FRA-ORD FRA-ATL AMS-ATL AMS-JFK MAD-MIA MAD-BOG LIS-JFK LIS-GRU MAD-GRU FCO-JFK KEF-JFK
  LHR-DXB LHR-SIN FRA-DEL CDG-HND IST-JFK SVO-PEK CAI-LHR JNB-LHR CPT-AMS LOS-LHR NBO-AMS CDG-JNB DXB-JFK DXB-SYD DXB-LHR DXB-BKK DEL-SIN BOM-LHR
  JFK-LAX JFK-SFO ATL-LAX MIA-JFK DFW-ORD LAX-HNL SFO-HND LAX-SYD YVR-HKG ANC-PVG LAX-PVG ORD-ICN MEX-JFK BOG-MIA LIM-MIA GRU-JFK EZE-MIA SCL-SYD GRU-JNB
  SIN-HKG BKK-HND HKG-PEK PVG-HND ICN-SIN MNL-ICN CGK-SIN SIN-SYD PER-SIN MEL-PER MEL-SYD SYD-AKL MEL-HKG SYD-HND AKL-HNL PEK-SVO HND-DEL`.split(/\s+/);
const PER_ROUTE = 12;

const HULL = [0.055, 0.075, 0.13];
const RUST = [0.30, 0.055, 0.035];
const PALE = [0.74, 0.73, 0.70];

/** Metres; the bow points north (-z), the waterline is at y = 0 */
function freighter() {
  const b = new Builder();
  const half = 15;
  const deck = 9;
  // Hull: sides that draw together at the bow
  const line = [[92, 0.86], [80, 1], [-52, 1], [-74, 0.72], [-90, 0.34], [-101, 0.02]];
  for (let i = 0; i + 1 < line.length; i++) {
    const [[z0, w0], [z1, w1]] = [line[i], line[i + 1]];
    const rise = (z) => deck + (z < -60 ? (-60 - z) * 0.10 : 0);
    for (const s of [1, -1]) {
      const p = (z, w, y) => [s * half * w * (y < 1 ? 0.96 : 1), y, z];
      const corners = [p(z0, w0, 1.4), p(z1, w1, 1.4), p(z1, w1, rise(z1)), p(z0, w0, rise(z0))];
      const low = [p(z0, w0, -4), p(z1, w1, -4), p(z1, w1, 1.4), p(z0, w0, 1.4)];
      b.quad(...(s > 0 ? corners : corners.reverse()), HULL, MADE.paint);
      b.quad(...(s > 0 ? low : low.reverse()), RUST, MADE.paint);
    }
    b.quad([-half * w0, rise(z0), z0], [half * w0, rise(z0), z0], [half * w1, rise(z1), z1], [-half * w1, rise(z1), z1], [0.16, 0.09, 0.06], MADE.metal);
  }
  b.quad([-half * 0.86, -4, 92], [half * 0.86, -4, 92], [half * 0.86, deck, 92], [-half * 0.86, deck, 92], HULL, MADE.paint);
  // Boxes, stacked
  const COLOURS = [[0.30, 0.05, 0.03], [0.03, 0.10, 0.22], [0.42, 0.40, 0.36], [0.05, 0.17, 0.12], [0.38, 0.16, 0.04], [0.16, 0.16, 0.17]];
  let n = 7;
  for (let z = -72; z < 44; z += 13.2) {
    for (let x = -4; x <= 4; x++) {
      if (z < -62 && Math.abs(x) > 2) continue;
      const tiers = 3 + ((n * 7 + x) % 3);
      for (let t = 0; t < tiers; t++) { n = (n * 31 + 11) % 997; b.box(x * 3.05, deck + 1 + t * 2.6, z, 2.95, 2.55, 12.2, COLOURS[n % 6], MADE.roof); }
    }
  }
  // Bridge, funnel, masts
  b.box(0, deck, 62, 27, 16, 11, PALE, MADE.paint);
  b.box(0, deck + 16, 61, 31, 3.2, 8, PALE, MADE.paint);
  b.box(0, deck + 16.8, 56.95, 29, 1.4, 0.2, [0.02, 0.02, 0.03], MADE.window);
  for (let y = 2; y < 15; y += 3) for (let x = -11; x <= 11; x += 3.2) b.box(x, deck + y, 56.4, 1.1, 1.0, 0.12, [0.03, 0.03, 0.04], (x * 7 + y) % 3 > 0 ? MADE.lamp : MADE.window);
  b.box(0, deck, 76, 8, 20, 7, [0.12, 0.20, 0.30], MADE.paint);
  b.bar([0, deck + 19, 61], [0, deck + 29, 61], 0.7, PALE, MADE.metal);
  b.bar([0, deck + 3, -88], [0, deck + 19, -88], 0.8, PALE, MADE.metal);
  return b.geometry();
}
function trawler() {
  const b = new Builder();
  const line = [[9.5, 0.9], [2, 1], [-5, 0.8], [-9, 0.42], [-11.5, 0.03]];
  const rise = (z) => 1.5 + Math.max(0, -z - 1) * 0.15;
  for (let i = 0; i + 1 < line.length; i++) {
    const [[z0, w0], [z1, w1]] = [line[i], line[i + 1]];
    for (const s of [1, -1]) {
      const c = [[s * 2.8 * w0, -0.8, z0], [s * 2.8 * w1, -0.8, z1], [s * 3.1 * w1, rise(z1), z1], [s * 3.1 * w0, rise(z0), z0]];
      b.quad(...(s > 0 ? c : c.reverse()), [0.05, 0.13, 0.26], MADE.paint);
    }
    b.quad([-3 * w0, rise(z0) - 0.5, z0], [3 * w0, rise(z0) - 0.5, z0], [3 * w1, rise(z1) - 0.5, z1], [-3 * w1, rise(z1) - 0.5, z1], [0.24, 0.20, 0.15], MADE.timber);
  }
  b.quad([-2.7, -0.8, 9.5], [2.7, -0.8, 9.5], [2.8, 1.5, 9.5], [-2.8, 1.5, 9.5], [0.05, 0.13, 0.26], MADE.paint);
  b.box(0, 1, -1.6, 3.6, 2.9, 4.2, PALE, MADE.paint);
  b.box(0, 2.7, -3.75, 3.1, 0.8, 0.1, [0.02, 0.02, 0.03], MADE.lamp);
  for (const s of [1, -1]) b.box(s * 1.82, 2.6, -1.8, 0.1, 0.8, 2.6, [0.02, 0.02, 0.03], MADE.lamp);
  b.bar([0, 3.9, 0], [0, 9.5, 0.6], 0.16, PALE, MADE.metal);
  b.bar([0, 7.8, 0.5], [0, 4.6, 8], 0.12, PALE, MADE.metal);
  b.bar([-2.6, 1, 7.6], [-2.6, 5.4, 7.6], 0.18, PALE, MADE.metal);
  b.bar([2.6, 1, 7.6], [2.6, 5.4, 7.6], 0.18, PALE, MADE.metal);
  b.bar([-2.6, 5.4, 7.6], [2.6, 5.4, 7.6], 0.18, PALE, MADE.metal);
  return b.geometry();
}

// Where each is at a moment in the world's clock, km from a lighthouse
const FLEET = [
  { site: OTWAY, kind: 0, east: 0.5, north: -5.0, heading: 264, speed: 0.0082, at: 623 }, // the camera comes down past it
  { site: OTWAY, kind: 0, east: -11, north: -9.0, heading: 79, speed: 0.0088, at: 640 },
  { site: OTWAY, kind: 1, east: -0.95, north: 0.35, heading: 318, speed: 0.0036, at: 632 },
  { site: ALBERNAZ, kind: 1, east: 1.25, north: 0.42, heading: 200, speed: 0.0022, at: 795 },
  { site: ALBERNAZ, kind: 0, east: 7.8, north: 5.2, heading: 285, speed: 0.0085, at: 795 },
];
// Masthead, stern and working lights; metres and colour
const LAMPS = [
  [[0, 40, 61, 3, 2.7, 2.2], [0, 28, -88, 3, 2.7, 2.2], [0, 24, 70, 1.6, 1.1, 0.6], [-15.4, 26, 60, 1.3, 0.05, 0.03], [15.4, 26, 60, 0.05, 1.1, 0.25]],
  [[0, 9.6, 0.6, 2.2, 1.9, 1.5], [0, 5.2, 7.6, 5.5, 4.2, 2.7], [-1.9, 3.8, -2, 0.5, 0.02, 0.01], [1.9, 3.8, -2, 0.02, 0.45, 0.1], [0, 3.1, -3.9, 0.7, 0.45, 0.2]],
];

/** Everyone else: aircraft, their trails, and shipping */
export function createTraffic(shared) {
  const group = new THREE.Group();     // solid things
  const lights = new THREE.Scene();    // added on top of the finished picture
  lights.matrixWorldAutoUpdate = false;

  // ---- aircraft ----
  const n = ROUTES.length * PER_ROUTE;
  const [from, to, habit] = [new Float32Array(n * 3), new Float32Array(n * 3), new Float32Array(n * 4)];
  let seed = 5;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  ROUTES.forEach((route, r) => {
    const ends = route.split('-').map((code) => latLonToDirection(...AIRPORTS[code]));
    for (let i = 0; i < PER_ROUTE; i++) {
      const k = r * PER_ROUTE + i;
      const [a, b] = i % 2 ? ends : [ends[1], ends[0]];
      // Nobody flies exactly the same line
      const stray = () => new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.05);
      const [p, q] = [a.clone().add(stray()).normalize(), b.clone().add(stray()).normalize()];
      from.set(p.toArray(), k * 3);
      to.set(q.toArray(), k * 3);
      habit.set([rand(), 0.25 / (p.angleTo(q) * EARTH_RADIUS), 1.1 + rand() * 0.5, 0.4 + 0.9 * rand() ** 2], k * 4);
    }
  });
  const planes = new THREE.BufferGeometry();
  planes.setAttribute('position', new THREE.BufferAttribute(from, 3));
  planes.setAttribute('aFrom', new THREE.BufferAttribute(from, 3));
  planes.setAttribute('aTo', new THREE.BufferAttribute(to, 3));
  planes.setAttribute('aHabit', new THREE.BufferAttribute(habit, 4));
  const uniforms = {
    uK: shared.uK, uFrame: shared.uFrame, uSun: shared.uSun, uAlt: shared.uAlt, uTime: shared.uTime,
    uDusk: shared.uDusk, uResolution: shared.uResolution, uCloudSize: shared.uCloudSize, uGDist: { value: null }, uCloudLight: { value: null },
  };
  const additive = {
    glslVersion: THREE.GLSL3, fragmentShader: lightFragment, uniforms, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, // alpha holds a distance: leave it
  };
  const planeLights = new THREE.Points(planes, new THREE.ShaderMaterial({ ...additive, vertexShader: lightVertex }));
  planeLights.frustumCulled = false;
  lights.add(planeLights);

  // ---- ships ----
  const shapes = [freighter(), trawler()];
  const ships = FLEET.map((ship) => {
    const u = { uK: shared.uK, uSite: { value: new THREE.Matrix3() }, uFlash: { value: 0 }, uNight: { value: 0 } };
    const look = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: propVertex, fragmentShader: propFragment, uniforms: u, side: THREE.DoubleSide });
    const shadow = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: propShadowVertex, fragmentShader: 'void main() {}', uniforms: u, colorWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(shapes[ship.kind], look);
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.userData = { look, shadow };
    group.add(mesh);
    return { ...ship, mesh, u, home: latLonToDirection(ship.site.lat, ship.site.lon), dir: new THREE.Vector3() };
  });
  const lamps = LAMPS[0].length * ships.length;
  const lampAt = new THREE.BufferAttribute(new Float32Array(lamps * 3), 3);
  const lampGlow = new THREE.BufferAttribute(new Float32Array(lamps * 3), 3);
  const shipGeometry = new THREE.BufferGeometry();
  shipGeometry.setAttribute('position', lampAt);
  shipGeometry.setAttribute('aGlow', lampGlow);
  const shipLights = new THREE.Points(shipGeometry, new THREE.ShaderMaterial({ ...additive, vertexShader: shipLightVertex }));
  shipLights.frustumCulled = false;
  lights.add(shipLights);

  // For the sea: position from the camera on the ground's own map, and heading; then length and speed
  shared.uShip = { value: ships.map(() => new THREE.Vector4(1e3, 1e3, 1, 0)) };
  shared.uShipSize = { value: ships.map((s) => new THREE.Vector2(s.kind ? 0.021 : 0.193, s.speed)) };

  // ---- vapour trails: great circles near the first lighthouse ----
  const home = latLonToDirection(OTWAY.lat, OTWAY.lon);
  const TRAILS = [[62, 30, 306, 262, 0.75], [-150, 96, 74, 420, 0.3], [40, 170, 236, 330, 0.35]].map(([east, north, heading, start, strength]) => {
    const p = offsetDirection(home, east, north);
    const m = frameAt(p);
    const go = new THREE.Vector3().setFromMatrixColumn(m, 0).multiplyScalar(Math.sin(heading * DEG))
      .addScaledVector(new THREE.Vector3().setFromMatrixColumn(m, 2), -Math.cos(heading * DEG)).normalize();
    return { p, normal: new THREE.Vector3().crossVectors(p, go).normalize(), start, strength };
  });
  shared.uTrail = { value: TRAILS.map((t) => new THREE.Vector4(...t.normal.toArray(), 0)) };
  shared.uTrailFrom = { value: TRAILS.map((t) => new THREE.Vector4(...t.p.toArray(), t.strength)) };

  const m = new THREE.Matrix4();
  const point = new THREE.Vector3();
  return {
    group,
    lights,
    uniforms,
    prepare(frame) {
      const { view, altitude, time, ground } = frame;
      // When the clock says 600, each has already been flying for a while
      TRAILS.forEach((t, i) => { shared.uTrail.value[i].w = (time - 600 + t.start) * 0.24; });

      ships.forEach((s, i) => {
        const run = (time - s.at) * s.speed;
        const east = s.east + Math.sin(s.heading * DEG) * run;
        const north = s.north + Math.cos(s.heading * DEG) * run;
        offsetDirection(s.home, east, north, s.dir);
        const away = Math.hypot(s.dir.angleTo(view.dir) * EARTH_RADIUS, altitude);
        s.mesh.visible = away < (s.kind ? 6 : 40) && altitude < 12;
        const night = 1 - THREE.MathUtils.smoothstep(s.dir.dot(view.sun), -0.12, 0.02);
        s.u.uNight.value = night;
        const size = exaggeration(altitude);
        const sway = s.kind ? 1 : 0.12;
        m.makeRotationFromEuler(new THREE.Euler(0.045 * sway * Math.sin(time * 0.9 + i), -s.heading * DEG, 0.07 * sway * Math.sin(time * 0.71 + i * 2), 'YXZ'));
        const axes = frameAt(s.dir);
        s.u.uSite.value.setFromMatrix4(m.premultiply(axes));
        s.mesh.matrixWorld.copy(frame.matrix)
          .multiply(new THREE.Matrix4().makeTranslation(s.dir.clone().multiplyScalar(EARTH_RADIUS + 0.0005 * sway * Math.sin(time * 0.62 + i))))
          .multiply(m).multiply(new THREE.Matrix4().makeScale(0.001 * size, 0.001 * size, 0.001 * size));
        LAMPS[s.kind].forEach(([x, y, z, r, g, b], k) => {
          bend(point.set(x, y, z).applyMatrix4(s.mesh.matrixWorld), view.k, point);
          lampAt.setXYZ(i * LAMPS[0].length + k, point.x, point.y, point.z);
          const on = away < 400 ? night * 0.9 : 0;
          lampGlow.setXYZ(i * LAMPS[0].length + k, r * on, g * on, b * on);
        });
        // On the ground's own map, which is centred on the lighthouse when it's near
        const near = frame.site === s.site;
        shared.uShip.value[i].set(near ? east - ground.x : 1e3, near ? -north - ground.z : 1e3, Math.sin(s.heading * DEG), -Math.cos(s.heading * DEG));
      });
      lampAt.needsUpdate = lampGlow.needsUpdate = true;
    },
  };
}
