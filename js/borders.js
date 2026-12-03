// ROMACIV — province colours and smoothed hex-edge borders (Civ-style bands). v7: borders between provinces and the
// Empire frontier are smoothed; chains facing water follow the hex edges (stepped coast, see water.js).
// Pure geometry helpers (no DOM): chaikin / smoothRing / smoothLine can be imported by any layer.

/**
 * Chaikin corner cutting. `points` = flat [x0,y0,x1,y1,…] array (or array of [x,y] pairs).
 * closed=true: ring (no repeated last point). closed=false: open polyline, endpoints kept fixed.
 * Returns the same shape as the input (flat number array or array of pairs).
 */
export function chaikin(points, iterations = 3, closed = false) {
  const pairs = Array.isArray(points[0]);
  let p = pairs ? points.flat() : Array.from(points);
  for (let it = 0; it < iterations; it++) {
    const n = p.length / 2; if (n < (closed ? 3 : 3)) break;
    const o = [];
    if (!closed) o.push(p[0], p[1]);
    const segs = closed ? n : n - 1;
    for (let k = 0; k < segs; k++) {
      const ax = p[2 * k], ay = p[2 * k + 1], j = (k + 1) % n, bx = p[2 * j], by = p[2 * j + 1];
      const first = !closed && k === 0, last = !closed && k === segs - 1;
      if (!first) o.push(0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by);
      if (!last) o.push(0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by);
    }
    if (!closed) o.push(p[2 * n - 2], p[2 * n - 1]);
    p = o;
  }
  if (!pairs) return p;
  const out = []; for (let k = 0; k < p.length; k += 2) out.push([p[k], p[k + 1]]); return out;
}
/**
 * Laplacian relaxation (¼·prev + ½·self + ¼·next), `it` passes, on a flat polyline. Flattens the residual zig-zag that
 * edge midpoints of a diagonal hex staircase keep (Chaikin alone only rounds the corners). Open: endpoints fixed.
 * Shrinkage is small (a lone hex ring keeps ~77 % of its radius after 2 passes).
 */
export function relax(flat, it = 2, closed = false) {
  let p = Float64Array.from(flat); const n = p.length / 2; if (n < 3) return Array.from(p);
  for (let s = 0; s < it; s++) {
    const o = new Float64Array(p);
    for (let k = 0; k < n; k++) {
      if (!closed && (k === 0 || k === n - 1)) continue;
      const a = (k - 1 + n) % n, b = (k + 1) % n;
      o[2 * k] = 0.25 * p[2 * a] + 0.5 * p[2 * k] + 0.25 * p[2 * b];
      o[2 * k + 1] = 0.25 * p[2 * a + 1] + 0.5 * p[2 * k + 1] + 0.25 * p[2 * b + 1];
    }
    p = o;
  }
  return Array.from(p);
}
/** Closed ring of hex-edge vertices → edge-midpoint polygon + relaxation + Chaikin (flat array). */
export function smoothRing(flat, iterations = 3) {
  const n = flat.length / 2, mid = [];
  for (let k = 0; k < n; k++) { const j = (k + 1) % n; mid.push((flat[2 * k] + flat[2 * j]) / 2, (flat[2 * k + 1] + flat[2 * j + 1]) / 2); }
  return chaikin(relax(mid, 2, true), iterations, true);
}
/** Open chain of hex-edge vertices (fixed endpoints) → endpoints + interior edge midpoints + Chaikin (flat array). */
export function smoothLine(flat, iterations = 3) {
  const n = flat.length / 2; if (n < 3) return Array.from(flat);
  const mid = [flat[0], flat[1]];
  for (let k = 0; k < n - 1; k++) mid.push((flat[2 * k] + flat[2 * k + 2]) / 2, (flat[2 * k + 1] + flat[2 * k + 3]) / 2);
  mid.push(flat[2 * n - 2], flat[2 * n - 1]);
  return chaikin(relax(mid, 2, false), iterations, false);
}

