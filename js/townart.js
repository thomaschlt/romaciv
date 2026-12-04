// ROMACIV — town art: the paved block pad, procedural roofscape boxes (band-batched), walls and gates, harbours and
// ships, attested set-pieces (data/detail/setpieces.json), the region-zoom city "crown" and the wonder thumbnails.
// Used by map.js (composeTown / drawTowns / drawWonders) and citylayer.js (crown geometry for banner anchors).
//
// Fidelity (see API.md § Towns):
//  - blocks, streets, plazas, roof palettes, plan type and building heights are MODELED ambience (one sentence in the
//    Almanac; never repeated in tooltips);
//  - set-pieces: the EXISTENCE of each feature is read from a research note (attested / inferred), its OUTLINE is
//    schematic (modeled) and scaled with the town drawing; quotes come from public-domain translations only.

import * as SP from './sprites.js';
import { esc, badgeHTML } from './util.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lt = (c, t) => SP.mix(c, '#fff8ea', t);
const dk = (c, t) => SP.mix(c, '#1c1008', t);

export const OL = SP.COL.ol;
export const PAVE = '#cbb994', STREET = '#8a7a62', KERB = '#e2d6b8', AVENUE = '#d8c79f', SUBLOT = 'rgba(206,192,152,.8)';
export const SEA = '#3f8aa8', HARBOUR = '#4a93b2', LAKE = 'rgb(64,146,202)', QUAY = '#d8c8a8', FOAM = 'rgba(223,241,246,.7)';
export const SHADOW = 'rgba(26,16,8,.26)';
/** v6 (hexcity.js): warm tile shadow colour and Plastico shadow (technique note §3). drawBlocks accepts o.shadowColor. */
export const SHADOW_WARM = 'rgba(46,30,14,.28)', SHADOW_PLASTICO = 'rgba(70,48,24,.22)';

/* ------------------------------------------------------------------ classes, styles, plan types (MODELED) */
// Town class by Civ size: extent of the dense plateau (fraction of the core radius), share of tall insulae, number of
// open squares. Max building height = .5 + .02·size (in units of the drawn block pitch).
export const TOWN_CLASSES = [
  { key: 'vicus', min: 0, ext: 0.6, insula: 0.04, plazas: 0 },
  { key: 'oppidum', min: 6, ext: 0.66, insula: 0.18, plazas: 1 },
  { key: 'urbs', min: 11, ext: 0.72, insula: 0.4, plazas: 1 },
  { key: 'metropolis', min: 17, ext: 0.76, insula: 0.58, plazas: 2 },
  { key: 'caput', min: 25, ext: 0.8, insula: 0.72, plazas: 3 },
];
export function townClass(size) { const s = +size || 0; let c = TOWN_CLASSES[0]; for (const k of TOWN_CLASSES) if (s >= k.min) c = k; return c; }
/** Core radius as a fraction of the hex spacing (same law as the map: Rome 0.7, size 17 ≈ 0.36, size 5 ≈ 0.13). */
export function townFrac(size) { const s = clamp(+size || 3, 1, 30); return 0.07 + 0.63 * Math.pow(s / 30, 1.35); }

// Regional building palettes by province group (MODELED ambience).
export const TOWN_STYLES = {
  west: { key: 'west', roof: '#b4583a', roof2: '#c26845', walls: ['#e7c08a', '#e0a96f', '#ead1a2', '#d9a066'], hip: true, garden: true },
  greek: { key: 'greek', roof: '#c9805a', roof2: '#b9714c', walls: ['#efe6d2', '#e6dcc3', '#f4eddc', '#ddd0b4'], hip: true, garden: true },
  arid: { key: 'arid', roof: '#d8c39a', roof2: '#cdb68a', walls: ['#cfa874', '#d9b98a', '#c49a66', '#e0c79a'], hip: false, garden: false },
  north: { key: 'north', roof: '#7d6a55', roof2: '#8b7761', walls: ['#d9c7a0', '#c9b48c', '#cdb58e', '#e0d2b0'], hip: true, garden: true },
  marble: { key: 'marble', roof: '#c9805a', roof2: '#d9cbb0', walls: ['#f2ece0', '#ebe3d2', '#f6f1e6', '#e4dac6'], hip: true, garden: true },
};
const RX_ARID = /Aegypt|Africa|Numidia|Mauretania|Cyren|Syria|Arabia|Iudaea|Palaestin|Mesopotamia/i;
const RX_GREEK = /Acha[ei]|Asia|Macedon|Thrac|Bithyn|Lycia|Cilicia|Cappadoc|Galatia|Creta|Epir|Cyprus/i;
const RX_NORTH = /Germania|Raetia|Noricum|Pannonia|Moesia|Dacia|Britannia|Belgica/i;
export function townStyle(cc) {
  const p = String(cc?.province || '');
  if (RX_ARID.test(p)) return TOWN_STYLES.arid;
  if (RX_GREEK.test(p)) return TOWN_STYLES.greek;
  if (RX_NORTH.test(p)) return TOWN_STYLES.north;
  return TOWN_STYLES.west;
}
/** Plan type: colonia → strict orthogonal; Greek polis → Hippodamian grid (rotated by hash); others → organic. */
export function planOf(cc, style) {
  const legal = String(cc?.legal_status || '').replace(/\?$/, '');
  if (legal === 'colonia') return 'orth';
  if (style.key === 'greek') return 'hippo';
  return 'organic';
}

/* ------------------------------------------------------------------ region-zoom crown (cities of size ≥ 12) */
/** @deprecated v6: the crowns are replaced by hexcity.js mini tiles (SPEC §3); kept for compatibility. */
// crown size grows a little with the zoom (a capital should read as a city, not a token, as you approach)
export function crownPx(size, hp = 10) { return Math.round(clamp(13 + (+size || 0) * 0.9, 18, 40) * clamp(0.75 + hp / 40, 0.75, 1.35)); }
/** @deprecated v6 (see crownPx). */
export function crownMinHp(size) { const s = +size || 0; return s >= 25 ? 2.6 : s >= 18 ? 4 : s >= 12 ? 6 : Infinity; }
/** @deprecated v6: use hexcity.js lod(rec, hexPx). {fabric, crown} alphas of a town of this size at hexPx hp (rp = core radius in screen px). */
export function townLod(size, hp) {
  const rp = townFrac(size) * hp;
  if ((+size || 0) < 12) return { fabric: clamp((rp - 5) / 3, 0, 1), crown: 0, rp, px: 0 };
  const px = crownPx(size, hp);
  const fabric = rp >= 5 ? clamp((rp - px * 0.45) / (px * 0.2), 0, 1) : 0;
  const crown = (1 - fabric) * clamp((hp - crownMinHp(size)) / 0.8, 0, 1);
  return { fabric, crown, rp, px };
}

/* ------------------------------------------------------------------ geometry helpers */
export function pointInPoly(x, y, P) {
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function distToLine(x, y, L) {
  let best = Infinity;
  for (let k = 0; k + 1 < L.length; k++) {
    const [ax, ay] = L[k], [bx, by] = L[k + 1], vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy || 1;
    const t = clamp(((x - ax) * vx + (y - ay) * vy) / L2, 0, 1); best = Math.min(best, Math.hypot(ax + vx * t - x, ay + vy * t - y));
  }
  return best;
}
export function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  up.pop(); lo.pop(); return lo.concat(up);
}
const centroid = P => { let x = 0, y = 0; for (const q of P) { x += q[0]; y += q[1]; } return [x / P.length, y / P.length]; };
function polyArea(P) { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return Math.abs(a / 2); }
function segInter(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + r[0] * t, a[1] + r[1] * t] : null;
}
export { segInter };

