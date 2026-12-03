// ROMACIV — hexcity.js: single-hex city art (v6, research/v6/SPEC.md §2–§7.1). Pure drawing, no data loading.
//
// Every owner city is painted as ONE tile centred on its hex: a squashed dimetric view with north up (real bearings
// kept), ground inside rho 0.96 of the hex, buildings rising into the upper part of the hex (usaciv composition, our own
// implementation from research/v6/hexcity_technique.md; no usaciv code). The tile is painted into its own canvas and
// cached by map.js (key id|L|detail|dpr); this module never touches the main canvas.
//
// Fidelity (shown by map.js tooltips, see API.md):
//  - tile position: MODELED ("schematic: centred in hex", real lon/lat in the tooltip);
//  - archetype fabric (lots, heights, roofs, trees, fields, the archetype's own civic set): MODELED;
//  - features of hexcities.json: their own status / pos_status / placement (A's data), drawn here schematically;
//  - set-pieces (setpieces.json): attested existence, schematic outline (TA.buildSetpiece), unchanged content.
//
// Units: hex-local ground units, origin = hex centre, 1 unit = R (circumradius), +u east, +v north (SPEC §2.2).
// Projection (SPEC §2.3): sx = u·S·Rpx ; sy = (G0 − Q·v·S)·Rpx − z·Rpx·E, where E is a small zoom-dependent height
// exaggeration (1 at Rpx ≥ 60, up to 2.3 at mini zoom) so that low Roman towns still read as 3D clusters.

import * as SP from './sprites.js';
import * as TA from './townart.js';

export const Q = 0.62, S = 0.94, G0 = 0.10, SQ3 = Math.sqrt(3);
const TAU = Math.PI * 2, D2R = Math.PI / 180, COS30 = 0.8660254;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => SP.mix(a, b, clamp(t, 0, 1));
const lt = (c, t) => SP.mix(c, '#fff8ea', t);
const dk = (c, t) => SP.mix(c, '#1c1008', t);
const SHADOW = 'rgba(46,30,14,.28)';
const COURT = '#b3a27e';
const OUTLINE = 'rgba(46,28,16,.5)';
const WARNED = new Set();
const warnOnce = (k, ...a) => { if (WARNED.has(k)) return; WARNED.add(k); console.warn('[hexcity]', ...a); };

/* ================================================================== palettes (technique note §3; B owns the table) */
export const PALETTES = {
  italic: {
    ground: '#d6c194', ground2: '#cdb483', street: '#6f6558', pave: '#e4d8bc', forum: '#ece3cc', kerb: '#f3ecd9',
    garden: '#8fae56', garden2: '#5f8a3a', field: ['#c9b46a', '#a9b45e', '#d4bf7a', '#9aa95a'],
    walls: ['#e9cf9f', '#e3b77d', '#dca06a', '#ead8b4'], brick: '#b9704a', brickShare: 0.3,
    roof: '#b8562f', roof2: '#c8693e', flat: '#d6c29c', roofKind: 'hip', stone: '#d9c494', marble: '#f2ece0',
    templeRoof: '#c9805a', tree: 'pine', water: '#4f8fb8',
  },
  greek: {
    ground: '#d9c79c', ground2: '#cfbb8c', street: '#a8946e', pave: '#e6dcc4', forum: '#efe7d3', kerb: '#f6f0e0',
    garden: '#9bb060', garden2: '#6b8a40', field: ['#cdb874', '#b5b064', '#d9c487', '#a3a15c'],
    walls: ['#f1e9d6', '#e8dcc2', '#f5efe0', '#ded0b2'], brick: '#c98f6a', brickShare: 0.05,
    roof: '#c9805a', roof2: '#b9714c', flat: '#e2d6bc', roofKind: 'gable', stone: '#e0cfa6', marble: '#f6f1e6',
    templeRoof: '#c9805a', tree: 'olive', water: '#3f8fb6',
  },
  arid: {
    ground: '#dcc79c', ground2: '#d2b98a', street: '#b39d74', pave: '#e6d6b4', forum: '#efe3c6', kerb: '#f5ecd6',
    garden: '#93a85a', garden2: '#6a8a3e', field: ['#cdb478', '#a7a85e', '#d6c08a', '#8f9c56'],
    walls: ['#d9b98a', '#cfa874', '#e2c69a', '#c49a66'], brick: '#c08a5e', brickShare: 0.05,
    roof: '#d6c29c', roof2: '#cbb48a', flat: '#d6c29c', roofKind: 'flat', stone: '#dcc49a', marble: '#f2ece0',
    templeRoof: '#c9905e', tree: 'palm', water: '#4a8db4',
  },
  egypt: {
    ground: '#d8c49a', ground2: '#cdb586', street: '#b8a47c', pave: '#e3d2ae', forum: '#ecdfc0', kerb: '#f2e8d0',
    garden: '#7f9e48', garden2: '#56793a', field: ['#a9b45a', '#8ea24e', '#c3b66a', '#7c9a4a'],
    walls: ['#b89a72', '#c7a77c', '#bfa07a', '#efe7d4'], brick: '#a98866', brickShare: 0.0,
    roof: '#cdb48a', roof2: '#c2a87c', flat: '#cdb48a', roofKind: 'flat', stone: '#dcbb84', marble: '#efe7d4',
    templeRoof: '#dcbb84', tree: 'palm', water: '#4a8fae',
  },
  north: {
    ground: '#c4bd8e', ground2: '#b5b07e', street: '#a8946e', pave: '#d8cdae', forum: '#e6ddc4', kerb: '#efe7d2',
    garden: '#86a650', garden2: '#557a34', field: ['#b9b470', '#9aae5e', '#c8bd80', '#86a058'],
    walls: ['#d9c7a0', '#c9b48c', '#bfb39a', '#e6d8b8'], brick: '#a8694a', brickShare: 0.05, beams: '#6b4a2f',
    roof: '#9c5a3c', roof2: '#8a7a5a', flat: '#c2b08c', roofKind: 'gable', stone: '#cfc0a0', marble: '#ece6d8',
    templeRoof: '#a8603e', tree: 'round', water: '#4f88a8',
  },
  marble: {
    ground: '#ddd0ae', ground2: '#d2c39e', street: '#a8946e', pave: '#ece3cc', forum: '#f2ebd8', kerb: '#f8f3e6',
    garden: '#93ae5a', garden2: '#62893e', field: ['#cdb874', '#b5b064', '#d9c487', '#a3a15c'],
    walls: ['#f2ece0', '#ebe3d2', '#f6f1e6', '#e4dac6'], brick: '#c98f6a', brickShare: 0.0,
    roof: '#c9805a', roof2: '#e7e1d4', flat: '#e7e1d4', roofKind: 'hip', stone: '#e8dcc0', marble: '#f6f1e6',
    templeRoof: '#c9805a', tree: 'olive', water: '#3f8fb6',
  },
  military: {
    ground: '#c4b88f', ground2: '#b8ab82', street: '#9b8d70', pave: '#d6cbac', forum: '#e2d8bc', kerb: '#ece4cc',
    garden: '#86a04e', garden2: '#5a7a36', field: ['#b9b06c', '#98a85a', '#c6b87c', '#88985a'],
    walls: ['#cfc2a2', '#d8c8a0', '#c8bb9a', '#d4c6a6'], brick: '#b07050', brickShare: 0.0, beams: '#6b4a2f',
    roof: '#a85a38', roof2: '#9a5236', flat: '#c8b892', roofKind: 'gable', stone: '#cfc2a2', marble: '#ece6d8',
    templeRoof: '#a85a38', tree: 'round', water: '#4f88a8',
  },
  plastico: {
    ground: '#e2d3b0', ground2: '#d8c7a0', street: '#8c7f6a', pave: '#e8dcc0', forum: '#f0e6d0', kerb: '#f6efe0',
    garden: '#557a3a', garden2: '#3f5a2e', field: ['#c9b46a', '#a9b45e', '#d4bf7a', '#9aa95a'],
    walls: ['#e9d9b8', '#e2cda4', '#d9c194', '#eddcb9'], brick: '#b5714e', brickShare: 0.25,
    roof: '#c08a66', roof2: '#b97a55', flat: '#d9c194', roofKind: 'hip', stone: '#e8dcc0', marble: '#f2ede2',
    templeRoof: '#c08a66', tree: 'pine', water: '#6f8f84',
  },
};
const RUIN_GROUND = '#a9a49a';

/* ================================================================== archetypes (SPEC §4.3) */
// lots: [[cMin, type, weight], ...] chosen top-down by centrality c; civic: the archetype's own MODELED civic set (only
// added when hexcities.json has no feature of that prim); silhouette: what must read at mid zoom.
export const ARCHETYPES = {
  road_vicus: {
    label: 'ROAD STATION', palette: 'italic', roof: 'hip', plan: 'strip', ext: 0.42, pitch: 1.25, ragged: 0.55, fringe: 0.5, trees: 0.35, fields: 0.9,
    lotTypes: [[0.0, 'house', 1]], civic: ['mansio'], silhouette: '6–12 houses along one road, a mansio courtyard, field strips',
  },
  castrum_canabae: {
    label: 'LEGION BASE', palette: 'military', roof: 'gable', plan: 'castrum', ext: 0.8, pitch: 1.0, ragged: 0.35, fringe: 0.3, trees: 0.15, fields: 0.5,
    lotTypes: [[0.0, 'timber', 1]], civic: ['camp'], silhouette: 'playing-card camp, 4 gates, rows of red barrack roofs, principia; canabae strip',
  },
  nile_town: {
    label: 'NILE TOWN', palette: 'egypt', roof: 'flat', plan: 'organic', ext: 0.78, pitch: 0.8, ragged: 0.25, fringe: 0.55, trees: 0.6, fields: 0.6,
    lotTypes: [[0.0, 'flat', 1]], civic: ['pylon', 'sacred_lake', 'dovecotes', 'quay'], silhouette: 'dense mudbrick cubes, a sandstone pylon temple with a sacred lake, palms, Nile quay, dovecotes',
  },
  mining_town: {
    label: 'MINING TOWN', palette: 'north', roof: 'gable', plan: 'organic', ext: 0.62, pitch: 1.1, ragged: 0.45, fringe: 0.3, trees: 0.2, fields: 0.0,
    lotTypes: [[0.55, 'house', 1], [0.0, 'workshop', 1]], civic: ['slag', 'adits'], silhouette: 'dark slag heaps, dark-roofed workshop sheds, adit scars on the slope',
  },
  sanctuary_town: {
    label: 'SANCTUARY', palette: 'marble', roof: 'hip', plan: 'organic', ext: 0.7, pitch: 1.05, ragged: 0.4, fringe: 0.45, trees: 0.5, fields: 0.2,
    lotTypes: [[0.0, 'house', 1]], civic: ['temenos'], silhouette: 'large marble temenos with one big temple, altar and stoa; few houses',
  },
  island_port: {
    label: 'ISLAND PORT', palette: 'greek', roof: 'flat', plan: 'organic', ext: 0.72, pitch: 0.85, ragged: 0.3, fringe: 0.3, trees: 0.25, fields: 0.2,
    lotTypes: [[0.0, 'cube', 1]], civic: ['cone', 'harbour', 'temple_top'], silhouette: 'white cubes climbing a cone, harbour mole with a small lighthouse, temple on top',
  },
  syrian_colonnade: {
    label: 'CARAVAN TOWN', palette: 'arid', roof: 'flat', plan: 'strip', ext: 0.78, pitch: 0.9, ragged: 0.25, fringe: 0.35, trees: 0.3, fields: 0.3,
    lotTypes: [[0.0, 'flat', 1]], civic: ['colonnade', 'temenos_sq'], silhouette: 'one bright colonnaded axis across the hex, square temple temenos, flat stone roofs',
  },
  african_colony: {
    label: 'AFRICAN COLONY', palette: 'arid', roof: 'flat', plan: 'orth', ext: 0.74, pitch: 0.9, ragged: 0.15, fringe: 0.25, trees: 0.25, fields: 0.0, olives: 1,
    lotTypes: [[0.0, 'court', 1]], civic: ['forum', 'capitol', 'cisterns'], silhouette: 'crisp white/ochre grid of flat roofs with courtyard holes, capitol on the forum, cisterns, olive groves',
  },
  ionian_grid_port: {
    label: 'IONIAN PORT', palette: 'greek', roof: 'gable', plan: 'hippo', ext: 0.8, pitch: 0.85, ragged: 0.15, fringe: 0.3, trees: 0.25, fields: 0.2,
    lotTypes: [[0.62, 'insula', 1], [0.0, 'house', 1]], civic: ['agora', 'stoa_quay', 'theatre_sea', 'harbour'], silhouette: 'Hippodamian grid against a blue bay, marble stoa on the quay, theatre facing the sea',
  },
  greek_hill_polis: {
    label: 'GREEK POLIS', palette: 'greek', roof: 'gable', plan: 'organic', ext: 0.74, pitch: 0.95, ragged: 0.35, fringe: 0.4, trees: 0.4, fields: 0.3,
    lotTypes: [[0.0, 'house', 1]], civic: ['acropolis', 'theatre_slope', 'agora'], silhouette: 'acropolis knoll with a white temple, theatre cut into the slope, houses stepping downhill',
  },
  gallic_civitas: {
    label: 'CIVITAS', palette: 'north', roof: 'gable', plan: 'loose', ext: 0.76, pitch: 1.05, ragged: 0.4, fringe: 0.55, trees: 0.55, fields: 0.7,
    lotTypes: [[0.5, 'timber', 3], [0.0, 'garden', 1]], civic: ['forum', 'fanum', 'theatre_amph'], silhouette: 'open loose grid, no walls, square Romano-Celtic temple with ambulatory, theatre-amphitheatre, much green',
  },
  hispanic_oppidum: {
    label: 'OPPIDUM', palette: 'italic', roof: 'hip', plan: 'organic', ext: 0.6, pitch: 0.95, ragged: 0.1, fringe: 0.25, trees: 0.2, fields: 1, granite: 1,
    lotTypes: [[0.0, 'house', 1]], civic: ['plinth', 'ringwall', 'forum_terrace'], silhouette: 'walled hilltop disc, forum terrace, granite and brick, yellow fields around',
  },
  river_crossing: {
    label: 'BRIDGE TOWN', palette: 'italic', roof: 'hip', plan: 'orth', ext: 0.74, pitch: 0.95, ragged: 0.3, fringe: 0.35, trees: 0.3, fields: 0.4,
    lotTypes: [[0.6, 'insula', 1], [0.0, 'house', 2]], civic: ['river', 'bridge', 'quays', 'forum'], silhouette: 'river band splitting the town, a prominent bridge, quays, two unequal halves',
  },
  harbour_town: {
    label: 'PORT TOWN', palette: 'italic', roof: 'hip', plan: 'orth', ext: 0.76, pitch: 0.9, ragged: 0.2, fringe: 0.25, trees: 0.2, fields: 0.2,
    lotTypes: [[0.6, 'insula', 1], [0.0, 'house', 1]], civic: ['harbour', 'horrea', 'forum'], silhouette: 'mole arms, rows of horrea, quay band, moored ships',
  },
  italic_hilltown: {
    label: 'HILL TOWN', palette: 'italic', roof: 'hip', plan: 'organic', ext: 0.66, pitch: 0.95, ragged: 0.3, fringe: 0.4, trees: 0.4, fields: 0.6,
    lotTypes: [[0.55, 'house', 2], [0.0, 'domus', 1]], civic: ['terraces', 'forum_terrace', 'temple_top', 'polywall'], silhouette: 'organic terraces on a slope, polygonal walls, forum terrace, temple on the top',
  },
  italic_colonia: {
    label: 'COLONIA', palette: 'italic', roof: 'hip', plan: 'orth', ext: 0.76, pitch: 0.9, ragged: 0.15, fringe: 0.3, trees: 0.3, fields: 0.5,
    lotTypes: [[0.62, 'insula', 1], [0.25, 'domus', 1], [0.0, 'house', 1]], civic: ['forum', 'temple_forum'], silhouette: 'crisp square grid at the via angle, forum at the crossing with a white temple, wall ring with gates',
  },
};
const ARCH_IDS = Object.keys(ARCHETYPES);
const PALETTE_ARCH = { italic: 'italic_colonia', greek: 'ionian_grid_port', arid: 'african_colony', egypt: 'nile_town', north: 'gallic_civitas', marble: 'italic_colonia', military: 'castrum_canabae', plastico: 'italic_colonia' };

// class → reference lot pitch (SPEC §4.4), default extent, ragged edge. v7: classes by POPULATION (usaciv CITY_CLASSES,
// SPEC_ADDENDUM §3): vicus = village (hamlet art, < 12 000), oppidum = town 0.66, urbs = city 0.80, metropolis 0.90,
// caput = megalopolis 0.96; ragged = usaciv's share of outer blocks left out.
const CLS = {
  vicus: { p: 0.14, ext: 0.42, ragged: 0.4, rank: 0 },
  oppidum: { p: 0.105, ext: 0.66, ragged: 0.4, rank: 1 },
  urbs: { p: 0.085, ext: 0.80, ragged: 0.32, rank: 2 },
  metropolis: { p: 0.07, ext: 0.90, ragged: 0.25, rank: 3 },
  caput: { p: 0.058, ext: 0.96, ragged: 0.12, rank: 4 },
};
function clsOf(rec) {
  if (rec && CLS[rec.cls]) return rec.cls;
  return cityClass(popOf(rec)).key;
}
const ST = 0.017; // one storey in R units (exaggerated: true scale would be invisible)

