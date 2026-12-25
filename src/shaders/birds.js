import { bendChunk, liftChunk } from './world.js';
import { wavesChunk } from './sea.js';

/**
 * Birds fly along paths that are plain functions of time, so any moment can be
 * drawn on its own. Which way they face, how they bank and climb all follow
 * from the path. Metres from the foot of the lighthouse: x east, y above the
 * sea, z south.
 */
export const birdVertex = /* glsl */ `
  ${bendChunk}
  ${liftChunk}
  ${wavesChunk}
  uniform float uTime;
  uniform float uAlt;
  uniform vec2 uAlarm;     // how uneasy they are, and the sum of that over time
  uniform float uGulls;    // gulls, or shearwaters
  in float aSpan;          // along the wing, -1 to 1
  out vec3 vLocal;
  out vec3 vColor;

  float hash(int n) {
    uint h = uint(gl_InstanceID * 61 + n) * 2654435761u;
    h ^= h >> 15; h *= 2246822519u; h ^= h >> 13; h *= 3266489917u; h ^= h >> 16;
    return float(h >> 8) / 16777216.0;
  }

  // Wheeling in the wind that the cliff throws upwards. More of them sit in the
  // scrub, out of sight, until something is wrong. Those then make off over the sea.
  bool sitting() { return gl_InstanceID % 5 > 0; }
  float flown(float t) {   // how far a bird has got with its fright
    float wait = sitting() ? 0.1 + 1.6 * hash(8) * hash(16) : 0.6 * hash(8);
    return smoothstep(0.0, sitting() ? 4.2 : 4.0, uAlarm.y + (t - uTime) * uAlarm.x - wait);
  }
  vec3 gull(float t) {
    float go = flown(t);
    float r = mix(14.0, 46.0, hash(1)) * (1.0 + 0.5 * go);
    float turn = (hash(2) < 0.6 ? 1.0 : -1.0) * mix(8.5, 11.5, hash(3)) / mix(14.0, 46.0, hash(1));
    vec2 c = vec2(mix(-130.0, 170.0, hash(4)), mix(-10.0, 122.0, hash(5)));
    c += 15.0 * vec2(sin(t * 0.13 + 40.0 * hash(6)), sin(t * 0.10 + 40.0 * hash(7)));
    c.y -= go * 40.0 * hash(17);
    float a = 6.2832 * hash(9) + turn * (t + 0.4 * (uAlarm.y + (t - uTime) * uAlarm.x));
    float low = hash(10);
    float h = 85.0 + 34.0 * low * low + 4.0 * sin(t * 0.37 + 30.0 * hash(11)) + go * mix(2.0, 30.0, hash(12));
    vec3 p = vec3(c.x + r * cos(a), h, c.y + r * sin(a));
    if (sitting()) {
      vec3 seat = vec3(mix(-95.0, 120.0, hash(18)), 72.2, mix(-70.0, 34.0, hash(19)));
      p = mix(seat, p, go);
      p.xz += vec2(mix(-3.0, 5.0, hash(20)), mix(3.0, 7.0, hash(21))) * go * max(uAlarm.y + (t - uTime) * uAlarm.x - 2.5, 0.0);
    }
    return p;
  }

  // Streaming along the coast, rising into the wind and sliding down off it
  const float RUN = 2600.0;
  vec3 shearwater(float t) {
    float clump = floor(hash(3) * 13.0) / 13.0 + 0.055 * (hash(4) + hash(5) - 1.0);
    float x = mod(clump * RUN + 13.5 * t, RUN) - 0.5 * RUN;
    float lane = hash(1) * hash(2);
    float a = t * mix(0.62, 0.86, hash(6)) + 40.0 * hash(7);
    float z = 700.0 + 640.0 * lane + 70.0 * sin(x / 260.0 + lane * 3.0) + 11.0 * sin(a);
    float rise = 0.5 + 0.5 * sin(a + 1.3);
    return vec3(x + 5.0 * sin(a * 0.7), 3.2 + 9.0 * rise * rise, z);
  }

  vec3 path(float t) { return uGulls > 0.5 ? gull(t) : shearwater(t); }

  void main() {
    bool gulls = uGulls > 0.5;
    float go = gulls ? flown(uTime) : 0.0;
    const float D = 0.12;
    vec3 a = path(uTime - D), at = path(uTime), b = path(uTime + D);
    vec3 v = (b - a) / (2.0 * D), force = (b - 2.0 * at + a) / (D * D);
    v += vec3(0.01, 0.0, 0.0);
    v.y *= 0.6;     // they climb without standing on their tails

    // Lean into the turn
    vec3 fore = normalize(v);
    vec3 right = normalize(cross(fore, vec3(0.0, 1.0, 0.0)));
    float lean = atan(dot(force, right) * (gulls ? 1.0 : 1.9) / 9.8);
    lean = clamp(lean, -1.15, 1.15);
    vec3 up = cross(right, fore);
    vec3 side = right * cos(lean) - up * sin(lean);
    up = cross(side, fore);

    // Mostly they glide; now and then, or in alarm, they beat
    float rate = gulls ? 2.9 : 4.6;
    float work = smoothstep(gulls ? 0.35 : 0.72, gulls ? 0.75 : 0.90, 0.5 + 0.5 * sin(uTime * (gulls ? 0.43 : 1.1) + 50.0 * hash(13)));
    float fright = gulls ? uAlarm.x * step(0.001, go) : 0.0;
    work = max(work, fright);
    float beat = 6.2832 * (rate * (uTime + 0.35 * uAlarm.y) + hash(14));
    float arm = 0.13 + work * (0.12 + 0.55 * sin(beat));
    float hand = arm - 0.24 + work * (0.10 + 0.50 * sin(beat - 1.0));
    vec3 p = position;
    float s = abs(aSpan);
    if (s > 0.0) {
      const float ELBOW = 0.42;
      vec2 w = s < ELBOW ? s * vec2(cos(arm), sin(arm))
        : ELBOW * vec2(cos(arm), sin(arm)) + (s - ELBOW) * vec2(cos(hand), sin(hand));
      p.x = sign(aSpan) * w.x * 0.5;
      p.y += w.y * 0.5;
    }
    float size = (gulls ? 1.15 : 1.12) * mix(0.9, 1.1, hash(15));
    if (gulls && sitting()) size *= smoothstep(0.0, 0.03, go) * (1.0 - smoothstep(0.0, 4.0, uAlarm.y - 6.0 - 11.0 * hash(22)));
    if (!gulls) size *= 1.0 - smoothstep(0.46, 0.5, abs(at.x) / RUN);

    vec2 arc = fromGround(at.xz * 0.001 - uGround.xy);
    vec3 eye = vec3(0.0, uAlt, 0.0);
    // Never in our face
    size *= smoothstep(0.004, 0.010, length(bendArc(arc, lift(at.y * 0.001)) - eye));
    vec3 q = (side * p.x + up * p.y + fore * p.z) * size;
    vec3 m = bendArc(arc + fromGround(q.xz) * 0.001, lift(at.y * 0.001) + q.y * 0.001);
    vLocal = m - eye;
    vec3 white = vec3(0.72, 0.72, 0.71), grey = vec3(0.40, 0.43, 0.47);
    vColor = gulls ? mix(white, mix(grey, vec3(0.03), smoothstep(0.80, 0.90, s)), smoothstep(0.02, 0.15, s))
                   : mix(vec3(0.050, 0.042, 0.038), vec3(0.10, 0.09, 0.08), 0.5 * s);
    gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
  }
`;

export const birdFragment = /* glsl */ `
  uniform mat3 uFrame;
  in vec3 vLocal;
  in vec3 vColor;
  layout(location = 0) out vec4 outAlbedo;
  layout(location = 1) out vec4 outNormal;
  layout(location = 2) out vec4 outDist;
  void main() {
    vec3 n = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
    if (dot(n, vLocal) > 0.0) n = -n;
    outAlbedo = vec4(sqrt(vColor), 0.0);
    outNormal = vec4(uFrame * n, 5.0);
    outDist = vec4(length(vLocal));
  }
`;
