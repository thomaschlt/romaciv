/* rome.js: Plastico-like, multi-hex model of Rome in AD 117 (owner: C; contract: research/v6/SPEC.md §2.4, §3, §7.2).
 *
 * The urbs is drawn on a flat plan (north up) so the Tiber, the hills and the 7-hex flower line up with the map; the model
 * look comes from oblique extrusion (heights rise straight up on screen), lit west/south walls and soft long shadows.
 *  - Frame: real LAEA metres d = p − O (O = Rome's cities.json point) → model = C + d/|d|·g(|d|), C = centre of hex 6410.
 *    g is linear (×M ≈ 7.92) inside r0 = 3 km and compresses the suburbium (3–14 km) into the petals (§2.4).
 *  - Content: rome117.json (monuments, courses, hills, zoning, suburbium); nothing dated after AD 117 is drawn (the build
 *    refuses it, and this module re-checks `built` and the post-117 blocklist). The Pantheon is drawn damaged (fire c.110).
 *  - Fabric (insulae, domus, horrea, gardens) is MODELED from the zoning weights: seeded, zoom-stable lots merged by
 *    level (2×2 groups) so the on-screen pitch never drops under ~5 px.
 *  - Painting: world-aligned 512 css px sub-tiles keyed (L, tx, ty, dpr) in a 16 MP LRU; while a sub-tile is missing the
 *    nearest painted level is drawn scaled (no holes); at most one new sub-tile is painted after the frame deadline.
 * No dependency on other modules (pure, deterministic: local mulberry32 / FNV-1a, never Math.random). */

const SQ3 = Math.sqrt(3);
const TS = 512;                                   // sub-tile size (css px)
const MP_BUDGET = 16e6;                           // device pixels kept for sub-tiles
const KEEP_MS = 500;                              // a sub-tile used in the last 500 ms is never evicted
const DEF_HEXES = [6410, 6411, 6263, 6262, 6409, 6560, 6561];
const DEF_ORIGIN = [12.4851, 41.8928];
const NB = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const POST117 = /Caracalla|Diocletian|Constantin|Aurelian Wall|Venus and Roma|Hadrian(eum|'s (Mausoleum|Arch|Library|Gate))|Severan|Septizodium|Pons Aelius|Aelia Capitolina/i;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/* ------------------------------------------------------------------ palette (technique note §3.3, SPEC §7.2) */
const PAL = {
  ground: '#bba27e', groundHi: '#c6ae89', street: '#9e8c74', basalt: '#857a6a', dirt: '#b39a74',
  plaster: ['#eed6b0', '#e6c79e', '#ddbb8f', '#f1dcb8'], brick: '#b06a48',
  roofs: ['#c98862', '#bd7854', '#b46e4e', '#d09872'], flat: ['#ead2aa', '#e0c69c', '#efd9b2', '#d9be93'],
  marble: '#f2ede2', trav: '#e8dcc0', aqu: '#a8634a', aquD: '#7d4632',
  trees: ['#3f5a2e', '#557a3a', '#7d9a52'], cypress: '#33502b', garden: '#8fa065', gardenD: '#6f8a4a', grass: '#a7ad74',
  // v7 rivers: the Tiber and the canals use the map's river palette (water.js RIVER: fill #5fa6d6, bank) so the model's
  // river continues the hydro ribbon in the same colour (was a grey teal #6f8f84)
  water: '#5fa6d6', waterD: '#3d6f92', waterHi: '#a9d3ee', sand: '#e2c07c', gold: '#d8b25a', bronze: '#a88442',
  templeRoof: '#c9805a', hillSide: '#9a8160', hillTop: '#d2bd94', vault: '#d2bf9a', camp: '#d1bf97', campRoof: '#a85a38',
  granite: '#c79c86', earth: '#b98a6c', scaffold: '#8a6a44', interior: '#6f5b45',
  shadow: 'rgba(60,38,18,.34)', shadowTone: '#8f7759', ol: 'rgba(60,40,20,.42)',   // shadowTone = ground #bba27e under rgba(60,38,18,.34)
};
// merged fabric (R0–R2): low-contrast warm tones so the hero monuments read first
const MUTED = ['#e6caa0', '#d9b88c', '#cf9f78', '#e0c096'], MUTED_WALL = '#d3b389';
// hill terraces: tops a little lighter as they rise (lit relief), sides a soft earth tone; close to the ground colour
const HILL_TOP = ['#c0a680', '#c6ad87', '#ccb48e'], HILL_SIDE = ['#a08766', '#a68d6b', '#ac9370'];
const ZONE_GREEN = { campus_open: 'rgba(170,168,112,', horti: 'rgba(128,146,88,', suburban_villas: 'rgba(160,160,108,', necropolis: 'rgba(168,160,112,' };
const SHD = [0.0, 0.06, 0.12, 0.21, 0.3];       // darkening of side faces by facing (west → east)

/* ------------------------------------------------------------------ small utilities */
function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
function hash3(a, b, c) { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return h >>> 0; }
function mulberry(a) { a >>>= 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const shadeCache = new Map();
/** Hex colour darkened by f (0..1) or lightened by −f. */
function shade(hex, f) {
  if (!f) return hex;
  const key = hex + f; let v = shadeCache.get(key); if (v) return v;
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f > 0) { r *= 1 - f; g *= 1 - f; b *= 1 - f; } else { r += (255 - r) * -f; g += (255 - g) * -f; b += (255 - b) * -f; }
  v = `rgb(${r | 0},${g | 0},${b | 0})`; shadeCache.set(key, v); return v;
}
const shTab = new Map();
function shadesOf(wall) { let a = shTab.get(wall); if (!a) { a = SHD.map(f => shade(wall, f)); shTab.set(wall, a); } return a; }
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = L2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function distLine(px, py, L) { let d = Infinity; for (let i = 0; i + 1 < L.length; i++) d = Math.min(d, distSeg(px, py, L[i][0], L[i][1], L[i + 1][0], L[i + 1][1])); return d; }
function inPoly(x, y, P) { let ins = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins; } return ins; }
/** Convex hull (monotone chain) of a flat point array → flat array. */
function hull(F) {
  const n = F.length >> 1; const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => F[2 * a] - F[2 * b] || F[2 * a + 1] - F[2 * b + 1]);
  const cr = (o, a, b) => (F[2 * a] - F[2 * o]) * (F[2 * b + 1] - F[2 * o + 1]) - (F[2 * a + 1] - F[2 * o + 1]) * (F[2 * b] - F[2 * o]);
  const lo = [], up = [];
  for (const i of idx) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], i) <= 0) lo.pop(); lo.push(i); }
  for (let k = idx.length - 1; k >= 0; k--) { const i = idx[k]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], i) <= 0) up.pop(); up.push(i); }
  lo.pop(); up.pop(); const out = []; for (const i of lo.concat(up)) out.push(F[2 * i], F[2 * i + 1]); return out;
}
function mkCanvas(w, h) {
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  throw new Error('rome.js: no canvas available');
}
function pathPoly(p, F, close = true) { p.moveTo(F[0], F[1]); for (let i = 2; i < F.length; i += 2) p.lineTo(F[i], F[i + 1]); if (close) p.closePath(); }
function fillPoly(c, F, col) { c.beginPath(); pathPoly(c, F); c.fillStyle = col; c.fill(); }
function liftF(F, dz) { const o = F.slice(); for (let i = 1; i < o.length; i += 2) o[i] -= dz; return o; }
function centroidY(F) { let s = 0; for (let i = 1; i < F.length; i += 2) s += F[i]; return s / (F.length >> 1); }

/* ------------------------------------------------------------------ module state */
let G = null, REC = null, DATA = null, SATREC = [];
let SPC = 25000, RM = SPC / SQ3;
let P = { r0: 3000, M: 0.95 * 25000 / 3000, rmax: 37000, lam: 4000 };
let O = [0, 0], C = [0, 0], ROT = 0, HEXES = DEF_HEXES.slice();
let FLOWER = null, FBB = null, SLOTS = [], CLEAR = [];
let SC = null;                                    // scene (built once per init)
let initErr = null;
const tiles = new Map();                          // key → {cv, mp, t, L, tx, ty, dpr}
let tileMP = 0;
const blots = new Map();                          // `${L}|${dpr}` → canvas
const fabricByG = new Map();

/* ------------------------------------------------------------------ fisheye (§2.4) */
function gOf(r) { const { r0, M, rmax, lam } = P; return r <= r0 ? M * r : M * r0 + (rmax - M * r0) * (1 - Math.exp(-(r - r0) / lam)); }
function gPrime(r) { const { r0, M, rmax, lam } = P; return r <= r0 ? M : (rmax - M * r0) / lam * Math.exp(-(r - r0) / lam); }
/** Local linear scale (model m per real m) at real radius r: M inside r0, geometric mean of radial/tangential beyond. */
function lsOf(r) { return r <= P.r0 ? P.M : Math.sqrt(gOf(r) / r * gPrime(r)); }
function fish(dx, dy) { const r = Math.hypot(dx, dy); if (r < 1e-9) return [C[0], C[1]]; const s = gOf(r) / r; return [C[0] + dx * s, C[1] + dy * s]; }
function realOf(lon, lat) { const p = G.project(lon, lat); return [p[0] - O[0], p[1] - O[1]]; }

/* ------------------------------------------------------------------ public API */
/**
 * geo: { project(lon,lat)->[x,y] LAEA, hexCenter(hx)->[x,y], SPACING, R_m, kOfLevel(L), levelOf(k), dpr() }
 * rec: hexcities CityRec of 'roma' (draw === 'rome'); data: rome117.json; satellites: CityRec[] (for clearings)
 */
export function init(geo, rec, data, satellites) {
  G = geo; REC = rec || null; DATA = data || null; SATREC = Array.isArray(satellites) ? satellites : [];
  clear(); resetScene(); SC = null; initErr = null;
  SPC = +geo?.SPACING || 25000; RM = +geo?.R_m || SPC / SQ3;
  const fe = REC?.rome?.fisheye || {};
  P = { r0: +fe.r0_m || 3000, M: +fe.M || 0.95 * SPC / 3000, rmax: +fe.rmax_m || 1.48 * SPC, lam: +fe.lambda_m || 4000 };
  const origin = Array.isArray(fe.origin) ? fe.origin : (REC && isFinite(REC.lon) ? [REC.lon, REC.lat] : DEF_ORIGIN);
  HEXES = Array.isArray(REC?.rome?.hexes) && REC.rome.hexes.length === 7 ? REC.rome.hexes.map(Number) : DEF_HEXES.slice();
  try {
    O = G.project(origin[0], origin[1]);
    const hc = G.hexCenter(HEXES[0]);
    C = hc && isFinite(hc[0]) && isFinite(hc[1]) ? [hc[0], hc[1]] : O.slice();
    const v = G.project(origin[0] + 0.01, origin[1]); ROT = Math.atan2(v[1] - O[1], v[0] - O[0]);
    buildFlower(); buildSlots();
    if (DATA && Array.isArray(DATA.monuments)) { const t0 = now(); SC = buildScene(); SC.buildMs = now() - t0; }
  } catch (e) { initErr = e; SC = null; console.error('[rome] init failed', e); }
}
export function ready() { return !!(G && SC); }
export function flowerHexes() { return Int32Array.from(HEXES); }
export function toModel(lon, lat) { if (!G) return [0, 0]; const d = realOf(lon, lat); return fish(d[0], d[1]); }
/** v7 (SPEC_ADDENDUM_city_rules.md, exception Rome): the 7-hex model replaces Rome's ordinary tiles only when zoomed in,
 *  from Rpx = hexPx / sqrt(3) >= 18 (hexPx 31.2). Below, Rome follows the normal city rules (dot, then one megalopolis
 *  tile in its cell + 2 metro spills, drawn by map.js / hexcity.js) and this returns 'hidden'. Hard switch, like usaciv's
 *  dot / tile switch. Above: model R1 31–60, R2 60–150, R3 150–320, R4 >= 320 (the blot of v6 is no longer used). */
export const MODEL_FROM_HEXPX = 18 * Math.sqrt(3);
export function lod(hexPx) {
  const hp = +hexPx || 0;
  if (hp < MODEL_FROM_HEXPX || !SC) return { mode: 'hidden', detail: 0, alpha: 0 };
  return { mode: 'model', detail: detOf(hp), alpha: 1 };
}
function detOf(hp) { return hp < 24 ? 0 : hp < 60 ? 1 : hp < 150 ? 2 : hp < 320 ? 3 : 4; }
/** World bounds of the urbs (banner anchoring, culling). */
export function bounds() {
  const rU = P.M * P.r0 * 1.02;
  return { cx: C[0], cy: C[1], rUrbs: rU, rFlower: 1.5 * SPC, top: [C[0], C[1] + rU], bbox: FBB ? FBB.slice() : null };
}
/** Satellites' drawing slots (world) so map.js can draw them on top. */
export function satelliteSlots() { return SLOTS.map(s => ({ ...s })); }
export function clear() {
  tiles.clear(); tileMP = 0; blots.clear();
}
function resetScene() { fabricByG.clear(); }
/** Debug/inspection: counts and timings (dev page, API.md). */
export function _sc() { return SC; }
export function stats() {
  return { ready: ready(), error: initErr ? String(initErr) : null, buildMs: SC?.buildMs ?? null, lots: SC?.lots.length ?? 0, items: SC?.items.length ?? 0,
    monuments: SC?.mons.length ?? 0, skipped: SC?.skipped || [], tiles: tiles.size, tileMP: +(tileMP / 1e6).toFixed(2), lastPaintMs: lastPaint.slice(-12) };
}
const lastPaint = [];

/* ------------------------------------------------------------------ flower + satellites */
function buildFlower() {
  const cents = [C.slice()];
  for (const [q, r] of NB) cents.push([C[0] + RM * SQ3 * (q + r / 2), C[1] + RM * 1.5 * r]);
  const edges = new Map(), key = p => `${Math.round(p[0])},${Math.round(p[1])}`;
  for (const c of cents) {
    const V = []; for (let i = 0; i < 6; i++) { const a = Math.PI / 2 + i * Math.PI / 3; V.push([c[0] + RM * Math.cos(a), c[1] + RM * Math.sin(a)]); }
    for (let i = 0; i < 6; i++) { const a = V[i], b = V[(i + 1) % 6]; const k1 = key(a) + '|' + key(b), k2 = key(b) + '|' + key(a); if (edges.has(k2)) edges.delete(k2); else edges.set(k1, [a, b]); }
  }
  // chain boundary edges
  const next = new Map(); for (const [a, b] of edges.values()) next.set(key(a), [a, b]);
  const start = edges.values().next().value[0]; const ring = [start]; let cur = key(start);
  for (let guard = 0; guard < 40; guard++) { const e = next.get(cur); if (!e) break; const b = e[1]; if (key(b) === key(start)) break; ring.push(b); cur = key(b); }
  FLOWER = insetPoly(ring, 0.02 * RM);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of FLOWER) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  FBB = [x0, y0, x1, y1];
}
function insetPoly(P0, d) {
  const n = P0.length; let A2 = 0; for (let i = 0; i < n; i++) { const a = P0[i], b = P0[(i + 1) % n]; A2 += a[0] * b[1] - b[0] * a[1]; }
  const s = A2 > 0 ? 1 : -1, out = [];
  for (let i = 0; i < n; i++) {
    const p = P0[(i - 1 + n) % n], c = P0[i], q = P0[(i + 1) % n];
    const n1 = norm2(-(c[1] - p[1]) * s, (c[0] - p[0]) * s), n2 = norm2(-(q[1] - c[1]) * s, (q[0] - c[0]) * s);
    const m = norm2(n1[0] + n2[0], n1[1] + n2[1]); const cos = m[0] * n1[0] + m[1] * n1[1] || 1;
    out.push([c[0] + m[0] * d / cos, c[1] + m[1] * d / cos]);
  }
  return out;
}
function norm2(x, y) { const L = Math.hypot(x, y) || 1; return [x / L, y / L]; }
function buildSlots() {
  SLOTS = []; CLEAR = [];
  const sats = Array.isArray(REC?.rome?.satellites) ? REC.rome.satellites : SATREC.map(r => ({ id: r.id, hx: r.hx }));
  for (const s of sats) {
    if (!s || s.hx === undefined || s.hx === null) continue;
    let hc = null; try { hc = G.hexCenter(+s.hx); } catch { hc = null; }
    if (!hc || !isFinite(hc[0])) continue;
    let off = Array.isArray(s.off) ? s.off : null;
    if (!off) { const d = norm2(hc[0] - C[0], hc[1] - C[1]); off = [d[0] * 0.30 * SPC / RM, d[1] * 0.30 * SPC / RM]; }
    const x = hc[0] + off[0] * RM, y = hc[1] + off[1] * RM;
    SLOTS.push({ id: s.id, hx: +s.hx, x, y, scale: +s.scale || 0.45 });
    CLEAR.push([x, y, 0.22 * SPC]);
  }
}
const inClearing = (x, y, pad = 0) => CLEAR.some(c => Math.hypot(x - c[0], y - c[1]) < c[2] + pad);

/* ------------------------------------------------------------------ scene: data → model geometry */
const HERO1 = new Set(['amphitheatrum_flavium', 'circus_maximus', 'aedes_iovis_capitolini', 'domus_flavia', 'domus_augustana', 'thermae_traiani', 'forum_traiani', 'columna_traiani', 'basilica_ulpia', 'mausoleum_augusti', 'theatrum_pompei', 'castra_praetoria', 'stadium_domitiani']);
const R0_HERO = new Set(['amphitheatrum_flavium', 'circus_maximus', 'aedes_iovis_capitolini', 'area_capitolina', 'domus_flavia', 'domus_augustana', 'domus_tiberiana', 'thermae_traiani', 'mausoleum_augusti', 'castra_praetoria', 'forum_traiani', 'theatrum_pompei', 'stadium_domitiani', 'circus_gai_neronis']);
const TEMPLE_FRONT = { pantheon: 'N' };
// left-bank (Aventine / Testaccio plain) river-port buildings: never pushed onto the Transtiberim side
const BANK_E = new Set(['emporium', 'porticus_aemilia', 'horrea_galbana', 'mons_testaceus']);
const TRIM_AT_BANK = new Set(['porticus_aemilia']);
const FLAT_KINDS = new Set(['sacred_area', 'open_area', 'water', 'obelisk', 'port']);   // drawn before what stands on them          // default front = the end facing most south
const COMPASS = { N: 90, NE: 45, E: 0, SE: -45, S: -90, SW: -135, W: 180, NW: 135, SSW: -112.5 };
// orientation corrections from Platner & Ashby 1929 (public domain): Marcellus "the stage is toward the river, and the main
// axis runs north-north-east and south-south-west"; Balbus: main axis NW–SE, cavea curve tangent to the Via Arenula (NW).
const OPENS_FIX = { theatrum_marcelli: 'SSW', theatrum_balbi: 'SE' };
// courtyards / buildings inside porticoes (Porticus Octaviae: temples of Juno Regina and Jupiter Stator; Philippi: Hercules Musarum)
const PORTICO_TEMPLES = { porticus_octaviae: 2, porticus_philippi: 1, porticus_divorum: 2, porticus_minucia_frumentaria: 0 };
const GARDEN_COURTS = new Set(['porticus_pompei', 'porticus_liviae', 'templum_pacis', 'stadium_palatinum', 'templum_divi_claudii']);

/** Fallback suburbium (used only when rome117.json has no `suburbium` block): attested places 3–14 km out. */
const SUB_FALLBACK = [
  { id: 'pons_milvius', name: 'Pons Milvius', kind: 'bridge', lon: 12.4672, lat: 41.9358, status: 'attested', source: 'Pleiades (CC BY) 422969; Platner & Ashby 1929 s.v. Pons Mulvius (rebuilt 109 BC)' },
  { id: 'sepulcrum_caeciliae_metellae', name: 'Sepulcrum Caeciliae Metellae', kind: 'tomb', lon: 12.5213, lat: 41.8524, status: 'attested', source: 'Platner & Ashby 1929 s.v. Sepulcrum Caeciliae Metellae (late 1st c. BC)' },
  { id: 'villa_liviae', name: 'Villa Liviae ad Gallinas Albas', kind: 'villa', lon: 12.4870, lat: 41.9858, status: 'inferred', source: 'Suetonius, Galba 1; Pliny NH 15.136 (Prima Porta villa, Augustan)' },
];
/** Consular roads beyond the urban course data (MODELED radial polylines between attested landmarks). */
const RIM_ROADS = [
  { name: 'Via Appia', line: [[12.497, 41.877], [12.5085, 41.866], [12.5213, 41.8524], [12.545, 41.83], [12.58, 41.795], [12.62, 41.755]] },
  { name: 'Via Latina', line: [[12.500, 41.876], [12.517, 41.864], [12.545, 41.845], [12.59, 41.81]] },
  { name: 'Via Ostiensis', line: [[12.4805, 41.873], [12.4775, 41.858], [12.46, 41.84], [12.43, 41.81], [12.39, 41.775]] },
  { name: 'Via Portuensis', line: [[12.474, 41.880], [12.462, 41.866], [12.44, 41.85], [12.40, 41.82]] },
  { name: 'Via Aurelia', line: [[12.46, 41.887], [12.445, 41.888], [12.42, 41.892], [12.37, 41.90]] },
  { name: 'Via Cornelia', line: [[12.4545, 41.902], [12.44, 41.91], [12.41, 41.925]] },
  { name: 'Via Triumphalis', line: [[12.456, 41.905], [12.448, 41.925], [12.44, 41.95], [12.43, 41.98]] },
  { name: 'Via Flaminia', line: [[12.4765, 41.911], [12.471, 41.926], [12.4672, 41.9358], [12.472, 41.95], [12.48, 41.975], [12.49, 42.01]] },
  { name: 'Via Salaria', line: [[12.4995, 41.914], [12.504, 41.928], [12.51, 41.95], [12.52, 41.98]] },
  { name: 'Via Nomentana', line: [[12.505, 41.910], [12.52, 41.922], [12.545, 41.94], [12.58, 41.97]] },
  { name: 'Via Tiburtina', line: [[12.51, 41.900], [12.525, 41.903], [12.56, 41.912], [12.62, 41.93], [12.68, 41.95]] },
  { name: 'Via Praenestina', line: [[12.53, 41.889], [12.55, 41.888], [12.6, 41.882], [12.66, 41.87]] },
  { name: 'Via Labicana', line: [[12.53, 41.889], [12.55, 41.882], [12.6, 41.865], [12.66, 41.845]] },
];
/** MODELED continuations (used only when rome117.json lacks `tiberis_ext` / extended aqueducts). */
const TIBER_EXT = { north: [[12.4668, 41.935], [12.468, 41.948], [12.478, 41.962], [12.492, 41.985], [12.50, 42.02]], south: [[12.465, 41.868], [12.468, 41.858], [12.46, 41.848], [12.442, 41.84], [12.42, 41.83], [12.395, 41.812], [12.36, 41.785]] };
const AQ_EXT = { aqua_claudia_anio_novus: [[12.60, 41.838], [12.575, 41.852], [12.558, 41.862], [12.542, 41.8735]], aqua_marcia_tepula_iulia: [[12.585, 41.842], [12.565, 41.856], [12.545, 41.870], [12.525, 41.883]] };