/* ================================================================== geometry */
/** Hex distance (SPEC §2.2): 1 on the hex edge, vertices at (0, ±1). */
export function rho(u, v) { const a = Math.abs(u); return Math.max(a, 0.5 * a + COS30 * Math.abs(v)) / COS30; }
/** Screen offset (css px) from the hex centre of a ground point at height z (R units) — SPEC §2.3, no exaggeration. */
export function toTile(u, v, z, Rpx) { return [u * S * Rpx, (G0 - Q * v * S) * Rpx - (z || 0) * Rpx]; }
const rhoScr = (x, y) => rho(x, y); // screen-space rho of an offset already divided by Rpx
function heightGain(Rs) { return clamp(1 + 1.3 * (1 - (Rs - 8) / 52), 1, 2.3); }
function mkProj(ax, ay, Rs) {
  const K = S * Rs, KQ = Q * K, g0 = ay + G0 * Rs, ZR = Rs * heightGain(Rs);
  return { ax, ay, Rs, K, KQ, ZR, g0, x: u => ax + u * K, y: (v, z = 0) => g0 - v * KQ - z * ZR, p: (u, v, z = 0) => [ax + u * K, g0 - v * KQ - z * ZR] };
}
const rot2 = (u, v, a) => { const c = Math.cos(a), s = Math.sin(a); return [u * c - v * s, u * s + v * c]; };
function rectPoly(cu, cv, w, h, a) { const hw = w / 2, hh = h / 2; return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => { const [p, q] = rot2(x, y, a); return [cu + p, cv + q]; }); }
function ellPoly(cu, cv, rx, ry, a = 0, n = 32, a0 = 0, a1 = TAU) { const out = []; const ca = Math.cos(a), sa = Math.sin(a); const full = Math.abs(a1 - a0 - TAU) < 1e-6; const m = full ? n : n + 1; for (let k = 0; k < m; k++) { const t = a0 + (a1 - a0) * k / n, x = Math.cos(t) * rx, y = Math.sin(t) * ry; out.push([cu + x * ca - y * sa, cv + x * sa + y * ca]); } return out; }
function stadiumPoly(cu, cv, len, wid, a, n = 10, oneEnd = false) {
  const r = wid / 2, hl = Math.max(0, len / 2 - r), pts = [];
  for (let k = 0; k <= n; k++) { const t = -Math.PI / 2 + Math.PI * k / n; pts.push([hl + Math.cos(t) * r, Math.sin(t) * r]); }
  if (oneEnd) { pts.push([-len / 2, r], [-len / 2, -r]); } else for (let k = 0; k <= n; k++) { const t = Math.PI / 2 + Math.PI * k / n; pts.push([-hl + Math.cos(t) * r, Math.sin(t) * r]); }
  return pts.map(([x, y]) => { const [p, q] = rot2(x, y, a); return [cu + p, cv + q]; });
}
function pip(x, y, P) { return TA.pointInPoly(x, y, P); }
function distLine(x, y, L) { return TA.distToLine(x, y, L); }
function lineLen(L) { let s = 0; for (let k = 0; k + 1 < L.length; k++) s += Math.hypot(L[k + 1][0] - L[k][0], L[k + 1][1] - L[k][1]); return s; }
function along(L, s) { return TA.alongLine(L, s); }
function polyBBox(P) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of P) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; }
/** Point on the hex boundary (rho = k) in the direction of angle a (deg CCW from east). */
function edgePt(adeg, k = 1) { const a = adeg * D2R, x = Math.cos(a), y = Math.sin(a), r = rho(x, y) || 1; return [x / r * k, y / r * k]; }
function bez(p0, p1, p2, p3, n) { const out = []; for (let k = 0; k <= n; k++) { const t = k / n, m = 1 - t; out.push([m * m * m * p0[0] + 3 * m * m * t * p1[0] + 3 * m * t * t * p2[0] + t * t * t * p3[0], m * m * m * p0[1] + 3 * m * m * t * p1[1] + 3 * m * t * t * p2[1] + t * t * t * p3[1]]); } return out; }
function mulberry(seed) { let a = (seed >>> 0) || 0x9e3779b9; const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; f.range = (lo, hi) => lo + (hi - lo) * f(); f.pick = arr => arr[Math.floor(f() * arr.length) % arr.length]; return f; }
function fnv(s) { let h = 2166136261 >>> 0; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const seedOf = rec => (Number.isFinite(rec?.seed) ? rec.seed >>> 0 : fnv('hc:' + (rec?.id ?? 'x')));

/* ------------------------------------------------------------------ colour tint (per-town skin, SPEC §2.5) */
const TINT_CACHE = new Map();
function hex2rgb(c) { const m = String(c).match(/^#([0-9a-f]{6})$/i); if (m) { const n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; } const r = String(c).match(/[\d.]+/g); return r ? [+r[0], +r[1], +r[2]] : [200, 180, 140]; }
function tintCol(col, dh, dl) {
  if (!dh && !dl) return col;
  const k = col + '|' + dh.toFixed(1) + '|' + dl.toFixed(1); let v = TINT_CACHE.get(k); if (v) return v;
  let [r, g, b] = hex2rgb(col).map(x => x / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0, l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  h = (h + dh / 360 + 1) % 1; l = clamp(l + dl / 100, 0, 1);
  const f = (p, q, t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  if (s === 0) r = g = b = l; else { const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; r = f(p, q, h + 1 / 3); g = f(p, q, h); b = f(p, q, h - 1 / 3); }
  v = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
  if (TINT_CACHE.size > 6000) TINT_CACHE.clear(); TINT_CACHE.set(k, v); return v;
}
const PAL_CACHE = new Map();
function palFor(key, tint, ruin) {
  const base = PALETTES[key] || PALETTES.italic, dh = +(tint?.[0]) || 0, dl = +(tint?.[1]) || 0, k = key + '|' + dh + '|' + dl + '|' + (ruin ? 1 : 0);
  let p = PAL_CACHE.get(k); if (p) return p;
  const T = c => { let x = tintCol(c, dh, dl); if (ruin) x = mix(x, '#9c968c', 0.45); return x; };
  p = { key, ...base };
  for (const f of ['walls']) p[f] = base[f].map(T);
  for (const f of ['roof', 'roof2', 'flat', 'brick', 'stone', 'marble', 'templeRoof', 'beams']) if (base[f]) p[f] = T(base[f]);
  if (ruin) { p.ground = mix(base.ground, RUIN_GROUND, 0.7); p.ground2 = mix(base.ground2, RUIN_GROUND, 0.7); p.street = mix(base.street, '#8d877c', 0.5); }
  PAL_CACHE.set(k, p); return p;
}

/* ================================================================== LOD (v7: usaciv city rules, SPEC_ADDENDUM_city_rules.md §4–§5) */
// All thresholds use Rpx = hexPx / sqrt(3) (the on-screen hex radius) and the population of the record (rec.pop; for a
// record without pop, the median pop of its Civ size, else 0). Converted from usaciv js/render/art/city.js cityIsDot /
// cityTileVisible / metroSpill by rank (usaciv 2.5e5 -> 18 000, 1e5 -> 9 000, 1e6 -> 40 000, 1.5e6 -> 45 000, 5e6 -> 85 000).
const POP_BY_SIZE = [0, 360, 680, 910, 1160, 1430, 1850, 2300, 3085, 3940, 5400, 6767, 8630, 11060, 14580, 18364, 24210, 31050, 41410, 52470, 65210, 83834, 124270, 152840, 200000, 260000, 330000, 410535, 560000, 740000, 923406];
/** Population used by the rules (pseudo-cities = spills carry their own pop). */
export function popOf(rec) {
  if (!rec) return 0;
  if (Number.isFinite(+rec.pop) && rec.pop !== null) return +rec.pop;
  const s = rec.size ?? null; if (s === null || !Number.isFinite(+s)) return 0;
  return POP_BY_SIZE[clamp(Math.round(+s), 0, POP_BY_SIZE.length - 1)];
}
/** Drawn as a dot (true) or as a tile (false): Rpx < 9, or Rpx < 18 and pop < 18 000, or Rpx < 26 and pop < 9 000. */
export function cityIsDot(pop, Rpx) { return Rpx < 9 || (Rpx < 18 && pop < 18000) || (Rpx < 26 && pop < 9000); }
/** Drawn at all: not when Rpx < 9 and pop < (Rpx < 6 ? 40 000 : 18 000). */
export function cityTileVisible(pop, Rpx) { return !(Rpx < 9 && pop < (Rpx < 6 ? 40000 : 18000)); }
/** usaciv CITY_CLASSES by population (our v6 keys): extent = fraction of the apothem, ragged / park / tall shares. */
export const CITY_CLASSES = [
  { key: 'vicus', ucls: 'village', min: 0, extent: null },
  { key: 'oppidum', ucls: 'town', min: 12000, extent: 0.66, ragged: 0.4, park: 0.05, tall: 0.1 },
  { key: 'urbs', ucls: 'city', min: 25000, extent: 0.80, ragged: 0.32, park: 0.06, tall: 0.34 },
  { key: 'metropolis', ucls: 'metropolis', min: 45000, extent: 0.90, ragged: 0.25, park: 0.06, tall: 0.5 },
  { key: 'caput', ucls: 'megalopolis', min: 85000, extent: 0.96, ragged: 0.12, park: 0.05, tall: 0.64 },
];
export function cityClass(pop) { let c = CITY_CLASSES[0]; for (const k of CITY_CLASSES) if (pop >= k.min) c = k; return c; }
/** Built extent (apothem fraction) of a population: the class extent; hamlets 0.34–0.46 (usaciv village: ~45 % of the hex). */
export function classExtent(pop) { const c = cityClass(pop); return c.extent ?? +(0.34 + 0.12 * Math.min(1, pop / 12000)).toFixed(3); }
const detailOfHp = hp => (hp < 26 ? 0 : hp < 50 ? 1 : hp < 100 ? 2 : 3);
/** Kept for map.js decor skipping (v6 signature): hexPx from which a town of Civ size s is drawn as a tile (approx.). */
export function miniFrom(rec) {
  const pop = popOf(rec);
  return pop >= 18000 ? 9 * SQ3 : pop >= 9000 ? 18 * SQ3 : 26 * SQ3;
}
/** Mode of a single-hex record at this hexPx: 'hidden' | 'dot' | 'tile' (hard switch, as usaciv), detail 0..3 by hexPx.
 *  Rome (draw 'rome') follows the same rules: map.js hands it to js/rome.js only from Rpx 18. Pure. */
export function lod(rec, hexPx) {
  const hp = +hexPx || 0, Rpx = hp / SQ3, pop = popOf(rec);
  const inactive = rec && (rec.active === false || rec.ruin === true && rec.draw !== 'signature');
  if (!cityTileVisible(pop, Rpx)) return { mode: 'hidden', detail: 0, alpha: 0, dotAlpha: 0, medallion: false };
  if (cityIsDot(pop, Rpx)) return { mode: 'dot', detail: 0, alpha: 0, dotAlpha: 1, medallion: true };
  return { mode: 'tile', detail: detailOfHp(hp), alpha: inactive ? 0.55 : 1, dotAlpha: 0, medallion: false };
}
/** A metro spill (pseudo-city {pop, of}) is shown only when neither it nor its parent is a dot (usaciv drawCityTiles). */
export function spillLod(spill, parentRec, hexPx) {
  const hp = +hexPx || 0, Rpx = hp / SQ3, pp = popOf(parentRec);
  if (!cityTileVisible(pp, Rpx) || cityIsDot(pp, Rpx) || cityIsDot(+spill?.pop || 0, Rpx)) return { mode: 'hidden', detail: 0, alpha: 0 };
  return { mode: 'tile', detail: detailOfHp(hp), alpha: 1 };
}
/** v6 name kept: suburb records are now metro spills (variant 'spill'). */
export function suburbLod(sub, hexPx, parentRec = null) { return spillLod(sub, parentRec || { pop: 45000 }, hexPx); }
/** Landmark dioramas are drawn from hexPx 22 (below: map.js keeps its thumbnails). */
export function landmarkLod(lm, hexPx) { const f = clamp(((+hexPx || 0) - 22) / 3.3, 0, 1); return { mode: f > 0 ? 'tile' : 'hidden', detail: hexPx < 50 ? 1 : hexPx < 100 ? 2 : 3, alpha: f }; }
const detailForRpx = Rpx => detailOfHp(Rpx * SQ3);

/* ================================================================== data decoding (hexcities v2, pipeline/build_hexcities.py) */
/** Restores the v1 record shape from the compact v2 file (features from tuples, defaults, village, extent, label,
 *  archetype fidelity, site.water_nb). Mutates and returns J. A v1 file is returned unchanged. */
export function inflateData(J) {
  if (!J || J.format !== 'hexcities v2' || J._inflated) return J;
  const keys = J.feature_keys || [], dicts = J.dicts || {}, defs = J.defaults || {}, sdefs = J.site_defaults || {}, wdefs = J.wall_defaults || {};
  const archLabel = new Map((J.archetypes || []).map(a => [a.id, a.label]));
  const dk = new Set(Object.keys(dicts));
  const clone = v => (Array.isArray(v) ? v.slice() : v && typeof v === 'object' ? { ...v } : v);
  for (const r of J.cities || []) {
    for (const [k, v] of Object.entries(defs)) if (!(k in r)) r[k] = clone(v);
    const fz = r.fz || []; delete r.fz;
    r.features = fz.map((row, n) => {
      const f = { id: `f:${r.id}:${n}`, rank: n };
      for (let i = 0; i < row.length; i++) { const v = row[i]; if (v === null || v === undefined) continue; const k = keys[i]; f[k] = dk.has(k) && k !== 'arch_why' ? dicts[k][v] : v; }
      return f;
    });
    if (Number.isInteger(r.arch_why) && dicts.arch_why) r.arch_why = dicts.arch_why[r.arch_why];
    if (r.name_en === undefined) r.name_en = r.name;
    if (r.size_eff === undefined) r.size_eff = r.size ?? 2;
    if (r.pop === undefined) r.pop = popOf(r);
    r.village = r.cls === 'vicus' && r.draw !== 'signature';
    if (r.extent === undefined) r.extent = classExtent(r.pop || 0);
    if (r.label === undefined) r.label = archLabel.get(r.arch) || null;
    if (r.site) {
      for (const [k, v] of Object.entries(sdefs)) if (!(k in r.site)) r.site[k] = clone(v);
      const b = r.site.wnb | 0; r.site.water_nb = [0, 1, 2, 3, 4, 5].map(d => !!(b >> d & 1)); delete r.site.wnb;
    }
    if (r.walls) for (const [k, v] of Object.entries(wdefs)) if (!(k in r.walls)) r.walls[k] = clone(v);
    if (r.fidelity === undefined) {
      r.fidelity = `Procedural (modeled); ${r.features.filter(f => f.placement === 'compressed').length} at real bearings, ${r.features.filter(f => f.placement === 'slot').length} schematic.`;
      if (r.satellite) r.fidelity += ' Satellite of Rome: drawn at 0.45 scale, 0.30 spacing outward from its hex centre (modeled).';
    }
    if (r.cell && r.cell.from !== undefined && !r.cell.note) { r.cell.status = 'modeled'; r.cell.note = "the city's own hex is sea in the grid: drawn on the nearest land hex (modeled)"; }
  }
  J._inflated = true;
  return J;
}

/* ================================================================== projection hook for set-pieces */
let PROJECT = null;
/** Must be called once by map.js before painting (gives the LAEA projection for set-pieces). */
export function configure(o = {}) { if (typeof o.project === 'function') PROJECT = o.project; }

/* ================================================================== feature normalisation */
const PRIMS = new Set(['temple', 'precinct', 'paved', 'theatre', 'amphitheatre', 'circus', 'baths', 'hall', 'palace', 'water', 'mole', 'wall', 'gate', 'arch', 'column', 'tower', 'tomb', 'aqueduct', 'bridge', 'street', 'camp', 'acropolis', 'relief', 'garden', 'facade', 'island', 'ruinfield', 'industry']);
const KIND2PRIM = { tholos: 'temple', imperial_cult: 'temple', sebasteion: 'temple', sanctuary: 'precinct', temple_precinct: 'precinct', court: 'precinct', treasury: 'precinct', agora: 'paved', forum: 'paved', plaza: 'paved', platform: 'paved', terraces: 'paved', odeon: 'theatre', stadium: 'circus', hippodrome: 'circus', nymphaeum: 'baths', spring: 'baths', basilica: 'hall', market: 'hall', library: 'hall', warehouse: 'hall', horrea: 'hall', gymnasium: 'hall', workshop: 'hall', harbour: 'water', basin: 'water', lake: 'water', reservoir: 'water', canal: 'water', river_port: 'water', oasis: 'water', quay: 'mole', breakwater: 'mole', isthmus: 'relief', statue: 'column', obelisk: 'column', altar: 'column', lighthouse: 'tower', mausoleum: 'tower', necropolis: 'tomb', pyramid: 'tomb', avenue: 'street', grid: 'street', fortress: 'camp', fort: 'camp', castra: 'camp', hill: 'acropolis', citadel: 'acropolis', mountain: 'relief', crater: 'relief', gardens: 'garden', horti: 'garden', grove: 'garden', ruins: 'ruinfield', city: 'ruinfield', quarry: 'industry', kilns: 'industry', mines: 'industry', naval_base: 'palace', domus: 'palace' };
const PRIM_Z = { temple: 0.075, precinct: 0.035, paved: 0, theatre: 0.06, amphitheatre: 0.07, circus: 0.03, baths: 0.065, hall: 0.055, palace: 0.055, water: 0, mole: 0.012, wall: 0.03, gate: 0.05, arch: 0.05, column: 0.11, tower: 0.13, tomb: 0.03, aqueduct: 0.06, bridge: 0.02, street: 0, camp: 0.03, acropolis: 0.06, relief: 0.07, garden: 0, facade: 0.1, island: 0.008, ruinfield: 0.015, industry: 0.03 };
function normFeature(f, k) {
  let prim = f.prim;
  if (!PRIMS.has(prim)) { const p2 = KIND2PRIM[f.kind] || (PRIMS.has(f.kind) ? f.kind : null); if (!p2) warnOnce('prim:' + prim, 'unknown prim', prim, 'on', f.id, '→ hall'); prim = p2 || 'hall'; }
  const o = { f, prim, kind: f.kind || prim, u: +f.u || 0, v: +f.v || 0, w: +f.w || 0, h: +f.h || 0, r: f.r != null ? +f.r : null, a: (+f.rot_deg || 0) * D2R, line: Array.isArray(f.line) && f.line.length >= 2 ? f.line : null, z: Math.min(0.24, Number.isFinite(+f.z) && +f.z > 0 ? +f.z : PRIM_Z[prim]), hero: +f.hero || 0, state: f.state || 'standing', rank: Number.isFinite(f.rank) ? f.rank : k, name: f.name || '', synthetic: !!f.synthetic };
  if (o.line) { // line prims: w is the length in A's data, h the width
    const wd = +f.width || (+f.h > 0 && +f.h < 0.12 ? +f.h : 0);
    o.lw = wd || { aqueduct: 0.016, bridge: 0.03, mole: 0.022, wall: 0.018, street: 0.03 }[prim] || 0.02;
  }
  if (!o.w && !o.h && o.r == null && !o.line) { o.w = 0.09; o.h = 0.07; }
  if (o.r != null && !o.w) { o.w = o.h = o.r * 2; }
  if (!o.h) o.h = o.w * 0.7; if (!o.w) o.w = o.h;
  return o;
}
/** Ground footprint polygon of a feature (units), or null for line prims. */
function footOf(F) {
  if (F.line) return null;
  if (F.prim === 'amphitheatre' || F.prim === 'tower' && F.r != null || F.prim === 'water' && F.r != null || F.prim === 'relief' || F.prim === 'acropolis' && F.r != null || F.prim === 'island' || F.prim === 'garden' && F.r != null) return ellPoly(F.u, F.v, F.w / 2, F.h / 2, F.a, 24);
  if (F.prim === 'theatre') return halfDisc(F);
  if (F.prim === 'circus') return stadiumPoly(F.u, F.v, Math.max(F.w, F.h), Math.min(F.w, F.h), F.w >= F.h ? F.a : F.a + Math.PI / 2, 8);
  return rectPoly(F.u, F.v, F.w, F.h, F.a);
}
// theatre: the cavea half-disc lies opposite the stage direction; stage direction = rot_deg − 90° (default: stage to the
// south, cavea bowl to the north, seen from the viewer)
function theatreFrame(F) { const st = F.a - Math.PI / 2, R = Math.max(F.w, F.h) / 2; return { st, R }; }
function halfDisc(F) { const { st, R } = theatreFrame(F); const back = st + Math.PI; return ellPoly(F.u, F.v, R, R, 0, 14, back - Math.PI / 2, back + Math.PI / 2); }

/* ================================================================== layout (SPEC §4.4) — zoom-stable, units */
const LAYOUTS = new Map();
export function clearLayouts() { LAYOUTS.clear(); MED_CACHE.clear(); }

export function layout(rec) {
  const key = String(rec?.id ?? '?') + '|' + seedOf(rec) + '|' + (rec?._v || '');
  let L = LAYOUTS.get(key); if (L) return L;
  try { L = buildLayout(rec || {}); } catch (e) { console.error('[hexcity] layout', rec?.id, e); L = emptyLayout(rec || {}); }
  LAYOUTS.set(key, L); if (LAYOUTS.size > 2600) LAYOUTS.delete(LAYOUTS.keys().next().value);
  return L;
}
function emptyLayout(rec) { return { rec, arch: ARCHETYPES.italic_colonia, archId: 'italic_colonia', pal: palFor('italic'), cls: 'oppidum', p: 0.1, ext: 0.5, lots: [], fringe: [], fields: [], feats: [], walls: null, river: null, sea: null, sp: null, streets: [], roads: [], terraces: null, masks: {}, bbox: [-0.5, -0.5, 0.5, 0.5], grid: 0, seed: 1, damage: null }; }

/** A hex-sized water AREA record (confluence, spring gardens) — not drawn as a pool and not a lot blocker (QA v6). */
function isAreaWater(F) { return F.prim === 'water' && !F.f?.cistern && (F.w || 0) * (F.h || 0) > 0.06 && !/harbour|basin|port|lake|cothon/i.test((F.kind || '') + ' ' + (F.f?.name || '')); }
function buildLayout(rec) {
  const seed = seedOf(rec), r = mulberry(seed ^ 0x51ed27);
  let archId = ARCHETYPES[rec.arch] ? rec.arch : (rec.arch ? (warnOnce('arch:' + rec.arch, 'unknown archetype', rec.arch), null) : null) || PALETTE_ARCH[rec.palette] || 'italic_colonia';
  let arch = ARCHETYPES[archId];
  // a big northern city (Lugdunum, Londinium, Augusta Treverorum…) is no loose civitas: denser timber-and-tile blocks,
  // fewer gardens, a regular grid (MODELED; QA v6 — the loose recipe made the provincial capitals look like hamlets)
  if (archId === 'gallic_civitas' && (+rec.size_eff || +rec.size || 0) >= 15) arch = { ...arch, plan: 'orth', ragged: 0.25, fringe: 0.4, trees: 0.3, fields: 0.45, lotTypes: [[0.35, 'timber', 1], [0.08, 'house', 1], [0.0, 'garden', 1]] };
  const cls = clsOf(rec), C = CLS[cls];
  const ruin = rec.ruin === true || rec.active === false;
  const palKey = PALETTES[rec.palette] ? rec.palette : arch.palette;
  let pal = palFor(palKey, rec.tint, ruin && rec.draw !== 'signature');
  if (archId === 'hispanic_oppidum' && rec.draw !== 'signature') pal = { ...pal, walls: ['#cdbfa6', '#bfb09a', '#d6c8ae', '#b9a68a'], roof: '#a0583a', roof2: '#8f5a40', field: ['#e0c35a', '#d6b84e', '#e8cf70', '#c9b04e'], stone: '#b8aa92' };
  if (archId === 'mining_town' && rec.draw !== 'signature') pal = { ...pal, roof: '#5f564c', roof2: '#6e6254', walls: ['#b9ad96', '#a89c86', '#c4b69c', '#9e927c'], ground: '#bfae8c', ground2: '#a89878' };
  const site = rec.site || {};
  const village = rec.village === true || (rec.village === undefined && cls === 'vicus' && rec.draw !== 'signature');
  // v7: the built extent is the class extent of the population (apothem fraction), whatever the archetype
  let ext = clamp(Number.isFinite(+rec.extent) && +rec.extent > 0 ? +rec.extent : (village ? classExtent(popOf(rec)) : C.ext), 0.25, 0.96);
  const p = C.p * (arch.pitch || 1) * (village ? 1.2 : 1);
  const roads = Array.isArray(site.roads_deg) ? site.roads_deg.filter(Number.isFinite) : [];
  let gdeg = Number.isFinite(rec.plan?.grid_deg) ? rec.plan.grid_deg : roads.length ? roads[0] + r.range(-8, 8) : r.range(0, 90);
  const planType = rec.plan?.type || arch.plan;
  const regular = Number.isFinite(rec.plan?.regular) ? rec.plan.regular : planType === 'organic' ? 0.3 : planType === 'loose' ? 0.55 : 0.92;
  const ga = gdeg * D2R;

  // ---- site: sea half-plane, river, hill
  let sea = null;
  if (site.sea && Number.isFinite(site.sea.dir_deg)) { const a = site.sea.dir_deg * D2R; sea = { nx: Math.cos(a), ny: Math.sin(a), d: clamp(+site.sea.d || 0.4, 0.05, 0.95), dir: site.sea.dir_deg }; }
  const needSea = ['harbour_town', 'ionian_grid_port', 'island_port'].includes(archId);
  if (!sea && needSea) { // modeled: open the bay toward the first water neighbour, else south
    const nb = Array.isArray(site.water_nb) ? site.water_nb.findIndex(Boolean) : -1;
    const dir = nb >= 0 ? [0, -60, -120, 180, 120, 60][nb] : -90 + r.range(-25, 25);
    const a = dir * D2R; sea = { nx: Math.cos(a), ny: Math.sin(a), d: 0.42, dir, modeled: true };
  }
  let river = null;
  if (site.river && (Number.isFinite(site.river.a_in) || Number.isFinite(site.river.a_out))) river = riverLine(site.river.a_in ?? (site.river.a_out + 180), site.river.a_out ?? (site.river.a_in + 180), +site.river.w || 0.05, +site.river.via_centre || 0, site.river.name);
  // v7 rivers: no invented river any more: a town draws a river only where a drawn hydro line crosses its hex
  // (site.river, build_hexcities river_for), so the tile always agrees with the map ribbon and the hex flag
  if (sea && river) { // keep the river on the land side
    const m = river.line[Math.floor(river.line.length / 2)]; if (m[0] * sea.nx + m[1] * sea.ny > sea.d) river = null;
  }
  // hill / terraces (acropolis upslope): from site.hill, or the archetype
  let terr = null;
  const hillArch = { greek_hill_polis: 1, italic_hilltown: 1, hispanic_oppidum: 1, island_port: 1, mining_town: 0.6 }[archId] || 0;
  if (site.hill || hillArch || site.relief === 'hills' && r() < 0.5 || site.relief === 'mountains') {
    const h = site.hill || {}, dir = Number.isFinite(h.dir_deg) ? h.dir_deg : (sea ? sea.dir + 180 : r.range(30, 150));
    const centred = archId === 'island_port' || archId === 'hispanic_oppidum';
    const off = centred ? 0.04 : clamp(0.28 + (h.r ? 0 : 0.05), 0.15, 0.4);
    const rr = clamp(+h.r || (centred ? ext * 0.95 : 0.42), 0.18, 0.7), st = clamp(+h.strength || (hillArch || 0.6), 0.3, 1);
    const n = archId === 'island_port' ? 4 : archId === 'hispanic_oppidum' ? 2 : st > 0.75 ? 3 : 2;
    const cu = Math.cos(dir * D2R) * off, cv = Math.sin(dir * D2R) * off;
    const rings = [];
    for (let k = 1; k <= n; k++) {
      const rk = rr * (1 - (k - 1) / (n + 0.4)) * (archId === 'hispanic_oppidum' && k === 1 ? 1.08 : 1), pts = [];
      for (let j = 0; j < 28; j++) { const t = j / 28 * TAU, wob = 1 + 0.08 * Math.sin(t * 3 + seed % 7) + 0.05 * Math.sin(t * 5 + k); pts.push([cu + Math.cos(t) * rk * wob, cv + Math.sin(t) * rk * wob * 0.92]); }
      rings.push(clipRingInHex(pts, 0.9));
    }
    terr = { cu, cv, rings, dz: (archId === 'island_port' ? 0.045 : 0.038) * st, dir, rock: archId === 'hispanic_oppidum' || archId === 'mining_town' };
  }
  const baseZ = (u, v) => { if (!terr) return 0; let k = 0; for (const P of terr.rings) { if (pip(u, v, P)) k++; else break; } return k * terr.dz; };

  // ---- set-piece (signature cities that are keys of setpieces.json)
  let sp = null;
  if (rec.sp && rec.sp.key && TA.setpiecesFor(rec.sp.key)) {
    if (!PROJECT) warnOnce('noproj', 'configure({project}) not called: set-piece skipped');
    else {
      try {
        const spRec = TA.setpiecesFor(rec.sp.key), [x0, y0] = PROJECT(rec.sp.origin[0], rec.sp.origin[1]), upm = +rec.sp.upm || 0.0001;
        const vs = +rec.sp.vs || 1; // v7: optional north-south stretch (modeled legibility, Alexandria), same as the features
        const tf = (lon, lat) => { const [x, y] = PROJECT(lon, lat); return [(x - x0) * upm, (y - y0) * upm * vs]; };
        const Sx = TA.buildSetpiece(spRec, tf, upm, ext, 0, 0, seed % 100000);
        sp = { key: rec.sp.key, S: Sx, upm };
        sea = null; // attested shores override the half-plane
      } catch (e) { console.error('[hexcity] setpiece', rec.sp.key, e); sp = null; }
    }
  }

  // ---- features (data) + the archetype's own civic set (MODELED)
  const feats = (Array.isArray(rec.features) ? rec.features : []).map(normFeature);
  for (const F of feats) if (F.u * F.u + F.v * F.v > 4) { F.u = 0; F.v = 0; }
  const hasPrim = pr => feats.some(F => F.prim === pr);
  const synth = [];
  const addS = o => { const F = normFeature({ ...o, synthetic: true, status: 'modeled', source: 'archetype recipe (modeled)' }, 100 + synth.length); synth.push(F); return F; };
  const civ = rec.draw === 'signature' ? [] : arch.civic;
  // forum slot: grid crossing nearest the centre, nudged by the seed (civic slot variation)
  const fs = [r.range(-0.06, 0.06), r.range(-0.08, 0.02)];
  const forumAt = rot2(Math.round(fs[0] / p) * p, Math.round(fs[1] / p) * p, ga);
  if (terr && !(archId === 'island_port' || archId === 'hispanic_oppidum')) { forumAt[0] -= terr.cu * 0.6; forumAt[1] -= terr.cv * 0.6; }
  const top = terr ? [terr.cu, terr.cv] : [0, 0.06];
  const seaPt = (along = 0, back = 0.06) => { if (!sea) return [0, -ext * 0.7]; const px = -sea.ny, py = sea.nx; return [sea.nx * (sea.d - back) + px * along, sea.ny * (sea.d - back) + py * along]; };
  const S1 = clamp(ext / 0.75, 0.6, 1.2); // civic size scales with the town
  for (const c of civ) {
    if (c === 'forum' && !hasPrim('paved')) addS({ prim: 'paved', kind: 'forum', name: 'Forum', u: forumAt[0], v: forumAt[1], w: 0.2 * S1, h: 0.13 * S1, rot_deg: gdeg, hero: 2 });
    if (c === 'temple_forum' && !hasPrim('temple')) addS({ prim: 'temple', kind: 'temple', name: 'Capitolium', u: forumAt[0] + rot2(0, 0.105 * S1, ga)[0], v: forumAt[1] + rot2(0, 0.105 * S1, ga)[1], w: 0.06 * S1, h: 0.085 * S1, rot_deg: gdeg, hero: 1 });
    if (c === 'capitol' && !hasPrim('temple')) addS({ prim: 'temple', kind: 'capitolium', name: 'Capitolium', u: forumAt[0] + rot2(0, 0.1 * S1, ga)[0], v: forumAt[1] + rot2(0, 0.1 * S1, ga)[1], w: 0.085 * S1, h: 0.08 * S1, rot_deg: gdeg, hero: 1, triple: true });
    if (c === 'cisterns') for (let k = 0; k < 2; k++) { const q = rot2(-0.25 - k * 0.09, 0.2 + r.range(-0.05, 0.05), ga); addS({ prim: 'water', kind: 'cistern', name: 'Cisterns', u: q[0], v: q[1], r: 0.03, rot_deg: 0, cistern: true }); }
    if (c === 'agora' && !hasPrim('paved')) addS({ prim: 'paved', kind: 'agora', name: 'Agora', u: forumAt[0], v: forumAt[1], w: 0.19 * S1, h: 0.15 * S1, rot_deg: gdeg, hero: 2, stoa: true });
    if (c === 'mansio') { const a = (roads[0] ?? gdeg) * D2R, q = [Math.cos(a + Math.PI / 2) * 0.1, Math.sin(a + Math.PI / 2) * 0.1]; addS({ prim: 'palace', kind: 'mansio', name: 'Mansio', u: q[0], v: q[1], w: 0.11, h: 0.11, rot_deg: roads[0] ?? gdeg, hero: 1, court: true }); }
    if (c === 'camp' && !hasPrim('camp')) {
      const ca = rec.castra, boost = ca && Math.max(ca.w || 0, ca.h || 0) < 0.42 ? 0.42 / Math.max(ca.w || 0.3, ca.h || 0.3) : 1; // legibility floor (modeled)
      const cw = ca?.w ? ca.w * boost : clamp(ext * 0.72, 0.36, 0.6), chh = ca?.h ? ca.h * boost : cw * 0.74;
      addS({ prim: 'camp', kind: 'castra', name: ca?.legion ? 'Castra (' + ca.legion + ')' : 'Castra', u: ca?.u ?? 0.02, v: ca?.v ?? 0.1, w: cw, h: chh, rot_deg: ca?.rot_deg ?? gdeg, hero: 1, synthCamp: !ca });
    }
    if (c === 'pylon' && !hasPrim('temple')) { const q = [forumAt[0] + 0.08, forumAt[1] + 0.12]; addS({ prim: 'temple', kind: 'pylon', name: 'Temple', u: q[0], v: q[1], w: 0.13 * S1, h: 0.2 * S1, rot_deg: 90 + r.range(-10, 10), hero: 1, pylon: true }); addS({ prim: 'water', kind: 'sacred_lake', name: 'Sacred lake', u: q[0] + 0.15 * S1, v: q[1] + 0.03, w: 0.07, h: 0.05, rot_deg: 0, rect: true }); }
    if (c === 'dovecotes') for (let k = 0; k < 3; k++) { const a = r.range(0, TAU), d = ext * r.range(0.75, 0.95); addS({ prim: 'tower', kind: 'dovecote', name: 'Dovecote', u: Math.cos(a) * d, v: Math.sin(a) * d * 0.9, r: 0.016, z: 0.045, dovecote: true }); }
    if (c === 'slag') for (let k = 0; k < 3; k++) { const a = (terr ? terr.dir : 90) * D2R + r.range(-0.9, 0.9), d = ext * r.range(0.55, 0.9); addS({ prim: 'industry', kind: 'slag', name: 'Slag heap', u: Math.cos(a) * d, v: Math.sin(a) * d, r: r.range(0.06, 0.09), z: r.range(0.04, 0.06), slag: true }); }
    if (c === 'adits' && terr) addS({ prim: 'industry', kind: 'adits', name: 'Mine adits', u: terr.cu * 1.2, v: terr.cv * 1.2, w: 0.16, h: 0.08, rot_deg: terr.dir + 90, adits: true });
    if (c === 'temenos' && !hasPrim('precinct')) { addS({ prim: 'precinct', kind: 'sanctuary', name: 'Temenos', u: forumAt[0], v: forumAt[1] + 0.06, w: 0.36 * S1, h: 0.3 * S1, rot_deg: gdeg, hero: 1, inner: 'temple' }); }
    if (c === 'temenos_sq' && !hasPrim('precinct')) { const q = rot2(0.17, 0.12, ga); addS({ prim: 'precinct', kind: 'sanctuary', name: 'Temple precinct', u: q[0], v: q[1], w: 0.2 * S1, h: 0.2 * S1, rot_deg: gdeg, hero: 1, inner: 'temple' }); }
    if (c === 'colonnade') { const L0 = rot2(-1.2, 0, ga), L1 = rot2(1.2, 0, ga); addS({ prim: 'street', kind: 'colonnaded street', name: 'Colonnaded street', line: clipLineHex([L0, L1], ext + 0.06), w: 0.05, colonnade: true, hero: 1 }); addS({ prim: 'arch', kind: 'tetrapylon', name: 'Tetrapylon', u: 0, v: 0, w: 0.05, h: 0.05, rot_deg: gdeg, tetra: true, hero: 2 }); }
    if (c === 'cone') { /* handled by the terraces */ }
    if (c === 'temple_top' && !hasPrim('temple')) addS({ prim: 'temple', kind: 'temple', name: 'Temple', u: top[0], v: top[1], w: 0.06, h: 0.085, rot_deg: gdeg, hero: 1 });
    if (c === 'harbour' && sea) {
      const px = -sea.ny, py = sea.nx, wq = archId === 'island_port' ? 0.18 : 0.3, b0 = seaPt(0, -0.01);
      const armL = [[b0[0] - px * wq, b0[1] - py * wq], [b0[0] - px * wq * 0.9 + sea.nx * 0.16, b0[1] - py * wq * 0.9 + sea.ny * 0.16], [b0[0] - px * wq * 0.35 + sea.nx * 0.22, b0[1] - py * wq * 0.35 + sea.ny * 0.22]];
      const armR = [[b0[0] + px * wq, b0[1] + py * wq], [b0[0] + px * wq * 0.9 + sea.nx * 0.14, b0[1] + py * wq * 0.9 + sea.ny * 0.14], [b0[0] + px * wq * 0.45 + sea.nx * 0.19, b0[1] + py * wq * 0.45 + sea.ny * 0.19]];
      addS({ prim: 'mole', kind: 'mole', name: 'Mole', line: armL.map(q => clampRho(q, 0.9)), w: 0.022, hero: 2 });
      addS({ prim: 'mole', kind: 'mole', name: 'Mole', line: armR.map(q => clampRho(q, 0.9)), w: 0.022, hero: 2 });
      const lh = clampRho(armL[2], 0.88); addS({ prim: 'tower', kind: 'lighthouse', name: 'Lighthouse', u: lh[0], v: lh[1], r: 0.018, z: archId === 'island_port' ? 0.08 : 0.1, hero: 2 });
    }
    if (c === 'stoa_quay' && sea) { const q = seaPt(0.12, 0.08), a = Math.atan2(sea.nx, -sea.ny) / D2R; addS({ prim: 'hall', kind: 'stoa', name: 'Stoa', u: q[0], v: q[1], w: 0.26, h: 0.045, rot_deg: a, hero: 2, stoa: true }); }
    if (c === 'theatre_sea' && !hasPrim('theatre')) { const q = seaPt(-0.2, 0.26), a = Math.atan2(sea ? sea.ny : -1, sea ? sea.nx : 0) / D2R + 90; addS({ prim: 'theatre', kind: 'theatre', name: 'Theatre', u: q[0], v: q[1], r: 0.085, rot_deg: a, hero: 1 }); }
    if (c === 'theatre_slope' && !hasPrim('theatre') && terr) { const a = Math.atan2(terr.cv, terr.cu), q = [terr.cu - Math.cos(a) * 0.2 + Math.sin(a) * 0.12, terr.cv - Math.sin(a) * 0.2 - Math.cos(a) * 0.12]; addS({ prim: 'theatre', kind: 'theatre', name: 'Theatre', u: q[0], v: q[1], r: 0.08, rot_deg: (a + Math.PI) / D2R + 90, hero: 1, slope: true }); }
    if (c === 'acropolis') { if (!hasPrim('temple')) addS({ prim: 'temple', kind: 'temple', name: 'Temple', u: top[0], v: top[1], w: 0.065, h: 0.1, rot_deg: r.range(-12, 12), hero: 1 }); }
    if (c === 'fanum' && !hasPrim('temple')) { const q = rot2(0.2, 0.16, ga); addS({ prim: 'temple', kind: 'fanum', name: 'Temple (fanum)', u: forumAt[0] + q[0], v: forumAt[1] + q[1], w: 0.1, h: 0.1, rot_deg: gdeg, hero: 1, fanum: true }); }
    if (c === 'theatre_amph' && !hasPrim('theatre') && !hasPrim('amphitheatre')) { const a = r.range(0, TAU), d = ext * 0.72; addS({ prim: 'theatre', kind: 'theatre-amphitheatre', name: 'Theatre-amphitheatre', u: Math.cos(a) * d, v: Math.sin(a) * d * 0.8, r: 0.085, rot_deg: (a / D2R) + 90, hero: 2, gallo: true }); }
    if (c === 'forum_terrace' && !hasPrim('paved')) { const q = terr ? [terr.cu * 0.3 + forumAt[0] * 0.5, terr.cv * 0.3 + forumAt[1] * 0.5] : forumAt; addS({ prim: 'paved', kind: 'forum', name: 'Forum', u: q[0], v: q[1], w: 0.16, h: 0.11, rot_deg: gdeg, hero: 2, terrace: true }); }
    if (c === 'ringwall' && !rec.walls) { /* drawn below as walls */ }
    if (c === 'horrea') { const q = seaPt(-0.05, 0.13), a = sea ? Math.atan2(sea.nx, -sea.ny) / D2R : gdeg; for (let k = 0; k < 3; k++) { const d = rot2(0, -0.055 * k, a * D2R); addS({ prim: 'hall', kind: 'horrea', name: 'Horrea', u: q[0] + d[0] - (sea ? sea.nx * 0.0 : 0), v: q[1] + d[1], w: 0.2, h: 0.04, rot_deg: a, hero: k === 0 ? 2 : 0, horrea: true }); } }
    if (c === 'bridge' && river && !hasPrim('bridge')) { const bq = bridgeLine(river, roads, gdeg); if (bq) addS({ prim: 'bridge', kind: 'bridge', name: 'Bridge', line: bq, w: 0.035, hero: 1 }); }
  }
  // river towns with data: a bridge where a road crosses (river modifier, SPEC §8.3)
  if (river && !hasPrim('bridge') && !synth.some(F => F.prim === 'bridge') && rec.draw !== 'signature') { const bq = bridgeLine(river, roads, gdeg); if (bq) addS({ prim: 'bridge', kind: 'bridge', name: 'Bridge', line: bq, w: 0.032, hero: 2 }); }
  // spa towns (aquae*): thermae + basin (SPEC §4.3 ribbon rule)
  if (/^aquae/i.test(String(rec.id || rec.name || '')) && !hasPrim('baths')) addS({ prim: 'baths', kind: 'baths', name: 'Thermae', u: forumAt[0] - 0.16, v: forumAt[1] - 0.04, w: 0.14, h: 0.1, rot_deg: gdeg, hero: 1, pool: true });
  // castra modifier inside a non-castrum town: a small fort lot
  if (rec.castra && archId !== 'castrum_canabae' && !hasPrim('camp')) { const ca = rec.castra; addS({ prim: 'camp', kind: 'castra', name: ca.legion ? 'Castra (' + ca.legion + ')' : 'Castra', u: +ca.u || 0.3, v: +ca.v || -0.2, w: +ca.w || 0.26, h: +ca.h || 0.19, rot_deg: +ca.rot_deg || gdeg, hero: 2 }); }
  // legibility floor for the archetype's hero buildings (MODELED size; the real position and bearing are kept)
  if (rec.draw !== 'signature') {
    const firstTemple = feats.find(F => F.prim === 'temple');
    for (const F of feats) {
      if (F.line) continue;
      const md = Math.max(F.w, F.h); let want = 0;
      if (F.prim === 'temple') want = archId === 'nile_town' && F === firstTemple ? 0.2 : F.hero === 1 ? 0.11 : 0.085;
      else if (F.prim === 'precinct') want = archId === 'sanctuary_town' ? 0.3 : 0.14;
      else if (F.prim === 'amphitheatre' || F.prim === 'baths') want = 0.13;
      if (want && md > 0 && md < want) { const k2 = want / md; F.w *= k2; F.h *= k2; if (F.r != null) F.r *= k2; F.boosted = true; }
      if (archId === 'nile_town' && F === firstTemple) { F.f = { ...F.f, pylon: true }; if (F.w > F.h) { const t = F.w; F.w = F.h; F.h = t; } }
    }
  }
  const all = feats.concat(synth);
  for (const F of all) { F.foot = footOf(F); F.base = F.prim === 'acropolis' || F.prim === 'relief' || F.prim === 'island' ? 0 : baseZ(F.u, F.v); }
  // features standing on an acropolis / relief plinth get its height as base
  for (const A of all) if ((A.prim === 'acropolis' || A.prim === 'relief' && A.kind !== 'crater') && A.foot) for (const F of all) if (F !== A && !F.line && pip(F.u, F.v, A.foot)) F.base = Math.max(F.base, A.base + A.z * (A.prim === 'relief' ? 0.7 : 1));
  all.sort((a, b) => (a.rank - b.rank) || (b.hero - a.hero));

  // ---- walls (data or archetype)
  let walls = null;
  const wd = rec.walls || (archId === 'hispanic_oppidum' ? { shape: 'ring', r: ext * 0.98, gates_deg: roads.length ? roads : [gdeg, gdeg + 180], modeled: true } : archId === 'italic_hilltown' && r() < 0.8 ? { shape: 'ring', r: ext * 1.0, gates_deg: roads.length ? roads : [gdeg + 90], polygonal: true, modeled: true } : null);
  if (wd && archId !== 'gallic_civitas') walls = wallLine(wd, ext, roads, all, sea, r);

  // ---- streets: cardo/decumanus at the grid angle for regular plans; roads out to the hex edge
  const streets = [];
  if (planType !== 'organic' && planType !== 'castrum' && archId !== 'road_vicus') for (const k of [0, 1]) { const a = ga + k * Math.PI / 2, d = [Math.cos(a), Math.sin(a)]; streets.push({ line: clipLineHex([[forumAt[0] - d[0] * 1.5, forumAt[1] - d[1] * 1.5], [forumAt[0] + d[0] * 1.5, forumAt[1] + d[1] * 1.5]], ext * 0.98), w: 0.022, main: true }); }
  if (planType === 'organic' && archId !== 'road_vicus') { // 1–2 curving streets
    const a = r.range(0, Math.PI), d = [Math.cos(a), Math.sin(a)], n = [-d[1], d[0]], bend = r.range(-0.12, 0.12);
    streets.push({ line: clipLineHex(bez([-d[0] * 1.1, -d[1] * 1.1], [-d[0] * 0.3 + n[0] * bend, -d[1] * 0.3 + n[1] * bend], [d[0] * 0.3 - n[0] * bend, d[1] * 0.3 - n[1] * bend], [d[0] * 1.1, d[1] * 1.1], 14), ext * 0.96), w: 0.018, main: true });
  }
  const roadLines = [];
  const rds = roads.length ? roads : archId === 'road_vicus' ? [gdeg, gdeg + 180] : [];
  for (const a of rds) { const e = edgePt(a, 0.99), s0 = [e[0] * 0.04, e[1] * 0.04]; roadLines.push({ line: [s0, [e[0] * 0.5, e[1] * 0.5], e], w: 0.02, deg: a }); }

  // ---- masks
  const fpad = 0.3 * p;
  const inSea = (u, v, m = 0) => sea ? u * sea.nx + v * sea.ny > sea.d - m : false;
  const inRiver = (u, v, m = 0) => river ? distLine(u, v, river.line) < river.w / 2 + m : false;
  const spWater = (u, v) => { if (!sp) return false; const S2 = sp.S; if (S2.land.some(P => pip(u, v, P))) return false; return (S2.shore && pip(u, v, S2.shore)) || S2.water.some(P => pip(u, v, P)) || S2.canals.some(c => distLine(u, v, c.line) < c.w * 0.6 + p * 0.2); };
  const blockers = all.filter(F => !(isAreaWater(F) || F.prim === 'acropolis' && !(rec.draw === 'signature' && F.hero >= 1 && /rock/i.test(F.name)) || F.prim === 'relief' || F.prim === 'garden' && !F.synthetic || F.prim === 'street' && !F.f.colonnade || F.prim === 'wall' || F.prim === 'aqueduct' || F.prim === 'tomb' && F.kind === 'necropolis'));
  const inFeat = (u, v) => {
    for (const F of blockers) {
      if (F.line) { if (distLine(u, v, F.line) < (F.lw || 0.03) / 2 + fpad * (F.prim === 'street' ? 0.6 : 1)) return true; continue; }
      const R0 = Math.max(F.w, F.h) / 2 + fpad; if (Math.abs(u - F.u) > R0 + 0.02 || Math.abs(v - F.v) > R0 + 0.02) continue;
      if (F.prim === 'camp' && (archId === 'castrum_canabae')) continue; // the camp interior is drawn by the camp itself; lots skip below
      if (F.foot && (pip(u, v, F.foot) || polyNear(u, v, F.foot, fpad))) return true;
    }
    return false;
  };
  const camp = all.find(F => F.prim === 'camp');
  const inCamp = (u, v, m = 0) => camp ? pip(u, v, rectPoly(camp.u, camp.v, camp.w + m * 2, camp.h + m * 2, camp.a)) : false;
  const onStreet = (u, v) => streets.some(s => distLine(u, v, s.line) < s.w / 2 + p * 0.12) || roadLines.some(s => distLine(u, v, s.line) < s.w / 2 + p * 0.1);

  // ---- lots
  const lots = [], fringe = [], fields = [];
  const N = Math.ceil(1.05 / p) + 2, ragged = clamp((arch.ragged + C.ragged) / 2, 0.08, 0.6);
  const strip = planType === 'strip', pu = strip ? p * 1.25 : p, pv = strip ? p * 0.8 : p;
  const jit = (1 - regular) * 0.38;
  const hcap = all.slice(0, 3).filter(F => !F.line && F.z > 0.03);
  const vicusAxis = archId === 'road_vicus' ? (rds[0] ?? gdeg) * D2R : null;
  for (let j = -N; j <= N; j++) for (let i = -N; i <= N; i++) {
    const lr = mulberry(seed ^ Math.imul(i + 1000, 73856093) ^ Math.imul(j + 1000, 19349663));
    let lu = i * pu + (lr() - 0.5) * jit * p, lv = j * pv + (lr() - 0.5) * jit * p;
    const la = ga + (lr() - 0.5) * jit * 0.9;
    const [u, v] = rot2(lu, lv, ga);
    const rh = rho(u, v);
    if (rh > 0.93) continue;
    const half = Math.max(pu, pv) * 0.5;
    const corners = rectPoly(u, v, pu, pv, la), rmax = Math.max(...corners.map(q => rho(q[0], q[1])));
    let inPad = rmax <= ext;
    if (vicusAxis != null) { // village: a strip of plots along the road
      const d = Math.abs(-Math.sin(vicusAxis) * u + Math.cos(vicusAxis) * v), t = Math.abs(Math.cos(vicusAxis) * u + Math.sin(vicusAxis) * v);
      inPad = d < p * 1.1 && t < ext * 0.95 && !(d < p * 0.45);
    }
    if (archId === 'castrum_canabae' && camp && inCamp(u, v, p * 0.2)) continue;
    if (archId === 'castrum_canabae' && camp) { // canabae: a strip along the roads and a fringe at the camp gates
      const nearRoad = roadLines.some(s => distLine(u, v, s.line) < 0.12 + p * 0.3), nearCamp = inCamp(u, v, 0.12);
      if (!nearRoad && !(nearCamp && lr() < 0.5)) { if (rh <= 0.86 && rh > 0.3 && lr() < 0.35) fields.push({ u, v, a: la, s: p, k: lr() }); continue; }
    }
    const masked = inSea(u, v, p * 0.35) || inRiver(u, v, p * 0.3) || spWater(u, v) || inFeat(u, v);
    if (masked) continue;
    if (sp && sp.S.landBlocks.length && sp.S.land.some(P => pip(u, v, P)) && !sp.S.landBlocks.some(P => pip(u, v, P))) continue;
    if (inPad && rh > 0.68 * ext && lr() < ragged) inPad = false;
    if (!inPad) {
      if (rh <= 0.88 && !inCamp(u, v, p)) {
        const fr = lr();
        if (fr < arch.fringe * 0.55) fringe.push({ u, v, a: la, s: p, t: lr() < (arch.trees || 0.3) + 0.25 ? 'tree' : 'hut', k: lr() });
        else if (fr < arch.fringe * 0.55 + (arch.fields || 0) * 0.5 && rh > ext * 0.9) fields.push({ u, v, a: la, s: p, k: lr() });
      }
      continue;
    }
    if (planType !== 'organic' && planType !== 'loose' && onStreet(u, v)) continue;
    if (planType === 'loose' && lr() < 0.18) { fringe.push({ u, v, a: la, s: p, t: 'tree', k: lr() }); continue; }
    const c = clamp(1 - rh / ext + (lr() - 0.5) * 0.32, 0, 1);
    let type = 'house';
    for (const [cm, t, w] of arch.lotTypes) { if (c >= cm) { type = t; if (w > 1 && lr() > 1 / w) type = arch.lotTypes[arch.lotTypes.length - 1][1]; break; } }
    if (type === 'house' && cls === 'vicus' && lr() < 0.25) type = 'garden';
    // v7 class shares (usaciv CITY_CLASSES core / park): bigger classes put tall insulae further out from the centre
    // and keep a few garden (park) blocks; Mediterranean palettes only (northern / military / Egyptian fabrics keep theirs)
    { const CC = CITY_CLASSES.find(k => k.key === cls); if (CC && CC.tall && type === 'house' && c > 1 - CC.tall && rec.draw !== 'signature' && /italic|greek|marble|plastico|arid/.test(palKey) && archId !== 'road_vicus') type = 'insula';
      if (CC && CC.park && type !== 'garden' && lr() < CC.park * 0.6) type = 'garden'; }
    if (arch.trees && type !== 'garden' && lr() < arch.trees * 0.12 * (1 - c)) type = 'garden';
    if (archId === 'island_port') type = 'cube';
    if (archId === 'castrum_canabae') type = lr() < 0.2 ? 'garden' : 'timber';
    // storeys and heights
    let st = 1;
    if (type === 'insula') st = 2.2 + c * 1.6 * (0.5 + 0.5 * lr()) + (C.rank - 2) * 0.3;
    else if (type === 'domus') st = 1.2 + lr() * 0.5;
    else if (type === 'flat' || type === 'court') st = 1 + c * 1.8 * lr() + (C.rank - 2) * 0.25;
    else if (type === 'cube') st = 1 + lr() * 0.8;
    else if (type === 'timber') st = 1.1 + lr() * 0.6;
    else if (type === 'workshop') st = 0.9;
    else st = 1 + c * 1.1 * lr();
    st = Math.max(0.8, st);
    let h = st * ST;
    const z0 = baseZ(u, v);
    for (const F of hcap) { const d = Math.hypot(u - F.u, v - F.v) - Math.max(F.w, F.h) / 2; if (d < 1.5 * p) h = Math.min(h, 0.6 * (F.z + (F.base - z0))); }
    lots.push({ u, v, a: la, su: pu, sv: pv, i, j, c, type, h: Math.max(h, ST * 0.6), z0, k: lr(), col: (lr() * 4) | 0, brick: lr() < pal.brickShare, rng: (lr() * 1e9) | 0 });
  }
  // fields around (yellow strips) for rural archetypes
  for (const F of fields) F.col = (F.k * pal.field.length) | 0;
  // ---- damage (SPEC §1 / §4.2): rubble lots and scaffolding, deterministic
  let damage = null;
  if (rec.damage && rec.damage.kind) {
    const dr = mulberry(seed ^ 0xda4a6e), share = rec.damage.kind === 'earthquake' ? 0.2 : 0.14;
    for (const l of lots) { const x = dr(); if (x < share) l.dmg = rec.damage.kind === 'earthquake' ? 'rubble' : 'burnt'; else if (x < share + 0.06) l.dmg = 'scaffold'; }
    damage = { kind: rec.damage.kind };
  }
  if (rec.ruin === true || rec.active === false) for (const l of lots) l.ruin = true;
  const bbox = [-ext, -ext, ext, ext];
  return { rec, arch, archId, pal, cls, p, pu, pv, ext, lots, fringe, fields, feats: all, walls, river, sea, sp, streets, roads: roadLines, terr, masks: { inSea, inRiver, inFeat, spWater }, bbox, grid: ga, regular, planType, seed, damage, village, ruin: rec.ruin === true || rec.active === false };
}
function polyNear(u, v, P, m) { if (m <= 0) return false; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length]; if (distLine(u, v, [a, b]) < m) return true; } return false; }
function clampRho(q, k) { const rh = rho(q[0], q[1]); return rh > k ? [q[0] * k / rh, q[1] * k / rh] : q; }
function clipRingInHex(P, k) { return P.map(q => clampRho(q, k)); }
function clipLineHex(L, k) {
  // resample and keep the part inside rho ≤ k
  const out = []; const n = 40, len = lineLen(L);
  for (let s = 0; s <= n; s++) { const q = along(L, len * s / n); if (rho(q[0], q[1]) <= k) out.push(q); }
  return out.length >= 2 ? out : [[0, 0], [0.01, 0]];
}
function riverLine(ain, aout, w, off, name) {
  const p0 = edgePt(ain, 1.02), p3 = edgePt(aout, 1.02);
  const dx = p3[0] - p0[0], dy = p3[1] - p0[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const p1 = [p0[0] * 0.45 + nx * off, p0[1] * 0.45 + ny * off], p2 = [p3[0] * 0.45 + nx * off, p3[1] * 0.45 + ny * off];
  return { line: bez(p0, p1, p2, p3, 26), w: clamp(w, 0.025, 0.14), name };
}
function bridgeLine(river, roads, gdeg) {
  // where a road crosses the river (else the point nearest the centre), perpendicular to the river
  const L = river.line; let best = null, bd = Infinity;
  for (let k = 1; k + 1 < L.length; k++) {
    const q = L[k]; let d = Math.hypot(q[0], q[1]);
    for (const a of roads) { const e = [Math.cos(a * D2R), Math.sin(a * D2R)], t = q[0] * e[0] + q[1] * e[1], off = Math.abs(q[0] * e[1] - q[1] * e[0]); if (t > 0) d = Math.min(d, off * 0.8 + 0.02); }
    if (d < bd) { bd = d; best = k; }
  }
  if (best == null) return null;
  const a = L[best - 1], b = L[best + 1], dx = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dx, dy) || 1, q = L[best], hw = river.w / 2 + 0.03;
  return [[q[0] + dy / m * hw, q[1] - dx / m * hw], [q[0] - dy / m * hw, q[1] + dx / m * hw]];
}
function wallLine(wd, ext, roads, feats, sea, r) {
  const shape = wd.shape || 'ring';
  let pts = [];
  if (shape === 'rect') { const P = rectPoly(+wd.u || 0, +wd.v || 0, +wd.w || ext * 1.4, +wd.h || ext * 1.1, (+wd.rot_deg || 0) * D2R); pts = densify(P.concat([P[0]]), 0.05); }
  else if (shape === 'chlamys') { const R0 = +wd.r || ext * 0.95; pts = ellPoly(0, 0, R0, R0 * 0.55, (+wd.rot_deg || 0) * D2R, 40); pts.push(pts[0]); }
  else if (shape === 'hull') { const P = TA.convexHull(feats.filter(F => !F.line).map(F => [F.u, F.v]).concat(ellPoly(0, 0, ext * 0.85, ext * 0.8, 0, 12))); pts = densify(P.concat([P[0]]), 0.05); }
  else { const R0 = +wd.r || ext * 0.97; for (let k = 0; k <= 40; k++) { const t = k / 40 * TAU, wob = 1 + (wd.polygonal ? 0.06 * Math.sin(t * 4 + r() * 2) : 0.025 * Math.sin(t * 3)); pts.push([Math.cos(t) * R0 * wob, Math.sin(t) * R0 * wob * 0.94]); } }
  pts = pts.map(q => clampRho(q, 0.92));
  const gates = (wd.gates_deg && wd.gates_deg.length ? wd.gates_deg : roads).map(a => a * D2R);
  const mask = [], gatePts = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const m = [(pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2], am = Math.atan2(m[1], m[0]);
    let ok = true;
    if (sea && m[0] * sea.nx + m[1] * sea.ny > sea.d - 0.02) ok = false;
    for (const g of gates) { const dd = Math.abs(((am - g + 3 * Math.PI) % TAU) - Math.PI); if (dd < 0.07) { ok = false; if (!gatePts.some(q => Math.hypot(q[0] - m[0], q[1] - m[1]) < 0.1)) gatePts.push(m); } }
    if (shape === 'fragments' && ((k * 7) % 5) > 2) ok = false;
    mask.push(ok);
  }
  return { pts, mask, gates: gatePts, ruin: shape === 'fragments' || wd.ruin, polygonal: !!wd.polygonal, status: wd.status || (wd.modeled ? 'modeled' : 'attested') };
}
function densify(P, step) { const out = []; for (let k = 0; k + 1 < P.length; k++) { const a = P[k], b = P[k + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let s = 0; s < n; s++) out.push([a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n]); } out.push(P[P.length - 1]); return out; }

/* ================================================================== painter core */
const SIDE = new Map();
function sideCols(col) { let v = SIDE.get(col); if (!v) { v = [col, dk(col, 0.3)]; SIDE.set(col, v); if (SIDE.size > 3000) SIDE.clear(); } return v; }
const SHADE = new Map();
function roofShades(col) { let v = SHADE.get(col); if (!v) { v = [lt(col, 0.16), col, dk(col, 0.22)]; SHADE.set(col, v); if (SHADE.size > 3000) SHADE.clear(); } return v; }
const LIGHT = [-0.72, 0.69]; // ground-plane light direction (from the north-west: upper left on screen)
const isFront = (ax, ay, bx, by, cx, cy) => { let nx = by - ay, ny = -(bx - ax); const mx = (ax + bx) / 2 - cx, my = (ay + by) / 2 - cy; if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; } const L = Math.hypot(nx, ny) || 1; return ny / L >= 0.06 ? nx / L : null; };

function mkCanvas(wCss, hCss, dpr) {
  const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.ceil(wCss * dpr)); cv.height = Math.max(1, Math.ceil(hCss * dpr));
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.lineJoin = 'round'; c.lineCap = 'round';
  return [cv, c];
}
function mkPainter(c, L, pr, detail, dpr) {
  return {
    c, L, pr, detail, dpr, pal: L.pal, items: [], boxes: [], shadow: [], top: Infinity, bottom: -Infinity, hits: [], labels: [], ships: [],
    lw: detail === 0 ? 0 : detail === 1 ? 0.35 : detail === 2 ? 0.45 : 0.55, ol: detail >= 2 ? OUTLINE : 'rgba(46,28,16,.38)', r: mulberry(L.seed ^ 0x7a11),
  };
}
const P2 = (T, u, v, z) => T.pr.p(u, v, z);
function pathOf(pts, close = true) { const p = new Path2D(); pts.forEach((q, k) => (k ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); if (close) p.closePath(); return p; }
function addPoly(p, pts) { pts.forEach((q, k) => (k ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); p.closePath(); }
function shadowOf(T, base, hpx) {
  if (!(hpx > 0.5)) return;
  const dx = hpx * 0.62, dy = hpx * 0.26, pts = base.concat(base.map(q => [q[0] + dx, q[1] + dy]));
  T.shadow.push(TA.convexHull(pts));
}
function trackTop(T, pts) { for (const q of pts) { if (q[1] < T.top) T.top = q[1]; } }

/* ---- generic extruded polygon (feature masses): front faces lit/dark, top, outline ---- */
function prismPolys(T, poly, z0, h, wall, top, o = {}) {
  const base = poly.map(q => P2(T, q[0], q[1], z0)), tz = z0 + h;
  const tp = o.topPoly ? o.topPoly.map(q => P2(T, q[0], q[1], tz)) : poly.map(q => P2(T, q[0], q[1], tz));
  let cx = 0, cy = 0; for (const q of base) { cx += q[0]; cy += q[1]; } cx /= base.length; cy /= base.length;
  const out = [];
  if (h > 0) {
    const [lit, dark] = sideCols(wall);
    for (let k = 0; k < base.length; k++) {
      const k2 = (k + 1) % base.length; if (!o.closed && o.open && k2 === 0) continue;
      const a = base[k], b = base[k2]; const nx = isFront(a[0], a[1], b[0], b[1], cx, cy); if (nx == null) continue;
      const col = o.smooth ? mix(lit, dark, (nx + 1) / 2 * 0.95) : nx < 0 ? lit : dark;
      out.push([0, col, [a, b, tp[k2], tp[k]], k]);
    }
  }
  out.push([1, top, tp]);
  return { out, base, tp };
}
function drawPolys(c, list, lw, ol, smoothOutline) {
  const groups = new Map();
  for (const it of list) { const key = it[0] + '|' + it[1]; let g = groups.get(key); if (!g) { g = { layer: it[0], col: it[1], p: new Path2D() }; groups.set(key, g); } addPoly(g.p, it[2]); }
  const arr = [...groups.values()].sort((a, b) => a.layer - b.layer);
  for (const g of arr) { c.fillStyle = g.col; c.fill(g.p); }
  if (lw > 0) {
    c.lineWidth = lw; c.strokeStyle = ol;
    if (smoothOutline) { for (const it of list) if (it[0] >= 1) c.stroke(pathOf(it[2])); }
    else for (const g of arr) c.stroke(g.p);
  }
}
/** Item: extruded polygon (units). */
function prismItem(T, poly, z0, h, wall, top, o = {}) {
  const P = prismPolys(T, poly, z0, h, wall, top, o);
  const yKey = Math.max(...P.base.map(q => q[1]));
  shadowOf(T, P.base, h * T.pr.ZR * (o.shadowK ?? 1));
  trackTop(T, P.tp);
  const it = { y: yKey + (o.dy || 0), top: Math.min(...P.tp.map(q => q[1])), draw: c => { drawPolys(c, P.out, o.lw ?? T.lw, T.ol, o.smooth); o.after && o.after(c, P); } };
  if (!o.noPush) T.items.push(it);
  return it;
}

/* ---- boxes (fabric + simple masses): walls + roof (flat / hip / gable) + courtyard ---- */
// b = {u, v, hu, hv, a, z0, h, roof: 'flat'|'hip'|'gable'|'none', rise, wall, roofc, court, courtCol, win, ruin, top}
function boxGeom(T, b) {
  const ca = Math.cos(b.a), sa = Math.sin(b.a), ax = [ca * b.hu, sa * b.hu], bx = [-sa * b.hv, ca * b.hv];
  const C = [[b.u - ax[0] - bx[0], b.v - ax[1] - bx[1]], [b.u + ax[0] - bx[0], b.v + ax[1] - bx[1]], [b.u + ax[0] + bx[0], b.v + ax[1] + bx[1]], [b.u - ax[0] + bx[0], b.v - ax[1] + bx[1]]];
  return C;
}
function boxPolys(T, b, out) {
  const C = boxGeom(T, b), z1 = b.z0 + b.h, ca = Math.cos(b.a), sa = Math.sin(b.a);
  const base = C.map(q => P2(T, q[0], q[1], b.z0)), tp = C.map(q => P2(T, q[0], q[1], z1));
  const cx = (base[0][0] + base[2][0]) / 2, cy = (base[0][1] + base[2][1]) / 2;
  if (b.h > 0) {
    const [lit, dark] = sideCols(b.wall);
    for (let k = 0; k < 4; k++) {
      const a = base[k], c2 = base[(k + 1) % 4]; const nx = isFront(a[0], a[1], c2[0], c2[1], cx, cy); if (nx == null) continue;
      out.push([0, nx < 0 ? lit : dark, [a, c2, tp[(k + 1) % 4], tp[k]]]);
      if (b.win && T.detail >= 3) out.win.push([a, c2, b.z0, b.h]);
    }
  }
  const roof = b.ruin ? 'none' : b.roof;
  if (roof === 'hip' || roof === 'gable') {
    const longA = b.hu >= b.hv, rz = z1 + b.rise;
    const ctr = [b.u, b.v], e = longA ? [Math.cos(b.a), Math.sin(b.a)] : [-Math.sin(b.a), Math.cos(b.a)];
    const half = longA ? b.hu : b.hv, short = longA ? b.hv : b.hu, k = roof === 'gable' ? half : Math.max(0, half - short);
    const R0 = P2(T, ctr[0] - e[0] * k, ctr[1] - e[1] * k, rz), R1 = P2(T, ctr[0] + e[0] * k, ctr[1] + e[1] * k, rz);
    // faces per edge (edges 0:−b, 1:+a, 2:+b, 3:−a in the box frame)
    const nrm = [[sa, -ca], [ca, sa], [-sa, ca], [-ca, -sa]];
    const sh = roofShades(b.roofc);
    const faces = [];
    for (let i = 0; i < 4; i++) {
      const p0 = tp[i], p1 = tp[(i + 1) % 4], n = nrm[i];
      const alongLong = longA ? (i === 0 || i === 2) : (i === 1 || i === 3);
      let poly;
      if (alongLong) poly = (longA ? i === 0 : i === 1) ? [p0, p1, R1, R0] : [p0, p1, R0, R1];
      else poly = [p0, p1, (longA ? i === 1 : i === 2) ? R1 : R0];
      const d = n[0] * LIGHT[0] + n[1] * LIGHT[1];
      let col;
      if (roof === 'gable' && !alongLong) { const [lit, dark] = sideCols(b.wall); col = d > 0 ? lit : dark; }
      else col = d > 0.3 ? sh[0] : d < -0.3 ? sh[2] : sh[1];
      faces.push([n[1] > 0 ? 1 : 2, col, poly]);
    }
    for (const f of faces) out.push(f);
    if (b.court > 0) { const cq = C.map(q => P2(T, b.u + (q[0] - b.u) * b.court, b.v + (q[1] - b.v) * b.court, z1 + b.rise * 0.45)); out.push([3, b.courtCol || COURT, cq]); }
    trackTop(T, [R0, R1]);
  } else {
    out.push([1, roof === 'none' ? mix(b.wall, '#a39886', 0.55) : b.roofc, tp]);
    if (b.court > 0 && roof !== 'none') { const cq = C.map(q => P2(T, b.u + (q[0] - b.u) * b.court, b.v + (q[1] - b.v) * b.court, z1)); out.push([3, b.courtCol || COURT, cq]); }
    if (b.upper) { const s = b.upper; const C2 = { ...b, hu: b.hu * s, hv: b.hv * s, u: b.u + (b.hu - b.hu * s) * Math.cos(b.a) * 0.6, v: b.v + (b.hu - b.hu * s) * Math.sin(b.a) * 0.6, z0: z1, h: b.h * 0.6, upper: 0, court: 0 }; boxPolys(T, C2, out); }
    trackTop(T, tp);
  }
  return base;
}
function boxScreenY(T, b) { const C = boxGeom(T, b); let m = -Infinity; for (const q of C) { const y = T.pr.y(q[1], b.z0); if (y > m) m = y; } return m; }
/** Band-batched painter for many boxes, interleaving depth items (trees, features, walls). */
function paintBoxes(T, boxes, items) {
  const c = T.c;
  for (const b of boxes) b.y = boxScreenY(T, b);
  boxes.sort((a, b) => a.y - b.y); items.sort((a, b) => a.y - b.y);
  const band = Math.max(6, T.pr.Rs * 0.05);
  let i = 0, j = 0; const nb = boxes.length, ni = items.length;
  while (i < nb || j < ni) {
    const y0 = Math.min(i < nb ? boxes[i].y : Infinity, j < ni ? items[j].y : Infinity), yEnd = y0 + band;
    const out = []; out.win = [];
    for (; i < nb && boxes[i].y < yEnd; i++) boxPolys(T, boxes[i], out);
    if (out.length) {
      drawPolys(c, out, T.lw, T.ol, false);
      if (out.win.length) { const wp = new Path2D(); for (const [a, b2, z0, h] of out.win) { const hp = h * T.pr.ZR; if (hp < 4.5 || Math.hypot(b2[0] - a[0], b2[1] - a[1]) < 5) continue; for (let z = hp * 0.32; z < hp - 1.4; z += Math.max(2.6, hp * 0.24)) { for (let t = 0.18; t < 0.86; t += 0.22) { const x = a[0] + (b2[0] - a[0]) * t, y = a[1] + (b2[1] - a[1]) * t - z; wp.moveTo(x, y); wp.lineTo(x + (b2[0] - a[0]) * 0.07, y + (b2[1] - a[1]) * 0.07); } } } c.lineWidth = 0.9; c.strokeStyle = 'rgba(58,36,22,.5)'; c.stroke(wp); }
    }
    for (; j < ni && items[j].y < yEnd; j++) { try { items[j].draw(c); } catch (e) { warnOnce('item:' + (e && e.message), 'item draw failed', e); } }
  }
}

/* ---- trees (cheap vector, palette species) ---- */
function treeItem(T, u, v, z, size, species, k = 0) {
  const [x, y] = P2(T, u, v, z), s = Math.max(1.2, size);
  const d0 = T.detail === 0;
  const it = {
    y, top: y - s * 2.2, draw: c => {
      if (d0 || s < 2.2) { const rr = d0 ? Math.min(s * 0.55, 1.6) : s * 0.85; c.beginPath(); c.arc(x, y - rr * 0.8, rr, 0, TAU); c.fillStyle = species === 'palm' ? '#6f8f3a' : k > 0.5 ? '#4d7432' : '#5f8a3a'; c.fill(); return; }
      c.lineWidth = Math.max(0.5, s * 0.12); c.strokeStyle = 'rgba(40,30,16,.75)';
      if (species === 'cypress') { c.beginPath(); c.ellipse(x, y - s * 1.3, s * 0.42, s * 1.35, 0, 0, TAU); c.fillStyle = '#33502b'; c.fill(); c.stroke(); c.beginPath(); c.ellipse(x - s * 0.12, y - s * 1.5, s * 0.15, s * 0.8, 0, 0, TAU); c.fillStyle = 'rgba(120,160,80,.45)'; c.fill(); return; }
      if (species === 'palm') {
        c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + s * 0.3, y - s * 1.2, x + s * 0.15, y - s * 2); c.strokeStyle = '#6b4a2a'; c.lineWidth = Math.max(0.7, s * 0.18); c.stroke();
        const hx = x + s * 0.15, hy = y - s * 2; c.strokeStyle = '#4f7a2c'; c.lineWidth = Math.max(0.8, s * 0.22);
        for (let f = 0; f < 6; f++) { const a = -Math.PI / 2 + (f - 2.5) * 0.55; c.beginPath(); c.moveTo(hx, hy); c.quadraticCurveTo(hx + Math.cos(a) * s * 0.7, hy + Math.sin(a) * s * 0.5 - s * 0.15, hx + Math.cos(a) * s * 1.1, hy + Math.sin(a) * s * 0.4 + s * 0.35); c.stroke(); }
        return;
      }
      if (species === 'pine') { // umbrella pine
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + s * 0.1, y - s * 1.3); c.strokeStyle = '#5c3a1e'; c.lineWidth = Math.max(0.6, s * 0.16); c.stroke();
        c.beginPath(); c.ellipse(x + s * 0.1, y - s * 1.55, s * 1.05, s * 0.5, 0, 0, TAU); c.fillStyle = '#3f5a2e'; c.fill(); c.lineWidth = Math.max(0.5, s * 0.1); c.strokeStyle = 'rgba(30,24,12,.7)'; c.stroke();
        c.beginPath(); c.ellipse(x - s * 0.15, y - s * 1.7, s * 0.6, s * 0.25, 0, 0, TAU); c.fillStyle = 'rgba(125,154,82,.75)'; c.fill(); return;
      }
      const col = species === 'olive' ? ['#7f9a5a', '#5c7340'] : species === 'round' ? ['#5f8a3a', '#3e6326'] : ['#6a9440', '#3f6a2a'];
      c.beginPath(); c.arc(x, y - s * 0.95, s * 0.95, 0, TAU); c.fillStyle = col[1]; c.fill(); c.stroke();
      c.beginPath(); c.arc(x - s * 0.25, y - s * 1.15, s * 0.55, 0, TAU); c.fillStyle = col[0]; c.fill();
    },
  };
  T.items.push(it); if (it.top < T.top) T.top = it.top;
  return it;
}
const speciesOf = (pal, k) => pal.tree === 'pine' ? (k < 0.35 ? 'cypress' : k < 0.7 ? 'pine' : 'round') : pal.tree === 'palm' ? (k < 0.6 ? 'palm' : 'olive') : pal.tree === 'olive' ? (k < 0.3 ? 'cypress' : 'olive') : k < 0.15 ? 'cypress' : 'round';

/* ================================================================== ground pass */
function hexPath(cx, cy, R) { const p = new Path2D(); for (let k = 0; k < 6; k++) { const a = (90 + 60 * k) * D2R; const x = cx + Math.cos(a) * R, y = cy - Math.sin(a) * R; k ? p.lineTo(x, y) : p.moveTo(x, y); } p.closePath(); return p; }
function paintBase(T, o = {}) {
  const { c, pr, L, pal } = T, ext = o.ext ?? L.ext;
  c.save();
  c.clip(hexPath(pr.ax, pr.ay, pr.Rs * 0.97));
  // v7 lawn (usaciv paintGrid step 1): no pad, no rim — a radial ground opaque in the middle, feathered out to nothing at
  // about 0.88 R, so the town blends into the terrain around it. Hamlets get a fainter, smaller patch (usaciv village art
  // stands straight on the terrain).
  const village = !!L.village;
  const rad = (village ? Math.min(0.88, ext + 0.3) : 0.88) * pr.Rs;
  const A = o.alpha ?? (village ? 0.55 : 0.94), col = pal.ground, col2 = pal.ground2;
  const cy0 = pr.ay + G0 * pr.Rs * 0.5;
  const g = c.createRadialGradient(pr.ax, cy0, rad * 0.05, pr.ax, cy0, rad);
  const mid = village ? 0.45 : clamp(0.5 + ext * 0.2, 0.55, 0.72);
  g.addColorStop(0, rgbaOf(col, A)); g.addColorStop(mid, rgbaOf(col2, A * 0.9)); g.addColorStop(0.86, rgbaOf(col2, A * 0.25)); g.addColorStop(1, rgbaOf(col2, 0));
  c.fillStyle = g; c.fillRect(pr.ax - rad, cy0 - rad, rad * 2, rad * 2);
  // soft seeded mottles
  const r = mulberry(L.seed ^ 0x3077);
  for (let k = 0; k < 8; k++) { const a = r() * TAU, d = r() * ext * 0.9, [x, y] = P2(T, Math.cos(a) * d, Math.sin(a) * d, 0), rr = (0.08 + r() * 0.12) * pr.K; c.beginPath(); c.ellipse(x, y, rr, rr * Q, 0, 0, TAU); c.fillStyle = k % 2 ? 'rgba(255,248,226,.08)' : 'rgba(90,64,30,.07)'; c.fill(); }
  // sea side: real terrain water shows through, plus a light schematic water tint feathered out (SPEC §8.2)
  if (L.sea) {
    const s = L.sea, px = -s.ny, py = s.nx, d0 = s.d - 0.015;
    const poly = [[s.nx * d0 + px * 2, s.ny * d0 + py * 2], [s.nx * d0 - px * 2, s.ny * d0 - py * 2], [s.nx * 3 - px * 2, s.ny * 3 - py * 2], [s.nx * 3 + px * 2, s.ny * 3 + py * 2]].map(q => P2(T, q[0], q[1], 0));
    c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; c.fill(pathOf(poly)); c.globalCompositeOperation = 'source-over';
    // only a narrow shore tint: a wide hex-clipped tint read as a blue wedge wherever the real coast differs (QA v6)
    // the gradient runs along the SCREEN normal of the screen shore line: the ground is squashed (Q), so the unit-space
    // normal is not perpendicular on screen and the band before its start stop used to fill a slanted blue wedge
    const [x0, y0] = P2(T, s.nx * s.d, s.ny * s.d, 0), [xs, ys] = P2(T, s.nx * (s.d + 0.09), s.ny * (s.d + 0.09), 0);
    const [ea, eb] = [P2(T, s.nx * s.d + px, s.ny * s.d + py, 0), P2(T, s.nx * s.d - px, s.ny * s.d - py, 0)];
    let tx = eb[0] - ea[0], ty = eb[1] - ea[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    let nx2 = -ty, ny2 = tx; if ((xs - x0) * nx2 + (ys - y0) * ny2 < 0) { nx2 = -nx2; ny2 = -ny2; }
    const band = Math.max(2, Math.abs((xs - x0) * nx2 + (ys - y0) * ny2)), x1 = x0 + nx2 * band, y1 = y0 + ny2 * band;
    const wg = c.createLinearGradient(x0, y0, x1, y1); wg.addColorStop(0, 'rgba(63,138,168,.5)'); wg.addColorStop(1, 'rgba(63,138,168,0)');
    c.fillStyle = wg; c.fill(pathOf(poly));
    c.beginPath(); const q0 = P2(T, s.nx * s.d + px * 1.5, s.ny * s.d + py * 1.5, 0), q1 = P2(T, s.nx * s.d - px * 1.5, s.ny * s.d - py * 1.5, 0); c.moveTo(q0[0], q0[1]); c.lineTo(q1[0], q1[1]); c.strokeStyle = 'rgba(223,241,246,.55)'; c.lineWidth = Math.max(0.8, pr.Rs * 0.012); c.stroke();
  }
  c.restore();
}
const RGBA = new Map();
function tallHexPath(ax, ay, Rs) { const k = 0.965, p = new Path2D(); [[-COS30, -1.0], [0, -1.5], [COS30, -1.0], [COS30, 0.5], [0, 1], [-COS30, 0.5]].forEach(([x, y], i) => { const X = ax + x * Rs * k, Y = ay + y * Rs * k; i ? p.lineTo(X, Y) : p.moveTo(X, Y); }); p.closePath(); return p; }
function rgbaOf(col, a) { const k = col + '|' + a.toFixed(3); let v = RGBA.get(k); if (!v) { const [r, g, b] = hex2rgb(col); v = `rgba(${r},${g},${b},${a.toFixed(3)})`; RGBA.set(k, v); if (RGBA.size > 4000) RGBA.clear(); } return v; }

function paintFields(T) {
  const { c, L, pal } = T; if (!L.fields.length) return;
  const byCol = new Map();
  for (const F of L.fields) {
    const n = 3, s = F.s * 0.94;
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * s / n, a = F.a + (F.k > 0.5 ? Math.PI / 2 : 0);
      const q = rot2(0, off, a), poly = rectPoly(F.u + q[0], F.v + q[1], s, s / n * 0.86, a).map(p => P2(T, p[0], p[1], 0));
      const col = pal.field[(F.col + k) % pal.field.length]; let p = byCol.get(col); if (!p) { p = new Path2D(); byCol.set(col, p); } addPoly(p, poly);
    }
  }
  c.globalAlpha = 0.8; for (const [col, p] of byCol) { c.fillStyle = col; c.fill(p); } c.globalAlpha = 1;
  if (L.arch.olives && T.detail >= 1) { // olive groves: rows of dots
    const p = new Path2D(), rr = Math.max(0.6, L.p * T.pr.K * 0.07);
    for (const F of L.fields) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const q = rot2(a * F.s * 0.3, b * F.s * 0.3, F.a), [x, y] = P2(T, F.u + q[0], F.v + q[1], 0); p.moveTo(x + rr, y); p.arc(x, y, rr, 0, TAU); }
    c.fillStyle = '#56703a'; c.fill(p);
  }
}
function paintTerraces(T) {
  const { L, pal } = T; if (!L.terr) return;
  const t = L.terr, rock = t.rock ? '#a89070' : mix(pal.ground2, '#7f6a46', 0.5);
  for (let k = 0; k < t.rings.length; k++) {
    const P = prismPolys(T, t.rings[k], k * t.dz, t.dz, rock, mix(pal.ground, '#f4e9cc', 0.12 + k * 0.05), { smooth: true });
    drawPolys(T.c, P.out, T.detail >= 1 ? 0.5 : 0, 'rgba(70,52,30,.45)', true);
  }
}
function paintPad(T, blocks) {
  const { c, L, pr, pal, detail } = T; if (!blocks.length) return;
  const pad = new Path2D(), pave = new Path2D(), gard = new Path2D(), rub = new Path2D();
  for (const b of blocks) {
    const C = boxGeom(T, { ...b, hu: b.su / 2 * 1.04, hv: b.sv / 2 * 1.04 }).map(q => P2(T, q[0], q[1], b.z0));
    addPoly(pad, C); if (C[2][1] > T.bottom) T.bottom = Math.max(...C.map(q => q[1]));
    if (detail >= 1) { const C2 = boxGeom(T, { ...b, hu: b.su / 2 * 0.88, hv: b.sv / 2 * 0.88 }).map(q => P2(T, q[0], q[1], b.z0)); addPoly(b.type === 'garden' ? gard : b.dmg === 'rubble' ? rub : pave, C2); }
  }
  // v7: the street network between the blocks only (no pad halo / rim)
  c.fillStyle = L.ruin ? mix(pal.street, '#8d877c', 0.5) : pal.street; c.fill(pad); void pr;
  if (detail >= 1) { c.fillStyle = pal.pave; c.fill(pave); c.fillStyle = pal.garden; c.fill(gard); c.fillStyle = '#a39581'; c.fill(rub); }
  else { const gp = new Path2D(); for (const b of blocks) if (b.type === 'garden') addPoly(gp, boxGeom(T, { ...b, hu: b.su / 2 * 0.9, hv: b.sv / 2 * 0.9 }).map(q => P2(T, q[0], q[1], b.z0))); c.fillStyle = pal.garden; c.fill(gp); }
}
function strokeLine(T, line, wUnits, col, o = {}) {
  const { c, pr } = T; const pts = line.map(q => P2(T, q[0], q[1], o.z || 0));
  c.beginPath(); pts.forEach((q, k) => (k ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
  c.lineCap = o.cap || 'round'; c.lineJoin = 'round';
  if (o.edge) { c.strokeStyle = o.edge; c.lineWidth = Math.max(o.min ?? 1, wUnits * pr.K) + (o.edgeW ?? 1.4); c.stroke(); }
  c.strokeStyle = col; c.lineWidth = Math.max(o.min ?? 0.8, wUnits * pr.K); c.stroke();
}
function paintStreets(T) {
  const { L, pal, detail, c, pr } = T;
  for (const s of L.roads) {
    const pts = s.line.map(q => P2(T, q[0], q[1], 0));
    const g = c.createLinearGradient(pts[0][0], pts[0][1], pts[pts.length - 1][0], pts[pts.length - 1][1]);
    const col = L.ruin ? '#8d877c' : pal.street; g.addColorStop(0, rgbaOf(col, 0.95)); g.addColorStop(0.75, rgbaOf(col, 0.8)); g.addColorStop(1, rgbaOf(col, 0));
    c.beginPath(); pts.forEach((q, k) => (k ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); c.strokeStyle = g; c.lineWidth = Math.max(1, s.w * pr.K); c.lineCap = 'butt'; c.stroke();
  }
  if (detail >= 1) for (const s of L.streets) strokeLine(T, s.line, s.w * 0.9, mix(pal.pave, pal.street, 0.25), { min: 0.8 });
}
function paintRiver(T) {
  const { L, pal, detail, c, pr } = T; if (!L.river) return;
  c.save(); c.clip(hexPath(pr.ax, pr.ay, pr.Rs * 0.985));
  strokeLine(T, L.river.line, L.river.w * 1.25, '#bfae86', { min: 2 });
  // v7 rivers: the map's river palette (water.js RIVER) so the town river continues the ribbon in the same blue
  strokeLine(T, L.river.line, L.river.w * 1.08, '#3d6f92', { min: 1.6 });
  strokeLine(T, L.river.line, L.river.w, '#5fa6d6', { min: 1.4 });
  if (detail >= 2) strokeLine(T, L.river.line, L.river.w * 0.25, 'rgba(223,241,246,.35)', { min: 0.6 });
  c.restore();
}

/* ================================================================== fabric (lots → boxes, merged by zoom, SPEC §4.4) */
function fabric(T) {
  const { L, pr, detail, pal } = T;
  const floor = detail === 0 ? (pr.Rs < 20 ? 2.8 : 4.5) : 7;
  let m = 1; while (L.p * m * pr.K < floor * 0.92 && m < 16) m *= 2;
  let lots = L.lots;
  if (m > 1) {
    const G = new Map();
    for (const l of L.lots) { const k = Math.floor(l.i / m) + ',' + Math.floor(l.j / m); let g = G.get(k); if (!g) { g = []; G.set(k, g); } g.push(l); }
    lots = [];
    for (const g of G.values()) {
      if (g.length < Math.max(1, m * m * 0.28)) continue;
      let u = 0, v = 0, z0 = 0, h = 0; const cnt = {};
      for (const l of g) { u += l.u; v += l.v; z0 += l.z0; h = Math.max(h, l.h); cnt[l.type] = (cnt[l.type] || 0) + 1; }
      const n = g.length, type = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0], side = Math.sqrt(n) * 0.98;
      const f = g[0];
      lots.push({ ...f, u: u / n, v: v / n, z0: z0 / n, su: L.pu * side, sv: L.pv * side, type: type === 'garden' && n > 2 ? 'house' : type, h: h * (type === 'insula' ? 1 : 0.95), dmg: g.find(l => l.dmg)?.dmg, merged: m });
    }
  }
  const pitchPx = L.p * pr.K * m;
  paintPad(T, lots);
  const boxes = [];
  const gap = detail === 0 ? 0.12 : 0.24;
  const roofKind = L.arch.roof === 'flat' || pal.roofKind === 'flat' ? 'flat' : L.arch.roof || pal.roofKind;
  const walls = pal.walls;
  for (const l of lots) {
    const r = mulberry(l.rng);
    const hu = l.su / 2 * (1 - gap), hv = l.sv / 2 * (1 - gap);
    let wall = l.brick ? pal.brick : walls[l.col % walls.length], roofc = l.k < 0.5 ? pal.roof : pal.roof2;
    const box = { u: l.u, v: l.v, hu, hv, a: l.a, z0: l.z0, h: l.h, roof: roofKind, rise: 0, wall, roofc, court: 0, ruin: !!l.ruin };
    const riseOf = (b, k) => Math.min(b.hu, b.hv) * k * (l.merged >= 2 ? 0.42 : 1);
    if (l.dmg === 'rubble') { rubble(T, l.u, l.v, l.z0, Math.min(hu, hv), r); continue; }
    switch (l.type) {
      case 'garden': { const n = pitchPx > 9 ? 2 : 1; for (let t = 0; t < n; t++) treeItem(T, l.u + (r() - 0.5) * hu, l.v + (r() - 0.5) * hv, l.z0, clamp(pitchPx * 0.22, 1.2, 6), speciesOf(pal, r()), r()); continue; }
      case 'insula': box.rise = roofKind === 'flat' ? 0 : riseOf(box, 0.42); box.win = true; if (detail >= 2 && pitchPx > 10) { box.court = 0.3; } break;
      case 'domus': box.rise = roofKind === 'flat' ? 0 : riseOf(box, 0.5); if (detail >= 1 && pitchPx > 7) { box.court = 0.46; box.courtCol = detail >= 2 ? '#7c9a4e' : undefined; } break;
      case 'flat': box.roof = 'flat'; box.roofc = mix(wall, pal.flat, 0.6); if (r() < 0.3 && detail >= 2) box.court = 0.32; else if (r() < 0.3) box.upper = 0.55; break;
      case 'court': box.roof = 'flat'; box.wall = r() < 0.5 ? '#efe7d4' : wall; box.roofc = mix(box.wall, '#f5efe0', 0.4); box.court = detail >= 1 ? 0.42 : 0; break;
      case 'cube': box.roof = 'flat'; box.wall = r() < 0.75 ? '#f6f1e6' : '#ebe2cf'; box.roofc = '#fbf8f0'; box.hu *= 0.8; box.hv *= 0.8; if (r() < 0.25) box.upper = 0.5; break;
      case 'timber': box.roof = 'gable'; box.wall = pal.walls[3] || wall; box.rise = riseOf(box, 0.62); box.roofc = r() < 0.55 ? pal.roof : pal.roof2; if (L.archId === 'castrum_canabae') { box.hv *= 0.7; box.wall = '#e6d8b8'; box.roofc = r() < 0.5 ? '#8a7a5a' : '#7d6a55'; } break;
      case 'workshop': box.roof = 'gable'; box.roofc = '#5f564c'; box.wall = mix(wall, '#7d6a55', 0.4); box.rise = riseOf(box, 0.6); box.hv *= 0.6; break;
      default: box.rise = roofKind === 'flat' ? 0 : riseOf(box, roofKind === 'gable' ? 0.7 : 0.5);
    }
    if (box.roof === 'flat') box.rise = 0;
    // a merged block (zoomed out) reads as a courtyard block, not one giant house
    if (l.merged >= 2 && detail >= 1 && !box.court && l.type !== 'cube' && l.type !== 'timber' && l.type !== 'workshop' && l.type !== 'flat') { box.court = l.merged >= 4 ? 0.5 : 0.4; if (l.type === 'domus' && detail >= 2) box.courtCol = '#7c9a4e'; }
    if (l.ruin) { box.h *= 0.45; box.roof = 'none'; box.court = 0; }
    if (l.dmg === 'burnt') { box.roof = 'flat'; box.roofc = '#4a3a30'; box.h *= 0.75; box.court = 0; box.wall = mix(box.wall, '#6a5a4c', 0.45); }
    // split houses into parcels when large on screen
    if ((l.type === 'house' || l.type === 'timber' || l.type === 'flat') && detail >= 2 && pitchPx >= 14) {
      const pcs = TA.parcels(l.rng % 509, pitchPx >= 28 ? 2 : 1);
      for (const q of pcs) {
        const d = rot2(q.cu * l.su, q.cv * l.sv, l.a);
        const b2 = { ...box, u: l.u + d[0], v: l.v + d[1], hu: q.su * l.su / 2 * 0.82, hv: q.sv * l.sv / 2 * 0.82, h: box.h * (0.75 + q.r * 0.5), court: 0, upper: 0 };
        b2.rise = b2.roof === 'flat' || b2.roof === 'none' ? 0 : Math.min(b2.hu, b2.hv) * (b2.roof === 'gable' ? 0.75 : 0.5);
        if (q.r < 0.12 && box.roof !== 'flat') { treeItem(T, b2.u, b2.v, l.z0, clamp(pitchPx * 0.1, 1.2, 5), speciesOf(pal, q.r * 8), q.r); continue; }
        boxes.push(b2);
      }
      continue;
    }
    boxes.push(box);
    if (l.dmg === 'scaffold') scaffold(T, box);
  }
  // fringe: trees and huts dissolving the town into its hex
  for (const f of L.fringe) {
    if (f.t === 'tree' && detail === 0 && f.k > 0.5) continue;
    if (f.t === 'tree') treeItem(T, f.u, f.v, 0, clamp(L.p * pr.K * 0.3, 1.2, 6), speciesOf(pal, f.k), f.k);
    else if (pitchPx > 4) { const s = L.p * 0.22; boxes.push({ u: f.u, v: f.v, hu: s, hv: s * 0.8, a: f.a, z0: 0, h: ST * 0.9, roof: pal.roofKind === 'flat' ? 'flat' : 'hip', rise: s * 0.5, wall: walls[(f.k * 4) | 0], roofc: pal.roof2, court: 0 }); }
  }
  for (const b of boxes) shadowOf(T, boxGeom(T, b).map(q => P2(T, q[0], q[1], b.z0)), (b.h + b.rise * 0.5) * pr.ZR);
  return boxes;
}
function rubble(T, u, v, z, s, r) {
  const { pr } = T, n = 4, pts = [];
  for (let k = 0; k < n; k++) pts.push([u + (r() - 0.5) * s * 1.6, v + (r() - 0.5) * s * 1.6]);
  const [x, y] = P2(T, u, v, z);
  T.items.push({
    y, draw: c => {
      c.beginPath(); c.ellipse(x, y, s * pr.K * 0.9, s * pr.KQ * 0.9, 0, 0, TAU); c.fillStyle = 'rgba(150,138,118,.85)'; c.fill();
      for (const q of pts) { const [a, b] = P2(T, q[0], q[1], z), rr = Math.max(0.6, s * pr.K * 0.22); c.beginPath(); c.moveTo(a - rr, b); c.lineTo(a, b - rr * 0.9); c.lineTo(a + rr, b); c.closePath(); c.fillStyle = '#b8aa90'; c.fill(); c.lineWidth = 0.4; c.strokeStyle = 'rgba(60,44,28,.6)'; c.stroke(); }
    },
  });
}
function scaffold(T, b) {
  if (T.detail < 2) return;
  const C = boxGeom(T, b), top = b.z0 + b.h * 1.15;
  const base = C.map(q => P2(T, q[0], q[1], b.z0)), tp = C.map(q => P2(T, q[0], q[1], top));
  const y = Math.max(...base.map(q => q[1])) + 0.2;
  T.items.push({
    y, draw: c => {
      c.beginPath();
      for (let k = 0; k < 4; k++) { const a = base[k], t = tp[k]; c.moveTo(a[0], a[1]); c.lineTo(t[0], t[1]); }
      for (let s = 0.33; s <= 1; s += 0.33) for (let k = 0; k < 4; k++) { const a = base[k], b2 = base[(k + 1) % 4], t = tp[k], t2 = tp[(k + 1) % 4]; c.moveTo(lerp(a[0], t[0], s), lerp(a[1], t[1], s)); c.lineTo(lerp(b2[0], t2[0], s), lerp(b2[1], t2[1], s)); }
      c.strokeStyle = 'rgba(120,84,44,.9)'; c.lineWidth = 0.6; c.stroke();
    },
  });
}

/* ================================================================== feature primitives (SPEC §5.3 closed set) */
function marbleOf(T) { return T.pal.marble || '#f2ece0'; }
function featScale(T, F) {
  // legibility floor for the hero at mini zoom (≥ 9 px), MODELED; never applied above detail 1
  if (T.detail > 1 || F.line) return 1;
  const px = Math.max(F.w, F.h) * T.pr.K, want = F.rank === 0 || F.hero === 1 ? 9 : 0;
  return want && px < want ? Math.min(3, want / Math.max(px, 0.5)) : 1;
}
function stateMod(F) { return F.state === 'ruin' ? { h: 0.35, roof: false } : F.state === 'building' ? { h: 0.75, roof: false, scaffold: true } : F.state === 'damaged' ? { h: 1, roof: true, damaged: true } : { h: 1, roof: true }; }
/** Box primitive used by many features: footprint (units, rect), walls + roof. Pushed as an item (not band batched). */
function boxItem(T, b, o = {}) {
  const out = []; out.win = [];
  const base = boxPolys(T, b, out);
  shadowOf(T, base, (b.h + (b.rise || 0) * 0.5) * T.pr.ZR);
  const y = Math.max(...base.map(q => q[1]));
  const it = { y: y + (o.dy || 0), draw: c => { drawPolys(c, out, o.lw ?? T.lw, T.ol, false); o.after && o.after(c, base); } };
  if (!o.noPush) T.items.push(it);
  return it;
}
function ellipsePrism(T, cu, cv, rx, ry, a, z0, h, wall, top, o = {}) { return prismItem(T, ellPoly(cu, cv, rx, ry, a, o.n || 28), z0, h, wall, top, { smooth: true, ...o }); }

const FEATURE_PAINTERS = {
  temple(T, F, k) {
    const sm = stateMod(F), M = marbleOf(T), pal = T.pal;
    if (F.f.pylon || T.L.archId === 'nile_town' && !/caesar|sebast|capitol|roman/i.test(F.kind + ' ' + F.name) && F === T.L.feats.find(G => G.prim === 'temple')) return pylon(T, F, k);
    if (F.f.fanum) return fanum(T, F, k);
    const round = F.f.round || /tholos|round/i.test(F.kind);
    const z = F.z * sm.h, zp = F.z * 0.28;
    if (round) {
      const R = Math.max(F.w, F.h) / 2 * k;
      ellipsePrism(T, F.u, F.v, R, R, 0, F.base, zp, pal.stone, lt(pal.stone, 0.2), { n: 20 });
      ellipsePrism(T, F.u, F.v, R * 0.82, R * 0.82, 0, F.base + zp, z * 0.6, M, M, { n: 20, dy: 0.1, after: (c, P) => columnsOn(T, c, P, 10) });
      if (sm.roof) cone(T, F.u, F.v, R * 0.9, F.base + zp + z * 0.6, z * 0.35, pal.templeRoof, 0.2);
      return;
    }
    const long = F.h >= F.w, hu = F.w / 2 * k, hv = F.h / 2 * k;
    // podium
    boxItem(T, { u: F.u, v: F.v, hu, hv, a: F.a, z0: F.base, h: zp, roof: 'flat', rise: 0, wall: pal.stone, roofc: lt(pal.stone, 0.25) });
    // peristyle body with gable roof along the long axis
    const roofc = /capitol/i.test(F.kind + F.name) ? '#d8b25a' : pal.templeRoof;
    const body = { u: F.u, v: F.v, hu: hu * 0.86, hv: hv * 0.86, a: F.a, z0: F.base + zp, h: z * 0.62, roof: sm.roof ? 'gable' : 'flat', rise: Math.min(hu, hv) * 0.5, wall: M, roofc: sm.roof ? roofc : lt(M, 0.1) };
    boxItem(T, body, { dy: 0.1, after: (c, base) => { if (T.detail >= 1) colonnadeOnBox(T, c, body); if (sm.damaged) roofHole(T, c, body); if (sm.scaffold) scaffoldNow(T, c, body); } });
    if (F.f.triple && T.detail >= 1) { /* capitolium: three cellae read as a wider temple; nothing more at this scale */ }
    if (long === undefined) return;
  },
  precinct(T, F, k) {
    const pal = T.pal, P = rectPoly(F.u, F.v, F.w * k, F.h * k, F.a);
    T.ground.push(() => { const pts = P.map(q => P2(T, q[0], q[1], F.base)); T.c.fillStyle = pal.forum; T.c.fill(pathOf(pts)); T.c.lineWidth = Math.max(0.6, T.lw); T.c.strokeStyle = 'rgba(120,100,70,.55)'; T.c.stroke(pathOf(pts)); });
    // stoa ring: four porticoes
    const sw = Math.min(F.w, F.h) * k * 0.1;
    stoaRing(T, F.u, F.v, F.w * k, F.h * k, F.a, F.base, F.z * 0.55, sw);
    if (F.f.inner === 'temple' || !T.L.feats.some(G => G !== F && G.prim === 'temple' && pip(G.u, G.v, P))) {
      const t = { ...F, prim: 'temple', w: F.w * 0.32, h: F.h * 0.42, z: 0.085, u: F.u + rot2(0, F.h * 0.08 * k, F.a)[0], v: F.v + rot2(0, F.h * 0.08 * k, F.a)[1], f: { ...F.f, pylon: false } };
      FEATURE_PAINTERS.temple(T, t, k);
      const al = rot2(0, -F.h * 0.25 * k, F.a); boxItem(T, { u: F.u + al[0], v: F.v + al[1], hu: F.w * 0.04 * k, hv: F.w * 0.03 * k, a: F.a, z0: F.base, h: 0.012, roof: 'flat', wall: marbleOf(T), roofc: '#d9c9a8' });
    }
  },
  paved(T, F, k) {
    const pal = T.pal, P = rectPoly(F.u, F.v, F.w * k, F.h * k, F.a), z0 = F.base;
    if (F.f.terrace) prismItem(T, rectPoly(F.u, F.v, F.w * k * 1.08, F.h * k * 1.1, F.a), z0, 0.014, '#cdb88c', pal.forum, { dy: -999 });
    T.ground.push(() => { const pts = P.map(q => P2(T, q[0], q[1], z0 + (F.f.terrace ? 0.014 : 0))); T.c.fillStyle = pal.forum; T.c.fill(pathOf(pts)); if (T.detail >= 1) { T.c.lineWidth = 0.8; T.c.strokeStyle = pal.kerb; T.c.stroke(pathOf(pts)); } });
    if (T.detail >= 1) { // porticoes along the long sides (+ stoa ring for an agora)
      const sw = Math.min(F.w, F.h) * k * 0.12, zz = z0 + (F.f.terrace ? 0.014 : 0);
      if (F.f.stoa || F.kind === 'agora') stoaRing(T, F.u, F.v, F.w * k, F.h * k, F.a, zz, 0.03, sw);
      else for (const s of [-1, 1]) { const long = F.w >= F.h, d = long ? rot2(0, s * (F.h * k / 2 - sw / 2), F.a) : rot2(s * (F.w * k / 2 - sw / 2), 0, F.a); boxItem(T, { u: F.u + d[0], v: F.v + d[1], hu: long ? F.w * k / 2 : sw / 2, hv: long ? sw / 2 : F.h * k / 2, a: F.a, z0: zz, h: 0.026, roof: 'hip', rise: sw * 0.3, wall: marbleOf(T), roofc: pal.roof2 }, { after: (c) => {} }); }
    }
    if (T.detail >= 2) { const [x, y] = P2(T, F.u, F.v, z0); T.items.push({ y, draw: c => { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 0.05 * T.pr.ZR); c.strokeStyle = '#efe7d4'; c.lineWidth = Math.max(1, T.pr.Rs * 0.012); c.stroke(); c.beginPath(); c.arc(x, y - 0.05 * T.pr.ZR, Math.max(1, T.pr.Rs * 0.01), 0, TAU); c.fillStyle = '#9a6b2a'; c.fill(); } }); }
  },
  theatre(T, F, k) {
    const pal = T.pal, { st, R: R0 } = theatreFrame(F), R = R0 * k, z = F.z * stateMod(F).h;
    const span = F.f.gallo ? Math.PI * 1.35 : Math.PI, back = st + Math.PI, a0 = back - span / 2, a1 = back + span / 2;
    const roofed = F.f.roofed || /odeon|odeum/i.test(F.kind);
    const n = 16, bands = T.detail >= 2 ? 5 : T.detail >= 1 ? 3 : 2, rin = R * 0.3;
    const stone = F.f.gallo ? pal.stone : '#e8dcc0';
    const arcAt = (r, zz) => ellPoly(F.u, F.v, r, r, 0, n, a0, a1).map(q => P2(T, q[0], q[1], F.base + zz));
    const outerB = arcAt(R, 0), outerT = arcAt(R, z);
    const polys = [];
    // outer wall faces (only those facing the viewer)
    const cx = P2(T, F.u, F.v, F.base);
    for (let i = 0; i + 1 < outerB.length; i++) { const a = outerB[i], b = outerB[i + 1]; const nx = isFront(a[0], a[1], b[0], b[1], cx[0], cx[1]); if (nx == null) continue; polys.push([0, mix(stone, dk(stone, 0.3), (nx + 1) / 2), [a, b, outerT[i + 1], outerT[i]]]); }
    // stepped cavea
    for (let b = 0; b < bands; b++) {
      const r0 = lerp(R, rin, b / bands), r1 = lerp(R, rin, (b + 1) / bands), z0 = lerp(z, 0.004, b / bands), z1 = lerp(z, 0.004, (b + 1) / bands);
      const A = arcAt(r0, z0), B = arcAt(r1, z1).reverse();
      polys.push([1, b % 2 ? lt(stone, 0.1) : dk(stone, 0.06), A.concat(B)]);
    }
    polys.push([1, '#e9dcb8', arcAt(rin, 0.004).concat([P2(T, F.u, F.v, F.base + 0.004)])]);
    const all = outerB.concat(outerT); const yKey = Math.max(...outerB.map(q => q[1]), cx[1]);
    shadowOf(T, outerB.concat([cx]), z * T.pr.ZR * 0.7); trackTop(T, outerT);
    T.items.push({ y: yKey - 0.5, draw: c => { drawPolys(c, polys, T.lw, T.ol, true); } });
    // scaena along the diameter
    const sd = [Math.cos(st), Math.sin(st)], sc = [F.u + sd[0] * R * 0.08, F.v + sd[1] * R * 0.08];
    boxItem(T, { u: sc[0], v: sc[1], hu: R * (F.f.gallo ? 0.35 : 0.92), hv: R * 0.09, a: st + Math.PI / 2, z0: F.base, h: z * (F.f.gallo ? 0.4 : 0.82), roof: 'flat', wall: F.f.gallo ? pal.walls[1] : marbleOf(T), roofc: lt(stone, 0.1) });
    if (roofed) boxItem(T, { u: F.u - sd[0] * R * 0.3, v: F.v - sd[1] * R * 0.3, hu: R * 0.72, hv: R * 0.5, a: st + Math.PI / 2, z0: F.base, h: z * 1.0, roof: 'hip', rise: R * 0.28, wall: pal.walls[0], roofc: pal.templeRoof }, { dy: 0.4 });
    void all;
  },
  amphitheatre(T, F, k) {
    const pal = T.pal, rx = F.w / 2 * k, ry = F.h / 2 * k, z = F.z * stateMod(F).h, n = T.detail >= 2 ? 40 : 24;
    const trav = '#e8dcc0';
    const outer = ellPoly(F.u, F.v, rx, ry, F.a, n), inner = ellPoly(F.u, F.v, rx * 0.56, ry * 0.5, F.a, n), arena = ellPoly(F.u, F.v, rx * 0.52, ry * 0.46, F.a, n);
    const P = prismPolys(T, outer, F.base, z, trav, lt(trav, 0.12), { smooth: true });
    const innerT = inner.map(q => P2(T, q[0], q[1], F.base + z)), arenaP = arena.map(q => P2(T, q[0], q[1], F.base + z * 0.12));
    const mid = ellPoly(F.u, F.v, rx * 0.78, ry * 0.74, F.a, n).map(q => P2(T, q[0], q[1], F.base + z * 0.98));
    shadowOf(T, P.base, z * T.pr.ZR); trackTop(T, P.tp);
    T.items.push({
      y: Math.max(...P.base.map(q => q[1])), draw: c => {
        drawPolys(c, P.out, T.lw, T.ol, true);
        if (T.detail >= 1) arcades(T, c, P, F.state === 'ruin' ? 1 : 3, 'rgba(92,70,44,.55)');
        c.fillStyle = 'rgba(150,130,96,.35)'; c.fill(pathOf(mid));
        const ip = pathOf(innerT); c.fillStyle = '#a89470'; c.fill(ip);
        c.save(); c.clip(ip); c.fillStyle = '#e8d6a8'; c.fill(pathOf(arenaP)); c.restore();
        if (T.lw) { c.lineWidth = T.lw; c.strokeStyle = T.ol; c.stroke(ip); }
        if (F.state === 'damaged' || F.state === 'ruin') { c.fillStyle = 'rgba(120,100,70,.7)'; c.beginPath(); const q = P.tp[Math.floor(P.tp.length * 0.62)]; c.arc(q[0], q[1], Math.max(1, rx * T.pr.K * 0.18), 0, TAU); c.fill(); }
      },
    });
  },
  circus(T, F, k) {
    const pal = T.pal, len = Math.max(F.w, F.h) * k, wid = Math.min(F.w, F.h) * k, a = F.w >= F.h ? F.a : F.a + Math.PI / 2, z = Math.min(F.z, 0.035);
    const outer = stadiumPoly(F.u, F.v, len, wid, a, 10, true), track = stadiumPoly(F.u, F.v, len * 0.9, wid * 0.62, a, 10, true);
    const P = prismPolys(T, outer, F.base, z, '#e2d2ae', lt('#e8dcc0', 0.1), { smooth: true });
    const tr = track.map(q => P2(T, q[0], q[1], F.base + 0.002));
    shadowOf(T, P.base, z * T.pr.ZR); trackTop(T, P.tp);
    const isCircus = !/stadium/i.test(F.kind);
    T.items.push({
      y: Math.max(...P.base.map(q => q[1])), draw: c => {
        drawPolys(c, P.out, T.lw, T.ol, true);
        if (T.detail >= 1) arcades(T, c, P, 2, 'rgba(92,70,44,.45)');
        c.fillStyle = '#e6cf98'; c.fill(pathOf(tr)); if (T.lw) { c.lineWidth = T.lw; c.strokeStyle = 'rgba(110,84,50,.6)'; c.stroke(pathOf(tr)); }
        if (isCircus) { // spina with the obelisk
          const e = [Math.cos(a), Math.sin(a)], s0 = P2(T, F.u - e[0] * len * 0.3, F.v - e[1] * len * 0.3, F.base + 0.004), s1 = P2(T, F.u + e[0] * len * 0.3, F.v + e[1] * len * 0.3, F.base + 0.004);
          c.beginPath(); c.moveTo(s0[0], s0[1]); c.lineTo(s1[0], s1[1]); c.strokeStyle = '#f2ece0'; c.lineWidth = Math.max(1, wid * T.pr.K * 0.08); c.stroke();
          if (T.detail >= 2) { const m = P2(T, F.u, F.v, F.base), hh = 0.05 * T.pr.ZR; c.beginPath(); c.moveTo(m[0] - 0.8, m[1]); c.lineTo(m[0], m[1] - hh); c.lineTo(m[0] + 0.8, m[1]); c.fillStyle = '#d9c9a8'; c.fill(); }
        }
      },
    });
  },
  baths(T, F, k) {
    const pal = T.pal, hu = F.w / 2 * k, hv = F.h / 2 * k, z = F.z * stateMod(F).h;
    const wall = pal.brick || pal.walls[2];
    const main = { u: F.u, v: F.v + hv * 0.15, hu: hu * 0.82, hv: hv * 0.62, a: F.a, z0: F.base, h: z, roof: 'flat', wall, roofc: lt(wall, 0.32) };
    const pal2 = rectPoly(F.u, F.v, F.w * k, F.h * k, F.a);
    T.ground.push(() => { const pts = pal2.map(q => P2(T, q[0], q[1], F.base)); T.c.fillStyle = mix(pal.garden, pal.forum, 0.35); T.c.fill(pathOf(pts)); });
    boxItem(T, main, {
      after: (c) => {
        if (T.detail < 1) return;
        // vaults (light/dark stripes) and a dome
        const C = boxGeom(T, main), zt = main.z0 + main.h;
        for (let s = 0; s < 3; s++) { const t0 = -0.8 + s * 0.6, t1 = t0 + 0.35, e = [Math.cos(F.a), Math.sin(F.a)], f = [-Math.sin(F.a), Math.cos(F.a)]; const q = [[t0, -0.9], [t1, -0.9], [t1, 0.9], [t0, 0.9]].map(([x, y]) => P2(T, main.u + e[0] * x * main.hu + f[0] * y * main.hv, main.v + e[1] * x * main.hu + f[1] * y * main.hv, zt)); c.fillStyle = 'rgba(255,248,230,.35)'; c.fill(pathOf(q)); }
        const d = P2(T, main.u, main.v, zt), rr = Math.min(main.hu, main.hv) * 0.5 * T.pr.K;
        c.beginPath(); c.ellipse(d[0], d[1], rr, rr * 0.75, 0, Math.PI, TAU); c.fillStyle = lt(wall, 0.25); c.fill(); c.lineWidth = T.lw; c.strokeStyle = T.ol; if (T.lw) c.stroke();
        void C;
      },
    });
    if (F.f.pool || T.detail >= 2) { const q = rot2(0, -hv * 0.6, F.a); T.ground.push(() => { const pts = rectPoly(F.u + q[0], F.v + q[1], F.w * k * 0.5, F.h * k * 0.18, F.a).map(p => P2(T, p[0], p[1], F.base)); T.c.fillStyle = '#6fb0c8'; T.c.fill(pathOf(pts)); T.c.lineWidth = 0.8; T.c.strokeStyle = '#e8dcc0'; T.c.stroke(pathOf(pts)); }); }
  },
  hall(T, F, k) {
    const pal = T.pal, hu = F.w / 2 * k, hv = F.h / 2 * k, sm = stateMod(F), z = F.z * sm.h;
    const kind = String(F.kind || '').toLowerCase();
    const flat = pal.roofKind === 'flat';
    if (F.f.horrea || /horrea|warehouse|granar/.test(kind)) { boxItem(T, { u: F.u, v: F.v, hu, hv, a: F.a, z0: F.base, h: z * 0.7, roof: flat ? 'flat' : 'gable', rise: Math.min(hu, hv) * 0.5, wall: '#c98f6a', roofc: flat ? '#d9c194' : pal.roof2, court: hu / hv < 2.5 && hv / hu < 2.5 ? 0.45 : 0 }); return; }
    if (F.f.stoa || /stoa|portic|colonnade/.test(kind)) { const b = { u: F.u, v: F.v, hu, hv, a: F.a, z0: F.base, h: z * 0.6, roof: 'hip', rise: Math.min(hu, hv) * 0.45, wall: marbleOf(T), roofc: pal.templeRoof }; boxItem(T, b, { after: c => { if (T.detail >= 1) colonnadeOnBox(T, c, b); } }); return; }
    if (/market|macell|gymnas|library|bibliot/.test(kind) && hu > 0 && hv > 0) { const b = { u: F.u, v: F.v, hu, hv, a: F.a, z0: F.base, h: z * 0.75, roof: flat ? 'flat' : 'hip', rise: Math.min(hu, hv) * 0.3, wall: /library|bibliot/.test(kind) ? marbleOf(T) : pal.walls[1], roofc: pal.roof, court: /market|macell|gymnas/.test(kind) ? 0.55 : 0 }; boxItem(T, b, { after: c => { if (T.detail >= 1 && /library/.test(kind)) colonnadeOnBox(T, c, b); if (sm.scaffold) scaffoldNow(T, c, b); } }); return; }
    // basilica: nave with a raised clerestory
    const b = { u: F.u, v: F.v, hu, hv, a: F.a, z0: F.base, h: z * 0.7, roof: flat ? 'flat' : 'gable', rise: Math.min(hu, hv) * 0.25, wall: pal.walls[0], roofc: pal.roof };
    boxItem(T, b, { after: c => { if (sm.scaffold) scaffoldNow(T, c, b); } });
    if (!flat && sm.roof && T.detail >= 1) { const long = hu >= hv; boxItem(T, { ...b, hu: long ? hu * 0.9 : hu * 0.45, hv: long ? hv * 0.45 : hv * 0.9, h: z * 0.95, rise: Math.min(hu, hv) * 0.3 }, { dy: 0.2 }); }
  },
  palace(T, F, k) {
    const pal = T.pal, hu = F.w / 2 * k, hv = F.h / 2 * k, z = F.z * stateMod(F).h;
    const flat = pal.roofKind === 'flat';
    if (F.kind === 'mansio') {
      boxItem(T, { u: F.u, v: F.v, hu, hv, a: F.a, z0: F.base, h: ST * 1.4, roof: flat ? 'flat' : 'hip', rise: Math.min(hu, hv) * 0.22, wall: pal.walls[0], roofc: pal.roof, court: 0.6, courtCol: '#b9a77e' });
      const d = rot2(hu * 1.5, 0, F.a); boxItem(T, { u: F.u + d[0], v: F.v + d[1], hu: hu * 0.35, hv: hv * 0.8, a: F.a, z0: F.base, h: ST, roof: 'gable', rise: hu * 0.2, wall: pal.walls[2], roofc: pal.roof2 });
      return;
    }
    boxItem(T, { u: F.u, v: F.v, hu: hu * 0.75, hv: hv * 0.75, a: F.a, z0: F.base, h: z, roof: flat ? 'flat' : 'hip', rise: Math.min(hu, hv) * 0.2, wall: pal.walls[3] || pal.walls[0], roofc: pal.roof, court: 0.5, courtCol: T.detail >= 2 ? '#7c9a4e' : undefined });
    for (const s of [-1, 1]) { const d = rot2(s * hu * 0.85, -hv * 0.2, F.a); boxItem(T, { u: F.u + d[0], v: F.v + d[1], hu: hu * 0.18, hv: hv * 0.55, a: F.a, z0: F.base, h: z * 0.7, roof: flat ? 'flat' : 'hip', rise: hu * 0.1, wall: pal.walls[0], roofc: pal.roof2 }); }
    if (T.detail >= 2) for (let t = 0; t < 3; t++) { const d = rot2((t - 1) * hu * 0.5, -hv * 0.95, F.a); treeItem(T, F.u + d[0], F.v + d[1], F.base, clamp(T.pr.K * 0.02, 1.4, 5), 'cypress', 0.1); }
  },
  water(T, F, k) {
    const pal = T.pal;
    if (F.f.cistern) { ellipsePrism(T, F.u, F.v, F.w / 2 * k, F.h / 2 * k, 0, F.base, 0.01, '#d8c8a0', '#5d98b4', { n: 16 }); return; }
    // an AREA record (a confluence, an oasis / spring garden) is not a pool: a hex-sized blue ellipse read as a lake
    // (Lugdunum, Palmyra). Rivers come from the terrain + the river band; gardens become a palm / tree grove (QA v6)
    if (isAreaWater(F)) {
      if (/garden|palm|oasis|grove/i.test(F.f.name || '')) {
        const r = mulberry((T.L.seed ^ 0x9a1) >>> 0), n = T.detail === 0 ? 7 : 16;
        for (let t = 0; t < n; t++) { const a = r() * TAU, d = Math.sqrt(r()) * 0.5; const u = F.u + Math.cos(a) * d * Math.min(F.w, 0.5) * 0.5, v = F.v + Math.sin(a) * d * Math.min(F.h, 0.3) * 0.5; if (rho(u, v) > 0.9) continue; treeItem(T, u, v, F.base, clamp(T.pr.K * 0.025, 1.4, 6), 'palm', 0.1); }
      }
      return;
    }
    const P = F.f.rect || F.kind === 'sacred_lake' || F.kind === 'basin' && F.w && !F.r ? rectPoly(F.u, F.v, F.w * k, F.h * k, F.a) : ellPoly(F.u, F.v, F.w / 2 * k, F.h / 2 * k, F.a, 24);
    T.ground.push(() => { const pts = P.map(q => P2(T, q[0], q[1], F.base)); const p = pathOf(pts); T.c.fillStyle = '#4a93b2'; T.c.fill(p); T.c.lineWidth = Math.max(1, T.pr.Rs * 0.01); T.c.strokeStyle = /harbour|basin|port/.test(F.kind) ? '#d8c8a8' : 'rgba(223,241,246,.6)'; T.c.stroke(p); });
  },
  mole(T, F) { lineMass(T, F.line, F.lw || 0.022, F.z || 0.012, '#d8c8a8', '#e6dcc4', F.base, { towers: false }); },
  wall(T, F) {
    if (F.line) lineMass(T, F.line, F.lw || 0.018, F.z, T.pal.stone, lt(T.pal.stone, 0.15), F.base, { towers: true, ruin: F.state === 'ruin' });
    else { const P = ellPoly(F.u, F.v, (F.r || F.w / 2), (F.r || F.h / 2), 0, 36); P.push(P[0]); lineMass(T, P, 0.018, F.z, T.pal.stone, lt(T.pal.stone, 0.15), F.base, { towers: true, ruin: F.state === 'ruin' }); }
  },
  gate(T, F, k) {
    const pal = T.pal, s = Math.max(F.w, F.h) * k * 0.5, e = [Math.cos(F.a), Math.sin(F.a)];
    for (const sg of [-1, 1]) boxItem(T, { u: F.u + e[0] * s * 0.7 * sg, v: F.v + e[1] * s * 0.7 * sg, hu: s * 0.35, hv: s * 0.35, a: F.a, z0: F.base, h: F.z * 1.2, roof: 'hip', rise: s * 0.2, wall: pal.stone, roofc: pal.roof });
    boxItem(T, { u: F.u, v: F.v, hu: s * 0.4, hv: s * 0.3, a: F.a, z0: F.base, h: F.z * 0.85, roof: 'flat', wall: pal.stone, roofc: lt(pal.stone, 0.2) }, { after: (c, base) => archOpen(T, c, base, F.z * 0.85 * 0.6) });
  },
  arch(T, F, k) {
    const pal = T.pal, hu = Math.max(F.w / 2 * k, 0.012), hv = Math.max(F.h / 2 * k * 0.5, 0.008), z = F.z * stateMod(F).h;
    boxItem(T, { u: F.u, v: F.v, hu, hv, a: F.a, z0: F.base, h: z, roof: 'flat', wall: marbleOf(T), roofc: lt(marbleOf(T), 0.1) }, { after: (c, base) => archOpen(T, c, base, z * 0.6) });
  },
  column(T, F) {
    const [x, y] = P2(T, F.u, F.v, F.base), h = F.z * T.pr.ZR, kind = String(F.kind).toLowerCase(), w = Math.max(1, T.pr.Rs * 0.012);
    shadowOf(T, [[x - w, y], [x + w, y]], h);
    if (y - h < T.top) T.top = y - h;
    T.items.push({
      y, draw: c => {
        if (/altar/.test(kind)) { c.fillStyle = marbleOf(T); c.fillRect(x - w * 1.6, y - w * 1.6, w * 3.2, w * 1.6); return; }
        if (/obelisk/.test(kind)) { c.beginPath(); c.moveTo(x - w, y); c.lineTo(x - w * 0.6, y - h * 0.92); c.lineTo(x, y - h); c.lineTo(x + w * 0.6, y - h * 0.92); c.lineTo(x + w, y); c.closePath(); c.fillStyle = '#d9b98a'; c.fill(); c.lineWidth = 0.5; c.strokeStyle = T.ol; c.stroke(); return; }
        c.fillStyle = dk(marbleOf(T), 0.12); c.fillRect(x - w * 0.9, y - h, w * 1.8, h); c.fillStyle = marbleOf(T); c.fillRect(x - w * 0.9, y - h, w * 0.9, h);
        c.fillStyle = '#9a6b2a'; c.beginPath(); c.arc(x, y - h - w, w * 0.9, 0, TAU); c.fill();
      },
    });
  },
  tower(T, F, k) {
    const pal = T.pal, kind = String(F.kind).toLowerCase() + ' ' + String(F.name).toLowerCase(), R = Math.max(0.012, (F.r ?? Math.max(F.w, F.h) / 2) * k);
    if (F.f.dovecote || /dovecote/.test(kind)) { ellipsePrism(T, F.u, F.v, R, R, 0, F.base, F.z * 0.7, '#efe7d4', '#f6f0e2', { n: 12 }); cone(T, F.u, F.v, R * 0.9, F.base + F.z * 0.7, F.z * 0.35, '#e8dcc4', 0.1); return; }
    if (/lighthouse|pharos|pharus/.test(kind)) return lighthouse(T, F.u, F.v, F.base, R, F.z);
    if (/colossus/.test(kind)) { const [x, y] = P2(T, F.u, F.v, F.base), h = F.z * T.pr.ZR; T.items.push({ y, draw: c => { c.fillStyle = '#b5853e'; c.fillRect(x - 1, y - h * 0.8, 2, h * 0.8); c.beginPath(); c.arc(x, y - h * 0.86, 1.6, 0, TAU); c.fill(); c.strokeStyle = '#e8c160'; c.lineWidth = 0.6; c.beginPath(); for (let a = 0; a < 5; a++) { const t = -Math.PI / 2 + (a - 2) * 0.4; c.moveTo(x, y - h * 0.86); c.lineTo(x + Math.cos(t) * 3.2, y - h * 0.86 + Math.sin(t) * 3.2); } c.stroke(); } }); if (y - h < T.top) T.top = y - h; return; }
    if (/mausoleum|tumulus/.test(kind)) {
      if (/halicarnass|maussol/.test(kind)) { boxItem(T, { u: F.u, v: F.v, hu: R, hv: R * 0.8, a: F.a, z0: F.base, h: F.z * 0.45, roof: 'flat', wall: pal.stone, roofc: lt(pal.stone, 0.2) }); const b = { u: F.u, v: F.v, hu: R * 0.8, hv: R * 0.65, a: F.a, z0: F.base + F.z * 0.45, h: F.z * 0.3, roof: 'hip', rise: R * 1.1, wall: marbleOf(T), roofc: '#e8dcc0' }; boxItem(T, b, { dy: 0.1, after: c => colonnadeOnBox(T, c, b) }); return; }
      ellipsePrism(T, F.u, F.v, R, R, 0, F.base, F.z * 0.45, '#e8dcc0', '#d9c9a8', { n: 20 });
      cone(T, F.u, F.v, R * 0.9, F.base + F.z * 0.45, F.z * 0.5, '#5f7f3a', 0.4);
      return;
    }
    boxItem(T, { u: F.u, v: F.v, hu: R, hv: R, a: F.a, z0: F.base, h: F.z, roof: 'hip', rise: R * 0.6, wall: pal.stone, roofc: pal.roof });
  },
  tomb(T, F, k) {
    const pal = T.pal, kind = String(F.kind).toLowerCase();
    if (/pyramid/.test(kind)) return pyramid(T, F.u, F.v, Math.max(F.w, F.h) / 2 * k, F.base, F.z * 1.6, '#e6d3a0');
    const r = mulberry(fnv(F.f.id || F.name || 'tomb')), n = T.detail >= 2 ? 9 : 4, R = Math.max(F.w, F.h) / 2 * k;
    for (let t = 0; t < n; t++) {
      const q = [F.u + (r() - 0.5) * R * 2, F.v + (r() - 0.5) * R * 1.4];
      if (r() < 0.25) treeItem(T, q[0], q[1], F.base, clamp(T.pr.K * 0.012, 1.2, 4), 'cypress', 0.2);
      else if (r() < 0.5) ellipsePrism(T, q[0], q[1], R * 0.12, R * 0.12, 0, F.base, 0.012, '#e8dcc0', '#d9c9a8', { n: 10 });
      else boxItem(T, { u: q[0], v: q[1], hu: R * 0.1, hv: R * 0.08, a: F.a, z0: F.base, h: 0.01 + r() * 0.012, roof: 'flat', wall: '#e8dcc0', roofc: '#f2e9d4' });
    }
  },
  aqueduct(T, F) {
    const col = T.pal.key === 'plastico' ? '#a8634a' : '#cdb889';
    if (F.line) lineMass(T, F.line, F.lw || 0.014, F.z, col, lt(col, 0.15), F.base, { arches: true });
  },
  bridge(T, F) {
    if (!F.line) return;
    lineMass(T, F.line, F.lw || 0.03, F.z || 0.016, T.pal.stone, '#cdbf9c', F.base, { arches: true, deck: true });
  },
  street(T, F) {
    if (!F.line) return;
    const w = F.lw || 0.03, col = F.f.colonnade || /colonnad/i.test(F.kind + F.name) ? '#f1e8d2' : T.pal.pave; F.f.colonnade = F.f.colonnade || /colonnad/i.test(F.kind + F.name);
    T.ground.push(() => strokeLine(T, F.line, w, col, { edge: 'rgba(120,96,60,.5)', edgeW: 1, cap: 'butt' }));
    if (F.f.colonnade && T.detail >= 1) {
      // porticoes on both sides: thin marble masses with column stripes
      const L0 = F.line, len = lineLen(L0), steps = Math.max(2, Math.round(len / 0.12));
      for (const sg of [-1, 1]) {
        const side = [];
        for (let s = 0; s <= steps; s++) { const t = len * s / steps, a = along(L0, t), b = along(L0, Math.min(len, t + 0.01)), dx = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dx, dy) || 1; side.push([a[0] - dy / m * w * 0.62 * sg, a[1] + dx / m * w * 0.62 * sg]); }
        lineMass(T, side, w * 0.24, 0.022, marbleOf(T), T.pal.templeRoof, F.base, { colonnade: true });
      }
    } else if (F.f.colonnade) T.ground.push(() => strokeLine(T, F.line, w * 1.5, 'rgba(255,250,236,.55)', { cap: 'butt' }));
  },
  camp(T, F, k) { camp(T, F, k); },
  acropolis(T, F, k) {
    // a named rock (Athens' Acropolis) is a natural outcrop: a seeded blob with a darker rock face, not a rectangular plinth
    const rock = /rock|hill/i.test(F.name) || F.kind === 'hill';
    const P = F.r != null || rock ? blob(F.u, F.v, F.w / 2 * k, F.h / 2 * k, F.a, fnv(F.name)) : rectPoly(F.u, F.v, F.w * k, F.h * k, F.a);
    T.terrain.push(() => { const pr = prismPolys(T, P, F.base, F.z, rock ? '#a8916a' : '#b9a47c', rock ? '#d6c69c' : '#dccfab', { smooth: true }); drawPolys(T.c, pr.out, T.detail >= 1 ? 0.6 : 0, 'rgba(70,52,30,.55)', true); trackTop(T, pr.tp); });
  },
  relief(T, F, k) {
    const crater = /crater/.test(F.kind), rx = F.w / 2 * k, ry = F.h / 2 * k;
    T.terrain.push(() => {
      const levels = 3, rock = /mountain|isthmus|ridge/.test(F.kind) ? '#a99a7c' : '#9aa266';
      for (let l = 0; l < levels; l++) {
        const s = 1 - l / levels * 0.75, P = blob(F.u, F.v, rx * s, ry * s, F.a, fnv(F.name) + l);
        const pr = prismPolys(T, P, F.base + F.z * l / levels, F.z / levels, rock, mix(rock, '#e8dcbc', 0.25 + l * 0.12), { smooth: true });
        drawPolys(T.c, pr.out, T.detail >= 1 ? 0.5 : 0, 'rgba(70,52,30,.4)', true); trackTop(T, pr.tp);
      }
      if (crater) { const [x, y] = P2(T, F.u, F.v, F.base + F.z); T.c.beginPath(); T.c.ellipse(x, y, rx * 0.25 * T.pr.K, ry * 0.25 * T.pr.KQ, 0, 0, TAU); T.c.fillStyle = '#5e5248'; T.c.fill(); }
    });
  },
  garden(T, F, k) {
    const P = F.line ? null : (F.r != null ? ellPoly(F.u, F.v, F.w / 2 * k, F.h / 2 * k, F.a, 18) : rectPoly(F.u, F.v, F.w * k, F.h * k, F.a));
    if (!P) return;
    T.ground.push(() => { const pts = P.map(q => P2(T, q[0], q[1], F.base)); T.c.fillStyle = T.pal.garden; T.c.fill(pathOf(pts)); });
    const r = mulberry(fnv(F.f.id || F.name)), n = clamp(Math.round(F.w * F.h * k * k * 2400), 3, T.detail >= 2 ? 40 : 12), [x0, y0, x1, y1] = polyBBox(P);
    for (let t = 0, made = 0; t < n * 4 && made < n; t++) { const u = lerp(x0, x1, r()), v = lerp(y0, y1, r()); if (!pip(u, v, P)) continue; treeItem(T, u, v, F.base, clamp(T.pr.K * 0.014, 1.2, 5), speciesOf(T.pal, r()), r()); made++; }
  },
  facade(T, F, k) {
    const rock = '#c98f7a', P = F.line ? null : rectPoly(F.u, F.v, F.w * k, F.h * k, F.a);
    const poly = P || bufferLine(F.line, 0.04);
    prismItem(T, poly, F.base, F.z, rock, mix(rock, '#e8c0a8', 0.25), {
      after: (c, pr) => {
        if (T.detail < 1) return;
        for (const it of pr.out) { if (it[0] !== 0) continue; const [a, b, t2, t1] = it[2]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 6) continue; for (let s = 0.2; s < 0.85; s += 0.32) { const x0 = lerp(a[0], b[0], s), y0 = lerp(a[1], b[1], s), x1 = lerp(a[0], b[0], s + 0.18), y1 = lerp(a[1], b[1], s + 0.18), hh = (a[1] - t1[1]) * 0.65; c.beginPath(); c.moveTo(x0, y0 - 1); c.lineTo(x1, y1 - 1); c.lineTo(x1, y1 - hh); c.lineTo((x0 + x1) / 2, (y0 + y1) / 2 - hh * 1.18); c.lineTo(x0, y0 - hh); c.closePath(); c.fillStyle = 'rgba(244,214,190,.75)'; c.fill(); c.lineWidth = 0.5; c.strokeStyle = 'rgba(90,40,30,.7)'; c.stroke(); c.fillStyle = 'rgba(70,30,24,.75)'; c.fillRect((x0 + x1) / 2 - 0.8, (y0 + y1) / 2 - hh * 0.45, 1.6, hh * 0.42); } }
      },
    });
  },
  island(T, F, k) {
    const P = blob(F.u, F.v, F.w / 2 * k, F.h / 2 * k, F.a, fnv(F.name));
    T.terrain.push(() => { const pr = prismPolys(T, P, F.base, 0.008, '#cdb991', '#d9c9a0', { smooth: true }); drawPolys(T.c, pr.out, T.detail >= 1 ? 0.6 : 0, 'rgba(70,52,30,.7)', true); });
  },
  ruinfield(T, F, k) {
    const P = F.line ? bufferLine(F.line, 0.05) : rectPoly(F.u, F.v, F.w * k, F.h * k, F.a), r = mulberry(fnv(F.f.id || 'ruins'));
    T.ground.push(() => { const pts = P.map(q => P2(T, q[0], q[1], F.base)); T.c.fillStyle = 'rgba(160,148,126,.75)'; T.c.fill(pathOf(pts)); });
    const [x0, y0, x1, y1] = polyBBox(P), n = T.detail >= 2 ? 16 : 7;
    for (let t = 0, made = 0; t < n * 4 && made < n; t++) { const u = lerp(x0, x1, r()), v = lerp(y0, y1, r()); if (!pip(u, v, P)) continue; made++; if (r() < 0.4) rubble(T, u, v, F.base, 0.02, r); else boxItem(T, { u, v, hu: 0.012 + r() * 0.015, hv: 0.01, a: F.a + r(), z0: F.base, h: 0.004 + r() * 0.01, roof: 'none', wall: '#cfc2a2', roofc: '#cfc2a2' }); }
  },
  industry(T, F, k) {
    const kind = String(F.kind).toLowerCase();
    if (F.f.slag || /slag|mine/.test(kind)) { cone(T, F.u, F.v, (F.r ?? F.w / 2) * k, F.base, F.z, '#5e5248', 0.35); return; }
    if (F.f.adits || /adit/.test(kind)) {
      const P = rectPoly(F.u, F.v, F.w * k, F.h * k, F.a);
      T.ground.push(() => { const pts = P.map(q => P2(T, q[0], q[1], F.base)); T.c.fillStyle = 'rgba(120,104,88,.8)'; T.c.fill(pathOf(pts)); });
      const [x, y] = P2(T, F.u, F.v, F.base); T.items.push({ y, draw: c => { for (let s = -1; s <= 1; s++) { const xx = x + s * F.w * k * T.pr.K * 0.3, r0 = Math.max(1, T.pr.Rs * 0.012); c.beginPath(); c.arc(xx, y, r0, Math.PI, TAU); c.lineTo(xx + r0, y + r0 * 0.4); c.lineTo(xx - r0, y + r0 * 0.4); c.closePath(); c.fillStyle = '#2e241c'; c.fill(); } } });
      return;
    }
    if (/quarr/.test(kind)) {
      const P = rectPoly(F.u, F.v, F.w * k, F.h * k, F.a);
      T.ground.push(() => { for (let l = 0; l < 3; l++) { const s = 1 - l * 0.28, pts = rectPoly(F.u, F.v, F.w * k * s, F.h * k * s, F.a).map(q => P2(T, q[0], q[1], F.base - l * 0.004)); T.c.fillStyle = l % 2 ? '#e3d6b6' : '#cfc0a0'; T.c.fill(pathOf(pts)); T.c.lineWidth = 0.6; T.c.strokeStyle = 'rgba(90,70,44,.6)'; T.c.stroke(pathOf(pts)); } void P; });
      return;
    }
    for (let t = 0; t < 3; t++) { const d = rot2((t - 1) * F.w * k * 0.35, 0, F.a); ellipsePrism(T, F.u + d[0], F.v + d[1], F.w * k * 0.12, F.w * k * 0.12, 0, F.base, 0.012, '#b5714e', '#8f5a3e', { n: 10 }); }
  },
};
function bufferLine(L, w) { const a = [], b = []; for (let k = 0; k < L.length; k++) { const p = L[Math.max(0, k - 1)], q = L[Math.min(L.length - 1, k + 1)], dx = q[0] - p[0], dy = q[1] - p[1], m = Math.hypot(dx, dy) || 1; a.push([L[k][0] - dy / m * w / 2, L[k][1] + dx / m * w / 2]); b.push([L[k][0] + dy / m * w / 2, L[k][1] - dx / m * w / 2]); } return a.concat(b.reverse()); }
function blob(cu, cv, rx, ry, a, seed) { const r = mulberry(seed), pts = [], ph = r() * TAU; for (let k = 0; k < 24; k++) { const t = k / 24 * TAU, w = 1 + 0.07 * Math.sin(3 * t + ph) + 0.04 * Math.sin(5 * t + ph * 2); const [x, y] = rot2(Math.cos(t) * rx * w, Math.sin(t) * ry * w, a); pts.push([cu + x, cv + y]); } return pts; }
function cone(T, cu, cv, R, z0, h, col, rough = 0) {
  const n = 18, base = ellPoly(cu, cv, R, R, 0, n).map(q => P2(T, q[0], q[1], z0)), apex = P2(T, cu, cv, z0 + h);
  shadowOf(T, base, h * T.pr.ZR * 0.6); if (apex[1] < T.top) T.top = apex[1];
  T.items.push({
    y: Math.max(...base.map(q => q[1])), draw: c => {
      for (let k = 0; k < n; k++) { const a = base[k], b = base[(k + 1) % n]; if ((a[1] + b[1]) / 2 < apex[1] + (base[0][1] - apex[1]) * 0 - 1e9) continue; const t = (Math.cos((k + 0.5) / n * TAU) + 1) / 2; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.lineTo(apex[0], apex[1]); c.closePath(); c.fillStyle = mix(lt(col, 0.18), dk(col, 0.3), t); c.fill(); }
      if (T.lw) { c.beginPath(); base.forEach((q, k) => (k ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); c.closePath(); c.lineWidth = T.lw * 0.8; c.strokeStyle = 'rgba(46,28,16,.35)'; c.stroke(); }
      void rough;
    },
  });
}
function pyramid(T, cu, cv, R, z0, h, col) {
  const C = rectPoly(cu, cv, R * 2, R * 2, 0).map(q => P2(T, q[0], q[1], z0)), apex = P2(T, cu, cv, z0 + h);
  shadowOf(T, C, h * T.pr.ZR * 0.5); if (apex[1] < T.top) T.top = apex[1];
  T.items.push({ y: Math.max(...C.map(q => q[1])), draw: c => { const sh = [lt(col, 0.1), dk(col, 0.25), dk(col, 0.1), lt(col, 0.2)]; for (let k = 0; k < 4; k++) { c.beginPath(); c.moveTo(C[k][0], C[k][1]); c.lineTo(C[(k + 1) % 4][0], C[(k + 1) % 4][1]); c.lineTo(apex[0], apex[1]); c.closePath(); c.fillStyle = sh[k]; c.fill(); if (T.lw) { c.lineWidth = T.lw; c.strokeStyle = T.ol; c.stroke(); } } } });
}
function lighthouse(T, u, v, z0, R, z) {
  const s = T.pal.marble || '#f2ece0';
  boxItem(T, { u, v, hu: R, hv: R, a: 0, z0, h: z * 0.5, roof: 'flat', wall: s, roofc: lt(s, 0.1) });
  ellipsePrism(T, u, v, R * 0.62, R * 0.62, 0, z0 + z * 0.5, z * 0.3, s, lt(s, 0.1), { n: 8, dy: 0.1 });
  ellipsePrism(T, u, v, R * 0.4, R * 0.4, 0, z0 + z * 0.8, z * 0.16, s, '#e8c160', { n: 12, dy: 0.2 });
  if (T.detail >= 1) { const [x, y] = P2(T, u, v, z0 + z * 1.0); T.items.push({ y: T.pr.y(v, z0) + 0.3, draw: c => { const g = c.createRadialGradient(x, y, 0, x, y, R * T.pr.K * 1.6 + 2); g.addColorStop(0, 'rgba(255,214,120,.9)'); g.addColorStop(1, 'rgba(255,190,90,0)'); c.fillStyle = g; c.beginPath(); c.arc(x, y, R * T.pr.K * 1.6 + 2, 0, TAU); c.fill(); } }); }
}
function pylon(T, F, k) {
  const pal = T.pal, sand = pal.stone || '#dcbb84', hu = F.w / 2 * k, hv = F.h / 2 * k, z = F.z * 1.1;
  // court + sanctuary behind (relative to the front = local −v)
  const P = rectPoly(F.u, F.v, F.w * k, F.h * k, F.a);
  T.ground.push(() => { const pts = P.map(q => P2(T, q[0], q[1], F.base)); T.c.fillStyle = mix(pal.forum, sand, 0.4); T.c.fill(pathOf(pts)); });
  const back = rot2(0, hv * 0.45, F.a); boxItem(T, { u: F.u + back[0], v: F.v + back[1], hu: hu * 0.7, hv: hv * 0.35, a: F.a, z0: F.base, h: z * 0.45, roof: 'flat', wall: sand, roofc: lt(sand, 0.15) });
  // the two battered towers of the pylon at the front
  const front = rot2(0, -hv * 0.85, F.a);
  for (const sg of [-1, 1]) {
    const d = rot2(sg * hu * 0.52, 0, F.a), cu = F.u + front[0] + d[0], cv = F.v + front[1] + d[1];
    const base = rectPoly(cu, cv, hu * 0.9, hv * 0.22, F.a), top = rectPoly(cu, cv, hu * 0.72, hv * 0.15, F.a);
    prismItem(T, base, F.base, z, sand, lt(sand, 0.12), { topPoly: top, after: (c, pr) => { if (T.detail >= 2) { const q = pr.tp[0]; c.beginPath(); c.moveTo(q[0] + 1.5, q[1]); c.lineTo(q[0] + 1.5, q[1] - z * T.pr.ZR * 0.35); c.strokeStyle = '#6b4a2a'; c.lineWidth = 0.6; c.stroke(); } } });
  }
  boxItem(T, { u: F.u + front[0], v: F.v + front[1], hu: hu * 0.14, hv: hv * 0.1, a: F.a, z0: F.base, h: z * 0.7, roof: 'flat', wall: sand, roofc: lt(sand, 0.2) }, { dy: 0.2, after: (c, base) => archOpen(T, c, base, z * 0.5, true) });
}
function fanum(T, F, k) {
  // Romano-Celtic temple: square ambulatory (low, tiled) around a tall square cella
  const pal = T.pal, s = Math.max(F.w, F.h) / 2 * k, z = F.z;
  boxItem(T, { u: F.u, v: F.v, hu: s, hv: s, a: F.a, z0: F.base, h: z * 0.35, roof: 'hip', rise: s * 0.25, wall: pal.walls[3] || '#e6d8b8', roofc: pal.roof, court: 0.55, courtCol: pal.walls[3] });
  boxItem(T, { u: F.u, v: F.v, hu: s * 0.5, hv: s * 0.5, a: F.a, z0: F.base, h: z * 0.95, roof: 'hip', rise: s * 0.4, wall: '#efe6cf', roofc: pal.roof }, { dy: 0.3 });
}
function camp(T, F, k) {
  const pal = PALETTES.military, w = F.w * k, h = F.h * k, a = F.a, z = Math.max(F.z, 0.026), wallc = '#cfc2a2';
  const rr = Math.min(w, h) * 0.12, outline = roundRect(F.u, F.v, w, h, rr, a);
  T.ground.push(() => {
    const pts = outline.map(q => P2(T, q[0], q[1], F.base)), p = pathOf(pts);
    T.c.lineWidth = Math.max(1.4, T.pr.Rs * 0.02); T.c.strokeStyle = 'rgba(90,74,48,.55)'; T.c.stroke(p);
    T.c.fillStyle = pal.pave; T.c.fill(p);
    // via principalis + via praetoria
    for (const [p0, p1] of [[[-w / 2, -h * 0.12], [w / 2, -h * 0.12]], [[0, -h / 2], [0, h / 2]]]) { const A = rot2(p0[0], p0[1], a), B = rot2(p1[0], p1[1], a); strokeLine(T, [[F.u + A[0], F.v + A[1]], [F.u + B[0], F.v + B[1]]], Math.min(w, h) * 0.05, pal.street, { cap: 'butt' }); }
  });
  // barracks: rows of long red roofs in the four quarters
  const rowsX = T.detail === 0 ? 2 : 4, rowsY = T.detail === 0 ? 2 : 3;
  for (const qx of [-1, 1]) for (const qy of [-1, 1]) {
    const cx0 = qx * w * 0.27, cy0 = qy > 0 ? h * 0.22 : -h * 0.32, bw = w * 0.36 / rowsX, bh = (qy > 0 ? h * 0.42 : h * 0.3) / rowsY;
    for (let i = 0; i < rowsX; i++) for (let j = 0; j < rowsY; j++) {
      const lx = cx0 + (i - (rowsX - 1) / 2) * bw, ly = cy0 + (j - (rowsY - 1) / 2) * bh;
      if (Math.abs(lx) < w * 0.1 && qy > 0 && Math.abs(ly - h * 0.12) < h * 0.2) continue;
      const d = rot2(lx, ly, a);
      T.boxes.push({ u: F.u + d[0], v: F.v + d[1], hu: bw * 0.4, hv: bh * 0.3, a, z0: F.base, h: ST * 0.9, roof: 'gable', rise: bh * 0.22, wall: '#e2d4b0', roofc: (i + j) % 2 ? '#b04e2c' : '#bf5a34', court: 0 });
    }
  }
  // principia at the crossing
  const pd = rot2(0, h * 0.12, a); T.boxes.push({ u: F.u + pd[0], v: F.v + pd[1], hu: w * 0.1, hv: h * 0.12, a, z0: F.base, h: ST * 1.4, roof: 'hip', rise: w * 0.03, wall: '#e2d6b8', roofc: '#a85a38', court: T.detail >= 1 ? 0.5 : 0 });
  // walls with towers and four gates
  const ring = outline.concat([outline[0]]), mask = [];
  for (let s = 0; s + 1 < ring.length; s++) { const m = [(ring[s][0] + ring[s + 1][0]) / 2 - F.u, (ring[s][1] + ring[s + 1][1]) / 2 - F.v], l = rot2(m[0], m[1], -a); mask.push(!(Math.abs(l[0]) < w * 0.06 || Math.abs(l[1] + h * 0.12) < h * 0.06 && Math.abs(l[0]) > w * 0.4)); }
  lineMass(T, ring, Math.max(0.012, Math.min(w, h) * 0.03), z, wallc, lt(wallc, 0.15), F.base, { towers: T.detail >= 1, mask, towerEvery: 3 });
  if (F.f.synthCamp === false) void 0;
}
function roundRect(cu, cv, w, h, r, a) { const pts = [], hw = w / 2 - r, hh = h / 2 - r; for (const [cx, cy, a0] of [[hw, -hh, -Math.PI / 2], [hw, hh, 0], [-hw, hh, Math.PI / 2], [-hw, -hh, Math.PI]]) for (let k = 0; k <= 3; k++) { const t = a0 + Math.PI / 2 * k / 3; pts.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]); } return pts.map(([x, y]) => { const [p, q] = rot2(x, y, a); return [cu + p, cv + q]; }); }
/** Extruded polyline (walls, moles, aqueducts, bridges, porticoes). */
function lineMass(T, line, w, z, wall, top, z0 = 0, o = {}) {
  for (let k = 0; k + 1 < line.length; k++) {
    if (o.mask && o.mask[k] === false) continue;
    const a = line[k], b = line[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 1e-5) continue;
    const ang = Math.atan2(dy, dx), cu = (a[0] + b[0]) / 2, cv = (a[1] + b[1]) / 2;
    if (o.ruin && (k % 3 === 1)) continue;
    const hh = o.ruin ? z * 0.5 : z;
    const bx = { u: cu, v: cv, hu: L / 2 + w * 0.05, hv: w / 2, a: ang, z0, h: hh, roof: 'flat', wall, roofc: top };
    boxItem(T, bx, { lw: T.detail >= 2 ? 0.45 : T.lw, after: (o.arches || o.colonnade) && T.detail >= 1 ? (c, base) => (o.colonnade ? colonnadeOnBox(T, c, bx) : archesOnBox(T, c, bx, o.deck)) : null });
    if (o.towers && k % (o.towerEvery || 4) === 0) boxItem(T, { u: a[0], v: a[1], hu: w * 1.3, hv: w * 1.3, a: ang, z0, h: hh * 1.45, roof: T.detail >= 2 ? 'hip' : 'flat', rise: w * 0.8, wall, roofc: T.detail >= 2 ? T.pal.roof : top }, { dy: 0.05 });
  }
}
function frontFaces(T, b) { const C = boxGeom(T, b), base = C.map(q => P2(T, q[0], q[1], b.z0)), tp = C.map(q => P2(T, q[0], q[1], b.z0 + b.h)); const cx = (base[0][0] + base[2][0]) / 2, cy = (base[0][1] + base[2][1]) / 2, out = []; for (let k = 0; k < 4; k++) { const a = base[k], c2 = base[(k + 1) % 4]; const nx = isFront(a[0], a[1], c2[0], c2[1], cx, cy); if (nx != null) out.push([a, c2, tp[(k + 1) % 4], tp[k], nx]); } return out; }
function colonnadeOnBox(T, c, b) {
  const p = new Path2D();
  for (const [a, b2, , t1] of frontFaces(T, b)) {
    const L = Math.hypot(b2[0] - a[0], b2[1] - a[1]), hgt = a[1] - t1[1]; if (L < 4 || hgt < 2) continue;
    const n = Math.max(2, Math.round(L / Math.max(1.6, T.pr.Rs * 0.018)));
    for (let s = 1; s < n; s++) { const t = s / n, x = lerp(a[0], b2[0], t), y = lerp(a[1], b2[1], t); p.moveTo(x, y - hgt * 0.08); p.lineTo(x, y - hgt * 0.86); }
  }
  c.strokeStyle = 'rgba(80,56,32,.55)'; c.lineWidth = Math.max(0.5, T.pr.Rs * 0.006); c.stroke(p);
}
function archesOnBox(T, c, b, deck) {
  for (const [a, b2, , t1] of frontFaces(T, b)) {
    const L = Math.hypot(b2[0] - a[0], b2[1] - a[1]), hgt = a[1] - t1[1]; if (L < 3 || hgt < 1.5) continue;
    const n = Math.max(1, Math.round(L / Math.max(2.4, hgt * (deck ? 1.2 : 0.7)))), tiers = !deck && T.detail >= 2 && hgt > 7 ? 2 : 1;
    c.fillStyle = deck ? 'rgba(40,60,70,.55)' : '#7d4632';
    for (let tr = 0; tr < tiers; tr++) {
      const zb = tr === 0 ? 0 : hgt * 0.55, zh = tiers === 2 ? hgt * (tr === 0 ? 0.45 : 0.35) : hgt * (deck ? 0.6 : 0.72);
      for (let s = 0; s < n; s++) { const t0 = (s + 0.18) / n, t1 = (s + 0.82) / n, x0 = lerp(a[0], b2[0], t0), y0 = lerp(a[1], b2[1], t0), x1 = lerp(a[0], b2[0], t1), y1 = lerp(a[1], b2[1], t1), r = Math.hypot(x1 - x0, y1 - y0) / 2; c.beginPath(); c.moveTo(x0, y0 - zb); c.lineTo(x0, y0 - zb - zh + r); c.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 - zb - zh - r * 0.6, x1, y1 - zb - zh + r); c.lineTo(x1, y1 - zb); c.closePath(); c.globalAlpha = 0.7; c.fill(); c.globalAlpha = 1; }
    }
  }
}
function arcades(T, c, P, tiers, col) {
  c.fillStyle = col;
  for (const it of P.out) {
    if (it[0] !== 0) continue; const [a, b, t2, t1] = it[2], L = Math.hypot(b[0] - a[0], b[1] - a[1]), hgt = a[1] - t1[1]; if (L < 1.6 || hgt < 3) continue;
    for (let tr = 0; tr < tiers; tr++) { const z0 = hgt * (0.1 + tr * 0.3), zh = hgt * 0.18; c.fillRect(Math.min(a[0], b[0]) + L * 0.25, lerp(a[1], b[1], 0.5) - z0 - zh, Math.max(0.5, L * 0.5), zh); }
    void t2;
  }
}
function archOpen(T, c, base, zt, tall) {
  // dark opening on the front face(s) of a small box
  let best = null; for (let k = 0; k < 4; k++) { const a = base[k], b = base[(k + 1) % 4]; if (!best || (a[1] + b[1]) > (best[0][1] + best[1][1])) best = [a, b]; }
  const [a, b] = best, h = zt * T.pr.ZR, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], hw = Math.hypot(b[0] - a[0], b[1] - a[1]) * (tall ? 0.18 : 0.22);
  if (hw < 0.5 || h < 1) return;
  c.beginPath(); c.moveTo(m[0] - hw, m[1]); c.lineTo(m[0] - hw, m[1] - h * 0.7); c.quadraticCurveTo(m[0], m[1] - h * 1.05, m[0] + hw, m[1] - h * 0.7); c.lineTo(m[0] + hw, m[1]); c.closePath(); c.fillStyle = 'rgba(46,30,18,.8)'; c.fill();
}
function columnsOn(T, c, P, n) { if (T.detail < 1) return; const p = new Path2D(); for (const it of P.out) { if (it[0] !== 0) continue; const [a, , , t1] = it[2]; p.moveTo(a[0], a[1] - 0.5); p.lineTo(t1[0], t1[1] + 0.5); } c.strokeStyle = 'rgba(80,56,32,.45)'; c.lineWidth = 0.6; c.stroke(p); void n; }
function roofHole(T, c, b) { const zt = b.z0 + b.h + b.rise * 0.5, e = [Math.cos(b.a), Math.sin(b.a)], f = [-Math.sin(b.a), Math.cos(b.a)]; const q = [[0.1, -0.6], [0.8, -0.5], [0.7, 0.4], [0.2, 0.3]].map(([x, y]) => P2(T, b.u + e[0] * x * b.hu + f[0] * y * b.hv, b.v + e[1] * x * b.hu + f[1] * y * b.hv, zt)); c.fillStyle = 'rgba(52,36,24,.85)'; c.fill(pathOf(q)); c.lineWidth = 0.5; c.strokeStyle = 'rgba(160,120,80,.8)'; c.stroke(pathOf(q)); }
function scaffoldNow(T, c, b) {
  const C = boxGeom(T, b), base = C.map(q => P2(T, q[0], q[1], b.z0)), tp = C.map(q => P2(T, q[0], q[1], b.z0 + b.h * 1.3));
  c.beginPath(); for (let k = 0; k < 4; k++) { c.moveTo(base[k][0], base[k][1]); c.lineTo(tp[k][0], tp[k][1]); }
  for (let s = 0.25; s <= 1; s += 0.25) for (let k = 0; k < 4; k++) { const a = base[k], b2 = base[(k + 1) % 4], t = tp[k], t2 = tp[(k + 1) % 4]; c.moveTo(lerp(a[0], t[0], s), lerp(a[1], t[1], s)); c.lineTo(lerp(b2[0], t2[0], s), lerp(b2[1], t2[1], s)); }
  c.strokeStyle = 'rgba(120,84,44,.9)'; c.lineWidth = 0.6; c.stroke();
  if (T.detail >= 2) { const t = tp[1]; c.beginPath(); c.moveTo(t[0], t[1]); c.lineTo(t[0] + 4, t[1] - 6); c.lineTo(t[0] + 9, t[1] - 4); c.strokeStyle = '#6b4a2a'; c.lineWidth = 0.8; c.stroke(); }
}
function stoaRing(T, cu, cv, w, h, a, z0, z, sw) {
  if (T.detail === 0) { T.ground.push(() => { const pts = rectPoly(cu, cv, w, h, a).map(q => P2(T, q[0], q[1], z0)); T.c.lineWidth = Math.max(1, sw * T.pr.K); T.c.strokeStyle = marbleOf(T); T.c.stroke(pathOf(pts)); }); return; }
  for (const [dx, dy, hu, hv] of [[0, -(h / 2 - sw / 2), w / 2, sw / 2], [0, h / 2 - sw / 2, w / 2, sw / 2], [-(w / 2 - sw / 2), 0, sw / 2, h / 2 - sw], [w / 2 - sw / 2, 0, sw / 2, h / 2 - sw]]) {
    const d = rot2(dx, dy, a), b = { u: cu + d[0], v: cv + d[1], hu, hv, a, z0, h: z, roof: 'hip', rise: Math.min(hu, hv) * 0.5, wall: marbleOf(T), roofc: T.pal.templeRoof };
    boxItem(T, b, { after: c => colonnadeOnBox(T, c, b) });
  }
}