/* ------------------------------------------------------------------ parcels (deterministic block subdivision) */
// A level-0 block (unit square, coords −0.5…0.5) splits into 2 or 4 parcels per level (seeded by the block id),
// so the layout is identical at every zoom: zooming in only reveals the next level.
const PARCELS = new Map();
export function parcels(seed, d) {
  const key = (seed % 509) * 4 + d; let out = PARCELS.get(key); if (out) return out;
  let list = [{ cu: 0, cv: 0, su: 1, sv: 1 }];
  let h = (seed % 509) * 2654435761 >>> 0;
  const nx = () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
  for (let l = 0; l < d; l++) {
    const nl = [];
    for (const p of list) {
      const r = nx();
      if (r < 0.45) { // 4 parcels
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) nl.push({ cu: p.cu + a * p.su / 4, cv: p.cv + b * p.sv / 4, su: p.su / 2, sv: p.sv / 2 });
      } else { // 2 parcels along the longer side (or random when square)
        const alongU = p.su > p.sv * 1.2 || (p.su >= p.sv * 0.8 && r < 0.72);
        const f = 0.4 + nx() * 0.2; // uneven split
        if (alongU) { const w1 = p.su * f, w2 = p.su - w1; nl.push({ cu: p.cu - p.su / 2 + w1 / 2, cv: p.cv, su: w1, sv: p.sv }, { cu: p.cu + p.su / 2 - w2 / 2, cv: p.cv, su: w2, sv: p.sv }); }
        else { const w1 = p.sv * f, w2 = p.sv - w1; nl.push({ cu: p.cu, cv: p.cv - p.sv / 2 + w1 / 2, su: p.su, sv: w1 }, { cu: p.cu, cv: p.cv + p.sv / 2 - w2 / 2, su: p.su, sv: w2 }); }
      }
    }
    list = nl;
  }
  out = list.map((p, k) => ({ ...p, r: ((seed * 31 + k * 977) % 1000) / 1000 }));
  PARCELS.set(key, out); return out;
}

/* ------------------------------------------------------------------ boxes (band-batched painter) */
// box: {y (ground anchor, canvas), q: [x0,y0,…,x3,y3] footprint (canvas), h (px), wall, top, ridge (bool), atrium (bool),
//       flat (bool: no extrusion, top only)}; items: {y, draw(c)} drawn in the same back-to-front sweep.
const colCache = new Map();
function sideCols(wall) { let v = colCache.get(wall); if (!v) { v = [wall, dk(wall, 0.26)]; colCache.set(wall, v); } return v; }
export function drawBlocks(c, boxes, items, o = {}) {
  const band = Math.max(3, o.band || 8), lw = o.lw ?? 0.6, win = !!o.win;
  boxes.sort((a, b) => a.y - b.y); items.sort((a, b) => a.y - b.y);
  // cast shadows (one path): footprint pushed towards the lower right by the height
  if (o.shadows !== false) {
    const sh = new Path2D();
    for (const b of boxes) {
      if (!(b.h > 0.6)) continue; const q = b.q, dx = b.h * 0.55, dy = b.h * 0.22;
      sh.moveTo(q[0] + dx, q[1] + dy); sh.lineTo(q[2] + dx, q[3] + dy); sh.lineTo(q[4] + dx, q[5] + dy); sh.lineTo(q[6] + dx, q[7] + dy); sh.closePath();
    }
    c.fillStyle = o.shadowColor || SHADOW; c.fill(sh);
  }
  let i = 0, j = 0; const nb = boxes.length, ni = items.length;
  const fills = new Map(); let outline = null, ridges = null, atria = null, wins = null;
  const add = (col, f) => { let p = fills.get(col); if (!p) { p = []; fills.set(col, p); } p.push(f); };
  while (i < nb || j < ni) {
    const y0 = Math.min(i < nb ? boxes[i].y : Infinity, j < ni ? items[j].y : Infinity), yEnd = y0 + band;
    fills.clear(); outline = new Path2D(); ridges = null; atria = null; wins = null;
    const sides = [], tops = [];
    for (; i < nb && boxes[i].y < yEnd; i++) {
      const b = boxes[i], q = b.q, h = b.flat ? 0 : b.h;
      const cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
      if (h > 0.4) {
        const [lit, dark] = sideCols(b.wall);
        for (let k = 0; k < 4; k++) {
          const ax = q[2 * k], ay = q[2 * k + 1], bx = q[(2 * k + 2) % 8], by = q[(2 * k + 3) % 8];
          let nx = by - ay, ny = -(bx - ax); const mx = (ax + bx) / 2 - cx, my = (ay + by) / 2 - cy;
          if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
          const L = Math.hypot(nx, ny) || 1; if (ny / L < 0.06) continue;
          const f = [ax, ay, bx, by, bx, by - h, ax, ay - h];
          sides.push([nx < 0 ? lit : dark, f]);
          if (win && h >= 5 && Math.hypot(bx - ax, by - ay) >= 5) {
            wins ||= new Path2D();
            for (let z = h * 0.38; z < h - 1.6; z += Math.max(3.2, h * 0.3)) { wins.moveTo(ax + (bx - ax) * 0.15, ay + (by - ay) * 0.15 - z); wins.lineTo(ax + (bx - ax) * 0.85, ay + (by - ay) * 0.85 - z); }
          }
        }
      }
      const t = [q[0], q[1] - h, q[2], q[3] - h, q[4], q[5] - h, q[6], q[7] - h];
      tops.push([b.top, t]);
      if (b.ridge && h > 0.4) {
        // hip roof ridge along the longer axis
        const e1 = Math.hypot(q[2] - q[0], q[3] - q[1]), e2 = Math.hypot(q[4] - q[2], q[5] - q[3]);
        const tcx = cx, tcy = cy - h;
        let ux, uy; if (e1 >= e2) { ux = (q[2] - q[0]) / 2; uy = (q[3] - q[1]) / 2; } else { ux = (q[4] - q[2]) / 2; uy = (q[5] - q[3]) / 2; }
        const k2 = Math.max(0, 1 - Math.min(e1, e2) / Math.max(e1, e2)) * 0.9 + 0.08;
        ridges ||= new Path2D(); ridges.moveTo(tcx - ux * k2, tcy - uy * k2); ridges.lineTo(tcx + ux * k2, tcy + uy * k2);
      }
      if (b.atrium) {
        atria ||= new Path2D(); const s = 0.28;
        atria.moveTo(cx + (q[0] - cx) * s, cy - h + (q[1] - cy) * s); for (let k = 1; k < 4; k++) atria.lineTo(cx + (q[2 * k] - cx) * s, cy - h + (q[2 * k + 1] - cy) * s); atria.closePath();
      }
    }
    if (sides.length || tops.length) {
      for (const [col, f] of sides) add(col, f);
      for (const [col, p] of fills) { const P = new Path2D(); for (const f of p) { P.moveTo(f[0], f[1]); P.lineTo(f[2], f[3]); P.lineTo(f[4], f[5]); P.lineTo(f[6], f[7]); P.closePath(); } outline.addPath(P); c.fillStyle = col; c.fill(P); }
      if (wins) { c.strokeStyle = 'rgba(58,36,22,.5)'; c.lineWidth = 0.7; c.stroke(wins); }
      fills.clear();
      for (const [col, f] of tops) add(col, f);
      for (const [col, p] of fills) { const P = new Path2D(); for (const f of p) { P.moveTo(f[0], f[1]); P.lineTo(f[2], f[3]); P.lineTo(f[4], f[5]); P.lineTo(f[6], f[7]); P.closePath(); } outline.addPath(P); c.fillStyle = col; c.fill(P); }
      if (lw > 0) { c.lineWidth = lw; c.strokeStyle = OL; c.lineJoin = 'round'; c.stroke(outline); }
      if (ridges) { c.lineWidth = Math.max(0.6, lw); c.strokeStyle = 'rgba(80,30,16,.55)'; c.stroke(ridges); }
      if (atria) { c.fillStyle = 'rgba(70,48,30,.75)'; c.fill(atria); }
    }
    for (; j < ni && items[j].y < yEnd; j++) { try { items[j].draw(c); } catch (e) { console.error('[townart] item', e); } }
  }
}
/** One extruded box drawn immediately (walls, quays, moles, crown). q = canvas footprint [x0,y0,…]. */
export function boxNow(c, q, h, wall, top, lw = 0.6) {
  const [lit, dark] = sideCols(wall);
  const cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  c.lineJoin = 'round'; c.lineWidth = lw; c.strokeStyle = OL;
  if (h > 0.3) for (let k = 0; k < 4; k++) {
    const ax = q[2 * k], ay = q[2 * k + 1], bx = q[(2 * k + 2) % 8], by = q[(2 * k + 3) % 8];
    let nx = by - ay, ny = -(bx - ax); const mx = (ax + bx) / 2 - cx, my = (ay + by) / 2 - cy;
    if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
    if (ny / (Math.hypot(nx, ny) || 1) < 0.06) continue;
    c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.lineTo(bx, by - h); c.lineTo(ax, ay - h); c.closePath();
    c.fillStyle = nx < 0 ? lit : dark; c.fill(); if (lw) c.stroke();
  }
  c.beginPath(); c.moveTo(q[0], q[1] - h); c.lineTo(q[2], q[3] - h); c.lineTo(q[4], q[5] - h); c.lineTo(q[6], q[7] - h); c.closePath();
  c.fillStyle = top || lt(wall, 0.2); c.fill(); if (lw) c.stroke();
}
/** Quad of a thick segment a→b (canvas), half-width hw. */
export function segQuad(a, b, hw) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L * hw, ny = dx / L * hw;
  return [a[0] + nx, a[1] + ny, b[0] + nx, b[1] + ny, b[0] - nx, b[1] - ny, a[0] - nx, a[1] - ny];
}
/** Depth items of an extruded polyline (walls, quays, moles): one item per segment. */
export function lineItems(items, pts, hw, h, wall, top, o = {}) {
  for (let k = 0; k + 1 < pts.length; k++) {
    if (o.mask && !o.mask[k]) continue;
    const a = pts[k], b = pts[k + 1];
    if (o.ruin) { // broken run: a few short pieces
      for (let t = 0; t < 1; t += 0.34) { const t1 = t + 0.14 + ((k * 7 + t * 13) % 3) * 0.04; const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], q = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]; items.push({ y: (p[1] + q[1]) / 2, draw: c => boxNow(c, segQuad(p, q, hw), h * 0.55, wall, top, 0.5) }); }
      continue;
    }
    const q = segQuad(a, b, hw);
    items.push({ y: Math.max(a[1], b[1]), draw: c => boxNow(c, q, h, wall, top, o.lw ?? 0.6) });
    if (o.towers && k % 4 === 0) { const s = hw * 2.4; const tq = [a[0] - s, a[1] - s * 0.6, a[0] + s, a[1] - s * 0.6, a[0] + s, a[1] + s * 0.6, a[0] - s, a[1] + s * 0.6]; items.push({ y: a[1] + 0.01, draw: c => boxNow(c, tq, h * 1.45, wall, top) }); }
  }
}

