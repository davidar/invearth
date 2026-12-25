import { bendChunk } from './world.js';

export const propVertex = /* glsl */ `
  ${bendChunk}
  in vec3 aColor;
  in vec2 aMade;
  out vec3 vColor;
  out vec3 vAt;       // metres, from the foot of the tower
  out vec3 vNormal;
  out vec3 vLocal;
  flat out vec2 vMade;
  void main() {
    vColor = aColor;
    vAt = position;
    vNormal = normal;
    vMade = aMade;
    vec3 p = bendPoint((modelMatrix * vec4(position, 1.0)).xyz);
    vLocal = p - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

export const propShadowVertex = /* glsl */ `
  ${bendChunk}
  void main() {
    gl_Position = projectionMatrix * viewMatrix * vec4(bendPoint((modelMatrix * vec4(position, 1.0)).xyz), 1.0);
  }
`;

export const propFragment = /* glsl */ `
  uniform mat3 uSite;       // the lighthouse's axes in the Earth frame
  uniform float uFlash;     // how squarely the beam points at us
  uniform float uNight;
  in vec3 vColor;
  in vec3 vAt;
  in vec3 vNormal;
  in vec3 vLocal;
  flat in vec2 vMade;
  layout(location = 0) out vec4 outAlbedo;
  layout(location = 1) out vec4 outNormal;
  layout(location = 2) out vec4 outDist;

  float hash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  vec3 bump(vec3 n, vec3 p, float h) {
    vec3 dx = dFdx(p), dy = dFdy(p);
    vec3 r1 = cross(dy, n), r2 = cross(n, dx);
    float det = dot(dx, r1);
    vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    return normalize(abs(det) * n - g);
  }
  // 1 on a line every 'size', fading out when lines get thinner than a pixel
  float line(float x, float size, float width) {
    float px = fwidth(x);
    float d = abs(fract(x / size + 0.5) - 0.5) * size;
    return (1.0 - smoothstep(width, width + px * 1.5, d)) * clamp(1.0 - px / size * 2.5, 0.0, 1.0) * min(1.0, 2.0 * width / px);
  }

  void main() {
    vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
    vec3 color = vColor;
    int made = int(vMade.x + 0.5);
    float px = length(fwidth(vAt));
    float fine = 1.0 - smoothstep(0.02, 0.12, px);
    float glow = 0.0, kind = 2.0, relief = 0.0;
    float weather = noise(vAt * vec3(0.9, 0.35, 0.9) + vMade.y * 9.0);
    // Along the wall, whichever way it faces
    float along = abs(n.y) > 0.7 ? vAt.x : dot(vAt.xz, normalize(vec2(-n.z, n.x) + 1e-5));
    if (made == 0 || made == 1) {
      color *= 0.86 + 0.20 * weather;
      // Streaks where the rain runs
      float streak = noise(vec3(vAt.x * 5.0, vAt.y * 0.35, vAt.z * 5.0)) * noise(vec3(vAt.xz * 1.3, 4.0).xzy);
      color *= mix(vec3(1.0), vec3(0.80, 0.74, 0.64), smoothstep(0.35, 0.75, streak) * 0.55);
      if (made == 1) {
        // Dressed blocks. Round the tower they follow the curve.
        bool round_ = length(vAt.xz) < 3.4;
        float around = round_ ? atan(vAt.z, vAt.x) * 2.55 : along;
        float course = floor(vAt.y / 0.46);
        float shift = mod(course, 2.0) * 0.42 + hash(vec3(course)) * 0.2;
        float joints = max(line(vAt.y, 0.46, 0.012), line(around + shift, 0.84, 0.012));
        float block = hash(vec3(course, floor((around + shift) / 0.84 + 0.5), vMade.y));
        color *= 0.93 + 0.13 * block * fine;
        color *= 1.0 - 0.30 * joints;
        relief = -joints * 0.014 + noise(vAt * 7.0) * 0.012 + block * 0.006;
      }
      relief += noise(vAt * 23.0) * 0.003;
      // Splashed and mossy at the foot
      color *= mix(vec3(0.72, 0.73, 0.62), vec3(1.0), smoothstep(-0.1, 0.9, vAt.y + weather * 0.4));
    } else if (made == 2) {
      float ribs = along;
      relief = 0.012 * sin((abs(n.x) > abs(n.z) ? vAt.z : vAt.x) * 41.0);
      color *= 0.80 + 0.35 * weather;
      color = mix(color, vec3(0.24, 0.12, 0.06), smoothstep(0.62, 0.9, noise(vAt * vec3(1.7, 0.6, 1.7) + 7.0)) * 0.45);
    } else if (made == 3) {
      color *= 0.82 + 0.30 * weather;
      color = mix(color, vec3(0.16, 0.07, 0.035), smoothstep(0.66, 0.9, noise(vAt * 5.0)) * 0.5);
    } else if (made == 4) {
      kind = 4.0;
    } else if (made == 5) {
      // The lens: rings of prisms, alight when the lamp comes round
      kind = 4.0;
      float a = atan(vAt.z, vAt.x);
      float panel = abs(fract(a / 0.785398) - 0.5) * 2.0;
      relief = 0.02 * sin(length(vec2(panel * 0.4, (vAt.y - 14.4) * 0.8)) * 60.0);
      color = mix(color, vec3(0.30, 0.25, 0.12), smoothstep(0.93, 0.97, panel));
      glow = uNight * (0.05 + 0.95 * uFlash);
    } else if (made == 6) {
      // Piled lava, no two stones alike
      vec3 q = vAt * vec3(2.6, 3.4, 2.6);
      q += noise(q * 0.5) * 0.8;
      vec3 c = floor(q), f = fract(q) - 0.5;
      float r = hash(c);
      float gap = smoothstep(0.30, 0.52, max(abs(f.x), max(abs(f.y), abs(f.z))));
      color *= 0.55 + 1.3 * r;
      color = mix(color, vec3(0.34, 0.35, 0.28), smoothstep(0.55, 0.8, noise(vAt * 4.0)) * 0.5);   // lichen
      color *= 1.0 - 0.8 * gap * fine;
      relief = (1.0 - gap) * 0.06 + noise(q * 4.0) * 0.015;
    } else if (made == 7) {
      color *= 0.75 + 0.35 * weather + 0.15 * (noise(vAt * 19.0) - 0.5);
      relief = noise(vAt * 31.0) * 0.003;
    } else if (made == 8) {
      // A window with the lamps on: brighter low down, with a hint of curtain
      vec3 warm = vec3(1.0, 0.50, 0.18);
      color = mix(vec3(0.02, 0.024, 0.03), warm * (0.55 + 0.45 * noise(vAt * vec3(9.0, 0.6, 9.0))), uNight);
      glow = uNight * 0.16;
      kind = uNight > 0.5 ? 2.0 : 4.0;
    } else {
      color *= 0.86 + 0.2 * weather;
      relief = noise(vAt * vec3(30.0, 3.0, 30.0)) * 0.004;
    }
    n = normalize(mix(n, bump(n, vAt, relief), fine));
    outAlbedo = vec4(sqrt(clamp(color, 0.0, 1.0)), glow);
    outNormal = vec4(uSite * n, kind);
    outDist = vec4(length(vLocal));
  }
`;
