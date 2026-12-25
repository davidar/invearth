import { worldChunk, skyChunk } from './world.js';

export const fullscreenVertex = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** What we draw into may be larger than what's in use. Look at uv of the part that is */
export const partChunk = /* glsl */ `
  vec4 within(sampler2D image, vec2 uv, vec2 size) {
    return textureLod(image, clamp(uv * size, vec2(0.5), size - 0.5) / vec2(textureSize(image, 0)), 0.0);
  }
`;

export const viewChunk = /* glsl */ `
  ${partChunk}
  uniform mat3 uCamRot;
  uniform vec2 uTan;      // tan of half the field of view
  uniform vec2 uJitter;   // in ndc
  uniform vec2 uResolution;
  uniform vec2 uCloudSize; // the same for clouds, which may be drawn smaller
  uniform float uFrameIndex;
  in vec2 vUv;
  vec3 viewRay(vec2 uv) {
    return normalize(uCamRot * vec3((uv * 2.0 - 1.0 - uJitter) * uTan, -1.0));
  }
  uniform sampler2D uBlue;
  // Blue noise across the screen, golden steps through time
  float dither() {
    return fract(texelFetch(uBlue, ivec2(gl_FragCoord.xy) & 63, 0).r + 0.001953 + 0.6180340 * mod(uFrameIndex, 256.0));
  }
  // Another, which knows nothing of the first
  float dither2() {
    return fract(texelFetch(uBlue, (ivec2(gl_FragCoord.xy) + ivec2(19, 37)) & 63, 0).r + 0.7548777 * mod(uFrameIndex, 256.0));
  }
`;

/** One slice of the tileable cloud noise volume */
export const noiseFragment = /* glsl */ `
  uniform float uSlice;
  in vec2 vUv;
  out vec4 outColor;
  vec3 h33(vec3 p, float n) {
    p = mod(p, n);
    p = fract(p * vec3(0.1031, 0.1030, 0.0973) + 0.137);
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
  float worley(vec3 p, float n) {
    p *= n;
    vec3 i = floor(p), f = p - i;
    float d = 1.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 o = vec3(x, y, z);
      vec3 q = o + h33(i + o, n) - f;
      d = min(d, dot(q, q));
    }
    return 1.0 - clamp(sqrt(d), 0.0, 1.0);
  }
  float perlin(vec3 p, float n) {
    p *= n;
    vec3 i = floor(p), f = p - i;
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    #define G(o) dot(h33(i + o, n) * 2.0 - 1.0, f - o)
    return mix(mix(mix(G(vec3(0,0,0)), G(vec3(1,0,0)), u.x), mix(G(vec3(0,1,0)), G(vec3(1,1,0)), u.x), u.y),
               mix(mix(G(vec3(0,0,1)), G(vec3(1,0,1)), u.x), mix(G(vec3(0,1,1)), G(vec3(1,1,1)), u.x), u.y), u.z);
  }
  void main() {
    vec3 p = vec3(vUv, uSlice);
    float pf = 0.0, a = 0.6;
    for (float n = 4.0; n < 60.0; n *= 2.0) { pf += a * perlin(p, n); a *= 0.5; }
    float per = clamp(pf * 0.9 + 0.5, 0.0, 1.0);
    float w1 = worley(p, 4.0) * 0.625 + worley(p, 8.0) * 0.25 + worley(p, 16.0) * 0.125;
    float w2 = worley(p, 8.0) * 0.625 + worley(p, 16.0) * 0.25 + worley(p, 32.0) * 0.125;
    float pw = clamp((per - (1.0 - w1)) / w1 * 0.5 + 0.5, 0.0, 1.0);
    outColor = vec4(mix(per, pw, 0.6), w1, w2, per);
  }
`;