function monOk(m) {
  if (!m || !isFinite(m.lon) || !isFinite(m.lat) || !m.footprint) return false;
  if (isFinite(+m.built) && +m.built > 117) return false;
  if (m.destroyed !== null && m.destroyed !== undefined && isFinite(+m.destroyed) && +m.destroyed <= 117) return false;
  const nm = `${m.name_en || ''} ${m.name_la || ''}`;
  if (POST117.test(nm)) return false;
  return true;
}
function outlineOf(m) {
  const o = DATA.osm_outlines?.[m.id] || m.footprint?.poly || m.footprint?.area_poly || null;
  return Array.isArray(o) && o.length >= 3 ? o : null;
}

function buildScene() {
  const S = { mons: [], items: [], ground: { rivers: [], island: null, streets: [], roads: [], gardens: [], pave: [] }, hills: [], lots: [], zones: [], frames: [], skipped: [] };
  const D = DATA, rnd = mulberry(REC?.seed ?? fnv('hc:roma'));
  const M = P.M, HZ = 0.9;                       // z_world = height_m · M · 0.9
  /* --- hills (real space, then model polygons per terrace) */
  for (const h of D.hills || []) {
    if (!isFinite(h.lon)) continue;
    const c = realOf(h.lon, h.lat), fp = h.footprint || {}, ra = +fp.a_m || 200, rb = +fp.b_m || 150, rot = ((+fp.rot_deg || 0) * Math.PI / 180) + ROT;
    const H = Math.max(0, (+h.summit_m_asl || 30) - 15);
    const terr = [];
    for (const [s, f] of [[1, 0.4], [0.8, 0.7], [0.58, 1]]) {
      const pts = []; for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, wob = 1 + 0.06 * Math.sin(a * 3 + c[0]) ; const u = Math.cos(a) * ra * s * wob, v = Math.sin(a) * rb * s * wob; pts.push(...fish(c[0] + u * Math.cos(rot) - v * Math.sin(rot), c[1] + u * Math.sin(rot) + v * Math.cos(rot))); }
      terr.push({ F: pts, z: H * f * HZ * lsOf(Math.hypot(c[0], c[1])) });
    }
    const name = String(h.name_la || h.name_en || '').replace(/\s*\(.*\)\s*/, '');
    S.hills.push({ id: h.id, name, c, ra, rb, rot, H, terr, m: fish(c[0], c[1]), bb: bbF(terr[0].F) });
  }
  const elevReal = (x, y) => { // real metres of terrace height above the valley floor at real point (x, y)
    let z = 0;
    for (const h of S.hills) {
      const dx = x - h.c[0], dy = y - h.c[1], u = dx * Math.cos(h.rot) + dy * Math.sin(h.rot), v = -dx * Math.sin(h.rot) + dy * Math.cos(h.rot);
      const e = Math.hypot(u / h.ra, v / h.rb); if (e >= 1.03) continue;
      const f = e < 0.58 ? 1 : e < 0.8 ? 0.7 : 0.4; z = Math.max(z, h.H * f);
    }
    return z;
  };
  S.elevReal = elevReal;

  /* --- courses: Tiber (+ext), island, streets, aqueducts, Servian wall */
  const courses = Array.isArray(D.courses) ? D.courses : [];
  const tib = courses.find(c => c.id === 'tiberis');
  const tibReal = tib ? tib.line.map(p => realOf(p[0], p[1])) : [];
  const exts = courses.filter(c => /^tiberis_ext/.test(c.id || ''));
  const tibW = +tib?.width_m || 100;
  if (tib) S.ground.rivers.push({ id: 'tiberis', real: tibReal, w: tibW, name: tib.name_la || 'Tiberis' });
  if (exts.length) {
    for (const e of exts) for (const L of (e.parts || e.lines || (e.line ? [e.line] : []))) {
      if (!Array.isArray(L) || L.length < 2) continue;
      let real = L.map(p => realOf(p[0], p[1]));
      // join the part to the nearer end of the urban course (straight, MODELED) so the river never breaks
      if (tibReal.length) {
        const ends = [tibReal[0], tibReal[tibReal.length - 1]], dS = Math.min(...ends.map(q => Math.hypot(q[0] - real[0][0], q[1] - real[0][1]))), dE = Math.min(...ends.map(q => Math.hypot(q[0] - real[real.length - 1][0], q[1] - real[real.length - 1][1])));
        if (dS <= dE) { const q = ends.reduce((b, q2) => (Math.hypot(q2[0] - real[0][0], q2[1] - real[0][1]) < Math.hypot(b[0] - real[0][0], b[1] - real[0][1]) ? q2 : b)); if (dS > 30) real = [q].concat(real); }
        else { const z = real[real.length - 1], q = ends.reduce((b, q2) => (Math.hypot(q2[0] - z[0], q2[1] - z[1]) < Math.hypot(b[0] - z[0], b[1] - z[1]) ? q2 : b)); if (dE > 30) real = real.concat([q]); }
      }
      // v7 rivers hand-off: join the far end of the part to the TRUE point where the drawn (hydro) Tiber crosses the
      // flower outline (map.js clips the hydro ribbon out of the flower while the model shows), so the river runs on
      // unbroken; the joining segment is drawn unfished (MODELED)
      const ho = e.handoff || {}, dF = Math.hypot(real[0][0], real[0][1]), dL = Math.hypot(real[real.length - 1][0], real[real.length - 1][1]);
      const up = dF > dL, hp = up ? ho.in : ho.out;
      const rr = { id: e.id, real: densify(real, 400), w: +e.width_m || tibW, ext: true };
      if (Array.isArray(hp) && hp.length === 2) rr.join = { at: up ? 'start' : 'end', world: G.project(hp[0], hp[1]) };
      S.ground.rivers.push(rr);
    }
  }
  else if (tib) for (const k of ['north', 'south']) S.ground.rivers.push({ id: 'tiberis_ext_' + k, real: TIBER_EXT[k].map(p => realOf(p[0], p[1])), w: tibW, ext: true, modeled: true });
  for (const r of S.ground.rivers) {
    r.F = r.real.flatMap(p => fish(p[0], p[1]));
    if (r.join) { // straight unfished join (8 steps) to the hydro hand-off point; widths follow the adjacent model vertex
      const [wx, wy] = r.join.world, n = 8;
      if (r.join.at === 'start') { const x0 = r.F[0], y0 = r.F[1], add = [], ra = []; for (let k = 0; k < n; k++) { add.push(lerp(wx, x0, k / n), lerp(wy, y0, k / n)); ra.push(r.real[0]); } r.F = add.concat(r.F); r.real = ra.concat(r.real); }
      else { const m = r.F.length, x0 = r.F[m - 2], y0 = r.F[m - 1]; for (let k = 1; k <= n; k++) { r.F.push(lerp(x0, wx, k / n), lerp(y0, wy, k / n)); r.real.push(r.real[r.real.length - 1]); } }
    }
  }
  const isl = courses.find(c => c.kind === 'island' && Array.isArray(c.poly));
  if (isl) { const real = isl.poly.map(p => realOf(p[0], p[1])); S.ground.island = { real, F: real.flatMap(p => fish(p[0], p[1])), name: isl.name_la || 'Insula Tiberina' }; }
  const streets = courses.filter(c => c.kind === 'street' || c.kind === 'canal');
  for (const s of streets) { const real = (s.line || []).map(p => realOf(p[0], p[1])); if (real.length < 2) continue; S.ground.streets.push({ id: s.id, real, F: real.flatMap(p => fish(p[0], p[1])), w: +s.width_m || 6, canal: s.kind === 'canal' }); }
  for (const r of RIM_ROADS) { const real = r.line.map(p => realOf(p[0], p[1])); S.ground.roads.push({ name: r.name, real, F: densify(real).flatMap(p => fish(p[0], p[1])), w: 9 }); }
  const streetReal = S.ground.streets.filter(s => !s.canal).map(s => s.real);
  const riverReal = S.ground.rivers.filter(r => !r.ext).map(r => r.real);
  const islandReal = S.ground.island?.real || null;

  /* --- monuments */
  const mons = (D.monuments || []).filter(m => { const ok = monOk(m); if (!ok) S.skipped.push(m?.id); return ok; });
  for (const m of mons) {
    const fp = m.footprint; let d = realOf(m.lon, m.lat);
    let a = Math.max(4, +fp.a_m || 20); const b = Math.max(3, +fp.b_m || a);
    const rot = (+fp.rot_deg || 0) * Math.PI / 180 + ROT;
    // the Tiber course is the modern embanked line: push riverside buildings back onto land (placement: displaced)
    let displaced = 0, rot2 = rot;
    if (TRIM_AT_BANK.has(m.id)) a *= 0.6;   // identification/extent debated: drawn shortened (modeled) so it fits behind the quay
    const nearIsland = islandReal && islandReal.some(q => Math.hypot(q[0] - d[0], q[1] - d[1]) < 160);
    if (m.kind === 'bridge' && riverReal.length) { // a bridge crosses the river: centre it on the nearest river point, deck across the flow
      const L0 = riverReal[0], np = nearestPt(L0, d[0], d[1]);
      if (!nearIsland && Math.hypot(d[0] - np[0], d[1] - np[1]) < 180) { a = Math.max(a, tibW * 1.3); displaced = Math.round(Math.hypot(d[0] - np[0], d[1] - np[1])); d = np; const t = nearestDir([L0], np); if (t) rot2 = Math.atan2(t[0], -t[1]); }
    } else if (m.kind === 'port' && riverReal.length) { // river port: a quay strip along the (left) bank
      const L0 = riverReal[0], np = nearestPt(L0, d[0], d[1]), t = nearestDir([L0], np); let n = riverSideNormal(L0, d[0], d[1]);
      if (BANK_E.has(m.id) && n[0] < 0) n = [-n[0], -n[1]];
      const d2 = [np[0] + n[0] * (tibW / 2 + b / 2 + 2), np[1] + n[1] * (tibW / 2 + b / 2 + 2)]; displaced = Math.round(Math.hypot(d2[0] - d[0], d2[1] - d[1])); d = d2; if (t) rot2 = Math.atan2(t[1], t[0]);
    } else if (m.kind !== 'island' && riverReal.length && distLine(d[0], d[1], riverReal[0]) < 420) for (let it = 0; it < 8 && displaced < 320; it++) {
      // the Tiber course is the modern embanked line: push riverside buildings back onto land (placement: displaced)
      let sideN = riverSideNormal(riverReal[0], d[0], d[1]); let best = 0;
      if (BANK_E.has(m.id) && sideN[0] < 0) sideN = [-sideN[0], -sideN[1]];
      for (let su = -1; su <= 1.001; su += 0.25) for (const sv of [-1, 0, 1]) {
        const u = su * a / 2, v = sv * b / 2, px = d[0] + u * Math.cos(rot) - v * Math.sin(rot), py = d[1] + u * Math.sin(rot) + v * Math.cos(rot);
        if (islandReal && inPoly(px, py, islandReal)) continue;
        const np = nearestPt(riverReal[0], px, py), pen = tibW / 2 + 6 + (BANK_E.has(m.id) ? 92 : 0) - Math.hypot(px - np[0], py - np[1]); if (pen > best) best = pen;
      }
      if (best <= 0.5) break;
      const step = Math.min(best + 2, 120); d = [d[0] + sideN[0] * step, d[1] + sideN[1] * step]; displaced += step;
    }
    const r = Math.hypot(d[0], d[1]), ls = lsOf(r);
    const ax = Math.cos(rot2), ay = Math.sin(rot2), bx = -ay, by = ax;
    const ctr = fish(d[0], d[1]), z0r = elevReal(d[0], d[1]);
    const hero = m.hero ?? (HERO1.has(m.id) ? 1 : (+m.height_class >= 4 ? 2 : 0));
    const g = { cx: ctr[0], cy: ctr[1], ax, ay, bx, by, A: a / 2 * ls, B: b / 2 * ls, H: Math.max(0, +m.height_m || 0) * HZ * ls, z0: z0r * HZ * ls, ls, real: d, ra: a / 2, rb: b / 2, rot: rot2 };
    const o = outlineOf(m); if (o) g.outline = o.flatMap(p => { const q = realOf(p[0], p[1]); return fish(q[0], q[1]); });
    const M2 = { m, id: m.id, g, hero, displaced: Math.round(displaced), kind: m.kind, shape: fp.shape, label: m.label_la || String(m.name_la || m.name_en || m.id).replace(/\s*\(.*?\)\s*/g, ' ').replace(/["“”]/g, '').trim(), rank: R0_HERO.has(m.id) ? 0 : hero ? 1 : 2 };
    S.mons.push(M2);
  }
  // displaced buildings must not land on another monument: push them along the centre–centre line (real metres)
  const SOLID = X => !(X.kind === 'horti' || FLAT_KINDS.has(X.kind) || X.kind === 'forum' || X.kind === 'bridge');
  const corners = X => { const g = X.g, ca = Math.cos(g.rot), sa = Math.sin(g.rot); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [g.real[0] + u * g.ra * ca - v * g.rb * sa, g.real[1] + u * g.ra * sa + v * g.rb * ca]); };
  const sep = (P1, P2) => { for (const P of [P1, P2]) for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4], n = [b[1] - a[1], a[0] - b[0]]; let m1 = Infinity, M1 = -Infinity, m2 = Infinity, M2b = -Infinity; for (const q of P1) { const v = q[0] * n[0] + q[1] * n[1]; m1 = Math.min(m1, v); M1 = Math.max(M1, v); } for (const q of P2) { const v = q[0] * n[0] + q[1] * n[1]; m2 = Math.min(m2, v); M2b = Math.max(M2b, v); } if (M1 < m2 || M2b < m1) return true; } return false; };
  for (const X of S.mons) {
    if (!X.displaced || !SOLID(X) || X.kind === 'port') continue;
    for (let it = 0; it < 16; it++) {
      const P = corners(X); const hit = S.mons.find(Y => Y !== X && (SOLID(Y) || Y.kind === 'port') && Math.hypot(Y.g.real[0] - X.g.real[0], Y.g.real[1] - X.g.real[1]) < (X.g.ra + X.g.rb + Y.g.ra + Y.g.rb) && !sep(P, corners(Y)));
      if (!hit) break;
      const vx = X.g.real[0] - hit.g.real[0], vy = X.g.real[1] - hit.g.real[1], bdx = -Math.sin(hit.g.rot), bdy = Math.cos(hit.g.rot), adx = -bdy, ady = bdx;
      const sb = vx * bdx + vy * bdy, sa2 = vx * adx + vy * ady; // push off the obstacle's nearer long side
      const dir = hit.g.ra >= hit.g.rb * 1.6 ? (sb >= 0 ? [bdx, bdy] : [-bdx, -bdy]) : norm2(vx, vy); void sa2;
      const d = [X.g.real[0] + dir[0] * 20, X.g.real[1] + dir[1] * 20]; X.g.real = d; X.displaced += 20;
      const ctr = fish(d[0], d[1]); X.g.cx = ctr[0]; X.g.cy = ctr[1]; X.g.z0 = elevReal(d[0], d[1]) * HZ * X.g.ls;
    }
  }
  // per-shape post-processing (front sides, curved ends, hemicycle orientation)
  const monById = new Map(S.mons.map(x => [x.id, x]));
  for (const X of S.mons) {
    const g = X.g, m = X.m;
    if (X.kind === 'temple' && X.shape === 'rect') {
      const f = TEMPLE_FRONT[X.id]; if (f) { const a = COMPASS[f] * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a); g.front = dx * g.ax + dy * g.ay >= 0 ? 1 : -1; }
      else g.front = g.ay <= 0 ? 1 : -1;     // +u points south → front at +u
    }
    if (X.shape === 'circus' || X.shape === 'stadium') g.curve = X.id === 'circus_gai_neronis' ? -1 : X.shape === 'stadium' ? (g.ay >= 0 ? 1 : -1) : 1;
    if (X.shape === 'theatre') {
      const ot = COMPASS[OPENS_FIX[X.id] || m.footprint.opens_to] ?? (m.footprint.rot_deg - 90); const a = ot * Math.PI / 180 + ROT;
      // local frame: u along the scaena line, v toward the cavea (opposite to opens_to)
      g.bx = -Math.cos(a); g.by = -Math.sin(a); g.ax = -g.by; g.ay = g.bx;
      g.Rc = g.A; g.Dc = Math.min(+m.footprint.b_m || g.A, (+m.footprint.a_m || 0) * 0.62) * 0.82 * g.ls;
    }
    if (X.shape === 'poly_hemicycle') { // open (concave) side faces the Forum of Trajan when present
      const fo = monById.get('forum_traiani'); let s = -1;
      if (fo) s = ((fo.g.cx - g.cx) * g.bx + (fo.g.cy - g.cy) * g.by) >= 0 ? -1 : 1;
      g.hemi = s; // hemicycle bulges toward v·hemi
    }
  }
  // depth items
  for (const X of S.mons) {
    if (X.kind === 'horti') { S.ground.gardens.push(ellipseF(X.g, 1, 1, 36)); continue; }
    const bb = monBB(X);
    const flat = FLAT_KINDS.has(X.kind) || (X.kind === 'forum' && !(+X.m.height_m > 0));
    S.items.push({ t: 2, X, y: flat ? bb[3] + 1 : X.g.cy, bb, zTop: X.g.z0 + X.g.H * 1.4 + 80, minDet: X.rank === 0 ? 0 : 1 });
  }

  /* --- masks (real space) for the fabric */
  const masks = S.mons.filter(X => X.kind !== 'horti').map(X => {
    const g = X.g, pad = 8 + (X.kind === 'forum' || X.kind === 'open_area' ? 4 : 0);
    if (X.m.osm_kind === 'area' || X.m.footprint.area_poly) { const o = outlineOf(X.m); if (o) return { poly: o.map(p => realOf(p[0], p[1])), bb: null }; }
    let ra = g.ra + pad, rb = g.rb + pad;
    if (X.shape === 'theatre') { ra = g.ra + pad; rb = (+X.m.footprint.b_m || ra) + pad; }
    return { c: g.real, ra, rb, rot: g.rot, ell: X.shape === 'ellipse' || X.shape === 'theatre' };
  });
  const hortiMasks = S.mons.filter(X => X.kind === 'horti').map(X => ({ c: X.g.real, ra: X.g.ra, rb: X.g.rb, rot: X.g.rot, ell: true }));
  const inMask = (x, y, mk, pad) => {
    if (mk.poly) return inPoly(x, y, mk.poly);
    const dx = x - mk.c[0], dy = y - mk.c[1]; if (Math.abs(dx) > mk.ra + mk.rb + pad && Math.abs(dy) > 0) { if (Math.hypot(dx, dy) > mk.ra + mk.rb + pad) return false; }
    const u = dx * Math.cos(mk.rot) + dy * Math.sin(mk.rot), v = -dx * Math.sin(mk.rot) + dy * Math.cos(mk.rot);
    if (mk.ell) return (u / (mk.ra + pad)) ** 2 + (v / (mk.rb + pad)) ** 2 < 1;
    return Math.abs(u) < mk.ra + pad && Math.abs(v) < mk.rb + pad;
  };
  // buckets (400 m) of masks and line segments: the fabric tests ~10^5 candidate points
  const BK = 400, bk = new Map(), bkey = (i, j) => i * 65537 + j;
  const bput = (x0, y0, x1, y1, o) => { for (let i = Math.floor(x0 / BK); i <= Math.floor(x1 / BK); i++) for (let j = Math.floor(y0 / BK); j <= Math.floor(y1 / BK); j++) { const k = bkey(i, j); let a = bk.get(k); if (!a) { a = { m: [], r: [], s: [] }; bk.set(k, a); } a[o.kind].push(o.v); } };
  const PADMAX = 60;
  for (const mk of masks) { if (mk.poly) { const b = bbF(mk.poly.flat()); bput(b[0] - PADMAX, b[1] - PADMAX, b[2] + PADMAX, b[3] + PADMAX, { kind: 'm', v: mk }); } else { const R = Math.hypot(mk.ra, mk.rb) + PADMAX; bput(mk.c[0] - R, mk.c[1] - R, mk.c[0] + R, mk.c[1] + R, { kind: 'm', v: mk }); } }
  for (const L of riverReal) for (let i = 0; i + 1 < L.length; i++) { const a = L[i], b = L[i + 1], m2 = tibW / 2 + 12 + PADMAX; bput(Math.min(a[0], b[0]) - m2, Math.min(a[1], b[1]) - m2, Math.max(a[0], b[0]) + m2, Math.max(a[1], b[1]) + m2, { kind: 'r', v: [a, b] }); }
  for (const L of streetReal) for (let i = 0; i + 1 < L.length; i++) { const a = L[i], b = L[i + 1], m2 = 5 + PADMAX; bput(Math.min(a[0], b[0]) - m2, Math.min(a[1], b[1]) - m2, Math.max(a[0], b[0]) + m2, Math.max(a[1], b[1]) + m2, { kind: 's', v: [a, b] }); }
  const blocked = (x, y, pad) => {
    const e = bk.get(bkey(Math.floor(x / BK), Math.floor(y / BK))); if (!e) return false;
    for (const mk of e.m) if (inMask(x, y, mk, pad)) return true;
    if (e.r.length && !(islandReal && inPoly(x, y, islandReal))) for (const [a, b] of e.r) if (distSeg(x, y, a[0], a[1], b[0], b[1]) < tibW / 2 + 12 + pad) return true;
    for (const [a, b] of e.s) if (distSeg(x, y, a[0], a[1], b[0], b[1]) < 5 + pad * 0.5) return true;
    return false;
  };
  S.blocked = blocked;

  /* --- zoning → lots (MODELED fabric) */
  const KIND = {
    insulae_dense: { p: 34, fill: 1.0, st: [4, 6], court: 0.3, brick: 0.22, flat: 0.4, street: [7, 6], big: 0.16 },
    insulae_mixed: { p: 38, fill: 0.99, st: [3, 5], court: 0.3, brick: 0.16, flat: 0.38, street: [7, 6], big: 0.12 },
    domus_mixed: { p: 44, fill: 0.96, st: [1, 3], court: 0.85, brick: 0.06, flat: 0.12, street: [6, 5], peri: 0.6, big: 0.1 },
    public_monumental: { p: 38, fill: 0.93, st: [3, 4], court: 0.3, brick: 0.14, flat: 0.35, street: [7, 6], big: 0.1 },
    sacred: { p: 36, fill: 0.6, st: [1, 2], court: 0.2, brick: 0.05, flat: 0.2, street: [5, 5] },
    palace: { p: 46, fill: 0.7, st: [2, 3], court: 0.7, brick: 0.12, flat: 0.2, street: [6, 6], peri: 0.6, big: 0.2 },
    warehouses_port: { p: 52, fill: 0.9, st: [2, 2], court: 0.6, brick: 0.35, flat: 0.0, street: [5, 4], elong: 1.9, gable: true, big: 0.2 },
    campus_open: { p: 52, fill: 0.42, st: [1, 2], court: 0.3, brick: 0.05, flat: 0.25, street: [4, 4], trees: 0.22 },
    horti: { p: 62, fill: 0.08, st: [1, 2], court: 0.6, brick: 0, flat: 0, street: [9, 9], trees: 0.55, peri: 1 },
    suburban_villas: { p: 62, fill: 0.22, st: [1, 2], court: 0.9, brick: 0.05, flat: 0.1, street: [9, 9], trees: 0.36, peri: 1 },
    necropolis: { p: 30, fill: 0.3, st: [1, 2], court: 0, brick: 0.3, flat: 0.3, street: [9, 9], trees: 0.2, tomb: true },
    suburb: { p: 56, fill: 0.5, st: [1, 2], court: 0.7, brick: 0.08, flat: 0.25, street: [9, 9], trees: 0.3, peri: 0.7 },
  };
  const zones = (D.zoning || []).filter(z => isFinite(z.lon) && KIND[z.kind]).map((z, i) => {
    const c = realOf(z.lon, z.lat), K = KIND[z.kind];
    let ang = nearestAngle(streetReal, c, 650);
    if (ang === null) ang = (mulberry(fnv(z.id))() - 0.5) * 0.25 + ROT;
    return { i, id: z.id, kind: z.kind, K, c, r: +z.r_m || 300, dens: clamp(+z.density || 0.5, 0.05, 1), ang, st: parseSt(z.storeys, K.st) };
  });
  S.zones = zones;
  const ZB = 300, zb = new Map();
  for (const z of zones) { z.wd = Math.pow(z.dens, 0.3); z.ir = 1 / (z.r * 1.25); const R = z.r * 1.25 * 2.4; for (let i = Math.floor((z.c[0] - R) / ZB); i <= Math.floor((z.c[0] + R) / ZB); i++) for (let j = Math.floor((z.c[1] - R) / ZB); j <= Math.floor((z.c[1] + R) / ZB); j++) { const k = i * 65537 + j; let a = zb.get(k); if (!a) { a = []; zb.set(k, a); } a.push(z); } }
  const zoneAt = (x, y) => {
    let best = null, bw = 0; const cand = zb.get(Math.floor(x / ZB) * 65537 + Math.floor(y / ZB)); if (!cand) return [null, 0];
    for (const z of cand) { const dx = (x - z.c[0]) * z.ir, dy = (y - z.c[1]) * z.ir, d2 = dx * dx + dy * dy; if (d2 > 5.76) continue; const w = z.wd * Math.exp(-d2); if (w > bw) { bw = w; best = z; } }
    return bw > 0.025 ? [best, bw] : [null, 0];
  };
  S.zoneAt = zoneAt;
  // continuous city (MODELED): full within 2.7 km of the Forum, fading out by 3.2 km (14-regio Rome + Transtiberim)
  const urbsU = (x, y) => { const r = Math.hypot(x, y); return r < 2700 ? 1 : r > 3200 ? 0 : 1 - (r - 2700) / 500; }; // v7 polish: crisper edge
  S.urbsU = urbsU;
  const bgZone = { i: zones.length, id: 'background', kind: 'insulae_mixed', K: KIND.insulae_mixed, c: [0, 0], r: 3300 / 1.25 / 2.4, dens: 0.85, ang: nearestAngle(streetReal, [0, 0], 900) ?? ROT, st: [3, 4] };
  const subZone = { i: zones.length + 1, id: 'suburb', kind: 'suburb', K: KIND.suburb, c: [0, 0], r: 4800 / 1.25 / 2.4, dens: 0.4, ang: ROT + 0.2, st: [1, 2] };
  const used = new Set(), ukey = (zi, i, j) => (zi * 2048 + i + 1024) * 2048 + j + 1024;
  const genZone = (z, owns) => {
    z.seed ??= fnv(z.id);
    const K = z.K, p = K.p, n = Math.ceil(z.r * 1.25 * 2.4 / p) + 1, ca = Math.cos(z.ang), sa = Math.sin(z.ang);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      if (K.street && (mod(i, K.street[0]) === K.street[0] - 1 || mod(j, K.street[1]) === K.street[1] - 1)) continue;
      const k = ukey(z.i, i, j); if (used.has(k)) continue;
      const R = mulberry(hash3(z.seed, i, j));
      if ((i * i + j * j) > n * n) continue;
      const x = z.c[0] + (i * p) * ca - (j * p) * sa, y = z.c[1] + (i * p) * sa + (j * p) * ca;
      const w = owns(x, y); if (w <= 0) continue;
      const rv = R();
      if (K.trees && rv < K.trees * (0.6 + 0.4 * w) && !blocked(x, y, 4)) { addTreeCluster(S, x, y, p, R, elevReal); }
      if (R() > K.fill * w) continue;
      if (blocked(x, y, p * 0.4)) continue;
      // merged blocks: big insulae around a light well (2×2) or 2-cell rows
      let span = 1, sj = 1;
      const free = (di, dj) => { const i2 = i + di, j2 = j + dj; if (used.has(ukey(z.i, i2, j2))) return false; if (mod(i2, K.street[0]) === K.street[0] - 1 || mod(j2, K.street[1]) === K.street[1] - 1) return false; const x2 = x + di * p * ca - dj * p * sa, y2 = y + di * p * sa + dj * p * ca; return owns(x2, y2) > 0 && !blocked(x2, y2, p * 0.4); };
      const rb = R();
      if (K.big && rb < K.big && free(1, 0) && free(0, 1) && free(1, 1)) { span = 2; sj = 2; used.add(ukey(z.i, i + 1, j)); used.add(ukey(z.i, i, j + 1)); used.add(ukey(z.i, i + 1, j + 1)); }
      else if (!K.peri && rb < 0.34 && free(1, 0)) { span = 2; used.add(ukey(z.i, i + 1, j)); }
      used.add(k);
      makeLot(S, z, i, j, span, R, elevReal, sj);
    }
  };
  for (const z of zones) genZone(z, (x, y) => { const u = urbsU(x, y) || (z.kind === 'horti' || z.kind === 'suburban_villas' || z.kind === 'necropolis' || z.kind === 'campus_open' ? 0.6 : 0); if (!u) return 0; const [b] = zoneAt(x, y); return b === z ? u * (0.82 + 0.18 * z.dens) : 0; });
  genZone(bgZone, (x, y) => (zoneAt(x, y)[0] ? 0 : urbsU(x, y) * 1.0));
  // suburbs (2.6–4.8 km): villas, gardens, farm buildings, thinning out (MODELED)
  genZone(subZone, (x, y) => { const r = Math.hypot(x, y); if (r < 2600 || r > 4800 || zoneAt(x, y)[0]) return 0; return clamp((4800 - r) / 2200, 0, 1) * 0.4; });
  // v7 polish: gap filler. Zones on differently rotated grids left bare ground between them (salt-and-pepper fabric at
  // hexPx 300–640, far from the Plastico's continuous fabric): a last pass on the background grid fills every free
  // cell of the dense urban zones (insulae, domus, public, port) inside the 14 regiones (MODELED, aim ≥ 70 % cover)
  const OC = 24, occ = new Set(), ok = (a, b) => a * 131071 + b;
  for (const l of S.lots) {
    if (l.rx === undefined) continue;
    const ca2 = Math.cos(l.ang), sa2 = Math.sin(l.ang);
    for (let u = -l.rw / 2; u <= l.rw / 2; u += OC / 2) for (let v = -l.rh / 2; v <= l.rh / 2; v += OC / 2) {
      const x = l.rx + u * ca2 - v * sa2, y = l.ry + u * sa2 + v * ca2; occ.add(ok(Math.floor(x / OC), Math.floor(y / OC)));
    }
  }
  const occAt = (x, y, r) => { for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) if (occ.has(ok(Math.floor((x + dx) / OC), Math.floor((y + dy) / OC)))) return true; return false; };
  const SPARSE = new Set(['horti', 'campus_open', 'sacred', 'suburban_villas', 'necropolis', 'suburb']);
  const fillZone = { ...bgZone, i: zones.length + 2, id: 'fill', K: { ...KIND.insulae_mixed, fill: 1, big: 0.05 }, seed: fnv('fill117') };
  genZone(fillZone, (x, y) => { const u = urbsU(x, y); if (u < 0.35) return 0; const [b] = zoneAt(x, y); if (b && SPARSE.has(b.kind)) return 0; return occAt(x, y, 13) ? 0 : 1; });
  S.frames = zones.concat([bgZone, subZone, fillZone]);
  // horti (monuments): trees + a few pavilions
  for (const X of S.mons) if (X.kind === 'horti') {
    const g = X.g, R = mulberry(fnv('horti:' + X.id)), pitch = 24;
    const nu = Math.ceil(g.ra / pitch), nv = Math.ceil(g.rb / pitch);
    for (let i = -nu; i <= nu; i++) for (let j = -nv; j <= nv; j++) {
      const u = i * pitch + (R() - 0.5) * pitch * 0.8, v = j * pitch + (R() - 0.5) * pitch * 0.8;
      if ((u / g.ra) ** 2 + (v / g.rb) ** 2 > 0.92) continue;
      const x = g.real[0] + u * Math.cos(g.rot) - v * Math.sin(g.rot), y = g.real[1] + u * Math.sin(g.rot) + v * Math.cos(g.rot);
      if (R() < 0.78 && !blocked(x, y, 2)) addTree(S, x, y, 10 + R() * 8, R, elevReal);
    }
    for (let k = 0; k < 3; k++) {
      const a = R() * Math.PI * 2, rr = R() * 0.5, u = Math.cos(a) * g.ra * rr, v = Math.sin(a) * g.rb * rr;
      const x = g.real[0] + u * Math.cos(g.rot) - v * Math.sin(g.rot), y = g.real[1] + u * Math.sin(g.rot) + v * Math.cos(g.rot);
      if (blocked(x, y, 20)) continue;
      const z = { i: -1, id: X.id, K: KIND.horti, ang: g.rot, c: [x, y], st: [1, 2] };
      pushLotReal(S, z, x, y, 44 + R() * 22, 30 + R() * 14, g.rot, 2 + R() * 1.5, 'peri', R, elevReal, null);
    }
  }
  // mausoleum grove, Ara Pacis area etc. are covered by the campus_open zones

  /* --- aqueducts, Servian wall (depth items split into short pieces) */
  for (const c of courses) {
    if (c.kind !== 'aqueduct') continue;
    let line = c.line || []; if (line.length < 2) continue;
    const first = realOf(line[0][0], line[0][1]);
    const ext = AQ_EXT[c.id] && Math.hypot(first[0], first[1]) < 6000 && !c.extended ? AQ_EXT[c.id] : null;
    const runs = [{ pts: line, modeled: c.status === 'modeled' }];
    if (ext) runs.push({ pts: ext, modeled: true });
    for (const run of runs) {
      const real = densify(run.pts.map(p => realOf(p[0], p[1])), 40);
      for (let i = 0; i + 1 < real.length; i++) {
        const a = real[i], b = real[i + 1], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], r = Math.hypot(mid[0], mid[1]), ls = lsOf(r);
        const A = fish(a[0], a[1]), B = fish(b[0], b[1]);
        if (inClearing(A[0], A[1]) || inClearing(B[0], B[1])) continue;
        const hR = (+c.height_m || 10), z0 = elevReal(mid[0], mid[1]);
        const h = Math.max(hR - z0 * 0.6, hR * 0.35);
        S.items.push({ t: 3, a: A, b: B, z0: z0 * HZ * ls, h: h * HZ * ls, w: Math.max(+c.width_m || 4, 13) * ls, y: (A[1] + B[1]) / 2, bb: [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.max(A[0], B[0]), Math.max(A[1], B[1])], zTop: (z0 + h) * HZ * ls + 50, minDet: 0, course: c.id });
      }
    }
  }
  const wall = courses.find(c => c.kind === 'wall' && Array.isArray(c.line));
  if (wall) {
    const real = wall.line.map(p => realOf(p[0], p[1])); const R = mulberry(fnv('servian'));
    const dens = densify(real, 60);
    for (let i = 0; i + 1 < dens.length; i++) {
      const a = dens[i], b = dens[i + 1], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (R() > 0.42) continue;                    // fragments only: obsolete by 117, partly built over
      if (blocked(mid[0], mid[1], 2)) continue;
      const t1 = 0.15 + R() * 0.3, t2 = t1 + 0.35 + R() * 0.3;
      const pa = [lerp(a[0], b[0], t1), lerp(a[1], b[1], t1)], pb = [lerp(a[0], b[0], Math.min(1, t2)), lerp(a[1], b[1], Math.min(1, t2))];
      const A = fish(pa[0], pa[1]), B = fish(pb[0], pb[1]), z0 = elevReal(mid[0], mid[1]) * HZ * P.M;
      S.items.push({ t: 4, a: A, b: B, z0, h: 9 * HZ * P.M, w: 4 * P.M, y: (A[1] + B[1]) / 2, bb: [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.max(A[0], B[0]), Math.max(A[1], B[1])], zTop: z0 + 9 * HZ * P.M + 40, minDet: 1 });
    }
    // gates where the urban streets cross the circuit
    for (const L of streetReal) for (let i = 0; i + 1 < L.length; i++) for (let j = 0; j + 1 < real.length; j++) {
      const X2 = segX(L[i], L[i + 1], real[j], real[j + 1]); if (!X2) continue;
      const A = fish(X2[0], X2[1]), z0 = elevReal(X2[0], X2[1]) * HZ * P.M;
      const d = norm2(real[j + 1][0] - real[j][0], real[j + 1][1] - real[j][1]);
      S.items.push({ t: 5, c: A, d, z0, h: 12 * HZ * P.M, s: 9 * P.M, y: A[1], bb: [A[0] - 200, A[1] - 200, A[0] + 200, A[1] + 200], zTop: z0 + 12 * HZ * P.M + 40, minDet: 1 });
    }
  }

  /* --- suburbium (rim, compressed into the petals) */
  const subs = Array.isArray(D.suburbium) && D.suburbium.length ? D.suburbium : SUB_FALLBACK;
  S.suburbium = [];
  for (const s of subs) {
    if (!isFinite(s.lon) || (isFinite(+s.built) && +s.built > 117) || (isFinite(+s.start_year) && +s.start_year > 117) || POST117.test(s.name || '')) continue;
    const d = realOf(s.lon, s.lat), r = Math.hypot(d[0], d[1]); if (r < 1500) continue;
    const A = fish(d[0], d[1]); if (inClearing(A[0], A[1], 600)) continue;
    const rs = Math.max(lsOf(r), 4);
    const kind = String(s.kind || '').toLowerCase();
    const it = { t: 6, s, kind, c: A, rs, z0: 0, y: A[1], bb: [A[0] - 900, A[1] - 900, A[0] + 900, A[1] + 900], zTop: 900, minDet: 1 };
    if (kind === 'aqueduct') continue;                       // the arcades are drawn from the courses
    if (kind === 'bridge') { // only over a drawn river (the Anio and the brooks are not drawn)
      const rr = S.ground.rivers.map(r2 => r2.real); let dmin = Infinity; for (const L of rr) dmin = Math.min(dmin, distLine(d[0], d[1], L)); if (dmin > 450) continue;
      const t = nearestDir(rr, d); it.dir = t ? norm2(-t[1], t[0]) : [1, 0];
    }
    S.items.push(it); S.suburbium.push(it);
  }
  // tombs and pines along the consular roads; villas scattered in the petals (MODELED)
  const Rr = mulberry(fnv('rim'));
  for (const road of S.ground.roads) {
    const dens = densify(road.real, 110);
    for (let i = 0; i + 1 < dens.length; i++) {
      const a = dens[i], b = dens[i + 1], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], r = Math.hypot(mid[0], mid[1]);
      if (r < 2300 || r > 12500) continue;
      const t = norm2(b[0] - a[0], b[1] - a[1]), nrm = [-t[1], t[0]];
      for (const side of [-1, 1]) {
        const roll = Rr(); if (roll > (r < 6000 ? 0.62 : 0.4)) continue;
        const off = 16 + Rr() * 14, x = mid[0] + nrm[0] * off * side, y = mid[1] + nrm[1] * off * side;
        if (blocked(x, y, 4)) continue;
        const A = fish(x, y); if (inClearing(A[0], A[1], 300)) continue;
        const rs = Math.max(lsOf(r), 4);
        if (Rr() < 0.3) { addTree(S, x, y, 7 + Rr() * 4, Rr, elevReal, rs, Rr() < 0.5 ? 'cypress' : null); continue; }
        S.items.push({ t: 7, c: A, rs, round: Rr() < 0.35, w: 7 + Rr() * 8, h: 6 + Rr() * 9, dir: t, y: A[1], bb: [A[0] - 300, A[1] - 300, A[0] + 300, A[1] + 300], zTop: 400, minDet: 3 });
      }
    }
  }
  for (let k = 0, tries = 0; k < 46 && tries < 900; tries++) {
    const ang = Rr() * Math.PI * 2, r = 3200 + Math.pow(Rr(), 0.8) * 9000, x = Math.cos(ang) * r, y = Math.sin(ang) * r;
    if (blocked(x, y, 140)) continue;
    let nearRiver = false; for (const rv of S.ground.rivers) if (distLine(x, y, rv.real) < 260) nearRiver = true; if (nearRiver) continue;
    const A = fish(x, y); if (inClearing(A[0], A[1], 500) || !inPoly(A[0], A[1], FLOWER)) continue;
    const rs = Math.max(lsOf(r), 4), rot = nearestAngle(S.ground.roads.map(q => q.real), [x, y], 3000) ?? Rr() * Math.PI;
    const z = { i: -2, id: 'villa' + k, K: KIND.suburban_villas, ang: rot, c: [x, y], st: [1, 2] };
    pushLotReal(S, z, x, y, 60 + Rr() * 40, 42 + Rr() * 20, rot, 2 + Rr(), 'peri', Rr, elevReal, rs);
    for (let q = 0; q < 6; q++) { const u = (Rr() - 0.5) * 220, v = (Rr() - 0.5) * 220; if (Math.hypot(u, v) > 55) addTree(S, x + u, y + v, 8 + Rr() * 5, Rr, elevReal, rs, Rr() < 0.3 ? 'cypress' : null); }
    k++;
  }

  /* --- index */
  S.items.sort((p, q) => q.y - p.y);
  S.items.forEach((it, i) => { it.o = i; });
  S.grid = gridIndex(S.items);
  S.lotsSorted = S.lots;
  return S;
}

