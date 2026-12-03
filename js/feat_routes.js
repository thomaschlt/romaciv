// ROMACIV — feature package "routes": water transport and the annona (grain supply of Rome).
// Toggles: routes_rivers (navigable rivers + heads of navigation), routes_sea (modelled sea lanes),
// routes_annona (grain / oil convoys to Rome), routes_horrea (horrea outside Rome, Granary icon).
// Data: data/feat/routes.json (pipeline/build_feat_routes.py). Docs: data/feat/routes.API.md.
// Layers: feat-routes-sea (z 28), feat-routes-rivers (z 34), feat-routes-horrea (z 53), feat-routes-annona (z 63).
// Lines are cached as world-space Path2D per spatial cell (two levels of detail), culled by cell bbox.
import { project } from './map.js';
import { esc, badgeHTML, clamp } from './util.js';

export const FEAT = [
  { key: 'routes_rivers', label: 'Navigable rivers', group: 'Roman world', def: true,
    tip: 'Rivers used as transport routes (Itiner-e, CC BY 4.0) and their heads of navigation. River freight cost about 5 to 10 times sea freight, road about 50 times (ORBIS, modelled).' },
  { key: 'routes_sea', label: 'Sea lanes', group: 'Roman world', def: false,
    tip: 'Modelled sailing routes between Mediterranean and Black Sea harbours (Itiner-e least-cost sea lanes), with July and January sailing days. Shown from region zoom.' },
  { key: 'routes_annona', label: 'Grain supply (annona)', group: 'Roman world', def: true,
    tip: 'Convoy routes feeding Rome: Egyptian grain to Puteoli and Portus, African grain to Ostia, Sicily, Sardinia and Baetican oil. Routes schematic (modelled), supply links attested in Josephus, Tacitus and Acts.' },
  { key: 'routes_horrea', label: 'Horrea (granaries)', group: 'Roman world', def: true,
    tip: 'Public warehouses and places named after their horrea outside Rome (Wikidata, Pleiades). Later buildings shown as ghosts.' },
];

const URL = 'data/feat/routes.json';
const CELL = 300000; // m, spatial cell for path caching / culling
const TAU = Math.PI * 2;
const COL = {
  river: '#a9e4ef', riverCase: 'rgba(10,26,38,.62)',
  sea: 'rgba(239,226,192,.78)', seaCase: 'rgba(14,22,34,.45)',
  gold: '#f0c36a', goldHi: '#ffe7a6', goldCase: 'rgba(30,16,6,.78)', oil: '#c9d77a',
  bronze: '#c9974a', parch: '#efe2c0', ink: '#2a1a10', purple: '#5b1f4a',
};
const SRC_LABEL = {
  itinere_live: 'Itiner-e (Brughmans et al. 2024), CC BY 4.0',
  orbis: 'ORBIS v2 (Scheidel & Meeks), CC BY 3.0',
  annona_texts: 'Perseus Digital Library texts; public-domain translations',
  rostovtzeff: 'Rostovtzeff 1926, public domain',
  epnet_rod: 'EPNet (aggregate count only; no licence stated)',
  pleiades: 'Pleiades, CC BY 3.0',
  wikidata_horrea: 'Wikidata, CC0',
  kjv_bible: 'King James Version (1611), public domain',
};

