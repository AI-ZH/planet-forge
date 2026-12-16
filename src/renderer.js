// The renderer: one WebGL2 canvas, seven draw passes, no dependencies.

import { Program, Mesh, createContext, floatBuffer } from './gl.js';
import * as SH from './shaders.js';
import {
  perspective, lookAt, multiply, mat4, rotationY, rotationZ, rotationX, normalMatrix, V3, clamp, smoothstep,
} from './math.js';
import { uvSphere } from './icosphere.js';
import { generateMoon, MOON_ALBEDO, LOCK_RADIUS } from './planet.js';
import { mulberry32 } from './noise.js';

// Where the camera sits when a world first opens; double tap returns here.
const BASE_VIEW = { yaw: 0.55, pitch: 0.22 };
const ZERO_MOONS = new Float32Array(9);
const ZERO_RADII = new Float32Array(3);

function makeMesh(gl, positions, indices, extra = {}) {
  const attribs = {};
  for (const [name, spec] of Object.entries(extra)) {
    attribs[name] = { buffer: floatBuffer(gl, spec.data), size: spec.size };
  }
  return new Mesh(gl, { positions, indices, attribs });
}

function translationMatrix(x, y, z) {
  const m = mat4();
  m[12] = x; m[13] = y; m[14] = z;
  return m;
}

function scaleMatrix(s) {
  const m = mat4();
  m[0] = s; m[5] = s; m[10] = s;
  return m;
}

function ringGeometry(inner, outer, segments = 220) {
  const positions = [];
  const rad = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    positions.push(inner * ca, 0, inner * sa);
    rad.push(0);
    positions.push(outer * ca, 0, outer * sa);
    rad.push(1);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    rad: new Float32Array(rad),
  };
}

