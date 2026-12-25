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

  // A graphics card's sin() is good to about 1e-7: poor for angles that small,
  // and a metre is one
  float sine(float x) { return abs(x) < 0.02 ? x - x * x * x / 6.0 : sin(x); }

  Place locate(vec3 p) {
    Place g;
    float rho = length(p.xz);
    vec2 az = rho > 1e-6 ? p.xz / rho : vec2(1.0, 0.0);
    float w = 2.0 * p.y - uK * dot(p, p);
    g.h = w / (1.0 + sqrt(max(1.0 - uK * w, 0.0)));
    float th = atan(rho * uK, 1.0 - uK * p.y);
    g.a = (abs(th) < 1e-5 ? rho / (1.0 - uK * p.y) : th / uK) / R;
    float sa = sine(g.a), ca = cos(g.a), st = sine(th), ct = cos(th);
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
    // hash13() of all eight corners, four at a time
    vec4 x = fract((i.x + vec4(0, 1, 0, 1)) * 0.1031), y = fract((i.y + vec4(0, 0, 1, 1)) * 0.1031), h[2];
    for (int k = 0; k < 2; k++) {
      float z = fract((i.z + float(k)) * 0.1031);
      vec4 d = x * (z + 31.32) + y * (y + 31.32) + z * (x + 31.32);
      h[k] = fract((x + y + 2.0 * d) * (z + d));
    }
    vec4 c = mix(h[0], h[1], f.z);
    return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y);
  }
`;

/**
 * The low-zoom photographs come from another satellite, whose land is far
 * redder than its neighbours'. Fitted by eye and least squares to the rest.
 */
export const toneChunk = /* glsl */ `
  vec3 calm(vec3 c) {
    const mat3 FIT = mat3(0.359, 0.015, 0.055, 0.746, 1.041, 0.130, -0.934, -1.023, 0.050);
    float hue = (c.r + c.g - 2.0 * c.b) / (c.r + c.g + c.b + 1e-3), snow = (1.0 - smoothstep(0.02, 0.09, hue)) * smoothstep(0.35, 0.60, c.b);
    float land = smoothstep(-0.002, 0.012, c.r + c.g - 2.0 * c.b + 0.004) * smoothstep(0.05, 0.22, c.r) * (1.0 - snow);
    vec3 to = max(FIT * c, 0.0);
    to.g = max(to.g, 0.54 * to.r);   // ochre: haze turns anything redder pink
    // It makes violet of grey stone, which it wasn't fitted to
    to = mix(dot(c, vec3(0.30, 0.55, 0.15)) * vec3(0.50, 0.385, 0.285), to, smoothstep(0.08, 0.30, hue));
    to = mix(c, to, land);
    // Salt and snow aren't pink, and no lagoon is quite so emerald
    to.g = max(to.g, 0.94 * min(to.r, to.b));
    float vivid = smoothstep(2.4, 5.0, to.g / max(to.r, 0.004)) * smoothstep(0.02, 0.06, to.g);
    return mix(to, vec3(dot(to, vec3(0.25, 0.60, 0.15))), 0.42 * vivid);
  }
  // No leaf is without red or blue
  vec3 natural(vec3 c) {
    vec3 to = max(c, c.g * vec3(0.46, 0.0, 0.26));
    return to * dot(c, vec3(0.25, 0.65, 0.10)) / max(dot(to, vec3(0.25, 0.65, 0.10)), 1e-5);
  }
`;

/**
 * Land is drawn taller than life from high up: low hills by `uExag`, but high
 * mountains by little more than themselves, or they would turn into needles.
 * The same as lift() in lib/terrain.js.
 */
export const liftChunk = /* glsl */ `
  uniform float uExag;
  const float LIFT_FADE = 1.4;
  float lift(float h) { return h + (uExag - 1.0) * (h > 0.0 ? LIFT_FADE * (1.0 - exp(-h / LIFT_FADE)) : h); }
  float liftSlope(float h) { return 1.0 + (uExag - 1.0) * exp(-max(h, 0.0) / LIFT_FADE); }
`;

/** Vertex-side bend: q is in the convex local frame */
export const bendChunk = /* glsl */ `
  uniform float uK;
  const float R = ${EARTH_RADIUS.toFixed(1)};
  float sinc(float x) { return abs(x) < 0.02 ? 1.0 - x * x / 6.0 : sin(x) / x; }
  vec3 bendPoint(vec3 q) {
    float rho2 = dot(q.xz, q.xz), rho = sqrt(rho2), ry = R + q.y;
    float r = sqrt(rho2 + ry * ry);
    float h = (2.0 * R * q.y + q.y * q.y + rho2) / (R + r);
    float s = atan(rho, ry) * R;
    float th = s * uK;
    float o = sinc(th) * (s - h * th);
    float y = h * cos(th) + 0.5 * s * th * sinc(0.5 * th) * sinc(0.5 * th);
    return vec3(q.xz * (rho > 1e-6 ? o / rho : 1.0), y).xzy;
  }
  // The same for a point some way over the ground from the camera, at a height
  vec3 bendArc(vec2 arc, float h) {
    float s = length(arc), th = s * uK;
    float o = sinc(th) * (s - h * th);
    float y = h * cos(th) + 0.5 * s * th * sinc(0.5 * th) * sinc(0.5 * th);
    return vec3(arc * (s > 1e-7 ? o / s : 1.0), y).xzy;
  }
`;

/** How far on the first of the two pictures of the weather is: see lib/wind.js. Not the same everywhere, or all of it would melt at once */
export const windChunk = /* glsl */ `
  uniform float uStage;
  float stage(vec3 d) { return fract(uStage + 0.35 * sin(dot(d, vec3(3.1, 2.3, -2.7)))); }