export function init(RC) {
  const map = RC.map; if (!map?.addLayer) { console.warn('[feat_routes] no map'); return; }
  const isOn = k => (RC.features?.isOn?.(k) ?? FEAT.find(f => f.key === k).def);
  let D = null, G = null;
  injectCSS();
  fetch(URL).then(r => { if (!r.ok) throw new Error(`${URL}: HTTP ${r.status}`); return r.json(); })
    .then(j => { D = j; RC.data['feat/routes'] = j; build(); map.render?.(); })
    .catch(e => console.warn('[feat_routes]', e));

  /* ---------------- geometry (world coords, built once) ---------------- */
  function toWorld(flat) {
    const n = flat.length / 2, xy = new Float64Array(flat.length);
    for (let k = 0; k < n; k++) { const [x, y] = project(flat[2 * k], flat[2 * k + 1]); xy[2 * k] = x; xy[2 * k + 1] = y; }
    return xy;
  }
  const bboxOf = xy => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let k = 0; k < xy.length; k += 2) { const x = xy[k], y = xy[k + 1]; if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } return [a, b, c, d]; };
  function addTo(p, xy, minStep) {
    p.moveTo(xy[0], xy[1]);
    let lx = xy[0], ly = xy[1];
    const n = xy.length / 2;
    for (let k = 1; k < n; k++) {
      const x = xy[2 * k], y = xy[2 * k + 1];
      if (k < n - 1 && minStep && Math.abs(x - lx) + Math.abs(y - ly) < minStep) continue;
      p.lineTo(x, y); lx = x; ly = y;
    }
  }
  /** Groups features into spatial cells; each cell holds a fine and a coarse Path2D plus its bbox. */
  function cells(items) {
    const m = new Map();
    for (const it of items) {
      const cx = Math.floor((it.bb[0] + it.bb[2]) / 2 / CELL), cy = Math.floor((it.bb[1] + it.bb[3]) / 2 / CELL), key = cx + ',' + cy;
      let c = m.get(key); if (!c) m.set(key, c = { items: [], bb: [Infinity, Infinity, -Infinity, -Infinity] });
      c.items.push(it); c.bb[0] = Math.min(c.bb[0], it.bb[0]); c.bb[1] = Math.min(c.bb[1], it.bb[1]); c.bb[2] = Math.max(c.bb[2], it.bb[2]); c.bb[3] = Math.max(c.bb[3], it.bb[3]);
    }
    for (const c of m.values()) {
      c.fine = new Path2D(); c.coarse = new Path2D();
      for (const it of c.items) { addTo(c.fine, it.xy, 0); addTo(c.coarse, it.xy, 6000); }
    }
    return [...m.values()];
  }
  /** World sample points along a line every `step` metres (hit targets, boats, labels). */
  function samples(xy, step) {
    const out = []; let acc = step / 2;
    for (let k = 2; k < xy.length; k += 2) {
      const x0 = xy[k - 2], y0 = xy[k - 1], x1 = xy[k], y1 = xy[k + 1], L = Math.hypot(x1 - x0, y1 - y0);
      let t = acc;
      while (t <= L) { const f = t / L; out.push([x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, Math.atan2(y1 - y0, x1 - x0)]); t += step; }
      acc = t - L;
    }
    return out;
  }
  function lineLen(xy) { let t = 0; for (let k = 2; k < xy.length; k += 2) t += Math.hypot(xy[k] - xy[k - 2], xy[k + 1] - xy[k - 1]); return t; }
  function pointAt(xy, f) {
    const tot = lineLen(xy) * f; let t = 0;
    for (let k = 2; k < xy.length; k += 2) {
      const L = Math.hypot(xy[k] - xy[k - 2], xy[k + 1] - xy[k - 1]);
      if (t + L >= tot) { const g = (tot - t) / (L || 1); return [xy[k - 2] + (xy[k] - xy[k - 2]) * g, xy[k - 1] + (xy[k + 1] - xy[k - 1]) * g, Math.atan2(xy[k + 1] - xy[k - 1], xy[k] - xy[k - 2])]; }
      t += L;
    }
    return [xy[xy.length - 2], xy[xy.length - 1], 0];
  }
  function build() {
    if (G || !D) return G;
    const mk = list => list.map(f => { const xy = toWorld(f.c); return { f, xy, bb: bboxOf(xy) }; });
    const rivers = mk(D.rivers), sea = mk(D.sea), convoys = mk(D.convoys);
    for (const r of rivers) { r.hits = samples(r.xy, 12000); r.mid = pointAt(r.xy, 0.5); }
    for (const s of sea) { s.hits = samples(s.xy, 20000); s.mid = pointAt(s.xy, 0.5); s.len = lineLen(s.xy); }
    for (const v of convoys) {
      v.path = new Path2D(); addTo(v.path, v.xy, 0);
      v.hits = samples(v.xy, 15000);
      v.ships = [0.22, 0.5, 0.78].map(f => pointAt(v.xy, f));
      v.lab = pointAt(v.xy, v.f.id === 'alex_portus' ? 0.62 : v.f.id === 'alex_puteoli' ? 0.36 : 0.45);
    }
    const pts = list => list.map(o => { const [x, y] = project(o.lon, o.lat); return { o, x, y }; });
    G = {
      rivers, sea, convoys, riverCells: cells(rivers), seaCells: cells(sea),
      heads: pts(D.heads), horrea: pts(D.horrea), ports: pts(D.ports),
    };
    return G;
  }

  /* ---------------- view helpers ---------------- */
  function affine(view) {
    const o = view.toScreen(0, 0), ex = view.toScreen(1e5, 0), ey = view.toScreen(0, 1e5);
    const a = (ex[0] - o[0]) / 1e5, b = (ex[1] - o[1]) / 1e5, c = (ey[0] - o[0]) / 1e5, d = (ey[1] - o[1]) / 1e5;
    return { a, b, c, d, e: o[0], f: o[1], k: Math.hypot(a, b) };
  }
  function cellVisible(bb, A, view, m = 30) {
    const xs = [bb[0], bb[2]], ys = [bb[1], bb[3]];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const X of xs) for (const Y of ys) { const sx = A.a * X + A.c * Y + A.e, sy = A.b * X + A.d * Y + A.f; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
    return x1 > -m && x0 < view.width + m && y1 > -m && y0 < view.height + m;
  }
  const onScreen = (x, y, view, m = 20) => x > -m && y > -m && x < view.width + m && y < view.height + m;
  function strokeCells(c, A, view, list, coarse, styles) {
    c.save();
    c.transform(A.a, A.b, A.c, A.d, A.e, A.f);
    c.lineCap = 'round'; c.lineJoin = 'round';
    const vis = list.filter(cl => cellVisible(cl.bb, A, view));
    // v8 polish (perf): at coarse zoom with many cells on screen, one merged path per style instead of one per cell
    let paths = vis.map(cl => (coarse ? cl.coarse : cl.fine));
    if (coarse && vis.length > 4 && view.hexPx < 6) { // whole network is short in px here (dashing cost ∝ length)
      if (!list.allCoarse) { list.allCoarse = new Path2D(); for (const cl of list) list.allCoarse.addPath(cl.coarse); }
      paths = [list.allCoarse];
    }
    for (const s of styles) {
      c.lineWidth = s.w / A.k; c.strokeStyle = s.col; c.globalAlpha = s.alpha ?? 1;
      c.setLineDash(s.dash ? s.dash.map(v => v / A.k) : []);
      for (const p of paths) c.stroke(p);
    }
    c.restore();
    return vis;
  }

  /* ---------------- tooltips ---------------- */
  const costLine = () => {
    const k = D.meta.cost;
    return `<div class="tt__row fr-cost">Freight cost per kg-km: sea <b>1</b> · river <b>${k.river_down}</b> downstream, <b>${k.river_up}</b> upstream · road <b>${k.road}</b> ${badgeHTML('modeled', { full: false, sources: 'orbis', note: k.note })}</div>`;
  };
  const foot = (src, extra) => `<div class="tt__foot">Source: ${esc([].concat(src).map(s => SRC_LABEL[s] || s).join('; '))}${extra ? ' · ' + esc(extra) : ''}</div>`;
  const riverName = f => f.an && f.an !== f.n ? `${esc(f.an)} <span class="tt__latin">(${esc(f.n)})</span>` : esc(f.n);
  function riverTip(f) {
    let s = `<div class="tt__card fr-tt"><div class="tt__title">${riverName(f)}</div><div class="tt__sub">Navigable river${f.seg ? ' · ' + esc(f.seg) : ''} · ${f.km} km segment</div>`;
    s += `<div class="tt__row">${badgeHTML(f.st, { sources: f.src, note: `Itiner-e certainty: ${f.cert}` })} <span class="tt__muted">certainty ${esc(f.cert)} · ${esc(f.d)}</span></div>`;
    s += costLine();
    return s + foot(f.src, f.by ? 'digitised by ' + f.by : '') + '</div>';
  }
  const fmtD = v => v == null ? '–' : (v < 1 ? `${Math.round(v * 24)} h` : `${v.toFixed(1)} d`);
  function seaTip(f) {
    let s = `<div class="tt__card fr-tt"><div class="tt__title">${esc(f.a)} ↔ ${esc(f.b)}</div><div class="tt__sub">Sea lane (modelled) · ${f.km} km</div>`;
    s += `<div class="tt__row"><span class="tt__k">Sailing time, July:</span> ${fmtD(f.dj[0])} out, ${fmtD(f.dj[1])} back</div>`;
    s += `<div class="tt__row"><span class="tt__k">January:</span> ${fmtD(f.dn[0])} out, ${fmtD(f.dn[1])} back</div>`;
    s += `<div class="tt__row">${badgeHTML('modeled', { sources: f.src, note: 'Least-cost sailing model (wind, mobility coefficient); not an attested itinerary.' })} <span class="tt__muted">${esc(f.d)}</span></div>`;
    s += costLine();
    return s + foot(f.src, f.by) + '</div>';
  }
  function headTip(o) {
    let s = `<div class="tt__card fr-tt"><div class="tt__title">Head of navigation</div><div class="tt__sub">${o.an ? esc(o.an) + ' (' + esc(o.river) + ')' : esc(o.river)}${o.near ? ' · near ' + esc(o.near) : ''}</div>`;
    s += `<div class="tt__row">${badgeHTML(o.st, { sources: o.src })} <span class="tt__muted">${o.span} km of navigable river below this point</span></div>`;
    s += `<div class="tt__note">${esc(o.note)}</div>`;
    return s + foot(o.src, o.d) + '</div>';
  }
  function quoteHTML(id) {
    const q = D.quotes[id]; if (!q) return '';
    return `<div class="tt__quote"><div class="tt__qs">“${esc(q.t)}”</div><div class="tt__cite">${esc(q.a)}, ${esc(q.w)}</div></div>`;
  }
  function convoyTip(f, withQuotes = true) {
    let s = `<div class="tt__card fr-tt"><div class="tt__title">${esc(f.label)}</div><div class="tt__sub">${esc(f.product)}${f.share ? ' · ' + esc(f.share) : ''}</div>`;
    s += `<div class="tt__row"><span class="tt__k">Supply link:</span> ${badgeHTML(f.link_st, { sources: f.src.filter(x => x !== 'orbis').join(';') })} <span class="tt__k">route drawn:</span> ${badgeHTML(f.route_st, { note: 'Schematic sea route through waypoints chosen to stay at sea.' })}</div>`;
    if (f.orbis_days) s += `<div class="tt__row"><span class="tt__k">ORBIS (July, fastest sea and river path):</span> <b>${f.orbis_days} days</b>, ${f.orbis_km} km ${badgeHTML('modeled', { full: false, sources: 'orbis' })}</div>`;
    s += `<div class="tt__row tt__muted">${esc(f.d)}</div>`;
    if (withQuotes) s += f.q.slice(0, 2).map(quoteHTML).join('');
    s += `<div class="tt__note">${esc(f.note)}</div>`;
    return s + foot(f.src) + '</div>';
  }
  function horreumTip(o) {
    let s = `<div class="tt__card fr-tt"><div class="tt__title">${esc(o.name)}</div><div class="tt__sub">Granary · ${esc(o.kind)}</div>`;
    if (o.later) s += `<div class="tt__flag">LATER THAN AD 117 (shown as a ghost)</div>`;
    s += `<div class="tt__row"><span class="tt__k">Date:</span> ${esc(o.d)}</div>`;
    s += `<div class="tt__row">${badgeHTML(o.st, { sources: o.src })} <span class="tt__muted">${esc(o.lic)}</span></div>`;
    return s + foot(o.src, o.ref) + '</div>';
  }
  function portTip(o) {
    const cv = G.convoys.filter(v => v.f.from === o.o.name || v.f.to === o.o.name || (o.o.name === 'Carthage' && v.f.from === 'Carthago') || (o.o.name === 'Ostia' && v.f.to === 'Portus'));
    let s = `<div class="tt__card fr-tt"><div class="tt__title">${esc(o.o.name)}</div><div class="tt__sub">Annona · ${esc(o.o.role)}</div>`;
    s += `<div class="tt__row">${badgeHTML(o.o.st, { sources: o.o.src })} <span class="tt__muted">${esc(o.o.d)}</span></div>`;
    if (cv.length) s += `<div class="tt__row">${cv.map(v => esc(v.f.label)).join('<br>')}</div>`;
    return s + foot(o.o.src) + '</div>';
  }

  /* ---------------- icons ---------------- */
  function boat(c, x, y, ang, sz, gold) {
    c.save(); c.translate(x, y);
    let a = ang; if (Math.cos(a) < 0) { c.scale(-1, 1); a = Math.PI - a; }
    c.rotate(clamp(Math.atan2(Math.sin(a), Math.cos(a)), -0.5, 0.5) * 0.5);
    c.beginPath(); c.moveTo(-sz * 0.6, -sz * 0.05); c.lineTo(sz * 0.62, -sz * 0.05); c.quadraticCurveTo(sz * 0.4, sz * 0.32, -sz * 0.4, sz * 0.28); c.closePath();
    c.fillStyle = gold ? '#7a4a22' : '#4a3424'; c.fill(); c.lineWidth = 0.8; c.strokeStyle = 'rgba(10,8,6,.9)'; c.stroke();
    c.beginPath(); c.moveTo(0, -sz * 0.05); c.lineTo(0, -sz * 0.95); c.lineWidth = 0.9; c.stroke();
    c.beginPath(); c.moveTo(-sz * 0.38, -sz * 0.86); c.quadraticCurveTo(-sz * 0.05, -sz * 0.5, -sz * 0.38, -sz * 0.18); c.lineTo(sz * 0.38, -sz * 0.18); c.quadraticCurveTo(sz * 0.05, -sz * 0.5, sz * 0.38, -sz * 0.86); c.closePath();
    c.fillStyle = gold ? COL.goldHi : '#efe6d2'; c.fill(); c.lineWidth = 0.7; c.strokeStyle = 'rgba(40,28,18,.85)'; c.stroke();
    c.restore();
  }
  function barge(c, x, y, ang, sz) {
    c.save(); c.translate(x, y); c.rotate(Math.cos(ang) < 0 ? ang + Math.PI : ang);
    c.beginPath(); c.moveTo(-sz * 0.6, -sz * 0.12); c.lineTo(sz * 0.6, -sz * 0.12); c.lineTo(sz * 0.45, sz * 0.18); c.lineTo(-sz * 0.45, sz * 0.18); c.closePath();
    c.fillStyle = '#6b4a2a'; c.fill(); c.lineWidth = 0.8; c.strokeStyle = 'rgba(10,8,6,.9)'; c.stroke();
    c.fillStyle = '#d8c08a'; c.fillRect(-sz * 0.3, -sz * 0.34, sz * 0.6, sz * 0.22); c.strokeRect(-sz * 0.3, -sz * 0.34, sz * 0.6, sz * 0.22);
    c.restore();
  }
  /** Civ-VI-like Granary badge: bronze disc, parchment barn with a wheat ear. */
  function granary(c, x, y, r, ghost) {
    c.save(); c.globalAlpha = ghost ? 0.45 : 1;
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = ghost ? 'rgba(60,50,40,.7)' : COL.purple; c.fill();
    c.lineWidth = Math.max(1, r * 0.16); c.strokeStyle = ghost ? 'rgba(220,210,190,.8)' : COL.bronze; if (ghost) c.setLineDash([2, 2]); c.stroke(); c.setLineDash([]);
    const s = r * 0.62;
    c.beginPath(); c.moveTo(x - s, y + s * 0.75); c.lineTo(x - s, y - s * 0.1); c.lineTo(x, y - s * 0.8); c.lineTo(x + s, y - s * 0.1); c.lineTo(x + s, y + s * 0.75); c.closePath();
    c.fillStyle = COL.parch; c.fill();
    c.fillStyle = '#8a5a2b'; c.fillRect(x - s * 0.28, y + s * 0.12, s * 0.56, s * 0.63);
    c.beginPath(); c.moveTo(x - s * 1.12, y - s * 0.02); c.lineTo(x, y - s * 0.95); c.lineTo(x + s * 1.12, y - s * 0.02); c.lineWidth = Math.max(1, r * 0.13); c.strokeStyle = '#9b3b2a'; c.stroke();
    c.restore();
  }
  function headMark(c, x, y, sz) {
    c.beginPath(); c.arc(x, y, sz, 0, TAU); c.fillStyle = 'rgba(14,30,44,.85)'; c.fill(); c.lineWidth = 1.2; c.strokeStyle = COL.river; c.stroke();
    c.beginPath(); c.moveTo(x - sz * 0.55, y - sz * 0.35); c.lineTo(x + sz * 0.55, y - sz * 0.35); c.moveTo(x, y - sz * 0.35); c.lineTo(x, y + sz * 0.55); c.lineWidth = 1.4; c.strokeStyle = COL.parch; c.stroke();
  }
  function label(c, view, text, x, y, size, col, ang = 0) {
    c.save();
    c.font = `600 ${size}px Cinzel, Georgia, serif`;
    const w = c.measureText(text).width, box = { x: x - w / 2 - 3, y: y - size / 2 - 2, w: w + 6, h: size + 4 };
    if (view.collides(box)) { c.restore(); return false; }
    view.reserve(box);
    c.translate(x, y); if (ang) c.rotate(ang);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = 'rgba(12,8,6,.85)'; c.strokeText(text, 0, 0); c.fillStyle = col; c.fillText(text, 0, 0);
    c.restore(); return true;
  }
  const upright = a => { let r = a; if (r > Math.PI / 2) r -= Math.PI; if (r < -Math.PI / 2) r += Math.PI; return r; };

  /* ---------------- layers ---------------- */
  function hitsAlong(view, A, items, spacingPx, kind, tipFn, cap) {
    let n = 0;
    const step = (items === G.sea ? 20000 : items === G.rivers ? 12000 : 15000) * A.k;
    const stride = Math.max(1, Math.round(spacingPx / step)), rr = Math.max(6, Math.min(16, stride * step * 0.6));
    for (const it of items) {
      if (!it.hits) continue;
      const bb = it.bb;
      if (!cellVisible(bb, A, view, 10)) continue;
      for (let k = 0; k < it.hits.length; k += stride) {
        const p = it.hits[k], x = A.a * p[0] + A.c * p[1] + A.e, y = A.b * p[0] + A.d * p[1] + A.f;
        if (!onScreen(x, y, view, 0)) continue;
        view.addHit({ x, y, r: rr, kind, id: it.f.id, obj: it.f, tip: () => tipFn(it.f) });
        if (++n > cap) return;
      }
    }
  }
  function drawSea(c, view) {
    if (!isOn('routes_sea') || !build()) return;
    const A = affine(view), hp = view.hexPx;
    if (hp < 8) return; // v8 polish: the 1,154 modelled lanes are only legible at region zoom (Empire view stays readable)
    const w = clamp(hp / 10, 0.6, 1.6);
    strokeCells(c, A, view, G.seaCells, hp < 14, [
      { w: w + 1.6, col: COL.seaCase, alpha: hp < 6 ? 0.5 : 0.8 },
      { w, col: COL.sea, alpha: hp < 6 ? 0.55 : 0.9, dash: [5 * w + 2, 4 * w + 2] },
    ]);
    if (hp >= 6) hitsAlong(view, A, G.sea, 36, 'sea_lane', seaTip, 1500);
    if (hp >= 36) {
      const sz = clamp(hp / 3, 9, 15);
      for (const s of G.sea) {
        if (s.len * A.k < 220) continue;
        const [x, y] = [A.a * s.mid[0] + A.c * s.mid[1] + A.e, A.b * s.mid[0] + A.d * s.mid[1] + A.f];
        if (!onScreen(x, y, view)) continue;
        boat(c, x, y, Math.atan2(A.b * Math.cos(s.mid[2]) + A.d * Math.sin(s.mid[2]), A.a * Math.cos(s.mid[2]) + A.c * Math.sin(s.mid[2])), sz, false);
      }
    }
    if (hp >= 20) { // v8 polish: a single 'modelled' caption per screen (the tooltip carries the status of each lane)
      let n = 0;
      for (const s of G.sea) {
        if (s.len * A.k < 320) continue;
        const p = pointAt(s.xy, 0.3), x = A.a * p[0] + A.c * p[1] + A.e, y = A.b * p[0] + A.d * p[1] + A.f;
        if (!onScreen(x, y, view, -20)) continue;
        const ang = Math.atan2(A.b * Math.cos(p[2]) + A.d * Math.sin(p[2]), A.a * Math.cos(p[2]) + A.c * Math.sin(p[2]));
        if (label(c, view, 'sea lane · modelled', x, y - 7, 9, 'rgba(239,226,192,.85)', upright(ang)) && ++n >= 1) break;
      }
    }
  }
  function drawRivers(c, view) {
    if (!isOn('routes_rivers') || !build()) return;
    const A = affine(view), hp = view.hexPx;
    const w = clamp(hp / 7, 1.1, 3);
    strokeCells(c, A, view, G.riverCells, hp < 10, [
      { w: w + 2.2, col: COL.riverCase, alpha: 0.85 },
      { w, col: COL.river, dash: [6 * w, 3.5 * w] },
    ]);
    if (hp >= 5) hitsAlong(view, A, G.rivers, 30, 'river_route', riverTip, 1500);
    if (hp >= 24) {
      const sz = clamp(hp / 2.6, 9, 15);
      for (const r of G.rivers) {
        if (r.f.km < 12) continue;
        const x = A.a * r.mid[0] + A.c * r.mid[1] + A.e, y = A.b * r.mid[0] + A.d * r.mid[1] + A.f;
        if (!onScreen(x, y, view)) continue;
        barge(c, x, y, Math.atan2(A.b * Math.cos(r.mid[2]) + A.d * Math.sin(r.mid[2]), A.a * Math.cos(r.mid[2]) + A.c * Math.sin(r.mid[2])), sz);
      }
    }
    if (hp >= 5) {
      const sz = clamp(hp / 3, 3.5, 8);
      for (const h of G.heads) {
        const [x, y] = view.toScreen(h.x, h.y); if (!onScreen(x, y, view)) continue;
        headMark(c, x, y, sz);
        view.addHit({ x, y, r: sz + 4, kind: 'head_of_navigation', id: h.o.id, obj: h.o, tip: () => headTip(h.o) });
        if (hp >= 16) label(c, view, `Head of navigation · ${h.o.an || h.o.river}`, x, y + sz + 9, 9.5, COL.river);
      }
    }
  }
  function drawAnnona(c, view) {
    if (!isOn('routes_annona') || !build()) return;
    const A = affine(view), hp = view.hexPx, sc = clamp(hp / 8, 0.75, 1.7);
    c.save(); c.transform(A.a, A.b, A.c, A.d, A.e, A.f); c.lineCap = 'round'; c.lineJoin = 'round';
    for (const v of G.convoys) {
      if (!cellVisible(v.bb, A, view)) continue;
      const oil = v.f.id === 'baetica_oil', main = v.f.link_st === 'attested';
      c.setLineDash([]); c.lineWidth = (main ? 6 : 4.6) * sc / A.k; c.strokeStyle = COL.goldCase; c.stroke(v.path);
      c.lineWidth = (main ? 3.2 : 2.2) * sc / A.k; c.strokeStyle = oil ? COL.oil : COL.gold;
      if (!main) c.setLineDash([7 * sc / A.k, 4 * sc / A.k]);
      c.stroke(v.path);
      c.setLineDash([1.5 * sc / A.k, 9 * sc / A.k]); c.lineWidth = 1.1 * sc / A.k; c.strokeStyle = 'rgba(255,240,200,.85)'; c.stroke(v.path);
    }
    c.restore();
    for (const v of G.convoys) {
      if (!cellVisible(v.bb, A, view)) continue;
      for (const p of v.ships) {
        const x = A.a * p[0] + A.c * p[1] + A.e, y = A.b * p[0] + A.d * p[1] + A.f; if (!onScreen(x, y, view)) continue;
        const ang = Math.atan2(A.b * Math.cos(p[2]) + A.d * Math.sin(p[2]), A.a * Math.cos(p[2]) + A.c * Math.sin(p[2]));
        boat(c, x, y, ang, clamp(hp / 2.2, 6, 14), true);
        view.addHit({ x, y: y - 4, r: 9, kind: 'annona', id: v.f.id, obj: v.f, tip: () => convoyTip(v.f) });
      }
      if (hp >= 4.5) {
        const p = v.lab, x = A.a * p[0] + A.c * p[1] + A.e, y = A.b * p[0] + A.d * p[1] + A.f;
        if (onScreen(x, y, view, -10)) {
          const short = { alex_puteoli: 'Alexandria → Puteoli', alex_portus: 'Alexandria → Portus', carthage_ostia: 'Carthage → Ostia', sicily_ostia: 'Sicily → Ostia', sardinia_ostia: 'Sardinia → Ostia', baetica_oil: 'Baetican oil → Ostia' }[v.f.id];
          label(c, view, (hp >= 9 ? 'Annona · ' : '') + short, x, y + 12, Math.round(clamp(9 + hp / 6, 9.5, 13)), v.f.id === 'baetica_oil' ? '#e3ec9e' : COL.goldHi);
        }
      }
    }
    hitsAlong(view, A, G.convoys, 18, 'annona', f => convoyTip(f), 600);
    if (hp >= 5) for (const p of G.ports) {
      const [x, y] = view.toScreen(p.x, p.y); if (!onScreen(x, y, view)) continue;
      const r = clamp(hp / 2.4, 3, 7);
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.lineWidth = 2; c.strokeStyle = COL.gold; c.stroke();
      c.beginPath(); c.arc(x, y, r + 1.6, 0, TAU); c.lineWidth = 1; c.strokeStyle = COL.goldCase; c.stroke();
      view.addHit({ x, y, r: r + 4, kind: 'annona_port', id: p.o.id, obj: p.o, tip: () => portTip(p) });
    }
  }
  function drawHorrea(c, view) {
    if (!isOn('routes_horrea') || !build()) return;
    const hp = view.hexPx; if (hp < 4) return;
    const r = clamp(hp / 2.6, 4.5, 11);
    for (const h of G.horrea) {
      if (h.o.later && hp < 8) continue;
      const [x, y] = view.toScreen(h.x, h.y); if (!onScreen(x, y, view)) continue;
      granary(c, x, y, r, h.o.later);
      view.addHit({ x, y, r: r + 3, kind: 'horreum', id: h.o.id, obj: h.o, tip: () => horreumTip(h.o) });
      if (hp >= 30) label(c, view, h.o.name, x, y + r + 9, 10, h.o.later ? 'rgba(239,226,192,.6)' : COL.parch);
    }
  }
  const timed = (name, fn) => (c, v) => { const t = performance.now(); fn(c, v); perf[name] = performance.now() - t; };
  const perf = {};
  map.addLayer({ id: 'feat-routes-sea', z: 28, draw: timed('sea', drawSea) });
  map.addLayer({ id: 'feat-routes-rivers', z: 34, draw: timed('rivers', drawRivers) });
  map.addLayer({ id: 'feat-routes-horrea', z: 53, draw: timed('horrea', drawHorrea) });
  map.addLayer({ id: 'feat-routes-annona', z: 63, draw: timed('annona', drawAnnona) });

  /* ---------------- helpers for the City View / hex panels ---------------- */
  const near = (lon, lat, list, km) => list.filter(o => Math.hypot((o.lon - lon) * Math.cos(lat * Math.PI / 180), o.lat - lat) * 111 < km);
  function cityInfo(cityId) {
    if (!D) return null;
    const cc = RC.data?.cityById?.get?.(cityId) || (RC.data?.cities?.cities || []).find(x => x.id === cityId);
    if (!cc) return null;
    const parts = [];
    const ports = near(cc.lon, cc.lat, D.ports, 12);
    for (const p of ports) {
      const cv = D.convoys.filter(v => [v.from, v.to].includes(p.name) || (p.name === 'Carthage' && v.from === 'Carthago'));
      parts.push(`<div class="fr-ci"><b>Annona port</b> · ${esc(p.role)} ${badgeHTML(p.st, { full: false, sources: p.src })}${cv.length ? '<br><span class="tt__muted">' + cv.map(v => esc(v.label)).join('; ') + '</span>' : ''}</div>`);
    }
    for (const h of near(cc.lon, cc.lat, D.horrea, 10)) parts.push(`<div class="fr-ci"><b>Granary</b> · ${esc(h.name)} (${esc(h.d)}) ${badgeHTML(h.st, { full: false, sources: h.src })}${h.later ? ' <span class="tt__muted">later than 117</span>' : ''}</div>`);
    for (const h of near(cc.lon, cc.lat, D.heads, 15)) parts.push(`<div class="fr-ci"><b>Head of navigation</b> · ${esc(h.an || h.river)} ${badgeHTML(h.st, { full: false, sources: h.src })}</div>`);
    return parts.length ? `<div class="fr-cityinfo">${parts.join('')}</div>` : null;
  }
  RC.feat_routes = { FEAT, cityInfo, data: () => D, perf, convoyTip: id => { const v = D?.convoys.find(x => x.id === id); return v ? convoyTip(v) : null; } };
}

function injectCSS() {
  if (document.getElementById('feat-routes-css')) return;
  const st = document.createElement('style'); st.id = 'feat-routes-css';
  st.textContent = `
.fr-tt { max-width: 340px; }
.fr-tt .tt__qs { font-style: italic; }
.fr-cost { font-size: 11px; color: var(--ink-2, #d9ccb0); }
.fr-cityinfo { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.fr-ci { padding: 3px 6px; border-left: 3px solid #c9974a; background: rgba(91,31,74,.18); border-radius: 3px; }
`;
  document.head.appendChild(st);
}