function parseSt(s, def) { const m = String(s || '').match(/(\d)\s*-\s*(\d)/); if (m) return [+m[1], +m[2]]; const n = parseInt(s, 10); return isFinite(n) ? [n, n] : def; }
const mod = (a, n) => ((a % n) + n) % n;
function densify(L, step = 150) { const out = [L[0]]; for (let i = 0; i + 1 < L.length; i++) { const a = L[i], b = L[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(d / step)); for (let k = 1; k <= n; k++) out.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]); } return out; }
function nearestAngle(lines, c, maxD) {
  let best = null, bd = maxD;
  for (const L of lines) for (let i = 0; i + 1 < L.length; i++) { const d = distSeg(c[0], c[1], L[i][0], L[i][1], L[i + 1][0], L[i + 1][1]); if (d < bd) { bd = d; best = Math.atan2(L[i + 1][1] - L[i][1], L[i + 1][0] - L[i][0]); } }
  if (best === null) return null; return mod(best, Math.PI / 2);
}
function nearestPt(L, px, py) {
  let best = null, bd = Infinity;
  for (let i = 0; i + 1 < L.length; i++) { const a = L[i], b = L[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, t = L2 > 0 ? clamp(((px - a[0]) * dx + (py - a[1]) * dy) / L2, 0, 1) : 0, x = a[0] + t * dx, y = a[1] + t * dy, d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = [x, y]; } }
  return best;
}
function riverSideNormal(L, px, py) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i + 1 < L.length; i++) { const d = distSeg(px, py, L[i][0], L[i][1], L[i + 1][0], L[i + 1][1]); if (d < bd) { bd = d; bi = i; } }
  const a = L[bi], b = L[bi + 1], t = norm2(b[0] - a[0], b[1] - a[1]), cr = t[0] * (py - a[1]) - t[1] * (px - a[0]);
  return cr >= 0 ? [-t[1], t[0]] : [t[1], -t[0]];
}
function nearestDir(lines, c) {
  let best = null, bd = Infinity;
  for (const L of lines) for (let i = 0; i + 1 < L.length; i++) { const d = distSeg(c[0], c[1], L[i][0], L[i][1], L[i + 1][0], L[i + 1][1]); if (d < bd) { bd = d; best = norm2(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]); } }
  return best;
}
function segX(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * r[0], a[1] + t * r[1]] : null;
}
function bbF(F) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < F.length; i += 2) { x0 = Math.min(x0, F[i]); x1 = Math.max(x1, F[i]); y0 = Math.min(y0, F[i + 1]); y1 = Math.max(y1, F[i + 1]); } return [x0, y0, x1, y1]; }
function ellipseF(g, su, sv, n) { const F = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, u = Math.cos(a) * g.A * su, v = Math.sin(a) * g.B * sv; F.push(g.cx + u * g.ax + v * g.bx, g.cy + u * g.ay + v * g.by); } return F; }
function monBB(X) {
  const g = X.g, R = Math.max(g.A, g.B, g.Dc || 0) * 1.15 + 30;
  let bb = [g.cx - R, g.cy - R, g.cx + R, g.cy + R];
  if (g.outline) { const o = bbF(g.outline); bb = [Math.min(bb[0], o[0]), Math.min(bb[1], o[1]), Math.max(bb[2], o[2]), Math.max(bb[3], o[3])]; }
  return bb;
}

