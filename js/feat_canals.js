// ROMACIV — feature package "canals": canals and fossae existing in AD 117 (data/feat/canals.json,
// built by pipeline/build_feat_canals.py). Two canvas layers:
//   feat-canals        z 46.5 channels (above the town art z 45 so a canal crossing a town stays visible, below cityfocus 47): stone-lined canal ribbons,
//                            lock marks from hexPx 30, dry cut (Nero at Corinth), tunnel (Fucinus), portage (Diolkos)
//   feat-canals-marks  z 52  "canal district" badges, Pleiades canal places, labels and hover hits (above POIs z 50)
// Toggles: 'canals' (on by default), 'canal_places' (Pleiades points, off by default).
// Amnis Traianus is already drawn as a river by water.js (hydro.json): only a badge is added here.
// The Portus basins and inter-basin channel are drawn by the Ostia set-piece: only the Fossa Traiana cut is drawn here.

import { project } from './map.js';

export const FEAT = [
  { key: 'canals', label: 'Canals and fossae', group: 'Roman world', def: true,
    tip: 'Canals, fossae, the Fucinus drainage tunnel, Nero’s unfinished Corinth cut and the Diolkos, as they stood in AD 117. Courses are hand-digitised schematic lines.' },
  { key: 'canal_places', label: 'Canal places (Pleiades)', group: 'Roman world', def: false,
    tip: 'Pleiades places of type “canal” whose dates cover AD 117 (Egypt, Latium, Po delta, Mesopotamia...). Many positions are rough Barrington-grid points.' },
];

const DEF = Object.fromEntries(FEAT.map(f => [f.key, f.def]));
const C = {
  water: '#5fa6d6', waterHi: 'rgba(200,232,250,.85)', bank: 'rgb(28,58,84)',
  stone: '#d9c9a0', stoneDark: '#7d6a48', lock: '#c9974a', lockDark: '#3d0f2c',
  dry: '#b8925a', dryDark: '#5a3f1e', tunnel: '#3a2a20', pave: '#a79c88', paveDark: '#4b4234',
  purple: '#6e1f4f', purpleDeep: '#3d0f2c', bronze: '#c9974a', bronze2: '#e2bb72', parch: '#f1e2bd',
};
const TAU = Math.PI * 2;

let RC = null, D = null, LINES = [], MARKS = [], POINTS = [];

const isOn = key => (RC?.features?.isOn?.(key) ?? DEF[key]);
const esc = s => (RC?.util?.esc ? RC.util.esc(s) : String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])));
const badge = (st, src) => (RC?.util?.badgeHTML ? RC.util.badgeHTML(st, { sources: src }) : `<span class="badge badge--${esc(st)}">${esc(st)}</span>`);

function prep(json) {
  D = json;
  const W = ll => project(ll[0], ll[1]);
  const bbox = pts => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; };
  LINES = (json.lines || []).map(f => {
    const segs = f.segments ? f.segments.map(s => ({ part: s.part, w: s.line.map(W) })) : [{ part: 'main', w: f.line.map(W) }];
    const all = segs.flatMap(s => s.w);
    // badge anchor: middle vertex of the longest polyline (world)
    let mid; { const pts = all; let L = 0; const acc = [0]; for (let k = 1; k < pts.length; k++) { L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); acc.push(L); }
      let k = 1; while (k < pts.length - 1 && acc[k] < L / 2) k++; const t = (L / 2 - acc[k - 1]) / Math.max(1e-9, acc[k] - acc[k - 1]);
      mid = [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t]; }
    return { f, segs, bb: bbox(all), mid };
  });
  MARKS = (json.markers || []).map(f => ({ f, w: W(f.ll) }));
  POINTS = (json.points || []).map(f => ({ f, w: W(f.ll) }));
}