export const cloudDensityChunk = /* glsl */ `
  uniform sampler2D uNightMap;

  // What the towns below throw up at the clouds: a light with no edges
  vec3 townGlow(vec3 d) {
    vec2 uv = equirectUv(d);
    float l = 0.75 * pow(textureLod(uNightMap, uv, 1.7).r, 2.2) + 0.5 * pow(textureLod(uNightMap, uv, 3.6).r, 2.2);
    return vec3(1.0, 0.61, 0.31) * l * 0.32;
  }

  // Density of the volumetric deck. The satellite map says where the weather
  // is; the noise says what it looks like up close.
  float remap(float v, float a, float b) { return clamp((v - a) / (b - a), 0.0, 1.0); }

  float cloudPixel = 0.0;    // km across, where we're looking
  float cloudHollow = 0.0;   // set by the last look at the details: 1 deep between the billows
  float cloudDensity(vec3 dir, float h, bool detail, float fine, Wind w) {
    float y = (h - CLOUD_LO) / (CLOUD_HI - CLOUD_LO);
    if (y <= 0.0 || y >= 1.0) return 0.0;
    float c = cloudMap(cloudUv(dir), log2(max(cloudPixel / cloudMapPixel(), 1.0)), w);
    if (c < 0.05) return 0.0;
    c = smoothstep(0.05, 0.85, c);
    // Thin weather stays low, thick weather towers. Small clouds rise in domes, the smallest least
    float top = mix(0.30, 1.0, c);
    float shape = smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(top * 0.55, top, y)) * (1.0 - 0.35 * (1.0 - c) * max(y - 0.12, 0.0) / top);
    vec3 q = dir * (R + h);
    vec4 n = textureLod(uNoise, q / 27.0 + vec3(uTime * 0.0004, 0.0, 0.0), log2(max(cloudPixel * 4.7, 1.0)));
    float base = remap(n.r * shape, 1.0 - mix(0.45, 1.0, c), 1.0);
    if (base <= 0.0) return 0.0;
    if (detail) {
      vec3 e = textureLod(uNoise, q / 6.1 - vec3(0.0, uTime * 0.002, 0.0), log2(max(cloudPixel * 21.0, 1.0))).rgb;
      float v = e.g * 0.55 + e.b * 0.45;
      // More so in thin weather, or its clouds would be smooth ovals
      base = remap(base, (1.0 - v) * mix(0.93, 0.62, c) * (1.0 - base * 0.5), 1.0);
      cloudHollow = 1.0 - smoothstep(0.25, 0.75, v);
      if (fine > 0.0 && base > 0.0 && base < 0.7) {
        vec3 f = textureLod(uNoise, q / 1.55 + vec3(uTime * 0.004, 0.0, 0.0), log2(max(cloudPixel * 83.0, 1.0))).rgb;
        v = f.g * 0.5 + f.b * 0.5;
        base = remap(base, (1.0 - v) * 0.34 * fine, 1.0);
        cloudHollow = mix(cloudHollow, 1.0 - smoothstep(0.25, 0.75, v), 0.5 * fine);
      }
      // Crisp: a billow is thick within a few dozen metres of its skin
      base = remap(base, 0.02, 0.24);
    } else {
      base = remap(base, mix(0.33, 0.10, c), mix(0.70, 0.60, c));
    }
    return base * mix(0.6, 1.6, c);
  }
`;