/* ------------------------------------------------------------------ */
/* Province colours                                                    */
/* ------------------------------------------------------------------ */
// "Antique Civ" player colours: saturated but slightly earthy so they sit well on the painted terrain.
export const PROVINCE_PALETTE = [
  '#c8443a', // imperial red
  '#3a73c4', // lapis
  '#d9a532', // ochre gold
  '#3c9a5c', // laurel green
  '#8d55c2', // tyrian purple
  '#df7330', // terracotta orange
  '#2aa3a0', // verdigris
  '#c94f8c', // murex rose
  '#86ad38', // olive
  '#5566c9', // indigo
  '#a85f36', // sienna
  '#4fb2d8', // aegean sky
  '#b8344f', // garnet
  '#c9b13a', // brass
];

/**
 * Greedy graph colouring of provinces. owner: Int32Array (−1 = none); adjacency from hex neighbours.
 * Returns Map(provinceIdx → colour hex).
 */
export function assignProvinceColors(nProv, adj, palette = PROVINCE_PALETTE) {
  const order = [...Array(nProv).keys()].filter(p => adj[p]).sort((a, b) => (adj[b].size - adj[a].size) || (a - b));
  const col = new Int32Array(nProv).fill(-1);
  for (const p of order) {
    const used = new Set(); for (const q of adj[p]) if (col[q] >= 0) used.add(col[q]);
    let c = (p * 5) % palette.length, tries = 0;
    while (used.has(c) && tries < palette.length) { c = (c + 1) % palette.length; tries++; }
    col[p] = c;
  }
  const out = new Map(); for (let p = 0; p < nProv; p++) if (col[p] >= 0) out.set(p, palette[col[p]]);
  return out;
}

/* ------------------------------------------------------------------ */
/* Border extraction + smoothing                                       */
/* ------------------------------------------------------------------ */
/**
 * Build smoothed province borders from hex edges.
 * opts: { N, WX, WY, R, CORN, NB, EDGE, neighbor(i,d)→j|undefined, owner(i)→int (−1 none), cls(i)→ 'water'|'out'|'in' }
 *   owner: province index for Empire land hexes, −1 otherwise.
 *   cls(j) of the far side (for non-province neighbours): 'water' (sea/lake/off-grid), 'out' (foreign land) or
 *   anything else (e.g. 'gap': unassigned Empire land; kept in `coast` bucket, not stroked as frontier).
 * Returns { loops: Map(prov → [flat ring …]), lines: [flat polyline …] (province/province),
 *           frontier: [flat polyline …] (province / foreign land), coast: [flat …] (province / water) }
 * Every chain is smoothed once, so both sides of a shared border use the identical curve.
 */
