// ROMACIV — terrain.js : per-hex land MOSAIC (one clear colour per hex), screen-sized terrain textures, field
// patchwork, centuriation grids, marshes, land-only grid and the dense per-hex decor composition (mountain massifs,
// hillocks, tree clumps, marsh pools, tufts, scrub, rocks, farmsteads). Everything here is MODELED decor (rules
// below), drawn into the cached map tiles by map.js renderTile().
//
// Zoom (hexPx = on-screen centre-to-centre hex size; Rpx = hexPx/√3 = usaciv's hex radius):
//   all                 : mosaic colour per hex; textures (≥ 5 px, faint below 17 px so the cells read);
//                         fields / centuriation (≥ 6 px);
//   far   (hexPx < 17)  : a main massif (+ a ridge peak in 70 % of mountain hexes), 1–2 hillocks per hill hex
//                         (≥ 7 px), one tree clump per forest hex with forest ≥ 40 %, one marsh pool (marsh ≥ 35 %, ≥ 8 px);
//   mid   (17–38)       : main + ridge peak + bridge massifs toward mountain neighbours, flank conifers (forest ≥ 15 %),
//                         3–4 Poisson-placed hillocks strung along the ridge axis (⊥ hillshade gradient), 1–3 clumps,
//                         marsh pools, tufts / scrub / rocks on 13 jittered spots, attested vines and olives, farmsteads;
//   near  (38–76)       : 1–4 clumps, more stamps, farmsteads in 30 % of cropland hexes, reeds on floodplains;
//   close (≥ 76)        : 1–5 clumps + single trees, densest stamps.
// Land grid (usaciv thresholds): land hexes only, Rpx > 11 (hexPx > 19), alpha min(.14, (Rpx − 11)·.012), 1 px,
//   drawn under the decor (map.js renderTile step 1b).
//
// MOSAIC (v7, usaciv world.js landRGB-like; MODELED): each land hex gets ONE colour, never blended with neighbours:
//   1. cover class = the class whose share passes its threshold by the largest factor — forest/35 %, crop/28 %,
//      pasture/40 %, bare desert (arid)/50 %, marsh/20 % (landscape.json); if none passes, the NATURAL class of the
//      climate / terrain: snow, tundra (Köppen E / terrain Tundra), desert (BW), steppe (BS), maquis (Cs), meadow
//      (Cf / D; a little drier on 'Plains'). Forest colour by climate: conifer (D/E or ≥ 1 200 m), Mediterranean (Cs),
//      dry woodland (B), broadleaf otherwise.
//   2. colour = class colour + 30 % of the cell's cover MIXTURE (forest / crop / pasture / desert / marsh / natural
//      shares), then elevation (dustier above 300 m), relief (mountains greyer, hills 5 % darker), hillshade from the
//      neighbours' mean elevations (light from the NW), and a seeded per-hex variation (lightness ±5 %, hue toward
//      sun-dried ochre or cool green ±6 %), quantised to steps of 4.
//   Hexes are filled grown by 2 % (< 70 px) or 0.7 % (≥ 70 px) so neighbours overlap without seams.
//
// Rules (data → decor, MODELED; hexdecor.json = KK10 × Köppen, HYDE; landscape.json = marshes, centuriation):
//   relief Mountains → massifs; palette desert (Desert / BW), arid (B*), peak (elev ≥ 1500 m), green (forest ≥ 35 %),
//     rock otherwise; snow caps if mean elevation ≥ 1800 m (≥ 1400 m in Köppen D/E, ≥ 2600 m in deserts).
//   relief Hills → hillocks (arid / dry / Mediterranean / wooded / green); hills with local relief ≥ 900 m and mean
//     elevation ≥ 700 m also get a low massif.
//   forest % → number of clumps; species: conifer (Köppen D/E or ≥ 1100 m), Mediterranean (Cs*: umbrella pine, cypress,
//     holm oak), palms (B* on a river or floodplain), broadleaf / mixed otherwise.
//   crop % → field patchwork opacity (≥ 20 %), farmsteads (villa rustica) in high-crop hexes; vine / olive = attested.
//   marsh % (landscape.json: AWMC / Barrington wetlands = inferred; wetlands named by ancient authors, extent modeled)
//     → wetland colour (≥ 20 %, before other classes of similar weight), marsh texture (≥ 20 %), pools with reeds (count by %), no fields above 35 %.
//   centuriation (landscape.json: attested zones, modeled hex extent) → square grid of centuriae (20 × 20 actus,
//     ≈ 710 m) turned to the zone's orientation instead of the patchwork; when a centuria is < 5 px the drawn lattice
//     steps up to 5 or 25 centuriae (limites quintarii / larger blocks), so the grid is schematic at low zoom.
//   Desert → rocks and dunes, never on floodplains, river hexes or hexes cultivated ≥ 15 %.

const SQ3 = Math.sqrt(3);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const EDGE = [[0, 1], [5, 0], [4, 5], [3, 4], [2, 3], [1, 2]];
const CORN = [0, 1, 2, 3, 4, 5].map(k => { const a = (60 * k - 30) * Math.PI / 180; return [Math.cos(a), Math.sin(a)]; });

/** mulberry32 */
function rnd(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hseed = (i, salt) => (Math.imul(i + 1, 2654435761) ^ Math.imul(salt + 7, 40503)) >>> 0;
const h01 = (i, salt) => { let t = hseed(i, salt); t ^= t >>> 15; t = Math.imul(t, 0x2C1B3C6D); t ^= t >>> 12; t = Math.imul(t, 0x297A2D39); t ^= t >>> 15; return (t >>> 0) / 4294967296; };

/* ------------------------------------------------------------------ landscape.json: marshes + centuriation */
const LS = { state: 0, marsh: new Map(), cen: new Map(), mz: [], cz: [], rules: null, sources: null };
function loadLandscape(rebuild) {
  if (LS.state) return; LS.state = 1;
  fetch('data/detail/landscape.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(J => {
    const m = J.marsh, z = J.centuriation;
    m.i.forEach((i, k) => LS.marsh.set(i, { pct: m.pct[k], src: m.src[k], st: m.st[k] }));
    z.i.forEach((i, k) => LS.cen.set(i, z.z[k]));
    LS.mz = m.zones; LS.cz = z.zones; LS.rules = J.rules; LS.sources = J.sources; LS.state = 2;
    rebuild?.();
  }).catch(e => { LS.state = 3; console.warn('[terrain] landscape.json unavailable', e.message || e); });
}
const marshPct = i => LS.marsh.get(i)?.pct || 0;
/**
 * Landscape facts of hex i (for tooltips / panels): {marsh: {pct, status, name?, sources[]} | null,
 * centuriation: {id, name, status, orient_status, extent_status:'modeled', sources[]} | null, cover: class name}.
 */
