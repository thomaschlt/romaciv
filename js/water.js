// ROMACIV — water, coast and the land outside the hex grid (map backdrop).
//
// 1. BACKDROP (under the hex terrain): a raster from ETOPO 2022 (data/sea.png, pipeline/build_sea.py, 5 km/px in the
//    grid projection) painted as two canvases: SEA (colour by depth: turquoise shelf -> navy abyss, smooth) and LAND
//    OUTSIDE THE GRID (elevation ramp + hillshade; muted afterwards by map.js's "outside veil", together with the
//    zone-2 hexes, like usaciv's Canada & Mexico). The split between the two follows the SMOOTHED hex coastline
//    (below), never the raster pixels. Cells outside the ETOPO extract: land/sea from Natural Earth (build_sea.py),
//    sea painted deep ocean with a 40 px fade from the known bathymetry (no nearest-copy streaks, no 12 W seam).
// 2. HEX-STEPPED COASTLINE (v7, usaciv Civ-board look): every land/sea hex edge (grid hexes by terrain; cells beyond
//    the grid classified from the raster at the cell centre) is chained into closed loops (land on the left) through
//    the hex CORNERS, unsmoothed, so the coast follows the cell edges. Even-odd fill of the loops = land region. Lakes:
//    grid lake hexes plus the cells covered >= 4/7 by a hydro.json lake polygon (hexified, see applyLakes) are lake
//    cells, stepped the same way; smaller lakes keep their real outline (drawn as a feature inside the cell).
// 3. SHORE PASS (after the land hexes and their decor, before rivers): sea repaint clipped to the water region +
//    world-anchored ocean texture (mottle, wave marks), the SHELF band (sea cells touching land, one cell wide, hex-
//    stepped, lighter) with a soft glow along its edge with the open sea, foam / waterline along the stepped coast,
//    surf lines, wave crests and glints by zoom; a thin sand line on the land side; lakes likewise. Depth shading beyond
//    the shelf = the ETOPO raster.
// Zoom thresholds use hexPx (centre-to-centre on-screen hex size) = √3 · Rpx (usaciv measures the hex radius Rpx).
// Style values follow the usaciv study (descriptive spec, reimplemented, no code copied).

const SQ3 = Math.sqrt(3);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------- colours ---------- */
function parseCol(s) {
  if (Array.isArray(s)) return s;
  s = String(s).trim();
  if (s[0] === '#') {
    const h = s.length === 4 ? s.slice(1).split('').map(x => x + x).join('') : s.slice(1, 7);
    const n = parseInt(h, 16); return [n >> 16, (n >> 8) & 255, n & 255];
  }
  const m = s.match(/[\d.]+/g); return m ? [+m[0], +m[1], +m[2]] : [128, 128, 128];
}
const mixC = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const shadeC = (c, f) => f < 0 ? c.map(v => v * (1 + f)) : c.map(v => v + (255 - v) * f);
const desatC = (c, f) => { const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return c.map(v => lerp(v, l, f)); };
const css = c => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const SLATE = [70, 82, 96];
/** Land outside the Empire (barbaricum, beyond the grid): desaturated, darkened, slate-tinted (usaciv-like). */
function outsideRGB(c) { return mixC(shadeC(desatC(c, 0.55), -0.24), SLATE, 0.22); }
export function outsideColor(col) { return css(outsideRGB(parseCol(col))); }

// sea colour by depth (m); usaciv: shelf #2d6d97, ocean mix(#1b4266, #0d2a47, depth/4000)
const SEA_RAMP = [[0, [70, 146, 172]], [40, [56, 128, 162]], [120, [45, 109, 151]], [250, [37, 92, 132]],
  [700, [30, 75, 114]], [1500, [27, 66, 102]], [2800, [19, 52, 86]], [5000, [13, 42, 71]]];
function seaRGB(d) {
  for (let k = 1; k < SEA_RAMP.length; k++) {
    if (d <= SEA_RAMP[k][0]) { const [d0, c0] = SEA_RAMP[k - 1], [d1, c1] = SEA_RAMP[k]; return mixC(c0, c1, (d - d0) / (d1 - d0)); }
  }
  return SEA_RAMP[SEA_RAMP.length - 1][1];
}
// land elevation ramp (no land-cover data beyond the grid)
const LAND_RAMP = [[0, [93, 138, 57]], [250, [124, 151, 68]], [700, [163, 156, 88]], [1400, [176, 147, 102]],
  [2200, [154, 128, 104]], [3000, [140, 128, 120]], [3800, [216, 221, 224]]];
function landRGB(e) {
  if (e <= 0) return LAND_RAMP[0][1];
  for (let k = 1; k < LAND_RAMP.length; k++) {
    if (e <= LAND_RAMP[k][0]) { const [e0, c0] = LAND_RAMP[k - 1], [e1, c1] = LAND_RAMP[k]; return mixC(c0, c1, (e - e0) / (e1 - e0)); }
  }
  return LAND_RAMP[LAND_RAMP.length - 1][1];
}
const DESERT = [200, 172, 120], STEPPE = [168, 158, 104];
const MIST = [24, 48, 74];
const LAKE = 'rgb(64,146,202)';
/** v7 rivers: ONE river palette for every module that draws a river (water.js ribbons, map.js fallback chains,
 *  rome.js model Tiber, hexcity.js town rivers): fill, bank (casing) and centre highlight. */
export const RIVER = { fill: '#5fa6d6', fillLow: '#4a95cc', bank: 'rgb(28,58,84)', hi: 'rgb(200,232,250)', edgeTown: '#3d6f92' };