/* lots: rotated rects in real space, stored in model space */
function makeLot(S, z, i, j, span, R, elevReal, sj = 1) {
  const K = z.K, p = K.p, ca = Math.cos(z.ang), sa = Math.sin(z.ang);
  const cu = (i + (span - 1) / 2) * p + (R() - 0.5) * p * 0.06, cv = (j + (sj - 1) / 2) * p + (R() - 0.5) * p * 0.06;
  const x = z.c[0] + cu * ca - cv * sa, y = z.c[1] + cu * sa + cv * ca;
  const w = (span * p - p * (0.035 + R() * 0.06)), h0 = (sj * p - p * (0.035 + R() * 0.07)) * (K.elong && sj === 1 ? (R() < 0.6 ? 1 : 0.6) : 1);
  const st = z.st[0] + Math.floor(R() * (z.st[1] - z.st[0] + 1));
  const roll = R();
  const roof = K.tomb ? 'flat' : sj > 1 ? (K.peri ? 'peri' : 'court') : (w * h0 > 1300 && roll < K.court) ? (K.peri && R() < K.peri ? 'peri' : 'court') : (R() < K.flat ? 'flat' : K.gable ? 'gable' : 'hip');
  const lot = pushLotReal(S, z, x, y, w, h0, z.ang, st, roof, R, elevReal, null);
  if (lot) { lot.zi = z.i; lot.i = i; lot.j = j; lot.span = span; lot.sj = sj; }
}
function pushLotReal(S, z, x, y, w, h, ang, st, roof, R, elevReal, rimScale) {
  const K = z.K, ca = Math.cos(ang), sa = Math.sin(ang), hw = w / 2, hh = h / 2;
  const r = Math.hypot(x, y);
  if (!rimScale && r > P.r0 * 0.92) rimScale = Math.max(lsOf(r), 3.2);   // isotropic beyond r0: no fisheye slivers
  const ls = rimScale || lsOf(r);
  const C0 = fish(x, y);
  const q = new Float64Array(8);
  const cs = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  for (let k = 0; k < 4; k++) {
    const u = cs[k][0], v = cs[k][1];
    if (rimScale) { q[2 * k] = C0[0] + (u * ca - v * sa) * ls; q[2 * k + 1] = C0[1] + (u * sa + v * ca) * ls; }
    else { const m = fish(x + u * ca - v * sa, y + u * sa + v * ca); q[2 * k] = m[0]; q[2 * k + 1] = m[1]; }
  }
  const heightM = K.tomb ? 4 + R() * 7 : st * 3.4 + 1.5 + R() * 1.5;
  const brick = R() < K.brick;
  const wall = brick ? PAL.brick : PAL.plaster[(R() * 4) | 0];
  const top = roof === 'flat' ? PAL.flat[(R() * 4) | 0] : PAL.roofs[(R() * 4) | 0];
  const lot = { t: 0, q, z0: elevReal(x, y) * 0.9 * ls, h: heightM * 0.9 * ls, wall, top, roof, y: C0[1], cx: C0[0], zi: z.i, i: 0, j: 0, span: 1, ang, rx: x, ry: y, rw: w, rh: h };
  S.lots.push(lot);
  return lot;
}
function addTree(S, x, y, rReal, R, elevReal, rimScale, kind) {
  const r = Math.hypot(x, y), ls = rimScale || lsOf(r), A = fish(x, y);
  if (inClearing(A[0], A[1])) return;
  S.items.push({ t: 1, x: A[0], y: A[1], r: rReal * ls * (kind === 'cypress' ? 0.45 : 1), h: (kind === 'cypress' ? 16 : 11 + R() * 5) * 0.9 * ls, z0: elevReal(x, y) * 0.9 * ls, col: (R() * 3) | 0, kind: kind || 'pine', bb: [A[0] - rReal * ls, A[1] - rReal * ls, A[0] + rReal * ls, A[1] + rReal * ls], zTop: (20 + elevReal(x, y)) * ls, minDet: 2 });
}
function addTreeCluster(S, x, y, p, R, elevReal) { const n = 1 + ((R() * 3) | 0); for (let k = 0; k < n; k++) addTree(S, x + (R() - 0.5) * p * 0.8, y + (R() - 0.5) * p * 0.8, 7 + R() * 6, R, elevReal); }

/* ------------------------------------------------------------------ spatial index */
const CELL = 2400;
function gridIndex(items) {
  const g = new Map();
  items.forEach((it, idx) => {
    const bb = it.bb || [it.x ?? it.cx, it.y, it.x ?? it.cx, it.y];
    const i0 = Math.floor(bb[0] / CELL), i1 = Math.floor(bb[2] / CELL), j0 = Math.floor(bb[1] / CELL), j1 = Math.floor(bb[3] / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = i * 100003 + j; let a = g.get(k); if (!a) { a = []; g.set(k, a); } a.push(idx); }
  });
  return g;
}
let qMark = new Uint32Array(0), qEpoch = 0;
function query(grid, items, x0, y0, x1, y1) {
  if (qMark.length < items.length) qMark = new Uint32Array(items.length * 2);
  qEpoch++; if (qEpoch > 4e9) { qMark.fill(0); qEpoch = 1; }
  const out = [];
  const i0 = Math.floor(x0 / CELL), i1 = Math.floor(x1 / CELL), j0 = Math.floor(y0 / CELL), j1 = Math.floor(y1 / CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const a = grid.get(i * 100003 + j); if (!a) continue;
    for (const idx of a) { if (qMark[idx] === qEpoch) continue; qMark[idx] = qEpoch; const it = items[idx], bb = it.bb; if (bb && (bb[2] < x0 || bb[0] > x1 || bb[3] < y0 || bb[1] > y1)) continue; out.push(it); }
  }
  return out;
}

/* fabric merged by level: G×G groups of lots of the same zone frame (power of two), split while the group is sparse */
function fabricFor(Gm) {
  let F = fabricByG.get(Gm); if (F) return F;
  const items = [];
  if (Gm <= 1) { for (const l of SC.lots) items.push({ ...l, bb: bbF(l.q) }); }
  else {
    const groups = new Map(), singles = [];
    for (const l of SC.lots) { if (l.zi < 0) { singles.push(l); continue; } const k = `${l.zi}|${Math.floor(l.i / Gm)}|${Math.floor(l.j / Gm)}`; let a = groups.get(k); if (!a) { a = []; groups.set(k, a); } a.push(l); }
    const emit = (mem, g) => {
      let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
      for (const l of mem) { i0 = Math.min(i0, l.i); i1 = Math.max(i1, l.i + l.span - 1); j0 = Math.min(j0, l.j); j1 = Math.max(j1, l.j + (l.sj || 1) - 1); }
      const st = SC.frames[mem[0].zi]?.K?.street, cnt = (a0, a1, per) => { let n = 0; for (let q = a0; q <= a1; q++) if (!per || mod(q, per) !== per - 1) n++; return Math.max(1, n); };
      const cells = cnt(i0, i1, st && st[0]) * cnt(j0, j1, st && st[1]), cover = mem.reduce((s, l) => s + l.span * (l.sj || 1), 0) / cells;
      // v7 polish: merge sparser groups into blocks (0.42 / 0.55 → 0.26 / 0.4) so mid zoom reads as continuous fabric
      if ((cover < (g >= 4 ? 0.26 : 0.4) && g > 1 && mem.length > 1)) {
        const g2 = g >> 1, sub = new Map();
        for (const l of mem) { const k = `${Math.floor(l.i / g2)}|${Math.floor(l.j / g2)}`; let a = sub.get(k); if (!a) { a = []; sub.set(k, a); } a.push(l); }
        for (const a of sub.values()) emit(a, g2); return;
      }
      if (mem.length === 1) { const l = mem[0]; items.push({ ...l, wall: Gm >= 32 && l.wall !== PAL.brick ? MUTED_WALL : l.wall, top: Gm >= 32 ? MUTED[(l.i * 3 + l.j * 7) & 3] : l.top, roof: Gm >= 32 && l.roof !== 'flat' ? 'flat' : l.roof, bb: bbF(l.q) }); return; }
      const z = SC.frames[mem[0].zi], p = z.K.p, ca = Math.cos(z.ang), sa = Math.sin(z.ang);
      const u0 = (i0 - 0.42) * p, u1 = (i1 + 0.42) * p, v0 = (j0 - 0.42) * p, v1 = (j1 + 0.42) * p;
      const q = new Float64Array(8); const cs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      for (let k = 0; k < 4; k++) { const m = fish(z.c[0] + cs[k][0] * ca - cs[k][1] * sa, z.c[1] + cs[k][0] * sa + cs[k][1] * ca); q[2 * k] = m[0]; q[2 * k + 1] = m[1]; }
      let h = 0, z0 = 0; for (const l of mem) { h += l.h; z0 += l.z0; } h /= mem.length; z0 /= mem.length;
      const l0 = mem[(mem.length / 2) | 0];
      const y = (q[1] + q[3] + q[5] + q[7]) / 4, cx = (q[0] + q[2] + q[4] + q[6]) / 4;
      items.push({ t: 0, q, z0, h: h * (0.8 + 0.2 * cover), wall: Gm >= 32 && l0.wall !== PAL.brick ? MUTED_WALL : l0.wall, top: Gm >= 32 ? MUTED[(l0.i * 3 + l0.j * 7 + mem.length) & 3] : l0.top, roof: Gm >= 32 ? 'flat' : (l0.roof === 'peri' || l0.roof === 'court' || mem.length >= 4 ? 'court' : 'hip'), y, cx, bb: bbF(q) });
    };
    for (const a of groups.values()) emit(a, Gm);
    for (const l of singles) items.push({ ...l, bb: bbF(l.q) });
  }
  items.forEach(it => { it.zTop = it.z0 + it.h + 30; it.minDet = 0; });
  F = { items, grid: gridIndex(items) };
  fabricByG.set(Gm, F);
  return F;
}
function groupFor(kT, det) {
  const pitchPx = 38 * P.M * kT, floor = det === 0 ? 4 : det <= 2 ? 6 : det === 3 ? 7 : 5;
  let g = 1; while (g * pitchPx < floor && g < 32) g *= 2; return g;
}

/* ------------------------------------------------------------------ painting: shared helpers (tile space, css px) */
// T = { x0, y1, k, det }: model world → tile px: X = (x − x0)·k, Y = (y1 − y)·k − z·k
const TX = (T, x) => (x - T.x0) * T.k, TY = (T, y, z = 0) => (T.y1 - y) * T.k - z * T.k;
function toTileF(T, F, z = 0) { const o = new Array(F.length); for (let i = 0; i < F.length; i += 2) { o[i] = (F[i] - T.x0) * T.k; o[i + 1] = (T.y1 - F[i + 1]) * T.k - z * T.k; } return o; }
/** Local frame of a monument: L(u, v, z) → [X, Y] tile px. */
function frame(g, T) {
  const k = T.k, ox = (g.cx - T.x0) * k, oy = (T.y1 - g.cy) * k - g.z0 * k;
  const f = (u, v, z = 0) => [ox + (u * g.ax + v * g.bx) * k, oy - (u * g.ay + v * g.by) * k - z * k];
  f.F = (pts, z = 0) => { const o = []; for (const p of pts) { const q = f(p[0], p[1], z); o.push(q[0], q[1]); } return o; };
  f.k = k; return f;
}
const rectL = (u0, v0, u1, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
function ellL(cu, cv, ra, rb, n = 28, a0 = 0, a1 = Math.PI * 2, close = true) {
  const o = [], N = close ? n : n + 1; for (let i = 0; i < N; i++) { const a = a0 + (a1 - a0) * i / n; o.push([cu + Math.cos(a) * ra, cv + Math.sin(a) * rb]); } return o;
}
/** Extruded polygon: base B (tile px at its base z), height h (px). Sides lit by facing, then top; outline at 0.35. */
function prism(c, B, h, wall, top, ol = true) {
  const n = B.length >> 1; let A2 = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; A2 += B[2 * i] * B[2 * j + 1] - B[2 * j] * B[2 * i + 1]; }
  const sg = A2 >= 0 ? 1 : -1;
  if (h > 0.2) {
    const paths = [null, null, null, null, null];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = B[2 * i], ay = B[2 * i + 1], bx = B[2 * j], by = B[2 * j + 1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
      if (L < 1e-6) continue;
      const nx = sg * dy / L, ny = -sg * dx / L; if (ny < 0.015) continue;
      const b = clamp(Math.round((nx + 1) * 2), 0, 4), p = paths[b] || (paths[b] = new Path2D());
      p.moveTo(ax, ay); p.lineTo(bx, by); p.lineTo(bx, by - h); p.lineTo(ax, ay - h); p.closePath();
    }
    for (let b = 0; b < 5; b++) if (paths[b]) { c.fillStyle = shade(wall, SHD[b]); c.fill(paths[b]); if (ol && h > 2) { c.strokeStyle = PAL.ol; c.lineWidth = 0.45; c.stroke(paths[b]); } }
  }
  const Tp = liftF(B, h);
  if (top) { c.beginPath(); pathPoly(c, Tp); c.fillStyle = top; c.fill(); if (ol) { c.strokeStyle = PAL.ol; c.lineWidth = 0.5; c.stroke(); } }
  return Tp;
}
/** Draw several local boxes of one monument back to front. boxes: [{pts (local), z, h, wall, top, after?}] */
function boxes(c, L, list) {
  const B = list.map(b => ({ b, F: L.F(b.pts, b.z || 0) })); B.sort((p, q) => centroidY(p.F) - centroidY(q.F));
  for (const { b, F } of B) { const Tp = prism(c, F, b.h * L.k, b.wall, b.top, b.ol !== false); if (b.after) b.after(Tp); }
}
function ridge(c, Tp, col = 'rgba(90,40,20,.45)', lw = 0.6) {
  const e1 = Math.hypot(Tp[2] - Tp[0], Tp[3] - Tp[1]), e2 = Math.hypot(Tp[4] - Tp[2], Tp[5] - Tp[3]);
  let a, b; if (e1 >= e2) { a = [(Tp[0] + Tp[6]) / 2, (Tp[1] + Tp[7]) / 2]; b = [(Tp[2] + Tp[4]) / 2, (Tp[3] + Tp[5]) / 2]; } else { a = [(Tp[0] + Tp[2]) / 2, (Tp[1] + Tp[3]) / 2]; b = [(Tp[4] + Tp[6]) / 2, (Tp[5] + Tp[7]) / 2]; }
  const k = 0.12 * Math.min(e1, e2) / Math.max(e1, e2, 1e-6) * 3; const ax = a[0] + (b[0] - a[0]) * k, ay = a[1] + (b[1] - a[1]) * k, bx = b[0] - (b[0] - a[0]) * k, by = b[1] - (b[1] - a[1]) * k;
  c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.strokeStyle = col; c.lineWidth = lw; c.stroke();
}
function inset(Tp, s) { const cx = (Tp[0] + Tp[2] + Tp[4] + Tp[6]) / 4, cy = (Tp[1] + Tp[3] + Tp[5] + Tp[7]) / 4; const o = []; for (let i = 0; i < 8; i += 2) o.push(cx + (Tp[i] - cx) * s, cy + (Tp[i + 1] - cy) * s); return o; }