export function landscapeAt(i) {
  const m = LS.marsh.get(i), z = LS.cen.get(i);
  let marsh = null, cen = null;
  if (m) {
    const zone = m.src > 0 ? LS.mz[m.src - 1] : null;
    marsh = { pct: m.pct, status: m.st === 0 ? 'inferred' : 'modeled', name: zone?.name || null,
      sources: zone ? zone.sources : [LS.sources?.awmc || 'AWMC / Barrington Atlas'],
      note: zone ? `wetland ${zone.status} by the sources; extent modeled (low land within ${zone.radius_km} km)` : 'share of the hex covered by Barrington Atlas swamps / inundation areas (AWMC)' };
  }
  if (z !== undefined) { const Z = LS.cz[z]; if (Z) cen = { id: Z.id, name: Z.name, status: Z.status, orient_status: Z.orient_status, extent_status: 'modeled', angle: Z.angle, sources: Z.sources }; }
  return { marsh, centuriation: cen, cover: COVER_NAMES[HEXCLS[i]] || null };
}
/** 'loading' | 'ready' | 'unavailable' | 'idle' */
export const landscapeState = () => ['idle', 'loading', 'ready', 'unavailable'][LS.state];

/* ------------------------------------------------------------------ colours */
const BASE = { grassland: [116, 152, 66], plains: [166, 160, 92], desert: [214, 190, 132], tundra: [138, 146, 124], snow: [226, 232, 234] };
// cover classes (index = HEXCLS value). Palette in the usaciv family (cover colours), a touch more antique.
const COVER_NAMES = ['forest (broadleaf)', 'forest (conifer)', 'forest (Mediterranean)', 'dry woodland', 'cropland', 'pasture',
  'meadow', 'maquis', 'steppe', 'desert', 'marsh', 'tundra', 'snow'];
const CC = [[79, 122, 53], [47, 95, 58], [70, 104, 52], [104, 118, 64], [198, 182, 88], [164, 184, 94],
  [124, 158, 70], [146, 150, 86], [186, 170, 110], [214, 190, 132], [80, 124, 98], [138, 146, 124], [226, 232, 234]];
const K_FB = 0, K_FC = 1, K_FM = 2, K_FA = 3, K_CROP = 4, K_PAST = 5, K_MEAD = 6, K_MAQ = 7, K_STEP = 8, K_DES = 9, K_MARSH = 10, K_TUN = 11, K_SNOW = 12;
let HEXCLS = new Int8Array(0);
/** cover class name of hex i (mosaic rule above) or null for water */
export const hexCover = i => (HEXCLS[i] >= 0 ? COVER_NAMES[HEXCLS[i]] : null) ?? null;
const mixA = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shadeA = (a, f) => f < 0 ? a.map(v => v * (1 + f)) : a.map(v => v + (255 - v) * f);
const desatA = (a, t) => { const l = a[0] * .3 + a[1] * .59 + a[2] * .11; return a.map(v => v + (l - v) * t); };
const SUNDRY = [218, 198, 124], COOLG = [58, 104, 72];

/** per-hex elevation gradient (world, y up; m per m), filled by buildTerrainLayers (hillshade) */
const GRAD = { x: new Float32Array(0), y: new Float32Array(0) };
let LAKEHEX = null; // fn(i) → hex drawn as a lake cell by water.js (hexified hydro lake): no decor

/**
 * Builds the terrain layers into the map chunks (call again when hexdecor / landscape / lakes arrive).
 * G = { N, C, HD, terr, relOf, kopOf, isWater, neighbor, WX, WY, R, chunkAt, P, addHex, hexHash, spacing,
 *       setBase(i, css), rebuild() (re-run this + re-tile; called when landscape.json arrives), lakeHex(i)? }
 * Layers: 'land:<css colour>' (tint, grown 2 %) + 'landF:<css>' (same, grown .7 %, used ≥ 70 px), 'tex:<family>',
 * 'fld:<level>:<rot>' (field patchwork), 'cen:<zone>' (centuriation), 'gridL' (land grid).
 * Returns the set of 'land:' keys.
 */
