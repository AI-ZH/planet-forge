// Planet generation: every byte of geometry and colour below is a pure function
// of the seed string (plus user-tunable parameters), so a seed always rebuilds
// exactly the same world.

import { hashString, mulberry32, createSimplex3D, fbm, ridged } from './noise.js';
import { icosphere } from './icosphere.js';
import { compilePalette } from './palettes.js';
import { clamp, smoothstep, lerp } from './math.js';

const mix = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const MOON_TYPES = ['rocky', 'icy', 'volcanic', 'carbon'];

// Kepler's third law: T^2 ∝ a^3, so the angular rate falls off as a^-3/2.
// The constant is tuned so a moon at ~2.1 planet radii keeps the pace the
// old random speeds used to give; every other distance follows the physics.
export function keplerSpeed(a) {
  return 0.52 * Math.pow(Math.max(a, 0.5), -1.5);
}

// Real orbital period in hours for an Earth-mass primary (GM = 3.986e14 m^3/s^2),
// with the planet drawn at Earth radius. a is in planet radii.
export function moonPeriodHours(a) {
  const metres = a * 6371e3;
  return (2 * Math.PI * Math.sqrt(metres ** 3 / 3.986e14)) / 3600;
}

// Composition is not a coin flip: close-in moons get tidally heated (Io),
// bright ones beyond the snow line keep their ice (Europa), and a few are
// captured carbonaceous rubble (Phobos). Derived from draws already taken.
export function moonTypeFor(tint, distance) {
  if (distance < 2.05 && tint > 0.82) return 'volcanic';
  if (tint > 0.62) return 'icy';
  if (tint < 0.16) return 'carbon';
  return 'rocky';
}

// Tidal locking radius: inside this the same face always points at the planet.
export const LOCK_RADIUS = 3.0;
// Rigid-body Roche limit for equal densities sits near 1.26 R; below ~1.6 the
// tides are strong enough that a rubble pile would not survive long.
export const ROCHE_WARN = 1.6;

export function deriveParams(seed, overrides = {}) {
  const rng = mulberry32(hashString(seed) ^ 0x5bd1e995);
  const water = overrides.water ?? 0.5;
  const ruggedness = overrides.ruggedness ?? 0.5;
  const continentScale = overrides.continentScale ?? 0.5;

  // Consume the PRNG in a fixed order so overrides never reshuffle a world.
  const freqJitter = 0.92 + rng() * 0.16;
  const warpAmp = 0.28 + rng() * 0.42;
  const seaJitter = (rng() - 0.5) * 0.04;
  const axialTilt = (8 + rng() * 22) * (Math.PI / 180);
  const spinSeed = rng();
  const baseRings = rng() < 0.42;
  const ring = {
    inner: 1.36 + rng() * 0.16,
    outer: 1.72 + rng() * 0.3,
    tilt: (rng() - 0.5) * 0.5,
    opacity: 0.3 + rng() * 0.3,
    seed: rng() * 100,
  };
  const baseMoonCount = rng() < 0.18 ? 0 : rng() < 0.72 ? 1 : 2;
  // The draw that used to be a random orbital speed now feeds the free-spin
  // rate: speeds themselves come from Kepler's third law (see keplerSpeed),
  // and the PRNG sequence stays byte-identical so old seeds keep their worlds.
  const moons = Array.from({ length: 2 }, (_, i) => {
    const radius = 0.09 + rng() * 0.07;
    const distance = 1.82 + i * 0.55 + rng() * 0.3;
    const spinJitter = rng();
    const inclination = (rng() < 0.5 ? -1 : 1) * (0.16 + rng() * 0.22);
    const phase = rng() * Math.PI * 2;
    const tint = rng();
    return {
      radius, distance, spinJitter, inclination, phase, tint,
      speed: keplerSpeed(distance),
      type: moonTypeFor(tint, distance),
    };
  });
  // A possible third moon lives on its own PRNG stream so drawing it never
  // disturbs the main sequence (city density and clouds depend on it).
  const mrng = mulberry32((hashString(seed) ^ 0x6a09e667) >>> 0);
  const m3dist = 3.05 + mrng() * 0.75;
  const m3tint = mrng();
  moons.push({
    radius: 0.05 + mrng() * 0.06,
    distance: m3dist,
    spinJitter: mrng(),
    inclination: (mrng() < 0.5 ? -1 : 1) * (0.1 + mrng() * 0.3),
    phase: mrng() * Math.PI * 2,
    tint: m3tint,
    speed: keplerSpeed(m3dist),
    type: moonTypeFor(m3tint, m3dist),
  });
  // User configuration wins over the seed, applied after generation so the
  // random draws above are never skipped.
  const mc = overrides.moonConfig || {};
  if (Array.isArray(mc.list)) {
    for (let i = 0; i < 3; i++) {
      const e = mc.list[i];
      if (!e) continue;
      const m = moons[i];
      if (Number.isFinite(e.size)) m.radius = clamp(e.size, 0.03, 0.3);
      if (Number.isFinite(e.orbit)) m.distance = clamp(e.orbit, 1.4, 4.6);
      if (MOON_TYPES.includes(e.type)) m.type = e.type;
      m.speed = keplerSpeed(m.distance);
    }
  }
  const cityDensity = rng() * 0.5 + 0.5;
  const cloudSeed = rng() * 100;

  return {
    // Shape of the world
    frequency: lerp(2.6, 0.9, continentScale) * freqJitter,
    warpAmp,
    seaLevel: clamp(0.4 + water * 0.3 + seaJitter, 0.3, 0.86),
    mountainAmp: lerp(0.011, 0.05, ruggedness),
    ridgeAmp: lerp(0.005, 0.024, ruggedness),
    // Cosmetic extras
    axialTilt,
    spinSeed,
    hasRings: overrides.rings ?? baseRings,
    ring,
    moonCount: mc.count ?? overrides.moons ?? baseMoonCount,
    moons,
    cityDensity,
    cloudSeed,
    cloudCover: overrides.clouds ?? 0.5,
    atmosphere: overrides.atmosphere ?? 0.5,
  };
}

