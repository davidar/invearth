import * as THREE from 'three';
import { EARTH_RADIUS, latLonToDirection } from './geo.js';
import { OTWAY } from './sites.js';
import { exaggeration } from './terrain.js';
import { birdVertex, birdFragment } from '../shaders/birds.js';

/** A bird of unit wingspan: beak towards +z, right wing towards +x */
function bird() {
  const position = [];
  const span = [];
  const index = [];
  const add = (x, y, z, s = 0) => { position.push(x, y, z); span.push(s); return span.length - 1; };
  // Body: rings along its length
  const rings = [[0.235, 0.004, 0.004], [0.185, 0.026, 0.012], [0.12, 0.042, 0.004], [0.0, 0.055, -0.004], [-0.12, 0.036, 0.004], [-0.20, 0.012, 0.012]];
  const sides = 6;
  rings.forEach(([z, r, y]) => {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * 2 * Math.PI;
      add(Math.cos(a) * r, y + Math.sin(a) * r, z);
    }
  });
  for (let k = 0; k + 1 < rings.length; k++) {
    for (let i = 0; i < sides; i++) {
      const [a, b] = [k * sides + i, k * sides + ((i + 1) % sides)];
      index.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const tail = [add(-0.02, 0.01, -0.17), add(0.02, 0.01, -0.17), add(0.075, 0.012, -0.30), add(-0.075, 0.012, -0.30)];
  index.push(tail[0], tail[1], tail[2], tail[0], tail[2], tail[3]);
  // Wings: leading and trailing edge at stations out to the tip
  const stations = [[0.03, 0.085, -0.075], [0.20, 0.115, -0.085], [0.42, 0.120, -0.055], [0.62, 0.075, -0.050], [0.82, 0.000, -0.080], [1, -0.105, -0.120]];
  for (const side of [1, -1]) {
    const rows = stations.map(([s, front, back]) => [add(0, 0.022, front, s * side), add(0, 0.018, back, s * side)]);
    for (let k = 0; k + 1 < rows.length; k++) {
      index.push(rows[k][0], rows[k + 1][0], rows[k][1], rows[k][1], rows[k + 1][0], rows[k + 1][1]);
    }
  }
  return { position, span, index };
}

/** Gulls over the cliff at Cape Otway, and shearwaters passing below */
export function createBirds(shared) {
  const group = new THREE.Group();
  const home = latLonToDirection(OTWAY.lat, OTWAY.lon);
  const shape = bird();
  const alarm = { value: new THREE.Vector2() };
  const exag = { value: 1 };
  const flocks = [[1, 190], [0, 320]].map(([gulls, count]) => {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(shape.position, 3));
    geometry.setAttribute('aSpan', new THREE.Float32BufferAttribute(shape.span, 1));
    geometry.setIndex(shape.index);
    geometry.instanceCount = count;
    const uniforms = {
      uK: shared.uK, uAlt: shared.uAlt, uTime: shared.uTime, uFrame: shared.uFrame, uGround: shared.uGround,
      uWaveShift: shared.uWaveShift, uAlarm: alarm, uExag: exag, uGulls: { value: gulls },
    };
    const look = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: birdVertex, fragmentShader: birdFragment, uniforms, side: THREE.DoubleSide,
    });
    const shadow = gulls ? new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: birdVertex, fragmentShader: 'void main() {}', uniforms, side: THREE.DoubleSide, colorWrite: false,
    }) : null;
    const mesh = new THREE.Mesh(geometry, look);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.userData = { look, shadow };
    group.add(mesh);
    return mesh;
  });
  return {
    group,
    flocks,
    /** 0 calm to 1 startled, and the sum of that over the seconds */
    startle(now, sofar) { alarm.value.set(now, sofar); },
    prepare({ view, altitude }) {
      const away = Math.hypot(home.angleTo(view.dir) * EARTH_RADIUS, altitude);
      group.visible = away < 3;
      exag.value = exaggeration(altitude);
    },
  };
}