/* ------------------------------------------------------------------ */
/* tooltips                                                            */
/* ------------------------------------------------------------------ */
const KIND = { canal: 'Canal', cut_unfinished: 'Unfinished canal cut', tunnel: 'Drainage tunnel', portage: 'Ship portage', marker: 'Canal', canal_place: 'Canal (Pleiades place)' };
function tip(f) {
  let s = `<div class="tt__card fc-tt"><div class="tt__lead">${esc(KIND[f.kind] || 'Canal')}${f.region ? ' · ' + esc(f.region) : ''}</div>`;
  s += `<div class="tt__title">${esc(f.name)}</div>`;
  if (f.name_en || f.built_label) s += `<div class="tt__sub">${esc([f.name_en, f.built_label].filter(Boolean).join(' · '))}</div>`;
  if (f.summary) s += `<div class="tt__row">${esc(f.summary)}</div>`;
  if (f.state_117) s += `<div class="tt__row"><b>In AD 117:</b> ${esc(f.state_117)}</div>`;
  if (f.length_km) s += `<div class="tt__row tt__muted">Drawn length ${f.length_km} km${f.length_planned_km ? ` dug, of ${f.length_planned_km} km planned` : ''}</div>`;
  if (f.dates) s += `<div class="tt__row tt__muted">Pleiades date envelope: ${esc(f.dates)}</div>`;
  if (f.quote) s += `<div class="tt__quote"><div class="tt__q">“${esc(f.quote)}”</div><div class="tt__cite">${esc(f.quote_src || '')}</div></div>`;
  s += f.ex ? `<div class="tt__row">${badge(f.ex, f.sources)} <span class="tt__muted">existence</span> &nbsp;${badge(f.status, f.sources, 'Dated only by the Pleiades period envelope')} <span class="tt__muted">date (in use in 117)</span>`
    : `<div class="tt__row">${badge(f.status, f.sources)} <span class="tt__muted">existence and date</span>`;
  if (f.geom_status) s += ` &nbsp;${badge(f.geom_status, f.sources)} <span class="tt__muted">${f.kind === 'canal_place' ? 'position' : 'course'}</span>`;
  s += '</div>';
  if (f.rough) s += '<div class="tt__note tt__note--warn">Rough position (Barrington Atlas grid square), not the canal itself.</div>';
  if (f.geom_note) s += `<div class="tt__note">${esc(f.geom_note)}</div>`;
  s += `<div class="tt__foot">${esc(f.source || f.cite || '')}<br>Licence: ${esc(f.licence || '')}</div>`;
  return s + '</div>';
}

/* ------------------------------------------------------------------ */
/* drawing                                                             */
/* ------------------------------------------------------------------ */
function screenPath(view, w) {
  const out = new Array(w.length);
  for (let k = 0; k < w.length; k++) out[k] = view.toScreen(w[k][0], w[k][1]);
  return out;
}
function toPath(P) { const p = new Path2D(); p.moveTo(P[0][0], P[0][1]); for (let k = 1; k < P.length; k++) p.lineTo(P[k][0], P[k][1]); return p; }
function plen(P) { let L = 0; for (let k = 1; k < P.length; k++) L += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]); return L; }
/** calls fn(x, y, ux, uy) every `step` px along the polyline (u = unit tangent). */
function along(P, step, fn, offset = step / 2) {
  let d = offset;
  for (let k = 1; k < P.length; k++) {
    const ax = P[k - 1][0], ay = P[k - 1][1], dx = P[k][0] - ax, dy = P[k][1] - ay, L = Math.hypot(dx, dy);
    if (L < 1e-6) continue;
    while (d <= L) { fn(ax + dx * d / L, ay + dy * d / L, dx / L, dy / L); d += step; }
    d -= L;
  }
}
function offscreen(view, bb, m) {
  const a = view.toScreen(bb[0], bb[1]), b = view.toScreen(bb[2], bb[3]);
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  return x1 < -m || y1 < -m || x0 > view.width + m || y0 > view.height + m;
}

