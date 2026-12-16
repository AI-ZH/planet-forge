// App entry point: state, URL syncing, UI wiring, input handling.

import { PlanetRenderer } from './renderer.js';
import { generatePlanet, deriveParams, MOON_TYPES, moonPeriodHours, LOCK_RADIUS, ROCHE_WARN } from './planet.js';
import { PALETTES, getPalette, hexToRgb } from './palettes.js';
import { randomSeed, seedOfDay } from './seeds.js';
import { LANGS, detectLang, translate, normalizeLang } from './i18n.js';
import { exportGLB, downloadBlob, downloadDataURL } from './export.js';
import { composeCard } from './card.js';

const $ = (sel) => document.querySelector(sel);

const isSmallScreen = window.matchMedia('(max-width: 900px)').matches;

// Reduced motion is a preference, not just a CSS hint: the world starts still.
const DEFAULT_SPIN = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEFAULT_RES = isSmallScreen ? 5 : 6;

const state = {
  seed: randomSeed(),
  paletteId: 'terra',
  lang: detectLang(),
  sliders: { water: 50, relief: 50, continents: 50, clouds: 45, atmosphere: 55, sun: 122 },
  layers: { rings: null, moons: null, clouds: true, atmosphere: true, cityLights: true, autoRotate: DEFAULT_SPIN },
  resolution: DEFAULT_RES,
  // null entries mean "whatever the seed decided"; a filled entry pins that moon.
  moonConfig: { count: null, list: [null, null, null] },
  moonSel: 0,
};

const canvas = $('#stage');
const panel = $('#panel');
const app = $('#app');
const veil = $('#veil');
const toastEl = $('#toast');
const galleryEl = $('#gallery');
const galleryGrid = $('#gallery-grid');
const aboutEl = $('#about');

let renderer;
try {
  renderer = new PlanetRenderer(canvas);
} catch (err) {
  showFallback('unsupported');
  throw err;
}

// The GPU can also walk away mid-session (tab slept, driver reset): show the
// same way out rather than leave a dead black canvas.
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  showFallback('lost');
});

// A restored context has lost every GPU resource (programs, buffers,
// textures); rebuilding them in place is a full renderer re-init, so reload
// the seed-coded URL, which puts the exact same world back on screen.
canvas.addEventListener('webglcontextrestored', () => {
  location.reload();
});

// A styled page in the visitor's own language, with one way forward. The seed
// lives in the URL, so a reload puts the world back exactly where it was.
function showFallback(kind) {
  const lost = kind === 'lost';
  const say = (key) => translate(state.lang, key);
  const box = $('#fallback');
  if (!box) return;
  app.hidden = true;
  box.hidden = false;
  document.documentElement.lang = state.lang;
  const title = $('#fallback-title');
  const body = $('#fallback-body');
  title.textContent = say(lost ? 'fallbackLostTitle' : 'fallbackTitle');
  body.textContent = say(lost ? 'fallbackLostBody' : 'fallbackBody');
  box.querySelectorAll('[data-i18n]').forEach((el) => {
    if (el !== title && el !== body) el.textContent = say(el.dataset.i18n);
  });
  const tips = $('#fallback-tips');
  if (tips) tips.hidden = lost;          // a lost context is not a "your browser is old" problem
  const still = $('#fallback-still');
  if (still) still.alt = say('fallbackStill');
  const retry = $('#btn-fallback-retry');
  if (retry) retry.onclick = () => location.reload();
}

/* ------------------------------------------------------------------ world */

let rebuildTimer = 0;
let currentWorld = null;

function buildWorld({ veilMs = 0 } = {}) {
  const palette = getPalette(state.paletteId);
  const params = deriveParams(state.seed, {
    water: state.sliders.water / 100,
    ruggedness: state.sliders.relief / 100,
    continentScale: state.sliders.continents / 100,
    clouds: state.sliders.clouds / 100,
    atmosphere: state.sliders.atmosphere / 100,
    rings: state.layers.rings,
    moons: state.layers.moons,
    moonConfig: state.moonConfig,
  });
  // Airless worlds are read through their craters, so give them one extra
  // subdivision: rims stay sharp instead of melting into soft bumps.
  const detail = palette.style === 'barren' ? Math.min(7, state.resolution + 1) : state.resolution;
  const planet = generatePlanet({
    seed: state.seed,
    paletteId: state.paletteId,
    palette,
    resolution: detail,
    params,
  });
  const world = { planet, params, palette: planet.palette, stats: planet.stats };
  currentWorld = world;
  renderer.setWorld(world);
  renderer.show.clouds = state.layers.clouds;
  renderer.show.atmosphere = state.layers.atmosphere;
  renderer.show.cityLights = state.layers.cityLights;
  renderer.show.rings = state.layers.rings !== false;
  renderer.show.moons = state.layers.moons !== false;
  renderer.autoRotate = state.layers.autoRotate;

  updateStats(planet.stats);
  renderChips();
  renderMoonPanel();
  syncUrl();
  if (veilMs) {
    setTimeout(() => {
      veil.dataset.active = 'false';
    }, veilMs);
  }
}

