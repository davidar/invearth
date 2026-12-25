import { bendChunk } from './world.js';
import { partChunk } from './passes.js';

// A lamp far off is a point with a glow around it. The brighter it is the further out that
// shows, and the larger its square has to be
const lampChunk = /* glsl */ `
  out vec3 vGlow;
  out float vReach;        // from the middle to the edge, in widths of the lamp
  void shine(vec3 glow, float width) {
    vGlow = glow;
    vReach = clamp(3.2 * log(40.0 * max(glow.r, max(glow.g, glow.b))), 2.7, 16.0);
    gl_PointSize = 2.0 * vReach * width * max(uResolution.y / 1080.0, 0.7);
  }
`;

/** Lights drawn as points: aircraft on their routes, and the lamps of ships */
export const lightVertex = /* glsl */ `
  ${bendChunk}
  uniform mat3 uFrame;
  uniform vec3 uSun;
  uniform float uAlt;
  uniform float uTime;
  ${partChunk}
  uniform vec2 uResolution;
  uniform vec2 uCloudSize;
  uniform float uDusk;
  uniform sampler2D uGDist;
  uniform sampler2D uCloudLight;
  in vec3 aFrom;           // ends of the route, Earth frame
  in vec3 aTo;
  in vec4 aHabit;          // where along it, speed, rhythm, brightness
  ${lampChunk}
  void main() {
    float along = fract(aHabit.x + uTime * aHabit.y);
    float a = acos(clamp(dot(aFrom, aTo), -1.0, 1.0));
    vec3 dir = normalize((sin((1.0 - along) * a) * aFrom + sin(along * a) * aTo) / sin(a));
    float h = 10.7 * smoothstep(0.0, 0.03, along) * (1.0 - smoothstep(0.97, 1.0, along)) + 0.3;
    // Dark enough down there for lights to show?
    float night = 1.0 - smoothstep(-0.10, 0.02, dot(dir, uSun));
    vec3 l = dir * uFrame;                          // into the local frame
    vec2 flat_ = vec2(l.x, l.z);
    float s = atan(length(flat_), l.y) * R;
    vec3 p = bendArc(length(flat_) > 1e-7 ? normalize(flat_) * s : vec2(0.0), h);
    float d = distance(p, vec3(0.0, uAlt, 0.0));
    // Two quick flashes, then dark; and a steady lamp, fainter
    float beat = fract(uTime / aHabit.z + aHabit.x * 71.0) * aHabit.z;
    float flash = exp(-pow((beat - 0.08) / 0.05, 2.0)) + exp(-pow((beat - 0.26) / 0.05, 2.0));
    float glow = uDusk * night * aHabit.w * (0.10 + 1.5 * flash);
    // From further off they'd pass for stars, and there are none in here
    glow *= mix(5.0, 1.0, smoothstep(60.0, 300.0, d)) * (1.0 - smoothstep(80.0, 500.0, d));
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    vec2 uv = gl_Position.xy / gl_Position.w * 0.5 + 0.5;
    float hidden = within(uGDist, uv, uResolution).r;
    if (glow < 0.004 || gl_Position.w <= 0.0 || (hidden > 0.0 && hidden < d * 0.98)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    shine(mix(vec3(1.0, 0.72, 0.62), vec3(1.0, 0.97, 0.92), min(flash, 1.0)) * glow * mix(1.0, within(uCloudLight, uv, uCloudSize).a, step(uAlt, 4.0)), 0.75);
  }
`;
export const shipLightVertex = /* glsl */ `
  uniform float uAlt;
  ${partChunk}
  uniform vec2 uResolution;
  uniform sampler2D uGDist;
  in vec3 aGlow;           // position is already in the bent world
  ${lampChunk}
  void main() {
    float d = distance(position, vec3(0.0, uAlt, 0.0));
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    vec2 uv = gl_Position.xy / gl_Position.w * 0.5 + 0.5;
    float hidden = within(uGDist, uv, uResolution).r;
    if (aGlow.r + aGlow.g <= 0.0 || gl_Position.w <= 0.0 || (hidden > 0.0 && hidden < d * 0.995 - 0.03)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    // Nor may a ship outshine a lighthouse
    shine(aGlow / (1.0 + d * (0.25 + 0.02 * d)), 0.75 * clamp(1.4 / d, 1.0, 4.0));
  }
`;
export const lightFragment = /* glsl */ `
  in vec3 vGlow;
  in float vReach;
  out vec4 outColor;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = length(q), w = r * vReach;
    if (r > 1.0) discard;
    outColor = vec4(vGlow * (exp(-0.6 * w * w) + 0.12 * exp(-w / 3.2) * (1.0 - r * r)), 0.0);
  }
`;
