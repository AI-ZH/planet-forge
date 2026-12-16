# Planet Forge

**A free, open-source procedural planet generator that runs entirely in your browser.**  
One seed in, a whole world out — oceans, continents, snow lines, rings, moons and city lights on the night side.

<p align="center">
  <img src="assets/demo.gif" alt="Four worlds turning in Planet Forge: a ringed ocean world, a gas giant, a lava world and a lunar eclipse" width="880">
</p>

<p align="center">
  <a href="https://ai-zh.github.io/planet-forge/"><img alt="Live demo" src="https://img.shields.io/badge/live_demo-open_in_browser-7cc9ff?style=for-the-badge"></a>
  <a href="https://github.com/AI-ZH/planet-forge/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/AI-ZH/planet-forge?style=for-the-badge&color=7cc9ff&labelColor=1a1f2b"></a>
</p>

<p align="center">
  <img alt="license MIT" src="https://img.shields.io/badge/license-MIT-blue">
  <img alt="zero dependencies" src="https://img.shields.io/badge/dependencies-0-brightgreen">
  <img alt="WebGL 2" src="https://img.shields.io/badge/WebGL-2.0-orange">
  <img alt="languages" src="https://img.shields.io/badge/i18n-10_languages-blueviolet">
  <img alt="no build step" src="https://img.shields.io/badge/build-none-lightgrey">
</p>

<p align="center"><b><a href="https://ai-zh.github.io/planet-forge/">Open Planet Forge →</a></b><br>
<sub>no install · no sign-up · no API key · runs on your phone</sub></p>

<p align="center"><sub>Everything above is raw output from the app — no compositing, no post-processing.<br>
A ringed ocean world with three moons · a gas giant · a lava world · a lunar eclipse.</sub></p>

<p align="center">If one of these worlds is worth keeping, a ⭐ helps the next person find Planet Forge.</p>


---

## Why it exists

Most "planet generators" are either heavy Unity projects, paid SaaS toys, or a shader demo with one slider.
Planet Forge tries to be the fun middle ground: **a complete little world-building toy in about 4,100 lines of vanilla JavaScript**, with zero dependencies, no build step and no backend.

Everything is deterministic. The same seed produces the same planet, forever, on any device — so every world is a link you can share.

```
https://ai-zh.github.io/planet-forge/#seed=quiet-atlas-750&pal=terra&water=52&relief=58&clouds=42&sun=122
```

Paste that anywhere and the recipient sees *this* world, not a random one.

## What you can do

- 🌍 **Forge a world** from a seed like `quiet-atlas-750` — continents, coastlines, mountain ranges, deserts, forests, polar caps.
- 🎛️ **Shape it live** — oceans, relief, continent scale, cloud cover, atmosphere, sunlight angle.
- 🪐 **Dress it up** — rings, drifting clouds, an atmospheric halo, city lights that appear on the dark side.
- 🌙 **Build the system** — up to three moons, each with its own diameter, orbit and family (rocky, icy, volcanic, carbonaceous). Orbits obey Kepler's third law, close moons are tidally locked, and a moon sliding into the planet's shadow turns copper — but only if the world has an atmosphere to refract the light.
- 🎨 **Eleven world types** — Terra, Verdant, Arid, Cryo, Ember, Nebula, Pelagic, Toxic, **Gas giant**, **Molten** and **Airless**.
- 🔗 **Share the exact world** — the URL contains the seed and every slider. Send a link, get the same planet back.
- 📸 **Export** a share card — the frame plus its seed, land and peak figures and the slider values that made it — or a `.glb` mesh you can drop into Blender / three.js / Unity.
- 🖼️ **Explore mode** — a wall of 12 random worlds; click one and it becomes yours.
- 🗣️ **Ten languages** — auto-detected from the browser, switchable at any time, remembered locally.
- ⌨️ **Keyboard-first** — `Space` for a new world, `H` for a clean view, `1`–`9` and `0` to switch world types.

| Explore mode — a wall of random worlds, one click each | On a phone, everything still fits |
| --- | --- |
| <img src="assets/worlds.png" alt="Explore mode: a wall of random worlds" width="620"> | <img src="assets/mobile.png" alt="Planet Forge on a phone" width="200"> |


## Quick start

Planet Forge is a plain static site — no npm install, no bundler.

```bash
git clone https://github.com/AI-ZH/planet-forge.git
cd planet-forge

# any static file server works, for example:
python3 -m http.server 8080
# then open http://localhost:8080
```

