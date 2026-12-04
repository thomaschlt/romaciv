// ROMACIV — illustrated hex map (canvas 2D, on-demand rendering, tile cache per zoom step).
// World coordinates = metres in the grid projection (LAEA lat0 40 lon0 15, WGS84).
// Screen: sx = (x − cx)·k + W/2 ; sy = (cy − y)·k + H/2  (y flipped).
//
// Detail is revealed progressively with the on-screen hex size (hexPx); see API.md § "Zoom levels & city drawing":
//   "empire" (< 10 px): terrain, coast, rivers, provinces, frontier, main roads, city dots, names of the largest
//                       cities only (rank-based, citylayer.js), small legion symbols;
//   "region" (10–40 px): per-hex decor (MODELED), detailed Itiner-e roads, one POI icon per hex (centred), towns as
//                       medallions then dense MINI clusters centred in their hex (js/hexcity.js, from 9–40 px by size);
//   "local"  (≥ 40 px): towns as single-hex tiles (16 procedural archetypes, 45 recognisable signature recipes), suburbs,
//                       landmark dioramas; Rome = a Plastico-like model of AD 117 over its 7-hex flower (js/rome.js,
//                       zoom ceiling raised to hexPx 1400 over Rome's flower, QA v6). See research/v6/SPEC.md and API.md.
// Everything that only changes with zoom (terrain, decor, vectors, roads) is rendered into cached off-screen TILES
// (512 CSS px, zoom steps ×2^(1/3)); towns are composed once per zoom step and cached; icons, labels, overlays and
// addLayer layers are drawn every frame.

import { YIELDS, colorScale, badgeHTML, fmtNum, fmtValue, fmtYear, fmtLatLon, fmtBasis, esc, showTooltipAt, clamp, sourceTitle } from './util.js';
import * as SP from './sprites.js';
import * as TA from './townart.js';
import { buildTerrainLayers, drawTerrainBase, drawLandGrid, drawDecorTiles, DECOR_MIN_HP, landscapeAt } from './terrain.js';
import { createWater, outsideColor, RIVER } from './water.js';
import { assignProvinceColors, buildProvinceBorders, provinceLabelLayout, pathAdd } from './borders.js';

/* ------------------------------------------------------------------ */
/* Projection LAEA ellipsoïdale (Snyder 1987, éq. 3-12, 24-27)         */
/* ------------------------------------------------------------------ */
const D2R = Math.PI / 180;
const A = 6378137, FL = 1 / 298.257223563, E2 = FL * (2 - FL), E = Math.sqrt(E2);
const qfn = s => { const es = E * s; return (1 - E2) * (s / (1 - es * es) - (1 / (2 * E)) * Math.log((1 - es) / (1 + es))); };
const QP = qfn(1), PHI0 = 40 * D2R, LAM0 = 15 * D2R;
const SB1 = qfn(Math.sin(PHI0)) / QP, CB1 = Math.sqrt(1 - SB1 * SB1);
const RQ = A * Math.sqrt(QP / 2);
const DD = A * (Math.cos(PHI0) / Math.sqrt(1 - E2 * Math.sin(PHI0) ** 2)) / (RQ * CB1);
/** lon/lat (degrés WGS84) → [x, y] mètres LAEA de la grille. */
export function project(lon, lat) {
  const lam = lon * D2R - LAM0;
  const sb = qfn(Math.sin(lat * D2R)) / QP, cb = Math.sqrt(Math.max(0, 1 - sb * sb)), cl = Math.cos(lam);
  const B = RQ * Math.sqrt(2 / (1 + SB1 * sb + CB1 * cb * cl));
  return [B * DD * cb * Math.sin(lam), (B / DD) * (CB1 * sb - SB1 * cb * cl)];
}
/** Inverse approchée (sphère authalique) : [x, y] → [lon, lat] ; précision ≈ 0,01° (affichage seulement). */
export function unproject(x, y) {
  const xs = x / DD, ys = y * DD;
  const rho = Math.hypot(xs, ys);
  if (rho < 1e-9) return [15, 40];
  const ce = 2 * Math.asin(rho / (2 * RQ));
  const sb = Math.cos(ce) * SB1 + ys * Math.sin(ce) * CB1 / rho;
  const lam = Math.atan2(xs * Math.sin(ce), rho * CB1 * Math.cos(ce) - ys * SB1 * Math.sin(ce));
  const beta = Math.asin(sb);
  const phi = beta + (E2 / 3 + 31 * E2 * E2 / 180) * Math.sin(2 * beta) + (517 * E2 * E2 / 5040) * Math.sin(4 * beta);
  return [(lam + LAM0) / D2R, phi / D2R];
}