/* ------------------------------------------------------------------ ground pad */
/** pad = {cells: Path2D (street colour, union of level-0 cells), foots: Path2D (paving), subs: Path2D, plazas: Path2D} */
export function drawPad(c, pad) {
  c.save();
  c.shadowColor = 'rgba(52,38,20,.55)'; c.shadowBlur = 2.5;
  c.fillStyle = STREET; c.fill(pad.cells);
  c.restore();
  c.fillStyle = SUBLOT; c.fill(pad.subs);
  c.fillStyle = PAVE; c.fill(pad.foots);
  if (pad.plazas) { c.fillStyle = KERB; c.fill(pad.plazas); c.lineWidth = 0.6; c.strokeStyle = 'rgba(120,100,70,.6)'; c.stroke(pad.plazas); }
}

/* ------------------------------------------------------------------ set-pieces (data/detail/setpieces.json) */
let SPD = null, spLoading = null;
export function setpiecesLoaded() { return !!SPD; }
export function loadSetpieces(load) {
  if (SPD || spLoading) return spLoading || Promise.resolve(SPD);
  spLoading = load('detail/setpieces').then(j => { SPD = j || { cities: {} }; return SPD; }).catch(e => { console.warn('[townart] setpieces unavailable', e?.message || e); SPD = { cities: {} }; return SPD; });
  return spLoading;
}
export function setpiecesFor(id) { return SPD?.cities?.[id] || null; }
/** Core outline of a set-piece city (feature role 'core'): {a_m, b_m, rot_deg} or null. */
export function coreFeature(rec) { const f = rec?.features?.find(x => x.role === 'core' && x.geom?.type === 'ellipse'); return f ? f.geom : null; }

const FEATURE_EN = { ellipse: 'City plan', mole: 'Mole', basin: 'Harbour', island: 'Island', lake: 'Lake', avenue: 'Avenue', wall: 'Wall', gate: 'Gate', district: 'Quarter', necropolis: 'Necropolis', lighthouse: 'Lighthouse', canal: 'Canal' };
function ellPts(cx, cy, a, b, rot, n = 40) { const out = [], c = Math.cos(rot), s = Math.sin(rot); for (let k = 0; k < n; k++) { const t = k / n * TAU, x = Math.cos(t) * a, y = Math.sin(t) * b; out.push([cx + x * c - y * s, cy + x * s + y * c]); } return out; }
/**
 * World geometry of a city's set-pieces. tf(lon, lat) → world [x, y] already includes the town magnification M.
 * Returns {feats, water, land, canals, zones, wonderIds, shore, clipR, hasHarbour, hasWall, ships, hits}.
 */