> Opening `index.html` directly from disk will not work: browsers block ES modules over `file://`. Any local server (or GitHub Pages) is enough.

## Controls

| Action | Input |
| --- | --- |
| Orbit | Drag (mouse / one finger) |
| Zoom | Scroll wheel / pinch |
| New world | `Space` |
| Hide / show interface | `H` (or the ☰ button) |
| Explore random worlds | `G` |
| Save a PNG | `S` |
| Switch world type | `1` … `9`, `0` |
| Close overlays | `Esc` |

## Shareable links

Every setting lives in the URL hash, so a link *is* a planet:

```
https://ai-zh.github.io/planet-forge/#seed=quiet-atlas-750&pal=terra&water=52&relief=58&cont=48&clouds=42&air=55&sun=122&lang=en
```

| Parameter | Meaning | Range |
| --- | --- | --- |
| `seed` | Any string; drives all randomness | free text |
| `pal` | World type id | `terra`, `verdant`, `arid`, `cryo`, `ember`, `nebula`, `pelagic`, `toxic`, `gas`, `lava`, `barren` |
| `water` | Sea level | `0`–`100` |
| `relief` | Mountain height | `0`–`100` |
| `cont` | Continent scale (lower = bigger landmasses) | `0`–`100` |
| `clouds` | Cloud coverage | `0`–`100` |
| `air` | Atmosphere thickness | `0`–`100` |
| `sun` | Sun azimuth | `0`–`360` |
| `lang` | UI language | `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `pt`, `fr`, `de`, `ru` |
| `view` | `gallery`, `panel` or `cinema` (clean shot) | — |

Handy extras: `#seed=...&view=cinema` hides all UI for wallpapers, and the app ships a deterministic **world of the day** so everyone sees the same planet on the same date.

## How it works

No textures, no assets, no pre-baked meshes — every pixel is generated at runtime.

1. **Icosphere.** An icosahedron is subdivided 6 times with a midpoint cache: 40,962 vertices, 81,920 triangles, no UV seams. Small screens use level 5 for speed.
2. **Seeded noise.** A 32-bit hash of the seed string seeds both a `mulberry32` PRNG and a 3D simplex noise field, so the whole world is a pure function of the seed.
3. **Continents.** Domain-warped fBm produces coastlines that do not look like plain noise blobs; a `tanh` curve sharpens the contrast between land and ocean basins.
4. **Mountains.** Ridged multifractal noise, masked to the interior of continents, adds ranges and peaks; steep slopes get tinted toward bare rock as a cheap erosion cue.
5. **Biomes.** Colour comes from latitude (temperature), a separate moisture field, elevation and slope — wet lowlands turn green, dry belts turn to sand, peaks pick up snow, the poles freeze over.
6. **Shading.** Hand-written GLSL ES 3.00 passes for terrain (Lambert + sky ambient + night-side city lights + per-pixel grain and normal tilt so close-ups are not plastic), ocean (Fresnel + sun glint, or molten crust for lava worlds), clouds (animated 3D fBm on a shell, stretched into belts on gas giants), atmosphere (Fresnel glow, back faces, additive), rings (banded alpha), and a point-sprite star field.
7. **World types beyond rock.** Gas giants skip the surface entirely and paint alternating light zones and dark belts with oval storms; molten worlds glow through cracks in a basalt crust and use an emissive ocean; airless worlds get cratered grey ground, no clouds and almost no atmosphere.
8. **No post-processing.** Everything is drawn into one canvas with depth sorting, which is why it also runs on a phone.

A planet is built in roughly **150 ms** on a laptop; the exported GLB is about **2.4 MB**.

### Project layout

```
index.html          # markup + a11y labels
styles.css          # all styling, no framework
src/main.js         # state, URL sync, input, UI wiring
src/planet.js       # geometry + biome generation
src/palettes.js     # the eleven worlds
src/noise.js        # PRNG, simplex noise, fBm, ridged noise
src/icosphere.js    # subdivided icosphere + UV sphere
src/renderer.js     # WebGL2 passes, camera, capture
src/shaders.js      # GLSL sources
src/gl.js           # tiny program / mesh helpers
src/i18n.js         # 10 languages
src/seeds.js        # mnemonic seeds + world of the day
src/export.js       # PNG + hand-written GLB exporter
```

## Languages

The interface ships in **English, 简体中文, 繁體中文, 日本語, 한국어, Español, Português, Français, Deutsch and Русский**, picked automatically from your browser and remembered locally.
Adding a language is one object in [`src/i18n.js`](src/i18n.js) — pull requests welcome.

