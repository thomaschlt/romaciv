// ROMACIV — feature package "trade": amphora / fine-ware trade flows around AD 117 and the wrecks of 117.
// Data: data/feat/trade.json (pipeline/build_feat_trade.py). Flows are MODELED (find distributions) or INFERRED
// (typologies); routes are a least-cost model whose sea legs never cross land (5 km ETOPO mask + AWMC coast check).
// Layers: 'ft-flows' z 63 (under the Ostia arcs 64, the cities 70), 'ft-wrecks' z 65, 'ft-nodes' z 67.
// Toggles: trade_flows (amphorae), trade_fineware (samian), trade_wrecks.

export const FEAT = [
  { key: 'trade_flows', label: 'Amphora trade (AD 117)', tip: 'Oil, wine, garum and other foodstuffs: arcs from production regions to consumers, modeled from amphora finds (RAAD, EPNet aggregates, ADS / Amphorae ex Hispania typologies). Routes are a least-cost model (sea, river, road).', def: true, group: 'Roman world' },
  { key: 'trade_fineware', label: 'Samian ware trade', tip: 'Terra sigillata stamps dated around 117: kiln to find site (Samian Research, aggregated counts only).', def: false, group: 'Roman world' },
  { key: 'trade_wrecks', label: 'Wrecks of AD 117', tip: 'Shipwrecks whose date range includes AD 117, drawn as sunken cargoes with their cargo (DARMC / OxREP).', def: false, group: 'Roman world' },
];

