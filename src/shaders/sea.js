import { bendChunk } from './world.js';

/**
 * The sea is a sum of thousands of waves, added up on the GPU by an inverse
 * Fourier transform, in three square patches of different sizes that repeat
 * side by side. Lengths here are metres.
 */
export const PATCHES = [1031, 173, 27.1];
export const WAVE_N = 256;

const complexChunk = /* glsl */ `
  const float PI = 3.14159265;
  const int N = ${WAVE_N};
  vec2 mul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
  vec2 turn(vec2 a) { return vec2(-a.y, a.x); }   // times i
`;

/** Wave heights at this moment, and everything derived from them, as spectra */
export const spectrumFragment = /* glsl */ `
  ${complexChunk}
  uniform highp sampler2DArray uStart;    // amplitudes at t = 0: h0(k), conj h0(-k)
  uniform float uTime;
  uniform vec3 uPatches;
  layout(location = 0) out vec4 out0;
  layout(location = 1) out vec4 out1;
  void main() {
    ivec2 ip = ivec2(gl_FragCoord.xy);
    int patch_ = ip.x / N;
    ivec2 at = ivec2(ip.x % N, ip.y);
    vec4 a = texelFetch(uStart, ivec3(at, patch_), 0);
    vec2 n = vec2(at) - vec2(at.x < N / 2 ? 0 : N, at.y < N / 2 ? 0 : N);
    vec2 k = 2.0 * PI * n / uPatches[patch_];
    float len = max(length(k), 1e-5);
    float w = sqrt(9.81 * len * (1.0 + len * len / 136900.0)) * uTime;   // capillary term
    vec2 e = vec2(cos(w), sin(w));
    vec2 h = mul(a.xy, e) + mul(a.zw, vec2(e.x, -e.y));
    vec2 kn = k / len;
    vec2 ih = turn(h);
    vec2 xz = -h * k.x * kn.y;
    vec2 xx = -h * k.x * kn.x, zz = -h * k.y * kn.y;           // squeeze
    // Two real fields ride in one complex one: A + iB. Where both are the same
    // times a number each, that's one product; written out as a sum, NVIDIA's
    // compiler loses the second
    out0 = vec4(mul(ih, kn), h + turn(xz));                    // sideways drift; height
    out1 = vec4(mul(ih, k), xx + turn(zz));                    // slopes
  }
`;

/** One radix-4 step of the transform, along x or y, four patches abreast */
export const fftFragment = /* glsl */ `
  ${complexChunk}
  uniform highp sampler2D uA;
  uniform highp sampler2D uB;
  uniform int uStride;    // 1, 4, 16, 64
  uniform int uAcross;
  layout(location = 0) out vec4 out0;
  layout(location = 1) out vec4 out1;
  void main() {
    ivec2 ip = ivec2(gl_FragCoord.xy);
    int base = uAcross == 1 ? (ip.x / N) * N : 0;
    int o = uAcross == 1 ? ip.x - base : ip.y;
    int k = o % uStride, q = (o / uStride) % 4;
    int i = (o / (4 * uStride)) * uStride + k;
    vec4 s0 = vec4(0.0), s1 = vec4(0.0);
    for (int m = 0; m < 4; m++) {
      int from = i + m * (N / 4);
      ivec2 at = uAcross == 1 ? ivec2(base + from, ip.y) : ivec2(ip.x, from);
      float a = 2.0 * PI * float(m) * (float(k) / float(4 * uStride) + float(q) * 0.25);
      vec2 w = vec2(cos(a), sin(a));
      vec4 a0 = texelFetch(uA, at, 0), a1 = texelFetch(uB, at, 0);
      s0 += vec4(mul(a0.xy, w), mul(a0.zw, w));
      s1 += vec4(mul(a1.xy, w), mul(a1.zw, w));
    }
    out0 = s0;
    out1 = s1;
  }
`;