export function buildTerrainLayers(G) {
  const { N, C, HD, terr, relOf, kopOf, isWater, neighbor, WX, WY, R, chunkAt, P, addHex } = G;
  const S = G.spacing || R * SQ3, RF = R * 1.02, RF2 = R * 1.007;
  loadLandscape(G.rebuild);
  if (G.lakeHex) LAKEHEX = G.lakeHex;
  // drop previous build
  const seen = new Set();
  for (let i = 0; i < N; i++) { const ch = chunkAt(WX[i], WY[i]); if (seen.has(ch)) continue; seen.add(ch); for (const k in ch.p) if (k.startsWith('land:') || k.startsWith('landF:') || k.startsWith('tex:') || k.startsWith('fld:') || k.startsWith('cen:') || k === 'gridL') delete ch.p[k]; }
  const keys = new Set();
  if (HEXCLS.length !== N) HEXCLS = new Int8Array(N).fill(-1);
  const elev = i => { const e = C.elev_m?.[i]; return e === null || e === undefined ? 0 : e; };
  // unit vectors toward the 6 neighbours (world, y up)
  const U = [];
  for (let d = 0; d < 6; d++) { const [a, b] = EDGE[d]; const mx = (CORN[a][0] + CORN[b][0]) / 2, my = (CORN[a][1] + CORN[b][1]) / 2, l = Math.hypot(mx, my); U.push([mx / l, my / l]); }
  const L = [-Math.SQRT1_2, Math.SQRT1_2]; // light from the north-west (world y up)
  if (GRAD.x.length !== N) { GRAD.x = new Float32Array(N); GRAD.y = new Float32Array(N); }
  for (let i = 0; i < N; i++) {
    if (isWater(i)) { HEXCLS[i] = -1; continue; }
    const t = terr(i), rel = relOf(i), kop = kopOf(i), e = elev(i);
    const ch = chunkAt(WX[i], WY[i]);
    const fo = HD ? (HD.forest[i] || 0) : 0, cr = HD ? (HD.crop[i] ?? C.crop_pct?.[i] ?? 0) : (C.crop_pct?.[i] ?? 0), gr = HD ? (HD.graze[i] || 0) : 0, ar = HD ? (HD.arid[i] || 0) : 0;
    const mp = marshPct(i);
    const B = kop[0] === 'B', BW = kop.startsWith('BW') || t === 'desert', Cs = kop.startsWith('Cs'), cold = kop[0] === 'D' || kop[0] === 'E';
    // 1. MOSAIC colour (rule in the header)
    const kf = cold || e >= 1200 ? K_FC : Cs ? K_FM : B ? K_FA : K_FB;
    const kn = t === 'snow' ? K_SNOW : t === 'tundra' || kop === 'ET' ? K_TUN : BW ? K_DES : B ? K_STEP : Cs ? K_MAQ : K_MEAD;
    let natural = CC[kn];
    if (kn === K_MEAD && t === 'plains') natural = mixA(CC[K_MEAD], CC[K_STEP], 0.35);
    let k = kn, best = 1;
    for (const [s, kk] of [[fo / 35, kf], [cr / 28, K_CROP], [gr / 40, K_PAST], [BW ? ar / 50 : 0, K_DES], [mp / 20, K_MARSH]]) if (s >= best) { best = s; k = kk; }
    // v7 polish: an irrigated floodplain in the desert (Nile valley and Delta, Euphrates) reads as a strong green strip
    // from Empire zoom (usaciv: every cell carries its colour): floodplain feature, or river + ≥ 15 % cropland (MODELED)
    const oasis = BW && (C.feature?.[i] > 0 || (C.river?.[i] && cr >= 15) || cr >= 40);
    if (oasis) k = K_CROP;
    HEXCLS[i] = k;
    let col = k === kn ? natural : CC[k];
    if (oasis) col = mixA(CC[K_CROP], [74, 138, 62], .55);
    {
      const f = fo / 100, c2 = cr / 100, g = gr / 100, a = BW ? ar / 100 : 0, m = mp / 100;
      const rem = Math.max(0, 1 - f - c2 - g - a - m), tot = f + c2 + g + a + m + rem || 1;
      const parts = [[f, CC[kf]], [c2, CC[K_CROP]], [g, CC[K_PAST]], [a, CC[K_DES]], [m, CC[K_MARSH]], [rem, natural]];
      const mix = [0, 1, 2].map(q => parts.reduce((s, [w, cc]) => s + w * cc[q], 0) / tot);
      if (!oasis) col = mixA(col, mix, .3);
    }
    col = mixA(col, [176, 160, 128], .28 * clamp((e - 300) / 2800, 0, 1));
    if (rel === 'mountains') col = mixA(col, e >= 1800 ? [196, 198, 200] : [128, 116, 102], e >= 1800 ? .4 : .3);
    else if (rel === 'hills') col = shadeA(col, -.05);
    { // hillshade from the neighbours' mean elevations (constant over the hex: part of the mosaic)
      let gx = 0, gy = 0;
      for (let d = 0; d < 6; d++) { const j = neighbor(i, d); const ej = j === undefined ? e : isWater(j) ? Math.min(e, 0) : elev(j); gx += (ej - e) * U[d][0]; gy += (ej - e) * U[d][1]; }
      gx /= 3 * S; gy /= 3 * S;
      GRAD.x[i] = gx; GRAD.y[i] = gy; // reused by the decor (hill strings, mountain ridges)
      const hs = clamp(-(gx * L[0] + gy * L[1]) * 8, -.32, .32);
      if (Math.abs(hs) > .004) col = shadeA(col, hs * (hs > 0 ? .7 : 1));
    }
    // seeded per-hex variation: lightness ±5 %, hue toward sun-dried ochre / cool green ±6 % (no blending across hexes)
    col = shadeA(col, (h01(i, 71) - .5) * .10);
    { const hv = h01(i, 72) - .5; col = hv > 0 ? mixA(col, SUNDRY, hv * .12) : mixA(col, COOLG, -hv * .12); }
    const q = v => clamp(Math.round(v / 4) * 4, 0, 255);
    const cs = `rgb(${q(col[0])},${q(col[1])},${q(col[2])})`;
    // land outside the Empire (zone ≥ 2) keeps its natural colour here: map.js mutes it afterwards with one overlay
    // clipped to the frontier (water.js landClip minus the province outlines)
    if (G.setBase) G.setBase(i, cs);
    const key = 'land:' + cs;
    keys.add(key); addHex(P(ch, key), i, RF); addHex(P(ch, 'landF:' + cs), i, RF2);
    // 2. texture family
    const fam = mp >= 20 ? 'marsh' : rel === 'mountains' || t === 'snow' ? 'rock' : BW ? 'sand' : fo >= 40 ? 'canopy' : (B || t === 'tundra' || (t === 'plains' && ar >= 30)) ? 'dry' : 'grass';
    addHex(P(ch, 'tex:' + fam), i, RF);
    // 3. centuriation (attested zone) or field patchwork (cropland), rotated per ~280 km region
    const cz = LS.cen.get(i);
    if (cz !== undefined && rel !== 'mountains') addHex(P(ch, 'cen:' + cz), i, RF);
    else if (cr >= 20 && rel !== 'mountains' && mp < 35) {
      const lvl = cr >= 70 ? 3 : cr >= 50 ? 2 : cr >= 35 ? 1 : 0;
      const rx = Math.floor(WX[i] / 280000), ry = Math.floor(WY[i] / 280000);
      const rot = (Math.imul(rx * 73856093 ^ ry * 19349663, 2654435761) >>> 28) % FIELD_ROT.length;
      addHex(P(ch, `fld:${lvl}:${rot}`), i, RF);
    }
    // 4. land grid: edges toward land neighbours in directions 0, 1, 5 (each shared edge drawn once)
    const pg = P(ch, 'gridL');
    for (const d of [0, 1, 5]) {
      const j = neighbor(i, d); if (j === undefined || isWater(j)) continue;
      const [a, b] = EDGE[d];
      pg.moveTo(WX[i] + R * CORN[a][0], WY[i] + R * CORN[a][1]); pg.lineTo(WX[i] + R * CORN[b][0], WY[i] + R * CORN[b][1]);
    }
  }
  return keys;
}

/* ------------------------------------------------------------------ textures (screen-sized, world-anchored) */
const TEX_PX = 200;
const texCache = new Map();
function wrapped(T, x, y, m, fn) {
  for (const dx of [-T, 0, T]) for (const dy of [-T, 0, T]) { if (x + dx < -m || x + dx > T + m || y + dy < -m || y + dy > T + m) continue; fn(x + dx, y + dy); }
}
function makeTexture(fam, dpr) {
  const T = TEX_PX, cv = document.createElement('canvas'); cv.width = cv.height = Math.round(T * dpr);
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.lineCap = 'round';
  const r = rnd(0xC0FFEE ^ fam.length * 977 ^ fam.charCodeAt(0) * 31);
  const blotch = (n, light, dark, r0, r1) => {
    for (let k = 0; k < n; k++) {
      const x = r() * T, y = r() * T, rr = r0 + r() * (r1 - r0), lt = r() < .5;
      wrapped(T, x, y, rr, (px, py) => { const g = c.createRadialGradient(px, py, 0, px, py, rr); g.addColorStop(0, lt ? light : dark); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(px - rr, py - rr, rr * 2, rr * 2); });
    }
  };
  const strokes = (n, l0, l1, ang, cols, w = 1) => {
    c.lineWidth = w;
    for (let k = 0; k < n; k++) {
      const x = r() * T, y = r() * T, L = l0 + r() * (l1 - l0), a = ang + (r() - .5) * .5;
      c.strokeStyle = cols[k % cols.length];
      wrapped(T, x, y, L, (px, py) => { c.beginPath(); c.moveTo(px, py); c.lineTo(px + Math.cos(a) * L, py + Math.sin(a) * L); c.stroke(); });
    }
  };
  const speck = (n, r0, r1, cols) => {
    for (let k = 0; k < n; k++) {
      const x = r() * T, y = r() * T, rr = r0 + r() * (r1 - r0); c.fillStyle = cols[k % cols.length];
      wrapped(T, x, y, rr, (px, py) => { c.beginPath(); c.arc(px, py, rr, 0, Math.PI * 2); c.fill(); });
    }
  };
  if (fam === 'grass') { blotch(26, 'rgba(255,250,200,.07)', 'rgba(20,40,5,.07)', 14, 34); strokes(260, 3, 7, -1.1, ['rgba(255,252,200,.13)', 'rgba(25,45,5,.13)']); }
  else if (fam === 'dry') { blotch(22, 'rgba(255,240,190,.08)', 'rgba(70,50,10,.07)', 14, 34); strokes(200, 2.5, 6, -1.15, ['rgba(255,244,200,.15)', 'rgba(70,52,12,.13)']); speck(60, .6, 1.2, ['rgba(90,70,40,.16)']); }
  else if (fam === 'canopy') {
    for (let k = 0; k < 170; k++) {
      const x = r() * T, y = r() * T, rr = 2 + r() * 3.5;
      wrapped(T, x, y, rr + 2, (px, py) => { c.fillStyle = 'rgba(5,25,5,.14)'; c.beginPath(); c.arc(px + .8, py + .8, rr, 0, Math.PI * 2); c.fill(); c.fillStyle = 'rgba(220,240,150,.09)'; c.beginPath(); c.arc(px - rr * .35, py - rr * .35, rr * .55, 0, Math.PI * 2); c.fill(); });
    }
  } else if (fam === 'sand') {
    c.lineWidth = 1;
    for (let k = 0; k < 46; k++) {
      const x = r() * T, y = r() * T, L = 8 + r() * 14;
      wrapped(T, x, y, L + 4, (px, py) => {
        c.strokeStyle = 'rgba(120,80,30,.11)'; c.beginPath(); c.moveTo(px - L, py + 1); c.quadraticCurveTo(px, py - L * .32 + 1, px + L, py + 1); c.stroke();
        c.strokeStyle = 'rgba(255,246,214,.16)'; c.beginPath(); c.moveTo(px - L, py); c.quadraticCurveTo(px, py - L * .32, px + L, py); c.stroke();
      });
    }
    speck(220, .5, 1.1, ['rgba(120,85,40,.16)', 'rgba(255,248,220,.18)']);
  } else if (fam === 'rock') {
    blotch(18, 'rgba(255,250,240,.07)', 'rgba(30,25,20,.09)', 10, 26);
    speck(320, .5, 1.3, ['rgba(40,32,24,.2)', 'rgba(255,250,236,.18)']);
    strokes(60, 3, 6, .9, ['rgba(40,30,20,.16)']);
  } else if (fam === 'marsh') {
    // boggy blotches + short horizontal water streaks (usaciv-like marsh texture, own drawing)
    blotch(30, 'rgba(170,210,200,.08)', 'rgba(10,35,20,.1)', 8, 22);
    strokes(130, 4, 12, 0, ['rgba(185,225,230,.16)', 'rgba(185,225,230,.16)', 'rgba(15,40,25,.16)']);
  }
  return cv;
}
function texPattern(c, fam, dpr) {
  const k = fam + '|' + dpr; let v = texCache.get(k);
  if (!v) { const cv = makeTexture(fam, dpr); v = c.createPattern(cv, 'repeat'); texCache.set(k, v); }
  return v;
}