## Controls

- **Drag** to grab the globe: it follows your finger in both directions (left/right spins, up/down tilts).
- **Scroll / pinch** to zoom, **double-click** to reset.
- The little **sun button** next to the seed randomises the sunlight angle — handy when the terminator sits right where you want to look.
- The **★ World of the day** line jumps to the seed everybody shares today.
- The **Moons** panel sets the count (or leaves it to the seed), then edits one moon at a time: diameter, orbit, family. The readout under it gives the real figures — diameter in km, orbit in planet radii, period in hours from Kepler — and warns when an orbit dips into the Roche zone.

## Honest limitations

- The ocean has analytical wind ripples for its specular response, but no geometry waves, foam or bathymetry.
- Gas giants are still a single shell: storms drift and dissolve, but they never merge or tear apart.
- Moons are drawn on circular orbits: no eccentricity, no resonance, no real N-body gravity — the periods follow Kepler's law but the bodies do not perturb each other.
- City lights are decorative — nothing is actually simulated.
- `WebGL2` is required; very old browsers get a friendly message instead of a planet.

## Ideas / roadmap

- [ ] Save the full planet settings as a small `.json` world file
- [ ] Animated "planet birth" transition when a new seed is forged
- [x] Moon size, orbit, count and type controls (v1.14)
- [ ] Optional axial tilt control for ringed worlds
- [ ] Screenshot mode with a subtle depth-of-field pass
- [x] More world types — gas giants without a surface, molten and airless worlds (v1.1)
- [x] `prefers-reduced-motion` starts the world still (v1.14)
- [x] Linear-light pipeline with ACES tone mapping, GGX ocean glint and Oren–Nayar ground (v1.15)
- [x] Collapsible dock on narrow desktop windows and a reworked phone bottom sheet (v1.15)

## Changelog

**1.15** — the light finally behaves. Shading used to multiply sRGB colour values directly and clip at 1, so bright seas blew out while night sides turned muddy; the renderer now decodes palette and vertex colours to linear light, shades in that space, and rolls the HDR result through an ACES filmic curve before encoding back to the display. The ocean stopped being one painted highlight: a two-octave wind field perturbs its normals and the glint is a GGX microfacet BRDF with Schlick Fresnel and Smith geometric shadowing — broad and rough on high-wave worlds, tight and mirror-like on calm ones. Land replaces perfect Lambert diffuse with Oren–Nayar, so dusty highlands and gas decks broaden and flatten the terminator the way rough surfaces do, and the bump derivative is normalised by its sample step so zooming no longer changes the apparent relief. The limb gets a wavelength-shaped Rayleigh-ish rim with a warm twilight band instead of a plain power curve, clouds pick up a Henyey–Greenstein forward-scattering lobe, and rings, city lights and lava pass through the same grade. Stability and small screens: a lost GL context now offers recovery instead of a frozen frame, the canvas follows the mobile visual viewport, the phone sheet tracks the finger with throw-to-close and a sticky grip, a first-touch hint explains drag and pinch, and Share stays reachable on phones. On tablet-width desktop windows the dock collapses to a floating button — and starts collapsed on first visit in the tight 901–1100 px band — while the framing eases aside when it opens; the preference is remembered.

**1.14** — the moons are yours now, and they behave. A new Moons panel sets the count (0–3, or leave it to the seed) and edits each satellite's diameter, orbit and family — cratered rock, bright ice veined with lineae, sulphur-yellow volcanic, or near-black carbonaceous rubble. The physics caught up with the looks: orbital speed follows Kepler's third law (T² ∝ a³) instead of a random number, so a close moon genuinely laps a distant one; moons inside the locking radius hold one face to the planet while far ones spin free; and an orbit pushed into the Roche zone gets a warning that tides would shred it. A total eclipse now reads as a blood moon — sunlight refracted through the planet's atmosphere bends into the umbra and lights the moon copper — and an airless world, having no air to refract, gets only darkness. The panel prints real units (Ø km, a in planet radii, T in hours for an Earth-mass primary). Share links finally carry the whole recipe: moon count and per-moon settings, layer toggles and detail level all survive a reload, and `prefers-reduced-motion` starts the world still. Also fixed a quiet bug where an invisible moon still cast a shadow.

**1.13** — link previews actually resolve. The share image used to be referenced as a relative path, which most crawlers refuse to fetch, so pasting the link showed a grey block; the tags now carry absolute URLs plus type, size and alt text, and the image itself is rerendered from the current build (rings, moons, cloud shadows) with the seed printed on it. The layout that produced it lives in `tools/og-card.html`, so the next refresh is a screenshot rather than a redesign.