/** Standee (SP sprite) for a small footprint: SPEC §4.4 (sprite set and footprint < 18 px). */
function standee(T, F, px) {
  const kind = F.f.sprite; if (!kind || !SP.spriteInfo(kind)) { if (kind) warnOnce('sprite:' + kind, 'unknown sprite', kind); return false; }
  const [x, y] = P2(T, F.u, F.v, F.base), w = clamp(px * 1.5, 9, 64);
  const sc = SP.getSprite(kind, w, fnv(F.f.id || kind) % 8, { dpr: T.dpr }); if (!sc) return false;
  T.items.push({ y, draw: c => c.drawImage(sc, x - sc.ax, y - sc.ay, sc.cssW, sc.cssH) });
  if (y - sc.ay < T.top) T.top = y - sc.ay;
  shadowOf(T, [[x - sc.cssW * 0.3, y], [x + sc.cssW * 0.3, y]], sc.cssH * 0.15);
  return true;
}
function featureCap(detail) { return detail === 0 ? 2 : detail === 1 ? 6 : detail === 2 ? 12 : 99; }
function paintFeatures(T) {
  const { L, detail, pr } = T, cap = featureCap(detail);
  let n = 0;
  for (const F of L.feats) {
    if (F.f.drawn_by === 'setpiece') { hitFor(T, F); continue; }
    const k = featScale(T, F), px = Math.max(F.w, F.h) * k * pr.K;
    const always = F.synthetic && (F.hero === 1 || ['camp', 'street', 'mole', 'bridge', 'acropolis', 'relief', 'island', 'industry'].includes(F.prim));
    let draw = always || n < cap || F.line && detail >= 1;
    // mini: the archetype's own silhouette carries the look; big generic venues are not drawn (they would make every
    // town read alike), except wonders and signature cities
    if (detail === 0 && !F.synthetic && L.rec.draw !== 'signature' && !(F.f.ref && F.f.ref.wonder) && /theatre|amphitheatre|circus|aqueduct|hall|baths|water/.test(F.prim)) draw = false;
    if (!F.synthetic) n++;
    if (!draw) { if (F.foot && F.prim !== 'acropolis' && F.prim !== 'relief') plainMass(T, F); hitFor(T, F); continue; }
    const topBefore = T.top;
    T.top = Infinity;
    try {
      if (F.f.sprite && px < 18 && !F.line && (/^w_/.test(F.f.sprite) || ['tower', 'column', 'gate', 'arch', 'facade'].includes(F.prim)) && standee(T, F, px)) { /* standee drawn */ }
      else (FEATURE_PAINTERS[F.prim] || FEATURE_PAINTERS.hall)(T, F, k);
    } catch (e) { warnOnce('feat:' + F.prim, 'feature paint failed', F.prim, F.f.id, e); }
    F._top = T.top; T.top = Math.min(topBefore, T.top);
    hitFor(T, F);
  }
}
function plainMass(T, F) { if (T.detail === 0) return; boxItem(T, { u: F.u, v: F.v, hu: F.w / 2 * 0.8, hv: F.h / 2 * 0.8, a: F.a, z0: F.base, h: Math.min(F.z, 0.04) * 0.6, roof: 'flat', wall: T.pal.walls[3], roofc: T.pal.pave }); }
function hitFor(T, F) {
  if (F.synthetic) return;
  const { pr } = T, [x, y] = P2(T, F.u, F.v, F.base);
  const r = Math.max(4, Math.max(F.w, F.h) / 2 * pr.K * 0.9);
  const hx = F.line ? P2(T, ...along(F.line, lineLen(F.line) / 2), F.base) : [x, y];
  T.hits.push({ x: hx[0] - pr.ax, y: hx[1] - pr.ay, r, kind: 'feature', ref: F.f.ref || null, featId: F.f.id, feature: F.f });
  if (T.detail >= 2 && F.name && (F.hero >= 1 || F.rank < 6)) {
    const text = F.f.name_la || TA.monLabel({ name: F.name, kind: F.kind, wonder: null });
    if (text) T.labels.push({ text, x: hx[0] - pr.ax, y: (Number.isFinite(F._top) ? F._top : hx[1] - 6) - pr.ay, prio: F.hero === 1 ? 0 : F.hero === 2 ? 1 : 2 + F.rank, mark: !!(F.f.ref && F.f.ref.wonder), leader: 6, featId: F.f.id });
  }
}

