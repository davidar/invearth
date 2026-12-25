import * as THREE from 'three';
import { EARTH_RADIUS, DEG, latLonToDirection, directionToLatLon, frameAt, offsetDirection } from './geo.js';

/** Where we are, which way we look, and how the world is bent */
export class View {
  constructor() {
    this.dir = latLonToDirection(0, 0); // ground point below us
    this.altitude = 10;
    this.heading = 0; // radians clockwise from north
    this.pitch = 0;
    this.roll = 0;
    this.fov = 60;
    this.bend = 1;    // -1 Earth as we know it, 0 flat, +1 inside out
    this.sun = latLonToDirection(0, 0);
    this.exposureBias = 1;
    this.lamps = [0, 0]; // how far each lighthouse's lamp is turned from its usual time
  }

  get k() {
    // Exactly flat would divide by zero; this is flat to within a metre
    const b = Math.abs(this.bend) < 1e-4 ? 1e-4 * (this.bend < 0 ? -1 : 1) : this.bend;
    return b / EARTH_RADIUS;
  }

  setLatLon(lat, lon) { latLonToDirection(lat, lon, this.dir); }
  get latLon() { return directionToLatLon(this.dir); }
  setSun(lat, lon) { latLonToDirection(lat, lon, this.sun); }
  get sunAltitude() { return Math.asin(THREE.MathUtils.clamp(this.dir.dot(this.sun), -1, 1)) / DEG; }

  /** The vertical field of view. An upright screen would see little to the sides: open it wider */
  opening(aspect) {
    if (aspect >= 1) return this.fov;
    return Math.max(this.fov, Math.min(100, (2 / DEG) * Math.atan(Math.tan((this.fov * DEG) / 2) / Math.sqrt(aspect))));
  }

  /** How wide to look when flying: wider towards the middle of the closed world, to take it all in */
  get wide() {
    const { smoothstep } = THREE.MathUtils;
    return 62 + 33 * smoothstep(this.altitude, 400, 5000) * smoothstep(this.bend, 0.3, 1);
  }

  /** The point some km into the middle of the view: the place it's over, how high, and how far off along the ground */
  ahead(km) {
    const { k } = this;
    const go = new THREE.Vector3(0, 0, -1).applyQuaternion(this.quaternion()).multiplyScalar(km);
    const out = Math.hypot(go.x, go.z) || 1e-9;
    // From the middle of the bent world, in units of its radius
    const down = 1 - k * (this.altitude + go.y);
    const along = Math.atan2(out * Math.abs(k), down) / Math.abs(k);
    return {
      dir: offsetDirection(this.dir, (along * go.x) / out, (-along * go.z) / out),
      altitude: (1 - Math.hypot(k * out, down)) / k, along,
    };
  }

  /** How many km into the middle of the view the sea level is, if it's there at all */
  get depth() {
    const { k, altitude: h } = this;
    const rise = new THREE.Vector3(0, 0, -1).applyQuaternion(this.quaternion()).y;
    // It's a sphere of curvature k that rests on the origin: k t² + 2 b t + c = 0
    const b = rise * (k * h - 1);
    const c = h * (k * h - 2);
    const root = Math.sqrt(b * b - k * c);
    const km = Math.min(...[c / (root - b), c / (-root - b)].filter((t) => t > 0));
    // The opened world has an edge
    return Number.isFinite(km) && this.ahead(km).along < Math.PI * EARTH_RADIUS ? km : Infinity;
  }

  /** What we can see, for streaming terrain */
  eye(aspect) {
    const matrix = frameAt(this.dir).transpose()
      .multiply(new THREE.Matrix4().makeTranslation(this.dir.clone().multiplyScalar(-EARTH_RADIUS)));
    const camera = new THREE.PerspectiveCamera(Math.min(this.opening(aspect) * 1.15, 150), aspect, 1e-3, 1e5);
    camera.position.set(0, this.altitude, 0);
    this.quaternion(camera.quaternion);
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      camera.projectionMatrix.multiply(camera.matrixWorldInverse));
    return { dir: this.dir.clone(), altitude: this.altitude, k: this.k, matrix, frustum };
  }

  quaternion(target = new THREE.Quaternion()) {
    return target.setFromEuler(new THREE.Euler(this.pitch, -this.heading, -this.roll, 'YXZ'));
  }

  /** Point the camera: a rotation in the local frame */
  setQuaternion(q) {
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
    this.pitch = e.x;
    this.heading = -e.y;
    this.roll = -e.z;
  }

  /** Travel along a great circle, keeping the view steady about it */
  travel(km, bearing) {
    const m = frameAt(this.dir);
    const east = new THREE.Vector3().setFromMatrixColumn(m, 0);
    const north = new THREE.Vector3().setFromMatrixColumn(m, 2).negate();
    const go = north.clone().multiplyScalar(Math.cos(bearing)).addScaledVector(east, Math.sin(bearing));
    const look = north.clone().multiplyScalar(Math.cos(this.heading)).addScaledVector(east, Math.sin(this.heading));
    const axis = new THREE.Vector3().crossVectors(this.dir, go).normalize();
    this.dir.applyAxisAngle(axis, km / EARTH_RADIUS).normalize();
    look.applyAxisAngle(axis, km / EARTH_RADIUS);
    frameAt(this.dir, m);
    this.heading = Math.atan2(
      look.dot(east.setFromMatrixColumn(m, 0)), -look.dot(north.setFromMatrixColumn(m, 2)));
  }

  copy(other) {
    this.dir.copy(other.dir);
    this.sun.copy(other.sun);
    for (const key of ['altitude', 'heading', 'pitch', 'roll', 'fov', 'bend', 'exposureBias']) {
      this[key] = other[key];
    }
    return this;
  }
}
