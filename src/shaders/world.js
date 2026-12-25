import { EARTH_RADIUS } from '../lib/geo.js';

/**
 * The bendable world.
 *
 * Everything is drawn in a local frame: the origin is the point at sea level
 * below the camera, y is up, x east, z south. The Earth's surface is a sheet
 * tangent to that origin with curvature uK:
 *
 *    -1/R  a sphere curving down and away: the Earth as we know it
 *     0    flat, the whole planet spread out as an azimuthal map
 *    +1/R  a sphere curving up and over: the Earth inside out
 *
 * Distances and directions measured along the ground from the camera never
 * change, only the bend. Any point can be converted to where it is on the real
 * Earth (Place), so sunlight, weather and maps don't care about the curvature.
 */
export const worldChunk = /* glsl */ `
  uniform float uK;       // curvature, 1/km; never exactly 0
  uniform float uAlt;     // camera altitude, km
  uniform mat3 uFrame;    // local -> Earth
  uniform vec3 uSun;      // Earth-frame unit vector to the sun
  uniform float uTime;

  const float PI = 3.14159265;
  const float R = ${EARTH_RADIUS.toFixed(1)};
  const float FAR = 1.0e6;

  struct Place {
    float h;       // altitude
    float a;       // angle round the Earth from below the camera
    vec3 dir;      // Earth-frame unit vector
    vec3 up;       // local-frame up at this place
    vec3 T, B;     // local-frame tangents: away from camera, and sideways
    vec3 Te, Be;   // the same two in the Earth frame
  };

  Place locate(vec3 p) {
    Place g;
    float rho = length(p.xz);
    vec2 az = rho > 1e-6 ? p.xz / rho : vec2(1.0, 0.0);
    float w = 2.0 * p.y - uK * dot(p, p);
    g.h = w / (1.0 + sqrt(max(1.0 - uK * w, 0.0)));
    float th = atan(rho * uK, 1.0 - uK * p.y);
    g.a = (abs(th) < 1e-5 ? rho / (1.0 - uK * p.y) : th / uK) / R;
    float sa = sin(g.a), ca = cos(g.a), st = sin(th), ct = cos(th);
    g.dir = uFrame * vec3(az.x * sa, ca, az.y * sa);
    g.up = vec3(-az.x * st, ct, -az.y * st);
    g.T = vec3(az.x * ct, st, az.y * ct);
    g.B = vec3(-az.y, 0.0, az.x);
    g.Te = uFrame * vec3(az.x * ca, -sa, az.y * ca);
    g.Be = uFrame * g.B;
    return g;
  }

  // Carry an Earth-frame vector at a place into the bent local frame
  vec3 toLocal(Place g, vec3 v) {
    return g.T * dot(v, g.Te) + g.up * dot(v, g.dir) + g.B * dot(v, g.Be);
  }

  // Distances at which a ray crosses the sheet at altitude h, near then far,
  // starting from altitude h0 with upward component uy. (-1, -1) if it misses.
  vec2 shell(float uy, float h0, float h) {
    float b = uy * (1.0 - uK * h0);
    float c = -(h0 - h) * (2.0 - uK * (h0 + h));
    float d = b * b - uK * c;
    if (d < 0.0) return vec2(-1.0);
    float q = b + (b < 0.0 ? -sqrt(d) : sqrt(d));
    float r1 = q / uK;
    float r2 = abs(q) < 1e-9 ? 0.0 : c / q;
    return vec2(min(r1, r2), max(r1, r2));
  }

  float firstHit(vec2 r) { return r.x > 0.0 ? r.x : (r.y > 0.0 ? r.y : FAR); }

  vec2 equirectUv(vec3 d) {
    return vec2(0.5 + atan(-d.z, d.x) / (2.0 * PI), 0.5 + asin(clamp(d.y, -1.0, 1.0)) / PI);
  }

  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x),
          mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x),
          mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

/** Vertex-side bend: q is in the convex local frame */
export const bendChunk = /* glsl */ `
  uniform float uK;
  const float R = ${EARTH_RADIUS.toFixed(1)};
  float sinc(float x) { return abs(x) < 1e-4 ? 1.0 - x * x / 6.0 : sin(x) / x; }
  vec3 bendPoint(vec3 q) {
    float rho2 = dot(q.xz, q.xz), rho = sqrt(rho2), ry = R + q.y;
    float r = sqrt(rho2 + ry * ry);
    float h = (2.0 * R * q.y + q.y * q.y + rho2) / (R + r);
    float s = atan(rho, ry) * R;
    float th = s * uK;
    float o = s * sinc(th) - h * sin(th);
    float y = h * cos(th) + s * sin(0.5 * th) * sinc(0.5 * th);
    return vec3(q.xz * (rho > 1e-6 ? o / rho : 1.0), y).xzy;
  }
`;

/** Sunlight, clouds and air, shared by the cloud pass and the final composite */
export const skyChunk = /* glsl */ `
  uniform sampler2D uCloudMap;
  uniform float uCloudDrift;
  uniform highp sampler3D uNoise;

  const float SUN = 20.0;
  const float AIR_TOP = 60.0;
  const float CLOUD_LO = 3.4;
  const float CLOUD_HI = 9.5;
  const float CLOUD_MID = 6.0;
  const vec3 BETA_R = vec3(5.802e-3, 13.558e-3, 33.1e-3);
  const float BETA_M = 3.0e-3;
  const float H_R = 8.0;
  const float H_M = 1.2;

  // Twilight: the sky stays lit for a while after the sun has gone
  float dayAmount(float mu) { float d = smoothstep(-0.20, 0.12, mu); return d * d; }

  vec3 sunTransmittance(float mu, float h) {
    float m = max(mu, 0.0);
    float airmass = 1.0 / (m + 0.05 * exp(-12.0 * m));
    vec3 depth = BETA_R * H_R * exp(-h / H_R) + BETA_M * 1.1 * H_M * exp(-h / H_M);
    return exp(-depth * airmass) * dayAmount(mu);
  }

  vec2 cloudUv(vec3 dir) {
    vec2 uv = equirectUv(dir);
    return vec2(uv.x + uCloudDrift, uv.y);
  }

  // Lightning: storms flicker, each 200 km cell on its own schedule
  float lightning(vec3 dir) {
    vec3 cell = floor(dir * R / 200.0);
    float slot = floor(uTime * 1.3 + hash13(cell) * 17.0);
    float strike = step(0.965, hash13(cell + slot * 3.7));
    float f = fract(uTime * 1.3 + hash13(cell) * 17.0);
    float flicker = exp(-f * 9.0) * (0.6 + 0.4 * sin(f * 90.0));
    vec3 c = (cell + 0.5 + 0.5 * (vec3(hash13(cell + slot), hash13(cell - slot), 0.5) - 0.5)) * 200.0;
    vec3 q = dir * R - normalize(c) * R;
    return strike * max(flicker, 0.0) * exp(-dot(q, q) / 1800.0);
  }
`;