export function buildProvinceBorders(o) {
  const { N, WX, WY, R, CORN, NB, EDGE, neighbor, owner, cls } = o;
  const Q = R / 16;
  const vkey = (x, y) => Math.round(x / Q) + ',' + Math.round(y / Q);
  // directed edges: for each province hex i and direction d with differing owner → edge a→b oriented with province on the LEFT.
  // Our corners are CCW in a y-up world; EDGE[d] = [c0,c1] shared with neighbour d. CCW traversal goes c0→c1? Determine per edge.
  const verts = new Map(); // key → {x,y,id}
  const VX = [], VY = [];
  const vid = (x, y) => { const k = vkey(x, y); let v = verts.get(k); if (v === undefined) { v = VX.length; verts.set(k, v); VX.push(x); VY.push(y); } return v; };
  const edges = []; // {a,b,p,other,kind}
  for (let i = 0; i < N; i++) {
    const p = owner(i); if (p < 0) continue;
    const x = WX[i], y = WY[i];
    for (let d = 0; d < 6; d++) {
      const j = neighbor(i, d);
      const q = j === undefined ? -1 : owner(j);
      if (q === p) continue;
      let [c0, c1] = EDGE[d];
      // orient CCW around hex i (corners indexed CCW for angles 60k−30 in y-up): CCW order means c→c+1.
      if ((c0 + 1) % 6 !== c1) [c0, c1] = [c1, c0];
      const a = vid(x + R * CORN[c0][0], y + R * CORN[c0][1]);
      const b = vid(x + R * CORN[c1][0], y + R * CORN[c1][1]);
      const kind = q >= 0 ? 'prov' : (j === undefined ? 'water' : cls(j));
      edges.push({ a, b, p, q, kind });
    }
  }
  // undirected chain graph: one undirected edge per physical edge (province/province edges appear twice → dedupe)
  const ukey = (a, b) => a < b ? a + ':' + b : b + ':' + a;
  const uedges = new Map(); // ukey → {a,b,kind,sides:Set}
  for (const e of edges) {
    const k = ukey(e.a, e.b); let u = uedges.get(k);
    if (!u) { u = { a: e.a, b: e.b, kind: e.kind, provs: [] }; uedges.set(k, u); }
    u.provs.push(e.p);
  }
  const U = [...uedges.values()];
  // a vertex is a junction if the set of incident (provs+kind) signatures changes, or degree ≠ 2
  const vinc = new Map();
  U.forEach((u, k) => { for (const v of [u.a, u.b]) { let l = vinc.get(v); if (!l) vinc.set(v, (l = [])); l.push(k); } });
  const sig = u => u.kind + '|' + [...u.provs].sort((a, b) => a - b).join(',');
  const isJunction = v => { const l = vinc.get(v); return l.length !== 2 || sig(U[l[0]]) !== sig(U[l[1]]); };
  const used = new Uint8Array(U.length);
  const chains = []; // {verts:[v…], closed, u (template edge)}
  const walk = (start, k) => {
    const vs = [start]; let cur = start; const tmpl = U[k];
    while (k !== undefined && !used[k]) {
      used[k] = 1; const u = U[k]; const nx = u.a === cur ? u.b : u.a; vs.push(nx); cur = nx;
      if (isJunction(cur)) break;
      const l = vinc.get(cur); k = l[0] === k ? l[1] : l[0];
    }
    return { vs, closed: vs[0] === vs[vs.length - 1] && !isJunction(vs[0]), u: tmpl };
  };
  for (const [v, l] of vinc) if (isJunction(v)) for (const k of l) if (!used[k]) chains.push(walk(v, k));
  U.forEach((u, k) => { if (!used[k]) chains.push(walk(u.a, k)); });
  // smooth each chain once
  const flatOf = vs => { const f = new Array(vs.length * 2); vs.forEach((v, k) => { f[2 * k] = VX[v]; f[2 * k + 1] = VY[v]; }); return f; };
  const lines = [], frontier = [], coast = [];
  const smoothChains = chains.map(c => {
    let s;
    const kind = c.u.kind;
    // v7: chains facing WATER stay on the hex edges (unsmoothed), so province loops match water.js's hex-stepped
    // coast exactly; province/province and frontier chains are smoothed as before (they meet the coast at a corner)
    if (kind === 'water') s = flatOf(c.vs);
    else if (c.closed) { const f = flatOf(c.vs.slice(0, -1)); s = smoothRing(f, 3); s.push(s[0], s[1]); }
    else s = smoothLine(flatOf(c.vs), 3);
    (kind === 'prov' ? lines : kind === 'out' ? frontier : coast).push(s);
    return { s, a: c.vs[0], b: c.vs[c.vs.length - 1], closed: c.closed, provs: c.u.provs };
  });
  // assemble each province's closed loops from its chains, following directed edges (province on the left)
  const loops = new Map();
  const perProv = new Map();
  // orientation: find a directed edge of province p along chain; decide if chain a→b matches p's CCW orientation
  const dirSet = new Set(edges.map(e => e.p + '>' + e.a + '>' + e.b));
  chains.forEach((c, ci) => {
    const sc = smoothChains[ci];
    for (const p of new Set(c.u.provs)) {
      const fwd = dirSet.has(p + '>' + c.vs[0] + '>' + c.vs[1]);
      let l = perProv.get(p); if (!l) perProv.set(p, (l = []));
      if (sc.closed) { l.push({ closedPts: fwd ? sc.s : reverseFlat(sc.s) }); continue; }
      l.push({ from: fwd ? sc.a : sc.b, to: fwd ? sc.b : sc.a, pts: fwd ? sc.s : reverseFlat(sc.s) });
    }
  });
  for (const [p, l] of perProv) {
    const rings = [];
    const byFrom = new Map();
    for (const c of l) {
      if (c.closedPts) { rings.push(c.closedPts); continue; }
      let b = byFrom.get(c.from); if (!b) byFrom.set(c.from, (b = [])); b.push(c);
    }
    const done = new Set();
    for (const c0 of l) {
      if (c0.closedPts || done.has(c0)) continue;
      const ring = []; let c = c0, guard = 0;
      while (c && !done.has(c) && guard++ < 100000) {
        done.add(c);
        for (let k = ring.length ? 2 : 0; k < c.pts.length; k++) ring.push(c.pts[k]);
        const cand = (byFrom.get(c.to) || []).filter(x => !done.has(x));
        c = cand[0];
      }
      if (ring.length >= 6) rings.push(ring);
    }
    loops.set(p, rings);
  }
  return { loops, lines, frontier, coast };
}
function reverseFlat(f) { const o = new Array(f.length); for (let k = 0, n = f.length / 2; k < n; k++) { o[2 * k] = f[2 * (n - 1 - k)]; o[2 * k + 1] = f[2 * (n - 1 - k) + 1]; } return o; }