/* ---------- geometry helpers ---------- */
/** Sutherland–Hodgman: closed polygon (flat xy) ∩ axis-aligned rect → flat xy (may be empty). */
function clipRect(xy, x0, y0, x1, y1) {
  let p = xy;
  const pass = (inside, cut) => {
    const n = p.length / 2; if (!n) return;
    const o = [];
    let px = p[2 * n - 2], py = p[2 * n - 1], pin = inside(px, py);
    for (let k = 0; k < n; k++) {
      const x = p[2 * k], y = p[2 * k + 1], cin = inside(x, y);
      if (cin) { if (!pin) o.push(...cut(px, py, x, y)); o.push(x, y); }
      else if (pin) o.push(...cut(px, py, x, y));
      px = x; py = y; pin = cin;
    }
    p = o;
  };
  pass((x) => x >= x0, (ax, ay, bx, by) => [x0, ay + (by - ay) * (x0 - ax) / (bx - ax)]);
  pass((x) => x <= x1, (ax, ay, bx, by) => [x1, ay + (by - ay) * (x1 - ax) / (bx - ax)]);
  pass((x, y) => y >= y0, (ax, ay, bx, by) => [ax + (bx - ax) * (y0 - ay) / (by - ay), y0]);
  pass((x, y) => y <= y1, (ax, ay, bx, by) => [ax + (bx - ax) * (y1 - ay) / (by - ay), y1]);
  return p;
}
function addPoly(path, xy) {
  const n = xy.length / 2; if (n < 3) return;
  path.moveTo(xy[0], xy[1]);
  for (let k = 1; k < n; k++) path.lineTo(xy[2 * k], xy[2 * k + 1]);
  path.closePath();
}
/** deterministic hash → [0,1) */
function h01(a, b) { let t = Math.imul(a ^ Math.imul(b, 0x9E3779B1), 0x85EBCA6B) ^ 0x2545F491; t ^= t >>> 15; t = Math.imul(t, 0x2C1B3C6D); t ^= t >>> 12; t = Math.imul(t, 0x297A2D39); t ^= t >>> 15; return (t >>> 0) / 4294967296; }
function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ---------- ocean texture tiles (device pixels; drawn screen-sized, world-anchored) ---------- */
function makeTile(size, draw) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d');
  // draw each mark at the 9 wrapped offsets → seamless
  draw((fn) => { for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { g.save(); g.translate(ox, oy); fn(g); g.restore(); } });
  return cv;
}
function mottleTile(dpr) {
  const S = Math.round(211 * dpr), r = mulberry(4242);
  return makeTile(S, rep => {
    for (let k = 0; k < 14; k++) {
      const x = r() * S, y = r() * S, rad = (26 + r() * 46) * dpr, a = 0.025 + r() * 0.03, light = r() < 0.55;
      rep(g => {
        const gr = g.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, light ? `rgba(120,190,230,${a})` : `rgba(0,10,25,${a * 1.4})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      });
    }
  });
}
function waveTile(dpr) {
  const S = Math.round(128 * dpr), r = mulberry(1717);
  return makeTile(S, rep => {
    for (let k = 0; k < 15; k++) {
      const x = r() * S, y = r() * S, L = (6 + r() * 9) * dpr, a = 0.07 + r() * 0.09, kind = (r() * 3) | 0;
      const mark = (g, dy) => {
        g.beginPath();
        if (kind === 0) { g.moveTo(x - L / 2, y + dy); g.quadraticCurveTo(x, y + dy - L * 0.32, x + L / 2, y + dy); }
        else if (kind === 1) { g.moveTo(x - L / 2, y + dy); g.quadraticCurveTo(x - L / 4, y + dy - L * 0.3, x, y + dy); g.quadraticCurveTo(x + L / 4, y + dy - L * 0.3, x + L / 2, y + dy); }
        else { g.moveTo(x - L / 2, y + dy); g.quadraticCurveTo(x, y + dy - L * 0.3, x + L / 2, y + dy); g.moveTo(x - L * 0.3, y + dy + 2.4 * dpr); g.quadraticCurveTo(x + L * 0.05, y + dy + 2.4 * dpr - L * 0.22, x + L * 0.4, y + dy + 2.4 * dpr); }
        g.stroke();
      };
      rep(g => {
        g.lineCap = 'round';
        g.strokeStyle = `rgba(4,22,40,${a * 0.9})`; g.lineWidth = 1.2 * dpr; mark(g, 1.1 * dpr);
        g.strokeStyle = `rgba(196,230,252,${a})`; g.lineWidth = 1 * dpr; mark(g, 0);
      });
    }
  });
}

/**
 * o: { N, WX, WY, R, Q, Rr (axial q/r columns), index (Map keyOf→i), keyOf, NB, CORN, EDGE,
 *      kind(i) → 'land' | 'sea' | 'lake', baseColOf(i) → css colour of a land hex, onReady() }
 */
export function createWater(o) {
  const { N, WX, WY, R, Q, Rr, index, keyOf, NB, CORN, EDGE, kind, baseColOf, onReady } = o;
  const S = R * SQ3;
  const W = { ready: false, meta: null, seaCv: null, landCv: null, loops: [], lakeLoops: [], lobeBins: null, crestBins: null, shelfBins: null, tex: null, lakeHex: new Set() };
  const BIN = 400000;

  /* ---------- raster → canvases ---------- */
  function buildCanvases(meta, px) {
    const { w, h } = meta, res = meta.res ?? meta.res_m, n = w * h;
    const sea = new Uint8ClampedArray(n * 4), land = new Uint8ClampedArray(n * 4);
    // B channel (pipeline/build_sea.py): 0 = ETOPO cell; outside the ETOPO extract 255 = sea, 128 = land (Natural Earth)
    const isSea = new Uint8Array(n), known = new Uint8Array(n).fill(1), elev = new Float32Array(n);
    const etopo = new Uint8Array(n), unkSea = new Uint8Array(n);
    for (let p = 0; p < n; p++) {
      const rv = px[4 * p], gv = px[4 * p + 1], bv = px[4 * p + 2];
      if (bv === 0) { etopo[p] = 1; isSea[p] = rv > 0 ? 1 : 0; elev[p] = gv * 16; }
      else if (bv === 255) { isSea[p] = 1; unkSea[p] = 1; }
      else isSea[p] = 0; // land outside the extract: elevation from the nearest ETOPO land cell, faded (below)
    }
    // nearest-source propagation (two-pass chamfer on indices)
    const d2 = (p, q) => { const ax = p % w, ay = (p / w) | 0, bx = q % w, by = (q / w) | 0; return (ax - bx) ** 2 + (ay - by) ** 2; };
    const nearest = (src) => {
      const near = new Int32Array(n).fill(-1);
      for (let p = 0; p < n; p++) if (src[p]) near[p] = p;
      const relax = (p, q) => { const s = near[q]; if (s < 0) return; if (near[p] < 0 || d2(p, s) < d2(p, near[p])) near[p] = s; };
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * w + x; if (x) relax(p, p - 1); if (y) { relax(p, p - w); if (x) relax(p, p - w - 1); if (x < w - 1) relax(p, p - w + 1); } }
      for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const p = y * w + x; if (x < w - 1) relax(p, p + 1); if (y < h - 1) { relax(p, p + w); if (x < w - 1) relax(p, p + w + 1); if (x) relax(p, p + w - 1); } }
      return near;
    };
    // Cells outside the ETOPO extract are NOT nearest-copied any more (that drew diagonal streaks along the Voronoi
    // rays and a hard edge at 12 W): sea there is deep ocean (seaRGB 4000 m) and the known sea fades into it over
    // SEAM px (distance to the unknown area); land there takes the nearest ETOPO land elevation faded to a plain 300 m.
    const SEAM = 40, DEEP = seaRGB(4000);
    const etLand = new Uint8Array(n); for (let p = 0; p < n; p++) etLand[p] = etopo[p] && !isSea[p];
    const nEL = nearest(etLand), nUS = nearest(unkSea);
    for (let p = 0; p < n; p++) if (!etopo[p] && !isSea[p]) { const k = nEL[p]; elev[p] = k >= 0 ? lerp(elev[k], 300, smooth(0, SEAM, Math.sqrt(d2(p, k)))) : 300; }
    const seaSrc = new Uint8Array(n), landSrc = new Uint8Array(n);
    for (let p = 0; p < n; p++) { seaSrc[p] = isSea[p]; landSrc[p] = !isSea[p]; }
    const nSea = nearest(seaSrc), nLand = nearest(landSrc);
    const seaCol = new Float32Array(n * 3), landCol = new Float32Array(n * 3);
    for (let p = 0; p < n; p++) {
      if (seaSrc[p]) {
        let c;
        if (unkSea[p]) c = DEEP;
        else {
          c = seaRGB(5000 * ((px[4 * p] - 1) / 254) ** 2);
          const k = nUS[p]; if (k >= 0) { const f = 1 - smooth(0, SEAM, Math.sqrt(d2(p, k))); if (f > 0) c = mixC(c, DEEP, f); }
        }
        seaCol[3 * p] = c[0]; seaCol[3 * p + 1] = c[1]; seaCol[3 * p + 2] = c[2];
      }
      if (landSrc[p]) {
        const x = p % w, y = (p / w) | 0, e = elev[p];
        let c = landRGB(e);
        // aridity from approximate latitude (LAEA centred on 40°N; ~111 km per degree)
        const wy = meta.y1 - (y + 0.5) * res, wx = meta.x0 + (x + 0.5) * res, lat = 40 + wy / 111320;
        const arid = smooth(34, 29, lat) * (1 - smooth(800, 2200, e)) + 0.45 * smooth(36, 33, lat) * smooth(500, 2600, wx);
        if (arid > 0) c = mixC(c, e > 600 ? STEPPE : DESERT, clamp(arid, 0, 0.9));
        // hillshade (light from the north-west)
        const q = (dx, dy) => { const xx = clamp(x + dx, 0, w - 1), yy = clamp(y + dy, 0, h - 1), pp = yy * w + xx; return landSrc[pp] ? elev[pp] : e; };
        const slope = ((q(1, 1) - q(-1, -1)) + 0.5 * (q(1, 0) - q(-1, 0)) + 0.5 * (q(0, 1) - q(0, -1))) / (res * 2.2);
        c = shadeC(c, clamp(-slope * 14, -0.3, 0.22));
        // (muted later by map.js's outside veil, together with the zone-2 hexes, so both match exactly)
        landCol[3 * p] = c[0]; landCol[3 * p + 1] = c[1]; landCol[3 * p + 2] = c[2];
      }
    }
    for (let p = 0; p < n; p++) {
      const s = nSea[p], l = nLand[p];
      const a = s >= 0 ? [seaCol[3 * s], seaCol[3 * s + 1], seaCol[3 * s + 2]] : DEEP;
      const b = l >= 0 ? [landCol[3 * l], landCol[3 * l + 1], landCol[3 * l + 2]] : LAND_RAMP[1][1];
      sea[4 * p] = a[0]; sea[4 * p + 1] = a[1]; sea[4 * p + 2] = a[2]; sea[4 * p + 3] = 255;
      land[4 * p] = b[0]; land[4 * p + 1] = b[1]; land[4 * p + 2] = b[2]; land[4 * p + 3] = 255;
    }
    const toCanvas = (data, blur) => {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
      if (!blur) return cv;
      const out = document.createElement('canvas'); out.width = w; out.height = h;
      const g = out.getContext('2d'); g.drawImage(cv, 0, 0);
      if ('filter' in g) { g.filter = `blur(${blur}px)`; g.drawImage(cv, 0, 0); g.filter = 'none'; }
      return out;
    };
    W.seaCv = toCanvas(sea, 1.2); W.landCv = toCanvas(land, 0);
    return { isSea, known };
  }

  /* ---------- cells (grid + surrounding domain) and smoothed loops ---------- */
  function buildLoops(meta, ras) {
    let qmin = Infinity, qmax = -Infinity, rmin = Infinity, rmax = -Infinity, xmin = Infinity, xmax = -Infinity;
    for (let i = 0; i < N; i++) { qmin = Math.min(qmin, Q[i]); qmax = Math.max(qmax, Q[i]); rmin = Math.min(rmin, Rr[i]); rmax = Math.max(rmax, Rr[i]); xmin = Math.min(xmin, WX[i]); xmax = Math.max(xmax, WX[i]); }
    const M = 56; // cells of margin around the grid (~1 400 km)
    const r0 = rmin - M, r1 = rmax + M;
    const q0 = Math.floor((xmin - M * S) / S - r1 / 2) - 1, q1 = Math.ceil((xmax + M * S) / S - r0 / 2) + 1;
    const QW = q1 - q0 + 1, RH = r1 - r0 + 1;
    // class: 0 sea, 1 land, 2 lake, 3 unknown/out (virtual water)
    const cls = new Uint8Array(QW * RH).fill(3), gi = new Int32Array(QW * RH).fill(-1);
    const xL = xmin - M * S, xR = xmax + M * S;
    // v7: the grid holds every land hex of its extent (+ the coastal sea hexes), so a non-grid cell INSIDE the grid's
    // footprint (between the westmost and eastmost grid hex of its row) is sea, whatever the 5 km raster says at its
    // centre (otherwise tiny islets became lone muted land hexes in open sea)
    // (only below the grid's northern limit, 58° N on the central meridian: rows above it may cross land beyond the grid)
    const rowMin = new Map(), rowMax = new Map(), Y58 = PJ(15, 57.8)[1];
    for (let i = 0; i < N; i++) { const r = Rr[i], q = Q[i]; if (!(rowMin.get(r) <= q)) rowMin.set(r, q); if (!(rowMax.get(r) >= q)) rowMax.set(r, q); }
    const { w, h } = meta, res = meta.res ?? meta.res_m;
    for (let r = r0; r <= r1; r++) for (let q = q0; q <= q1; q++) {
      const c = (r - r0) * QW + (q - q0), x = S * (q + r / 2), y = 1.5 * R * r;
      const i = index.get(keyOf(q, r));
      if (i !== undefined) { gi[c] = i; const k = kind(i); cls[c] = k === 'land' ? 1 : k === 'lake' ? 2 : 0; continue; }
      if (x < xL || x > xR) continue;
      const px = Math.floor((x - meta.x0) / res), py = Math.floor((meta.y1 - y) / res);
      if (y < Y58 && rowMin.has(r) && q > rowMin.get(r) && q < rowMax.get(r)) {
        // v7 polish: ...unless the raster shows a real landmass there (cell centre + >= 5 of its 6 neighbour centres
        // on land): the grid stops at ~27° N in the Western Desert, whose cells must stay "outside land", not sea
        let landN = 0;
        const rasLand = (xx, yy) => { const ax = Math.floor((xx - meta.x0) / res), ay = Math.floor((meta.y1 - yy) / res); if (ax < 0 || ay < 0 || ax >= w || ay >= h) return false; const pp = ay * w + ax; return ras.known[pp] && !ras.isSea[pp]; };
        if (rasLand(x, y)) for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k; if (rasLand(x + S * Math.cos(a), y + S * Math.sin(a))) landN++; }
        if (landN < 5) { cls[(r - r0) * QW + (q - q0)] = 0; continue; }
      }
      if (px < 0 || py < 0 || px >= w || py >= h) continue;
      const p = py * w + px;
      cls[c] = !ras.known[p] ? 3 : ras.isSea[p] ? 0 : 1;
    }
    const cellAt = (q, r) => (q < q0 || q > q1 || r < r0 || r > r1) ? -1 : (r - r0) * QW + (q - q0);
    W.cellAt = cellAt; W.cls = cls; W.q0 = q0; W.r0 = r0; W.QW = QW; W.RH = RH;
    const corner = (q, r, k) => [S * (q + r / 2) + R * CORN[k][0], 1.5 * R * r + R * CORN[k][1]];
    const vk = (x, y) => Math.round(x / (R * 0.05)) * 1e6 + Math.round(y / (R * 0.05));
    /** loops of the boundary of the cell set `inSet` (set on the left), virtual if the outside cell is unknown */
    const trace = (inSet, virt) => {
      const E = []; // [ax, ay, bx, by, virtual]
      const byStart = new Map();
      for (let r = r0; r <= r1; r++) for (let q = q0; q <= q1; q++) {
        const c = (r - r0) * QW + (q - q0);
        if (!inSet(cls[c])) continue;
        for (let d = 0; d < 6; d++) {
          const nc = cellAt(q + NB[d][0], r + NB[d][1]), ncl = nc < 0 ? 3 : cls[nc];
          if (inSet(ncl)) continue;
          const [ax, ay] = corner(q, r, EDGE[d][0]), [bx, by] = corner(q, r, EDGE[d][1]);
          byStart.set(vk(ax, ay), E.length);
          E.push([ax, ay, bx, by, virt(ncl) ? 1 : 0]);
        }
      }
      const used = new Uint8Array(E.length), loops = [];
      for (let s = 0; s < E.length; s++) {
        if (used[s]) continue;
        const xy = [], v = [];
        let e = s;
        while (e !== undefined && !used[e]) {
          used[e] = 1; const [ax, ay, bx, by, vv] = E[e];
          xy.push(ax, ay); v.push(vv); // hex corner = start of the edge: the loop follows the cell edges (stepped)
          e = byStart.get(vk(bx, by));
        }
        if (v.length < 3) continue;
        // v7: no relaxation / Chaikin any more — the coast is the hex staircase itself (usaciv Civ-board look)
        const L = new Float64Array(xy), V = new Float32Array(v);
        const bb = [Infinity, Infinity, -Infinity, -Infinity];
        for (let k = 0; k < xy.length; k += 2) { bb[0] = Math.min(bb[0], xy[k]); bb[1] = Math.min(bb[1], xy[k + 1]); bb[2] = Math.max(bb[2], xy[k]); bb[3] = Math.max(bb[3], xy[k + 1]); }
        loops.push({ L1: L, V1: V, L3: L, V3: V, bb, allVirtual: v.every(x => x) });
      }
      return loops;
    };
    W.gi = gi; W.r1 = r1; W.q1 = q1;
    // (re)trace: called now and again when hydro.json lakes have been hexified (applyLakes)
    W.retrace = () => {
      W.loops = trace(c => c === 1 || c === 2, c => c === 3);       // land (lakes count as land) on the left
      W.lakeLoops = trace(c => c === 2, () => false);               // lake on the left
      // distance (in cells) of sea cells from land (BFS over the domain, capped at 3): 1 = shelf band, ≥ 2 = crests
      const dist = new Uint8Array(QW * RH).fill(9), queue = [];
      for (let c = 0; c < cls.length; c++) if (cls[c] === 1 || cls[c] === 2) { dist[c] = 0; queue.push(c); }
      for (let h2 = 0; h2 < queue.length; h2++) {
        const c = queue[h2]; if (dist[c] >= 3) continue;
        const q = q0 + c % QW, r = r0 + ((c / QW) | 0);
        for (let d = 0; d < 6; d++) { const nc = cellAt(q + NB[d][0], r + NB[d][1]); if (nc >= 0 && dist[nc] > dist[c] + 1) { dist[nc] = dist[c] + 1; queue.push(nc); } }
      }
      const cb = new Map(), sb = new Map();
      const binOf = (m, x, y, mk) => { const k = Math.floor(x / BIN) * 4096 + Math.floor(y / BIN); let b = m.get(k); if (!b) m.set(k, (b = mk())); return b; };
      for (let c = 0; c < cls.length; c++) {
        if (cls[c] !== 0) continue;
        const q = q0 + c % QW, r = r0 + ((c / QW) | 0), x = S * (q + r / 2), y = 1.5 * R * r;
        if (dist[c] >= 2) { binOf(cb, x, y, () => []).push(x, y, q, r); continue; }
        if (dist[c] !== 1) continue;
        // shelf cell (sea touching land): its hex (grown 1 %) + its edges facing open sea (glow) — hex-stepped band
        const b = binOf(sb, x, y, () => ({ cells: new Path2D(), edge: new Path2D(), n: 0 }));
        const rr = R * 1.01;
        b.cells.moveTo(x + rr * CORN[0][0], y + rr * CORN[0][1]);
        for (let k = 1; k < 6; k++) b.cells.lineTo(x + rr * CORN[k][0], y + rr * CORN[k][1]);
        b.cells.closePath(); b.n++;
        for (let d = 0; d < 6; d++) {
          const nc = cellAt(q + NB[d][0], r + NB[d][1]); if (nc < 0 || cls[nc] !== 0 || dist[nc] < 2) continue;
          const [a1, a2] = EDGE[d]; b.edge.moveTo(x + R * CORN[a1][0], y + R * CORN[a1][1]); b.edge.lineTo(x + R * CORN[a2][0], y + R * CORN[a2][1]);
        }
      }
      W.crestBins = cb; W.shelfBins = sb; W.dist = dist;
    };
    W.retrace();
  }

  /* ---------- lakes → cells: a cell covered ≥ 4/7 (centre + 6 points at .6 R) by a hydro.json lake polygon is a lake
   *  cell (Civ-board look: lakes are hexes too); the lake's real outline is then not drawn (drawLakes) ---------- */
  function applyLakes() {
    if (!W.hydro || !W.cls || W.lakesApplied) return false;
    W.lakesApplied = true;
    const { cls, gi, q0, r0, QW } = W;
    const off = [[0, 0]]; for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; off.push([Math.cos(a) * 0.6 * R, Math.sin(a) * 0.6 * R]); }
    let changed = 0;
    for (const l of W.hydro.lakes) {
      if (l.km2 < 150) continue;
      const b = l.bb, ra = Math.floor(b[1] / (1.5 * R)) - 1, rb = Math.ceil(b[3] / (1.5 * R)) + 1;
      for (let r = ra; r <= rb; r++) {
        const qa = Math.floor(b[0] / S - r / 2) - 1, qb = Math.ceil(b[2] / S - r / 2) + 1;
        for (let q = qa; q <= qb; q++) {
          const c = W.cellAt(q, r); if (c < 0 || cls[c] !== 1) continue;
          if (gi[c] < 0) continue; // v7 rivers: only grid hexes become lake cells (no lone lake hexes on the backdrop)
          const x = S * (q + r / 2), y = 1.5 * R * r;
          let n = 0; for (const [dx, dy] of off) if (inRings(l.rings, x + dx, y + dy)) n++;
          if (n < 4) continue;
          cls[c] = 2; l.hex = true; changed++;
          if (gi[c] >= 0) W.lakeHex.add(gi[c]);
        }
      }
    }
    if (changed) { W.retrace(); gCache = null; }
    prepRivers();
    return changed > 0;
  }

  const binsIn = (map, x0, y0, x1, y1) => {
    const out = [];
    for (let bx = Math.floor(x0 / BIN); bx <= Math.floor(x1 / BIN); bx++)
      for (let by = Math.floor(y0 / BIN); by <= Math.floor(y1 / BIN); by++) { const b = map.get(bx * 4096 + by); if (b) out.push(b); }
    return out;
  };

  /* ---------- per-tile geometry ---------- */
  function tileGeom(loops, x0, y0, x1, y1, fine) {
    const m = (x1 - x0) * 0.08 + R * 2;
    const X0 = x0 - m, Y0 = y0 - m, X1 = x1 + m, Y1 = y1 + m;
    const fill = new Path2D(), lines = new Path2D(), runs = [];
    let any = false;
    for (const L of loops) {
      const b = L.bb;
      if (b[0] > X1 + R || b[2] < X0 - R || b[1] > Y1 + R || b[3] < Y0 - R) continue;
      const xy = fine ? L.L3 : L.L1, vv = fine ? L.V3 : L.V1;
      const inside = b[0] >= X0 && b[2] <= X1 && b[1] >= Y0 && b[3] <= Y1;
      addPoly(fill, inside ? xy : clipRect(xy, X0, Y0, X1, Y1));
      any = true;
      if (L.allVirtual) continue;
      // stroke runs: consecutive non-virtual segments touching the rect
      const n = vv.length; let run = null;
      const flush = () => { if (run && run.length >= 4) runs.push(run); run = null; };
      for (let a = 0; a < n; a++) {
        const c = (a + 1) % n;
        const ax = xy[2 * a], ay = xy[2 * a + 1], cx = xy[2 * c], cy = xy[2 * c + 1];
        const ok = vv[a] < 0.5 && vv[c] < 0.5 && !(Math.max(ax, cx) < X0 || Math.min(ax, cx) > X1 || Math.max(ay, cy) < Y0 || Math.min(ay, cy) > Y1);
        if (!ok) { flush(); continue; }
        if (!run) run = [ax, ay];
        run.push(cx, cy);
      }
      flush();
    }
    for (const r of runs) { lines.moveTo(r[0], r[1]); for (let k = 2; k < r.length; k += 2) lines.lineTo(r[k], r[k + 1]); }
    return { fill, lines, runs, any, rect: [X0, Y0, X1, Y1] };
  }
  /** offset polyline along the right-hand normal (water side of a land-on-left loop) by `off` world units */
  function offsetRuns(runs, off) {
    const p = new Path2D();
    for (const r of runs) {
      const n = r.length / 2;
      for (let k = 0; k < n; k++) {
        const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
        let dx = r[2 * b] - r[2 * a], dy = r[2 * b + 1] - r[2 * a + 1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        const x = r[2 * k] + dy * off, y = r[2 * k + 1] - dx * off;
        if (k) p.lineTo(x, y); else p.moveTo(x, y);
      }
    }
    return p;
  }

  /* ---------- public drawing API ---------- */
  // T = { c, x0, y0, x1, y1, kT, dpr, hp, wt (sets the world transform), lens }
  function rasterTransform(T) {
    const { meta } = W, s = (meta.res ?? meta.res_m) * T.kT * T.dpr;
    T.c.setTransform(s, 0, 0, s, (meta.x0 - T.x0) * T.kT * T.dpr, (T.y1 - meta.y1) * T.kT * T.dpr);
  }
  /** Backdrop under the hex terrain: sea everywhere, foreign land inside the smoothed land region. */
  function drawBackdrop(T) {
    const { c } = T;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = css(MIST); c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    if (!W.ready) { c.fillStyle = '#0d2a47'; c.fillRect(0, 0, c.canvas.width, c.canvas.height); c.restore(); T.wt(); return; }
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    rasterTransform(T); c.drawImage(W.seaCv, 0, 0);
    const G = geomFor(T);
    if (G.land.any) { T.wt(); c.clip(G.land.fill, 'evenodd'); rasterTransform(T); c.drawImage(W.landCv, 0, 0); }
    c.restore(); T.wt();
  }
  let gCache = null;
  function geomFor(T) {
    if (gCache && gCache.T === T) return gCache;
    const fine = T.hp >= 7;
    gCache = { T, land: tileGeom(W.loops, T.x0, T.y0, T.x1, T.y1, fine), lake: tileGeom(W.lakeLoops, T.x0, T.y0, T.x1, T.y1, fine) };
    return gCache;
  }
  function texture(T, mul = 1) {
    const { c, dpr } = T;
    if (!W.tex || W.tex.dpr !== dpr) W.tex = { dpr, mottle: c.createPattern(mottleTile(dpr), 'repeat'), wave: c.createPattern(waveTile(dpr), 'repeat'), mS: Math.round(211 * dpr), wS: Math.round(128 * dpr) };
    const ox = -T.x0 * T.kT * dpr, oy = T.y1 * T.kT * dpr;
    const Rpx = T.hp / SQ3;
    c.setTransform(1, 0, 0, 1, 0, 0);
    const put = (pat, S, a) => {
      if (pat.setTransform) pat.setTransform(new DOMMatrix([1, 0, 0, 1, ((ox % S) + S) % S, ((oy % S) + S) % S]));
      c.globalAlpha = a; c.fillStyle = pat; c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    };
    put(W.tex.mottle, W.tex.mS, mul);
    put(W.tex.wave, W.tex.wS, mul * (Rpx < 2 ? 0.35 : Rpx < 6 ? 0.55 : Rpx < 10 ? 0.75 : 1));
    c.globalAlpha = 1;
  }
  /** Shore pass, after the land hexes + decor and before rivers / borders. Hex-stepped (v7): the land region is the
   *  union of land cells, so no lobes are needed; the shelf band and the waterline follow the cell edges. */
  function drawShore(T) {
    if (!W.ready) return;
    const { c, kT, hp } = T;
    const G = geomFor(T);
    const pw = v => v / kT;
    const near = hp >= 38, close = hp >= 76;
    T.wt();
    c.lineJoin = 'miter'; c.lineCap = 'butt';
    if (T.lens) {
      // lens mode: hex lens colours stay on the water hexes; just a thin stepped waterline
      if (G.land.any) { c.strokeStyle = 'rgba(230,240,240,.35)'; c.lineWidth = pw(1); c.stroke(G.land.lines); }
      return;
    }
    // 1. sea repaint (covers the grown land-hex overlap) + texture, clipped to the stepped water region
    const waterP = new Path2D(); { const [X0, Y0, X1, Y1] = G.land.rect; waterP.rect(X0, Y0, X1 - X0, Y1 - Y0); }
    waterP.addPath(G.land.fill);
    c.save(); c.clip(waterP, 'evenodd');
    rasterTransform(T); c.drawImage(W.seaCv, 0, 0);
    texture(T);
    T.wt();
    // 2. shelf band: sea cells touching land, one cell wide, lighter (usaciv 'coast' water), hex-stepped; a soft pale
    //    glow along its edge with the open sea (usaciv shelf glyph); depth shading beyond = the ETOPO raster
    const sb = W.shelfBins ? binsIn(W.shelfBins, T.x0 - R, T.y0 - R, T.x1 + R, T.y1 + R) : [];
    if (sb.length) {
      c.fillStyle = hp < 6 ? 'rgba(112,192,204,.3)' : 'rgba(112,192,204,.24)';
      for (const b of sb) c.fill(b.cells);
      c.lineJoin = 'round'; c.lineCap = 'round';
      c.strokeStyle = 'rgba(150,214,228,.10)'; c.lineWidth = 0.5 * R; for (const b of sb) c.stroke(b.edge);
      c.strokeStyle = 'rgba(170,226,236,.10)'; c.lineWidth = Math.max(0.16 * R, pw(1.2)); for (const b of sb) c.stroke(b.edge);
      c.lineJoin = 'miter'; c.lineCap = 'butt';
    }
    if (G.land.any) {
      const L = G.land.lines;
      const st = (col, wpx) => { c.strokeStyle = col; c.lineWidth = wpx; c.stroke(L); };
      // shallows hugging the stepped shore (half of each stroke is on the water side, the rest is clipped away)
      st('rgba(150,222,226,.16)', Math.max(0.34 * R, pw(3)));
      st('rgba(225,245,248,.26)', Math.max(0.14 * R, pw(2.4)));
      st('rgba(242,252,252,.66)', Math.max(0.05 * R, pw(hp < 4 ? 1.2 : 1.8)));
      if (near) {
        c.lineJoin = 'round';
        c.setLineDash([0.55 * R, 0.24 * R]); c.strokeStyle = 'rgba(235,250,252,.4)'; c.lineWidth = Math.min(pw(1.2), 0.05 * R);
        c.stroke(offsetRuns(G.land.runs, 0.17 * R));
        if (close) { c.setLineDash([0.32 * R, 0.45 * R]); c.strokeStyle = 'rgba(225,245,250,.22)'; c.lineWidth = pw(1.3); c.stroke(offsetRuns(G.land.runs, 0.34 * R)); }
        c.setLineDash([]); c.lineJoin = 'miter';
      }
    }
    if (near) crests(T, close);
    c.restore();
    // 3. beach (land side): a thin sand line along the stepped coast
    if (G.land.any) {
      c.save(); c.clip(G.land.fill, 'evenodd');
      c.strokeStyle = 'rgba(226,208,156,.5)'; c.lineWidth = Math.max(0.09 * R, pw(2.2)); c.stroke(G.land.lines);
      c.strokeStyle = 'rgba(246,232,190,.45)'; c.lineWidth = Math.max(0.035 * R, pw(1.1)); c.stroke(G.land.lines);
      c.restore();
    }
    // 4. lakes (grid lake hexes + hexified hydro lakes): one lake colour, texture, stepped shore glow
    if (G.lake.any) {
      c.fillStyle = LAKE; c.fill(G.lake.fill, 'evenodd');
      c.save(); c.clip(G.lake.fill, 'evenodd');
      texture(T, 0.5); T.wt();
      const L = G.lake.lines;
      c.strokeStyle = 'rgba(140,210,230,.16)'; c.lineWidth = 0.45 * R; c.stroke(L);
      c.strokeStyle = 'rgba(170,225,236,.2)'; c.lineWidth = 0.2 * R; c.stroke(L);
      c.strokeStyle = 'rgba(236,248,246,.7)'; c.lineWidth = Math.max(0.05 * R, pw(1.2)); c.stroke(L);
      c.restore();
    }
    c.lineJoin = 'round'; c.lineCap = 'round';
    T.wt();
    // 5. coast overrides (hydro.json coast_overrides, MODELED visual fixes of the 25 km hex coast) and 6. real lakes
    if (W.hydro) { drawOverrides(T, G, waterP); drawLakes(T); }
    T.wt();
  }
  /** wave crests (hexPx ≥ 38) and glints (≥ 76) on open-sea cells ≥ 2 steps from land, screen-sized */
  function crests(T, close) {
    const { c, kT, x0, y1, dpr } = T, Rpx = T.hp / SQ3;
    const dark = new Path2D(), pale = new Path2D(), glint = new Path2D();
    const wl = Math.min(1.15, 0.04 * Rpx);
    for (const b of binsIn(W.crestBins, T.x0 - R, T.y0 - R, T.x1 + R, T.y1 + R)) {
      for (let k = 0; k < b.length; k += 4) {
        const x = b[k], y = b[k + 1]; if (x < T.x0 - R || x > T.x1 + R || y < T.y0 - R || y > T.y1 + R) continue;
        const q = b[k + 2], r = b[k + 3];
        const nC = h01(q * 7 + 1, r * 13 + 5) < (close ? 0.62 : 0.42) ? (close && h01(q, r + 99) < 0.3 ? 2 : 1) : 0;
        for (let m = 0; m < nC; m++) {
          const jx = (h01(q + m * 31, r * 3 + 11) - 0.5) * 1.1 * R, jy = (h01(q * 5 + m, r + 77) - 0.5) * 1.1 * R;
          const sx = (x + jx - x0) * kT, sy = (y1 - (y + jy)) * kT, L = 0.24 * Rpx * (0.75 + 0.5 * h01(q + 3, r + m * 17));
          for (const [p, dy] of [[dark, 1.1], [pale, 0]]) { p.moveTo(sx - L / 2, sy + dy); p.quadraticCurveTo(sx, sy + dy - L * 0.3, sx + L / 2, sy + dy); }
        }
        if (close && h01(q + 1000, r - 1000) < 0.1) {
          const sx = (x + (h01(q, r * 9) - 0.5) * R - x0) * kT, sy = (y1 - y - (h01(q * 9, r) - 0.5) * R) * kT, g = 2.2 + 1.6 * h01(q + 5, r + 5);
          glint.moveTo(sx - g, sy); glint.quadraticCurveTo(sx, sy, sx, sy - g); glint.quadraticCurveTo(sx, sy, sx + g, sy); glint.quadraticCurveTo(sx, sy, sx, sy + g); glint.quadraticCurveTo(sx, sy, sx - g, sy); glint.closePath();
        }
      }
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(3,20,38,.32)'; c.lineWidth = wl; c.stroke(dark);
    c.strokeStyle = 'rgba(205,236,252,.42)'; c.lineWidth = wl; c.stroke(pale);
    if (close) { c.fillStyle = 'rgba(240,250,255,.75)'; c.fill(glint); }
    T.wt();
  }


  /* ---------- hydrology (hydro.json: Natural Earth rivers + lakes, coast overrides; MODELED, modern courses) ---------- */
  const HBIN = 200000;
  function decode(a, unit) { const n = a.length / 2, o = new Float64Array(a.length); let x = 0, y = 0; for (let k = 0; k < n; k++) { x = k ? x + a[2 * k] : a[0]; y = k ? y + a[2 * k + 1] : a[1]; o[2 * k] = x * unit; o[2 * k + 1] = y * unit; } return o; }
  const bbOf = xy => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (let k = 0; k < xy.length; k += 2) { if (xy[k] < b[0]) b[0] = xy[k]; if (xy[k] > b[2]) b[2] = xy[k]; if (xy[k + 1] < b[1]) b[1] = xy[k + 1]; if (xy[k + 1] > b[3]) b[3] = xy[k + 1]; } return b; };
  const polyPath = (polys, unit) => { const p = new Path2D(), rings = []; for (const poly of polys) for (const r of poly) { const xy = decode(r, unit); rings.push(xy); addPoly(p, xy); } return { p, rings, bb: bbOf(rings.flatMap(r => [r[0], r[1], ...r])) }; };
  function buildHydro(J) {
    const u = J.unit_m || 100;
    const rivers = [];
    for (const r of J.rivers || []) {
      const xy = decode(r.p, u); if (xy.length < 4) continue;
      const o = { xy, u: Float32Array.from(r.u), m: r.m || 1, k: r.k ?? 0.6, sr: r.sr, n: r.n || '', na: r.na || '', pid: r.pid || null,
        st: r.st || 'ne', e: r.e || 0, b: r.b || 0, j: r.j || 0, mj: r.mj || 0, bb: bbOf(xy) };
      // visibility rank (v7 rivers): a major system's line with a long upstream course shows as early as a low scalerank
      const ue = o.u[o.u.length - 1];
      o.srEff = o.k === 1 ? Math.min(o.sr, ue >= 1500 ? 4 : ue >= 600 ? 6 : ue >= 250 ? 8 : ue >= 80 ? 9.5 : o.sr) : o.sr;
      rivers.push(o);
    }
    rivers.sort((a, b) => b.m - a.m);
    const lakes = (J.lakes || []).map(l => ({ ...polyPath(l.polys || [], u), n: l.n, na: l.na || '', pid: l.pid || null, km2: l.km2, status: l.status, source: l.source, note: l.note, ancient: !!l.ancient, draw: l.draw ?? 1 }));
    const over = (J.coast_overrides || []).map(o => ({ ...polyPath(o.polys || [], u), kind: o.kind, id: o.id, note: o.note, status: o.status, source: o.source }));
    W.hydro = { rivers, bins: null, lakes, over, status: J.river_status || {}, meta: { source: J.source, status: J.status, note: J.note } };
    binRivers();
  }
  function binRivers() {
    const bins = new Map();
    for (const o of W.hydro.rivers) for (let bx = Math.floor(o.bb[0] / HBIN); bx <= Math.floor(o.bb[2] / HBIN); bx++) for (let by = Math.floor(o.bb[1] / HBIN); by <= Math.floor(o.bb[3] / HBIN); by++) { const k = bx * 4096 + by; let b = bins.get(k); if (!b) bins.set(k, (b = [])); b.push(o); }
    W.hydro.bins = bins;
  }
  /** axial cell of world point (x, y) → [q, r] */
  function axialOf(x, y) {
    const qf = (SQ3 / 3 * x - y / 3) / R, rf = (2 / 3 * y) / R;
    let q = Math.round(qf), r = Math.round(rf); const s = Math.round(-qf - rf);
    const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s + qf + rf);
    if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
    return [q, r];
  }
  /** v7 rivers: river ends meet the HEX-STEPPED water exactly (needs the cell classes and the hexified lakes).
   *  sea mouths (e = 1): a line running on over sea cells is cut at the first sea vertex (≤ 40 km left: delta lobes beyond
   *  the 25 km coast); estuary heads are joined to the hex coast IN THE DATA since the v7 polish (build_hydro.py
   *  mouth_joins: straight <= 22 km, or down the Natural Earth estuary; flagged and in the tooltips, status 'mouth'); a
   *  line still ending on a land cell is carried straight to the nearest sea cell within 25 km (safety net, was 70 km).
   *  lake ends (e = 2) / outlets (b = 2): joined to the nearest lake cell within 35 km when the lake is hexified.
   *  Inland ends get no extension any more (the blind 0.6 R mouth spur is gone). MODELED visual joins. */
  function prepRivers() {
    if (!W.hydro || !W.cls || W.riversPrepped) return;
    W.riversPrepped = true;
    const clsAt = (x, y) => { const [q, r] = axialOf(x, y), c = W.cellAt(q, r); return c < 0 ? 3 : W.cls[c]; };
    const nearestCell = (x, y, hx, hy, want, maxD) => {
      const [q0, r0] = axialOf(x, y), ring = Math.ceil(maxD / S) + 1; let best = null;
      for (let dq = -ring; dq <= ring; dq++) for (let dr = -ring; dr <= ring; dr++) {
        if (Math.abs(dq + dr) > ring) continue;
        const c = W.cellAt(q0 + dq, r0 + dr); if (c < 0 || !want(W.cls[c])) continue;
        const cx = S * (q0 + dq + (r0 + dr) / 2), cy = 1.5 * R * (r0 + dr), dx = cx - x, dy = cy - y, d = Math.hypot(dx, dy);
        if (d > maxD + R) continue;
        const cos = hx || hy ? (dx * hx + dy * hy) / (d || 1) : 1, sc = d * (1 + 0.6 * (1 - cos));
        if (!best || sc < best[0]) best = [sc, cx, cy];
      }
      return best;
    };
    const isSea = c => c === 0 || c === 3, isLake = c => c === 2;
    let nCut = 0, nExt = 0, nLake = 0;
    for (const o of W.hydro.rivers) {
      let xy = Array.from(o.xy), u = Array.from(o.u), ch = false;
      const n = xy.length / 2;
      if (o.e === 1) {
        const cum = [0]; for (let k = 1; k < n; k++) cum.push(cum[k - 1] + Math.hypot(xy[2 * k] - xy[2 * k - 2], xy[2 * k + 1] - xy[2 * k - 1]));
        let cut = -1;
        for (let k = 1; k < n; k++) if (isSea(clsAt(xy[2 * k], xy[2 * k + 1])) && cum[n - 1] - cum[k] <= 40000) { cut = k; break; }
        if (cut > 0 && cut < n - 1) { xy = xy.slice(0, 2 * cut + 2); u = u.slice(0, cut + 1); ch = true; nCut++; }
        else if (cut < 0 && !isSea(clsAt(xy[2 * n - 2], xy[2 * n - 1]))) {
          const ex = xy[2 * n - 2], ey = xy[2 * n - 1], hx0 = ex - xy[2 * n - 4], hy0 = ey - xy[2 * n - 3], hl = Math.hypot(hx0, hy0) || 1;
          const b = o.st === 'trajan' ? null : nearestCell(ex, ey, hx0 / hl, hy0 / hl, isSea, 25000);
          if (b) { xy.push(b[1], b[2]); u.push(u[u.length - 1]); ch = true; nExt++; }
        }
      }
      if (o.e === 2) {
        const m = xy.length / 2, ex = xy[2 * m - 2], ey = xy[2 * m - 1];
        if (!isLake(clsAt(ex, ey))) { const hx0 = ex - xy[2 * m - 4], hy0 = ey - xy[2 * m - 3], hl = Math.hypot(hx0, hy0) || 1; const b = nearestCell(ex, ey, hx0 / hl, hy0 / hl, isLake, 35000); if (b) { xy.push(b[1], b[2]); u.push(u[u.length - 1]); ch = true; nLake++; } }
      }
      if (o.b === 2 && !isLake(clsAt(xy[0], xy[1]))) {
        const hx0 = xy[0] - xy[2], hy0 = xy[1] - xy[3], hl = Math.hypot(hx0, hy0) || 1; const b = nearestCell(xy[0], xy[1], hx0 / hl, hy0 / hl, isLake, 35000);
        if (b) { xy.unshift(b[1], b[2]); u.unshift(u[0]); ch = true; nLake++; }
      }
      if (ch) { o.xy = Float64Array.from(xy); o.u = Float32Array.from(u); o.bb = bbOf(o.xy); o.joined = true; }
    }
    W.riverPrep = { mouthsCut: nCut, mouthsExtended: nExt, lakeJoins: nLake };
    binRivers();
  }
  const inTile = (b, T, m = 0) => !(b[0] > T.x1 + m || b[2] < T.x0 - m || b[1] > T.y1 + m || b[3] < T.y0 - m);
  /** nearest land hex colour around world point (x, y) (for land overrides) */
  function landColAt(x, y) {
    const qf = (SQ3 / 3 * x - y / 3) / R, rf = (2 / 3 * y) / R;
    let q = Math.round(qf), r = Math.round(rf); const s = Math.round(-qf - rf);
    const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s + qf + rf);
    if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
    for (let ring = 0; ring <= 2; ring++) for (let a = -ring; a <= ring; a++) for (let b = -ring; b <= ring; b++) {
      const i = index.get(keyOf(q + a, r + b)); if (i === undefined || kind(i) !== 'land') continue;
      try { const col = baseColOf(i); if (col) return col; } catch { /* base colours not final yet */ }
    }
    return 'rgb(150,150,96)';
  }
  function drawOverrides(T, G, waterP) {
    const { c, kT, hp } = T, pw = v => v / kT;
    if (hp < 6) return;
    for (const o of W.hydro.over) {
      if (!inTile(o.bb, T, R)) continue;
      if (o.kind === 'sea' && G.land.any) {
        // only where the hex coast says land: beach, then sea (raster + texture), then the waterline
        c.save(); c.clip(G.land.fill, 'evenodd');
        c.strokeStyle = 'rgba(226,208,156,.75)'; c.lineWidth = pw(3.2); c.stroke(o.p);
        c.save(); c.clip(o.p, 'evenodd'); rasterTransform(T); c.drawImage(W.seaCv, 0, 0); texture(T); T.wt(); c.restore();
        c.strokeStyle = 'rgba(225,245,248,.3)'; c.lineWidth = pw(3); c.stroke(o.p);
        c.strokeStyle = 'rgba(242,252,252,.7)'; c.lineWidth = pw(1.3); c.stroke(o.p);
        c.restore();
      } else if (o.kind === 'land') {
        // only where the hex coast says sea
        const b = o.bb, col = landColAt((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
        c.save(); c.clip(waterP, 'evenodd');
        c.strokeStyle = 'rgba(242,252,252,.6)'; c.lineWidth = pw(3); c.stroke(o.p);
        c.fillStyle = col; c.fill(o.p, 'evenodd');
        c.save(); c.clip(o.p, 'evenodd'); c.strokeStyle = 'rgba(226,208,156,.7)'; c.lineWidth = pw(2.4); c.stroke(o.p); c.restore();
        c.restore();
      }
    }
  }
  function drawLakes(T) {
    const { c, kT, hp } = T, pw = v => v / kT;
    const vis = W.hydro.lakes.filter(l => !l.hex && l.draw !== 0 && inTile(l.bb, T, R) && l.km2 * 1e6 * kT * kT >= 10);
    if (!vis.length) return;
    const all = new Path2D(); for (const l of vis) all.addPath(l.p);
    c.save();
    // v7 rivers: smooth lakes stay inside the hex-stepped land (coastal lagoons such as the Camargue's never spill
    // over sea cells)
    const G = geomFor(T); if (G.land.any) c.clip(G.land.fill, 'evenodd');
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(226,208,156,.55)'; c.lineWidth = pw(hp < 10 ? 1.4 : 2.6); c.stroke(all);
    c.fillStyle = LAKE; c.fill(all, 'evenodd');
    c.save(); c.clip(all, 'evenodd');
    if (hp >= 10) { texture(T, 0.5); T.wt(); }
    c.strokeStyle = 'rgba(140,210,230,.2)'; c.lineWidth = pw(7); c.stroke(all);
    c.strokeStyle = 'rgba(170,225,236,.25)'; c.lineWidth = pw(3.4); c.stroke(all);
    c.strokeStyle = 'rgba(236,248,246,.75)'; c.lineWidth = pw(hp < 10 ? 0.8 : 1.3); c.stroke(all);
    c.restore();
    c.restore();
  }
  /* v7 rivers: width / visibility are continuous functions of hexPx (no steps between zoom notches):
   *   mouth width of a major system Wm = max(2, min(hp/8, 2.2·hp^0.33)) px (2 px floor at Empire zoom; keeps growing at
   *   city zoom: 7.5 px at hexPx 60, 13.6 at 240, 16 at 400), × class k (1 major / .6 other) × taper .32 + .68·√(u/m);
   *   floor wmin = clamp(.25·√hp, .6, 3) px. A line appears at hpShow(sr) = 1.6·1.42^(sr−4) and fades in over ×1.5
   *   (alpha 1/3, 2/3, 1); major systems use their upstream length as rank. Bank (casing) rgba(28,58,84,.30–.40) only
   *   from hexPx 8, width + .5 + .08·Wm; fill #4a95cc below hexPx 14 (contrast on the green), #5fa6d6 above; centre
   *   highlight fades in 18–32. Miter-corrected ribbons, Chaikin-smoothed from hexPx 100. */
  const hpShow = sr => 1.6 * Math.pow(1.42, sr - 4);
  /** v7 polish: width tracks ABSOLUTE upstream length (km of river network above the point) against one reference for the
   *  whole map, so the Danube at Carnuntum is wider than the Tiber at Rome (was u / m, the system's own total length) */
  const U_REF = 3000;
  const widthFrac = uKm => 0.32 + 0.68 * Math.sqrt(clamp(uKm / U_REF, 0, 1));
  const FILL_LO = parseCol(RIVER.fillLow), FILL_HI = parseCol(RIVER.fill);
  /** fill colour, cross-faded fillLow (contrast on the green at Empire zoom) -> fill over hexPx 12-18 */
  const fillAt = hp => css(mixC(FILL_LO, FILL_HI, smooth(12, 18, hp)));
  const mouthW = hp => Math.max(2.0, Math.min(hp / 8, 2.2 * Math.pow(hp, 0.33)));
  function chaikin(P, Wd) {
    const n = P.length / 2; if (n < 3) return [P, Wd];
    const Q = [P[0], P[1]], V = [Wd[0]];
    for (let k = 0; k < n - 1; k++) {
      const ax = P[2 * k], ay = P[2 * k + 1], bx = P[2 * k + 2], by = P[2 * k + 3];
      if (k > 0) { Q.push(0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by); V.push(0.75 * Wd[k] + 0.25 * Wd[k + 1]); }
      if (k < n - 2) { Q.push(0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by); V.push(0.25 * Wd[k] + 0.75 * Wd[k + 1]); }
    }
    Q.push(P[2 * n - 2], P[2 * n - 1]); V.push(Wd[n - 1]);
    return [Q, V];
  }
  /** Tapered river ribbons into tile T (world transform). Clipped to the hex-stepped land region minus the lake cells,
   *  minus the smooth lakes, minus W.riverMask (Rome's 7-hex flower while its model shows). Returns false if no hydro.
   *  Also keeps the major-river fills for drawRiversTop (second pass above roads / provinces at Empire zoom). */
  function drawRivers(T) {
    if (!W.hydro || !W.ready) return false;
    const { c, kT, hp } = T, pw = v => v / kT;
    W.top = null;
    if (hp < 1.4) return true;
    const Wm = mouthW(hp), wmin = clamp(0.25 * Math.sqrt(hp), 0.6, 3), step = 1.6 / kT, smoothIt = hp >= 100;
    const bankAdd = 0.5 + 0.08 * Wm, bankOn = hp >= 8 || T.lens;
    const fills = [new Path2D(), new Path2D(), new Path2D()], banks = [new Path2D(), new Path2D(), new Path2D()];
    const hiA = 0.5 * smooth(18, 32, hp), hi = hiA > 0.02 ? new Path2D() : null, top = hp < 18 ? new Path2D() : null;
    // v7 polish: the major-river floor (2 px at Empire zoom) eases into wmin over hexPx 14-30 instead of dropping at 14
    const majFloor = Math.max(wmin, 2.0 - (2.0 - wmin) * smooth(14, 30, hp));
    let any = false;
    const seen = new Set();
    for (let bx = Math.floor((T.x0 - R) / HBIN); bx <= Math.floor((T.x1 + R) / HBIN); bx++) for (let by = Math.floor((T.y0 - R) / HBIN); by <= Math.floor((T.y1 + R) / HBIN); by++) {
      const list = W.hydro.bins.get(bx * 4096 + by); if (!list) continue;
      for (const o of list) {
        if (seen.has(o)) continue; seen.add(o);
        const h0 = hpShow(o.srEff); if (hp < h0) continue;
        if (!inTile(o.bb, T, R)) continue;
        const t = smooth(h0, 1.5 * h0, hp), lvl = t < 0.45 ? 0 : t < 0.8 ? 1 : 2;
        const floor = o.k === 1 && o.sr <= 6 ? majFloor : wmin;
        // decimate to ~1.6 px, compute px widths
        const xy = o.xy, n = xy.length / 2; let P = [], Wd = [];
        for (let k = 0; k < n; k++) {
          const x = xy[2 * k], y = xy[2 * k + 1];
          if (k && k < n - 1 && Math.hypot(x - P[P.length - 2], y - P[P.length - 1]) < step) continue;
          P.push(x, y); Wd.push(Math.max(floor, Wm * o.k * widthFrac(o.u[k])));
        }
        if (P.length < 4) continue;
        if (smoothIt) { [P, Wd] = chaikin(P, Wd); [P, Wd] = chaikin(P, Wd); }
        if (bankOn) ribbon(banks[lvl], P, Wd, bankAdd, 1, pw);
        ribbon(fills[lvl], P, Wd, 0, 1, pw);
        if (top && o.k === 1 && o.srEff <= 6 && lvl === 2) ribbon(top, P, Wd, 0, 1, pw);
        if (hi && lvl === 2) { let mx = 0; for (const w of Wd) mx = Math.max(mx, w); if (mx >= 2.6) ribbon(hi, P, Wd, 0, 0.26, pw); }
        any = true;
      }
    }
    if (!any) return true;
    c.save();
    riverClip(T);
    const bankA = (T.lens ? 0.2 : 0.30 + 0.1 * smooth(4, 20, hp));
    const fillC = T.lens ? 'rgba(120,180,220,.6)' : fillAt(hp);
    for (let lvl = 0; lvl < 3; lvl++) {
      const a = lvl === 0 ? 1 / 3 : lvl === 1 ? 2 / 3 : 1;
      if (bankOn) { c.globalAlpha = a * bankA; c.fillStyle = RIVER.bank; c.fill(banks[lvl], 'nonzero'); }
      c.globalAlpha = a; c.fillStyle = fillC; c.fill(fills[lvl], 'nonzero');
    }
    c.globalAlpha = 1;
    if (hi && !T.lens) { c.globalAlpha = hiA; c.fillStyle = RIVER.hi; c.fill(hi, 'nonzero'); c.globalAlpha = 1; }
    c.restore();
    if (top && !T.lens) W.top = { T, path: top };
    return true;
  }
  /** clip shared by both river passes: land region − lake cells − smooth lakes − river mask */
  function riverClip(T) {
    const { c } = T;
    const G = geomFor(T); if (G.land.any) c.clip(G.land.fill, 'evenodd');
    const big = (p) => { const m = R * 6; p.rect(T.x0 - m, T.y0 - m, T.x1 - T.x0 + 2 * m, T.y1 - T.y0 + 2 * m); return p; };
    if (G.lake.any) { const nc = big(new Path2D()); nc.addPath(G.lake.fill); c.clip(nc, 'evenodd'); } // v7: never over lake cells
    const lk = W.hydro.lakes.filter(l => !l.hex && l.draw !== 0 && inTile(l.bb, T, R));
    if (lk.length) { const notL = big(new Path2D()); for (const l of lk) notL.addPath(l.p); c.clip(notL, 'evenodd'); }
    const M = W.riverMask;
    if (M && T.hp >= M.minHp && (!M.on || M.on(T.hp)) && inTile(M.bb, T, R)) { const nm = big(new Path2D()); nm.addPath(M.path); c.clip(nm, 'evenodd'); }
  }
  /** Second pass (hexPx < 18): the major rivers' fill again ABOVE roads and province bands (usaciv: rivers read at
   *  Empire zoom), from the paths built by the last drawRivers call of the same tile; fades out over hexPx 12-18 (v7
   *  polish: no step at 14). */
  function drawRiversTop(T) {
    if (!W.top || W.top.T !== T || T.lens) return;
    const { c } = T, a = 0.9 * (1 - smooth(12, 18, T.hp));
    if (a < 0.02) { W.top = null; return; }
    c.save(); riverClip(T);
    c.globalAlpha = a; c.fillStyle = fillAt(T.hp); c.fill(W.top.path, 'nonzero'); c.globalAlpha = 1;
    c.restore();
    W.top = null;
  }
  /** closed ribbon polygon around polyline P (world) with half-widths (Wd·f + add)/2 px, miter-corrected at bends
   *  (half-width / max(.55, cos of the half turn)); round end caps */
  function ribbon(path, P, Wd, add, f, pw) {
    const n = P.length / 2, L = [], Rr = [];
    for (let k = 0; k < n; k++) {
      const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
      let ux = P[2 * k] - P[2 * a], uy = P[2 * k + 1] - P[2 * a + 1], vx = P[2 * b] - P[2 * k], vy = P[2 * b + 1] - P[2 * k + 1];
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (lu) { ux /= lu; uy /= lu; } if (lv) { vx /= lv; vy /= lv; }
      if (!lu) { ux = vx; uy = vy; } if (!lv) { vx = ux; vy = uy; }
      let dx = ux + vx, dy = uy + vy; const l = Math.hypot(dx, dy);
      let mit = 1;
      if (l > 1e-6) { dx /= l; dy /= l; mit = 1 / Math.max(0.55, dx * ux + dy * uy); } else { dx = ux; dy = uy; }
      const hw = pw((Wd[k] * f + add) / 2) * mit;
      L.push(P[2 * k] - dy * hw, P[2 * k + 1] + dx * hw); Rr.push(P[2 * k] + dy * hw, P[2 * k + 1] - dx * hw);
    }
    // one consistent winding (positive area in world coords) for every ribbon and cap, so the 'nonzero' fill of all
    // rivers is their union (crossing / joining ribbons never cancel into holes)
    const pts = L.slice(); for (let k = n - 1; k >= 0; k--) pts.push(Rr[2 * k], Rr[2 * k + 1]);
    let area = 0; const m = pts.length / 2;
    for (let a = 0, b = m - 1; a < m; b = a++) area += (pts[2 * b] - pts[2 * a]) * (pts[2 * b + 1] + pts[2 * a + 1]);
    if (area > 0) { path.moveTo(pts[0], pts[1]); for (let k = 1; k < m; k++) path.lineTo(pts[2 * k], pts[2 * k + 1]); }
    else { path.moveTo(pts[2 * m - 2], pts[2 * m - 1]); for (let k = m - 2; k >= 0; k--) path.lineTo(pts[2 * k], pts[2 * k + 1]); }
    path.closePath();
    for (const k of [0, n - 1]) { const r = pw((Wd[k] * f + add) / 2); path.moveTo(P[2 * k] + r, P[2 * k + 1]); path.arc(P[2 * k], P[2 * k + 1], r, 0, Math.PI * 2, false); path.closePath(); }
  }

  /* ---------- LAEA forward projection (copy of map.js project(): lat0 40, lon0 15, WGS84) for lakeAt ---------- */
  const PJ = (() => {
    const D2R = Math.PI / 180, A = 6378137, FL = 1 / 298.257223563, E2 = FL * (2 - FL), E = Math.sqrt(E2);
    const qfn = s => { const es = E * s; return (1 - E2) * (s / (1 - es * es) - (1 / (2 * E)) * Math.log((1 - es) / (1 + es))); };
    const QP = qfn(1), PHI0 = 40 * D2R, LAM0 = 15 * D2R, SB1 = qfn(Math.sin(PHI0)) / QP, CB1 = Math.sqrt(1 - SB1 * SB1);
    const RQ = A * Math.sqrt(QP / 2), DD = A * (Math.cos(PHI0) / Math.sqrt(1 - E2 * Math.sin(PHI0) ** 2)) / (RQ * CB1);
    return (lon, lat) => {
      const lam = lon * D2R - LAM0, sb = qfn(Math.sin(lat * D2R)) / QP, cb = Math.sqrt(Math.max(0, 1 - sb * sb)), cl = Math.cos(lam);
      const B = RQ * Math.sqrt(2 / (1 + SB1 * sb + CB1 * cb * cl));
      return [B * DD * cb * Math.sin(lam), (B / DD) * (CB1 * sb - SB1 * cb * cl)];
    };
  })();
  const inRings = (rings, x, y) => { let inside = false; for (const r of rings) { const n = r.length / 2; for (let a = 0, b = n - 1; a < n; b = a++) { const xa = r[2 * a], ya = r[2 * a + 1], xb = r[2 * b], yb = r[2 * b + 1]; if ((ya > y) !== (yb > y) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) inside = !inside; } } return inside; };
  const lakeInfo = l => ({ name: l.na || l.n, modern: l.n, ancient_name: l.na || null, pid: l.pid, km2: l.km2, status: l.status, source: l.source, note: l.note, ancient: l.ancient, hex: !!l.hex,
    nameNote: l.na ? (l.ancient ? 'ancient lake (name attested)' : 'ancient name: Barrington Atlas (AWMC)') : 'modern name (Natural Earth)' });
  /** lake containing world point (x, y) (MODELED shores) or null */
  function lakeAtXY(x, y) {
    if (!W.hydro) return null;
    for (const l of W.hydro.lakes) { const b = l.bb; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (inRings(l.rings, x, y)) return lakeInfo(l); }
    return null;
  }
  /** lake of a cell centred at (x, y): the polygon containing the centre or one of 6 points at .6 R (hexified lakes) */
  function lakeForCell(x, y) {
    const a = lakeAtXY(x, y); if (a) return a;
    for (let k = 0; k < 6; k++) { const t = k * Math.PI / 3, b = lakeAtXY(x + Math.cos(t) * 0.6 * R, y + Math.sin(t) * 0.6 * R); if (b) return b; }
    return null;
  }
  /** nearest river to world point (x, y) within maxD metres (default 8 km): {name, d, x, y, ang (world, rad), frac
   *  (0 source → 1 mouth width fraction), major, status, source} or null */
  function riverNear(x, y, maxD = 8000) {
    if (!W.hydro) return null;
    let best = null, bd = maxD;
    for (let bx = Math.floor((x - maxD) / HBIN); bx <= Math.floor((x + maxD) / HBIN); bx++) for (let by = Math.floor((y - maxD) / HBIN); by <= Math.floor((y + maxD) / HBIN); by++) {
      for (const o of W.hydro.bins.get(bx * 4096 + by) || []) {
        const b = o.bb; if (x < b[0] - bd || x > b[2] + bd || y < b[1] - bd || y > b[3] + bd) continue;
        const P = o.xy;
        for (let k = 0; k + 3 < P.length; k += 2) {
          const ax = P[k], ay = P[k + 1], vx = P[k + 2] - ax, vy = P[k + 3] - ay, l2 = vx * vx + vy * vy || 1;
          const t = clamp(((x - ax) * vx + (y - ay) * vy) / l2, 0, 1), px = ax + vx * t, py = ay + vy * t, d = Math.hypot(x - px, y - py);
          if (d < bd) {
            bd = d; const uu = lerp(o.u[k / 2], o.u[k / 2 + 1], t), seg = k / 2, nv = P.length / 2;
            // v7 polish: the last mj segments are the modeled join to the hex coast (status 'mouth')
            const stt = (o.mj && seg >= nv - 1 - o.mj && W.hydro.status.mouth) || W.hydro.status[o.st] || {};
            best = { name: o.na || o.n, modern: o.n || null, ancient: o.na || null, pid: o.pid, nameNote: o.na ? 'ancient name: Barrington Atlas (AWMC)' : 'modern name (Natural Earth)',
              d, x: px, y: py, ang: Math.atan2(vy, vx), frac: widthFrac(uu), major: o.k === 1,
              status: stt.status || 'modeled: modern course', source: stt.source || 'Natural Earth 10m', note: stt.note || '' };
          }
        }
      }
    }
    return best;
  }

  /* ---------- load ---------- */
  (async () => {
    try {
      const meta = await (await fetch('data/sea.json')).json();
      const blob = await (await fetch('data/sea.png')).blob();
      let bmp;
      try { bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); }
      catch { bmp = new Image(); bmp.src = URL.createObjectURL(blob); await bmp.decode(); }
      const cv = document.createElement('canvas'); cv.width = meta.w; cv.height = meta.h;
      const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      const px = g.getImageData(0, 0, meta.w, meta.h).data;
      W.meta = meta;
      const ras = buildCanvases(meta, px);
      buildLoops(meta, ras);
      applyLakes();
      prepRivers();
      W.ready = true;
      onReady?.();
    } catch (e) { console.error('[water] backdrop unavailable', e); }
  })();
  // hydro.json (pipeline/build_hydro.py): real rivers, lakes and coast overrides; until it loads, map.js keeps drawing
  // the hex-centre river chains (fallback)
  fetch('data/detail/hydro.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(J => { buildHydro(J); applyLakes(); prepRivers(); onReady?.(); })
    .catch(e => console.warn('[water] hydro.json unavailable', e.message || e));

  return {
    get ready() { return W.ready; },
    _state: W,
    drawBackdrop, drawShore,
    /** Smoothed land region of tile T (same Path2D the shore pass uses; world coords, even-odd) or null. */
    landClip(T) { if (!W.ready) return null; const G = geomFor(T); return G.land.any ? G.land.fill : null; },
    /** for debugging / other modules: is this world point on (smoothed-hex) land? (cell classification) */
    get hydroReady() { return !!W.hydro && W.ready; },
    /** tapered river ribbons into tile T (world transform); false when hydro.json is not loaded (use the fallback) */
    drawRivers,
    /** v7 rivers: major-river fills again above roads / provinces (hexPx < 14), same tile object as drawRivers */
    drawRiversTop,
    /** v7 rivers: world-space mask (Path2D, nonzero) cut out of the ribbons from hexPx minHp (Rome's flower in model mode) */
    setRiverMask(path, bb, minHp, on) { W.riverMask = path ? { path, bb, minHp, on: on || null } : null; },
    /** v7 rivers: lake of a lake cell / hex centred at world (x, y) → lakeAt-like info | null */
    lakeForCell,
    /** v7 rivers: counts of the mouth / lake joins made against the stepped coast (debug, API.md) */
    get riverPrep() { return W.riverPrep || null; },
    /** WP1 read-only: lake at lon/lat → {name, km2, status, source, note, ancient} | null (MODELED shores) */
    lakeAt: (lon, lat) => { const [x, y] = PJ(lon, lat); return lakeAtXY(x, y); },
    lakeAtXY,
    /** WP1 read-only: nearest river to WORLD point (x, y) within maxD m → {name, d, x, y, ang, frac, major, status, source} | null */
    riverNear,
    /** coast overrides (MODELED) for tooltips / docs: [{kind, id, note, status, source}] */
    get coastOverrides() { return W.hydro ? W.hydro.over.map(o => ({ kind: o.kind, id: o.id, note: o.note, status: o.status, source: o.source })) : []; },
    /** v7: grid hex i drawn as a lake cell because a hydro.json lake covers it (its terrain in hexes.json is land) */
    isLakeHex: i => W.lakeHex.has(i),
    lakeHexCount: () => W.lakeHex.size,
    /** v7: sea cell distance from land (0 land/lake, 1 shelf band, 2, ≥ 3) by axial q, r, or null before the raster */
    seaDist: (q, r) => { if (!W.ready) return null; const c = W.cellAt(q, r); return c < 0 ? null : Math.min(W.dist[c], 3); },
    landAtCell: (q, r) => { if (!W.ready) return null; const c = W.cellAt(q, r); return c >= 0 && (W.cls[c] === 1 || W.cls[c] === 2); },
  };
}