export function generatePlanet({ seed, paletteId, palette, resolution = 6, params }) {
  const pal = compilePalette(palette);
  const style = pal.style || 'terrain';
  const h = hashString(seed);
  const shape = createSimplex3D(h);
  const warpN = createSimplex3D(h ^ 0x9e3779b9);
  const moistN = createSimplex3D((h ^ 0x85ebca6b) >>> 0);
  const iceN = createSimplex3D((h ^ 0xc2b2ae35) >>> 0);

  const { frequency, warpAmp, mountainAmp, ridgeAmp } = params;
  // Airless and molten worlds hardly have "oceans"; gas giants have none at all.
  const seaLevel = style === 'barren' ? 0.06 : style === 'lava' ? params.seaLevel * 0.74 : params.seaLevel;
  const bandColors = pal.bandsRgb || [pal.rockRgb, pal.dryRgb, pal.vegRgb, pal.iceRgb];

  // Airless worlds get an actual crater field: circles on the sphere, each a
  // bowl with a raised rim. Ridged noise read as fish scales, this reads as
  // impacts.
  const craters = [];
  if (style === 'barren') {
    const crng = mulberry32((h ^ 0x27d4eb2f) >>> 0);
    for (let c = 0; c < 220; c++) {
      const u = crng() * 2 - 1;
      const th = crng() * Math.PI * 2;
      const sr = Math.sqrt(Math.max(0, 1 - u * u));
      craters.push({
        x: sr * Math.cos(th),
        y: u,
        z: sr * Math.sin(th),
        r: 0.032 + Math.pow(crng(), 3.4) * 0.24,
        depth: 0.35 + crng() * 0.65,
      });
    }
  }
  const base = icosphere(resolution);
  const n = base.vertexCount;

  const positions = new Float32Array(n * 3);
  const colors = new Float32Array(n * 3);
  const elev = new Float32Array(n);
  const dirs = new Float32Array(n * 3);

  let landCount = 0;
  let maxHeight = 0;

  for (let i = 0; i < n; i++) {
    const x = base.positions[i * 3];
    const y = base.positions[i * 3 + 1];
    const z = base.positions[i * 3 + 2];

    // Domain warp -> coastlines stop looking like a plain noise blob.
    const wx = fbm(warpN, x * 1.9 + 31.7, y * 1.9, z * 1.9, 3);
    const wy = fbm(warpN, x * 1.9, y * 1.9 + 17.3, z * 1.9, 3);
    const wz = fbm(warpN, x * 1.9, y * 1.9, z * 1.9 + 5.1, 3);
    const qx = x + wx * warpAmp;
    const qy = y + wy * warpAmp;
    const qz = z + wz * warpAmp;

    if (style === 'gas') {
      // No surface at all: turbulent latitude bands, a bright polar hood and a
      // few vortices that read as storms.
      landCount++;
      // Zones and belts: alternating light and dark latitude bands, warped a
      // little so the edges wander like real cloud decks.
      const turb = fbm(warpN, qx * 1.0, qy * 1.0, qz * 1.0, 3) - 0.5;
      const streak = fbm(iceN, qx * 1.8, qy * 26.0, qz * 1.8, 4) - 0.5;
      const v = y + turb * 0.1 + streak * 0.02;
      const zone = smoothstep(-0.15, 0.85, Math.sin(v * 21.0));
      let gc = mix(bandColors[0], bandColors[2], zone * 0.85);
      const warm = fbm(iceN, qx * 1.7, qy * 3.4, qz * 1.7, 4);
      gc = mix(gc, bandColors[3], warm * 0.42);
      // The drifting ovals are done per-pixel in the shader, so the baked
      // colour only carries zones, belts and the polar hood.
      const latAbs = Math.abs(y);
      const hood = smoothstep(0.88, 1.0, latAbs);
      gc = mix(gc, pal.iceRgb, hood * 0.55);
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      colors[i * 3] = gc[0];
      colors[i * 3 + 1] = gc[1];
      colors[i * 3 + 2] = gc[2];
      elev[i] = 1;
      dirs[i * 3] = x;
      dirs[i * 3 + 1] = y;
      dirs[i * 3 + 2] = z;
      continue;
    }

    const cont = fbm(shape, qx * frequency, qy * frequency, qz * frequency, 6, 2.05, 0.52);
    // tanh shaping widens the contrast between continents and basins
    const e = 0.5 + Math.tanh(cont * 1.9) * 0.5;
    const land = e - seaLevel;

    let radius;
    let c;
    let outElev;

    if (land > 0) {
      landCount++;
      const inland = clamp(land / Math.max(0.08, 1 - seaLevel), 0, 1);
      const ridge = ridged(shape, qx * frequency * 2.2, qy * frequency * 2.2, qz * frequency * 2.2, 4);
      const mountMask = smoothstep(0.02, 0.5, inland);
      const reliefScale = style === 'barren' ? 0.55 : 1.0;
      let height = (Math.pow(inland, 1.55) * mountainAmp + ridge * ridgeAmp * mountMask) * 1.35 * reliefScale;
      // Craters: the bowl sinks, the rim stands proud, and the rim also picks
      // up a bright ejecta tint further down.
      let craterTint = 0;
      if (style === 'barren') {
        let hsum = 0;
        let tsum = 0;
        for (let k = 0; k < craters.length; k++) {
          const cr = craters[k];
          const dot = x * cr.x + y * cr.y + z * cr.z;
          // Cheap reject before the square root: chord^2 = 2 - 2 dot.
          if (dot < 1 - 3.4 * cr.r * cr.r) continue;
          const d = Math.sqrt(Math.max(0, 2 - 2 * dot)) / cr.r; // 0 centre, 1 rim
          if (d < 1) {
            const bowl = 1 - d * d;
            hsum -= bowl * cr.depth;
            tsum += bowl * cr.depth * 0.9;
          }
          const rim = Math.exp(-Math.pow((d - 1) * 4.2, 2));
          hsum += rim * cr.depth * 0.45;
          tsum -= rim * cr.depth * 0.6;
        }
        height = hsum * 0.026 + (fbm(iceN, x * 3, y * 3, z * 3, 2) - 0.5) * 0.0025;
        craterTint = tsum;
      }
      // Land always sits a hair above the ocean shell so coastlines stay crisp.
      radius = 1.0025 + height;
      maxHeight = Math.max(maxHeight, height);
      outElev = inland;

      const t = Math.pow(inland, 0.85);
      const m = 0.5 + 0.5 * fbm(moistN, x * 1.05, y * 1.05, z * 1.05, 3);
      const lat = Math.abs(y);
      const tempC = 1 - Math.pow(lat, 1.8) - inland * 0.32 + (m - 0.5) * 0.22;

      if (style === 'barren') {
        // Airless rock: dusty greys, bright crater rims, no vegetation at all.
        const basin = fbm(moistN, qx * 2.2, qy * 2.2, qz * 2.2, 3);
        const dust = fbm(iceN, qx * 9, qy * 9, qz * 9, 3);
        c = mix(pal.rockRgb, pal.dryRgb, 0.36 + 0.26 * basin);
        c = mix(c, pal.dryRgb, dust * 0.12);
        // bright rim + ejecta, dark floor
        const bright = clamp(craterTint, 0, 1);
        const dark = clamp(-craterTint, 0, 1);
        c = mix(c, pal.iceRgb, bright * 0.5);
        c = mix(c, [pal.rockRgb[0] * 0.55, pal.rockRgb[1] * 0.55, pal.rockRgb[2] * 0.55], dark * 0.75);
      } else if (style === 'lava') {
        // Cooled basalt plates with molten seams between them.
        const seam = ridged(shape, qx * frequency * 3.4, qy * frequency * 3.4, qz * frequency * 3.4, 3);
        const hot = Math.pow(clamp(seam, 0, 1), 7);
        c = mix(pal.rockRgb, pal.dryRgb, 0.28 + 0.4 * m);
        c = mix(c, pal.sandRgb, hot * 0.85);
      } else {
        // Vegetation where it is wet, dry soil where it is not, bare rock higher up.
        c = mix(pal.dryRgb, pal.vegRgb, smoothstep(0.12, 0.62, m));
        c = mix(c, pal.rockRgb, smoothstep(0.55, 0.92, t) * 0.9);
      }

      // Coastline sand
      const beach = 1 - smoothstep(0.0, 0.015, inland);
      c = mix(c, pal.sandRgb, beach * 0.42);

      // Granular variation so continents never look like flat paint
      const grain = 0.97 + 0.05 * fbm(iceN, x * 11, y * 11, z * 11, 3);
      c = [c[0] * grain, c[1] * grain, c[2] * grain];

      // Snow line and ice caps
      const ice = smoothstep(0.26, 0.06, tempC) * (0.75 + 0.25 * fbm(iceN, x * 5, y * 5, z * 5, 3));
      c = mix(c, pal.iceRgb, clamp(ice, 0, 1) * 0.95);

      // Snow brightens the very highest ground
      c = mix(c, pal.iceRgb, smoothstep(0.86, 1.0, t) * 0.35);
    } else {
      const depth = clamp(-land / seaLevel, 0, 1);
      radius = 1 - 0.006 - depth * 0.008;
      outElev = -depth;

      const shallow = pal.oceanRgb[2];
      const mid = pal.oceanRgb[1];
      const deep = pal.oceanRgb[0];
      c = mix(shallow, mid, smoothstep(0.02, 0.45, depth));
      c = mix(c, deep, smoothstep(0.4, 0.95, depth));
      // faint lagoon glow right off the coast
      c = mix(c, [Math.min(1, shallow[0] * 1.25), Math.min(1, shallow[1] * 1.25), Math.min(1, shallow[2] * 1.25)], Math.pow(1 - depth, 8) * 0.35);

      const lat = Math.abs(y);
      const seaIce = smoothstep(0.86, 0.97, lat + (fbm(iceN, x * 4, y * 4, z * 4, 3) - 0.5) * 0.12);
      c = mix(c, pal.iceRgb, seaIce * 0.95);
    }

    positions[i * 3] = x * radius;
    positions[i * 3 + 1] = y * radius;
    positions[i * 3 + 2] = z * radius;
    colors[i * 3] = c[0];
    colors[i * 3 + 1] = c[1];
    colors[i * 3 + 2] = c[2];
    elev[i] = outElev;
    dirs[i * 3] = x;
    dirs[i * 3 + 1] = y;
    dirs[i * 3 + 2] = z;
  }

  const normals = computeNormals(positions, base.indices, n);

  // Steep ground shows bare rock: cheap erosion cue that makes ranges read.
  for (let i = 0; i < n; i++) {
    if (elev[i] <= 0) continue;
    const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2];
    const dx = dirs[i * 3], dy = dirs[i * 3 + 1], dz = dirs[i * 3 + 2];
    const slope = clamp((1 - (nx * dx + ny * dy + nz * dz)) * 5.0, 0, 1);
    const k = slope * 0.55;
    colors[i * 3] += (pal.rockRgb[0] - colors[i * 3]) * k;
    colors[i * 3 + 1] += (pal.rockRgb[1] - colors[i * 3 + 1]) * k;
    colors[i * 3 + 2] += (pal.rockRgb[2] - colors[i * 3 + 2]) * k;
  }

  const landFraction = landCount / n;

  return {
    positions,
    normals,
    colors,
    elev,
    indices: base.indices,
    vertexCount: n,
    faceCount: base.faceCount,
    dirs,
    style,
    palette: pal,
    stats: {
      landFraction,
      waterFraction: 1 - landFraction,
      peakKm: Math.round(maxHeight * 6371),
      vertices: n,
      triangles: base.faceCount,
    },
  };
}