/** Append a flat polyline/ring to a Path2D. */
export function pathAdd(p, f, close = false) {
  if (f.length < 4) return;
  p.moveTo(f[0], f[1]); for (let k = 2; k < f.length; k += 2) p.lineTo(f[k], f[k + 1]);
  if (close) p.closePath();
}

/* ------------------------------------------------------------------ */
/* Province label layout (hex-based)                                   */
/* ------------------------------------------------------------------ */
/**
 * For each province: anchor = hex farthest (BFS) from its border (ties → nearest centroid); angle = PCA (±35°,
 * horizontal if elongation < 1.6); size = world-unit cap height fitting along the baseline.
 * Returns [{p, x, y, angle, len (world m usable baseline), depth (world m across), count}]
 */
export function provinceLabelLayout(o) {
  const { N, WX, WY, R, neighbor, owner, nProv } = o;
  const dist = new Int32Array(N).fill(-1), queue = [];
  const members = Array.from({ length: nProv }, () => []);
  for (let i = 0; i < N; i++) {
    const p = owner(i); if (p < 0) continue; members[p].push(i);
    for (let d = 0; d < 6; d++) { const j = neighbor(i, d); if (j === undefined || owner(j) !== p) { dist[i] = 0; queue.push(i); break; } }
  }
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h], p = owner(i);
    for (let d = 0; d < 6; d++) { const j = neighbor(i, d); if (j !== undefined && owner(j) === p && dist[j] < 0) { dist[j] = dist[i] + 1; queue.push(j); } }
  }
  const out = [];
  for (let p = 0; p < nProv; p++) {
    const m = members[p]; if (!m.length) continue;
    let sx = 0, sy = 0; for (const i of m) { sx += WX[i]; sy += WY[i]; }
    const mx = sx / m.length, my = sy / m.length;
    let cxx = 0, cyy = 0, cxy = 0;
    for (const i of m) { const dx = WX[i] - mx, dy = WY[i] - my; cxx += dx * dx; cyy += dy * dy; cxy += dx * dy; }
    const tr = cxx + cyy, det = cxx * cyy - cxy * cxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
    const l1 = tr / 2 + disc, l2 = Math.max(1e-9, tr / 2 - disc);
    let ang = 0.5 * Math.atan2(2 * cxy, cxx - cyy); // world (y-up) angle of the major axis
    if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
    if (l1 / l2 < 1.6 || Math.abs(ang) > 62 * Math.PI / 180) ang = 0; // round or near-vertical → horizontal
    ang = Math.max(-35 * Math.PI / 180, Math.min(35 * Math.PI / 180, ang));
    let best = m[0], bd = -1, bc = Infinity;
    for (const i of m) { const dd = dist[i], c = (WX[i] - mx) ** 2 + (WY[i] - my) ** 2; if (dd > bd || (dd === bd && c < bc)) { best = i; bd = dd; bc = c; } }
    // usable run along the baseline: march along ±dir through hexes of p (hex lookup via nearest member set)
    const set = new Set(m);
    const hexAt = o.hexAt;
    const run = (dx, dy) => { let t = 0; const step = R * 0.5; for (; t < 4e6; t += step) { const h = hexAt(WX[best] + dx * t, WY[best] + dy * t); if (h === undefined || h < 0 || !set.has(h)) break; } return t; };
    const ux = Math.cos(ang), uy = Math.sin(ang);
    const a = run(ux, uy), b = run(-ux, -uy);
    const c = run(-uy, ux), e = run(uy, -ux);
    // recentre along the run
    const shift = (a - b) / 2;
    out.push({ p, x: WX[best] + ux * shift, y: WY[best] + uy * shift, angle: ang, len: a + b, depth: c + e, count: m.length });
  }
  return out;
}