export class PlanetRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = createContext(canvas);
    const gl = this.gl;

    this.programs = {
      background: new Program(gl, SH.BACKGROUND_VS, SH.BACKGROUND_FS),
      planet: new Program(gl, SH.PLANET_VS, SH.PLANET_FS),
      ocean: new Program(gl, SH.OCEAN_VS, SH.OCEAN_FS),
      clouds: new Program(gl, SH.CLOUD_VS, SH.CLOUD_FS),
      atmosphere: new Program(gl, SH.ATMOSPHERE_VS, SH.ATMOSPHERE_FS),
      ring: new Program(gl, SH.RING_VS, SH.RING_FS),
      stars: new Program(gl, SH.STAR_VS, SH.STAR_FS),
    };

    this.camera = { yaw: BASE_VIEW.yaw, pitch: BASE_VIEW.pitch, distance: 4.5, target: 4.5 };
    this.viewTween = null;
    this.time = 0;
    this.spin = 0;
    this.cloudSpin = 0;
    this.autoRotate = true;
    this.sunAzimuth = -0.75;
    this.show = { clouds: true, atmosphere: true, rings: true, moons: true, cityLights: true };
    // Phone layout: while the control sheet is up, the frame lifts so the world
    // stays visible in the strip above it instead of hiding behind the glass.
    this.sheetInset = 0;
    this.sheetInsetTarget = 0;
    // Desktop narrow windows: the docked panel eats the left third, so the
    // framing eases right while it is open (see projection offset in render).
    this.panelInset = 0;
    this.panelInsetTarget = 0;
    this.world = null;

    // Static shells reused by every world
    this.shells = {
      ocean: uvSphere(144, 96, 1.0),
      clouds: uvSphere(112, 72, 1.031),
      atmosphere: uvSphere(72, 54, 1.09),
    };
    this.oceanMesh = makeMesh(gl, this.shells.ocean.positions, this.shells.ocean.indices);
    this.cloudMesh = makeMesh(gl, this.shells.clouds.positions, this.shells.clouds.indices);
    this.atmoMesh = makeMesh(gl, this.shells.atmosphere.positions, this.shells.atmosphere.indices);
    this.moonMeshes = [];
    this.ringMesh = null;

    this.buildStars();
    this.buildBackground();
  }

  buildBackground() {
    const gl = this.gl;
    const positions = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    this.bgMesh = makeMesh(gl, positions, new Uint32Array([0, 1, 2, 1, 3, 2]));
    this.bgVao = gl.createVertexArray();
  }

  buildStars() {
    const gl = this.gl;
    const rng = mulberry32(20240117);
    const count = 2600;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const bright = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = rng() * 2 - 1;
      const theta = rng() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const dist = 40 + rng() * 15;
      positions[i * 3] = Math.cos(theta) * r * dist;
      positions[i * 3 + 1] = u * dist;
      positions[i * 3 + 2] = Math.sin(theta) * r * dist;
      sizes[i] = 1.0 + Math.pow(rng(), 3) * 3.2;
      bright[i] = 0.25 + Math.pow(rng(), 2) * 0.9;
    }
    this.starMesh = makeMesh(gl, positions, new Uint32Array(count), {
      aSize: { data: sizes, size: 1 },
      aBright: { data: bright, size: 1 },
    });
    this.starCount = count;
  }

  setWorld(world) {
    const gl = this.gl;
    this.world = world;
    this.disposeWorld();

    const p = world.planet;
    this.planetMesh = makeMesh(gl, p.positions, p.indices, {
      aNormal: { data: p.normals, size: 3 },
      aColor: { data: p.colors, size: 3 },
      aElev: { data: p.elev, size: 1 },
    });

    if (world.params.hasRings) {
      const r = world.params.ring;
      const g = ringGeometry(r.inner, r.outer);
      this.ringMesh = makeMesh(gl, g.positions, g.indices, { aRad: { data: g.rad, size: 1 } });
    }

    if (!this.userZoomed) this.camera.target = this.systemDistance(world);

    this.moonMeshes = [];
    for (let i = 0; i < world.params.moonCount; i++) {
      const m = world.params.moons[i];
      // The mesh is built as a unit sphere: the model matrix carries the radius,
      // so the drawn moon matches the radius its shadow is cast with.
      const data = generateMoon(1, m.tint, m.type);
      this.moonMeshes.push({
        mesh: makeMesh(gl, data.positions, data.indices, {
          aNormal: { data: data.normals, size: 3 },
          aColor: { data: data.colors, size: 3 },
        }),
        spec: m,
        index: i,
      });
    }
  }

  // Moon-only refresh: rebuilding the planet mesh for an orbit tweak would
  // waste a full regeneration, so this swaps just the satellites.
  updateMoons(world) {
    for (const m of this.moonMeshes) m.mesh.dispose();
    this.moonMeshes = [];
    const gl = this.gl;
    for (let i = 0; i < world.params.moonCount; i++) {
      const m = world.params.moons[i];
      const data = generateMoon(1, m.tint, m.type);
      this.moonMeshes.push({
        mesh: makeMesh(gl, data.positions, data.indices, {
          aNormal: { data: data.normals, size: 3 },
          aColor: { data: data.colors, size: 3 },
        }),
        spec: m,
        index: i,
      });
    }
    if (!this.userZoomed) this.camera.target = this.systemDistance(world);
  }

  disposeWorld() {
    if (this.planetMesh) this.planetMesh.dispose();
    if (this.ringMesh) this.ringMesh.dispose();
    for (const m of this.moonMeshes) m.mesh.dispose();
    this.planetMesh = null;
    this.ringMesh = null;
    this.moonMeshes = [];
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      // The frame shape decides how far back a system shot has to sit, so a
      // phone-sized canvas gets its distance recalculated once it knows its size.
      if (!this.userZoomed && this.world) this.camera.target = this.systemDistance(this.world);
    }
  }

  // Grab-the-globe: the surface follows the finger, so the camera orbits the
  // opposite way on both axes. Dragging down tips the north pole towards you.
  orbit(dxA, dyA) {
    this.viewTween = null;
    this.camera.yaw -= dxA;
    this.camera.pitch = clamp(this.camera.pitch + dyA, -1.35, 1.35);
  }

  // Back to the framing the app opens with: gentle ease, so a stray double tap
  // reads as "oh, it reset" rather than a jump cut.
  resetView() {
    // autoRotate lets the yaw wander past a full turn; fold it back so the ease
    // starts from the equivalent angle instead of unwinding in the wrong direction
    this.camera.yaw = Math.atan2(Math.sin(this.camera.yaw), Math.cos(this.camera.yaw));
    this.viewTween = { y0: this.camera.yaw, p0: this.camera.pitch, t: 0 };
    this.userZoomed = false;
    if (this.world) this.camera.target = this.systemDistance(this.world);
  }

  zoom(delta) {
    this.userZoomed = true;
    this.camera.target = clamp(this.camera.target * (1 + delta), 1.55, 16.0);
  }

  // Worlds with moons read better as a system: pull back until the outermost
  // orbit sits inside the frame, so the satellites are actually on screen.
  systemDistance(world) {
    if (!world || !world.params.moonCount) return 4.5;
    let far = 1.6;
    for (let i = 0; i < world.params.moonCount; i++) {
      const m = world.params.moons[i];
      far = Math.max(far, m.distance + m.radius);
    }
    const { width, height } = this.canvas;
    const aspect = width && height ? width / height : 1;
    const fov = (36 * Math.PI) / 180;
    const half = Math.tan(fov / 2) * Math.min(1, aspect);
    // A tall frame is the tight axis, and the orbit lies almost flat, so fitting
    // the whole orbit on a phone would shrink the planet to a marble. Compromise:
    // keep the world at a size worth looking at, and only pull back enough that
    // the moon is on screen for most of its lap instead of all of it.
    if (aspect < 1) {
      const planetFit = 1 / (0.42 * half);
      const orbitFit = far / (0.86 * half);
      return clamp(Math.max(planetFit, orbitFit * 0.78), 4.5, 16.0);
    }
    return clamp(far / (0.86 * half), 4.5, 9.0);
  }

  sunDirection() {
    return V3.normalize([Math.cos(this.sunAzimuth) * 0.92, 0.34, Math.sin(this.sunAzimuth) * 0.92]);
  }

  render(dt = 0) {
    const gl = this.gl;
    const { canvas } = this;
    const w = canvas.width;
    const h = canvas.height;
    this.time += dt;
    if (this.autoRotate) this.camera.yaw += dt * 0.055;
    if (this.viewTween) {
      const tw = this.viewTween;
      tw.t = Math.min(1, tw.t + dt * 3.2);
      const k = 1 - Math.pow(1 - tw.t, 3);
      // unwrap the yaw difference so the camera takes the short way round
      const dy = Math.atan2(Math.sin(BASE_VIEW.yaw - tw.y0), Math.cos(BASE_VIEW.yaw - tw.y0));
      this.camera.yaw = tw.y0 + dy * k;
      this.camera.pitch = tw.p0 + (BASE_VIEW.pitch - tw.p0) * k;
      if (tw.t >= 1) this.viewTween = null;
    }
    this.spin += dt * 0.045;
    this.cloudSpin += dt * 0.058;
    this.camera.distance += (this.camera.target - this.camera.distance) * Math.min(1, dt * 9);
    this.sheetInset += (this.sheetInsetTarget - this.sheetInset) * Math.min(1, dt * 7);
    this.panelInset += (this.panelInsetTarget - this.panelInset) * Math.min(1, dt * 7);

    const world = this.world;
    if (!world) return;

    const cam = this.camera;
    const fov = (36 * Math.PI) / 180;
    const aspect = w / h;
    // Portrait screens: pull back until the whole globe fits the width.
    const fitDistance = aspect < 1 ? 1.5 / (Math.tan(fov / 2) * aspect) : 0;
    const distance = Math.max(cam.distance, fitDistance);
    const cp = Math.cos(cam.pitch);
    const eye = [
      distance * cp * Math.sin(cam.yaw),
      distance * Math.sin(cam.pitch),
      distance * cp * Math.cos(cam.yaw),
    ];
    this.lastDistance = distance;
    const proj = perspective(fov, aspect, 0.05, 200);
    if (this.sheetInset > 0.002) {
      const k = this.sheetInset;
      proj[9] = -0.58 * k;       // clip.y += shift * depth, i.e. a constant NDC lift
      proj[0] *= 1 - 0.1 * k;
      proj[5] *= 1 - 0.1 * k;
    }
    if (this.panelInset > 0.002) {
      const k = this.panelInset;
      // Left docked panel: move the world right and ease it slightly smaller.
      // P[0][2] shifts NDC x by its negation at the target depth, same
      // approximation the mobile sheet lift uses on P[1][2].
      proj[8] = -0.3 * k;
      proj[0] *= 1 - 0.06 * k;
      proj[5] *= 1 - 0.06 * k;
    }
    const view = lookAt(eye, [0, 0, 0], [0, 1, 0]);
    const sun = this.sunDirection();
    const pal = world.palette;
    const sky = hexRgb(pal.atmosphereRgb);
    // What the planet throws back at its moons: mostly its air colour, warmed
    // by the ground so the bounce does not read as pure cyan.
    const shine = new Float32Array([
      sky[0] * 0.62 + 0.1 * 0.38,
      sky[1] * 0.62 + 0.11 * 0.38,
      sky[2] * 0.62 + 0.13 * 0.38,
    ]);

    gl.viewport(0, 0, w, h);
    gl.clearColor(0.005, 0.006, 0.012, 1);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);

    // --- background gradient + nebula
    {
      const prog = this.programs.background.use();
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      this.bgMesh.bind(prog);
      gl.uniform3f(prog.u('uTop'), 0.016, 0.02, 0.042);
      gl.uniform3f(prog.u('uBottom'), 0.038, 0.02, 0.052);
      gl.uniform1f(prog.u('uSeed'), world.params.spinSeed * 12.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.DEPTH_TEST);
    }

    // --- stars
    {
      const prog = this.programs.stars.use();
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      this.starMesh.bind(prog);
      gl.uniformMatrix4fv(prog.u('uProj'), false, proj);
      gl.uniformMatrix4fv(prog.u('uView'), false, view);
      gl.uniform1f(prog.u('uPixelRatio'), Math.min(window.devicePixelRatio || 1, 2));
      gl.drawArrays(gl.POINTS, 0, this.starCount);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }

    // Values shared by the surface, the ocean and the cloud shell, so the
    // shadow can never disagree with the clouds that cast it.
    const styleNow = world.planet.style;
    const cloudCoverEff = styleNow === 'barren' ? 0.0 : styleNow === 'gas' ? world.params.cloudCover * 0.45 : world.params.cloudCover;
    const cloudBand = styleNow === 'gas' ? 0.9 : 0.0;
    const cloudShadow = this.show.clouds && cloudCoverEff > 0.02 && styleNow !== 'gas' ? 0.62 : 0.0;
    const cloudRel = mat3Of(rotationY(this.spin - this.cloudSpin));

    // Ring shadow: the ring plane is a flat disc, so the shadow is a plane
    // intersection in the ring's own frame.
    const ringP = world.params.ring;
    const ringOn = this.show.rings && !!this.ringMesh && !!world.params.hasRings;
    const ringInv = ringOn
      ? mat3Of(multiply(multiply(rotationX(-ringP.tilt), rotationY(-this.spin * 0.1)), rotationZ(-world.params.axialTilt)))
      : IDENT3;
    const ringVec = ringOn ? [ringP.inner, ringP.outer, ringP.opacity] : [0, 0, 0];
    const sunCloud = normalizeDir(transformDir(multiply(rotationY(-this.cloudSpin), rotationZ(-world.params.axialTilt)), sun));

    // Moons are placed in world space; the planet pass needs them early so the
    // surface can show their shadows.
    const moonStates = (this.show.moons ? world.params.moons.slice(0, Math.min(3, world.params.moonCount)) : []).map((spec, i) => ({
      spec,
      index: i,
      pos: moonPosition(spec, this.time, world.params.axialTilt),
      radius: spec.radius,
    }));
    const moonSlots = Array.from({ length: 3 }, (_, i) => moonStates[i] || null);
    const moonPosArr = new Float32Array(9);
    const moonRadArr = new Float32Array(3);
    moonSlots.forEach((m, i) => {
      if (!m) return;
      moonPosArr[i * 3] = m.pos[0];
      moonPosArr[i * 3 + 1] = m.pos[1];
      moonPosArr[i * 3 + 2] = m.pos[2];
      moonRadArr[i] = m.radius;
    });

    const model = multiply(rotationZ(world.params.axialTilt), rotationY(this.spin));
    const nmat = normalMatrix(model);
    const sunArr = new Float32Array(sun);
    const eyeArr = new Float32Array(eye);
    const ambient = 0.45 + world.params.atmosphere * 0.35;

    // --- planet surface
    {
      const prog = this.programs.planet.use();
      this.planetMesh.bind(prog);
      gl.uniformMatrix4fv(prog.u('uProj'), false, proj);
      gl.uniformMatrix4fv(prog.u('uView'), false, view);
      gl.uniformMatrix4fv(prog.u('uModel'), false, model);
      gl.uniformMatrix3fv(prog.u('uNormalMat'), false, nmat);
      gl.uniform3fv(prog.u('uSunDir'), sunArr);
      gl.uniform3fv(prog.u('uCamPos'), eyeArr);
      gl.uniform3fv(prog.u('uSkyColor'), sky);
      gl.uniform3fv(prog.u('uCityColor'), new Float32Array(hexRgb(pal.cityRgb)));
      const lit = this.show.cityLights && world.planet.style === 'terrain';
      gl.uniform1f(prog.u('uCityAmount'), lit ? world.params.cityDensity : 0.0);
      gl.uniform1f(prog.u('uEclipse'), 0.0);
      gl.uniform1f(prog.u('uAmbient'), ambient);
      const molten = world.planet.style === 'lava';
      gl.uniform3fv(prog.u('uGlowColor'), new Float32Array(molten ? pal.sandRgb : [0, 0, 0]));
      gl.uniform1f(prog.u('uBump'), styleNow === 'gas' ? 0.3 : 1.0);
      gl.uniform1f(prog.u('uGlowStrength'), molten ? 0.9 : 0.0);
      gl.uniform1f(prog.u('uTime'), this.time);
      gl.uniform1f(prog.u('uGas'), styleNow === 'gas' ? 1.0 : 0.0);
      gl.uniform3fv(prog.u('uSpotColor'), new Float32Array(hexRgb(pal.cityRgb)));
      gl.uniformMatrix3fv(prog.u('uCloudRel'), false, cloudRel);
      gl.uniform3fv(prog.u('uSunCloud'), new Float32Array(sunCloud));
      gl.uniform1f(prog.u('uCloudCover'), cloudCoverEff);
      gl.uniform1f(prog.u('uCloudSeed'), world.params.cloudSeed);
      gl.uniform1f(prog.u('uCloudBand'), cloudBand);
      gl.uniform1f(prog.u('uShadow'), cloudShadow);
      gl.uniformMatrix3fv(prog.u('uRingInv'), false, ringInv);
      gl.uniform3fv(prog.u('uRing'), new Float32Array(ringVec));
      gl.uniform1f(prog.u('uRingOn'), ringOn ? 1.0 : 0.0);
      gl.uniform3fv(prog.u('uMoons'), moonPosArr);
      gl.uniform1fv(prog.u('uMoonRad'), moonRadArr);
      gl.uniform1f(prog.u('uDim'), 1.0);
      gl.uniform1f(prog.u('uShine'), 0.0);
      gl.drawElements(gl.TRIANGLES, this.planetMesh.count, gl.UNSIGNED_INT, 0);
    }

    // --- ocean shell
    if (world.stats.landFraction < 0.999) {
      const prog = this.programs.ocean.use();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.oceanMesh.bind(prog);
      gl.uniformMatrix4fv(prog.u('uProj'), false, proj);
      gl.uniformMatrix4fv(prog.u('uView'), false, view);
      gl.uniformMatrix4fv(prog.u('uModel'), false, model);
      gl.uniformMatrix3fv(prog.u('uNormalMat'), false, nmat);
      gl.uniform3fv(prog.u('uSunDir'), sunArr);
      gl.uniform3fv(prog.u('uCamPos'), eyeArr);
      gl.uniform3fv(prog.u('uDeep'), new Float32Array(pal.oceanRgb[0]));
      gl.uniform3fv(prog.u('uShallow'), new Float32Array(pal.oceanRgb[2]));
      gl.uniform3fv(prog.u('uSkyColor'), sky);
      gl.uniform1f(prog.u('uAmbient'), ambient);
      gl.uniform1f(prog.u('uLava'), world.planet.style === 'lava' ? 1.0 : 0.0);
      gl.uniform1f(prog.u('uTime'), this.time);
      gl.uniformMatrix3fv(prog.u('uCloudRel'), false, cloudRel);
      gl.uniform3fv(prog.u('uSunCloud'), new Float32Array(sunCloud));
      gl.uniform1f(prog.u('uCloudCover'), cloudCoverEff);
      gl.uniform1f(prog.u('uCloudSeed'), world.params.cloudSeed);
      gl.uniform1f(prog.u('uCloudBand'), cloudBand);
      gl.uniform1f(prog.u('uShadow'), cloudShadow);
      gl.uniformMatrix3fv(prog.u('uRingInv'), false, ringInv);
      gl.uniform3fv(prog.u('uRing'), new Float32Array(ringVec));
      gl.uniform1f(prog.u('uRingOn'), ringOn ? 1.0 : 0.0);
      gl.uniform3fv(prog.u('uMoons'), moonPosArr);
      gl.uniform1fv(prog.u('uMoonRad'), moonRadArr);
      gl.drawElements(gl.TRIANGLES, this.oceanMesh.count, gl.UNSIGNED_INT, 0);
      gl.disable(gl.BLEND);
    }

    // --- rings (behind and in front of the planet, depth-tested)
    if (this.show.rings && this.ringMesh) {
      const prog = this.programs.ring.use();
      // Rings sit in the equatorial plane, slightly warped by a per-world tilt.
      const m = multiply(multiply(rotationZ(world.params.axialTilt), rotationY(this.spin * 0.1)), rotationX(world.params.ring.tilt));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      this.ringMesh.bind(prog);
      gl.uniformMatrix4fv(prog.u('uProj'), false, proj);
      gl.uniformMatrix4fv(prog.u('uView'), false, view);
      gl.uniformMatrix4fv(prog.u('uModel'), false, m);
      gl.uniform3fv(prog.u('uColor'), new Float32Array(hexRgb(pal.ringRgb)));
      gl.uniform3fv(prog.u('uSunDir'), sunArr);
      gl.uniform1f(prog.u('uOpacity'), world.params.ring.opacity);
      gl.uniform1f(prog.u('uSeed'), world.params.ring.seed);
      gl.uniform1f(prog.u('uEclipse'), 1.0);
      gl.uniform3fv(prog.u('uCamPos'), eyeArr);
      gl.uniform3fv(prog.u('uRingNormal'), new Float32Array(normalizeDir(transformDir(m, [0, 1, 0]))));
      // Moons shadow the sheet too, not just the planet.
      gl.uniform3fv(prog.u('uMoons'), moonPosArr);
      gl.uniform1fv(prog.u('uMoonRad'), moonRadArr);
      gl.drawElements(gl.TRIANGLES, this.ringMesh.count, gl.UNSIGNED_INT, 0);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // --- clouds
    if (this.show.clouds) {
      const prog = this.programs.clouds.use();
      const cloudModel = multiply(rotationZ(world.params.axialTilt), rotationY(this.cloudSpin));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      this.cloudMesh.bind(prog);
      gl.uniformMatrix4fv(prog.u('uProj'), false, proj);
      gl.uniformMatrix4fv(prog.u('uView'), false, view);
      gl.uniformMatrix4fv(prog.u('uModel'), false, cloudModel);
      gl.uniform3fv(prog.u('uSunDir'), sunArr);
      gl.uniform3fv(prog.u('uCamPos'), eyeArr);
      gl.uniform3fv(prog.u('uTint'), new Float32Array(hexRgb(pal.cloudRgb)));
      gl.uniform1f(prog.u('uCover'), cloudCoverEff);
      gl.uniform1f(prog.u('uTime'), this.time);
      gl.uniform1f(prog.u('uSeed'), world.params.cloudSeed);
      gl.uniform1f(prog.u('uBand'), cloudBand);
      gl.drawElements(gl.TRIANGLES, this.cloudMesh.count, gl.UNSIGNED_INT, 0);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // --- moons
    if (this.show.moons) {
      const prog = this.programs.planet.use();
      gl.uniform1f(prog.u('uCityAmount'), 0.0);
      for (const moon of this.moonMeshes) {
        const s = moon.spec;
        const state = moonStates.find((m) => m.index === moon.index);
        const pos = state ? state.pos : moonPosition(s, this.time, world.params.axialTilt);
        // Planet's shadow on the moon: on the night side and inside the disc.
        const along = pos[0] * sun[0] + pos[1] * sun[1] + pos[2] * sun[2];
        let dim = 1.0;
        if (along < 0) {
          const perp = Math.hypot(pos[0] - sun[0] * along, pos[1] - sun[1] * along, pos[2] - sun[2] * along);
          dim = 1.0 - 0.88 * (1 - smoothstep(0.88, 1.18, perp));
        }
        // Blood moon: only an atmosphere can refract red light into the umbra.
        const airless = world.planet.style === 'barren';
        const eclipse = airless ? 0 : ((1 - dim) / 0.88) * clamp(world.params.atmosphere * 1.6, 0, 1);
        gl.uniform1f(prog.u('uEclipse'), eclipse);
        // Tidal locking is a distance effect: close moons keep one face toward
        // the planet (with a small libration), distant ones spin on their own.
        const lock = s.distance < LOCK_RADIUS
          ? -(s.phase + this.time * s.speed) + Math.sin(this.time * 0.21 + s.tint * 6.28) * 0.11
          : this.time * (0.25 + s.spinJitter * 0.5) + s.phase;
        const mm = multiply(translationMatrix(pos[0], pos[1], pos[2]),
          multiply(rotationY(lock), scaleMatrix(s.radius)));
        moon.mesh.bind(prog);
        gl.uniformMatrix4fv(prog.u('uProj'), false, proj);
        gl.uniformMatrix4fv(prog.u('uView'), false, view);
        gl.uniformMatrix4fv(prog.u('uModel'), false, mm);
        gl.uniformMatrix3fv(prog.u('uNormalMat'), false, normalMatrix(mm));
        gl.uniform3fv(prog.u('uSunDir'), sunArr);
        gl.uniform3fv(prog.u('uCamPos'), eyeArr);
        gl.uniform3fv(prog.u('uSkyColor'), sky);
        gl.uniform3fv(prog.u('uCityColor'), new Float32Array([0, 0, 0]));
        gl.uniform1f(prog.u('uAmbient'), ambient);
        gl.uniform1f(prog.u('uGlowStrength'), 0.0);
        gl.uniform1f(prog.u('uCityAmount'), 0.0);
        // A moon must not cast its own shadow, and the planet's shadow lands on it.
        gl.uniform1f(prog.u('uRingOn'), 0.0);
        gl.uniform3fv(prog.u('uMoons'), ZERO_MOONS);
        gl.uniform1fv(prog.u('uMoonRad'), ZERO_RADII);
        gl.uniform1f(prog.u('uDim'), dim);
        // Light bouncing off the planet, from the moon's point of view.
        const plen = Math.hypot(pos[0], pos[1], pos[2]) || 1;
        gl.uniform3f(prog.u('uShineDir'), -pos[0] / plen, -pos[1] / plen, -pos[2] / plen);
        gl.uniform3fv(prog.u('uShineColor'), shine);
        // Bright ice throws back more planetlight than carbon rubble does.
        gl.uniform1f(prog.u('uShine'), MOON_ALBEDO[s.type] ?? 0.8);
        gl.drawElements(gl.TRIANGLES, moon.mesh.count, gl.UNSIGNED_INT, 0);
      }
    }

    // --- atmosphere glow
    if (this.show.atmosphere) {
      const prog = this.programs.atmosphere.use();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.FRONT);
      this.atmoMesh.bind(prog);
      gl.uniformMatrix4fv(prog.u('uProj'), false, proj);
      gl.uniformMatrix4fv(prog.u('uView'), false, view);
      gl.uniformMatrix4fv(prog.u('uModel'), false, model);
      gl.uniform3fv(prog.u('uSunDir'), sunArr);
      gl.uniform3fv(prog.u('uCamPos'), eyeArr);
      gl.uniform3fv(prog.u('uColor'), sky);
      const style = world.planet.style;
      const density = style === 'barren' ? 0.05 : style === 'gas' ? 0.55 + world.params.atmosphere * 0.75 : 0.22 + world.params.atmosphere * 0.62;
      gl.uniform1f(prog.u('uDensity'), density);
      gl.drawElements(gl.TRIANGLES, this.atmoMesh.count, gl.UNSIGNED_INT, 0);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
  }

  capturePNG(scale = 2) {
    const canvas = this.canvas;
    const prevW = canvas.width;
    const prevH = canvas.height;
    const prevDpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * scale);
    const h = Math.round(canvas.clientHeight * scale);
    canvas.width = w;
    canvas.height = h;
    this.render(0);
    const url = canvas.toDataURL('image/png');
    canvas.width = prevW || Math.round(canvas.clientWidth * prevDpr);
    canvas.height = prevH || Math.round(canvas.clientHeight * prevDpr);
    this.render(0);
    return url;
  }
}