/* ------------------------------------------------------------------ monument painters */
function paintMon(c, X, T) {
  const g = X.g, det = T.det, L = frame(g, T), k = T.k, A = g.A, B = g.B, H = g.H, kind = X.kind, sh = X.shape;
  if (det === 0) return massOnly(c, X, L);
  // OSM plate (true outline of the remains, paving) under the building from R2
  if (g.outline && det >= 2 && !(kind === 'amphitheatre' || kind === 'circus' || kind === 'stadium' || kind === 'dump' || kind === 'mausoleum')) {
    const F = toTileF(T, g.outline, g.z0); c.beginPath(); pathPoly(c, F); c.fillStyle = kind === 'forum' || kind === 'open_area' ? '#e3d6b6' : 'rgba(226,212,182,.9)'; c.fill();
  }
  switch (kind) {
    case 'amphitheatre': return amphitheatre(c, X, L, det);
    case 'circus': case 'stadium': return circus(c, X, L, det);
    case 'theatre': case 'odeon': return theatre(c, X, L, det);
    case 'temple': return sh === 'ellipse' ? tholos(c, L, A, H, det, PAL.marble, PAL.templeRoof) : temple(c, X, L, det);
    case 'temple_precinct': case 'sacred_area': return precinct(c, X, L, det);
    case 'forum': case 'open_area': return forum(c, X, L, det);
    case 'basilica': return basilica(c, X, L, det);
    case 'portico': return portico(c, X, L, det);
    case 'garden_stadium': return portico(c, X, L, det, true);
    case 'baths': return baths(c, X, L, det);
    case 'horrea': return horrea(c, X, L, det);
    case 'palace': return palace(c, X, L, det);
    case 'castra': return sh === 'rect_rounded' ? castra(c, X, L, det) : castra(c, X, L, det, true);
    case 'market': return sh === 'poly_hemicycle' ? hemicycle(c, X, L, det) : macellum(c, X, L, det);
    case 'column': return column(c, X, L, det);
    case 'statue': return colossus(c, X, L, det);
    case 'obelisk': return horologium(c, X, L, det);
    case 'water': return pool(c, X, L, det);
    case 'port': return emporium(c, X, L, det);
    case 'bridge': return bridge(c, X, L, det);
    case 'fountain': return metaSudans(c, X, L, det);
    case 'dump': return mound(c, X, L, det);
    case 'mausoleum': return mausoleum(c, X, L, det);
    case 'tomb': return X.id === 'sepulcrum_cestii' ? pyramid(c, X, L, det) : tomb(c, X, L, det);
    case 'arch': return arch(c, X, L, det);
    case 'altar': return altar(c, X, L, det);
    case 'domus': case 'civic': case 'ludus': case 'cistern': default: return civic(c, X, L, det);
  }
}
function massOnly(c, X, L) {
  const g = X.g, h = Math.max(g.H, 8 * P.M), sh = X.shape;
  const col = X.kind === 'temple' ? PAL.marble : X.kind === 'castra' ? '#c99f80' : PAL.trav;
  const pts = sh === 'ellipse' ? ellL(0, 0, g.A, g.B, 18) : sh === 'theatre' ? ellL(0, 0, g.Rc, g.Dc, 10, 0, Math.PI, false) : sh === 'circus' || sh === 'stadium' ? circusOutline(g.A, g.B, g.curve, 0) : rectL(-g.A, -g.B, g.A, g.B);
  prism(c, L.F(pts), h * L.k, col, X.id === 'aedes_iovis_capitolini' ? PAL.gold : shade(col, -0.1), false);
}
function temple(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B, H = g.H, f = g.front || 1, k = L.k;
  const damaged = X.m.state_117 === 'damaged';
  const pod = H * 0.2, back = -f * A * 0.96, porch = f * A * 0.32, fr = f * A * 0.97;
  const roofCol = X.id === 'aedes_iovis_capitolini' ? PAL.gold : PAL.templeRoof;
  const podF = prism(c, L.F(rectL(-A, -B, A, B)), pod * k, PAL.trav, shade(PAL.trav, -0.15), det >= 2);
  // steps on the front (R2+)
  if (det >= 2) { c.beginPath(); pathPoly(c, L.F(rectL(Math.min(fr, f * A * 0.75), -B * 0.6, Math.max(fr, f * A * 0.75), B * 0.6), pod)); c.fillStyle = shade(PAL.trav, -0.25); c.fill(); }
  const cu0 = Math.min(back, porch), cu1 = Math.max(back, porch);
  const cella = L.F(rectL(cu0, -B * 0.78, cu1, B * 0.78), pod);
  if (damaged) { // burnt c.110: walls standing, roofless, scaffolding
    const Tp = prism(c, cella, H * 0.62 * k, PAL.marble, null, true);
    c.beginPath(); pathPoly(c, Tp); c.fillStyle = PAL.interior; c.fill();
    if (det >= 2) { c.save(); c.beginPath(); pathPoly(c, Tp); c.clip(); c.strokeStyle = PAL.scaffold; c.lineWidth = 0.6; c.beginPath(); for (let t = -1; t <= 1; t += 0.25) { const a = L(cu0, t * B, pod + H * 0.62), b = L(cu1, t * B, pod + H * 0.62); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } for (let t = 0; t <= 1; t += 0.2) { const u = lerp(cu0, cu1, t), a = L(u, -B, pod + H * 0.62), b = L(u, B, pod + H * 0.62); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); c.restore(); }
    // porch columns still up, pediment gone
    if (det >= 2) columnsRow(c, L, f * A * 0.92, B * 0.8, pod, H * 0.62, det >= 3 ? 8 : 5);
    return;
  }
  const eave = H * 0.74;
  // roof over cella + porch: two slopes along u
  const ru0 = Math.min(back, fr), ru1 = Math.max(back, fr);
  prism(c, cella, (eave - pod) * k, PAL.marble, null, true);
  if (det >= 2) columnsRow(c, L, f * A * 0.92, B * 0.8, pod, eave - pod, det >= 3 ? 8 : 4);
  const rise = Math.min(H * 0.18, B * 0.5);
  const roofPlane = (v0) => { const pts = [[ru0, v0, eave], [ru1, v0, eave], [ru1, 0, eave + rise], [ru0, 0, eave + rise]].map(p => L(p[0], p[1], p[2])); return pts.flat(); };
  const r1 = roofPlane(-B * 0.84), r2 = roofPlane(B * 0.84);
  // draw the plane facing the viewer last
  const pl = [r1, r2].sort((p, q) => centroidY(p) - centroidY(q));
  fillPoly(c, pl[0], shade(roofCol, 0.12)); fillPoly(c, pl[1], roofCol);
  c.strokeStyle = PAL.ol; c.lineWidth = 0.5; c.beginPath(); pathPoly(c, pl[0]); pathPoly(c, pl[1]); c.stroke();
  if (det >= 3) { // pediment on the front gable when it faces the viewer
    const a = L(fr, -B * 0.84, eave), b = L(fr, B * 0.84, eave), t = L(fr, 0, eave + rise);
    const inner = L(fr - f * 2, 0, eave);
    if (inner[1] < a[1] + (b[1] - a[1]) / 2 + 0.01) { c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.lineTo(t[0], t[1]); c.closePath(); c.fillStyle = PAL.marble; c.fill(); c.strokeStyle = PAL.ol; c.lineWidth = 0.5; c.stroke(); }
    if (X.id === 'aedes_iovis_capitolini') { const q = L(fr, 0, eave + rise); c.fillStyle = PAL.gold; c.fillRect(q[0] - 1, q[1] - 2.5, 2, 2.5); } // quadriga acroterion
  }
  void podF;
}
function columnsRow(c, L, u, hb, z, h, n) {
  const a = L(u, -hb, z), b = L(u, hb, z);
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 3) return;
  c.strokeStyle = 'rgba(255,252,244,.95)'; c.lineWidth = Math.max(0.5, Math.min(1.4, Math.hypot(b[0] - a[0], b[1] - a[1]) / n * 0.45)); c.beginPath();
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = lerp(a[0], b[0], t), y = lerp(a[1], b[1], t); c.moveTo(x, y); c.lineTo(x, y - h * L.k); }
  c.stroke(); c.strokeStyle = 'rgba(70,50,30,.35)'; c.lineWidth = 0.35; c.stroke();
}
function tholos(c, L, R, H, det, wall, roof) {
  const k = L.k; prism(c, L.F(ellL(0, 0, R * 1.12, R * 1.12, 20)), H * 0.12 * k, PAL.trav, shade(PAL.trav, -0.1), det >= 2);
  const Tp = prism(c, L.F(ellL(0, 0, R * 0.86, R * 0.86, 20), H * 0.12), H * 0.58 * k, wall, null, det >= 2);
  // cone
  const apex = L(0, 0, H * 0.12 + H * 0.58 + Math.max(R * 0.45, H * 0.2));
  c.beginPath(); pathPoly(c, Tp); c.fillStyle = roof; c.fill();
  let lx = Infinity, rx = -Infinity, li = 0, ri = 0; for (let i = 0; i < Tp.length; i += 2) { if (Tp[i] < lx) { lx = Tp[i]; li = i; } if (Tp[i] > rx) { rx = Tp[i]; ri = i; } }
  c.beginPath(); c.moveTo(Tp[li], Tp[li + 1]); c.lineTo(apex[0], apex[1]); c.lineTo(Tp[ri], Tp[ri + 1]);
  // front arc between ri and li going through the lower half
  const n = Tp.length >> 1; for (let s = 1, i = ri / 2; s < n; s++) { i = (i + 1) % n; c.lineTo(Tp[2 * i], Tp[2 * i + 1]); if (2 * i === li) break; }
  c.closePath(); c.fillStyle = shade(roof, 0.08); c.fill(); c.strokeStyle = PAL.ol; c.lineWidth = 0.5; c.stroke();
}
function precinct(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B, H = g.H, k = L.k, claud = X.id === 'templum_divi_claudii';
  const plat = claud ? H * 0.45 : H * 0.08;
  const Tp = prism(c, L.F(rectL(-A, -B, A, B)), plat * k, claud ? PAL.brick : PAL.trav, claud ? PAL.garden : '#e3d6b6', true);
  if (claud && det >= 2) { // arcaded substructure (Nymphaeum facade toward the Colosseum valley)
    arcadeOnPrism(c, L.F(rectL(-A, -B, A, B)), plat * k, PAL.aquD, 14);
    c.strokeStyle = 'rgba(70,90,50,.6)'; c.lineWidth = 0.5; c.beginPath(); for (let t = -0.8; t <= 0.81; t += 0.4) { const a = L(-A * 0.9, t * B, plat), b = L(A * 0.9, t * B, plat); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke();
  }
  if (X.kind === 'sacred_area') { void Tp; return; }
  if (det >= 1) {
    const Lr = frameOffset(L, plat);
    boxes(c, Lr, [{ pts: rectL(-A * 0.18, -B * 0.25, A * 0.18, B * 0.3), z: 0, h: H * 0.55, wall: PAL.marble, top: PAL.templeRoof, after: Tp2 => det >= 2 && ridge(c, Tp2) }]);
    if (X.id === 'iseum_campense' && det >= 2) for (const u of [-0.6, 0.6]) { const p = Lr(u * A, 0, 0); obeliskAt(c, p[0], p[1], Math.max(1, 4 * g.ls * k), 16 * g.ls * 0.9 * k); }
  }
}
function frameOffset(L, dz) { const f = (u, v, z = 0) => L(u, v, z + dz); f.F = (pts, z = 0) => L.F(pts, z + dz); f.k = L.k; return f; }
function forum(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B, H = g.H, k = L.k;
  if (!g.outline || det < 2) { c.beginPath(); pathPoly(c, L.F(rectL(-A, -B, A, B))); c.fillStyle = '#e3d6b6'; c.fill(); }
  if (H < 1 || X.m.height_class <= 1) { // open piazza: paving joints
    if (det >= 3) { c.strokeStyle = 'rgba(150,130,100,.35)'; c.lineWidth = 0.4; c.beginPath(); for (let t = -0.75; t <= 0.76; t += 0.25) { const a = L(-A, t * B), b = L(A, t * B); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); }
    return;
  }
  // imperial forum: porticoes on the long sides and the back, temple/hall at the end
  const t = Math.min(A, B) * 0.16, ph = H * 0.55;
  const list = [
    { pts: rectL(-A, B - t, A, B), z: 0, h: ph, wall: PAL.marble, top: PAL.roofs[0] },
    { pts: rectL(-A, -B, A, -B + t), z: 0, h: ph, wall: PAL.marble, top: PAL.roofs[0] },
    { pts: rectL(-A, -B + t, -A + t, B - t), z: 0, h: ph, wall: PAL.marble, top: PAL.roofs[1] },
  ];
  if (GARDEN_COURTS.has(X.id)) { c.beginPath(); pathPoly(c, L.F(rectL(-A + t, -B + t, A - t * 0.2, B - t))); c.fillStyle = PAL.garden; c.fill(); if (det >= 2) { c.strokeStyle = 'rgba(80,100,60,.55)'; c.lineWidth = 0.6; c.beginPath(); for (let s = -0.6; s <= 0.61; s += 0.3) { const a = L(-A * 0.7, s * B), b = L(A * 0.7, s * B); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); } }
  if (det >= 2) for (const it of list) it.after = Tp => det >= 3 && ridge(c, Tp);
  boxes(c, L, list);
  if (X.id === 'forum_traiani' && det >= 2) { const p = L(0, 0, 0); c.fillStyle = PAL.bronze; c.fillRect(p[0] - 1, p[1] - 3 * Math.max(1, k * 60), 2, 3 * Math.max(1, k * 60)); } // equus Traiani
}
function basilica(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B, H = g.H;
  boxes(c, L, [{ pts: rectL(-A, -B, A, B), z: 0, h: H * 0.62, wall: PAL.marble, top: PAL.roofs[1], after: Tp => det >= 3 && ridge(c, Tp) }]);
  boxes(c, frameOffset(L, H * 0.62), [{ pts: rectL(-A * 0.9, -B * 0.42, A * 0.9, B * 0.42), z: 0, h: H * 0.38, wall: PAL.plaster[3], top: PAL.roofs[0], after: Tp => det >= 2 && ridge(c, Tp) }]);
  if (X.id === 'basilica_ulpia' && det >= 2) for (const s of [-1, 1]) boxes(c, L, [{ pts: ellL(s * A * 1.0, 0, A * 0.16, B * 0.9, 12, s > 0 ? -Math.PI / 2 : Math.PI / 2, s > 0 ? Math.PI / 2 : Math.PI * 1.5, false), z: 0, h: H * 0.55, wall: PAL.marble, top: PAL.roofs[2] }]);
}
function portico(c, X, L, det, garden) {
  const g = X.g, A = g.A, B = g.B, H = g.H;
  if (B / A < 0.3 || det === 1) { // long colonnade / simplified block
    if (B / A < 0.3) return boxes(c, L, [{ pts: rectL(-A, -B, A, B), z: 0, h: H, wall: PAL.marble, top: PAL.roofs[0], after: Tp => det >= 2 && ridge(c, Tp) }]);
  }
  const t = Math.max(Math.min(A, B) * 0.12, 5 * g.ls);
  const court = GARDEN_COURTS.has(X.id) || garden ? PAL.garden : '#e3d6b6';
  c.beginPath(); pathPoly(c, L.F(rectL(-A, -B, A, B))); c.fillStyle = court; c.fill();
  if (court === PAL.garden && det >= 2) { // planted rows and paths
    c.strokeStyle = 'rgba(230,220,190,.7)'; c.lineWidth = 0.6; c.beginPath(); const a = L(-A + t, 0), b = L(A - t, 0), d = L(0, -B + t), e = L(0, B - t); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.moveTo(d[0], d[1]); c.lineTo(e[0], e[1]); c.stroke();
  }
  const list = [
    { pts: rectL(-A, B - t, A, B), h: H, wall: PAL.marble, top: PAL.roofs[0] }, { pts: rectL(-A, -B, A, -B + t), h: H, wall: PAL.marble, top: PAL.roofs[0] },
    { pts: rectL(-A, -B + t, -A + t, B - t), h: H, wall: PAL.marble, top: PAL.roofs[1] }, { pts: rectL(A - t, -B + t, A, B - t), h: H, wall: PAL.marble, top: PAL.roofs[1] },
  ];
  const nt = PORTICO_TEMPLES[X.id] || 0;
  for (let i = 0; i < nt; i++) { const u = nt === 1 ? 0 : (i ? 0.3 : -0.3) * A; list.push({ pts: rectL(u - A * 0.12, -B * 0.35, u + A * 0.12, B * 0.25), h: H * 1.5, wall: PAL.marble, top: PAL.templeRoof, after: Tp => det >= 2 && ridge(c, Tp) }); }
  if (X.id === 'saepta_iulia' || X.id === 'crypta_balbi') for (const it of list) it.top = PAL.roofs[2];
  boxes(c, L, list);
}
function baths(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B, H = g.H, k = L.k, big = X.id === 'thermae_traiani';
  const base = H * 0.32;
  const Tp = prism(c, L.F(rectL(-A, -B, A, B)), base * k, PAL.plaster[1], '#e3d6b6', true);
  void Tp;
  if (det >= 2) { // palaestrae courts and garden
    for (const s of [-1, 1]) { c.beginPath(); pathPoly(c, L.F(rectL(s * A * 0.55 - A * 0.17, -B * 0.25, s * A * 0.55 + A * 0.17, B * 0.35), base)); c.fillStyle = '#eadfc4'; c.fill(); }
    if (big) { c.beginPath(); pathPoly(c, L.F(rectL(-A * 0.9, -B * 0.95, A * 0.9, -B * 0.62), base)); c.fillStyle = PAL.garden; c.fill(); }
  }
  const L2 = frameOffset(L, base);
  const list = [
    { pts: rectL(-A * 0.36, -B * 0.5, A * 0.36, B * 0.45), h: H - base, wall: PAL.plaster[0], top: PAL.vault, after: T2 => { if (det >= 2) { ridge(c, T2, 'rgba(120,90,60,.5)'); ridge(c, inset(T2, 0.55), 'rgba(120,90,60,.4)'); } } },
    { pts: rectL(-A * 0.62, -B * 0.15, -A * 0.36, B * 0.5), h: (H - base) * 0.7, wall: PAL.plaster[2], top: PAL.vault },
    { pts: rectL(A * 0.36, -B * 0.15, A * 0.62, B * 0.5), h: (H - base) * 0.7, wall: PAL.plaster[2], top: PAL.vault },
  ];
  if (det >= 2) list.push({ pts: ellL(0, -B * 0.5, A * 0.16, B * 0.18, 14, Math.PI, Math.PI * 2, false), h: (H - base) * 0.85, wall: PAL.plaster[3], top: PAL.vault });
  if (big && det >= 3) for (const s of [-1, 1]) list.push({ pts: ellL(s * A * 0.96, 0, A * 0.12, B * 0.2, 12, s > 0 ? -Math.PI / 2 : Math.PI / 2, s > 0 ? Math.PI / 2 : Math.PI * 1.5, false), h: (H - base) * 0.5, wall: PAL.plaster[1], top: PAL.vault });
  boxes(c, L2, list);
}
function horrea(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B, H = g.H;
  if (X.id === 'porticus_aemilia' || B / A < 0.22) { // long hall of transverse barrel vaults
    boxes(c, L, [{ pts: rectL(-A, -B, A, B), h: H, wall: PAL.brick, top: PAL.roofs[2], after: Tp => {
      if (det < 2) return; c.strokeStyle = 'rgba(90,40,20,.45)'; c.lineWidth = 0.5; c.beginPath(); const n = Math.min(50, Math.max(6, Math.round(A * 2 * L.k / 3)));
      for (let i = 1; i < n; i++) { const t = i / n * 2 - 1, a = L(t * A, -B, H), b = L(t * A, B, H); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); } }]);
    return;
  }
  const t = Math.min(A, B) * 0.3;
  c.beginPath(); pathPoly(c, L.F(rectL(-A, -B, A, B))); c.fillStyle = '#e1d3b2'; c.fill();
  const wings = [
    { pts: rectL(-A, B - t, A, B), h: H, wall: PAL.brick, top: PAL.roofs[2] }, { pts: rectL(-A, -B, A, -B + t), h: H, wall: PAL.brick, top: PAL.roofs[2] },
    { pts: rectL(-A, -B + t, -A + t, B - t), h: H, wall: PAL.brick, top: PAL.roofs[1] }, { pts: rectL(A - t, -B + t, A, B - t), h: H, wall: PAL.brick, top: PAL.roofs[1] },
  ];
  if (det >= 2) for (const w of wings) w.after = Tp => ridge(c, Tp);
  boxes(c, L, wings);
}
function palace(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B, H = g.H, base = H * 0.42;
  prism(c, L.F(rectL(-A, -B, A, B)), base * L.k, PAL.brick, PAL.plaster[3], true);
  const L2 = frameOffset(L, base), list = [];
  const n = X.id === 'domus_augustana' ? 3 : 2;
  for (let i = 0; i < n; i++) {
    const u0 = -A + (2 * A) * i / n, u1 = u0 + 2 * A / n, t = Math.min(u1 - u0, 2 * B) * 0.2;
    const pu0 = u0 + (u1 - u0) * 0.04, pu1 = u1 - (u1 - u0) * 0.04;
    if (i % 2 === 0 && det >= 2) { // peristyle with garden + fountain
      c.beginPath(); pathPoly(c, L2.F(rectL(pu0, -B * 0.9, pu1, B * 0.9))); c.fillStyle = PAL.garden; c.fill();
      const p = L2((pu0 + pu1) / 2, 0); c.fillStyle = PAL.waterHi; c.beginPath(); c.ellipse(p[0], p[1], Math.max(0.8, (pu1 - pu0) * 0.12 * L.k), Math.max(0.6, B * 0.18 * L.k), 0, 0, Math.PI * 2); c.fill();
      list.push({ pts: rectL(pu0, B * 0.9 - t, pu1, B * 0.9), h: (H - base) * 0.7, wall: PAL.plaster[0], top: PAL.roofs[0] }, { pts: rectL(pu0, -B * 0.9, pu1, -B * 0.9 + t), h: (H - base) * 0.7, wall: PAL.plaster[0], top: PAL.roofs[0] });
    } else list.push({ pts: rectL(pu0, -B * 0.9, pu1, B * 0.9), h: H - base, wall: PAL.plaster[1], top: PAL.roofs[1], after: Tp => det >= 2 && ridge(c, Tp) });
  }
  boxes(c, L2, list);
}
function civic(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B, H = Math.max(g.H, 6 * g.ls * 0.9), id = X.id;
  if (X.kind === 'ludus') { // Ludus Magnus: courtyard with a small training arena
    portico(c, X, L, det);
    c.beginPath(); const e = L.F(ellL(0, 0, A * 0.6, B * 0.55, 18)); pathPoly(c, e); c.fillStyle = PAL.sand; c.fill(); return;
  }
  const big = (A * 2 / g.ls) * (B * 2 / g.ls) > 3200;
  if (big && X.kind !== 'cistern' && id !== 'tabularium') {
    const t = Math.min(A, B) * 0.3;
    c.beginPath(); pathPoly(c, L.F(rectL(-A, -B, A, B))); c.fillStyle = X.kind === 'domus' ? PAL.garden : '#e1d3b2'; c.fill();
    boxes(c, L, [
      { pts: rectL(-A, B - t, A, B), h: H, wall: PAL.plaster[0], top: PAL.roofs[0] }, { pts: rectL(-A, -B, A, -B + t), h: H, wall: PAL.plaster[0], top: PAL.roofs[0] },
      { pts: rectL(-A, -B + t, -A + t, B - t), h: H, wall: PAL.plaster[1], top: PAL.roofs[1] }, { pts: rectL(A - t, -B + t, A, B - t), h: H, wall: PAL.plaster[1], top: PAL.roofs[1] }]);
    return;
  }
  const wall = id === 'tabularium' ? PAL.trav : id === 'curia_iulia' ? PAL.plaster[3] : X.kind === 'cistern' ? PAL.brick : PAL.plaster[0];
  const top = X.kind === 'cistern' ? PAL.vault : id === 'rostra' ? '#e3d6b6' : PAL.roofs[(fnv(id) % 3)];
  boxes(c, L, [{ pts: rectL(-A, -B, A, B), h: H, wall, top, after: Tp => {
    if (det >= 2 && id !== 'rostra') ridge(c, Tp);
    if (id === 'tabularium' && det >= 3) arcadeOnPrism(c, L.F(rectL(-A, -B, A, B)), H * L.k * 0.55, 'rgba(70,50,30,.7)', 11);
  } }]);
}
function castra(c, X, L, det, plain) {
  const g = X.g, A = g.A, B = g.B, H = Math.max(g.H, 8 * g.ls * 0.9), k = L.k;
  const out = plain ? rectL(-A, -B, A, B) : roundRect(A, B, Math.min(A, B) * 0.16);
  c.beginPath(); pathPoly(c, L.F(out)); c.fillStyle = PAL.camp; c.fill();
  if (det >= 2) { // barrack rows (red roofs) and principia
    const rows = plain ? 4 : 10, list = [];
    for (let i = 0; i < rows; i++) for (const s of [-1, 1]) {
      const v0 = -B * 0.86 + (1.72 * B) * i / rows, v1 = v0 + 1.72 * B / rows * 0.55;
      list.push({ pts: rectL(s > 0 ? A * 0.12 : -A * 0.86, v0, s > 0 ? A * 0.86 : -A * 0.12, v1), h: H * 0.6, wall: PAL.plaster[2], top: PAL.campRoof, ol: det >= 3 });
    }
    list.push({ pts: rectL(-A * 0.1, -B * 0.22, A * 0.1, B * 0.22), h: H * 0.9, wall: PAL.plaster[0], top: PAL.roofs[0] });
    boxes(c, L, list);
  }
  // walls (brick) with four gates
  const ring = out.concat([out[0]]), segs = [];
  for (let i = 0; i + 1 < ring.length; i++) segs.push([ring[i], ring[i + 1]]);
  const wl = [];
  for (const [a, b] of segs) {
    const L0 = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L0 < 1e-6) continue;
    const mid = Math.abs((a[0] + b[0]) / 2) < A * 0.1 || Math.abs((a[1] + b[1]) / 2) < B * 0.1;
    const parts = mid && L0 > Math.min(A, B) * 0.5 ? [[0, 0.44], [0.56, 1]] : [[0, 1]];
    for (const [t0, t1] of parts) { const p = [lerp(a[0], b[0], t0), lerp(a[1], b[1], t0)], q = [lerp(a[0], b[0], t1), lerp(a[1], b[1], t1)]; wl.push({ pts: segRectL(p, q, 3.5 * g.ls), h: H, wall: PAL.brick, top: shade(PAL.brick, -0.15), ol: det >= 2 }); }
  }
  boxes(c, L, wl);
}
function roundRect(A, B, r) { const o = []; const cs = [[A - r, B - r, 0], [-A + r, B - r, 1], [-A + r, -B + r, 2], [A - r, -B + r, 3]]; for (const [cx, cy, q] of cs) for (let i = 0; i <= 4; i++) { const a = (q + i / 4) * Math.PI / 2; o.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } return o; }
function segRectL(a, b, hw) { const d = norm2(b[0] - a[0], b[1] - a[1]), n = [-d[1] * hw, d[0] * hw]; return [[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]]; }
function hemicycle(c, X, L, det) { // Markets of Trajan: three stepped brick half-rings climbing the Quirinal slope + the Great Hall
  const g = X.g, A = g.A, B = g.B, H = g.H, s = g.hemi || 1, list = [];
  const a0 = s > 0 ? 0 : Math.PI, a1 = a0 + Math.PI;
  const steps = [[1, 0.78, 1], [0.78, 0.58, 0.75], [0.58, 0.4, 0.5]];
  for (const [ro, ri, hf] of steps) {
    const outer = ellL(0, 0, A * ro, B * 2 * ro, 16, a0, a1, false), inner = ellL(0, 0, A * ri, B * 2 * ri, 16, a1, a0, false);
    list.push({ pts: outer.concat(inner), h: H * hf, wall: PAL.brick, top: PAL.roofs[2] });
  }
  if (det >= 2) list.push({ pts: rectL(-A * 0.3, s * B * 2.05, A * 0.3, s * B * 2.55).map(p => p), h: H * 1.05, wall: PAL.brick, top: PAL.roofs[1], after: Tp => ridge(c, Tp) });
  boxes(c, L, list);
}
function macellum(c, X, L, det) {
  const g = X.g, A = g.A, H = g.H;
  const ring = ellL(0, 0, A, A, 22).concat(ellL(0, 0, A * 0.66, A * 0.66, 22).reverse());
  c.beginPath(); pathPoly(c, L.F(ellL(0, 0, A, A, 22))); c.fillStyle = '#e1d3b2'; c.fill();
  boxes(c, L, [{ pts: ring, h: H * 0.6, wall: PAL.plaster[0], top: PAL.roofs[0] }]);
  tholos(c, L, A * 0.32, H, det, PAL.marble, PAL.roofs[1]);
}
function column(c, X, L, det) { // Trajan's Column (113): marble shaft with the spiral frieze, bronze statue
  const g = X.g, k = L.k, H = g.H, base = L(0, 0, 0), top = L(0, 0, H);
  const w = Math.max(1.4, g.A * 1.1 * k);
  prism(c, L.F(rectL(-g.A * 1.2, -g.A * 1.2, g.A * 1.2, g.A * 1.2)), H * 0.14 * k, PAL.marble, PAL.marble, det >= 2);
  c.fillStyle = PAL.marble; c.fillRect(base[0] - w / 2, top[1], w, base[1] - top[1] - H * 0.14 * k);
  c.fillStyle = 'rgba(80,60,40,.25)'; c.fillRect(base[0] + w * 0.1, top[1], w * 0.4, base[1] - top[1] - H * 0.14 * k);
  if (det >= 4) { c.strokeStyle = 'rgba(120,100,80,.5)'; c.lineWidth = 0.4; c.beginPath(); for (let y = top[1] + 2; y < base[1] - 2; y += 2.2) { c.moveTo(base[0] - w / 2, y + 1); c.lineTo(base[0] + w / 2, y); } c.stroke(); }
  c.fillStyle = PAL.bronze; c.fillRect(top[0] - w * 0.3, top[1] - Math.max(1.2, w * 0.8), w * 0.6, Math.max(1.2, w * 0.8));
}
function colossus(c, X, L, det) { // Colossus of Nero/Sol on the Velia (moved by Hadrian only c.128)
  const g = X.g, k = L.k, H = g.H, ped = H * 0.22;
  prism(c, L.F(rectL(-g.A, -g.B, g.A, g.B)), ped * k, PAL.trav, PAL.trav, det >= 2);
  const b = L(0, 0, ped), t = L(0, 0, H), w = Math.max(1.4, g.A * 0.9 * k);
  c.beginPath(); c.moveTo(b[0] - w / 2, b[1]); c.lineTo(b[0] + w / 2, b[1]); c.lineTo(t[0] + w * 0.25, t[1] + w * 0.6); c.lineTo(t[0] - w * 0.25, t[1] + w * 0.6); c.closePath();
  c.fillStyle = PAL.bronze; c.fill();
  c.beginPath(); c.arc(t[0], t[1], Math.max(0.8, w * 0.3), 0, Math.PI * 2); c.fill();
  if (det >= 3) { c.strokeStyle = PAL.gold; c.lineWidth = 0.5; c.beginPath(); for (let i = 0; i < 7; i++) { const a = Math.PI * (0.15 + 0.7 * i / 6); c.moveTo(t[0] - Math.cos(a) * w * 0.35, t[1] - Math.sin(a) * w * 0.35); c.lineTo(t[0] - Math.cos(a) * w * 0.9, t[1] - Math.sin(a) * w * 0.9); } c.stroke(); }
}
function obeliskAt(c, x, y, w, h) {
  c.beginPath(); c.moveTo(x - w / 2, y); c.lineTo(x + w / 2, y); c.lineTo(x + w * 0.3, y - h); c.lineTo(x, y - h - w * 0.6); c.lineTo(x - w * 0.3, y - h); c.closePath();
  c.fillStyle = PAL.granite; c.fill(); c.strokeStyle = PAL.ol; c.lineWidth = 0.4; c.stroke();
}
function horologium(c, X, L, det) { // Horologium/Solarium Augusti: paved dial with bronze lines + obelisk gnomon
  const g = X.g, A = g.A, B = g.B, k = L.k;
  c.beginPath(); pathPoly(c, L.F(rectL(-A, -B, A, B))); c.fillStyle = '#e6dcc4'; c.fill();
  if (det >= 2) { c.strokeStyle = 'rgba(168,132,66,.75)'; c.lineWidth = 0.5; c.beginPath(); const o = L(0, -B * 0.85); for (let i = -3; i <= 3; i++) { const p = L(i * A * 0.28, B * 0.9); c.moveTo(o[0], o[1]); c.lineTo(p[0], p[1]); } c.stroke(); }
  const p = L(0, -B * 0.85, 0); obeliskAt(c, p[0], p[1], Math.max(1.2, 6 * g.ls * k), g.H * k);
}
function pool(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B;
  const out = L.F(rectL(-A, -B, A, B)); c.beginPath(); pathPoly(c, out); c.fillStyle = PAL.trav; c.fill();
  const inn = L.F(rectL(-A * 0.94, -B * 0.92, A * 0.94, B * 0.92)); c.beginPath(); pathPoly(c, inn); c.fillStyle = PAL.water; c.fill();
  if (det >= 3) { c.strokeStyle = 'rgba(200,225,215,.35)'; c.lineWidth = 0.5; c.beginPath(); for (let t = -0.6; t <= 0.61; t += 0.3) { const a = L(-A * 0.7, t * B), b = L(A * 0.5, t * B); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); }
}
function emporium(c, X, L, det) { // river port: stepped travertine quay with moored barges
  const g = X.g, A = g.A, B = g.B;
  prism(c, L.F(rectL(-A, -B, A, B)), Math.max(0.6, g.H * L.k), PAL.trav, '#e6dcc4', det >= 2);
  if (det >= 2) { c.strokeStyle = 'rgba(150,130,100,.5)'; c.lineWidth = 0.4; c.beginPath(); for (let t = -0.6; t <= 0.61; t += 0.4) { const a = L(-A, t * B, g.H), b = L(A, t * B, g.H); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); }
  if (det >= 3) { // barges on the river side (the side nearer the Tiber)
    const side = riverSide(g); c.fillStyle = '#6b4a2f';
    for (let i = -4; i <= 4; i++) { const p = L(i * A * 0.2, side * B * 1.55); c.beginPath(); c.ellipse(p[0], p[1], Math.max(1, A * 0.07 * L.k), Math.max(0.5, B * 0.22 * L.k), -Math.atan2(g.ay, g.ax), 0, Math.PI * 2); c.fill(); }
  }
}
function riverSide(g) { const rv = SC.ground.rivers[0]; if (!rv) return 1; const d1 = distLine(g.real[0] + g.bx * g.rb * 2, g.real[1] + g.by * g.rb * 2, rv.real), d2 = distLine(g.real[0] - g.bx * g.rb * 2, g.real[1] - g.by * g.rb * 2, rv.real); return d1 <= d2 ? 1 : -1; }
function bridge(c, X, L, det) {
  const g = X.g, A = g.A, B = Math.max(g.B, 1.0 / L.k), H = Math.max(g.H * 0.7, 5 * g.ls * 0.9), k = L.k;
  const Fb = L.F(rectL(-A, -B, A, B));
  const Tp = prism(c, Fb, H * k, PAL.trav, '#cfc2a4', det >= 2);
  if (det >= 2) arcadeOnPrism(c, Fb, H * k, 'rgba(60,70,60,.8)', clamp(Math.round(X.m.footprint.a_m / 26), 2, 8), 0.7);
  if (det >= 3) { c.strokeStyle = 'rgba(255,250,235,.7)'; c.lineWidth = 0.4; c.beginPath(); pathPoly(c, Tp); c.stroke(); }
}
/** Dark arch openings along the visible faces of a prism (aqueducts, bridges, substructures). */
function arcadeOnPrism(c, B, h, col, n, hf = 0.62) {
  const m = B.length >> 1; let A2 = 0; for (let i = 0; i < m; i++) { const j = (i + 1) % m; A2 += B[2 * i] * B[2 * j + 1] - B[2 * j] * B[2 * i + 1]; } const sg = A2 >= 0 ? 1 : -1;
  c.fillStyle = col; c.beginPath();
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m, ax = B[2 * i], ay = B[2 * i + 1], bx = B[2 * j], by = B[2 * j + 1], dx = bx - ax, dy = by - ay, Lg = Math.hypot(dx, dy);
    if (Lg < 4 || -sg * dx / Lg < 0.1) continue;
    const nn = Math.max(1, Math.min(n, Math.floor(Lg / 3))), aw = Lg / nn * 0.62;
    for (let q = 0; q < nn; q++) {
      const t = (q + 0.5) / nn, x = ax + dx * t, y = ay + dy * t, hh = h * hf;
      if (aw < 1 || hh < 1) continue;
      const ux = dx / Lg * aw / 2, uy = dy / Lg * aw / 2;
      c.moveTo(x - ux, y - uy - 0.3); c.lineTo(x - ux, y - uy - hh + aw * 0.5); c.quadraticCurveTo(x, y - hh - aw * 0.2, x + ux, y + uy - hh + aw * 0.5); c.lineTo(x + ux, y + uy - 0.3); c.closePath();
    }
  }
  c.fill();
}
function metaSudans(c, X, L, det) {
  const g = X.g, A = g.A, H = g.H, k = L.k;
  c.beginPath(); pathPoly(c, L.F(ellL(0, 0, A, A, 16))); c.fillStyle = PAL.water; c.fill();
  const b = L(0, 0, 0), t = L(0, 0, H), w = Math.max(1.2, A * 0.6 * k);
  c.beginPath(); c.moveTo(b[0] - w, b[1]); c.lineTo(b[0] + w, b[1]); c.lineTo(t[0], t[1]); c.closePath(); c.fillStyle = shade(PAL.brick, -0.1); c.fill(); c.strokeStyle = PAL.ol; c.lineWidth = 0.4; c.stroke();
  void det;
}
function mound(c, X, L, det) { // Monte Testaccio: still a modest heap of broken amphorae in 117 (most layers 140–250)
  const g = X.g, A = g.A * 0.5, B = g.B * 0.5, H = g.H * 0.6, k = L.k;
  for (let i = 0; i < 4; i++) { const s = 1 - i * 0.22; prism(c, L.F(ellL(0, 0, A * s, B * s, 18), H * i / 4), H / 4 * k, PAL.earth, shade(PAL.earth, -0.12 - i * 0.03), false); }
  void det;
}
function mausoleum(c, X, L, det) { // Mausoleum of Augustus: marble drum, planted earth tiers with cypresses, bronze statue
  const g = X.g, R = g.A, H = g.H, k = L.k;
  prism(c, L.F(ellL(0, 0, R, R, 28)), H * 0.38 * k, PAL.marble, PAL.gardenD, true);
  const T2 = prism(c, L.F(ellL(0, 0, R * 0.7, R * 0.7, 24), H * 0.38), H * 0.22 * k, PAL.trav, PAL.gardenD, det >= 2);
  if (det >= 2) { const n = 18; c.fillStyle = PAL.cypress; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, p = L(Math.cos(a) * R * 0.85, Math.sin(a) * R * 0.85, H * 0.38); c.beginPath(); c.ellipse(p[0], p[1] - 1.6 * Math.max(0.6, k * 60), Math.max(0.5, k * 25), Math.max(1, k * 70), 0, 0, Math.PI * 2); c.fill(); } }
  const T3 = prism(c, L.F(ellL(0, 0, R * 0.3, R * 0.3, 18), H * 0.6), H * 0.22 * k, PAL.marble, PAL.gardenD, det >= 2);
  const t = L(0, 0, H * 0.82), w = Math.max(1, R * 0.08 * k); c.fillStyle = PAL.bronze; c.fillRect(t[0] - w / 2, t[1] - H * 0.18 * k, w, H * 0.18 * k);
  void T2; void T3;
}
function pyramid(c, X, L, det) { // Pyramid of Cestius (c.12 BC), white marble
  const g = X.g, A = g.A, H = g.H, k = L.k, base = L.F(rectL(-A, -A, A, A)), apex = L(0, 0, H);
  const n = 4; let A2 = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; A2 += base[2 * i] * base[2 * j + 1] - base[2 * j] * base[2 * i + 1]; } const sg = A2 >= 0 ? 1 : -1;
  const faces = []; for (let i = 0; i < n; i++) { const j = (i + 1) % n, ax = base[2 * i], ay = base[2 * i + 1], bx = base[2 * j], by = base[2 * j + 1]; const L0 = Math.hypot(bx - ax, by - ay) || 1; const nx = sg * (by - ay) / L0; faces.push({ F: [ax, ay, bx, by, apex[0], apex[1]], s: clamp(Math.round((nx + 1) * 2), 0, 4), y: (ay + by) / 2 }); }
  faces.sort((p, q) => p.y - q.y); for (const f of faces) { fillPoly(c, f.F, shade(PAL.marble, SHD[f.s])); c.strokeStyle = PAL.ol; c.lineWidth = 0.4; c.stroke(); }
  void det; void k;
}
function tomb(c, X, L, det) {
  const g = X.g; boxes(c, L, [{ pts: rectL(-g.A, -g.B, g.A, g.B), h: Math.max(g.H, 3), wall: X.id === 'sepulcrum_eurysacis' ? PAL.trav : PAL.plaster[2], top: shade(PAL.trav, -0.1), ol: det >= 2 }]);
}
function arch(c, X, L, det) {
  const g = X.g, A = g.A, B = Math.max(g.B, 0.8 / L.k), H = g.H;
  const Fb = L.F(rectL(-A, -B, A, B)); prism(c, Fb, H * L.k, PAL.marble, PAL.marble, true);
  if (det >= 2) arcadeOnPrism(c, Fb, H * L.k, 'rgba(60,45,30,.8)', 1, 0.62);
}
function altar(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B, H = Math.max(g.H, 3 * g.ls * 0.9), t = Math.min(A, B) * 0.16;
  boxes(c, L, [
    { pts: rectL(-A, B - t, A, B), h: H, wall: PAL.marble, top: PAL.marble, ol: det >= 2 }, { pts: rectL(-A, -B, A, -B + t), h: H, wall: PAL.marble, top: PAL.marble, ol: det >= 2 },
    { pts: rectL(-A, -B + t, -A + t, B - t), h: H, wall: PAL.marble, top: PAL.marble, ol: det >= 2 }, { pts: rectL(A - t, -B + t, A, B - t), h: H, wall: PAL.marble, top: PAL.marble, ol: det >= 2 },
    { pts: rectL(-A * 0.3, -B * 0.3, A * 0.3, B * 0.3), h: H * 0.6, wall: PAL.marble, top: PAL.marble, ol: det >= 2 }]);
}
function circusOutline(A, B, e, inset = 0) {
  // straight carceres end at u = −e·A; curved end centred at e·(A − B), radius B − inset
  const R = B - inset, cu = e * (A - B), pts = [];
  const u0 = -e * (A - inset * 0.4);
  pts.push([u0, -R]);
  for (let i = 0; i <= 18; i++) { const a = -Math.PI / 2 + Math.PI * i / 18; pts.push([cu + e * Math.cos(a) * R, Math.sin(a) * R]); }
  pts.push([u0, R]);
  return pts;
}
function circus(c, X, L, det) {
  const g = X.g, A = g.A, B = g.B, H = g.H, k = L.k, e = g.curve || 1, isStad = X.shape === 'stadium', maximus = X.id === 'circus_maximus';
  const cw = B * (isStad ? 0.34 : 0.3);
  const outer = circusOutline(A, B, e, 0), Fo = L.F(outer);
  const Tp = prism(c, Fo, H * k, PAL.trav, shade(PAL.trav, -0.12), true);
  if (det >= 2) { // storey bands of the facade
    c.strokeStyle = 'rgba(110,90,60,.45)'; c.lineWidth = 0.45; for (const f of [0.36, 0.7]) { c.beginPath(); pathPoly(c, liftF(Fo, H * k * f), false); c.stroke(); }
    if (det >= 3) arcadeOnPrism(c, Fo, H * k * 0.36, 'rgba(70,50,30,.55)', 60, 0.85);
  }
  // inside the rim: seats stepping down, then the arena
  c.save(); c.beginPath(); pathPoly(c, L.F(circusOutline(A, B, e, cw * 0.12), H)); c.clip();
  const steps = det >= 2 ? 4 : 1;
  for (let s = 0; s < steps; s++) { const ins = cw * (0.12 + 0.88 * s / steps), z = H * (0.95 - 0.8 * s / steps); fillPoly(c, L.F(circusOutline(A, B, e, ins), z), s % 2 ? '#d9cba8' : '#e2d5b4'); }
  fillPoly(c, L.F(circusOutline(A, B, e, cw), H * 0.05), isStad ? '#e2cf9e' : PAL.sand);
  c.restore();
  void Tp;
  if (!isStad && det >= 2) { // spina (with basins) + metae + obelisk; carceres
    const su0 = -e * A * 0.56, su1 = e * A * 0.42, sw = Math.max(B * 0.05, 0.7 / k);
    const sp = L.F(rectL(Math.min(su0, su1), -sw, Math.max(su0, su1), sw), H * 0.05);
    prism(c, sp, Math.max(0.8, H * 0.06 * k), PAL.marble, PAL.waterHi, false);
    if (det >= 3) {
      for (const u of [su0, su1]) for (const dv of [-sw * 0.6, 0, sw * 0.6]) { const p = L(u, dv, H * 0.1); c.beginPath(); c.moveTo(p[0] - 0.8, p[1]); c.lineTo(p[0] + 0.8, p[1]); c.lineTo(p[0], p[1] - Math.max(2, H * 0.25 * k)); c.closePath(); c.fillStyle = PAL.gold; c.fill(); }
      const ob = L((su0 + su1) / 2, 0, H * 0.1); obeliskAt(c, ob[0], ob[1], Math.max(1.2, 3 * g.ls * k), (maximus ? 24 : 25) * g.ls * 0.9 * k);
    }
    // carceres: 12 starting gates across the straight end
    const cu = -e * A * 0.97, cl = L.F(rectL(Math.min(cu, -e * A), -B * 0.92, Math.max(cu, -e * A), B * 0.92));
    prism(c, cl, H * 0.45 * k, PAL.plaster[0], PAL.roofs[0], true);
    if (det >= 3) arcadeOnPrism(c, cl, H * 0.45 * k, 'rgba(60,45,30,.7)', 12, 0.7);
    if (maximus && det >= 3) { const p = L(e * A, 0, 0); const q = L.F(rectL(e * A - B * 0.08, -B * 0.14, e * A + B * 0.04, B * 0.14)); prism(c, q, H * 1.05 * k, PAL.marble, PAL.marble, true); void p; } // Arch of Titus (81)
  }
}
function theatre(c, X, L, det) {
  const g = X.g, R = g.Rc || g.A, D = g.Dc || g.B, H = g.H, k = L.k, odeon = X.kind === 'odeon';
  const cav = ellL(0, 0, R, D, 22, 0, Math.PI, false);
  const scaena = rectL(-R * 0.86, -D * 0.2, R * 0.86, -D * 0.02);
  const parts = [{ F: L.F(cav), kind: 'cavea' }, { F: L.F(scaena), kind: 'scaena' }].sort((p, q) => centroidY(p.F) - centroidY(q.F));
  for (const p of parts) {
    if (p.kind === 'scaena') { const Tp = prism(c, p.F, H * 0.92 * k, PAL.trav, PAL.roofs[1], true); if (det >= 2) ridge(c, Tp); continue; }
    const Tp = prism(c, p.F, H * k, PAL.trav, odeon ? PAL.roofs[0] : shade(PAL.trav, -0.1), true);
    if (det >= 3) arcadeOnPrism(c, p.F, H * k * 0.5, 'rgba(70,50,30,.55)', 30, 0.8);
    if (odeon) { if (det >= 2) { c.strokeStyle = 'rgba(90,40,20,.4)'; c.lineWidth = 0.5; c.beginPath(); const o = L(0, 0, H); for (let i = 0; i <= 6; i++) { const a = Math.PI * i / 6, q = L(Math.cos(a) * R, Math.sin(a) * D, H); c.moveTo(o[0], o[1]); c.lineTo(q[0], q[1]); } c.stroke(); } continue; }
    if (det >= 1) {
      c.save(); c.beginPath(); pathPoly(c, L.F(ellL(0, 0, R * 0.93, D * 0.93, 22, 0, Math.PI, false), H)); c.clip();
      const steps = det >= 2 ? 5 : 2;
      for (let s = 0; s < steps; s++) { const f = 0.93 - 0.62 * s / steps, z = H * (0.95 - 0.85 * s / steps); fillPoly(c, L.F(ellL(0, 0, R * f, D * f, 22, 0, Math.PI, false), z), s % 2 ? '#d9cba8' : '#e5d8b8'); }
      fillPoly(c, L.F(ellL(0, 0, R * 0.3, R * 0.3, 14, 0, Math.PI, false), H * 0.05), '#e6dcc4');
      c.restore();
    }
    void Tp;
    if (X.id === 'theatrum_pompei' && det >= 2) { // temple of Venus Victrix at the top of the cavea
      const L2 = frameOffset(L, H * 0.85); boxes(c, L2, [{ pts: rectL(-R * 0.12, D * 0.82, R * 0.12, D * 1.0), h: H * 0.35, wall: PAL.marble, top: PAL.templeRoof }]);
    }
  }
}
function amphitheatre(c, X, L, det) { // Colosseum: 80 arches per storey, cavea, arena
  const g = X.g, A = g.A, B = g.B, H = g.H, k = L.k;
  const Fo = L.F(ellL(0, 0, A, B, 48));
  prism(c, Fo, H * k, PAL.trav, shade(PAL.trav, -0.1), true);
  if (det >= 2) {
    c.strokeStyle = 'rgba(110,90,60,.5)'; c.lineWidth = 0.5;
    for (const f of [0.27, 0.5, 0.73]) { c.beginPath(); pathPoly(c, liftF(Fo, H * k * f), false); c.stroke(); }
    if (det >= 3) { // arches of the three arcaded storeys + attic windows on the visible half
      c.fillStyle = 'rgba(70,50,30,.62)'; c.beginPath();
      for (let i = 0; i < 80; i++) {
        const a = (i + 0.5) / 80 * Math.PI * 2, nx = Math.cos(a) / A, ny = Math.sin(a) / B;
        const wx = nx * g.ax + ny * g.bx, wy = nx * g.ay + ny * g.by; if (wy > -0.15 * Math.hypot(wx, wy)) continue; // facing south (screen down)
        const p = L(Math.cos(a) * A, Math.sin(a) * B, 0), aw = Math.max(0.5, Math.PI * 2 * Math.sqrt((A * A + B * B) / 2) / 80 * k * 0.55 * Math.abs(wy) / Math.hypot(wx, wy));
        for (const [z0, z1] of [[0.03, 0.22], [0.3, 0.46], [0.53, 0.69]]) { const y0 = p[1] - H * k * z0, y1 = p[1] - H * k * z1; if (y0 - y1 < 0.8) continue; c.rect(p[0] - aw / 2, y1, aw, y0 - y1); }
        if (i % 2 === 0) c.rect(p[0] - aw * 0.25, p[1] - H * k * 0.86, aw * 0.5, Math.max(0.4, H * k * 0.06));
      }
      c.fill();
    }
  }
  c.save(); c.beginPath(); pathPoly(c, L.F(ellL(0, 0, A * 0.93, B * 0.92, 40), H)); c.clip();
  const steps = det >= 2 ? 5 : 2;
  for (let s = 0; s < steps; s++) { const f = s / steps, z = H * (0.96 - 0.82 * f); fillPoly(c, L.F(ellL(0, 0, A * lerp(0.93, 0.5, f), B * lerp(0.92, 0.4, f), 40), z), s % 2 ? '#d6c7a2' : '#e2d4b2'); }
  fillPoly(c, L.F(ellL(0, 0, A * 0.44, B * 0.31, 32), H * 0.06), PAL.sand);
  if (det >= 3) { c.strokeStyle = 'rgba(120,95,60,.6)'; c.lineWidth = 0.5; c.beginPath(); pathPoly(c, L.F(ellL(0, 0, A * 0.44, B * 0.31, 32), H * 0.06)); c.stroke(); }
  c.restore();
}