/* ------------------------------------------------------------------ field patchwork (world-sized) */
const FIELD_KM = 250;                                   // pattern period (km)
const FIELD_ROT = [-.42, -.2, .12, .3, .52, -.08];      // radians, per ~280 km region
const FIELD_COLS = [['#7f9f3c', 3], ['#94b04a', 2.5], ['#6c8c36', 2], ['#d8b84f', 2.5], ['#e2c86c', 1.5], ['#c9a446', 1.2], ['#d9cc98', 1], ['#a97f50', 1], ['#8d6a45', .8], ['#b4bf62', 1.2]];
const FIELD_W = FIELD_COLS.reduce((s, x) => s + x[1], 0);
const fieldCache = new Map();
const hexRGB = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const css = (a, al = 1) => al >= 1 ? `rgb(${a[0] | 0},${a[1] | 0},${a[2] | 0})` : `rgba(${a[0] | 0},${a[1] | 0},${a[2] | 0},${al})`;
function makeFields(px) {
  const cv = document.createElement('canvas'); cv.width = cv.height = px;
  const c = cv.getContext('2d'), u = px / FIELD_KM; // device px per km
  const r = rnd(0x5EED17);
  c.fillStyle = '#a18f5d'; c.fillRect(0, 0, px, px);
  const lane = Math.max(.7, .28 * u);
  // columns 5–11 km, fields 4–10 km; partitions of [0, 250] so the pattern tiles
  const cols = []; { let x = 0; while (x < FIELD_KM) { let w = 5 + r() * 6; if (FIELD_KM - x - w < 5) w = FIELD_KM - x; cols.push([x, w]); x += w; } }
  const pick = () => { let t = r() * FIELD_W; for (const [h, w] of FIELD_COLS) { t -= w; if (t <= 0) return h; } return FIELD_COLS[0][0]; };
  const furrows = u >= 1.6;
  const breaks = [];
  for (const [cx, cw] of cols) {
    let y = 0;
    while (y < FIELD_KM) {
      let h = 4 + r() * 6; if (FIELD_KM - y - h < 4) h = FIELD_KM - y;
      const strips = r() < .28 ? 2 : 1;
      for (let s = 0; s < strips; s++) {
        const fx = (cx + cw * s / strips) * u + lane / 2, fy = y * u + lane / 2, fw = cw / strips * u - lane, fh = h * u - lane;
        if (fw <= 0 || fh <= 0) continue;
        const base = hexRGB(pick());
        const g = c.createLinearGradient(fx, fy, fx + fw, fy + fh);
        g.addColorStop(0, css(shadeA(base, .1))); g.addColorStop(1, css(shadeA(base, -.08)));
        c.fillStyle = g; c.fillRect(fx, fy, fw, fh);
        if (furrows) {
          c.strokeStyle = css(shadeA(base, -.28), .38); c.lineWidth = Math.max(.5, u * .08); c.beginPath();
          const sp = Math.max(2.2, u * .55);
          if (r() < .5) for (let yy = fy + sp / 2; yy < fy + fh; yy += sp) { c.moveTo(fx + .5, yy); c.lineTo(fx + fw - .5, yy); }
          else for (let xx = fx + sp / 2; xx < fx + fw; xx += sp) { c.moveTo(xx, fy + .5); c.lineTo(xx, fy + fh - .5); }
          c.stroke();
        }
        const ew = Math.max(.6, u * .1);
        c.fillStyle = 'rgba(255,246,210,.3)'; c.fillRect(fx, fy, fw, ew); c.fillRect(fx, fy, ew, fh);
        c.fillStyle = 'rgba(70,50,20,.3)'; c.fillRect(fx, fy + fh - ew, fw, ew); c.fillRect(fx + fw - ew, fy, ew, fh);
      }
      if (r() < .14) breaks.push([cx * u, (y + h) * u, cw * u]); // windbreak along the lane below this field
      y += h;
    }
    if (r() < .2) breaks.push([cx * u, -1, 0, FIELD_KM * u]);   // windbreak along the column lane
  }
  // windbreaks: rows of small dark tree dots
  const tr = Math.max(.7, u * .45);
  for (const b of breaks) {
    const vertical = b[1] === -1, n = Math.floor((vertical ? b[3] : b[2]) / (tr * 1.7));
    for (let k = 0; k < n; k++) {
      const x = vertical ? b[0] : b[0] + (k + .5) * tr * 1.7, y = vertical ? (k + .5) * tr * 1.7 : b[1];
      c.fillStyle = 'rgba(30,48,18,.55)'; c.beginPath(); c.arc(x + tr * .25, y + tr * .25, tr, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(70,104,40,.9)'; c.beginPath(); c.arc(x, y, tr * .85, 0, Math.PI * 2); c.fill();
    }
  }
  return cv;
}
function fieldCanvas(px) { let v = fieldCache.get(px); if (!v) { v = makeFields(px); fieldCache.set(px, v); } return v; }
const fieldPat = new Map();

/* ------------------------------------------------------------------ centuriation (world-sized, per zone) */
const CENT_M = 710.4; // 20 actus × 35.52 m
const cenCache = new Map();
/** pattern tile: 5 × 5 lattice steps (step = centuria × 5^lv), parcels in field colours, limites as pale lanes,
 *  the first line of the tile (= every 5th line) stronger (limes quintarius, or the 25-centuria block line) */
function cenCanvas(zk, lv, px) {
  const key = zk + '|' + lv + '|' + px; let cv = cenCache.get(key); if (cv) return cv;
  if (cenCache.size > 64) cenCache.clear();
  cv = document.createElement('canvas'); cv.width = cv.height = px;
  const c = cv.getContext('2d'), st = px / 5, r = rnd(0xCE7 + zk * 131 + lv * 17);
  c.fillStyle = '#b9a466'; c.fillRect(0, 0, px, px);
  const lane = Math.max(1, st * .08);
  const pick = () => { let t = r() * FIELD_W; for (const [h, w] of FIELD_COLS) { t -= w; if (t <= 0) return h; } return FIELD_COLS[0][0]; };
  for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) {
    const x = a * st + lane / 2, y = b * st + lane / 2, w = st - lane;
    // a centuria is often split in strips (sortes): two or four lots
    const split = st >= 18 && r() < .45 ? (r() < .5 ? 2 : 4) : 1, vert = r() < .5;
    for (let s = 0; s < split; s++) {
      const base = hexRGB(pick());
      const fx = vert ? x + w * s / split : x, fy = vert ? y : y + w * s / split, fw = vert ? w / split - (split > 1 ? .6 : 0) : w, fh = vert ? w : w / split - (split > 1 ? .6 : 0);
      const g = c.createLinearGradient(fx, fy, fx + fw, fy + fh);
      g.addColorStop(0, css(shadeA(base, .08))); g.addColorStop(1, css(shadeA(base, -.08)));
      c.fillStyle = g; c.fillRect(fx, fy, fw, fh);
    }
  }
  // limites: pale lanes on every lattice line, the tile's first row / column stronger (every 5th line)
  c.fillStyle = 'rgba(238,224,180,.4)';
  for (let k = 0; k < 5; k++) { c.fillRect(k * st - lane / 2, 0, lane, px); c.fillRect(0, k * st - lane / 2, px, lane); }
  c.fillRect(px - lane / 2, 0, lane, px); c.fillRect(0, px - lane / 2, px, lane);
  const big = Math.max(1.4, lane * 1.8);
  c.fillStyle = 'rgba(120,92,52,.3)'; c.fillRect(-big / 2 + .8, 0, big, px); c.fillRect(px - big / 2 + .8, 0, big, px); c.fillRect(0, -big / 2 + .8, px, big); c.fillRect(0, px - big / 2 + .8, px, big);
  c.fillStyle = 'rgba(246,236,200,.78)'; c.fillRect(-big / 2, 0, big, px); c.fillRect(px - big / 2, 0, big, px); c.fillRect(0, -big / 2, px, big); c.fillRect(0, px - big / 2, px, big);
  // boundary trees (arbores finales) along the strong lines when there is room
  if (st >= 22) {
    const tr = Math.max(1, st * .05);
    for (let k = 0; k < 5; k++) for (let m = 0; m < 2; m++) {
      if (r() < .5) continue;
      const x = (k + .25 + m * .5) * st, y = 0;
      for (const [px2, py2] of [[x, y + big], [y + big, x]]) { c.fillStyle = 'rgba(30,48,18,.5)'; c.beginPath(); c.arc(px2 + tr * .3, py2 + tr * .3, tr, 0, Math.PI * 2); c.fill(); c.fillStyle = 'rgba(70,104,40,.95)'; c.beginPath(); c.arc(px2, py2, tr * .85, 0, Math.PI * 2); c.fill(); }
    }
  }
  cenCache.set(key, cv);
  return cv;
}
const cenPat = new Map();