`;

/** Sunlight, clouds and air, shared by the cloud pass and the final composite */
export const skyChunk = /* glsl */ `
  ${windChunk}
  uniform sampler2D uWind;
  uniform sampler2D uCloudMap;
  uniform float uCloudDrift;
  uniform highp sampler3D uNoise;

  const float SUN = 20.0;
  const float AIR_TOP = 60.0;
  const float CLOUD_LO = 3.4;
  const float CLOUD_HI = 9.5;
  const float CLOUD_MID = 6.0;
  const float NEAR = 3.0;          // before any cloud
  const vec3 BETA_R = vec3(5.802e-3, 13.558e-3, 33.1e-3);
  const float BETA_M = 3.0e-3;
  const vec3 OZONE = vec3(0.016, 0.044, 0.002);   // all of it, straight down
  const float H_R = 8.0;
  const float H_M = 1.2;

  // Twilight: the sky stays lit for a while after the sun has gone
  float dayAmount(float mu) { float d = smoothstep(-0.20, 0.12, mu); return d * d; }

  vec3 sunTransmittance(float mu, float h) {
    float m = max(mu, 0.0);
    float airmass = 1.0 / (m + 0.05 * exp(-12.0 * m));
    vec3 depth = BETA_R * H_R * exp(-h / H_R) + BETA_M * 1.1 * H_M * exp(-h / H_M);
    // Ozone, high above, takes the green out of a low sun: hence rose and violet
    float slant = (2.0 - smoothstep(-0.12, 0.02, mu)) / (m + 0.088 * exp(-7.0 * m));
    return exp(-depth * airmass - OZONE * slant) * dayAmount(mu);
  }

  // By night it's the day on the far side that lights things, once there is one to
  // see: a place an angle away stands at half that angle above the horizon. Most
  // comes from its near edge, though, so lower down. Before the world has closed,
  // call it the moon
  vec3 dayside(vec3 up, float mu) {
    vec3 side = uSun - up * mu;
    float climb = mix(0.55, 0.22 * acos(clamp(mu, -1.0, 1.0)), smoothstep(0.0, 0.25, uK * R));
    return side * (cos(climb) / max(length(side), 1e-3)) + up * sin(climb);
  }

  // km across a pixel of the cloud map, which is smaller on phones
  float cloudMapPixel() { return 40140.8 / float(textureSize(uCloudMap, 0).x); }
  vec2 cloudUv(vec3 dir) {
    vec2 uv = equirectUv(dir);
    return vec2(uv.x + uCloudDrift, uv.y);
  }

  // Where the wind has the weather from: two pictures of it, and how much of the second we
  // see. Near us the air is still. (Kept in globals, this made the whole shader slower)
  struct Wind { vec4 from; float melt; };
  const Wind STILL = Wind(vec4(0.0), 0.0);
  Wind windAt(vec3 d) {
    return Wind(textureLod(uWind, equirectUv(d), 0.0), smoothstep(0.25, 0.75, abs(2.0 * stage(d) - 1.0)));
  }
  float cloudMap(vec2 uv, float lod, Wind w) {
    float c = w.melt < 1.0 ? textureLod(uCloudMap, uv + w.from.xy, lod).r : 0.0;
    return w.melt > 0.0 ? mix(c, textureLod(uCloudMap, uv + w.from.zw, lod).r, w.melt) : c;
  }

  // Lightning: storms flicker, each 200 km cell on its own schedule. It's inside the
  // cloud: what shows is the cloud around it lit up, in the shape of its own lumps
  float lightning(vec3 dir, float px, Wind w) {
    vec3 at = dir * R, cell = floor(at / 200.0);
    float own = hash13(cell), beat = uTime * 1.3 + own * 17.0;
    float slot = floor(beat), f = fract(beat);
    if (hash13(cell + slot * 3.7) < 0.956) return 0.0;
    vec3 c = normalize(cell + 0.5 + 0.3 * (vec3(hash13(cell + slot), hash13(cell - slot), 0.5) - 0.5));
    vec3 q = at - c * R;
    float r2 = dot(q, q);
    if (r2 > 9000.0) return 0.0;
    // Only great storms have it, not a crowd of fair-weather clouds
    float storm = smoothstep(0.34, 0.48, cloudMap(cloudUv(c), log2(39.2 / cloudMapPixel()), w));
    float lumps = textureLod(uNoise, at / 71.0, log2(max(px * 1.8, 1.0))).g;
    lumps = 0.6 * lumps + 0.4 * textureLod(uNoise, at / 27.0 + lumps * 0.5, log2(max(px * 4.7, 1.0))).g;
    lumps = smoothstep(0.34, 0.66, lumps);
    // Up to four strokes down the same channel
    float strokes = exp(-f * 16.0) + 0.75 * exp(-abs(f - 0.16) * 26.0) + own * exp(-abs(f - 0.29) * 22.0) + 0.5 * exp(-abs(f - 0.47) * 20.0) * step(own, 0.4);
    // Nothing of it crosses into the next cell
    vec3 edge = abs(at / 200.0 - cell - 0.5);
    float whole = 1.0 - smoothstep(0.36, 0.5, max(edge.x, max(edge.y, edge.z)));
    // The small ones around a storm stay dark
    whole *= smoothstep(0.16, 0.42, cloudMap(cloudUv(dir), log2(19.6 / cloudMapPixel()), w));
    return storm * whole * strokes * (0.06 + 0.94 * lumps) * (0.62 * exp(-r2 / 420.0) + 0.26 * exp(-r2 / 2000.0));
  }
`;
