import * as THREE from 'three';
import { EARTH_RADIUS as R, DEG, latLonToDirection } from './geo.js';
import { MONUMENTS } from './monuments.js';
import { BRIDGES } from './bridges.js';
import { EUROPE } from './monuments-europe.js';

/**
 * What everybody knows by its shape, and the map has only as boxes, if at all.
 * Each is built from nothing by a function of its own (landmark-worker.js), once we come near.
 *
 *   lat, lon   where its foot is
 *   ground     how high that is above the sea, m
 *   turn       which way its -z points, degrees clockwise from north
 *   reach      from how far off it can be seen, km
 *   clear      circles in which the map's own buildings aren't drawn: [m east, m north, radius]…
 *   level      circles in which the ground is taken down to a certain height, for the elevation data have
 *              great buildings in them as hills: [m east, m north, radius, m above the sea or else `ground`]…
 *   flood      by night it's lit from below: red, green, blue and how strongly
 *   build(b)   in metres about its foot, x east, y up, z south. It should go a few
 *              metres into the ground, which isn't quite as level as one would think
 */
export const FAMOUS = [...MONUMENTS, ...BRIDGES, ...EUROPE];

const spot = new THREE.Vector3();
/** Circles near a place, km across, in which the map's buildings aren't wanted (`clear`), or the ground is to be level (`level`) */
export function circles(what, dir, reach) {
  const out = [];
  for (const mark of FAMOUS) {
    if (!mark[what] || latLonToDirection(mark.lat, mark.lon, spot).angleTo(dir) * R > reach + 3) continue;
    for (const [east, north, radius, height = mark.ground] of mark[what]) {
      out.push({ lat: mark.lat + north / 111195, lon: mark.lon + east / (111195 * Math.cos(mark.lat * DEG)), radius, height });
    }
  }
  return out;
}