export function buildSetpiece(rec, tf, M, coreR, cx, cy, seed) {
  const r = SP.rng('sp:' + seed);
  const S = { feats: [], water: [], land: [], landBlocks: [], canals: [], zones: [], wonderIds: new Set(), shore: null, clipR: coreR * 1.35, hasHarbour: false, hasWall: false, ships: [], M };
  const far = [];
  if (rec.shore?.sea?.length) S.shore = rec.shore.sea.map(p => tf(p[0], p[1]));
  for (const f of rec.features || []) {
    const g = f.geom; if (!g) continue;
    const o = { f, kind: f.feature };
    if (g.type === 'polygon') o.poly = g.coords.map(p => tf(p[0], p[1]));
    else if (g.type === 'line') { o.line = g.coords.map(p => tf(p[0], p[1])); o.w = Math.max((g.width_m || 60) * M, coreR * 0.012); }
    else if (g.type === 'point') o.pt = tf(g.coords[0], g.coords[1]);
    else if (g.type === 'ellipse') { const c0 = tf(g.center[0], g.center[1]); o.poly = ellPts(c0[0], c0[1], g.a_m * M, g.b_m * M, (g.rot_deg || 0) * Math.PI / 180); o.c = c0; }
    else if (g.type === 'circle') { const c0 = tf(g.center[0], g.center[1]); o.c = c0; o.rr = g.r_m * M; o.ir = (g.island_r_m || 0) * M; }
    else if (g.type === 'hexagon') { const c0 = tf(g.center[0], g.center[1]), R = g.side_m * M, a0 = (g.rot_deg || 0) * Math.PI / 180; o.poly = [0, 1, 2, 3, 4, 5].map(k => [c0[0] + Math.cos(a0 + k * Math.PI / 3) * R, c0[1] + Math.sin(a0 + k * Math.PI / 3) * R]); o.c = c0; }
    else if (g.type === 'rect') { const c0 = tf(g.center[0], g.center[1]), a = (g.rot_deg || 0) * Math.PI / 180, w = g.w_m * M / 2, h = g.h_m * M / 2, ca = Math.cos(a), sa = Math.sin(a); o.poly = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [c0[0] + x * ca - y * sa, c0[1] + x * sa + y * ca]); o.c = c0; }
    // legibility floor for small attested features (schematic outline enlarged, still modeled)
    if (f.min_frac) {
      const want = f.min_frac * coreR;
      if (o.rr !== undefined && o.rr < want) { const k = want / o.rr; o.rr *= k; o.ir *= k; }
      else if (o.poly) { const c0 = o.c || centroid(o.poly), rad = Math.sqrt(polyArea(o.poly) / Math.PI); if (rad < want) { const k = want / rad; o.poly = o.poly.map(([x, y]) => [c0[0] + (x - c0[0]) * k, c0[1] + (y - c0[1]) * k]); } }
    }
    if (o.rr !== undefined) o.poly = ellPts(o.c[0], o.c[1], o.rr, o.rr, 0, 36);
    // masks
    if (f.feature === 'lake' && o.poly) S.water.push(o.poly);
    if (f.feature === 'basin' && o.poly) { S.water.push(o.poly); S.hasHarbour = true; }
    if (f.feature === 'basin' && o.line) S.hasHarbour = true;
    if (f.feature === 'canal' && o.line) S.canals.push({ line: o.line, w: o.w });
    if (f.feature === 'island' && o.poly) { S.land.push(o.poly); if (f.blocks) S.landBlocks.push(o.poly); }
    if (o.ir) { o.island = ellPts(o.c[0], o.c[1], o.ir, o.ir, 0, 24); S.land.push(o.island); }
    if (f.feature === 'wall' && f.role !== 'ruin') S.hasWall = true;
    if ((f.feature === 'district' || f.feature === 'necropolis') && o.poly) S.zones.push({ poly: o.poly, role: f.feature === 'necropolis' ? 'necropolis' : f.role || 'district' });
    if (f.wonder_id) S.wonderIds.add(f.wonder_id);
    // hit circles (world)
    o.hits = [];
    if (o.pt) o.hits.push([o.pt[0], o.pt[1], coreR * 0.07]);
    else if (o.line) { let L = 0; for (let k = 0; k + 1 < o.line.length; k++) L += Math.hypot(o.line[k + 1][0] - o.line[k][0], o.line[k + 1][1] - o.line[k][1]); const n = clamp(Math.round(L / (coreR * 0.08)), 2, 14); for (let k = 0; k <= n; k++) { const p = alongLine(o.line, k / n * L); o.hits.push([p[0], p[1], Math.max(o.w * 1.2, coreR * 0.04)]); } }
    else if (o.poly) { const c0 = o.c || centroid(o.poly), rad = Math.sqrt(polyArea(o.poly) / Math.PI); o.hits.push([c0[0], c0[1], Math.min(rad * 0.85, coreR * (f.feature === 'lake' ? 0.25 : 0.6))]); }
    const pts = o.poly || o.line || (o.pt ? [o.pt] : []); for (const p of pts) far.push(Math.hypot(p[0] - cx, p[1] - cy));
    S.feats.push(o);
  }
  // keep the drawn extent bounded (long walls, far lakes): features are clipped to clipR
  const fmax = far.length ? Math.min(Math.max(...far.filter(d => d < coreR * 1.7)), coreR * 1.7) : 0;
  S.clipR = Math.max(coreR * 1.3, Math.min(fmax + coreR * 0.12, coreR * 1.75));
  // moored ships (MODELED decor; harbours attested)
  const inWater = (x, y) => (S.shore && pointInPoly(x, y, S.shore) || S.water.some(P => pointInPoly(x, y, P))) && !S.land.some(P => pointInPoly(x, y, P)) && Math.hypot(x - cx, y - cy) < S.clipR * 0.9;
  for (const o of S.feats) {
    const n = o.f.ships | 0; if (!n) continue;
    const war = o.f.ship_kind === 'war';
    if (o.poly) {
      const [x0, y0, x1, y1] = bboxOf(o.poly);
      let made = 0; for (let t = 0; t < 120 && made < n; t++) {
        const x = x0 + (x1 - x0) * r(), y = y0 + (y1 - y0) * r();
        if (!pointInPoly(x, y, o.poly) || !inWater(x, y)) continue;
        if (S.ships.some(s => Math.hypot(s.x - x, s.y - y) < coreR * 0.05)) continue;
        S.ships.push({ x, y, kind: war ? (made % 2 ? 'liburna' : 'trireme') : 'merchant', v: (seed + made * 7) % 6, flip: r() < 0.5, ph: r() * TAU }); made++;
      }
    } else if (o.line) {
      let L = 0; for (let k = 0; k + 1 < o.line.length; k++) L += Math.hypot(o.line[k + 1][0] - o.line[k][0], o.line[k + 1][1] - o.line[k][1]);
      for (let m = 0; m < n; m++) {
        const s = (m + 0.5) / n * L, p = alongLine(o.line, s), q = alongLine(o.line, Math.min(L, s + L * 0.02)), dx = q[0] - p[0], dy = q[1] - p[1], D = Math.hypot(dx, dy) || 1;
        const off = coreR * (0.045 + 0.03 * (m % 2));
        for (const sg of [1, -1]) { const x = p[0] - dy / D * off * sg, y = p[1] + dx / D * off * sg; if (inWater(x, y)) { S.ships.push({ x, y, kind: war ? 'trireme' : 'merchant', v: (seed + m * 5) % 6, flip: m % 2 === 1, ph: r() * TAU }); break; } }
      }
    }
  }
  return S;
}
function bboxOf(P) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of P) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; }
export function alongLine(L, s) {
  for (let k = 0; k + 1 < L.length; k++) { const a = L[k], b = L[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (s <= l || k === L.length - 2) { const t = l ? clamp(s / l, 0, 1) : 0; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; } s -= l; }
  return L[L.length - 1];
}

/** Ground pass of the set-pieces: water apron (shore), lakes, basins, islands, hills, quarters, avenues, canals. */
export function drawSetpieceGround(c, S, X, Y, o) {
  const path = P => { const p = new Path2D(); P.forEach(([x, y], k) => (k ? p.lineTo(X(x), Y(y)) : p.moveTo(X(x), Y(y)))); p.closePath(); return p; };
  const cx = o.cx, cy = o.cy, clipR = S.clipR * o.kT;
  // 1. water (apron + lakes + basins) on its own layer, faded at the clip radius so it melts into the map
  const W = c.canvas.width, H = c.canvas.height, dpr = o.dpr || 1;
  const wl = document.createElement('canvas'); wl.width = W; wl.height = H;
  const w = wl.getContext('2d'); w.setTransform(dpr, 0, 0, dpr, 0, 0); w.lineJoin = w.lineCap = 'round';
  let any = false;
  if (S.shore) { const p = path(S.shore); w.fillStyle = SEA; w.fill(p); w.strokeStyle = FOAM; w.lineWidth = 1.4; w.stroke(p); any = true; }
  for (const f of S.feats) {
    if (f.kind === 'lake' && f.poly) { const p = path(f.poly); w.fillStyle = LAKE; w.fill(p); w.strokeStyle = FOAM; w.lineWidth = 1.1; w.stroke(p); any = true; }
  }
  if (any) {
    w.globalCompositeOperation = 'destination-in';
    // fade well inside both the clip radius and the town canvas (no straight cut at the canvas edge), and close to the
    // centre, where the map's own coastal water has about the apron's colour (no lighter disc on the deep sea)
    // v7: when the caller gives the hex (o.hexR, o.hcx, o.hcy: a hexcity tile, clipped to its hex), the attested shore
    // stays crisp inside the hex and only its outer rim (0.84–0.97 R) melts into the map; the old wide radial fade read
    // as a soft blue blob (Carthage's harbours)
    const edge = Math.min(cx, cy, W / dpr - cx, H / dpr - cy), R2 = Math.max(10, Math.min(clipR, edge));
    const gr = o.hexR ? w.createRadialGradient(o.hcx, o.hcy, o.hexR * 0.84, o.hcx, o.hcy, o.hexR * 0.99) : w.createRadialGradient(cx, cy, R2 * 0.45, cx, cy, R2 * 0.92);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    w.fillStyle = gr; w.fillRect(0, 0, W / dpr, H / dpr);
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(wl, 0, 0); c.restore();
  }
  wl.width = wl.height = 0; // release now (WebKit counts canvases against a global limit until they are collected)
  // 2. islands and hills (land on top of the water)
  for (const f of S.feats) {
    if (f.kind === 'island' && f.poly) { const p = path(f.poly); c.fillStyle = '#d9c9a0'; c.fill(p); c.lineWidth = 1; c.strokeStyle = 'rgba(70,52,30,.75)'; c.stroke(p); }
    if (f.kind === 'district' && f.poly && (f.f.role === 'hill' || f.f.role === 'acropolis')) {
      const p = path(f.poly); c.save(); c.shadowColor = 'rgba(40,28,14,.5)'; c.shadowBlur = 3; c.shadowOffsetX = 1.5; c.shadowOffsetY = 1.5;
      c.fillStyle = f.f.role === 'acropolis' ? '#c9b48a' : '#9fae6a'; c.fill(p); c.restore();
      c.lineWidth = 1; c.strokeStyle = 'rgba(60,44,24,.7)'; c.stroke(p);
    }
  }
}
/** Surface pass after the pad: quarters (tint), necropolis ground, avenues, canals and basin water. */
export function drawSetpieceSurface(c, S, X, Y, o) {
  const path = P => { const p = new Path2D(); P.forEach(([x, y], k) => (k ? p.lineTo(X(x), Y(y)) : p.moveTo(X(x), Y(y)))); p.closePath(); return p; };
  const line = L => { const p = new Path2D(); L.forEach(([x, y], k) => (k ? p.lineTo(X(x), Y(y)) : p.moveTo(X(x), Y(y)))); return p; };
  const k = o.kT;
  for (const f of S.feats) {
    if (f.kind === 'district' && f.poly && (f.f.role === 'palace' || f.f.role === 'monumental')) {
      const p = path(f.poly); c.fillStyle = f.f.role === 'palace' ? 'rgba(244,236,214,.55)' : 'rgba(170,190,120,.35)'; c.fill(p);
      c.setLineDash([3, 2]); c.lineWidth = 1; c.strokeStyle = 'rgba(120,96,60,.7)'; c.stroke(p); c.setLineDash([]);
    }
    if (f.kind === 'necropolis' && f.poly) { const p = path(f.poly); c.fillStyle = 'rgba(176,160,120,.8)'; c.fill(p); c.setLineDash([2, 2]); c.lineWidth = 0.8; c.strokeStyle = 'rgba(90,70,44,.7)'; c.stroke(p); c.setLineDash([]); }
  }
  for (const f of S.feats) {
    if (f.kind === 'avenue' && f.line) { const p = line(f.line), w = Math.max(1.6, f.w * k); c.lineCap = 'round'; c.strokeStyle = 'rgba(90,72,48,.7)'; c.lineWidth = w + 1.4; c.stroke(p); c.strokeStyle = AVENUE; c.lineWidth = w; c.stroke(p); }
    if (f.kind === 'canal' && f.line) { const p = line(f.line), w = Math.max(1.4, f.w * k); c.lineCap = 'butt'; c.strokeStyle = QUAY; c.lineWidth = w + 2; c.stroke(p); c.strokeStyle = HARBOUR; c.lineWidth = w; c.stroke(p); }
    if (f.kind === 'basin' && f.poly) {
      const p = path(f.poly); c.fillStyle = HARBOUR; c.fill(p);
      c.strokeStyle = 'rgba(223,241,246,.45)'; c.lineWidth = 1; c.stroke(p);
      if (f.island) { const q = path(f.island); c.fillStyle = '#d9c9a0'; c.fill(q); c.lineWidth = 0.8; c.strokeStyle = 'rgba(70,52,30,.75)'; c.stroke(q); }
    }
  }
}
/** Depth items of the set-pieces (quays, moles, walls, gates, lighthouses, tombs, ship-sheds). */
export function setpieceItems(S, X, Y, o, items) {
  const k = o.kT, qh = clamp(o.rp * 0.06, 1.4, 6), wh = clamp(o.rp * 0.08, 1.8, 8), dpr = o.dpr;
  const C = L => L.map(([x, y]) => [X(x), Y(y)]);
  for (const f of S.feats) {
    if (f.kind === 'basin' && f.poly) { const P = C(f.poly); P.push(P[0]); lineItems(items, P, Math.max(0.9, o.g * k * 0.05), qh, QUAY, lt(QUAY, 0.15)); if (f.island) { const I = C(f.island); I.push(I[0]); lineItems(items, I, Math.max(0.7, o.g * k * 0.04), qh * 1.2, '#cdb991', '#e2d4b2'); const [ix, iy] = [X(f.c[0]), Y(f.c[1])], s = Math.max(4, f.ir * k * 0.9); items.push({ y: iy + 0.1, draw: c => { const sc = SP.getSprite('horrea', s * 1.4, 1, { dpr }); if (sc) c.drawImage(sc, ix - sc.ax, iy - sc.ay, sc.cssW, sc.cssH); } }); } }
    if (f.kind === 'basin' && f.line) lineItems(items, C(f.line), Math.max(0.9, f.w * k * 0.5), qh, QUAY, lt(QUAY, 0.15));
    if (f.kind === 'mole' && f.line) lineItems(items, C(f.line), Math.max(1, f.w * k * 0.5), qh * 1.1, QUAY, lt(QUAY, 0.15));
    if (f.kind === 'island' && f.poly && !f.f.river_island) { const P = C(f.poly); P.push(P[0]); lineItems(items, P, 0.7, qh * 0.6, '#cdb991', '#e2d4b2', { lw: 0.4 }); }
    if (f.kind === 'wall' && f.line) lineItems(items, C(f.line), Math.max(0.9, f.w * k * 0.5), f.f.role === 'ruin' ? wh * 0.5 : wh, '#d9c494', '#e6d3a4', { towers: f.f.role !== 'ruin', ruin: f.f.role === 'ruin' });
    if (f.kind === 'gate' && f.pt) { const x = X(f.pt[0]), y = Y(f.pt[1]), s = clamp(wh * 3.2, 9, 30); items.push({ y: y + 0.2, draw: c => { const sc = SP.getSprite('gate', s, 0, { dpr }); if (sc) c.drawImage(sc, x - sc.ax, y - sc.ay, sc.cssW, sc.cssH); } }); }
    if (f.kind === 'lighthouse' && f.pt) {
      const x = X(f.pt[0]), y = Y(f.pt[1]), s = clamp(o.rp * 0.3, 14, 120), kind = f.f.wonder_id === 'wd:Q43244' ? 'w_pharos' : 'lighthouse';
      f.drawnW = s;
      items.push({ y: y + 0.5, draw: c => { const sc = SP.getSprite(kind, s, 0, { dpr }); if (sc) c.drawImage(sc, x - sc.ax, y - sc.ay, sc.cssW, sc.cssH); } });
    }
    if (f.kind === 'necropolis' && f.poly) {
      const [x0, y0, x1, y1] = bboxOf(f.poly), r = SP.rng('necro:' + f.f.id), s = Math.max(2, o.g * k * 0.35);
      for (let t = 0; t < 60; t++) {
        const x = x0 + (x1 - x0) * r(), y = y0 + (y1 - y0) * r(); if (!pointInPoly(x, y, f.poly)) continue;
        const X0 = X(x), Y0 = Y(y), q = [X0 - s / 2, Y0 - s * 0.3, X0 + s / 2, Y0 - s * 0.3, X0 + s / 2, Y0 + s * 0.3, X0 - s / 2, Y0 + s * 0.3];
        if (r() < 0.3) items.push({ y: Y0, draw: c => { c.beginPath(); c.ellipse(X0, Y0 - s * 0.9, s * 0.22, s * 0.8, 0, 0, TAU); c.fillStyle = '#3f5a2c'; c.fill(); c.lineWidth = 0.5; c.strokeStyle = OL; c.stroke(); } });
        else items.push({ y: Y0, draw: c => boxNow(c, q, s * (0.4 + 0.5 * ((t * 37) % 7) / 7), '#e8dcc0', '#f2e9d4', 0.5) });
      }
    }
  }
}

/* ------------------------------------------------------------------ ships (MODELED decor at attested harbours) */
const SHIP_CACHE = new Map();
export function shipSprite(kind, px, v = 0, dpr = 1, flip = false) {
  px = Math.max(6, Math.round(px)); const key = kind + '|' + px + '|' + (v % 6) + '|' + dpr + '|' + (flip ? 1 : 0);
  let cv = SHIP_CACHE.get(key); if (cv && cv.width) return cv; // (an unflipped ship is a sprites.js canvas: 0 × 0 once evicted there)
  if (kind !== 'merchant') {
    const sc = SP.getSprite(kind, px * 1.5, v, { dpr }); if (!sc) return null;
    cv = sc;
    if (flip) { const f = document.createElement('canvas'); f.width = sc.width; f.height = sc.height; const g = f.getContext('2d'); g.translate(f.width, 0); g.scale(-1, 1); g.drawImage(sc, 0, 0); f.cssW = sc.cssW; f.cssH = sc.cssH; f.ax = sc.cssW - sc.ax; f.ay = sc.ay; cv = f; }
  } else {
    const W = px * 1.3, H = px * 1.25; cv = document.createElement('canvas'); cv.width = Math.ceil(W * dpr); cv.height = Math.ceil(H * dpr);
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); if (flip) { c.translate(W, 0); c.scale(-1, 1); }
    const cx = W / 2, by = H * 0.8, L = px * 0.55, hb = px * 0.12, lw = Math.max(0.6, px / 30);
    c.lineJoin = 'round'; c.lineWidth = lw; c.strokeStyle = OL;
    c.beginPath(); c.ellipse(cx + 1, by + 1.5, L * 1.05, hb * 0.9, -0.38, 0, TAU); c.fillStyle = 'rgba(223,241,246,.55)'; c.fill();
    c.beginPath(); c.moveTo(cx - L, by - hb * 0.2 + L * 0.35); c.quadraticCurveTo(cx, by + hb * 1.6, cx + L, by - hb * 0.6 - L * 0.35); c.lineTo(cx + L * 0.85, by - hb * 1.8 - L * 0.3); c.quadraticCurveTo(cx, by - hb * 0.6, cx - L * 0.9, by - hb * 1.4 + L * 0.3); c.closePath();
    c.fillStyle = ['#7a4c2a', '#6b4428', '#83552f'][v % 3]; c.fill(); c.stroke();
    // mast + square sail
    const mx = cx - L * 0.05, my = by - hb * 0.9;
    c.beginPath(); c.moveTo(mx, my); c.lineTo(mx, my - px * 0.62); c.strokeStyle = '#4a2f18'; c.lineWidth = Math.max(0.8, px / 22); c.stroke();
    c.beginPath(); c.moveTo(mx - px * 0.2, my - px * 0.56); c.lineTo(mx + px * 0.2, my - px * 0.62); c.quadraticCurveTo(mx + px * 0.25, my - px * 0.4, mx + px * 0.18, my - px * 0.2); c.lineTo(mx - px * 0.2, my - px * 0.15); c.quadraticCurveTo(mx - px * 0.13, my - px * 0.36, mx - px * 0.2, my - px * 0.56); c.closePath();
    c.fillStyle = '#f1e5c7'; c.fill(); c.lineWidth = lw; c.strokeStyle = OL; c.stroke();
    if (v % 2) { c.beginPath(); c.moveTo(mx, my - px * 0.6); c.lineTo(mx + 0.5, my - px * 0.18); c.strokeStyle = 'rgba(160,40,40,.75)'; c.lineWidth = Math.max(1, px / 14); c.stroke(); }
    cv.cssW = W; cv.cssH = H; cv.ax = W / 2; cv.ay = by;
  }
  SHIP_CACHE.set(key, cv); if (SHIP_CACHE.size > 400) SHIP_CACHE.delete(SHIP_CACHE.keys().next().value);
  return cv;
}

