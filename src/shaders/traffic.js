import { bendChunk } from './world.js';
import { partChunk } from './passes.js';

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
  uniform sampler2D uGDist;
  uniform sampler2D uCloudLight;
  in vec3 aFrom;           // ends of the route, Earth frame
  in vec3 aTo;
  in vec4 aHabit;          // where along it, speed, rhythm, brightness
  out vec3 vGlow;
  void main() {
    float along = fract(aHabit.x + uTime * aHabit.y);
    float a = acos(clamp(dot(aFrom, aTo), -1.0, 1.0));
    vec3 dir = normalize((sin((1.0 - along) * a) * aFrom + sin(along * a) * aTo) / sin(a));
    float h = 10.7 * smoothstep(0.0, 0.03, along) * smoothstep(1.0, 0.97, along) + 0.3;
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
    float glow = night * aHabit.w * (0.10 + 1.5 * flash);
    glow *= mix(5.0, 1.0, smoothstep(60.0, 1500.0, d));
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    vec2 uv = gl_Position.xy / gl_Position.w * 0.5 + 0.5;
    float hidden = within(uGDist, uv, uResolution).r;
    if (glow < 0.004 || gl_Position.w <= 0.0 || (hidden > 0.0 && hidden < d * 0.98)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vGlow = mix(vec3(1.0, 0.72, 0.62), vec3(1.0, 0.97, 0.92), min(flash, 1.0)) * glow * mix(1.0, within(uCloudLight, uv, uCloudSize).a, step(uAlt, 4.0));
    gl_PointSize = 4.5 * max(uResolution.y / 1080.0, 0.7);
  }
`;
export const shipLightVertex = /* glsl */ `
  uniform float uAlt;
  ${partChunk}
  uniform vec2 uResolution;
  uniform sampler2D uGDist;
  in vec3 aGlow;           // position is already in the bent world
  out vec3 vGlow;
  void main() {
    float d = distance(position, vec3(0.0, uAlt, 0.0));
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    vec2 uv = gl_Position.xy / gl_Position.w * 0.5 + 0.5;
    float hidden = within(uGDist, uv, uResolution).r;
    if (aGlow.r + aGlow.g <= 0.0 || gl_Position.w <= 0.0 || (hidden > 0.0 && hidden < d * 0.995 - 0.03)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vGlow = aGlow / (1.0 + d * 0.05);
    gl_PointSize = clamp(9.0 / d, 5.0, 26.0) * max(uResolution.y / 1080.0, 0.7);
  }
`;
export const lightFragment = /* glsl */ `
  in vec3 vGlow;
  out vec4 outColor;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(q, q);
    if (r2 > 1.0) discard;
    outColor = vec4(vGlow * exp(-r2 * 5.0) * (1.0 - r2), 0.0);
  }
`;