/**
 * Step 1 of renderTile (land): mosaic tint, textures, fields and centuriation. The context must hold the WORLD
 * transform (kT·dpr, −kT·dpr). fillL(name, style) fills layer `name` of the visible chunks.
 */
export function drawTerrainBase(c, fillL, keys, hp, kT, dpr, opts = {}) {
  const fine = hp >= 70;
  for (const k of keys) { const col = k.slice(5); fillL(fine ? 'landF:' + col : k, col); }
  if (typeof DOMMatrix === 'undefined') return;
  // textures: one pattern pixel = one device pixel, anchored to the world origin; faint at far zoom so the mosaic reads
  if (hp >= 5) {
    const ta = hp < 12 ? .28 : hp < 17 ? .42 : hp < 30 ? .62 : .75;
    const M = new DOMMatrix([1 / (kT * dpr), 0, 0, -1 / (kT * dpr), 0, 0]);
    c.globalAlpha = ta;
    for (const fam of ['grass', 'dry', 'canopy', 'sand', 'rock', 'marsh']) { const p = texPattern(c, fam, dpr); p.setTransform(M); fillL('tex:' + fam, p); }
    c.globalAlpha = 1;
  }
  // field patchwork: world-sized (250 km period), resolution bucket by zoom
  if (hp >= 6 && opts.fields !== false) {
    const need = FIELD_KM * 1000 * kT * dpr, px = clamp(2 ** Math.ceil(Math.log2(Math.max(need, 1))), 256, 2048);
    const cv = fieldCanvas(px), s = FIELD_KM * 1000 / px;
    const za = hp < 12 ? clamp((hp - 6) / 6, 0, 1) * .45 : hp < 17 ? .55 : .85;
    const LA = [.3, .5, .72, .9];
    for (let rot = 0; rot < FIELD_ROT.length; rot++) {
      const k = px + '|' + rot; let p = fieldPat.get(k);
      if (!p) { p = c.createPattern(cv, 'repeat'); fieldPat.set(k, p); }
      p.setTransform(new DOMMatrix().rotateSelf(FIELD_ROT[rot] * 180 / Math.PI).scaleSelf(s, -s));
      for (let l = 0; l < 4; l++) { c.globalAlpha = za * LA[l]; fillL(`fld:${l}:${rot}`, p); }
    }
    c.globalAlpha = 1;
    // centuriation (attested zones): square lattice at the zone's angle; lattice step = centuria × 5^lv ≥ 5 css px
    if (LS.cz.length) {
      let lv = 0; while (CENT_M * 5 ** lv * kT < 5 && lv < 3) lv++;
      const step = CENT_M * 5 ** lv, px2 = clamp(Math.round(5 * step * kT * dpr), 24, 1024), s2 = 5 * step / px2;
      c.globalAlpha = hp < 12 ? clamp((hp - 6) / 6, 0, 1) * .5 : hp < 60 ? .68 : .85;
      LS.cz.forEach((Z, zk) => {
        const k = zk + '|' + lv + '|' + px2; let p = cenPat.get(k);
        if (!p) { if (cenPat.size > 64) cenPat.clear(); p = c.createPattern(cenCanvas(zk, lv, px2), 'repeat'); cenPat.set(k, p); }
        p.setTransform(new DOMMatrix().rotateSelf(-(Z.angle || 0)).scaleSelf(s2, -s2));
        fillL('cen:' + zk, p);
      });
      c.globalAlpha = 1;
    }
  }
}

/** Faint grid on land only, usaciv thresholds: Rpx = hexPx/√3 > 11, alpha min(.14, (Rpx − 11)·.012), 1 css px.
 *  Drawn right after drawTerrainBase (under the decor). `strokeL(name)` strokes a layer; `pw(px)` → world width. */