function strokeCanal(c, path, P, w, hp) {
  // stone banks, water, highlight; lock marks + stone joints at close zoom
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.lineWidth = w + 3.2; c.strokeStyle = 'rgba(20,12,6,.55)'; c.stroke(path);
  c.lineWidth = w + 2; c.strokeStyle = hp >= 14 ? C.stone : C.bank; c.stroke(path);
  c.lineWidth = w; c.strokeStyle = C.water; c.stroke(path);
  if (w >= 3) { c.lineWidth = Math.max(0.6, w * 0.22); c.strokeStyle = C.waterHi; c.setLineDash([w * 1.4, w * 2.2]); c.stroke(path); c.setLineDash([]); }
  if (hp >= 30) {
    // stone joints on the coping
    c.lineWidth = 0.7; c.strokeStyle = C.stoneDark;
    along(P, Math.max(4, w * 0.9), (x, y, ux, uy) => {
      const nx = -uy, ny = ux, r0 = w / 2, r1 = w / 2 + 1;
      c.beginPath(); c.moveTo(x + nx * r0, y + ny * r0); c.lineTo(x + nx * r1, y + ny * r1); c.moveTo(x - nx * r0, y - ny * r0); c.lineTo(x - nx * r1, y - ny * r1); c.stroke();
    });
    // lock gates: bronze bars across the channel with dark posts
    along(P, Math.max(38, w * 9), (x, y, ux, uy) => {
      const nx = -uy, ny = ux, r = w / 2 + 2.2;
      c.lineCap = 'butt'; c.lineWidth = Math.max(1.6, w * 0.32); c.strokeStyle = C.lockDark;
      c.beginPath(); c.moveTo(x - nx * r, y - ny * r); c.lineTo(x + nx * r, y + ny * r); c.stroke();
      c.lineWidth = Math.max(0.9, w * 0.18); c.strokeStyle = C.lock; c.stroke();
      c.fillStyle = C.lockDark;
      for (const s of [-1, 1]) { c.beginPath(); c.arc(x + nx * r * s, y + ny * r * s, Math.max(1.2, w * 0.2), 0, TAU); c.fill(); }
      c.lineCap = 'round';
    }, Math.max(18, w * 4));
  }
}
function strokeCut(c, path, w) {
  c.lineCap = 'butt'; c.lineJoin = 'round';
  c.lineWidth = w + 3; c.strokeStyle = 'rgba(20,12,6,.55)'; c.stroke(path);
  c.lineWidth = w + 1.6; c.strokeStyle = C.dryDark; c.stroke(path);
  c.lineWidth = w; c.strokeStyle = C.dry; c.stroke(path);
  c.lineWidth = Math.max(0.6, w * 0.2); c.strokeStyle = 'rgba(90,63,30,.8)'; c.setLineDash([1.5, 3]); c.stroke(path); c.setLineDash([]);
}
function strokePlanned(c, path, w) {
  c.lineCap = 'round'; c.setLineDash([w * 0.9 + 2, w * 1.2 + 3]);
  c.lineWidth = Math.max(1.4, w * 0.5) + 1.6; c.strokeStyle = 'rgba(20,12,6,.55)'; c.stroke(path);
  c.lineWidth = Math.max(1.4, w * 0.5); c.strokeStyle = C.bronze2; c.stroke(path);
  c.setLineDash([]);
}
function strokeTunnel(c, path, P, w) {
  c.lineCap = 'butt';
  c.lineWidth = w * 0.7 + 2.4; c.strokeStyle = 'rgba(241,226,189,.55)'; c.setLineDash([w + 4, w * 0.7 + 3]); c.stroke(path);
  c.lineWidth = w * 0.7; c.strokeStyle = C.tunnel; c.stroke(path); c.setLineDash([]);
  // portals (inlet on the lake, outlet in the Liris valley)
  for (const p of [P[0], P[P.length - 1]]) {
    c.beginPath(); c.arc(p[0], p[1], Math.max(2.2, w * 0.75), 0, TAU); c.fillStyle = C.tunnel; c.fill();
    c.lineWidth = 1.2; c.strokeStyle = C.stone; c.stroke();
  }
}
function strokePortage(c, path, P, w, hp) {
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.lineWidth = w + 2.6; c.strokeStyle = 'rgba(20,12,6,.55)'; c.stroke(path);
  c.lineWidth = w; c.strokeStyle = C.pave; c.stroke(path);
  if (hp >= 14) {
    // the two cart grooves + crossing slabs
    c.lineWidth = 0.8; c.strokeStyle = C.paveDark;
    along(P, Math.max(5, w), (x, y, ux, uy) => { const nx = -uy, ny = ux, r = w * 0.48; c.beginPath(); c.moveTo(x - nx * r, y - ny * r); c.lineTo(x + nx * r, y + ny * r); c.stroke(); });
    c.setLineDash([]); c.lineWidth = 0.9;
    for (const s of [-1, 1]) {
      c.beginPath();
      P.forEach((p, k) => { const q = P[Math.min(P.length - 1, k + 1)], o = P[Math.max(0, k - 1)], dx = q[0] - o[0], dy = q[1] - o[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, r = w * 0.2 * s; k ? c.lineTo(p[0] + nx * r, p[1] + ny * r) : c.moveTo(p[0] + nx * r, p[1] + ny * r); });
      c.stroke();
    }
  }
}

/** Civ "canal district" badge: purple hexagon, bronze rim, two stone banks and a water channel. */
function districtBadge(c, x, y, r, f) {
  c.beginPath();
  for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; k ? c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)) : c.moveTo(x + r * Math.cos(a), y + r * Math.sin(a)); }
  c.closePath();
  c.fillStyle = f.kind === 'cut_unfinished' ? '#5a3f1e' : C.purple; c.fill();
  c.lineWidth = Math.max(1, r * 0.16); c.strokeStyle = 'rgba(20,8,14,.85)'; c.stroke();
  c.lineWidth = Math.max(0.8, r * 0.1); c.strokeStyle = C.bronze2; c.stroke();
  const s = r * 0.55;
  if (f.kind === 'tunnel') {
    c.beginPath(); c.arc(x, y + s * 0.35, s * 0.75, Math.PI, 0); c.lineTo(x + s * 0.75, y + s * 0.6); c.lineTo(x - s * 0.75, y + s * 0.6); c.closePath();
    c.fillStyle = C.tunnel; c.fill(); c.lineWidth = Math.max(0.8, r * 0.1); c.strokeStyle = C.stone; c.stroke();
    return;
  }
  if (f.kind === 'portage') {
    c.fillStyle = C.pave; c.fillRect(x - s, y - s * 0.35, s * 2, s * 0.7);
    c.strokeStyle = C.paveDark; c.lineWidth = Math.max(0.6, r * 0.08); c.beginPath(); c.moveTo(x - s, y - s * 0.12); c.lineTo(x + s, y - s * 0.12); c.moveTo(x - s, y + s * 0.12); c.lineTo(x + s, y + s * 0.12); c.stroke();
    return;
  }
  c.fillStyle = C.stone; c.fillRect(x - s, y - s * 0.55, s * 2, s * 1.1);
  c.fillStyle = f.kind === 'cut_unfinished' ? C.dry : C.water; c.fillRect(x - s, y - s * 0.3, s * 2, s * 0.6);
  if (f.kind !== 'cut_unfinished') { c.fillStyle = C.lockDark; c.fillRect(x - s * 0.12, y - s * 0.62, s * 0.24, s * 1.24); }
}