/* ================================================================== walls, harbours, ships */
function paintWalls(T) {
  const W = T.L.walls; if (!W) return;
  const pal = T.pal, col = W.polygonal ? '#c9b68e' : pal.stone, spw = T.L.masks?.spWater;
  const mask = spw && T.L.sp ? W.mask.map((ok, k) => ok && !spw((W.pts[k][0] + W.pts[k + 1][0]) / 2, (W.pts[k][1] + W.pts[k + 1][1]) / 2)) : W.mask;
  lineMass(T, W.pts, T.detail === 0 ? 0.02 : 0.016, W.ruin ? 0.016 : 0.028, col, lt(col, 0.15), 0, { towers: !W.ruin && T.detail >= 1, mask, ruin: W.ruin, towerEvery: 4 });
  if (T.detail >= 1) for (const g of W.gates) { const a = Math.atan2(g[1], g[0]) + Math.PI / 2; FEATURE_PAINTERS.gate(T, { u: g[0], v: g[1], w: 0.05, h: 0.03, a, z: 0.03, base: 0, f: {}, kind: 'gate' }, 1); }
}
function paintQuay(T) {
  const s = T.L.sea; if (!s) return;
  const px = -s.ny, py = s.nx, pts = [];
  for (let t = -1; t <= 1.0001; t += 0.1) { const q = [s.nx * (s.d - 0.02) + px * t, s.ny * (s.d - 0.02) + py * t]; if (rho(q[0], q[1]) <= T.L.ext + 0.04) pts.push(q); }
  if (pts.length >= 2) lineMass(T, pts, 0.03, 0.008, '#d8c8a8', '#e6dcc4', 0, {});
  // moored ships (returned to map.js, bobbed per frame) — MODELED decor at a harbour/coast
  const r = mulberry(T.L.seed ^ 0x5419), n = T.L.archId === 'harbour_town' || T.L.archId === 'ionian_grid_port' ? 4 : 2;
  for (let k = 0; k < n; k++) { const t = r.range(-0.4, 0.4), dd = s.d + r.range(0.06, 0.2), q = [s.nx * dd + px * t, s.ny * dd + py * t]; if (rho(q[0], q[1]) > 0.9) continue; const [x, y] = P2(T, q[0], q[1], 0); T.ships.push({ x: x - T.pr.ax, y: y - T.pr.ay, kind: r() < 0.2 ? 'liburna' : 'merchant', v: (r() * 6) | 0, flip: r() < 0.5 }); }
}