function computeNormals(positions, indices, count) {
  const normals = new Float32Array(count * 3);
  for (let f = 0; f < indices.length; f += 3) {
    const a = indices[f] * 3;
    const b = indices[f + 1] * 3;
    const c = indices[f + 2] * 3;

    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const bx = positions[b], by = positions[b + 1], bz = positions[b + 2];
    const cx = positions[c], cy = positions[c + 1], cz = positions[c + 2];

    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    normals[a] += nx; normals[a + 1] += ny; normals[a + 2] += nz;
    normals[b] += nx; normals[b + 1] += ny; normals[b + 2] += nz;
    normals[c] += nx; normals[c + 1] += ny; normals[c + 2] += nz;
  }
  for (let i = 0; i < count; i++) {
    const x = normals[i * 3], y = normals[i * 3 + 1], z = normals[i * 3 + 2];
    const l = Math.hypot(x, y, z) || 1;
    normals[i * 3] = x / l;
    normals[i * 3 + 1] = y / l;
    normals[i * 3 + 2] = z / l;
  }
  return normals;
}

// Four families of moon, each with its own albedo and surface story:
// cratered rock, bright ice veined with lineae, sulphur-stained volcanic,
// and near-black carbonaceous rubble.
export const MOON_ALBEDO = { rocky: 0.8, icy: 1.25, volcanic: 0.95, carbon: 0.4 };