/** Volumetric clouds near the camera, below level 2 at half resolution */
export const cloudFragment = /* glsl */ `
  ${worldChunk}
  ${skyChunk}
  ${viewChunk}
  ${cloudDensityChunk}
  uniform sampler2D uGDist;
  uniform int uSteps;
  layout(location = 0) out vec4 outLight;   // rgb light, a transmittance
  layout(location = 1) out vec4 outDepth;   // mean distance

  float hg(float c, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5));
  }

  void main() {
    outLight = vec4(0.0, 0.0, 0.0, 1.0);
    outDepth = vec4(FAR);
    vec3 rd = viewRay(vUv);
    vec3 ro = vec3(0.0, uAlt, 0.0);

    float tEnd = within(uGDist, vUv, uResolution).r;
    if (tEnd <= 0.0) tEnd = firstHit(shell(rd.y, uAlt, 0.0));

    // The nearest stretch of the ray inside the deck
    vec2 lo = shell(rd.y, uAlt, CLOUD_LO), hi = shell(rd.y, uAlt, CLOUD_HI);
    float r[4] = float[4](lo.x, lo.y, hi.x, hi.y);
    float tA = FAR, tB = FAR;
    if (uAlt > CLOUD_LO && uAlt < CLOUD_HI) tA = 0.0;
    else for (int i = 0; i < 4; i++) if (r[i] > 0.0) tA = min(tA, r[i]);
    for (int i = 0; i < 4; i++) if (r[i] > tA + 1e-3) tB = min(tB, r[i]);
    // Things nearby are cut out of the clouds later on, pixel by pixel
    if (tEnd < NEAR && tEnd < tA) tEnd = firstHit(shell(rd.y, uAlt, 0.0));
    tB = min(min(tB, tEnd), 340.0);
    if (tA >= tB) return;

    float len = tB - tA;
    float j = dither(), early = dither2();
    vec3 light = vec3(0.0);
    float trans = 1.0, dist = 0.0, weight = 0.0, prev = 0.0;

    // Stride through clear air; inside a cloud, go over each stride again in shorter steps. How thick the edge of
    // a cloud comes out depends on where in a stride it falls, so strides never end in the same places twice, or
    // level lines would run through every cloud
    int within = 0;
    float ds = 0.0, from = 0.0;
    for (int i = 0, stride = 0; i < uSteps * 2 && (stride <= uSteps || within > 0); i++) {
      if (within == 0) {
        stride++;
        float u = min((float(stride) - early) / float(uSteps), 1.0);
        float w = mix(u, u * u, smoothstep(20.0, 120.0, len));
        from = tA + prev * len;
        ds = (w - prev) * len;
        prev = w;
      }
      float t = from + ds * (within == 0 ? j : (float(3 - within) + j) / 3.0);
      Place g = locate(ro + rd * t);
      if (g.a > PI) break;
      cloudPixel = t * 2.0 * uTan.y / uCloudSize.y;
      float d = cloudDensity(g.dir, g.h, true, 1.0 - smoothstep(0.25, 0.8, cloudPixel), STILL);
      if (within == 0) {
        if (d > 0.0) within = 3;
        continue;
      }
      within--;
      if (d <= 0.0) continue;
      d *= 1.0 - smoothstep(210.0, 330.0, t);
      float hollow = cloudHollow;

      float mu = dot(g.dir, uSun);
      vec3 L = toLocal(g, uSun);
      // March a little way to the sun
      float tau = 0.0, hop = 0.35;
      float along = 0.0;
      float dusk = 1.0 - smoothstep(-0.12, -0.03, mu); // from here on it's the glow of the day elsewhere
      vec3 sunE = normalize(mix(uSun, dayside(g.dir, mu), dusk));
      for (int k = 0; k < 5; k++) {
        along += hop;
        vec3 q = g.dir * (R + g.h) + sunE * along;
        float qr = length(q);
        tau += cloudDensity(q / qr, qr - R, false, 0.0, STILL) * hop;
        hop *= 1.7;
      }
      const float SIGMA = 4.5;
      tau = tau * SIGMA + hollow * 0.45;
      float c = dot(rd, L);
      // Three octaves of ever softer, ever more isotropic light: the cheap way
      // to make a cloud glow instead of looking like smoke
      float scat = 0.0, ea = 1.0, eb = 1.0, ec = 1.0;
      for (int o = 0; o < 3; o++) {
        scat += eb * exp(-tau * ea) * mix(hg(c, 0.75 * ec), hg(c, -0.25 * ec), 0.4);
        ea *= 0.35; eb *= 0.55; ec *= 0.5;
      }
      float y = clamp((g.h - CLOUD_LO) / (CLOUD_HI - CLOUD_LO), 0.0, 1.0);
      vec3 S = SUN * sunTransmittance(mu, g.h) * scat * 1.55;
      // Shade is violet while the sun is low: ozone takes the green out of what comes from the sky
      S += SUN * mix(vec3(0.0192, 0.0231, 0.0377), vec3(0.017, 0.025, 0.038), smoothstep(0.02, 0.30, mu)) * dayAmount(mu) * (0.35 + 0.65 * y) * (1.15 - 0.65 * hollow);
      S += SUN * vec3(0.0022, 0.0036, 0.0064) * mix(0.4 + 0.6 * y, (0.05 + 0.20 * y) + 1.30 * exp(-tau * 0.34), dusk);
      // Towns light them from below: what hangs down is bright, the folds between are dark
      if (mu < 0.10) S += townGlow(g.dir) * (0.10 + 1.75 * exp(-y * 5.0)) * (1.35 - 1.00 * hollow) * (1.0 - smoothstep(-0.10, 0.10, mu));
      S += vec3(0.7, 0.8, 1.0) * lightning(g.dir, 0.0, STILL) * 2.6 * (1.0 - dayAmount(mu)) * d;

      float a = exp(-d * SIGMA * 3.4 * ds / 3.0);
      light += trans * S * (1.0 - a);
      dist += trans * (1.0 - a) * t;
      weight += trans * (1.0 - a);
      trans *= a;
      if (trans < 0.01) { trans = 0.0; break; }
    }
    outLight = vec4(light, trans);
    outDepth = vec4(weight > 1e-3 ? dist / weight : FAR);
  }
`;

