import * as THREE from 'three';
import { EARTH_RADIUS as R, DEG, latLonToDirection, frameAt, bend } from './geo.js';
import { exaggeration, lift } from './terrain.js';
import { sentOff } from './gpu.js';
import { FAMOUS } from './famous.js';
import { propVertex, propFragment, propShadowVertex } from '../shaders/props.js';

/** Draws what's famous: each is built once we come near, and stands wherever the ground is drawn */
const SINKS = 0.85;   // from this part of its reach on it's lower and lower, as houses are
const { smoothstep } = THREE.MathUtils;

export function createLandmarks(shared) {
  const group = new THREE.Group();
  group.name = 'landmarks';
  group.matrixAutoUpdate = group.matrixWorldAutoUpdate = false;
  let worker = null;
  let lacking = 0;
  let count = 0;
  const marks = FAMOUS.map(({ lat, lon, ground = 0, turn = 0, reach = 14, flood = [0, 0, 0, 0] }) => {
    const dir = latLonToDirection(lat, lon);
    const axes = frameAt(dir).multiply(new THREE.Matrix4().makeRotationY(-turn * DEG));
    return { dir, axes, ground, reach, flood, state: 'new', meshes: [], sphere: new THREE.Sphere() };
  });

  function dress(uniforms, open) {
    const make = (vertexShader, fragmentShader, extra) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide, ...extra });
    return {
      look: make(propVertex, propFragment, open ? { defines: { OPEN: 1 } } : {}),
      // What one can see through hardly keeps off the sun
      shadow: open ? null : make(propShadowVertex, 'void main() {}', { colorWrite: false }),
    };
  }
  // Nothing to see, only here to have the shader for open work ready before it's needed
  const scrap = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)));
  scrap.userData = dress(uniformsOf({ axes: new THREE.Matrix4(), flood: [0, 0, 0, 0] }), true);
  scrap.visible = false;
  group.add(scrap);

  function uniformsOf({ axes, flood }) {
    return {
      uK: shared.uK, uSite: { value: new THREE.Matrix3().setFromMatrix4(axes) }, uFlash: { value: 0 }, uNight: { value: 0 },
      uFlood: { value: new THREE.Vector4(...flood) }, uTall: { value: 1 }, uTime: shared.uTime, uFrameIndex: shared.uFrameIndex, uPixel: shared.uPixel, uEye: { value: new THREE.Vector3() },
    };
  }

  function furnish(mark, { position, normal, color, made, uv, solid, open }) {
    const attributes = {
      position: new THREE.BufferAttribute(position, 3), normal: new THREE.BufferAttribute(normal, 3, true),
      aColor: new THREE.BufferAttribute(color, 3, true), aMade: new THREE.BufferAttribute(made, 2), aRun: new THREE.BufferAttribute(uv, 2),
    };
    const box = new THREE.Box3().setFromBufferAttribute(attributes.position);
    box.getBoundingSphere(mark.sphere);
    for (const attribute of Object.values(attributes)) sentOff(attribute);
    mark.uniforms = uniformsOf(mark);
    mark.uniforms.uTall.value = box.max.y;
    for (const index of [solid, open]) {
      if (!index.length) continue;
      const geometry = new THREE.BufferGeometry();
      Object.assign(geometry.attributes, attributes);
      geometry.boundingSphere = mark.sphere; // three wants one, and by then the points are gone
      geometry.setIndex(sentOff(new THREE.BufferAttribute(index, 1)));
      const mesh = new THREE.Mesh(geometry);
      mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = mesh.frustumCulled = mesh.visible = false;
      mesh.userData = { ...dress(mark.uniforms, index === open), sphere: new THREE.Sphere(), on: false, seen: false };
      mesh.material = mesh.userData.look;
      mark.meshes.push(mesh);
      group.add(mesh);
    }
  }
  function strip(mark) {
    for (const mesh of mark.meshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
      mesh.userData.look.dispose();
      mesh.userData.shadow?.dispose();
    }
    mark.meshes = [];
    mark.state = 'new';
  }
  function build(index) {
    if (!worker) {
      worker = new Worker(new URL('./landmark-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        const mark = marks[data.index];
        mark.state = data.error ? 'failed' : 'ready';
        if (data.error) console.warn(`${FAMOUS[data.index].name} failed:`, data.error);
        else furnish(mark, data);
      };
    }
    marks[index].state = 'building';
    worker.postMessage(index);
  }

  const m = new THREE.Matrix4();
  const place = new THREE.Matrix4();
  const at = new THREE.Vector3();
  return {
    group,
    /** Is all there that's close enough? */
    get isReady() { return !lacking; },
    get isSettled() { return !lacking; },

    /** Build what's near some eyes: { dir, altitude } */
    update(eyes, hurry = false) {
      if (count++ % 8 && !hurry) return;
      lacking = 0;
      marks.forEach((mark, index) => {
        let away = Infinity;
        for (const { dir, altitude } of eyes) away = Math.min(away, Math.hypot(mark.dir.angleTo(dir) * R, altitude));
        if (away < mark.reach * 1.2 && mark.state === 'new') build(index);
        else if (away > mark.reach * 1.6 && mark.state === 'ready') strip(mark);
        if (mark.state === 'building' && away < mark.reach) lacking++;
      });
    },

    prepare({ view, k, matrix, frustum, altitude }) {
      const drawn = exaggeration(altitude);
      for (const mark of marks) {
        if (!mark.meshes.length) continue;
        const { dir, axes, sphere, uniforms, meshes, reach } = mark;
        const rise = 1 - smoothstep(Math.hypot(dir.angleTo(view.dir) * R, altitude), reach * SINKS, reach);
        uniforms.uNight.value = 1 - smoothstep(dir.dot(view.sun), -0.12, 0.02);
        place.copy(matrix).multiply(m.makeTranslation(at.copy(dir).multiplyScalar(R + lift(mark.ground / 1000, drawn))))
          .multiply(axes).multiply(m.makeScale(0.001, 0.001 * Math.max(rise, 0.001), 0.001));
        uniforms.uEye.value.set(0, altitude, 0).applyMatrix4(m.copy(place).invert());
        for (const mesh of meshes) {
          const data = mesh.userData;
          data.on = rise > 0;
          mesh.matrixWorld.copy(place);
          bend(at.copy(sphere.center).applyMatrix4(mesh.matrixWorld), k, data.sphere.center);
          data.sphere.radius = (sphere.radius / 1000) * 1.05;
          data.seen = data.on && frustum.intersectsSphere(data.sphere);
          mesh.visible = data.seen;
        }
      }
    },
  };
}