function scheduleRebuild(delay = 130) {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => buildWorld(), delay);
}

let lastStats = null;

function updateStats(stats) {
  lastStats = stats;
  const gas = currentWorld?.planet?.style === 'gas';
  $('#stat-land').textContent = gas ? '—' : `${Math.round(stats.landFraction * 100)}%`;
  $('#stat-peak').textContent = gas ? '—' : `${stats.peakKm.toLocaleString()} km`;
  $('#stat-tris').textContent = stats.triangles.toLocaleString();
  const moons = currentWorld?.params?.moonCount ?? 0;
  $('#stat-moons-row').hidden = moons === 0;
  $('#stat-moons').textContent = moons ? `×${moons}` : '';
}

/* --------------------------------------------------------------------- url */

function syncUrl() {
  const p = new URLSearchParams();
  p.set('seed', state.seed);
  p.set('pal', state.paletteId);
  p.set('water', state.sliders.water);
  p.set('relief', state.sliders.relief);
  p.set('cont', state.sliders.continents);
  p.set('clouds', state.sliders.clouds);
  p.set('air', state.sliders.atmosphere);
  p.set('sun', state.sliders.sun);
  p.set('lang', state.lang);
  // Layer toggles and detail used to be lost on share — now they travel too.
  if (state.layers.rings !== null) p.set('rings', state.layers.rings ? 1 : 0);
  if (!state.layers.clouds) p.set('clouds', 0);
  if (!state.layers.atmosphere) p.set('atmo', 0);
  if (!state.layers.cityLights) p.set('cities', 0);
  if (state.layers.autoRotate !== DEFAULT_SPIN) p.set('spin', state.layers.autoRotate ? 1 : 0);
  if (state.resolution !== DEFAULT_RES) p.set('res', state.resolution);
  if (state.moonConfig.count !== null) p.set('moons', state.moonConfig.count);
  state.moonConfig.list.forEach((e, i) => {
    if (e) p.set(`m${i}`, `${e.size.toFixed(2)},${e.orbit.toFixed(2)},${e.type}`);
  });
  history.replaceState(null, '', `#${p.toString()}`);
}

function readUrl() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (!p.toString()) return false;
  const seed = p.get('seed');
  if (seed) state.seed = decodeURIComponent(seed);
  const pal = p.get('pal');
  if (pal && PALETTES.some((x) => x.id === pal)) state.paletteId = pal;
  for (const [key, short] of [['water', 'water'], ['relief', 'relief'], ['continents', 'cont'], ['clouds', 'clouds'], ['atmosphere', 'air'], ['sun', 'sun']]) {
    if (!p.has(short)) continue;
    const v = Number(p.get(short));
    if (Number.isFinite(v)) state.sliders[key] = Math.max(0, Math.min(key === 'sun' ? 360 : 100, v));
  }
  const lang = normalizeLang(p.get('lang'));
  if (lang) state.lang = lang;
  if (p.has('rings')) state.layers.rings = p.get('rings') !== '0';
  if (p.has('clouds')) state.layers.clouds = p.get('clouds') !== '0';
  if (p.has('atmo')) state.layers.atmosphere = p.get('atmo') !== '0';
  if (p.has('cities')) state.layers.cityLights = p.get('cities') !== '0';
  if (p.has('spin')) state.layers.autoRotate = p.get('spin') !== '0';
  if (p.has('res')) {
    const r = Number(p.get('res'));
    if (Number.isFinite(r)) state.resolution = Math.max(3, Math.min(7, Math.round(r)));
  }
  if (p.has('moons')) {
    const n = Number(p.get('moons'));
    if (Number.isFinite(n)) state.moonConfig.count = Math.max(0, Math.min(3, Math.round(n)));
  }
  for (let i = 0; i < 3; i++) {
    const raw = p.get(`m${i}`);
    if (!raw) continue;
    const [size, orbit, type] = raw.split(',');
    const e = {};
    if (Number.isFinite(Number(size))) e.size = Math.max(0.03, Math.min(0.3, Number(size)));
    if (Number.isFinite(Number(orbit))) e.orbit = Math.max(1.4, Math.min(4.6, Number(orbit)));
    if (MOON_TYPES.includes(type)) e.type = type;
    if (Object.keys(e).length) state.moonConfig.list[i] = e;
  }
  return true;
}

/* -------------------------------------------------------------------- i18n */

const langSelect = $('#lang');
for (const l of LANGS) {
  const opt = document.createElement('option');
  opt.value = l.code;
  opt.textContent = l.label;
  langSelect.appendChild(opt);
}
const langSelect2 = $('#lang-2');
for (const l of LANGS) {
  const opt = document.createElement('option');
  opt.value = l.code;
  opt.textContent = l.label;
  langSelect2.appendChild(opt);
}
for (const sel of [langSelect, langSelect2]) sel.addEventListener('change', () => {
  state.lang = sel.value;
  try {
    localStorage.setItem('planet-forge:lang', state.lang);
  } catch (e) { /* ignore */ }
  applyLang();
  syncUrl();
});