/* ------------------------------------------------------------------ crown glyph (region zoom) */
const CROWN_CACHE = new Map();
/** @deprecated v6: replaced by hexcity.js mini tiles. o = {px, style, cls, mon (sprite kind), star, walls, seed} → canvas with .cssW .cssH .ax .ay */
export function crownCanvas(key, o, dpr = 1) {
  const px = Math.round(o.px), k = key + '|' + px + '|' + dpr; let cv = CROWN_CACHE.get(k); if (cv) return cv;
  const W = px * 1.35, H = px * 1.2; cv = document.createElement('canvas'); cv.width = Math.ceil(W * dpr); cv.height = Math.ceil(H * dpr);
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.lineJoin = c.lineCap = 'round';
  const ax = W / 2, ay = H * 0.7, rx = px * 0.47, ry = px * 0.21, st = o.style || TOWN_STYLES.west, r = SP.rng('crown:' + o.seed);
  // shadow + pad
  c.beginPath(); c.ellipse(ax + 2, ay + 2, rx + 1, ry + 1, 0, 0, TAU); c.fillStyle = 'rgba(26,16,8,.3)'; c.fill();
  c.beginPath(); c.ellipse(ax, ay, rx, ry, 0, 0, TAU); c.fillStyle = PAVE; c.fill(); c.lineWidth = 0.9; c.strokeStyle = OL; c.stroke();
  const wallArc = (a0, a1) => { c.beginPath(); c.ellipse(ax, ay, rx * 0.97, ry * 0.97, 0, a0, a1); c.lineWidth = Math.max(2.4, px * 0.07); c.strokeStyle = OL; c.stroke(); c.lineWidth = Math.max(1.4, px * 0.05); c.strokeStyle = '#e6d3a4'; c.stroke(); };
  if (o.walls) wallArc(Math.PI, TAU);
  // roof boxes on an oblique grid, back to front
  const hMax = (0.5 + 0.02 * (o.size || 15)) * px * 0.16, bw = px * 0.095, pts = [];
  for (let j = -3; j <= 3; j++) for (let i = -4; i <= 4; i++) {
    const x = ax + i * bw * 1.15 + (j % 2) * bw * 0.5, y = ay + j * bw * 0.55;
    if (((x - ax) / (rx * 0.86)) ** 2 + ((y - ay) / (ry * 0.8)) ** 2 > 1) continue;
    if (Math.abs(x - ax) < px * 0.17 && y < ay + ry * 0.2) continue; // room for the monument
    pts.push([x, y]);
  }
  const box = (x, y) => { const w = bw * 0.48, d = bw * 0.26, h = hMax * (0.35 + r() * 0.65); const wall = st.walls[(r() * 4) | 0]; boxNow(c, [x - w, y - d, x + w, y - d, x + w, y + d, x - w, y + d], h, wall, st.hip ? st.roof : st.roof, 0.5); };
  pts.sort((a, b) => a[1] - b[1]);
  const back = pts.filter(p => p[1] < ay), front = pts.filter(p => p[1] >= ay);
  for (const p of back) box(p[0], p[1]);
  if (o.mon) { const sc = SP.getSprite(o.mon, px * 0.66, o.seed % 8, { dpr }); if (sc) c.drawImage(sc, ax - sc.ax, ay + ry * 0.15 - sc.ay, sc.cssW, sc.cssH); }
  for (const p of front) box(p[0], p[1]);
  if (o.walls) { wallArc(0, Math.PI); for (const a of [0.35, 1.2, 1.95, 2.8]) { const x = ax + Math.cos(a) * rx * 0.97, y = ay + Math.sin(a) * ry * 0.97, s = Math.max(1.6, px * 0.045); boxNow(c, [x - s, y - s * 0.6, x + s, y - s * 0.6, x + s, y + s * 0.6, x - s, y + s * 0.6], s * 2.2, '#d9c494', '#e6d3a4', 0.6); } }
  if (o.star) starAt(c, ax + rx * 0.86, ay - px * 0.5, Math.max(4, px * 0.13));
  cv.cssW = W; cv.cssH = H; cv.ax = ax; cv.ay = ay;
  CROWN_CACHE.set(k, cv); if (CROWN_CACHE.size > 600) CROWN_CACHE.delete(CROWN_CACHE.keys().next().value);
  return cv;
}
export function starAt(c, x, y, r, fill = '#e6bd55', ring = '#4f3a1b') {
  c.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } c.closePath();
  c.fillStyle = fill; c.fill(); c.lineWidth = Math.max(0.8, r * 0.18); c.strokeStyle = ring; c.stroke();
}

