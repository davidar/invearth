import * as THREE from 'three';
import { EARTH_RADIUS, latLonToDirection } from './geo.js';

/**
 * Lighting shared by the globe and the terrain.
 *
 * The air is a real atmosphere (Rayleigh + Mie, exponential falloff) turned
 * inside out: densest at the shell, thinning towards the centre. A ray that
 * looks up leaves the local air, crosses the empty middle of the world, and
 * enters the air again above whatever is on the far side, so we integrate those
 * two stretches separately.
 *
 * Sunlight is a parallel beam travelling along uSunDirection. The place it
 * strikes head-on has noon; the ring where it grazes the ground has sunset.
 */
export const lightingShaderChunk = /* glsl */ `
  uniform vec3 uCameraPosition;
  uniform vec3 uSunDirection;
  uniform float uCloudDrift;
  uniform sampler2D uCloudMap;
  uniform sampler2D uNightMap;

  const float PI = 3.14159265;
  const float R_GROUND = ${EARTH_RADIUS.toFixed(1)};
  const float R_CLOUD = R_GROUND - 7.0;
  const float R_AIR = R_GROUND - 60.0;   // top of the atmosphere
  const vec3 BETA_R = vec3(5.802e-3, 13.558e-3, 33.1e-3);  // per km
  const float BETA_M = 3.0e-3;
  const float H_R = 8.0;
  const float H_M = 1.2;
  const float SUN = 20.0;
  // Artistic licence: real air would hide too much of the land curving up
  const float VIEW_DENSITY = 0.42;

  // ---- geometry ----

  // Distances at which a ray crosses a sphere about the origin; w < 0 = miss
  vec3 hitSphere(vec3 ro, vec3 rd, float radius) {
    float b = dot(ro, rd);
    float r0 = length(ro);
    float disc = b * b - (r0 - radius) * (r0 + radius);
    float s = sqrt(max(disc, 0.0));
    return vec3(-b - s, -b + s, disc);
  }

  vec2 equirectUv(vec3 dir) {
    return vec2(0.5 - atan(dir.x, dir.z) / (2.0 * PI),
                0.5 + asin(clamp(dir.y, -1.0, 1.0)) / PI);
  }

  // Longitude jumps at the date line; take whichever derivative doesn't
  vec2 wrapGrad(vec2 a, vec2 b) {
    return abs(a.x) < abs(b.x) ? a : vec2(b.x, a.y);
  }
  vec4 sampleWrapped(sampler2D tex, vec2 uv) {
    vec2 alt = vec2(fract(uv.x + 0.5), uv.y);
    return textureGrad(tex, uv, wrapGrad(dFdx(uv), dFdx(alt)), wrapGrad(dFdy(uv), dFdy(alt)));
  }

  // ---- noise ----

  float hash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }

  // ---- sunlight ----

  // Twilight: the sky stays lit for a while after the sun has gone
  float dayAmount(float mu) { float d = smoothstep(-0.20, 0.12, mu); return d * d; }

  // Sunlight surviving the trip down to altitude h, where mu = cos(sun zenith)
  vec3 sunTransmittance(float mu, float h) {
    float m = max(mu, 0.0);
    float airmass = 1.0 / (m + 0.05 * exp(-12.0 * m));
    vec3 depth = BETA_R * H_R * exp(-h / H_R) + BETA_M * 1.1 * H_M * exp(-h / H_M);
    return exp(-depth * airmass) * dayAmount(mu);
  }

  // ---- clouds ----

  float cloudCover(vec3 dir, int octaves) {
    vec2 uv = equirectUv(dir);
    uv.x += uCloudDrift;
    float c = sampleWrapped(uCloudMap, uv).r;

    // The map has 5 km pixels: break it up with noise wherever we're close
    // enough to notice, fading each octave out before it can alias
    vec3 q = dir * R_GROUND;
    float px = length(fwidth(q));
    if (c < 0.03) return 0.0;
    float n = 0.0, amp = 0.5, size = 14.0;
    for (int i = 0; i < octaves; i++) {
      float fade = 1.0 - smoothstep(0.15, 0.5, px / size);
      if (fade <= 0.0) break;
      n += amp * (noise(q / size) - 0.5) * fade;
      amp *= 0.55;
      size *= 0.45;
    }
    c += n * 1.1 * smoothstep(0.02, 0.35, c);
    return smoothstep(0.14, 0.95, c);
  }

  vec3 cloudColor(vec3 dir) {
    float mu = dot(dir, uSunDirection);
    vec3 direct = sunTransmittance(mu, 7.0) * (0.25 + 0.75 * max(mu, 0.0));
    vec3 sky = vec3(0.05, 0.075, 0.11) * dayAmount(mu);
    vec3 earthshine = vec3(0.008, 0.013, 0.023);
    return SUN / PI * 0.65 * (direct + sky + earthshine);
  }

  // ---- ground ----

  // albedo: linear; normal: unit, pointing into the world; dir: outward
  vec3 shadeGround(vec3 albedo, vec3 normal, vec3 dir, vec3 rd) {
    float mu = dot(dir, uSunDirection);
    vec3 toSun = -uSunDirection;
    float shadow = 1.0 - 0.7 * cloudCover(dir, 2);

    vec3 direct = sunTransmittance(mu, 0.0) * shadow;
    vec3 sky = vec3(0.05, 0.085, 0.14) * dayAmount(mu);
    // The night side is lit by the whole bright hemisphere hanging over it
    vec3 earthshine = vec3(0.012, 0.020, 0.036);
    vec3 color = SUN / PI * albedo * (direct * max(dot(normal, toSun), 0.0) + sky + earthshine);

    // Sun glint on water, recognised by being dark and bluer than it is red
    float water = smoothstep(0.004, 0.03, albedo.b - albedo.r)
                * (1.0 - smoothstep(0.10, 0.25, albedo.g));
    vec3 h = normalize(toSun - rd);
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(toSun, h), 0.0), 5.0);
    float lobe = pow(max(dot(-dir, h), 0.0), 220.0) * 18.0;
    color += SUN / PI * direct * water * fresnel * lobe * max(mu, 0.0);

    // City lights
    float l = pow(sampleWrapped(uNightMap, equirectUv(dir)).r, 2.2);
    vec3 lamp = mix(vec3(1.0, 0.50, 0.16), vec3(1.0, 0.82, 0.55), smoothstep(0.1, 0.8, l));
    color += lamp * max(l - 0.006, 0.0) * 9.0 * (1.0 - smoothstep(-0.06, 0.10, mu));
    return color;
  }

  // ---- air ----

  // Accumulate scattering over [t0, t1]. warp > 0 packs samples towards t0,
  // warp < 0 towards t1: whichever end is deep in the air.
  void march(vec3 ro, vec3 rd, float t0, float t1, float warp, inout vec3 light, inout vec3 trans) {
    const int STEPS = 8;
    float len = t1 - t0;
    if (len <= 0.0) return;

    float c = dot(rd, -uSunDirection);
    float phaseR = 0.0596831 * (1.0 + c * c);
    float g = 0.76;
    float phaseM = 0.1193662 * (1.0 - g * g) * (1.0 + c * c)
                 / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));

    float prev = 0.0;
    for (int i = 1; i <= STEPS; i++) {
      float u = float(i) / float(STEPS);
      float w = warp > 0.0 ? u * u : (warp < 0.0 ? 1.0 - (1.0 - u) * (1.0 - u) : u);
      float ds = (w - prev) * len;
      vec3 p = ro + rd * (t0 + 0.5 * (w + prev) * len);
      prev = w;

      float r = length(p);
      float h = max(R_GROUND - r, 0.0);
      vec3 sR = VIEW_DENSITY * BETA_R * exp(-h / H_R);
      float sM = VIEW_DENSITY * BETA_M * exp(-h / H_M);
      vec3 ext = sR + sM * 1.1;
      float mu = dot(p, uSunDirection) / r;

      vec3 sun = sunTransmittance(mu, h);
      // Second term stands in for multiple scattering
      vec3 source = SUN * (sun * (sR * phaseR + sM * phaseM)
                         + (sR + sM) * (0.035 * mix(sun, vec3(dayAmount(mu)), 0.4) + vec3(0.0035, 0.0050, 0.0080)));
      vec3 stepT = exp(-ext * ds);
      light += trans * source * (1.0 - stepT) / ext;
      trans *= stepT;
    }
  }

  // Put clouds and air in front of a lit surface at distance tEnd
  vec3 applySky(vec3 color, vec3 rd, float tEnd) {
    vec3 ro = uCameraPosition;
    float camR = length(ro);

    vec3 air = hitSphere(ro, rd, R_AIR);
    vec3 deck = hitSphere(ro, rd, R_CLOUD);
    bool crossesVoid = air.z > 0.0 && air.y > 0.0 && air.y < tEnd;

    // Sampled unconditionally: texture derivatives are undefined in branches
    vec3 dirNear = normalize(ro + rd * deck.x);
    vec3 dirFar = normalize(ro + rd * deck.y);
    float coverNear = cloudCover(dirNear, 5);
    float coverFar = cloudCover(dirFar, 5);

    if (deck.z > 0.0 && deck.y > 0.0 && deck.y < tEnd) {
      color = mix(color, cloudColor(dirFar), coverFar);
    }

    vec3 light = vec3(0.0), trans = vec3(1.0);
    if (crossesVoid) {
      march(ro, rd, air.y, tEnd, -1.0, light, trans);
      color = color * trans + light;
      light = vec3(0.0);
      trans = vec3(1.0);
    }

    bool nearDeck = camR > R_CLOUD && deck.z > 0.0 && deck.x > 0.0 && deck.x < tEnd;
    if (nearDeck) color = mix(color, cloudColor(dirNear), coverNear);

    if (camR > R_AIR) {
      march(ro, rd, 0.0, crossesVoid ? max(air.x, 0.0) : tEnd,
            crossesVoid ? 1.0 : 0.0, light, trans);
    } else if (!crossesVoid) {
      march(ro, rd, 0.0, tEnd, 0.0, light, trans);
    }
    return color * trans + light;
  }
`;