const t = (key) => translate(state.lang, key);

function applyLang() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPh);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const label = t(el.dataset.i18nTitle);
    el.title = label;
    el.setAttribute('aria-label', label);
  });
  langSelect.value = state.lang;
  langSelect2.value = state.lang;
  renderSwatches();
  renderChips();
  renderMoonPanel();
  renderCaption();
}

/* ----------------------------------------------------------------- widgets */

function renderSwatches() {
  const wrap = $('#swatches');
  wrap.innerHTML = '';
  for (const p of PALETTES) {
    const btn = document.createElement('button');
    btn.className = 'swatch';
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(p.id === state.paletteId));
    btn.title = t(`palette_${p.id}`);
    btn.setAttribute('aria-label', t(`palette_${p.id}`));
    btn.style.background = `radial-gradient(circle at 32% 28%, ${p.veg} 0%, ${p.dry} 42%, ${p.ocean[2]} 72%, ${p.ocean[0]} 100%)`;
    btn.dataset.palette = p.id;
    wrap.appendChild(btn);
  }
}

const chipDefs = [
  { key: 'rings', i18n: 'rings', rebuild: true },
  { key: 'moons', i18n: 'moons', rebuild: true },
  { key: 'clouds', i18n: 'clouds' },
  { key: 'atmosphere', i18n: 'atmosphere' },
  { key: 'cityLights', i18n: 'cityLights' },
  { key: 'autoRotate', i18n: 'autoRotate' },
];

function chipPressed(key) {
  if (key === 'rings') return state.layers.rings === null ? Boolean(currentWorld?.params.hasRings) : state.layers.rings;
  if (key === 'moons') return Boolean(currentWorld?.params.moonCount);
  return Boolean(state.layers[key]);
}

function renderChips() {
  const wrap = $('#chips');
  wrap.innerHTML = '';
  for (const def of chipDefs) {
    const btn = document.createElement('button');
    btn.className = 'chip';
    btn.type = 'button';
    btn.dataset.chip = def.key;
    btn.setAttribute('aria-pressed', String(chipPressed(def.key)));
    btn.textContent = t(def.i18n);
    wrap.appendChild(btn);
  }
}

$('#chips').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-chip]');
  if (!btn) return;
  const key = btn.dataset.chip;
  const next = !chipPressed(key);
  if (key === 'rings') {
    state.layers.rings = next;
    buildWorld();
  } else if (key === 'moons') {
    state.moonConfig.count = next ? null : 0;
    state.layers.moons = null;
    refreshMoons();
  } else {
    state.layers[key] = next;
    renderer.show.clouds = state.layers.clouds;
    renderer.show.atmosphere = state.layers.atmosphere;
    renderer.show.cityLights = state.layers.cityLights;
    renderer.autoRotate = state.layers.autoRotate;
    syncUrl();
  }
  renderChips();
});

/* ------------------------------------------------------------------- moons */

// The panel edits one moon at a time; untouched moons keep whatever the seed
// rolled. Sliders write into moonConfig, then only the satellites rebuild —
// the planet mesh never regenerates for an orbit tweak.
function refreshMoons() {
  if (!currentWorld) return;
  const palette = getPalette(state.paletteId);
  currentWorld.params = deriveParams(state.seed, {
    water: state.sliders.water / 100,
    ruggedness: state.sliders.relief / 100,
    continentScale: state.sliders.continents / 100,
    clouds: state.sliders.clouds / 100,
    atmosphere: state.sliders.atmosphere / 100,
    rings: state.layers.rings,
    moons: state.layers.moons,
    moonConfig: state.moonConfig,
  });
  renderer.show.moons = currentWorld.params.moonCount > 0 && state.layers.moons !== false;
  renderer.updateMoons(currentWorld);
  updateStats(currentWorld.stats);
  renderChips();
  renderMoonPanel();
  syncUrl();
}

function pinMoon(i) {
  const cur = currentWorld.params.moons[i];
  if (!state.moonConfig.list[i]) {
    state.moonConfig.list[i] = { size: cur.radius, orbit: cur.distance, type: cur.type };
  }
  return state.moonConfig.list[i];
}