/** Unpack into what the sea needs: displacement, slopes, and lingering foam */
export const gatherFragment = /* glsl */ `
  uniform highp sampler2D uA;
  uniform highp sampler2D uB;
  uniform highp sampler2DArray uBefore;
  uniform int uPatch;
  uniform float uDecay;
  uniform float uChop;
  layout(location = 0) out vec4 outShape;   // displacement
  layout(location = 1) out vec4 outSlope;   // slope, its square, foam
  void main() {
    ivec2 ip = ivec2(gl_FragCoord.xy);
    ivec2 at = ip + ivec2(uPatch * ${WAVE_N}, 0);
    vec4 a = texelFetch(uA, at, 0), b = texelFetch(uB, at, 0);
    vec2 squeeze = 1.0 + uChop * b.zw;
    float jacobian = squeeze.x * squeeze.y - uChop * uChop * a.w * a.w;
    vec2 slope = clamp(b.xy / max(squeeze, 0.25), -2.0, 2.0);
    // Where the surface folds over itself it breaks
    float limit = uPatch == 0 ? 0.70 : uPatch == 1 ? 0.50 : 0.30;
    float breaking = clamp((limit - jacobian) * 2.2, 0.0, 1.0);
    float old = texelFetch(uBefore, ivec3(ip, uPatch), 0).a * uDecay;
    outShape = vec4(uChop * a.x, a.z, uChop * a.y, jacobian);
    outSlope = vec4(slope, dot(slope, slope), max(old, breaking));
  }
`;

/** From positions on the ground to positions in each patch */
export const wavesChunk = /* glsl */ `
  uniform vec4 uGround;            // camera on a flat map fixed to the ground: xz in km, and its rotation (cos, sin)
  uniform vec2 uWaveShift[3];      // where the camera is within each patch, 0..1
  const vec3 WAVE_SCALE = vec3(${PATCHES.map((p) => (1000 / p).toFixed(8)).join(', ')});
  // Local arc (east, south, from below the camera) to ground axes, and back
  vec2 toGround(vec2 a) { return vec2(a.x * uGround.z - a.y * uGround.w, a.x * uGround.w + a.y * uGround.z); }
  vec2 fromGround(vec2 g) { return vec2(g.x * uGround.z + g.y * uGround.w, -g.x * uGround.w + g.y * uGround.z); }
`;

/** A disc of sea around the camera, finest underfoot */
export const seaVertex = /* glsl */ `
  ${bendChunk}
  ${wavesChunk}
  uniform highp sampler2DArray uWaveShape;
  uniform vec3 uReach;     // inner radius, growth per ring, outer radius; km
  uniform float uSwell;
  out vec4 vSea;           // sideways drift in ground axes (m), height (m), arc
  out vec3 vLocal;
  void main() {
    float r = position.z < 0.5 ? 0.0 : uReach.x * pow(uReach.y, position.z - 1.0);
    vec2 arc = position.xy * min(r, uReach.z);
    vec2 g = toGround(arc);
    float spacing = max(r * (uReach.y - 1.0), uReach.x * 0.05) * 1000.0;
    vec3 d = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      float lod = log2(max(spacing * WAVE_SCALE[i] * ${(WAVE_N / 1000).toFixed(3)}, 1.0));
      d += textureLod(uWaveShape, vec3(uWaveShift[i] + g * WAVE_SCALE[i], float(i)), lod).xyz;
    }
    d *= uSwell * (1.0 - smoothstep(0.55, 0.95, r / uReach.z));
    vec3 p = bendArc(arc + fromGround(d.xz) * 0.001, d.y * 0.001);
    vSea = vec4(d.xz, d.y, r);
    vLocal = p - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

export const seaFragment = /* glsl */ `
  in vec4 vSea;
  in vec3 vLocal;
  out vec4 outSea;
  void main() { outSea = vec4(vSea.xyz, length(vLocal)); }
`;