/* ------------------------------------------------------------------ */
/* Style                                                               */
/* ------------------------------------------------------------------ */
const BG = '#0d2a47'; // deep sea (shown only until tiles are rendered; tiles paint the water.js backdrop everywhere)
// terrain (index dicts.terrain) → couleur de base « Civ antique »
// terrain names come from hexes.json dicts (French or English) → canonical keys
const norm = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const TERRAIN_ALIAS = { ocean: 'ocean', cote: 'coast', coast: 'coast', lac: 'lake', lake: 'lake', prairie: 'grassland', grassland: 'grassland', plaine: 'plains', plain: 'plains', plains: 'plains', desert: 'desert', toundra: 'tundra', tundra: 'tundra', neige: 'snow', snow: 'snow' };
const TERRAIN_EN = { ocean: 'Ocean', coast: 'Coast', lake: 'Lake', grassland: 'Grassland', plains: 'Plains', desert: 'Desert', tundra: 'Tundra', snow: 'Snow' };
const RELIEF_ALIAS = { collines: 'hills', hills: 'hills', hill: 'hills', montagnes: 'mountains', mountains: 'mountains', mountain: 'mountains', plat: 'flat', flat: 'flat', inconnu: 'unknown', unknown: 'unknown' };
const RELIEF_EN = { hills: 'Hills', mountains: 'Mountains', flat: 'Flat', unknown: 'Unknown' };
const TERRAIN_COLORS = { ocean: '#183852', coast: '#2c6080', lake: '#37748f', grassland: '#6a8f3e', plains: '#a59656', desert: '#d6bd84', tundra: '#87917f', snow: '#e2e8ea' };
const WATER = new Set(['ocean', 'coast', 'lake']);
const RELIEF_SHADE = { hills: -0.08, mountains: -0.17 };
const SPACING = 25000; // m centre à centre
// Paliers (hexPx) : voir l'en-tête.
const Z_REGION = 10, Z_LOCAL = 40;
const Z_DECOR = 9, Z_ITINERE = 12, Z_CLUSTER_BIG = 22, Z_CLUSTER_ALL = 40;
const DISTRICT_EN = { campus: 'Campus', theatre: 'Theatre', lieu_saint: 'Holy site', camp: 'Encampment', port: 'Harbour', commerce: 'Commercial hub', industrie: 'Industrial zone', aqueduc: 'Aqueduct', loisirs: 'Entertainment', gouvernement: 'Government plaza', grenier: 'Granary' };
// kind de poi.json → kind de sprite de ville (sprites.composeCity). Uniquement des édifices urbains.
const POI_TO_CITY = { theatre: 'theatre', odeon: 'odeon', amphitheatre: 'amphitheatre', circus: 'circus', baths: 'baths', arch: 'arch', library: 'library', aqueduct: 'aqueduct', bridge: 'bridge', temple: 'temple', imperial_cult: 'temple', sanctuary: 'sanctuary', shrine: 'shrine', mithraeum: 'shrine', lighthouse: 'lighthouse', harbour: 'port', port: 'port', forum: 'forum', basilica: 'basilica', stadium: 'circus', camp: 'castra' };
// kinds de poi.json absents de sprites.POI_GLYPH → glyphe d'icône
const POI_GLYPH_EXTRA = { legionary_fortress: 'camp', limes_site: 'limes', anchorage: 'port', imperial_cult: 'temple', mithraeum: 'temple', heroon: 'temple', grove: 'sanctuary', synagogue: 'temple', settlement: 'city', station: 'mansio', forum: 'city', basilica: 'city', market: 'city', walls: 'fort', fountain: 'aqueduct', gymnasium: 'city', curia: 'city', portico: 'city', gardens: 'sanctuary', stadium: 'circus', drain: 'aqueduct', building: 'city' };

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
/** Générateur pseudo-aléatoire déterministe (mulberry32) : même graine → même décor. */
function rnd(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Icônes (viewBox 24×24)
const P_EAGLE = new Path2D('M12 3c1 0 1.6.8 1.6 1.7 0 .5-.2.9-.5 1.2l1.4 1.3 3.6-3.4c.4-.4 1.1-.1 1 .5l-.6 4.3 2.2-1.2c.5-.3 1 .3.7.8l-2.6 4.1c-.6 1-1.7 1.6-2.9 1.6h-1.7l.9 2.6 1.6.6c.4.2.4.8-.1.9l-2.4.4-.7 1.7-.7-1.7-2.4-.4c-.5-.1-.5-.7-.1-.9l1.6-.6.9-2.6H9.3c-1.2 0-2.3-.6-2.9-1.6L3.8 7.6c-.3-.5.2-1.1.7-.8l2.2 1.2-.6-4.3c-.1-.6.6-.9 1-.5l3.6 3.4 1.4-1.3c-.3-.3-.5-.7-.5-1.2C10.4 3.8 11 3 12 3z');
const P_TEMPLE = new Path2D('M12 2.5 2 8h20L12 2.5zM3 9h18v1.6H3zM4.6 11.6h2.2v6H4.6zM8.6 11.6h2.2v6H8.6zM13.2 11.6h2.2v6h-2.2zM17.2 11.6h2.2v6h-2.2zM3 18.6h18v1.6H3zM2 21h20v1.6H2z');
const P_ANCHOR = new Path2D('M12 3.2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM11 7h2v12.4c2.6-.3 4.6-1.9 5.2-4.2l-1.7.4 2.6-3.6 1.6 4.2-1.3-.7C18.6 18.8 15.6 21 12 21s-6.6-2.2-7.4-5.5l-1.3.7 1.6-4.2 2.6 3.6-1.7-.4c.6 2.3 2.6 3.9 5.2 4.2V7zM8 9h8v1.8H8z');

/* ------------------------------------------------------------------ */
/* Carte                                                               */
/* ------------------------------------------------------------------ */
export function createMap(container, RC) {
  const D = RC.data;
  const hexes = D.hexes, C = hexes.cols, N = hexes.n, R = hexes.grid.R_m;
  const dict = hexes.dicts;
  const canvas = document.createElement('canvas'); canvas.className = 'map__canvas';
  container.prepend(canvas);
  const ctx = canvas.getContext('2d');
  const back = document.createElement('canvas'); const bctx = back.getContext('2d');

  /* ---------- géométrie des hexagones ---------- */
  const WX = new Float64Array(N), WY = new Float64Array(N);
  const keyOf = (q, r) => (q + 2048) * 4096 + (r + 2048);
  const index = new Map();
  for (let i = 0; i < N; i++) {
    const q = C.q[i], r = C.r[i];
    WX[i] = R * Math.sqrt(3) * (q + r / 2); WY[i] = R * 1.5 * r;
    index.set(keyOf(q, r), i);
  }
  const CORN = [0, 1, 2, 3, 4, 5].map(k => { const a = (60 * k - 30) * D2R; return [Math.cos(a), Math.sin(a)]; });
  function addHex(p, i, rr = R) {
    const x = WX[i], y = WY[i];
    p.moveTo(x + rr * CORN[0][0], y + rr * CORN[0][1]);
    for (let k = 1; k < 6; k++) p.lineTo(x + rr * CORN[k][0], y + rr * CORN[k][1]);
    p.closePath();
  }
  const RF = R * 1.02; // léger débord pour éviter les liserés d'anticrénelage
  const tKey = dict.terrain.map(n => TERRAIN_ALIAS[norm(n)] || 'plains'), rKey = dict.relief.map(n => RELIEF_ALIAS[norm(n)] || 'flat');
  const terr = i => tKey[C.terrain[i]];
  const relOf = i => C.relief[i] === null ? null : rKey[C.relief[i]];
  const isWater = i => WATER.has(terr(i));
  const kopOf = i => (C.koppen?.[i] ?? null) === null ? '' : (dict.koppen[C.koppen[i]]?.code || '');
  const hexId = i => `${C.q[i]}_${C.r[i]}`;
  // voisins axiaux (pointy-top) ; arête partagée avec le voisin d = coins EDGE[d]
  const NB = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const EDGE = [[0, 1], [5, 0], [4, 5], [3, 4], [2, 3], [1, 2]];
  const neighbor = (i, d) => index.get(keyOf(C.q[i] + NB[d][0], C.r[i] + NB[d][1]));

  /* ---------- blocs spatiaux (« chunks » de 400 km) : chemins vectoriels découpés ---------- */
  const CH = 400000, MARGIN = 100000;
  const chunks = new Map();
  const ckey = (ix, iy) => (ix + 512) * 1024 + (iy + 512);
  function chunkAt(x, y) {
    const ix = Math.floor(x / CH), iy = Math.floor(y / CH), k = ckey(ix, iy);
    let ch = chunks.get(k);
    if (!ch) { ch = { ix, iy, hexes: [], p: {}, poi: [], lens: null }; chunks.set(k, ch); }
    return ch;
  }
  const P = (ch, name) => ch.p[name] || (ch.p[name] = new Path2D());
  function chunksIn(x0, y0, x1, y1) {
    const out = [];
    for (let ix = Math.floor(x0 / CH); ix <= Math.floor(x1 / CH); ix++)
      for (let iy = Math.floor(y0 / CH); iy <= Math.floor(y1 / CH); iy++) { const ch = chunks.get(ckey(ix, iy)); if (ch) out.push(ch); }
    return out;
  }
  /** Polyligne (coordonnées monde à plat x0,y0,x1,y1…) découpée par chunk dans la couche `name`. */
  function addLine(name, xy) {
    let ch = null;
    for (let k = 0; k + 3 < xy.length; k += 2) {
      const c2 = chunkAt(xy[k], xy[k + 1]);
      if (c2 !== ch) { ch = c2; P(ch, name).moveTo(xy[k], xy[k + 1]); }
      P(ch, name).lineTo(xy[k + 2], xy[k + 3]);
    }
  }
  const projFlat = (coords) => { const out = new Float64Array(coords.length * 2); coords.forEach(([lo, la], k) => { const [x, y] = project(lo, la); out[2 * k] = x; out[2 * k + 1] = y; }); return out; };
  function addGeom(name, g) {
    if (!g) return;
    if (g.type === 'LineString') addLine(name, projFlat(g.coordinates));
    else if (g.type === 'MultiLineString' || g.type === 'Polygon') g.coordinates.forEach(c => addLine(name, projFlat(c)));
    else if (g.type === 'MultiPolygon') g.coordinates.forEach(poly => poly.forEach(c => addLine(name, projFlat(c))));
  }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const hexHash = new Uint8Array(N);
  const hexBaseCol = new Array(N); // base fill colour per hex (water.js lobes)
  for (let i = 0; i < N; i++) {
    const t = terr(i), rel = relOf(i);
    let col = TERRAIN_COLORS[t] || '#555';
    col = RELIEF_SHADE[rel] ? shade(col, RELIEF_SHADE[rel]) : shade(col, 0);
    const ch = chunkAt(WX[i], WY[i]); ch.hexes.push(i);
    // water.js: sea / lake hexes get no hex fill (smooth depth backdrop + smoothed shore); land outside the Empire
    // (zone 2) is desaturated / darkened like usaciv's foreign land, with only a faint veil over its decor
    // (zone ≥ 2 land is muted later by one smooth overlay clipped to the smoothed frontier, see renderTile step 3)
    hexBaseCol[i] = col;
    if (!WATER.has(t)) addHex(P(ch, 'base:' + col), i, RF);
    addHex(P(ch, 'grid'), i);
    if (C.feature[i] > 0) addHex(P(ch, 'flood'), i, R * 0.8);
    hexHash[i] = (Math.imul(C.q[i] * 73856093 ^ C.r[i] * 19349663, 2654435761) >>> 24) & 255;
    // (per-hex jitter, hill / mountain marks: terrain.js tint + decor sprites)
    const x = WX[i], y = WY[i];
    if (C.zone[i] <= 1) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  }
  const HOME = { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX + 2 * R, h: maxY - minY + 2 * R };
  const baseKeys = new Set(); for (const ch of chunks.values()) for (const k in ch.p) if (k.startsWith('base:')) baseKeys.add(k);
  // water.js: depth backdrop, land beyond the grid, smoothed coastline (loads data/sea.png asynchronously, then re-tiles)
  const WATERM = createWater({
    N, WX, WY, R, Q: C.q, Rr: C.r, index, keyOf, NB, CORN, EDGE,
    kind: i => { const t = terr(i); return t === 'lake' ? 'lake' : WATER.has(t) ? 'sea' : 'land'; },
    baseColOf: i => hexBaseCol[i], onReady: () => { if (WATERM && WATERM.lakeHexCount?.() !== lakeHexSeen) { lakeHexSeen = WATERM.lakeHexCount(); landKeys = buildTerrainLayers(terrainG()); } bump(); }, // v7: hexified lakes → no decor on them
  });

  // Fleuves : relie les centres d'hexagones fluviaux voisins de même nom (approximation d'après les hexagones ;
  // pas de géométrie de fleuve dans les données). Forêt couvrante (union-find) : pas de triangles.
  {
    const uf = new Int32Array(N).map((_, i) => i);
    const find = a => { while (uf[a] !== a) { uf[a] = uf[uf[a]]; a = uf[a]; } return a; };
    const rEdges = [];
    for (const sameNameOnly of [true, false]) {
      for (let i = 0; i < N; i++) {
        if (!C.river[i]) continue;
        for (let d = 0; d < 3; d++) {
          const j = neighbor(i, d);
          if (j === undefined || !C.river[j]) continue;
          const ni = C.river_name[i], nj = C.river_name[j];
          if (sameNameOnly ? (ni === null || ni !== nj) : (ni !== null && nj !== null && ni !== nj)) continue;
          const a = find(i), b = find(j); if (a === b) continue;
          uf[a] = b;
          rEdges.push([i, j, ni !== null && ni === nj ? 1 : 0]);
        }
      }
    }
    // chaînes lissées (courbes par les milieux des segments), découpées par chunk
    for (const named of [1, 0]) {
      const adj = new Map(); const E = rEdges.filter(e => e[2] === named);
      E.forEach((e, k) => { for (const n of [e[0], e[1]]) { let l = adj.get(n); if (!l) adj.set(n, (l = [])); l.push(k); } });
      const used = new Uint8Array(E.length);
      const walk = (start, k) => {
        const pts = [start]; let cur = start;
        while (k !== undefined && !used[k]) {
          used[k] = 1; const nx = E[k][0] === cur ? E[k][1] : E[k][0]; pts.push(nx); cur = nx;
          const l = adj.get(cur); if (l.length !== 2) break; k = l[0] === k ? l[1] : l[0];
        }
        return pts;
      };
      const chains = [];
      for (const [n, l] of adj) if (l.length !== 2) for (const k of l) if (!used[k]) chains.push(walk(n, k));
      E.forEach((e, k) => { if (!used[k]) chains.push(walk(e[0], k)); });
      const name = named ? 'riverN' : 'river';
      for (const pts of chains) {
        const n = pts.length, X = k => WX[pts[k]], Y = k => WY[pts[k]];
        for (let k = 0; k < n - 1; k++) {
          // morceau k : du milieu (k-1,k) [ou du point 0] au milieu (k,k+1) [ou au dernier point], contrôle = point k
          const sx = k === 0 ? X(0) : (X(k - 1) + X(k)) / 2, sy = k === 0 ? Y(0) : (Y(k - 1) + Y(k)) / 2;
          const ex = k === n - 2 ? X(n - 1) : (X(k) + X(k + 1)) / 2, ey = k === n - 2 ? Y(n - 1) : (Y(k) + Y(k + 1)) / 2;
          const p = P(chunkAt(X(k), Y(k)), name);
          p.moveTo(sx, sy);
          if (k === 0) p.lineTo(ex, ey); else p.quadraticCurveTo(X(k), Y(k), ex, ey);
          if (k === n - 2 && n > 2) { /* dernier morceau : prolonge jusqu'au dernier centre */ p.lineTo(X(n - 1), Y(n - 1)); }
        }
      }
    }
  }

  /* ---------- couches vectorielles ---------- */
  (D.coast?.features || []).forEach(f => addGeom('coast', f.geometry));
  (D.empire?.features || []).forEach(f => addGeom('empire', f.geometry));
  // Provinces (borders.js): ownership from hexes.json, Civ-style colours by greedy graph colouring, borders built from
  // HEX EDGES then Chaikin-smoothed (each shared chain smoothed once → both neighbours use the identical curve).
  // Layers: 'provLine' (province/province chains, per chunk), 'empireLine' (chains facing land outside the Empire);
  // PROV.list[] holds one closed Path2D per province (clip region + tint + inner band).
  const PROV = (() => {
    const nP = dict.province.length;
    const isSea = i => { const t = terr(i); return t === 'ocean' || t === 'coast'; };
    const own = new Int32Array(N).fill(-1);
    for (let i = 0; i < N; i++) { const p = C.province[i]; if (p !== null && p !== undefined && !isSea(i) && C.zone[i] <= 1) own[i] = p; }
    // Empire land with no province in the data: give it to the adjacent province (BFS) so bands and frontier stay closed
    for (let front = [...own.keys()].filter(i => own[i] >= 0); front.length;) {
      const nx = [];
      for (const i of front) for (let d = 0; d < 6; d++) { const j = neighbor(i, d); if (j !== undefined && own[j] < 0 && !isSea(j) && C.zone[j] <= 1) { own[j] = own[i]; nx.push(j); } }
      front = nx;
    }
    const adj = Array.from({ length: nP }, () => null);
    for (let i = 0; i < N; i++) {
      const p = own[i]; if (p < 0) continue; adj[p] ||= new Set();
      for (let d = 0; d < 3; d++) { const j = neighbor(i, d); if (j === undefined) continue; const q = own[j]; if (q >= 0 && q !== p) { adj[p].add(q); (adj[q] ||= new Set()).add(p); } }
    }
    const colors = assignProvinceColors(nP, adj);
    const B = buildProvinceBorders({ N, WX, WY, R, CORN, NB, EDGE, neighbor, owner: i => own[i], cls: j => isWater(j) ? 'water' : C.zone[j] >= 2 ? 'out' : 'gap' });
    for (const f of B.lines) addLine('provLine', f);
    for (const f of B.frontier) addLine('empireLine', f);
    // v7 polish: AD 117 labels for DARE polygons that merge two commands (notes in the province panel)
    const LABEL_117 = { 'Armenia Mesopotamia': 'Armenia · Mesopotamia', 'Galatia et Cappadocia': 'Galatia · Cappadocia' };
    const shortName = n => LABEL_117[n] || String(n).replace(/^Italia,\s*regio\s+/i, 'Regio ');
    const list = [];
    for (const [p, rings] of B.loops) {
      const path = new Path2D(), bb = [Infinity, Infinity, -Infinity, -Infinity];
      for (const f of rings) { pathAdd(path, f, true); for (let k = 0; k < f.length; k += 2) { bb[0] = Math.min(bb[0], f[k]); bb[1] = Math.min(bb[1], f[k + 1]); bb[2] = Math.max(bb[2], f[k]); bb[3] = Math.max(bb[3], f[k + 1]); } }
      list.push({ p, name: dict.province[p], color: colors.get(p) || '#b0a080', path, bb });
    }
    const labels = provinceLabelLayout({ N, WX, WY, R, neighbor, owner: i => own[i], nProv: nP, hexAt: hexAtW })
      .map(l => ({ ...l, name: shortName(dict.province[l.p]).toUpperCase(), regio: /^Italia,\s*regio/i.test(dict.province[l.p]), em: 0, emKey: '' }))
      .sort((a, b) => b.count - a.count);
    D.provinceColorByName = new Map(list.map(o => [o.name, o.color]));
    return { own, list, labels, colors };
  })();
  // Routes Itiner-e : couche `road<kind><certitude>` (kind 0 principale / 1 secondaire ; certitude 0 Certain / 1 Conjectured / 2 Hypothetical)
  for (const f of D.roads?.features || []) {
    const c = f[3], xy = new Float64Array(c.length);
    for (let k = 0; k < c.length; k += 2) { const [x, y] = project(c[k], c[k + 1]); xy[k] = x; xy[k + 1] = y; }
    addLine(`road${f[1]}${f[2]}`, xy);
  }

  /* ---------- villes, unités, merveilles ---------- */
  const cities = (D.cities?.cities || []).map((c, idx) => { const [x, y] = project(c.lon, c.lat); return { c, x, y, idx }; });
  const cityObjById = new Map(cities.map(o => [o.c.id, o]));
  const units = (D.units?.units || []).filter(u => u.placed && u.lon !== null && u.lat !== null).map(u => { const [x, y] = project(u.lon, u.lat); return { u, x, y }; });
  // regroupe les unités d'un même camp (décalage visuel)
  const byPos = new Map();
  units.forEach(o => { const k = `${o.u.lon},${o.u.lat}`; const n = byPos.get(k) || 0; o.slot = n; byPos.set(k, n + 1); });
  units.forEach(o => { o.nSlot = byPos.get(`${o.u.lon},${o.u.lat}`); });
  const wonders = (D.wonders?.wonders || []).filter(w => w.lon !== null && w.lat !== null).map(w => { const [x, y] = project(w.lon, w.lat); return { w, x, y, sk: SP.wonderSpriteKind(w) }; });
  const wonderQids = new Set((D.wonders?.wonders || []).map(w => w.wikidata_id).filter(Boolean));

  /* ---------- données de détail (chargées après la carte de base, progressivement) ---------- */
  const DT = { hexdecor: null, metro: null, roadsMain: null, poi: null };
  let dataVer = 0;
  let HD = null;                    // colonnes hexdecor
  let mainChains = null;            // {g: [{bb, path}]}
  let viaLines = [];                // tracés des voies nommées [{bb, path}] (roads_main.vias[].lines)
  let vias = [];                    // voies nommées (étiquettes)
  // metro
  let MH = null, MCc = null;        // colonnes metro.hexes / metro.cities
  const metroRowByHx = new Map();   // hx → ligne de metro.hexes
  const metroCityById = new Map();  // id → {ci, rows[], radius, in, hx}
  // poi
  let PO = null, POX = null, POY = null, poiGlyph = null, poiSkip = null;
  const poiByHex = new Map();

  // terrain.js: per-hex land tint (cover mixture, elevation, relief, hillshade, jitter), texture families, field
  // patchwork and land-only grid layers; rebuilt once hexdecor (land cover, MODELED) has arrived.
  const terrainG = () => ({ N, C, HD, terr, relOf, kopOf, isWater, neighbor, WX, WY, R, chunkAt, P, addHex, hexHash, spacing: SPACING,
    outside: typeof outsideColor === 'function' ? outsideColor : null, setBase: (i, col) => { hexBaseCol[i] = col; },
    // v7: landscape.json (marshes, centuriation) arrives → rebuild the terrain layers; lake cells hexified by water.js
    rebuild: () => { landKeys = buildTerrainLayers(terrainG()); bump(); }, lakeHex: i => WATERM.isLakeHex?.(i) });
  let lakeHexSeen = 0;
  let landKeys = buildTerrainLayers(terrainG());
  function onHexdecor(J) {
    DT.hexdecor = J; HD = J.cols;
    landKeys = buildTerrainLayers(terrainG());
    bump();
  }
  function onRoadsMain(J) {
    DT.roadsMain = J;
    const e = J.edges.cols, n = J.edges.n;
    // chaînes : on relie les arêtes de même style (classe × certitude) entre nœuds de degré 2, tracé lissé
    const groups = new Map();
    for (let k = 0; k < n; k++) { const g = e.cls[k] * 10 + (e.cert[k] === 2 ? 1 : 0); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(k); }
    // groupe 99 : arêtes rattachées à une voie NOMMÉE (champ `via`, Itiner-e) — tracé renforcé (hiérarchie lisible à l'échelle de l'Empire)
    const gv = []; for (let k = 0; k < n; k++) if (e.via[k] !== null && e.via[k] !== undefined && e.cert[k] !== 2) gv.push(k);
    if (gv.length) groups.set(99, gv);
    mainChains = {};
    for (const [g, list] of groups) {
      const adj = new Map();
      const push = (a, k) => { let l = adj.get(a); if (!l) adj.set(a, (l = [])); l.push(k); };
      for (const k of list) { push(e.a[k], k); push(e.b[k], k); }
      const used = new Set(), chains = [];
      const walk = (start, k0) => {
        const pts = [start]; let cur = start, k = k0;
        while (k !== undefined && !used.has(k)) {
          used.add(k); const nx = e.a[k] === cur ? e.b[k] : e.a[k]; pts.push(nx); cur = nx;
          const l = adj.get(cur); if (l.length !== 2) break;
          k = l[0] === k ? l[1] : l[0];
        }
        return pts;
      };
      for (const [node, l] of adj) if (l.length !== 2) for (const k of l) if (!used.has(k)) chains.push(walk(node, k));
      for (const k of list) if (!used.has(k)) chains.push(walk(e.a[k], k));
      mainChains[g] = chains.map(pts => {
        const p = new Path2D(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        pts.forEach(i => { x0 = Math.min(x0, WX[i]); x1 = Math.max(x1, WX[i]); y0 = Math.min(y0, WY[i]); y1 = Math.max(y1, WY[i]); });
        p.moveTo(WX[pts[0]], WY[pts[0]]);
        for (let q = 1; q < pts.length - 1; q++) {
          const a = pts[q], b = pts[q + 1];
          p.quadraticCurveTo(WX[a], WY[a], (WX[a] + WX[b]) / 2, (WY[a] + WY[b]) / 2);
        }
        const z = pts[pts.length - 1]; p.lineTo(WX[z], WY[z]);
        return { bb: [x0, y0, x1, y1], path: p };
      });
    }
    // étiquettes des voies nommées : orientées selon le segment le plus proche du point d'étiquette
    // tracés réels des voies nommées (vias[].lines, Itiner-e simplifié 0,005°) : renfort au zoom régional
    viaLines = [];
    for (const v of J.vias || []) for (const ln of v.lines || []) {
      if (ln.length < 4) continue;
      const p = new Path2D(); let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (let k = 0; k + 1 < ln.length; k += 2) {
        const [x, y] = project(ln[k], ln[k + 1]);
        if (k === 0) p.moveTo(x, y); else p.lineTo(x, y);
        if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
      }
      viaLines.push({ bb: [bx0, by0, bx1, by1], path: p });
    }
    vias = (J.vias || []).map(v => {
      const [lx, ly] = project(v.label[0], v.label[1]);
      let best = Infinity, ang = 0;
      for (const ln of v.lines || []) for (let k = 0; k + 3 < ln.length; k += 2) {
        const [ax, ay] = project(ln[k], ln[k + 1]), [bx, by] = project(ln[k + 2], ln[k + 3]);
        const d = Math.hypot((ax + bx) / 2 - lx, (ay + by) / 2 - ly);
        if (d < best) { best = d; ang = Math.atan2(-(by - ay), bx - ax); }
      }
      if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
      return { name: v.name, km: v.km || 0, x: lx, y: ly, ang, v };
    });
    bump();
  }
  function onPoi(J) {
    DT.poi = J; PO = J.cols;
    const n = J.n, sl = J.scales || { lon: 10000, lat: 10000 };
    POX = new Float64Array(n); POY = new Float64Array(n); poiGlyph = new Array(n); poiSkip = new Uint8Array(n);
    const wikiRp = new Set((J.dicts.ref_prefix || []).map((p, k) => p.includes('wikidata') ? k : -1).filter(k => k >= 0));
    for (let i = 0; i < n; i++) {
      const [x, y] = project(PO.lon[i] / sl.lon, PO.lat[i] / sl.lat); POX[i] = x; POY[i] = y;
      const key = J.kind_info[PO.kind[i]].key;
      poiGlyph[i] = SP.POI_GLYPH[key] || POI_GLYPH_EXTRA[key] || 'dot';
      // légions / flottes : déjà dessinées depuis units.json (cliquables) ; merveilles : sprite propre
      if (key === 'legion' || key === 'fleet') poiSkip[i] = 1;
      // lieux de culte chrétiens (pleiades_cult_sites : période « Roman » grossière, édifice postérieur à 117) : jamais dessinés comme existants en 117
      if (PO.later && PO.later[i]) poiSkip[i] = 1; // v8 polish: post-117 objects / Hadrianic foundations (pipeline/polish_feat.py)
      else if (PO.x && PO.x[i] === 'Christian') poiSkip[i] = 1;
      else if (PO.rp[i] !== null && wikiRp.has(PO.rp[i]) && wonderQids.has(PO.ref[i])) poiSkip[i] = 2;
      chunkAt(x, y).poi.push(i);
      const hx = PO.hx[i]; if (hx !== null) { let l = poiByHex.get(hx); if (!l) poiByHex.set(hx, (l = [])); l.push(i); }
    }
    for (const ch of chunks.values()) ch.poi.sort((a, b) => PO.tier[a] - PO.tier[b] || (PO.name[b] ? 1 : 0) - (PO.name[a] ? 1 : 0));
    for (const l of poiByHex.values()) l.sort((a, b) => PO.tier[a] - PO.tier[b]);
    bump(false);
  }
  function onMetro(J) {
    DT.metro = J; MH = J.hexes.cols; MCc = J.cities.cols;
    for (let ci = 0; ci < J.cities.n; ci++) metroCityById.set(MCc.id[ci], { ci, id: MCc.id[ci], hx: MCc.hx[ci], radius: MCc.radius[ci], in: MCc.in[ci], rows: [] });
    for (let row = 0; row < J.hexes.n; row++) { metroRowByHx.set(MH.hx[row], row); metroCityById.get(MCc.id[MH.ci[row]])?.rows.push(row); }
    buildTowns(); bump();
  }
  /* ================================================================== */
  /* TOWNS v6 — hex-centred cities (research/v6/SPEC.md §7.3, API.md)    */
  /* ================================================================== */
  // One drawing per OWNER city (detail/hexcities.json, pipeline/build_hexcities.py), CENTRED on its hex (cities.json hx =
  // metro owner hex; the real lon/lat is kept for tooltips and bearings, the snap is MODELED and said so in tooltips):
  //  - art = js/hexcity.js (single-hex tiles: 16 procedural archetypes + 45 signature recipes, suburbs, landmark
  //    dioramas, medallions) and js/rome.js (Rome: Plastico-like model over its 7-hex "flower", AD 117);
  //  - both modules are optional at run time (dynamic import + feature detection): a missing module or data file falls
  //    back to dots at hex centres and a simple centred placeholder cluster (never to the old v5 fabric);
  //  - tiles are cached per (city, zoom step, detail level, dpr) in an LRU sized in DEVICE pixels (24 MP tiles + 6 MP
  //    minis); a tile used in the last 500 ms is never evicted; at most one new tile is painted per frame after
  //    frameT0 + 2 ms, the others use the scaled tile of another zoom step (tileLast) or stay a dot for one frame.
  const SQ3 = Math.sqrt(3);
  const ROME_ID = 'roma', ROME_HX = 6410;
  const TQ = 0.62, TS0 = 0.94, TG0 = 0.10;   // tile projection constants (SPEC §2.3), mirrored for placeholders / castra
  const K_MAX0 = 0.0095, K_MAX_ROME = 0.056; // zoom ceiling: hexPx 237, 1400 near Rome (SPEC §7.3 zoom ceiling)
  let HC = null, ROME = null;                 // js/hexcity.js, js/rome.js (null when missing / incomplete)
  let HCD = null, R117 = null;                // detail/hexcities.json, detail/rome117.json
  let romeReady = false;
  let townsSettled = false;                   // false until hexcities + modules are resolved: towns stay dots (SPEC §8.7)
  const towns = [];                           // [{id, rec, cc, hx, cx, cy, rx, ry, s, active, placeholder}]
  const townById = new Map();                 // owner id → town
  const townByHx = new Map();                 // owner hex → town
  const cityOwner = new Map();                // co-city id → owner id (shares the owner hex / inside its metro area)
  const hexOwner = new Map();                 // hx → {type: 'city'|'suburb'|'landmark'|'rome', ref}
  const townHexSet = new Set();               // owners + spills + flower
  let suburbs = [], landmarks = [];
  let flowerList = [], flowerSet = new Set();
  const landmarkByWonder = new Map(), landmarkByHx = new Map();
  const satSlot = new Map();                  // satellite id → {x, y, scale} (world), only while Rome is drawn
  const tileCache = new Map();                // key → {cv, dev, small, used}
  const tileLast = new Map();                 // id (with prefix) → key of the last painted tile (scaled fallback)
  const cacheDev = [0, 0];                    // device pixels held: [tiles, minis + medallions]
  const CACHE_CAP = [24e6, 12e6];             // v7: [tiles ≤ 220 dev px radius, close-zoom tiles]
  // Releases a canvas's backing store now. WebKit (Safari) counts every canvas against a global memory limit until it is
  // garbage-collected and, past it, refuses new 2D contexts: tiles then come out blank (navy) or without sprites (flat
  // hexes) and Rome disappears. Evicted canvases are therefore shrunk to 0 × 0 at once.
  const freeCanvas = cv => { try { if (cv) { cv.width = 0; cv.height = 0; } } catch { /* detached */ } };
  // a town canvas can sit under several cache keys (shared placeholders, painter caches): freed with its last key only
  const cvRefs = new WeakMap();
  const unref = cv => { const n = (cvRefs.get(cv) || 1) - 1; if (n > 0) cvRefs.set(cv, n); else { cvRefs.delete(cv); freeCanvas(cv); } };
  const paintLog = [];                        // paint times (ms) for map.perf()
  let townsVer = 0;
  const warned = new Set();
  const warnOnce = (k, ...a) => { if (warned.has(k)) return; warned.add(k); console.warn(...a); };
  function hexAtW(x, y) {
    const qf = (Math.sqrt(3) / 3 * x - y / 3) / R, rf = (2 / 3 * y) / R, sf = -qf - rf;
    let q = Math.round(qf), r = Math.round(rf), s = Math.round(sf);
    const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
    if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
    const i = index.get(keyOf(q, r)); return i === undefined ? -1 : i;
  }
  const hashS = s => { let h = 2166136261; for (let k = 0; k < s.length; k++) { h ^= s.charCodeAt(k); h = Math.imul(h, 16777619); } return h >>> 0; };
  const idxOfHexId = id => { const [q, r] = String(id).split('_').map(Number); const i = index.get(keyOf(q, r)); return i === undefined ? -1 : i; };
  /** Hex index of a hexcities record: its "q_r" id when present (authoritative), else hx. */
  const recHx = r => { if (r?.hex) { const j = idxOfHexId(r.hex); if (j >= 0) return j; } const h = r?.hx; return h === null || h === undefined || h < 0 || h >= N ? -1 : h; };
  const sizeEff = rec => { const s = rec?.size_eff ?? rec?.size; return s === null || s === undefined ? null : +s; };

  /* ---------- modules (feature detection) ---------- */
  const HC_API = ['lod', 'paintTile', 'medallion'], ROME_API = ['init', 'ready', 'lod', 'draw', 'bounds', 'satelliteSlots', 'toModel'];
  const hasApi = (m, names) => !!m && names.every(n => typeof m[n] === 'function');
  function loadModules() {
    return Promise.allSettled([import('./hexcity.js'), import('./rome.js')]).then(([a, b]) => {
      if (a.status === 'fulfilled' && hasApi(a.value, HC_API)) HC = a.value; else console.warn('[map] js/hexcity.js unavailable: centred placeholder towns', a.reason?.message || '');
      if (b.status === 'fulfilled' && hasApi(b.value, ROME_API)) ROME = b.value; else console.warn('[map] js/rome.js unavailable: Rome drawn as a single-hex town', b.reason?.message || '');
      try { HC?.configure?.({ project }); } catch (e) { console.warn('[map] HC.configure', e); }
    });
  }

  /* ---------- records ---------- */
  /** Fallback owner records from metro.json (hexcities.json missing): centred placeholders, no features. */
  function metroRecs() {
    const out = [];
    for (const m of metroCityById.values()) {
      if (m.in || !m.rows.length) continue;
      const cc = D.cityById?.get(m.id); if (!cc) continue;
      const s = cc.size ?? null;
      out.push({ id: m.id, name: cc.name, display_name: null, hx: m.hx, lon: cc.lon, lat: cc.lat, size: s, size_eff: s, cls: TA.townClass(s || 0).key,
        seed: hashS('hc:' + m.id), draw: 'placeholder', arch: null, label: null, co: [], active: cc.active_117 !== false, ruin: cc.active_117 === false,
        extent: 0.5 + 0.4 * clamp((s || 3) / 30, 0, 1), features: [], fidelity: 'Placeholder (hexcities.json not loaded): schematic cluster centred in the hex.' });
    }
    return out;
  }
  function buildTowns() {
    if (!MH && !HCD) return;
    towns.length = 0; townById.clear(); townByHx.clear(); cityOwner.clear(); hexOwner.clear(); townHexSet.clear();
    landmarkByWonder.clear(); landmarkByHx.clear(); satSlot.clear(); flowerList = []; flowerSet = new Set();
    suburbs = []; landmarks = []; clearTileCache(); townsVer++; areaCache.clear();
    const recs = HCD?.cities?.length ? HCD.cities : (MH ? metroRecs() : []);
    for (const rec of recs) {
      const hx = recHx(rec); if (hx < 0) continue;
      const cc = D.cityById?.get(rec.id) || null;
      const lon = rec.lon ?? cc?.lon, lat = rec.lat ?? cc?.lat;
      const [rx, ry] = lon !== null && lon !== undefined && lat !== null && lat !== undefined ? project(lon, lat) : [WX[hx], WY[hx]];
      const T = { id: rec.id, rec, cc, hx, cx: WX[hx], cy: WY[hx], rx, ry, s: sizeEff(rec), active: rec.active !== false && cc?.active_117 !== false,
        placeholder: !HCD || rec.draw === 'placeholder', feat: null, fade: fadeOf(rec) };
      towns.push(T); townById.set(rec.id, T);
      if (!townByHx.has(hx)) townByHx.set(hx, T); else warnOnce('dupHx:' + hx, '[map] two owners on hex', hx, townByHx.get(hx).id, rec.id);
      hexOwner.set(hx, { type: 'city', ref: rec.id }); townHexSet.add(hx);
      for (const co of rec.co || []) { const id = typeof co === 'string' ? co : co?.id; if (id && id !== rec.id) cityOwner.set(id, rec.id); }
    }
    // co-cities: metro "in", then any city of cities.json sitting on an owner hex
    for (const m of metroCityById.values()) if (m.in && !townById.has(m.id) && townById.has(m.in) && !cityOwner.has(m.id)) cityOwner.set(m.id, m.in);
    for (const o of cities) {
      const id = o.c.id; if (townById.has(id) || cityOwner.has(id)) continue;
      const T = o.c.hx !== null && o.c.hx !== undefined ? townByHx.get(o.c.hx) : null; if (T) cityOwner.set(id, T.id);
    }
    // v7 metro spills (usaciv metroSpill; SPEC_ADDENDUM §5): pseudo-cities {hx, of, k, pop} centred in their own cell,
    // drawn with the parent's style when neither they nor the parent are dots. They replace the v6 suburb clusters and
    // keep the suburb object shape (owner, variant 'spill') for tooltips / townInfo. Landmark dioramas follow.
    for (const s of HCD?.spills || []) {
      const hx = recHx(s); if (hx < 0 || hexOwner.has(hx)) continue;
      const P = townById.get(s.of); if (!P) continue;
      const S2 = { ...s, hx, owner: s.of, variant: 'spill', d: 1, parent: P.rec, key: `${s.of}:${hx}` }; suburbs.push(S2);
      hexOwner.set(hx, { type: 'suburb', ref: S2 }); townHexSet.add(hx);
    }
    for (const l of HCD?.landmarks || []) {
      const hx = recHx(l); if (hx < 0) continue;
      const L2 = { ...l, hx, key: `${hx}` };
      const prev = hexOwner.get(hx);
      if (prev && prev.type !== 'suburb') { warnOnce('lmHx:' + hx, '[map] landmark on an owned hex', hx, l.name); continue; }
      if (prev?.type === 'suburb') suburbs = suburbs.filter(s => s.hx !== hx); // the diorama replaces the suburb cluster
      landmarks.push(L2); landmarkByHx.set(hx, L2); hexOwner.set(hx, { type: 'landmark', ref: L2 });
      if (l.ref?.wonder) landmarkByWonder.set(l.ref.wonder, L2);
    }
    for (const [k, v] of Object.entries(HCD?.index?.byHx || {})) { const hx = +k; if (!hexOwner.has(hx) && Array.isArray(v)) hexOwner.set(hx, { type: v[0], ref: v[1] }); }
    applyRome();
  }
  /** Rome flower + satellite slots (only once js/rome.js is initialised with its data). */
  function applyRome() {
    flowerList = []; flowerSet = new Set(); satSlot.clear();
    const T = townById.get(ROME_ID); if (!T || !romeReady) return;
    try {
      const fh = ROME.flowerHexes?.() || T.rec.rome?.hexes || [];
      flowerList = [...fh].filter(i => i >= 0 && i < N); flowerSet = new Set(flowerList);
      for (const i of flowerList) { townHexSet.add(i); if (!hexOwner.has(i) || hexOwner.get(i).type === 'suburb') hexOwner.set(i, { type: 'rome', ref: ROME_ID }); }
      for (const s of ROME.satelliteSlots() || []) if (townById.has(s.id)) satSlot.set(s.id, { x: s.x, y: s.y, scale: s.scale || 0.45 });
    } catch (e) { console.warn('[map] Rome flower', e); }
    // no other city's spill inside the flower; Rome's own 2 spills stay (drawn only while the model is hidden, v7)
    suburbs = suburbs.filter(s => !flowerSet.has(s.hx) || s.owner === ROME_ID);
  }
  function initRome() {
    romeReady = false;
    const T = townById.get(ROME_ID);
    if (!ROME || !T || T.rec.draw !== 'rome' || !R117) { applyRome(); return; }
    try {
      const sats = (T.rec.rome?.satellites || []).map(s => townById.get(s.id)?.rec).filter(Boolean);
      ROME.init({ project, hexCenter: hx => [WX[hx], WY[hx]], SPACING, R_m: R, kOfLevel, levelOf, dpr: () => dpr }, T.rec, R117, sats);
      romeReady = !!ROME.ready();
    } catch (e) { console.warn('[map] ROME.init failed: Rome drawn as a single-hex town', e); romeReady = false; }
    // v7 rivers: while the 7-hex model shows, the hydro ribbons are cut out of the flower (the model draws its own Tiber,
    // joined to the hydro Tiber where it crosses the flower outline: rome117 tiberis_ext.handoff), so there is ONE Tiber
    try {
      if (romeReady && WATERM.setRiverMask) {
        const fp = new Path2D(), bb = [Infinity, Infinity, -Infinity, -Infinity];
        for (const h of ROME.flowerHexes()) {
          const x = WX[h], y = WY[h], rr = R * 1.004;
          fp.moveTo(x + rr * CORN[0][0], y + rr * CORN[0][1]); for (let k = 1; k < 6; k++) fp.lineTo(x + rr * CORN[k][0], y + rr * CORN[k][1]); fp.closePath();
          bb[0] = Math.min(bb[0], x - R); bb[1] = Math.min(bb[1], y - R); bb[2] = Math.max(bb[2], x + R); bb[3] = Math.max(bb[3], y + R);
        }
        // v7 polish: only while the model is actually drawn (towns layer on, Rome shown at this zoom), else the hydro Tiber stays
        WATERM.setRiverMask(fp, bb, 18 * Math.sqrt(3), hp => !builtinOff.has('clusters') && romeShownAt(hp));
        clearTileCache(); bump();
      }
    } catch (e) { console.warn('[map] river mask for the Rome model failed', e); }
    applyRome();
  }
  /** Feature record of a town by id (hits → tooltips). */
  function featOf(T, id) {
    if (!T.feat) { T.feat = new Map(); for (const f of T.rec.features || []) T.feat.set(f.id, f); }
    return T.feat.get(id) || null;
  }

  /* ---------- level of detail (v7: usaciv city rules, SPEC_ADDENDUM_city_rules.md §4) ---------- */
  // Rpx = hexPx / sqrt(3). Dot when Rpx < 9, or Rpx < 18 and pop < 18 000, or Rpx < 26 and pop < 9 000; hidden when
  // Rpx < 9 and pop < (Rpx < 6 ? 40 000 : 18 000). Hard switch (no cross-fade), as usaciv. HC.lod is authoritative;
  // the local copy below serves placeholders / a missing js/hexcity.js.
  const popRec = rec => (Number.isFinite(+rec?.pop) && rec.pop !== null ? +rec.pop : (sizeEff(rec) || 0) >= 16 ? 25000 : (sizeEff(rec) || 0) >= 13 ? 12000 : 3000);
  /** hexPx from which a town of Civ size s is a tile (decor skipping, v6 signature kept): 15.6 / 31.2 / 45. */
  const miniFrom = s => (s === null ? 45 : s >= 15 ? 9 * SQ3 : s >= 12 ? 18 * SQ3 : 26 * SQ3);
  function lodLocal(rec, hp) {
    const Rpx = hp / SQ3, pop = popRec(rec), detail = hp < 26 ? 0 : hp < 50 ? 1 : hp < 100 ? 2 : 3;
    if (Rpx < 9 && pop < (Rpx < 6 ? 40000 : 18000)) return { mode: 'hidden', detail: 0, alpha: 0, dotAlpha: 0 };
    if (Rpx < 9 || (Rpx < 18 && pop < 18000) || (Rpx < 26 && pop < 9000)) return { mode: 'dot', detail: 0, alpha: 0, dotAlpha: 1 };
    return { mode: 'tile', detail, alpha: 1, dotAlpha: 0 };
  }
  // inactive towns (active_117 false, or ruin outside the signature recipes) are drawn at 0.55 alpha; the returned alpha
  // is normalised to 0–1 (cross-fade progress), the 0.55 is applied when drawing (T.fade)
  const fadeOf = rec => (rec.active === false || (rec.ruin === true && rec.draw !== 'signature') ? 0.55 : 1);
  function lodOf(T, hp) {
    if (!townsSettled) return { mode: 'dot', detail: 0, alpha: 0, dotAlpha: 1 };
    // Rome follows the normal rules (megalopolis tile + 2 spills) until js/rome.js shows its 7-hex model (Rpx >= 18)
    if (HC && !T.placeholder) {
      try {
        const l = HC.lod(T.rec, hp);
        if (l && l.mode) { const f = fadeOf(T.rec); return f < 1 && l.alpha ? { ...l, alpha: Math.min(1, l.alpha / f) } : l; }
      } catch (e) { warnOnce('lod:' + T.id, '[map] HC.lod', T.id, e); }
    }
    return lodLocal(T.rec, hp);
  }
  /** Rome's level at this hexPx ({mode:'hidden'} when js/rome.js is not ready). */
  function romeLod(hp) {
    if (!romeReady) return { mode: 'hidden', detail: 0, alpha: 0 };
    try { return ROME.lod(hp) || { mode: 'hidden', detail: 0, alpha: 0 }; } catch (e) { warnOnce('romeLod', '[map] ROME.lod', e); return { mode: 'hidden', detail: 0, alpha: 0 }; }
  }
  const romeShownAt = hp => { const l = romeLod(hp); return l.mode !== 'hidden' && (l.alpha ?? 1) >= 0.5; };
  /** A metro spill: shown only when neither it nor its parent is a dot (usaciv drawCityTiles); Rome's spills only while
   *  its 7-hex model is hidden (the model covers them). */
  function spillLodOf(S, hp) {
    const hidden = { mode: 'hidden', detail: 0, alpha: 0 };
    if (!townsSettled) return hidden;
    if (S.owner === ROME_ID && romeLod(hp).mode !== 'hidden') return hidden;
    const P = townById.get(S.owner);
    if (HC?.spillLod && P) { try { return HC.spillLod(S, P.rec, hp) || hidden; } catch (e) { warnOnce('spillLod', '[map] HC.spillLod', e); } }
    const lp = P ? lodLocal(P.rec, hp) : hidden, ls = lodLocal({ pop: S.pop }, hp);
    return lp.mode === 'tile' && ls.mode === 'tile' ? { mode: 'tile', detail: ls.detail, alpha: 1 } : hidden;
  }
  /** World point where a town is drawn: hex centre, or its satellite slot while Rome's model is shown. */
  function townPlace(T, hp) {
    if (T.id === ROME_ID && romeReady && romeLod(hp).mode !== 'hidden') return { x: WX[ROME_HX] ?? T.cx, y: WY[ROME_HX] ?? T.cy, scale: 1, pre: '', rome: true };
    const s = satSlot.size && romeLod(hp).mode !== 'hidden' ? satSlot.get(T.id) : null;
    return s ? { x: s.x, y: s.y, scale: s.scale, pre: 't:', sat: true } : { x: T.cx, y: T.cy, scale: 1, pre: '' };
  }
  /** World point of a city's drawing / dot (owners: hex centre or satellite slot; co-cities: their owner's point). */
  function cityPointW(id) {
    const T = townById.get(id) || townById.get(cityOwner.get(id));
    if (T) { const p = townPlace(T, hexPx()); return [p.x, p.y]; }
    const o = cityObjById.get(id); if (!o) return null;
    const hx = o.c.hx; return hx !== null && hx !== undefined && hx >= 0 && hx < N ? [WX[hx], WY[hx]] : [o.x, o.y];
  }

  /* ---------- tile cache (device-pixel LRU) ----------
   * v7 (SPEC_ADDENDUM §7, usaciv city.js getSprite): a tile is painted at the zoom BUCKET of its css radius, 2^(1/6)
   * steps (ceil: blitted at most 12 % smaller, never blurred up), key `${id}|${bucket}|${detail}|${dpr}`; the layout itself
   * does not depend on the zoom (hexcity.js caches it per city), so one bucket ladder serves both of usaciv's keys.
   * Two LRUs in device pixels: 24 MP for tiles up to 220 device px of radius, 12 MP for close-zoom tiles; an entry used
   * in the last 500 ms is never evicted. Past 480 device px of radius (only the Rome satellites at hexPx > 600) the tile
   * is painted at 480 and scaled up (cheaper than usaciv's direct paint). Sprite corners are snapped to device pixels. */
  const BIG_RPX = 220, MAX_RPX = 480;
  const rBucket = v => 2 ** (Math.ceil(Math.log2(Math.max(1, v)) * 6 - 1e-9) / 6);
  function clearTileCache() { tileCache.clear(); tileLast.clear(); cacheDev[0] = cacheDev[1] = 0; }
  function cachePut(key, cv, small) {
    const old = tileCache.get(key); if (old) { cacheDev[old.small ? 1 : 0] -= old.dev; if (old.cv !== cv) unref(old.cv); }
    const e = { cv, dev: (cv.width || 0) * (cv.height || 0), small, used: performance.now() };
    if (!old || old.cv !== cv) cvRefs.set(cv, (cvRefs.get(cv) || 0) + 1);
    tileCache.set(key, e); cacheDev[small ? 1 : 0] += e.dev;
    const b = small ? 1 : 0; if (cacheDev[b] <= CACHE_CAP[b]) return;
    const now = performance.now();
    const arr = [...tileCache.entries()].filter(([, v]) => v.small === small && now - v.used > 500).sort((a, b2) => a[1].used - b2[1].used);
    for (const [k, v] of arr) { if (cacheDev[b] <= CACHE_CAP[b] * 0.85) break; tileCache.delete(k); cacheDev[b] -= v.dev; unref(v.cv); }
  }
  /** Enforces the town-tile caps after a frame (cachePut never evicts entries used in the last 500 ms, so a fast zoom
   *  through many radius buckets could leave the caches far over their caps): evicts anything not used in this frame. */
  function sweepTownCache() {
    if (cacheDev[0] <= CACHE_CAP[0] && cacheDev[1] <= CACHE_CAP[1]) return;
    const now = performance.now();
    const arr = [...tileCache.entries()].filter(([, v]) => now - v.used > 120).sort((a, b2) => a[1].used - b2[1].used);
    for (const [k, v] of arr) {
      const b = v.small ? 1 : 0; if (cacheDev[b] <= CACHE_CAP[b] * 0.85) continue;
      tileCache.delete(k); cacheDev[b] -= v.dev; unref(v.cv);
    }
  }
  function cacheGet(key) {
    const e = tileCache.get(key); if (!e) return null;
    // a canvas released by another cache (a landmark tile can be a sprites.js canvas): drop the entry, it is repainted
    if (!e.cv.width) { tileCache.delete(key); cacheDev[e.small ? 1 : 0] -= e.dev; cvRefs.delete(e.cv); return null; }
    e.used = performance.now(); return e.cv;
  }
  /** Highest zoom step ≤ L at which the tile stays ≤ 1600 device px wide (deeper zooms scale it up). */
  /** Painted css radius (scale included) of a tile whose true css radius is rNow: its 2^(1/6) bucket, capped at 480 dev px. */
  function paintRadius(rNow) { return Math.min(rBucket(rNow), MAX_RPX / dpr); }
  /** Paints a tile (kind 'c' city, 's' spill, 'l' landmark) at css radius Rb (scale included) → canvas (+ .kT = the
   *  view.k at which it is 1:1, so s2 = view.k / cv.kT), or null. */
  function paintFor(kind, obj, Rb, detail, scale) {
    const Rpx = Rb / scale, kT = Rb * SQ3 / (SPACING * scale), t0 = performance.now();
    let cv = null;
    const ph = kind === 'c' ? obj.placeholder : !HCD;
    if (HC && !ph) {
      try {
        const opts = { Rpx, detail, dpr, scale };
        // Rome as a tile (model hidden below Rpx 18, or js/rome.js missing): an ordinary megalopolis tile in its cell
        const rec = kind === 'c' && obj.rec.draw === 'rome' ? { ...obj.rec, draw: 'archetype', rome: null, extent: 0.96 } : obj.rec;
        cv = kind === 's' ? HC.paintSuburb?.(obj, opts) : kind === 'l' ? HC.paintLandmark?.(obj, opts) : HC.paintTile(rec, opts);
      } catch (e) { warnOnce('paint:' + kind + (obj.id || obj.key), '[map] hexcity paint failed, placeholder used:', obj.id || obj.key, e); cv = null; }
    }
    if (!cv || !cv.width) cv = kind === 'l' ? placeholderLandmark(obj, Rpx, scale) : placeholderTile(kind === 'c' ? obj.rec : obj, Rpx, kind === 's' ? 0.55 : scale, kind === 's');
    if (!cv) return null;
    cv.kT = kT;
    const ms = performance.now() - t0; paintLog.push(cv.paintMs ?? ms); if (paintLog.length > 400) paintLog.shift();
    return cv;
  }
  /** Simple centred placeholder cluster (squashed dimetric, north up): ground disc + seeded extruded lots. MODELED. */
  function placeholderTile(rec, Rpx, scale = 1, suburb = false) {
    const ext = clamp(rec.extent ?? 0.7, 0.3, 0.9) * (suburb ? 0.6 : 1), Rs = Rpx * scale;
    const w = Math.ceil(2 * Rs + 8), hgt = Math.ceil(2.1 * Rs + 10), ax = w / 2, ay = Math.round(hgt * 0.6);
    const cv = document.createElement('canvas'); cv.width = Math.ceil(w * dpr); cv.height = Math.ceil(hgt * dpr);
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.lineJoin = 'round';
    const P = (u, v, z = 0) => [ax + u * TS0 * Rs, ay + (TG0 - TQ * v * TS0) * Rs - z * Rs];
    const st = TA.townStyle(D.cityById?.get(rec.id) || { province: rec.province }), ruin = !!rec.ruin;
    // ground
    const [gx, gy] = P(0, 0), rx = ext * TS0 * Rs, ry = rx * TQ;
    c.fillStyle = ruin ? 'rgba(150,145,135,.7)' : 'rgba(203,185,148,.92)'; c.beginPath(); c.ellipse(gx, gy, rx, ry, 0, 0, Math.PI * 2); c.fill();
    c.lineWidth = 0.8; c.strokeStyle = 'rgba(90,70,40,.5)'; c.stroke();
    // lots on a seeded grid turned by the seed
    let h = (rec.seed || hashS(String(rec.id || rec.key))) >>> 0;
    const rnd2 = () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
    const ang = (20 + rnd2() * 50) * D2R, ca = Math.cos(ang), sa = Math.sin(ang);
    const pitch = Math.max(5 / Math.max(1, Rs), suburb ? 0.16 : 0.1), hp2 = pitch * 0.38, boxes = [];
    const n = Math.ceil(ext / pitch) + 1;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const u = (i * ca - j * sa) * pitch, v = (i * sa + j * ca) * pitch, rr = Math.hypot(u, v) / ext;
      if (rr > 1 || rnd2() < (suburb ? 0.5 : 0.12) + rr * 0.35) continue;
      const corner = (a, b) => P(u + (a * ca - b * sa) * hp2, v + (a * sa + b * ca) * hp2);
      const q = [...corner(-1, -1), ...corner(1, -1), ...corner(1, 1), ...corner(-1, 1)];
      const z = (ruin ? 0.012 : 0.03 + (1 - rr) * 0.07 * (rnd2() * 0.6 + 0.7)) * Rs;
      boxes.push({ y: (q[1] + q[5]) / 2, q, h: z, wall: st.walls[(i + j + 99) % 4], top: ruin ? '#9a948a' : st.roof, ridge: st.hip && z > 2, flat: z < 1 });
    }
    c.globalAlpha = ruin ? 0.6 : 1;
    TA.drawBlocks(c, boxes, [], { band: 6, lw: Rs < 30 ? 0 : 0.5, shadows: Rs >= 20 });
    c.globalAlpha = 1;
    const top = boxes.length ? Math.min(...boxes.map(b => Math.min(b.q[1], b.q[3], b.q[5], b.q[7]) - b.h)) - ay : gy - ry - ay;
    Object.assign(cv, { ax, ay, cssW: w, cssH: hgt, hits: [], labels: [], ships: [], top, bottom: gy + ry - ay, ground: { rx, ryTop: ry - (gy - ay), ryBottom: ry + (gy - ay) }, placeholder: true });
    return cv;
  }
  /** Placeholder landmark diorama: land / water disc, the landmark's sprite, a name plate. */
  function placeholderLandmark(lm, Rpx, scale = 1) {
    const Rs = Rpx * scale, w = Math.ceil(1.5 * Rs + 20), hgt = Math.ceil(1.6 * Rs + 26), ax = w / 2, ay = Math.round(hgt * 0.56);
    const cv = document.createElement('canvas'); cv.width = Math.ceil(w * dpr); cv.height = Math.ceil(hgt * dpr);
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rx = 0.62 * Rs, ry = 0.30 * Rs;
    c.fillStyle = lm.disc === 'water' ? 'rgba(74,147,178,.85)' : 'rgba(196,178,138,.9)'; c.beginPath(); c.ellipse(ax, ay, rx, ry, 0, 0, Math.PI * 2); c.fill();
    c.lineWidth = 1; c.strokeStyle = 'rgba(80,60,30,.55)'; c.stroke();
    const wd = lm.ref?.wonder ? D.wonderById?.get(lm.ref.wonder) : null;
    const size = clamp(Rs * 0.95, 14, 220);
    const sc = wd ? SP.getWonderSprite(wd, size, { dpr }) : lm.sprite && SP.spriteInfo?.(lm.sprite) ? SP.getSprite(lm.sprite, size, 0, { dpr }) : null;
    let top = ay - ry;
    if (sc) { c.drawImage(sc, ax - sc.ax, ay + ry * 0.2 - sc.ay, sc.cssW, sc.cssH); top = Math.min(top, ay + ry * 0.2 - sc.ay); }
    // v7 polish: the name plate is no longer baked into the sprite (a fixed-width plate clipped long names, and a
    // baked plate could not give way to a city banner): drawLandmarks measures it with the loaded font and draws it
    // only where it does not collide
    const fs = clamp(Rs * 0.09, 9, 12), name = String(lm.name || ''), ph = fs + 6, py2 = ay + ry + 3;
    Object.assign(cv, { ax, ay, cssW: w, cssH: hgt, top: top - ay, bottom: py2 + ph - ay, ground: { rx, ryTop: ry, ryBottom: ry },
      plate: null, plateTxt: { name, fs, dy: py2 - ay, ph }, labels: [], ships: [], placeholder: true,
      hits: [{ x: 0, y: -ry * 0.4, r: Math.max(8, rx * 0.7), kind: wd ? 'wonder' : 'feature', ref: lm.ref || null }] });
    return cv;
  }
  /** Cached tile for a drawable at zoom step L: returns {cv, s2, fresh} or null (a paint may be refused by the budget). */
  function tileFor(kind, obj, id, L, detail, scale, small, budget) {
    void L; void small; // v6 signature; v7 keys by the radius bucket of the current zoom
    const Rb = paintRadius(hexPx() / SQ3 * scale), big = Rb * dpr > BIG_RPX, key = `${id}|${Rb.toFixed(3)}|${detail}|${dpr}`;
    let cv = cacheGet(key);
    if (!cv && budget()) { cv = paintFor(kind, obj, Rb, detail, scale); if (cv) { cachePut(key, cv, big); } }
    if (cv) { tileLast.set(id, key); return { cv, s2: view.k / cv.kT }; }
    const lk = tileLast.get(id), lc = lk ? cacheGet(lk) : null;
    if (lc) { F.pending = true; return { cv: lc, s2: view.k / lc.kT }; }
    F.pending = true; return null;
  }
  function loadDetailTowns() {
    // hexcities (+ HC.configure) then rome117 → ROME.init; both optional
    const mods = loadModules();
    TA.loadSetpieces(RC.load).then(() => { clearTileCache(); bump(false); });
    const hcP = RC.load('detail/hexcities').then(j => { HCD = j && Array.isArray(j.cities) ? j : null; if (!HCD) console.warn('[map] hexcities.json has no cities'); })
      .catch(e => console.warn('[map] detail unavailable: hexcities (towns are placeholders)', e?.message || e));
    const rP = RC.load('detail/rome117').then(j => { R117 = j; }).catch(e => console.warn('[map] detail unavailable: rome117', e?.message || e));
    return Promise.all([mods, hcP, rP]).then(() => {
      // v7: hexcities v2 is a compact encoding (feature tuples, defaults); js/hexcity.js restores the v1 records
      try { if (HCD && HC?.inflateData) HCD = HC.inflateData(HCD); } catch (e) { console.warn('[map] hexcities inflate', e); }
      try { HC?.clearLayouts?.(); buildTowns(); initRome(); } catch (e) { console.error('[map] towns', e); } townsSettled = true; bump();
    });
  }
  function bump(tilesToo = true) { if (tilesToo) dataVer++; invalidate(); }
  let detailStarted = false;
  function loadDetail() {
    if (detailStarted) return; detailStarted = true;
    const get = (name, fn) => RC.load(`detail/${name}`).then(j => { try { fn(j); } catch (e) { console.error('[map] detail', name, e); } }).catch(e => console.warn('[map] detail unavailable:', name, e.message));
    // order: decor (light), then roads, areas, objects; town drawings (hexcities + modules) once metro is known
    Promise.all([get('hexdecor', onHexdecor), get('roads_main', onRoadsMain), get('metro', onMetro).then(() => Promise.all([get('poi', onPoi), loadDetailTowns()]))])
      .then(() => RC.emit?.('map:detail', DT));
  }

  /* ---------- état ---------- */
  const view = { cx: HOME.cx, cy: HOME.cy, k: 0.0003 };
  let W = 0, H = 0, dpr = 1;
  const insets = { left: 0, right: 0, top: 0, bottom: 0 };
  let lens = null, lensFn = null;
  let hoverHex = -1, selectedHex = -1, selectedCity = null, hoverCity = null;
  let highlight = null; // Set d'ids
  let cityFilter = null;
  const overlays = new Map();
  const layers = new Map();          // couches addLayer : id → {id, z, draw}
  const builtinOff = new Set();      // couches intégrées désactivées
  let staticDirty = true, frameQueued = false;
  let hatch = null;
  let userMoved = false;
  let lastHits = [];
  const K_MIN = 0.00004;
  /** Zoom ceiling at a view centre: hexPx 1400 within 1.7 spacings of Rome's hex (the flower) (its model has detail down to the insula
   *  block), hexPx 237 everywhere else (SPEC §7.3). */
  const kMaxAt = (cx, cy) => (romeReady && WX[ROME_HX] !== undefined && Math.hypot(cx - WX[ROME_HX], cy - WY[ROME_HX]) < 1.7 * SPACING ? K_MAX_ROME : K_MAX0);

  const hexPx = () => SPACING * view.k;
  const zoomLevelOf = hp => hp < Z_REGION ? 'empire' : hp < Z_LOCAL ? 'region' : 'local';
  const toScreen = (x, y) => [(x - view.cx) * view.k + W / 2, (view.cy - y) * view.k + H / 2];
  const toWorld = (sx, sy) => [(sx - W / 2) / view.k + view.cx, view.cy - (sy - H / 2) / view.k];

  function resize() {
    const r = container.getBoundingClientRect();
    const nd = Math.min(window.devicePixelRatio || 1, 2);
    if (nd !== dpr) { dpr = nd; tiles.forEach(t => pool.push(t.c)); tiles.clear(); clearTileCache(); try { ROME?.clear?.(); } catch { /* ignored */ } }
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    for (const c of [canvas, back]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    if (!userMoved && W > 50 && H > 50) fitHome(false);
    invalidate();
  }

  function invalidate(staticToo = true) { if (staticToo) staticDirty = true; if (!frameQueued) { frameQueued = true; requestAnimationFrame(frame); } }
  const perf = { frames: [], tiles: [] };
  function frame() {
    frameQueued = false;
    if (staticDirty) { staticDirty = false; const t0 = performance.now(); renderStatic(); perf.frames.push(performance.now() - t0); if (perf.frames.length > 400) perf.frames.shift(); }
    renderDynamic();
    sweepTownCache();
  }

  function worldTransform(c) { c.setTransform(dpr * view.k, 0, 0, -dpr * view.k, dpr * (W / 2 - view.cx * view.k), dpr * (H / 2 + view.cy * view.k)); }
  const px = v => v / view.k; // pixels écran → unités monde

  function getHatch(c) {
    if (hatch) return hatch;
    const p = document.createElement('canvas'); p.width = p.height = 8;
    const g = p.getContext('2d'); g.strokeStyle = 'rgba(20,14,10,.55)'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-2, 10); g.lineTo(10, -2); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(6, 10); g.lineTo(10, 6); g.stroke();
    return (hatch = c.createPattern(p, 'repeat'));
  }

  /* ================================================================== */
  /* TUILES                                                              */
  /* ================================================================== */
  const TS = 512;                                  // taille d'une tuile en px CSS
  const STEP = Math.pow(2, 1 / 3);                 // facteur entre deux paliers
  const levelOf = k => Math.max(0, Math.ceil(Math.log(k / K_MIN) / Math.log(STEP) - 1e-9));
  const kOfLevel = L => K_MIN * Math.pow(STEP, L);
  const tiles = new Map();                         // clé « L|tx|ty » → {c, L, tx, ty, ver, used}
  const pool = [];
  let tileVerKey = '';
  const tileVer = () => `${lens?.key || '-'}|${dataVer}|${builtinOff.has('decor') ? 0 : 1}|${builtinOff.has('clusters') ? 0 : 1}`;
  let tileClock = 0;
  const TILE_BUDGET = 6; // ms de rendu de tuiles par image (le reste de l’image : grappes, icônes, étiquettes)

  function tileRange(L, margin = 0) {
    const TW = TS / kOfLevel(L);
    const x0 = view.cx - W / 2 / view.k, x1 = view.cx + W / 2 / view.k, y0 = view.cy - H / 2 / view.k, y1 = view.cy + H / 2 / view.k;
    return [Math.floor(x0 / TW) - margin, Math.floor(x1 / TW) + margin, Math.floor(y0 / TW) - margin, Math.floor(y1 / TW) + margin];
  }
  function getCanvas() { const c = pool.pop() || document.createElement('canvas'); const s = Math.round(TS * dpr); if (c.width !== s) { c.width = s; c.height = s; } return c; }
  function evict(keep) {
    const max = Math.max(24, Math.ceil(keep * 2.4) + 8);
    if (tiles.size <= max) return;
    // the coarsest cached level is kept (few tiles): it is the LOD placeholder under any later zoom / flyTo
    // (at most 12 of them: past that the oldest go too)
    let minL = Infinity; for (const t of tiles.values()) if (t.L < minL) minL = t.L;
    let nMin = 0; for (const t of tiles.values()) if (t.L === minL) nMin++;
    const arr = [...tiles.entries()].filter(e => e[1].L !== minL || nMin > 12).sort((a, b) => a[1].used - b[1].used);
    for (let k = 0; k < arr.length && tiles.size > max; k++) {
      if (arr[k][1].L === minL) { if (nMin <= 12) continue; nMin--; }
      pool.push(arr[k][1].c); tiles.delete(arr[k][0]);
    }
    while (pool.length > 8) freeCanvas(pool.pop());
  }
  function ensureTile(L, tx, ty, ver) {
    const key = `${L}|${tx}|${ty}`; let t = tiles.get(key);
    if (t && t.ver === ver) return t;
    const c = t ? t.c : getCanvas();
    const t0 = performance.now();
    renderTile(c, L, tx, ty);
    perf.tiles.push(performance.now() - t0); if (perf.tiles.length > 400) perf.tiles.shift();
    t = { c, L, tx, ty, ver, used: tileClock }; tiles.set(key, t);
    return t;
  }
  function blitTile(c, t) {
    const kT = kOfLevel(t.L), TW = TS / kT, k = view.k;
    const x0 = t.tx * TW, y1 = (t.ty + 1) * TW;
    const l = Math.round(((x0 - view.cx) * k + W / 2) * dpr), r = Math.round(((x0 + TW - view.cx) * k + W / 2) * dpr);
    const tp = Math.round(((view.cy - y1) * k + H / 2) * dpr), b = Math.round(((view.cy - y1 + TW) * k + H / 2) * dpr);
    c.drawImage(t.c, l, tp, r - l, b - tp);
  }
  /** Dessine les tuiles du palier courant (rend les manquantes dans le budget) ; renvoie true s'il en manque. */
  let lastTileK = 0, lastKChange = 0;
  function drawTiles(c) {
    const L = levelOf(view.k), ver = tileVer(); tileClock++;
    // pendant un zoom continu (k a changé il y a < 140 ms), on ne rend pas de nouvelles tuiles s'il existe un repli :
    // une tuile peut coûter 10–25 ms aux zooms région ; elles sont rendues dès que le zoom se stabilise.
    const nowT = performance.now();
    if (view.k !== lastTileK) { lastTileK = view.k; lastKChange = nowT; }
    const zooming = nowT - lastKChange < 140 && tiles.size > 0;
    const [ax, bx, ay, by] = tileRange(L);
    const need = [];
    for (let tx = ax; tx <= bx; tx++) for (let ty = ay; ty <= by; ty++) need.push([tx, ty]);
    // tuiles prêtes d'abord ; tri des manquantes du centre vers les bords
    const cxT = (ax + bx) / 2, cyT = (ay + by) / 2;
    need.sort((p, q) => Math.hypot(p[0] - cxT, p[1] - cyT) - Math.hypot(q[0] - cxT, q[1] - cyT));
    const t0 = performance.now(); let missing = 0; const ready = [];
    let firstPaint = !tiles.size;
    for (const [tx, ty] of need) {
      const key = `${L}|${tx}|${ty}`, t = tiles.get(key);
      if (t && t.ver === ver) { t.used = tileClock; ready.push(t); continue; }
      if (firstPaint || (!zooming && performance.now() - t0 < TILE_BUDGET)) { const nt = ensureTile(L, tx, ty, ver); nt.used = tileClock; ready.push(nt); }
      else missing++;
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (missing || ready.length < need.length) {
      // LOD placeholder: cached tiles of other levels / versions scaled under the ready ones — coarser levels first
      // (coarsest at the bottom, nearest coarser on top), then finer ones; no level-distance limit for coarser tiles,
      // so a long flyTo always has the full-view tiles underneath (never blank navy land)
      const x0 = view.cx - W / 2 / view.k, x1 = view.cx + W / 2 / view.k, y0 = view.cy - H / 2 / view.k, y1 = view.cy + H / 2 / view.k;
      const fb = [...tiles.values()].filter(t => !(t.L === L && t.ver === ver) && (t.L <= L || t.L - L <= 6))
        .sort((a, b) => (a.L <= L ? 0 : 1) - (b.L <= L ? 0 : 1) || (a.L <= L ? a.L - b.L : b.L - a.L) || (a.ver === ver) - (b.ver === ver));
      const covered = [];
      for (const t of fb) {
        const TW = TS / kOfLevel(t.L), tx0 = t.tx * TW, ty0 = t.ty * TW;
        if (tx0 > x1 || tx0 + TW < x0 || ty0 > y1 || ty0 + TW < y0) continue;
        blitTile(c, t); t.used = tileClock;
        if (t.L <= L) covered.push([tx0, ty0, tx0 + TW, ty0 + TW]);
      }
      // a needed tile with nothing underneath: render ONE coarse placeholder (level L−6, 4× wider, covers up to 16
      // needed tiles) even while zooming, so the next frames are never empty
      if (missing) {
        const TWn = TS / kOfLevel(L);
        for (const [tx, ty] of need) {
          if (tiles.get(`${L}|${tx}|${ty}`)?.ver === ver) continue;
          const mx = (tx + 0.5) * TWn, my = (ty + 0.5) * TWn;
          if (covered.some(b => mx >= b[0] && mx <= b[2] && my >= b[1] && my <= b[3])) continue;
          const Lc = Math.max(0, L - 6), TWc = TS / kOfLevel(Lc), ctx2 = Math.floor(mx / TWc), cty = Math.floor(my / TWc);
          const pt = ensureTile(Lc, ctx2, cty, ver); pt.used = tileClock; blitTile(c, pt);
          covered.push([ctx2 * TWc, cty * TWc, (ctx2 + 1) * TWc, (cty + 1) * TWc]);
          if (performance.now() - t0 > TILE_BUDGET * 3) break;
        }
      }
    }
    for (const t of ready) blitTile(c, t);
    evict(need.length);
    return missing > 0;
  }
  /** Canvas memory exhausted: drop every rebuildable cache (base tiles except those on screen, town tiles, Rome). */
  function releaseCanvasMemory(all = false) {
    warnOnce('canvasMem', '[map] canvas memory exhausted: caches flushed');
    for (const v of tileCache.values()) freeCanvas(v.cv); // (shared canvases included: every key is dropped)
    clearTileCache();
    const keep = new Set(); const L = levelOf(view.k), [ax, bx, ay, by] = tileRange(L);
    for (let tx = ax; tx <= bx; tx++) for (let ty = ay; ty <= by; ty++) keep.add(`${L}|${tx}|${ty}`);
    for (const [k, t] of tiles) if (all || !keep.has(k)) { freeCanvas(t.c); tiles.delete(k); }
    while (pool.length) freeCanvas(pool.pop());
    try { ROME?.releaseMemory?.(); } catch { /* optional */ }
    invalidate();
  }
  // GPU reset / memory pressure: the browser drops every 2D canvas (Chrome fires contextlost / contextrestored on the
  // visible one). Cached tiles would then be blank: flush them all and repaint once the context is back.
  canvas.addEventListener('contextrestored', () => { releaseCanvasMemory(true); for (const SPm of [SP]) SPm.clearCaches?.(); try { RC.emit?.('map:contextrestored'); } catch { /* optional */ } });
  let prefetchQueued = false;
  function schedulePrefetch() {
    if (prefetchQueued) return; prefetchQueued = true;
    const ric = window.requestIdleCallback || (fn => setTimeout(() => fn({ timeRemaining: () => 8 }), 60));
    ric(dl => {
      prefetchQueued = false;
      const L = levelOf(view.k), ver = tileVer();
      const [ax, bx, ay, by] = tileRange(L, 1);
      const t0 = performance.now();
      for (let tx = ax; tx <= bx; tx++) for (let ty = ay; ty <= by; ty++) {
        const t = tiles.get(`${L}|${tx}|${ty}`);
        if (t && t.ver === ver) continue;
        if (performance.now() - t0 > Math.min(10, Math.max(4, dl.timeRemaining?.() ?? 8))) { schedulePrefetch(); return; }
        ensureTile(L, tx, ty, ver).used = tileClock;
      }
      // town tiles of the neighbouring zoom steps (L ± 1) for towns in view, then Rome's sub-tiles: ≤ 4 ms per idle slice
      const t1 = performance.now();
      if (prewarmTowns(L, t1 + 4)) { schedulePrefetch(); return; }
      if (romeReady && ROME.prewarm) { try { ROME.prewarm(layerView(), Math.max(1, 4 - (performance.now() - t1))); } catch (e) { warnOnce('romePrewarm', '[map] ROME.prewarm', e); } }
    }, { timeout: 400 });
  }

  /** Paints missing town tiles of steps L − 1, L, L + 1 for the towns in view until `until`; true if work remains. */
  function prewarmTowns(L, until) {
    if (!townsSettled || !towns.length) return false;
    const x0 = view.cx - W / 2 / view.k - SPACING, x1 = view.cx + W / 2 / view.k + SPACING, y0 = view.cy - H / 2 / view.k - SPACING, y1 = view.cy + H / 2 / view.k + SPACING;
    // v7: the current radius bucket, then the next zoom steps (L ± 1), for owners and metro spills in view
    const hp0 = hexPx();
    for (const hpx of [hp0, SPACING * kOfLevel(L + 1), L > 0 ? SPACING * kOfLevel(L - 1) : 0]) {
      if (!(hpx > 0)) continue;
      for (const T of towns) {
        if (T.cx < x0 || T.cx > x1 || T.cy < y0 || T.cy > y1) continue;
        const pl = townPlace(T, hpx); if (pl.rome) continue;
        const ld = lodOf(T, hpx); if (ld.mode !== 'tile') continue;
        const Rb = paintRadius(hpx / SQ3 * pl.scale), key = `${pl.pre + T.id}|${Rb.toFixed(3)}|${ld.detail}|${dpr}`;
        if (tileCache.has(key)) continue;
        if (performance.now() > until) return true;
        const cv = paintFor('c', T, Rb, ld.detail, pl.scale); if (cv) cachePut(key, cv, Rb * dpr > BIG_RPX);
      }
      for (const S of suburbs) {
        if (WX[S.hx] < x0 || WX[S.hx] > x1 || WY[S.hx] < y0 || WY[S.hx] > y1) continue;
        const sl = spillLodOf(S, hpx); if (sl.mode === 'hidden') continue;
        const Rb = paintRadius(hpx / SQ3), key = `s:${S.key}|${Rb.toFixed(3)}|${sl.detail}|${dpr}`;
        if (tileCache.has(key)) continue;
        if (performance.now() > until) return true;
        const cv = paintFor('s', S, Rb, sl.detail, 1); if (cv) cachePut(key, cv, Rb * dpr > BIG_RPX);
      }
    }
    return false;
  }
  /* ---------- rendu d'une tuile ---------- */
  function renderTile(cv, L, tx, ty) {
    let c = cv.getContext('2d');
    if (!c) { releaseCanvasMemory(); c = cv.getContext('2d'); if (!c) throw new Error('[map] no 2D context (canvas memory)'); }
    const kT = kOfLevel(L), hp = SPACING * kT, TW = TS / kT;
    const x0 = tx * TW, y0 = ty * TW, x1 = x0 + TW, y1 = y0 + TW;
    const wt = () => c.setTransform(kT * dpr, 0, 0, -kT * dpr, -x0 * kT * dpr, y1 * kT * dpr);
    const sp = () => c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pw = v => v / kT;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height);
    const chs = chunksIn(x0 - MARGIN, y0 - MARGIN, x1 + MARGIN, y1 + MARGIN);
    const fillL = (name, style) => { c.fillStyle = style; for (const ch of chs) if (ch.p[name]) c.fill(ch.p[name]); };
    const strokeL = (name) => { for (const ch of chs) if (ch.p[name]) c.stroke(ch.p[name]); };
    const decorOn = !builtinOff.has('decor');
    wt();
    // 0. water.js backdrop: sea coloured by depth + land beyond the grid, split along the smoothed coastline
    const WT = { c, x0, y0, x1, y1, kT, dpr, hp, wt, lens };
    WATERM.drawBackdrop(WT);
    // 1. terrain (ou lens)
    if (!lens) {
      // terrain.js: per-hex land tint ('land:' layers replace the flat 'base:' fills), screen-sized textures (≥ 5 px)
      // and the cropland field patchwork (≥ 6 px, opacity by crop %, MODELED)
      drawTerrainBase(c, fillL, landKeys, hp, kT, dpr, { fields: decorOn });
      fillL('flood', 'rgba(78,150,92,.3)'); // plaine inondable : teinte alluviale verte (Nil, Pô…)
      // 1b. v7: faint land grid UNDER the decor (usaciv order; Rpx > 11, see terrain.js drawLandGrid)
      drawLandGrid(c, strokeL, hp, pw);
    } else {
      for (const ch of chs) {
        if (!ch.lens) continue;
        c.fillStyle = 'rgb(132,123,106)'; if (ch.p.lensAll) c.fill(ch.p.lensAll);
        if (ch.lens.zero) { c.globalAlpha = 0.3; c.fillStyle = ch.lens.zeroColor; c.fill(ch.lens.zero); c.globalAlpha = 1; }
        for (const [col, p] of ch.lens.groups) { c.fillStyle = col; c.fill(p); }
      }
      for (const ch of chs) {
        if (!ch.lens?.unrel) continue;
        c.save(); c.clip(ch.lens.unrel); sp(); c.fillStyle = getHatch(c); c.fillRect(0, 0, TS, TS); c.restore(); wt();
      }
    }
    // 2. décor par hexagone (MODELED), au-dessus du terrain, sous le brouillard et les vecteurs
    if (decorOn && hp >= DECOR_MIN_HP) { sp(); drawDecor(c, chs, hp, kT, x0, y1, x1, y0); wt(); }
    // 3. water.js shore pass (lobes, sea repaint + texture, shallows, foam, waterline, surf, crests, beach, lakes),
    //    then a faint veil over land outside the Empire (its colour is already desaturated in the base fill)
    WATERM.drawShore(WT); wt();
    // 3b. real rivers (water.js, hydro.json = Natural Earth modern courses, MODELED): tapered ribbons, drawn BEFORE the
    //     outside veil so rivers beyond the frontier are muted with the land; false → hex-chain fallback in step 5
    const hydroRivers = WATERM.drawRivers(WT); wt();
    {
      // land outside the Empire (zone-2 hexes AND the raster land beyond the grid), muted like usaciv's Canada/Mexico:
      // desaturate + darken + slate tint, clipped to the smoothed land region MINUS the union of the smoothed province
      // outlines → the colour change follows the same curve as the purple frontier (no hex staircase)
      const landClip = WATERM.landClip(WT);
      if (landClip) {
        const m = R * 4, outP = new Path2D(); outP.rect(x0 - m, y0 - m, x1 - x0 + 2 * m, y1 - y0 + 2 * m);
        for (const o of PROV.list) { const b = o.bb; if (b[0] > x1 + m || b[2] < x0 - m || b[1] > y1 + m || b[3] < y0 - m) continue; outP.addPath(o.path); }
        c.save(); c.clip(landClip, 'evenodd'); c.clip(outP, 'evenodd'); sp();
        c.globalCompositeOperation = 'saturation'; c.globalAlpha = 0.58; c.fillStyle = '#808080'; c.fillRect(0, 0, TS, TS);
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
        c.fillStyle = lens ? 'rgba(8,12,18,.5)' : 'rgba(8,12,18,.24)'; c.fillRect(0, 0, TS, TS);
        c.fillStyle = 'rgba(70,82,96,.2)'; c.fillRect(0, 0, TS, TS);
        c.restore(); wt();
      }
    }
    // 4. grille
    // (terrain view: land grid drawn in step 1b under the decor; under a lens the full grid as before)
    if (lens) { if (hp >= 16) { c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = pw(clamp(hp / 60, 0.5, 1.2)); strokeL('grid'); } }
    c.lineJoin = c.lineCap = 'round';
    // 5. fleuves — FALLBACK only (until / unless hydro.json loads): hex-centre chains of river hexes. With hydro.json the
    //    real tapered rivers are drawn in step 3b; hex `river` flags then serve yields and tooltips only.
    c.lineJoin = c.lineCap = 'round';
    if (hp >= 2 && !hydroRivers) {
      const ra = clamp((hp - 2) / 6, 0.35, 1);
      // fleuves nommés plus lisibles à l'échelle de l'Empire (Nil, Rhin, Danube, Euphrate…) ; plus discrets de près, où le
      // tracé reconstitué d'hexagone en hexagone (approximation de 25 km) ne doit pas dominer
      // v7 rivers: same palette and width rule as water.js ribbons (major mouth width max(2, min(hp/8, 2.2·hp^.33))),
      // so a late hydro.json load changes the course detail, not the look
      const wN = Math.max(2.0, Math.min(hp / 8, 2.2 * Math.pow(hp, 0.33))) * 0.75;
      if (hp >= 8 && !lens) { c.strokeStyle = 'rgba(28,58,84,.34)'; c.lineWidth = pw(wN + 0.5 + 0.08 * wN); strokeL('riverN'); }
      c.strokeStyle = lens ? 'rgba(120,180,220,.5)' : hp < 14 ? RIVER.fillLow : RIVER.fill; c.globalAlpha = lens ? 1 : ra;
      c.lineWidth = pw(wN); strokeL('riverN');
      if (hp >= 6) { c.lineWidth = pw(clamp(0.25 * Math.sqrt(hp), 0.6, 3)); c.globalAlpha = lens ? 0.8 : 0.8 * clamp((hp - 6) / 6, 0.3, 1); strokeL('river'); }
      c.globalAlpha = 1;
    }
    // 6. côte : drawn by water.js in step 3 (smoothed hex coastline); coast.json (AWMC) is no longer stroked — it does
    //    not follow the hex land/sea split and produced a second, misaligned outline
    // 7. routes
    drawRoadsTile(c, chs, hp, pw, x0, y0, x1, y1);
    // 8. provinces — Civ VI / usaciv style: each province has its own colour; a band runs along the INSIDE of its
    // smoothed border (stroke of the province's own loop clipped to that loop → only the inner half shows), plus a
    // light tint of the whole province (stronger at Empire scale), then one thin dark line on shared borders.
    // Dimmed (no tint, weaker band) when a lens is active so the lens colours stay readable.
    if (hp >= 2.5) {
      // Civ-board readability (WP2): light tint only at Empire / region scale, a thinner band; from Z_LOCAL (40 px) the band
      // becomes a 1.2 px line in the province colour (no fill, no fade) so it never paints over the terrain sprites
      const tintA = lens ? 0 : hp < Z_REGION ? 0.10 : hp < Z_LOCAL ? 0.04 : 0;
      // v7 (terrain mosaic): band a little wider / stronger so province borders still read over the per-hex colours
      const bandA = lens ? 0.4 : 0.68;
      const bw = clamp(hp * 0.15, 1.8, 4.5); // visible band depth, CSS px
      c.lineJoin = 'round'; c.lineCap = 'round';
      // clip everything to water.js's smoothed land region so coastal bands end exactly at the drawn waterline
      const landClip = WATERM.landClip(WT);
      c.save(); if (landClip) c.clip(landClip, 'evenodd');
      for (const o of PROV.list) {
        const b = o.bb; if (b[0] > x1 + R || b[2] < x0 - R || b[1] > y1 + R || b[3] < y0 - R) continue;
        c.save(); c.clip(o.path);
        c.fillStyle = o.color; c.strokeStyle = o.color;
        if (hp >= Z_LOCAL && !lens) { c.globalAlpha = 0.85; c.lineWidth = pw(2 * 1.6); c.stroke(o.path); }  // inner half = 1.6 px
        else {
          if (tintA) { c.globalAlpha = tintA; c.fill(o.path); }
          c.globalAlpha = bandA * 0.55; c.lineWidth = pw(2 * bw); c.stroke(o.path);           // soft inner fade
          c.globalAlpha = bandA; c.lineWidth = pw(2 * bw * 0.5); c.stroke(o.path);         // solid edge stripe
        }
        c.restore();
      }
      c.restore();
      c.strokeStyle = lens ? 'rgba(240,230,210,.45)' : hp >= Z_LOCAL ? 'rgba(15,10,5,.4)' : 'rgba(15,10,5,.55)';
      c.lineWidth = pw(hp >= Z_LOCAL ? 1 : clamp(hp * 0.055, 1, 2.2)); strokeL('provLine');
    }
    // 8b. v7 rivers: at Empire zoom (hexPx < 14) the major rivers' fill again above roads and province bands
    if (hydroRivers && hp < 14) { WATERM.drawRiversTop(WT); wt(); }
    // 9. frontière de l'Empire (pourpre, style Civ) — smoothed hex-edge chains facing land outside the Empire; thin core
    //    on a soft dark casing (usaciv-like) so the frontier stays legible without hiding the decor
    c.lineJoin = c.lineCap = 'round';
    c.strokeStyle = 'rgba(60,20,50,.35)'; c.lineWidth = pw(clamp(hp / 8, 2, 4)); strokeL('empireLine');
    c.strokeStyle = 'rgba(232,170,205,.85)'; c.lineWidth = pw(clamp(hp / 40, 0.8, 1.6)); strokeL('empireLine');
  }

  function drawRoadsTile(c, chs, hp, pw, x0, y0, x1, y1) {
    const roadsA = lens && lens.key !== 'roads' ? 0.5 : 1;
    c.lineJoin = c.lineCap = 'round';
    if (hp < Z_ITINERE && mainChains) {
      // ÉCHELLE DE L'EMPIRE : graphe roads_main (hexagone à hexagone), traits beiges continus à bord sombre.
      // Itiner-e « Certain » et « Conjectured » (voie attestée, tracé reconstitué : 95 % des voies principales) en trait
      // continu ; « Hypothetical » (existence incertaine) en pointillé — même codage que les tracés détaillés.
      const pathOf = g => { const p = new Path2D(); let any = false; for (const ch of mainChains[g] || []) { const b = ch.bb; if (b[0] > x1 + R || b[2] < x0 - R || b[1] > y1 + R || b[3] < y0 - R) continue; p.addPath(ch.path); any = true; } return any ? p : null; };
      // Hiérarchie (style seulement, pas de donnée en plus) : voies NOMMÉES (groupe 99) > principales (cls 1) > secondaires
      // (cls 2 : fines, sans bord sombre sous 9 px, pour ne pas former un maillage illisible).
      const p10 = pathOf(10), p11 = pathOf(11), p20 = hp >= 5 ? pathOf(20) : null, p21 = hp >= 7 ? pathOf(21) : null;
      const pv = pathOf(99);
      // Empire scale (< 7 px): the NAMED viae are the legible arterials (wide, light, dark casing, like usaciv's interstates);
      // other main roads recede (thinner, softer casing) so the network does not read as a uniform mesh.
      const far = clamp((7 - hp) / 2.5, 0, 1);
      // widths kept well under a hex (usaciv-like): at 8–12 px the network must not hide the terrain
      const w1 = clamp(hp * 0.2, 1, 2) * (1 - 0.15 * far), w2 = clamp(hp * 0.1, 0.5, 1), wv = clamp(hp * 0.3, 1.8, 3.2);
      c.globalAlpha = roadsA;
      const dash = [pw(w1 * 2.2), pw(w1 * 1.6)];
      const str = (p, w, col, d) => { if (!p) return; c.setLineDash(d ? dash : []); c.lineWidth = pw(w); c.strokeStyle = col; c.stroke(p); };
      const a2 = clamp((hp - 5) / 5, 0.35, 1);
      if (hp >= 9) { str(p20, w2 + 1, 'rgba(40,24,10,.4)'); str(p21, w2 + 1, 'rgba(40,24,10,.25)', true); }
      str(p20, w2, `rgba(214,190,140,${0.62 * a2})`); str(p21, w2, `rgba(214,190,140,${0.38 * a2})`, true);
      // two-pass strokes: soft brown casing rgba(60,40,20,.35) + parchment core #d9c39a (named viae a touch stronger)
      str(p11, w1 * .7 + 1.2, 'rgba(60,40,20,.3)', true); str(p10, w1 + 1.6, 'rgba(60,40,20,.35)');
      str(pv, wv + 1.8, 'rgba(60,40,20,.5)');
      str(p11, w1 * .7, 'rgba(217,195,154,.65)', true); str(p10, w1, '#d9c39a');
      str(pv, wv, '#e6d3a6');
      if (hp >= 4) str(pv, Math.max(0.7, wv * 0.24), 'rgba(150,84,40,.35)'); // axe central (dallage) des voies nommées
      c.setLineDash([]); c.globalAlpha = 1;
      return;
    }
    if (hp < 4) return;
    // RÉGIONAL / LOCAL : tracés Itiner-e détaillés
    const a = clamp((hp - 4) / 8, 0.3, 1) * roadsA;
    const strokeL = (name) => { for (const ch of chs) if (ch.p[name]) c.stroke(ch.p[name]); };
    const w0 = clamp(hp / 14, 1.2, 4.5), w1 = clamp(hp / 30, 0.6, 2.2);
    // secondaires
    c.lineWidth = pw(w1);
    c.strokeStyle = `rgba(206,182,132,${0.75 * a})`; strokeL('road10');
    c.strokeStyle = `rgba(206,182,132,${0.55 * a})`; strokeL('road11');
    c.setLineDash([pw(3), pw(4)]); c.strokeStyle = `rgba(206,182,132,${0.55 * a})`; strokeL('road12'); c.setLineDash([]);
    // principales : bord sombre puis remplissage beige
    c.lineWidth = pw(w0 + 1.6); c.strokeStyle = `rgba(60,40,20,${0.35 * a})`; strokeL('road00'); strokeL('road01');
    c.setLineDash([pw(w0 * 2), pw(w0 * 1.6)]); strokeL('road02'); c.setLineDash([]);
    c.lineWidth = pw(w0);
    c.globalAlpha = a; c.strokeStyle = '#d9c39a'; strokeL('road00');
    c.globalAlpha = 0.85 * a; strokeL('road01');
    c.setLineDash([pw(w0 * 2), pw(w0 * 1.6)]); c.globalAlpha = 0.8 * a; strokeL('road02'); c.setLineDash([]); c.globalAlpha = 1;
    // voies nommées (Itiner-e, tracé simplifié) : renfort au-dessus des principales, jusqu'au zoom local moyen
    if (viaLines.length && hp < 80) {
      const p = new Path2D(); let any = false;
      for (const v of viaLines) { const b = v.bb; if (b[0] > x1 + R || b[2] < x0 - R || b[1] > y1 + R || b[3] < y0 - R) continue; p.addPath(v.path); any = true; }
      if (any) {
        const fa = clamp((80 - hp) / 30, 0, 1) * roadsA, wv = clamp(hp / 9, 2.6, 6);
        c.globalAlpha = fa;
        c.lineWidth = pw(wv + 2); c.strokeStyle = 'rgba(60,40,20,.45)'; c.stroke(p);
        c.lineWidth = pw(wv); c.strokeStyle = '#e6d3a6'; c.stroke(p);
        c.lineWidth = pw(Math.max(0.7, wv * 0.24)); c.strokeStyle = 'rgba(150,84,40,.35)'; c.stroke(p);
        c.globalAlpha = 1;
      }
    }
  }

  /* ---------- décor par hexagone (MODELED, règle écrite) ----------
   * Composition usaciv-like in terrain.js (drawDecorTiles; rules and zoom levels in its header): mountain massifs
   * (+ bridge massifs toward mountain neighbours), hillocks, tree clumps by forest %, tufts / scrub / rocks / dunes on
   * 13 jittered spots, attested vines and olives, farmsteads in high-crop hexes. No decor in the town fabric drawn by
   * composeCity, nor near the hex centre when the hex has a POI icon. Water crests / glints: water.js. */
  /** No decor sprites on a hex whose drawing is shown at this tile's zoom (owner from its mini threshold, Rome's flower
   *  from the blot, spills from 22 px, suburbs from 26 / 50 px, landmark dioramas from 22 px). */
  function decorSkip(i, hp) {
    const o = hexOwner.get(i); if (!o || !townsSettled) return false;
    if (o.type === 'city') { const T = townById.get(o.ref); return !T || hp >= miniFrom(T.rec.village ? null : T.s) * 0.9; }
    if (o.type === 'rome') return hp >= 2.5;
    if (o.type === 'suburb') return hp >= (o.ref?.variant === 'spill' ? 22 : (o.ref?.d ?? 1) >= 2 ? 50 : 26);
    if (o.type === 'landmark') return hp >= Z_CLUSTER_BIG;
    return true;
  }
  function drawDecor(c, chs, hp, kT, x0, y1, x1, y0) {
    const S = SPACING;
    const list = [];
    for (const ch of chs) for (const i of ch.hexes) {
      const x = WX[i], y = WY[i];
      // sprites rise up to ~1.2 hex above their hex: keep hexes just below the tile (world y < y0)
      if (x < x0 - 1.5 * S || x > x1 + 1.5 * S || y > y1 + 1.5 * S || y < y0 - 2.5 * S) continue;
      if (!isWater(i) && !decorSkip(i, hp)) list.push(i); // town, suburb, landmark and Rome-flower hexes: no decor sprites
    }
    const hasPoi = i => { if (!PO || metroRowByHx.has(i)) return false; const l = poiByHex.get(i); return !!l && l.some(p => !poiSkip[p]); };
    const urbAt = () => null;
    drawDecorTiles(c, list, { hp, kT, x0, y1, dpr, WX, WY, C, HD, terr, relOf, kopOf, isWater, neighbor, alpha: lens ? 0.22 : 1, hasPoi, urbAt, getSprite: SP.getSprite });
  }

  /* ================================================================== */
  /* RENDU PAR IMAGE (tuiles + couches)                                  */
  /* ================================================================== */
  let F = null; // contexte de l'image courante (collisions d'étiquettes, cibles, ensembles)
  let frameT0 = 0; // début de l'image en cours (budget partagé tuiles + grappes)
  function renderStatic() {
    const c = bctx, hp = hexPx();
    frameT0 = performance.now();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = BG; c.fillRect(0, 0, W, H);
    const grad = c.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.75);
    grad.addColorStop(0, 'rgba(45,90,125,.25)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = grad; c.fillRect(0, 0, W, H);
    const pending = drawTiles(c);
    lastHits = [];
    placedPrev = placedNow; placedNow = new Map();
    F = { hp, boxes: [], hits: lastHits, clusterCity: new Map(), townDrawn: new Map(), townWonders: new Set(), pending: false, visHexes: null, poiUsed: new Map() };
    const LV = layerView();
    const all = [...BUILTIN, ...[...overlays.entries()].map(([id, fn]) => ({ id, z: 48, draw: fn, overlay: true })), ...layers.values()].sort((a, b) => a.z - b.z);
    for (const L of all) {
      if (L.builtin && builtinOff.has(L.id)) continue;
      c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0);
      try { L.draw(c, L.overlay ? api.viewInfo() : LV); } catch (e) { console.error(`[map] layer ${L.id}`, e); }
      c.restore();
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (pending || F.pending) invalidate(); else schedulePrefetch();
    if (!detailStarted) setTimeout(loadDetail, 0);
  }

  /** Objet « vue » passé aux couches (addLayer). */
  function layerView() {
    const hp = hexPx();
    return {
      scale: view.k, k: view.k, pxPerHex: hp, hexPx: hp, zoomLevel: zoomLevelOf(hp), width: W, height: H, dpr,
      cx: view.cx, cy: view.cy,
      worldToScreen: toScreen, toScreen, toWorld, lonLatToScreen: api.lonLatToScreen,
      hexCenter: i => toScreen(WX[i], WY[i]), hexWorld: i => [WX[i], WY[i]],
      visibleHexes, lens: lens?.key ?? null, state: RC.state,
      addHit: h => { lastHits.push(h); }, collides, reserve: b => F.boxes.push(b),
      isCityDimmed: id => !!((highlight && !highlight.has(id)) || (cityFilter && D.cityById?.get(id) && !cityFilter(D.cityById.get(id)))),
      cityArea: api.cityArea, detail: DT, clusterDrawn: id => F.clusterCity.has(id),
      // screen point of a unit's camp drawing (moved outside a drawn town core, see unitPoint)
      unitPoint: id => { const o = unitByIdM.get(id); return o ? unitPoint(o) : null; },
      // town footprint of a city at this zoom (known before the towns layer draws: usable by layers with z < 45)
      // drawing footprint of a town at this zoom, known before the towns layer draws (z < 45): {x, y, r, alpha, top, bottom,
      // ground: {rx, ryTop, ryBottom} (screen px, relative to y), mode, detail, sat, rome}
      townDrawn: id => townDrawnEst(id),
      /** World point of a city's drawing / dot (owner hex centre, satellite slot, owner's point for co-cities). */
      cityPoint: id => { const p = cityPointW(id); return p ? toScreen(p[0], p[1]) : null; },
      hexCity: id => townById.get(id)?.rec || null,
      requestRender: () => { F.pending = true; },
      poiSlot, inUrbanArea: i => metroRowByHx.has(i), hexAtWorld: (x, y) => hexAtW(x, y), hexId,
    };
  }
  // town labels may sit on their own town (citylayer reserves town cores, flagged .town, for the other layers)
  function collidesNoTown(b) { for (const o of F.boxes) if (!o.town && b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y) return true; return false; }
  function collides(b) { for (const o of F.boxes) if (b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y) return true; return false; }
  // Label hysteresis: greedy placement re-solved every frame made labels blink while the camera moved (a sub-pixel shift
  // flips which of two neighbours wins). A keyed item placed last frame (incumbent) only yields to unkeyed boxes and
  // other incumbents; a newcomer also yields to where last frame's incumbents stood (centre in world units, size in px).
  let placedPrev = new Map(), placedNow = new Map();
  const ovl = (b, o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y;
  function blockedK(b, key, noTown) {
    const inc = placedPrev.has(key);
    for (const o of F.boxes) { if ((noTown && o.town) || (inc && o.nw)) continue; if (ovl(b, o)) return true; }
    if (!inc) for (const [k, p] of placedPrev) {
      if (placedNow.has(k)) continue;
      const [sx, sy] = toScreen(p.x, p.y);
      if (ovl(b, { x: sx - p.w / 2, y: sy - p.h / 2, w: p.w, h: p.h })) return true;
    }
    return false;
  }
  function claimK(b, key) {
    b.nw = !placedPrev.has(key); F.boxes.push(b);
    const [x, y] = toWorld(b.x + b.w / 2, b.y + b.h / 2); placedNow.set(key, { x, y, w: b.w, h: b.h });
  }
  const placeK = (b, key, noTown) => { if (blockedK(b, key, noTown)) return false; claimK(b, key); return true; };
  function visibleHexes(marginHex = 1) {
    if (F.visHexes && marginHex === 1) return F.visHexes;
    const m = marginHex * SPACING;
    const x0 = view.cx - W / 2 / view.k - m, x1 = view.cx + W / 2 / view.k + m, y0 = view.cy - H / 2 / view.k - m, y1 = view.cy + H / 2 / view.k + m;
    const out = [];
    for (const ch of chunksIn(x0, y0, x1, y1)) for (const i of ch.hexes) if (WX[i] >= x0 && WX[i] <= x1 && WY[i] >= y0 && WY[i] <= y1) out.push(i);
    if (marginHex === 1) F.visHexes = out;
    return out;
  }
  const inView = (sx, sy, m = 40) => sx > -m && sx < W + m && sy > -m && sy < H + m;
  const dimmed = cc => (highlight && !highlight.has(cc.id)) || (cityFilter && !cityFilter(cc));

  /* ---------- couches intégrées ---------- */
  // aire urbaine (sélection / survol) et hexagone sélectionné
  function drawArea(c) {
    const hp = F.hp; if (!MH || hp < 6) { drawSelHex(c); return; }
    const ids = new Set();
    if (selectedCity) ids.add(ownerOf(selectedCity));
    if (hoverCity) ids.add(ownerOf(hoverCity));
    if (hoverHex >= 0 && hp >= 20) { const row = metroRowByHx.get(hoverHex); if (row !== undefined) ids.add(MCc.id[MH.ci[row]]); }
    if (highlight && highlight.size <= 12) highlight.forEach(id => ids.add(ownerOf(id)));
    for (const id of ids) {
      const a = areaPaths(id); if (!a) continue;
      const strong = id === ownerOf(selectedCity);
      c.save(); worldTransform(c);
      c.fillStyle = strong ? 'rgba(255,222,140,.24)' : 'rgba(243,210,122,.12)'; c.fill(a.fill);
      c.lineJoin = c.lineCap = 'round';
      if (strong) { c.strokeStyle = 'rgba(255,214,110,.35)'; c.lineWidth = px(10); c.stroke(a.edge); }
      c.strokeStyle = 'rgba(12,8,4,.65)'; c.lineWidth = px(strong ? 6 : 4); c.stroke(a.edge);
      c.strokeStyle = strong ? '#ffd35c' : 'rgba(243,210,122,.85)'; c.lineWidth = px(strong ? 3 : 1.8); c.stroke(a.edge);
      c.restore();
    }
    drawSelHex(c);
  }
  function drawSelHex(c) {
    if (selectedHex < 0) return;
    c.save(); worldTransform(c);
    const p = new Path2D(); addHex(p, selectedHex);
    c.strokeStyle = 'rgba(10,8,6,.6)'; c.lineWidth = px(4.5); c.stroke(p);
    c.strokeStyle = '#f3d27a'; c.lineWidth = px(2.5); c.stroke(p); c.restore();
  }
  const ownerOf = id => cityOwner.get(id) || metroCityById.get(id)?.in || id;
  const areaCache = new Map();
  function areaPaths(id) {
    if (areaCache.has(id)) return areaCache.get(id);
    const m = metroCityById.get(id); if (!m || !m.rows.length) { areaCache.set(id, null); return null; }
    const set = new Set(m.rows.map(r => MH.hx[r]));
    const fill = new Path2D(), edge = new Path2D();
    for (const i of set) {
      addHex(fill, i);
      for (let d = 0; d < 6; d++) {
        const j = neighbor(i, d); if (j !== undefined && set.has(j)) continue;
        const [a, b] = EDGE[d];
        edge.moveTo(WX[i] + R * CORN[a][0], WY[i] + R * CORN[a][1]); edge.lineTo(WX[i] + R * CORN[b][0], WY[i] + R * CORN[b][1]);
      }
    }
    const res = { fill, edge, hexes: [...set] }; areaCache.set(id, res); return res;
  }

  // towns (layer 'clusters', z 45; SPEC §8.1): Rome's model first (back), suburbs back to front, owner tiles + satellites
  // sorted north → south by the screen y of their anchor, moored ships (bobbed per frame from 90 px), Latin labels
  // (≥ 90 px). Tiles drawn with alpha ≥ 0.5 push their hits (feature / building / wonder / setpiece) and hide the dot.
  let bobTimer = 0;
  /** Screen footprint of Rome's model at this zoom (null when hidden). */
  function romeDrawnInfo(hp) {
    const rl = romeLod(hp); if (rl.mode === 'hidden') return null;
    const [sx, sy] = toScreen(WX[ROME_HX], WY[ROME_HX]);
    let b = null; try { b = ROME.bounds(); } catch { b = null; }
    const rU = (b?.rUrbs || SPACING) * view.k, top = b?.top ? toScreen(b.top[0], b.top[1])[1] : sy - rU;
    return { x: sx, y: sy, r: rU, alpha: rl.alpha ?? 1, top, bottom: sy + rU, ground: { rx: rU, ryTop: rU, ryBottom: rU }, mode: rl.mode, detail: rl.detail, rome: true };
  }
  /** Drawing footprint of town `id` this frame: exact once drawn, else estimated from HC.lod + rec (citylayer, z 44). */
  function townDrawnEst(id) {
    if (F?.townDrawn?.has(id)) return F.townDrawn.get(id);
    const T = townById.get(id); if (!T) return null;
    const hp = hexPx(), pl = townPlace(T, hp);
    if (pl.rome) return romeDrawnInfo(hp);
    const ld = lodOf(T, hp); if (ld.mode !== 'tile' && ld.mode !== 'mini') return null;
    const [sx, sy] = toScreen(pl.x, pl.y), Rpx = hp / SQ3 * pl.scale, ext = T.rec.extent ?? 0.8;
    const key = tileLast.get(pl.pre + T.id), e = key ? tileCache.get(key) : null;
    if (e?.cv?.ground) { const cv = e.cv, s2 = view.k / cv.kT; return { x: sx, y: sy, r: 0.86 * Rpx * ext, alpha: ld.alpha, top: sy + cv.top * s2, bottom: sy + cv.bottom * s2, ground: { rx: cv.ground.rx * s2, ryTop: cv.ground.ryTop * s2, ryBottom: cv.ground.ryBottom * s2 }, mode: ld.mode, detail: ld.detail, sat: !!pl.sat }; }
    let box = null; try { box = HC?.tileBox?.(T.rec, Rpx) || null; } catch { box = null; }
    const rx = TS0 * ext * Rpx, ry = rx * TQ, gy = TG0 * Rpx;
    return { x: sx, y: sy, r: 0.86 * Rpx * ext, alpha: ld.alpha, top: box ? sy - box.ay : sy + gy - ry - 0.3 * Rpx, bottom: sy + gy + ry,
      ground: { rx, ryTop: ry - gy, ryBottom: ry + gy }, mode: ld.mode, detail: ld.detail, sat: !!pl.sat };
  }
  /** Hits of a painted tile (css px relative to its anchor) → lastHits (screen). */
  function pushTileHits(cv, sx, sy, s2, T, src) {
    const cid = T?.id || null;
    for (const h of cv.hits || []) {
      const x = sx + (h.x || 0) * s2, y = sy + (h.y || 0) * s2, r = Math.max(5, (h.r || 6) * s2);
      if (!inView(x, y, r)) continue;
      if (h.kind === 'wonder') {
        const w = D.wonderById?.get(h.ref?.wonder);
        if (w) { lastHits.push({ x, y, r, kind: 'wonder', id: w.id, obj: w, town: { cid } }); continue; }
      }
      if (h.kind === 'setpiece' && h.setpiece?.wonder_id && D.wonderById?.get(h.setpiece.wonder_id)) { const w = D.wonderById.get(h.setpiece.wonder_id); lastHits.push({ x, y, r, kind: 'wonder', id: w.id, obj: w, tip: h.tip, town: { cid } }); F.townWonders.add(w.id); continue; }
      if (h.kind === 'setpiece') { lastHits.push({ x, y, r, kind: 'setpiece', id: h.ref?.setpiece || h.featId || '', obj: { ...h.ref, cid }, tip: h.tip, town: { cid } }); continue; }
      if (h.kind === 'building' && h.ref?.poi !== undefined && h.ref?.poi !== null) { lastHits.push({ x, y, r, kind: 'building', id: 'p' + h.ref.poi, obj: { id: 'p' + h.ref.poi, cid } }); continue; }
      const f = T && h.featId ? featOf(T, h.featId) : null;
      lastHits.push({ x, y, r, kind: 'feature', id: h.featId || '', obj: { ...(f || {}), ref: f?.ref ?? h.ref ?? null, cid, src }, tip: h.tip });
    }
  }
  function drawTowns(c, LV) {
    const hp = F.hp; F.hexDrawn = new Set(); F.romeOn = false;
    if (!towns.length) return;
    const L = levelOf(view.k);
    const x0 = view.cx - W / 2 / view.k, x1 = view.cx + W / 2 / view.k, y0 = view.cy - H / 2 / view.k, y1 = view.cy + H / 2 / view.k;
    // paint budget: free before frameT0 + 2 ms (minis + 4 ms), then ONE new tile, never after the 10 ms deadline
    // v7: counted from the start of this layer (not of the frame): a slow base map (dpr 2) no longer limits the towns to one
    // new tile per frame; free for 4 ms, then one more tile, never past 10 ms after the frame start (or 5 ms from here)
    const tT0 = performance.now();
    const st = { deadline: Math.max(frameT0 + 10, tT0 + 5), after: 0 };
    const budget = small => () => {
      const t = performance.now(); if (t > st.deadline) return false;
      if (t < tT0 + (small ? 4 : 4)) return true;
      if (st.after < 1) { st.after++; return true; }
      return false;
    };
    const labels = [], now = performance.now(); let bob = false;
    // 1. Rome (largest object, at the back)
    if (romeReady) {
      const info = romeDrawnInfo(hp);
      if (info) {
        let res = null;
        c.save();
        try { res = ROME.draw(c, LV, { deadline: st.deadline }); } catch (e) { warnOnce('romeDraw', '[map] ROME.draw', e); }
        c.restore();
        if (res) {
          if (res.pending) F.pending = true;
          // monument hits: map.js formats the card (romeTooltip: dims, status, ODbL line) when the record is attached
          for (const h of res.hits || []) lastHits.push({ ...h, kind: h.kind || 'rome', tip: (h.kind || 'rome') === 'rome' && h.obj ? undefined : h.tip });
          if (hp >= 90) for (const l of res.labels || []) labels.push({ prio: l.prio ?? 5, text: l.text, x: l.x, y: l.y, color: l.color, mark: l.mark, leader: l.leader });
        }
        F.townDrawn.set(ROME_ID, info);
        if (info.alpha >= 0.5) { F.romeOn = true; F.clusterCity.set(ROME_ID, [info.x, info.y, info.r]); for (const i of flowerList) F.hexDrawn.add(i); }
      }
    }
    if (!townsSettled) return;
    const mg = 1.2 * SPACING, vis = (x, y) => x > x0 - mg && x < x1 + mg && y > y0 - mg && y < y1 + mg;
    // 2. v7: owner tiles, metro spills and satellites drawn together north → south (buildings rise into the hex above);
    //    every sprite corner is snapped to a device pixel (usaciv drawCityTile)
    const snap = v => Math.round(v * dpr) / dpr;
    const own = [];
    for (const S of suburbs) {
      if (!vis(WX[S.hx], WY[S.hx])) continue;
      const sl = spillLodOf(S, hp); if (sl.mode === 'hidden') continue;
      own.push({ S, T: townById.get(S.owner) || null, ld: sl, sy: toScreen(WX[S.hx], WY[S.hx])[1] });
    }
    for (const T of towns) {
      const pl = townPlace(T, hp); if (pl.rome) continue;
      if (!vis(pl.x, pl.y)) continue;
      const ld = lodOf(T, hp); if ((ld.mode !== 'tile' && ld.mode !== 'mini') || !(ld.alpha > 0.01)) continue;
      own.push({ T, pl, ld, sy: toScreen(pl.x, pl.y)[1] });
    }
    own.sort((p, q) => p.sy - q.sy);
    const Rpx0 = hp / SQ3;
    for (const it of own) {
      if (it.S) { // metro spill (pseudo-city, no hits of its own)
        const tf = tileFor('s', it.S, 's:' + it.S.key, L, it.ld.detail ?? 1, 1, false, budget(false)); if (!tf) continue;
        const { cv, s2 } = tf, [sx, sy] = toScreen(WX[it.S.hx], WY[it.S.hx]);
        c.globalAlpha = (lens ? 0.6 : 1) * (it.T ? it.T.fade : 1) * (it.T?.cc && dimmed(it.T.cc) ? 0.4 : 1);
        c.drawImage(cv, snap(sx - cv.ax * s2), snap(sy - cv.ay * s2), cv.cssW * s2, cv.cssH * s2);
        c.globalAlpha = 1;
        if (!cv.placeholder) F.hexDrawn.add(it.S.hx);
        continue;
      }
      const { T, pl, ld } = it;
      const small = ld.mode === 'mini';
      const tf = tileFor('c', T, pl.pre + T.id, L, small ? 0 : ld.detail, pl.scale, small, budget(small)); if (!tf) continue;
      const { cv, s2 } = tf, [sx, sy] = toScreen(pl.x, pl.y), alpha = ld.alpha;
      c.globalAlpha = alpha * (dimmed(T.cc || { id: T.id }) ? 0.4 : 1) * (lens ? 0.6 : 1) * T.fade;
      c.drawImage(cv, snap(sx - cv.ax * s2), snap(sy - cv.ay * s2), cv.cssW * s2, cv.cssH * s2);
      c.globalAlpha = 1;
      const Rpx = Rpx0 * pl.scale;
      const d = { x: sx, y: sy, r: 0.86 * Rpx * (T.rec.extent ?? 0.8), alpha, top: sy + (cv.top ?? -Rpx * 0.6) * s2, bottom: sy + (cv.bottom ?? Rpx * 0.5) * s2,
        ground: cv.ground ? { rx: cv.ground.rx * s2, ryTop: cv.ground.ryTop * s2, ryBottom: cv.ground.ryBottom * s2 } : { rx: Rpx * 0.8, ryTop: Rpx * 0.4, ryBottom: Rpx * 0.55 },
        mode: ld.mode, detail: ld.detail, sat: !!pl.sat };
      F.townDrawn.set(T.id, d);
      if (alpha < 0.5) continue;
      F.clusterCity.set(T.id, [sx, sy, d.r]);
      if (!cv.placeholder) { F.hexDrawn.add(T.hx); for (const f of T.rec.features || []) if (f.ref?.wonder) F.townWonders.add(f.ref.wonder); }
      pushTileHits(cv, sx, sy, s2, T, pl.sat ? 'satellite' : 'city');
      // moored ships (modeled decor at an attested harbour), drawn per frame so they ride the swell from 90 px
      if (cv.ships?.length && !small && ld.detail >= 2) {
        const size = clamp(Rpx * 0.09, 7, 30);
        for (const s of cv.ships) {
          const px2 = sx + s.x * s2, py2 = sy + s.y * s2; if (!inView(px2, py2, size)) continue;
          const b = hp >= 90 ? 2 * Math.sin(now / 650 + (s.ph ?? s.x * 0.37)) : 0; if (hp >= 90) bob = true;
          const im = TA.shipSprite(s.kind || 'merchant', size, s.v || 0, dpr, !!s.flip); if (im) c.drawImage(im, px2 - im.ax, py2 - im.ay + b, im.cssW, im.cssH);
        }
      }
      // Latin labels: signature cities from 90 px, procedural (archetype) towns only from 180 px (less is more, QA v6)
      if (hp >= (T.rec.draw === 'archetype' ? 180 : 90)) for (const l of cv.labels || []) labels.push({ prio: (l.prio ?? 5) + (T.rec.draw === 'archetype' ? 2 : 0), text: l.text, x: sx + l.x * s2, y: sy + l.y * s2, mark: l.mark, color: l.color, leader: l.leader });
    }
    // 4. labels: Latin names of the main monuments / set-pieces (≥ 90 px; small bronze mark = attested set-piece)
    labels.sort((a, b) => a.prio - b.prio);
    const nMax = hp < 140 ? 8 : 14; let n = 0;
    for (const l of labels) {
      if (n >= nMax) break;
      if (!l.text || !inView(l.x, l.y, 0)) continue;
      if (TA.drawMonLabel(c, l.text, l.x, l.y, b => blockedK(b, 'm:' + l.text, true), b => claimK(b, 'm:' + l.text), { mark: l.mark, color: l.color, leader: l.leader ?? 6 })) n++;
    }
    if (bob && !bobTimer) bobTimer = setTimeout(() => { bobTimer = 0; invalidate(); }, 120);
  }

  // POI icons (poi.json) CENTRED IN THEIR HEX, never at raw coordinates (the tooltip gives the real position):
  //   14–60 px: one icon per hex = its most important object (tier, then kind weight, then named);
  //   60–110 px: up to 3, ≥ 110 px: up to 7, in a fixed pattern (centre, then a ring at 0.27 hex);
  //   hexes of a town's urban area: no icons (the town drawing represents them; listed in the hex tooltip).
  const POI_KIND_W = { legionary_fortress: 9, harbour: 8, lighthouse: 8, circus: 8, amphitheatre: 8, theatre: 7, port: 6, fort: 6, mine: 6, sanctuary: 6, quarry: 5, temple: 5, baths: 5, aqueduct: 5, camp: 5, imperial_cult: 5, saltworks: 4, bridge: 4, odeon: 4, arch: 3, villa: 3, library: 3, station: 2, settlement: 1 };
  const POI_RING = [0, 1, 2, 3, 4, 5].map(k => { const a = (-90 + 60 * k + 30) * D2R; return [Math.cos(a) * 0.27, Math.sin(a) * 0.27]; });
  function poiTierMax(hp) { return hp >= 110 ? 3 : hp >= 36 ? 2 : hp >= 14 ? 1 : 0; }
  const poiScore = p => (3 - PO.tier[p]) * 100 + (POI_KIND_W[DT.poi.kind_info[PO.kind[p]].key] || 2) * 10 + (PO.name[p] ? 1 : 0);
  // Declutter (WP2): near-duplicate records (same kind within 2 km, names at edit distance ≤ 2, e.g. "Lucus Bormanni" /
  // "Lucus Bormani") are drawn once (the higher tier); on SEA hexes only harbours / ports / lighthouses are drawn,
  // anchorages from 60 px, shipwrecks only under the 'wrecks' lens (no disc confetti over the Aegean).
  let poiDup = null, poiDupFor = null;
  function editLE2(a, b) {
    if (Math.abs(a.length - b.length) > 2) return false;
    let prev = Array.from({ length: b.length + 1 }, (_, k) => k);
    for (let x = 1; x <= a.length; x++) {
      const cur = [x]; let rowMin = x;
      for (let y = 1; y <= b.length; y++) { cur[y] = Math.min(prev[y] + 1, cur[y - 1] + 1, prev[y - 1] + (a[x - 1] === b[y - 1] ? 0 : 1)); rowMin = Math.min(rowMin, cur[y]); }
      if (rowMin > 2) return false; prev = cur;
    }
    return prev[b.length] <= 2;
  }
  function poiDuplicates() {
    if (poiDupFor === PO) return poiDup;
    const n = POX.length, dup = new Uint8Array(n), G2 = 2000, cell = new Map();
    for (let i = 0; i < n; i++) { if (!PO.name[i]) continue; const k = Math.floor(POX[i] / G2) * 1e6 + Math.floor(POY[i] / G2); let l = cell.get(k); if (!l) cell.set(k, (l = [])); l.push(i); }
    for (let i = 0; i < n; i++) {
      if (!PO.name[i] || dup[i]) continue;
      const cx = Math.floor(POX[i] / G2), cy = Math.floor(POY[i] / G2), ni = PO.name[i].toLowerCase();
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of cell.get((cx + a) * 1e6 + cy + b) || []) {
        if (j <= i || dup[j] || PO.kind[j] !== PO.kind[i] || Math.hypot(POX[j] - POX[i], POY[j] - POY[i]) > G2) continue;
        if (!editLE2(ni, PO.name[j].toLowerCase())) continue;
        if (PO.tier[j] < PO.tier[i]) { dup[i] = 1; break; } else dup[j] = 1;
      }
    }
    poiDup = dup; poiDupFor = PO; return dup;
  }
  const SEA_POI_OK = new Set(['harbour', 'port', 'lighthouse']);
  // v7 polish (usaciv: sparse icons): 1 icon per hex below 200 px, 2 from 200, 4 from 300; settlements, villas and
  // road stations (≈ 9 000 of the 18 900 records) only from 300 px (they blanketed Britain and Africa at 60–240 px)
  const poiPer = hp => hp >= 300 ? 4 : hp >= 200 ? 2 : 1;
  const POI_MINOR = new Set(['settlement', 'villa', 'station']);
  function poiShownOnHex(p, sea, hp) {
    if (hp < 300 && POI_MINOR.has(DT.poi.kind_info[PO.kind[p]].key)) return false;
    if (!sea) return true;
    const key = DT.poi.kind_info[PO.kind[p]].key;
    if (key === 'shipwreck') return lens?.key === 'wrecks';
    if (key === 'anchorage') return hp >= 60;
    if (key === 'port') return hp >= 60 || (PO.tier[p] <= 1 && !!PO.name[p]); // a row of identical anchors along a coast is noise
    return SEA_POI_OK.has(key);
  }
  // a hex covered by a drawing this frame (town tile, suburb, Rome flower; landmark dioramas from 22 px): the drawing
  // represents its objects itself (they are listed in the hex tooltip)
  function hexUnderTown(i) { return !!F.hexDrawn?.has(i) || (F.hp >= Z_CLUSTER_BIG && townsSettled && landmarkByHx.has(i)); }
  function drawPoi(c) {
    const hp = F.hp; const tmax = poiTierMax(hp); F.poiDrawn = []; if (!PO || !tmax) return;
    const per = poiPer(hp);
    const r = hp >= 110 ? 8.5 : hp >= 60 ? 7.5 : hp >= 36 ? 7 : 6;
    const alpha = clamp((hp - 14) / 4, 0, 1) * (lens ? 0.75 : 1);
    const dup = poiDuplicates();
    for (const i of visibleHexes()) {
      const list = poiByHex.get(i); if (!list || metroRowByHx.has(i) || hexUnderTown(i)) continue;
      const pick = [], sea = isWater(i);
      for (const p of list) { if (PO.tier[p] > tmax) break; if (!poiSkip[p] && !dup[p] && poiShownOnHex(p, sea, hp)) pick.push(p); }
      if (!pick.length) continue;
      if (pick.length > 1) pick.sort((a, b) => poiScore(b) - poiScore(a) || a - b);
      const [cx, cy] = toScreen(WX[i], WY[i]);
      const n = Math.min(per, pick.length);
      for (let q = 0; q < n; q++) {
        const p = pick[q], o = q ? POI_RING[q - 1] : [0, 0];
        const sx = cx + o[0] * hp, sy = cy + o[1] * hp, rr = q ? r * 0.9 : r;
        SP.drawIcon(c, poiGlyph[p], sx, sy, rr, { approx: !!(PO.u[p] & 2), alpha: alpha < 1 ? alpha : undefined, dpr });
        lastHits.push({ x: sx, y: sy, r: rr + 2, kind: 'poi', id: p, obj: p });
        F.poiDrawn.push([p, sx, sy, rr, q]);
      }
      F.poiUsed.set(i, n);
    }
  }
  /** Next free icon slot of hex i this frame for layers drawing extra objects with the same hex-centre rules
   *  (tier-1 rule: from 14 px; 1 / 3 / 7 slots; none in urban-area hexes), or null. Reserves the slot. */
  function poiSlot(i) {
    const hp = F.hp; if (hp < 14 || i < 0 || metroRowByHx.has(i)) return null;
    const per = poiPer(hp), q = F.poiUsed.get(i) || 0; if (q >= per) return null;
    F.poiUsed.set(i, q + 1);
    const r = hp >= 110 ? 8.5 : hp >= 60 ? 7.5 : hp >= 36 ? 7 : 6, o = q ? POI_RING[q - 1] : [0, 0];
    const [cx, cy] = toScreen(WX[i], WY[i]);
    return { x: cx + o[0] * hp, y: cy + o[1] * hp, r: q ? r * 0.9 : r, q, alpha: clamp((hp - 14) / 4, 0, 1) * (lens ? 0.75 : 1), named: q === 0 };
  }
  function drawPoiLabels(c) {
    const hp = F.hp; if (!F.poiDrawn?.length || hp < 90) return;
    c.font = '600 10.5px Inter, system-ui, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'left'; c.lineJoin = 'round';
    c.globalAlpha = clamp((hp - 90) / 10, 0, 1);
    for (const [i, sx, sy, r, q] of F.poiDrawn) {
      const t = PO.tier[i], name = PO.name[i]; if (!name || /^(Untitled|Unnamed|Unknown)/i.test(name)) continue;
      if (q > 0) continue; // only the hex's main object is named
      if (!((t === 1 && hp >= 90) || (t === 2 && hp >= 170))) continue;
      const s = name.length > 30 ? name.slice(0, 28) + '…' : name;
      const w = c.measureText(s).width, b = { x: sx + r + 2, y: sy - 7, w: w + 4, h: 14 };
      if (!placeK(b, 'p' + i)) continue;
      c.lineWidth = 3; c.strokeStyle = 'rgba(12,9,7,.8)'; c.strokeText(s, sx + r + 4, sy);
      c.fillStyle = '#f2e6c8'; c.fillText(s, sx + r + 4, sy);
    }
    c.globalAlpha = 1;
  }

  // wonders: hierarchy at every zoom — the 15 wonders with a reconstructed sprite as gold ★ thumbnails from 4 px, the
  // others as ★ medallions from 9 px; from 22 px the wonders listed in hexcities.landmarks are centred dioramas with a
  // name plate on their own hex (HC.paintLandmark, cached 'l:'), the remaining ones a sprite centred on their hex.
  // A wonder that is a feature of a drawn town tile (ref.wonder) or stands in Rome's flower while the model is drawn is
  // skipped here (the town / model draws it).
  /** true if (x, y) lies in a hex whose drawing (town tile, suburb, Rome model) is shown this frame. */
  function inTownFabric(x, y) { return !!F.hexDrawn?.has(hexAtW(x, y)); }
  const TOP_WONDERS = Object.keys(SP.WONDER_SPRITES);
  const wonderRank = new Map(TOP_WONDERS.map((id, k) => [id, k]));
  /** Screen anchor of a wonder: the centre of its hex (schematic, like every object on this map). */
  function wonderAnchor(o) { if (o.hx === undefined) o.hx = hexAtW(o.x, o.y); return o.hx >= 0 ? toScreen(WX[o.hx], WY[o.hx]) : toScreen(o.x, o.y); }
  function drawLandmarks(c, hp) {
    const L = levelOf(view.k), a0 = clamp((hp - Z_CLUSTER_BIG) / 3.3, 0, 1), a = a0 * (lens ? 0.85 : 1);
    const st = { n: 0 }, budget = () => { if (performance.now() < frameT0 + 12) return true; if (st.n < 1) { st.n++; return true; } return false; };
    const detail = hp < 50 ? 1 : hp < 100 ? 2 : 3;
    for (const lm of landmarks) {
      const [sx, sy] = toScreen(WX[lm.hx], WY[lm.hx]); if (!inView(sx, sy, hp)) continue;
      const tf = tileFor('l', lm, 'l:' + lm.key, L, detail, 1, false, budget); if (!tf) continue;
      const { cv, s2 } = tf;
      c.globalAlpha = a; c.drawImage(cv, sx - cv.ax * s2, sy - cv.ay * s2, cv.cssW * s2, cv.cssH * s2); c.globalAlpha = 1;
      if (a0 < 0.5) continue;
      F.hexDrawn?.add(lm.hx);
      if (cv.plate) F.boxes.push({ x: sx + cv.plate.x * s2, y: sy + cv.plate.y * s2, w: cv.plate.w * s2, h: cv.plate.h * s2 });
      if (cv.plateTxt?.name) {
        const P = cv.plateTxt, fs = P.fs; c.font = `600 ${fs}px Cinzel, "Palatino Linotype", Georgia, serif`;
        const pw = c.measureText(P.name).width + 10, ph = P.ph, px2 = sx - pw / 2, py2 = sy + P.dy * s2;
        const b = { x: px2 - 1, y: py2 - 1, w: pw + 2, h: ph + 2 };
        if (placeK(b, 'l:' + lm.key)) {
          c.globalAlpha = a; c.fillStyle = 'rgba(24,18,12,.9)'; c.fillRect(px2, py2, pw, ph); c.lineWidth = 1; c.strokeStyle = '#c9974a'; c.strokeRect(px2 + 0.5, py2 + 0.5, pw - 1, ph - 1);
          c.fillStyle = '#f6e3a6'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(P.name, sx, py2 + ph / 2 + 0.5); c.globalAlpha = 1;
        }
      }
      const wd = lm.ref?.wonder ? D.wonderById?.get(lm.ref.wonder) : null;
      const hits = cv.hits?.length ? cv.hits : [{ x: 0, y: -hp * 0.1, r: hp * 0.3 }];
      for (const h of hits) {
        const x = sx + (h.x || 0) * s2, y = sy + (h.y || 0) * s2, r = Math.max(8, (h.r || 10) * s2);
        const w2 = h.ref?.wonder ? D.wonderById?.get(h.ref.wonder) : wd;
        lastHits.push(w2 ? { x, y, r, kind: 'wonder', id: w2.id, obj: w2, landmark: lm } : { x, y, r, kind: 'landmark', id: lm.key, obj: lm });
      }
    }
  }
  function drawWonders(c) {
    const hp = F.hp; if (hp < 4) return;
    const lmOn = hp >= Z_CLUSTER_BIG && townsSettled && landmarks.length > 0;
    const skip = o => F.townWonders.has(o.w.id) || inTownFabric(o.x, o.y) || (lmOn && landmarkByWonder.has(o.w.id));
    if (hp < Z_CLUSTER_BIG) {
      const top = [], rest = [];
      for (const o of wonders) {
        if (skip(o)) continue;
        const [sx, sy] = wonderAnchor(o); if (!inView(sx, sy)) continue;
        (wonderRank.has(o.w.id) ? top : rest).push({ o, sx, sy });
      }
      top.sort((a, b) => wonderRank.get(a.o.w.id) - wonderRank.get(b.o.w.id));
      const sz = clamp(14 + hp * 0.3, 16, 20), aTop = clamp((hp - 4) / 1.2, 0, 1) * (lens ? 0.85 : 1);
      for (const { o, sx, sy } of top) {
        const x = sx + sz * 0.55, y = sy - sz * 0.8, b = { x: x - sz / 2, y: y - sz / 2, w: sz, h: sz };
        if (!placeK(b, 'w:' + o.w.id)) continue;
        const th = TA.wonderThumb(o.w, sz, dpr);
        c.globalAlpha = aTop; c.drawImage(th, x - th.cx, y - th.cy, th.cssW, th.cssH); c.globalAlpha = 1;
        lastHits.push({ x, y, r: sz * 0.6, kind: 'wonder', id: o.w.id, obj: o.w });
      }
      if (hp >= 9) {
        const r = clamp(hp * 0.28, 5, 7.5);
        c.globalAlpha = clamp((hp - 9) / 3, 0, 1) * (lens ? 0.85 : 1);
        for (const { o, sx, sy } of rest) {
          const x = sx + r * 1.1, y = sy - r * 1.2, b = { x: x - r, y: y - r, w: 2 * r, h: 2 * r };
          if (!placeK(b, 'w:' + o.w.id)) continue;
          TA.starMedallion(c, x, y, r);
          lastHits.push({ x, y, r: r + 3, kind: 'wonder', id: o.w.id, obj: o.w });
        }
        c.globalAlpha = 1;
      }
      return;
    }
    if (lmOn) drawLandmarks(c, hp);
    const size = clamp(hp * 0.5, 26, 150);
    const vis = [];
    for (const o of wonders) { if (skip(o)) continue; const [sx, sy] = wonderAnchor(o); if (inView(sx, sy, size)) vis.push({ o, sx, sy }); }
    // spread horizontally when two wonders share a hex (schematic drawing positions)
    vis.sort((a, b) => a.sx - b.sx);
    for (let it = 0; it < 4; it++) for (let a = 0; a + 1 < vis.length; a++) {
      const p = vis[a], q = vis[a + 1];
      if (Math.abs(p.sy - q.sy) < size * .7 && q.sx - p.sx < size * .8) { const push = (size * .8 - (q.sx - p.sx)) / 2; p.sx -= push; q.sx += push; }
    }
    vis.sort((a, b) => a.sy - b.sy);
    for (const v of vis) {
      const sc = SP.getWonderSprite(v.o.w, size, { dpr }); if (!sc) continue;
      if (lens) c.globalAlpha = 0.8;
      c.drawImage(sc, v.sx - sc.ax, v.sy - sc.ay, sc.cssW, sc.cssH); c.globalAlpha = 1;
      lastHits.push({ x: v.sx, y: v.sy - size * 0.2, r: size * 0.42, kind: 'wonder', id: v.o.w.id, obj: v.o.w });
    }
    for (const v of vis) {
      if (!wonderRank.has(v.o.w.id)) continue;
      const name = TA.wonderName(v.o.w), fs = 10;
      c.font = `600 ${fs}px Cinzel, "Palatino Linotype", Georgia, serif`;
      const w = c.measureText(name).width, y = v.sy + size * 0.18, b = { x: v.sx - w / 2 - 3, y: y - 1, w: w + 6, h: fs + 4 };
      if (!placeK(b, 'wn:' + v.o.w.id)) continue;
      c.textAlign = 'center'; c.textBaseline = 'top'; c.lineJoin = 'round'; c.lineWidth = 3; c.strokeStyle = 'rgba(12,9,7,.8)'; c.strokeText(name, v.sx, y);
      c.fillStyle = '#f6e3a6'; c.fillText(name, v.sx, y);
    }
  }
  /** Screen point where a unit is drawn (SPEC §7.3 unitPoint). A camp in a town hex sits on the town's own castra when
   *  the tile draws one (castrum archetype: the pennant sits on the drawn camp; array flag .onCastra), else on a rim slot
   *  at 0.78 R toward the first neighbour that is not a town hex (fleets: toward water), starting from the camp's real
   *  bearing; in Rome's flower, on the Castra Praetoria of the model. Elsewhere: the real camp point. Schematic. */
  const unitByIdM = new Map(units.map(o => [o.u.id, o]));
  const NB_ANG = [0, -60, -120, 180, 120, 60].map(a => a * D2R); // E, SE, SW, W, NW, NE (world, y north)
  let romeCastraW;
  function romeCastra() {
    if (romeCastraW !== undefined) return romeCastraW;
    const m = (R117?.monuments || []).find(x => /castra.?praetoria/i.test(x.id || '') || /Castra Praetoria/i.test(x.name_la || ''));
    try { romeCastraW = m ? ROME.toModel(m.lon, m.lat) : null; } catch { romeCastraW = null; }
    return romeCastraW;
  }
  function unitPoint(o) {
    const hp = hexPx(); if (o.hx === undefined) o.hx = hexAtW(o.x, o.y);
    const h = o.hx;
    if (h < 0 || !townsSettled) return toScreen(o.x, o.y);
    if (flowerSet.has(h) && romeShownAt(hp)) { const cp = romeCastra(); if (cp) return toScreen(cp[0], cp[1]); }
    const T = townByHx.get(h); if (!T) return toScreen(o.x, o.y);
    const pl = townPlace(T, hp), ld = lodOf(T, hp);
    if (!((ld.mode === 'tile' || ld.mode === 'mini') && ld.alpha >= 0.5)) return toScreen(pl.x, pl.y); // dot / medallion: next to it
    const Rpx = hp / SQ3 * pl.scale, cs = T.rec.castra;
    if (cs && !T.placeholder) {
      let off = null; try { off = HC?.toTile ? HC.toTile(cs.u, cs.v, 0, Rpx) : null; } catch { off = null; }
      if (!off) off = [cs.u * TS0 * Rpx, (TG0 - TQ * cs.v * TS0) * Rpx];
      const [sx, sy] = toScreen(pl.x, pl.y), p = [sx + off[0], sy + off[1]]; p.onCastra = true; return p;
    }
    const fleet = o.u.type !== 'legion', bear = Math.atan2(o.y - T.ry, o.x - T.rx);
    let d0 = 0, best = Infinity;
    for (let d = 0; d < 6; d++) { const da = Math.abs(Math.atan2(Math.sin(bear - NB_ANG[d]), Math.cos(bear - NB_ANG[d]))); if (da < best) { best = da; d0 = d; } }
    const order = [0, 1, -1, 2, -2, 3].map(k => (d0 + k + 6) % 6);
    let pick = -1;
    for (const d of order) { const j = neighbor(T.hx, d); if (j !== undefined && townHexSet.has(j)) continue; if (fleet ? (j !== undefined && isWater(j)) : (j === undefined || !isWater(j))) { pick = d; break; } }
    if (pick < 0) for (const d of order) { const j = neighbor(T.hx, d); if (j === undefined || !townHexSet.has(j)) { pick = d; break; } }
    if (pick < 0) pick = d0;
    return toScreen(pl.x + Math.cos(NB_ANG[pick]) * 0.78 * R * pl.scale, pl.y + Math.sin(NB_ANG[pick]) * 0.78 * R * pl.scale);
  }
  // legions (castra + aquila) and fleets (trireme): small symbols below 22 px (no text: pennants come from citylayer)
  function drawUnits(c) {
    const hp = F.hp; if (hp < 6) return; // default Empire view: no unit symbols (less is more); they fade in from 6 px
    if (hp < Z_CLUSTER_BIG) {
      const sz = hp < 10 ? 10 : clamp(hp * 0.7, 14, 22);
      c.globalAlpha = clamp((hp - 6) / 1.5, 0, 1);
      for (const o of units) {
        const [sx, sy] = unitPoint(o); if (!inView(sx, sy)) continue;
        const dx = -sz * 0.8 - o.slot * sz * 0.9, dy = -sz * 0.7;
        const leg = o.u.type === 'legion';
        drawPathIcon(c, leg ? P_EAGLE : P_ANCHOR, sx + dx, sy + dy, sz, leg ? '#f2cf6b' : '#dfe8f0', leg ? '#f2cf6b' : '#9fb8cc', leg ? 'rgba(122,22,30,.95)' : 'rgba(24,52,82,.95)');
        lastHits.push({ x: sx + dx, y: sy + dy, r: sz * 0.62, kind: 'unit', id: o.u.id, obj: o.u });
      }
      c.globalAlpha = 1;
      return;
    }
    const list = [];
    for (const o of units) { const p = unitPoint(o); if (inView(p[0], p[1], hp)) list.push({ o, sx: p[0], sy: p[1], on: !!p.onCastra }); }
    list.sort((a, b) => a.sy - b.sy);
    c.font = '700 10px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'top'; c.lineJoin = 'round';
    for (const { o, sx, sy, on } of list) {
      const leg = o.u.type === 'legion';
      const size = leg ? clamp(hp * 0.42, 26, 120) : clamp(hp * 0.34, 22, 90);
      // on the town's own drawn castra: no extra camp sprite, only a hit (the pennant comes from citylayer)
      if (on && leg) { lastHits.push({ x: sx, y: sy, r: Math.max(8, size * 0.3), kind: 'unit', id: o.u.id, obj: o.u }); continue; }
      // next to the town: offset to the south-west (schematic position; the real camp is at the point)
      const x = sx - size * 0.55 - (o.slot - (o.nSlot - 1) / 2) * size * 0.9, y = sy + size * 0.35;
      const sc = SP.getSprite(leg ? 'castra' : 'trireme', size, o.slot, { dpr }); if (!sc) continue;
      if (lens) c.globalAlpha = 0.85;
      c.drawImage(sc, x - sc.ax, y - sc.ay, sc.cssW, sc.cssH); c.globalAlpha = 1;
      lastHits.push({ x, y: y - size * 0.2, r: size * 0.42, kind: 'unit', id: o.u.id, obj: o.u });
      if (hp >= 48) {
        const t = leg ? o.u.name.replace(/^Legio /, 'Leg. ') : o.u.name;
        const tw2 = c.measureText(t).width, b = { x: x - tw2 / 2 - 2, y: y + size * 0.22, w: tw2 + 4, h: 13 };
        if (!placeK(b, 'u:' + o.u.id)) continue;
        c.lineWidth = 3; c.strokeStyle = 'rgba(12,9,7,.85)'; c.strokeText(t, x, y + size * 0.22);
        c.fillStyle = leg ? '#f2cf6b' : '#dfe8f0'; c.fillText(t, x, y + size * 0.22);
      }
    }
  }
  function drawPathIcon(c, path, x, y, size, fill, ring, bg) {
    c.save(); c.translate(x, y);
    c.beginPath(); c.arc(0, 0, size * 0.62, 0, Math.PI * 2);
    c.fillStyle = bg; c.fill(); c.lineWidth = 1.5; c.strokeStyle = ring; c.stroke();
    const s = size / 24 * 0.82; c.scale(s, s); c.translate(-12, -12);
    c.fillStyle = fill; c.fill(path);
    c.restore();
  }

  // named roads (roads_main.vias): tiny italic names, only from 40 px (local scale; long roads first)
  function drawVias(c) {
    const hp = F.hp; if (!vias.length || hp < 40 || hp > 140) return;
    const minKm = hp < 60 ? 80 : 0;
    c.font = `italic 600 ${clamp(9 + hp * 0.02, 10, 11.5)}px "Cormorant Garamond", Georgia, serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    for (const v of vias) {
      if (v.km < minKm) continue;
      const [sx, sy] = toScreen(v.x, v.y); if (!inView(sx, sy, 0)) continue;
      const w = c.measureText(v.name).width, ca = Math.abs(Math.cos(v.ang)), sa = Math.abs(Math.sin(v.ang));
      const bw = w * ca + 14 * sa, bh = w * sa + 14 * ca;
      const b = { x: sx - bw / 2, y: sy - bh / 2, w: bw, h: bh };
      if (!placeK(b, 'v:' + v.name)) continue;
      c.save(); c.translate(sx, sy); c.rotate(v.ang);
      c.lineWidth = 3.2; c.strokeStyle = 'rgba(30,18,8,.85)'; c.strokeText(v.name, 0, -1);
      c.fillStyle = '#f3dcaa'; c.fillText(v.name, 0, -1); c.restore();
    }
  }
  // fidelity note: the permanent hint strip is gone (methodology stays in the Almanac; stories.js shows a one-time
  // dismissible toast on the first local zoom). The layer id 'note' is kept so setLayerVisible('note') still works.
  function drawNote() { /* intentionally empty */ }

  /* ---------- cities: dots, labels (fallback when citylayer is off), province names ---------- */
  function cityVisible(o, hp) {
    const s = o.c.size;
    if (highlight?.has(o.c.id) || o.c.id === selectedCity || F?.clusterCity?.has(o.c.id)) return true;
    if (s === null || s === undefined) return hp >= 40;
    // dots: less is more — only the larger towns far out, every town from 40 px (where towns are drawn anyway)
    const min = hp < 4 ? 18 : hp < 6 ? 15 : hp < 14 ? 14 : hp < 22 ? 12 : hp < 40 ? 8 : 0;
    return s >= min;
  }
  function labelMin(hp) { return hp < 4 ? 22 : hp < 6 ? 17 : hp < 9 ? 13 : hp < 13 ? 10 : hp < 20 ? 7 : hp < 32 ? 4 : hp < 48 ? 1 : -1; }
  function cityRadius(o, hp) {
    const s = o.c.size || 0;
    if (hp >= Z_CLUSTER_BIG) return clamp(2 + Math.sqrt(s) * 0.55, 2.5, 6);
    const z = clamp(hp / 16, 0.45, 1.25);
    return (2 + Math.sqrt(s) * 0.8) * z;
  }
  /** Town medallion (dot mode, ≥ 3 px): HC.medallion, else a cream disc with a bronze ring (outer ring for size ≥ 17,
   *  gold star when a wonder stands in the tile). Never the province colour (the banner carries it). */
  function drawMedallion(c, T, sx, sy, r) {
    let m = null;
    if (HC && !T.placeholder) { try { m = HC.medallion(T.rec, r, dpr); } catch (e) { warnOnce('med:' + T.id, '[map] HC.medallion', T.id, e); } }
    if (m && m.width) { c.drawImage(m, sx - m.ax, sy - m.ay, m.cssW ?? m.width / dpr, m.cssH ?? m.height / dpr); return; }
    c.beginPath(); c.arc(sx, sy, r, 0, Math.PI * 2);
    c.fillStyle = T.active ? '#f1e2bd' : 'rgba(150,145,135,.8)'; c.fill();
    c.lineWidth = Math.max(1.2, r * 0.3); c.strokeStyle = T.active ? '#8a6a32' : 'rgba(200,195,185,.8)'; c.stroke();
    if ((T.s || 0) >= 17) { c.beginPath(); c.arc(sx, sy, r + 2.2, 0, Math.PI * 2); c.lineWidth = 1; c.strokeStyle = 'rgba(232,200,120,.9)'; c.stroke(); }
    if (r >= 4 && T.rec.features?.some(f => f.ref?.wonder)) TA.starAt(c, sx, sy, r * 0.6);
  }
  function drawCities(c) {
    const hp = F.hp, boxes = F.boxes;
    const drawProvLabels = () => {
      if (builtinOff.has('provinceLabels')) return;
      // usaciv-style state names: big, widely spaced uppercase serif, anchored on the hex farthest from the border,
      // rotated along the province's main axis (PCA, ±35°), sized to fit; fade out between hexPx ≈ 17 and 29.
      const ss = (e0, e1, v) => { const t = clamp((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
      const fade = 1 - ss(10, 17, hp / Math.sqrt(3)); // gone by hexPx ≈ 29 (terrain detail takes over)
      if (fade <= 0.01) return;
      const LS = 0.32, FONT = 'Cinzel, "Cormorant Garamond", "Palatino Linotype", Palatino, Georgia, serif';
      const hasLS = 'letterSpacing' in c;
      const fkey = (document.fonts?.status || '') + hasLS;
      c.save();
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
      // v7 polish: every province is labelled (usaciv): a label only avoids the other province labels; city banners
      // (z 71) are drawn over it. The 11 Italian regiones are smaller and only from hexPx 12.
      const plBoxes = [], plCollides = b => plBoxes.some(o => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y);
      for (const l of PROV.labels) {
        if (l.regio && hp < 12) continue;
        if (l.emKey !== fkey) { // text width per 1 px of font size (letter spacing included, trailing gap removed)
          c.font = `600 100px ${FONT}`; if (hasLS) c.letterSpacing = `${LS * 100}px`;
          l.em = c.measureText(l.name).width / 100 - (hasLS ? LS : 0); l.emKey = fkey;
        }
        const sizeW = Math.min(0.92 * l.len / Math.max(l.em, 0.5), 0.75 * l.depth, 150000);
        const px = Math.min(sizeW * view.k, 84) * (l.regio ? 0.5 : 1);
        const a = ss(8, 13, px) * fade * (lens ? 0.8 : 1);
        if (a < 0.02) continue;
        const ang = -l.angle, ux = Math.cos(ang), uy = Math.sin(ang), w = l.em * px, capH = px * 0.74;
        const [sx0, sy0] = toScreen(l.x, l.y); if (!inView(sx0, sy0, w / 2 + 40)) continue;
        // collision test with reserved boxes (city banners…): the rotated label is approximated by short segments
        const segBoxes = (sx, sy) => {
          const wp = w + capH * 1.2, n = Math.max(1, Math.ceil(wp / (capH * 1.4))), sl = wp / n, out = []; // padded: no two names touching
          const hx = Math.abs(ux) * sl / 2 + Math.abs(uy) * capH / 2, hy = Math.abs(uy) * sl / 2 + Math.abs(ux) * capH / 2;
          for (let k = 0; k < n; k++) { const t = -wp / 2 + sl * (k + 0.5), cx = sx + ux * t, cy = sy + uy * t; out.push({ x: cx - hx, y: cy - hy, w: 2 * hx, h: 2 * hy }); }
          return out;
        };
        let placed = null;
        for (const off of [0, 0.9, -0.9, 1.8, -1.8]) {
          const sx = sx0 - uy * off * capH, sy = sy0 + ux * off * capH, bs = segBoxes(sx, sy);
          if (!bs.some(plCollides)) { placed = [sx, sy, bs]; break; }
        }
        if (!placed) continue;
        const [sx, sy, bs] = placed; for (const b of bs) plBoxes.push(b);
        c.setTransform(dpr, 0, 0, dpr, 0, 0); c.translate(sx, sy); c.rotate(ang);
        c.font = `600 ${px}px ${FONT}`; if (hasLS) c.letterSpacing = `${LS * px}px`;
        const dx = hasLS ? LS * px / 2 : 0; // centred text carries one trailing gap
        c.lineWidth = Math.max(1.5, 0.07 * px); c.strokeStyle = `rgba(25,18,10,${0.45 * a})`; c.strokeText(l.name, dx, 0);
        c.fillStyle = `rgba(255,246,222,${0.72 * a})`; c.fillText(l.name, dx, 0);
      }
      c.restore();
    };
    const lmin = labelMin(hp);
    const labels = [];
    let selDraw = null;
    // cities whose banner was laid out this frame (citylayer z44) keep their dot, so no plate points at empty ground
    let bannered = null; try { bannered = new Set((RC.cityLayer?.banners?.() || []).map(b => b.id)); } catch (e) { bannered = null; }
    for (const o of cities) {
      const cc = o.c; const active = cc.active_117 !== false;
      const force0 = !!highlight?.has(cc.id) || cc.id === selectedCity;
      // co-cities (they share an owner hex or sit in its metro area): no dot of their own unless selected / highlighted
      if (cityOwner.has(cc.id) && !force0) continue;
      const T = townById.get(cc.id) || null;
      // v7 (SPEC_ADDENDUM §4): cell owners follow the usaciv population/zoom rule (hidden / dot / tile) instead of the
      // Civ-size table; other cities (no town record) keep cityVisible
      if (T && townsSettled && !T.placeholder) { if (!force0 && !bannered?.has(cc.id) && lodOf(T, hp).mode === 'hidden') continue; }
      else if (!cityVisible(o, hp)) continue;
      const romeOn = cc.id === ROME_ID && romeReady && romeLod(hp).mode !== 'hidden'; // Rome: no dot once the blot shows
      const clustered = F.clusterCity.has(cc.id) || romeOn;
      let sx, sy;
      if (F.clusterCity.has(cc.id)) [sx, sy] = F.clusterCity.get(cc.id);
      else { const p = cityPointW(cc.id) || [o.x, o.y]; [sx, sy] = toScreen(p[0], p[1]); }
      if (!inView(sx, sy)) continue;
      const filtered = cityFilter && !cityFilter(cc);
      const dim = (highlight && !highlight.has(cc.id)) || filtered;
      if (filtered && hp < 14) continue;
      const r = clustered ? (F.clusterCity.get(cc.id)?.[2] ?? hp * 0.3) * 0.5 : cityRadius(o, hp);
      if (!clustered) {
        // towns: medallion at the hex centre from 3 px (cross-fading into the mini cluster); other cities: the classic dot
        const ld = T ? lodOf(T, hp) : null;
        const da = !ld || ld.mode === 'dot' || ld.mode === 'hidden' ? 1 : clamp(ld.dotAlpha ?? 1 - ld.alpha, 0, 1);
        c.globalAlpha = (dim ? 0.35 : 1) * da;
        if (T && hp >= 3 && townsSettled) drawMedallion(c, T, sx, sy, r);
        else {
          c.beginPath(); c.arc(sx, sy, r, 0, Math.PI * 2);
          if (o.ring === undefined) { const pi = cc.hx !== null && cc.hx !== undefined ? C.province[cc.hx] : null, pc = pi !== null && pi !== undefined ? D.provinceColorByName?.get(dict.province[pi]) : null; o.ring = pc ? SP.mix(pc, '#1c1008', 0.42) : '#6e1f4f'; }
          if (active) { c.fillStyle = cc.empire === false ? '#b9b2a2' : '#f1e2bd'; c.fill(); c.lineWidth = Math.max(1.2, r * 0.32); c.strokeStyle = cc.empire === false ? '#4b4640' : o.ring; }
          else { c.fillStyle = 'rgba(120,115,108,.55)'; c.fill(); c.lineWidth = 1.2; c.strokeStyle = 'rgba(200,195,185,.8)'; }
          if (cc.coord_approx) c.setLineDash([2, 2]);
          c.stroke(); c.setLineDash([]);
          if (cc.size >= 20 && hp >= 6) { c.beginPath(); c.arc(sx, sy, r * 0.38, 0, Math.PI * 2); c.fillStyle = '#6e1f4f'; c.fill(); }
        }
      }
      if (cc.coord_approx && hp >= 8) { c.font = '700 10px Inter, sans-serif'; c.fillStyle = '#f3d27a'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText('?', sx + r + 1, sy - r + 3); }
      if (highlight?.has(cc.id) || cc.id === selectedCity) {
        c.globalAlpha = 1;
        if (cc.id === selectedCity) {
          if (!clustered) selDraw = () => {
            c.globalAlpha = 1;
            c.beginPath(); c.arc(sx, sy, r, 0, Math.PI * 2); c.fillStyle = '#f1e2bd'; c.fill(); c.lineWidth = Math.max(1.2, r * 0.32); c.strokeStyle = '#6e1f4f'; c.stroke();
            if (cc.size >= 20 && hp >= 6) { c.beginPath(); c.arc(sx, sy, r * 0.38, 0, Math.PI * 2); c.fillStyle = '#6e1f4f'; c.fill(); }
            c.beginPath(); c.arc(sx, sy, r + 6, 0, Math.PI * 2); c.lineWidth = 6; c.strokeStyle = 'rgba(10,8,6,.55)'; c.stroke();
            c.lineWidth = 3; c.strokeStyle = '#f3c64e'; c.stroke();
            c.beginPath(); c.arc(sx, sy, r + 2.5, 0, Math.PI * 2); c.lineWidth = 1.5; c.strokeStyle = '#ffffff'; c.stroke();
          };
        } else if (!clustered) { c.beginPath(); c.arc(sx, sy, r + 4, 0, Math.PI * 2); c.lineWidth = 2.5; c.strokeStyle = '#f3c64e'; c.stroke(); }
      }
      c.globalAlpha = 1;
      lastHits.push({ x: sx, y: sy, r: Math.max(r + 3, 7), kind: 'city', id: cc.id, obj: cc, prio: cc.size || 0 });
      const force = highlight?.has(cc.id) || cc.id === selectedCity || cc.id === hoverCity;
      const want = force || (lmin < 0 ? true : (cc.size ?? -1) >= lmin);
      if (want && !(filtered && !force) && !builtinOff.has('cityLabels')) labels.push({ o, sx, sy: clustered ? sy + r * 1.8 : sy, r: clustered ? 0 : r, force, dim });
    }
    labels.sort((a, b) => (b.force - a.force));
    for (const L of labels) if (L.force) { const m = L.r + 8; boxes.push({ x: L.sx - m, y: L.sy - m, w: 2 * m, h: 2 * m }); }
    const banner = hp >= 20;
    const draws = [];
    for (const L of labels) {
      const cc = L.o.c; const name = mapName(cc);
      const big = (cc.size || 0) >= 18;
      const fs = clamp((banner ? 11.5 : 10.5) + (cc.size || 0) * 0.16 + (hp > 30 ? 1 : 0), 10, 16);
      c.font = `${big ? 700 : 600} ${fs}px Inter, system-ui, sans-serif`;
      const tw = c.measureText(name).width;
      const showSize = banner && cc.size;
      const sw = showSize ? fs + 6 : 0;
      const bw = tw + (banner ? 12 : 0) + sw, bh = fs + (banner ? 7 : 2);
      const bx = L.sx - bw / 2, by = L.sy + L.r + 3;
      const box = { x: bx - 2, y: by - 1, w: bw + 4, h: bh + 2 };
      if (L.force) boxes.push(box); else if (!placeK(box, 'c:' + cc.id)) continue;
      draws.push(() => {
        c.globalAlpha = L.dim ? 0.4 : 1;
        c.textBaseline = 'middle';
        if (banner) {
          const active = cc.active_117 !== false;
          c.fillStyle = active ? 'rgba(68,18,50,.92)' : 'rgba(60,58,55,.85)';
          roundRect(c, bx, by, bw, bh, 3); c.fill();
          c.lineWidth = cc.id === selectedCity ? 2 : 1; c.strokeStyle = cc.id === selectedCity ? '#f3c64e' : active ? 'rgba(214,170,100,.85)' : 'rgba(170,165,155,.6)'; c.stroke();
          if (showSize) {
            c.fillStyle = '#c9974a'; roundRect(c, bx, by, sw, bh, 3); c.fill();
            c.fillStyle = '#1b0f08'; c.textAlign = 'center'; c.font = `700 ${fs - 1}px Inter, sans-serif`; c.fillText(String(cc.size), bx + sw / 2, by + bh / 2 + 0.5);
            c.font = `${big ? 700 : 600} ${fs}px Inter, system-ui, sans-serif`;
          }
          c.fillStyle = active ? '#f6ead0' : '#cfcac0'; c.textAlign = 'left';
          c.fillText(name, bx + sw + 6, by + bh / 2 + 0.5);
        } else {
          c.textAlign = 'center';
          c.lineWidth = 3; c.lineJoin = 'round'; c.strokeStyle = 'rgba(12,9,7,.85)'; c.strokeText(name, L.sx, by + bh / 2);
          c.fillStyle = cc.active_117 === false ? '#bdb8ae' : (big ? '#fff2d2' : '#efe3c6'); c.fillText(name, L.sx, by + bh / 2);
        }
        c.globalAlpha = 1;
      });
    }
    drawProvLabels();
    for (const d of draws) d();
    selDraw?.();
  }
  /** Nom court pour la carte : toponyme latin (cohérent pour 117 ; les libellés FR de Wikidata mélangent
   *  noms antiques et modernes, ex. « Anzio » pour Antium), sans qualificatifs entre parenthèses
   *  (« Apamea (Syria) (1) » → « Apamea »). Le nom français reste dans l'infobulle et la City View. */
  const _strip = (n) => String(n).replace(/\s*\((?:[^()]|\([^()]*\))*\)/g, '').trim();
  // toponyme latin postérieur à 117 (Aelia Capitolina = 130, Hadrianopolis, Antinoopolis…) : nom courant à la place
  const LA_POST117 = /\bAelia\b|Hadrian|Antino|Diocletian|Constantin/i;
  const _rawName = (cc) => (cc.name_la && !LA_POST117.test(cc.name_la) ? cc.name_la : null) || cc.name || cc.name_fr || cc.id;
  const _bigByShort = new Map();
  for (const { c } of cities) {
    const k = _strip(_rawName(c)); const b = _bigByShort.get(k);
    if (!b || (c.size || 0) > (b.size || 0)) _bigByShort.set(k, c);
  }
  function mapName(cc) {
    const n = _rawName(cc);
    const s = _strip(n);
    if (s === 'Unknown' || s === 'Inconnue') return 'Unknown';
    if (_bigByShort.get(s) !== cc) {
      const q = String(n).match(/\(([^()0-9][^()]*)\)/);
      if (q) return `${s} (${q[1]})`;
    }
    return s || n;
  }
  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

  // ordre (z) des couches intégrées ; les surcouches addOverlay sont à z = 48, les couches addLayer à leur z (défaut 80)
  const BUILTIN = [
    { id: 'area', z: 10, draw: drawArea },
    { id: 'islets', z: 12, draw: drawIslets },
    { id: 'clusters', z: 45, draw: drawTowns },
    { id: 'poi', z: 50, draw: drawPoi },
    { id: 'wonders', z: 55, draw: drawWonders },
    { id: 'units', z: 58, draw: drawUnits },
    { id: 'cities', z: 70, draw: drawCities },
    { id: 'vias', z: 72, draw: drawVias },
    { id: 'poiLabels', z: 74, draw: drawPoiLabels },
    { id: 'note', z: 95, draw: drawNote },
  ].map(l => ({ ...l, builtin: true }));

  // v7 polish: islands smaller than a hex whose centre lies on a sea hex (Salamis, Aegina, small Cyclades…) vanished
  // into the hex-stepped sea; from hexPx 90 their AWMC coastline ring (coast.json, attested) is filled as land
  let ISLETS = null;
  function isletPath() {
    if (ISLETS) return ISLETS;
    const list = [], hexA = 2.598 * R * R; let n = 0;
    for (const f of D.coast?.features || []) for (const ring of f.geometry?.coordinates || []) {
      if (ring.length < 4) continue;
      const a0 = ring[0], a1 = ring[ring.length - 1]; if (Math.abs(a0[0] - a1[0]) > 1e-6 || Math.abs(a0[1] - a1[1]) > 1e-6) continue;
      const P = ring.map(([lo, la]) => project(lo, la));
      let A = 0, cx = 0, cy = 0;
      for (let k = 0, j = P.length - 1; k < P.length; j = k++) { const cr = P[j][0] * P[k][1] - P[k][0] * P[j][1]; A += cr; cx += (P[j][0] + P[k][0]) * cr; cy += (P[j][1] + P[k][1]) * cr; }
      A /= 2; if (!A || Math.abs(A) > 0.9 * hexA) continue;
      cx /= 6 * A; cy /= 6 * A;
      const h = hexAtW(cx, cy); if (h >= 0 && !isWater(h)) continue;
      const path = new Path2D(), bb = [Infinity, Infinity, -Infinity, -Infinity];
      path.moveTo(P[0][0], P[0][1]); for (let k = 1; k < P.length; k++) path.lineTo(P[k][0], P[k][1]); path.closePath(); n++;
      for (const q of P) { bb[0] = Math.min(bb[0], q[0]); bb[1] = Math.min(bb[1], q[1]); bb[2] = Math.max(bb[2], q[0]); bb[3] = Math.max(bb[3], q[1]); }
      list.push({ path, bb });
    }
    ISLETS = { list, n };
    return ISLETS;
  }
  function drawIslets(c) {
    const hp = F.hp; if (hp < 90 || lens) return;
    const I = isletPath(); if (!I.n) return;
    c.save(); worldTransform(c);
    c.globalAlpha = clamp((hp - 90) / 30, 0, 1);
    const x0 = view.cx - W / 2 / view.k, x1 = view.cx + W / 2 / view.k, y0 = view.cy - H / 2 / view.k, y1 = view.cy + H / 2 / view.k;
    c.fillStyle = 'rgb(176,166,112)'; c.lineWidth = px(1.6); c.strokeStyle = 'rgba(236,222,170,.9)';
    for (const o of I.list) { if (o.bb[2] < x0 || o.bb[0] > x1 || o.bb[3] < y0 || o.bb[1] > y1) continue; c.fill(o.path); c.stroke(o.path); }
    c.restore(); c.globalAlpha = 1;
  }

  /* ---------- rendu dynamique (survol) ---------- */
  function renderDynamic() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(back, 0, 0);
    if (hoverHex >= 0) {
      worldTransform(ctx);
      const p = new Path2D(); addHex(p, hoverHex);
      ctx.lineWidth = px(2); ctx.strokeStyle = 'rgba(255,240,200,.95)'; ctx.stroke(p);
    }
  }

  /* ---------- lens ---------- */
  function setLens(key) {
    const L = key ? (RC.data.lensByKey?.get(key) || (D.lenses?.lenses || []).find(l => l.key === key)) : null;
    lens = L || null; lensFn = null;
    for (const ch of chunks.values()) { ch.lens = null; delete ch.p.lensAll; }
    if (lens) {
      const col = C[lens.column];
      const div = lens.scale_divisor || hexes.scales?.[lens.column] || 1;
      lensFn = colorScale(lens, dict, 48);
      // Zéros colorés (zero_is_empty = false) d'une échelle séquentielle : teinte pâle atténuée.
      const softZero = lens.color_scale?.type === 'sequential' && !lens.color_scale.zero_is_empty;
      const rc = lens.reliability_column && C[lens.reliability_column], rdiv = hexes.scales?.[lens.reliability_column] || 1, lim = lens.reliable_if_lte;
      for (const ch of chunks.values()) {
        if (!ch.hexes.length) continue;
        const Lc = { groups: new Map(), zero: null, zeroColor: null, unrel: null };
        const all = new Path2D();
        for (const i of ch.hexes) {
          addHex(all, i, RF);
          const raw = col?.[i]; if (raw === null || raw === undefined) continue;
          const color = lensFn(raw / div); if (!color) continue;
          if (softZero && raw === 0) { if (!Lc.zero) { Lc.zero = new Path2D(); Lc.zeroColor = color; } addHex(Lc.zero, i, RF); }
          else { let p = Lc.groups.get(color); if (!p) Lc.groups.set(color, (p = new Path2D())); addHex(p, i, RF); }
          if (rc) { const v = rc[i]; if (v !== null && v / rdiv > lim) { if (!Lc.unrel) Lc.unrel = new Path2D(); addHex(Lc.unrel, i, RF); } }
        }
        ch.p.lensAll = all; ch.lens = Lc;
      }
    }
    invalidate();
  }

  /* ---------- hit-testing ---------- */
  function hexAt(sx, sy) {
    const [x, y] = toWorld(sx, sy);
    const qf = (Math.sqrt(3) / 3 * x - y / 3) / R, rf = (2 / 3 * y) / R, sf = -qf - rf;
    let q = Math.round(qf), r = Math.round(rf), s = Math.round(sf);
    const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
    if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
    const i = index.get(keyOf(q, r));
    return i === undefined ? -1 : i;
  }
  /** Cible sous le point : score = distance / rayon (la plus petite cible « englobante » gagne). */
  const MONUMENT_HIT = new Set(['rome', 'feature', 'setpiece', 'landmark']); // a drawn monument wins over the town that owns it (QA v6: the Colosseum hovered as "Roma")
  function hitAt(sx, sy) {
    let best = null, bs = Infinity;
    for (const h of lastHits) {
      let s;
      if (h.w !== undefined) { if (sx < h.x || sx > h.x + h.w || sy < h.y || sy > h.y + h.h) continue; s = 0.5; }
      else { const d = Math.hypot(h.x - sx, h.y - sy); if (d > h.r) continue; s = d / h.r + (h.kind === 'city' ? 0.05 - Math.min(0.05, (h.prio || 0) / 600) : 0) + (h.kind === 'building' ? -0.2 : MONUMENT_HIT.has(h.kind) ? -0.35 : 0); } // a monument under the cursor wins over its town (click still opens the city)
      if (s < bs) { bs = s; best = h; }
    }
    return best;
  }

  /* ---------- tooltips ---------- */
  const v = (col, i) => { const a = C[col]; if (!a) return null; const x = a[i]; return x === null || x === undefined ? null : x / (hexes.scales?.[col] || 1); };
  const kindLabel = k => { const ki = DT.poi?.kind_info?.[k]; return ki?.en || ki?.label_en || (ki?.key ? ki.key.replace(/_/g, ' ').replace(/^./, m => m.toUpperCase()) : '') || ki?.fr || DT.metro?.dicts?.kind?.[k] || ''; };
  const FEATURE_EN = { 'plaines inondables': 'Floodplain', floodplain: 'Floodplain', floodplains: 'Floodplains' };
  const featureName = k => { const n = dict.feature[k - 1]; return FEATURE_EN[norm(n)] || n; };
  function poiRef(i) { const rp = PO.rp[i]; return rp !== null && rp !== undefined ? DT.poi.dicts.ref_prefix[rp] + PO.ref[i] : PO.ref[i]; }
  // (poiLine / vegetationHTML removed: the hover card no longer lists every object nor cover percentages)
  function vegLabel(i) {
    if (!HD || isWater(i)) return null;
    const f = HD.forest[i] || 0, cr = HD.crop[i] || 0, g = HD.graze[i] || 0, a = HD.arid[i] || 0, kop = kopOf(i);
    const m = Math.max(f, cr, g, a);
    if (m < 15) return null;
    if (m === f) return kop[0] === 'D' || kop[0] === 'E' || (C.elev_m?.[i] ?? 0) >= 1200 ? 'Conifer forest' : kop.startsWith('Cs') ? 'Mediterranean woodland' : 'Broadleaf forest';
    if (m === cr) return HD.olive?.[i] ? 'Farmland, olives' : HD.vine?.[i] ? 'Farmland, vines' : 'Farmland';
    if (m === a) return kop.startsWith('BW') ? 'Desert' : 'Steppe';
    return 'Pasture';
  }
  // One-voice hex card: place name · province, ONE sourced quote (stories.js), one resource line, collapsed sites,
  // labelled yields. Methodology (hex id, lat/lon, HYDE, cover %) stays in the click panel.
  const TITLE_KINDS = new Set(['settlement', 'station', 'sanctuary', 'temple', 'legionary_fortress', 'fort', 'harbour', 'port', 'lighthouse', 'mine', 'quarry', 'bridge', 'villa']);
  function poiSummaryHTML(pl) {
    let wrecks = 0, anch = 0; const names = [];
    for (const p of pl) {
      const k = DT.poi.kind_info[PO.kind[p]]?.key;
      if (k === 'shipwreck') wrecks++; else if (k === 'anchorage') anch++;
      else if (PO.name[p] && names.length < 3 && !names.includes(PO.name[p])) names.push(PO.name[p]);
    }
    const sites = pl.length - wrecks - anch, parts = [];
    if (sites) parts.push(`${sites} site${sites > 1 ? 's' : ''}`);
    if (wrecks) parts.push(`${wrecks} wreck${wrecks > 1 ? 's' : ''}`);
    if (anch) parts.push(`${anch} anchorage${anch > 1 ? 's' : ''}`);
    return `<div class="tt__row"><span class="tt__k">Remains</span> ${parts.join(' · ')}${names.length ? ` <span class="tt__muted">— ${esc(names.join(', '))}${sites > names.length ? '…' : ''}</span>` : ''}</div>`;
  }
  /* ---------- town drawing tooltips (fidelity is always stated) ---------- */
  const ucFirst = t => { t = String(t || ''); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; };
  const archLabel = id => { const a = (HCD?.archetypes || []).find(x => x.id === id); const l = a?.label || String(id || '').replace(/_/g, ' '); return ucFirst(l.toLowerCase()); };
  const romeMag = () => { const M = townById.get(ROME_ID)?.rec?.rome?.fisheye?.M; return M ? `×${(+M).toFixed(1)}` : '×7.9'; };
  const nameOfId = id => { const cc = D.cityById?.get(id); return cc ? mapName(cc) : String(id); };
  function townDrawingLine(T) {
    const rec = T.rec, real = `real position ${fmtLatLon(T.cc?.lat ?? rec.lat, T.cc?.lon ?? rec.lon)}`;
    if (T.id === ROME_ID && romeReady && romeLod(hexPx()).mode !== 'hidden') return `Rome, magnified ${romeMag()} schematic model of AD 117 (relative positions of the monuments are real; heights near-true)`;
    let t;
    if (rec.draw === 'signature') t = `<i>${esc(ucFirst(String(rec.label || 'Known city').toLowerCase()))}</i>: recognisable recipe (features attested / inferred; placed schematically inside the hex); ${real}`;
    else if (T.placeholder) t = `Placeholder cluster (modeled), centred in hex; ${real}`;
    else t = `Procedural <i>${esc(archLabel(rec.arch))}</i> (modeled), centred in hex; ${real}`;
    if (satSlot.has(T.id) && romeShownAt(hexPx())) t += '; drawn off-centre in its hex to leave room for Rome (modeled)';
    if (rec.cell?.from !== undefined) t += '; its own hex is sea in the grid, so it is drawn on the nearest land hex (modeled)';
    return t;
  }
  /** "Drawing" lines of the hex card: what is drawn on this hex, how faithful it is, who else shares it. */
  function drawingHTML(i) {
    if (!townsSettled) return '';
    const T = townByHx.get(i), o = hexOwner.get(i);
    let line = null, extra = '';
    if (T) {
      line = townDrawingLine(T);
      const co = (T.rec.co || []).map(x => typeof x === 'string' ? x : x?.id).filter(Boolean);
      if (co.length) extra += `<div class="tt__row tt__draw-co"><span class="tt__k">Also in this hex</span> ${esc(co.slice(0, 6).map(nameOfId).join(', '))}${co.length > 6 ? '…' : ''}</div>`;
      const dm = T.rec.damage;
      if (dm) extra += `<div class="tt__note">${esc(dm.note || (dm.kind === 'earthquake' ? `Earthquake of ${dm.year}: rubble and scaffolding` : dm.kind === 'revolt' ? `Revolt damage (${dm.years || dm.year})` : `Damage (${dm.kind})`))}${dm.source ? ` <span class="tt__muted">${esc(dm.source)}</span>` : ''}</div>`;
    } else if (flowerSet.has(i) && romeReady) line = `Rome, magnified ${romeMag()} schematic model of AD 117 (suburbium compressed into the outer hexes)`;
    else if (o?.type === 'suburb' && o.ref) line = `${o.ref.variant === 'spill' ? 'Dense spill' : `${ucFirst(String(o.ref.variant || 'suburb').replace(/_/g, ' '))} suburb`} of ${esc(nameOfId(o.ref.owner))} (modeled cluster, centred in hex)`;
    else if (o?.type === 'landmark' && o.ref) line = `Landmark diorama of <i>${esc(o.ref.name || '')}</i>, centred on its own hex (position schematic)`;
    if (!line) return '';
    return `<div class="tt__row tt__draw"><span class="tt__k">Drawing</span> ${line} ${badgeHTML('modeled', { full: false, note: 'Drawing position snapped to the hex centre; see Almanac.' })}</div>${extra}`;
  }
  const PLACE_EN = { scaled: 'real offset, scaled into the hex', compressed: 'compressed toward the centre', clamped: 'pulled inside the hex (the real point lies farther out)', displaced: 'nudged aside to avoid an overlap', slot: 'schematic slot (no located remains)' };
  const POS_EN = { attested: 'located remains', modeled: 'modeled position', schematic: 'schematic position' };
  const STATE_EN = { standing: 'standing', damaged: 'damaged in 117', building: 'under construction in 117', ruin: 'in ruins in 117' };
  const builtTxt = b => b === null || b === undefined || b === '' ? null : typeof b === 'number' ? fmtYear(b) : String(b);
  function featureTooltip(f) {
    const cc = D.cityById?.get(f.cid);
    const name = f.name || ucFirst(String(f.kind || f.prim || 'feature').replace(/_/g, ' '));
    let s = `<div class="tt__title">${esc(name)}${f.name_la && f.name_la !== name ? ` <span class="tt__latin">${esc(f.name_la)}</span>` : ''}</div>`;
    s += `<div class="tt__sub">${esc(ucFirst(String(f.kind || f.prim || '').replace(/_/g, ' ')))}${cc ? ' · ' + esc(mapName(cc)) : ''}</div>`;
    const b = builtTxt(f.built), stt = STATE_EN[f.state];
    if (b || (stt && f.state !== 'standing')) s += `<div class="tt__row">${b ? `<span class="tt__k">Built</span> ${esc(b)}` : ''}${stt && f.state !== 'standing' ? `${b ? ' · ' : ''}<b>${esc(stt)}</b>` : ''}</div>`;
    s += `<div class="tt__row">${badgeHTML(f.status || 'modeled', { sources: f.source || 'hexcities', full: false })} <span class="tt__muted">${esc(String(f.source || '').slice(0, 140))}</span></div>`;
    const pos = [POS_EN[f.pos_status], PLACE_EN[f.placement]].filter(Boolean).join(' — ');
    if (pos || f.size_floor) s += `<div class="tt__row"><span class="tt__k">Position</span> ${esc(pos || '')}${f.size_floor ? ' · drawn larger than true scale to stay legible' : ''}</div>`;
    if (f.note) s += `<div class="tt__note">${esc(f.note)}</div>`;
    if (cc) s += `<div class="tt__foot">Click to open the City View</div>`;
    return s;
  }
  function romeTooltip(m) {
    if (!m) return null;
    let s = `<div class="tt__title">${esc(m.name_la || m.name_en || m.id)}${m.name_en && m.name_en !== m.name_la ? ` <span class="tt__muted">(${esc(m.name_en)})</span>` : ''}</div>`;
    s += `<div class="tt__sub">${esc(ucFirst(String(m.kind || '').replace(/_/g, ' ')))} · Rome${m.regio ? ` · regio ${esc(m.regio)}` : ''}</div>`;
    const fp = m.footprint || {}, a = fp.a_m ?? fp.r_m, b2 = fp.b_m ?? fp.r_m;
    const bits = [builtTxt(m.built) ? `<span class="tt__k">Built</span> ${esc(builtTxt(m.built))}` : null, m.state_117 && m.state_117 !== 'standing' ? `<b>${esc(STATE_EN[m.state_117] || m.state_117)}</b>` : null,
      a ? `<span class="tt__k">Size</span> ${fmtNum(a * (fp.shape === 'rect' || fp.shape === 'rect_rounded' ? 1 : 1), 0)} × ${fmtNum(b2 || a, 0)} m` : null].filter(Boolean);
    if (bits.length) s += `<div class="tt__row">${bits.join(' · ')}</div>`;
    s += `<div class="tt__row">${badgeHTML(m.status || 'inferred', { sources: m.source || 'rome117', full: false })} <span class="tt__muted">${esc(String(m.source || '').slice(0, 140))}</span></div>`;
    s += `<div class="tt__row tt__draw"><span class="tt__k">Drawing</span> ${romeMag()} schematic model of AD 117 (true relative position; footprint ${m.osm ? 'from the outline of the remains' : 'schematic'})</div>`;
    if (m.osm) s += `<div class="tt__note tt__muted">Outline © OpenStreetMap contributors (ODbL), via Pleiades</div>`;
    if (m.note) s += `<div class="tt__note">${esc(m.note)}</div>`;
    s += `<div class="tt__foot">Click to open the City View of Rome</div>`;
    return s;
  }
  function landmarkTooltip(lm) {
    const own = lm.owner ? D.cityById?.get(lm.owner) : null;
    let s = `<div class="tt__title">${esc(lm.name || 'Landmark')}</div><div class="tt__sub">Landmark${lm.prim ? ' · ' + esc(ucFirst(lm.prim)) : ''}${own ? ' · ' + esc(mapName(own)) : ''}</div>`;
    s += `<div class="tt__row">${badgeHTML(lm.status || 'attested', { sources: lm.source || 'hexcities', full: false })} <span class="tt__muted">${esc(String(lm.source || '').slice(0, 140))}</span></div>`;
    s += `<div class="tt__row tt__draw"><span class="tt__k">Drawing</span> diorama centred on its own hex (position schematic; the real place lies in this hex)</div>`;
    return s;
  }
  function hexTooltip(i) {
    const id = hexId(i);
    const tk = terr(i), t = TERRAIN_EN[tk] || dict.terrain[C.terrain[i]], rk = relOf(i), rel = rk && rk !== 'flat' && rk !== 'unknown' ? RELIEF_EN[rk] : null;
    const prov = C.province[i] === null ? null : dict.province[C.province[i]];
    const zone = C.zone[i];
    const res = []; const mask = C.resources_mask[i] || 0;
    for (let b = 0; b < dict.resource.length; b++) if ((mask >>> b) & 1) res.push(dict.resource[b]);
    const main = C.resource[i] === null ? null : dict.resource[C.resource[i]];
    // river name of the hex: derived from the DRAWN lines (build_hydro.py → hex_rivers_hydro: dominant line, or the line
    // at the city point), ancient name (Barrington Atlas via AWMC) with the modern one in brackets, else '(modern name)'
    const river = C.river[i] ? (C.river_name[i] !== null ? dict.river_name[C.river_name[i]] : null) : null;
    const water = WATER.has(tk);
    const elev = v('elev_m', i);
    const lakeCell = !water && !!WATERM?.isLakeHex?.(i);  // v7 terrain: large lakes drawn as whole water cells
    // v7 rivers: the lake drawn in a lake cell / Lake hex is named (ancient name where attested)
    const lakeI = (lakeCell || tk === 'lake') ? WATERM?.lakeForCell?.(WX[i], WY[i]) : null;
    const lakeName = lakeI ? (lakeI.ancient_name && lakeI.modern && lakeI.modern !== lakeI.ancient_name ? `${lakeI.ancient_name} (${lakeI.modern})` : lakeI.name || lakeI.modern) : null;
    const cover = lakeCell ? (lakeName || 'Lake') : tk === 'lake' && lakeName ? lakeName : vegLabel(i) || t;   // dominant cover class only
    const pl = PO ? (poiByHex.get(i) || []).filter(p => poiSkip[p] !== 1) : [];
    const row = metroRowByHx.get(i);
    const urban = row !== undefined ? D.cityById?.get(MCc.id[MH.ci[row]]) : null;
    const story = RC.stories?.hexStory?.(i, id) || null;
    const named = pl.find(p => PO.name[p] && PO.tier[p] <= 1 && TITLE_KINDS.has(DT.poi.kind_info[PO.kind[p]]?.key));
    // v7: the city drawn in the hex (cell owner, possibly moved here off a sea hex) names the card before the metro row
    const ownT = townsSettled ? townByHx.get(i) : null, ownC = ownT && !ownT.placeholder ? D.cityById?.get(ownT.id) : null;
    const title = (ownC ? mapName(ownC) : null) || (urban ? mapName(urban) : null) || story?.subj || (named !== undefined ? PO.name[named] : null) || cover;
    const subBits = [prov ? esc(prov) : zone >= 2 ? 'Beyond the frontier' : null];
    if (urban && row !== undefined) subBits.push(MH.d[row] === 0 ? 'city centre' : 'urban area');
    if (title !== cover) subBits.push(esc(cover));
    if (rel) subBits.push(esc(rel));
    if (!water && elev !== null && elev >= 300) subBits.push(`${fmtNum(elev, 0)} m`);
    if (river && !lakeCell) subBits.push(`on the ${esc(river)}`);  // a lake cell is not 'on' the river crossing its land part
    let s = `<div class="tt__title">${esc(title)}</div><div class="tt__sub">${subBits.filter(Boolean).join(' · ')}</div>`;
    s += drawingHTML(i);
    if (story) s += RC.stories.quoteHTML(story.it, { lead: story.lead });
    if (lakeCell) s += `<div class="tt__note">Drawn as lake: a lake of 150 km² or more (Natural Earth 10m outline${lakeI?.ancient ? '; ancient lake, outline modeled' : ', modern shoreline'}) covers most of this hex.${river ? ` Its land part is on the ${esc(river)} (river Food bonus kept).` : ''} ${badgeHTML('modeled', { full: false, note: 'Hex-level water mask modeled from the lake outline; yields still describe the land part.' })}</div>`;
    if (lakeI && lakeName) s += `<div class="tt__row"><span class="tt__k">Lake</span> ${esc(lakeName)} · ${esc(lakeI.nameNote)}${lakeI.pid ? ` · Pleiades ${esc(lakeI.pid)}` : ''} ${badgeHTML(lakeI.status || 'modeled', { sources: lakeI.source, note: lakeI.note, full: false })}</div>`;
    if (!water) {
      let L = null; try { L = landscapeAt(i); } catch (e) { L = null; }
      if (L?.marsh) s += `<div class="tt__row"><span class="tt__k">Marsh</span> ${L.marsh.name ? esc(L.marsh.name) + ', ' : ''}≈${Math.round(L.marsh.pct)}% of the hex ${badgeHTML(L.marsh.status, { sources: L.marsh.sources, note: L.marsh.note, full: false })}</div>`;
      if (L?.centuriation) { const Z = L.centuriation; s += `<div class="tt__row"><span class="tt__k">Centuriation</span> ${esc(Z.name)} ${badgeHTML(Z.status, { sources: Z.sources, full: false, note: `Grid ${Z.status}; orientation ${Z.orient_status}, extent of the drawn hexes ${Z.extent_status}.` })}</div>`; }
    }
    if (res.length) s += `<div class="tt__row"><span class="tt__k">Resources</span> ${res.slice(0, 4).map(r => r === main ? `<b>${esc(r)}</b>` : esc(r)).join(', ')}${res.length > 4 ? '…' : ''}</div>`;
    if (pl.length) s += poiSummaryHTML(pl);
    s += tipExtra('hex', i, id);
    s += `<div class="tt__ystrip">${YIELDS.map(y => `<span class="tt__y"><b>${y.icon}${C[y.key][i] ?? '—'}</b>${esc(y.label_en || y.label)}</span>`).join('')}${badgeHTML('modeled', { full: false, note: '0–8 yields computed by the published rules ("?" → Yields).' })}</div>`;
    if (lens) {
      const raw = C[lens.column]?.[i];
      const val = raw === null || raw === undefined ? null : raw / (lens.scale_divisor || 1);
      let txt;
      if (val === null) txt = `<span class="tt__muted">${esc(lens.null_label_en || lens.null_label || 'no data')}</span>`;
      else if (lens.color_scale?.type === 'categorical') { const e = dict[lens.color_scale.dict]?.[val]; txt = e ? `<b>${esc(e.code ?? e)}</b> ${esc(e.label_en ?? e.label_fr ?? '')}` : String(val); }
      else if (lens.color_scale?.labels?.[val]) txt = `<b>${esc(lens.color_scale.labels_en?.[val] || lens.color_scale.labels[val])}</b>`;
      else txt = `<b>${esc(fmtValue(val, lens.unit))}</b>`;
      s += `<div class="tt__lens"><span class="tt__k">${esc(lens.name_en || lens.name || lens.name_fr)}</span> ${txt} ${badgeHTML(lens.status, { sources: lens.sources })}</div>`;
      if (lens.reliability_column) {
        const d = v(lens.reliability_column, i);
        if (d !== null && d > lens.reliable_if_lte) s += `<div class="tt__note">Far from any ORBIS site: unreliable value (hatched).</div>`;
      }
    }
    const nNotes = RC.research?.hexNotes?.(id)?.length || 0;
    s += `<div class="tt__foot">${nNotes ? `Click: ${nNotes} ancient note${nNotes > 1 ? 's' : ''}` : urban ? 'Click to open the City View' : 'Click for details'}${prov ? ' · Shift-click: province' : ''}</div>`;
    return `<div class="tt__card">${s}</div>`;
  }
  function poiTooltip(i) {
    const st = DT.poi.dicts.status[PO.status[i]], src = DT.poi.dicts.src[PO.src[i]];
    const cityId = PO.city[i] !== null ? DT.poi.dicts.city[PO.city[i]] : null, cc = cityId ? D.cityById?.get(cityId) : null;
    const kl = kindLabel(PO.kind[i]);
    let s = `<div class="tt__title">${esc(PO.name[i] || kl)}</div>`;
    s += `<div class="tt__sub">${esc(kl)}${cc ? ' · ' + esc(mapName(cc)) : ''}</div>`;
    if (PO.x[i]) s += `<div class="tt__row">${esc(PO.x[i])}</div>`;
    const y0 = PO.y0[i], y1 = PO.y1[i];
    if (y0 !== null || y1 !== null) s += `<div class="tt__row"><span class="tt__k">Date</span> ${y0 !== null && y1 !== null ? `${fmtYear(y0)} – ${fmtYear(y1)}` : y0 !== null ? `from ${fmtYear(y0)}` : `until ${fmtYear(y1)}`}</div>`;
    s += `<div class="tt__row">${badgeHTML(st, { sources: src, full: false })} <span class="tt__muted">${esc(sourceTitle(src))}</span></div>`;
    if (PO.u[i] & 2) s += `<div class="tt__note tt__note--warn">Approximate position.</div>`;
    if ((PO.u[i] & 1) && !['mine', 'quarry', 'saltworks', 'press'].includes(DT.poi.kind_info[PO.kind[i]].key)) s += `<div class="tt__note tt__note--warn">Not dated in the source: existence in 117 assumed.</div>`;
    s += tipExtra('poi', i, poiRef(i));
    return `<div class="tt__card">${s}</div>`;
  }
  // extra tooltip sections registered by modules (map.addTooltipExtra('hex' | 'poi' | 'city', fn(i, id) → html))
  const tipExtras = { hex: [], poi: [], city: [] };
  function tipExtra(kind, i, id) {
    let out = '';
    for (const fn of tipExtras[kind]) { try { out += fn(i, id) || ''; } catch (e) { console.error('[map] tooltip extra', e); } }
    return out;
  }
  const BUILDING_EN = { port: 'Harbour', forum: 'Forum', basilica: 'Basilica', temple: 'Temple', theatre: 'Theatre', baths: 'Baths', amphitheatre: 'Amphitheatre', circus: 'Circus', arch: 'Arch', library: 'Library', aqueduct: 'Aqueduct', odeon: 'Odeon', sanctuary: 'Sanctuary', shrine: 'Shrine', castra: 'Camp', bridge: 'Bridge', lighthouse: 'Lighthouse' };
  function buildingTooltip(o) {
    const id = String(o.id || '');
    const cc = D.cityById?.get(o.cid);
    if (o.harbour || id.startsWith('port')) {
      // name of the linked harbour record (DARMC / poi.json), never an empty field
      const raw = o.name && !/^(Untitled|Unnamed|Unknown)/i.test(o.name) ? String(o.name) : '';
      const nm = raw ? (raw.length > 32 ? raw.split(',')[0] : raw).replace(/\s*\?\s*/g, ' ').trim() : 'Harbour';
      const src = o.poi !== null && o.poi !== undefined && PO ? DT.poi.dicts.src[PO.src[o.poi]] : 'darmc_ports_barrington;darmc_ports_degraauw';
      return `<div class="tt__title">${esc(nm)}</div><div class="tt__sub">Harbour${cc ? ' · ' + esc(mapName(cc)) : ''}</div>` +
        `<div class="tt__row">Harbour of the town ${badgeHTML('attested', { sources: src })}</div>`;
    }
    if (id.startsWith('p') && PO) return poiTooltip(+id.slice(1));
    const label = BUILDING_EN[o.kind] || o.kind || 'Building';
    let s = `<div class="tt__title">${esc(o.name || label)}</div><div class="tt__sub">${esc(label)}${cc ? ' · ' + esc(mapName(cc)) : ''}</div>`;
    s += `<div class="tt__row">Listed by Hanson (2016) ${badgeHTML('attested', { sources: 'cities' })}</div>`;
    if (o.pos === 'anchor') s += `<div class="tt__note">Placed at the site of its remains.</div>`;
    return s;
  }
  function cityTooltip(cc) {
    let s = `<div class="tt__title">${esc(cc.name_en || cc.name)}${cc.name_la && cc.name_la !== (cc.name_en || cc.name) ? ` <span class="tt__latin">${esc(cc.name_la)}</span>` : ''}</div>`;
    s += `<div class="tt__sub">${esc(cc.province || '')}${cc.nickname ? ` · <i>${esc(cc.nickname)}</i>` : ''}</div>`;
    if (cc.pop || cc.size) s += `<div class="tt__row">${cc.pop ? `<span class="tt__k">Population</span> <b>${fmtNum(cc.pop)}</b> ${badgeHTML(cc.pop_status, { sources: 'cities', full: false })}` : ''}${cc.size ? ` <span class="tt__k">· Size</span> <b>${cc.size}</b> ${badgeHTML('modeled', { sources: 'cities', full: false, note: 'Size = f(population), published rule ("?" → Cities).' })}` : ''}</div>`;
    const m = metroCityById.get(cc.id);
    if (m?.in) { const o2 = D.cityById?.get(m.in); if (o2) s += `<div class="tt__row"><span class="tt__k">In the area of</span> ${esc(mapName(o2))}</div>`; }
    if (cc.not_117) s += `<div class="tt__note tt__note--warn">${esc(cc.not_117_en || cc.not_117)}</div>`;
    s += RC.stories?.cityHoverHTML?.(cc.id) || '';
    s += tipExtra('city', cc.id, cc.id);
    s += `<div class="tt__foot">Click to open the City View</div>`;
    return `<div class="tt__card">${s}</div>`;
  }
  function wonderTooltip(w, hit) {
    const note = SP.WONDER_NOTES[SP.wonderSpriteKind(w)], yb = w.exists_117?.construction_year;
    const cc = w.city?.city_id ? D.cityById?.get(w.city.city_id) : null;
    const city = cc ? mapName(cc) : (w.city?.name || '');
    const cat = String(w.category_en || w.category || '').replace(/_/g, ' ');
    return `<div class="tt__title">${esc(TA.wonderName(w))}</div><div class="tt__sub">Wonder${cat ? ' · ' + esc(cat.charAt(0).toUpperCase() + cat.slice(1)) : ''}${city ? ' · ' + esc(city) : ''}</div>` +
      `<div class="tt__row">${yb !== null && yb !== undefined ? `Built ${esc(fmtYear(yb))} · ` : ''}${badgeHTML(w.exists_117?.status || w.status, { sources: w.sources || w.source })}</div>` +
      (note && hexPx() >= Z_CLUSTER_BIG ? `<div class="tt__note">${esc(note)}</div>` : '') +
      `<div class="tt__foot">Click for the card</div>`;
  }
  const stripWiki = t => String(t ?? '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
  function unitTooltip(u) {
    const place = stripWiki(u.camp || u.base || '');
    const cc = u.city_id ? D.cityById?.get(u.city_id) : null;
    let s = `<div class="tt__title">${esc(stripWiki(u.name))}</div><div class="tt__sub">${u.type === 'legion' ? 'Legion' : 'Fleet'} · ${esc(cc ? mapName(cc) : place)}${u.station_start != null ? ` since ${u.station_start < 0 ? fmtYear(u.station_start) : 'c. AD ' + u.station_start}` : ''}${u.province ? ' · ' + esc(u.province) : ''}</div>`;
    s += `<div class="tt__row">${badgeHTML(u.status, { sources: u.source, full: false })} <span class="tt__muted">stationed ${u.station_start != null ? fmtYear(u.station_start, true) : '?'}–${u.station_end != null ? fmtYear(u.station_end, true) : '?'}</span></div>`;
    if (u.uncertain) s += '<div class="tt__note tt__note--warn">Uncertain location.</div>';
    const it = RC.stories?.militaryNote?.(u);
    if (it) s += RC.stories.quoteHTML(it.it, { lead: it.lead });
    s += `<div class="tt__foot">Click for the card</div>`;
    return `<div class="tt__card">${s}</div>`;
  }
  function hitTooltip(hit) {
    let s;
    if (hit.tip) s = typeof hit.tip === 'function' ? hit.tip(hit) : hit.tip;
    else switch (hit.kind) {
      case 'city': s = cityTooltip(hit.obj); break;
      case 'wonder': s = wonderTooltip(hit.obj, hit); break;
      case 'unit': s = unitTooltip(hit.obj); break;
      case 'poi': s = poiTooltip(hit.id); break;
      case 'building': s = buildingTooltip(hit.obj); break;
      case 'feature': s = featureTooltip(hit.obj || {}); break;
      case 'rome': s = romeTooltip(hit.obj); break;
      case 'landmark': s = landmarkTooltip(hit.obj || {}); break;
      default: s = null;
    }
    // every map card: max 45vh (the tooltip helper keeps it inside the viewport)
    return typeof s === 'string' && s && !s.startsWith('<div class="tt__card">') ? `<div class="tt__card">${s}</div>` : s;
  }

  /* ---------- interactions ---------- */
  const pointers = new Map();
  let drag = null, pinch = null, anim = null, tipPinned = false;

  function setView(cx, cy, k) {
    // v8 polish: keep the camera over the map (repeated panBy / inertia could leave the projection domain → NaN view)
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(k)) return;
    const mX = HOME.w * 0.6, mY = HOME.h * 0.6;
    cx = clamp(cx, HOME.cx - mX, HOME.cx + mX); cy = clamp(cy, HOME.cy - mY, HOME.cy + mY);
    view.cx = cx; view.cy = cy; view.k = clamp(k, K_MIN, K_MAX_ROME); invalidate();
    // left the Rome zone deeper than the general ceiling: ease back to it once the gesture settles
    if (view.k > K_MAX0 && kMaxAt(cx, cy) < view.k) scheduleCeiling();
    // the camera moved: any tooltip on screen describes what WAS under the pointer → clear it, re-hover once settled
    if (!drag) clearTip();
    scheduleRehover();
    RC.emit?.('map:view', api.viewInfo());
  }
  let lastPtr = null, rehoverT = 0, ceilT = 0;
  function scheduleCeiling() {
    clearTimeout(ceilT);
    ceilT = setTimeout(() => { if (anim || drag || pinch) { scheduleCeiling(); return; } const km = kMaxAt(view.cx, view.cy); if (view.k > km) animateTo(view.cx, view.cy, km, 400); }, 160);
  }
  /** Clears the map tooltip (also a pinned one). */
  function clearTip() { tipPinned = false; showTooltipAt(null); }
  /** After the view settles (no animation, no drag), re-run hover at the last mouse position if it is still over the map. */
  let progFlight = false;
  function scheduleRehover() {
    clearTimeout(rehoverT);
    rehoverT = setTimeout(() => {
      if (anim || drag || pinch || !lastPtr) return;
      if (!canvas.matches(':hover')) return;
      // a programmatic flight (search, surprise, tour, panel) with a still pointer: no unasked-for tooltip
      if (progFlight && performance.now() - lastPtr.t > 400) return;
      if (RC.storyCard?.isOpen?.()) return;
      hover(lastPtr.sx, lastPtr.sy);
    }, 200);
  }
  function zoomAround(sx, sy, f) {
    const [wx, wy] = toWorld(sx, sy);
    const k = clamp(view.k * f, K_MIN, Math.max(view.k > K_MAX0 ? view.k : 0, kMaxAt(wx, wy)));
    setView(wx - (sx - W / 2) / k, wy + (sy - H / 2) / k, k);
  }

  /* v7 interaction: eased zoom. Wheel / keys accumulate into a target scale around a screen anchor; each frame
     closes ~90 % of the remaining log-distance in 160 ms (exp(-14·dt)). Reduced motion → immediate. */
  const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
  let zoomT = null, zoomRaf = 0, zoomLast = 0;
  function zoomStep(now) {
    zoomRaf = 0; if (!zoomT) return;
    const dt = clamp((now - zoomLast) / 1000, 0.001, 0.1); zoomLast = now;
    const ratio = zoomT.k / view.k, k0 = view.k;
    if (Math.abs(Math.log(ratio)) < 0.002) { zoomAround(zoomT.sx, zoomT.sy, ratio); zoomT = null; return; }
    zoomAround(zoomT.sx, zoomT.sy, ratio ** (1 - Math.exp(-dt * 14)));
    if (Math.abs(Math.log(view.k / k0)) < 1e-6) { zoomT = null; return; } // clamped by a ceiling: stop
    zoomRaf = requestAnimationFrame(zoomStep);
  }
  function zoomSmooth(sx, sy, f) {
    progFlight = false; userMoved = true;
    if (anim) { cancelAnimationFrame(anim); anim = null; animTarget = null; }
    const [wx, wy] = toWorld(sx, sy);
    const kmax = Math.max(view.k > K_MAX0 ? view.k : 0, kMaxAt(wx, wy));
    const k = clamp((zoomT ? zoomT.k : view.k) * f, K_MIN, kmax);
    if (reducedMotion()) { zoomT = null; zoomAround(sx, sy, k / view.k); return; }
    zoomT = { k, sx, sy };
    if (!zoomRaf) { zoomLast = performance.now(); zoomRaf = requestAnimationFrame(zoomStep); }
  }
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    // deltaMode 1 = lines, 2 = pages; one event is bounded so a free-spinning wheel cannot fling the zoom
    let dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * H : e.deltaY;
    dy = clamp(dy, -160, 160);
    const rect = canvas.getBoundingClientRect();
    zoomSmooth(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0022)));
  }, { passive: false });

  canvas.addEventListener('pointerdown', e => {
    progFlight = false;
    userMoved = true;
    canvas.setPointerCapture(e.pointerId); stopAnim();
    const rect = canvas.getBoundingClientRect();
    pointers.set(e.pointerId, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, t: performance.now(), moved: 0, type: e.pointerType };
    else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: view.k, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, w: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
      drag = null;
    }
  });
  canvas.addEventListener('pointermove', e => {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: sx, y: sy });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const k = clamp(pinch.k * d / (pinch.d || 1), K_MIN, kMaxAt(pinch.w[0], pinch.w[1]));
      setView(pinch.w[0] - (mx - W / 2) / k, pinch.w[1] + (my - H / 2) / k, k);
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
      if (drag.moved > 4) {
        canvas.classList.add('is-dragging');
        setView(drag.cx - dx / view.k, drag.cy + dy / view.k, view.k);
        if (!tipPinned) showTooltipAt(null);
        return;
      }
    }
    if (e.pointerType === 'mouse' && !drag) hover(sx, sy);
  });
  function endPointer(e) {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && e.type === 'pointerup' && drag.moved <= 4 && performance.now() - drag.t < 600) tapped(sx, sy, drag.type, e);
    if (pointers.size === 0) { drag = null; canvas.classList.remove('is-dragging'); }
    else if (pointers.size === 1) { const p = [...pointers.values()][0]; drag = { x: p.x + rect.left, y: p.y + rect.top, cx: view.cx, cy: view.cy, t: 0, moved: 99 }; }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { setHover(-1, null); if (!tipPinned) showTooltipAt(null); } });
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Map: arrow keys or WASD to pan, + and − to zoom, 0 for the Empire view; double-click zooms in, Shift-click selects a province');
  // v7 interaction: keyboard panning is continuous (app.js holds the keys → api.setPanVelocity); double-click /
  // double-tap = zoom only. A tap waits DBL_MS for a possible second one before it selects anything.
  const DBL_MS = 250, PROV_CLICK_PX = 10;
  let pendingTap = null;
  function tapped(sx, sy, ptype, e) {
    const now = performance.now();
    if (pendingTap && now - pendingTap.t < DBL_MS + 60 && Math.hypot(sx - pendingTap.sx, sy - pendingTap.sy) < 12) {
      clearTimeout(pendingTap.timer); pendingTap = null;
      userMoved = true; animateZoom(sx, sy, e.shiftKey ? 0.5 : 2);
      return;
    }
    if (pendingTap) { clearTimeout(pendingTap.timer); pendingTap.fire(); }
    const mods = { shiftKey: e.shiftKey, altKey: e.altKey };
    const fire = () => { pendingTap = null; click(sx, sy, ptype, mods); };
    pendingTap = { t: now, sx, sy, fire, timer: setTimeout(fire, DBL_MS) };
  }
  canvas.addEventListener('dblclick', e => e.preventDefault());
  /* continuous keyboard pan (screen px / s, +x east, +y north), integrated per frame; dt capped so a stalled frame cannot fling */
  const panVel = { x: 0, y: 0 }; let panRaf = 0, panLast = 0;
  function panStep(now) {
    panRaf = 0; if (!panVel.x && !panVel.y) return;
    const dt = clamp((now - panLast) / 1000, 0, 0.1); panLast = now;
    setView(view.cx + panVel.x * dt / view.k, view.cy + panVel.y * dt / view.k, view.k);
    panRaf = requestAnimationFrame(panStep);
  }

  function setHover(i, cityId) {
    const changedCity = cityId !== hoverCity;
    const prevRow = hoverHex >= 0 ? metroRowByHx.get(hoverHex) : undefined, nextRow = i >= 0 ? metroRowByHx.get(i) : undefined;
    const areaChanged = hexPx() >= 20 && (prevRow === undefined ? null : MH.ci[prevRow]) !== (nextRow === undefined ? null : MH.ci[nextRow]);
    if (i === hoverHex && !changedCity) return;
    hoverHex = i; hoverCity = cityId;
    invalidate(changedCity || areaChanged);
  }
  let lastHoverEmit = -2;
  function hover(sx, sy) {
    lastPtr = { sx, sy, t: performance.now() };
    const hit = hitAt(sx, sy);
    canvas.style.cursor = hit ? 'pointer' : '';
    if (hit) {
      setHover(-1, hit.kind === 'city' ? hit.id : hit.kind === 'building' || hit.kind === 'feature' ? hit.obj?.cid ?? null : hit.kind === 'rome' ? ROME_ID : null);
      tipPinned = false;
      showTooltipAt(hitTooltip(hit), sx + canvasLeft(), sy + canvasTop());
      return;
    }
    const i = hexAt(sx, sy);
    setHover(i, null);
    if (i !== lastHoverEmit) { lastHoverEmit = i; RC.emit?.('hex:hover', i >= 0 ? { i, id: hexId(i) } : null); }
    tipPinned = false;
    if (i >= 0 && hexPx() >= 20 && metroRowByHx.has(i)) canvas.style.cursor = 'pointer';
    showTooltipAt(i >= 0 ? hexTooltip(i) : null, sx + canvasLeft(), sy + canvasTop());
  }
  const canvasLeft = () => canvas.getBoundingClientRect().left;
  const canvasTop = () => canvas.getBoundingClientRect().top;

  function click(sx, sy, ptype, mods) {
    const hit = hitAt(sx, sy);
    // v7 interaction: province selection = Shift-click anywhere, or a plain click on empty land at Empire zoom
    // (hexPx < PROV_CLICK_PX, where single hexes are too small to mean anything); cities / objects keep priority.
    if (mods?.shiftKey || (!hit && hexPx() < PROV_CLICK_PX)) {
      const pi = hexAt(sx, sy), p = pi >= 0 ? PROV.own[pi] : -1;
      if (p >= 0) { clearTip(); RC.emit('province:select', dict.province_id?.[p] || dict.province[p]); return; }
    }
    if (hit?.onClick) { hit.onClick(hit); return; }
    if (hit?.kind === 'city') { showTooltipAt(null); RC.emit('city:select', hit.id); return; }
    if (hit?.kind === 'wonder') { RC.emit('wonder:select', hit.id); return; }
    if (hit?.kind === 'unit') { RC.emit('unit:select', hit.id); return; }
    if ((hit?.kind === 'building' || hit?.kind === 'feature' || hit?.kind === 'setpiece') && hit.obj?.cid) { showTooltipAt(null); RC.emit('city:select', ownerOf(hit.obj.cid)); return; }
    if (hit?.kind === 'rome') { showTooltipAt(null); RC.emit('city:select', ROME_ID); return; }
    if (hit?.kind === 'landmark' && hit.obj?.owner) { showTooltipAt(null); RC.emit('city:select', hit.obj.owner); return; }
    const i = hexAt(sx, sy);
    // urban-area hex (zoom ≥ 20 px): its centre hex opens the city; any other hex of the area opens that hex
    // (its own notes / objects), so the suburbs and harbours of a big city stay explorable
    if (i >= 0 && hexPx() >= 20 && hit?.kind !== 'poi') {
      const row = metroRowByHx.get(i);
      if (row !== undefined && MCc.hx[MH.ci[row]] === i) { clearTip(); RC.emit('city:select', MCc.id[MH.ci[row]]); return; }
      if (row !== undefined) {
        clearTip(); selectedHex = i; invalidate();
        RC.emit('hex:select', { i, id: hexId(i) });
        if (RC.registerPanel && RC.openPanel) RC.openPanel('hexnotes', { hex: hexId(i) });
        return;
      }
    }
    selectedHex = i === selectedHex ? -1 : i;
    invalidate();
    RC.emit('hex:select', selectedHex >= 0 ? { i: selectedHex, id: hexId(i) } : null);
    if (hit?.kind === 'poi') { tipPinned = true; showTooltipAt(poiTooltip(hit.id), sx + canvasLeft(), sy + canvasTop()); return; }
    if (ptype !== 'mouse' && i >= 0) { tipPinned = true; showTooltipAt(hexTooltip(i), sx + canvasLeft(), sy + canvasTop()); }
    else if (ptype !== 'mouse') { tipPinned = false; showTooltipAt(null); }
  }

  /* ---------- animations ---------- */
  let animTarget = null; // {cx, cy, k} destination of the running animation (shareable URL writes it at once)
  function stopAnim() {
    if (anim) { cancelAnimationFrame(anim); anim = null; animTarget = null; }
    zoomT = null; if (zoomRaf) { cancelAnimationFrame(zoomRaf); zoomRaf = 0; }
  }
  /**
   * Smooth zoom-and-pan path (van Wijk & Nuij 2003, "Smooth and efficient zooming and panning"): in the
   * (centre, view width) space, the path of constant perceived speed zooms out, travels, zooms in.
   * Returns {S, at(s ∈ 0..1) → [x, y, viewWidth]}; S = path length in the paper's units (duration ∝ S).
   * rho < √2 climbs a little less than the paper's optimum (this map is wide and shallow).
   */
  function flightPath(x0, y0, w0, x1, y1, w1, rho = 1.3) {
    const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy), r2 = rho * rho;
    if (d < 1e-6 * Math.max(w0, w1)) { // pure zoom
      const S = Math.log(w1 / w0) / rho;
      return { S: Math.abs(S), at: s => [x0 + dx * s, y0 + dy * s, w0 * Math.exp(rho * S * s)] };
    }
    const bi = (wi, sign) => (w1 * w1 - w0 * w0 + sign * r2 * r2 * d * d) / (2 * wi * r2 * d);
    const ri = b => Math.log(Math.sqrt(b * b + 1) - b);
    const r0 = ri(bi(w0, 1)), r1 = ri(bi(w1, -1)), S = (r1 - r0) / rho;
    const c0 = Math.cosh(r0), s0 = Math.sinh(r0);
    return { S: Math.abs(S), at: s => {
      const u = w0 / (r2 * d) * (c0 * Math.tanh(rho * S * s + r0) - s0);
      return [x0 + u * dx, y0 + u * dy, w0 * c0 / Math.cosh(rho * S * s + r0)];
    } };
  }
  const easeInOut = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  /**
   * Camera animation. Default: straight interpolation (log-zoom) over `ms`. opts.path: cinematic flight along the
   * van Wijk path, duration = max(ms, S × 640 ms) capped at 2.6 s (Roma → Londinium at 34 px ≈ 1.5 s). Reduced motion → jump.
   */
  function animateTo(cx, cy, k, ms = 650, opts = {}) {
    stopAnim(); k = clamp(k, K_MIN, kMaxAt(cx, cy));
    if (reducedMotion()) { setView(cx, cy, k); return; }
    const s = { cx: view.cx, cy: view.cy, k: view.k }, t0 = performance.now();
    animTarget = { cx, cy, k };
    let path = null;
    if (opts.path) {
      path = flightPath(s.cx, s.cy, W / s.k, cx, cy, W / k);
      if (!Number.isFinite(path.S)) path = null;
      else ms = Math.min(2600, Math.max(ms, path.S * 640));
    }
    const step = now => {
      const t = Math.min(1, (now - t0) / ms), e = easeInOut(t);
      if (t >= 1) setView(cx, cy, k);
      else if (path) { const [x, y, w] = path.at(e); setView(x, y, W / w); }
      else {
        const lk = Math.log(s.k) + (Math.log(k) - Math.log(s.k)) * e;
        setView(s.cx + (cx - s.cx) * e, s.cy + (cy - s.cy) * e, Math.exp(lk));
      }
      anim = t < 1 ? requestAnimationFrame(step) : null;
      if (!anim) animTarget = null;
    };
    anim = requestAnimationFrame(step);
  }
  /** World point (x, y) at the centre of the visible area (panels excluded) for a camera centre / scale. */
  function visCenterW(cx = view.cx, cy = view.cy, k = view.k, ins = insets) { return [cx + (ins.left - ins.right) / 2 / k, cy - (ins.top - ins.bottom) / 2 / k]; }
  /** Frames the world box [x0, y0, x1, y1] in the visible area. opts: {pad = 48 px, maxHexPx = 70, animate = true, duration}. */
  function fitWorld(x0, y0, x1, y1, opts = {}) {
    const pad = opts.pad ?? 48;
    const vw = Math.max(120, W - insets.left - insets.right - 2 * pad), vh = Math.max(120, H - insets.top - insets.bottom - 2 * pad);
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    let k = Math.min(vw / Math.max(1, x1 - x0), vh / Math.max(1, y1 - y0));
    k = clamp(k, K_MIN, Math.min(kMaxAt(mx, my), (opts.maxHexPx ?? 70) / SPACING));
    const [ox, oy] = visibleCenterOffset();
    const cx = mx - ox / k, cy = my + oy / k;
    progFlight = true; userMoved = true; clearTip();
    opts.animate === false ? (stopAnim(), setView(cx, cy, k)) : animateTo(cx, cy, k, opts.duration ?? 700, { path: true });
  }
  /**
   * Panels changed the visible area (v7, usaciv onDocksChanged): keep the selection — or else the point that was at
   * the visible centre — at the visible centre, with a 350 ms glide. A running flight is re-aimed instead.
   */
  function recentreForInsets(before) {
    if (anim && animTarget) { // re-aim the flight so its destination lands in the new visible centre
      const t = animTarget, [px, py] = visCenterW(t.cx, t.cy, t.k, before), [ox, oy] = visibleCenterOffset();
      animateTo(px - ox / t.k, py + oy / t.k, t.k, 350, { path: true });
      return;
    }
    let [px, py] = visCenterW(view.cx, view.cy, view.k, before);
    // selection hidden by the new panel (or within 40 px of its edge) → bring the selection itself to the centre
    const sel = selectedCity ? cityPointW(selectedCity) : selectedHex >= 0 ? [WX[selectedHex], WY[selectedHex]] : null;
    if (sel) {
      const [sx, sy] = toScreen(sel[0], sel[1]), m = 40;
      const onScreenBefore = sx >= before.left && sx <= W - before.right && sy >= before.top && sy <= H - before.bottom;
      const hidden = sx < insets.left + m || sx > W - insets.right - m || sy < insets.top + m || sy > H - insets.bottom - m;
      if (onScreenBefore && hidden) [px, py] = sel;
      else if (onScreenBefore) return; // selection stays visible: do not move the map under the user
    }
    const [ox, oy] = visibleCenterOffset();
    const cx = px - ox / view.k, cy = py + oy / view.k;
    if (Math.hypot((cx - view.cx) * view.k, (cy - view.cy) * view.k) < 2) { invalidate(); return; }
    animateTo(cx, cy, view.k, 350);
  }
  function animateZoom(sx, sy, f) {
    const [wx, wy] = toWorld(sx, sy); const k = clamp(view.k * f, K_MIN, kMaxAt(wx, wy));
    animateTo(wx - (sx - W / 2) / k, wy + (sy - H / 2) / k, k, 300);
  }
  function visibleCenterOffset() { return [(insets.left - insets.right) / 2, (insets.top - insets.bottom) / 2]; }
  function fitHome(animate = false) {
    const vw = Math.max(200, W - insets.left - insets.right), vh = Math.max(200, H - insets.top - insets.bottom);
    const k = Math.min(vw / HOME.w, vh / HOME.h) * 0.98;
    const [ox, oy] = visibleCenterOffset();
    const cx = HOME.cx - ox / k, cy = HOME.cy + oy / k;
    animate ? animateTo(cx, cy, k) : setView(cx, cy, k);
  }

  /* ---------- API publique ---------- */
  const api = {
    project, unproject,
    /** Change la lens (clé de lenses.json) ou null pour la vue terrain. N'émet pas d'événement. */
    setLens,
    getLens: () => lens?.key ?? null,
    /** Surligne une liste d'ids de villes (null ou [] = aucun). */
    highlightCities(ids) { highlight = ids && ids.length ? new Set(ids) : null; invalidate(); },
    /** Filtre d'affichage des villes : fn(city) → bool (null = toutes). Les villes exclues sont masquées/estompées. */
    setCityFilter(fn) { cityFilter = fn || null; invalidate(); },
    /** Marque la ville sélectionnée (anneau + aire urbaine illuminée). */
    setSelectedCity(id) { selectedCity = id || null; invalidate(); },
    setSelectedHex(i) { selectedHex = i ?? -1; invalidate(); },
    /** Vole vers lon/lat ; zoom = taille d'un hexagone en pixels écran (défaut : conservé). */
    flyTo(lon, lat, zoom, opts = {}) {
      progFlight = true;
      userMoved = true;
      clearTip();
      const [x, y] = project(lon, lat);
      const k = zoom ? zoom / SPACING : view.k;
      const [ox, oy] = visibleCenterOffset();
      // opts.dy: put the target this many px ABOVE the visible centre (story / tour cards cover the lower part of the map)
      const dy = opts.dy === 'card' ? clamp(H * 0.2, 60, 190) : (+opts.dy || 0);
      const cx = x - ox / k, cy = y + (oy - dy) / k;
      // v7: cinematic van Wijk flight (duration ∝ path length, opts.duration = minimum); opts.path === false = straight glide
      opts.animate === false ? (stopAnim(), setView(cx, cy, k)) : animateTo(cx, cy, k, opts.duration ?? 700, { path: opts.path !== false });
    },
    // owners and co-cities fly to the drawing's anchor (hex centre / satellite slot), not to the raw coordinates (SPEC §8.5)
    flyToCity(id, zoom = 34) { const c = RC.data.cityById?.get(id); if (!c) return; const p = cityPointW(id); if (p) { const [lon, lat] = unproject(p[0], p[1]); api.flyTo(lon, lat, Math.max(zoom, hexPx())); } else api.flyTo(c.lon, c.lat, Math.max(zoom, hexPx())); },
    /** Clears the map tooltip (pinned or not); hover is re-run at the pointer once the view settles. */
    clearTip() { clearTip(); scheduleRehover(); },
    /** Pans by a fraction of the visible map (fx, fy in −1…1; +x east, +y north), animated. */
    panBy(fx, fy, ms = 180) { userMoved = true; const s = Math.min(W, H) / view.k; animateTo(view.cx + fx * s, view.cy + fy * s, view.k, ms); },
    /** True while a camera animation (flyTo, zoom buttons) runs. */
    isAnimating: () => !!(anim || zoomT),
    /* ---- v7 interaction (camera / input / province overlay hooks; see API.md § v7) ---- */
    /** Destination of the running flight as {lon, lat, hexPx} of the visible centre (null when idle). */
    flightTarget() { if (!animTarget) return null; const t = animTarget, [x, y] = visCenterW(t.cx, t.cy, t.k); const [lon, lat] = unproject(x, y); return { lon, lat, hexPx: t.k * SPACING }; },
    /** Frames a lon/lat box (LAEA: corners and edge midpoints are projected). opts: {pad, maxHexPx, animate, duration}. */
    fitBounds(lon0, lat0, lon1, lat1, opts = {}) {
      let b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const lo of [lon0, (lon0 + lon1) / 2, lon1]) for (const la of [lat0, (lat0 + lat1) / 2, lat1]) { const [x, y] = project(lo, la); b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; }
      fitWorld(b[0], b[1], b[2], b[3], opts);
    },
    /** Frames a world box [x0, y0, x1, y1] (metres of the grid projection). */
    fitWorld,
    /** Continuous keyboard pan: velocity in screen px/s (+x east, +y north); (0, 0) stops. */
    setPanVelocity(vx, vy) {
      if (vx || vy) { progFlight = false; userMoved = true; stopAnim(); }
      panVel.x = vx || 0; panVel.y = vy || 0;
      if ((panVel.x || panVel.y) && !panRaf) { panLast = performance.now(); panRaf = requestAnimationFrame(panStep); }
    },
    /** Eased zoom by factor f around the visible centre (or a screen point sx, sy): keys, buttons. */
    zoomBy(f, sx, sy) { const [ox, oy] = visibleCenterOffset(); zoomSmooth(sx ?? W / 2 + ox, sy ?? H / 2 + oy, f); },
    /** True when the user asked the OS for reduced motion (flights jump, zoom is immediate). */
    reducedMotion,
    /** Province shapes (borders.js geometry, world metres): [{p, id (DARE id), name, color, path: Path2D, bb:[x0,y0,x1,y1]}]. */
    provinceShapes: () => PROV.list.map(o => ({ p: o.p, id: dict.province_id?.[o.p] || o.name, name: o.name, color: o.color, path: o.path, bb: o.bb })),
    /** Province index (hexes.dicts.province) owning hex i (Empire land, gaps given to a neighbour), or −1. */
    provinceOfHex: i => (i >= 0 && i < N ? PROV.own[i] : -1),
    /**
     * In-period picture of a place: renders the map centred on lon/lat at hexPx (synchronously, a few passes so the
     * tiles of that zoom exist), copies a w × h (CSS px) crop into a new canvas, then restores the view. No event is emitted.
     */
    snapshot(lon, lat, zoom = 120, w = 360, h = 200, passes = 4) {
      if (!W || !H) return null;
      const save = { cx: view.cx, cy: view.cy, k: view.k };
      const out = document.createElement('canvas');
      w = Math.min(w, W); h = Math.min(h, H);
      out.width = Math.round(w * dpr); out.height = Math.round(h * dpr);
      try {
        const [x, y] = project(lon, lat);
        view.cx = x; view.cy = y; view.k = clamp(zoom / SPACING, K_MIN, kMaxAt(x, y));
        try { lastTileK = view.k; lastKChange = 0; } catch { /* tile scheduler internals renamed: fallback tiles only */ }
        for (let p = 0; p < passes; p++) { staticDirty = true; frame(); }
        out.getContext('2d').drawImage(canvas, Math.round((W - w) / 2 * dpr), Math.round((H - h) / 2 * dpr), out.width, out.height, 0, 0, out.width, out.height);
      } catch (e) { console.warn('[map] snapshot', e); }
      finally {
        view.cx = save.cx; view.cy = save.cy; view.k = save.k;
        try { lastTileK = view.k; } catch { /* ignored */ }
        staticDirty = true; frame();
      }
      return out;
    },
    /** World-to-lon/lat of the visible centre and the current hexPx (for shareable URLs). */
    centerLonLat() { const [ox, oy] = visibleCenterOffset(); const [lon, lat] = unproject(view.cx + ox / view.k, view.cy - oy / view.k); return { lon, lat, hexPx: hexPx() }; },
    home: () => fitHome(true),
    zoomIn: () => api.zoomBy(1.6),
    zoomOut: () => api.zoomBy(1 / 1.6),
    /** Index d'hexagone (hexes.json) sous le point écran (px relatifs au conteneur), ou −1. */
    hexAt,
    /** Index d'hexagone d'après hex_id « q_r » (ou −1). */
    hexIndex(id) { const [q, r] = String(id).split('_').map(Number); const i = index.get(keyOf(q, r)); return i === undefined ? -1 : i; },
    /** Objet cliquable sous le point écran : {kind:'city'|'wonder'|'unit'|'poi'|'building'|…, id, obj} ou null. */
    hitAt,
    toScreen, toWorld,
    lonLatToScreen: (lon, lat) => { const [x, y] = project(lon, lat); return toScreen(x, y); },
    /** Infos de vue : {cx, cy, k, hexPx, width, height, zoomLevel, toScreen, lonLatToScreen}. */
    viewInfo: () => ({ cx: view.cx, cy: view.cy, k: view.k, hexPx: hexPx(), zoomLevel: zoomLevelOf(hexPx()), width: W, height: H, toScreen, lonLatToScreen: api.lonLatToScreen }),
    /** Niveau de détail courant : 'empire' (< 10 px), 'region' (10–40), 'local' (≥ 40). */
    zoomLevel: () => zoomLevelOf(hexPx()),
    setInsets(o) {
      const before = { ...insets }; Object.assign(insets, o);
      const changed = ['left', 'right', 'top', 'bottom'].some(s => (before[s] || 0) !== (insets[s] || 0));
      if (!userMoved && W > 50) fitHome(changed && !reducedMotion());
      else if (changed && W > 50) recentreForInsets(before);
      else invalidate();
    },
    /** Surcouche en px CSS écran (z = 48 : après tuiles et grappes urbaines, avant icônes/villes) : fn(ctx, viewInfo). */
    addOverlay(id, fn) { overlays.set(id, fn); invalidate(); },
    removeOverlay(id) { overlays.delete(id); invalidate(); },
    /**
     * Couche dessinée à chaque image : {id, z = 80, draw(ctx, view)}. ctx en px CSS écran.
     * view = {scale, k, pxPerHex, zoomLevel, width, height, dpr, worldToScreen, lonLatToScreen, hexCenter(i), hexWorld(i),
     *         visibleHexes(margin=1), addHit(h), collides(box), reserve(box), isCityDimmed(id), cityArea(id), clusterDrawn(id),
     *         detail, lens, state, requestRender()}. Voir API.md § Couches.
     */
    addLayer(layer) { if (!layer?.id || typeof layer.draw !== 'function') throw new Error('addLayer: {id, z, draw} required'); layers.set(layer.id, { z: 80, ...layer }); invalidate(); return () => api.removeLayer(layer.id); },
    removeLayer(id) { layers.delete(id); invalidate(); },
    /** Active / désactive une couche intégrée : 'area','clusters','poi','wonders','units','cities','vias','poiLabels','note',
     *  'provinceLabels', 'cityLabels' (étiquettes / bannières de villes seules : points et cibles conservés), 'decor' (décor des tuiles). */
    setLayerVisible(id, on) { on ? builtinOff.delete(id) : builtinOff.add(id); invalidate(); },
    layerIds: () => [...BUILTIN.map(l => l.id), 'provinceLabels', 'cityLabels', 'decor', ...layers.keys()],
    /** Redemande un rendu (statique + dynamique). */
    render: () => invalidate(),
    requestRender: () => invalidate(),
    /** Hexagones (indices) de l'aire urbaine d'une ville (metro.json), ou [] tant que non chargé / sans aire. */
    cityArea(id) { if (!MH) return []; return areaPaths(ownerOf(id))?.hexes || []; },
    /** Indices poi.json d'un hexagone (triés par tier). */
    hexPois: i => poiByHex.get(i) || [],
    /** Données de détail chargées (null tant que non chargées) : {hexdecor, metro, roadsMain, poi}. Événement 'map:detail'. */
    get detail() { return DT; },
    /** Statistiques de rendu : {p50, p90, max} des images composées et des tuiles (ms). */
    perf() {
      const st = a => { const s = [...a].sort((x, y) => x - y); const q = p => s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2) : null; return { n: s.length, p50: q(.5), p90: q(.9), max: q(1) }; };
      return { frames: st(perf.frames), tiles: st(perf.tiles), cachedTiles: tiles.size,
        townTiles: { entries: tileCache.size, mp: +((cacheDev[0] + cacheDev[1]) / 1e6).toFixed(2), mpTiles: +(cacheDev[0] / 1e6).toFixed(2), mpMinis: +(cacheDev[1] / 1e6).toFixed(2), paintMs: st(paintLog) } };
    },
    resetPerf() { perf.frames.length = 0; perf.tiles.length = 0; paintLog.length = 0; },
    /** Rendu synchrone immédiat (tests de performance, captures) ; renvoie sa durée en ms. */
    renderNow() { staticDirty = true; const t0 = performance.now(); frame(); return performance.now() - t0; },
    resize,
    canvas,
    hexTooltipHTML: hexTooltip,
    poiTooltipHTML: i => (PO ? poiTooltip(i) : ''),
    /** Adds a section to the hex ('hex', fn(i, 'q_r')) or object ('poi', fn(poiIndex, source_ref)) tooltips → remover. */
    addTooltipExtra(kind, fn) { tipExtras[kind]?.push(fn); return () => { const a = tipExtras[kind]; const k = a ? a.indexOf(fn) : -1; if (k >= 0) a.splice(k, 1); }; },
    cityTooltipHTML: cityTooltip,
    get view() { return { ...view }; },
    /** Drawing of a city (its owner for a co-city): {id, hx, draw, arch, label, cls, extent, upm?, features:[{id, name, prim,
     *  status, pos_status, placement}], suburbs, landmarks, fidelity} (API.md § Zoom levels & city drawing), or null. */
    townInfo(id) {
      const T = townById.get(id) || townById.get(ownerOf(id)); if (!T) return null;
      const r = T.rec;
      return { id: T.id, hx: T.hx, hex: hexId(T.hx), draw: r.draw, arch: r.arch ?? null, label: r.label ?? null, cls: r.cls ?? null, extent: r.extent ?? null,
        upm: r.sp?.upm ?? r.upm ?? null, features: (r.features || []).map(f => ({ id: f.id, name: f.name, prim: f.prim, status: f.status, pos_status: f.pos_status, placement: f.placement })),
        suburbs: suburbs.filter(s2 => s2.owner === T.id).map(s2 => s2.hx), landmarks: landmarks.filter(l => l.owner === T.id).map(l => l.hx),
        satellite: satSlot.has(T.id), placeholder: !!T.placeholder, rome: T.id === ROME_ID ? { ready: romeReady, hexes: flowerList.slice() } : null,
        fidelity: r.fidelity || (T.placeholder ? 'Placeholder cluster (modeled), centred in hex.' : null) };
    },
    /** hexcities.json record (CityRec) of an owner city, or of the owner of a co-city; null before the data loads. */
    hexCity(id) { return (townById.get(id) || townById.get(cityOwner.get(id)))?.rec || null; },
    /** Owner id of a city (itself for an owner; the owner whose hex / metro area it shares otherwise). */
    townOwner(id) { return townById.has(id) ? id : cityOwner.get(id) || null; },
    /** Ids of every town drawn as its own tile (hexcities owners, satellites included); [] before the data loads. */
    townIds: () => towns.map(T => T.id),
    /** World [x, y] where a city is drawn (hex centre, satellite slot, owner's point for a co-city). */
    cityPoint: id => cityPointW(id),
    /** Zoom ceiling at a world point (k): 0.056 (hexPx 1400) within 1.7 spacings of Rome (the flower), else 0.0095 (hexPx 237). */
    kMaxAt: (x, y) => kMaxAt(x ?? view.cx, y ?? view.cy),
    /** True once hexcities.json + js/hexcity.js / js/rome.js are resolved (towns drawn); {hexcity, rome, data, rome117}. */
    /** v7 rivers (read-only, debugging / QA): the water.js module (riverNear, lakeAt, lakeForCell, riverPrep, ...). */
    get water() { return WATERM; },
    townStatus: () => ({ settled: townsSettled, hexcity: !!HC, rome: romeReady, data: !!HCD, rome117: !!R117, towns: towns.length, suburbs: suburbs.length, landmarks: landmarks.length }),
  };

  new ResizeObserver(() => resize()).observe(container);
  resize();
  if (userMoved === false) fitHome(false);
  if (document.fonts?.ready) document.fonts.ready.then(() => invalidate());
  return api;
}
