// ROMACIV — feature package "culture": mints and coinage zones (toggle "coinage") and language areas (toggle "languages").
// Data: data/feat/culture.json (pipeline/build_feat_culture.py). Docs: data/feat/culture.API.md.
// Layers: feat-culture-fill (z 31, zone tints + vernacular hatching), feat-culture-marks (z 56, Jirecek line + mint icons),
// feat-culture-labels (z 76, zone / language labels after the city labels have reserved their boxes).
import { project } from './map.js';
import { esc, badgeHTML, clamp } from './util.js';

export const FEAT = [
  { key: 'coinage', label: 'Coinage', group: 'Roman world', def: false,
    tip: 'Mints striking under Trajan (AD 98–117) and the monetary zones: denarius West, Greek civic bronze, provincial silver East, Egypt’s closed currency.' },
  { key: 'languages', label: 'Languages', group: 'Roman world', def: false,
    tip: 'Latin West and Greek East, the Jireček line in the Balkans and the main vernacular areas (modeled; Adams 2003, Pleiades name languages as proxy).' },
];

const URL = 'data/feat/culture.json';
const COIN_FILL = { west: 'rgba(120,28,84,.26)', civic: 'rgba(214,150,60,.30)', silver: 'rgba(190,212,232,.38)', egypt: 'rgba(240,190,50,.40)' };
const COIN_INK = { west: '#e7b9d3', civic: '#f0c77f', silver: '#dfe8f0', egypt: '#ffd76a' };
const LANG_FILL = { latin: 'rgba(168,42,52,.17)', greek: 'rgba(52,104,178,.19)', mixed: 'rgba(124,80,150,.17)', greek_v: 'rgba(52,104,178,.10)' };
const ZONE_AT = { west: [3, 46.2], civic: [25.2, 40.2], silver: [37.6, 35.4], egypt: [31.0, 26.6] };
const LANG_AT = { latin: [4.5, 45.4, 'LATIN WEST'], greek: [30.5, 38.8, 'GREEK EAST'] };
const TAU = Math.PI * 2;