const reprojectChunk = /* glsl */ `
  uniform mat4 uPrevRigid;     // this frame's local -> last frame's local, if the world is whole
  uniform mat4 uPrevConvex;    // the same, before either is bent
  uniform mat3 uPrevCamRot;
  uniform float uPrevAlt;
  uniform float uPrevK;
  uniform vec2 uPrevTan;

  // Where something now at p, t away, was on the screen last frame, and how far away
  bool before(vec3 p, float t, out vec3 was) {
    vec3 q;
    if (uPrevK == uK && abs(abs(uK) * R - 1.0) < 1e-5) {
      q = (uPrevRigid * vec4(p, 1.0)).xyz;
    } else if (t > 1e5) {
      q = p;
    } else {
      // The world bent since last frame: unbend, move, and bend the old way
      Place g = locate(p);
      vec2 az = vec2(g.B.z, -g.B.x);
      float sa = sine(g.a), half_ = sine(0.5 * g.a);
      vec3 c = (uPrevConvex * vec4(vec3(az * (R + g.h) * sa, g.h * cos(g.a) - 2.0 * R * half_ * half_).xzy, 1.0)).xyz;
      float rho = length(c.xz), ry = R + c.y;
      float r = sqrt(rho * rho + ry * ry);
      float h = (2.0 * R * c.y + c.y * c.y + rho * rho) / (R + r);
      float s = atan(rho, ry) * R, th = s * uPrevK;
      float o = sine(th) * (1.0 / uPrevK - h);
      float sh = sine(0.5 * th);
      q = vec3(c.xz * (rho > 1e-6 ? o / rho : 1.0), h * cos(th) + 2.0 * sh * sh / uPrevK).xzy;
    }
    vec3 v = transpose(uPrevCamRot) * (q - vec3(0.0, uPrevAlt, 0.0));
    was = vec3(v.xy / (-v.z * uPrevTan) * 0.5 + 0.5, length(v));
    return v.z < 0.0 && all(greaterThan(was.xy, vec2(0.0))) && all(lessThan(was.xy, vec2(1.0)));
  }
`;

/**
 * Clouds are marched with few, dithered steps. Settle the dither here, over
 * many frames, before anything is lit through them.
 */
export const cloudFilterFragment = /* glsl */ `
  ${worldChunk}
  ${viewChunk}
  ${reprojectChunk}
  uniform sampler2D uLight;
  uniform sampler2D uDepth;
  uniform sampler2D uLightBefore;
  uniform sampler2D uDepthBefore;
  uniform vec2 uCloudSizeBefore;
  const float NONE = 1000.0;   // km; nothing is marched further than this
  uniform float uReset;
  layout(location = 0) out vec4 outLight;
  layout(location = 1) out vec4 outDepth;
  void main() {
    ivec2 ip = ivec2(gl_FragCoord.xy), last = ivec2(uCloudSize) - 1;
    vec4 now = texelFetch(uLight, ip, 0);
    float depth = texelFetch(uDepth, ip, 0).r;
    vec4 m1 = vec4(0.0), m2 = vec4(0.0);
    float t = FAR;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 at = clamp(ip + ivec2(x, y), ivec2(0), last);
      vec4 s = texelFetch(uLight, at, 0);
      m1 += s; m2 += s * s;
      t = min(t, texelFetch(uDepth, at, 0).r);
    }
    m1 /= 9.0;
    vec4 sd = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
    vec3 was;
    if (uReset < 0.5 && before(vec3(0.0, uAlt, 0.0) + viewRay(vUv + uJitter * 0.5) * t, t, was)) {
      vec2 uv = was.xy;
      vec4 slack = 1.7 * sd + vec4(min(vec3(0.004), 0.0001 + 0.04 * m1.rgb), 0.001);   // as below
      vec4 old = clamp(within(uLightBefore, uv, uCloudSizeBefore), m1 - slack, m1 + slack);
      float oldDepth = texelFetch(uDepthBefore, ivec2(uv * uCloudSizeBefore), 0).r;
      const float FRESH = 0.09;
      float wOld = oldDepth < NONE ? (1.0 - old.a) * (1.0 - FRESH) : 0.0, wNow = depth < NONE ? (1.0 - now.a) * FRESH : 0.0;
      if (wOld + wNow > 1e-5) depth = (oldDepth * wOld + depth * wNow) / (wOld + wNow);
      now = mix(old, now, FRESH);
    }
    outLight = now;
    outDepth = vec4(depth < NONE ? depth : t); // give soft edges a distance too
  }
`;

// The distance of nothing at all, as large as a half float will hold
export const neverChunk = /* glsl */ `
  const float NEVER = 6.0e4;
  // Whether a pixel shows something mirrored in water travels in the last bit of its distance
  float note(float d, bool mirrors) { return unpackHalf2x16((packHalf2x16(vec2(d, 0.0)) & 0xfffeu) | uint(mirrors)).x; }
  bool noted(float d) { return (packHalf2x16(vec2(abs(d), 0.0)) & 1u) > 0u; }
`;