/* ================================================================== set-pieces through TA (SPEC §4.2) */
function spProj(T) { const { pr } = T; return { X: x => pr.ax + x * pr.K, Y: y => pr.g0 - y * pr.KQ }; }
function paintSetpieceGround(T) {
  const sp = T.L.sp; if (!sp) return;
  const { X, Y } = spProj(T), { pr } = T;
  try { TA.drawSetpieceGround(T.c, sp.S, X, Y, { cx: pr.ax, cy: pr.g0, kT: pr.K, dpr: T.dpr, hexR: pr.Rs, hcx: pr.ax, hcy: pr.ay }); } catch (e) { warnOnce('spg', 'set-piece ground', e); }
}
function paintSetpieceSurface(T) {
  const sp = T.L.sp; if (!sp) return;
  const { X, Y } = spProj(T), { pr } = T;
  try { TA.drawSetpieceSurface(T.c, sp.S, X, Y, { kT: pr.K }); } catch (e) { warnOnce('sps', 'set-piece surface', e); }
}
function setpieceItemsAndHits(T) {
  const sp = T.L.sp; if (!sp) return;
  const { X, Y } = spProj(T), { pr } = T, name = T.L.rec.display_name || T.L.rec.name;
  const items = [];
  try { TA.setpieceItems(sp.S, X, Y, { kT: pr.K, rp: T.L.ext * pr.K, g: T.L.p, dpr: T.dpr }, items); } catch (e) { warnOnce('spi', 'set-piece items', e); }
  for (const it of items) T.items.push(it);
  for (const o of sp.S.feats) {
    const f = o.f; if (!o.hits || f.role === 'core') continue;
    for (const h of o.hits) T.hits.push({ x: X(h[0]) - pr.ax, y: Y(h[1]) - pr.ay, r: Math.max(4, h[2] * pr.K), kind: 'setpiece', ref: { setpiece: f.id }, setpiece: f, tip: () => TA.setpieceTip(f, name) });
  }
  if (T.detail >= 1) for (const s of sp.S.ships) T.ships.push({ x: X(s.x) - pr.ax, y: Y(s.y) - pr.ay, kind: s.kind, v: s.v, flip: s.flip });
}