/* ------------------------------------------------------------------ simple depth items */
function paintArc(c, it, T, ruin) { // aqueduct arcade piece / Servian fragment
  const k = T.k, a = [TX(T, it.a[0]), TY(T, it.a[1], it.z0)], b = [TX(T, it.b[0]), TY(T, it.b[1], it.z0)];
  const hw = Math.max(0.55, it.w * k / 2), h = it.h * k;
  const d = norm2(b[0] - a[0], b[1] - a[1]), n = [-d[1] * hw, d[0] * hw];
  const B = [a[0] + n[0], a[1] + n[1], b[0] + n[0], b[1] + n[1], b[0] - n[0], b[1] - n[1], a[0] - n[0], a[1] - n[1]];
  const wall = ruin ? '#c9b48e' : PAL.aqu;
  prism(c, B, h, wall, ruin ? '#bfa983' : shade(PAL.aqu, -0.12), T.det >= 2);
  if (!ruin && T.det >= 2 && h > 2.2) arcadeOnPrism(c, B, h, PAL.aquD, 40, 0.72);
}
function paintGate(c, it, T) {
  const k = T.k, x = TX(T, it.c[0]), y = TY(T, it.c[1], it.z0), s = it.s * k, h = it.h * k;
  for (const sgn of [-1, 1]) { const ox = it.d[0] * s * 0.7 * sgn, oy = -it.d[1] * s * 0.7 * sgn; prism(c, [x + ox - s * 0.35, y + oy - s * 0.35, x + ox + s * 0.35, y + oy - s * 0.35, x + ox + s * 0.35, y + oy + s * 0.35, x + ox - s * 0.35, y + oy + s * 0.35], h, '#c9b48e', '#bfa983', T.det >= 2); }
}
function paintSub(c, it, T) { // suburbium landmark (rim): bridge, round tomb, villa, generic
  const k = T.k, x = TX(T, it.c[0]), y = TY(T, it.c[1]), rs = it.rs * k, kind = it.kind;
  if (kind === 'bridge') {
    const d = it.dir || [1, 0], len = 150 * rs, w = Math.max(1.2, 8 * rs), dx = d[0] * len / 2, dy = -d[1] * len / 2, n = [-dy / (len / 2) * w / 2, dx / (len / 2) * w / 2];
    const B = [x - dx + n[0], y - dy + n[1], x + dx + n[0], y + dy + n[1], x + dx - n[0], y + dy - n[1], x - dx - n[0], y - dy - n[1]];
    prism(c, B, Math.max(1, 9 * rs * 0.9), PAL.trav, '#cfc2a4', T.det >= 2); if (T.det >= 2) arcadeOnPrism(c, B, Math.max(1, 9 * rs * 0.9), 'rgba(60,70,60,.8)', 6, 0.7); return;
  }
  if (kind === 'temple' || kind === 'sanctuary') {
    const w = Math.max(1.6, 26 * rs), h = Math.max(1.1, 16 * rs), B = [x - w / 2, y - h / 2, x + w / 2, y - h / 2, x + w / 2, y + h / 2, x - w / 2, y + h / 2];
    if (kind === 'sanctuary') { const W2 = w * 2.2, H2 = h * 2.6; c.beginPath(); pathPoly(c, [x - W2 / 2, y - H2 / 2, x + W2 / 2, y - H2 / 2, x + W2 / 2, y + H2 / 2, x - W2 / 2, y + H2 / 2]); c.fillStyle = PAL.garden; c.fill(); }
    prism(c, B, Math.max(1.2, 12 * rs * 0.9), PAL.marble, PAL.templeRoof, T.det >= 2); return;
  }
  if (kind === 'tomb' || kind === 'mausoleum') {
    const r = Math.max(1.2, 15 * rs); const F = []; for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; F.push(x + Math.cos(a) * r, y + Math.sin(a) * r); }
    prism(c, F, Math.max(1.5, 11 * rs * 0.9), PAL.trav, PAL.gardenD, T.det >= 2); return;
  }
  const w = Math.max(2, 60 * rs), h = Math.max(1.6, 40 * rs);
  const B = [x - w / 2, y - h / 2, x + w / 2, y - h / 2, x + w / 2, y + h / 2, x - w / 2, y + h / 2];
  c.beginPath(); pathPoly(c, B); c.fillStyle = PAL.garden; c.fill();
  const t = Math.min(w, h) * 0.22, wing = (u0, v0, u1, v1) => [x + u0, y + v0, x + u1, y + v0, x + u1, y + v1, x + u0, y + v1];
  for (const q of [wing(-w / 2, -h / 2, w / 2, -h / 2 + t), wing(-w / 2, -h / 2 + t, -w / 2 + t, h / 2), wing(w / 2 - t, -h / 2 + t, w / 2, h / 2), wing(-w / 2, h / 2 - t, w / 2, h / 2)]) prism(c, q, Math.max(1, 7 * rs * 0.9), PAL.plaster[0], PAL.roofs[0], T.det >= 2);
}
function paintRimTomb(c, it, T) {
  const k = T.k, x = TX(T, it.c[0]), y = TY(T, it.c[1]), s = Math.max(0.9, it.w * it.rs * k / 2), h = Math.max(1, it.h * it.rs * 0.9 * k);
  if (it.round) { const F = []; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; F.push(x + Math.cos(a) * s, y + Math.sin(a) * s * 0.9); } prism(c, F, h * 0.7, PAL.trav, PAL.gardenD, false); }
  else prism(c, [x - s, y - s * 0.8, x + s, y - s * 0.8, x + s, y + s * 0.8, x - s, y + s * 0.8], h, '#cdbb98', '#d8c7a4', false);
}