**1.12** — double tap puts the view back. Spin the world askew and a quick double tap (double click with a mouse) eases the camera home to the framing a world opens with, and drops any manual zoom with it. A drag is never counted as a tap, so orbiting cannot reset you by accident, and the return is a half-second ease rather than a cut.

**1.11** — the export is a share card now, not a naked sphere: every saved PNG carries a caption band with the seed, the world type, land and peak figures, the slider values that made it, and the URL — so a screenshot in a group chat is reproducible instead of just pretty. The frame is trimmed vertically on tall screens so the card stays poster-shaped, and the whole thing falls back to the raw frame if canvas composition is unavailable.

**1.10** — the controls sheet behaves like a real bottom sheet: drag it down from the handle (or from the top of its list) and it follows your finger, then dismisses past a short throw, or springs back if you change your mind. And the world gallery keeps its header pinned, so Close and Shuffle stay reachable no matter how far you scroll through the random worlds.

**1.9** — the phone sheet stops covering the planet: opening the controls now lifts the frame and eases out a touch, so the world you are editing stays visible in the strip above the sheet instead of hiding behind it, and the sheet itself is capped shorter. Everything still fits a 390 px viewport with no page scroll — the readout and the controls button stay inside the fold.

**1.8** — portrait framing: the camera now sizes itself to the shape of the frame instead of assuming a desktop window. A phone gets a real system shot — the world at a size worth looking at, with the moon on screen for most of its lap — rather than a planet cropped at the edges with the satellite permanently outside the frame. Resizing or rotating recomputes the distance, unless you have zoomed yourself.

**1.7** — moons shadow the rings: a satellite passing between the sun and the sheet now punches a soft gap through the bands, the same way it already darkened the ground. The notch travels with the orbit, so the ansae and the far arc break in sequence instead of staying continuous.

**1.6** — moons with a night side: every satellite is tidally locked, holding one face toward its planet with a slow libration, so the crater field turns as it orbits instead of standing still. The side facing away from the sun now catches the planet's bounce — dim, blue-green on a terra world — so it falls off into shadow instead of cutting out to flat black, and a moon crossing the disc reads as a silhouette with a lit rim.

**1.5** — moons you can actually see: a world with satellites now opens on a system-wide shot, pulled back until the orbit sits inside the frame, and the readout carries a moons counter. Fixed a scale bug that drew every moon at a seventh of its real size, so satellites are solid discs with cratered terrain rather than stray pixels, and the shadow they cast finally matches the body casting it. Orbits were tucked in so a two-moon system still composes. Zoom in and the camera stays where you put it; a new world hands the framing back to the generator.

**1.4** — moons now cast shadows: a soft dark spot slides across the ground and the sea while a moon passes between the planet and the sun, and a moon that drifts into the planet's shadow dims instead of staying lit. Rings get optical thickness: seen near edge-on a band gathers up to five layers of particles, so the ansae turn denser and the far side reads as a different sheet rather than a flat decal, and the ring dims as the sunlight grazes its plane.

**1.3** — ring shadows, both ways: the planet gets a banded shadow under its rings and the rings go dark where the planet blocks the sun. Airless worlds are generated one subdivision deeper, so crater rims stay crisp instead of melting into bumps. Gas giant ovals now ride a sheared, churning deck: they stretch, tear into lobes and swell again instead of sitting still.

**1.2** — cloud shadows: the ground (and the sea) now darkens under a passing deck, sampled from the same field that draws the clouds; gas giants get three drifting anticyclones instead of baked-in spots; airless worlds swap the ridged-noise "fish scales" for a real crater field — 220 impacts with bowls, rims and bright ejecta.

**1.1** — fixed inverted vertical dragging; the sun button now randomises the sunlight angle (with a tooltip); three new world types (gas giant, molten, airless) with their own palettes, shading and UI strings in all ten languages; per-pixel surface grain and normal tilt for close-up detail; gas giants get latitude belts and stretched cloud streaks; airless worlds lose their clouds.

**1.0** — first public release: 8 world types, rings, moons, city lights, 10 languages, PNG and GLB export, explore mode.

## Contributing

Issues and pull requests are welcome. Keep the project dependency-free: plain HTML/CSS/JS, no build step, no bundler, no framework. If you add a feature, make sure a seed still reproduces the same planet.

## License

[MIT](LICENSE) © 2026 ZiHao Wu

If you forge something you like, a ⭐ helps other people find the project.