/* ================================================================== tiles */
/** Sprite box of a tile at this Rpx (css px), anchor = hex centre. */
export function tileBox(rec, Rpx, scale = 1) { const Rs = Rpx * scale, pad = 2; const w = 2.0 * Rs + pad * 2, h = 2.55 * Rs + pad * 2; return { w, h, ax: w / 2, ay: 1.55 * Rs + pad }; }
const DEBUG = () => { try { return typeof location !== 'undefined' && /[?&]hcdebug=1/.test(location.search); } catch { return false; } };

function finishCanvas(cv, T, box, t0, extra = {}) {
  const { pr, L } = T;
  cv.ax = box.ax; cv.ay = box.ay; cv.cssW = box.w; cv.cssH = box.h;
  cv.hits = T.hits; cv.labels = T.labels.sort((a, b) => a.prio - b.prio); cv.ships = T.ships;
  cv.top = Number.isFinite(T.top) ? Math.max(T.top, 0) - box.ay : -pr.Rs * 0.4;
  cv.bottom = Number.isFinite(T.bottom) && T.bottom > -Infinity ? T.bottom - box.ay : pr.Rs * (G0 + Q * S * (L?.ext || 0.6));
  const ext = L?.ext ?? 0.6;
  cv.ground = { rx: ext * pr.K, ryTop: G0 * pr.Rs - ext * pr.KQ, ryBottom: G0 * pr.Rs + ext * pr.KQ };
  Object.assign(cv, extra);
  cv.paintMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return cv;
}
function debugOverlay(T, box) {
  const { c, pr, L } = T;
  c.save(); c.lineWidth = 1; c.strokeStyle = 'rgba(255,0,180,.8)'; c.stroke(hexPath(pr.ax, pr.ay, pr.Rs));
  c.strokeStyle = 'rgba(0,200,255,.8)'; c.stroke(hexPath(pr.ax, pr.ay, pr.Rs * 0.96));
  const ring = []; for (let k = 0; k < 6; k++) { const a = (90 + 60 * k) * D2R; ring.push(P2(T, Math.cos(a) * L.ext, Math.sin(a) * L.ext, 0)); }
  c.strokeStyle = 'rgba(255,220,0,.9)'; c.stroke(pathOf(ring));
  c.restore();
  void box;
}
function assertFit(T) {
  const { pr, L } = T; let worst = 0;
  for (const l of L.lots) for (const q of rectPoly(l.u, l.v, l.su, l.sv, l.a)) { const [x, y] = P2(T, q[0], q[1], 0); worst = Math.max(worst, rhoScr((x - pr.ax) / pr.Rs, (y - pr.ay) / pr.Rs)); }
  if (worst > 0.96) console.warn('[hexcity] ground outside rho 0.96', L.rec.id, worst.toFixed(3));
  return worst;
}