export function generateMoon(radius, tint, type = 'rocky') {
  const g = icosphere(3);
  const seed = Math.floor(tint * 1e6);
  const noise = createSimplex3D(seed);
  const colors = new Float32Array(g.vertexCount * 3);
  for (let i = 0; i < g.vertexCount; i++) {
    const x = g.positions[i * 3], y = g.positions[i * 3 + 1], z = g.positions[i * 3 + 2];
    const n1 = 0.5 + 0.5 * fbm(noise, x * 2.2, y * 2.2, z * 2.2, 4);
    const crater = ridged(noise, x * 6, y * 6, z * 6, 3);
    let c;
    if (type === 'icy') {
      // Europa: a bright water-ice shell, scored by rust-coloured lineae where
      // the shell cracked and something from below seeped through.
      const base = clamp(0.8 + n1 * 0.16 - crater * 0.05, 0.6, 1);
      c = [base * 0.93, base * 0.96, base];
      const lineae = smoothstep(0.72, 0.94, ridged(noise, x * 3.1 + 9.0, y * 3.1, z * 3.1, 2));
      c = mix(c, [0.58, 0.44, 0.34], lineae * 0.55);
    } else if (type === 'volcanic') {
      // Io: sulphur dioxide frost painted yellow-orange, pocked by dark
      // calderas where the tidal heat breaks out.
      const base = 0.72 + n1 * 0.24;
      c = [base * 0.95, base * 0.78, base * 0.34];
      const patch = smoothstep(0.55, 0.85, fbm(noise, x * 3.4 + 4.0, y * 3.4, z * 3.4, 3));
      c = mix(c, [0.82, 0.45, 0.2], patch * 0.6);
      const caldera = smoothstep(0.68, 0.92, ridged(noise, x * 5.2, y * 5.2 + 7.0, z * 5.2, 2));
      c = mix(c, [0.2, 0.12, 0.07], caldera * 0.8);
    } else if (type === 'carbon') {
      // Phobos-class: carbonaceous chondrite reflects almost nothing.
      const shade = clamp(0.1 + n1 * 0.09 - crater * 0.05, 0.04, 0.24);
      c = [shade, shade * 0.97, shade * 0.92];
    } else {
      // Luna-class grey regolith, maria as the darker low-frequency patches.
      const shade = clamp(0.55 + n1 * 0.35 - crater * 0.18, 0.2, 1);
      const warm = 0.82 + tint * 0.18;
      c = [shade * 0.92, shade * warm * 0.88, shade * 0.8];
    }
    colors[i * 3] = c[0];
    colors[i * 3 + 1] = c[1];
    colors[i * 3 + 2] = c[2];
  }
  const pos = new Float32Array(g.positions.length);
  for (let i = 0; i < g.positions.length; i++) pos[i] = g.positions[i] * radius;
  return {
    positions: pos,
    normals: computeNormals(pos, g.indices, g.vertexCount),
    colors,
    indices: g.indices,
  };
}