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

// One definition of the cloud field so the shell and the shadow it casts on the
// ground can never drift apart.
// Shadow cast by the ring plane: intersect the sun ray with the plane, ask the
// ring's own banding how opaque it is there, and dim the surface under it.
// A moon between the surface and the sun: distance from the sun ray to the
// moon's centre, with a soft penumbra.
const MOON_SHADE = /* glsl */ `
float moonShadow(vec3 p, vec3 sunDir, vec3 centre, float radius) {
  if (radius < 0.0005) return 1.0;
  vec3 toMoon = centre - p;
  float t = dot(toMoon, sunDir);
  if (t <= 0.0) return 1.0;
  float d = length(toMoon - sunDir * t);
  return smoothstep(radius * 0.85, radius * 1.45, d);
}
`;

const RING_SHADE = /* glsl */ `
float ringShadow(vec3 worldPos, vec3 sunDir, mat3 ringInv, vec3 ring) {
  if (ring.y <= ring.x) return 1.0;
  vec3 p = ringInv * worldPos;
  vec3 s = ringInv * sunDir;
  if (abs(s.y) < 1e-4) return 1.0;
  float t = -p.y / s.y;
  if (t <= 0.0) return 1.0;
  vec3 q = p + s * t;
  float u = (length(q.xz) - ring.x) / (ring.y - ring.x);
  if (u < 0.0 || u > 1.0) return 1.0;
  // Low-frequency banding only: fine stripes alias into moiré on the sphere.
  float bands = 0.5 + 0.5 * sin(u * 7.0 - 0.8);
  float alpha = 0.34 + 0.4 * bands;
  alpha *= 1.0 - 0.9 * exp(-pow((u - 0.62) / 0.06, 2.0));  // Cassini-style gap
  alpha *= smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.94, u);
  return 1.0 - clamp(alpha, 0.0, 1.0) * ring.z * 2.8;
}
`;

const CLOUD_FIELD = /* glsl */ `
float cloudDensity(vec3 dir, float cover, float seed, float t, float band) {
  vec3 dirS = vec3(dir.x, dir.y * (1.0 + band * 6.0), dir.z);
  vec3 q = dirS * 4.6 + vec3(t * 0.02 * (1.0 + band * 2.0), 0.0, t * 0.009) + seed;
  float warp = fbm3(q * 1.6);
  float n = fbm3(q + warp * 1.35);
  float b = mix(0.82, 1.0, smoothstep(0.95, 0.35, abs(dir.y)));
  float threshold = 0.42 + (1.0 - cover) * 0.24;
  return smoothstep(threshold, threshold + 0.22, n * b);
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
out vec3 vObj;

void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vObj = aPos;
  vNormal = normalize(uNormalMat * aNormal);
  vColor = aColor;
  vElev = aElev;
  gl_Position = uProj * uView * world;
}`;