/** End of every fragment shader: exposure, tone curve, sRGB, dither */
export const outputShaderChunk = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
`;

export function createAtmosphere({ cloudMap, nightMap }) {
  const uniforms = {
    uCameraPosition: { value: new THREE.Vector3() },
    uSunDirection: { value: new THREE.Vector3() },
    uCloudDrift: { value: 0.05 }, // clear skies over the opening shot
    uCloudMap: { value: cloudMap },
    uNightMap: { value: nightMap },
  };

  let sunLat = 0;
  let sunLon = 0;

  return {
    uniforms,

    update(camera) {
      uniforms.uCameraPosition.value.copy(camera.position);
    },

    /** Place the point where the sun is overhead */
    setSunPosition(lat, lon) {
      sunLat = lat;
      sunLon = lon;
      latLonToDirection(lat, lon, uniforms.uSunDirection.value);
    },

    /** Let some hours go by: the sun moves west, the clouds move east */
    advance(hours) {
      this.setSunPosition(sunLat, ((sunLon - hours * 15 + 540) % 360) - 180);
      uniforms.uCloudDrift.value = (uniforms.uCloudDrift.value - hours * 0.0008) % 1;
    },

    /** Put the sun where it is right now (good to a degree or so) */
    setSunFromDate(date = new Date()) {
      const yearStart = Date.UTC(date.getUTCFullYear(), 0, 0);
      const day = (date.getTime() - yearStart) / 86400000;
      const b = (2 * Math.PI * (day - 81)) / 364;
      const equationOfTime = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
      const hours = (day % 1) * 24 + equationOfTime / 60;
      const declination = -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365.25);
      this.setSunPosition(declination, ((((12 - hours) * 15 + 540) % 360) + 360) % 360 - 180);
    },
  };
}
