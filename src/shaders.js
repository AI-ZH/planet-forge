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

// Linear-light pipeline + physically based shading primitives.
// Palette hex values and baked vertex colours are authored as sRGB, so they are
// decoded before lighting; the HDR result is filmic-tonemapped (ACES fit by
// Narkowicz) and encoded back to sRGB on output. References: the sRGB transfer
// function (IEC 61966-2-1); ACES filmic tone map; Oren & Nayar (1994) rough
// diffuse; Cook-Torrance microfacet specular with GGX distribution, Smith
// geometry and Schlick Fresnel (Walter et al. 2007; Karis, SIGGRAPH 2013).
const PBR = /* glsl */ `
const float PI = 3.14159265359;

vec3 toLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
vec3 toSrgb(vec3 c) { return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }

vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 grade(vec3 linear, float exposure) {
  return toSrgb(acesFilm(max(linear, vec3(0.0)) * exposure));
}

// Oren-Nayar rough diffuse: Lambert broadened by facet self-shadowing.
// ndl = cos incident, ndv = cos view, ldv = cos between light and view.
float orenNayar(float ndl, float ndv, float ldv, float sigma) {
  float s2 = sigma * sigma;
  float A = 1.0 - 0.5 * s2 / (s2 + 0.33);
  float B = 0.45 * s2 / (s2 + 0.09);
  float ti = acos(clamp(ndl, 0.0, 1.0));
  float tr = acos(clamp(ndv, 0.0, 1.0));
  float alpha = max(ti, tr);
  float beta = min(ti, tr);
  float sinL = sin(ti);
  float sinV = sin(tr);
  float cosPhi = 0.0;
  float denom = sinL * sinV;
  if (denom > 1e-4) cosPhi = clamp((ldv - ndl * ndv) / denom, -1.0, 1.0);
  float rough = B * max(0.0, cosPhi) * sin(alpha) * tan(beta);
  return max(ndl, 0.0) * (A + rough);
}

float dGgx(float noH, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float d = noH * noH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 1e-5);
}

float gSchlick(float noX, float roughness) {
  float k = pow(roughness + 1.0, 2.0) / 8.0;
  return noX / (noX * (1.0 - k) + k + 1e-5);
}

float gSmith(float noV, float noL, float roughness) {
  return gSchlick(noV, roughness) * gSchlick(noL, roughness);
}

vec3 fSchlick(float voH, vec3 f0) {
  return f0 + (1.0 - f0) * pow(clamp(1.0 - voH, 0.0, 1.0), 5.0);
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
${PBR}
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
  float ndv = max(dot(N, V), 0.001);
  float landMask = smoothstep(0.0, 0.03, vElev);

  // Per-pixel surface grain. Vertex colours alone read as smooth plastic when
  // you zoom in, so mottle the (linear) albedo and tilt the normal a touch.
  float dLarge = fbm3(vWorld * 7.5 + 3.7);
  float dFine = vnoise(vWorld * 46.0);
  vec3 albedo = toLinear(vColor);
  albedo *= mix(1.0, 0.93 + 0.14 * dLarge, landMask);
  albedo *= mix(1.0, 0.965 + 0.07 * dFine, landMask);

  // Micro-relief normal: central-difference gradient of a detail field. The
  // epsilon is a fraction of the feature wavelength and the difference is
  // divided by it, so the tilt stays physically scaled if either changes.
  float bumpFreq = 22.0;
  float bumpEps = 0.02;
  float b0 = vnoise(vWorld * bumpFreq);
  vec3 grad = vec3(
    vnoise(vWorld * bumpFreq + vec3(bumpEps, 0.0, 0.0)) - b0,
    vnoise(vWorld * bumpFreq + vec3(0.0, bumpEps, 0.0)) - b0,
    vnoise(vWorld * bumpFreq + vec3(0.0, 0.0, bumpEps)) - b0) / bumpEps;
  N = normalize(N - grad * (0.012 * landMask * uBump));
  float ndl = dot(N, uSunDir);
  ndv = max(dot(N, V), 0.001);
  float day = max(ndl, 0.0);
  float terminator = smoothstep(-0.28, 0.35, ndl);

  vec3 sky = toLinear(uSkyColor);
  vec3 ambient = mix(vec3(0.026, 0.03, 0.042), sky * 0.42, N.y * 0.5 + 0.5);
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
  vec3 sunTint = toLinear(mix(vec3(1.0, 0.965, 0.9), vec3(1.0, 0.32, 0.15), uEclipse));
  // Regolith, soil and cloud decks are rough diffuse surfaces; the roughness
  // falls slightly for gas bands, which are fine suspended droplets.
  float sigma = mix(0.38, 0.68, landMask) * mix(0.55, 1.0, uGas);
  float diffuse = orenNayar(max(ndl, 0.0), ndv, dot(uSunDir, V), sigma);
  vec3 sun = sunTint * diffuse * 1.85 * shadow * uDim;

  // In the umbra there is no local sky to scatter blue fill: the ambient
  // term collapses with the direct light so the refracted copper reads.
  float fill = mix(1.0, uDim, uEclipse);
  vec3 col = albedo * (ambient * uAmbient * fill + sun);

  // Planetshine: a moon's dark side is lit by the world it circles, so the
  // limb facing the planet picks up a dim bounce instead of going dead black.
  if (uShine > 0.001) {
    float facing = max(dot(N, uShineDir), 0.0);
    col += albedo * toLinear(uShineColor) * (facing * facing * uShine) * uDim;
  }

  // Total eclipse: the umbra is not black. Sunlight grazing the planet's limb
  // is refracted through its atmosphere and bent into the shadow cone, so the
  // moon glows copper from the planet's direction — a ring of every sunrise
  // and sunset on the world at once. Airless worlds set uEclipse to 0.
  if (uEclipse > 0.001) {
    float ringFacing = max(dot(N, uShineDir), 0.0);
    col += albedo * toLinear(vec3(1.0, 0.33, 0.16)) * (0.3 + 0.7 * ringFacing) * uEclipse * 0.85;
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
    vec3 spotCol = toLinear(uSpotColor) * (0.5 + 1.0 * lum);
    col = mix(col, spotCol, spot * 0.7);
    col *= 1.0 - spot * 0.12;
  }

  // soft atmospheric sheen on grazing slopes
  float sheen = pow(1.0 - ndv, 4.0);
  col += sky * sheen * 0.22 * terminator;

  // cities glow on the night side, only on land
  float land = landMask;
  float night = 1.0 - smoothstep(-0.03, 0.03, ndl);
  float region = smoothstep(0.46, 0.78, fbm3(vWorld * 4.5));
  float dots = smoothstep(0.74, 0.95, vnoise(vWorld * 90.0));
  float coast = smoothstep(0.02, 0.18, vElev);
  float lights = land * night * region * dots * coast * uCityAmount;
  // HDR emission: ACES rolls the brightest clusters into warm white instead
  // of clipping straight to the city colour.
  col += toLinear(uCityColor) * lights * 1.9;

  // Molten seams: hot cracks between crust plates, brightest along the shore
  // and unaffected by daylight so they still burn on the night side.
  if (uGlowStrength > 0.001) {
    float seams = smoothstep(0.55, 0.95, fbm3(vWorld * 7.5 + vec3(0.0, uTime * 0.01, 0.0)));
    float shore = smoothstep(0.09, 0.0, vElev);
    col += toLinear(uGlowColor) * uGlowStrength * (seams * (0.35 + shore * 1.4)) * 1.7;
  }

  fragColor = vec4(grade(col, 1.0), 1.0);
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
${PBR}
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

// Two drifting octaves of sea state: long swell plus short chop, sampled in
// object space so the field rides the planet's rotation.
float waveHeight(vec3 p, float t) {
  float swell = vnoise(p * 12.0 + vec3(t * 0.20, 0.0, t * 0.12));
  float chop = vnoise(p * 30.0 - vec3(t * 0.34, t * 0.15, 0.0));
  return swell * 0.65 + chop * 0.35;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);

  if (uLava > 0.5) {
    // Molten ocean: slow crust flow, hot channels, glow that ignores the sun.
    vec3 q = vWorld * 5.5 + vec3(0.0, uTime * 0.012, uTime * 0.006);
    float crust = fbm3(q);
    float channels = smoothstep(0.52, 0.86, fbm3(q * 2.3 + 11.0));
    vec3 molten = mix(toLinear(uDeep) * 2.2, toLinear(uShallow), 0.35 + 0.65 * crust);
    molten = mix(molten, toLinear(vec3(1.0, 0.78, 0.32)), channels * 0.55);
    molten *= 1.0 + 0.35 * smoothstep(0.2, 0.9, crust);
    molten += toLinear(uShallow) * pow(max(dot(N, V), 0.0), 2.0) * 0.25;
    fragColor = vec4(grade(molten, 1.0), 1.0);
    return;
  }

  // Wind-driven micro facets: finite-difference slope of the wave field in
  // the tangent plane, so shading shimmers without moving the silhouette.
  vec3 T = normalize(cross(abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), N));
  vec3 B = cross(N, T);
  float we = 0.03;
  float hC = waveHeight(vWorld, uTime);
  float hT = waveHeight(vWorld + T * we, uTime);
  float hB = waveHeight(vWorld + B * we, uTime);
  N = normalize(N - (T * (hT - hC) + B * (hB - hC)) * 0.32);

  float ndl = dot(N, uSunDir);
  float day = max(ndl, 0.0);
  float ndv = max(dot(N, V), 0.001);
  // Water is a dielectric with normal-incidence F0 ~ 0.02 (Schlick).
  float fres = fSchlick(ndv, vec3(0.02)).x;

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

  vec3 deep = toLinear(uDeep);
  vec3 shallow = toLinear(uShallow);
  vec3 sky = toLinear(uSkyColor);
  vec3 col = mix(deep, shallow, fres * 0.9);
  col *= (0.17 * uAmbient + day * 1.08 * shadow);
  // At grazing angles the sea mirrors the sky (Fresnel reflection).
  col += sky * fres * 0.38;

  // Sun glint: Cook-Torrance GGX microfacets. Wave normals above broaden the
  // highlight naturally; roughness also breathes with the sea state.
  vec3 H = normalize(uSunDir + V);
  float noH = max(dot(N, H), 0.0);
  float noL = max(ndl, 0.0);
  float rough = clamp(0.06 + 0.07 * vnoise(vWorld * 3.0 + uTime * 0.05), 0.05, 0.24);
  float D = dGgx(noH, rough);
  float G = gSmith(ndv, noL, rough);
  vec3 F = fSchlick(max(dot(H, V), 0.0), vec3(0.02));
  vec3 specBRDF = D * G * F / max(4.0 * ndv * noL, 1e-4);
  float glintGate = smoothstep(-0.08, 0.18, ndl) * shadow;
  col += vec3(1.0, 0.95, 0.86) * specBRDF * noL * 2.1 * glintGate;

  fragColor = vec4(grade(col, 1.0), 0.95);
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
${PBR}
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
  float ndv = max(dot(N, V), 0.0);
  float fres = pow(1.0 - ndv, 2.0);
  vec3 tint = toLinear(uTint);
  // Thin cloud decks forward-scatter sunlight, so back-lit edges get a
  // silver lining (Henyey-Greenstein-like forward lobe, g ~ 0.6).
  // Phase angle is measured along photon travel (-L) toward the eye.
  float cosSV = dot(V, -uSunDir);
  float g = 0.6;
  float phase = (1.0 - g * g) / max(pow(1.0 + g * g - 2.0 * g * cosSV, 1.5), 1e-3);
  float silver = phase * smoothstep(0.1, 0.9, cloud) * light;
  vec3 col = tint * (0.16 + light * 1.2) + tint * fres * 0.12
           + vec3(1.0, 0.92, 0.8) * silver * 0.10;

  fragColor = vec4(grade(col, 1.0), cloud * 0.92);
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
${PBR}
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
  float mu = abs(dot(N, V));
  // Grazing rays cross a much longer column of air; the power-law limb is
  // the thin-shell single-scattering approximation to that optical depth.
  float rim = pow(1.0 - mu, 3.0);
  float halo = pow(1.0 - mu, 1.4) * 0.12;
  float ndl = dot(N, uSunDir);
  float day = smoothstep(-0.45, 0.7, ndl);
  // Rayleigh phase function P(theta) = 3/4 (1 + cos^2 theta).
  float cosTheta = dot(V, -uSunDir);
  float rayleigh = 0.75 * (1.0 + cosTheta * cosTheta);
  // Near the terminator the long path scatters blue out and leaves warm
  // sunset tones — the limb counterpart of the blood-moon refraction.
  float twilight = exp(-pow(ndl / 0.22, 2.0)) * smoothstep(-0.7, -0.05, ndl);
  vec3 scatter = mix(toLinear(uColor), vec3(1.0, 0.45, 0.2), twilight * 0.55);
  float intensity = (rim * (0.32 + 0.5 * rayleigh) + halo * 0.8)
                  * (0.12 + 0.9 * day) * uDensity;
  vec3 rgb = grade(scatter * intensity * 1.15, 1.0);
  fragColor = vec4(rgb, clamp(intensity * 0.85, 0.0, 0.85));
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
${PBR}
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
  vec3 ringCol = toLinear(uColor) * light * 1.35;
  fragColor = vec4(grade(ringCol, 1.0), alpha * uOpacity);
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