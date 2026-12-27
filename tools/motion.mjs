// For the short film: how fast the camera turns (deg/s) and climbs through its scale (level/s), and any sudden change of either
import * as THREE from 'three';
import { sampleFilm, DURATION } from '../src/lib/short.js';
import { View } from '../src/lib/view.js';
import { toHollow, hollowBasis } from '../src/lib/geo.js';
let last = null, w0 = 0, v0 = 0; const rows = [], jolts = [];
for (let i = 0; i <= DURATION * 60; i++) {
  const t = i / 60, v = new View(); sampleFilm(t, v);
  const q = t < 10.9 ? v.quaternion().clone() : new THREE.Quaternion().setFromRotationMatrix(hollowBasis(v.dir)).multiply(v.quaternion());
  const p = toHollow(v.dir, v.altitude), close = Math.max(Math.min(v.altitude, 6371), 0.02);
  if (last && !(t >= 10.9 && last.t < 10.9)) {
    const w = q.angleTo(last.q) * 57.3 * 60, s = p.distanceTo(last.p) / close * 60;
    if (i > 2 && last.ok && (Math.abs(w - w0) > 3 || Math.abs(s - v0) > 0.25 * (1 + v0))) jolts.push(`${t.toFixed(2)}: turn ${w0.toFixed(1)}>${w.toFixed(1)} speed ${v0.toFixed(2)}>${s.toFixed(2)}`);
    if (i % 60 === 0) rows.push(`${t}s turn ${w.toFixed(0)} speed ${s.toFixed(2)} alt ${v.altitude.toPrecision(3)} bend ${v.bend.toFixed(2)}`);
    w0 = w; v0 = s; last = { q, p, t, ok: true };
  } else last = { q, p, t, ok: false };
}
console.log(rows.join('\n')); console.log('jolts:', jolts.slice(0, 20).join('\n') || 'none');
