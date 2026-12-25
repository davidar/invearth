import { worldChunk, skyChunk } from './world.js';

export const fullscreenVertex = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const viewChunk = /* glsl */ `
  uniform mat3 uCamRot;
  uniform vec2 uTan;      // tan of half the field of view
  uniform vec2 uJitter;   // in ndc
  uniform vec2 uResolution;
  uniform float uFrameIndex;
  in vec2 vUv;
  vec3 viewRay(vec2 uv) {
    return normalize(uCamRot * vec3((uv * 2.0 - 1.0 - uJitter) * uTan, -1.0));
  }
  float dither() {
    vec2 p = gl_FragCoord.xy + 5.588238 * mod(uFrameIndex, 64.0);
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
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

const cloudDensityChunk = /* glsl */ `
  // Density of the volumetric deck. The satellite map says where the weather
  // is; the noise says what it looks like up close.
  float remap(float v, float a, float b) { return clamp((v - a) / (b - a), 0.0, 1.0); }

  float cloudDensity(vec3 dir, float h, bool detail, float fine) {
    float y = (h - CLOUD_LO) / (CLOUD_HI - CLOUD_LO);
    if (y <= 0.0 || y >= 1.0) return 0.0;
    float c = textureLod(uCloudMap, cloudUv(dir), 0.0).r;
    if (c < 0.05) return 0.0;
    c = smoothstep(0.05, 0.85, c);
    // Thin weather stays low and flat; thick weather towers
    float top = mix(0.30, 1.0, c);
    float shape = smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(top * 0.55, top, y));
    vec3 q = dir * (R + h);
    vec4 n = textureLod(uNoise, q / 27.0 + vec3(uTime * 0.0004, 0.0, 0.0), 0.0);
    float base = remap(n.r * shape, 1.0 - mix(0.30, 0.88, c), 1.0);
    if (base <= 0.0) return 0.0;
    if (detail) {
      vec3 e = textureLod(uNoise, q / 6.1 - vec3(0.0, uTime * 0.002, 0.0), 0.0).rgb;
      float w = e.g * 0.55 + e.b * 0.45;
      base = remap(base, (1.0 - w) * 0.75 * (1.0 - base * 0.5), 1.0);
      if (fine > 0.0 && base > 0.0 && base < 0.7) {
        vec3 f = textureLod(uNoise, q / 1.55 + vec3(uTime * 0.004, 0.0, 0.0), 0.0).rgb;
        base = remap(base, (1.0 - f.g * 0.5 - f.b * 0.5) * 0.34 * fine, 1.0);
      }
      base = remap(base, 0.02, 0.45);
    } else {
      base = remap(base, 0.10, 0.60);
    }
    return base * mix(0.6, 1.6, c);
  }
