// App entry point: state, URL syncing, UI wiring, input handling.

import { PlanetRenderer } from './renderer.js';
import { generatePlanet, deriveParams } from './planet.js';
import { PALETTES, getPalette, hexToRgb } from './palettes.js';
import { randomSeed, seedOfDay } from './seeds.js';
import { LANGS, detectLang, translate, normalizeLang } from './i18n.js';
import { exportGLB, downloadBlob, downloadDataURL } from './export.js';
import { composeCard } from './card.js';

const $ = (sel) => document.querySelector(sel);

const isSmallScreen = window.matchMedia('(max-width: 900px)').matches;

const state = {
  seed: randomSeed(),
  paletteId: 'terra',
  lang: detectLang(),
  sliders: { water: 50, relief: 50, continents: 50, clouds: 45, atmosphere: 55, sun: 122 },
  layers: { rings: null, moons: null, clouds: true, atmosphere: true, cityLights: true, autoRotate: true },
  resolution: isSmallScreen ? 5 : 6,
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
  document.body.innerHTML =
    '<p style="color:#dfe8f5;font:14px/1.6 sans-serif;padding:40px;max-width:520px;margin:auto">' +
    'Planet Forge needs WebGL2, which this browser or device does not provide.</p>';
  throw err;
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
  if (key === 'moons') return state.layers.moons === null ? Boolean(currentWorld?.params.moonCount) : state.layers.moons > 0;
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
    state.layers.moons = next ? 1 : 0;
    buildWorld();
  } else {
    state.layers[key] = next;
    renderer.show.clouds = state.layers.clouds;
    renderer.show.atmosphere = state.layers.atmosphere;
    renderer.show.cityLights = state.layers.cityLights;
    renderer.autoRotate = state.layers.autoRotate;
  }
  renderChips();
});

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
$('#btn-gallery-2').addEventListener('click', () => { panel.classList.remove('open'); openGallery(); });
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
    panel.classList.remove('open');
  }
});

window.addEventListener('resize', () => {
  renderer.resize();
});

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
  if (openPanel) { panel.classList.add('open'); syncSheet(); }
  if (cinemaMode) app.classList.add('ui-hidden');
});

// Mobile: the control panel is a bottom sheet. The renderer lifts its framing
// while the sheet is up, so the world under your thumb stays in view.
const narrowQuery = window.matchMedia('(max-width: 900px)');
function syncSheet() {
  renderer.sheetInsetTarget = narrowQuery.matches && panel.classList.contains('open') ? 1 : 0;
}
// Swipe the sheet down to dismiss it, the way a native bottom sheet behaves.
const drag = { active: false, startY: 0, dy: 0, id: null };
panel.addEventListener('pointerdown', (e) => {
  if (!narrowQuery.matches || !panel.classList.contains('open')) return;
  const onHandle = !!e.target.closest('.panel-handle');
  if (!onHandle && panel.scrollTop > 0) return;
  drag.active = true;
  drag.startY = e.clientY;
  drag.dy = 0;
  drag.id = e.pointerId;
  panel.style.transition = 'none';
  try { panel.setPointerCapture(e.pointerId); } catch (_) {}
});
panel.addEventListener('pointermove', (e) => {
  if (!drag.active || e.pointerId !== drag.id) return;
  drag.dy = Math.max(0, e.clientY - drag.startY);
  panel.style.transform = `translateY(${drag.dy}px)`;
});
function endDrag(e) {
  if (!drag.active || (e && e.pointerId !== drag.id)) return;
  drag.active = false;
  panel.style.transition = '';
  panel.style.transform = '';
  if (drag.dy > 90) {
    panel.classList.remove('open');
    syncSheet();
  }
  drag.dy = 0;
}
panel.addEventListener('pointerup', endDrag);
panel.addEventListener('pointercancel', endDrag);
$('#fab-panel').addEventListener('click', () => { panel.classList.toggle('open'); syncSheet(); });
$('#panel-handle').addEventListener('click', () => { panel.classList.toggle('open'); syncSheet(); });
narrowQuery.addEventListener('change', syncSheet);
panel.addEventListener('transitionend', syncSheet);