// ROMACIV — feature package "admin": government of the provinces in AD 117 (senatorial proconsuls, imperial legates,
// procurators, the prefect of Egypt, Italy) and civic status of cities (colonia, municipium, free / allied / tributary
// cities, dated colonial foundations with founder initials), plus the provincial imperial cult (altars, koina, neokoroi).
// Data: data/feat/admin.json (pipeline/build_feat_admin.py). Every item carries status, source and licence.
//
// Layers (RC.map.addLayer):
//   fa-gov-fill   z 43  province fill by type (under the towns, above the terrain)
//   fa-civic      z 73  civic-status pennants beside city banners (region zoom, hexPx >= 14; initials from 30)
//   fa-cult       z 76  imperial-cult stars / altars (every zoom)
//   fa-gov-chips  z 77  governor-type chip under each province label (hover: province card)
// Helpers: RC.feat_admin.provinceInfo(id) / cityInfo(id) / cultInfo(id) -> html | null, .data, .typeOf(provinceId).

export const FEAT = [
  { key: 'admin_gov', label: 'Government of the provinces (117)', group: 'Roman world', def: false,
    tip: 'Who governed each province in AD 117: Senate proconsuls (gold), imperial legates (purple; hatched = praetorian rank), equestrian procurators (bronze), the prefect of Egypt (teal), Italy (crimson). Hover the chip under a province name for the governor card.' },
  { key: 'admin_civic', label: 'Civic status of cities', group: 'Roman world', def: false,
    tip: 'Pennants beside the city banners: colonia (crimson), municipium (blue), free city (green), allied (teal), tributary (ochre), Latin rights (sky). Founder initials (T = Trajan, F = Flavians, Cl = Claudius…) on dated foundations from close zoom; grey dashed = grant later than 117. Region zoom.' },
  { key: 'admin_cult', label: 'Imperial cult: koina and neokoroi', group: 'Roman world', def: false,
    tip: 'Provincial cult of the emperor in 117: gold stars = neokoros cities (one point per temple: Pergamon twice), red altars = provincial altars and temples of the western councils, small rings = Greek koina. Grey = later than 117.' },
];

const DATA_URL = 'data/feat/admin.json';

const TYPE_STYLE = {
  procos_cons: { fill: '#d6a838', ink: '#3a2a08', hatch: null },
  procos_pr: { fill: '#e2c46a', ink: '#3a2a08', hatch: 'diag' },
  leg_cons: { fill: '#6b3fa0', ink: '#fff3d6', hatch: null },
  leg_pr: { fill: '#9b77cc', ink: '#21103a', hatch: 'diag' },
  proc: { fill: '#b2763a', ink: '#fff3d6', hatch: 'dots' },
  praef: { fill: '#2f8f8a', ink: '#f2fff8', hatch: null },
  italia: { fill: '#b8323a', ink: '#fff3d6', hatch: null },
  temp: { fill: '#7d6f92', ink: '#fff3d6', hatch: 'cross' },
};
const CIVIC = {
  urbs: { label: 'Urbs (Rome)', color: '#f3c94f', ink: '#3a2600' },
  colonia: { label: 'Colonia (Roman colony)', color: '#b5262f', ink: '#fff1d8' },
  municipium: { label: 'Municipium', color: '#2f58a6', ink: '#f2f5ff' },
  libera: { label: 'Civitas libera (free city)', color: '#3f8a3a', ink: '#f2ffe8' },
  foederata: { label: 'Civitas foederata (allied city)', color: '#1f8a84', ink: '#eafffd' },
  stipendiaria: { label: 'Civitas stipendiaria (tributary)', color: '#a8823a', ink: '#2c1d04' },
  latin: { label: 'Latin rights (ius Latii)', color: '#6aa3cc', ink: '#0c2232' },
  polis: { label: 'Greek polis (status in 117 not recorded)', color: '#8a7f6a', ink: '#fff6e0' },
};
const LIC_SRC = { cities: 'Hanson Cities DB (ORA terms, non-commercial)', pliny_geo_west: 'Pliny NH III-IV (public domain)', pliny_geo_east: 'Pliny NH V-VI (public domain)', admin_colonies_curated: 'Curated foundations (CC BY 4.0)' };