const ORDER = ['oil', 'wine', 'garum', 'other', 'fine'];
const MODE_LABEL = ['by sea', 'by river', 'by road', 'overland'];
const EV_LABEL = { raad: 'RAAD assemblage share', epnet_rod: 'EPNet stamped Dressel 20 (aggregate)', amphora_ads: 'ADS typology: type found in Italy', aexh: 'Amphorae ex Hispania: distribution text names Rome', samian_research: 'Samian stamps (aggregate)' };
const SRC_OF_EV = { raad: 'raad', epnet_rod: 'epnet_rod', amphora_ads: 'amphora_ads', aexh: 'aexh', samian_research: 'samian_research' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function init(RC) {
  const map = RC.map, U = RC.util;
  if (!map?.addLayer) { console.warn('[feat_trade] map without addLayer'); return; }
  const esc = U?.esc || (s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  const badge = (st, src, note) => { try { return U.badgeHTML(st, { sources: src, note }); } catch { return `<span class="badge badge--${esc(st)}">${esc(st)}</span>`; } };
  const fmtY = y => (y < 0 ? `${-y} BC` : `AD ${y}`);
  const yrs = y => (y && y.length === 2 ? `${fmtY(y[0])}–${y[1] < 0 ? `${-y[1]} BC` : y[1]}` : '');
  const isOn = key => { const f = FEAT.find(x => x.key === key); const v = RC.features?.isOn?.(key); return v ?? f.def; };

  let D = null;
  const S = { chains: [], prodOf: new Map(), flowsByDest: new Map(), flowsByProd: new Map(), cache: new Map(), cacheK: 0, cityIdx: null };

  /* ------------------------------------------------------------------ */
  /* Data                                                               */
  /* ------------------------------------------------------------------ */
  const url = 'data/feat/trade.json';
  const ready = (RC.fetchJSON ? RC.fetchJSON(url) : fetch(url).then(r => r.json())).then(prepare).catch(e => console.warn('[feat_trade] data:', e.message));

  function prepare(j) {
    D = j;
    S.chains = j.chains.map((ch, i) => {
      const g = ch.g, n = g.length / 2, P = new Float64Array(g.length);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, len = 0;
      for (let k = 0; k < n; k++) {
        const x = g[2 * k] * 100, y = g[2 * k + 1] * 100; P[2 * k] = x; P[2 * k + 1] = y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (k) len += Math.hypot(x - P[2 * k - 2], y - P[2 * k - 1]);
      }
      // per-vertex unit normals (averaged), for commodity lanes
      const N = new Float64Array(g.length);
      for (let k = 0; k < n; k++) {
        const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
        let dx = P[2 * b] - P[2 * a], dy = P[2 * b + 1] - P[2 * a + 1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
        N[2 * k] = -dy; N[2 * k + 1] = dx;
      }
      const comms = ORDER.filter(c => ch.w[c]);
      const tot = comms.reduce((s, c) => s + ch.w[c], 0);
      return { i, p: ch.p, m: ch.m, w: ch.w, later: ch.later, P, N, n, bb: [x0, y0, x1, y1], len, comms, tot, fine: comms.length === 1 && comms[0] === 'fine', flows: [] };
    });
    j.flows.forEach((f, fi) => {
      f.i = fi;
      for (const ci of f.ch) S.chains[ci]?.flows.push(fi);
      if (!S.flowsByDest.has(f.d)) S.flowsByDest.set(f.d, []); S.flowsByDest.get(f.d).push(f);
      if (!S.flowsByProd.has(f.p)) S.flowsByProd.set(f.p, []); S.flowsByProd.get(f.p).push(f);
    });
    for (const [k, p] of Object.entries(j.producers)) { p.key = k; p.W = [p.w[0] * 100, p.w[1] * 100]; }
    for (const [k, d] of Object.entries(j.dests)) { d.key = k; d.W = [d.w[0] * 100, d.w[1] * 100]; }
    for (const w of j.wrecks) w.W = [w.w[0] * 100, w.w[1] * 100];
    // heavier chains drawn last (on top)
    S.order = [...S.chains].sort((a, b) => a.tot - b.tot);
    map.render?.();
    RC.emit?.('feat_trade:ready', j);
    return j;
  }

  /* ------------------------------------------------------------------ */
  /* Geometry helpers                                                   */
  /* ------------------------------------------------------------------ */
  // world → screen affine: sx = (x - cx)·k + W/2 ; sy = (cy - y)·k + H/2
  function affine(view) {
    const [ax, ay] = view.toScreen(0, 0), [bx] = view.toScreen(1, 0), [, cy] = view.toScreen(0, 1);
    return { k: bx - ax, ky: cy - ay, tx: ax, ty: ay };
  }
  function visibleBox(view, A, m = 60) {
    // world rectangle on screen (+ margin px)
    const x0 = (-m - A.tx) / A.k, x1 = (view.width + m - A.tx) / A.k, y0 = (view.height + m - A.ty) / A.ky, y1 = (-m - A.ty) / A.ky;
    return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
  }
  const hits = (bb, vb) => bb[2] >= vb[0] && bb[0] <= vb[2] && bb[3] >= vb[1] && bb[1] <= vb[3];
  /** Path2D of a chain in world coords, offset by `off` world units along the normals (cached per zoom bucket). */
  function chainPath(ch, off, bucket) {
    const key = `${ch.i}|${off.toFixed(1)}`;
    if (S.cacheK !== bucket) { S.cache.clear(); S.cacheK = bucket; }
    let p = S.cache.get(key);
    if (p) return p;
    p = new Path2D();
    const P = ch.P, N = ch.N;
    for (let k = 0; k < ch.n; k++) {
      const x = P[2 * k] + N[2 * k] * off, y = P[2 * k + 1] + N[2 * k + 1] * off;
      if (k) p.lineTo(x, y); else p.moveTo(x, y);
    }
    S.cache.set(key, p);
    return p;
  }
  function pointAt(ch, t) {
    const P = ch.P; let L = t * ch.len;
    for (let k = 1; k < ch.n; k++) {
      const d = Math.hypot(P[2 * k] - P[2 * k - 2], P[2 * k + 1] - P[2 * k - 1]);
      if (L <= d || k === ch.n - 1) { const f = d ? clamp(L / d, 0, 1) : 0; return [P[2 * k - 2] + (P[2 * k] - P[2 * k - 2]) * f, P[2 * k - 1] + (P[2 * k + 1] - P[2 * k - 1]) * f]; }
      L -= d;
    }
    return [P[0], P[1]];
  }

  /* ------------------------------------------------------------------ */
  /* Flows layer (z 63)                                                 */
  /* ------------------------------------------------------------------ */
  const widthPx = (w, hp) => {
    const z = hp < 10 ? 0.55 + 0.045 * hp : clamp(0.95 + (hp - 10) * 0.02, 0.95, 1.6);
    return clamp((0.55 + 0.75 * Math.sqrt(w)) * z, 0.6, hp < 10 ? 3.2 : 7);
  };
  /** v8 polish (perf): all chains of one zoom bucket and toggle state merged into one Path2D per stroke style
   *  (casing / lane colour, width step, dash), so a frame issues a few dozen strokes instead of ~2,000. Heavier chains
   *  still end up on top inside each style; lanes are drawn over all casings. */
  function flowBatches(hp, bucket, amph, fine, minW, vb) {
    // Empire zoom: one cached batch of the whole network (short in px). Closer: rebuilt per frame from the chains on
    // screen only, since dashing / stroking off-screen length costs time proportional to that length.
    const global = hp < 6;
    const key = `${bucket}|${amph}|${fine}|${minW}|${hp < 6}|${hp < 8}|${hp < 10}`;
    if (global && S.batchKey === key) return S.batch;
    const kw = Math.pow(2, bucket / 4);                  // nominal px per world unit of this bucket
    const groups = new Map(), drawn = [];
    const add = (gk, meta, path) => { let g = groups.get(gk); if (!g) groups.set(gk, (g = { ...meta, path: new Path2D() })); g.path.addPath(path); };
    for (const ch of S.order) {
      if (ch.fine ? !fine : !amph) continue;
      if (!global && !hits(ch.bb, vb)) continue;
      const comms = ch.comms.filter(cm => (cm === 'fine' ? fine : amph));
      if (!comms.length) continue;
      const tot = comms.reduce((s2, cm) => s2 + ch.w[cm], 0);
      if (tot < minW) continue;
      const lanes = comms.map(cm => ({ cm, w: widthPx(ch.w[cm], hp) }));
      const full = lanes.reduce((s2, l) => s2 + l.w, 0) + (lanes.length - 1) * 0.6;
      const dashT = ch.m >= 2 ? 'm' : ch.later ? 'l' : '';
      const alpha = ch.later ? 0.45 : hp < 6 ? 0.85 : 0.95;
      const cw = Math.round((full + (hp < 8 ? 1.4 : 2.4)) * 4) / 4;
      add(`c|${ch.m === 1}|${alpha}|${cw}`, { pass: 0, alpha: alpha * (ch.m === 1 ? 0.5 : 0.6), w: cw, color: ch.m === 1 ? 'rgba(18,40,58,1)' : 'rgba(22,14,10,1)', dash: '' }, chainPath(ch, 0, bucket));
      let o = -full / 2;
      for (const l of lanes) {
        const off = (o + l.w / 2) / kw; o += l.w + 0.6;
        const lw = Math.round(l.w * 4) / 4, color = ch.later ? '#9a8f80' : D.commodities[l.cm].color;
        add(`l|${color}|${alpha}|${lw}|${dashT}`, { pass: 1, alpha, w: lw, color, dash: dashT }, chainPath(ch, Math.round(off * 10) / 10, bucket));
      }
      drawn.push(ch);
    }
    const out = { list: [...groups.values()].sort((x, y) => x.pass - y.pass || x.w - y.w), drawn };
    if (global) { S.batchKey = key; S.batch = out; }
    return out;
  }
  function drawFlows(c, view) {
    if (!D) return;
    const amph = isOn('trade_flows'), fine = isOn('trade_fineware');
    if (!amph && !fine) return;
    const hp = view.hexPx, A = affine(view);
    const minW = hp < 4 ? 3 : hp < 6 ? 2 : hp < 9 ? 1 : 0;   // level of detail: only the trunks at Empire zoom
    const bucket = Math.round(Math.log2(A.k) * 4);
    const kw = A.k;                                      // px per world unit
    const B = flowBatches(hp, bucket, amph, fine, minW, visibleBox(view, A));
    c.save();
    c.setTransform(c.getTransform().multiply(new DOMMatrix([A.k, 0, 0, A.ky, A.tx, A.ty])));
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const g of B.list) {
      c.globalAlpha = g.alpha; c.lineWidth = g.w / kw; c.strokeStyle = g.color;
      c.setLineDash(g.dash === 'm' ? [5 / kw, 3.5 / kw] : g.dash === 'l' ? [4 / kw, 4 / kw] : []);
      c.stroke(g.path);
    }
    c.restore();
    c.globalAlpha = 1; c.setLineDash([]);
    const vb = visibleBox(view, A), drawn = B.drawn.filter(ch => hits(ch.bb, vb));
    // hover targets along the chains (screen), only where the chain is long enough on screen
    if (hp >= 4) {
      let nh = 0;
      for (let k = drawn.length - 1; k >= 0 && nh < 500; k--) {
        const ch = drawn[k], Lpx = ch.len * kw;
        if (Lpx < 18) continue;
        const nSteps = clamp(Math.floor(Lpx / 90), 1, 6);
        for (let s = 0; s < nSteps; s++) {
          const [wx, wy] = pointAt(ch, (s + 0.5) / nSteps), [x, y] = view.toScreen(wx, wy);
          if (x < -10 || y < -10 || x > view.width + 10 || y > view.height + 10) continue;
          view.addHit({ x, y, r: 7, kind: 'trade-route', id: `ft-ch-${ch.i}`, obj: ch, tip: () => chainTip(ch) }); nh++;
        }
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Nodes layer (z 67): producers (amphora badges) and consumers        */
  /* ------------------------------------------------------------------ */
  function amphora(c, x, y, s, col, ghost = false) {
    // a small Civ-style amphora glyph: body, neck, two handles, foot
    c.save(); c.translate(x, y);
    c.beginPath();
    c.moveTo(-0.16 * s, -0.62 * s); c.lineTo(0.16 * s, -0.62 * s);
    c.lineTo(0.14 * s, -0.42 * s);
    c.bezierCurveTo(0.52 * s, -0.36 * s, 0.5 * s, 0.18 * s, 0.1 * s, 0.56 * s);
    c.lineTo(0, 0.78 * s); c.lineTo(-0.1 * s, 0.56 * s);
    c.bezierCurveTo(-0.5 * s, 0.18 * s, -0.52 * s, -0.36 * s, -0.14 * s, -0.42 * s);
    c.closePath();
    c.fillStyle = ghost ? 'rgba(150,140,125,.6)' : col; c.fill();
    c.lineWidth = Math.max(1, s * 0.09); c.strokeStyle = 'rgba(25,16,10,.95)'; c.stroke();
    c.beginPath(); c.moveTo(-0.15 * s, -0.55 * s); c.quadraticCurveTo(-0.42 * s, -0.55 * s, -0.3 * s, -0.25 * s);
    c.moveTo(0.15 * s, -0.55 * s); c.quadraticCurveTo(0.42 * s, -0.55 * s, 0.3 * s, -0.25 * s); c.stroke();
    c.restore();
  }
  function plate(c, x, y, r) {
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = 'rgba(46,26,58,.92)'; c.fill();                       // purple plate
    c.lineWidth = Math.max(1.2, r * 0.16); c.strokeStyle = '#c9a25a'; c.stroke(); // bronze ring
  }
  function drawNodes(c, view) {
    if (!D) return;
    const amph = isOn('trade_flows'), fine = isOn('trade_fineware');
    if (!amph && !fine) return;
    const hp = view.hexPx, W = view.width, H = view.height;
    const inV = (x, y, m = 30) => x > -m && y > -m && x < W + m && y < H + m;
    // consumers
    if (hp >= 5) {
      // v8 polish (perf): commodity pies batched into one path per colour + one outline path
      const pie = new Map(), ring = new Path2D(), labels = [];
      for (const d of Object.values(D.dests)) {
        const fl = (S.flowsByDest.get(d.key) || []).filter(f => (f.c === 'fine' ? fine : amph));
        if (!fl.length) continue;
        const [x, y] = view.toScreen(d.W[0], d.W[1]); if (!inV(x, y)) continue;
        const comms = ORDER.filter(cm => fl.some(f => f.c === cm));
        const r = d.key === 'rome' ? clamp(hp * 0.35, 6, 13) : clamp(1.6 + hp * 0.1, 2.4, 6);
        // commodity pie
        let a0 = -Math.PI / 2; const step = (Math.PI * 2) / comms.length;
        for (const cm of comms) { let p = pie.get(cm); if (!p) pie.set(cm, (p = new Path2D())); p.moveTo(x, y); p.arc(x, y, r, a0, a0 + step); p.closePath(); a0 += step; }
        ring.moveTo(x + r, y); ring.arc(x, y, r, 0, Math.PI * 2);
        view.addHit({ x, y, r: Math.max(7, r + 2), kind: 'trade-dest', id: `ft-d-${d.key}`, obj: d, tip: () => destTip(d) });
        if (hp >= 30 || (d.key === 'rome' && hp >= 8)) labels.push(() => {
          const s = d.key === 'rome' ? 'Imports of Rome' : d.name;
          c.font = `600 ${hp >= 30 ? 11 : 10}px Inter, system-ui, sans-serif`; c.textAlign = 'left'; c.textBaseline = 'middle';
          const tw = c.measureText(s).width, b = { x: x + r + 3, y: y - 7, w: tw + 6, h: 14 };
          if (!view.collides(b)) { view.reserve(b); c.lineWidth = 3; c.strokeStyle = 'rgba(14,10,8,.85)'; c.strokeText(s, x + r + 5, y); c.fillStyle = '#f2e6c9'; c.fillText(s, x + r + 5, y); }
        });
      }
      for (const [cm, p] of pie) { c.fillStyle = D.commodities[cm].color; c.fill(p); }
      c.lineWidth = 1.2; c.strokeStyle = 'rgba(20,12,8,.9)'; c.stroke(ring);
      for (const fn of labels) fn();
    }
    // producers
    for (const p of Object.values(D.producers)) {
      if (p.fine ? !fine : !amph) continue;
      const [x, y] = view.toScreen(p.W[0], p.W[1]); if (!inV(x, y)) continue;
      const fl = S.flowsByProd.get(p.key) || [];
      if (hp < 4 && fl.length < 3) continue;
      const allGhost = fl.every(f => f.later);
      const r = clamp(3 + hp * 0.38, 5, 14);
      plate(c, x, y, r);
      const main = ORDER.find(cm => p.comm.includes(cm)) || 'oil';
      amphora(c, x, y + r * 0.05, r * 1.05, D.commodities[main].color, allGhost);
      // commodity ticks round the plate
      p.comm.forEach((cm, k) => { const a = -Math.PI / 2 + (k - (p.comm.length - 1) / 2) * 0.55; c.beginPath(); c.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, Math.max(1.8, r * 0.2), 0, Math.PI * 2); c.fillStyle = D.commodities[cm].color; c.fill(); c.lineWidth = 1; c.strokeStyle = '#1a120c'; c.stroke(); });
      view.addHit({ x, y, r: r + 3, kind: 'trade-producer', id: `ft-p-${p.key}`, obj: p, tip: () => prodTip(p) });
      if (hp >= 4.5) {
        const s = p.name.replace(/ \(.*\)$/, '');
        const fs = hp >= 12 ? 12 : 10.5;
        c.font = `600 ${fs}px Cinzel, Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'top';
        const tw = c.measureText(s).width, b = { x: x - tw / 2 - 3, y: y + r + 2, w: tw + 6, h: fs + 4 };
        if (!view.collides(b)) { view.reserve(b); c.lineWidth = 3; c.strokeStyle = 'rgba(20,12,24,.9)'; c.strokeText(s, x, y + r + 3); c.fillStyle = '#e9d29a'; c.fillText(s, x, y + r + 3); }
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Wrecks layer (z 65): sunken cargoes                                */
  /* ------------------------------------------------------------------ */
  const WRECK_COL = { oil: 'oil', wine: 'wine', garum: 'garum', other: 'other', fine: 'fine' };
  function drawWrecks(c, view) {
    if (!D || !isOn('trade_wrecks')) return;
    const hp = view.hexPx; if (hp < 3) return;
    const W = view.width, H = view.height;
    const s = clamp(2 + hp * 0.22, 3, 9);
    const dots = hp < 16 ? new Map() : null;   // v8 polish (perf): dots batched per colour / alpha below hexPx 16 (hull glyphs above)
    for (const w of D.wrecks) {
      const [x, y] = view.toScreen(w.W[0], w.W[1]);
      if (x < -12 || y < -12 || x > W + 12 || y > H + 12) continue;
      const t = w.tags.find(k => WRECK_COL[k]);
      const col = t ? D.commodities[t].color : w.tags.includes('stone') ? '#cfc6b4' : w.tags.includes('metal') ? '#8d9aa3' : '#a68a64';
      c.globalAlpha = w.broad ? 0.6 : 1;
      if (dots) {
        const gk = col + (w.broad ? '|b' : ''); let g = dots.get(gk); if (!g) dots.set(gk, (g = { col, a: w.broad ? 0.6 : 1, p: new Path2D() }));
        g.p.moveTo(x + s * 0.55, y); g.p.arc(x, y, s * 0.55, 0, Math.PI * 2);
      } else {
        // sunken hull (dark, tilted) + a tipped amphora of the cargo colour + bubbles
        c.save(); c.translate(x, y); c.rotate(-0.35);
        c.beginPath(); c.moveTo(-s, -s * 0.1); c.quadraticCurveTo(0, s * 0.75, s, -s * 0.1); c.lineTo(s * 0.7, -s * 0.1); c.quadraticCurveTo(0, s * 0.4, -s * 0.7, -s * 0.1); c.closePath();
        c.fillStyle = 'rgba(30,24,20,.9)'; c.fill(); c.lineWidth = 1; c.strokeStyle = 'rgba(160,200,215,.55)'; c.stroke();
        c.restore();
        c.save(); c.translate(x + s * 0.1, y - s * 0.25); c.rotate(1.1); amphora(c, 0, 0, s * 0.9, col); c.restore();
        c.beginPath(); c.arc(x - s * 0.55, y - s * 0.95, s * 0.14, 0, Math.PI * 2); c.arc(x - s * 0.35, y - s * 1.3, s * 0.1, 0, Math.PI * 2);
        c.fillStyle = 'rgba(200,235,245,.55)'; c.fill();
      }
      c.globalAlpha = 1;
      view.addHit({ x, y, r: Math.max(6, s), kind: 'trade-wreck', id: `ft-w-${w.id}`, obj: w, tip: () => wreckTip(w) });
    }
    if (dots) {
      c.lineWidth = 1; c.strokeStyle = 'rgba(8,20,30,.9)';
      for (const g of dots.values()) { c.globalAlpha = g.a; c.fillStyle = g.col; c.fill(g.p); c.stroke(g.p); }
      c.globalAlpha = 1;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Tooltips                                                           */
  /* ------------------------------------------------------------------ */
  const sw = cm => `<span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${D.commodities[cm].color};margin-right:4px;vertical-align:baseline;border:1px solid rgba(0,0,0,.4)"></span>`;
  const comLabel = cm => `${sw(cm)}${esc(D.commodities[cm].label)}`;
  const pName = k => D.producers[k]?.name || k;
  const dName = k => D.dests[k]?.name || k;
  function flowLine(f, { from = true } = {}) {
    const lead = from ? esc(pName(f.p)) : esc(dName(f.d));
    let q = '';
    if (f.ev === 'raad') q = `${(f.share * 100).toFixed(f.share < 0.01 ? 1 : 0)}% of the assemblage (${f.n} ${f.n > 1 ? 'items' : 'item'})`;
    else if (f.ev === 'epnet_rod') q = `${f.n} stamped Dressel 20`;
    else if (f.ev === 'samian_research') q = `${f.n} stamped vessels`;
    else q = f.later ? 'type dated only to the 2nd century: may postdate 117' : 'type-level link';
    return `<div class="tt__row">${sw(f.c)}<b>${lead}</b> — ${esc(q)} ${badge(f.later ? 'modeled' : f.st, SRC_OF_EV[f.ev], f.later ? 'Later? (dating uncertain)' : EV_LABEL[f.ev])}<br><span class="tt__muted">${esc(f.types.slice(0, 4).join(', '))}${f.types.length > 4 ? '…' : ''} · ${esc(yrs(f.y))} · ${esc(D.source_labels[SRC_OF_EV[f.ev]] || f.ev)} · ${esc(f.lic)}</span></div>`;
  }
  function destTip(d) {
    const fl = (S.flowsByDest.get(d.key) || []).filter(f => (f.c === 'fine' ? isOn('trade_fineware') : isOn('trade_flows')));
    fl.sort((a, b) => ORDER.indexOf(a.c) - ORDER.indexOf(b.c) || b.cls - a.cls);
    let s = `<div class="tt__title">${esc(d.name)}</div><div class="tt__sub">Consumer site · imports around AD 117 ${badge('modeled', d.src, 'Flows modeled from find distributions')}</div>`;
    if (d.raad) s += `<div class="tt__row tt__muted">RAAD: ${esc(d.raad.assemblages.join(', '))} · ${d.raad.total} items in total · site occupied ${esc(yrs(d.raad.site_years))}</div>`;
    if (d.testaccio_n) s += `<div class="tt__row tt__muted">Monte Testaccio: ${d.testaccio_n.toLocaleString('en')} stamped Dressel 20 from ${d.testaccio_kilns} Baetican kilns (EPNet aggregate; deposits span Augustus to the 3rd century, not specific to 117)</div>`;
    for (const f of fl.slice(0, 7)) s += flowLine(f);
    if (fl.length > 7) s += `<div class="tt__row tt__muted">+ ${fl.length - 7} more flows (${[...new Set(fl.slice(7).map(f => pName(f.p).replace(/ \(.*\)$/, '')))].slice(0, 6).map(esc).join(', ')}…)</div>`;
    return s;
  }
  function prodTip(p) {
    const fl = S.flowsByProd.get(p.key) || [];
    const byC = new Map(); for (const f of fl) { if (!byC.has(f.c)) byC.set(f.c, []); byC.get(f.c).push(f); }
    let s = `<div class="tt__title">${esc(p.name)}</div><div class="tt__sub">Production region ${badge(p.st, p.src, 'Point placed in an attested production area')}</div>`;
    for (const [cm, l] of byC) {
      const types = [...new Set(l.flatMap(f => f.types))].slice(0, 5);
      const y0 = Math.min(...l.map(f => f.y[0])), y1 = Math.max(...l.map(f => f.y[1]));
      s += `<div class="tt__row">${comLabel(cm)} → <b>${l.length}</b> consumer${l.length > 1 ? 's' : ''}${l.some(f => f.later) ? ' <span class="tt__muted">(incl. later?)</span>' : ''}<br><span class="tt__muted">${esc(types.join(', '))} · types made ${esc(yrs([y0, y1]))}</span></div>`;
    }
    const top = [...fl].filter(f => !f.later).sort((a, b) => b.cls - a.cls || (b.n || 0) - (a.n || 0)).map(f => dName(f.d)).filter((n, k, arr) => arr.indexOf(n) === k).slice(0, 4).map(esc); // v8 polish: one entry per destination
    if (top.length) s += `<div class="tt__row"><span class="tt__muted">Main consumers:</span> ${top.join(', ')}</div>`;
    s += `<div class="tt__row tt__muted">${esc(p.basis)} · ${esc(p.lic)}</div>`;
    return s;
  }
  function chainTip(ch) {
    const fl = ch.flows.map(i => D.flows[i]).filter(f => (f.c === 'fine' ? isOn('trade_fineware') : isOn('trade_flows')));
    const dests = new Set(fl.map(f => f.d));
    let s = `<div class="tt__title">${esc(pName(ch.p))} → ${dests.size} destination${dests.size > 1 ? 's' : ''}</div><div class="tt__sub">Trade route leg ${esc(MODE_LABEL[ch.m])} ${badge('modeled', ['itinere_live', 'feat_trade'], 'Least-cost route model (sea < river < road)')}</div>`;
    for (const cm of ch.comms) {
      const l = fl.filter(f => f.c === cm); if (!l.length) continue;
      const types = [...new Set(l.flatMap(f => f.types))].slice(0, 4);
      s += `<div class="tt__row">${comLabel(cm)} · ${l.length} flow${l.length > 1 ? 's' : ''} <span class="tt__muted">(${esc(types.join(', '))})</span></div>`;
    }
    const names = [...dests].slice(0, 6).map(k => esc(dName(k)));
    s += `<div class="tt__row"><span class="tt__muted">To:</span> ${names.join(', ')}${dests.size > 6 ? '…' : ''}</div>`;
    if (ch.later) s += `<div class="tt__row tt__muted">Ghost route: the amphora types are dated only to the 2nd century and may postdate AD 117.</div>`;
    s += `<div class="tt__row tt__muted">Route modeled on Itiner-e rivers and roads (CC BY 4.0) and an ETOPO sea mask; sea legs avoid land.</div>`;
    return s;
  }
  function wreckTip(w) {
    let s = `<div class="tt__title">${esc(w.n)}</div><div class="tt__sub">Shipwreck · ${esc(yrs(w.y))}${w.q ? ` (${esc(w.q)})` : ''} ${badge(w.st, w.src, w.st !== 'attested' ? 'Status for AD 117: the wreck is attested, but its date range is wider than 117 ± 25 years' : 'Date range includes AD 117')}</div>`;
    if (w.cargo) s += `<div class="tt__row"><b>Cargo:</b> ${esc(w.cargo)}</div>`;
    const tags = w.tags.filter(t => D.commodities[t]);
    if (tags.length) s += `<div class="tt__row">${tags.map(comLabel).join(' · ')}</div>`;
    if (w.ton) s += `<div class="tt__row tt__muted">Estimated tonnage: ${esc(w.ton)}</div>`;
    if (w.route) s += `<div class="tt__row tt__muted">Within 30 km of a modeled route from ${esc(pName(w.route))}</div>`;
    if (w.broad) s += `<div class="tt__row tt__muted">Dated only broadly (over 150 years): its presence in 117 is uncertain.</div>`;
    s += `<div class="tt__row tt__muted">${esc(D.source_labels[w.src] || w.src)}${w.parker ? ` · Parker ${esc(w.parker)}` : ''} · ${esc(D.licences[w.src] || '')}</div>`;
    return s;
  }

  /* ------------------------------------------------------------------ */
  /* Layers + public helpers                                            */
  /* ------------------------------------------------------------------ */
  const perf = { flows: [], wrecks: [], nodes: [] };   // last 120 draw times (ms) per layer, for QA
  const timed = (fn, arr) => (c, v) => { const t = performance.now(); fn(c, v); arr.push(performance.now() - t); if (arr.length > 120) arr.shift(); };
  map.addLayer({ id: 'ft-flows', z: 63, draw: timed(drawFlows, perf.flows) });
  map.addLayer({ id: 'ft-wrecks', z: 65, draw: timed(drawWrecks, perf.wrecks) });
  map.addLayer({ id: 'ft-nodes', z: 67, draw: timed(drawNodes, perf.nodes) });
  RC.on?.('features:change', () => map.render?.());

  function cityIndex() {
    if (S.cityIdx || !D) return S.cityIdx;
    S.cityIdx = { dest: new Map(), prod: new Map() };
    for (const d of Object.values(D.dests)) if (d.city) S.cityIdx.dest.set(d.city, d);
    for (const p of Object.values(D.producers)) if (p.city) S.cityIdx.prod.set(p.city, p);
    return S.cityIdx;
  }
  RC.feat_trade = {
    FEAT, ready, perf, get data() { return D; },
    tips: { dest: destTip, producer: prodTip, chain: chainTip, wreck: wreckTip },
    /** HTML block for the City View (imports / exports around 117) or null. */
    cityInfo(cityId) {
      const I = cityIndex(); if (!I) return null;
      const d = I.dest.get(cityId), p = I.prod.get(cityId);
      if (!d && !p) return null;
      let s = '';
      if (d) {
        const fl = (S.flowsByDest.get(d.key) || []).filter(f => !f.later);
        const byC = ORDER.map(cm => [cm, fl.filter(f => f.c === cm)]).filter(([, l]) => l.length);
        s += `<div class="tt__row"><b>Imports around AD 117</b> ${badge('modeled', d.src, 'Modeled from find distributions')}</div>`;
        for (const [cm, l] of byC) s += `<div class="tt__row">${comLabel(cm)}: ${[...new Set(l.map(f => pName(f.p).replace(/ \(.*\)$/, '')))].map(esc).join(', ')}</div>`;
      }
      if (p) s += `<div class="tt__row"><b>Exports:</b> ${p.comm.map(comLabel).join(' · ')} <span class="tt__muted">(${esc(p.name)})</span></div>`;
      return s;
    },
    /** Producer / destination / wreck records near a hex (hex id "q_r"), as HTML, or null. */
    hexInfo(hexId) {
      if (!D || !RC.data?.hexes) return null;
      const H = RC.data.hexes, i = (H._idx ||= new Map(H.cols.q.map((q, k) => [`${q}_${H.cols.r[k]}`, k]))).get(hexId);
      if (i === undefined) return null;
      const R = H.grid.R_m, q = H.cols.q[i], r = H.cols.r[i], x = R * Math.sqrt(3) * (q + r / 2), y = R * 1.5 * r;
      const near = (W, m = 14000) => Math.hypot(W[0] - x, W[1] - y) < m;
      const ws = D.wrecks.filter(w => near(w.W));
      if (!ws.length) return null;
      return ws.slice(0, 3).map(w => `<div class="tt__row">Wreck <b>${esc(w.n)}</b> (${esc(yrs(w.y))})${w.cargo ? `: ${esc(w.cargo.slice(0, 80))}` : ''}</div>`).join('');
    },
  };
}