export function drawLandGrid(c, strokeL, hp, pw) {
  const Rpx = hp / SQ3;
  if (Rpx <= 11) return;
  const a = Math.min(.14, (Rpx - 11) * .012); if (a <= .004) return;
  c.strokeStyle = `rgba(0,0,0,${a.toFixed(3)})`; c.lineWidth = pw(1); c.lineJoin = 'miter'; c.lineCap = 'butt';
  strokeL('gridL');
}

/* ------------------------------------------------------------------ marsh pools (own sprites, hex-radius units) */
const marshCache = new Map();
/** canvas (css size w × .62 w) with ax / ay / cssW / cssH like sprites.getSprite: 2–3 pools with reeds */
function marshSprite(w, v, dpr) {
  w = Math.max(6, Math.round(w)); const key = w + '|' + v + '|' + dpr; let cv = marshCache.get(key); if (cv) return cv;
  if (marshCache.size > 400) marshCache.clear();
  const H = Math.round(w * .62), cv2 = document.createElement('canvas'); cv2.width = Math.ceil(w * dpr); cv2.height = Math.ceil(H * dpr);
  const g = cv2.getContext('2d'); g.scale(dpr, dpr); g.lineCap = 'round';
  const r = rnd(0x3A55 + v * 977);
  const blob = (x, y, rx, ry, n = 9) => { g.beginPath(); for (let k = 0; k <= n; k++) { const a = k / n * Math.PI * 2, f = .8 + r() * .35; const px = x + Math.cos(a) * rx * f, py = y + Math.sin(a) * ry * f; k ? g.lineTo(px, py) : g.moveTo(px, py); } g.closePath(); };
  // boggy mottling
  for (let k = 0; k < 5; k++) { blob(w * (.2 + r() * .6), H * (.3 + r() * .5), w * (.1 + r() * .1), H * (.08 + r() * .08)); g.fillStyle = k % 2 ? 'rgba(34,66,38,.26)' : 'rgba(150,176,96,.24)'; g.fill(); }
  const pools = [];
  const n = 2 + (r() < .5 ? 1 : 0);
  for (let k = 0; k < n; k++) pools.push([w * (.2 + .6 * (k + .2 + r() * .6) / n), H * (.36 + r() * .3), w * (.13 + r() * .07), H * (.11 + r() * .06)]);
  for (const [x, y, rx, ry] of pools) {
    const seed = r();
    blob(x, y, rx, ry); g.strokeStyle = 'rgba(124,150,96,.6)'; g.lineWidth = Math.max(.8, w * .03); g.stroke();
    const gr = g.createLinearGradient(0, y - ry, 0, y + ry); gr.addColorStop(0, '#2c6170'); gr.addColorStop(1, '#4f93a0');
    g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(25,45,28,.55)'; g.lineWidth = .6; g.stroke();
    if (w >= 14) { g.strokeStyle = 'rgba(235,250,255,.75)'; g.lineWidth = .7; g.beginPath(); g.moveTo(x - rx * .45, y - ry * .2); g.lineTo(x - rx * (.1 + seed * .1), y - ry * .2); g.stroke(); }
  }
  // reed clumps on the pool edges (dark stems, brown cattail heads when big enough)
  const clumps = pools.flatMap(([x, y, rx, ry]) => [[x - rx * .95, y + ry * .5], [x + rx * .85, y + ry * .8]]).sort((a, b) => a[1] - b[1]);
  for (const [cx, cy] of clumps) {
    const m = 4 + ((r() * 4) | 0), hgt = H * (.22 + r() * .12);
    for (let k = 0; k < m; k++) {
      const x = cx + (k - m / 2) * w * .012, lean = (r() - .5) * hgt * .5, top = cy - hgt * (.7 + r() * .3);
      g.strokeStyle = k % 2 ? 'rgba(52,84,36,.95)' : 'rgba(92,124,54,.95)'; g.lineWidth = Math.max(.6, w * .012);
      g.beginPath(); g.moveTo(x, cy); g.quadraticCurveTo(x, (cy + top) / 2, x + lean, top); g.stroke();
      if (w >= 22 && k % 3 === 0) { g.strokeStyle = 'rgba(110,70,36,.95)'; g.lineWidth = Math.max(1, w * .022); g.beginPath(); g.moveTo(x + lean * .85, top + hgt * .08); g.lineTo(x + lean * .95, top + hgt * .2); g.stroke(); }
    }
  }
  cv = cv2; cv.cssW = w; cv.cssH = H; cv.ax = w / 2; cv.ay = H * .7;
  marshCache.set(key, cv);
  return cv;
}

/* ------------------------------------------------------------------ dense decor composition */
export const DECOR_MIN_HP = 4;
const CLUMPS = [null,
  [[0, .22]],
  [[-.3, -.02], [.3, .32]],
  [[-.32, -.18], [.34, -.08], [0, .44]],
  [[-.36, -.22], [.3, -.3], [-.28, .36], [.36, .28]],
  [[-.4, -.12], [.06, -.42], [.42, -.06], [-.2, .42], [.3, .4]]];
const SPOTS = [[0, 0]];
for (let k = 0; k < 6; k++) { const a = (30 + 60 * k) * Math.PI / 180; SPOTS.push([Math.cos(a) * .38, Math.sin(a) * .38 * .8]); }
for (let k = 0; k < 6; k++) { const a = (60 * k) * Math.PI / 180; SPOTS.push([Math.cos(a) * .62, Math.sin(a) * .62 * .8]); }

/**
 * Draws the decor of the hexes `list` into a tile (screen-space context, CSS px).
 * E = { hp, kT, x0, y1, dpr, WX, WY, C, HD, terr, relOf, kopOf, isWater, neighbor, alpha, hasPoi(i), urbAt(i) → fn(x,y)|null, getSprite }
 */
