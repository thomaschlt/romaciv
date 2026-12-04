/* ROMACIV — sprites.js : bibliothèque de sprites procéduraux (canvas 2D), style « Civilization » illustré.
 *
 * Aucune image externe : tout est dessiné au canvas (compatible CSP Artifact). Voir js/API.md § Sprites.
 *
 *   getSprite(kind, sizePx, variant=0, {dpr}) → HTMLCanvasElement mis en cache
 *       .cssW/.cssH : taille en px CSS ; .ax/.ay : ANCRE (px CSS depuis le coin haut-gauche) = point au sol
 *       (bas-centre du pied d'un arbre, centre de l'emprise au sol d'un édifice).
 *       Dessin : ctx.drawImage(c, x - c.ax, y - c.ay, c.cssW, c.cssH)  — ou drawSprite(ctx, kind, x, y, sizePx, variant).
 *       sizePx = LARGEUR du sprite en px CSS (lisible de 12 à 120 px ; détails ajoutés au-delà de ~28 et ~60 px).
 *   drawIcon(ctx, glyph, x, y, r, opts) : pastille ronde colorée par famille + glyphe (objets mineurs).
 *   composeCity(seed, {px, size, buildings, walls, port, …}) : grappe urbaine pour un hexagone.
 *
 * Fidélité : les sprites d'ÉDIFICES sont des types génériques ; l'appelant ne doit les poser que pour un
 * enregistrement réel (source_ref). Les sprites de « merveilles » (préfixe w_) sont des reconstitutions
 * schématiques d'après les descriptions publiées (voir WONDER_NOTES). Le décor végétal est « modeled ».
 */

const TAU = Math.PI * 2;
const S2 = Math.SQRT2;

/* ------------------------------------------------------------------ couleurs */
export const COL = {
  ol: 'rgba(46,28,16,.9)', olSoft: 'rgba(60,38,22,.55)',
  stone: '#e3d2ad', travertine: '#eadcbf', marble: '#f5f0e5', plaster: '#efdfc0', ochre: '#dcae74',
  brick: '#c77b4c', sandstone: '#dcbb84', granite: '#c98f7a', tufa: '#cdb889',
  roof: '#c95b36', roofD: '#9b3f26', marbleRoof: '#e7e1d4',
  wood: '#93623a', woodD: '#5c3a1e', bronze: '#c9974a', gold: '#e8c160', purple: '#6e1f4f', red: '#b4262b',
  water: '#4b8db6', waterD: '#2d6890', foam: '#dff1f6', sand: '#e8d29a', earth: '#c2a576', paving: '#d8c8a8',
  grass: '#86a64c', leaf: '#5f9234', leafD: '#30591f', leafL: '#a9d160',
  rock: '#a39a8c', snow: '#fbfdff', void: '#3a2a1e', parchment: '#f1e2bd',
};