function renderMoonPanel() {
  const panelEl = $('#moon-panel');
  if (!panelEl || !currentWorld) return;
  const count = currentWorld.params.moonCount;
  const cfgCount = state.moonConfig.count;

  const countWrap = $('#moon-count');
  countWrap.innerHTML = '';
  for (const val of [null, 0, 1, 2, 3]) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.type = 'button';
    b.dataset.mcount = val === null ? 'auto' : String(val);
    b.setAttribute('aria-pressed', String(cfgCount === val));
    b.textContent = val === null ? t('moonAuto') : String(val);
    countWrap.appendChild(b);
  }

  const tabs = $('#moon-tabs');
  tabs.innerHTML = '';
  state.moonSel = Math.max(0, Math.min(state.moonSel, Math.max(0, count - 1)));
  for (let i = 0; i < count; i++) {
    const b = document.createElement('button');
    b.className = 'moon-tab';
    b.type = 'button';
    b.dataset.mtab = String(i);
    b.setAttribute('aria-pressed', String(i === state.moonSel));
    b.textContent = String(i + 1);
    tabs.appendChild(b);
  }

  const controls = $('#moon-controls');
  controls.hidden = count === 0;
  tabs.hidden = count < 2;
  if (count === 0) return;

  const m = currentWorld.params.moons[state.moonSel];
  const sizeInput = $('#moon-size');
  const orbitInput = $('#moon-orbit');
  sizeInput.value = Math.round(m.radius * 100);
  orbitInput.value = Math.round(m.distance * 100);
  paintSlider(sizeInput);
  paintSlider(orbitInput);

  const types = $('#moon-types');
  types.innerHTML = '';
  for (const ty of MOON_TYPES) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.type = 'button';
    b.dataset.mtype = ty;
    b.setAttribute('aria-pressed', String(m.type === ty));
    b.textContent = t(`moon_${ty}`);
    types.appendChild(b);
  }

  // Real units, Earth-mass primary: diameter in km, semi-major axis in planet
  // radii, period from Kepler — the same law the animation obeys.
  const km = Math.round(m.radius * 2 * 6371).toLocaleString();
  const hours = moonPeriodHours(m.distance);
  const period = hours < 10 ? hours.toFixed(1) : Math.round(hours).toLocaleString();
  const spin = m.distance < LOCK_RADIUS ? t('moonLocked') : t('moonFree');
  $('#moon-info').textContent = `Ø ${km} km · a ${m.distance.toFixed(2)} R⊕ · T ${period} h · ${spin}`;
  $('#moon-warn').hidden = m.distance >= ROCHE_WARN;
}

$('#moon-count').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mcount]');
  if (!b) return;
  const v = b.dataset.mcount;
  state.moonConfig.count = v === 'auto' ? null : Number(v);
  state.layers.moons = null;
  refreshMoons();
});

$('#moon-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mtab]');
  if (!b) return;
  state.moonSel = Number(b.dataset.mtab);
  renderMoonPanel();
});

$('#moon-types').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mtype]');
  if (!b) return;
  pinMoon(state.moonSel).type = b.dataset.mtype;
  refreshMoons();
});

for (const [sel, key, scale] of [['#moon-size', 'size', 100], ['#moon-orbit', 'orbit', 100]]) {
  const input = $(sel);
  input.addEventListener('input', () => {
    pinMoon(state.moonSel)[key] = Number(input.value) / scale;
    paintSlider(input);
    refreshMoons();
  });
}

function renderCaption() {
  const el = $('#seed-caption');
  el.innerHTML = `★ ${t('seedOfDay')} · <b>${seedOfDay()}</b>`;
  el.style.cursor = 'pointer';
}

$('#seed-caption').addEventListener('click', () => {
  state.seed = seedOfDay();
  $('#seed').value = state.seed;
  buildWorld();
});

/* ------------------------------------------------------------------ inputs */

const seedInput = $('#seed');
seedInput.value = state.seed;
seedInput.addEventListener('change', () => {
  const v = seedInput.value.trim();
  if (!v) return;
  state.seed = v;
  buildWorld();
});

function nextSeed() {
  state.seed = randomSeed();
  seedInput.value = state.seed;
  renderer.userZoomed = false;
  buildWorld();
}

$('#btn-random').addEventListener('click', nextSeed);

const sliderMap = {
  water: '#water',
  relief: '#relief',
  continents: '#continents',
  clouds: '#clouds',
  atmosphere: '#atmosphere',
  sun: '#sun',
};

function paintSlider(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const pct = ((Number(input.value) - min) / (max - min)) * 100;
  input.style.setProperty('--fill', `${pct}%`);
}

for (const [key, sel] of Object.entries(sliderMap)) {
  const input = $(sel);
  input.value = state.sliders[key];
  paintSlider(input);
  input.addEventListener('input', () => {
    state.sliders[key] = Number(input.value);
    paintSlider(input);
    if (key === 'sun') {
      renderer.sunAzimuth = (state.sliders.sun / 360) * Math.PI * 2;
      syncUrl();
    } else if (key === 'clouds' || key === 'atmosphere') {
      if (currentWorld) {
        currentWorld.params.cloudCover = state.sliders.clouds / 100;
        currentWorld.params.atmosphere = state.sliders.atmosphere / 100;
      }
      syncUrl();
    } else {
      scheduleRebuild();
    }
  });
}

$('#swatches').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-palette]');
  if (!btn) return;
  state.paletteId = btn.dataset.palette;
  renderSwatches();
  buildWorld();
});

$('#btn-collapse').addEventListener('click', () => {
  app.classList.add('ui-hidden');
});

// The sun icon next to the seed re-aims the light (and its slider) at a fresh
// random angle — a cheap way to make the same world read completely differently.
$('#btn-sun').addEventListener('click', () => {
  const angle = Math.floor(Math.random() * 360);
  state.sliders.sun = angle;
  const input = $('#sun');
  input.value = angle;
  paintSlider(input);
  renderer.sunAzimuth = (angle / 360) * Math.PI * 2;
  syncUrl();
  toast(t('randomSun'));
});