export function init(RC) {
  const map = RC.map;
  const U = RC.util || {};
  const esc = U.esc || (s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])));
  const badge = (st, src, note) => { try { return U.badgeHTML ? U.badgeHTML(st || 'inferred', { full: false, sources: src, note }) : `<span class="badge">${esc(st)}</span>`; } catch (e) { return `<span class="badge">${esc(st)}</span>`; } };
  const isOn = key => { const f = FEAT.find(x => x.key === key); try { return RC.features?.isOn?.(key) ?? f.def; } catch (e) { return f.def; } };

  ensureCss();
  let D = null;
  const provById = new Map(), cityRec = new Map(), cultById = new Map(), cultByCity = new Map();
  const extraByIn = new Map();

  const api = RC.feat_admin = {
    FEAT, get data() { return D; },
    typeOf: id => provById.get(id)?.type || null,
    provinceInfo, cityInfo, cultInfo,
  };

  fetch(DATA_URL).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(json => {
    D = json;
    for (const p of D.provinces) provById.set(p.id, p);
    for (const e of D.provinces_extra || []) { if (!extraByIn.has(e.in)) extraByIn.set(e.in, []); extraByIn.get(e.in).push(e); }
    for (const c of D.cities) cityRec.set(c.id, c);
    for (const k of D.cult) { cultById.set(k.id, k); cultByCity.set(k.city, k); }
    prepCities();
    map.requestRender?.();
    RC.emit?.('feat_admin:ready', api);
  }).catch(e => console.warn('[feat_admin] data not loaded', e));

  /* ---------------- tooltips / cards ---------------- */
  function provinceInfo(id) {
    const p = provById.get(id); if (!p || !D) return null;
    const t = D.types[p.type] || {}, st = TYPE_STYLE[p.type] || {};
    let s = `<div class="tt__card fa-card"><div class="tt__title">${esc(p.name)}</div>`;
    s += `<div class="tt__sub"><span class="fa-sw" style="background:${st.fill}"></span>${esc(t.label || p.type)} · AD 117${p.dates ? ` · since ${esc(p.dates)}` : ''}</div>`;
    s += `<div class="tt__row">${badge(p.status, p.sources, p.status === 'modeled' ? 'Debated: modelled for 117.' : null)} <b>Governor:</b> ${esc(t.governor || '')}</div>`;
    if (p.governors?.length) {
      s += `<div class="tt__row"><b>In office c. 117</b></div>`;
      for (const g of p.governors) s += `<div class="tt__row fa-gov">${badge(g.status, 'admin_provinces_117', g.source)} ${esc(g.name)} <span class="tt__muted">${esc(g.years)}</span></div>`;
    } else s += `<div class="tt__row tt__muted">Governor in office in 117 not securely known.</div>`;
    for (const e of extraByIn.get(id) || []) {
      const te = D.types[e.type] || {};
      s += `<div class="tt__row">${badge(e.status, e.sources)} <b>${esc(e.name)}</b> — ${esc(te.label || e.type)}${e.dates ? ` (${esc(e.dates)})` : ''}. <span class="tt__muted">${esc(e.note || '')}</span></div>`;
    }
    if (p.note) s += `<div class="tt__row">${esc(p.note)}</div>`;
    s += `<div class="tt__foot">${esc(p.source)} · ${esc(p.license)}</div>`;
    return s + '</div>';
  }
  function foundLine(f, later) {
    const yr = f.dates && f.dates !== f.founder_name ? esc(f.dates) : '';
    return `<div class="tt__row">${badge(f.status, 'admin_colonies_curated', f.rule || f.source)} ${later ? '<span class="fa-later">later</span> ' : ''}<b>${esc(f.grant)}</b> · ${esc(f.founder_name)} <span class="tt__muted">${yr}</span></div>` +
      (f.note ? `<div class="tt__row tt__muted">${esc(f.note)}</div>` : '') +
      `<div class="tt__row tt__muted">Source: ${esc(f.source)}${f.rule ? ` · rule: ${esc(f.rule)}` : ''}</div>`;
  }
  function cityInfo(id) {
    if (!D) return null;
    const r = cityRec.get(id), k = cultByCity.get(id);
    if (!r && !k) return null;
    const c = RC.data?.cityById?.get?.(id) || (RC.data?.cities?.cities || []).find(x => x.id === id);
    let s = `<div class="tt__card fa-card"><div class="tt__title">${esc(c?.name || id)}</div>`;
    if (r) {
      const cv = CIVIC[r.s];
      s += `<div class="tt__sub">Civic status in AD 117</div>`;
      s += `<div class="tt__row">${badge(r.status || 'inferred', r.src, r.note)} ${cv ? `<span class="fa-sw" style="background:${cv.color}"></span><b>${esc(cv.label)}</b>` : '<span class="tt__muted">not recorded for 117</span>'}${r.hanson ? ` <span class="tt__muted">(Hanson: ${esc(r.hanson)})</span>` : ''}</div>`;
      if (r.note) s += `<div class="tt__row tt__muted">${esc(r.note)}</div>`;
      if (r.rights?.length) s += `<div class="tt__row"><b>Rights:</b> ${esc(r.rights.join(', '))} <span class="tt__muted">(Hanson, undated)</span></div>`;
      if (r.roles?.length) s += `<div class="tt__row"><b>Rank:</b> ${esc(r.roles.join(', '))} <span class="tt__muted">(Hanson)</span></div>`;
      if (r.found) s += foundLine(r.found, false);
      if (r.later) s += foundLine(r.later, true);
      s += `<div class="tt__foot">${esc((r.src || []).map(x => LIC_SRC[x] || x).join(' · '))}</div>`;
    }
    if (k) s += cultBody(k);
    return s + '</div>';
  }
  function cultBody(k) {
    const kind = { ara: 'Provincial altar / cult', temple: 'Provincial temple', neokoros: `Neokoros${k.neokoros > 1 ? ` ×${k.neokoros}` : ''}`, koinon: 'Koinon (league) cult' }[k.kind] || k.kind;
    return `<div class="tt__row">${badge(k.status, k.sources, k.source)} ${k.later ? '<span class="fa-later">later</span> ' : ''}<b>${esc(kind)}</b> · <span class="tt__muted">${esc(k.dates || '')}</span></div>` +
      `<div class="tt__row">${esc(k.title)}</div>` + (k.note ? `<div class="tt__row tt__muted">${esc(k.note)}</div>` : '') +
      `<div class="tt__foot">Source: ${esc(k.source)} · ${esc(k.license)}</div>`;
  }
  function cultInfo(id) {
    const k = cultById.get(id) || cultByCity.get(id); if (!k) return null;
    return `<div class="tt__card fa-card"><div class="tt__title">${esc(k.name)}</div><div class="tt__sub">Imperial cult · AD 117</div>${cultBody(k)}</div>`;
  }

  /* ---------------- government fill ---------------- */
  const patterns = new Map();
  function pattern(c, kind, color) {
    const key = kind + color;
    if (patterns.has(key)) return patterns.get(key);
    const cv = document.createElement('canvas'); cv.width = cv.height = 10;
    const g = cv.getContext('2d'); g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 1.6;
    if (kind === 'diag') { g.beginPath(); g.moveTo(-2, 12); g.lineTo(12, -2); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(8, 12); g.lineTo(12, 8); g.stroke(); }
    else if (kind === 'cross') { g.beginPath(); g.moveTo(0, 0); g.lineTo(10, 10); g.moveTo(10, 0); g.lineTo(0, 10); g.stroke(); }
    else if (kind === 'dots') { g.beginPath(); g.arc(5, 5, 1.5, 0, Math.PI * 2); g.fill(); }
    const p = c.createPattern(cv, 'repeat'); patterns.set(key, p); return p;
  }
  let shapes = null;
  function getShapes() {
    if (shapes) return shapes;
    try { shapes = (map.provinceShapes?.() || []).map(s => ({ ...s, type: provById.get(s.id)?.type || null })); } catch (e) { shapes = []; }
    return shapes;
  }
  function drawGovFill(c, v) {
    if (!D || !isOn('admin_gov')) return;
    const S = getShapes(); if (!S.length) return;
    const { k, cx, cy, width: W, height: H, hexPx: hp } = v;
    const e = W / 2 - cx * k, f = H / 2 + cy * k;
    const a = hp < 12 ? 0.42 : hp < 30 ? 0.3 : 0.18;
    const x0 = (0 - e) / k, x1 = (W - e) / k, y1 = f / k, y0 = (f - H) / k; // world view box (y up)
    const inv = new DOMMatrix([1 / k, 0, 0, -1 / k, -e / k, f / k]);
    c.save();
    c.transform(k, 0, 0, -k, e, f);
    for (const s of S) {
      if (!s.type || !s.path) continue;
      const bb = s.bb; if (bb && (bb[2] < x0 || bb[0] > x1 || bb[3] < y0 || bb[1] > y1)) continue;
      const st = TYPE_STYLE[s.type];
      c.globalAlpha = a; c.fillStyle = st.fill; c.fill(s.path);
      if (st.hatch) {
        const p = pattern(c, st.hatch, s.type === 'procos_pr' ? '#7a5a10' : s.type === 'proc' ? '#5a3208' : '#2b1748');
        p.setTransform?.(inv);
        c.globalAlpha = Math.min(0.55, a + 0.1); c.fillStyle = p; c.fill(s.path);
      }
    }
    c.restore();
    c.globalAlpha = 1;
  }
  let labelById = null;
  function drawGovChips(c, v) {
    if (!D || !isOn('admin_gov')) return;
    const hp = v.hexPx; if (hp < 2.6) return;
    const sc = Math.max(0.85, Math.min(1.25, hp / 10));
    c.save();
    c.font = `700 ${Math.round(9 * sc)}px Cinzel, Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (!labelById) labelById = new Map((RC.data?.provinces?.features || []).map(x => [x.properties.id, x.properties.label]));
    for (const p of D.provinces) {
      const lab = labelById.get(p.id); if (!lab) continue;
      const [x, y0] = v.lonLatToScreen(lab[0], lab[1]);
      if (x < -60 || x > v.width + 60 || y0 < -30 || y0 > v.height + 30) continue;
      const y = y0 + 15 * sc;
      const t = D.types[p.type]?.short || p.type, st = TYPE_STYLE[p.type];
      const w = c.measureText(t).width + 12 * sc, hh = 13 * sc;
      const box = { x: x - w / 2, y: y - hh / 2, w, h: hh };
      if (v.collides(box)) continue;
      v.reserve(box);
      c.fillStyle = 'rgba(20,12,6,.55)'; rr(c, box.x + 1, box.y + 1.5, w, hh, 3); c.fill();
      c.fillStyle = st.fill; rr(c, box.x, box.y, w, hh, 3); c.fill();
      c.lineWidth = 1; c.strokeStyle = 'rgba(240,214,150,.9)'; c.stroke();
      if (p.status === 'modeled' || p.type === 'temp') { c.setLineDash([3, 2]); c.strokeStyle = '#1c1206'; c.stroke(); c.setLineDash([]); }
      c.fillStyle = st.ink; c.fillText(t, x, y + 0.5);
      v.addHit({ x, y, r: Math.max(10, w / 2), kind: 'admin-province', id: p.id, obj: p, tip: () => provinceInfo(p.id) });
    }
    c.restore();
  }

  /* ---------------- civic pennants ---------------- */
  let CITY = []; // {id, lon, lat, rec, color, ink, text, ghost}
  function prepCities() {
    const list = RC.data?.cities?.cities || [];
    const byId = new Map(list.map(c => [c.id, c]));
    CITY = [];
    for (const r of D.cities) {
      const c = byId.get(r.id); if (!c || c.lon == null) continue;
      const cv = CIVIC[r.s];
      if (!cv && !r.later) continue;
      const f = r.found;
      CITY.push({ id: r.id, lon: c.lon, lat: c.lat, rec: r, cv, ghost: !cv && !!r.later,
        text: f ? (f.initials + (f.year != null && f.year > 0 && f.year >= 69 ? ` ${f.year}` : '')) : null,
        rank: (c.size || 0) });
    }
  }
  function drawCivic(c, v) {
    if (!D || !isOn('admin_civic')) return;
    const hp = v.hexPx; if (hp < 14) return;
    const detail = hp >= 30;
    let banners = null;
    try { const b = RC.cityLayer?.banners?.(); if (b?.length) banners = new Map(b.map(o => [o.id, o])); } catch (e) { banners = null; }
    const sc0 = Math.max(1, Math.min(1.45, hp / 28));
    c.save();
    c.textBaseline = 'middle'; c.textAlign = 'left';
    for (const o of CITY) {
      const [sx, sy] = v.lonLatToScreen(o.lon, o.lat);
      if (sx < -80 || sx > v.width + 80 || sy < -80 || sy > v.height + 80) continue;
      if (o.ghost && !detail) continue;
      let x, y, sc = sc0;
      const b = banners?.get(o.id);
      if (b && (b.alpha ?? 1) > 0.3) { x = b.x + 3; y = b.y - 10 * sc; } // staff planted on the banner's left corner
      else { const p = v.cityPoint?.(o.id) || [sx, sy]; sc = sc0 * 0.8; x = p[0] - 6 * sc; y = p[1] - 17 * sc; }
      c.font = `700 ${Math.round(9 * sc)}px Cinzel, Georgia, serif`;
      const label = detail && o.text ? o.text : null;
      const fw = label ? c.measureText(label).width + 10 * sc : 11 * sc, fh = 9 * sc;
      const staffH = 15 * sc;
      // staff
      c.lineWidth = 1.4; c.strokeStyle = '#2a1a0c';
      c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + staffH); c.stroke();
      c.beginPath(); c.arc(x, y, 1.6 * sc, 0, Math.PI * 2); c.fillStyle = '#e2b450'; c.fill();
      // swallow-tailed pennant, flying to the left (away from the banner)
      const px = x - 1, py = y + 1;
      c.beginPath(); c.moveTo(px, py); c.lineTo(px - fw, py); c.lineTo(px - fw + 3 * sc, py + fh / 2); c.lineTo(px - fw, py + fh); c.lineTo(px, py + fh); c.closePath();
      if (o.ghost) {
        c.fillStyle = 'rgba(150,140,125,.45)'; c.fill(); c.setLineDash([2, 2]); c.strokeStyle = 'rgba(60,50,40,.9)'; c.lineWidth = 1; c.stroke(); c.setLineDash([]);
      } else {
        c.fillStyle = o.cv.color; c.fill(); c.lineWidth = 1; c.strokeStyle = 'rgba(25,14,6,.85)'; c.stroke();
        if (o.rec.status === 'inferred' && !o.rec.found) { c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(px - fw + 3 * sc, py + fh * 0.62, fw - 4 * sc, 1); }
      }
      if (label) { c.fillStyle = o.ghost ? '#2a2218' : o.cv.ink; c.fillText(label, px - fw + 4.5 * sc, py + fh / 2 + 0.5); }
      else if (o.ghost) { c.fillStyle = '#2a2218'; c.fillText('later', px - fw + 4.5 * sc, py + fh / 2 + 0.5); }
      v.addHit({ x: px - fw / 2, y: py + fh / 2, r: Math.max(7, fw / 2 + 2), kind: 'admin-city', id: o.id, obj: o.rec, tip: () => cityInfo(o.id) });
    }
    c.restore();
  }

  /* ---------------- imperial cult ---------------- */
  function star(c, x, y, r1, r2, n) {
    c.beginPath();
    for (let i = 0; i < n * 2; i++) { const r = i % 2 ? r2 : r1, a = -Math.PI / 2 + i * Math.PI / n; c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
    c.closePath();
  }
  function drawCult(c, v) {
    if (!D || !isOn('admin_cult')) return;
    const hp = v.hexPx;
    const sc = Math.max(0.8, Math.min(1.5, hp / 12));
    let banners = null;
    if (hp >= 14) { try { const b = RC.cityLayer?.banners?.(); if (b?.length) banners = new Map(b.map(o => [o.id, o])); } catch (e) { banners = null; } }
    c.save();
    for (const k of D.cult) {
      if (k.later && hp < 14) continue;
      const [x, y] = v.lonLatToScreen(k.lon, k.lat);
      if (x < -30 || x > v.width + 30 || y < -30 || y > v.height + 30) continue;
      let X = x, Y = y - 9 * sc; // above the dot at Empire zoom
      if (hp >= 14) {
        const b = banners?.get(k.city);
        if (b && (b.alpha ?? 1) > 0.3) { X = b.x + b.w - 8 * sc; Y = b.y - 4 * sc; } // on the banner's right corner
        else { const p = v.cityPoint?.(k.city); if (p) { X = p[0] + 10 * sc; Y = p[1] - 14 * sc; } }
      }
      const ghost = k.later;
      if (k.kind === 'neokoros') {
        const n = Math.max(1, k.neokoros || 1);
        for (let i = 0; i < n; i++) {
          const xx = X + (i - (n - 1) / 2) * 9 * sc;
          star(c, xx, Y, 6.2 * sc, 2.7 * sc, 5);
          c.fillStyle = ghost ? 'rgba(170,160,140,.6)' : '#f2c445'; c.fill();
          c.lineWidth = 1.2; c.strokeStyle = ghost ? 'rgba(60,50,40,.8)' : '#4a2a06'; if (ghost) c.setLineDash([2, 2]); c.stroke(); c.setLineDash([]);
        }
      } else if (k.kind === 'koinon') {
        c.beginPath(); c.arc(X, Y, 4.2 * sc, 0, Math.PI * 2); c.fillStyle = ghost ? 'rgba(170,160,140,.55)' : '#f6e2a8'; c.fill();
        c.lineWidth = 1.6; c.strokeStyle = ghost ? 'rgba(60,50,40,.8)' : '#7a4c12'; c.stroke();
        star(c, X, Y, 2.6 * sc, 1.1 * sc, 5); c.fillStyle = '#7a4c12'; c.fill();
      } else { // ara / temple: little altar with a flame
        const w = 8 * sc, hh = 6 * sc;
        c.fillStyle = ghost ? 'rgba(170,160,140,.6)' : '#c33a2a'; c.fillRect(X - w / 2, Y - hh / 2 + 2 * sc, w, hh);
        c.fillStyle = ghost ? 'rgba(200,190,170,.6)' : '#f0d9a0'; c.fillRect(X - w / 2 - 1.5 * sc, Y - hh / 2 + 1 * sc, w + 3 * sc, 2 * sc);
        c.lineWidth = 1; c.strokeStyle = '#3a1406'; c.strokeRect(X - w / 2, Y - hh / 2 + 2 * sc, w, hh);
        if (!ghost) { c.beginPath(); c.moveTo(X, Y - hh / 2 - 4 * sc); c.quadraticCurveTo(X + 3 * sc, Y - hh / 2, X, Y - hh / 2 + 1 * sc); c.quadraticCurveTo(X - 3 * sc, Y - hh / 2, X, Y - hh / 2 - 4 * sc); c.fillStyle = '#ffb02e'; c.fill(); }
      }
      if (hp >= 30) {
        const t = k.kind === 'neokoros' ? `NEOKOROS${k.neokoros > 1 ? ' ×' + k.neokoros : ''}` : k.kind === 'koinon' ? 'KOINON' : 'ARA / TEMPLUM';
        c.font = `700 ${Math.round(8 * sc)}px Cinzel, Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'bottom';
        const tw = c.measureText(t).width, box = { x: X - tw / 2 - 2, y: Y - 18 * sc, w: tw + 4, h: 10 * sc };
        if (!v.collides(box)) { v.reserve(box); c.lineWidth = 3; c.strokeStyle = 'rgba(20,10,4,.8)'; c.strokeText(t, X, Y - 8 * sc); c.fillStyle = ghost ? '#cfc6b4' : '#ffe08a'; c.fillText(t, X, Y - 8 * sc); }
      }
      v.addHit({ x: X, y: Y, r: 9 * sc, kind: 'admin-cult', id: k.id, obj: k, tip: () => cultInfo(k.id) });
    }
    c.restore();
  }

  /* ---------------- legend (DOM, only while the government overlay is on) ---------------- */
  let legendEl = null, legendShown = null;
  function syncLegend() {
    const on = !!D && isOn('admin_gov');
    if (on === legendShown) return; legendShown = on;
    if (on && !legendEl) {
      legendEl = document.getElementById('fa-legend') || document.createElement('div');
      legendEl.id = 'fa-legend'; legendEl.className = 'fa-legend';
      const order = ['procos_cons', 'procos_pr', 'leg_cons', 'leg_pr', 'proc', 'praef', 'italia', 'temp'];
      legendEl.innerHTML = `<div class="fa-legend__t">Government · AD 117</div>` + order.map(k => {
        const st = TYPE_STYLE[k], t = D.types?.[k];
        return `<div class="fa-legend__r"><span class="fa-sw fa-sw--${st.hatch || 'solid'}" style="background-color:${st.fill}"></span>${esc(t?.label || k)}</div>`;
      }).join('');
      if (!legendEl.isConnected) document.body.appendChild(legendEl);
    }
    if (legendEl) legendEl.hidden = !on;
  }

  if (map?.addLayer) {
    map.addLayer({ id: 'fa-gov-fill', z: 43, draw: (c, v) => { syncLegend(); drawGovFill(c, v); } });
    map.addLayer({ id: 'fa-civic', z: 73, draw: drawCivic });
    map.addLayer({ id: 'fa-cult', z: 76, draw: drawCult });
    map.addLayer({ id: 'fa-gov-chips', z: 77, draw: drawGovChips });
  }
}

function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

function ensureCss() {
  if (document.getElementById('feat-admin-css')) return;
  const l = document.createElement('link'); l.id = 'feat-admin-css'; l.rel = 'stylesheet'; l.href = 'css/feat_admin.css';
  document.head.appendChild(l);
}
