// GLSL ES 3.00 sources. Kept in one place so the renderer stays readable.

const NOISE = /* glsl */ `
precision highp float;

float hash13(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x),
        mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
        mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

float fbm3(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + 11.7;
    a *= 0.5;
  }
  return s;
}
`;

export const BACKGROUND_VS = /* glsl */ `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.999, 1.0);
}`;

export const BACKGROUND_FS = /* glsl */ `#version 300 es
precision highp float;
${NOISE}
in vec2 vUv;
uniform vec3 uTop;
uniform vec3 uBottom;
uniform float uSeed;
out vec4 fragColor;

void main() {
  vec3 col = mix(uBottom, uTop, pow(vUv.y, 0.85));
  vec2 p = (vUv - 0.5) * vec2(1.6, 1.0);
  float neb = fbm3(vec3(p * 2.2, uSeed));
  float neb2 = fbm3(vec3(p * 4.4 + 3.0, uSeed * 1.7));
  col += vec3(0.12, 0.07, 0.22) * smoothstep(0.45, 0.95, neb) * 0.9;
  col += vec3(0.02, 0.10, 0.18) * smoothstep(0.5, 1.0, neb2) * 0.7;
  // vignette
  float d = length((vUv - 0.5) * vec2(1.1, 1.0));
  col *= 1.0 - smoothstep(0.35, 0.95, d) * 0.55;
  fragColor = vec4(col, 1.0);
}`;

export const PLANET_VS = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPos;
in vec3 aNormal;
in vec3 aColor;
in float aElev;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform mat3 uNormalMat;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out float vElev;

void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(uNormalMat * aNormal);
  vColor = aColor;
  vElev = aElev;
  gl_Position = uProj * uView * world;
}`;

export const PLANET_FS = /* glsl */ `#version 300 es
precision highp float;
${NOISE}
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in float vElev;
uniform vec3 uSunDir;
uniform vec3 uCamPos;
uniform vec3 uSkyColor;
uniform vec3 uCityColor;
uniform float uCityAmount;
uniform float uAmbient;
uniform vec3 uGlowColor;
uniform float uGlowStrength;
uniform float uTime;
uniform float uBump;
out vec4 fragColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float landMask = smoothstep(0.0, 0.03, vElev);

  // Per-pixel surface grain. Vertex colours alone read as smooth plastic when
  // you zoom in, so mottle the albedo and tilt the normal a touch.
  float dLarge = fbm3(vWorld * 7.5 + 3.7);
  float dFine = vnoise(vWorld * 46.0);
  vec3 albedo = vColor * mix(1.0, 0.93 + 0.14 * dLarge, landMask);
  albedo *= mix(1.0, 0.965 + 0.07 * dFine, landMask);

  float b0 = vnoise(vWorld * 18.0);
  vec3 grad = vec3(
    vnoise(vWorld * 18.0 + vec3(0.05, 0.0, 0.0)) - b0,
    vnoise(vWorld * 18.0 + vec3(0.0, 0.05, 0.0)) - b0,
    vnoise(vWorld * 18.0 + vec3(0.0, 0.0, 0.05)) - b0);
  N = normalize(N - grad * (3.5 * landMask * uBump));
  float ndl = dot(N, uSunDir);
  float day = max(ndl, 0.0);
  float terminator = smoothstep(-0.28, 0.35, ndl);

  vec3 sky = uSkyColor * 0.42 + vec3(0.06, 0.075, 0.11);
  vec3 ambient = mix(vec3(0.035, 0.04, 0.05), sky, N.y * 0.5 + 0.5);
  vec3 sun = vec3(1.0, 0.965, 0.9) * day * 1.35;

  vec3 col = albedo * (ambient * uAmbient + sun);

  // soft sheen on grazing slopes
  float sheen = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  col += uSkyColor * sheen * 0.16 * terminator;

  // cities glow on the night side, only on land
  float land = landMask;
  float night = 1.0 - smoothstep(-0.03, 0.03, ndl);
  float region = smoothstep(0.46, 0.78, fbm3(vWorld * 4.5));
  float dots = smoothstep(0.74, 0.95, vnoise(vWorld * 90.0));
  float coast = smoothstep(0.02, 0.18, vElev);
  float lights = land * night * region * dots * coast * uCityAmount;
  col += uCityColor * lights * 1.15;

  // Molten seams: hot cracks between crust plates, brightest along the shore
  // and unaffected by daylight so they still burn on the night side.
  if (uGlowStrength > 0.001) {
    float seams = smoothstep(0.55, 0.95, fbm3(vWorld * 7.5 + vec3(0.0, uTime * 0.01, 0.0)));
    float shore = smoothstep(0.09, 0.0, vElev);
    col += uGlowColor * uGlowStrength * (seams * (0.35 + shore * 1.4));
  }

  fragColor = vec4(col, 1.0);
}`;

export const OCEAN_VS = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPos;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform mat3 uNormalMat;
out vec3 vWorld;
out vec3 vNormal;

void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(uNormalMat * aPos);
  gl_Position = uProj * uView * world;
}`;