/* ------------------------------------------------------------------ batched painter for lots and trees */
function makeBatch() { return { sides: new Map(), tops: new Map(), courts: null, gardens: null, ridges: null, ol: null, trees: [null, null, null], treeHi: null, cyp: null, trunks: null, n: 0 }; }
function bAdd(m, col) { let p = m.get(col); if (!p) { p = new Path2D(); m.set(col, p); } return p; }
function batchLot(Bt, l, T) {
  const k = T.k, q = l.q, z = l.z0 * k, h = l.h * k, det = T.det;
  const B = [(q[0] - T.x0) * k, (T.y1 - q[1]) * k - z, (q[2] - T.x0) * k, (T.y1 - q[3]) * k - z, (q[4] - T.x0) * k, (T.y1 - q[5]) * k - z, (q[6] - T.x0) * k, (T.y1 - q[7]) * k - z];
  let A2 = 0; for (let i = 0; i < 4; i++) { const j = (i + 1) & 3; A2 += B[2 * i] * B[2 * j + 1] - B[2 * j] * B[2 * i + 1]; } const sg = A2 >= 0 ? 1 : -1;
  // v7 polish: no salt-and-pepper: a lot under ~1.2 css px² (≈ 2 device px across) is not drawn at all
  if (Math.abs(A2) < 2.4 && h < 2) return;
  if (h > 0.3) for (let i = 0; i < 4; i++) {
    const j = (i + 1) & 3, ax = B[2 * i], ay = B[2 * i + 1], bx = B[2 * j], by = B[2 * j + 1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); if (L < 1e-6) continue;
    const nx = sg * dy / L, ny = -sg * dx / L; if (ny < 0.015) continue;
    const p = bAdd(Bt.sides, shadesOf(l.wall)[clamp(Math.round((nx + 1) * 2), 0, 4)]);
    p.moveTo(ax, ay); p.lineTo(bx, by); p.lineTo(bx, by - h); p.lineTo(ax, ay - h); p.closePath();
    if (det >= 4) { Bt.ol ||= new Path2D(); Bt.ol.moveTo(ax, ay); Bt.ol.lineTo(bx, by); }
  }
  const Tp = [B[0], B[1] - h, B[2], B[3] - h, B[4], B[5] - h, B[6], B[7] - h];
  const p = bAdd(Bt.tops, l.top); pathPoly(p, Tp);
  if (det >= 1) { Bt.ol ||= new Path2D(); pathPoly(Bt.ol, Tp); }
  const area = Math.abs(A2) / 2;
  if (det >= 2 && (l.roof === 'court' || l.roof === 'peri') && area > 30) {
    const s = l.roof === 'peri' ? 0.5 : 0.32, In = inset(Tp, s);
    if (l.roof === 'peri' && det >= 3) { Bt.gardens ||= new Path2D(); pathPoly(Bt.gardens, In); } else { Bt.courts ||= new Path2D(); pathPoly(Bt.courts, In); }
  } else if (det >= 4 && l.roof !== 'flat' && area > 14) {
    const e1 = Math.hypot(Tp[2] - Tp[0], Tp[3] - Tp[1]), e2 = Math.hypot(Tp[4] - Tp[2], Tp[5] - Tp[3]);
    let a, b; if (e1 >= e2) { a = [(Tp[0] + Tp[6]) / 2, (Tp[1] + Tp[7]) / 2]; b = [(Tp[2] + Tp[4]) / 2, (Tp[3] + Tp[5]) / 2]; } else { a = [(Tp[0] + Tp[2]) / 2, (Tp[1] + Tp[3]) / 2]; b = [(Tp[4] + Tp[6]) / 2, (Tp[5] + Tp[7]) / 2]; }
    const kk = 0.22; Bt.ridges ||= new Path2D(); Bt.ridges.moveTo(a[0] + (b[0] - a[0]) * kk, a[1] + (b[1] - a[1]) * kk); Bt.ridges.lineTo(b[0] - (b[0] - a[0]) * kk, b[1] - (b[1] - a[1]) * kk);
  }
  Bt.n++;
}
function batchTree(Bt, t, T) {
  if (t.r * T.k < 1.1) return;
  const k = T.k, x = TX(T, t.x), y = TY(T, t.y, t.z0), r = t.r * k, h = t.h * k;
  if (t.kind === 'cypress') { Bt.cyp ||= new Path2D(); Bt.cyp.moveTo(x + r, y - h * 0.5); Bt.cyp.ellipse(x, y - h * 0.5, r, Math.max(r * 1.6, h * 0.5), 0, 0, Math.PI * 2); Bt.n++; return; }
  const cy = y - Math.min(h * 0.6, r * 1.2);
  if (h > 2.5) { Bt.trunks ||= new Path2D(); Bt.trunks.moveTo(x, y); Bt.trunks.lineTo(x, cy); }
  const p = Bt.trees[t.col % 2] || (Bt.trees[t.col % 2] = new Path2D()); p.moveTo(x + r, cy); p.ellipse(x, cy, r, r * 0.82, 0, 0, Math.PI * 2);
  if (r > 1.6) { Bt.treeHi ||= new Path2D(); Bt.treeHi.moveTo(x - r * 0.2 + r * 0.5, cy - r * 0.25); Bt.treeHi.ellipse(x - r * 0.2, cy - r * 0.25, r * 0.5, r * 0.38, 0, 0, Math.PI * 2); }
  Bt.n++;
}
function flush(c, Bt, T) {
  if (!Bt.n) return;
  for (const [col, p] of Bt.sides) { c.fillStyle = col; c.fill(p); }
  for (const [col, p] of Bt.tops) { c.fillStyle = col; c.fill(p); }
  if (Bt.ol) { c.strokeStyle = PAL.ol; c.lineWidth = T.det >= 3 ? 0.45 : 0.35; c.stroke(Bt.ol); }
  if (Bt.courts) { c.fillStyle = 'rgba(128,98,66,.5)'; c.fill(Bt.courts); }
  if (Bt.gardens) { c.fillStyle = PAL.gardenD; c.fill(Bt.gardens); }
  if (Bt.ridges) { c.strokeStyle = 'rgba(110,50,28,.45)'; c.lineWidth = 0.5; c.stroke(Bt.ridges); }
  if (Bt.trunks) { c.strokeStyle = '#5a4630'; c.lineWidth = 0.7; c.stroke(Bt.trunks); }
  if (Bt.trees[0]) { c.fillStyle = PAL.trees[0]; c.fill(Bt.trees[0]); }
  if (Bt.trees[1]) { c.fillStyle = PAL.trees[1]; c.fill(Bt.trees[1]); }
  if (Bt.cyp) { c.fillStyle = PAL.cypress; c.fill(Bt.cyp); }
  if (Bt.treeHi) { c.fillStyle = 'rgba(125,154,82,.75)'; c.fill(Bt.treeHi); }
  Bt.sides.clear(); Bt.tops.clear(); Bt.courts = Bt.gardens = Bt.ridges = Bt.ol = Bt.trunks = Bt.treeHi = Bt.cyp = null; Bt.trees = [null, null, null]; Bt.n = 0;
}

/* ------------------------------------------------------------------ scene painter (one sub-tile / blot / dev canvas) */
function paintScene(c, T, w, h) {
  const k = T.k, det = T.det;
  const wx0 = T.x0, wx1 = T.x0 + w / k, wy0 = T.y1 - h / k, wy1 = T.y1;
  c.save();
  // flower clip
  c.beginPath(); pathPoly(c, toTileF(T, FLOWER.flat())); c.clip();
  // 1. ground: plaster-earth, feathered toward the flower edge (terrain shows through the outer half of the petals)
  const cx = TX(T, C[0]), cy = TY(T, C[1]);
  const gr = c.createRadialGradient(cx, cy, 0.76 * SPC * k, cx, cy, 1.18 * SPC * k);
  gr.addColorStop(0, 'rgba(192,168,130,1)'); gr.addColorStop(0.3, 'rgba(190,170,130,.62)'); gr.addColorStop(0.65, 'rgba(184,172,128,.2)'); gr.addColorStop(1, 'rgba(184,172,128,0)');
  c.fillStyle = gr; c.fillRect(0, 0, w, h);
  // rim roads (dirt/basalt ribbons beyond the urbs)
  if (det >= 1) for (const r of SC.ground.roads) strokeLine(c, toTileF(T, r.F), Math.max(0.6, r.w * 2.4 * k), 'rgba(150,132,104,.75)');
  // 2. green ground of the open quarters (Campus Martius north, gardens, villas) and horti patches (trees come later)
  if (det >= 1) for (const z of SC.zones) {
    const col = ZONE_GREEN[z.kind]; if (!col) continue;
    const p = fish(z.c[0], z.c[1]), x = TX(T, p[0]), y = TY(T, p[1]), r = z.r * 1.35 * lsOf(Math.hypot(z.c[0], z.c[1])) * k;
    if (x + r < 0 || x - r > w || y + r < 0 || y - r > h) continue;
    const g2 = c.createRadialGradient(x, y, r * 0.2, x, y, r); g2.addColorStop(0, col + '.6)'); g2.addColorStop(1, col + '0)');
    c.fillStyle = g2; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  }
  for (const F of SC.ground.gardens) { c.beginPath(); pathPoly(c, toTileF(T, F)); c.fillStyle = 12 * P.M * k >= 1.1 ? PAL.grass : PAL.gardenD; c.fill(); }
  // 3. Tiber, island
  for (const r of SC.ground.rivers) {
    const F = toTileF(T, r.F);
    strokeVar(c, r, T, 1.18, PAL.waterD); strokeVar(c, r, T, 1.0, PAL.water);
    if (det >= 3) strokeVar(c, r, T, 0.25, 'rgba(160,195,180,.35)');
    void F;
  }
  if (SC.ground.island) {
    const F = toTileF(T, SC.ground.island.F);
    if (det >= 2) prism(c, F, Math.max(0.6, 4 * P.M * 0.9 * k), PAL.trav, PAL.ground, det >= 2); else fillPoly(c, F, PAL.ground);
    if (det >= 3) islandShip(c, F);
  }
  // 4. streets (basalt ribbons)
  if (det >= 1) for (const s of SC.ground.streets) { if (s.canal) { strokeLine(c, toTileF(T, s.F), Math.max(0.6, s.w * P.M * k), PAL.water); continue; } strokeLine(c, toTileF(T, s.F), Math.max(0.6, s.w * P.M * k * 1.1), det >= 2 ? PAL.basalt : PAL.street); }
  // 5. hills (terraced plinths, lit from the NW)
  if (det >= 1) for (const hl of SC.hills) {
    if (hl.bb[2] < wx0 || hl.bb[0] > wx1 || hl.bb[3] < wy0 - 600 || hl.bb[1] > wy1 + 600) continue;
    let zPrev = 0, lv = 0;
    for (const t of hl.terr) {
      const F = toTileF(T, t.F), z1 = t.z * k, step = Math.max(0.8, (z1 - zPrev * k) / 5);
      c.fillStyle = HILL_SIDE[lv]; for (let z = zPrev * k; z < z1; z += step) { c.beginPath(); pathPoly(c, liftF(F, z)); c.fill(); }
      fillPoly(c, liftF(F, z1), HILL_TOP[lv]);
      zPrev = t.z; lv++;
    }
  }
  // 6. depth items: lots (merged by level), trees, monuments, arcades, walls, rim
  const gG = groupFor(k, det), fab = fabricFor(gG);
  const mY = Math.max(900, 0), xq0 = wx0 - 700, xq1 = wx1 + 300, yq0 = wy0 - 2000, yq1 = wy1 + mY;
  let list = query(fab.grid, fab.items, xq0, yq0, xq1, yq1).concat(query(SC.grid, SC.items, xq0, yq0, xq1, yq1).filter(it => det >= it.minDet && (it.t !== 2 || det > 0 || it.X.rank === 0)));
  // R0–R3: the hero monuments are drawn last, magnified to a legible minimum (MODELED emphasis; true size from R4)
  let heroes = null;
  if (det <= 3) { heroes = query(SC.grid, SC.items, wx0 - 3200, wy0 - 3200, wx1 + 3200, wy1 + 3200).filter(it => it.t === 2 && it.X.rank === 0); list = list.filter(it => !(it.t === 2 && it.X.rank === 0)); } // wide margin: a magnified hero may spill into this sub-tile
  list.sort((a, b) => b.y - a.y);
  // shadows: chunked fills with 'darken' against an opaque shadow tone, so overlaps never double-darken (a single huge
  // overlapping path is ~5× slower to rasterise); over water the river stays as is
  let sh = new Path2D(), ns = 0; const gco = c.globalCompositeOperation; c.globalCompositeOperation = 'darken'; c.fillStyle = PAL.shadowTone;
  for (const it of list) { if (shadowOf(sh, it, T)) ns++; if (ns >= 250) { c.fill(sh); sh = new Path2D(); ns = 0; } }
  if (ns) c.fill(sh); c.globalCompositeOperation = gco;
  const Bt = makeBatch(); let bandY = -Infinity;
  for (const it of list) {
    const sy = (T.y1 - it.y) * k;
    if (it.t === 0 || it.t === 1) {
      if (sy > bandY + 10) { flush(c, Bt, T); bandY = sy; }
      if (it.t === 0) batchLot(Bt, it, T); else batchTree(Bt, it, T);
      continue;
    }
    flush(c, Bt, T); bandY = sy;
    try {
      if (it.t === 2) paintMon(c, it.X, T);
      else if (it.t === 3) paintArc(c, it, T, false);
      else if (it.t === 4) paintArc(c, it, T, true);
      else if (it.t === 5) paintGate(c, it, T);
      else if (it.t === 6) paintSub(c, it, T);
      else if (it.t === 7) paintRimTomb(c, it, T);
    } catch (e) { warnOnce('paint' + it.t, e); }
  }
  flush(c, Bt, T);
  if (heroes && heroes.length) {
    heroes.sort((a, b) => b.y - a.y);
    const minPx = det === 0 ? 9 : det === 1 ? 15 : det === 2 ? 22 : 26;
    for (const it of heroes) {
      const X = it.X, g0 = X.g, s = clamp(minPx / (2 * Math.max(g0.A, g0.B, g0.Rc || 0) * k), 1, 3);
      if (s > 1) X.g = { ...g0, A: g0.A * s, B: g0.B * s, H: g0.H * Math.sqrt(s), Rc: g0.Rc && g0.Rc * s, Dc: g0.Dc && g0.Dc * s };
      try {
        const sh2 = new Path2D(); if (shadowOf(sh2, it, T)) { const gco2 = c.globalCompositeOperation; c.globalCompositeOperation = 'darken'; c.fillStyle = PAL.shadowTone; c.fill(sh2); c.globalCompositeOperation = gco2; }
        paintMon(c, X, T);
      } catch (e) { warnOnce('hero', e); }
      X.g = g0;
    }
  }
  c.restore();
}
const warned = new Set();
function warnOnce(k, e) { if (warned.has(k)) return; warned.add(k); console.warn('[rome] paint', k, e); }
function strokeLine(c, F, lw, col) { if (F.length < 4) return; c.beginPath(); pathPoly(c, F, false); c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = lw; c.strokeStyle = col; c.stroke(); }
function strokeVar(c, r, T, f, col) { // river: width follows the local fisheye scale
  const F = r.F, k = T.k; c.strokeStyle = col; c.lineCap = 'round'; c.lineJoin = 'round';
  for (let i = 0; i + 3 < F.length; i += 2) {
    const ri = r.real[i >> 1], rr = Math.hypot(ri[0], ri[1]), w = Math.max(0.9, r.w * lsOf(rr) * k * f * (rr > P.r0 ? 1.6 : 1));
    c.beginPath(); c.moveTo(TX(T, F[i]), TY(T, F[i + 1])); c.lineTo(TX(T, F[i + 2]), TY(T, F[i + 3])); c.lineWidth = w; c.stroke();
  }
}
function islandShip(c, F) { // travertine prow at the downstream (SE) end: a pale outline + obelisk "mast"
  let maxI = 0; for (let i = 0; i < F.length; i += 2) if (F[i] - F[i + 1] * 0.3 > F[maxI] - F[maxI + 1] * 0.3) maxI = i;
  c.strokeStyle = 'rgba(245,238,222,.9)'; c.lineWidth = 0.8; c.beginPath(); pathPoly(c, F); c.stroke();
  let sx = 0, sy = 0; for (let i = 0; i < F.length; i += 2) { sx += F[i]; sy += F[i + 1]; } sx /= F.length / 2; sy /= F.length / 2;
  obeliskAt(c, sx, sy, 1.1, 5);
}
function shadowOf(sh, it, T) {
  const k = T.k; let B = null, h = 0;
  if (it.t === 0) { const q = it.q, z = it.z0 * k; h = it.h * k; if (h < 0.6) return false; B = [(q[0] - T.x0) * k, (T.y1 - q[1]) * k - z, (q[2] - T.x0) * k, (T.y1 - q[3]) * k - z, (q[4] - T.x0) * k, (T.y1 - q[5]) * k - z, (q[6] - T.x0) * k, (T.y1 - q[7]) * k - z]; }
  else if (it.t === 1) { if (it.r * k < 1.1) return false; const x = TX(T, it.x), y = TY(T, it.y, it.z0), r = it.r * k; h = it.h * k; sh.moveTo(x + r + h * 0.5, y + h * 0.2); sh.ellipse(x + h * 0.5, y + h * 0.2, r, r * 0.7, 0, 0, Math.PI * 2); return true; }
  else if (it.t === 2) {
    const g = it.X.g; h = (it.X.kind === 'column' || it.X.kind === 'statue' || it.X.kind === 'obelisk') ? 0 : g.H * k; if (h < 0.6) return false;
    const L = frame(g, T), s = it.X.shape;
    const pts = s === 'ellipse' ? ellL(0, 0, g.A, g.B, 16) : s === 'theatre' ? ellL(0, 0, g.Rc, g.Dc, 10, 0, Math.PI, false) : s === 'circus' || s === 'stadium' ? circusOutline(g.A, g.B, g.curve, 0) : rectL(-g.A, -g.B, g.A, g.B);
    B = L.F(pts);
  }
  else if (it.t === 3 || it.t === 4) { const a = [TX(T, it.a[0]), TY(T, it.a[1], it.z0)], b = [TX(T, it.b[0]), TY(T, it.b[1], it.z0)]; h = it.h * k; if (h < 0.6) return false; const hw = Math.max(0.5, it.w * k / 2), d = norm2(b[0] - a[0], b[1] - a[1]); B = [a[0] - d[1] * hw, a[1] + d[0] * hw, b[0] - d[1] * hw, b[1] + d[0] * hw, b[0] + d[1] * hw, b[1] - d[0] * hw, a[0] + d[1] * hw, a[1] - d[0] * hw]; }
  else return false;
  const dx = h * 0.7, dy = h * 0.3;
  if (it.t === 0) { sh.moveTo(B[0] + dx, B[1] + dy); sh.lineTo(B[2] + dx, B[3] + dy); sh.lineTo(B[4] + dx, B[5] + dy); sh.lineTo(B[6] + dx, B[7] + dy); sh.closePath(); return true; }
  const F = B.slice(); for (let i = 0; i < B.length; i += 2) F.push(B[i] + dx, B[i + 1] + dy);
  const Hh = hull(F); pathPoly(sh, Hh); return true;
}