function label(c, view, x, y, text, size) {
  c.font = `600 ${size}px Cinzel, Georgia, serif`;
  const w = c.measureText(text).width, bx = { x: x - w / 2 - 2, y: y - size, w: w + 4, h: size + 3 };
  if (view.collides(bx)) return;
  view.reserve(bx);
  c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  c.lineWidth = 3; c.strokeStyle = 'rgba(30,10,24,.85)'; c.strokeText(text, x, y);
  c.fillStyle = C.parch; c.fillText(text, x, y);
}

/** z 46.5: channels. Hits are pushed here too (sampled along the line). */
function drawLines(c, view) {
  if (!LINES.length || !isOn('canals')) return;
  const hp = view.hexPx;
  const w = Math.max(1.6, Math.min(12, hp * 0.11));
  c.save();
  for (const L of LINES) {
    if (offscreen(view, L.bb, 40)) continue;
    const f = L.f;
    let any = false;
    for (const s of L.segs) {
      const P = screenPath(view, s.w);
      const len = plen(P);
      if (len < 5) continue;                       // too small at this zoom: the badge stands for it
      any = true;
      const path = toPath(P);
      if (f.kind === 'tunnel') strokeTunnel(c, path, P, w);
      else if (f.kind === 'portage') strokePortage(c, path, P, w * 0.8, hp);
      else if (s.part === 'cut') strokeCut(c, path, w);
      else if (s.part === 'planned') strokePlanned(c, path, w);
      else strokeCanal(c, path, P, w, hp);
      along(P, 16, (x, y) => view.addHit({ x, y, r: w / 2 + 5, kind: 'canal', id: f.id, obj: f, tip: () => tip(f) }), 8);
    }
    L.drawn = any;
  }
  c.restore();
}