canvas.addEventListener('click', (e) => {
  // Any click brings the interface back after it was hidden.
  if (app.classList.contains('ui-hidden')) {
    app.classList.remove('ui-hidden');
    e.stopPropagation();
  }
}, true);

/* ---------------------------------------------------------------- gestures */

const pointers = new Map();
let lastPinch = 0;

canvas.addEventListener('pointerdown', (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* synthetic or stale pointer */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) tapStart = { x: e.clientX, y: e.clientY };
  else tapStart = null;
});

canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 1) {
    renderer.orbit(dx * 0.006, dy * 0.006);
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (lastPinch) renderer.zoom((lastPinch - dist) * 0.004);
    lastPinch = dist;
  }
});

// A tap that never turned into a drag, twice in quick succession, means "put the
// view back" — the gesture people expect when they have spun the world askew.
let lastTap = { t: 0, x: 0, y: 0 };
let tapStart = null;

function endPointer(e) {
  const moved = tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y);
  tapStart = null;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) lastPinch = 0;
  if (e.type === 'pointercancel' || pointers.size > 0) return;
  if (moved != null && moved > 9) { lastTap.t = 0; return; }
  if (e.pointerType === 'mouse') return;
  const now = performance.now();
  if (now - lastTap.t < 340 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 34) {
    lastTap.t = 0;
    renderer.resetView();
  } else {
    lastTap = { t: now, x: e.clientX, y: e.clientY };
  }
}

canvas.addEventListener('dblclick', () => renderer.resetView());
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  renderer.zoom(Math.sign(e.deltaY) * 0.08);
}, { passive: false });

/* ----------------------------------------------------------------- actions */

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

async function share() {
  syncUrl();
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    toast(t('copied'));
  } catch (err) {
    window.prompt(t('copied'), url);
  }
}

function cardSpec() {
  const gas = currentWorld?.planet?.style === 'gas';
  const s = lastStats || {};
  const stats = [];
  if (!gas) {
    stats.push(`${t('land')} ${Math.round((s.landFraction ?? 0) * 100)}%`);
    stats.push(`${t('peak')} ${Math.round(s.peakKm ?? 0).toLocaleString()} km`);
  }
  const moons = currentWorld?.params?.moonCount ?? 0;
  if (moons) stats.push(`${t('moons')} ×${moons}`);
  return {
    seed: state.seed,
    type: t(`palette_${state.paletteId}`),
    stats: stats.join('   ·   '),
    params: [
      `${t('water')} ${state.sliders.water}`,
      `${t('relief')} ${state.sliders.relief}`,
      `${t('continents')} ${state.sliders.continents}`,
      `${t('clouds')} ${state.sliders.clouds}`,
      `${t('sun')} ${state.sliders.sun}`,
    ].join('  ·  '),
    url: /localhost|127\.0\.0\.1/.test(location.host)
      ? 'ai-zh.github.io/planet-forge'
      : location.host + location.pathname.replace(/index\.html$/, ''),
    tagline: '',
  };
}

async function savePNG() {
  const scale = Math.max(1, Math.min(3, 1500 / Math.max(320, canvas.clientWidth)));
  const dataUrl = renderer.capturePNG(scale);
  let card = null;
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = dataUrl;
    });
    card = composeCard(img, cardSpec());
  } catch (err) {
    card = null;
  }
  const out = card ? card.toDataURL('image/png') : dataUrl;
  downloadDataURL(`planet-forge-${slug(state.seed)}.png`, out);
}