/**
 * Paints the city tile into a NEW canvas (device px = css × dpr). opts: { Rpx, detail (0..3), dpr, scale = 1, suburbOf }.
 * Returns the canvas with ax, ay, cssW, cssH, hits, labels, ships, top, bottom, ground, paintMs (SPEC §7.1).
 */
export function paintTile(rec, opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const Rpx = Math.max(2, +opts.Rpx || 20), scale = +opts.scale || 1, dpr = +opts.dpr || 1;
  const detail = Number.isFinite(opts.detail) ? clamp(opts.detail | 0, 0, 3) : detailForRpx(Rpx);
  const box = tileBox(rec, Rpx, scale);
  const [cv, c] = mkCanvas(box.w, box.h, dpr);
  let T = null;
  try {
    const L = layout(rec);
    const pr = mkProj(box.ax, box.ay, Rpx * scale);
    T = mkPainter(c, L, pr, detail, dpr); T.ground = []; T.terrain = [];
    // ground
    paintBase(T);
    c.save(); c.clip(hexPath(pr.ax, pr.ay, pr.Rs * 0.97));
    paintFields(T);
    paintSetpieceGround(T);
    // build masses (collect ground ops, terrain ops, items)
    const boxesFabric = [];
    T.boxes = boxesFabric;
    paintFeatures(T);
    for (const f of T.terrain) f();
    paintTerraces(T);
    paintRiver(T);
    const fb = fabric(T); // paints the pad itself
    for (const b of fb) boxesFabric.push(b);
    for (const b of boxesFabric) if (!b._sh) { b._sh = 1; }
    paintSetpieceSurface(T);
    paintStreets(T);
    for (const g of T.ground) g();
    paintWalls(T);
    paintQuay(T);
    setpieceItemsAndHits(T);
    c.restore();
    // shadows (one path), then the depth-sorted masses — clipped to the hex, with headroom above for tall monuments
    c.save(); c.clip(tallHexPath(pr.ax, pr.ay, pr.Rs));
    if (T.shadow.length) { const sp = new Path2D(); for (const P of T.shadow) addPoly(sp, P); c.fillStyle = L.pal.key === 'plastico' ? 'rgba(70,48,24,.22)' : SHADOW; c.fill(sp); }
    paintBoxes(T, boxesFabric, T.items);
    c.restore();
    if (L.ruin && rec.active === false) { c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(150,146,138,.35)'; c.fillRect(0, 0, box.w, box.h); c.restore(); }
    // v7: no rim; only at close zoom (detail >= 2) a faint hairline keeps the city hex findable (usaciv paintTile)
    if (detail >= 2 && !L.village) { c.save(); c.lineJoin = 'round'; c.strokeStyle = 'rgba(70,52,30,.25)'; c.lineWidth = 1 / dpr; c.stroke(hexPath(pr.ax, pr.ay, pr.Rs * 0.95)); c.restore(); }
    if (opts.debug || DEBUG()) { debugOverlay(T, box); assertFit(T); }
  } catch (e) {
    console.error('[hexcity] paintTile', rec?.id, e);
    T = T || mkPainter(c, emptyLayout(rec || {}), mkProj(box.ax, box.ay, Rpx * scale), detail, dpr);
    placeholder(c, box, Rpx * scale);
  }
  return finishCanvas(cv, T, box, t0);
}
function placeholder(c, box, Rs) { c.beginPath(); c.ellipse(box.ax, box.ay + G0 * Rs, Rs * 0.4, Rs * 0.25, 0, 0, TAU); c.fillStyle = 'rgba(214,193,148,.9)'; c.fill(); c.lineWidth = 1; c.strokeStyle = OUTLINE; c.stroke(); }

/* ================================================================== suburbs (SPEC §5.4) */
const SPILL_ARCH = { italic: 'italic_colonia', greek: 'greek_hill_polis', arid: 'african_colony', egypt: 'nile_town', north: 'gallic_civitas', marble: 'italic_colonia', military: 'gallic_civitas', plastico: 'italic_colonia' };
const SPILL_KEEP_ARCH = new Set(['italic_colonia', 'greek_hill_polis', 'african_colony', 'nile_town', 'gallic_civitas', 'syrian_colonnade', 'italic_hilltown', 'river_crossing']);
/** The pseudo-city record of a metro spill (v7, usaciv metroSpill): its own pop (5 000 / 9 000 / 4 500), centred in its
 *  cell, seed = cell, the parent's style (palette, tint, fabric archetype). usaciv's spills are town class (4.5e5–9e5 >=
 *  1.5e5): drawn with the town extent 0.66 whatever the converted pop (modeled). */
export function spillRec(sub, parent = sub?.parent || null) {
  const pal = parent?.palette && PALETTES[parent.palette] ? (parent.palette === 'plastico' ? 'italic' : parent.palette) : (sub?.palette || 'italic');
  const arch = parent && SPILL_KEEP_ARCH.has(parent.arch) ? parent.arch : SPILL_ARCH[pal] || 'italic_colonia';
  return { id: 's:' + sub.hx, name: '', seed: Number.isFinite(sub.seed) ? sub.seed : sub.hx, cls: 'oppidum', pop: +sub.pop || 5000, size_eff: 12,
    draw: 'archetype', arch, palette: pal, extent: 0.66, village: false, active: parent?.active !== false, ruin: false,
    site: { sea: null, river: null, roads_deg: sub.roads_deg || [], water_nb: sub.water_nb || [] }, features: [], tint: parent?.tint || null };
}
/** Suburb cluster / metro spill (SuburbRec), same return shape as paintTile (no hits). */
export function paintSuburb(sub, opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (sub?.variant === 'spill') {
    const cv = paintTile(spillRec(sub), opts); cv.hits = []; cv.labels = []; cv.ships = []; return cv;
  }
  const Rpx = Math.max(2, +opts.Rpx || 20), scale = +opts.scale || 1, dpr = +opts.dpr || 1;
  const detail = Number.isFinite(opts.detail) ? clamp(opts.detail | 0, 0, 3) : detailForRpx(Rpx);
  const box = tileBox(sub, Rpx, scale), [cv, c] = mkCanvas(box.w, box.h, dpr);
  const seed = Number.isFinite(sub?.seed) ? sub.seed >>> 0 : fnv('sub:' + (sub?.hx ?? 0));
  const pal = palFor(PALETTES[sub?.palette] ? sub.palette : 'italic', null, false);
  const pr = mkProj(box.ax, box.ay, Rpx * scale);
  const L = { seed, pal, ext: 0.55, p: 0.1, pu: 0.1, pv: 0.1, lots: [], fringe: [], fields: [], feats: [], sea: null, river: null, rec: sub || {}, arch: ARCHETYPES.road_vicus, archId: 'suburb', village: true };
  if (sub?.sea && Number.isFinite(sub.sea.dir_deg)) { const a = sub.sea.dir_deg * D2R; L.sea = { nx: Math.cos(a), ny: Math.sin(a), d: clamp(+sub.sea.d || 0.4, 0.1, 0.95) }; }
  const T = mkPainter(c, L, pr, detail, dpr); T.ground = []; T.terrain = [];
  try {
    paintBase(T, { ext: 0.5, alpha: 0.38 });
    const r = mulberry(seed ^ 0x5b), roads = Array.isArray(sub?.roads_deg) ? sub.roads_deg : [];
    const v = sub?.variant || 'market_gardens';
    const inSea = (u, w) => L.sea ? u * L.sea.nx + w * L.sea.ny > L.sea.d - 0.06 : false;
    const spot = (rmax = 0.7) => { for (let t = 0; t < 30; t++) { const a = r() * TAU, d = Math.sqrt(r()) * rmax, u = Math.cos(a) * d, w = Math.sin(a) * d; if (rho(u, w) <= 0.88 && !inSea(u, w)) return [u, w]; } return [0, 0]; };
    if (sub?.river && Number.isFinite(sub.river.a_in)) { L.river = riverLine(sub.river.a_in, sub.river.a_out ?? sub.river.a_in + 180, +sub.river.w || 0.05, +sub.river.via_centre || 0); paintRiver(T); }
    const roadLines = (roads.length ? roads : [r.range(0, 360)]).map(a => { const e = edgePt(a, 0.95); return [[-e[0] * 0.95, -e[1] * 0.95].map((x, i) => i === 0 ? e[0] * -0.2 : e[1] * -0.2), e]; });
    for (const Ls of roadLines) strokeLine(T, Ls, 0.018, rgbaOf(pal.street, 0.75), { cap: 'butt' });
    const fieldPatch = (cu, cv0, s, a, cols) => { for (let k = 0; k < 4; k++) { const q = rot2(0, (k - 1.5) * s / 4, a); const P = rectPoly(cu + q[0], cv0 + q[1], s, s / 4 * 0.85, a).map(p => P2(T, p[0], p[1], 0)); T.c.fillStyle = cols[k % cols.length]; T.c.globalAlpha = 0.78; T.c.fill(pathOf(P)); T.c.globalAlpha = 1; } };
    if (v === 'villas' || v === 'market_gardens') {
      for (let k = 0; k < (v === 'villas' ? 5 : 9); k++) { const [u, w] = spot(0.78); fieldPatch(u, w, r.range(0.1, 0.18), r.range(0, Math.PI), v === 'villas' ? ['#8e9a4e', '#a6a85a', '#7d8f46'] : pal.field); }
      if (v === 'villas' && detail >= 1) { // vineyard rows
        const [u, w] = spot(0.6), a = r() * Math.PI, p = new Path2D(); for (let i = -3; i <= 3; i++) { const A = rot2(-0.08, i * 0.018, a), B = rot2(0.08, i * 0.018, a), [x0, y0] = P2(T, u + A[0], w + A[1], 0), [x1, y1] = P2(T, u + B[0], w + B[1], 0); p.moveTo(x0, y0); p.lineTo(x1, y1); }
        c.setLineDash([1.2, 1.2]); c.strokeStyle = '#4f6a2c'; c.lineWidth = 1; c.stroke(p); c.setLineDash([]);
      }
      const n = v === 'villas' ? 2 : 3;
      for (let k = 0; k < n; k++) { const [u, w] = spot(0.6), a = r() * Math.PI; const s = v === 'villas' ? 0.07 : 0.035; boxItem(T, { u, v: w, hu: s, hv: s * 0.8, a, z0: 0, h: ST * 1.2, roof: pal.roofKind === 'flat' ? 'flat' : 'hip', rise: s * 0.35, wall: pal.walls[k % 4], roofc: pal.roof, court: v === 'villas' && detail >= 1 ? 0.5 : 0, courtCol: '#7c9a4e' }); for (let t = 0; t < 3; t++) treeItem(T, u + r.range(-0.12, 0.12), w + r.range(-0.1, 0.1), 0, clamp(pr.K * 0.014, 1.2, 4), speciesOf(pal, r()), r()); }
    } else if (v === 'horti') {
      for (let k = 0; k < 4; k++) { const [u, w] = spot(0.7), P = blob(u, w, r.range(0.1, 0.18), r.range(0.08, 0.14), r() * 3, seed + k).map(q => P2(T, q[0], q[1], 0)); c.fillStyle = '#7d9a52'; c.globalAlpha = 0.8; c.fill(pathOf(P)); c.globalAlpha = 1; }
      for (let k = 0; k < (detail >= 2 ? 40 : 18); k++) { const [u, w] = spot(0.78); treeItem(T, u, w, 0, clamp(pr.K * 0.018, 1.3, 5.5), r() < 0.45 ? 'pine' : r() < 0.6 ? 'cypress' : 'round', r()); }
      for (let k = 0; k < 2; k++) { const [u, w] = spot(0.5); boxItem(T, { u, v: w, hu: 0.03, hv: 0.025, a: r(), z0: 0, h: ST, roof: 'hip', rise: 0.015, wall: pal.marble, roofc: pal.roof2 }); }
    } else if (v === 'necropolis') {
      for (const Ls of roadLines) { const len = lineLen(Ls); for (let s = 0.05; s < len; s += 0.06) { const a = along(Ls, s), b = along(Ls, s + 0.01), dx = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dx, dy) || 1; for (const sg of [-1, 1]) { if (r() < 0.3) continue; const u = a[0] - dy / m * 0.04 * sg, w = a[1] + dx / m * 0.04 * sg; if (r() < 0.25) treeItem(T, u, w, 0, clamp(pr.K * 0.012, 1.1, 4), 'cypress', 0.3); else if (r() < 0.4) ellipsePrism(T, u, w, 0.018, 0.018, 0, 0, 0.014, '#e8dcc0', '#cfc2a2', { n: 10 }); else boxItem(T, { u, v: w, hu: 0.014, hv: 0.012, a: Math.atan2(dy, dx), z0: 0, h: 0.01 + r() * 0.014, roof: 'flat', wall: '#e8dcc0', roofc: '#f2e9d4' }); } } }
      for (let k = 0; k < 4; k++) { const [u, w] = spot(0.75); fieldPatch(u, w, 0.14, r() * 3, pal.field); }
      for (let k = 0; k < 2; k++) { const [u, w] = spot(0.6), s2 = 0.035; boxItem(T, { u, v: w, hu: s2, hv: s2 * 0.8, a: r() * 3, z0: 0, h: ST * 1.1, roof: pal.roofKind === 'flat' ? 'flat' : 'hip', rise: s2 * 0.4, wall: pal.walls[k], roofc: pal.roof, court: detail >= 1 ? 0.45 : 0 }); }
    } else if (v === 'kilns') {
      for (let k = 0; k < 3; k++) { const [u, w] = spot(0.55); ellipsePrism(T, u, w, 0.025, 0.025, 0, 0, 0.018, '#b5714e', '#8f5a3e', { n: 12 }); }
      for (let k = 0; k < 3; k++) { const [u, w] = spot(0.6); boxItem(T, { u, v: w, hu: 0.06, hv: 0.025, a: r() * 3, z0: 0, h: ST, roof: 'gable', rise: 0.015, wall: pal.walls[2], roofc: '#6e5e50' }); }
      for (let k = 0; k < 3; k++) { const [u, w] = spot(0.75); const P = blob(u, w, 0.06, 0.04, r(), seed + k).map(q => P2(T, q[0], q[1], 0)); c.fillStyle = 'rgba(150,110,80,.6)'; c.fill(pathOf(P)); }
    } else if (v === 'canabae') {
      const Ls = roadLines[0], len = lineLen(Ls);
      for (let s = 0.1; s < len; s += 0.07) { const a = along(Ls, s), b = along(Ls, s + 0.01), dx = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dx, dy) || 1; for (const sg of [-1, 1]) { const u = a[0] - dy / m * 0.05 * sg, w = a[1] + dx / m * 0.05 * sg; boxItem(T, { u, v: w, hu: 0.022, hv: 0.03, a: Math.atan2(dy, dx), z0: 0, h: ST, roof: 'gable', rise: 0.02, wall: '#e6d8b8', roofc: r() < 0.5 ? '#9c5a3c' : '#8a7a5a' }); } }
      for (let k = 0; k < 5; k++) { const [u, w] = spot(0.8); fieldPatch(u, w, 0.14, r() * 3, pal.field); }
    } else {
      for (let k = 0; k < 6; k++) { const [u, w] = spot(0.8); fieldPatch(u, w, 0.15, r() * 3, pal.field); }
    }
    if (T.shadow.length) { const sp = new Path2D(); for (const P of T.shadow) addPoly(sp, P); c.fillStyle = SHADOW; c.fill(sp); }
    paintBoxes(T, [], T.items);
  } catch (e) { console.error('[hexcity] paintSuburb', sub?.hx, e); }
  return finishCanvas(cv, T, box, t0, { hits: [], labels: [], ships: [] });
}