export const OCEAN_FS = /* glsl */ `#version 300 es
precision highp float;
${NOISE}
in vec3 vWorld;
in vec3 vNormal;
uniform vec3 uSunDir;
uniform vec3 uCamPos;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSkyColor;
uniform float uAmbient;
uniform float uLava;
uniform float uTime;
out vec4 fragColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float ndl = dot(N, uSunDir);
  float day = max(ndl, 0.0);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);

  if (uLava > 0.5) {
    // Molten ocean: slow crust flow, hot channels, glow that ignores the sun.
    vec3 q = vWorld * 5.5 + vec3(0.0, uTime * 0.012, uTime * 0.006);
    float crust = fbm3(q);
    float channels = smoothstep(0.52, 0.86, fbm3(q * 2.3 + 11.0));
    vec3 molten = mix(uDeep * 2.2, uShallow, 0.35 + 0.65 * crust);
    molten = mix(molten, vec3(1.0, 0.78, 0.32), channels * 0.55);
    molten *= 1.0 + 0.35 * smoothstep(0.2, 0.9, crust);
    vec3 Vv = V;
    molten += uShallow * pow(max(dot(N, Vv), 0.0), 2.0) * 0.25;
    fragColor = vec4(molten, 1.0);
    return;
  }

  vec3 col = mix(uDeep, uShallow, fres * 0.85);
  col *= (0.16 * uAmbient + day * 1.05);
  col += uSkyColor * fres * 0.35;

  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 180.0) * 0.85 * smoothstep(-0.05, 0.25, ndl);
  col += vec3(1.0, 0.94, 0.85) * spec;

  fragColor = vec4(col, 0.95);
}`;

export const CLOUD_VS = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPos;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
out vec3 vWorld;
out vec3 vNormal;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(uModel) * aPos);
  gl_Position = uProj * uView * world;
}`;

export const CLOUD_FS = /* glsl */ `#version 300 es
precision highp float;
${NOISE}
in vec3 vWorld;
in vec3 vNormal;
uniform vec3 uSunDir;
uniform vec3 uCamPos;
uniform vec3 uTint;
uniform float uCover;
uniform float uTime;
uniform float uSeed;
uniform float uBand;
out vec4 fragColor;

void main() {
  vec3 dir = normalize(vWorld);
  // uBand squashes the field along latitude, turning puffy clouds into the
  // long east-west streaks a gas giant actually has.
  vec3 dirS = vec3(dir.x, dir.y * (1.0 + uBand * 6.0), dir.z);
  vec3 q = dirS * 4.6 + vec3(uTime * 0.02 * (1.0 + uBand * 2.0), 0.0, uTime * 0.009) + uSeed;
  float warp = fbm3(q * 1.6);
  float n = fbm3(q + warp * 1.35);
  // banding: fewer clouds directly over the poles
  float band = mix(0.82, 1.0, smoothstep(0.95, 0.35, abs(dir.y)));
  float threshold = 0.42 + (1.0 - uCover) * 0.24;
  float cloud = smoothstep(threshold, threshold + 0.22, n * band);

  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float light = max(dot(N, uSunDir), 0.0);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 2.0);
  vec3 col = uTint * (0.22 + light * 1.25) + uTint * fres * 0.15;

  fragColor = vec4(col, cloud * 0.92);
}`;

export const ATMOSPHERE_VS = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPos;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
out vec3 vWorld;
out vec3 vNormal;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(uModel) * aPos);
  gl_Position = uProj * uView * world;
}`;

export const ATMOSPHERE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
uniform vec3 uSunDir;
uniform vec3 uCamPos;
uniform vec3 uColor;
uniform float uDensity;
out vec4 fragColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float rim = pow(1.0 - abs(dot(N, V)), 3.2);
  float halo = pow(1.0 - abs(dot(N, V)), 1.3) * 0.1;
  float sunFacing = smoothstep(-0.55, 0.8, dot(N, uSunDir));
  float intensity = (rim * 1.15 + halo) * (0.1 + 1.1 * sunFacing) * uDensity;
  fragColor = vec4(uColor * intensity, intensity);
}`;

export const RING_VS = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPos;
in float aRad;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
out float vRad;
out vec3 vWorld;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vRad = aRad;
  gl_Position = uProj * uView * world;
}`;

export const RING_FS = /* glsl */ `#version 300 es
precision highp float;
${NOISE}
in float vRad;
in vec3 vWorld;
uniform vec3 uColor;
uniform vec3 uSunDir;
uniform float uOpacity;
uniform float uSeed;
out vec4 fragColor;

void main() {
  float bands = fbm3(vec3(vRad * 7.0, uSeed, uSeed * 0.7));
  float fine = vnoise(vec3(vRad * 90.0, uSeed * 3.0, 0.0));
  float alpha = smoothstep(0.3, 0.6, bands) * (0.7 + 0.3 * fine);
  // Cassini-style gaps
  alpha *= smoothstep(0.0, 0.06, vRad) * smoothstep(1.0, 0.92, vRad);
  alpha *= 0.35 + 0.65 * smoothstep(0.42, 0.47, vRad);
  float light = 0.55 + 0.45 * abs(dot(normalize(vWorld), uSunDir));
  fragColor = vec4(uColor * light, alpha * uOpacity);
}`;

export const STAR_VS = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPos;
in float aSize;
in float aBright;
uniform mat4 uProj;
uniform mat4 uView;
uniform float uPixelRatio;
out float vBright;
void main() {
  vec4 viewPos = uView * vec4(aPos, 1.0);
  gl_Position = uProj * viewPos;
  gl_PointSize = aSize * uPixelRatio;
  vBright = aBright;
}`;

export const STAR_FS = /* glsl */ `#version 300 es
precision highp float;
in float vBright;
out vec4 fragColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  float core = smoothstep(0.5, 0.0, r);
  fragColor = vec4(vec3(0.85, 0.9, 1.0) * core * vBright, core * vBright);
}`;