function saveGLB() {
  if (!currentWorld) return;
  const blob = exportGLB(currentWorld.planet, `Planet ${state.seed}`);
  downloadBlob(`planet-forge-${slug(state.seed)}.glb`, blob);
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'world';

$('#btn-png').addEventListener('click', savePNG);
$('#btn-glb').addEventListener('click', saveGLB);
$('#btn-share').addEventListener('click', share);
$('#btn-about').addEventListener('click', () => { aboutEl.hidden = false; });
$('#btn-close-about').addEventListener('click', () => { aboutEl.hidden = true; });
$('#btn-close-gallery').addEventListener('click', () => { galleryEl.hidden = true; });
$('#btn-shuffle').addEventListener('click', () => fillGallery());
$('#btn-gallery').addEventListener('click', () => openGallery());
$('#btn-gallery-2').addEventListener('click', () => { if (panel.classList.contains('open')) closeSheet(); openGallery(); });
$('#btn-png-2').addEventListener('click', savePNG);
$('#btn-share-2').addEventListener('click', share);

/* ----------------------------------------------------------------- gallery */

let galleryRenderer = null;

function openGallery() {
  galleryEl.hidden = false;
  if (!galleryRenderer) {
    try {
      const c = document.createElement('canvas');
      c.width = 480;
      c.height = 360;
      galleryRenderer = new PlanetRenderer(c);
      galleryRenderer.autoRotate = false;
      galleryRenderer.show = { clouds: true, atmosphere: true, rings: true, moons: true, cityLights: true };
    } catch (err) {
      galleryGrid.innerHTML = '<p style="color:#93a1b5">Gallery requires WebGL2.</p>';
      return;
    }
  }
  fillGallery();
}

function makeCard(item) {
  const card = document.createElement('button');
  card.className = 'card loading';
  card.type = 'button';
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = 360;
  const meta = document.createElement('div');
  meta.className = 'card-meta';
  meta.innerHTML = `<b>${item.seed}</b><span>${t(`palette_${item.paletteId}`)}</span>`;
  card.append(c, meta);
  card.addEventListener('click', () => {
    state.seed = item.seed;
    state.paletteId = item.paletteId;
    seedInput.value = item.seed;
    renderSwatches();
    galleryEl.hidden = true;
    buildWorld();
  });
  return card;
}

async function fillGallery() {
  galleryGrid.innerHTML = '';
  const items = Array.from({ length: 12 }, () => ({
    seed: randomSeed(),
    paletteId: PALETTES[Math.floor(Math.random() * PALETTES.length)].id,
  }));

  for (const item of items) {
    const card = makeCard(item);
    galleryGrid.appendChild(card);
    await new Promise((r) => setTimeout(r, 12));
    try {
      const palette = getPalette(item.paletteId);
      const params = deriveParams(item.seed, { water: 0.5, ruggedness: 0.55, continentScale: 0.5, clouds: 0.55, atmosphere: 0.6 });
      const planet = generatePlanet({
        seed: item.seed,
        paletteId: item.paletteId,
        palette,
        resolution: 4,
        params,
      });
      galleryRenderer.setWorld({ planet, params, palette: planet.palette, stats: planet.stats });
      const yaw = 0.5 + Math.random() * 0.9;
      galleryRenderer.camera = { yaw, pitch: 0.12 + Math.random() * 0.2, distance: 3.0, target: 3.0 };
      // light each thumbnail from the camera side so it reads well at card size
      galleryRenderer.sunAzimuth = Math.PI / 2 - yaw + 0.55;
      galleryRenderer.time = Math.random() * 40;
      galleryRenderer.canvas.width = 480;
      galleryRenderer.canvas.height = 360;
      galleryRenderer.render(0);
      const ctx = card.querySelector('canvas').getContext('2d');
      ctx.drawImage(galleryRenderer.canvas, 0, 0, 480, 360);
      card.classList.remove('loading');
    } catch (err) {
      card.classList.remove('loading');
    }
  }
}

/* ----------------------------------------------------------------- the loop */

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - frame.last || 16) / 1000));
  frame.last = now;
  renderer.resize();
  renderer.render(dt);
  requestAnimationFrame(frame);
}

window.addEventListener('keydown', (e) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if (typing) return;
  if (e.code === 'Space') {
    e.preventDefault();
    nextSeed();
  } else if (e.key === 'h' || e.key === 'H') {
    app.classList.toggle('ui-hidden');
  } else if (e.key === 'g' || e.key === 'G') {
    galleryEl.hidden ? openGallery() : (galleryEl.hidden = true);
  } else if (e.key === 's' || e.key === 'S') {
    savePNG();
  } else if (/^[1-9]$/.test(e.key) || e.key === '0') {
    const idx = e.key === '0' ? 9 : Number(e.key) - 1;
    const pal = PALETTES[idx];
    if (!pal) return;
    if (pal) {
      state.paletteId = pal.id;
      renderSwatches();
      buildWorld();
    }
  } else if (e.key === 'Escape') {
    galleryEl.hidden = true;
    aboutEl.hidden = true;
    if (panel.classList.contains('open')) closeSheet();
  }
});

window.addEventListener('resize', () => {
  renderer.resize();
});

// Mobile URL bars and the on-screen keyboard move the layout viewport without
// always firing a usable window resize; visualViewport reports the real size.
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => renderer.resize());
}

/* ----------------------------------------------------------------- bootstrap */