/* ================================================================== landmark dioramas (SPEC §5.4, technique §2.6) */
/** Landmark diorama (LandmarkRec): disc 0.62R × 0.30R, sprite on it, name plate under the disc. */
export function paintLandmark(lm, opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const Rpx = Math.max(2, +opts.Rpx || 20), scale = +opts.scale || 1, dpr = +opts.dpr || 1, Rs = Rpx * scale, hexPx = Rs * SQ3;
  const box = tileBox(lm, Rpx, scale); box.h += 18; // room for the plate
  const [cv, c] = mkCanvas(box.w, box.h, dpr);
  const ax = box.ax, ay = box.ay, rx = 0.62 * Rs, ry = 0.3 * Rs, cy = ay + G0 * Rs;
  const hits = []; let plate = null, top = cy - ry;
  try {
    const water = lm?.disc === 'water';
    c.beginPath(); c.ellipse(ax + 2, cy + 3, rx, ry, 0, 0, TAU); c.fillStyle = 'rgba(26,16,8,.3)'; c.fill();
    c.beginPath(); c.ellipse(ax, cy + 2, rx, ry, 0, 0, TAU); c.fillStyle = water ? '#2f6f8c' : '#7d6a44'; c.fill();
    const g = c.createRadialGradient(ax - rx * 0.3, cy - ry * 0.4, 1, ax, cy, rx);
    if (water) { g.addColorStop(0, '#6fb0c8'); g.addColorStop(1, '#3f8aa8'); } else { g.addColorStop(0, '#d8cc9a'); g.addColorStop(1, '#a9a468'); }
    c.beginPath(); c.ellipse(ax, cy, rx, ry, 0, 0, TAU); c.fillStyle = g; c.fill(); c.lineWidth = 1; c.strokeStyle = 'rgba(46,28,16,.7)'; c.stroke();
    if (water) { c.beginPath(); c.ellipse(ax, cy, rx * 0.8, ry * 0.75, 0, 0.2, 2.2); c.strokeStyle = 'rgba(223,241,246,.5)'; c.lineWidth = 0.8; c.stroke(); }
    const w = Math.min(clamp(0.95 * hexPx, 22, 120), rx * 1.6);
    let sc = null;
    if (lm?.sprite && SP.spriteInfo(lm.sprite)) sc = SP.getSprite(lm.sprite, w, fnv(lm.name || lm.sprite) % 8, { dpr });
    else if (lm?.ref?.wonder) sc = SP.getWonderSprite({ id: lm.ref.wonder }, w, { dpr });
    if (sc) { const sx = ax - sc.ax, sy = cy + ry * 0.25 - sc.ay; c.drawImage(sc, sx, sy, sc.cssW, sc.cssH); top = Math.min(top, sy); }
    else { // no sprite: draw the primitive on the disc with the tile painter
      const L = { seed: fnv(lm?.name || 'lm'), pal: palFor('italic'), ext: 0.5, p: 0.1, lots: [], fringe: [], fields: [], feats: [], rec: lm || {}, arch: ARCHETYPES.italic_colonia, archId: 'landmark' };
      const T = mkPainter(c, L, mkProj(ax, ay, Rs), detailForRpx(Rs), dpr); T.ground = []; T.terrain = [];
      const F = normFeature({ prim: lm?.prim || 'temple', kind: lm?.prim || 'temple', name: lm?.name, u: 0, v: 0, w: 0.3, h: 0.22, hero: 1 }, 0); F.base = 0; F.foot = footOf(F);
      if (F.prim === 'aqueduct' || F.prim === 'bridge' || F.prim === 'mole' || F.prim === 'wall' || F.prim === 'street') F.line = [[-0.5, 0], [0.5, 0]];
      (FEATURE_PAINTERS[F.prim] || FEATURE_PAINTERS.hall)(T, F, 1);
      for (const f of T.terrain) f(); for (const f of T.ground) f();
      if (T.shadow.length) { const sp = new Path2D(); for (const P of T.shadow) addPoly(sp, P); c.fillStyle = SHADOW; c.fill(sp); }
      paintBoxes(T, T.boxes, T.items); if (Number.isFinite(T.top)) top = Math.min(top, T.top);
    }
    if (lm?.star) TA.starAt(c, ax + rx * 0.82, cy - ry * 0.9, Math.max(3.4, Rs * 0.09));
    hits.push({ x: 0, y: cy - ay - Rs * 0.15, r: Math.max(8, rx * 0.8), kind: lm?.kind === 'wonder' ? 'wonder' : 'feature', ref: lm?.ref || null, landmark: lm });
    // name plate (Cinzel, dark, bronze border) right under the disc lip
    // v7 polish: the plate is NOT baked into the sprite any more (the sprite box was narrower than long names, which
    // came out clipped, "…NON PROMC"); map.js draws it live, measured with the loaded font, only where it is free
    const name = String(lm?.name || ''); if (name) {
      const fs = clamp(Rs * 0.11, 9, 13), ph = fs + 6, py = cy + ry + 5;
      cv.plateTxt = { name, fs, dy: py - ay, ph };
      plate = null; cv._plateBottom = py + ph - ay;
    }
  } catch (e) { console.error('[hexcity] paintLandmark', lm?.name, e); }
  cv.ax = ax; cv.ay = ay; cv.cssW = box.w; cv.cssH = box.h; cv.hits = hits; cv.labels = []; cv.ships = []; cv.plate = plate;
  cv.top = top - ay; cv.bottom = (plate ? plate.y + plate.h : cv._plateBottom ?? cy + ry - ay); cv.ground = { rx, ryTop: G0 * Rs - ry, ryBottom: G0 * Rs + ry };
  cv.paintMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return cv;
}
function roundRectPath(c, x, y, w, h, r) { c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r); c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath(); }

/* ================================================================== medallion dot (SPEC §3) */
const MED_CACHE = new Map();
/** Medallion dot (usaciv drawCityDot): a neutral cream→bronze disc on a dark rim, ringed for cities of 45 000 or more,
 *  a gold laurel wreath for Rome (usaciv's capital star), a small gold star if a wonder stands in the tile. Never the
 *  province colour. */
export function medallion(rec, rpx, dpr = 1) {
  const r = Math.max(1.5, Math.round((+rpx || 3) * 2) / 2), key = (rec?.id ?? '?') + '|' + r + '|' + dpr;
  let cv = MED_CACHE.get(key); if (cv) return cv;
  const rome = rec?.draw === 'rome' || rec?.id === 'roma';
  const pad = rome ? Math.max(3, r * 0.9) : 2, W = r * 2 + pad * 2 + 2, H = W + 1;
  const [can, c] = mkCanvas(W, H, dpr); cv = can;
  const x = W / 2, y = r + pad;
  c.beginPath(); c.arc(x + 0.6, y + 0.9, r * 1.1, 0, TAU); c.fillStyle = 'rgba(0,0,0,.38)'; c.fill();
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  const inactive = rec?.active === false;
  g.addColorStop(0, inactive ? '#d8d2c4' : '#fff6dc'); g.addColorStop(0.6, inactive ? '#b0a898' : '#e6d2a2'); g.addColorStop(1, inactive ? '#8d867a' : '#a9844a');
  c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = g; c.fill(); c.lineWidth = Math.max(0.9, r * 0.2); c.strokeStyle = 'rgba(28,20,10,.9)'; c.stroke();
  if (popOf(rec) >= 45000 && r >= 2.5) { c.beginPath(); c.arc(x, y, r * 0.42, 0, TAU); c.fillStyle = 'rgba(70,50,22,.75)'; c.fill(); }
  if (rome) laurel(c, x, y, r + pad * 0.55, Math.max(1, r * 0.28));
  const wonder = !rome && Array.isArray(rec?.features) && rec.features.some(f => f?.ref?.wonder);
  if (wonder && r >= 2.5) TA.starAt(c, x + r * 0.78, y - r * 0.78, Math.max(2, r * 0.5));
  cv.ax = x; cv.ay = y; cv.cssW = W; cv.cssH = H;
  MED_CACHE.set(key, cv); if (MED_CACHE.size > 3000) MED_CACHE.delete(MED_CACHE.keys().next().value);
  return cv;
}
/** Gold laurel wreath around (x, y): two branches of leaves open at the top, tied at the bottom (Rome's dot). */
function laurel(c, x, y, R, leaf) {
  c.save(); c.lineJoin = 'round';
  for (const side of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 2 + side * (0.35 + k * 0.42), px = x + Math.cos(a) * R, py = y + Math.sin(a) * R;
      const t = a + side * Math.PI / 2;
      c.beginPath(); c.ellipse(px, py, leaf * 1.25, leaf * 0.55, t + side * 0.5, 0, TAU);
      c.fillStyle = '#ffe08a'; c.fill(); c.lineWidth = 0.6; c.strokeStyle = 'rgba(60,40,0,.85)'; c.stroke();
    }
  }
  c.restore();
}

/* ================================================================== info helpers (for map.js tooltips / townInfo) */
/** Plain-words description of an archetype (label, look) for tooltips. */
export function archetypeInfo(id) { const a = ARCHETYPES[id]; return a ? { id, label: a.label, palette: a.palette, look: a.silhouette } : null; }
export const ARCHETYPE_IDS = ARCH_IDS;