export const PLANET_FS = /* glsl */ `#version 300 es
precision highp float;
${NOISE}
${CLOUD_FIELD}
${RING_SHADE}
${MOON_SHADE}
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in float vElev;
in vec3 vObj;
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
uniform float uGas;
uniform vec3 uSpotColor;
uniform mat3 uCloudRel;
uniform vec3 uSunCloud;
uniform float uCloudCover;
uniform float uCloudSeed;
uniform float uCloudBand;
uniform float uShadow;
uniform mat3 uRingInv;
uniform vec3 uRing;
uniform float uRingOn;
uniform vec3 uMoons[3];
uniform float uMoonRad[3];
uniform float uDim;
uniform float uEclipse;
uniform vec3 uShineDir;
uniform vec3 uShineColor;
uniform float uShine;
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
  // Cloud shadow: look up the cloud deck along the sun ray and darken the
  // ground it covers. Only the direct sun term is affected.
  float shadow = 1.0;
  if (uShadow > 0.001) {
    vec3 cdir = normalize(uCloudRel * normalize(vObj));
    vec3 towardSun = normalize(uSunCloud);
    float cov = cloudDensity(normalize(cdir + towardSun * 0.06), uCloudCover, uCloudSeed, uTime, uCloudBand);
    shadow = 1.0 - cov * uShadow;
  }
  if (uRingOn > 0.5) shadow *= ringShadow(vWorld, uSunDir, uRingInv, uRing);
  for (int mi = 0; mi < 3; mi++) {
    shadow *= moonShadow(vWorld, uSunDir, uMoons[mi], uMoonRad[mi]);
  }
  // Total lunar eclipse: the only sunlight reaching the moon has been
  // filtered through the planet's atmosphere, which scatters the blue out
  // and leaves copper red. Airless worlds get no red — just darkness.
  vec3 sunTint = mix(vec3(1.0, 0.965, 0.9), vec3(1.0, 0.32, 0.15), uEclipse);
  vec3 sun = sunTint * day * 1.35 * shadow * uDim;

  // In the umbra there is no local sky to scatter blue fill: the ambient
  // term collapses with the direct light so the refracted copper reads.
  float fill = mix(1.0, uDim, uEclipse);
  vec3 col = albedo * (ambient * uAmbient * fill + sun);

  // Planetshine: a moon's dark side is lit by the world it circles, so the
  // limb facing the planet picks up a dim bounce instead of going dead black.
  if (uShine > 0.001) {
    float facing = max(dot(N, uShineDir), 0.0);
    col += albedo * uShineColor * (facing * facing * uShine) * uDim;
  }

  // Total eclipse: the umbra is not black. Sunlight grazing the planet's limb
  // is refracted through its atmosphere and bent into the shadow cone, so the
  // moon glows copper from the planet's direction — a ring of every sunrise
  // and sunset on the world at once. Airless worlds set uEclipse to 0.
  if (uEclipse > 0.001) {
    float ringFacing = max(dot(N, uShineDir), 0.0);
    col += albedo * vec3(1.0, 0.33, 0.16) * (0.3 + 0.7 * ringFacing) * uEclipse * 0.85;
  }

  // Gas giants: drifting anticyclones. They live in object space so they ride
  // the planet's rotation, and their longitude advances slowly with uTime.
  if (uGas > 0.5) {
    vec3 gp = normalize(vObj);
    float glat = asin(clamp(gp.y, -1.0, 1.0));
    float glon = atan(gp.z, gp.x);
    float lum = dot(col, vec3(0.33));
    // Zonal shear and churn drag the deck around, so ovals stretch, tear and
    // stitch back together instead of sitting there like decals.
    float shear = fbm3(vec3(glon * 1.3, glat * 3.6, uTime * 0.015)) - 0.5;
    float churn = fbm3(vec3(glon * 2.4 + 7.0, glat * 6.5, uTime * 0.025));
    float wlon = glon + shear * 0.55;
    float wlat = glat + (churn - 0.5) * 0.08;
    float spot = 0.0;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float slat = (fi - 1.0) * 0.5 + 0.08;
      float speed = 0.09 + fi * 0.05;
      float dlon = wlon - (uTime * speed + fi * 2.1);
      dlon = atan(sin(dlon), cos(dlon));
      float dlat = wlat - slat;
      // each oval breathes: swells, holds, then thins out again
      float pulse = 0.62 + 0.38 * sin(uTime * (0.11 + fi * 0.04) + fi * 1.9);
      float e = pow(dlat / ((0.1 + fi * 0.045) * pulse), 2.0) * 2.0
              + pow(dlon / ((0.3 + fi * 0.14) * pulse), 2.0);
      e *= 1.0 + 0.55 * (vnoise(vec3(wlon * 4.0, wlat * 22.0, 3.0)) - 0.5);
      float m = smoothstep(1.05, 0.15, e);
      // holes wander through the deck and pinch the oval into lobes
      m *= mix(0.2, 1.0, smoothstep(0.36, 0.62, churn));
      spot = max(spot, m * (0.5 + 0.5 * pulse));
    }
    vec3 spotCol = uSpotColor * (0.5 + 1.0 * lum);
    col = mix(col, spotCol, spot * 0.7);
    col *= 1.0 - spot * 0.12;
  }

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
out vec3 vObj;

void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vObj = aPos;
  vNormal = normalize(uNormalMat * aPos);
  gl_Position = uProj * uView * world;
}`;