/* ------------------------------------------------------------------ wonder thumbnails (empire / region zoom) */
const THUMB_CACHE = new Map();
export function wonderThumb(w, px, dpr = 1) {
  px = Math.round(px); const key = (w.id || '') + '|' + px + '|' + dpr; let cv = THUMB_CACHE.get(key); if (cv) return cv;
  const pad = Math.ceil(px * 0.22), W = px + pad, H = px + pad; cv = document.createElement('canvas'); cv.width = Math.ceil(W * dpr); cv.height = Math.ceil(H * dpr);
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cx = px / 2, cy = pad + px / 2 - pad * 0.5, R = px / 2 - 1;
  c.beginPath(); c.arc(cx + 1, cy + 1.5, R, 0, TAU); c.fillStyle = 'rgba(0,0,0,.4)'; c.fill();
  const g = c.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R); g.addColorStop(0, '#f6dc8a'); g.addColorStop(1, '#c99a3a');
  c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fillStyle = g; c.fill();
  c.save(); c.beginPath(); c.arc(cx, cy, R - 1, 0, TAU); c.clip();
  const sc = SP.getWonderSprite(w, px * 1.25, { dpr });
  if (sc) c.drawImage(sc, cx - sc.cssW / 2, cy + R * 0.62 - sc.ay, sc.cssW, sc.cssH);
  c.restore();
  c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.lineWidth = 1.6; c.strokeStyle = '#4f3a1b'; c.stroke();
  c.beginPath(); c.arc(cx, cy, R - 1.6, 0, TAU); c.lineWidth = 0.8; c.strokeStyle = 'rgba(255,244,196,.7)'; c.stroke();
  starAt(c, cx + R * 0.82, cy - R * 0.82, Math.max(3.4, px * 0.2), '#fff4c4', '#4f3a1b');
  cv.cssW = W; cv.cssH = H; cv.cx = cx; cv.cy = cy;
  THUMB_CACHE.set(key, cv); if (THUMB_CACHE.size > 300) THUMB_CACHE.delete(THUMB_CACHE.keys().next().value);
  return cv;
}
/** Small ★ medallion for the other wonders (≥ 9 px). */
export function starMedallion(c, x, y, r) {
  c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = 'rgba(58,40,14,.92)'; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#e6bd55'; c.stroke();
  starAt(c, x, y, r * 0.62, '#e6bd55', 'rgba(40,26,8,.9)');
}