export function init(RC) {
  const map = RC.map; if (!map?.addLayer) { console.warn('[feat_culture] no map'); return; }
  const isOn = k => (RC.features?.isOn?.(k) ?? FEAT.find(f => f.key === k).def);
  let D = null, G = null;
  const statusOf = s => badgeHTML(s, { note: '' });

  injectCSS();
  fetch(URL).then(r => { if (!r.ok) throw new Error(`${URL}: HTTP ${r.status}`); return r.json(); })
    .then(j => { D = j; RC.data['feat/culture'] = j; map.render?.(); })
    .catch(e => console.warn('[feat_culture]', e));

  /* ---------- geometry (world coords, built once) ---------- */
  function provGeom() {
    const fs = RC.data?.provinces?.features; if (!fs) return null;
    const byId = new Map();
    for (const f of fs) {
      const id = String(f.properties.id).replace('dare_prov_', '');
      const g = f.geometry; if (!g) continue;
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      byId.set(id, polys.map(poly => poly.map(ring => ring.map(([lo, la]) => project(lo, la)))));
    }
    return byId;
  }
  function pathOf(rings, bb) {
    const p = new Path2D();
    for (const r of rings) {
      r.forEach(([x, y], k) => { k ? p.lineTo(x, y) : p.moveTo(x, y); bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); });
      p.closePath();
    }
    return p;
  }
  function build() {
    if (G || !D) return G;
    const prov = provGeom(); if (!prov) return null;
    const group = (list, key) => {
      const out = {};
      for (const it of list) {
        const polys = prov.get(it.prov); if (!polys) continue;
        const o = out[it[key]] ||= { rings: [], bb: [Infinity, Infinity, -Infinity, -Infinity] };
        for (const poly of polys) o.rings.push(...poly);
      }
      for (const k in out) out[k].p = pathOf(out[k].rings, out[k].bb);
      return out;
    };
    const V = D.languages.vernaculars.map(v => {
      const bb = [Infinity, Infinity, -Infinity, -Infinity];
      const ring = v.ring.map(([lo, la]) => project(lo, la));
      return { v, ring, p: pathOf([ring], bb), bb, at: project(v.at[0], v.at[1]) };
    });
    const jl = D.languages.jirecek.line.map(([lo, la]) => project(lo, la));
    const jp = new Path2D(); jl.forEach(([x, y], k) => k ? jp.lineTo(x, y) : jp.moveTo(x, y));
    G = {
      coin: group(D.coin_zones.provinces, 'zone'), lang: group(D.languages.provinces, 'lang'), V, jl, jp,
      mints: D.mints.map(m => ({ m, w: project(m.lon, m.lat) })).sort((a, b) => rank(a.m) - rank(b.m)),
      encl: D.languages.enclaves.map(e => ({ e, w: project(e.lon, e.lat) })),
      zoneAt: Object.fromEntries(Object.entries(ZONE_AT).map(([k, [lo, la]]) => [k, project(lo, la)])),
      langAt: Object.fromEntries(Object.entries(LANG_AT).map(([k, [lo, la, t]]) => [k, [...project(lo, la), t]])),
      provZone: new Map(D.coin_zones.provinces.map(z => [z.prov, z])), provLang: new Map(D.languages.provinces.map(z => [z.prov, z])),
    };
    return G;
  }
  const mintSize = (tier, hp) => tier === 'imperial' ? clamp(hp * 0.9, 11, 26) : tier === 'silver' ? clamp(hp * 0.6, 6, 16) : clamp(hp * 0.42, 3.5, 12);
  /** Screen point of a mint icon: on the city at Empire zoom, nudged to the lower right of the town from hexPx 8 (town art and banners sit on the point). */
  function mintPos(o, v) {
    const [x, y] = v.toScreen(o.w[0], o.w[1]), hp = v.hexPx;
    if (hp < 8) return [x, y];
    const d = o.m.tier === 'imperial' ? clamp(hp * 0.7, 14, 90) : clamp(hp * 0.38, 6, 40); return [x + d, y + d * 0.55];
  }
  const rank = m => ({ bronze: 0, silver: 1, imperial: 2 })[m.tier];

  /* ---------- view helpers ---------- */
  const worldM = v => [v.k, 0, 0, -v.k, v.width / 2 - v.cx * v.k, v.height / 2 + v.cy * v.k];
  const inView = (bb, v) => { const [x0, y1] = v.toScreen(bb[0], bb[1]), [x1, y0] = v.toScreen(bb[2], bb[3]); return x1 >= -50 && x0 <= v.width + 50 && y1 >= -50 && y0 <= v.height + 50; };
  const onScreen = (x, y, v, m = 30) => x > -m && y > -m && x < v.width + m && y < v.height + m;
  function fillWorld(c, v, p, style) { c.save(); c.transform(...worldM(v)); c.fillStyle = style; c.fill(p, 'evenodd'); c.restore(); }
  function screenPath(v, p) { const q = new Path2D(); q.addPath(p, new DOMMatrix(worldM(v))); return q; }

  const pats = new Map();
  function hatch(c, color, step = 7, w = 1.2) {
    const key = color + step + w; if (pats.has(key)) return pats.get(key);
    const cv = document.createElement('canvas'); cv.width = cv.height = step;
    const g = cv.getContext('2d'); g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'square';
    g.beginPath(); g.moveTo(0, step); g.lineTo(step, 0); g.moveTo(-1, 1); g.lineTo(1, -1); g.moveTo(step - 1, step + 1); g.lineTo(step + 1, step - 1); g.stroke();
    const pat = c.createPattern(cv, 'repeat'); pats.set(key, pat); return pat;
  }

  /* ---------- layer 1: fills ---------- */
  function drawFill(c, v) {
    const coin = isOn('coinage'), lang = isOn('languages'); if (!coin && !lang) return;
    if (!build()) return;
    const hp = v.hexPx, fade = clamp(1.15 - hp / 60, 0.35, 1);
    c.save(); c.globalAlpha = fade;
    if (coin) for (const [z, o] of Object.entries(G.coin)) if (inView(o.bb, v)) fillWorld(c, v, o.p, COIN_FILL[z]);
    if (lang) {
      for (const [z, o] of Object.entries(G.lang)) if (inView(o.bb, v)) fillWorld(c, v, o.p, LANG_FILL[z]);
      // vernacular areas: hatched, dashed outline
      const pat = hatch(c, 'rgba(58,30,20,.42)', hp < 6 ? 6 : 8, hp < 6 ? 1 : 1.3);
      for (const o of G.V) {
        if (!inView(o.bb, v)) continue;
        const sp = screenPath(v, o.p);
        c.save(); c.clip(sp); c.fillStyle = pat; c.fillRect(0, 0, v.width, v.height); c.restore();
        c.setLineDash([5, 4]); c.lineWidth = 1.2; c.strokeStyle = 'rgba(58,30,20,.55)'; c.stroke(sp); c.setLineDash([]);
      }
    }
    c.restore();
  }

  /* ---------- layer 2: Jirecek line + mints ---------- */
  const sprites = new Map();
  function mintSprite(tier, s) {
    const key = tier + ':' + s; if (sprites.has(key)) return sprites.get(key);
    const dpr = window.devicePixelRatio || 1, pad = 3, S = Math.ceil((s * 2 + pad * 2) * dpr);
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d'); g.scale(dpr, dpr); const o = s + pad;
    const face = tier === 'imperial' ? ['#fff0b0', '#d9a531', '#7a5210'] : tier === 'silver' ? ['#ffffff', '#b9c4cf', '#4f5a66'] : ['#f2c48a', '#b06d2d', '#5a3214'];
    // medallion
    const gr = g.createRadialGradient(o - s * 0.3, o - s * 0.35, s * 0.1, o, o, s);
    gr.addColorStop(0, face[0]); gr.addColorStop(0.65, face[1]); gr.addColorStop(1, face[2]);
    g.beginPath(); g.arc(o, o, s, 0, TAU); g.fillStyle = gr; g.fill();
    g.lineWidth = Math.max(1, s * 0.12); g.strokeStyle = tier === 'imperial' ? '#3d0f2c' : 'rgba(30,14,8,.85)'; g.stroke();
    if (tier === 'imperial') { g.beginPath(); g.arc(o, o, s * 0.82, 0, TAU); g.lineWidth = Math.max(0.8, s * 0.06); g.strokeStyle = 'rgba(110,31,79,.8)'; g.stroke(); }
    // mint building: pediment + columns (Temple of Juno Moneta style glyph)
    if (s >= 5) {
      const w = s * 1.05, h = s * 0.95, x0 = o - w / 2, y0 = o - h * 0.42;
      g.fillStyle = tier === 'silver' ? '#3b4652' : '#4a2410';
      g.beginPath(); g.moveTo(x0 - w * 0.06, y0); g.lineTo(o, y0 - h * 0.34); g.lineTo(x0 + w * 1.06, y0); g.closePath(); g.fill();
      const n = s >= 9 ? 4 : 3, cw = w / (n * 2 - 1);
      for (let k = 0; k < n; k++) g.fillRect(x0 + k * 2 * cw, y0 + h * 0.06, cw, h * 0.62);
      g.fillRect(x0 - w * 0.08, y0 + h * 0.68, w * 1.16, h * 0.14);
    }
    sprites.set(key, cv); return cv;
  }
  /* big zone / language labels: drawn in the z-56 layer so they win over city labels at Empire zoom */
  function drawBigLabels(c, v, coin, lang) {
    const hp = v.hexPx; c.save();
    if (coin && hp < 26) {
      const size = Math.round(clamp(9 + hp * 0.55, 11, 17));
      for (const [z, w] of Object.entries(G.zoneAt)) {
        const [x, y] = v.toScreen(w[0], w[1]); if (!onScreen(x, y, v, 80)) continue;
        const b = labelNear(c, v, D.coin_zones.defs[z].label.toUpperCase(), x, y + (lang ? size * 1.6 : 0), { size, ink: COIN_INK[z] });
        if (b) v.addHit({ x: b.x, y: b.y, w: b.w, h: b.h, kind: 'feat-culture', id: 'zone:' + z, obj: z, tip: () => zoneTip(z) });
      }
    }
    if (lang && hp < 18) {
      const size = Math.round(clamp(10 + hp * 0.6, 12, 19));
      for (const [z, w] of Object.entries(G.langAt)) {
        const [x, y] = v.toScreen(w[0], w[1]); if (!onScreen(x, y, v, 80)) continue;
        const b = labelNear(c, v, w[2], x, y, { size, ink: z === 'latin' ? '#ffc0c6' : '#bcd6ff', track: 0.2 });
        if (b) v.addHit({ x: b.x, y: b.y, w: b.w, h: b.h, kind: 'feat-culture', id: 'lang:' + z, obj: z, tip: () => langTip(z) });
      }
    }
    c.restore();
  }
  function drawMarks(c, v) {
    const coin = isOn('coinage'), lang = isOn('languages'); if (!coin && !lang) return;
    if (!build()) return;
    const hp = v.hexPx;
    if (lang) {
      const sp = screenPath(v, G.jp), sc = clamp(hp / 8, 0.8, 1.8);
      c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
      c.lineWidth = 7 * sc; c.strokeStyle = 'rgba(25,8,8,.55)'; c.stroke(sp);
      c.setLineDash([10 * sc, 7 * sc]); c.lineWidth = 4 * sc; c.strokeStyle = '#e9c46a'; c.stroke(sp); c.setLineDash([]);
      c.restore();
      for (let k = 0; k < G.jl.length; k += 2) { const [x, y] = v.toScreen(...G.jl[k]); if (onScreen(x, y, v)) v.addHit({ x, y, r: 9 * sc, kind: 'feat-culture', id: 'jirecek', obj: D.languages.jirecek, tip: jirecekTip }); }
      if (hp >= 6) for (const o of G.encl) {
        const [x, y] = v.toScreen(o.w[0], o.w[1]); if (!onScreen(x, y, v)) continue;
        const r = clamp(hp * 0.18, 3, 6);
        c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath();
        c.fillStyle = o.e.kind === 'latin' ? '#c0313f' : '#3f7fd0'; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#f1e2bd'; c.stroke();
        v.addHit({ x, y, r: r + 4, kind: 'feat-culture', id: 'encl:' + o.e.name, obj: o.e, tip: () => enclaveTip(o.e) });
      }
    }
    if (coin) {
      for (const o of G.mints) {
        const m = o.m;
        if (m.tier === 'bronze' && hp < 4) continue;
        const [x, y] = mintPos(o, v); if (!onScreen(x, y, v)) continue;
        const s = Math.round(mintSize(m.tier, hp));
        const sp = mintSprite(m.tier, s), half = s + 3;
        c.drawImage(sp, x - half, y - half, half * 2, half * 2);
        v.addHit({ x, y, r: s + 3, kind: 'feat-culture', id: 'mint:' + m.id, obj: m, tip: () => mintTip(m) });
      }
    }
    drawBigLabels(c, v, coin, lang);
  }

  /* ---------- layer 3: labels ---------- */
  function label(c, v, text, x, y, { size = 12, ink = '#f1e2bd', italic = false, track = 0.12 } = {}) {
    c.font = `${italic ? 'italic ' : ''}700 ${size}px Cinzel, Georgia, serif`;
    if ('letterSpacing' in c) c.letterSpacing = `${(size * track).toFixed(1)}px`;
    const w = c.measureText(text).width, box = { x: x - w / 2 - 3, y: y - size * 0.7, w: w + 6, h: size * 1.4 };
    if (v.collides(box)) { if ('letterSpacing' in c) c.letterSpacing = '0px'; return null; }
    v.reserve(box);
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.lineWidth = Math.max(2.5, size * 0.28); c.strokeStyle = 'rgba(25,8,16,.82)'; c.strokeText(text, x, y);
    c.fillStyle = ink; c.fillText(text, x, y);
    if ('letterSpacing' in c) c.letterSpacing = '0px';
    return box;
  }
  /** Tries the anchor, then a ring of nearby positions (town banners reserve their boxes early). */
  function labelNear(c, v, text, x, y, o) {
    const s = o.size || 12, D2 = [[0, 0], [0, -1.8], [0, 1.8], [-5, 0], [5, 0], [-4, -2.6], [4, 2.6], [-4, 2.6], [4, -2.6], [0, -3.6], [0, 3.6], [-8, 0], [8, 0]];
    for (const [dx, dy] of D2) { const b = label(c, v, text, x + dx * s, y + dy * s, o); if (b) return b; }
    return null;
  }
  function drawLabels(c, v) {
    const coin = isOn('coinage'), lang = isOn('languages'); if (!coin && !lang) return;
    if (!build()) return;
    const hp = v.hexPx; c.save();
    if (coin && hp >= 8) {
      for (const o of G.mints) {
        const m = o.m; if (m.tier === 'bronze' && hp < 16) continue;
        const [x, y] = mintPos(o, v); if (!onScreen(x, y, v)) continue;
        const s = mintSize(m.tier, hp);
        label(c, v, m.tier === 'imperial' ? 'Mint of Rome' : m.name, x, y + s + 9, { size: m.tier === 'bronze' ? 10 : 11, ink: m.tier === 'silver' ? '#e8eef4' : '#f0c77f', track: 0.04 });
      }
    }
    if (lang) {
      if (hp >= 3.2) {
        const size = Math.round(clamp(8 + hp * 0.35, 10, 15));
        for (const o of G.V) {
          const [x, y] = v.toScreen(o.at[0], o.at[1]); if (!onScreen(x, y, v, 60)) continue;
          const b = labelNear(c, v, hp < 7 ? o.v.short : o.v.label, x, y, { size, italic: true, ink: '#f6e6c4', track: 0.05 });
          if (b) v.addHit({ x: b.x, y: b.y, w: b.w, h: b.h, kind: 'feat-culture', id: 'vern:' + o.v.id, obj: o.v, tip: () => vernTip(o.v) });
        }
        // Jirecek line label near its middle
        const mid = G.jl[Math.floor(G.jl.length / 2)], [x, y] = v.toScreen(mid[0], mid[1]);
        if (onScreen(x, y, v)) { const b = label(c, v, 'Jireček line', x, y - clamp(hp, 10, 22), { size: Math.round(clamp(9 + hp * 0.3, 10, 14)), ink: '#e9c46a', italic: true, track: 0.06 }); if (b) v.addHit({ x: b.x, y: b.y, w: b.w, h: b.h, kind: 'feat-culture', id: 'jirecek', obj: null, tip: jirecekTip }); }
      }
    }
    c.restore();
  }

  map.addLayer({ id: 'feat-culture-fill', z: 31, draw: drawFill });
  map.addLayer({ id: 'feat-culture-marks', z: 56, draw: drawMarks });
  map.addLayer({ id: 'feat-culture-labels', z: 76, draw: drawLabels });

  /* ---------- tooltips ---------- */
  const yrs = (a, b) => `${a < 0 ? `${-a} BC` : `AD ${a}`}–${b}`;
  const foot = (src, lic) => `<div class="tt__foot">Source: ${esc(src)}${lic ? ` · Licence: ${esc(lic)}` : ''}</div>`;
  function mintTip(m) {
    const tier = { imperial: 'Imperial mint', silver: 'Provincial silver mint', bronze: 'Civic bronze' }[m.tier];
    let s = `<div class="tt__card fc-tt"><div class="tt__title">${esc(m.name)} ${statusOf(m.status)}</div><div class="tt__sub">${tier} · Trajan, AD ${m.y0}–${m.y1}</div>`;
    s += `<div class="tt__row"><b>Struck:</b> ${esc(m.denoms)}</div>`;
    if (m.types) s += `<div class="tt__row"><b>${m.types.toLocaleString('en')}</b> coin types of Trajan attributed to Rome (OCRE / RIC II)</div>`;
    if (m.note) s += `<div class="tt__note">${esc(m.note)}</div>`;
    if (m.conf === 'probable') s += `<div class="tt__note">Trajanic issues listed from RPC III as reference; to be checked city by city.</div>`;
    s += `<div class="tt__row fc-dim">Location ${statusOf(m.loc_status)} ${esc(m.loc_src)} (${esc(m.loc_lic)})</div>`;
    return s + foot(m.src, m.lic) + '</div>';
  }
  function zoneTip(z) {
    const d = D.coin_zones.defs[z], provs = D.coin_zones.provinces.filter(p => p.zone === z);
    const nm = D.mints.filter(m => provs.some(p => p.prov === m.prov));
    let s = `<div class="tt__card fc-tt"><div class="tt__title"><span class="fc-sw" style="background:${COIN_FILL[z]}"></span>${esc(d.label)} ${statusOf('modeled')}</div><div class="tt__sub">Monetary zone around AD 117 (reign of Trajan, 98–117)</div>`;
    s += `<div class="tt__row">${esc(d.desc)}</div><div class="tt__row">${provs.length} provinces · ${nm.length} mints listed here</div>`;
    return s + foot(D.coin_zones.src, D.coin_zones.lic) + '</div>';
  }
  function langTip(z) {
    const ps = D.languages.provinces.filter(p => p.lang === z || (z === 'greek' && p.lang === 'greek_v'));
    const la = ps.reduce((a, p) => a + p.proxy.la, 0), gr = ps.reduce((a, p) => a + p.proxy.grc, 0);
    let s = `<div class="tt__card fc-tt"><div class="tt__title">${z === 'latin' ? 'Latin West' : 'Greek East'} ${statusOf('modeled')}</div><div class="tt__sub">Language of cities, army and administration, AD 117</div>`;
    s += `<div class="tt__row">Proxy: Pleiades names of places active in 117 in these provinces: <b>${la}</b> Latin, <b>${gr}</b> Greek.</div>`;
    s += `<div class="tt__note">Pleiades name languages reflect the ancient sources that record a place (Ptolemy writes in Greek), not what people spoke: a weak proxy.</div>`;
    return s + foot(D.languages.src, 'citation; Pleiades CC BY 3.0') + '</div>';
  }
  function vernTip(o) {
    let s = `<div class="tt__card fc-tt"><div class="tt__title">${esc(o.label)} ${statusOf(o.status)}</div><div class="tt__sub">Vernacular area (hatched), around AD ${o.y1}</div>`;
    s += `<div class="tt__row">${esc(o.note)}</div>`;
    s += `<div class="tt__row fc-dim">Pleiades names in ${esc(o.proxy_codes.join(', '))} inside the area: <b>${o.proxy_n}</b>${o.proxy_n ? '' : ' (no tagged names: the area rests on the literature)'}</div>`;
    s += `<div class="tt__note">Outline drawn by hand from the literature (modeled); local languages were spoken beside Latin or Greek, not instead of them.</div>`;
    return s + foot(o.src, o.lic) + '</div>';
  }
  function jirecekTip() {
    const j = D.languages.jirecek;
    let s = `<div class="tt__card fc-tt"><div class="tt__title">Jireček line ${statusOf(j.status)}</div><div class="tt__sub">Latin–Greek divide in the Balkans</div>`;
    s += `<div class="tt__row">${esc(j.note)}</div><div class="tt__note">Schematic redrawing of Jireček’s line (1911), not georeferenced from his map.</div>`;
    return s + foot(j.src, j.lic) + '</div>';
  }
  function enclaveTip(e) {
    let s = `<div class="tt__card fc-tt"><div class="tt__title">${esc(e.name)} ${statusOf(e.status)}</div><div class="tt__sub">${e.kind === 'latin' ? 'Latin-speaking colony in the Greek East' : 'Greek city in the Latin West'} · ${yrs(e.y0, e.y1)}</div>`;
    s += `<div class="tt__row">${esc(e.note)}</div>`;
    if (e.kind === 'greek' && /6\.1\.2/.test(e.note)) { const q = D.languages.strabo_quote; s += `<div class="tt__note">“${esc(q.text)}” — ${esc(q.ref)}</div>`; }
    return s + foot(e.src, e.lic) + '</div>';
  }

  /* ---------- helpers for other panels ---------- */
  const near = (lon, lat, km) => {
    if (!D) return null; let best = null, bd = km;
    for (const m of D.mints) { const d = Math.hypot((m.lon - lon) * 111 * Math.cos(lat * Math.PI / 180), (m.lat - lat) * 111); if (d < bd) { bd = d; best = m; } }
    return best;
  };
  RC.feat_culture = {
    data: () => D,
    /** City id → html (mint near the city, ≤ 12 km) or null. */
    cityInfo(cityId) {
      const c = (RC.data?.cities?.cities || []).find(x => x.id === cityId); if (!c) return null;
      const m = near(c.lon, c.lat, 12); return m ? mintTip(m) : null;
    },
    /** DARE province id (with or without the dare_prov_ prefix) → html with coinage zone and language. */
    provinceInfo(provId) {
      if (!D) return null; const id = String(provId).replace('dare_prov_', '');
      const z = D.coin_zones.provinces.find(p => p.prov === id), l = D.languages.provinces.find(p => p.prov === id);
      if (!z && !l) return null;
      let s = '<div class="fc-prov">';
      if (z) s += `<div><b>Coinage:</b> ${esc(D.coin_zones.defs[z.zone].label)} ${statusOf('modeled')}${z.note ? ` <span class="fc-dim">${esc(z.note)}</span>` : ''}</div>`;
      if (l) s += `<div><b>Language:</b> ${esc(D.languages.defs[l.lang])} ${statusOf('modeled')} <span class="fc-dim">(Pleiades proxy: ${l.proxy.la} Latin / ${l.proxy.grc} Greek names)</span>${l.note ? ` <span class="fc-dim">${esc(l.note)}</span>` : ''}</div>`;
      return s + '</div>';
    },
    mintTip, FEAT,
  };
}

function injectCSS() {
  if (document.getElementById('feat-culture-css')) return;
  const st = document.createElement('style'); st.id = 'feat-culture-css';
  st.textContent = `.fc-tt .badge{margin-left:4px;vertical-align:middle}
.fc-sw{display:inline-block;width:11px;height:11px;border:1px solid rgba(241,226,189,.6);border-radius:2px;margin-right:6px;vertical-align:-1px}
.fc-dim{opacity:.75;font-size:.92em}
.fc-prov>div{margin:2px 0}`;
  document.head.append(st);
}