export const taaFragment = /* glsl */ `
  ${worldChunk}
  ${neverChunk}
  ${viewChunk}
  ${reprojectChunk}
  uniform sampler2D uCurrent;
  uniform vec3 uChance;        // where water mirrors something: how much neighbours count, how gently what we knew
                               // is corrected, how much less a new frame counts
  uniform sampler2D uHistory;
  uniform sampler2D uBefore;   // the last frame as it was drawn, for how far away things were
  uniform vec2 uSizeBefore;
  uniform float uReset;
  uniform float uFresh;        // the least a new frame counts for: more when many are blended anyway
  out vec4 outColor;           // a: how soft moving has made it

  const float NARROW = 3.1;    // how closely we look: less is calmer and softer
  const float CLOSE = 0.3;     // km. Up to here it matters what was hidden a moment ago

  // Weigh by brightness so the sun and lamps don't flicker
  vec3 squash(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
  vec3 unsquash(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4); }

  void main() {
    ivec2 ip = ivec2(gl_FragCoord.xy);
    vec4 cur = texelFetch(uCurrent, ip, 0);
    vec3 m1 = vec3(0.0), m2 = vec3(0.0), now = vec3(0.0);
    // No pixel was looked at in its very middle this time. What's there we gather from all around:
    // the nearest one alone is all bright or all dark at an edge, and edges would never be still
    vec2 off = uJitter * uResolution * 0.5;
    vec3 wx = vec3(-1.0, 0.0, 1.0) - off.x, wy = vec3(-1.0, 0.0, 1.0) - off.y;
    wx = exp(-NARROW * wx * wx); wy = exp(-NARROW * wy * wy);
    wx /= wx.x + wx.y + wx.z; wy /= wy.x + wy.y + wy.z;
    float t = abs(cur.a);
    bool alive = false;
    float mirrors = 0.0, share = 0.0;    // how many of those around show something mirrored in water, and their part in this one
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec4 s = texelFetch(uCurrent, clamp(ip + ivec2(x, y), ivec2(0), ivec2(uResolution) - 1), 0);
      vec3 q = squash(s.rgb);
      m1 += q; m2 += q * q;
      float w = wx[x + 1] * wy[y + 1], mirrored = float(noted(s.a));
      now += q * w;
      t = min(t, abs(s.a));
      alive = alive || s.a < 0.0;
      mirrors += mirrored;
      share += mirrored * w;
    }
    // An edge belongs to what's in front, and moves with it. But among leaves everything is an edge
    if (t > 0.6 * abs(cur.a) && abs(cur.a) < CLOSE) t = abs(cur.a);
    if (t > 2.0 * R && uK * R > -0.9999) t = abs(cur.a);   // the rim of a half open world: sky next to it stays sky
    if (t > NEVER * 0.99) t = FAR;
    m1 /= 9.0;
    vec3 sd = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
    // Whether a bit of the sea mirrors the land is settled by chance, one ray at a time. Past the nearest waves
    // take longer over it, and ask the neighbours what they have found: more of them the more there is to be
    // found around here, or there'd be a line where that begins
    float chance = 0.0;
    vec3 a1 = m1 * 9.0, a2 = m2;    // of all around here, near and a little further off
    if (uChance.y > 0.0 && t < 30.0) {
      float a = 6.2832 * dither();
      for (int i = 0; i < 8; i++) {
        a += 2.39996;
        vec2 away = vec2(cos(a), 0.6 * sin(a)) * (2.2 + 0.4 * float(i));
        vec4 s = texelFetch(uCurrent, clamp(ip + ivec2(round(away)), ivec2(0), ivec2(uResolution) - 1), 0);
        vec3 q = squash(s.rgb);
        a1 += q; a2 += q * q;
        mirrors += float(noted(s.a));
      }
      chance = min(smoothstep(0.0, 4.5, mirrors) + 2.0 * share, 1.0) * smoothstep(0.02, 0.15, t);
      now = mix(now, m1, uChance.x * chance);
    }
    a1 /= 17.0;

    vec3 rd = viewRay(vUv + uJitter * 0.5);
    vec3 was;
    bool ok = before(vec3(0.0, uAlt, 0.0) + rd * t, t, was);
    vec2 uv = was.xy;
    vec3 result = now;
    float soft = 0.0;
    if (ok && uReset < 0.5) {
      // Sharp (Catmull-Rom) history lookup, five taps
      vec2 res = uSizeBefore, pos = uv * res, c = floor(pos - 0.5) + 0.5, f = pos - c;
      vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
      vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
      vec2 w12 = w1 + w2, p0 = (c - 1.0) / res, p3 = (c + 2.0) / res, p12 = (c + w2 / w12) / res;
      vec4 h = within(uHistory, p12, res), h1 = within(uHistory, vec2(p12.x, p0.y), res), h2 = within(uHistory, vec2(p0.x, p12.y), res);
      vec4 h3 = within(uHistory, vec2(p3.x, p12.y), res), h4 = within(uHistory, vec2(p12.x, p3.y), res);
      float whole = w12.x * w12.y + w12.x * (w0.y + w3.y) + w12.y * (w0.x + w3.x);
      vec3 old = squash(max((h.rgb * w12.x * w12.y + (h1.rgb * w0.y + h4.rgb * w3.y) * w12.x + (h2.rgb * w0.x + h3.rgb * w3.x) * w12.y) / whole, 0.0));
      bool left = min(min(h.a, h1.a), min(h2.a, min(h3.a, h4.a))) < 0.0;    // birds were here
      float moved = length((uv - vUv) * uResolution);
      // Much of what we fly past close by was hidden behind something else a frame ago. Look for the same thing,
      // which is the same distance away, in the four pixels around. If it's in none, make do with the neighbours
      float known = 1.0;
      if (t < CLOSE && moved > 1.5) {
        vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y), hit;
        vec3 sum = vec3(0.0);
        for (int i = 0; i < 4; i++) {
          ivec2 there = clamp(ivec2(c) + ivec2(i & 1, i >> 1), ivec2(0), ivec2(res) - 1);
          float gap = abs(abs(texelFetch(uBefore, there, 0).a) / was.z - 1.0);
          hit[i] = 1.0 - smoothstep(0.03, 0.06, gap) * smoothstep(1.5, 4.5, moved);
          sum += squash(texelFetch(uHistory, there, 0).rgb) * w[i] * hit[i];
        }
        float all = dot(w, hit);
        known = smoothstep(0.0, 0.3, all);
        old = mix(sum / max(all, 1e-3), old, min(min(hit.x, hit.y), min(hit.z, hit.w)));
        now = mix(m1, now, known);
      }
      vec3 slack = 1.35 * sd + min(vec3(0.002), 0.0001 + 0.03 * m1);   // little in the dark, or bright things leave trails
      // If all nine happen to have found the same in the water, that's no reason to forget what we knew,
      // or there'd be black specks all over the sea
      vec3 held = clamp(old, m1 - slack, m1 + slack);
      if (chance > 0.0) {
        // But when a lighthouse's beam sweeps over it, all of it changes at once
        slack = 1.5 * sqrt(max(a2 / 17.0 - a1 * a1, 0.0)) + 0.08 * a1;
        held = mix(held, clamp(old, a1 - slack, a1 + slack), uChance.y * chance);
      }
      old = held;
      // Every lookup between pixels costs some sharpness. Keep count: lean on
      // new frames more, and let the last pass sharpen by as much
      soft = max(h.a, 0.0) + 0.4 * max(dot(f, 1.0 - f), 0.0);   // less than 0, by rounding, would mean birds
      float fresh = max(mix(0.07, 0.16, clamp(moved / 12.0, 0.0, 1.0)), 0.07 + 0.07 * min(soft, 1.0));
      fresh = max(fresh, uFresh) * (1.0 - uChance.z * chance);
      // Birds are gone before we know them. Forget them just as fast, or they'd trail a faint shadow
      if (alive || left) { fresh = 0.75; soft = 0.0; }
      if (left && !alive) now = mix(now, a1, chance);   // what's mirrored takes many to tell
      fresh = mix(1.0, fresh, known);
      soft *= (1.0 - fresh) * (1.0 - 0.15 * chance);
      result = mix(old, now, fresh);
    }
    outColor = vec4(unsquash(result), alive ? -100.0 : soft);    // so much that it shows however little of it is in a lookup
  }
`;