export const OCEAN_FS = /* glsl */ `#version 300 es
precision highp float;
${NOISE}
${CLOUD_FIELD}
${RING_SHADE}
${MOON_SHADE}
in vec3 vWorld;
in vec3 vNormal;
in vec3 vObj;
uniform vec3 uSunDir;
uniform vec3 uCamPos;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSkyColor;
uniform float uAmbient;
uniform float uLava;
uniform float uTime;
uniform mat3 uCloudRel;
uniform vec3 uSunCloud;
uniform float uCloudCover;
uniform float uCloudSeed;
uniform float uCloudBand;
uniform float uShadow;
uniform mat3 uRingInv;
uniform vec3 uRing;
uniform float uRingOn;
uniform vec3 uMoons[3];
uniform float uMoonRad[3];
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

  float shadow = 1.0;
  if (uShadow > 0.001) {
    vec3 cdir = normalize(uCloudRel * normalize(vObj));
    float cov = cloudDensity(normalize(cdir + normalize(uSunCloud) * 0.06), uCloudCover, uCloudSeed, uTime, uCloudBand);
    shadow = 1.0 - cov * uShadow;
  }
  if (uRingOn > 0.5) shadow *= ringShadow(vWorld, uSunDir, uRingInv, uRing);
  for (int mi = 0; mi < 3; mi++) {
    shadow *= moonShadow(vWorld, uSunDir, uMoons[mi], uMoonRad[mi]);
  }
  vec3 col = mix(uDeep, uShallow, fres * 0.85);
  col *= (0.16 * uAmbient + day * 1.05 * shadow);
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
${CLOUD_FIELD}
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
  float cloud = cloudDensity(dir, uCover, uSeed, uTime, uBand);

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
${MOON_SHADE}
in float vRad;
in vec3 vWorld;
uniform vec3 uColor;
uniform vec3 uSunDir;
uniform float uOpacity;
uniform float uSeed;
uniform float uEclipse;
uniform vec3 uCamPos;
uniform vec3 uRingNormal;
uniform vec3 uMoons[3];
uniform float uMoonRad[3];
out vec4 fragColor;

void main() {
  float bands = fbm3(vec3(vRad * 7.0, uSeed, uSeed * 0.7));
  float fine = vnoise(vec3(vRad * 90.0, uSeed * 3.0, 0.0));
  float alpha = smoothstep(0.3, 0.6, bands) * (0.7 + 0.3 * fine);
  // Cassini-style gaps
  alpha *= smoothstep(0.0, 0.06, vRad) * smoothstep(1.0, 0.92, vRad);
  alpha *= 0.35 + 0.65 * smoothstep(0.42, 0.47, vRad);
  // Planet shadow falling on the rings: the planet sits at the origin with
  // radius 1, so this is the distance from the sun ray to the centre.
  // Optical thickness: grazing angles look through many more particles, so the
  // same ring turns denser and dimmer instead of staying a flat decal.
  vec3 Nring = normalize(uRingNormal);
  vec3 Vring = normalize(uCamPos - vWorld);
  float muV = max(abs(dot(Nring, Vring)), 0.04);
  float muS = max(abs(dot(Nring, uSunDir)), 0.04);
  float layers = clamp(1.0 / muV, 1.0, 5.0);
  alpha = 1.0 - pow(max(1.0 - alpha, 0.0), layers);

  float light = 0.55 + 0.45 * abs(dot(normalize(vWorld), uSunDir));
  light *= mix(0.62, 1.0, sqrt(muS));
  if (uEclipse > 0.5) {
    float pdot = dot(vWorld, uSunDir);
    float perp = length(vWorld - uSunDir * pdot);
    float shadowed = step(pdot, 0.0) * (1.0 - smoothstep(0.9, 1.12, perp));
    light *= mix(1.0, 0.16, shadowed);
  }
  // A moon crossing between the sun and the sheet punches a shadow through it.
  for (int mi = 0; mi < 3; mi++) {
    light *= moonShadow(vWorld, uSunDir, uMoons[mi], uMoonRad[mi]);
  }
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