function hexRgb(rgb) {
  if (!rgb) return [0, 0, 0];
  return [rgb[0], rgb[1], rgb[2]];
}
const IDENT3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

// 3x3 slice of a column-major mat4, for uniforms that only need rotation.
function mat3Of(m) {
  return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]);
}

function transformDir(m, v) {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2],
  ];
}

function normalizeDir(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

// A moon rides a circular orbit inclined to the planet's equator, so it swings
// above and below the ecliptic and now and then lines up with the sun.
function moonPosition(spec, time, axialTilt) {
  const a = spec.phase + time * spec.speed;
  // Nodal precession: the orbit plane turns slowly, so the moon drifts through
  // eclipse seasons instead of lining up with the sun once and never again.
  const node = time * 0.021;
  const x1 = Math.cos(a) * spec.distance;
  const z1 = Math.sin(a) * spec.distance;
  // incline the orbit, then swing its node around the planet's axis, then tilt
  // the whole thing with the planet.
  const y2 = -z1 * Math.sin(spec.inclination);
  const z2 = z1 * Math.cos(spec.inclination);
  const x3 = x1 * Math.cos(node) + z2 * Math.sin(node);
  const z3 = -x1 * Math.sin(node) + z2 * Math.cos(node);
  const ct = Math.cos(axialTilt);
  const st = Math.sin(axialTilt);
  return [x3 * ct - y2 * st, x3 * st + y2 * ct, z3];
}
