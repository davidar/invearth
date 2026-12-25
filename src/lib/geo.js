import * as THREE from 'three';

// 1 unit = 1 km. Sea level is a sphere of this radius and we live inside it,
// so altitude = EARTH_RADIUS - |position|.
export const EARTH_RADIUS = 6371;

const DEG = Math.PI / 180;

/** Outward unit vector for a lat/lon. Longitude is negated so that the map
 *  reads the right way round when seen from inside. */
export function latLonToDirection(lat, lon, target = new THREE.Vector3()) {
  return target.setFromSphericalCoords(1, (90 - lat) * DEG, -lon * DEG);
}

export function latLonToPosition(lat, lon, altitude = 0, target = new THREE.Vector3()) {
  return latLonToDirection(lat, lon, target).multiplyScalar(EARTH_RADIUS - altitude);
}

export function positionToLatLon(position) {
  const r = position.length();
  return {
    lat: Math.asin(THREE.MathUtils.clamp(position.y / r, -1, 1)) / DEG,
    lon: -Math.atan2(position.x, position.z) / DEG,
    altitude: EARTH_RADIUS - r,
  };
}