export const downsampleFragment = /* glsl */ `
  ${partChunk}
  uniform sampler2D uInput;
  uniform vec2 uSize;        // of the part that's in use
  uniform float uFirst;
  in vec2 vUv;
  out vec4 outColor;
  vec3 tap(vec2 o) {
    vec3 c = within(uInput, vUv + o / uSize, uSize).rgb;
    return uFirst > 0.5 ? min(c, vec3(400.0)) : c;
  }
  void main() {
    vec3 c = tap(vec2(0.0)) * 4.0;
    c += tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
    c += (tap(vec2(-2.0, 0.0)) + tap(vec2(2.0, 0.0)) + tap(vec2(0.0, -2.0)) + tap(vec2(0.0, 2.0))) * 0.5;
    outColor = vec4(c / 10.0, 1.0);
  }
`;

export const upsampleFragment = /* glsl */ `
  ${partChunk}
  uniform sampler2D uInput;
  uniform vec2 uSize;
  uniform sampler2D uBase;
  in vec2 vUv;
  out vec4 outColor;
  void main() {
    vec3 c = within(uInput, vUv, uSize).rgb * 4.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(i < 2 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0);
      c += within(uInput, vUv + o / uSize, uSize).rgb * 2.0;
      c += within(uInput, vUv + (i < 2 ? vec2(o.y, 0.0) : vec2(0.0, o.y)) / uSize, uSize).rgb;
    }
    outColor = vec4(mix(texelFetch(uBase, ivec2(gl_FragCoord.xy), 0).rgb, c / 16.0, 0.62), 1.0);
  }
`;