/* ------------------------------------------------------------------ names and labels */
export const LATIN_WONDER = {
  'wd:Q10285': 'Amphitheatrum Flavium', 'wd:Q207808': 'Circus Maximus', 'wd:Q944814': 'Theatrum Pompei', 'wd:Q659138': 'Theatrum Marcelli',
  'wd:Q43244': 'Pharos', 'wd:Q622943': 'Aqua Marcia', 'wd:Q622930': 'Aqua Claudia', 'wd:Q536769': 'Aqua Alsietina', 'wd:Q476787': 'Aqua Iulia', 'wd:Q600139': 'Aqua Virgo',
};
export const LATIN_KIND = { forum: 'Forum', basilica: 'Basilica', baths: 'Thermae', theatre: 'Theatrum', amphitheatre: 'Amphitheatrum', circus: 'Circus', temple: 'Templum', odeon: 'Odeum', library: 'Bibliotheca', aqueduct: 'Aquaeductus', arch: 'Arcus', castra: 'Castra', port: 'Portus', lighthouse: 'Pharus', sanctuary: 'Sanctuarium', shrine: 'Aedicula', bridge: 'Pons', horrea: 'Horrea' };
const MODERN_NAME = /\b(so-called|della|delle|degli|dello|dei|del|di|tempio|ponte|torre|tredici|altari|sette|sala|mura|arco|ninfeo|chiesa|grotta|villa (?!of)|casa|porta (?![A-Z][a-z]+a\b)|piazza|sepolcro|tomba|mausoleo|terme|anfiteatro|teatro|kom|tell?|el|al|qasr|wadi|bir|ksar|henchir|hr\.|de la|du|des|les|la|le|los|las|calle|cerro|castillo|burg|kastell|kale|hisar|höyük|tepe|ören|tempel|église|sep\.)\b|[àèéìòùäöüçşğı]/i;
const GENERIC_EN = /^(the )?(theatre|baths|forum|temple|amphitheatre|basilica|circus|odeon|library|aqueduct|arch|bridge|harbour|port|sanctuary|shrine|fountain|nymphaeum|warehouse|granary)s?$/i;
export const wonderName = w => (w && (w.name_display || w.name_en || w.name || w.name_fr)) || '';
/** Map label of a monument drawn in a town. */
const LATIN_EN = {
  'roman forum': 'Forum Romanum', 'praetorian barracks': 'Castra Praetoria', 'circus of nero': 'Circus Gai et Neronis',
  'forum of trajan': 'Forum Traiani', 'forum of augustus': 'Forum Augusti', 'forum of caesar': 'Forum Iulium', 'pantheon': 'Pantheum',
  'baths of trajan': 'Thermae Traiani', 'baths of titus': 'Thermae Titi', 'baths of agrippa': 'Thermae Agrippae', 'baths of nero': 'Thermae Neronianae',
  'mausoleum of augustus': 'Mausoleum Augusti', 'servian wall': 'Murus Servii Tullii', 'temple of jupiter optimus maximus': 'Aedes Iovis Optimi Maximi',
  'trajan\'s column': 'Columna Traiani', 'basilica ulpia': 'Basilica Ulpia', 'stadium of domitian': 'Stadium Domitiani', 'theatre of balbus': 'Theatrum Balbi',
};
export function monLabel(m) {
  if (m.wonder) return LATIN_WONDER[m.wonder.id] || wonderName(m.wonder);
  const n = String(m.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  // modern site names (Italian / Arabic / French / Spanish / German / Turkish excavation names, "so-called") and
  // bare English kind words break the AD 117 voice: they fall back to the Latin kind word
  if (!n || /^(Untitled|Unnamed|Unknown)/i.test(n) || MODERN_NAME.test(n) || GENERIC_EN.test(n)) return LATIN_KIND[m.kind] || '';
  // the usual Latin names of a few English-labelled Roman monuments (Platner & Ashby's lemmata)
  const la = LATIN_EN[n.toLowerCase()]; if (la) return la;
  // v7: map labels in Latin (the English name stays in the tooltip): rule-based, conservative
  return latinise(m.name, m.kind) || n[0].toUpperCase() + n.slice(1);
}
/* ------------------------------------------------------------------ v7: Latin map labels for English monument names */
const KIND_WORD_LA = { amphitheatre: 'Amphitheatrum', theatre: 'Theatrum', odeon: 'Odeum', odeion: 'Odeum', stadium: 'Stadium', hippodrome: 'Hippodromus',
  harbour: 'Portus', harbours: 'Portus', port: 'Portus', forum: 'Forum', circus: 'Circus', arena: 'Amphitheatrum', lighthouse: 'Pharus', aqueduct: 'Aquaeductus',
  bridge: 'Pons', market: 'Macellum', palace: 'Praetorium', temple: 'Templum', sanctuary: 'Sanctuarium', library: 'Bibliotheca', gate: 'Porta', tower: 'Turris',
  towers: 'Turres', mole: 'Moles', necropolis: 'Necropolis', quays: 'Ripae', agora: 'Agora', baths: 'Thermae', reservoir: 'Piscina', fountain: 'Fons',
  altar: 'Ara', canal: 'Fossa', canals: 'Fossae', island: 'Insula', promontory: 'Promunturium', quarry: 'Lapicidinae', tombs: 'Sepulcra', walls: 'Muri',
  camp: 'Castra', fortress: 'Castra', fort: 'Castellum', arch: 'Arcus', basilica: 'Basilica', nymphaeum: 'Nymphaeum', court: 'Area', plaza: 'Area',
  street: 'Via', cardo: 'Cardo', terraces: 'Terrae', mausoleum: 'Mausoleum', treasury: 'Thesaurus', precinct: 'Temenos', relief: 'Anaglyphum' };
const ADJ_LA = { flavian: ['Flavium', 'Flavia'], great: ['Maius', 'Magnus'], greek: ['', ''], roman: ['', ''], triumphal: ['triumphalis', 'triumphalis'],
  capitoline: ['Capitolinum', 'Capitolinus'], south: ['', ''], north: ['', ''], provincial: ['provinciae', 'provinciae'], old: ['vetus', 'vetus'], legionary: ['legionis', 'legionis'] };
const MASC = new Set(['Portus', 'Circus', 'Pharus', 'Aquaeductus', 'Pons', 'Arcus', 'Hippodromus', 'Fons', 'Thesaurus']);
const FEM = new Set(['Piscina', 'Porta', 'Via', 'Ara', 'Area', 'Basilica', 'Turris', 'Fossa', 'Insula']);
const GEN_LA = { trajan: 'Traiani', augustus: 'Augusti', 'roma and augustus': 'Romae et Augusti', apollo: 'Apollinis', zeus: 'Iovis', jupiter: 'Iovis',
  athena: 'Minervae', aphrodite: 'Veneris', artemis: 'Dianae', hercules: 'Herculis', celsus: 'Celsi', claudius: 'Claudii', dionysus: 'Liberi Patris',
  bel: 'Beli', nabu: 'Nabu', baalshamin: 'Baalshamin', mausolus: 'Mausoli', balbus: 'Balbi', hieron: 'Hieronis', amun: 'Ammonis', mars: 'Martis',
  'the sebastoi': 'Augustorum', 'the three gauls': 'Trium Galliarum', 'the winds': 'Ventorum', 'the imperial cult': 'Augusti' };
const EXACT_LA = { 'pharos of alexandria': 'Pharus', 'great harbour': 'Portus Magnus', 'canopic way': 'Via Canopica', 'royal quarter': 'Regia', 'lake mareotis harbour front': 'Lacus Mareotis',
  'acropolis rock': 'Acropolis', 'harbour mole on arches': 'Opus pilarum', 'rectangular merchant harbour': 'Portus mercatorius', 'byrsa hill': 'Byrsa',
  'maison carree': 'Templum Gai et Luci', 'tour magne': 'Turris Magna', "porte d'auguste": 'Porta Augusti', 'colossi of memnon': 'Colossi Memnonis',
  'ruined temple mount platform': 'Area Templi', 'camp of legio x fretensis': 'Castra legionis X Fretensis', 'avenue of sphinxes': 'Dromos',
  'oval plaza': 'Forum ovatum', 'valley of the tombs': 'Sepulcra', 'purple-dye works': 'Officinae purpurae', 'great court': 'Area Magna',
  'fallen colossus': 'Colossus', 'palm gardens of efqa spring': 'Fons Efqa', 'confluence of rhone and saone': 'Confluentes', 'civil town': 'Vicus',
  'colonnaded street': 'Via porticata', 'colonnaded cardo': 'Cardo porticatus', 'colonnaded main street': 'Via porticata', 'early colonnaded axis': 'Via porticata',
  'hippodamian street grid': 'Vici', 'walled colony rectangle': 'Colonia', 'square chequerboard of 144 insulae': 'Insulae', 'walled grid of 40 insulae': 'Insulae',
  'timber bridge across the thames': 'Pons', 'timber quays on the waterfront': 'Ripae', 'boat bridge to trinquetaille': 'Pons navalis',
  'travertine terraces': 'Fontes calidi', 'al-khazneh': 'Khazneh', 'classe harbour of the fleet': 'Portus Classis',
  'classis germanica base at alteburg': 'Castra classis Germanicae', 'double city': 'Didyme', 'gier aqueduct': 'Aquaeductus Gari',
  'royal tombs wall': 'Sepulcra regia', 'tholos of athena pronaia': 'Tholus Minervae Pronaeae', "alexander's mole": 'Agger Alexandri',
  'lion harbour': 'Portus Leonum', 'athenian treasury': 'Thesaurus Atheniensium', 'piazzale delle corporazioni': 'Porticus collegiorum',
  harbour: 'Portus', port: 'Portus', ubiermonument: 'Turris Ubiorum', 'temple of jupiter heliopolitanus': 'Templum Iovis Heliopolitani',
  'temple of hercules gaditanus': 'Templum Herculis Gaditani', 'temple of apollo pythios': 'Templum Apollinis Pythii', 'tetragonos agora': 'Agora Tetragonos',
  solfatara: 'Forum Vulcani', trajaneum: 'Traianeum', 'plemmyrium promontory': 'Plemmyrium', 'kenchreai harbour': 'Portus Cenchreae',
  'lechaion harbour': 'Portus Lechaei', 'rhine harbour': 'Portus Rheni', 'qasr al-bint': 'Templum', 'governor\'s palace': 'Praetorium', 'karnak precinct of amun': 'Templum Ammonis', 'luxor temple': 'Templum Luxoris' };
const LATIN_STOP = /\b(the|and|of|with|on|above|next|to|facing|along|across|over|under|at|in|its|phase|later|earlier|early|timber|cut|elongated|rock|street|main|high|level|beach|shore|wall|wall)\b/i;
/** Latin label for an English monument name, or '' (rules: exact list, "<kind> of <deity/person>", "<adjective> <kind>",
 *  single kind word, Greek -eion / -ion / -aia names latinised). Modeled; the English name stays in the tooltip. */
export function latinise(name, kind) {
  let n = String(name || '').replace(/\s*\([^)]*\)/g, '').replace(/["“”]/g, '').trim();
  if (!n) return '';
  const ex = EXACT_LA[n.toLowerCase()]; if (ex) return ex;
  n = n.split(/\s+(?:with|on|above|next to|facing|along|across|over|under|at|and its|from|beside)\s+/i)[0].trim();
  const ex2 = EXACT_LA[n.toLowerCase()]; if (ex2) return ex2;
  const words = n.split(/\s+/), lw = n.toLowerCase();
  // "<Kind> of <X>"
  let m = lw.match(/^([a-z' -]+?) of (.+)$/);
  if (m) {
    const kw = m[1].split(' ').pop(), K = KIND_WORD_LA[kw];
    if (K) { const g = GEN_LA[m[2]]; if (g) return `${K} ${g}`; if (/^[A-Z]/.test(n.split(/ of /i)[1] || '')) return K; }
  }
  // "<adjective> <kind>" / single kind word
  if (words.length <= 2) {
    const K = KIND_WORD_LA[words[words.length - 1].toLowerCase()];
    if (K) {
      if (words.length === 1) return K;
      const a = ADJ_LA[words[0].toLowerCase()];
      if (a) return `${K} ${FEM.has(K) ? (a[1] === 'Magnus' ? 'Magna' : a[1]) : MASC.has(K) ? a[1] : a[0]}`.trim();
    }
  }
  // Greek / Latin proper names: Erechtheion -> Erechtheum, Propylaia -> Propylaea, Heptastadion -> Heptastadium
  if (words.length === 1 && /^[A-Z]/.test(n)) return n.replace(/eion$/, 'eum').replace(/([^e])ion$/, '$1ium').replace(/aia$/, 'aea').replace(/^Hephaist/, 'Hephaest');
  if (!LATIN_STOP.test(n) && words.every(w => /^[A-Z]/.test(w))) return n; // already a proper (Latin) name: "Aqua Augusta", "Fossa Traiana"
  const K = KIND_WORD_LA[String(kind || '').toLowerCase()] || LATIN_KIND[kind];
  return K || '';
}
/** Small-caps serif label with halo and a short leader line. Returns the reserved box or null. */
export function drawMonLabel(c, text, x, yTop, collides, reserve, o = {}) {
  if (!text) return null;
  const fs = o.fs || 10.5, font = `600 ${fs}px Cinzel, "Palatino Linotype", Palatino, Georgia, serif`;
  c.font = font; const hasCaps = 'fontVariantCaps' in c; if (hasCaps) c.fontVariantCaps = 'small-caps';
  const t = hasCaps ? text : text.toUpperCase(), w = c.measureText(t).width, ly = yTop - (o.leader ?? 6);
  const b = { x: x - w / 2 - 3, y: ly - fs - 2, w: w + 6, h: fs + 4 };
  if (collides(b)) { if (hasCaps) c.fontVariantCaps = 'normal'; return null; }
  reserve(b);
  if (o.leader !== 0) { c.beginPath(); c.moveTo(x, yTop); c.lineTo(x, ly); c.lineWidth = 1; c.strokeStyle = 'rgba(246,232,196,.8)'; c.stroke(); }
  if (o.mark) { c.beginPath(); c.moveTo(b.x - 4, ly - fs / 2 - 1); c.lineTo(b.x - 1, ly - fs / 2 - 4); c.lineTo(b.x + 2, ly - fs / 2 - 1); c.lineTo(b.x - 1, ly - fs / 2 + 2); c.closePath(); c.fillStyle = '#e6bd55'; c.fill(); }
  c.textAlign = 'center'; c.textBaseline = 'bottom'; c.lineJoin = 'round';
  c.lineWidth = 3; c.strokeStyle = 'rgba(12,9,7,.82)'; c.strokeText(t, x, ly);
  c.fillStyle = o.color || '#f6e8c4'; c.fillText(t, x, ly);
  if (hasCaps) c.fontVariantCaps = 'normal';
  return b;
}

/* ------------------------------------------------------------------ tooltips */
/** Tooltip of an attested set-piece: name, one line, citation, quote (public domain), status. */
export function setpieceTip(f, cityName) {
  let s = `<div class="tt__title">${esc(f.name)}</div><div class="tt__sub">${esc(FEATURE_EN[f.feature] || 'Feature')}${cityName ? ' · ' + esc(cityName) : ''}</div>`;
  if (f.summary) s += `<div class="tt__row">${esc(f.summary)}</div>`;
  if (f.quote) s += `<div class="tt__quote"><div class="tt__q">“${esc(f.quote)}”</div><div class="tt__cite">${esc(f.quote_src || f.cite || '')}</div></div>`;
  s += `<div class="tt__row">${badgeHTML(f.status || 'attested', { sources: f.source_id || null, full: true })} <span class="tt__muted">${esc(f.cite || '')}</span></div>`;
  if (f.caveat) s += `<div class="tt__note tt__note--warn">${esc(f.caveat)}</div>`;
  return s;
}