/** z 52: badges, Pleiades places, labels. */
function drawMarks(c, view) {
  const hp = view.hexPx, on = isOn('canals'), onP = isOn('canal_places');
  if (!on && !onP) return;
  c.save();
  if (onP && POINTS.length && hp >= 2.5) {
    const r = Math.max(2.2, Math.min(5, hp * 0.18));
    for (const o of POINTS) {
      const [x, y] = view.toScreen(o.w[0], o.w[1]);
      if (x < -10 || y < -10 || x > view.width + 10 || y > view.height + 10) continue;
      c.beginPath(); c.arc(x, y, r, 0, TAU);
      c.fillStyle = o.f.rough ? 'rgba(95,166,214,.35)' : C.water; c.fill();
      c.lineWidth = 1.2; c.strokeStyle = C.bank; if (o.f.rough) c.setLineDash([2, 2]); c.stroke(); c.setLineDash([]);
      c.beginPath(); c.moveTo(x - r * 0.6, y); c.lineTo(x + r * 0.6, y); c.lineWidth = 1; c.strokeStyle = C.parch; c.stroke();
      view.addHit({ x, y, r: r + 3, kind: 'canal', id: o.f.id, obj: o.f, tip: () => tip(o.f) });
      if (hp >= 40 && o.f.name !== 'Unnamed canal') label(c, view, x, y - r - 4, o.f.name, 10);
    }
  }
  if (on) {
    const r = Math.max(5.5, Math.min(11, 3.5 + hp * 0.25));
    const items = [...LINES.map(L => ({ f: L.f, w: L.mid })), ...MARKS];
    for (const o of items) {
      const [x, y] = view.toScreen(o.w[0], o.w[1]);
      if (x < -30 || y < -30 || x > view.width + 30 || y > view.height + 30) continue;
      // at close zoom the badge sits beside the channel, not on it
      const off = hp >= 14 ? r + 4 : 0, bx = x + off * 0.7, by = y - off;
      districtBadge(c, bx, by, r, o.f);
      view.addHit({ x: bx, y: by, r: r + 2, kind: 'canal', id: o.f.id, obj: o.f, tip: () => tip(o.f) });
      if (hp >= 7) label(c, view, bx, by - r - 3, o.f.name, Math.round(Math.max(9, Math.min(13, 7 + hp * 0.12))));
    }
  }
  c.restore();
}

/* ------------------------------------------------------------------ */
/* helpers for other modules                                          */
/* ------------------------------------------------------------------ */
function km(a, b) { // equirectangular, fine for < 100 km
  const R = 6371, p = (a[1] + b[1]) / 2 * Math.PI / 180;
  return R * Math.hypot((b[0] - a[0]) * Math.PI / 180 * Math.cos(p), (b[1] - a[1]) * Math.PI / 180);
}
function nearLL(ll, maxKm) {
  if (!D) return [];
  const out = [];
  for (const f of D.lines || []) {
    const pts = f.segments ? f.segments.flatMap(s => s.line) : f.line;
    const d = Math.min(...pts.map(p => km(ll, p)));
    if (d <= maxKm) out.push({ f, d });
  }
  for (const f of D.markers || []) { const d = km(ll, f.ll); if (d <= maxKm) out.push({ f, d }); }
  return out.sort((a, b) => a.d - b.d);
}
function cityInfo(cityId) {
  const city = (RC?.data?.cities?.cities || []).find(x => x.id === cityId);
  if (!city || city.lon == null) return null;
  const near = nearLL([city.lon, city.lat], 35);
  if (!near.length) return null;
  return near.map(({ f, d }) => `<div class="tt__row"><b>${esc(f.name)}</b> (${esc(f.built_label || '')}), ${d < 2 ? 'at the city' : Math.round(d) + ' km away'} ${badge(f.status, f.sources)}</div>`).join('');
}

function injectCSS() {
  if (document.getElementById('feat-canals-css')) return;
  const st = document.createElement('style'); st.id = 'feat-canals-css';
  st.textContent = '.fc-tt .tt__sub{color:var(--bronze-2,#e2bb72);font-size:11.5px;margin:1px 0 4px}.fc-tt .tt__lead{text-transform:uppercase}';
  document.head.append(st);
}

export async function init(rc) {
  RC = rc;
  injectCSS();
  const map = RC.map;
  RC.feat_canals = { data: () => D, cityInfo, near: (lon, lat, maxKm = 35) => nearLL([lon, lat], maxKm).map(o => ({ id: o.f.id, name: o.f.name, km: Math.round(o.d) })) };
  if (map?.addLayer) {
    map.addLayer({ id: 'feat-canals', z: 46.5, draw: drawLines });
    map.addLayer({ id: 'feat-canals-marks', z: 52, draw: drawMarks });
  }
  try {
    const r = await fetch('data/feat/canals.json');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    prep(await r.json());
    if (RC.data) RC.data.feat_canals = D;
    map?.render?.();
  } catch (e) { console.warn('[feat_canals] data/feat/canals.json not loaded', e); }
  RC.on?.('features:change', () => map?.render?.());
}

/** QA only: the two draw functions (call with a fake view). */
export const _test = { drawLines, drawMarks };