/** 1x1: exposure that adapts like an eye, but only part of the way. gba: the picture's average */
export const exposureFragment = /* glsl */ `
  ${partChunk}
  uniform sampler2D uInput;
  uniform vec2 uSize;
  uniform sampler2D uPrevious;
  uniform float uRate;
  uniform float uMax;
  uniform float uShade;     // 1 by day near the ground: where all is in the shade it opens wider
  uniform float uTown;      // whether lights below could be a town's
  uniform sampler2D uNightMap;
  uniform vec2 uHere;       // where we are on it
  uniform float uDusk;      // as the film ends the light goes, but eyes don't follow
  out vec4 outColor;
  void main() {
    float sum = 0.0, busy = 0.0;
    vec3 all = vec3(0.0);
    for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) {
      vec2 uv = (vec2(x, y) + 0.5) / 8.0;
      vec3 color = within(uInput, uv, uSize).rgb / uDusk;
      float light = dot(color, vec3(0.2126, 0.7152, 0.0722));
      all += color / (64.0 * max(light / 3.0, 1.0));   // not too much of the sun
      sum += log(light + 0.004);
      busy += min(light, 1.5) / 64.0;
    }
    float avg = exp(sum / 64.0);
    float want = clamp(0.40 * pow(1.1 / avg, 0.52), 0.18, uMax * mix(1.0, clamp(pow(0.13 / avg, 0.9), 1.0, 7.0), uShade));
    // Street lights keep eyes from opening wide, however dark it is between them
    float town = smoothstep(0.08, 0.45, pow(textureLod(uNightMap, uHere, 1.0).r, 2.2));
    want *= mix(1.0, mix(0.40, 0.33, town), uTown * max(smoothstep(0.05, 0.28, busy), town));
    vec4 old = texelFetch(uPrevious, ivec2(0), 0), now = vec4(want, all);
    outColor = old.r > 0.0 ? mix(old, now, uRate) : now;
  }
`;

/**
 * One of the moments that a frame of video is made of, smeared along its way to the next:
 * sixteen sharp ones would make a comb of whatever rushes past us
 */
export const smearFragment = /* glsl */ `
  ${viewChunk}
  uniform sampler2D uInput;
  uniform sampler2D uCurrent;    // for how far away things are
  uniform float uWeight;
  uniform float uShutter;        // how far it is to the next moment, next to the way from the last one to this
  uniform float uAlt;
  uniform mat4 uPrevRigid;
  uniform mat3 uPrevCamRot;
  uniform float uPrevAlt;
  uniform vec2 uPrevTan;
  out vec4 outColor;

  float far(ivec2 at) { return abs(texelFetch(uCurrent, clamp(at, ivec2(0), ivec2(uResolution) - 1), 0).a); }

  void main() {
    ivec2 ip = ivec2(gl_FragCoord.xy);
    vec4 here = texelFetch(uInput, ip, 0);
    float t = far(ip);
    vec3 ro = vec3(0.0, uAlt, 0.0), rd = viewRay(vUv + uJitter * 0.5);
    // How many pixels something at this place moves, if it's so far away
    #define moves(d, way) { vec3 v = transpose(uPrevCamRot) * ((uPrevRigid * vec4(ro + rd * (d), 1.0)).xyz - vec3(0.0, uPrevAlt, 0.0)); way = v.z < 0.0 ? (vUv - (v.xy / (-v.z * uPrevTan) * 0.5 + 0.5)) * uShutter * uResolution : vec2(0.0); }
    vec2 own, way, close;
    moves(t, own)
    moves(0.003, close)
    // Does anything pass in front of us here? What's near moves most, and all of it the same way
    float near = t;
    vec2 along = close / max(length(close), 1e-4);
    for (int i = 0; i < 14; i++) {
      float o = exp2(float(i / 2) * 0.9) * (i % 2 == 0 ? 1.0 : -1.0), d = far(ip + ivec2(round(along * o)));
      if (d >= near) continue;
      moves(d, way)
      if (length(way) * 0.5 + 0.5 > abs(o)) near = d;
    }
    moves(near, way)
    float span = length(way), n = clamp(ceil(span), 1.0, 40.0), j = dither();
    vec3 sum = vec3(0.0);
    for (float i = 0.0; i < n; i++) {
      float o = (i + j) / n - 0.5;
      ivec2 at = clamp(ivec2(gl_FragCoord.xy + way * o), ivec2(0), ivec2(uResolution) - 1);
      float d = min(far(at), t);
      vec2 its = own;
      if (d < t) moves(d, its)
      // It's here for as long as the nearer of the two takes to get out of the way
      sum += abs(o) * span <= length(its) * 0.5 + 0.5 ? texelFetch(uInput, at, 0).rgb : here.rgb;
    }
    outColor = vec4(sum / n, here.a) * uWeight;
  }
`;

