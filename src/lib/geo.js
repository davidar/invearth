import * as THREE from 'three';

// 1 unit = 1 km. Positions on Earth are ordinary right-handed Earth-centred
// coordinates: +Y is the north pole, +X is 0N 0E. The hollow world is never
// stored; it only exists as a bend applied when drawing (see shaders/world.js).
export const EARTH_RADIUS = 6371;
export const DEG = Math.PI / 180;

export function latLonToDirection(lat, lon, target = new THREE.Vector3()) {
  const c = Math.cos(lat * DEG);
  return target.set(c * Math.cos(lon * DEG), Math.sin(lat * DEG), -c * Math.sin(lon * DEG));
}

export function directionToLatLon(d) {
  return {
    lat: Math.asin(THREE.MathUtils.clamp(d.y / d.length(), -1, 1)) / DEG,
    lon: Math.atan2(-d.z, d.x) / DEG,
  };
}

/** Local frame at a point: x = east, y = up, z = south */
export function frameAt(dir, target = new THREE.Matrix4()) {
  const east = new THREE.Vector3(dir.z, 0, -dir.x);
  if (east.lengthSq() < 1e-12) east.set(0, 0, -1);
  east.normalize();
  const south = new THREE.Vector3().crossVectors(east, dir).normalize();
  return target.makeBasis(east, dir, south);
}

/** Bend a point given in the convex local frame to curvature k (1/km) */
export function bend(q, k, target = new THREE.Vector3()) {
  const R = EARTH_RADIUS;
  const rho = Math.hypot(q.x, q.z);
  const h = Math.hypot(rho, R + q.y) - R;
  const s = Math.atan2(rho, R + q.y) * R;
  const th = s * k;
  const flat = Math.abs(th) < 1e-9;
  const out = (flat ? s : Math.sin(th) / k) - h * Math.sin(th);
  const y = h * Math.cos(th) + (flat ? 0 : (1 - Math.cos(th)) / k);
  const f = rho > 1e-9 ? out / rho : 1;
  return target.set(q.x * f, y, q.z * f);
}

/** The place some km east and north of another, going straight over the ground */
export function offsetDirection(dir, east, north, target = new THREE.Vector3()) {
  const s = Math.hypot(east, north);
  if (s < 1e-12) return target.copy(dir);
  const m = frameAt(dir);
  const go = new THREE.Vector3().setFromMatrixColumn(m, 0).multiplyScalar(east / s)
    .addScaledVector(new THREE.Vector3().setFromMatrixColumn(m, 2), -north / s);
  const a = s / EARTH_RADIUS;
  return target.copy(dir).multiplyScalar(Math.cos(a)).addScaledVector(go, Math.sin(a)).normalize();
}

/**
 * The hollow world as one solid object. A point at some altitude above a place
 * is (R - altitude) along that place's direction, and the whole thing is
 * mirrored (here in z) so that the map reads the right way round from inside.
 * In this frame a straight line through the middle of the world is simply a
 * straight line, though "up" at one end is "down" at the other.
 */
export function toHollow(dir, altitude, target = new THREE.Vector3()) {
  const r = EARTH_RADIUS - altitude;
  return target.set(dir.x * r, dir.y * r, -dir.z * r);
}
export function fromHollow(p, dir) {
  const r = Math.max(p.length(), 1e-6);
  dir.set(p.x / r, p.y / r, -p.z / r);
  return EARTH_RADIUS - r; // altitude
}
const m = new THREE.Matrix4();
/** Rotation from the local frame at a place to the hollow frame */
export function hollowBasis(dir, target = new THREE.Matrix4()) {
  const e = frameAt(dir, m).elements;
  // columns: east, up, south. Up points inwards, and z is mirrored.
  return target.set(
    e[0], -e[4], e[8], 0,
    e[1], -e[5], e[9], 0,
    -e[2], e[6], -e[10], 0,
    0, 0, 0, 1);
}