/* ------------------------------------------------------------------ blot (2.5–9 px): one cached sprite per (L, dpr) */
function blotCanvas(L, dpr) {
  // the blot is a fallback (drawn scaled to the view): its resolution is capped at 2048 device px, so a deep zoom never
  // allocates one huge canvas (≈ 8,000 px at hexPx 1400, past Safari's canvas size limit: Rome then vanished)
  while (L > 0 && Math.max(FBB[2] - FBB[0], FBB[3] - FBB[1]) * G.kOfLevel(L) * dpr > 2048) L--;
  const key = `${L}|${dpr}`; let cv = blots.get(key); if (cv) { blots.delete(key); blots.set(key, cv); return cv; }
  const kT = G.kOfLevel(L), pad = 8;
  const w = Math.ceil((FBB[2] - FBB[0]) * kT) + pad * 2, h = Math.ceil((FBB[3] - FBB[1]) * kT) + pad * 2;
  cv = mkCanvas(Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr)));
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const T = { x0: FBB[0] - pad / kT, y1: FBB[3] + pad / kT, k: kT, det: 0 };
  const hexPx = SPC * kT;
  const X = x => TX(T, x), Y = y => TY(T, y);
  c.save(); c.beginPath(); pathPoly(c, toTileF(T, FLOWER.flat())); c.clip();
  const cx = X(C[0]), cy = Y(C[1]);
  const gr = c.createRadialGradient(cx, cy, 0.55 * SPC * kT, cx, cy, 1.32 * SPC * kT);
  gr.addColorStop(0, 'rgba(222,200,160,1)'); gr.addColorStop(0.45, 'rgba(214,194,156,.75)'); gr.addColorStop(1, 'rgba(205,185,150,0)');
  c.fillStyle = gr; c.fillRect(0, 0, w, h);
  c.restore();
  // urbs mass: a warm plaster disc raised by ~1.2 px, roofs speckle
  const rU = 0.92 * SPC * kT, zU = Math.max(1, hexPx * 0.12);
  const disc = []; for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, wob = 1 + 0.07 * Math.sin(a * 3 + 1) + 0.04 * Math.sin(a * 7); disc.push(cx + Math.cos(a) * rU * wob, cy + Math.sin(a) * rU * wob * 0.96); }
  // warm terracotta-and-plaster mass (Plastico tones, QA v6: the earlier pale disc read weaker than a small town)
  prism(c, disc, zU, '#c08a62', '#d6a67c', false);
  if (hexPx >= 4) {
    const R = mulberry(7), n = Math.min(900, Math.round(rU * rU * 0.5)), sz = Math.max(0.9, hexPx * 0.035);
    for (let i = 0; i < n; i++) { const a = R() * Math.PI * 2, r = Math.sqrt(R()) * rU * 0.92, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.96 - zU, q = R(); c.fillStyle = q < 0.5 ? 'rgba(168,88,56,.62)' : q < 0.8 ? 'rgba(242,222,190,.7)' : 'rgba(110,70,40,.45)'; c.fillRect(x, y, sz, sz * 0.8); }
  }
  // Tiber S-bend (greenish), aqueduct arc (red-brown)
  for (const r of SC.ground.rivers) strokeLine(c, toTileF(T, r.F), Math.max(1, hexPx * 0.09), PAL.water);
  for (const it of SC.items) if (it.t === 3 && (it.course === 'aqua_claudia_anio_novus' || it.course === 'arcus_neroniani' || it.course === 'aqua_marcia_tepula_iulia')) strokeLine(c, [X(it.a[0]), Y(it.a[1]) - zU * 0.6, X(it.b[0]), Y(it.b[1]) - zU * 0.6], Math.max(0.8, hexPx * 0.05), PAL.aqu);
  // three hero masses: Colosseum, Circus Maximus, Capitol temple (gilded roof)
  const hero = id => SC.mons.find(m => m.id === id);
  const mass = (id, minR, hgt, col, top) => {
    const m = hero(id); if (!m) return; const g = m.g, x = X(g.cx), y = Y(g.cy) - zU, r = Math.max(minR, Math.max(g.A, g.B) * kT);
    const F = []; const n = m.shape === 'ellipse' ? 14 : 4;
    for (let i = 0; i < n; i++) { const a = n === 4 ? Math.PI / 4 + i * Math.PI / 2 : i / n * Math.PI * 2; const u = Math.cos(a) * (n === 4 ? Math.SQRT2 : 1) * Math.max(g.A * kT, minR), v = Math.sin(a) * (n === 4 ? Math.SQRT2 : 1) * Math.max(g.B * kT, minR * (m.shape === 'circus' ? 0.32 : 0.8)); F.push(x + u * g.ax - v * g.bx * -1, y - (u * g.ay + v * g.by)); }
    void r; prism(c, F, Math.max(1, hgt), col, top, false);
  };
  mass('circus_maximus', Math.max(1.6, hexPx * 0.2), hexPx * 0.05, PAL.trav, PAL.sand);
  mass('amphitheatrum_flavium', Math.max(1, hexPx * 0.09), hexPx * 0.12, PAL.trav, '#cdb791');
  mass('aedes_iovis_capitolini', Math.max(0.9, hexPx * 0.07), hexPx * 0.11, PAL.marble, PAL.gold);
  cv.ax = X(C[0]); cv.ay = Y(C[1]); cv.cssW = w; cv.cssH = h; cv.kT = kT;
  blots.set(key, cv);
  while (blots.size > 6) { const k0 = blots.keys().next().value; const o = blots.get(k0); blots.delete(k0); freeCv(o); }
  return cv;
}

/* ------------------------------------------------------------------ draw (main canvas) */
function tileKey(L, tx, ty, dpr) { return `${L}|${tx}|${ty}|${dpr}`; }
function paintTile(L, tx, ty, dpr) {
  const t0 = now(), kT = G.kOfLevel(L), TW = TS / kT;
  const cv = mkCanvas(Math.round(TS * dpr), Math.round(TS * dpr)), c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const T = { x0: tx * TW, y1: (ty + 1) * TW, k: kT, det: detOf(SPC * kT) };
  paintScene(c, T, TS, TS);
  const ms = now() - t0; cv.paintMs = ms; lastPaint.push(+ms.toFixed(1)); if (lastPaint.length > 40) lastPaint.shift();
  const e = { cv, mp: cv.width * cv.height, t: now(), L, tx, ty, dpr };
  tiles.set(tileKey(L, tx, ty, dpr), e); tileMP += e.mp; evict();
  return e;
}
function evict() {
  if (tileMP <= MP_BUDGET) return;
  const t = now();
  const arr = [...tiles.entries()].sort((a, b) => a[1].t - b[1].t);
  for (const [k2, e] of arr) { if (tileMP <= MP_BUDGET) break; if (t - e.t < KEEP_MS) continue; tiles.delete(k2); tileMP -= e.mp; freeCv(e.cv); }
}
/** Releases a canvas's backing store now (WebKit counts canvases against a global limit until they are collected). */
function freeCv(cv) { try { if (cv) { cv.width = 0; cv.height = 0; } } catch { /* detached */ } }
/** Drops every cached sub-tile (map.js calls it when the browser refuses a new 2D context). */
export function releaseMemory() { for (const e of tiles.values()) freeCv(e.cv); tiles.clear(); tileMP = 0; for (const o of blots.values()) freeCv(o); blots.clear(); }
function tileRange(view, L, marginPx = 0) {
  const kT = G.kOfLevel(L), TW = TS / kT, k = view.k, W = view.width, H = view.height;
  const vx0 = view.cx - W / 2 / k - marginPx / k, vx1 = view.cx + W / 2 / k + marginPx / k, vy0 = view.cy - H / 2 / k - marginPx / k, vy1 = view.cy + H / 2 / k + marginPx / k;
  const x0 = Math.max(vx0, FBB[0] - 200), x1 = Math.min(vx1, FBB[2] + 200), y0 = Math.max(vy0, FBB[1] - 200), y1 = Math.min(vy1, FBB[3] + 200);
  if (x0 > x1 || y0 > y1) return null;
  return { TW, tx0: Math.floor(x0 / TW), tx1: Math.floor(x1 / TW), ty0: Math.floor(y0 / TW), ty1: Math.floor(y1 / TW) };
}
function viewOf(view) { // normalise a map.js layerView (cx, cy may be missing on older views)
  if (isFinite(view.cx) && isFinite(view.cy)) return view;
  const w = view.toWorld(view.width / 2, view.height / 2); return { ...view, cx: w[0], cy: w[1] };
}
/**
 * Draws Rome into the main canvas ctx (css-px transform already set). Returns { pending, hits, labels } (screen css px).
 */
export function draw(ctx, view0, budget = {}) {
  const out = { pending: false, hits: [], labels: [] };
  if (!SC || !view0) return out;
  const view = viewOf(view0), hp = view.hexPx ?? SPC * view.k, md = lod(hp);
  if (md.mode === 'hidden') return out;
  const k = view.k, dpr = view.dpr || (G.dpr ? G.dpr() : 1);
  const [sx, sy] = view.toScreen(C[0], C[1]), rr = 1.6 * SPC * k;
  if (sx + rr < 0 || sx - rr > view.width || sy + rr < -20 || sy - rr > view.height + 20) return out;
  const L = G.levelOf(k);
  if (md.mode === 'blot' || md.alpha < 1) {
    const cv = blotCanvas(L, dpr), s = k / cv.kT;
    ctx.save(); ctx.globalAlpha *= md.mode === 'blot' ? md.alpha : 1;
    ctx.drawImage(cv, sx - cv.ax * s, sy - cv.ay * s, cv.cssW * s, cv.cssH * s); ctx.restore();
    if (md.mode === 'blot') return out;
  }
  // model sub-tiles
  const rg = tileRange(view, L); if (!rg) return out;
  const deadline = budget.deadline ?? now() + 8; let after = 0;
  ctx.save(); ctx.globalAlpha *= md.alpha;
  const tnow = now();
  for (let ty = rg.ty1; ty >= rg.ty0; ty--) for (let tx = rg.tx0; tx <= rg.tx1; tx++) {
    const key = tileKey(L, tx, ty, dpr); let e = tiles.get(key);
    if (!e) {
      const t = now();
      if (t < deadline || after < 1) { if (t >= deadline) after++; try { e = paintTile(L, tx, ty, dpr); } catch (err) { warnOnce('tile', err); e = null; } }
    }
    const x0 = tx * rg.TW, y1 = (ty + 1) * rg.TW;
    const [ax, ay] = view.toScreen(x0, y1), [bx, by] = view.toScreen(x0 + rg.TW, y1 - rg.TW);
    const l = Math.round(ax), t2 = Math.round(ay), r = Math.round(bx), b = Math.round(by);
    if (e) { e.t = tnow; tiles.delete(key); tiles.set(key, e); ctx.drawImage(e.cv, l, t2, r - l, b - t2); }
    else { out.pending = true; drawFallback(ctx, view, L, x0, y1 - rg.TW, x0 + rg.TW, y1, dpr, [l, t2, r - l, b - t2]); }
  }
  ctx.restore();
  // hits (from R1) and labels (≥ 90 px)
  if (md.detail >= 1) collectHits(view, hp, out);
  return out;
}
function drawFallback(ctx, view, L, wx0, wy0, wx1, wy1, dpr, clipR) {
  ctx.save(); ctx.beginPath(); ctx.rect(clipR[0], clipR[1], clipR[2], clipR[3]); ctx.clip();
  let done = false;
  for (const dL of [-1, 1, -2, 2, -3, 3, -4, 4, -5, -6]) {
    const L2 = L + dL; if (L2 < 0) continue;
    const kT = G.kOfLevel(L2), TW = TS / kT, i0 = Math.floor(wx0 / TW), i1 = Math.floor((wx1 - 1e-6) / TW), j0 = Math.floor(wy0 / TW), j1 = Math.floor((wy1 - 1e-6) / TW);
    const found = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const e = tiles.get(tileKey(L2, i, j, dpr)); if (e) found.push(e); }
    if (!found.length) continue;
    for (const e of found) { const [ax, ay] = view.toScreen(e.tx * TW, (e.ty + 1) * TW), [bx, by] = view.toScreen((e.tx + 1) * TW, e.ty * TW); ctx.drawImage(e.cv, ax, ay, bx - ax, by - ay); }
    done = found.length === (i1 - i0 + 1) * (j1 - j0 + 1); if (done) break;
  }
  if (!done) { const cv = blotCanvas(L, dpr), s = view.k / cv.kT, [sx, sy] = view.toScreen(C[0], C[1]); ctx.globalAlpha *= 0.85; ctx.drawImage(cv, sx - cv.ax * s, sy - cv.ay * s, cv.cssW * s, cv.cssH * s); }
  ctx.restore();
}
function collectHits(view, hp, out) {
  const k = view.k, W = view.width, H = view.height;
  for (const X of SC.mons) {
    const g = X.g; const [x, y0] = view.toScreen(g.cx, g.cy); const zpx = (g.z0 + g.H * 0.5) * k, y = y0 - zpx;
    const r = Math.max(5, Math.sqrt(g.A * g.B) * k * 0.9);
    if (x < -r || x > W + r || y < -r || y > H + r) continue;
    if (X.kind === 'horti' && hp < 60) continue;
    const m = X.m;
    out.hits.push({ x, y, r, kind: 'rome', id: X.id, obj: m, tip: () => romeTip(m) });
    if (hp >= 90) {
      // map.js draws labels in ascending prio (lower = more important), at most 10 / 18 per frame
      const prio = X.hero === 1 ? 1 : X.hero === 2 ? 3 : X.kind === 'horti' ? 7 : 5;
      if (hp < 150 && prio > 3) continue;
      out.labels.push({ text: String(X.label), x, y: y0 - (g.z0 + g.H) * k - 4, prio, mark: X.hero === 1 });
    }
  }
  if (hp >= 150) for (const h of SC.hills) { const [x, y] = view.toScreen(h.m[0], h.m[1]); if (x < 0 || x > W || y < 0 || y > H) continue; out.labels.push({ text: h.name, x, y: y - (h.terr[2].z * k) - 2, prio: 6, color: '#6b5530' }); }
  if (hp >= 150 && SC.ground.island) { const F = SC.ground.island.F; let sx = 0, sy = 0; for (let i = 0; i < F.length; i += 2) { sx += F[i]; sy += F[i + 1]; } const [x, y] = view.toScreen(sx / (F.length / 2), sy / (F.length / 2)); if (x > 0 && x < W && y > 0 && y < H) out.labels.push({ text: SC.ground.island.name || 'Insula Tiberina', x, y: y + 12, prio: 4, color: '#2f5a55' }); }
}
function romeTip(m) {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const yr = y => (isFinite(+y) ? (+y < 0 ? `${-y} BC` : `AD ${y}`) : '');
  const f = m.footprint || {};
  const parts = [`<b>${esc(m.name_la)}</b>${m.name_en ? ` (${esc(m.name_en)})` : ''}`];
  if (m.built !== null && m.built !== undefined) parts.push(`Built ${esc(yr(m.built))}${m.state_117 && m.state_117 !== 'standing' ? `, ${esc(m.state_117)} in 117` : ''}`);
  if (f.a_m) parts.push(`${Math.round(f.a_m)} × ${Math.round(f.b_m || f.a_m)} m, ${esc(m.status)}`);
  parts.push(`Magnified ×${P.M.toFixed(1)} schematic model of AD 117`);
  if (m.osm || f.poly) parts.push('Outline © OpenStreetMap contributors (ODbL), via Pleiades');
  if (m.source) parts.push(`<small>${esc(m.source)}</small>`);
  return parts.join('<br>');
}
/** Idle painting of L±1 sub-tiles around the view (at most `ms` milliseconds). */
export function prewarm(view0, ms = 4) {
  if (!SC || !view0) return 0;
  const view = viewOf(view0), hp = view.hexPx ?? SPC * view.k, md = lod(hp); if (md.mode !== 'model') return 0;
  const t0 = now(), dpr = view.dpr || (G.dpr ? G.dpr() : 1), L = G.levelOf(view.k); let n = 0;
  for (const L2 of [L, L + 1, L - 1]) { // merged fabric of the neighbouring levels first (≈5 ms each, once)
    const k2 = G.kOfLevel(L2); if (L2 >= 0 && SPC * k2 >= 9) { const gg = groupFor(k2, detOf(SPC * k2)); if (!fabricByG.has(gg)) { fabricFor(gg); if (now() - t0 > ms) return n; } }
  }
  for (const L2 of [L, L + 1, L - 1]) {
    if (L2 < 0 || detOf(SPC * G.kOfLevel(L2)) < 0) continue;
    if (SPC * G.kOfLevel(L2) < 9) continue;
    const rg = tileRange(view, L2, 128); if (!rg) continue;
    for (let ty = rg.ty1; ty >= rg.ty0; ty--) for (let tx = rg.tx0; tx <= rg.tx1; tx++) {
      if (now() - t0 > ms) return n;
      if (tiles.has(tileKey(L2, tx, ty, dpr))) continue;
      try { paintTile(L2, tx, ty, dpr); n++; } catch (e) { warnOnce('prewarm', e); return n; }
    }
  }
  return n;
}

/** Dev helper (rome dev page / tests): paint the scene at an arbitrary transform into a given 2D context. */
export function paintDebug(c, { x0, y1, k, w, h, det }) {
  if (!SC) return;
  paintScene(c, { x0, y1, k, det: det ?? detOf(SPC * k) }, w, h);
}
/** Dev helper: true flower polygon + OSM outlines (world) for alignment overlays. */
export function debugGeometry() {
  if (!SC) return null;
  return { flower: FLOWER.map(p => p.slice()), outlines: SC.mons.filter(m => m.g.outline).map(m => ({ id: m.id, F: m.g.outline.slice() })), centres: SC.mons.map(m => ({ id: m.id, x: m.g.cx, y: m.g.cy, displaced: m.displaced })), slots: SLOTS.slice() };
}