export const finalFragment = /* glsl */ `
  ${viewChunk}
  uniform sampler2D uInput;
  uniform sampler2D uBloom;
  uniform sampler2D uAround;     // much blurred
  uniform vec2 uSize;            // how much of each is in use
  uniform vec2 uBloomSize;
  uniform vec2 uAroundSize;
  uniform sampler2D uExposure;
  uniform float uFade;
  uniform float uDusk;
  uniform float uNight;          // whether eyes that are wide open see no colours
  uniform float uAspect;
  uniform sampler2D uCurrent;    // for how far away things are
  uniform float uShutter;        // for how much of a frame it's open
  uniform float uAlt;
  uniform mat4 uPrevRigid;
  uniform mat3 uTurned;          // the camera as it was last frame, or as it is now if turning isn't to blur anything
  uniform float uPrevAlt;
  uniform vec2 uPrevTan;
  out vec4 outColor;

  vec3 aces(vec3 v) {
    const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
    const mat3 B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
    v = A * v;
    v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
    return clamp(B * v, 0.0, 1.0);
  }
  float rand(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  vec3 tame(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }

  void main() {
    vec4 whole = texelFetch(uExposure, ivec2(0), 0);
    float exposure = whole.r;
    // Sharpen, as far as each spot can bear without ringing (after AMD's RCAS)
    vec2 px = 1.0 / uSize;
    vec4 mid = within(uInput, vUv, uSize);
    vec3 c = tame(mid.rgb * exposure);
    vec3 a = tame(within(uInput, vUv + vec2(px.x, 0.0), uSize).rgb * exposure), b = tame(within(uInput, vUv - vec2(px.x, 0.0), uSize).rgb * exposure);
    vec3 d = tame(within(uInput, vUv + vec2(0.0, px.y), uSize).rgb * exposure), e = tame(within(uInput, vUv - vec2(0.0, px.y), uSize).rgb * exposure);
    vec3 lo = min(min(a, b), min(d, e)), hi = max(max(a, b), max(d, e));
    vec3 room = max(-min(lo, c) / (4.0 * hi + 1e-5), (1.0 - max(hi, c)) / (4.0 * lo - 4.0 - 1e-5));
    float lobe = clamp(max(room.r, max(room.g, room.b)), -0.1875, 0.0) * mix(0.45, 1.0, clamp(mid.a, 0.0, 1.0));
    // Only a touch beyond what's around, or things would have outlines
    c = clamp((c + lobe * (a + b + d + e)) / (1.0 + 4.0 * lobe), max(min(lo, c) - 0.012, 0.0), max(hi, c) + 0.012);

    // What passes us close by is blurred along its way, as on film
    float t = abs(texelFetch(uCurrent, ivec2(vUv * uSize), 0).a);
    vec3 v = transpose(uTurned) * ((uPrevRigid * vec4(vec3(0.0, uAlt, 0.0) + viewRay(vUv + uJitter * 0.5) * t, 1.0)).xyz - vec3(0.0, uPrevAlt, 0.0));
    vec2 way = v.z < 0.0 ? (vUv - (v.xy / (-v.z * uPrevTan) * 0.5 + 0.5)) * uShutter : vec2(0.0);
    float span = length(way * uSize);
    if (span > 1.0) {
      float n = min(ceil(span / 1.6), 12.0), first = span > 19.2 ? rand(gl_FragCoord.xy) : 0.5;
      vec3 sum = vec3(0.0);
      for (float i = 0.0; i < n; i++) sum += tame(within(uInput, vUv + way * ((i + first) / n - 0.5), uSize).rgb * exposure);
      c = mix(c, sum / n, smoothstep(1.0, 2.0, span));
    }
    c = c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4);

    // In a lens some light goes astray: most of it close by, a little of it anywhere
    c = mix(c, within(uBloom, vUv, uBloomSize).rgb * exposure, 0.055) + whole.gba * uDusk * exposure * 0.015;
    // By night, dim things lose their colour and lean towards blue
    float grey = dot(c, vec3(0.15, 0.60, 0.25));
    c = mix(c, grey * vec3(0.66, 0.92, 1.55), 0.50 * uNight * smoothstep(0.8, 1.6, exposure) * (1.0 - smoothstep(0.01, 0.30, grey)));
    // Dodge and burn: eyes adjust to each part of a scene, not to the whole
    float around = dot(within(uAround, vUv, uAroundSize).rgb, vec3(0.2126, 0.7152, 0.0722)) * exposure;
    c *= clamp(pow(max(around, 1e-3) / 0.30, -0.24), 0.5, 1.5);
    vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
    c *= 1.0 - 0.30 * smoothstep(0.35, 1.15, length(q));
    c = aces(c * 1.65);
    c = mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    float g = rand(gl_FragCoord.xy + mod(uFrameIndex, 97.0) * 17.3) - 0.5;
    c += g * mix(0.022, 0.008, dot(c, vec3(0.333)));
    outColor = vec4(c * uFade, 1.0);
  }
`;