`;

/** Volumetric clouds near the camera, half resolution */
export const cloudFragment = /* glsl */ `
  ${worldChunk}
  ${skyChunk}
  ${viewChunk}
  ${cloudDensityChunk}
  uniform sampler2D uGDist;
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

    float tEnd = textureLod(uGDist, vUv, 0.0).r;
    if (tEnd <= 0.0) tEnd = firstHit(shell(rd.y, uAlt, 0.0));

    // The nearest stretch of the ray inside the deck
    vec2 lo = shell(rd.y, uAlt, CLOUD_LO), hi = shell(rd.y, uAlt, CLOUD_HI);
    float r[4] = float[4](lo.x, lo.y, hi.x, hi.y);
    float tA = FAR, tB = FAR;
    if (uAlt > CLOUD_LO && uAlt < CLOUD_HI) tA = 0.0;
    else for (int i = 0; i < 4; i++) if (r[i] > 0.0) tA = min(tA, r[i]);
    for (int i = 0; i < 4; i++) if (r[i] > tA + 1e-3) tB = min(tB, r[i]);
    tB = min(min(tB, tEnd), 340.0);
    if (tA >= tB) return;

    const int STEPS = 52;
    float len = tB - tA;
    float j = dither();
    vec3 light = vec3(0.0);
    float trans = 1.0, dist = 0.0, weight = 0.0, prev = 0.0;

    for (int i = 0; i < STEPS; i++) {
      float u = (float(i) + 1.0) / float(STEPS);
      float w = mix(u, u * u, smoothstep(20.0, 120.0, len));
      float ds = (w - prev) * len;
      float t = tA + (prev + (w - prev) * j) * len;
      prev = w;
      vec3 p = ro + rd * t;
      Place g = locate(p);
      if (g.a > PI) break;
      float d = cloudDensity(g.dir, g.h, t < 90.0, 1.0 - smoothstep(18.0, 45.0, t));
      if (d <= 0.0) continue;
      d *= 1.0 - smoothstep(210.0, 330.0, t);

      float mu = dot(g.dir, uSun);
      vec3 L = toLocal(g, uSun);
      // March a little way to the sun
      float tau = 0.0, hop = 0.35;
      float along = 0.0;
      vec3 sunE = uSun;
      for (int k = 0; k < 5; k++) {
        along += hop;
        vec3 q = g.dir * (R + g.h) + sunE * along;
        float qr = length(q);
        tau += cloudDensity(q / qr, qr - R, false, 0.0) * hop;
        hop *= 1.7;
      }
      const float SIGMA = 4.5;
      tau *= SIGMA;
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
      S += SUN * vec3(0.017, 0.025, 0.038) * dayAmount(mu) * (0.35 + 0.65 * y);
      S += SUN * vec3(0.0022, 0.0036, 0.0064) * (0.4 + 0.6 * y);
      S += vec3(0.7, 0.8, 1.0) * lightning(g.dir) * 26.0 * (1.0 - dayAmount(mu)) * d;

      float a = exp(-d * SIGMA * ds);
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

/** Light everything: ground, sea, cities, weather, air, stars */
export const compositeFragment = /* glsl */ `
  ${worldChunk}
  ${skyChunk}
  ${viewChunk}
  ${cloudDensityChunk}
  uniform sampler2D uGAlbedo;
  uniform sampler2D uGNormal;
  uniform sampler2D uGDist;
  uniform sampler2D uCloudLight;
  uniform sampler2D uCloudDepth;
  uniform sampler2D uMercator;
  uniform sampler2D uMarble;
  uniform sampler2D uNightMap;
  uniform highp sampler2DShadow uShadow0;
  uniform highp sampler2DShadow uShadow1;
  uniform mat4 uShadowMat0;
  uniform mat4 uShadowMat1;
  uniform float uShadowOn;
  uniform vec2 uShadowBias;
  uniform vec3 uNoiseOrigin;   // where the camera is within the wave pattern
  uniform float uHasMercator;
  uniform float uStars;
  out vec4 outColor;           // rgb light, a distance for reprojection

  uniform float uAirDensity;

  // ---- maps ----

  struct Grads { vec2 uv, dx, dy; };

  Grads mapGrads(vec3 d, vec3 ddx, vec3 ddy) {
    Grads g;
    g.uv = equirectUv(d);
    g.dx = equirectUv(ddx) - g.uv;
    g.dy = equirectUv(ddy) - g.uv;
    g.dx.x -= floor(g.dx.x + 0.5);
    g.dy.x -= floor(g.dy.x + 0.5);
    return g;
  }

  float mercY(float sinLat) { return 0.5 + atanh(clamp(sinLat, -0.9975, 0.9975)) / (2.0 * PI); }

  vec3 globeAlbedo(vec3 d, vec3 ddx, vec3 ddy) {
    Grads g = mapGrads(d, ddx, ddy);
    // Longitude races round near the poles; unclamped, the footprint covers the
    // whole map and the pole turns the average colour of the Earth
    vec3 marble = textureGrad(uMarble, g.uv, clamp(g.dx, -0.01, 0.01), clamp(g.dy, -0.01, 0.01)).rgb;
    if (uHasMercator < 0.5) return marble;
    float y = mercY(d.y);
    vec3 sat = textureGrad(uMercator, vec2(g.uv.x, y),
      vec2(g.dx.x, mercY(ddx.y) - y), vec2(g.dy.x, mercY(ddy.y) - y)).rgb;
    return mix(sat, marble, smoothstep(0.945, 0.993, abs(d.y) + 0.02 * (noise3(d * 40.0) - 0.5)));
  }

  // Water, going by colour: dark, and bluer than it is red
  float seaMask(vec3 albedo) {
    return smoothstep(0.004, 0.03, albedo.b - albedo.r) * (1.0 - smoothstep(0.10, 0.25, albedo.g));
  }

  // Flat clouds, for everything too far away to march through
  float cloudCover(vec3 d, float px) {
    float lod = log2(max(px / 4.9, 0.001));
    float c = textureLod(uCloudMap, cloudUv(d), lod).r;
    if (c < 0.03) return 0.0;
    vec3 q = d * R;
    float n = 0.0, amp = 0.5, size = 16.0;
    for (int i = 0; i < 4; i++) {
      float fade = 1.0 - smoothstep(0.2, 0.6, px / size);
      if (fade <= 0.0) break;
      n += amp * (noise3(q / size) - 0.5) * fade;
      amp *= 0.55; size *= 0.45;
    }
    c += n * 1.1 * smoothstep(0.02, 0.35, c);
    return smoothstep(0.14, 0.95, c);
  }

  vec3 flatCloudColor(vec3 d, float cover) {
    float mu = dot(d, uSun);
    vec3 direct = sunTransmittance(mu, 7.0) * (0.25 + 0.75 * max(mu, 0.0));
    vec3 color = SUN / PI * 0.65 * (direct + vec3(0.05, 0.075, 0.11) * dayAmount(mu)
                                    + vec3(0.008, 0.013, 0.023));
    return color + vec3(0.7, 0.8, 1.0) * lightning(d) * 9.0 * cover * (1.0 - dayAmount(mu));
  }

  // How much sun gets through the deck to a point below it
  float cloudShadow(Place g) {
    if (g.h > CLOUD_HI) return 1.0;
    float mu = max(dot(g.dir, uSun), 0.12);
    float d = 0.0;
    for (int i = 0; i < 2; i++) {
      float h = mix(4.6, 6.4, float(i));
      if (h < g.h) continue;
      vec3 q = g.dir * R + uSun * ((h - g.h) / mu);
      d += cloudDensity(normalize(q), h, false, 0.0);
    }
    return mix(0.22, 1.0, exp(-d * 1.6));
  }

  // ---- shadows cast by mountains ----

  float shadowTap(highp sampler2DShadow m, vec3 c, float spread) {
    float a = dither() * 6.2832, s = 0.0;
    vec2 px = spread / vec2(textureSize(m, 0));
    for (int i = 0; i < 4; i++) {
      float an = a + float(i) * 1.5708, r = 0.5 + 0.5 * float(i);
      s += texture(m, vec3(c.xy + vec2(cos(an), sin(an)) * r * px, c.z));
    }
    return s * 0.25;
  }
  float mountainShadow(vec3 p, vec3 n) {
    if (uShadowOn < 0.5) return 1.0;
    vec3 c = (uShadowMat0 * vec4(p + n * uShadowBias.x, 1.0)).xyz;
    vec3 e = abs(c - 0.5);
    if (max(e.x, max(e.y, e.z)) < 0.48) return shadowTap(uShadow0, c, 1.6);
    c = (uShadowMat1 * vec4(p + n * uShadowBias.y, 1.0)).xyz;
    e = abs(c - 0.5);
    float edge = max(e.x, max(e.y, e.z));
    if (edge < 0.5) return mix(shadowTap(uShadow1, c, 1.5), 1.0, smoothstep(0.42, 0.5, edge));
    return 1.0;
  }

  // ---- the sea ----

  // Slope of the swell. Waves smaller than a pixel become roughness instead.
  vec2 swell(vec3 local, float px, out float rough) {
    vec2 s = vec2(0.0);
    rough = 0.0;
    vec3 q = uNoiseOrigin + uFrame * vec3(local.x, 0.0, local.z);
    float size = 1.6, amp = 0.030;
    for (int i = 0; i < 4; i++) {
      float keep = 1.0 - smoothstep(0.04, 0.16, px / size);
      if (keep > 0.0) {
        // Periods divide the 8 km that uNoiseOrigin wraps at
        vec3 v = q / size + uTime * vec3(0.004, 0.007, -0.005) * (1.0 + float(i) * 1.6);
        const float e = 0.006;
        float n0 = textureLod(uNoise, v, 0.0).a;
        s += keep * amp / e * 0.25 * vec2(
          textureLod(uNoise, v + uFrame[0] * e, 0.0).a - n0,
          textureLod(uNoise, v + uFrame[2] * e, 0.0).a - n0);
      }
      rough += (1.0 - keep) * amp * amp * 6.0;
      size *= 0.5; amp *= 0.8;
    }
    return s;
  }

  // What a ray leaving the ground sees, roughly: the far side of the world,
  // or open sky. For reflections.
  vec3 glimpse(Place g, vec3 rd) {
    float uy = max(dot(rd, g.up), 0.03);
    float mu = dot(g.dir, uSun);
    vec3 air = SUN * dayAmount(mu) * vec3(0.012, 0.028, 0.062) * (0.5 + 0.5 / (uy + 0.25));
    air += SUN * vec3(0.0004, 0.0007, 0.0013);
    if (uK < 0.0) return air;
    float t = shell(uy, 0.0, 0.0).y;
    // Rebuild the start point from the place itself
    float th = g.a * R * uK;
    vec2 az = vec2(g.B.z, -g.B.x);
    vec3 start = vec3(az.x * sin(th), 1.0 - cos(th), az.y * sin(th)) / uK;
    Place far = locate(start + rd * t);
    if (far.a > PI) return air;
    float fmu = dot(far.dir, uSun);
    vec3 alb = textureLod(uMarble, equirectUv(far.dir), 3.0).rgb;
    float c = smoothstep(0.14, 0.95, textureLod(uCloudMap, cloudUv(far.dir), 2.0).r);
    alb = mix(alb, vec3(0.65), c);
    vec3 col = SUN / PI * alb * (sunTransmittance(fmu, 0.0) * max(fmu, 0.0) + 0.02 * dayAmount(fmu));
    return col * exp(-0.25 / uy) * 0.8 + air;
  }

  // ---- ground ----

  vec3 cityLights(Place g, float px) {
    float lod = log2(max(px / 4.9, 0.001));
    float l = pow(textureLod(uNightMap, equirectUv(g.dir), lod).r, 2.2);
    if (l < 0.006) return vec3(0.0);
    vec3 lamp = mix(vec3(1.0, 0.50, 0.16), vec3(1.0, 0.82, 0.55), smoothstep(0.1, 0.8, l));
    float glow = max(l - 0.006, 0.0) * 9.0;
    // The map can't resolve streets, so up close scatter lamps by brightness
    float close = 1.0 - smoothstep(0.25, 1.2, px);
    if (close > 0.0) {
      vec3 q = g.dir * R;
      float pts = 0.0, size = 0.5;
      for (int i = 0; i < 3; i++) {
        vec3 c = floor(q / size), f = fract(q / size) - 0.5;
        float r = hash13(c + float(i) * 19.0);
        vec3 o = (vec3(hash13(c + 7.0), hash13(c + 13.0), hash13(c + 29.0)) - 0.5) * 0.6;
        float w = max(0.10, px / size * 0.8);
        float lit = step(1.0 - clamp(l * 3.0 + 0.12, 0.0, 0.85), r);
        pts += lit * exp(-dot(f - o, f - o) / (w * w)) * min(1.0, 0.02 / (w * w * w) * 0.12 + 0.35);
        size *= 0.46;
      }
      float streets = noise3(q / 1.7) * noise3(q / 0.6);
      glow = mix(glow, glow * (0.25 + 2.0 * streets) + pts * (0.8 + 5.0 * l), close);
    }
    return lamp * glow;
  }

  vec3 shadeGround(vec3 albedo, vec3 nE, float water, Place g, vec3 rd, vec3 p, float t, float px) {
    float mu = dot(g.dir, uSun);
    float day = dayAmount(mu);
    vec3 L = toLocal(g, uSun);
    vec3 n = toLocal(g, nE);

    float shadow = mix(1.0, cloudShadow(g), smoothstep(0.0, 0.05, day));
    if (t < 400.0) shadow *= mountainShadow(p, n);
    vec3 direct = sunTransmittance(mu, g.h) * shadow;

    vec3 sky = vec3(0.05, 0.085, 0.14) * day * (0.6 + 0.4 * dot(nE, g.dir));
    vec3 earthshine = vec3(0.012, 0.020, 0.036);
    vec3 color = SUN / PI * albedo * (direct * max(dot(nE, uSun), 0.0) + sky + earthshine);

    if (water > 0.01) {
      float rough;
      vec2 s = swell(p, px, rough);
      vec3 wn = normalize(g.up - vec3(s.x, 0.0, s.y));
      vec3 v = -rd;
      float nv = max(dot(wn, v), 0.02);
      float fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0) * (1.0 - 0.45 * smoothstep(0.0, 0.04, rough));
      vec3 refl = reflect(rd, wn);
      vec3 body = SUN / PI * mix(albedo, vec3(0.003, 0.014, 0.026), 0.35)
                * (direct * max(mu, 0.0) + sky + earthshine);
      vec3 hv = normalize(L + v);
      float a2 = 0.0011 + rough * 0.55;
      float nh = max(dot(wn, hv), 0.0);
      float dd = nh * nh * (a2 - 1.0) + 1.0;
      float spec = a2 / (PI * dd * dd) * 0.25 / max(nv, 0.12);
      float fh = 0.02 + 0.98 * pow(1.0 - max(dot(L, hv), 0.0), 5.0);
      vec3 sea = mix(body, glimpse(g, refl), fres)
               + SUN * direct * min(spec * fh, 14.0) * smoothstep(-0.02, 0.05, mu);
      color = mix(color, sea, water);
    }

    color += cityLights(g, px) * (1.0 - smoothstep(-0.06, 0.10, mu));
    return color;
  }

  // ---- above ----

  vec3 aurora(vec3 rd, float tEnd) {
    const vec3 POLE = vec3(0.0531, 0.9863, 0.1562);   // geomagnetic north
    vec3 sum = vec3(0.0);
    float j = dither();
    for (int i = 0; i < 6; i++) {
      float f = (float(i) + j) / 6.0;
      float h = 95.0 + 190.0 * f * f;
      vec2 r = shell(rd.y, uAlt, h);
      for (int s = 0; s < 2; s++) {
        float t = s == 0 ? r.x : r.y;
        if (t <= 0.0 || t > tEnd) continue;
        Place g = locate(vec3(0.0, uAlt, 0.0) + rd * t);
        if (g.a > PI) continue;
        float m = clamp(dot(g.dir, POLE), -1.0, 1.0);
        if (abs(m) < 0.82) continue;
        float night = 1.0 - smoothstep(-0.22, 0.02, dot(g.dir, uSun));
        if (night <= 0.0) continue;
        vec3 q = g.dir * R;
        float warp = noise3(q / 420.0 + uTime * 0.02) + 0.5 * noise3(q / 150.0 - uTime * 0.03);
        float lat = asin(abs(m)) * 57.2958 + (warp - 0.75) * 9.0;
        // Two thin curtains, folded by the warp
        float c1 = (lat - 66.5) / 0.55, c2 = (lat - 69.0) / 0.8;
        float c = exp(-c1 * c1) + 0.6 * exp(-c2 * c2);
        float rays = 0.06 + 1.5 * pow(noise3(q / 24.0 + vec3(uTime * 0.15, 0.0, 0.0)), 2.0)
                   * (0.4 + 1.2 * noise3(q / 7.0 - uTime * 0.2));
        vec3 tint = mix(vec3(0.10, 1.0, 0.42), vec3(0.62, 0.12, 0.75), smoothstep(0.15, 0.95, f));
        sum += tint * c * rays * night * exp(-2.2 * f) / max(abs(dot(rd, g.up)), 0.18);
      }
    }
    return sum * 0.26;
  }

  vec3 stars(vec3 rdE) {
    vec3 col = vec3(0.0);
    for (int i = 0; i < 2; i++) {
      float k = i == 0 ? 130.0 : 260.0;
      vec3 q = rdE * k, c = floor(q);
      float r = hash13(c + 3.0);
      if (r > 0.982) {
        vec3 o = c + 0.3 + 0.4 * vec3(hash13(c + 1.0), hash13(c + 2.0), hash13(c + 5.0));
        float d = length(cross(normalize(o), rdE)) * k;
        float b = pow((r - 0.982) / 0.018, 8.0) * 2.2 + 0.10;
        col += mix(vec3(1.0, 0.75, 0.55), vec3(0.65, 0.8, 1.0), hash13(c + 9.0)) * b * exp(-d * d * 110.0);
      }
    }
    float off = dot(rdE, normalize(vec3(0.4, 0.48, -0.78))) * 3.6;
    float band = exp(-off * off);
    float dust = noise3(rdE * 5.0) * 0.6 + noise3(rdE * 13.0) * 0.4;
    return (col + vec3(0.010, 0.011, 0.015) * band * dust * dust * 2.0) * uStars;
  }

  vec3 sunDisc(vec3 rd, vec3 L) {
    float c = dot(rd, L);
    float d = acos(clamp(c, -1.0, 1.0));
    float disc = smoothstep(0.0085, 0.0070, d);
    return vec3(1.0, 0.93, 0.82) * (disc * 1600.0 + 5.0 * exp(-d * 60.0) + 0.5 * exp(-d * 11.0));
  }

  // Air over [t0, t1]. mark is the distance of the volumetric cloud, whose
  // light goes in between.
  void march(vec3 rd, float t0, float t1, float warp, bool shafts,
             float mark, vec4 cloud, inout vec3 color) {
    float len = t1 - t0;
    vec3 light = vec3(0.0), trans = vec3(1.0);
    vec3 cLight = vec3(0.0), cTrans = vec3(1.0);
    bool marked = mark <= t0;
    if (len > 0.0) {
      const int STEPS = 9;
      vec3 ro = vec3(0.0, uAlt, 0.0);
      float j = 0.25 + 0.5 * dither();
      Place g0 = locate(ro + rd * (warp < 0.0 ? t1 : t0));
      float c = dot(rd, toLocal(g0, uSun));
      float phaseR = 0.0596831 * (1.0 + c * c);
      float gm = 0.76;
      float phaseM = 0.1193662 * (1.0 - gm * gm) * (1.0 + c * c)
                   / ((2.0 + gm * gm) * pow(1.0 + gm * gm - 2.0 * gm * c, 1.5));
      float prev = 0.0;
      for (int i = 1; i <= STEPS; i++) {
        float u = float(i) / float(STEPS);
        float w = warp > 0.0 ? u * u : (warp < 0.0 ? 1.0 - (1.0 - u) * (1.0 - u) : u);
        float ds = (w - prev) * len;
        float t = t0 + mix(prev, w, j) * len;
        prev = w;
        if (!marked && t > mark) { cLight = light; cTrans = trans; marked = true; }
        Place g = locate(ro + rd * t);
        if (g.a > PI) continue;
        float h = max(g.h, 0.0);
        vec3 sR = uAirDensity * BETA_R * exp(-h / H_R);
        float sM = uAirDensity * BETA_M * exp(-h / H_M);
        vec3 ext = sR + sM * 1.1;
        float mu = dot(g.dir, uSun);
        vec3 sun = sunTransmittance(mu, h);
        float sh = shafts && t < 260.0 && h < CLOUD_LO + 1.0 ? cloudShadow(g) : 1.0;
        vec3 source = SUN * (sun * sh * (sR * phaseR + sM * phaseM)
          + (sR + sM) * (0.035 * mix(sun, vec3(dayAmount(mu)), 0.4) * (0.5 + 0.5 * sh)
                         + vec3(0.0035, 0.0050, 0.0080)));
        vec3 a = exp(-ext * ds);
        light += trans * source * (1.0 - a) / ext;
        trans *= a;
      }
    }
    if (!marked) { cLight = light; cTrans = trans; }
    // behind the cloud, the cloud, in front of it
    color = cLight + cTrans * cloud.rgb + cloud.a * (light - cLight + trans * color);
  }

  void main() {
    vec3 rd = viewRay(vUv);
    vec3 ro = vec3(0.0, uAlt, 0.0);
    ivec2 ip = ivec2(gl_FragCoord.xy);
    float pixel = 2.0 * uTan.y / uResolution.y;

    vec3 Lcam = transpose(uFrame) * uSun;
    float tEnd = texelFetch(uGDist, ip, 0).r;
    vec3 color = vec3(0.0);
    bool hit = false;

    if (tEnd > 0.0) {
      vec3 p = ro + rd * tEnd;
      Place g = locate(p);
      vec4 a = texelFetch(uGAlbedo, ip, 0);
      vec4 n = texelFetch(uGNormal, ip, 0);
      float px = tEnd * pixel / sqrt(max(abs(dot(rd, g.up)), 0.03));
      vec3 albedo = a.rgb * a.rgb;
      // Ease into the globe's imagery so the edge of the terrain doesn't show
      float edge = smoothstep(1300.0, 2200.0, tEnd);
      if (edge > 0.0) {
        float lod = log2(max(px / 9.8, 1.0));
        vec2 uv = equirectUv(g.dir);
        vec3 far = uHasMercator > 0.5 && abs(g.dir.y) < 0.99
          ? textureLod(uMercator, vec2(uv.x, mercY(g.dir.y)), lod).rgb : textureLod(uMarble, uv, lod).rgb;
        albedo = mix(albedo, far, edge);
        n.w = mix(n.w, seaMask(far), edge);
      }
      color = shadeGround(albedo, normalize(n.xyz), n.w, g, rd, p, tEnd, px);
      hit = true;
    } else {
      tEnd = firstHit(shell(rd.y, uAlt, 0.0));
      if (tEnd < FAR) {
        vec3 p = ro + rd * tEnd;
        Place g = locate(p);
        hit = g.a <= PI * 1.00001;
        if (hit) {
          vec3 rx = viewRay(vUv + vec2(1.0 / uResolution.x, 0.0));
          vec3 ry = viewRay(vUv + vec2(0.0, 1.0 / uResolution.y));
          float tx = firstHit(shell(rx.y, uAlt, 0.0)), ty = firstHit(shell(ry.y, uAlt, 0.0));
          vec3 dx = tx < FAR ? locate(ro + rx * tx).dir : g.dir;
          vec3 dy = ty < FAR ? locate(ro + ry * ty).dir : g.dir;
          vec3 albedo = globeAlbedo(g.dir, dx, dy);
          float water = seaMask(albedo);
          float px = tEnd * pixel / sqrt(max(abs(dot(rd, g.up)), 0.03));
          color = shadeGround(albedo, g.dir, water, g, rd, p, tEnd, px);
        }
      }
      if (!hit) tEnd = FAR;
    }

    if (!hit) color = stars(uFrame * rd) + sunDisc(rd, Lcam);

    // Where the ray is in air: k > 0 leaves a void between the roots, k < 0
    // leaves air between them
    vec2 air = shell(rd.y, uAlt, AIR_TOP);
    bool crossesVoid = uK > 0.0 && air.y > 0.0 && air.y < tEnd;
    vec2 deck = shell(rd.y, uAlt, CLOUD_MID);

    float cd[2] = float[2](deck.y, deck.x);
    vec4 flatCloud[2];
    for (int i = 0; i < 2; i++) {
      flatCloud[i] = vec4(0.0);
      float t = cd[i];
      if (t <= 0.0 || t >= tEnd) continue;
      float far = smoothstep(200.0, 320.0, t);
      if (far <= 0.0) continue;
      Place g = locate(ro + rd * t);
      if (g.a > PI) continue;
      float px = t * pixel / sqrt(max(abs(dot(rd, g.up)), 0.04));
      float cover = cloudCover(g.dir, px) * far;
      if (cover > 0.0) flatCloud[i] = vec4(flatCloudColor(g.dir, cover), cover);
    }

    // Half-resolution and dithered: smooth it over a small tent on the way up
    vec2 cpx = 1.0 / vec2(textureSize(uCloudLight, 0));
    vec4 cloud = texture(uCloudLight, vUv) * 0.25;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(i < 2 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0);
      cloud += texture(uCloudLight, vUv + o * cpx * 0.75) * 0.125;
      cloud += texture(uCloudLight, vUv + (i < 2 ? vec2(o.y, 0.0) : vec2(0.0, o.y)) * cpx * 1.2) * 0.0625;
    }
    float cloudDist = texture(uCloudDepth, vUv).r;
    const vec4 CLEAR = vec4(0.0, 0.0, 0.0, 1.0);

    color = mix(color, flatCloud[0].rgb, flatCloud[0].a);
    vec3 lights = aurora(rd, tEnd);
    if (crossesVoid) {
      Place gFar = locate(ro + rd * air.y);
      if (gFar.a < PI) march(rd, air.y, tEnd, -1.0, false, FAR, CLEAR, color);
      // The sun hangs in the hollow, in front of the far side
      if (hit) color += sunDisc(rd, Lcam) * smoothstep(500.0, 2200.0, tEnd) * dayAmount(Lcam.y);
      color += lights;
      color = mix(color, flatCloud[1].rgb, flatCloud[1].a);
      march(rd, 0.0, max(air.x, 0.0), 1.0, true, cloudDist, cloud, color);
    } else {
      color += lights;
      color = mix(color, flatCloud[1].rgb, flatCloud[1].a);
      float t0 = 0.0, t1 = tEnd;
      if (uK < 0.0) {
        t0 = max(air.x, 0.0);
        t1 = min(tEnd, max(air.y, 0.0));
      } else if (!hit && air.x > 0.0) {
        t1 = air.x;
      }
      float warp = uAlt < AIR_TOP && !hit ? 1.0 : 0.0;
      march(rd, t0, t1, warp, true, cloudDist, cloud, color);
    }

    float back = cloud.a < 0.5 ? cloudDist : tEnd;
    outColor = vec4(min(max(color, 0.0), 6.0e3), min(back, FAR));
  }
`;

export const taaFragment = /* glsl */ `
  ${worldChunk}
  ${viewChunk}
  uniform sampler2D uCurrent;
  uniform sampler2D uHistory;
  uniform mat4 uPrevRigid;     // this frame's local -> last frame's local
  uniform mat3 uPrevCamRot;
  uniform float uPrevAlt;
  uniform float uPrevK;
  uniform vec2 uPrevTan;
  uniform float uReset;
  out vec4 outColor;

  // Weigh by brightness so the sun and lamps don't flicker
  vec3 squash(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
  vec3 unsquash(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4); }

  void main() {
    ivec2 ip = ivec2(gl_FragCoord.xy);
    vec4 cur = texelFetch(uCurrent, ip, 0);
    vec3 m1 = vec3(0.0), m2 = vec3(0.0);
    float t = cur.a;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec4 s = texelFetch(uCurrent, clamp(ip + ivec2(x, y), ivec2(0), textureSize(uCurrent, 0) - 1), 0);
      vec3 q = squash(s.rgb);
      m1 += q; m2 += q * q;
      t = min(t, s.a);
    }
    m1 /= 9.0;
    vec3 sd = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
    vec3 now = squash(cur.rgb);

    vec3 rd = viewRay(vUv + uJitter * 0.5);
    vec3 p = vec3(0.0, uAlt, 0.0) + rd * t;
    vec3 q;
    if (uPrevK == uK) {
      q = (uPrevRigid * vec4(p, 1.0)).xyz;
    } else {
      // The world bent since last frame: same place, old curvature
      Place g = locate(p);
      float s = g.a * R, th = s * uPrevK;
      vec2 az = vec2(g.B.z, -g.B.x);
      float o = sin(th) / uPrevK - g.h * sin(th);
      q = vec3(az.x * o, g.h * cos(th) + (1.0 - cos(th)) / uPrevK, az.y * o);
    }
    vec3 v = transpose(uPrevCamRot) * (q - vec3(0.0, uPrevAlt, 0.0));
    vec2 uv = v.xy / (-v.z * uPrevTan) * 0.5 + 0.5;
    bool ok = v.z < 0.0 && all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)));
    vec3 result = now;
    if (ok && uReset < 0.5) {
      // Sharp (Catmull-Rom) history lookup, five taps
      vec2 res = vec2(textureSize(uHistory, 0)), pos = uv * res, c = floor(pos - 0.5) + 0.5, f = pos - c;
      vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
      vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
      vec2 w12 = w1 + w2, p0 = (c - 1.0) / res, p3 = (c + 2.0) / res, p12 = (c + w2 / w12) / res;
      vec4 h = vec4(texture(uHistory, vec2(p12.x, p0.y)).rgb, 1.0) * w12.x * w0.y
             + vec4(texture(uHistory, vec2(p0.x, p12.y)).rgb, 1.0) * w0.x * w12.y
             + vec4(texture(uHistory, p12).rgb, 1.0) * w12.x * w12.y
             + vec4(texture(uHistory, vec2(p3.x, p12.y)).rgb, 1.0) * w3.x * w12.y
             + vec4(texture(uHistory, vec2(p12.x, p3.y)).rgb, 1.0) * w12.x * w3.y;
      vec3 old = squash(max(h.rgb / h.a, 0.0));
      old = clamp(old, m1 - 1.35 * sd - 0.002, m1 + 1.35 * sd + 0.002);
      float moved = length((uv - vUv) * uResolution);
      result = mix(old, now, mix(0.07, 0.16, clamp(moved / 12.0, 0.0, 1.0)));
    }
    outColor = vec4(unsquash(result), 1.0);
  }
`;

export const downsampleFragment = /* glsl */ `
  uniform sampler2D uInput;
  uniform float uFirst;
  in vec2 vUv;
  out vec4 outColor;
  vec3 tap(vec2 o) {
    vec3 c = texture(uInput, vUv + o / vec2(textureSize(uInput, 0))).rgb;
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
  uniform sampler2D uInput;
  uniform sampler2D uBase;
  in vec2 vUv;
  out vec4 outColor;
  void main() {
    vec2 px = 1.0 / vec2(textureSize(uInput, 0));
    vec3 c = texture(uInput, vUv).rgb * 4.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(i < 2 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0);
      c += texture(uInput, vUv + o * px).rgb * 2.0;
      c += texture(uInput, vUv + (i < 2 ? vec2(o.y, 0.0) : vec2(0.0, o.y)) * px).rgb;
    }
    outColor = vec4(mix(texture(uBase, vUv).rgb, c / 16.0, 0.62), 1.0);
  }
`;

/** 1x1: exposure that adapts like an eye, but only part of the way */
export const exposureFragment = /* glsl */ `
  uniform sampler2D uInput;
  uniform sampler2D uPrevious;
  uniform float uRate;
  uniform float uMax;
  out vec4 outColor;
  void main() {
    float sum = 0.0;
    for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) {
      vec2 uv = (vec2(x, y) + 0.5) / 8.0;
      sum += log(dot(textureLod(uInput, uv, 0.0).rgb, vec3(0.2126, 0.7152, 0.0722)) + 0.004);
    }
    float avg = exp(sum / 64.0);
    float want = clamp(0.40 * pow(1.1 / avg, 0.52), 0.18, uMax);
    float old = texelFetch(uPrevious, ivec2(0), 0).r;
    outColor = vec4(old > 0.0 ? mix(old, want, uRate) : want);
  }
`;

export const finalFragment = /* glsl */ `
  uniform sampler2D uInput;
  uniform sampler2D uBloom;
  uniform sampler2D uExposure;
  uniform float uFade;
  uniform float uFrameIndex;
  uniform float uAspect;
  in vec2 vUv;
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

  void main() {
    vec2 px = 1.0 / vec2(textureSize(uInput, 0));
    vec3 c = texture(uInput, vUv).rgb;
    // A little sharpening to undo the softness of temporal filtering
    vec3 a = texture(uInput, vUv + vec2(px.x, 0.0)).rgb, b = texture(uInput, vUv - vec2(px.x, 0.0)).rgb;
    vec3 d = texture(uInput, vUv + vec2(0.0, px.y)).rgb, e = texture(uInput, vUv - vec2(0.0, px.y)).rgb;
    vec3 lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e)));
    c = clamp(c + (c * 4.0 - a - b - d - e) * 0.16, lo, hi);

    c = mix(c, texture(uBloom, vUv).rgb, 0.055);
    c *= texelFetch(uExposure, ivec2(0), 0).r;
    vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
    c *= 1.0 - 0.30 * smoothstep(0.35, 1.15, length(q));
    c = aces(c * 1.65);
    c = mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    float g = rand(gl_FragCoord.xy + mod(uFrameIndex, 97.0) * 17.3) - 0.5;
    c += g * mix(0.022, 0.008, dot(c, vec3(0.333)));
    outColor = vec4(c * uFade, 1.0);
  }
`;