export function drawDecorTiles(c, list, E) {
  const { hp, kT, x0, y1, WX, WY, C, HD, terr, relOf, kopOf, isWater, neighbor } = E;
  const Rp = hp / SQ3;
  const lod = hp < 17 ? 0 : hp < 38 ? 1 : hp < 76 ? 2 : 3;
  const items = [];
  const elev = i => C.elev_m?.[i] ?? 0;
  const relAt = j => j === undefined || isWater(j) ? null : relOf(j);
  for (const i of list) {
    if (isWater(i) || (LAKEHEX && LAKEHEX(i))) continue;
    const t = terr(i), rel = relOf(i), kop = kopOf(i), e = elev(i), zone = C.zone[i];
    const mp = marshPct(i);
    const fo = HD ? (HD.forest[i] || 0) : 0, cr = HD ? (HD.crop[i] ?? 0) : 0, ar = HD ? (HD.arid[i] || 0) : 0;
    const B = kop[0] === 'B', BW = kop.startsWith('BW') || t === 'desert', Cs = kop.startsWith('Cs'), cold = kop[0] === 'D' || kop[0] === 'E';
    const wet = C.feature[i] > 0 || !!C.river[i];
    const cx = (WX[i] - x0) * kT, cy = (y1 - WY[i]) * kT;
    const al = zone >= 2 ? .75 : 1; // the outside veil (map.js) mutes it further
    const poi = hp >= 14 && E.hasPoi(i);
    const urb = E.urbAt(i);
    const hexItems = [];
    const add = (k, dx, dy, w, v, m, big = false) => hexItems.push({ k, x: cx + dx * Rp, y: cy + dy * Rp, w, v, m, big, al });
    const taken = [];
    const free = (dx, dy, r) => !taken.some(([tx, ty, tr]) => Math.hypot(dx - tx, (dy - ty) * 1.2) < tr + r);
    // --- relief: ridge axis = perpendicular to the hillshade gradient (screen coords, y down); hashed angle when flat
    let ax = 1, ay = 0;
    {
      const gx = GRAD.x[i] || 0, gy = -(GRAD.y[i] || 0), gl = Math.hypot(gx, gy);
      if (gl > 2e-4) { ax = -gy / gl; ay = gx / gl; } else { const a0 = (hseed(i, 3) % 628) / 100; ax = Math.cos(a0); ay = Math.sin(a0); }
      if (ax < 0) { ax = -ax; ay = -ay; }
    }
    // --- mountains (main peak off-centre, scale by elevation, a second peak along the ridge in 70 % of hexes, snow line
    //     jittered ±150 m, conifer clumps on the lower flanks when forest ≥ 15 %)
    if (rel === 'mountains' || (rel === 'hills' && (C.relief_m?.[i] ?? 0) >= 900 && e >= 700 && hp >= 7)) {
      const rM = rnd(hseed(i, 11));
      const pal = BW ? 'desert' : B ? 'arid' : e >= 1500 ? 'peak' : fo >= 35 ? 'green' : 'rock';
      const snowy = e + (rM() - .5) * 300 >= (BW ? 2600 : cold ? 1400 : 1800);
      const kind = `massif_${pal}${snowy && pal !== 'desert' && pal !== 'arid' ? '_s' : ''}`;
      const Wm = Math.round(hp * 1.02);
      const sE = clamp((e - 900) / 2000, 0, 1);
      if (rel === 'mountains') {
        const mx = (rM() - .5) * .9, my = .1 + rM() * .3;
        const m0 = (.75 + .45 * sE + .25 * rM()) * (lod ? 1 : 1.2);
        add(kind, mx, my, Wm, (rM() * 12) | 0, m0, true); taken.push([mx, my - .2, .42]);
        if (rM() < .7) { // second peak along the ridge, on the other side of the main one
          const sd = mx > 0 ? -1 : 1, d = .42 + rM() * .22;
          const dx = clamp(mx + sd * ax * d, -.7, .7), dy = clamp(my + sd * ay * d * .6, -.25, .55);
          add(kind, dx, dy, Wm, (rM() * 12) | 0, m0 * (.55 + rM() * .2), true); taken.push([dx, dy - .1, .3]);
        }
        if (lod) {
          for (let d = 0; d < 3; d++) {
            const j = neighbor(i, d), p = rM(), s = .55 + rM() * .2, v = (rM() * 12) | 0;
            if (relAt(j) !== 'mountains' || p >= .7) continue;
            const dx = (WX[j] - WX[i]) / 2 * kT / Rp + (rM() - .5) * .2, dy = -(WY[j] - WY[i]) / 2 * kT / Rp + (rM() - .5) * .15;
            add(kind, dx, dy, Wm, v, s * (.85 + .3 * sE), true);
          }
          if (fo >= 15) for (let k = 0; k < (lod >= 2 ? 3 : 2); k++) { const sd = k % 2 ? 1 : -1, dx = sd * (.3 + rM() * .45), dy = .45 + rM() * .25; add('clump_conifer', dx, dy, Math.round(Rp), (rM() * 8) | 0, .65 + rM() * .2); }
        }
      } else { // high hills: one low massif
        const dx = (rM() - .5) * .6, dy = .1 + rM() * .2;
        add(kind, dx, dy, Wm, (rM() * 12) | 0, .55 + rM() * .12, true); taken.push([dx, dy - .1, .32]);
      }
    }
    // --- hills: Poisson-disc mounds (3–5 candidates in .55 R, min spacing .32 R) strung along the ridge axis, scaled by
    //     local relief
    if (rel === 'hills' && hp >= 7) {
      const rH = rnd(hseed(i, 23));
      const hk = BW ? 'arid' : B ? 'dry' : fo >= 40 ? 'wood' : Cs ? 'med' : 'green';
      const Wh = Math.round(hp * .62);
      const sR = clamp(.7 + .5 * ((C.relief_m?.[i] ?? 450) / 900), .7, 1.25);
      const want = lod === 0 ? 1 + (rH() < .5 ? 1 : 0) : 3 + (rH() < .5 ? 1 : 0) + (lod >= 2 && rH() < .5 ? 1 : 0);
      const pts = [];
      for (let tries = 0; tries < want * 6 && pts.length < want; tries++) {
        const t = (rH() - .5) * 1.1, o = (rH() - .5) * .34;
        const dx = ax * t - ay * o, dy = (ay * t + ax * o) * .8 + .05;
        if (Math.hypot(dx, dy) > .55) continue;
        if (pts.some(([px, py]) => Math.hypot(px - dx, py - dy) < .32)) continue;
        if (!free(dx, dy, .12)) continue;
        pts.push([dx, dy]);
      }
      pts.sort((a, b) => a[1] - b[1]);
      for (const [dx, dy] of pts) {
        const v = (rH() * 12) | 0, m = sR * (.85 + rH() * .25) * (lod ? 1 : 1.1);
        add('hillock_' + hk, dx, dy, Wh, v, m, true); taken.push([dx, dy - .12, .26]);
      }
      if (lod) for (let d = 0; d < 3; d++) {
        const j = neighbor(i, d), p = rH(), s = .6 + rH() * .15, v = (rH() * 12) | 0, rj = relAt(j);
        if ((rj !== 'hills' && rj !== 'mountains') || p >= .5) continue;
        add('hillock_' + hk, (WX[j] - WX[i]) / 2 * kT / Rp + (rH() - .5) * .2, -(WY[j] - WY[i]) / 2 * kT / Rp + (rH() - .5) * .15, Wh, v, s * sR, true);
      }
    }
    // --- marsh pools with reeds (landscape.json marsh %; flat or hilly ground, never on mountains): ground-level, so
    //     placed first; count by % and zoom (usaciv: marsh from 'mid')
    if (mp >= 15 && rel !== 'mountains' && hp >= 8) {
      const rM = rnd(hseed(i, 61));
      const n = lod === 0 ? (mp >= 35 ? 1 : 0) : lod === 1 ? (mp >= 50 ? 2 : 1) : mp >= 50 ? 3 : mp >= 25 ? 2 : 1;
      const P3 = [[-.3, -.2], [.32, .02], [-.12, .42]];
      for (let k = 0; k < n; k++) {
        const [lx, ly] = n === 1 ? [0, .1] : P3[k]; const dx = lx + (rM() - .5) * .12, dy = ly + (rM() - .5) * .1;
        if (!free(dx, dy, .2)) continue;
        hexItems.push({ k: 'marsh', spr: marshSprite(Rp * (lod === 0 ? 1.5 : n === 1 ? 1.3 : 1.05), (rM() * 6) | 0, E.dpr), x: cx + dx * Rp, y: cy + dy * Rp, w: Rp, v: 0, m: 1, big: false, al, g: 1 });
        taken.push([dx, dy - .05, .3]);
      }
    }
    // --- forest clumps (flat ground; wooded hills carry their own trees)
    if (rel !== 'mountains' && !(rel === 'hills' && fo >= 40) && hp >= 5) {
      const rF = rnd(hseed(i, 37));
      let n = 0, single = 0;
      if (lod === 0) n = fo >= 40 ? 1 : 0;
      else if (lod === 1) n = fo >= 60 ? 3 : fo >= 30 ? 2 : fo >= 12 ? 1 : 0;
      else if (lod === 2) n = fo >= 60 ? 4 : fo >= 40 ? 3 : fo >= 20 ? 2 : fo >= 8 ? 1 : 0;
      else { n = fo >= 60 ? 5 : fo >= 30 ? 3 : fo >= 10 ? 2 : fo >= 5 ? 1 : 0; single = fo >= 20 ? 3 : 0; }
      if (rel === 'hills' && n) n = Math.max(1, n - 1);
      if (n) {
        const mixed = (hseed(i, 5) & 3) === 0;
        const type = cold || e >= 1100 ? 'conifer' : Cs ? 'med' : B ? (wet ? 'palm' : 'med') : mixed ? 'mixed' : 'broad';
        const Wc = Math.round(Rp * 1.05);
        for (const [lx, ly] of CLUMPS[n]) {
          let dx = lx + (rF() - .5) * .1, dy = ly + (rF() - .5) * .1; const v = (rF() * 8) | 0, m = (lod === 0 ? 1.3 : .88 + rF() * .22);
          if (poi && Math.hypot(dx, dy) < .3) { dx += dx >= 0 ? .3 : -.3; }
          if (!free(dx, dy, .12)) continue;
          add('clump_' + type, dx, dy, Wc, v, m); taken.push([dx, dy - .1, .26]);
        }
        const tk = type === 'conifer' ? 'tree_conifer' : type === 'palm' ? 'tree_palm' : 'tree_deciduous';
        for (let k = 0; k < single; k++) { const sp = SPOTS[7 + ((rF() * 6) | 0)], dx = sp[0] + (rF() - .5) * .1, dy = sp[1] + (rF() - .5) * .1; if (free(dx, dy, .06)) { add(tk, dx, dy, Math.round(Rp * .34), (rF() * 8) | 0, .85 + rF() * .3); taken.push([dx, dy - .05, .1]); } }
      }
    }
    // --- small stamps on the 13 spots
    if (lod >= 1 && rel !== 'mountains') {
      const rS = rnd(hseed(i, 53));
      const order = SPOTS.map((s, k) => [rS(), k]).sort((a, b) => a[0] - b[0]).map(x => SPOTS[x[1]]);
      const spots = [];
      for (const [sx, sy] of order) { const dx = sx + (rS() - .5) * .1, dy = sy + (rS() - .5) * .1; if (poi && Math.hypot(dx, dy) < .3) continue; spots.push([dx, dy]); }
      const put = (k, w, v, m, rr = .1) => { while (spots.length) { const [dx, dy] = spots.shift(); if (!free(dx, dy, rr)) continue; add(k, dx, dy, w, v, m); taken.push([dx, dy - .04, rr]); return true; } return false; };
      const L3 = (a, b, c2) => lod === 1 ? a : lod === 2 ? b : c2;
      // attested vines / olives
      let vine = HD?.vine?.[i] ? 1 : 0, olive = HD?.olive?.[i] ? (lod >= 2 ? 2 : 1) : 0;
      for (; vine > 0; vine--) put('vineyard', Math.round(Rp * .85), (rS() * 4) | 0, .9 + rS() * .2, .2);
      for (; olive > 0; olive--) put('olive_grove', Math.round(Rp * .85), (rS() * 6) | 0, .9 + rS() * .2, .2);
      // farmstead (villa rustica) in high-crop hexes
      const fp = rS();
      if ((lod >= 2 && cr >= 35 && fp < .3) || (lod === 1 && cr >= 55 && fp < .12)) put('farmstead', Math.round(Rp * .62), (rS() * 4) | 0, .9 + rS() * .2, .16);
      // reeds on floodplains / river banks (low crop)
      if (lod >= 2 && C.feature[i] > 0 && cr < 40 && mp < 15 && rS() < .6) put('reeds', Math.round(Rp * .55), (rS() * 4) | 0, .85 + rS() * .2, .14);
      const cropCut = cr >= 50 ? .5 : 1;
      const tw = Math.round(Rp * .32);
      if (BW || t === 'desert') {
        if (!(wet || cr >= 15)) {
          if (t === 'desert' && ar >= 50) for (let k = 0; k < L3(1, 2, 2); k++) put('dunes', Math.round(Rp * .7), (rS() * 6) | 0, .85 + rS() * .3, .2);
          for (let k = 0; k < L3(1, 3, 4); k++) put('rock', Math.round(Rp * .3), (rS() * 4) | 0, .8 + rS() * .4, .06);
        } else for (let k = 0; k < L3(1, 2, 3); k++) put('tuft_dry', tw, (rS() * 6) | 0, .85 + rS() * .3, .06);
      } else if (B || t === 'tundra' || t === 'snow') {
        const n = Math.round(L3(3, 5, 8) * cropCut);
        for (let k = 0; k < n; k++) put(t === 'tundra' || t === 'snow' ? (k % 2 ? 'rock' : 'tuft_dry') : (k % 3 === 2 ? 'tuft_dry' : 'scrub_sage'), tw, (rS() * 6) | 0, .8 + rS() * .4, .06);
      } else if (Cs && fo < 40) {
        const n = Math.round(L3(2, 3, 5) * cropCut), m2 = Math.round(L3(1, 2, 3) * cropCut);
        for (let k = 0; k < n; k++) put('scrub_med', Math.round(Rp * .34), (rS() * 6) | 0, .8 + rS() * .4, .07);
        for (let k = 0; k < m2; k++) put('tuft_dry', tw, (rS() * 6) | 0, .8 + rS() * .4, .06);
        if (rel === 'hills' && rS() < .5) put('rock', Math.round(Rp * .26), (rS() * 4) | 0, .8 + rS() * .3, .06);
      } else {
        const n = Math.round(L3(2, 3, 5) * cropCut);
        const tk = t === 'plains' ? 'tuft_dry' : 'tuft';
        for (let k = 0; k < n; k++) put(tk, tw, (rS() * 6) | 0, .8 + rS() * .4, .06);
        if (rel === 'hills' && lod >= 2 && rS() < .4) put('rock', Math.round(Rp * .26), (rS() * 4) | 0, .8 + rS() * .3, .06);
      }
    }
    for (const it of hexItems) {
      if (urb && urb(it.x, it.y) > (it.big ? .3 : .08)) continue; // town fabric drawn here
      items.push(it);
    }
  }
  items.sort((a, b) => (b.g || 0) - (a.g || 0) || a.y - b.y || a.x - b.x); // ground-level glyphs (marsh) first
  const g0 = E.alpha ?? 1;
  let ga = -1;
  for (const it of items) {
    if (it.w * it.m < 2.5) continue;
    const sc = it.spr || E.getSprite(it.k, it.w, it.v, { dpr: E.dpr }); if (!sc || !sc.width) continue;
    const a = g0 * it.al; if (a !== ga) { c.globalAlpha = a; ga = a; }
    const m = it.m;
    c.drawImage(sc, it.x - sc.ax * m, it.y - sc.ay * m, sc.cssW * m, sc.cssH * m);
  }
  c.globalAlpha = 1;
}
