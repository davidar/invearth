import * as THREE from 'three';
import { EARTH_RADIUS, DEG, latLonToDirection, directionToLatLon, frameAt } from './geo.js';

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

  /** What we can see, for streaming terrain */
  eye(aspect) {
    const matrix = frameAt(this.dir).transpose()
      .multiply(new THREE.Matrix4().makeTranslation(this.dir.clone().multiplyScalar(-EARTH_RADIUS)));
    const camera = new THREE.PerspectiveCamera(Math.min(this.fov * 1.15, 150), aspect, 1e-3, 1e5);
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