/* ------------------------------------------------------------------ utilitaires couleur */
function parseCol(c) {
  if (Array.isArray(c)) return c;
  if (c[0] === '#') {
    let h = c.slice(1); if (h.length === 3) h = h.split('').map(x => x + x).join('');
    const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  const m = c.match(/[\d.]+/g); return [+m[0], +m[1], +m[2]];
}
const _mixCache = new Map();
export function mix(a, b, t) {
  const k = a + '|' + b + '|' + t.toFixed(3);
  let v = _mixCache.get(k); if (v) return v;
  const A = parseCol(a), B = parseCol(b);
  v = `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
  if (_mixCache.size > 4000) _mixCache.clear();
  _mixCache.set(k, v); return v;
}
const lt = (c, t) => mix(c, '#fff8ea', t);
const dk = (c, t) => mix(c, '#1c1008', t);
function rgba(c, a) { const A = parseCol(c); return `rgba(${A[0]},${A[1]},${A[2]},${a})`; }
const tri = (base) => ({ top: lt(base, .2), left: base, right: dk(base, .26) });
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/* ------------------------------------------------------------------ hasard déterministe */
export function hashStr(s) {
  let h = 2166136261 >>> 0; s = String(s);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rng(seed) {
  let a = (typeof seed === 'number' ? (seed * 2654435761) >>> 0 : hashStr(seed)) || 1;
  const f = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length) % arr.length];
  f.chance = (p) => f() < p;
  return f;
}

/* ------------------------------------------------------------------ primitives de dessin */
const DPR = () => (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
function mkCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}
/** Projection isométrique 2:1 : x → bas-droite, y → bas-gauche, z → haut. */
const ISO = (ox, oy) => (x, y, z = 0) => [ox + (x - y), oy + (x + y) * 0.5 - z];

function pathPts(c, pts) {
  c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.closePath();
}
function poly(D, pts, fill, stroke = COL.ol, lw) {
  const c = D.ctx; pathPts(c, pts);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.lineWidth = lw ?? D.lw; c.strokeStyle = stroke; c.lineJoin = 'round'; c.stroke(); }
}
function line(D, pts, col, lw, cap = 'round') {
  const c = D.ctx; c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.strokeStyle = col; c.lineWidth = lw; c.lineCap = cap; c.lineJoin = 'round'; c.stroke();
}
function ell(D, cx, cy, rx, ry, fill, stroke = COL.ol, lw) {
  const c = D.ctx; c.beginPath(); c.ellipse(cx, cy, Math.max(.01, rx), Math.max(.01, ry), 0, 0, TAU);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.lineWidth = lw ?? D.lw; c.strokeStyle = stroke; c.stroke(); }
}
function circ(D, cx, cy, r, fill, stroke = COL.ol, lw) { ell(D, cx, cy, r, r, fill, stroke, lw); }
/** Dessine sous ce qui existe déjà (ombres portées). */
function under(D, fn) { const c = D.ctx; c.save(); c.globalCompositeOperation = 'destination-over'; fn(c); c.restore(); }
function shadowPoly(D, pts, a = .26, over = false) {
  const draw = (c) => { pathPts(c, pts); c.fillStyle = `rgba(26,16,8,${a})`; c.fill(); };
  over ? draw(D.ctx) : under(D, draw);
}
function shadowEll(D, cx, cy, rx, ry, a = .24, over = false) {
  const draw = (c) => { c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, TAU); c.fillStyle = `rgba(26,16,8,${a})`; c.fill(); };
  over ? draw(D.ctx) : under(D, draw);
}
function boxShadow(D, P, x, y, w, d, h, a = .26, over = false) {
  const e = h * 0.75;
  shadowPoly(D, [P(x, y), P(x + w + e, y), P(x + w + e, y + d), P(x, y + d)], a, over);
}
/** Parallélépipède isométrique (faces +x, +y, dessus). */
function box(D, P, x, y, z, w, d, h, col, opt = {}) {
  const C = typeof col === 'string' ? tri(col) : col;
  const s = opt.stroke === undefined ? COL.ol : opt.stroke;
  poly(D, [P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h)], C.right, s);
  poly(D, [P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)], C.left, s);
  if (opt.top !== false) poly(D, [P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)], C.top, s);
}
function hipRoof(D, P, x, y, z, w, d, rh, col) {
  const A = P(x, y, z), B = P(x + w, y, z), C = P(x + w, y + d, z), E = P(x, y + d, z);
  let r1, r2;
  if (w >= d) { r1 = P(x + d / 2, y + d / 2, z + rh); r2 = P(x + w - d / 2, y + d / 2, z + rh); }
  else { r1 = P(x + w / 2, y + w / 2, z + rh); r2 = P(x + w / 2, y + d - w / 2, z + rh); }
  if (w >= d) {
    poly(D, [A, B, r2, r1], dk(col, .1)); poly(D, [A, E, r1], lt(col, .1));
    poly(D, [E, C, r2, r1], col); poly(D, [B, C, r2], dk(col, .24));
  } else {
    poly(D, [A, B, r1], dk(col, .1)); poly(D, [A, E, r2, r1], lt(col, .1));
    poly(D, [E, C, r2], col); poly(D, [B, C, r2, r1], dk(col, .24));
  }
  if (D.fine) { // rangs de tuiles
    const n = Math.max(3, Math.round(w / 3));
    for (let i = 1; i < n; i++) {
      const t = i / n, xa = x + w * t;
      const zr = Math.min(1, Math.min(t, 1 - t) * (w >= d ? w / d * 2 : 2));
      line(D, [P(xa, y + d, z), P(xa, y + d - d / 2 * zr, z + rh * zr)], rgba(dk(col, .35), .35), D.lw * .6);
    }
  }
}
/** Toit à deux pans, faîte selon x ; pignon sur la face +x. */
function gableX(D, P, x, y, z, w, d, rh, col, endCol) {
  const R1 = P(x, y + d / 2, z + rh), R2 = P(x + w, y + d / 2, z + rh);
  poly(D, [P(x, y, z), P(x + w, y, z), R2, R1], dk(col, .12));
  poly(D, [P(x, y + d, z), P(x + w, y + d, z), R2, R1], col);
  poly(D, [P(x + w, y, z), P(x + w, y + d, z), R2], endCol || dk(COL.plaster, .3));
  if (D.fine) {
    const n = Math.max(3, Math.round(w / 3));
    for (let i = 1; i < n; i++) { const xa = x + w * i / n; line(D, [P(xa, y + d, z), P(xa, y + d / 2, z + rh)], rgba(dk(col, .4), .3), D.lw * .6); }
  }
}
/** Toit à deux pans, faîte selon y ; pignon (fronton) sur la face +y. */
function gableY(D, P, x, y, z, w, d, rh, col, endCol) {
  const R1 = P(x + w / 2, y, z + rh), R2 = P(x + w / 2, y + d, z + rh);
  poly(D, [P(x, y, z), P(x, y + d, z), R2, R1], lt(col, .06));
  poly(D, [P(x + w, y, z), P(x + w, y + d, z), R2, R1], dk(col, .22));
  if (D.fine) {
    const n = Math.max(3, Math.round(d / 3));
    for (let i = 1; i < n; i++) { const ya = y + d * i / n; line(D, [P(x + w, ya, z), P(x + w / 2, ya, z + rh)], rgba(dk(col, .45), .3), D.lw * .6); }
  }
  poly(D, [P(x, y + d, z), P(x + w, y + d, z), R2], endCol || COL.plaster);
}
/** Colonnade sur le plan y = Y (face éclairée). */
function colsY(D, P, x0, x1, Y, z, h, n, col) {
  const step = (x1 - x0) / n, cw = step * (D.det ? .5 : .6);
  for (let i = 0; i < n; i++) {
    const cx = x0 + step * (i + .5), a = cx - cw / 2, b = cx + cw / 2;
    poly(D, [P(a, Y, z), P(b, Y, z), P(b, Y, z + h), P(a, Y, z + h)], col, D.det ? COL.olSoft : null, D.lw * .7);
    if (D.det) poly(D, [P(cx + cw * .15, Y, z), P(b, Y, z), P(b, Y, z + h), P(cx + cw * .15, Y, z + h)], dk(col, .16), null);
    if (D.fine) { poly(D, [P(a - cw * .2, Y, z + h - .9), P(b + cw * .2, Y, z + h - .9), P(b + cw * .2, Y, z + h), P(a - cw * .2, Y, z + h)], lt(col, .1), COL.olSoft, D.lw * .5); }
  }
}
/** Colonnade sur le plan x = X (face ombrée). */
function colsX(D, P, y0, y1, X, z, h, n, col) {
  const step = (y1 - y0) / n, cw = step * (D.det ? .5 : .6), c2 = dk(col, .2);
  for (let i = 0; i < n; i++) {
    const cy = y0 + step * (i + .5), a = cy - cw / 2, b = cy + cw / 2;
    poly(D, [P(X, a, z), P(X, b, z), P(X, b, z + h), P(X, a, z + h)], c2, D.det ? COL.olSoft : null, D.lw * .7);
    if (D.det) poly(D, [P(X, a, z), P(X, a + cw * .4, z), P(X, a + cw * .4, z + h), P(X, a, z + h)], lt(c2, .12), null);
  }
}
/** Rangée de fenêtres / portes sur la face +y (ou +x si axis='x'). */
function holes(D, P, axis, u0, u1, F, z, n, w, h, col = 'rgba(52,34,22,.82)', arched = false) {
  const step = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const u = u0 + step * (i + .5), a = u - w / 2, b = u + w / 2;
    const q = axis === 'y'
      ? (uu, zz) => P(uu, F, zz)
      : (uu, zz) => P(F, uu, zz);
    const pts = [q(a, z), q(b, z), q(b, z + h * (arched ? .7 : 1))];
    if (arched) { for (let k = 1; k < 6; k++) { const t = k / 6 * Math.PI; pts.push(q(u + Math.cos(t) * w / 2, z + h * .7 + Math.sin(t) * Math.min(w / 2, h * .3))); } }
    pts.push(q(a, z + h * (arched ? .7 : 1)));
    poly(D, pts, col, null);
  }
}
/** Prisme extrudé d'un polygone au sol (faces visibles ombrées selon leur normale). */
function extrude(D, P, pts, z0, h, cL, cR, top, opt = {}) {
  const n = pts.length; let A = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1]; }
  const faces = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1];
    let nx, ny; if (A > 0) { nx = dy; ny = -dx; } else { nx = -dy; ny = dx; }
    const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
    if (nx + ny <= 0.001) continue;
    faces.push({ a, b, c: mix(cL, cR, clamp(.5 + (nx - ny) * .5, 0, 1)), d: a[0] + a[1] + b[0] + b[1] });
  }
  faces.sort((p, q) => p.d - q.d);
  for (const f of faces) {
    const q = [P(f.a[0], f.a[1], z0), P(f.b[0], f.b[1], z0), P(f.b[0], f.b[1], z0 + h), P(f.a[0], f.a[1], z0 + h)];
    if (opt.smooth) poly(D, q, f.c, f.c, D.lw * .5); else poly(D, q, f.c);
  }
  if (opt.smooth && faces.length) { // silhouette
    const c = D.ctx; c.beginPath();
    faces.forEach((f, i) => { const p = P(f.a[0], f.a[1], z0); i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); });
    const lf = faces[faces.length - 1]; const pe = P(lf.b[0], lf.b[1], z0); c.lineTo(pe[0], pe[1]);
    c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
  }
  if (top) poly(D, pts.map(p => P(p[0], p[1], z0 + h)), top);
}
const ngon = (cx, cy, r, n, rot = 0) => Array.from({ length: n }, (_, i) => { const a = rot + i / n * TAU; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
/** Coupole hémisphérique en (x, y, z), rayon r. */
function dome(D, P, x, y, z, r, col) {
  const c = D.ctx, [cx, cy] = P(x, y, z), rx = r * S2, ryb = r / S2, rh = r * 1.12;
  c.beginPath(); c.ellipse(cx, cy, rx, ryb, 0, 0, Math.PI); c.ellipse(cx, cy, rx, rh, 0, Math.PI, TAU); c.closePath();
  const g = c.createRadialGradient(cx - rx * .4, cy - rh * .65, r * .1, cx, cy - rh * .2, rx * 1.25);
  g.addColorStop(0, lt(col, .45)); g.addColorStop(.5, col); g.addColorStop(1, dk(col, .35));
  c.fillStyle = g; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
  if (D.det) { // nervures
    for (const t of [-.5, 0, .5]) { c.beginPath(); c.ellipse(cx, cy, Math.abs(rx * t) + .01, rh, 0, Math.PI, TAU); c.strokeStyle = rgba(dk(col, .4), .35); c.lineWidth = D.lw * .6; c.stroke(); }
  }
}
/** Voûte en berceau (demi-cylindre) d'axe y, de y0 à y1, centrée en x = cx. */
function vaultY(D, P, cx, y0, y1, z, r, col) {
  const F = [], B = [];
  for (let k = 0; k <= 10; k++) { const t = k / 10 * Math.PI; F.push(P(cx + r * Math.cos(t), y1, z + r * Math.sin(t))); B.push(P(cx + r * Math.cos(t), y0, z + r * Math.sin(t))); }
  poly(D, [...F, ...B.reverse()], dk(col, .12));
  poly(D, F, lt(col, .12));
}
/** Sol isométrique (losange) avec coins arrondis optionnels. */
function isoRect(P, x, y, w, d, z = 0) { return [P(x, y, z), P(x + w, y, z), P(x + w, y + d, z), P(x, y + d, z)]; }

/* ---- éléments en vue « frontale » (plans tournés de 45° : face avant = rectangle écran) ---- */
function frontTemple(D, cx, by, w, h, n, stone = COL.marble, roof = COL.roof) {
  const x0 = cx - w / 2, x1 = cx + w / 2, pod = h * .25, ent = h * .18, ped = w * .2, dep = w * .32;
  const top = by - pod - h - ent;
  poly(D, [[x0, top], [cx, top - ped], [cx, top - ped - dep], [x0, top - dep]], lt(roof, .05));
  poly(D, [[x1, top], [cx, top - ped], [cx, top - ped - dep], [x1, top - dep]], dk(roof, .18));
  poly(D, [[x0 - w * .05, by], [x1 + w * .05, by], [x1 + w * .05, by - pod], [x0 - w * .05, by - pod]], dk(stone, .1));
  poly(D, [[x0, by - pod], [x1, by - pod], [x1, by - pod - h], [x0, by - pod - h]], dk(stone, .5));
  const step = w / n, cw = step * .48;
  for (let i = 0; i < n; i++) {
    const c = x0 + step * (i + .5);
    poly(D, [[c - cw / 2, by - pod], [c + cw / 2, by - pod], [c + cw / 2, by - pod - h], [c - cw / 2, by - pod - h]], stone, D.det ? COL.olSoft : null, D.lw * .6);
    if (D.det) poly(D, [[c + cw * .1, by - pod], [c + cw / 2, by - pod], [c + cw / 2, by - pod - h], [c + cw * .1, by - pod - h]], dk(stone, .15), null);
  }
  poly(D, [[x0 - .5, by - pod - h], [x1 + .5, by - pod - h], [x1 + .5, top], [x0 - .5, top]], stone);
  poly(D, [[x0 - .8, top], [x1 + .8, top], [cx, top - ped]], stone);
  if (D.det) poly(D, [[x0 + w * .12, top - ped * .12], [x1 - w * .12, top - ped * .12], [cx, top - ped * .8]], dk(stone, .14), null);
}

/* ------------------------------------------------------------------ registre */
const DEFS = Object.create(null);
const BB = { w: 100, h: 100, ax: 50, ay: 72 };
function def(kind, spec) { DEFS[kind] = Object.assign({ nvar: 4 }, spec); }

/* ================================================================== VÉGÉTATION & TERRAIN */
const TREE_COLS = [
  ['#b4d668', '#5f9536', '#2b551c'], ['#c2cf62', '#77902f', '#3c561b'], ['#97c56d', '#4b8a3b', '#21502a'], ['#a9cf5f', '#6a9a33', '#355a1c'],
];
function blobTree(D, cx, cy, R, cols, n = 6) {
  const c = D.ctx, r = D.r, pts = [[cx, cy, R * .78]];
  for (let i = 0; i < n; i++) { const a = i / n * TAU + r() * .5, d = R * .42; pts.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * .85, R * (.48 + r() * .12)]); }
  c.fillStyle = COL.ol; for (const p of pts) { c.beginPath(); c.arc(p[0], p[1], p[2] + D.lw * 1.1, 0, TAU); c.fill(); }
  const g = c.createRadialGradient(cx - R * .45, cy - R * .5, R * .1, cx, cy, R * 1.25);
  g.addColorStop(0, cols[0]); g.addColorStop(.55, cols[1]); g.addColorStop(1, cols[2]);
  c.fillStyle = g; for (const p of pts) { c.beginPath(); c.arc(p[0], p[1], p[2], 0, TAU); c.fill(); }
  if (D.det) {
    c.fillStyle = rgba(cols[0], .55);
    for (let k = 0; k < 5; k++) { const a = Math.PI * (1.05 + r() * .7), d = R * (.25 + r() * .45); c.beginPath(); c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d * .8, R * (.12 + r() * .1), 0, TAU); c.fill(); }
  }
}
def('tree_deciduous', {
  group: 'vegetation', label: 'Broadleaf tree', w: 40, h: 52, ax: 20, ay: 47, nvar: 8, draw(D, v) {
    const R = 11.5 + D.r() * 3, cols = TREE_COLS[v % TREE_COLS.length];
    poly(D, [[18.4, 47], [21.6, 47], [21, 32], [19, 32]], COL.woodD);
    blobTree(D, 20, 34 - R * .8, R, cols);
    shadowEll(D, 24, 46.5, R * .95, 3.6);
  },
});
def('tree_conifer', {
  group: 'vegetation', label: 'Conifer / cypress', w: 30, h: 58, ax: 15, ay: 54, nvar: 6, draw(D, v) {
    const cypress = v % 3 === 2, r = D.r;
    poly(D, [[14, 54], [16, 54], [16, 47], [14, 47]], COL.woodD);
    if (cypress) { // cyprès (Méditerranée)
      const c = D.ctx, h = 40 + r() * 6;
      c.beginPath(); c.moveTo(15, 48 - h); c.bezierCurveTo(22, 48 - h * .6, 21, 46, 15, 49); c.bezierCurveTo(9, 46, 8, 48 - h * .6, 15, 48 - h); c.closePath();
      const g = c.createLinearGradient(8, 0, 22, 0); g.addColorStop(0, '#5f8f4c'); g.addColorStop(.5, '#3a6a3a'); g.addColorStop(1, '#1d3d22');
      c.fillStyle = g; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
    } else {
      const tiers = 4;
      for (let k = 0; k < tiers; k++) {
        const by = 49 - k * 9.5, hw = 12 - k * 2.4, ay = by - 17;
        poly(D, [[15, ay], [15 - hw, by], [15, by + 1.6]], '#4f7f4c');
        poly(D, [[15, ay], [15 + hw, by], [15, by + 1.6]], '#24472b');
      }
    }
    shadowEll(D, 18, 53.5, 8, 2.6);
  },
});
def('tree_palm', {
  group: 'vegetation', label: 'Date palm', w: 46, h: 62, ax: 21, ay: 58, nvar: 4, draw(D, v) {
    const c = D.ctx, r = D.r, T = [25 + r() * 2, 17];
    // tronc
    c.beginPath(); c.moveTo(19.5, 58); c.quadraticCurveTo(19, 36, T[0] - 1.3, T[1] + 2); c.lineTo(T[0] + 1.3, T[1] + 2); c.quadraticCurveTo(22, 36, 22.8, 58); c.closePath();
    c.fillStyle = '#8f6b44'; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
    if (D.det) for (let y = 24; y < 56; y += 3.2) { const t = (y - 20) / 38, x = T[0] + (20 - T[0]) * t; line(D, [[x - 1.3, y], [x + 1.7, y - .8]], 'rgba(60,38,20,.6)', D.lw * .7); }
    // dattes
    for (let k = 0; k < 4; k++) circ(D, T[0] - 2 + k * 1.4, T[1] + 4 + (k % 2), 1.4, '#c0702a', COL.olSoft, D.lw * .5);
    // palmes
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (1.02 + i / (n - 1) * .96) + (r() - .5) * .2, L = 15 + r() * 5;
      const E = [T[0] + Math.cos(a) * L, T[1] + Math.sin(a) * L * .45 + 9 + Math.abs(Math.cos(a)) * 5];
      const C = [T[0] + Math.cos(a) * L * .55, T[1] + Math.sin(a) * L * .5 - 4];
      const px = -Math.sin(a) * 2.6, py = Math.cos(a) * 2.6;
      c.beginPath(); c.moveTo(T[0], T[1]);
      c.quadraticCurveTo(C[0] + px, C[1] + py, E[0], E[1]);
      c.quadraticCurveTo(C[0] - px, C[1] - py, T[0], T[1]); c.closePath();
      c.fillStyle = i % 2 ? '#5d8f35' : '#7aaa40'; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw * .8; c.stroke();
      if (D.det) { c.beginPath(); c.moveTo(T[0], T[1]); c.quadraticCurveTo(C[0], C[1], E[0], E[1]); c.strokeStyle = 'rgba(40,70,25,.7)'; c.lineWidth = D.lw * .6; c.stroke(); }
    }
    shadowEll(D, 28, 57.5, 11, 3);
  },
});
const FIELD = { cx: 50, s: 46 };
function fieldPatch(D, P, s, col, edge) {
  poly(D, isoRect(P, -s / 2, -s / 2, s, s), col, edge || rgba(dk(col, .4), .8), D.lw * .8);
}
def('olive_grove', {
  group: 'vegetation', label: 'Olive grove (rows)', w: 100, h: 62, ax: 50, ay: 36, nvar: 6, draw(D, v) {
    const P = ISO(50, 36), r = D.r, s = 44;
    fieldPatch(D, P, s, '#cfb37c');
    if (D.det) for (let k = -3; k <= 3; k++) line(D, [P(-s / 2, k * 6), P(s / 2, k * 6)], 'rgba(150,115,70,.35)', D.lw * .7);
    const trees = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) trees.push([-14 + i * 14 + (r() - .5) * 2.5, -14 + j * 14 + (r() - .5) * 2.5]);
    trees.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const [x, y] of trees) {
      const [sx, sy] = P(x, y);
      shadowEll(D, sx + 3, sy + .5, 5, 1.8, .25, true);
      line(D, [[sx - .8, sy], [sx - 1.2, sy - 2.5], [sx + .6, sy - 5]], COL.woodD, 1.9);
      blobTree(D, sx, sy - 8, 5.2 + r() * 1.2, ['#d6dfb6', '#93a46c', '#55633a'], 4);
    }
  },
});
def('vineyard', {
  group: 'vegetation', label: 'Vineyard (rows)', w: 100, h: 58, ax: 50, ay: 32, nvar: 4, draw(D, v) {
    const P = ISO(50, 32), r = D.r, s = 44, c = D.ctx;
    fieldPatch(D, P, s, '#bd8f60');
    for (let j = 0; j < 6; j++) {
      const y = -19 + j * 7.6;
      line(D, [P(-20, y + 1.2), P(20, y + 1.2)], 'rgba(70,40,20,.35)', 2);
      if (D.det) for (let x = -20; x <= 20; x += 5) { const p = P(x, y); line(D, [p, [p[0], p[1] - 4.5]], COL.woodD, D.lw * .8); }
      for (let x = -20; x <= 20; x += 1.6) {
        const p = P(x, y); c.fillStyle = r() < .5 ? '#5e8f2e' : '#7aa83c';
        c.beginPath(); c.arc(p[0], p[1] - 2.6 - r() * .8, 1.6 + r() * .5, 0, TAU); c.fill();
      }
      if (D.fine) for (let x = -18; x <= 18; x += 6) { const p = P(x + r() * 3, y); circ(D, p[0], p[1] - 2, .7, '#5a2e5c', null); }
    }
  },
});
const CROP_COLS = ['#e6c55a', '#93bb4e', '#b4865a', '#d4ad55', '#76a843', '#9c7448']; // or / vert / labour, en alternance
def('crop_field', {
  group: 'vegetation', label: 'Fields (patchwork)', w: 100, h: 54, ax: 50, ay: 27, nvar: 12, draw(D, v) {
    const P = ISO(50, 27), r = D.r, s = 46, x0 = -s / 2, y0 = -s / 2;
    const nx = r.int(2, 3), ny = r.int(1, 2), cuts = [0];
    for (let i = 1; i < nx; i++) cuts.push(i / nx + (r() - .5) * .12); cuts.push(1);
    for (let i = 0; i < nx; i++) {
      const ycuts = [0]; for (let j = 1; j < ny; j++) ycuts.push(j / ny + (r() - .5) * .2); ycuts.push(1);
      for (let j = 0; j < ny; j++) {
        const xa = x0 + s * cuts[i], xb = x0 + s * cuts[i + 1], ya = y0 + s * ycuts[j], yb = y0 + s * ycuts[j + 1];
        D._ci = D._ci == null ? Math.floor(r() * 6) : D._ci + 1 + (r() < .5 ? 0 : 1); const col = CROP_COLS[D._ci % CROP_COLS.length];
        poly(D, [P(xa, ya), P(xb, ya), P(xb, yb), P(xa, yb)], col, rgba(dk(col, .35), .7), D.lw * .7);
        if (D.det) { // sillons
          const alongX = r() < .5, fc = rgba(dk(col, .3), .45);
          if (alongX) for (let y = ya + 2; y < yb - .5; y += 2.4) line(D, [P(xa + .5, y), P(xb - .5, y)], fc, D.lw * .55);
          else for (let x = xa + 2; x < xb - .5; x += 2.4) line(D, [P(x, ya + .5), P(x, yb - .5)], fc, D.lw * .55);
        }
      }
    }
    if (D.det) { // haies
      for (let i = 1; i < nx; i++) { const x = x0 + s * cuts[i]; for (let y = y0 + 2; y < y0 + s; y += 4) { const p = P(x, y + r()); circ(D, p[0], p[1] - 1, 1.3, '#4c7a2c', COL.olSoft, D.lw * .4); } }
    }
  },
});
def('steppe', {
  group: 'vegetation', label: 'Steppe / grass', w: 60, h: 34, ax: 30, ay: 24, nvar: 6, draw(D, v) {
    const r = D.r, cols = ['#c2bb63', '#9a9a48', '#d6cc84', '#a8a253'];
    for (let k = 0; k < 3; k++) { const x = 8 + r() * 44, y = 20 + r() * 8; ell(D, x, y, 1.6, 1, '#b5a58a', COL.olSoft, D.lw * .4); }
    const n = 7;
    for (let t = 0; t < n; t++) {
      const bx = 8 + (t + r() * .6) / n * 44, by = 14 + r() * 14, col = r.pick(cols);
      shadowEll(D, bx + 1.5, by + .5, 3.4, 1.1, .18, true);
      for (let k = 0; k < 7; k++) { const a = -Math.PI / 2 + (k - 3) * .22 + (r() - .5) * .1, L = 5 + r() * 4; line(D, [[bx, by], [bx + Math.cos(a) * L, by + Math.sin(a) * L]], col, D.lw * 1.1); }
    }
  },
});
def('dunes', {
  group: 'vegetation', label: 'Dunes', w: 100, h: 50, ax: 50, ay: 34, nvar: 6, draw(D, v) {
    const r = D.r, c = D.ctx, n = r.int(2, 3);
    const list = []; for (let i = 0; i < n; i++) list.push({ x: 20 + i * (56 / Math.max(1, n - 1)) + (r() - .5) * 8, y: 28 + r() * 14, w: 22 + r() * 10, h: 9 + r() * 5 });
    list.sort((a, b) => a.y - b.y);
    for (const d of list) {
      const xL = d.x - d.w, xR = d.x + d.w * .75, cx = d.x + d.w * .25, cy = d.y - d.h;
      shadowEll(D, d.x + 3, d.y + .5, d.w, 2.2, .16);
      c.beginPath(); c.moveTo(xL, d.y); c.bezierCurveTo(xL + d.w * .55, d.y, cx - d.w * .45, cy, cx, cy);
      c.bezierCurveTo(cx + d.w * .12, cy, cx + d.w * .3, d.y - d.h * .55, xR, d.y); c.closePath();
      const g = c.createLinearGradient(xL, cy, cx, d.y); g.addColorStop(0, '#f6e2ad'); g.addColorStop(1, '#e3c27f');
      c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(120,85,40,.7)'; c.lineWidth = D.lw; c.stroke();
      c.beginPath(); c.moveTo(cx, cy); c.bezierCurveTo(cx + d.w * .12, cy, cx + d.w * .3, d.y - d.h * .55, xR, d.y);
      c.lineTo(cx + d.w * .05, d.y); c.bezierCurveTo(cx - d.w * .02, d.y - d.h * .4, cx + d.w * .02, cy + d.h * .3, cx, cy); c.closePath();
      c.fillStyle = '#c49a58'; c.fill();
      if (D.det) for (let k = 1; k <= 3; k++) { c.beginPath(); c.moveTo(xL + d.w * .35 * k, d.y - .5); c.quadraticCurveTo(xL + d.w * .3 * k + 4, d.y - d.h * .25 * k, cx - 2 - (3 - k), cy + d.h * .35 + k); c.strokeStyle = 'rgba(190,150,90,.4)'; c.lineWidth = D.lw * .6; c.stroke(); }
    }
  },
});
def('reeds', {
  group: 'vegetation', label: 'Marsh (reeds)', w: 70, h: 46, ax: 35, ay: 32, nvar: 4, draw(D, v) {
    const r = D.r;
    ell(D, 26, 34, 18, 6, 'rgba(84,140,160,.85)', 'rgba(40,70,80,.6)'); ell(D, 49, 37, 13, 4.5, 'rgba(84,140,160,.85)', 'rgba(40,70,80,.6)');
    if (D.det) { line(D, [[18, 33], [28, 33]], 'rgba(220,240,245,.7)', D.lw * .7); line(D, [[45, 36.5], [52, 36.5]], 'rgba(220,240,245,.7)', D.lw * .7); }
    const clusters = [[14, 30], [32, 28], [44, 33], [58, 31], [24, 38]];
    clusters.sort((a, b) => a[1] - b[1]);
    for (const [bx, by] of clusters) {
      for (let k = 0; k < 8; k++) {
        const x = bx + (r() - .5) * 6, L = 10 + r() * 9, lean = (r() - .5) * 4;
        line(D, [[x, by], [x + lean, by - L]], r() < .5 ? '#6f8f3a' : '#93a84c', D.lw * 1.1);
        if (k % 3 === 0) ell(D, x + lean, by - L + 1.5, .9, 2.2, '#7a4a24', null);
      }
    }
  },
});
function mound(D, x0, x1, by, peakX, peakY, cols, grass) {
  const c = D.ctx;
  c.beginPath(); c.moveTo(x0, by);
  c.bezierCurveTo(x0 + (peakX - x0) * .35, by - (by - peakY) * .25, peakX - (peakX - x0) * .45, peakY, peakX, peakY);
  c.bezierCurveTo(peakX + (x1 - peakX) * .45, peakY, x1 - (x1 - peakX) * .35, by - (by - peakY) * .25, x1, by);
  c.closePath();
  const g = c.createLinearGradient(x0, peakY, x1, by); g.addColorStop(0, cols[0]); g.addColorStop(.45, cols[1]); g.addColorStop(1, cols[2]);
  c.fillStyle = g; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
  // ombre propre (versant droit)
  c.save(); c.clip();
  c.beginPath(); c.moveTo(peakX, peakY - 2); c.bezierCurveTo(peakX + 4, by - (by - peakY) * .5, peakX + 2, by - 4, peakX + 8, by + 2); c.lineTo(x1 + 4, by + 2); c.lineTo(x1 + 4, peakY - 4); c.closePath();
  c.fillStyle = rgba(cols[2], .45); c.fill(); c.restore();
  if (grass && D.det) {
    const r = D.r;
    for (let k = 0; k < 9; k++) { const x = x0 + (x1 - x0) * (.15 + r() * .7), t = 1 - Math.abs(x - peakX) / ((x1 - x0) / 2); const y = by - (by - peakY) * t * (.3 + r() * .5); line(D, [[x - 1.2, y], [x, y - 2], [x + 1.2, y]], rgba(grass, .8), D.lw * .7); }
  }
}
const HILL_GREEN = ['#b4cc74', '#82a34c', '#4d6d2e'], HILL_ARID = ['#e0c890', '#c09f62', '#7f6337'];
function drawHill(D, cols) {
  const r = D.r;
  // opaque back mound (slightly darker, no haze): hills read as solid ground
  if (r() < .6) mound(D, 40, 96, 44, 70 + r() * 8, 20 + r() * 6, cols.map(c => dk(c, .08)), null);
  mound(D, 5, 90, 50, 42 + r() * 10, 13 + r() * 6, cols, dk(cols[1], .3));
  shadowEll(D, 56, 51, 42, 4, .26);
}
def('hill', { group: 'terrain', label: 'Hill', w: 100, h: 56, ax: 50, ay: 50, nvar: 6, draw(D) { drawHill(D, HILL_GREEN); } });
def('hill_arid', { group: 'terrain', label: 'Hill (arid)', w: 100, h: 56, ax: 50, ay: 50, nvar: 6, draw(D) { drawHill(D, HILL_ARID); } });
function peak(D, ax, ay, wl, wr, by, cols, snow) {
  const r = D.r, L = [ax - wl, by], R = [ax + wr, by], M = [ax + (wr - wl) * .12 + 4, by];
  const left = [], right = [];
  for (let k = 1; k < 4; k++) { const t = k / 4; left.push([ax - wl * t + (r() - .5) * 3, ay + (by - ay) * t + (r() - .5) * 3]); right.push([ax + wr * t + (r() - .5) * 3, ay + (by - ay) * t + (r() - .5) * 2]); }
  const lit = [[ax, ay], ...left, L, M], shade = [[ax, ay], M, R, ...right.slice().reverse()];
  poly(D, lit, cols[0], null); poly(D, shade, cols[1], null);
  if (D.det) {
    for (let k = 0; k < 5; k++) { const t = .2 + k * .15; const p = [ax + (M[0] - ax) * t, ay + (M[1] - ay) * t]; line(D, [p, [p[0] - 6 - r() * 5, p[1] + 6 + r() * 4]], rgba(dk(cols[0], .3), .45), D.lw * .7); }
    for (let k = 0; k < 4; k++) { const t = .25 + k * .17; const p = [ax + (M[0] - ax) * t, ay + (M[1] - ay) * t]; line(D, [p, [p[0] + 5 + r() * 4, p[1] + 5 + r() * 4]], rgba(dk(cols[1], .3), .5), D.lw * .7); }
  }
  if (snow) {
    const sy = ay + (by - ay) * (.3 + r() * .08);
    const tl = (sy - ay) / (by - ay);
    const pl = [ax - wl * tl, sy], pr = [ax + wr * tl, sy], pm = [ax + (M[0] - ax) * tl, sy + 2];
    const jag = [pl, [ax - wl * tl * .55, sy + 3], [ax - wl * tl * .2, sy - 1], pm];
    poly(D, [[ax, ay], ...jag], COL.snow, null);
    poly(D, [[ax, ay], pm, [ax + wr * tl * .35, sy + 3.5], [ax + wr * tl * .7, sy], pr], '#c9d6e6', null);
  }
  poly(D, [[ax, ay], ...left, L, R, ...right.slice().reverse()], null);
  line(D, [[ax, ay], [ax + (M[0] - ax) * .6, ay + (M[1] - ay) * .6]], rgba(COL.ol, .5), D.lw * .6);
}
function drawMountain(D, snow) {
  const r = D.r;
  const far = ['#a9a294', '#7d766a'], main = ['#bcae95', '#7a6c58'];
  if (r() < .8) peak(D, 26 + r() * 6, 30 + r() * 8, 22, 22, 74, far, snow && r() < .6);
  if (r() < .8) peak(D, 72 + r() * 6, 28 + r() * 8, 22, 22, 76, far, snow && r() < .6);
  peak(D, 48 + r() * 6, 8 + r() * 6, 34, 36, 78, main, snow);
  shadowEll(D, 54, 78, 44, 4, .2);
}
def('mountain', { group: 'terrain', label: 'Mountain', w: 100, h: 84, ax: 50, ay: 78, nvar: 6, draw(D) { drawMountain(D, false); } });
def('mountain_snow', { group: 'terrain', label: 'Snowy mountain', w: 100, h: 84, ax: 50, ay: 78, nvar: 6, draw(D) { drawMountain(D, true); } });
def('rock', {
  group: 'terrain', label: 'Rocks', w: 40, h: 30, ax: 20, ay: 24, nvar: 4, draw(D) {
    const r = D.r, list = [[13, 22, 8], [25, 24, 6.5], [20, 17, 5]];
    list.sort((a, b) => a[1] - b[1]);
    for (const [x, y, s] of list) {
      const pts = ngon(x, y - s * .4, s, 6, r()).map(([px, py]) => [px, Math.min(py, y)]);
      poly(D, pts, '#8b8377'); poly(D, [pts[3], pts[4], pts[5], [x, y - s * .55]], '#b7afa2', null);
      shadowEll(D, x + 3, y, s, 1.8, .2);
    }
  },
});

/* ================================================================== DENSE TERRAIN DECOR (terrain.js composition, MODELED)
 * Small stamps composed per hex: mountain massifs (up to 3 peaks), hillocks, tree clumps, grass tufts, scrub,
 * farmsteads. Light from the upper left; never mirrored — variety comes from the variants. */
const MASSIF_PAL = {
  rock: ['#b9a990', '#8d7d68', '#5f5246', '#43392f'],
  peak: ['#b3aea7', '#8a847c', '#5c5956', '#3e3c3a'],
  green: ['#a59b85', '#6c7a4a', '#4f5442', '#2e3a25'],
  arid: ['#c3b296', '#9c8766', '#6b5a45', '#4a3d2d'],
  desert: ['#cf9a6c', '#a8754c', '#7a5236', '#553824'],
};
const OL_ROCK = 'rgba(38,28,20,.55)'; // softer outline: dense ranges read as one mass, not outlined cones
function massifPeak(D, ax, ay, wl, wr, by, pal, snow, haze) {
  const c = D.ctx, r = D.r, h = by - ay;
  const P = haze ? pal.map(x => mix(x, '#aab4bd', haze)) : pal;
  const nk = D.det ? 4 : 3, left = [], right = [];
  for (let k = 1; k < nk; k++) {
    const t = k / nk;
    left.push([ax - wl * t + (r() - .5) * wl * .16, ay + h * t + (r() - .5) * h * .07]);
    right.push([ax + wr * t + (r() - .5) * wr * .16, ay + h * t + (r() - .5) * h * .07]);
  }
  const mx = ax + wr * .18 + (r() - .5) * wr * .1;
  const outline = [[ax, ay], ...right, [ax + wr, by], [ax - wl, by], ...left.slice().reverse()];
  c.save(); pathPts(c, outline); c.clip();
  let g = c.createLinearGradient(0, ay, 0, by); g.addColorStop(0, P[0]); g.addColorStop(1, P[1]);
  c.fillStyle = g; c.fillRect(ax - wl - 2, ay - 2, wl + wr + 4, h + 4);
  pathPts(c, [[ax, ay], [ax + wr + 4, ay - 4], [ax + wr + 4, by + 2], [mx, by + 2]]);
  g = c.createLinearGradient(0, ay, 0, by); g.addColorStop(0, P[2]); g.addColorStop(1, P[3]);
  c.fillStyle = g; c.fill();
  if (D.det) { // gullies
    for (let k = 0; k < 4; k++) { const t = .22 + k * .17, px = ax + (mx - ax) * t - wl * t * .25, py = ay + h * t; line(D, [[px, py], [px - wl * (.12 + r() * .1), py + h * (.14 + r() * .1)]], rgba(P[3], .38), D.lw * .7); }
    for (let k = 0; k < 3; k++) { const t = .3 + k * .2, px = ax + (mx - ax) * t + 1, py = ay + h * t; line(D, [[px, py], [px + wr * (.14 + r() * .1), py + h * (.12 + r() * .1)]], rgba(P[3], .5), D.lw * .7); }
  }
  if (snow > 0) {
    const sy = ay + h * snow, tl = snow;
    poly(D, [[ax, ay], [ax - wl * tl - 1, sy], [ax - wl * tl * .62, sy + h * .07], [ax - wl * tl * .3, sy - h * .03], [ax + (mx - ax) * tl, sy + h * .06]], '#f6f8fa', null);
    poly(D, [[ax, ay], [ax + (mx - ax) * tl, sy + h * .06], [ax + wr * tl * .4, sy + h * .08], [ax + wr * tl * .75, sy - h * .01], [ax + wr * tl + 1, sy]], '#c2cddb', null);
  }
  c.restore();
  poly(D, outline, null, OL_ROCK);
  line(D, [[ax, ay], [ax + (mx - ax) * .55, ay + h * .55]], rgba(P[3], .45), D.lw * .6);
}
const CONIF = { mid: '#2f5f3a', light: '#4f8456', dark: '#163423' };
const DECID = { mid: '#4f7d2e', light: '#80ab49', dark: '#2f5220' };
const AUTUMN = { mid: '#a35c2a', light: '#cf8a45', dark: '#6b3a1a' };
const HOLM = { mid: '#46652f', light: '#6f8f48', dark: '#2a401f' };
const OLIVE = { mid: '#7f9058', light: '#b2bd86', dark: '#4f5d36' };
const OL_TREE = 'rgba(22,30,12,.8)';
function miniConifer(D, x, y, h, cols = CONIF) {
  const c = D.ctx, w = h * .36, tiers = D.det && h > 14 ? 3 : 2, top = y - h, foot = y - h * .14;
  const L = [[x, top]], Rr = [[x, top]];
  for (let k = 1; k <= tiers; k++) { const t = k / tiers, yy = top + (foot - top) * t, ww = w * (.45 + .55 * t); L.push([x - ww, yy]); Rr.push([x + ww, yy]); if (k < tiers) { L.push([x - ww * .5, yy - h * .03]); Rr.push([x + ww * .5, yy - h * .03]); } }
  line(D, [[x, foot], [x, y]], COL.woodD, Math.max(D.lw, h * .07));
  const all = [...L, [x, foot + h * .02], ...Rr.slice().reverse()];
  poly(D, all, null, OL_TREE, D.lw * 1.6);
  poly(D, [...L, [x, foot + h * .02]], cols.mid, null);
  poly(D, [...Rr, [x, foot + h * .02]], cols.dark, null);
  if (D.det) line(D, [[x - w * .15, top + h * .2], [x - w * .5, top + h * .45]], rgba(cols.light, .7), D.lw * .8);
}
function miniCypress(D, x, y, h) {
  const c = D.ctx, w = h * .16, top = y - h;
  line(D, [[x, y - h * .1], [x, y]], COL.woodD, Math.max(D.lw, h * .06));
  c.beginPath(); c.moveTo(x, top); c.bezierCurveTo(x + w * 1.4, top + h * .35, x + w * 1.2, y - h * .12, x, y - h * .08); c.bezierCurveTo(x - w * 1.2, y - h * .12, x - w * 1.4, top + h * .35, x, top); c.closePath();
  const g = c.createLinearGradient(x - w, 0, x + w, 0); g.addColorStop(0, '#4f7f44'); g.addColorStop(.55, '#2f5a32'); g.addColorStop(1, '#1a3520');
  c.fillStyle = g; c.fill(); c.strokeStyle = OL_TREE; c.lineWidth = D.lw; c.stroke();
}
function miniBroad(D, x, y, h, cols = DECID) {
  const c = D.ctx, R = h * .36, cy = y - h * .62;
  line(D, [[x, y], [x, cy + R * .4]], COL.woodD, Math.max(D.lw, h * .08));
  c.fillStyle = OL_TREE; c.beginPath(); c.arc(x, cy, R + D.lw * .9, 0, TAU); c.fill();
  c.fillStyle = cols.dark; c.beginPath(); c.arc(x, cy, R, 0, TAU); c.fill();
  c.fillStyle = cols.mid; c.beginPath(); c.arc(x - R * .12, cy - R * .12, R * .8, 0, TAU); c.fill();
  c.fillStyle = cols.light; c.beginPath(); c.arc(x - R * .34, cy - R * .36, R * .42, 0, TAU); c.fill();
}
function miniUmbrella(D, x, y, h) {
  const c = D.ctx, rx = h * .42, ry = h * .16, cy = y - h * .78;
  line(D, [[x, y], [x + h * .04, cy + ry * .5]], '#6b4528', Math.max(D.lw, h * .06));
  ell(D, x, cy, rx, ry, '#2d4a25', OL_TREE, D.lw);
  ell(D, x - rx * .12, cy - ry * .25, rx * .82, ry * .7, '#4f7336', null);
  ell(D, x - rx * .35, cy - ry * .45, rx * .35, ry * .32, '#7a9a52', null);
}
function miniPalm(D, x, y, h) {
  const c = D.ctx, tx = x + h * .1, ty = y - h * .82;
  c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x - h * .02, y - h * .45, tx, ty); c.strokeStyle = '#7d5a36'; c.lineWidth = Math.max(D.lw, h * .07); c.stroke();
  for (let k = 0; k < 6; k++) {
    const a = Math.PI * (1.05 + k / 5 * .9), L = h * .38;
    c.beginPath(); c.moveTo(tx, ty); c.quadraticCurveTo(tx + Math.cos(a) * L * .6, ty + Math.sin(a) * L * .5 - h * .06, tx + Math.cos(a) * L, ty + Math.sin(a) * L * .35 + h * .1);
    c.strokeStyle = k % 2 ? '#5d8f35' : '#3f6c27'; c.lineWidth = Math.max(D.lw, h * .07); c.stroke();
  }
}
function drawMassif(D, pal, snowy) {
  const r = D.r, P = MASSIF_PAL[pal], sf = () => snowy ? .36 + r() * .24 : 0;
  shadowEll(D, 57, 76, 44, 5, .26);
  if (r() < .65) { const sx = r() < .5 ? 24 + r() * 8 : 68 + r() * 8; massifPeak(D, sx, 22 + r() * 8, 24 + r() * 4, 24 + r() * 4, 70, P, snowy ? sf() * .85 : 0, .3); }
  massifPeak(D, 45 + r() * 10, 5 + r() * 8, 30 + r() * 6, 32 + r() * 6, 74, P, sf(), 0);
  if (r() < .45) { const sx = r() < .5 ? 27 + r() * 6 : 68 + r() * 6; massifPeak(D, sx, 42 + r() * 6, 17 + r() * 4, 19 + r() * 4, 76, P, 0, 0); }
  if (pal === 'green') {
    const n = 5 + ((r() * 3) | 0), list = [];
    for (let k = 0; k < n; k++) list.push([12 + r() * 76, 72 + r() * 6, 9 + r() * 5]);
    list.sort((a, b) => a[1] - b[1]);
    for (const [x, y, h] of list) miniConifer(D, x, y, h);
  }
}
for (const pal of Object.keys(MASSIF_PAL)) for (const sn of [0, 1]) {
  if (sn && (pal === 'desert' || pal === 'arid')) continue;
  def(`massif_${pal}${sn ? '_s' : ''}`, { group: 'terrain', label: `Mountain massif (${pal}${sn ? ', snow' : ''})`, w: 100, h: 82, ax: 50, ay: 74, nvar: 12, draw(D) { drawMassif(D, pal, !!sn); } });
}
const HILLOCK = {
  green: ['#aac46c', '#7f9c49', '#4c672c'], dry: ['#cfc282', '#a89a5c', '#6e6238'], arid: ['#e0c890', '#c09f62', '#7f6337'],
  med: ['#b9b474', '#8e8b4e', '#5b5a33'], wood: ['#93b060', '#6a8a3e', '#3f5a26'],
};
function drawHillock(D, k) {
  const r = D.r, cols = HILLOCK[k];
  shadowEll(D, 57, 47, 44, 4, .26);
  if (r() < .4) mound(D, 38 + r() * 6, 96, 42, 68 + r() * 8, 18 + r() * 6, cols.map(c => dk(c, .08)), null);
  const x0 = 4 + r() * 6, x1 = 92 - r() * 6, px = 38 + r() * 16, py = 10 + r() * 8;
  mound(D, x0, x1, 46, px, py, cols, k === 'arid' ? null : dk(cols[1], .3));
  if (k === 'wood' || k === 'med') {
    const n = k === 'wood' ? 5 + ((r() * 3) | 0) : 4 + ((r() * 3) | 0), list = [];
    for (let j = 0; j < n; j++) { const x = x0 + (x1 - x0) * (.15 + r() * .7), t = 1 - Math.abs(x - px) / ((x1 - x0) / 2); list.push([x, 46 - (46 - py) * t * (.35 + r() * .45), 11 + r() * 5]); }
    list.sort((a, b) => a[1] - b[1]);
    for (const [x, y, h] of list) {
      if (k === 'wood') (r() < .4 ? miniConifer(D, x, y, h * 1.15) : miniBroad(D, x, y, h, DECID));
      else ell(D, x, y - h * .18, h * .3, h * .2, r() < .5 ? '#5f6b3a' : '#7d8a4a', OL_TREE, D.lw * .8);
    }
  }
}
for (const k of Object.keys(HILLOCK)) def('hillock_' + k, { group: 'terrain', label: `Hill (${k})`, w: 100, h: 52, ax: 50, ay: 46, nvar: 12, draw(D) { drawHillock(D, k); } });
function drawClump(D, type, v) {
  const r = D.r, n = 5 + ((r() * 3) | 0), trees = [];
  for (let k = 0; k < n; k++) { const a = k / n * TAU + r() * .6, d = Math.sqrt(.2 + r() * .8); trees.push([50 + Math.cos(a) * 30 * d, 52 + Math.sin(a) * 9 * d]); }
  trees.sort((a, b) => a[1] - b[1]);
  shadowEll(D, 57, 55, 40, 9, .2, true);
  trees.forEach(([x, y], k) => {
    const u = r();
    if (type === 'conifer' || (type === 'mixed' && u < .5)) miniConifer(D, x, y, 30 + r() * 9);
    else if (type === 'palm') miniPalm(D, x, y, 30 + r() * 8);
    else if (type === 'med') { if (u < .3) miniUmbrella(D, x, y, 30 + r() * 6); else if (u < .55) miniCypress(D, x, y, 32 + r() * 8); else miniBroad(D, x, y, 24 + r() * 6, r() < .3 ? OLIVE : HOLM); }
    else miniBroad(D, x, y, 26 + r() * 7, v === 7 && k === 1 ? AUTUMN : DECID);
  });
}
for (const t of ['broad', 'conifer', 'mixed', 'med', 'palm']) def('clump_' + t, { group: 'vegetation', label: `Tree clump (${t})`, w: 100, h: 66, ax: 50, ay: 54, nvar: 8, draw(D, v) { drawClump(D, t, v); } });
function drawTufts(D, cols) {
  const r = D.r, n = 2 + ((r() * 2) | 0);
  for (let k = 0; k < n; k++) {
    const bx = 8 + (k + .2 + r() * .6) / n * 24, by = 16 + r() * 5, col = cols[k % cols.length];
    for (let j = 0; j < 6; j++) { const a = -Math.PI / 2 + (j - 2.5) * .28 + (r() - .5) * .12, L = 5 + r() * 4; line(D, [[bx, by], [bx + Math.cos(a) * L, by + Math.sin(a) * L]], col, Math.max(D.lw, 1.1)); }
  }
}
def('tuft', { group: 'vegetation', label: 'Grass tufts', w: 40, h: 24, ax: 20, ay: 19, nvar: 6, draw(D) { drawTufts(D, ['#5f7f30', '#7f9c3e', '#4a6a26']); } });
def('tuft_dry', { group: 'vegetation', label: 'Dry grass tufts', w: 40, h: 24, ax: 20, ay: 19, nvar: 6, draw(D) { drawTufts(D, ['#a89a52', '#c4b56e', '#857a40']); } });
function drawScrub(D, cols) {
  const r = D.r, n = 2 + ((r() * 3) | 0), list = [];
  for (let k = 0; k < n; k++) list.push([8 + r() * 28, 15 + r() * 7, 3.5 + r() * 3]);
  list.sort((a, b) => a[1] - b[1]);
  for (const [x, y, s] of list) {
    shadowEll(D, x + 1.5, y + .3, s * 1.1, s * .35, .2, true);
    ell(D, x, y - s * .5, s, s * .7, cols[1], OL_TREE, D.lw * .8);
    ell(D, x - s * .3, y - s * .75, s * .45, s * .32, cols[0], null);
  }
  if (D.det && r() < .5) { const x = 6 + r() * 30; ell(D, x, 22, 1.6, 1, '#b5a58a', COL.olSoft, D.lw * .4); }
}
def('scrub_med', { group: 'vegetation', label: 'Maquis scrub', w: 44, h: 28, ax: 22, ay: 22, nvar: 6, draw(D) { drawScrub(D, ['#93a15a', '#56653a']); } });
def('scrub_sage', { group: 'vegetation', label: 'Steppe scrub', w: 44, h: 28, ax: 22, ay: 22, nvar: 6, draw(D) { drawScrub(D, ['#c2c290', '#8c8c62']); } });
def('farmstead', {
  group: 'economie', label: 'Farmstead (villa rustica, modeled)', w: 100, h: 76, ax: 50, ay: 56, nvar: 4, draw(D, v) {
    const P = ISO(50, 56), W = COL.plaster, r = D.r;
    poly(D, isoRect(P, -30, -24, 60, 48), 'rgba(196,170,112,.55)', null); // yard
    boxShadow(D, P, -20, -16, 26, 14, 10);
    box(D, P, -20, -16, 0, 26, 14, 9, W);
    gableX(D, P, -20.4, -16.4, 9, 26.8, 14.8, 5, COL.roof, dk(W, .2));
    boxShadow(D, P, 8, -4, 14, 16, 7);
    box(D, P, 8, -4, 0, 14, 16, 7, '#c9a679');
    gableY(D, P, 7.7, -4.3, 7, 14.6, 16.6, 4, COL.roofD, '#c9a679');
    if (D.det) { // fence + haystack
      line(D, [P(-28, 18), P(-4, 18), P(-4, 24)], 'rgba(92,58,30,.8)', D.lw * .8);
      const p = P(-20, 10); ell(D, p[0], p[1] - 3, 4, 3.4, '#d8b55a', COL.ol, D.lw * .7);
    }
    const t = P(-28, 6); miniBroad(D, t[0], t[1], 18, v % 2 ? DECID : OLIVE);
  },
});

/* ================================================================== VILLE ROMAINE */
const WALLS = ['#e0a96f', '#e7c08a', '#d38c5b', '#ead1a2', '#dca063'];
def('insula', {
  group: 'ville', label: 'Insula (apartment block)', ...BB, nvar: 8, draw(D) {
    const P = ISO(50, 72), r = D.r, w = r.range(22, 28), d = r.range(18, 22), h = r.range(26, 38), wall = r.pick(WALLS);
    const x = -w / 2, y = -d / 2;
    boxShadow(D, P, x, y, w, d, h);
    box(D, P, x, y, 0, w, d, h, wall);
    if (D.det) {
      holes(D, P, 'y', x, x + w, y + d, 0, Math.round(w / 6), 2.6, 5.5, 'rgba(60,36,22,.85)', true);
      holes(D, P, 'x', y, y + d, x + w, 0, Math.round(d / 6), 2.4, 5, 'rgba(40,24,14,.8)', true);
      for (let z = 9; z < h - 4; z += 7.5) {
        holes(D, P, 'y', x, x + w, y + d, z, Math.round(w / 4.5), 1.8, 3, 'rgba(60,36,22,.75)');
        holes(D, P, 'x', y, y + d, x + w, z, Math.round(d / 4.5), 1.6, 3, 'rgba(40,24,14,.7)');
      }
      poly(D, [P(x, y + d, 7.5), P(x + w, y + d, 7.5), P(x + w, y + d + 1.6, 7.5), P(x, y + d + 1.6, 7.5)], COL.wood, COL.olSoft, D.lw * .6);
    }
    hipRoof(D, P, x - .8, y - .8, h, w + 1.6, d + 1.6, 4.5, COL.roof);
  },
});
def('domus', {
  group: 'ville', label: 'Atrium house (domus)', ...BB, nvar: 6, draw(D) {
    const P = ISO(50, 72), r = D.r, w = r.range(28, 34), d = r.range(24, 28), h = 10, x = -w / 2, y = -d / 2;
    const dh = d * .62;
    boxShadow(D, P, x, y, w, d, h);
    box(D, P, x, y, 0, w, dh, h, { top: COL.roof, left: COL.plaster, right: dk(COL.plaster, .25) });
    poly(D, [P(x, y + dh, 0), P(x + w, y + dh, 0), P(x + w, y + dh, 2.2), P(x, y + dh, 2.2)], '#a8463a', null);
    // toit compluviate (pentes vers l'atrium)
    const ix = x + w * .36, iw = w * .28, iy = y + dh * .32, id = dh * .36;
    poly(D, isoRect(P, x - .6, y - .6, w + 1.2, dh + 1.2, h + 2.5), COL.roof);
    poly(D, isoRect(P, ix, iy, iw, id, h + 2.5), dk(COL.plaster, .55));
    poly(D, isoRect(P, ix + iw * .2, iy + id * .2, iw * .6, id * .6, h + 2.5), '#5a95b8', null);
    for (const [a, b] of [[[x - .6, y - .6], [ix, iy]], [[x + w + .6, y - .6], [ix + iw, iy]], [[x + w + .6, y + dh + .6], [ix + iw, iy + id]], [[x - .6, y + dh + .6], [ix, iy + id]]]) line(D, [P(a[0], a[1], h + 2.5), P(b[0], b[1], h + 2.5)], rgba(COL.roofD, .8), D.lw * .7);
    if (D.det) holes(D, P, 'y', x, x + w, y + dh, 2.5, 3, 2.2, 4, 'rgba(60,36,22,.8)');
    // péristyle / jardin devant
    const gy = y + dh;
    poly(D, isoRect(P, x, gy, w, d - dh), '#8fae56', rgba(COL.leafD, .7));
    box(D, P, x, y + d - 1.2, 0, w, 1.2, 2.6, COL.plaster);
    box(D, P, x + w - 1.2, gy, 0, 1.2, d - dh, 2.6, COL.plaster);
    if (D.det) {
      for (let k = 0; k < 3; k++) { const p = P(x + w * (.25 + k * .25), gy + (d - dh) * .45, 0); blobTree(D, p[0], p[1] - 3, 2.8, TREE_COLS[k % 4], 4); }
      const pp = P(x + w * .5, gy + (d - dh) * .5); ell(D, pp[0], pp[1], 2.4, 1.1, '#6aa4c4', COL.olSoft, D.lw * .5);
    }
  },
});
/** Temple à colonnes, façade vers +y. o : x,y,w,d,z0,pod,ch,nf,ns,peri,stone,roof,acro */
function templeDraw(D, P, o) {
  const { x, y, w, d } = o, z0 = o.z0 || 0, pod = o.pod ?? 4, ch = o.ch ?? 12, M = o.stone || COL.marble, RF = o.roof || COL.roof;
  const ent = Math.max(1.6, ch * .16), rh = Math.min(w * .26, 7);
  boxShadow(D, P, x, y, w, d, pod + ch + ent + rh, .26, !!o.shadowOver);
  if (o.steps !== false) {
    for (let k = 0; k < 3; k++) box(D, P, x - (2 - k) * .9, y - (2 - k) * .9, z0 + k * pod / 3, w + (2 - k) * 1.8, d + (2 - k) * 1.8, pod / 3, dk(M, .08));
  } else box(D, P, x, y, z0, w, d, pod, o.podCol || dk(M, .1));
  const z = z0 + pod, m = o.peri ? Math.min(w, d) * .16 : w * .06, fr = d * (o.peri ? .2 : .32);
  box(D, P, x + m, y + m, z, w - 2 * m, d - fr - m, ch, M);
  if (D.det) poly(D, isoRect(P, x + m, y + d - fr, w - 2 * m, fr - (o.peri ? m : 0), z), dk(M, .12), null);
  if (o.peri && o.ns) colsX(D, P, y + 1, y + d - 1, x + w - 1, z, ch, o.ns, M);
  colsY(D, P, x + .5, x + w - .5, y + d - 1, z, ch, o.nf || 4, M);
  box(D, P, x - .3, y - .3, z + ch, w + .6, d + .6, ent, { top: lt(M, .1), left: M, right: dk(M, .2) });
  if (D.fine) line(D, [P(x - .3, y + d + .3, z + ch + ent * .55), P(x + w + .3, y + d + .3, z + ch + ent * .55)], rgba(dk(M, .4), .5), D.lw * .5);
  gableY(D, P, x - .6, y - .6, z + ch + ent, w + 1.2, d + 1.2, rh, RF, M);
  if (D.det) {
    const a = P(x + w * .12, y + d + .6, z + ch + ent + rh * .12), b = P(x + w * .88, y + d + .6, z + ch + ent + rh * .12), t = P(x + w / 2, y + d + .6, z + ch + ent + rh * .78);
    poly(D, [a, b, t], dk(M, .14), null);
    if (D.fine && o.sculpt) for (let k = 1; k < 6; k++) { const q = P(x + w * (.18 + k * .11), y + d + .6, z + ch + ent + rh * .2); circ(D, q[0], q[1] - (3 - Math.abs(3 - k)) * .6, .6, rgba(o.sculpt, .9), null); }
  }
  if (o.acro) { const t = P(x + w / 2, y + d + .6, z + ch + ent + rh); poly(D, [[t[0] - 1.2, t[1]], [t[0] + 1.2, t[1]], [t[0], t[1] - 3]], o.acro, COL.ol, D.lw * .6); }
}
def('temple', {
  group: 'ville', label: 'Temple (podium, pediment)', ...BB, nvar: 4, draw(D, v) {
    const P = ISO(50, 72), big = v % 2;
    templeDraw(D, P, big ? { x: -12, y: -18, w: 24, d: 34, pod: 6, ch: 15, nf: 6, ns: 7, peri: true } : { x: -11, y: -16, w: 22, d: 30, pod: 6, ch: 14, nf: 4, ns: 0 });
  },
});
def('forum', {
  group: 'ville', label: 'Forum with porticoes', ...BB, nvar: 4, draw(D) {
    const P = ISO(50, 72), X0 = -26, X1 = 26, Y0 = -18, Y1 = 18;
    poly(D, isoRect(P, X0, Y0, X1 - X0, Y1 - Y0), COL.paving);
    if (D.det) { for (let x = X0 + 4; x < X1; x += 4) line(D, [P(x, Y0), P(x, Y1)], 'rgba(150,130,100,.25)', D.lw * .5); for (let y = Y0 + 4; y < Y1; y += 4) line(D, [P(X0, y), P(X1, y)], 'rgba(150,130,100,.25)', D.lw * .5); }
    const portico = (x0, x1) => {
      box(D, P, x0, Y0, 0, x1 - x0, 6, 9, { top: COL.roof, left: dk(COL.stone, .5), right: dk(COL.stone, .25) });
      colsY(D, P, x0, x1, Y0 + 6, 0, 9, Math.max(2, Math.round((x1 - x0) / 3.5)), COL.stone);
      gableX(D, P, x0 - .3, Y0 - .3, 9, x1 - x0 + .6, 6.6, 2.4, COL.roof, COL.stone);
    };
    portico(X0, -10); portico(10, X1);
    templeDraw(D, P, { x: -8, y: -24, w: 16, d: 20, pod: 5, ch: 12, nf: 4, ns: 0, shadowOver: true });
    // statue équestre
    box(D, P, -1.5, 3, 0, 3, 4, 3.5, COL.stone);
    const s = P(0, 5, 3.5); poly(D, [[s[0] - 2.2, s[1]], [s[0] + 2.2, s[1] - 1], [s[0] + 2.4, s[1] - 3.6], [s[0] + .4, s[1] - 6], [s[0] - 1, s[1] - 3.5]], '#6f5a35', COL.ol, D.lw * .6);
    box(D, P, X1 - 6, Y0 + 6, 0, 6, Y1 - Y0 - 6, 7, COL.stone);
    gableY(D, P, X1 - 6.3, Y0 + 6, 7, 6.6, Y1 - Y0 - 5.7, 2.2, COL.roof, COL.stone);
    box(D, P, X0, Y1 - 5, 0, X1 - X0 - 6, 5, 5.5, COL.stone);
    gableX(D, P, X0 - .3, Y1 - 5.3, 5.5, X1 - X0 - 5.4, 5.6, 1.8, COL.roof, COL.stone);
    if (D.det) holes(D, P, 'y', X0, X1 - 6, Y1, 0, 7, 2.2, 3.8, 'rgba(60,40,25,.75)', true);
  },
});
def('basilica', {
  group: 'ville', label: 'Basilica', ...BB, nvar: 3, draw(D) {
    const P = ISO(50, 72), M = COL.stone;
    boxShadow(D, P, -24, -11, 48, 22, 20);
    box(D, P, -24, -11, 0, 48, 22, 10, M, { top: false });
    poly(D, [P(-24, -11, 10), P(24, -11, 10), P(24, -6, 13), P(-24, -6, 13)], dk(COL.roof, .12));
    box(D, P, -24, -6, 10, 48, 12, 9, M);
    if (D.det) { holes(D, P, 'y', -24, 24, 6, 12, 9, 2.4, 5, 'rgba(60,40,25,.8)', true); holes(D, P, 'y', -24, 24, 11, 2, 8, 2.6, 6, 'rgba(60,40,25,.8)', true); }
    poly(D, [P(-24, 11, 10), P(24, 11, 10), P(24, 6, 13), P(-24, 6, 13)], COL.roof);
    gableX(D, P, -24.5, -6.5, 19, 49, 13, 4, COL.roof, M);
    const apse = []; for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + k / 10 * Math.PI; apse.push([24 + Math.cos(a) * 6, Math.sin(a) * 6]); }
    extrude(D, P, apse, 0, 11, M, dk(M, .3), dk(COL.roof, .05), { smooth: true });
  },
});
def('baths', {
  group: 'ville', label: 'Baths', ...BB, nvar: 3, draw(D) {
    const P = ISO(50, 72), B = '#d29a6a';
    boxShadow(D, P, -22, -14, 44, 22, 12);
    box(D, P, -22, -14, 0, 36, 22, 12, B);
    if (D.det) holes(D, P, 'y', -22, 14, 8, 3, 5, 3.4, 7, 'rgba(50,40,40,.8)', true);
    vaultY(D, P, -15, -14, 8, 12, 5.5, '#b9a58a');
    vaultY(D, P, -3, -14, 8, 12, 5.5, '#b9a58a');
    const rot = ngon(21, -4, 8.5, 18);
    extrude(D, P, rot, 0, 12, B, dk(B, .3), null, { smooth: true });
    dome(D, P, 21, -4, 12, 8.5, '#c4b49a');
    // palestre et natatio
    poly(D, isoRect(P, -22, 8, 36, 9), '#e2cf9e');
    poly(D, isoRect(P, -16, 10, 14, 5), '#5ea2c6', COL.olSoft);
    if (D.det) line(D, [P(-15, 11), P(-4, 11)], 'rgba(230,248,255,.8)', D.lw * .7);
    box(D, P, -22, 16, 0, 36, 1.2, 3.5, COL.stone);
    colsY(D, P, -22, 14, 17.2, 0, 3.5, 9, COL.stone);
  },
});
function theatreBowl(D, o) {
  const { cx, cy, rx, ry, H } = o, S = o.stone || COL.stone, f0 = .3, N = D.det ? 9 : 5, c = D.ctx;
  shadowEll(D, cx + rx * .1, cy - ry * .2, rx * 1.05, ry * 1.1, .22);
  poly(D, [[cx - rx, cy], [cx - rx, cy - H], [cx - rx * f0, cy]], dk(S, .05));
  poly(D, [[cx + rx, cy], [cx + rx, cy - H], [cx + rx * f0, cy]], dk(S, .2));
  for (let k = 0; k <= N; k++) {
    const f = 1 - k * (1 - f0) / N, z = H * (f - f0) / (1 - f0);
    c.beginPath(); c.moveTo(cx - rx * f, cy - z); c.ellipse(cx, cy - z, rx * f, ry * f, 0, Math.PI, TAU); c.closePath();
    c.fillStyle = k === 0 ? lt(S, .12) : (k % 2 ? S : dk(S, .07)); c.fill();
    c.strokeStyle = k === 0 ? COL.ol : 'rgba(110,85,55,.6)'; c.lineWidth = k === 0 ? D.lw : D.lw * .6; c.stroke();
  }
  if (D.det) for (const a of [-.8, -.55, -.3, .3, .55, .8]) { const t = Math.PI * 1.5 + a * Math.PI / 2; line(D, [[cx + Math.cos(t) * rx * f0, cy + Math.sin(t) * ry * f0], [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry - H]], 'rgba(110,85,55,.45)', D.lw * .7); }
  c.beginPath(); c.ellipse(cx, cy, rx * f0, ry * f0, 0, Math.PI, TAU); c.closePath(); c.fillStyle = lt(COL.marble, .1); c.fill(); c.strokeStyle = COL.olSoft; c.lineWidth = D.lw * .6; c.stroke();
  if (o.stage !== false) {
    const x0 = cx - rx * .78, x1 = cx + rx * .78, yb = cy + ry * .42, sh = o.stageH ?? H * .52, dep = ry * .28;
    poly(D, [[x0, yb - sh - dep], [x1, yb - sh - dep], [x1, yb - sh], [x0, yb - sh]], lt(S, .14));
    poly(D, [[x0, yb], [x1, yb], [x1, yb - sh], [x0, yb - sh]], dk(S, .05));
    if (D.det) {
      for (const t of [-.5, 0, .5]) { const x = cx + t * rx * .6, w = rx * .08; poly(D, [[x - w, yb], [x + w, yb], [x + w, yb - sh * .55], [x, yb - sh * .72], [x - w, yb - sh * .55]], 'rgba(60,40,25,.8)', null); }
      for (let k = 0; k <= 8; k++) { const x = x0 + (x1 - x0) * k / 8; line(D, [[x, yb], [x, yb - sh]], 'rgba(110,85,55,.35)', D.lw * .6); }
    }
  }
}
def('theatre', { group: 'ville', label: 'Theatre', ...BB, nvar: 2, draw(D) { theatreBowl(D, { cx: 50, cy: 66, rx: 40, ry: 22, H: 16 }); } });
def('odeon', {
  group: 'ville', label: 'Odeon (roofed theatre)', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72);
    boxShadow(D, P, -15, -12, 30, 24, 16);
    box(D, P, -15, -12, 0, 30, 24, 14, COL.stone);
    if (D.det) { holes(D, P, 'y', -15, 15, 12, 4, 5, 2.4, 6, 'rgba(60,40,25,.8)', true); holes(D, P, 'x', -12, 12, 15, 4, 4, 2.2, 6, 'rgba(40,25,15,.75)', true); }
    hipRoof(D, P, -15.8, -12.8, 14, 31.6, 25.6, 6, COL.roof);
  },
});
/** Amphithéâtre / arène elliptique en vue frontale. */
function amphi(D, o) {
  const { cx, cy, rx, ry, H } = o, S = o.stone || COL.travertine, st = o.storeys || 2, att = o.attic ? .55 : 0, c = D.ctx;
  shadowEll(D, cx + rx * .12, cy + ry * .12, rx * 1.03, ry * 1.08, .26);
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI); c.lineTo(cx - rx, cy - H); c.ellipse(cx, cy - H, rx, ry, 0, Math.PI, 0, true); c.closePath();
  const g = c.createLinearGradient(cx - rx, 0, cx + rx, 0); g.addColorStop(0, lt(S, .2)); g.addColorStop(.45, S); g.addColorStop(1, dk(S, .32));
  c.fillStyle = g; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
  const hs = H / (st + att), N = D.fine ? 30 : D.det ? 20 : 12;
  for (let s = 0; s < st; s++) {
    for (let i = 0; i < N; i++) {
      const t = Math.PI * (i + .5) / N, sw = Math.sin(t), aw = Math.PI * rx / N * sw * .5;
      if (aw * D.s < .8) continue;
      const bx = cx - Math.cos(t) * rx, by = cy + ry * sw - s * hs - hs * .1, ah = hs * .66;
      c.beginPath(); c.moveTo(bx - aw / 2, by); c.lineTo(bx - aw / 2, by - ah + aw / 2); c.ellipse(bx, by - ah + aw / 2, aw / 2, Math.min(aw / 2, ah * .4), 0, Math.PI, TAU); c.lineTo(bx + aw / 2, by); c.closePath();
      c.fillStyle = rgba(dk(S, .62), .85 - (1 - sw) * .3); c.fill();
    }
    if (s > 0 || D.det) { c.beginPath(); c.ellipse(cx, cy - s * hs, rx, ry, 0, 0, Math.PI); c.strokeStyle = rgba(dk(S, .45), .55); c.lineWidth = D.lw * .7; c.stroke(); }
  }
  if (att) {
    const z = st * hs; c.beginPath(); c.ellipse(cx, cy - z, rx, ry, 0, 0, Math.PI); c.strokeStyle = rgba(dk(S, .45), .6); c.lineWidth = D.lw * .7; c.stroke();
    if (D.det) for (let i = 0; i < N; i += 2) { const t = Math.PI * (i + .5) / N, sw = Math.sin(t), aw = Math.PI * rx / N * sw * .3; if (aw * D.s < .7) continue; const bx = cx - Math.cos(t) * rx, by = cy + ry * sw - z - hs * att * .35; c.fillStyle = rgba(dk(S, .6), .7); c.fillRect(bx - aw / 2, by - hs * att * .3, aw, hs * att * .3); }
  }
  // cavea intérieure
  const K = D.det ? 8 : 4, top = cy - H;
  ell(D, cx, top, rx, ry, lt(S, .18));
  const dz = ry * .055;
  for (let k = 1; k <= K; k++) { const f = 1 - k * .055 * (8 / K); ell(D, cx, top + k * dz * (8 / K), rx * f, ry * f, k % 2 ? '#d9c7a1' : '#cbb791', k === 1 ? COL.olSoft : null, D.lw * .5); }
  const fa = .5, za = top + K * dz * (8 / K) + ry * .03;
  ell(D, cx, za, rx * fa + .8, ry * fa + .6, dk(S, .3), null);
  ell(D, cx, za + .6, rx * fa, ry * fa, COL.sand, COL.olSoft, D.lw * .6);
  if (o.masts && D.fine) for (let i = 0; i < 40; i++) { const t = i / 40 * TAU; const x = cx + Math.cos(t) * rx, y = top + Math.sin(t) * ry; line(D, [[x, y], [x, y - 2.4]], rgba(COL.woodD, .8), D.lw * .6); }
}
def('amphitheatre', { group: 'ville', label: 'Amphitheatre', ...BB, nvar: 2, draw(D) { amphi(D, { cx: 50, cy: 68, rx: 40, ry: 21, H: 15, storeys: 2 }); } });
/** Cirque : piste allongée, spina, obélisque, metae. */
function circusDraw(D, o) {
  const { x0, x1, cy, ry, H } = o, S = o.stone || COL.travertine, c = D.ctx, xc = x1 - 2 * ry;
  const shape = (yo, sc, inset = 0) => { const r2 = ry * sc; c.beginPath(); c.moveTo(x0 + inset, cy + yo - r2); c.lineTo(xc, cy + yo - r2); c.ellipse(xc, cy + yo, 2 * r2, r2, 0, -Math.PI / 2, Math.PI / 2); c.lineTo(x0 + inset, cy + yo + r2); c.closePath(); };
  under(D, cc => { cc.beginPath(); cc.moveTo(x0 + 3, cy + 3 - ry); cc.lineTo(xc + 3, cy + 3 - ry); cc.ellipse(xc + 3, cy + 3, 2 * ry, ry, 0, -Math.PI / 2, Math.PI / 2); cc.lineTo(x0 + 3, cy + 3 + ry); cc.closePath(); cc.fillStyle = 'rgba(26,16,8,.24)'; cc.fill(); });
  // façade avant
  c.beginPath(); c.moveTo(x0, cy + ry); c.lineTo(xc, cy + ry); c.ellipse(xc, cy, 2 * ry, ry, 0, Math.PI / 2, 0, true); c.lineTo(xc + 2 * ry, cy - H); c.ellipse(xc, cy - H, 2 * ry, ry, 0, 0, Math.PI / 2); c.lineTo(x0, cy + ry - H); c.closePath();
  const g = c.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, lt(S, .15)); g.addColorStop(.7, S); g.addColorStop(1, dk(S, .35));
  c.fillStyle = g; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
  const tiers = o.tiers || 1, th = H / tiers;
  if (D.det) for (let t = 0; t < tiers; t++) { const n = Math.round((xc - x0) / 3.2); for (let i = 0; i < n; i++) { const x = x0 + 1.6 + i * 3.2, by = cy + ry - t * th - th * .12, ah = th * .62; c.beginPath(); c.moveTo(x - .8, by); c.lineTo(x - .8, by - ah + .8); c.arc(x, by - ah + .8, .8, Math.PI, TAU); c.lineTo(x + .8, by); c.closePath(); c.fillStyle = rgba(dk(S, .6), .85); c.fill(); } }
  poly(D, [[x0, cy - ry - H], [x0, cy + ry - H], [x0, cy + ry], [x0 - 1.2, cy + ry - .6], [x0 - 1.2, cy - ry - H - .6]], dk(S, .1));
  // gradins puis piste
  shape(-H, 1); c.fillStyle = lt(S, .15); c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
  const K = D.det ? 5 : 3;
  for (let k = 1; k <= K; k++) { const sc = 1 - k * .07; shape(-H + k * H * .55 / K, sc, k * 1.2); c.fillStyle = k % 2 ? '#d7c49d' : '#cab48d'; c.fill(); }
  shape(-H * .4, .62, K * 1.2 + 1); c.fillStyle = COL.sand; c.fill(); c.strokeStyle = COL.olSoft; c.lineWidth = D.lw * .6; c.stroke();
  // carceres
  { const t = cy - ry - H - 2, b = cy + ry - H, cw = Math.max(4, ry * .4);
    poly(D, [[x0, t], [x0 + cw, t + 1], [x0 + cw, b + 1], [x0, b]], lt(S, .08));
    if (D.det) for (let k = 0; k < 6; k++) { const y = t + 2 + k * (b - t - 2) / 6; poly(D, [[x0 + cw - .2, y], [x0 + cw - .2, y + (b - t) / 10], [x0 + cw - 1.4, y + (b - t) / 10 - .3], [x0 + cw - 1.4, y - .3]], 'rgba(60,40,25,.85)', null); }
    for (const yy of [t, b]) { poly(D, [[x0 - .5, yy + 1], [x0 + 3.5, yy + 1], [x0 + 3.5, yy - 4], [x0 - .5, yy - 4]], S); poly(D, [[x0 - .5, yy - 4], [x0 + 3.5, yy - 4], [x0 + 1.5, yy - 6.5]], COL.roof); } }
  // spina
  const sy = cy - H * .4, sx0 = x0 + (xc - x0) * .2, sx1 = xc + ry * .9;
  poly(D, [[sx0, sy - 1], [sx1, sy - 1], [sx1, sy + 1], [sx0, sy + 1]], dk(S, .1), COL.olSoft, D.lw * .6);
  poly(D, [[sx0, sy - 2.4], [sx1, sy - 2.4], [sx1, sy - 1], [sx0, sy - 1]], lt(S, .1), COL.olSoft, D.lw * .6);
  for (const mx of [sx0, sx1]) for (let k = -1; k <= 1; k++) poly(D, [[mx + k * 1.2 - .6, sy - 2.4], [mx + k * 1.2 + .6, sy - 2.4], [mx + k * 1.2, sy - 6]], COL.gold, COL.ol, D.lw * .5);
  if (o.obelisk) { const ox = (sx0 + sx1) / 2, oh = o.obeliskH || 13; poly(D, [[ox - .9, sy - 2.4], [ox + .9, sy - 2.4], [ox + .6, sy - 2.4 - oh], [ox, sy - 4 - oh], [ox - .6, sy - 2.4 - oh]], COL.granite, COL.ol, D.lw * .6); }
  if (o.pulvinar) frontTemple(D, (x0 + xc) / 2 + 6, cy - ry - H + 2.5, 9, 4, 4, COL.marble, COL.roof);
}
def('circus', { group: 'ville', label: 'Circus (track, spina)', ...BB, nvar: 2, draw(D) { circusDraw(D, { x0: 6, x1: 94, cy: 70, ry: 14, H: 7, obelisk: false }); } });
/** Arcade (aqueduc / pont) le long de x, faces ±y. */
function arcadeFace(D, P, Y, x0, x1, z0, z1, n, col, spring = .45) {
  const c = D.ctx, step = (x1 - x0) / n, a = step * .34;
  c.beginPath();
  let p = P(x0, Y, z0); c.moveTo(p[0], p[1]);
  for (const q of [P(x1, Y, z0), P(x1, Y, z1), P(x0, Y, z1)]) c.lineTo(q[0], q[1]);
  c.closePath();
  for (let i = 0; i < n; i++) {
    const cx = x0 + step * (i + .5), zs = z0 + (z1 - z0) * spring;
    const ra = Math.min(a, (z1 - zs) * .85);
    p = P(cx - a, Y, z0); c.moveTo(p[0], p[1]);
    for (let k = 0; k <= 8; k++) { const t = Math.PI - k / 8 * Math.PI; const q = P(cx + a * Math.cos(t), Y, zs + ra * Math.sin(t)); c.lineTo(q[0], q[1]); }
    p = P(cx + a, Y, z0); c.lineTo(p[0], p[1]); c.closePath();
  }
  c.fillStyle = col; c.fill('evenodd'); c.strokeStyle = COL.ol; c.lineWidth = D.lw * .8; c.stroke();
}
function arcadeRun(D, P, x0, x1, t, z0, z1, n, col, spring) {
  arcadeFace(D, P, -t, x0, x1, z0, z1, n, dk(col, .35), spring);
  poly(D, [P(x1, -t, z0), P(x1, t, z0), P(x1, t, z1), P(x1, -t, z1)], dk(col, .25));
  poly(D, [P(x0, -t, z1), P(x1, -t, z1), P(x1, t, z1), P(x0, t, z1)], lt(col, .15));
  arcadeFace(D, P, t, x0, x1, z0, z1, n, col, spring);
}
def('aqueduct', {
  group: 'ville', label: 'Aqueduct (arches)', ...BB, nvar: 2, draw(D, v) {
    const P = ISO(50, 72), S = COL.tufa;
    shadowPoly(D, [P(-42, 2), P(42, 2), P(46, 8), P(-38, 8)], .2);
    if (v % 2) { arcadeRun(D, P, -42, 42, 2.2, 0, 18, 6, S, .45); arcadeRun(D, P, -42, 42, 2, 18, 27, 12, S, .4); box(D, P, -42, -2, 27, 84, 4, 2.4, S); }
    else { arcadeRun(D, P, -42, 42, 2.2, 0, 20, 7, S, .45); box(D, P, -42, -2.2, 20, 84, 4.4, 2.6, S); }
  },
});
def('bridge', {
  group: 'ville', label: 'Bridge', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72);
    river(D, 50, 72, 40, 11);
    for (const x of [-30, 30]) { const p = P(x, 0); ell(D, p[0], p[1], 13, 6, '#93ad5a', rgba(COL.leafD, .5)); }
    arcadeRun(D, P, -30, 30, 3, 0, 9, 4, COL.stone, .3);
    box(D, P, -30, -3.6, 9, 60, 1, 1.6, COL.stone); box(D, P, -30, 2.6, 9, 60, 1, 1.6, COL.stone);
    poly(D, isoRect(P, -30, -2.6, 60, 5.2, 9), '#b8aa8c', null);
  },
});
/** Fleuve (bande d'eau orientée selon l'axe y iso, bords fondus). */
function river(D, cx, cy, len, wid) {
  const c = D.ctx, a = Math.atan2(.5, -1);
  c.save(); c.translate(cx, cy); c.rotate(a);
  const g = c.createLinearGradient(-len, 0, len, 0);
  g.addColorStop(0, rgba(COL.water, 0)); g.addColorStop(.18, rgba(COL.water, .95)); g.addColorStop(.82, rgba(COL.water, .95)); g.addColorStop(1, rgba(COL.water, 0));
  c.beginPath(); c.moveTo(-len, -wid * .8); c.bezierCurveTo(-len * .3, -wid * 1.1, len * .3, -wid * .7, len, -wid); c.lineTo(len, wid); c.bezierCurveTo(len * .3, wid * .8, -len * .3, wid * 1.1, -len, wid * .9); c.closePath();
  c.fillStyle = g; c.fill();
  if (D.det) { c.strokeStyle = 'rgba(230,246,252,.7)'; c.lineWidth = D.lw * .7; for (const [x, y] of [[-len * .4, -wid * .3], [len * .2, wid * .35], [len * .5, -wid * .4]]) { c.beginPath(); c.moveTo(x - 3, y); c.quadraticCurveTo(x, y - 1, x + 3, y); c.stroke(); } }
  c.restore();
}
function crenels(D, P, x0, x1, Y, z, step = 2.2) {
  if (!D.det) return;
  for (let x = x0 + .3; x < x1 - .5; x += step) box(D, P, x, Y - 1, z, step * .5, 1, 1.5, COL.stone, { stroke: COL.olSoft });
}
function tower(D, P, x, y, w, h, col = COL.stone, roof) {
  box(D, P, x, y, 0, w, w, h, col);
  if (roof) hipRoof(D, P, x - .4, y - .4, h, w + .8, w + .8, w * .45, roof); else crenels(D, P, x, x + w, y + w, h, w / 3);
  if (D.det) holes(D, P, 'y', x, x + w, y + w, h * .62, 1, 1.4, 3, 'rgba(40,25,15,.85)', true);
}
function gate(D, P, x, w, h, t = 3) {
  tower(D, P, x - 7, -t - 1, 7, h + 6, COL.stone);
  box(D, P, x, -t, 0, w, 2 * t, h, COL.stone);
  const c = D.ctx, a = w * .3, pts = [P(x + w / 2 - a, t, 0)];
  for (let k = 0; k <= 8; k++) { const th = Math.PI - k / 8 * Math.PI; pts.push(P(x + w / 2 + a * Math.cos(th), t, h * .45 + a * Math.sin(th))); }
  pts.push(P(x + w / 2 + a, t, 0)); poly(D, pts, '#3c2a1c', COL.ol, D.lw * .7);
  crenels(D, P, x, x + w, t, h);
  tower(D, P, x + w, -t - 1, 7, h + 6, COL.stone);
  void c;
}
def('walls', {
  group: 'ville', label: 'Walls and gate', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72), h = 12;
    shadowPoly(D, [P(-42, 3), P(42, 3), P(48, 9), P(-36, 9)], .2);
    tower(D, P, -44, -4, 7, h + 5);
    box(D, P, -37, -2.5, 0, 22, 5, h, COL.stone); crenels(D, P, -37, -15, 2.5, h);
    gate(D, P, -8, 16, h + 2);
    box(D, P, 15, -2.5, 0, 22, 5, h, COL.stone); crenels(D, P, 15, 37, 2.5, h);
    tower(D, P, 37, -4, 7, h + 5);
  },
});
def('gate', { group: 'ville', label: 'City gate', ...BB, nvar: 1, draw(D) { const P = ISO(50, 72); boxShadow(D, P, -16, -4, 32, 8, 18); gate(D, P, -8, 16, 15, 4); } });
function ship(D, P, o) {
  // o : L (longueur), bw (demi-largeur), banks, sail, merchant, col, stripe
  const L = o.L, hw = (x) => o.bw * Math.sqrt(Math.max(0, 1 - Math.pow((x) / (L / 2), 4))), N = 16, c = D.ctx, zd = o.zd || 4.5;
  const top = [], bot = [];
  for (let i = 0; i <= N; i++) { const x = -L / 2 + L * i / N; top.push(P(x, hw(x), zd)); bot.push(P(x, hw(x) * .35, 0)); }
  shadowPoly(D, [P(-L / 2, 0, 0), P(0, o.bw + 3, 0), P(L / 2, 0, 0), P(0, -o.bw, 0)], .18);
  const deck = []; for (let i = 0; i <= N; i++) { const x = -L / 2 + L * i / N; deck.push(P(x, -hw(x), zd)); }
  for (let i = N; i >= 0; i--) { const x = -L / 2 + L * i / N; deck.push(P(x, hw(x), zd)); }
  poly(D, deck, '#b7895a');
  poly(D, [...top, ...bot.slice().reverse()], o.col || '#6b4428');
  if (o.stripe) { const s1 = []; for (let i = 0; i <= N; i++) { const x = -L / 2 + L * i / N; s1.push(P(x, hw(x), zd - .4)); } for (let i = N; i >= 0; i--) { const x = -L / 2 + L * i / N; s1.push(P(x, hw(x) * .92, zd - 1.6)); } poly(D, s1, o.stripe, null); }
  if (o.ram) poly(D, [P(L / 2 - 1, 0, 1.6), P(L / 2 + 5, 0, .6), P(L / 2 - 1, 0, -.2)], COL.bronze);
  // poupe recourbée
  const st = P(-L / 2, 0, zd), c1 = P(-L / 2 - 3, 0, zd + 6), c2 = P(-L / 2 + 2, 0, zd + 10);
  c.beginPath(); c.moveTo(st[0], st[1]); c.quadraticCurveTo(c1[0], c1[1], c2[0], c2[1]); c.strokeStyle = COL.ol; c.lineWidth = 2.8 / D.s + D.lw; c.lineCap = 'round'; c.stroke(); c.strokeStyle = o.col || '#6b4428'; c.lineWidth = 2.2 / D.s; c.stroke();
  if (o.merchant) { const pr = P(L / 2, 0, zd), pc = P(L / 2 + 2, 0, zd + 5); line(D, [pr, pc], '#6b4428', 1.6 / D.s); }
  if (o.eye && D.det) { const e = P(L / 2 - 4, hw(L / 2 - 4), zd - 1.5); circ(D, e[0], e[1], .9, '#fff', COL.ol, D.lw * .5); circ(D, e[0], e[1], .4, '#111', null); }
  // rames
  if (o.banks) {
    const n = Math.round(L / 3.2);
    for (let b = 0; b < o.banks; b++) for (let i = 1; i < n; i++) {
      const x = -L / 2 + L * i / n - b * .8; if (Math.abs(x) > L * .4) continue;
      const a = P(x, hw(x) * .8, 1.6 + b * 1.4), e = P(x + 1.2, hw(x) + 5 + b * 1.2, -1);
      line(D, [a, e], b === 0 ? '#d9bd85' : '#bf9f68', D.lw * .9);
    }
  }
  if (o.sail) {
    const m0 = P(o.mastX || 0, 0, zd), m1 = P(o.mastX || 0, 0, zd + o.sail);
    line(D, [m0, m1], COL.woodD, 1.2 / D.s + D.lw * .3);
    const sw = o.sailW || L * .3, x = o.mastX || 0, zt = zd + o.sail - 1, zb = zd + o.sail * .4;
    const q = [P(x, -sw / 2, zt), P(x, sw / 2, zt), P(x + 2, sw / 2, zb), P(x + 2, -sw / 2, zb)];
    const cc = c; cc.beginPath(); cc.moveTo(q[0][0], q[0][1]); cc.lineTo(q[1][0], q[1][1]); cc.quadraticCurveTo(q[1][0] + 2.5, (q[1][1] + q[2][1]) / 2, q[2][0], q[2][1]);
    cc.quadraticCurveTo((q[2][0] + q[3][0]) / 2 + 1, (q[2][1] + q[3][1]) / 2 + 2.5, q[3][0], q[3][1]); cc.quadraticCurveTo(q[3][0] + 2, (q[3][1] + q[0][1]) / 2, q[0][0], q[0][1]); cc.closePath();
    cc.fillStyle = o.sailCol || '#f1e5c7'; cc.fill(); cc.strokeStyle = COL.ol; cc.lineWidth = D.lw; cc.stroke();
    if (o.sailStripe) line(D, [P(x + 1, 0, zt), P(x + 2, 0, zb)], o.sailStripe, 1.6 / D.s);
    line(D, [P(x, -sw / 2 - 1, zt + .4), P(x, sw / 2 + 1, zt + .4)], COL.woodD, D.lw * 1.3);
  }
  if (D.det) { const b = P(L / 2 + 1, 0, 0); for (let k = 0; k < 3; k++) line(D, [[b[0] - 2 - k * 3, b[1] + 1 + k * 1.8], [b[0] - 6 - k * 4, b[1] + 2 + k * 2]], 'rgba(240,250,255,.8)', D.lw * .8); }
}
def('port', {
  group: 'ville', label: 'Harbour (quays, mole, ships)', ...BB, nvar: 3, draw(D, v) {
    const P = ISO(50, 72), c = D.ctx;
    c.beginPath(); c.ellipse(52, 80, 44, 18, 0, 0, TAU);
    const g = c.createRadialGradient(52, 80, 4, 52, 80, 44); g.addColorStop(0, rgba(COL.water, .95)); g.addColorStop(.8, rgba(COL.water, .85)); g.addColorStop(1, rgba(COL.water, 0));
    c.fillStyle = g; c.fill();
    box(D, P, -32, -16, 0, 56, 8, 3, COL.stone);
    box(D, P, 22, -8, 0, 6, 30, 3, COL.stone);
    if (D.det) {
      box(D, P, -26, -24, 3, 20, 8, 7, '#e2b07a'); gableX(D, P, -26.4, -24.4, 10, 20.8, 8.8, 2.6, COL.roof);
      box(D, P, -2, -24, 3, 16, 8, 6, '#e8c99a'); gableX(D, P, -2.4, -24.4, 9, 16.8, 8.8, 2.4, COL.roof);
      for (let k = 0; k < 6; k++) { const p = P(-20 + k * 2, -10, 3); poly(D, [[p[0] - .7, p[1]], [p[0] + .7, p[1]], [p[0] + .9, p[1] - 2.5], [p[0], p[1] - 3.6], [p[0] - .9, p[1] - 2.5]], '#c47a45', COL.olSoft, D.lw * .5); }
      const cr = P(8, -10, 3), ct = P(12, -2, 18); line(D, [cr, ct], COL.woodD, 1 / D.s + D.lw * .3); line(D, [ct, [ct[0], ct[1] + 9]], 'rgba(60,40,20,.8)', D.lw * .6);
    }
    ship(D, ISO(36 + (v % 2) * 6, 86), { L: 22, bw: 4.2, zd: 3.8, sail: 15, sailW: 10, merchant: true, col: '#7a4c2a', sailStripe: 'rgba(160,40,40,.7)', mastX: 1 });
    if (v % 3 !== 1) ship(D, ISO(86, 90), { L: 14, bw: 2.8, zd: 3, sail: 9, sailW: 6, merchant: true, col: '#6b4428' });
  },
});
function pharosFire(D, x, y, r) {
  const c = D.ctx, g = c.createRadialGradient(x, y, 0, x, y, r * 2.6);
  g.addColorStop(0, 'rgba(255,240,170,.95)'); g.addColorStop(.35, 'rgba(255,170,60,.6)'); g.addColorStop(1, 'rgba(255,140,40,0)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 2.6, 0, TAU); c.fill();
  c.beginPath(); c.moveTo(x - r * .7, y + r * .5); c.quadraticCurveTo(x - r * .6, y - r * .6, x, y - r * 1.4); c.quadraticCurveTo(x + r * .6, y - r * .6, x + r * .7, y + r * .5); c.closePath();
  c.fillStyle = '#ffb347'; c.fill(); c.strokeStyle = '#c4541a'; c.lineWidth = D.lw * .6; c.stroke();
}
def('lighthouse', {
  group: 'ville', label: 'Lighthouse', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72);
    poly(D, [[28, 76], [36, 66], [50, 63], [66, 66], [74, 76], [60, 81], [40, 81]], '#8f877b');
    boxShadow(D, P, -7, -7, 14, 14, 30);
    box(D, P, -7, -7, 2, 14, 14, 14, COL.stone);
    box(D, P, -5, -5, 16, 10, 10, 14, lt(COL.stone, .1));
    if (D.det) { holes(D, P, 'y', -7, 7, 7, 8, 2, 1.6, 3, 'rgba(40,25,15,.8)', true); holes(D, P, 'y', -5, 5, 5, 22, 1, 1.4, 3, 'rgba(40,25,15,.8)', true); }
    box(D, P, -3.5, -3.5, 30, 7, 7, 4, dk(COL.stone, .05));
    const f = P(0, 0, 37); pharosFire(D, f[0], f[1], 3);
  },
});
def('horrea', {
  group: 'ville', label: 'Warehouses (horrea)', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72), W = '#d9a46c';
    boxShadow(D, P, -26, -13, 52, 26, 11);
    box(D, P, -26, -13, 0, 52, 9, 10, W); gableX(D, P, -26.4, -13.4, 10, 52.8, 9.8, 3, COL.roof, dk(W, .2));
    poly(D, isoRect(P, -26, -4, 52, 8), '#ccb68c');
    box(D, P, -26, 4, 0, 52, 9, 10, W);
    if (D.det) { holes(D, P, 'y', -26, 26, 13, 0, 10, 2.2, 5.5, 'rgba(60,36,22,.85)', true); holes(D, P, 'x', 4, 13, 26, 5, 2, 1.4, 2.4, 'rgba(40,24,14,.8)'); }
    gableX(D, P, -26.4, 3.6, 10, 52.8, 9.8, 3, COL.roof, dk(W, .2));
  },
});
/** Groupe de bronze (quadrige) posé en (x, y) écran. */
function quadriga(D, q, k) {
  const B = '#6f6236';
  poly(D, [[q[0] - 4 * k, q[1]], [q[0] + 4 * k, q[1] - 1.4 * k], [q[0] + 4 * k, q[1] - 2.2 * k], [q[0] - 4 * k, q[1] - .8 * k]], dk(B, .2), COL.ol, D.lw * .5);
  for (let i = 0; i < 4; i++) { const x = q[0] - 3.2 * k + i * 1.7 * k, y = q[1] - 1 * k - i * .45 * k; poly(D, [[x - .5 * k, y], [x + .6 * k, y], [x + .9 * k, y - 2.6 * k], [x + 1.4 * k, y - 3.4 * k], [x + .3 * k, y - 3 * k]], B, COL.ol, D.lw * .4); }
  poly(D, [[q[0] + 2.6 * k, q[1] - 2 * k], [q[0] + 4 * k, q[1] - 2.4 * k], [q[0] + 3.8 * k, q[1] - 5.6 * k], [q[0] + 3 * k, q[1] - 5.6 * k]], B, COL.ol, D.lw * .4);
}
function triumphalArch(D, P, o = {}) {
  const w = o.w || 24, t = o.t || 8, h = o.h || 20, M = o.stone || COL.marble, x = -w / 2, y = -t / 2, c = D.ctx;
  boxShadow(D, P, x, y, w, t, h + 6);
  poly(D, [P(x + w, y, 0), P(x + w, y + t, 0), P(x + w, y + t, h), P(x + w, y, h)], dk(M, .25));
  if (D.det) { const pts = []; const a = w * .07; for (let k = 0; k <= 8; k++) { const th = k / 8 * Math.PI; pts.push(P(x + w, -Math.cos(th) * a, h * .42 + Math.sin(th) * a)); } pts.push(P(x + w, a, 0), P(x + w, -a, 0)); poly(D, pts, '#4a3626', null); }
  const arch = (cx, a, zs) => { const pts = [P(cx - a, y + t, 0), P(cx - a, y + t, zs)]; for (let k = 1; k < 8; k++) { const th = Math.PI - k / 8 * Math.PI; pts.push(P(cx + a * Math.cos(th), y + t, zs + a * Math.sin(th))); } pts.push(P(cx + a, y + t, zs), P(cx + a, y + t, 0)); return pts; };
  const openings = [[0, w * .17, h * .5]]; if (o.triple) openings.push([-w * .32, w * .07, h * .32], [w * .32, w * .07, h * .32]);
  c.beginPath(); for (const q of [P(x, y + t, 0), P(x + w, y + t, 0), P(x + w, y + t, h), P(x, y + t, h)]) c.lineTo(q[0], q[1]); c.closePath();
  for (const [ox, a, zs] of openings) { const pts = arch(ox, a, zs); c.moveTo(pts[0][0], pts[0][1]); for (const q of pts) c.lineTo(q[0], q[1]); c.closePath(); }
  for (const [ox, a, zs] of openings) { const pts = arch(ox, a, zs); poly(D, pts, '#3e2c1e', null); const far = arch(ox, a, zs).map(([px, py]) => [px + t, py - t * .5]); c.save(); pathPts(c, pts); c.clip(); poly(D, far, '#cdbb92', null); c.restore(); }
  pathPts(c, [P(x, y + t, 0), P(x + w, y + t, 0), P(x + w, y + t, h), P(x, y + t, h)]);
  c.beginPath(); for (const q of [P(x, y + t, 0), P(x + w, y + t, 0), P(x + w, y + t, h), P(x, y + t, h)]) c.lineTo(q[0], q[1]); c.closePath();
  for (const [ox, a, zs] of openings) { const pts = arch(ox, a, zs); c.moveTo(pts[0][0], pts[0][1]); for (const q of pts) c.lineTo(q[0], q[1]); c.closePath(); }
  c.fillStyle = M; c.fill('evenodd'); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
  if (D.det) for (const u of [-.42, -.24, .24, .42]) { const xx = u * w; poly(D, [P(xx - .7, y + t + .2, 0), P(xx + .7, y + t + .2, 0), P(xx + .7, y + t + .2, h), P(xx - .7, y + t + .2, h)], lt(M, .3), COL.olSoft, D.lw * .5); }
  box(D, P, x - .4, y - .4, h, w + .8, t + .8, 6, M);
  if (D.det) for (let k = 0; k < 3; k++) line(D, [P(x + w * .2, y + t + .4, h + 1.5 + k * 1.3), P(x + w * .8, y + t + .4, h + 1.5 + k * 1.3)], 'rgba(90,70,40,.55)', D.lw * .6);
  if (o.quadriga !== false && D.det) quadriga(D, P(0, 0, h + 6), 1);
}
def('arch', { group: 'ville', label: 'Triumphal arch', ...BB, nvar: 2, draw(D, v) { triumphalArch(D, ISO(50, 70), { triple: v % 2 === 1, w: v % 2 ? 30 : 22, h: v % 2 ? 22 : 20 }); } });
def('library', {
  group: 'ville', label: 'Library', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72), M = COL.marble;
    boxShadow(D, P, -20, -14, 40, 26, 20);
    box(D, P, -20, -14, 0, 40, 20, 18, dk(M, .05));
    if (D.det) holes(D, P, 'x', -14, 6, 20, 6, 4, 2, 6, 'rgba(50,35,25,.8)', true);
    poly(D, isoRect(P, -20, 6, 40, 6, 0), dk(M, .1));
    colsY(D, P, -20, 20, 11.5, 0, 16, 10, M);
    box(D, P, -20.4, 5.6, 16, 40.8, 6.8, 2.4, M);
    hipRoof(D, P, -20.6, -14.6, 18, 41.2, 21.2, 4, COL.roof);
    gableY(D, P, -8, 5.6, 18.4, 16, 6.8, 4.5, COL.roof, M);
  },
});


/* ================================================================== MILITAIRE */
/** Aigle légionnaire (aquila) au sommet d'une hampe ; (x, y) = pied de la hampe, L = hauteur. */
function aquila(D, x, y, L, k) {
  line(D, [[x, y], [x, y - L]], '#5a3c20', 1.1 * k / D.s + D.lw * .3);
  const bx = x, by = y - L - 2.2 * k;
  const pts = [[-6, 0], [-5, -4.6], [-3, -3.4], [-1.4, -1.6], [-.8, -3.2], [.8, -3.2], [1.4, -1.6], [3, -3.4], [5, -4.6], [6, 0], [2.4, 1.4], [1.3, 3], [-1.3, 3], [-2.4, 1.4]]
    .map(([a, b]) => [bx + a * .55 * k, by + b * .55 * k]);
  poly(D, pts, COL.gold, COL.ol, D.lw * .8);
  circ(D, bx, by - 2.2 * k, .85 * k, COL.gold, COL.ol, D.lw * .7);
  ell(D, bx, y - L + 1.2 * k, 1.5 * k, 1 * k, null, '#c9962f', .55 * k);
}
/** Vexillum : étendard carré rouge à franges d'or sur traverse. */
function vexillum(D, x, y, L, k) {
  line(D, [[x, y], [x, y - L]], '#5a3c20', 1 * k / D.s + D.lw * .3);
  const t = y - L + 1.2 * k, w = 3.8 * k, h = 6.4 * k, c = D.ctx;
  line(D, [[x - w - .6 * k, t], [x + w + .6 * k, t]], '#5a3c20', .8 * k / D.s + D.lw * .2);
  c.beginPath(); c.moveTo(x - w, t + .3 * k); c.lineTo(x + w, t + .3 * k); c.lineTo(x + w, t + h);
  c.quadraticCurveTo(x + w * .5, t + h + 1.2 * k, x, t + h); c.quadraticCurveTo(x - w * .5, t + h - 1.2 * k, x - w, t + h); c.closePath();
  c.fillStyle = COL.red; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw * .8; c.stroke();
  line(D, [[x - w, t + h + .2 * k], [x, t + h + .2 * k], [x + w, t + h + .2 * k]], COL.gold, .7 * k);
  if (k * D.s > 2.5) { line(D, [[x - w * .6, t + h * .45], [x + w * .6, t + h * .45]], 'rgba(240,200,110,.8)', .5 * k); }
  poly(D, [[x - .9 * k, y - L], [x + .9 * k, y - L], [x, y - L - 2 * k]], COL.gold, COL.ol, D.lw * .5);
}
function roundRectIso(P, x, y, w, d, r, z = 0) {
  const pts = [], corners = [[x + w - r, y + r, -Math.PI / 2], [x + w - r, y + d - r, 0], [x + r, y + d - r, Math.PI / 2], [x + r, y + r, Math.PI]];
  for (const [cx, cy, a0] of corners) for (let k = 0; k <= 4; k++) { const a = a0 + k / 4 * Math.PI / 2; pts.push(P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z)); }
  return pts;
}
function barrack(D, P, x, y, w, d, along) {
  box(D, P, x, y, 0, w, d, 3, '#e4cfa4');
  if (along === 'x') gableX(D, P, x - .2, y - .2, 3, w + .4, d + .4, 1.3, COL.roof, '#cdb487');
  else gableY(D, P, x - .2, y - .2, 3, w + .4, d + .4, 1.3, COL.roof, '#e4cfa4');
}
def('castra', {
  group: 'militaire', label: 'Legionary fortress (eagle, vexillum)', w: 100, h: 100, ax: 50, ay: 66, nvar: 2, draw(D) {
    const P = ISO(50, 66), WALL = '#d8c69d', k = D.lod < 50 ? 2.3 : D.lod < 100 ? 1.8 : 1.5;
    poly(D, roundRectIso(P, -31, -21, 62, 42, 7), '#8c7652', null);
    poly(D, roundRectIso(P, -28, -18, 56, 36, 5), '#bfa77c');
    const road = '#ddd0ab';
    poly(D, isoRect(P, -27, 5, 54, 2.6), road, null); poly(D, isoRect(P, -1.4, 7.6, 2.8, 9.4), road, null); poly(D, isoRect(P, -1.4, -17, 2.8, 8), road, null);
    // murs arrière
    tower(D, P, -29, -19, 4.4, 8);
    box(D, P, -24.6, -18, 0, 20.6, 2, 5, WALL); crenels(D, P, -24.6, -4, -16, 5, 1.8);
    tower(D, P, -4, -19.4, 3.6, 7.5); tower(D, P, .4, -19.4, 3.6, 7.5);
    box(D, P, 4, -18, 0, 20.6, 2, 5, WALL); crenels(D, P, 4, 24.6, -16, 5, 1.8);
    tower(D, P, 24.6, -19, 4.4, 8);
    box(D, P, -28, -14.6, 0, 2, 29.4, 5, WALL);
    // intérieur (ordre de profondeur)
    const items = [];
    for (let i = 0; i < 3; i++) { items.push([-23 + i * 5.2 - 15 + 4, () => barrack(D, P, -23 + i * 5.2, -14.5, 2.6, 17.5, 'y')]); items.push([9 + i * 5.2 - 6, () => barrack(D, P, 9 + i * 5.2, -14.5, 2.6, 17.5, 'y')]); }
    items.push([0, () => {
      box(D, P, -7, -9, 0, 14, 13, 5, { top: COL.roof, left: '#ead8b0', right: '#c4ab80' });
      poly(D, isoRect(P, -4.2, -6, 8.4, 7.4, 5), '#d8c8a2'); box(D, P, -7, -9, 5, 14, 3.4, 3, '#ead8b0'); gableX(D, P, -7.2, -9.2, 8, 14.4, 3.8, 1.6, COL.roof);
      if (D.det) holes(D, P, 'y', -7, 7, 4, 0, 3, 2, 3.4, 'rgba(60,40,25,.85)', true);
    }]);
    for (const [xx, yy] of [[-25, 9], [-25, 12.6], [3.4, 9], [3.4, 12.6]]) items.push([xx + 11 + yy, () => barrack(D, P, xx, yy, 21.6, 2.4, 'x')]);
    items.sort((a, b) => a[0] - b[0]).forEach(it => it[1]());
    // murs avant et droit, porte prétorienne
    box(D, P, 26, -14.6, 0, 2, 29.4, 5, WALL); crenels(D, P, 26, 28, 14.8, 5);
    tower(D, P, -29, 15, 4.4, 8);
    box(D, P, -24.6, 16, 0, 18.4, 2, 5, WALL); crenels(D, P, -24.6, -6.2, 18, 5, 1.8);
    tower(D, P, -6.6, 15.2, 4.2, 8.6); box(D, P, -2.4, 16.2, 4.4, 4.8, 1.6, 2.6, WALL); tower(D, P, 2.4, 15.2, 4.2, 8.6);
    box(D, P, 6.6, 16, 0, 18, 2, 5, WALL); crenels(D, P, 6.6, 24.6, 18, 5, 1.8);
    tower(D, P, 24.6, 15, 4.4, 8);
    // enseignes
    const a = P(-2, 5, 5), b = P(2.4, 5.4, 5);
    aquila(D, a[0], a[1], 13 * k, k);
    vexillum(D, b[0] + 3 * k, b[1], 11.5 * k, k);
    shadowPoly(D, roundRectIso(P, -28, -14, 62, 36, 5), .16);
  },
});
def('fortlet', {
  group: 'militaire', label: 'Auxiliary fort', w: 100, h: 100, ax: 50, ay: 70, nvar: 2, draw(D) {
    const P = ISO(50, 70), WALL = '#d3c096';
    poly(D, roundRectIso(P, -17, -17, 34, 34, 5), '#8c7652', null);
    poly(D, roundRectIso(P, -14, -14, 28, 28, 3), '#bfa77c');
    tower(D, P, -15, -15, 4.2, 8); box(D, P, -10.8, -14, 0, 21.6, 2, 5, WALL); tower(D, P, 10.8, -15, 4.2, 8);
    box(D, P, -14, -10.8, 0, 2, 21.6, 5, WALL);
    barrack(D, P, -9, -9, 3, 11, 'y'); barrack(D, P, 5.5, -9, 3, 11, 'y');
    box(D, P, -4, -9, 0, 8, 8, 4.5, { top: COL.roof, left: '#ead8b0', right: '#c4ab80' }); hipRoof(D, P, -4.2, -9.2, 4.5, 8.4, 8.4, 2.4, COL.roof);
    barrack(D, P, -9, 4.5, 18, 2.6, 'x');
    box(D, P, 12, -10.8, 0, 2, 21.6, 5, WALL);
    tower(D, P, -15, 10.8, 4.2, 8); box(D, P, -10.8, 12, 0, 7.6, 2, 5, WALL);
    tower(D, P, -3.6, 11.2, 3.4, 8); tower(D, P, 1.8, 11.2, 3.4, 8);
    box(D, P, 5.2, 12, 0, 5.6, 2, 5, WALL); tower(D, P, 10.8, 10.8, 4.2, 8);
    if (D.lod < 60) { const b = P(0, -4, 4.5); vexillum(D, b[0], b[1], 13, D.lod < 40 ? 1.7 : 1.2); }
    shadowPoly(D, roundRectIso(P, -14, -12, 34, 30, 4), .16);
  },
});
function palisade(D, P, axis, a0, a1, F, z, h) {
  const n = Math.max(2, Math.round((a1 - a0) / 1.5)), step = (a1 - a0) / n;
  const q = axis === 'x' ? (u, zz) => P(u, F, zz) : (u, zz) => P(F, u, zz);
  if (!D.det) { const pts = [q(a0, z), q(a1, z)]; for (let i = n; i >= 0; i--) { pts.push(q(a0 + i * step, z + h + (i % 2 ? 1 : 0))); } poly(D, pts, axis === 'x' ? '#9a6a3c' : '#77502c'); return; }
  for (let i = 0; i < n; i++) {
    const a = a0 + i * step + .1, b = a0 + (i + 1) * step - .1, hh = h + (i % 3) * .35;
    poly(D, [q(a, z), q(b, z), q(b, z + hh), q((a + b) / 2, z + hh + 1.2), q(a, z + hh)], (axis === 'x' ? (i % 2 ? '#a06f40' : '#8f6236') : (i % 2 ? '#7a522d' : '#6c4826')), COL.olSoft, D.lw * .5);
  }
}
function woodTower(D, P, x, y, z, w, h, roof = COL.roof) {
  box(D, P, x, y, z, w, w, h * .62, COL.stone);
  box(D, P, x - 2, y - 2, z + h * .6, w + 4, w + 4, 1, COL.woodD);
  box(D, P, x + .5, y + .5, z + h * .62, w - 1, w - 1, h * .38, COL.wood);
  if (D.det) { line(D, [P(x - 2, y + w + 2, z + h * .6 + 3), P(x + w + 2, y + w + 2, z + h * .6 + 3), P(x + w + 2, y - 2, z + h * .6 + 3)], COL.woodD, D.lw * .9); holes(D, P, 'y', x + .5, x + w - .5, y + w - .5, z + h * .7, 1, 1.6, 2.4, 'rgba(30,20,12,.85)'); }
  hipRoof(D, P, x - 1, y - 1, z + h, w + 2, w + 2, w * .55, roof);
}
def('watchtower', {
  group: 'militaire', label: 'Watchtower', w: 100, h: 100, ax: 50, ay: 76, nvar: 2, draw(D) {
    const P = ISO(50, 76);
    poly(D, isoRect(P, -13, -13, 26, 26), '#a99a6c');
    palisade(D, P, 'x', -13, 13, -13, 0, 4.5); palisade(D, P, 'y', -13, 13, -13, 0, 4.5);
    boxShadow(D, P, -5, -5, 10, 10, 30, .22, true);
    woodTower(D, P, -5, -5, 0, 10, 26);
    const f = P(6.5, 6.5, 18.5); pharosFire(D, f[0], f[1], 1.6);
    palisade(D, P, 'y', -13, 13, 13, 0, 4.5); palisade(D, P, 'x', -13, 13, 13, 0, 4.5);
  },
});
def('trireme', {
  group: 'militaire', label: 'Fleet: trireme', w: 100, h: 100, ax: 50, ay: 70, nvar: 2, draw(D, v) {
    ship(D, ISO(48, 70), { L: 56, bw: 6, zd: 7, banks: 3, ram: true, eye: true, stripe: v ? '#2f5d8e' : '#8e2f2f', sail: 24, sailW: 20, col: '#5c3a21', mastX: 2, sailStripe: 'rgba(110,31,79,.8)' });
  },
});
def('liburna', {
  group: 'militaire', label: 'Fleet: liburna', w: 100, h: 100, ax: 50, ay: 70, nvar: 2, draw(D) {
    ship(D, ISO(50, 70), { L: 42, bw: 4.6, zd: 5.5, banks: 2, ram: true, eye: true, stripe: '#2f5d8e', sail: 18, sailW: 14, col: '#634027', mastX: 1 });
  },
});
def('limes', {
  group: 'militaire', label: 'Limes (palisade, ditch)', w: 100, h: 100, ax: 50, ay: 70, nvar: 2, draw(D) {
    const P = ISO(50, 70);
    poly(D, isoRect(P, -44, 4, 88, 5), '#6f5c3c', null);
    box(D, P, -44, -3, 0, 88, 6, 2.4, { top: '#9fab5e', left: '#a8895a', right: '#86683e' });
    palisade(D, P, 'x', -44, 4, 0, 2.4, 6);
    woodTower(D, P, 5, -4, 2.4, 8, 16);
    palisade(D, P, 'x', 13, 44, 0, 2.4, 6);
    shadowPoly(D, [P(-44, 3), P(44, 3), P(48, 8), P(-40, 8)], .16);
  },
});

/* ================================================================== ÉCONOMIE */
function subSprite(D, kind, x, y, wUnits, variant = 0) {
  const sp = getSprite(kind, Math.max(4, wUnits * D.s), variant, { dpr: D.dpr });
  if (sp) D.ctx.drawImage(sp, x - sp.ax / D.s, y - sp.ay / D.s, sp.cssW / D.s, sp.cssH / D.s);
}
function amphora(D, x, y, h, col = '#c47a45', tilt = 0) {
  const c = D.ctx, w = h * .3; c.save(); c.translate(x, y); c.rotate(tilt);
  c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-w * .9, -h * .3, -w, -h * .62); c.quadraticCurveTo(-w * .9, -h * .8, -w * .25, -h * .82);
  c.lineTo(-w * .2, -h); c.lineTo(w * .2, -h); c.lineTo(w * .25, -h * .82); c.quadraticCurveTo(w * .9, -h * .8, w, -h * .62); c.quadraticCurveTo(w * .9, -h * .3, 0, 0); c.closePath();
  const g = c.createLinearGradient(-w, 0, w, 0); g.addColorStop(0, lt(col, .25)); g.addColorStop(1, dk(col, .3));
  c.fillStyle = g; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw * .6; c.stroke();
  if (D.det) { c.beginPath(); c.moveTo(-w * .2, -h * .95); c.quadraticCurveTo(-w * .9, -h * .95, -w * .6, -h * .72); c.moveTo(w * .2, -h * .95); c.quadraticCurveTo(w * .9, -h * .95, w * .6, -h * .72); c.strokeStyle = dk(col, .3); c.lineWidth = D.lw * .6; c.stroke(); }
  c.restore();
}
def('mine', {
  group: 'economie', label: 'Mine (gallery, shaft)', ...BB, nvar: 2, draw(D) {
    const c = D.ctx, P = ISO(50, 72);
    mound(D, 4, 86, 74, 42, 38, ['#cfae80', '#a47f53', '#6b5034'], '#6b5034');
    // galerie
    c.beginPath(); c.moveTo(33, 68); c.lineTo(33, 58); c.arc(39, 58, 6, Math.PI, TAU); c.lineTo(45, 68); c.closePath(); c.fillStyle = '#20150d'; c.fill();
    line(D, [[33, 68], [33, 56]], COL.wood, 1.6 / D.s + D.lw * .4, 'butt'); line(D, [[45, 68], [45, 56]], COL.wood, 1.6 / D.s + D.lw * .4, 'butt'); line(D, [[31.5, 55.5], [46.5, 55.5]], COL.wood, 1.8 / D.s + D.lw * .4, 'butt');
    // déblais
    mound(D, 56, 96, 82, 78, 64, ['#b4a796', '#8b7f6e', '#5c5246'], null);
    if (D.det) { const r = D.r; for (let k = 0; k < 14; k++) circ(D, 64 + r() * 26, 70 + r() * 10, .7, r() < .5 ? '#6d6458' : '#c0b4a0', null); }
    // puits et treuil
    poly(D, isoRect(P, -26, 8, 6, 6), '#1f150d');
    box(D, P, -27.5, 7, 0, 1.2, 1.2, 9, COL.wood); box(D, P, -20.2, 13, 0, 1.2, 1.2, 9, COL.wood);
    line(D, [P(-26.9, 7.6, 8.4), P(-19.6, 13.6, 8.4)], COL.woodD, 1.6 / D.s);
    line(D, [P(-23, 11, 8.4), P(-23, 11, 2)], 'rgba(60,40,20,.85)', D.lw * .6);
    // wagonnet
    box(D, P, -6, 12, 1, 7, 4, 3, COL.wood); circ(D, ...P(-5, 16, .8), .9, '#3a2a1a', null); circ(D, ...P(0, 16, .8), .9, '#3a2a1a', null);
    for (let k = 0; k < 4; k++) { const p = P(-4.5 + k * 1.6, 14, 4.2); circ(D, p[0], p[1], .9, k % 2 ? '#8a8f96' : '#a46b45', COL.olSoft, D.lw * .4); }
  },
});
def('quarry', {
  group: 'economie', label: 'Quarry (benches, blocks, crane)', ...BB, nvar: 2, draw(D, v) {
    const P = ISO(50, 72), S = v ? '#f0ece2' : '#e6d6b0';
    poly(D, isoRect(P, -26, -24, 50, 46), '#b9a37c', null);
    mound(D, 8, 98, 54, 52, 18, ['#b9b1a2', '#8d8577', '#5f584e'], null);
    box(D, P, -26, -24, 0, 34, 10, 20, S); box(D, P, -26, -14, 0, 34, 8, 13, S); box(D, P, -26, -6, 0, 34, 6, 6, S);
    box(D, P, 8, -24, 0, 12, 14, 17, dk(S, .03));
    if (D.det) { for (const [z, y] of [[20, -14], [13, -6], [6, 0]]) for (let x = -24; x < 8; x += 4) line(D, [P(x, y, z), P(x, y, z - 4)], 'rgba(120,100,70,.5)', D.lw * .6); }
    const r = D.r;
    for (let k = 0; k < 5; k++) { const x = -20 + k * 7 + r() * 3, y = 6 + r() * 10; box(D, P, x, y, 0, 3 + r() * 2, 2.4, 2.2, S); }
    // grue à roue (polyspastos)
    const a = P(12, 8, 0), b = P(16, 14, 0), t = P(10, 4, 24);
    line(D, [a, t], COL.woodD, 1.3 / D.s + D.lw * .3); line(D, [b, t], COL.wood, 1.3 / D.s + D.lw * .3);
    const w = P(15, 12, 4); ell(D, w[0], w[1], 2.4, 4.2, null, COL.woodD, 1 / D.s);
    line(D, [t, P(4, 4, 6)], 'rgba(50,35,20,.9)', D.lw * .6); box(D, P, 2.5, 2.5, 2, 3, 3, 3, S);
  },
});
function cone(D, x, y, r, h) {
  ell(D, x, y, r, r * .45, '#e3e8ea', COL.olSoft, D.lw * .6);
  poly(D, [[x - r, y], [x, y - h], [x, y + r * .45]], '#ffffff', null); poly(D, [[x + r, y], [x, y - h], [x, y + r * .45]], '#cfd8de', null);
  poly(D, [[x - r, y], [x, y - h], [x + r, y]], null, COL.ol, D.lw * .7);
}
def('saltworks', {
  group: 'economie', label: 'Saltworks (pans, salt heaps)', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72), r = D.r;
    poly(D, isoRect(P, -26, -22, 46, 42), '#b69c74');
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const x = -24 + i * 14.5, y = -20 + j * 12;
      poly(D, isoRect(P, x, y, 12.5, 10), j === 0 && i === 2 ? '#8fc3d6' : '#c4e1ea', 'rgba(120,95,60,.7)', D.lw * .7);
      if (D.det) for (let k = 0; k < 4; k++) { const p = P(x + 2 + r() * 8.5, y + 2 + r() * 6); ell(D, p[0], p[1], 1.6 + r(), .7, 'rgba(255,255,255,.85)', null); }
    }
    for (const [x, y, s] of [[6, 18, 4.5], [-6, 21, 3.6], [16, 14, 3.4]]) { const p = P(x, y); cone(D, p[0], p[1], s, s * 1.5); }
    box(D, P, -36, -8, 0, 7, 6, 5, '#d7b483'); gableX(D, P, -36.3, -8.3, 5, 7.6, 6.6, 2, COL.roof);
  },
});
def('press', {
  group: 'economie', label: 'Press and amphorae', ...BB, nvar: 2, draw(D, v) {
    const P = ISO(50, 72);
    poly(D, isoRect(P, -22, -14, 44, 26), '#cdb68c');
    box(D, P, -19, -5, 0, 2.2, 2.2, 16, COL.wood); box(D, P, -19, 2.6, 0, 2.2, 2.2, 16, COL.wood);
    const bed = ngon(-6, 0, 6, 14); extrude(D, P, bed, 0, 2.4, COL.stone, dk(COL.stone, .3), lt(COL.stone, .12), { smooth: true });
    box(D, P, 14, -3.5, 0, 7, 7, 4.5, '#9d958a');
    const b0 = P(-18, 1, 13.5), b1 = P(17, 0, 7.5);
    line(D, [b0, b1], COL.ol, 2.6 / D.s + D.lw); line(D, [b0, b1], COL.wood, 2.6 / D.s);
    line(D, [P(17, 0, 7.5), P(17, 0, 4.5)], '#3a2a1a', D.lw * 1.4);
    const dol = [P(-14, 9), P(-6, 11)]; for (const [x, y] of dol) { ell(D, x, y, 4, 2, '#b06c40', COL.ol, D.lw * .8); ell(D, x, y - .3, 2.4, 1.1, '#4a2e1a', null); }
    const colA = v ? '#c98b56' : '#c47a45';
    for (let k = 0; k < 7; k++) { const p = P(2 + k * 2.8, 9 + (k % 2) * .8); amphora(D, p[0], p[1], 8.5, colA, (k % 3 - 1) * .12); }
  },
});
def('wreck', {
  group: 'economie', label: 'Shipwreck (amphorae)', ...BB, nvar: 2, draw(D) {
    const c = D.ctx;
    ell(D, 50, 72, 40, 14, 'rgba(70,130,170,.55)', null);
    for (const [rx, ry] of [[34, 11], [26, 8]]) ell(D, 50, 72, rx, ry, null, 'rgba(220,240,250,.55)', D.lw * .8);
    if (D.det) for (let k = 0; k < 6; k++) amphora(D, 30 + k * 7, 82 - (k % 2) * 3, 6, 'rgba(175,110,70,.7)', 1.2 + k * .2);
    c.beginPath(); c.moveTo(24, 70); c.quadraticCurveTo(40, 82, 66, 74); c.lineTo(74, 62); c.quadraticCurveTo(56, 70, 30, 62); c.closePath();
    c.fillStyle = '#6a4528'; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
    if (D.det) for (let k = 0; k < 6; k++) { const x = 32 + k * 6.5; c.beginPath(); c.moveTo(x, 64 + k * .6); c.quadraticCurveTo(x - 2, 58, x + 1, 54 + k * .5); c.strokeStyle = '#4a2e18'; c.lineWidth = 1.2 / D.s; c.stroke(); }
    line(D, [[50, 68], [62, 46]], COL.woodD, 1.6 / D.s + D.lw * .4);
    line(D, [[62, 46], [66, 44]], COL.woodD, 1.2 / D.s);
    c.save(); c.beginPath(); c.rect(0, 71, 100, 30); c.clip(); ell(D, 50, 72, 40, 14, 'rgba(60,120,165,.5)', null); c.restore();
    for (let k = 0; k < 3; k++) amphora(D, 38 + k * 9, 70 - k, 7, '#c47a45', -.4 + k * .4);
  },
});
def('kiln', {
  group: 'economie', label: 'Pottery workshop (kiln)', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72), c = D.ctx;
    poly(D, isoRect(P, -22, -18, 44, 34), '#c8ae84');
    box(D, P, 6, -18, 0, 14, 10, 8, '#d7b483'); gableX(D, P, 5.6, -18.4, 8, 14.8, 10.8, 2.6, COL.roof);
    const base = ngon(-6, -2, 9, 18); extrude(D, P, base, 0, 4, '#b8673f', dk('#b8673f', .35), null, { smooth: true });
    dome(D, P, -6, -2, 4, 9, '#b8673f');
    const m = P(-6, 7, 0); c.beginPath(); c.moveTo(m[0] - 2.4, m[1]); c.lineTo(m[0] - 2.4, m[1] - 2.6); c.arc(m[0], m[1] - 2.6, 2.4, Math.PI, TAU); c.lineTo(m[0] + 2.4, m[1]); c.closePath();
    const g = c.createRadialGradient(m[0], m[1] - 2, .3, m[0], m[1] - 2, 3.4); g.addColorStop(0, '#ffd27a'); g.addColorStop(1, '#a3381a'); c.fillStyle = g; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw * .7; c.stroke();
    const t = P(-6, -2, 4 + 10); for (let k = 0; k < 4; k++) circ(D, t[0] + k * 2.5 + (k % 2) * 1.5, t[1] - 3 - k * 5, 2.4 + k * .9, `rgba(205,200,195,${.75 - k * .14})`, null);
    for (let k = 0; k < 5; k++) { const p = P(8 + k * 2.4, 8 + (k % 2)); amphora(D, p[0], p[1], 6.5, k % 2 ? '#c98b56' : '#b8673f', 0); }
    const w = P(14, -2, 2.2); ell(D, w[0], w[1], 3, 1.4, '#8a5a32', COL.ol, D.lw * .6);
  },
});
def('villa', {
  group: 'economie', label: 'Villa rustica', ...BB, nvar: 2, draw(D, v) {
    const P = ISO(50, 72), W = COL.plaster;
    boxShadow(D, P, -24, -22, 48, 36, 10);
    box(D, P, -24, -22, 0, 48, 8, 10, W);
    gableX(D, P, -24.4, -22.4, 10, 48.8, 8.8, 3, COL.roof, dk(W, .2));
    box(D, P, -24, -14, 0, 8, 24, 7.5, W); gableY(D, P, -24.3, -14, 7.5, 8.6, 24.3, 2.6, COL.roof, W);
    poly(D, isoRect(P, -16, -14, 32, 24), '#a9b86a');
    poly(D, [...isoRect(P, -16, -14, 32, 3)], dk(W, .35), null);
    colsY(D, P, -16, 16, -11, 0, 7, 9, W);
    if (D.det) { const p = P(0, -1); ell(D, p[0], p[1], 3, 1.4, '#7fb2cf', COL.olSoft, D.lw * .6); }
    box(D, P, 16, -14, 0, 8, 24, 7.5, W); gableY(D, P, 15.7, -14, 7.5, 8.6, 24.3, 2.6, COL.roof, W);
    if (D.det) { holes(D, P, 'y', 16, 24, 10, 0, 2, 2, 4, 'rgba(60,40,25,.8)', true); holes(D, P, 'x', -14, 10, 24, 2, 4, 1.4, 2.6, 'rgba(40,25,15,.75)'); }
    box(D, P, -16, 9, 0, 12, 1, 2.6, W); box(D, P, 4, 9, 0, 12, 1, 2.6, W);
    const t1 = P(-30, 12), t2 = P(28, 16);
    subSprite(D, 'tree_conifer', t1[0], t1[1], 9, 2); subSprite(D, v ? 'tree_deciduous' : 'tree_conifer', t2[0], t2[1], v ? 14 : 9, 2);
  },
});
def('mansio', {
  group: 'economie', label: 'Mansio / road station', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72), W = '#e9cf9f';
    poly(D, isoRect(P, -40, 11, 80, 6), '#bdb3a0', 'rgba(90,75,55,.7)');
    if (D.det) for (let x = -38; x < 40; x += 3) line(D, [P(x, 11.6), P(x + .8, 16.4)], 'rgba(110,95,75,.45)', D.lw * .6);
    boxShadow(D, P, -18, -16, 36, 24, 14);
    box(D, P, -18, -16, 0, 30, 10, 13, W);
    if (D.det) { holes(D, P, 'y', -18, 12, -6, 7.5, 6, 1.6, 2.6, 'rgba(60,40,25,.8)'); holes(D, P, 'y', -18, 12, -6, 0, 4, 2.2, 4.4, 'rgba(60,40,25,.85)', true); }
    gableX(D, P, -18.4, -16.4, 13, 30.8, 10.8, 3, COL.roof, dk(W, .2));
    poly(D, isoRect(P, -18, -6, 22, 14), '#cdb98e');
    if (D.det) { box(D, P, -12, -1, 0, 5, 3, 2, COL.wood); circ(D, ...P(-11, 2.3, .8), 1, '#3a2a1a', null); }
    box(D, P, 4, -6, 0, 8, 14, 7, '#d9b98a');
    if (D.det) holes(D, P, 'x', -5, 7, 12, 0, 3, 2.6, 5, 'rgba(40,25,15,.85)', true);
    gableY(D, P, 3.7, -6, 7, 8.6, 14.3, 2.6, COL.roof, '#d9b98a');
    const m = ngon(20, 9, 1.2, 10); extrude(D, P, m, 0, 3.6, '#efe8da', '#b9b2a6', '#f4efe6', { smooth: true });
  },
});

/* ================================================================== RELIGION */
function altar(D, P, x, y, fire = true) {
  box(D, P, x - 1.6, y - 1.2, 0, 3.2, 2.4, 2.6, COL.marble);
  if (fire) { const f = P(x, y, 3.6); pharosFire(D, f[0], f[1], 1.1); }
}
def('shrine', {
  group: 'religion', label: 'Small temple', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72);
    templeDraw(D, P, { x: -8, y: -14, w: 16, d: 22, pod: 4, ch: 10, nf: 4, ns: 0 });
    altar(D, P, 0, 13);
  },
});
def('sanctuary', {
  group: 'religion', label: 'Sanctuary (temenos, altar, sacred grove)', ...BB, nvar: 2, draw(D) {
    const P = ISO(50, 72), W = COL.stone;
    poly(D, isoRect(P, -24, -22, 48, 38), '#bfb07e');
    box(D, P, -24, -22, 0, 48, 1.2, 3, W); box(D, P, -24, -20.8, 0, 1.2, 36.8, 3, W);
    const g1 = P(-16, -12), g2 = P(-18, -2), g3 = P(-10, -16);
    subSprite(D, 'tree_deciduous', g3[0], g3[1], 13, 1); subSprite(D, 'tree_deciduous', g1[0], g1[1], 14, 2); subSprite(D, 'tree_deciduous', g2[0], g2[1], 13, 3);
    templeDraw(D, P, { x: -2, y: -20, w: 14, d: 18, pod: 3.5, ch: 9, nf: 4, ns: 0, shadowOver: true });
    altar(D, P, 5, 4);
    if (D.det) for (const [x, y] of [[-6, 6], [12, 2], [14, 8]]) { box(D, P, x - .7, y - .7, 0, 1.4, 1.4, 5, COL.marble); }
    box(D, P, 22.8, -20.8, 0, 1.2, 36.8, 3, W);
    box(D, P, -24, 14.8, 0, 18, 1.2, 3, W); box(D, P, 6, 14.8, 0, 18, 1.2, 3, W);
    colsY(D, P, -6, 6, 16, 0, 5, 4, COL.marble); box(D, P, -6.3, 14.6, 5, 12.6, 1.6, 1.2, COL.marble);
  },
});

/* ================================================================== MERVEILLES (reconstitutions schématiques) */
def('w_colosseum', { group: 'merveille', label: 'Colosseum (Flavian Amphitheatre)', ...BB, nvar: 1, draw(D) { amphi(D, { cx: 50, cy: 74, rx: 46, ry: 23, H: 28, storeys: 3, attic: true, stone: '#ecdfc2', masts: true }); } });
def('w_circus_maximus', { group: 'merveille', label: 'Circus Maximus', ...BB, nvar: 1, draw(D) { circusDraw(D, { x0: 3, x1: 97, cy: 72, ry: 14, H: 11, tiers: 3, obelisk: true, obeliskH: 16, pulvinar: true, stone: '#e9dcbf' }); } });
def('w_pharos', {
  group: 'merveille', label: 'Pharos of Alexandria', ...BB, nvar: 1, draw(D) {
    const P = ISO(50, 74), M = '#f1ead8';
    ell(D, 50, 80, 30, 10, '#8f877b'); ell(D, 50, 77, 26, 8, '#a39a8c', null);
    boxShadow(D, P, -9, -9, 18, 18, 40);
    box(D, P, -9, -9, 0, 18, 18, 28, M);
    if (D.det) for (const z of [6, 13, 20]) { holes(D, P, 'y', -9, 9, 9, z, 3, 1.4, 3, 'rgba(50,40,30,.8)', true); holes(D, P, 'x', -9, 9, 9, z, 3, 1.3, 3, 'rgba(40,30,20,.75)', true); }
    box(D, P, -10, -10, 28, 20, 20, 1.4, lt(M, .1));
    extrude(D, P, ngon(0, 0, 7, 8, Math.PI / 8), 29.4, 15, M, dk(M, .32), lt(M, .12));
    extrude(D, P, ngon(0, 0, 4.2, 16), 44.4, 7, M, dk(M, .32), lt(M, .12), { smooth: true });
    const f = P(0, 0, 54); pharosFire(D, f[0], f[1], 3.2);
  },
});
def('w_pyramid', {
  group: 'merveille', label: 'Great Pyramid of Giza', ...BB, nvar: 1, draw(D) {
    const P = ISO(50, 74), s = 23, apex = P(0, 0, 30);
    ell(D, 50, 80, 48, 16, 'rgba(232,206,150,.7)', null);
    shadowPoly(D, [P(s, -s), P(s + 18, 0), P(s, s)], .28);
    poly(D, [P(-s, s), P(s, s), apex], '#f1e4c2'); poly(D, [P(s, -s), P(s, s), apex], '#c6ab7c');
    if (D.det) for (let k = 1; k < 10; k++) { const t = k / 10; const a = P(-s * (1 - t), s * (1 - t), 30 * t), b = P(s * (1 - t), s * (1 - t), 30 * t), cpt = P(s * (1 - t), -s * (1 - t), 30 * t); line(D, [a, b], 'rgba(160,130,90,.3)', D.lw * .5); line(D, [b, cpt], 'rgba(90,70,40,.3)', D.lw * .5); }
    line(D, [P(s, s), apex], COL.ol, D.lw);
  },
});
def('w_artemision', {
  group: 'merveille', label: 'Temple of Artemis at Ephesus', ...BB, nvar: 1, draw(D) {
    templeDraw(D, ISO(50, 76), { x: -14, y: -26, w: 28, d: 48, pod: 5, ch: 17, nf: 8, ns: 13, peri: true, roof: '#b85a3a', sculpt: '#a58a5a', acro: COL.gold });
  },
});
def('w_mausoleum', {
  group: 'merveille', label: 'Mausoleum at Halicarnassus', ...BB, nvar: 1, draw(D) {
    const P = ISO(50, 78), M = COL.marble;
    boxShadow(D, P, -13, -11, 26, 22, 50);
    box(D, P, -14, -12, 0, 28, 24, 2, dk(M, .1));
    box(D, P, -13, -11, 2, 26, 22, 18, dk(M, .04));
    box(D, P, -10.5, -8.5, 20, 21, 17, 11, dk(M, .3));
    colsX(D, P, -10.5, 10.5, 12.4, 20, 11, 10, M); colsY(D, P, -12.4, 12.4, 10.4, 20, 11, 11, M);
    box(D, P, -12.6, -10.6, 31, 25.2, 21.2, 2, M);
    for (let k = 0; k < 7; k++) { const i = k * 1.6; box(D, P, -12 + i, -10 + i, 33 + k * 2, 24 - 2 * i, 20 - 2 * i, 2, k % 2 ? M : dk(M, .06)); }
    quadriga(D, P(0, 0, 47), 1.2);
  },
});
function acropolisRock(D, P, w, d, h) {
  extrude(D, P, [[-w / 2, -d / 2 + 4], [-w / 2 + 6, -d / 2], [w / 2, -d / 2], [w / 2, d / 2 - 5], [w / 2 - 5, d / 2], [-w / 2, d / 2]], 0, h, '#b5a68c', '#7d705e', '#c8b98e');
}
def('w_parthenon', {
  group: 'merveille', label: 'Parthenon (Acropolis)', ...BB, nvar: 1, draw(D) {
    const P = ISO(50, 80);
    acropolisRock(D, P, 46, 44, 8);
    templeDraw(D, P, { x: -12, y: -20, w: 24, d: 40, z0: 8, pod: 3.4, ch: 13, nf: 8, ns: 12, peri: true, roof: COL.marbleRoof, sculpt: '#6f8fb0', shadowOver: true });
  },
});
def('w_erechtheion', {
  group: 'merveille', label: 'Erechtheion (Acropolis)', ...BB, nvar: 1, draw(D) {
    const P = ISO(50, 80), M = COL.marble, z = 6;
    acropolisRock(D, P, 44, 38, z);
    box(D, P, -14, -8, z, 29, 15, 1.5, dk(M, .08));
    box(D, P, -13, -7, z + 1.5, 21, 13, 12, M);
    if (D.det) { for (let k = 0; k < 5; k++) { const x = -11 + k * 4.2; poly(D, [P(x, 6.1, z + 1.5), P(x + 1, 6.1, z + 1.5), P(x + 1, 6.1, z + 13.5), P(x, 6.1, z + 13.5)], lt(M, .3), COL.olSoft, D.lw * .4); } holes(D, P, 'y', -13, 8, 6, z + 7, 3, 1.4, 2.6, 'rgba(60,45,30,.6)'); }
    poly(D, isoRect(P, 8, -7, 6, 13, z + 1.5), dk(M, .35), null);
    colsX(D, P, -7, 6, 14.2, z + 1.5, 12, 6, M);
    box(D, P, -13.4, -7.4, z + 13.5, 28, 13.8, 1.6, M);
    gableX(D, P, -13.4, -7.4, z + 15.1, 28, 13.8, 3.4, '#d6cdbb', M);
    if (D.det) { const a = P(14.6, -6, z + 15.4), b = P(14.6, 5.4, z + 15.4), t = P(14.6, -.3, z + 17.8); poly(D, [a, b, t], dk(M, .32), null); }
    // portique des Caryatides (côté sud = +y)
    box(D, P, -9, 6, z + 1.5, 9, 5, 4, dk(M, .06));
    const zc = z + 5.5, hc = 6.5;
    for (let k = 0; k < 4; k++) {
      const p = P(-8 + k * 2.4, 10.6, zc), w = .8;
      poly(D, [[p[0] - w, p[1]], [p[0] + w, p[1]], [p[0] + w * .7, p[1] - hc * .78], [p[0] - w * .7, p[1] - hc * .78]], '#f1e7d0', COL.olSoft, D.lw * .5);
      circ(D, p[0], p[1] - hc * .86, .7, '#f1e7d0', COL.olSoft, D.lw * .4);
      poly(D, [[p[0] - .8, p[1] - hc * .93], [p[0] + .8, p[1] - hc * .93], [p[0] + .8, p[1] - hc], [p[0] - .8, p[1] - hc]], lt(M, .2), COL.olSoft, D.lw * .4);
    }
    box(D, P, -9.3, 5.7, zc + hc, 9.6, 5.6, 1.6, M);
  },
});
def('w_zeus_olympia', {
  group: 'merveille', label: 'Temple of Zeus at Olympia', ...BB, nvar: 1, draw(D) {
    templeDraw(D, ISO(50, 76), { x: -13, y: -24, w: 26, d: 44, pod: 5, ch: 15, nf: 6, ns: 12, peri: true, stone: '#ebe1cb', roof: COL.marbleRoof, sculpt: '#a58a5a', acro: COL.gold });
  },
});
def('w_pont_du_gard', {
  group: 'merveille', label: 'Pont du Gard', ...BB, nvar: 1, draw(D) {
    const P = ISO(50, 76), S = '#e2c690';
    poly(D, isoRect(P, -14, -26, 28, 52), COL.water, rgba(COL.waterD, .8));
    poly(D, isoRect(P, -46, -12, 30, 24), '#8aa553', rgba(COL.leafD, .6)); poly(D, isoRect(P, 16, -12, 28, 24), '#8aa553', rgba(COL.leafD, .6));
    arcadeRun(D, P, -42, 42, 3, 0, 18, 6, S, .42);
    arcadeRun(D, P, -42, 42, 2.4, 18, 34, 11, S, .42);
    arcadeRun(D, P, -42, 42, 1.8, 34, 40, D.fine ? 24 : 14, S, .35);
    box(D, P, -42, -1.8, 40, 84, 3.6, 1.6, S);
  },
});
def('w_trajan_bridge', {
  group: 'merveille', label: 'Trajan\'s Bridge (Danube)', ...BB, nvar: 1, draw(D) {
    const P = ISO(50, 72);
    poly(D, isoRect(P, -40, -30, 80, 60), COL.water, null);
    if (D.det) for (let k = 0; k < 6; k++) line(D, [P(-30 + k * 12, 10), P(-26 + k * 12, 16)], 'rgba(225,245,250,.7)', D.lw * .7);
    const n = 7, x0 = -44, x1 = 44, step = (x1 - x0) / n, zt = 10, rise = 5, th = 1.5;
    const arc = (xa, xb, Y, col) => { const up = [], lo = []; for (let k = 0; k <= 12; k++) { const t = k / 12, x = xa + (xb - xa) * t, z = zt + Math.sin(t * Math.PI) * rise; up.push(P(x, Y, z + th)); lo.push(P(x, Y, z)); } poly(D, [...up, ...lo.reverse()], col, COL.ol, D.lw * .6); };
    for (let i = 0; i <= n; i++) { const x = x0 + i * step; box(D, P, x - 1.8, -3.4, 0, 3.6, 6.8, zt + .5, i === 0 || i === n ? '#d6c49c' : COL.stone); }
    for (let i = 0; i < n; i++) arc(x0 + i * step + 1.8, x0 + (i + 1) * step - 1.8, -3, COL.woodD);
    box(D, P, x0, -3.4, zt + rise + th, x1 - x0, 6.8, 1.2, '#a57a4a');
    for (let i = 0; i < n; i++) {
      const xa = x0 + i * step + 1.8, xb = x0 + (i + 1) * step - 1.8;
      if (D.det) for (let k = 1; k < 6; k++) { const t = k / 6, x = xa + (xb - xa) * t; line(D, [P(x, 3.4, zt + Math.sin(t * Math.PI) * rise + th), P(x, 3.4, zt + rise + th)], COL.woodD, D.lw * .8); }
      arc(xa, xb, 3.4, COL.wood);
    }
    line(D, [P(x0, 3.4, zt + rise + th + 2.6), P(x1, 3.4, zt + rise + th + 2.6)], COL.woodD, D.lw * 1.2);
    if (D.det) for (let x = x0; x <= x1; x += 3) line(D, [P(x, 3.4, zt + rise + th + 1.2), P(x, 3.4, zt + rise + th + 2.6)], COL.woodD, D.lw * .6);
    for (const x of [x0 - 3, x1 + 1]) { box(D, P, x, -4.5, 0, 4, 9, 24, '#e3d3ad'); if (D.det) holes(D, P, 'y', x, x + 4, 4.5, 0, 1, 2.4, 15, 'rgba(40,25,15,.85)', true); box(D, P, x - .3, -4.8, 24, 4.6, 9.6, 1.6, lt('#e3d3ad', .1)); }
  },
});
def('w_karnak', {
  group: 'merveille', label: 'Temple of Amun (Karnak)', ...BB, nvar: 1, draw(D) {
    const P = ISO(50, 80), S = '#dcbb84';
    box(D, P, -18, -32, 0, 36, 22, 11, dk(S, .05));
    box(D, P, -8, -32, 11, 16, 22, 4, S);
    if (D.det) holes(D, P, 'x', -30, -12, 18, 3, 5, 1.6, 6, 'rgba(70,50,25,.6)');
    const pylon = (x0, x1) => {
      const h = 30, y0 = -5, y1 = 5, bt = 2.2, tx0 = x0 + bt, tx1 = x1 - bt;
      poly(D, [P(x1, y0, 0), P(x1, y1, 0), P(tx1, y1 - bt * .6, h), P(tx1, y0 + bt * .6, h)], dk(S, .28));
      poly(D, [P(x0, y1, 0), P(x1, y1, 0), P(tx1, y1 - bt * .6, h), P(tx0, y1 - bt * .6, h)], S);
      if (D.det) { for (const fx of [.3, .7]) { const x = x0 + (x1 - x0) * fx; poly(D, [P(x - .7, y1 - .1, 0), P(x + .7, y1 - .1, 0), P(x + .7, y1 - bt * .6, h), P(x - .7, y1 - bt * .6, h)], dk(S, .18), null); } }
      if (D.fine) { const r = D.r; for (let k = 0; k < 16; k++) { const t = r(), z = 4 + r() * 20, x = x0 + 2 + t * (x1 - x0 - 4); const p = P(x, y1 - z / h * bt * .6, z); line(D, [p, [p[0] + 1.2, p[1] - .2]], 'rgba(120,85,40,.55)', D.lw * .6); } }
      box(D, P, tx0 - .6, y0 + bt * .6 - .6, h, tx1 - tx0 + 1.2, y1 - y0 - bt * 1.2 + 1.2, 1.6, lt(S, .12));
      for (const fx of [.3, .7]) { const x = x0 + (x1 - x0) * fx, a = P(x, y1, 0), b = P(x, y1 - bt * .6, h + 9); line(D, [a, b], '#5a3c20', .9 / D.s + D.lw * .3); const c = D.ctx; c.beginPath(); c.moveTo(b[0], b[1] + .3); c.quadraticCurveTo(b[0] + 3, b[1] + 1, b[0] + 5, b[1] + .4); c.lineTo(b[0] + 4.6, b[1] + 2.2); c.quadraticCurveTo(b[0] + 2.6, b[1] + 2.6, b[0], b[1] + 2.4); c.closePath(); c.fillStyle = fx < .5 ? '#b4262b' : '#e9e1cf'; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw * .5; c.stroke(); }
    };
    pylon(-28, -3.5);
    box(D, P, -3.5, -3.5, 0, 7, 7, 20, S); box(D, P, -4, -4, 20, 8, 8, 1.4, lt(S, .12));
    poly(D, [P(-1.8, 3.5, 0), P(1.8, 3.5, 0), P(1.8, 3.5, 12), P(-1.8, 3.5, 12)], '#3a2a1c', null);
    pylon(3.5, 28);
    if (D.det) for (let k = 0; k < 4; k++) for (const sx of [-5, 5]) { const y = 18 + k * 3.4; box(D, P, sx - .8, y, 0, 1.6, 2.6, 1.6, dk(S, .08), { stroke: COL.olSoft }); }
    const ob = (x, y) => { const h = 26; box(D, P, x - 1.2, y - 1.2, 0, 2.4, 2.4, h, COL.granite); poly(D, [P(x - 1.2, y + 1.2, h), P(x + 1.2, y + 1.2, h), P(x, y, h + 3)], COL.gold); poly(D, [P(x + 1.2, y - 1.2, h), P(x + 1.2, y + 1.2, h), P(x, y, h + 3)], dk(COL.gold, .3)); };
    ob(-9, 11); ob(9, 11);
  },
});
def('w_tower_hercules', {
  group: 'merveille', label: 'Tower of Hercules (Brigantium)', ...BB, nvar: 1, draw(D) {
    const P = ISO(50, 80), S = '#d9cbb0';
    poly(D, [[22, 82], [30, 70], [46, 66], [64, 68], [78, 78], [62, 86], [36, 86]], '#8f877b');
    boxShadow(D, P, -7, -7, 14, 14, 46);
    box(D, P, -7, -7, 0, 14, 14, 44, S);
    for (let k = 0; k < 4; k++) {
      const z = 2 + k * 10;
      poly(D, [P(-7, 7.6, z), P(7, 7.6, z + 5), P(7, 7.6, z + 7), P(-7, 7.6, z + 2)], dk(S, .22), COL.olSoft, D.lw * .6);
      poly(D, [P(7.6, 7, z + 5), P(7.6, -7, z + 10), P(7.6, -7, z + 12), P(7.6, 7, z + 7)], dk(S, .4), COL.olSoft, D.lw * .6);
    }
    box(D, P, -3.5, -3.5, 44, 7, 7, 4, dk(S, .05));
    const f = P(0, 0, 50); pharosFire(D, f[0], f[1], 2.6);
  },
});
def('w_theatre_pompey', {
  group: 'merveille', label: 'Theatre of Pompey', ...BB, nvar: 1, draw(D) {
    theatreBowl(D, { cx: 50, cy: 58, rx: 44, ry: 22, H: 18, stageH: 9 });
    frontTemple(D, 50, 58 - 22 - 15, 16, 8, 6, COL.marble, COL.roof);
    const x0 = 16, x1 = 84, y0 = 74, y1 = 92;
    poly(D, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], '#9fb46a');
    if (D.det) for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) { const x = x0 + 8 + i * 10.5, y = y0 + 6 + j * 7; blobTree(D, x, y - 2, 2.6, TREE_COLS[(i + j) % 4], 4); }
    poly(D, [[x0, y1 - 3], [x1, y1 - 3], [x1, y1], [x0, y1]], COL.stone);
    if (D.det) for (let k = 0; k <= 16; k++) line(D, [[x0 + k * (x1 - x0) / 16, y1 - 3], [x0 + k * (x1 - x0) / 16, y1]], 'rgba(110,85,55,.5)', D.lw * .6);
  },
});
def('w_theatre_marcellus', {
  group: 'merveille', label: 'Theatre of Marcellus', ...BB, nvar: 1, draw(D) {
    const c = D.ctx, cx = 50, cy = 64, rx = 42, ry = 21, H = 20, S = '#e7d9b9';
    poly(D, [[cx - rx * .8, cy - 22], [cx + rx * .8, cy - 22], [cx + rx * .8, cy - 22 - 22], [cx - rx * .8, cy - 22 - 22]], lt(S, .05));
    if (D.det) { for (let k = 0; k < 7; k++) { const x = cx - rx * .7 + k * rx * .233; poly(D, [[x - 1.2, cy - 22], [x + 1.2, cy - 22], [x + 1.2, cy - 40], [x - 1.2, cy - 40]], COL.marble, COL.olSoft, D.lw * .5); } }
    shadowEll(D, cx + 4, cy + 4, rx, ry * .7, .24);
    c.beginPath(); c.moveTo(cx - rx, cy - 22); c.lineTo(cx + rx, cy - 22); c.ellipse(cx, cy - H, rx, ry, 0, 0, Math.PI); c.closePath();
    c.fillStyle = '#d8c6a0'; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
    for (let k = 1; k <= 6; k++) { const f = 1 - k * .1; c.beginPath(); c.ellipse(cx, cy - H - k * .2, rx * f, ry * f - k * .6, 0, 0, Math.PI); c.strokeStyle = 'rgba(110,85,55,.55)'; c.lineWidth = D.lw * .6; c.stroke(); }
    c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI); c.lineTo(cx - rx, cy - H); c.ellipse(cx, cy - H, rx, ry, 0, Math.PI, 0, true); c.closePath();
    const g = c.createLinearGradient(cx - rx, 0, cx + rx, 0); g.addColorStop(0, lt(S, .2)); g.addColorStop(.45, S); g.addColorStop(1, dk(S, .32));
    c.fillStyle = g; c.fill(); c.strokeStyle = COL.ol; c.lineWidth = D.lw; c.stroke();
    const N = D.det ? 18 : 10, hs = H / 2.3;
    for (let s = 0; s < 2; s++) for (let i = 0; i < N; i++) {
      const t = Math.PI * (i + .5) / N, sw = Math.sin(t), aw = Math.PI * rx / N * sw * .5; if (aw * D.s < .8) continue;
      const bx = cx - Math.cos(t) * rx, by = cy + ry * sw - s * hs - hs * .1, ah = hs * .66;
      c.beginPath(); c.moveTo(bx - aw / 2, by); c.lineTo(bx - aw / 2, by - ah + aw / 2); c.ellipse(bx, by - ah + aw / 2, aw / 2, Math.min(aw / 2, ah * .4), 0, Math.PI, TAU); c.lineTo(bx + aw / 2, by); c.closePath();
      c.fillStyle = rgba(dk(S, .62), .85); c.fill();
    }
  },
});

/* ================================================================== API publique */
const ALIASES = { thermae: 'baths', thermes: 'baths', amphitheater: 'amphitheatre', theater: 'theatre', hippodrome: 'circus', stadium: 'circus', camp: 'castra', fort: 'fortlet', tower: 'watchtower', fleet: 'trireme', temple_small: 'shrine', pottery: 'kiln', workshop: 'kiln', shipwreck: 'wreck', salt: 'saltworks' };
const CACHE = new Map(); const CACHE_MAX = 3200; const CACHE_MAX_PX = 32e6; let CACHE_PX = 0; // dense terrain decor adds ~40 kinds × variants per zoom step
const qSize = (s) => { s = Math.max(4, +s || 4); return s < 64 ? Math.round(s) : Math.round(s / 4) * 4; };
/** Liste des sprites disponibles (ordre de la planche). */
export const SPRITE_KINDS = Object.keys(DEFS);
export const SPRITE_GROUPS = { vegetation: 'Vegetation', terrain: 'Relief', ville: 'Roman town', militaire: 'Military', economie: 'Economy', religion: 'Religion', merveille: 'Wonders' };
export function spriteInfo(kind) { const d = DEFS[kind] || DEFS[ALIASES[kind]]; return d ? { kind: DEFS[kind] ? kind : ALIASES[kind], label: d.label, group: d.group, w: d.w, h: d.h, ax: d.ax / d.w, ay: d.ay / d.w, nvar: d.nvar } : null; }
/**
 * Sprite mis en cache. sizePx = largeur CSS ; variant = entier (déterministe).
 * Retour : canvas (taille réelle = css × dpr) avec .cssW .cssH .ax .ay (ancre au sol, px CSS).
 */
/** Drops every cached sprite (after a GPU context loss the cached canvases are blank). */
export function clearCaches() { for (const c of CACHE.values()) c.width = c.height = 0; CACHE.clear(); CACHE_PX = 0; }
export function getSprite(kind, sizePx, variant = 0, opts = {}) {
  const k = DEFS[kind] ? kind : ALIASES[kind]; const d = DEFS[k];
  if (!d) { if (!getSprite._warned?.[kind]) { (getSprite._warned ||= {})[kind] = 1; console.warn('[sprites] unknown kind:', kind); } return null; }
  const dpr = opts.dpr || DPR(), size = qSize(sizePx), v = (((variant | 0) % d.nvar) + d.nvar) % d.nvar;
  const key = k + '|' + size + '|' + v + '|' + dpr;
  let c = CACHE.get(key);
  if (c) { CACHE.delete(key); CACHE.set(key, c); return c; }
  const s = size / d.w, cssH = d.h * s;
  c = mkCanvas(size * dpr, cssH * dpr);
  const ctx = c.getContext('2d'); if (!ctx) return null; // canvas memory exhausted: callers skip null sprites
  ctx.setTransform(s * dpr, 0, 0, s * dpr, 0, 0); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const D = { ctx, s, dpr, lod: size, v, r: rng(k + ':' + v), lw: clamp(.55 + size / 160, .6, 1.25) / s, det: size >= 28, fine: size >= 60 };
  try { d.draw(D, v); } catch (e) { console.error('[sprites]', k, e); }
  c.cssW = size; c.cssH = cssH; c.ax = d.ax * s; c.ay = d.ay * s; c.kind = k; c.variant = v;
  CACHE.set(key, c); CACHE_PX += c.width * c.height;
  // LRU by count and by device pixels (12 MP): the oldest entries go first
  // Evicted sprites are shrunk to 0 × 0 at once: a sprite is only drawn by the paint that requested it, and WebKit counts
  // a dropped canvas against its global canvas memory limit until it is garbage-collected.
  while (CACHE.size > 1 && (CACHE.size > CACHE_MAX || CACHE_PX > CACHE_MAX_PX)) { const k0 = CACHE.keys().next().value, c0 = CACHE.get(k0); CACHE.delete(k0); CACHE_PX -= c0.width * c0.height; c0.width = c0.height = 0; }
  return c;
}
/** Dessine un sprite ancré en (x, y) (px CSS du contexte). opts : {alpha, dpr}. */
export function drawSprite(ctx, kind, x, y, sizePx, variant = 0, opts = {}) {
  const c = getSprite(kind, sizePx, variant, opts); if (!c) return null;
  if (opts.alpha != null) { ctx.save(); ctx.globalAlpha *= opts.alpha; }
  ctx.drawImage(c, x - c.ax, y - c.ay, c.cssW, c.cssH);
  if (opts.alpha != null) ctx.restore();
  return c;
}
export function clearSpriteCache() { CACHE.clear(); ICON_CACHE.clear(); CITY_CACHE.clear(); }

/* ---- merveilles : id (wonders.json) → sprite ---- */
export const WONDER_SPRITES = {
  'wd:Q10285': 'w_colosseum', 'wd:Q207808': 'w_circus_maximus', 'wd:Q43244': 'w_pharos', 'wd:Q12508': 'w_pyramid',
  'wd:Q43018': 'w_artemision', 'wd:Q45368': 'w_mausoleum', 'wd:Q10288': 'w_parthenon', 'wd:Q242741': 'w_erechtheion',
  'wd:Q197019': 'w_zeus_olympia', 'wd:Q189764': 'w_pont_du_gard', 'wd:Q849786': 'w_trajan_bridge', 'wd:Q319841': 'w_karnak',
  'wd:Q245151': 'w_tower_hercules', 'wd:Q944814': 'w_theatre_pompey', 'wd:Q659138': 'w_theatre_marcellus',
};
const WONDER_CAT = { amphitheatre: 'amphitheatre', theatre: 'theatre', circus: 'circus', aqueduct: 'aqueduct', bridge: 'bridge', sanctuary: 'sanctuary', port: 'port', lighthouse: 'lighthouse', wonder: 'temple', temple: 'temple', library: 'library' };
/** Notes de reconstitution (affichables en infobulle). Base : descriptions publiées / état connu en 117. */
export const WONDER_NOTES = {
  w_colosseum: 'Three tiers of arcades and an attic (inaugurated AD 80); velarium masts. Schematic reconstruction.',
  w_circus_maximus: 'Track, spina with the obelisk of Augustus (erected 10 BC), metae, carceres and pulvinar. Schematic proportions.',
  w_pharos: 'Three storeys (square, octagonal, cylindrical) and a fire on top, after ancient and medieval descriptions.',
  w_pyramid: 'Limestone casing still in place in 117 (removed in the Middle Ages).',
  w_artemision: 'Ionic dipteral temple rebuilt after 356 BC (destroyed 262/268); number of columns reduced.',
  w_mausoleum: 'Podium, Ionic colonnade, stepped pyramidal roof and quadriga, after Pliny the Elder (NH 36.30-31).',
  w_parthenon: 'Doric octastyle temple on the Acropolis; side columns reduced (17 in reality).',
  w_erechtheion: 'Porch of the Caryatids to the south, Ionic porch to the east; schematic.',
  w_zeus_olympia: 'Doric hexastyle temple, marble tiles, gilded acroterion (Pausanias 5.10); the statue is inside.',
  w_pont_du_gard: 'Three tiers of arches: 6, 11 and (schematically) fewer than the original 47 upper arches.',
  w_trajan_bridge: 'Stone piers and timber arches (Trajan\'s Column, Cassius Dio 68.13); 20 real piers, 8 drawn.',
  w_karnak: 'Two-towered pylon, flagstaffs, obelisks, hypostyle hall; schematic.',
  w_tower_hercules: 'Square Roman tower with an external ramp (reconstruction after the excavations); schematic.',
  w_theatre_pompey: 'Cavea crowned by the temple of Venus Victrix and a planted portico behind the stage; schematic.',
  w_theatre_marcellus: 'Facade with two tiers of arcades (Doric, Ionic); schematic.',
};
export function wonderSpriteKind(w) {
  const id = typeof w === 'string' ? w : w && w.id;
  if (id && WONDER_SPRITES[id]) return WONDER_SPRITES[id];
  const cat = w && typeof w === 'object' ? w.category : null;
  return WONDER_CAT[cat] || 'temple';
}
export function getWonderSprite(w, sizePx, opts = {}) {
  const k = wonderSpriteKind(w), id = typeof w === 'string' ? w : w && w.id;
  return getSprite(k, sizePx, hashStr(id || k) % 8, opts);
}

/* ================================================================== ICÔNES RONDES */
export const ICON_FAMILIES = {
  military: { label: 'Military', color: '#a8322c' },
  economy: { label: 'Economy', color: '#b8871a' },
  religion: { label: 'Religion', color: '#6d3c98' },
  culture: { label: 'Culture', color: '#2d5e9e' },
  water: { label: 'Water and sea', color: '#168783' },
  other: { label: 'Other', color: '#6b5a44' },
};
const ellP = (cx, cy, rx, ry) => `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
/* glyphes dans une boîte 24×24 : f = chemins remplis (evenodd), s = chemins tracés (largeur sw) */
const GLYPHS = {
  fort: { fam: 'military', label: 'Fort', f: ['M3 21V7h3v2h2V7h3v2h2V7h3v2h2V7h3v14h-7v-5a2 2 0 0 0-4 0v5z'] },
  tower: { fam: 'military', label: 'Watchtower', f: ['M9 21V9H7V5h2V3.5h1.5V5h3V3.5H15V5h2v4h-2v12zM11 11h2v3h-2z'] },
  camp: { fam: 'military', label: 'Legionary camp', f: ['M11.3 10h1.4v11h-1.4z', 'M12 6.5C9 4.2 5.5 4 3 5.6c2.2.6 4 1.6 5.2 3 1.3 1.3 2.6 1.9 3.8 2.2 1.2-.3 2.5-.9 3.8-2.2 1.2-1.4 3-2.4 5.2-3-2.5-1.6-6-1.4-9 .9z', ellP(12, 4.6, 1.5, 1.5), 'M8 13.2h8v1.4H8z'] },
  legion: { fam: 'military', label: 'Legion', f: ['M11.3 10h1.4v11h-1.4z', 'M12 6.5C9 4.2 5.5 4 3 5.6c2.2.6 4 1.6 5.2 3 1.3 1.3 2.6 1.9 3.8 2.2 1.2-.3 2.5-.9 3.8-2.2 1.2-1.4 3-2.4 5.2-3-2.5-1.6-6-1.4-9 .9z', ellP(12, 4.6, 1.5, 1.5), 'M8 13.2h8v1.4H8z'] },
  fleet: { fam: 'military', label: 'Fleet', f: ['M2 14h20l-3 4H5z', 'M7 5q5 2 10 0v6q-5 1.5-10 0z', 'M11.4 3h1.2v11h-1.2z'], s: ['M7 18l-2 3M10.5 18l-1.5 3M14 18l-1.5 3M17.5 18l-1.5 3'], sw: 1.2 },
  limes: { fam: 'military', label: 'Limes', f: ['M3 20V9l1.5-2L6 9v11zM7.5 20V9L9 7l1.5 2v11zM12 20V9l1.5-2L15 9v11zM16.5 20V9L18 7l1.5 2v11z', 'M2 12h20v1.4H2z'] },
  mine: { fam: 'economy', label: 'Mine', s: ['M6 20L16 8', 'M8.5 5.5Q15 2.5 20.5 9'], sw: 2.6 },
  quarry: { fam: 'economy', label: 'Quarry', f: ['M3 21h8v-5H3zM12 21h9v-5h-9zM6 15h9v-5H6zM10 9h7V4h-7z'] },
  saltworks: { fam: 'economy', label: 'Saltworks', f: ['M2 19l5-9 5 9zM11 19l5.5-11 5.5 11z'], s: ['M2 21.5h20'], sw: 1.4 },
  press: { fam: 'economy', label: 'Press / amphorae', f: ['M10 3h4v2c0 .5.5 1 1 1.3 2.5 1.5 3.5 4 3.5 7 0 3-1.5 5.5-3.5 7.2L12 22l-3-1.5c-2-1.7-3.5-4.2-3.5-7.2 0-3 1-5.5 3.5-7 .5-.3 1-.8 1-1.3z'], s: ['M9.6 5.5C7 5.5 6.5 8.5 7.6 10M14.4 5.5c2.6 0 3.1 3 2 4.5'], sw: 1.3 },
  workshop: { fam: 'economy', label: 'Workshop', f: ['M8 4h8v2c-1 .5-1.5 1.2-1.2 2.5 2.5 1.2 4.2 3.5 4.2 6.5 0 3.5-3 6-7 6s-7-2.5-7-6c0-3 1.7-5.3 4.2-6.5C9.5 7.2 9 6.5 8 6z'] },
  villa: { fam: 'economy', label: 'Villa', f: ['M3 11l9-6 9 6v9H3zM10.5 20v-5h3v5z'] },
  mansio: { fam: 'economy', label: 'Mansio / road station', f: ['M3 20v-9l6-4 6 4v9zM7.6 20v-4h2.8v4z', 'M17.5 20v-7a1.75 1.75 0 0 1 3.5 0v7z'] },
  treasure: { fam: 'economy', label: 'Coin hoard', f: ['M6 11h12l-1 8c-.5 1.5-2 2-5 2s-4.5-.5-5-2z', ellP(9, 8, 2.5, 2.5), ellP(13.5, 6.5, 2.5, 2.5), ellP(16.2, 9, 2.2, 2.2)] },
  temple: { fam: 'religion', label: 'Temple', f: ['M12 3l9 5H3z', 'M3 9h18v1.5H3z', 'M5 11.5h2v7H5zM9 11.5h2v7H9zM13 11.5h2v7h-2zM17 11.5h2v7h-2z', 'M3 19.5h18V21H3z'] },
  sanctuary: { fam: 'religion', label: 'Sanctuary / altar', f: ['M6 13h12v2H6zM7.5 15h9v5h-9zM5 20h14v1.5H5z', 'M12 3c2.5 3 3.5 5 2.5 7.5-.5 1.3-1.5 2-2.5 2-1.5 0-2.7-1.1-2.7-2.7 0-1.2.7-2.2 1.5-2.8 0 1.3.6 2 1.2 2 .8-1.5.8-3.5 0-6z'] },
  theatre: { fam: 'culture', label: 'Theatre', f: ['M5 4c4 1 10 1 14 0 .5 7-2 14-7 16C7 18 4.5 11 5 4zM8 9q1.5-1.5 3 0-1.5 1-3 0zM13 9q1.5-1.5 3 0-1.5 1-3 0zM9 14.5q3 3 6 0-3 1-6 0z'] },
  amphitheatre: { fam: 'culture', label: 'Amphitheatre', f: ['M3 10v5a9 5 0 0 0 18 0v-5a9 5 0 0 1-18 0zM5.5 15.5v-2h1.4v2.2zM9 16.5v-2.2h1.5v2.4zM13.5 16.7v-2.4H15v2.2zM17.1 15.7v-2.2h1.4v2z'], s: [ellP(12, 10, 9, 5)], sw: 1.6 },
  circus: { fam: 'culture', label: 'Circus', f: ['M7 11.3h10v1.4H7z', 'M11.4 12V8l.6-2 .6 2v4z'], s: ['M5 7.5h14a4.5 4.5 0 0 1 0 9H5z'], sw: 1.7 },
  baths: { fam: 'water', label: 'Baths', f: ['M4 20v-6h16v6z', 'M7 14a5 5 0 0 1 10 0z'], s: ['M9 7.5c-1-1.6 1-2.6 0-4.5M12 7c-1-1.6 1-2.6 0-4.5M15 7.5c-1-1.6 1-2.6 0-4.5'], sw: 1.3 },
  arch: { fam: 'culture', label: 'Arch', f: ['M4 21V7h16v14h-5v-7a3 3 0 0 0-6 0v7z', 'M3 3.5h18V6H3z'] },
  bridge: { fam: 'water', label: 'Bridge', f: ['M2 8.5h20v3.5c-3 0-4.5 2-4.5 5h-2c0-2.5-1.5-4-3.5-4s-3.5 1.5-3.5 4h-2c0-3-1.5-5-4.5-5z'], s: ['M2 20q2.5-2 5 0t5 0 5 0 5 0'], sw: 1.4 },
  aqueduct: { fam: 'water', label: 'Aqueduct', f: ['M2 5h20v15h-3v-4a1.5 1.5 0 0 0-3 0v4h-2.5v-4a1.5 1.5 0 0 0-3 0v4H8v-4a1.5 1.5 0 0 0-3 0v4H2zM4.2 12v-2.2a1 1 0 0 1 2 0V12zM8.2 12v-2.2a1 1 0 0 1 2 0V12zM12.2 12v-2.2a1 1 0 0 1 2 0V12zM16.2 12v-2.2a1 1 0 0 1 2 0V12z'] },
  port: { fam: 'water', label: 'Port', f: [ellP(12, 4.4, 2, 2), ellP(12, 4.4, .9, .9), 'M3.5 12.5l2.5-1.5 1 2.6zM20.5 12.5L18 11l-1 2.6z'], s: ['M12 6.5v14', 'M8 9h8', 'M5 13c0 5 4 7.5 7 7.5s7-2.5 7-7.5'], sw: 1.9 },
  lighthouse: { fam: 'water', label: 'Lighthouse', f: ['M9.5 21l1-12h3l1 12z', 'M9 9V7h6v2z', 'M10.5 7V4.5L12 3l1.5 1.5V7z'], s: ['M7.5 5L4.5 4M7.5 7.5L4.5 8.5M16.5 5l3-1M16.5 7.5l3 1'], sw: 1.3 },
  wreck: { fam: 'water', label: 'Shipwreck', f: ['M3 12.5l13-4 4 3-13 5.5z'], s: ['M10 10.5L7.5 3', 'M2 20q2.5-2 5 0t5 0 5 0 5 0'], sw: 1.5 },
  inscription: { fam: 'culture', label: 'Inscription', f: ['M6 21V6q0-3 6-3t6 3v15zM8.5 8h7v1.3h-7zM8.5 11h7v1.3h-7zM8.5 14h7v1.3h-7zM8.5 17h5v1.3h-5z'] },
  library: { fam: 'culture', label: 'Library', f: ['M6 5.5h12v12H6zM8 8h8v1.2H8zM8 10.8h8V12H8zM8 13.6h6v1.2H8z', 'M4.5 3.5h15V6h-15zM4.5 17h15v2.5h-15z'] },
  wonder: { fam: 'culture', label: 'Wonder', f: ['M12 2.5l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 16.8 6.2 20l1.4-6.4-4.9-4.4 6.5-.7z'] },
  city: { fam: 'other', label: 'City', f: ['M3 21V11l4-3 4 3v10zM12 21V7l4.5-4L21 7v14z', 'M5.2 14h1.6v2H5.2zM14.2 10h1.6v2h-1.6zM17.2 10h1.6v2h-1.6zM14.2 14h1.6v2h-1.6zM17.2 14h1.6v2h-1.6z'] },
  dot: { fam: 'other', label: 'Dot', f: [ellP(12, 12, 4, 4)] },
};
/** Alias des kinds de données (monuments, couches économiques…) vers un glyphe. */
export const POI_GLYPH = {
  fort: 'fort', fortlet: 'fort', castellum: 'fort', castra: 'camp', camp: 'camp', legion: 'legion', fleet: 'fleet', watchtower: 'tower', tower: 'tower', limes: 'limes',
  mine: 'mine', quarry: 'quarry', saltworks: 'saltworks', salt: 'saltworks', press: 'press', amphora: 'press', production: 'workshop', workshop: 'workshop', kiln: 'workshop', pottery: 'workshop', villa: 'villa', mansio: 'mansio', hoard: 'treasure', coin_hoard: 'treasure', treasure: 'treasure',
  temple: 'temple', shrine: 'temple', sanctuary: 'sanctuary', cult_site: 'sanctuary',
  theatre: 'theatre', odeon: 'theatre', amphitheatre: 'amphitheatre', circus: 'circus', hippodrome: 'circus', baths: 'baths', arch: 'arch', bridge: 'bridge', aqueduct: 'aqueduct',
  port: 'port', harbour: 'port', harbor: 'port', lighthouse: 'lighthouse', shipwreck: 'wreck', wreck: 'wreck', inscription: 'inscription', library: 'library', wonder: 'wonder', city: 'city',
};
export const ICON_GLYPHS = Object.keys(GLYPHS);
export function glyphInfo(g) { const G = GLYPHS[POI_GLYPH[g] || g]; return G ? { glyph: POI_GLYPH[g] || g, label: G.label, family: G.fam, color: ICON_FAMILIES[G.fam].color } : null; }
const P2D = new Map();
const path2d = (s) => { let p = P2D.get(s); if (!p) { p = new Path2D(s); P2D.set(s, p); } return p; };
const ICON_CACHE = new Map();
/** Pastille mise en cache. opts : {family, color, selected, approx, dpr}. */
export function getIcon(glyph, r, opts = {}) {
  const g = GLYPHS[POI_GLYPH[glyph] || glyph] || GLYPHS.dot, dpr = opts.dpr || DPR();
  const R = Math.max(3, Math.round(r * 2) / 2);
  const fam = opts.color || (ICON_FAMILIES[opts.family] || ICON_FAMILIES[g.fam]).color;
  const key = (POI_GLYPH[glyph] || glyph) + '|' + R + '|' + fam + '|' + (opts.selected ? 1 : 0) + (opts.approx ? 1 : 0) + '|' + dpr;
  let c = ICON_CACHE.get(key); if (c) return c;
  const pad = Math.ceil(R * .45 + 3), S = 2 * (R + pad);
  c = mkCanvas(S * dpr, S * dpr); const x = c.getContext('2d'); x.scale(dpr, dpr);
  const cx = S / 2, cy = S / 2;
  if (opts.selected) { x.beginPath(); x.arc(cx, cy, R + Math.max(2, R * .28), 0, TAU); x.fillStyle = 'rgba(243,210,122,.95)'; x.fill(); }
  x.save(); x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = Math.max(1.5, R * .35); x.shadowOffsetY = Math.max(.5, R * .12);
  x.beginPath(); x.arc(cx, cy, R, 0, TAU);
  const gr = x.createRadialGradient(cx - R * .35, cy - R * .45, R * .1, cx, cy, R * 1.05);
  gr.addColorStop(0, lt(fam, .32)); gr.addColorStop(.6, fam); gr.addColorStop(1, dk(fam, .3));
  x.fillStyle = gr; x.fill(); x.restore();
  const rw = Math.max(1, R * .13);
  x.beginPath(); x.arc(cx, cy, R - rw / 2, 0, TAU); x.lineWidth = rw; x.strokeStyle = '#f3e3bd';
  if (opts.approx) x.setLineDash([R * .35, R * .22]);
  x.stroke(); x.setLineDash([]);
  x.beginPath(); x.arc(cx, cy, R + .25, 0, TAU); x.lineWidth = Math.max(.75, R * .05); x.strokeStyle = 'rgba(30,18,10,.85)'; x.stroke();
  const k = R * 1.18 / 18;
  x.save(); x.translate(cx - 12 * k, cy - 12 * k); x.scale(k, k);
  const paint = (col, dx, dy) => {
    x.save(); x.translate(dx, dy);
    x.fillStyle = col; x.strokeStyle = col;
    for (const p of g.f || []) x.fill(path2d(p), 'evenodd');
    if (g.s) { x.lineWidth = g.sw || 1.8; x.lineCap = 'round'; x.lineJoin = 'round'; for (const p of g.s) x.stroke(path2d(p)); }
    x.restore();
  };
  if (R >= 7) paint('rgba(20,10,5,.45)', .5 / k * .9, .8 / k * .9);
  paint('#fff8e8', 0, 0);
  x.restore();
  c.cssW = S; c.cssH = S; c.ax = S / 2; c.ay = S / 2; c.glyph = glyph;
  ICON_CACHE.set(key, c); if (ICON_CACHE.size > 1200) ICON_CACHE.delete(ICON_CACHE.keys().next().value);
  return c;
}
/**
 * Icône ronde : pastille couleur de famille + liseré parchemin + glyphe blanc, centrée en (x, y), rayon r (px CSS).
 * opts : {family, color, selected (halo doré), approx (liseré pointillé : position approximative), alpha, dpr}.
 */
export function drawIcon(ctx, glyphKind, x, y, r, opts = {}) {
  const c = getIcon(glyphKind, r, opts);
  if (opts.alpha != null) { ctx.save(); ctx.globalAlpha *= opts.alpha; }
  ctx.drawImage(c, x - c.ax, y - c.ay, c.cssW, c.cssH);
  if (opts.alpha != null) ctx.restore();
  return c;
}

/* ================================================================== COMPOSITION D'UNE VILLE */
/* [fraction de px (largeur du sprite), rayon de collision (fraction px), rayon préféré 0 centre → 1 bord, max] */
const CITY_SLOT = {
  forum: [.40, .14, 0, 1], basilica: [.32, .11, .2, 1], temple: [.24, .08, .3, 4], shrine: [.18, .06, .45, 3], library: [.26, .09, .3, 1],
  baths: [.36, .12, .4, 3], theatre: [.36, .13, .45, 3], odeon: [.24, .08, .32, 1], amphitheatre: [.44, .15, .72, 2], circus: [.6, .2, .7, 1],
  arch: [.17, .05, .35, 3], horrea: [.32, .11, .6, 2], aqueduct: [.46, .12, .88, 1], bridge: [.34, .09, .86, 1], lighthouse: [.22, .06, 1, 1],
  port: [.5, .15, 1, 1], sanctuary: [.3, .1, .62, 1], gate: [.24, .07, .9, 0],
};
const CITY_ALIAS = { thermae: 'baths', thermes: 'baths', amphitheater: 'amphitheatre', theater: 'theatre', hippodrome: 'circus', stadium: 'circus', aqueduc: 'aqueduct', pont: 'bridge', phare: 'lighthouse', capitolium: 'temple', cult_site: 'sanctuary' };
const CITY_CACHE = new Map();
/**
 * Grappe urbaine pour UN hexagone (vue Civilization). Positions SCHÉMATIQUES (pas de plan réel).
 * seed : id de ville (déterministe). opts :
 *   px        largeur de l'hexagone en px CSS (défaut 120) ; le canvas fait px × 1,38 px.
 *   size      taille Civ (1–30) → rayon urbain et densité du tissu d'ambiance (insulae/domus génériques, « modeled »).
 *   buildings [{kind, id?, name?, start_year?}] ou ['theatre', …] — édifices ATTESTÉS uniquement (kinds : CITY_KINDS) ;
 *             ceux dont start_year > year sont ignorés.
 *   walls     bool : enceinte schématique (si attestée) ; port : bool | {side: degrés (0 = est, 90 = sud), shore: 0–.45}.
 *   water     false pour ne pas peindre la mer côté port ; biome 'temperate'|'mediterranean'|'arid' (arbres d'ambiance) ;
 *   trees     false pour aucun arbre ; year (117) ; dpr.
 * Retour : canvas (.cssW, .cssH, .ax, .ay = centre de l'hexagone) + .placed [{kind,id,name,x,y,r}] (px CSS relatifs au
 *   centre de l'hexagone, pour le survol), .schematic = true.
 */
export function composeCity(seed, opts = {}) {
  const px = Math.max(16, Math.round(opts.px || 120)), size = clamp(+opts.size || 4, 1, 30), dpr = opts.dpr || DPR(), year = opts.year ?? 117;
  const blds = (opts.buildings || []).map(b => typeof b === 'string' ? { kind: b } : { ...b })
    .map(b => (b.kind = CITY_ALIAS[b.kind] || b.kind, b))
    .filter(b => CITY_SLOT[b.kind] && DEFS[b.kind] && !(b.start_year != null && b.start_year > year));
  const port = opts.port ? (typeof opts.port === 'object' ? opts.port : {}) : null;
  const biome = opts.biome || 'mediterranean';
  const key = [seed, px, size, dpr, year, blds.map(b => b.kind + ':' + (b.id || '')).join(','), opts.walls ? 1 : 0, port ? (port.side ?? 60) + ':' + (port.shore ?? .2) : '-', opts.water === false ? 0 : 1, biome, opts.trees === false ? 0 : 1].join('|');
  let cv = CITY_CACHE.get(key); if (cv) return cv;
  const W = px, cyc = Math.round(W * .8), H = Math.round(W * 1.38), cx = W / 2, apo = W / 2, Rc = W / Math.sqrt(3);
  cv = mkCanvas(W * dpr, H * dpr); const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineJoin = 'round';
  const r = rng('city:' + seed);
  const inHex = (x, y, m) => Math.abs(x) <= apo - m && Math.abs(x) * .5 + Math.abs(y) * .866 <= apo - m;
  const ur = W * (.19 + .25 * Math.sqrt(size / 30));
  let water = null;
  if (port) { const a = (port.side ?? 60) * Math.PI / 180; water = { nx: Math.cos(a), ny: Math.sin(a), d0: W * clamp(port.shore ?? .22, 0, .45) }; }
  const wdist = (x, y) => water ? x * water.nx + y * water.ny - water.d0 : -1e9;
  const hexPath = (c, R) => { c.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 90); c.lineTo(cx + R * Math.cos(a), cyc + R * Math.sin(a)); } c.closePath(); };
  const lw = clamp(W / 140, .6, 1.2);
  // --- sol urbain (tache pavée) + rues orthogonales
  ctx.save(); hexPath(ctx, Rc); ctx.clip();
  const blob = []; const nb = 28;
  for (let i = 0; i < nb; i++) { const a = i / nb * TAU, rr = ur * (1 + (r() - .5) * .16 + Math.sin(a * 3 + r()) * .04); blob.push([cx + Math.cos(a) * rr, cyc + Math.sin(a) * rr * .92]); }
  pathPts(ctx, blob); ctx.fillStyle = 'rgba(206,188,150,.88)'; ctx.fill(); ctx.strokeStyle = 'rgba(120,95,60,.45)'; ctx.lineWidth = lw; ctx.stroke();
  if (W >= 44) {
    ctx.save(); pathPts(ctx, blob); ctx.clip();
    const sp = Math.max(5, W * .075), ext = W;
    ctx.strokeStyle = 'rgba(236,224,196,.75)';
    for (let k = -12; k <= 12; k++) {
      ctx.lineWidth = k === 0 ? Math.max(1.2, W * .022) : Math.max(.6, W * .009);
      ctx.beginPath(); ctx.moveTo(cx - ext + k * sp * 2, cyc - ext * .5); ctx.lineTo(cx + ext + k * sp * 2, cyc + ext * .5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - ext + k * sp * 2, cyc + ext * .5); ctx.lineTo(cx + ext + k * sp * 2, cyc - ext * .5); ctx.stroke();
    }
    ctx.restore();
  }
  if (water && opts.water !== false) {
    const { nx, ny, d0 } = water, tx = -ny, ty = nx, L = W * 2;
    const p0 = [cx + nx * d0 + tx * L, cyc + ny * d0 + ty * L], p1 = [cx + nx * d0 - tx * L, cyc + ny * d0 - ty * L];
    const p2 = [p1[0] + nx * L, p1[1] + ny * L], p3 = [p0[0] + nx * L, p0[1] + ny * L];
    pathPts(ctx, [p0, p1, p2, p3]);
    const g = ctx.createLinearGradient(cx + nx * d0, cyc + ny * d0, cx + nx * (d0 + W * .4), cyc + ny * (d0 + W * .4));
    g.addColorStop(0, '#5d9cc2'); g.addColorStop(1, '#3f7ea8'); ctx.fillStyle = g; ctx.fill();
    ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.strokeStyle = '#e2d3ae'; ctx.lineWidth = Math.max(1.2, W * .02); ctx.stroke();
    ctx.strokeStyle = 'rgba(70,50,30,.55)'; ctx.lineWidth = lw * .8; ctx.stroke();
    if (W >= 60) { ctx.strokeStyle = 'rgba(230,246,252,.55)'; ctx.lineWidth = lw * .8; for (let k = 0; k < 6; k++) { const d = d0 + W * (.06 + r() * .25), t = (r() - .5) * W * .7, x = cx + nx * d + tx * t, y = cyc + ny * d + ty * t; ctx.beginPath(); ctx.moveTo(x - W * .025, y); ctx.quadraticCurveTo(x, y - W * .012, x + W * .025, y); ctx.stroke(); } }
  }
  ctx.restore();
  // --- placement des édifices attestés
  const items = [], placed = [], counts = {};
  const cands = []; const NC = 240;
  for (let i = 0; i < NC; i++) { const rr = Math.sqrt((i + .5) / NC) * apo * .96, a = i * 2.399963 + r() * .25; cands.push([Math.cos(a) * rr, Math.sin(a) * rr, rr / apo, a]); }
  const order = blds.slice().sort((a, b) => CITY_SLOT[b.kind][0] - CITY_SLOT[a.kind][0]);
  const maxL = Math.max(2, Math.round(2 + W / 16));
  const fits = (x, y, rad) => placed.every(p => Math.hypot(p.x - x, p.y - y) >= (p.r + rad) * .86);
  for (const b of order) {
    if (placed.length >= maxL) break;
    const S = CITY_SLOT[b.kind]; counts[b.kind] = (counts[b.kind] || 0) + 1; if (counts[b.kind] > S[3]) continue;
    const sz = Math.max(8, W * S[0]), rad = W * S[1];
    let best = null;
    if ((b.kind === 'port' || b.kind === 'lighthouse') && water) {
      const { nx, ny, d0 } = water, tx = -ny, ty = nx;
      const tries = b.kind === 'port' ? [0, .12, -.12, .24, -.24] : [.26, -.26, .34, -.34, .18];
      for (const t of tries) { const off = b.kind === 'port' ? W * .1 : W * .07; const x = nx * (d0 + off) + tx * W * t, y = ny * (d0 + off) + ty * W * t; if (inHex(x, y, rad * .3) && fits(x, y, rad)) { best = [x, y]; break; } }
    } else {
      const pref = S[2]; let bs = 1e9;
      for (const [x, y, rn, a] of cands) {
        if (!inHex(x, y, rad * .75) || wdist(x, y) > -rad * .6 || !fits(x, y, rad)) continue;
        let sc = Math.abs(rn - pref) + r() * .1;
        if (b.kind === 'aqueduct') sc += Math.abs(Math.atan2(Math.sin(a + 2.4), Math.cos(a + 2.4))) * .25;
        if (b.kind === 'horrea' && water) sc += Math.max(0, -wdist(x, y)) / W;
        if (sc < bs) { bs = sc; best = [x, y]; }
      }
    }
    if (!best) continue;
    const p = { kind: b.kind, id: b.id || null, name: b.name || null, x: best[0], y: best[1], r: rad, size: sz };
    placed.push(p);
    items.push({ y: p.y, draw: () => drawSprite(ctx, b.kind, cx + p.x, cyc + p.y, sz, hashStr((b.id || b.kind) + seed) % 8, { dpr }) });
  }
  // --- tissu urbain d'ambiance (insulae / domus génériques) : densité = f(size)
  const nf = Math.round(clamp((3 + size * 1.5) * clamp(W / 120, .35, 1.6), 2, 60));
  const fs = clamp(W * .15, 7, 40), frad = W * .045, pIns = clamp(.2 + size / 36, .2, .85), fills = [];
  for (let t = 0; t < nf * 8 && fills.length < nf; t++) {
    const a = r() * TAU, rr = Math.pow(r(), .75) * ur * .98, x = Math.cos(a) * rr, y = Math.sin(a) * rr * .92;
    if (!inHex(x, y, frad) || wdist(x, y) > -frad * .4) continue;
    if (placed.some(p => Math.hypot(p.x - x, p.y - y) < p.r * .95 + frad)) continue;
    if (fills.some(f => Math.hypot(f[0] - x, f[1] - y) < frad * 1.45)) continue;
    fills.push([x, y]);
    const kind = r() < pIns * (1 - rr / ur * .5) ? 'insula' : 'domus', v = Math.floor(r() * 8), s2 = fs * (kind === 'insula' ? .9 + r() * .2 : 1 + r() * .15);
    items.push({ y, draw: () => drawSprite(ctx, kind, cx + x, cyc + y, s2, v, { dpr }) });
  }
  // --- arbres d'ambiance en lisière
  if (opts.trees !== false) {
    const nt = Math.round(3 + r() * 5 * clamp(W / 120, .4, 1.4));
    for (let t = 0, n = 0; t < nt * 6 && n < nt; t++) {
      const a = r() * TAU, rr = ur * (1.02 + r() * .35), x = Math.cos(a) * rr, y = Math.sin(a) * rr * .92;
      if (!inHex(x, y, W * .05) || wdist(x, y) > -W * .03 || placed.some(p => Math.hypot(p.x - x, p.y - y) < p.r)) continue;
      n++;
      const kind = biome === 'arid' ? 'tree_palm' : biome === 'mediterranean' ? (r() < .5 ? 'tree_conifer' : 'tree_deciduous') : 'tree_deciduous';
      const v = kind === 'tree_conifer' ? 2 : Math.floor(r() * 8), s2 = clamp(W * (kind === 'tree_conifer' ? .06 : .085), 5, 22);
      items.push({ y, draw: () => drawSprite(ctx, kind, cx + x, cyc + y, s2, v, { dpr }) });
    }
  }
  // --- enceinte schématique
  if (opts.walls) {
    const wr = ur * 1.1, N = 36, h = Math.max(2, W * .035), pts = [];
    for (let i = 0; i < N; i++) { const a = i / N * TAU; pts.push([Math.cos(a) * wr, Math.sin(a) * wr * .92, a]); }
    for (let i = 0; i < N; i++) {
      const A = pts[i], B = pts[(i + 1) % N], mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2;
      if (!inHex(mx, my, 1) || wdist(mx, my) > -h) continue;
      const front = my > 0, gateHere = i % 9 === 0, towerHere = i % 3 === 0;
      items.push({
        y: my - (front ? 0 : .01), draw: () => {
          const ax = cx + A[0], ay = cyc + A[1], bx = cx + B[0], by = cyc + B[1];
          const ny = (A[1] + B[1]) / 2 / wr, shade = front ? mix('#e6d6b0', '#b9a67e', clamp(.5 + (A[0] + B[0]) / 2 / wr * .5, 0, 1)) : '#b8a47d';
          pathPts(ctx, [[ax, ay], [bx, by], [bx, by - h], [ax, ay - h]]); ctx.fillStyle = shade; ctx.fill(); ctx.strokeStyle = COL.ol; ctx.lineWidth = lw * .8; ctx.stroke();
          ctx.beginPath(); ctx.moveTo(ax, ay - h); ctx.lineTo(bx, by - h); ctx.strokeStyle = '#f2e6c8'; ctx.lineWidth = lw; ctx.stroke();
          if (W >= 90) { for (let k = 1; k < 4; k++) { const t = k / 4, x = ax + (bx - ax) * t, y = ay + (by - ay) * t - h; ctx.fillStyle = shade; ctx.fillRect(x - h * .18, y - h * .3, h * .36, h * .3); } }
          if (towerHere || gateHere) {
            const tw = h * (gateHere ? 1.1 : .8), th = h * 1.55;
            for (const dx of gateHere ? [-tw * 1.3, tw * 1.3] : [0]) {
              const tx = ax + dx;
              ctx.fillStyle = mix(shade, '#ffffff', .1); ctx.fillRect(tx - tw / 2, ay - th, tw, th); ctx.strokeStyle = COL.ol; ctx.lineWidth = lw * .8; ctx.strokeRect(tx - tw / 2, ay - th, tw, th);
              ctx.fillStyle = '#f2e6c8'; ctx.fillRect(tx - tw / 2, ay - th - tw * .25, tw, tw * .25);
            }
            if (gateHere && front) { ctx.beginPath(); ctx.moveTo(ax - tw * .45, ay); ctx.lineTo(ax - tw * .45, ay - h * .45); ctx.arc(ax, ay - h * .45, tw * .45, Math.PI, TAU); ctx.lineTo(ax + tw * .45, ay); ctx.closePath(); ctx.fillStyle = '#3a2a1c'; ctx.fill(); }
          }
          void ny;
        },
      });
    }
  }
  items.sort((a, b) => a.y - b.y).forEach(it => it.draw());
  cv.cssW = W; cv.cssH = H; cv.ax = cx; cv.ay = cyc; cv.placed = placed; cv.schematic = true; cv.urbanR = ur;
  CITY_CACHE.set(key, cv); if (CITY_CACHE.size > 160) CITY_CACHE.delete(CITY_CACHE.keys().next().value);
  return cv;
}
export const CITY_KINDS = Object.keys(CITY_SLOT);
/** Correspondance kind de monument (cities/<id>.json → master.monuments_json[].kind) → sprite de ville. */
export const MONUMENT_SPRITE = { theatre: 'theatre', amphitheatre: 'amphitheatre', bridge: 'bridge', baths: 'baths', aqueduct: 'aqueduct', arch: 'arch', circus: 'circus', odeon: 'odeon', library: 'library', lighthouse: 'lighthouse' };