readUrl();
seedInput.value = state.seed;
const bootHash = new URLSearchParams(location.hash.replace(/^#/, ''));
const wantGallery = bootHash.get('view') === 'gallery';
const openPanel = bootHash.get('view') === 'panel';
const cinemaMode = bootHash.get('view') === 'cinema';
renderer.sunAzimuth = (state.sliders.sun / 360) * Math.PI * 2;
applyLang();
for (const [key, sel] of Object.entries(sliderMap)) {
  const input = $(sel);
  input.value = state.sliders[key];
  paintSlider(input);
}

veil.dataset.active = 'true';
requestAnimationFrame(() => {
  buildWorld({ veilMs: 900 });
  requestAnimationFrame(frame);
  if (wantGallery) setTimeout(() => openGallery(), 400);
  if (openPanel) openSheet(false);
  if (cinemaMode) app.classList.add('ui-hidden');
});

// Mobile: the control panel is a bottom sheet. The renderer lifts its framing
// while the sheet is up, so the world under your thumb stays in view.
const narrowQuery = window.matchMedia('(max-width: 900px)');
function syncSheet() {
  renderer.sheetInsetTarget = narrowQuery.matches && panel.classList.contains('open') ? 1 : 0;
}
/* ---- bottom sheet gestures -------------------------------------------------
   One gesture, two directions. Pull the grip up and the sheet grows towards
   full height; push it down and it leaves. The finger owns the sheet while it
   is down (no transition), the release settles on the nearest snap point using
   the throw speed, and clicks that were really drags never reach the controls.
   A downward pull that begins mid-scroll belongs to the list, not the sheet.
---------------------------------------------------------------------------- */
const fabPanel = $('#fab-panel');
const SHEET_HALF = 0.6, SHEET_FULL = 0.88;
const sheet = { id: null, active: false, mode: null, startX: 0, startY: 0, startH: 0, scrollTop0: 0, fromGrip: false, v: 0, lastY: 0, lastT: 0 };
let sheetExpanded = false;
let swallowClickUntil = 0;

/* ---- desktop dock collapse --------------------------------------------------
   In the 901–1100 px band the 296 px dock covers roughly a third of the globe.
   It slides away and the FAB recalls it; the choice persists. A first visit in
   that band starts collapsed, consistent with the phone sheet being closed.
---------------------------------------------------------------------------- */
const PANEL_COLLAPSE_KEY = 'planet-forge:panel-collapsed';
const tightDesktopQuery = window.matchMedia('(min-width: 901px) and (max-width: 1100px)');
let panelCollapsed = (() => {
  try {
    const saved = localStorage.getItem(PANEL_COLLAPSE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch (_) { /* storage unavailable: use the viewport default */ }
  return tightDesktopQuery.matches;
})();

function syncDesktopDock() {
  const desktop = !narrowQuery.matches;
  const collapsed = desktop && panelCollapsed;
  panel.classList.toggle('collapsed', collapsed);
  document.body.classList.toggle('panel-collapsed', collapsed);
  if (desktop) {
    fabPanel.setAttribute('aria-expanded', String(!panelCollapsed));
    // Only the tight band reframes around the dock; wide screens have room.
    renderer.panelInsetTarget = (!panelCollapsed && tightDesktopQuery.matches) ? 1 : 0;
  } else {
    renderer.panelInsetTarget = 0;
  }
}

function setDesktopCollapsed(v) {
  panelCollapsed = !!v;
  try { localStorage.setItem(PANEL_COLLAPSE_KEY, panelCollapsed ? '1' : '0'); } catch (_) {}
  syncDesktopDock();
}

$('#btn-panel-collapse').addEventListener('click', () => setDesktopCollapsed(true));
if (tightDesktopQuery.addEventListener) {
  tightDesktopQuery.addEventListener('change', syncDesktopDock);
} else if (tightDesktopQuery.addListener) {
  tightDesktopQuery.addListener(syncDesktopDock);
}
syncDesktopDock();

const viewH = () => window.innerHeight || document.documentElement.clientHeight;
const snapHeight = (full) => Math.round(viewH() * (full ? SHEET_FULL : SHEET_HALF));
// Read the inline height first: it is what the finger produced, while the
// rendered box can still be mid-transition.
const currentSheetH = () => parseFloat(panel.style.height) || panel.getBoundingClientRect().height;
const sheetIsFull = () => currentSheetH() > viewH() * 0.7;

function applySheetHeight() {
  if (!narrowQuery.matches) { panel.style.height = ''; panel.style.maxHeight = ''; return; }
  const h = snapHeight(sheetExpanded);
  panel.style.height = h + 'px';
  panel.style.maxHeight = h + 'px';
}
function openSheet(expand) {
  sheetExpanded = !!expand;
  panel.classList.add('open');
  fabPanel.setAttribute('aria-expanded', 'true');
  applySheetHeight();
  syncSheet();
}
function closeSheet() {
  panel.classList.remove('open');
  fabPanel.setAttribute('aria-expanded', 'false');
  sheetExpanded = false;
  syncSheet();
  // the exit transition clears the pixel height; the timer is the safety net
  setTimeout(() => {
    if (!panel.classList.contains('open')) { panel.style.height = ''; panel.style.maxHeight = ''; }
  }, 420);
}

panel.addEventListener('pointerdown', (e) => {
  if (!narrowQuery.matches || !panel.classList.contains('open')) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  sheet.id = e.pointerId;
  sheet.active = false;
  sheet.mode = null;
  sheet.startX = e.clientX;
  sheet.startY = e.clientY;
  sheet.lastY = e.clientY;
  sheet.lastT = e.timeStamp || performance.now();
  sheet.startH = panel.getBoundingClientRect().height;
  sheet.scrollTop0 = panel.scrollTop;
  sheet.fromGrip = !!e.target.closest('.panel-handle');
  sheet.v = 0;
  swallowClickUntil = 0;
}, { passive: true });

// Tracked on the window: once the finger leaves the sheet it must keep driving it.
window.addEventListener('pointermove', (e) => {
  if (sheet.id === null || sheet.id !== e.pointerId) return;
  const dy = e.clientY - sheet.startY;
  const dx = e.clientX - sheet.startX;
  if (!sheet.active) {
    if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
    if (Math.abs(dx) > Math.abs(dy)) { sheet.id = null; return; }  // sideways: let the control have it
    const grow = dy < 0;
    if (!sheet.fromGrip && (grow || sheet.scrollTop0 > 0)) { sheet.id = null; return; }
    sheet.mode = grow ? 'grow' : 'shrink';
    sheet.active = true;
    panel.classList.add('dragging');
    try { panel.setPointerCapture(e.pointerId); } catch (_) {}
  }
  const t = e.timeStamp || performance.now();
  const dt = t - sheet.lastT;
  if (dt > 0) sheet.v = (e.clientY - sheet.lastY) / dt;   // px per ms
  sheet.lastY = e.clientY;
  sheet.lastT = t;
  if (sheet.mode === 'shrink') {
    panel.style.transform = `translateY(${dy > 0 ? dy : dy * 0.2}px)`;
  } else {
    const h = Math.max(sheet.startH, Math.min(viewH() * SHEET_FULL, sheet.startH - dy));
    panel.style.height = h + 'px';
    panel.style.maxHeight = h + 'px';
  }
  if (e.cancelable) e.preventDefault();
}, { passive: false });

function endSheetDrag(e) {
  if (sheet.id === null) return;
  if (e.pointerId !== undefined && e.pointerId !== sheet.id) return;
  const wasActive = sheet.active, mode = sheet.mode, v = sheet.v;
  const dy = (e.clientY === undefined ? sheet.lastY : e.clientY) - sheet.startY;
  sheet.id = null; sheet.active = false; sheet.mode = null;
  if (!wasActive) return;
  panel.classList.remove('dragging');
  panel.style.transform = '';
  swallowClickUntil = performance.now() + 400;
  if (mode === 'shrink') {
    const half = snapHeight(false);
    if (dy > half * 0.24 || v > 0.45) { closeSheet(); return; }
    sheetExpanded = false;
  } else {
    sheetExpanded = sheetIsFull() || v < -0.4;
  }
  applySheetHeight();
  syncSheet();
}
window.addEventListener('pointerup', endSheetDrag);
window.addEventListener('pointercancel', endSheetDrag);

// A drag must never also count as a tap on whatever sat under the finger.
panel.addEventListener('click', (e) => {
  if (performance.now() < swallowClickUntil) { e.preventDefault(); e.stopPropagation(); }
}, true);

$('#fab-panel').addEventListener('click', () => {
  // Above the phone breakpoint the same FAB recalls the collapsed desktop dock.
  if (!narrowQuery.matches) { setDesktopCollapsed(false); return; }
  if (panel.classList.contains('open')) closeSheet(); else openSheet(false);
});
$('#panel-handle').addEventListener('click', () => {
  if (!panel.classList.contains('open')) { openSheet(true); return; }
  // read the real height instead of trusting a flag: tapping always flips what you see
  sheetExpanded = !sheetIsFull();
  applySheetHeight();
});
window.addEventListener('resize', () => {
  syncDesktopDock();
  if (!narrowQuery.matches || !panel.classList.contains('open')) {
    panel.style.height = '';
    panel.style.maxHeight = '';
    return;
  }
  panel.classList.add('dragging');           // re-measure without animating
  applySheetHeight();
  requestAnimationFrame(() => panel.classList.remove('dragging'));
});
narrowQuery.addEventListener('change', () => {
  if (!narrowQuery.matches) { panel.style.height = ''; panel.style.maxHeight = ''; }
  syncSheet();
  syncDesktopDock();
});
panel.addEventListener('transitionend', (e) => {
  if (e.propertyName !== 'transform') return;
  if (!panel.classList.contains('open')) {   // drop the pixel height once it is off-screen
    panel.style.height = '';
    panel.style.maxHeight = '';
  }
  syncSheet();
});

/* ---- first-run touch hint ---------------------------------------------------
   A phone shows no controls and no keyboard shortcuts, so nothing tells a new
   visitor the planet can be spun. Show the pill once, drop it on first touch,
   and remember that it was seen.
---------------------------------------------------------------------------- */
(() => {
  const hint = $('#hint-touch');
  if (!hint || !narrowQuery.matches || panel.classList.contains('open') || openPanel || cinemaMode) return;
  let seen = false;
  try { seen = !!localStorage.getItem('planet-forge:gesture-hint'); } catch (_) { seen = true; }
  if (seen) return;
  hint.hidden = false;
  requestAnimationFrame(() => hint.classList.add('show'));
  let gone = false;
  const dismiss = () => {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    hint.classList.remove('show');
    try { localStorage.setItem('planet-forge:gesture-hint', '1'); } catch (_) {}
    setTimeout(() => { hint.hidden = true; }, 500);
  };
  const timer = setTimeout(dismiss, 6000);
  canvas.addEventListener('pointerdown', dismiss, { passive: true });
})();