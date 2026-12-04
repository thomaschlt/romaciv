// ROMACIV — Civilization-style "cities" layer: city banners, selected urban area, unit pennants (legions / fleets).
// Plugged into the map through RC.map.addLayer (see API.md § "Zoom levels & city drawing", § Cities, § "v7 — banners").
//
// Banners (v7; the technique of usaciv js/render/banners.js, reimplemented; research/v6/SPEC_ADDENDUM_city_rules.md §5–6):
//   - placement: the plate is centred horizontally on the city's cell centre (its drawing anchor) and lifted
//     max(10, Rpx × (dot ? 0.55 : 0.75)) + the plate height above it (Rpx = hexPx / √3). Near the screen edge, or beside an
//     open side panel, the plate is clamped inside the view and its pointer still aims at the city;
//   - budget: the selected city first, then the hovered one, then cities by population (inactive sites × 0.3) down to a
//     population floor that falls with zoom, within a count budget proportional to the screen area; plates never overlap;
//   - plate: bevelled bronze frame (gold: selected city / Rome), province-coloured cap with the Civ size and a growth or
//     decline chevron (only where an attested event or an attested foundation date supports it, else none), the name in
//     hand-made small caps (same rendering in every browser), a star (provincial capital) or a laurel (Rome), the garrison
//     pip and a "known for" medallion set into the right end;
//   - lower tier: the 6 modeled yields (selected and hovered cities, City View focus, the few leading cities in view from
//     24 px); a type tab above the plate (the hexcities personality label: GRAIN PORT, LEGION BASE…), the AD 114–117 flag
//     ribbon above it; the tab is dropped first, then the yield tier, when there is no room;
//   - every banner is painted once into an offscreen sprite (LRU) and blitted; while the City View is open the other
//     banners fade to 35 %; spill pseudo-cities and co-cities get no banner.
// Fidelity: Civ size (modeled), legal status / roles (Hanson, attested, NOT dated), garrison (legions_117), yields = sum of
// the modeled yields of the urban-area hexes, flags from the research highlights (stories.js), medallion = a display rule
// over sourced notes (research/city_notes.json), resource sites of the urban area (hexes.json) and signature labels.

import { YIELDS, fmtNum, esc, badgeHTML, h, clamp } from './util.js';
// (townart.js crowns are gone: towns are hex tiles drawn by map.js)

const DIST_EN = {
  campus: 'Campus', theatre: 'Theatre Square', lieu_saint: 'Holy Site', camp: 'Encampment', port: 'Harbour', commerce: 'Commercial Hub',
  industrie: 'Industrial Zone', aqueduc: 'Aqueduct', loisirs: 'Entertainment Complex', gouvernement: 'Government Plaza', grenier: 'Granary',
};
const LEGAL = { colonia: 'colonia', municipium: 'municipium' };
const YSHORT = { food: 'Food', production: 'Prod.', gold: 'Gold', culture: 'Cult.', faith: 'Faith', science: 'Sci.' };
const ROLE_EN = {
  caput: 'capital of the Empire', prov: 'provincial capital', conv: 'seat of a conventus', metro: 'metropolis',
  nome: 'nome capital', civitas: 'civitas capital', decapolis: 'Decapolis city', pentapolis: 'Pentapolis city',
};
const TAGS = {
  caput: { t: 'CAPUT IMPERII', bg: '#b8892c', fg: '#1d1206', why: '"Capital of the Empire" (Hanson)' },
  prov: { t: 'PROVINCIAL CAPITAL', bg: '#6e1f4f', fg: '#f6e7c6', why: '"Provincial capital" (Hanson, not dated)' },
  castra: { t: 'CASTRA', bg: '#8c1c24', fg: '#f6d77a', why: 'legion stationed here in 117 (legions_117)' },
  colonia: { t: 'COLONIA', bg: '#3d2a4f', fg: '#ead8f2', why: 'status "colonia" (Hanson, not dated: may be later than 117)' },
  municipium: { t: 'MUNICIPIUM', bg: '#244b4f', fg: '#d6f0ee', why: 'status "municipium" (Hanson, not dated: may be later than 117)' },
  flag: { t: '', bg: '#a3222e', fg: '#ffe2b0', why: '' },
};
const ICON_LEGION = 'M12 3c1 0 1.6.8 1.6 1.7 0 .5-.2.9-.5 1.2l1.4 1.3 3.6-3.4c.4-.4 1.1-.1 1 .5l-.6 4.3 2.2-1.2c.5-.3 1 .3.7.8l-2.6 4.1c-.6 1-1.7 1.6-2.9 1.6h-1.7l.9 2.6 1.6.6c.4.2.4.8-.1.9l-2.4.4-.7 1.7-.7-1.7-2.4-.4c-.5-.1-.5-.7-.1-.9l1.6-.6.9-2.6H9.3c-1.2 0-2.3-.6-2.9-1.6L3.8 7.6c-.3-.5.2-1.1.7-.8l2.2 1.2-.6-4.3c-.1-.6.6-.9 1-.5l3.6 3.4 1.4-1.3c-.3-.3-.5-.7-.5-1.2C10.4 3.8 11 3 12 3z';
const ICON_ANCHOR = 'M11.2 4.5a1.8 1.8 0 1 1 1.6 0V7h2.5v1.5h-2.5v8.3a5.2 5.2 0 0 0 4.4-3.8l-1.4-.4 2.7-2.3.8 3.5-1.3-.4A6.7 6.7 0 0 1 12 18.6 6.7 6.7 0 0 1 6 13.4l-1.3.4.8-3.5 2.7 2.3-1.4.4a5.2 5.2 0 0 0 4.4 3.8V8.5H8.7V7h2.5z';
const P = { legion: null, anchor: null, yields: null };
function paths() {
  if (P.legion) return P;
  P.legion = new Path2D(ICON_LEGION); P.anchor = new Path2D(ICON_ANCHOR);
  P.yields = YIELDS.map(y => ({ ...y, path: new Path2D((y.icon.match(/<path d="([^"]+)"/) || [])[1] || '') }));
  return P;
}

/** Colour of the population disc by Civ size (kept for other modules). */
export function sizeColor(s) {
  if (!s) return ['#5d5953', '#d9d3c7'];
  if (s >= 23) return ['#efc94f', '#2a1a05'];
  if (s >= 16) return ['#d8873a', '#24130a'];
  if (s >= 8) return ['#88ad5b', '#14210a'];
  return ['#93a3ae', '#121a20'];
}

const _strip = n => String(n).replace(/\s*\((?:[^()]|\([^()]*\))*\)/g, '').trim();

/* ---------- zoom rules (hexPx = on-screen hex size) ---------- */
// Global rank allowance (continuous in log(hexPx)): ≈ 10 at 2 px, 22 at 3, 45 at 5 (default view), 80 at 6.5, all from 9.
// On-screen budget: 0.3 × screen area / plate area (8,500 px² compact, 16,000 px² full), the leading cities in view.
const RANK_PTS = [[2, 10], [3, 22], [5, 45], [6.5, 80], [9, 1e5]];
function logInterp(Pts, hp) {
  if (hp <= Pts[0][0]) return Pts[0][1];
  for (let k = 1; k < Pts.length; k++) {
    const [h1, n1] = Pts[k], [h0, n0] = Pts[k - 1];
    if (hp <= h1) { const t = Math.log(hp / h0) / Math.log(h1 / h0); return Math.exp(Math.log(n0) + t * (Math.log(n1) - Math.log(n0))); }
  }
  return Pts[Pts.length - 1][1];
}
export const rankAllowance = hp => logInterp(RANK_PTS, hp);
export const screenAllowance = (hp, W = 1440, H = 900) => Math.max(10, Math.round(W * H / (hp < ZOOM_RULES.compactBelow ? 8500 : 16000) * (hp < ZOOM_RULES.compactBelow ? 0.42 : 0.6)));
export const ZOOM_RULES = {
  compactBelow: 12, ribbonTop: 18, ribbonAll: 30, ribbonTopRanks: 60, unitPip: 12, yields: 42, persSignature: 9, persTown: 26,
  pennantNumeral: 12, pennantFull: 30,
};
const BRONZE = ['#ecd08a', '#a8833f', '#4f3a1b'], GOLD = ['#fff4c4', '#e6bd55', '#8d6418'];
const FONT_NAME = '"Cinzel", "Palatino Linotype", Palatino, Georgia, serif';
const SANS = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
const GREY = ['#c9c3b8', '#8c867d', '#4a4640'], INK = 'rgba(8,8,10,.78)';
// two plate layouts: full, and compact for the Empire view (hexPx < ZOOM_RULES.compactBelow)
const LAY = {
  full: { name: 'full', h: 22, big: 12.5, small: 9.9, pop: 10.5, capMin: 28, spec: 17, star: 10, chev: 7, yieldH: 17, yieldIcon: 11, yieldGap: 9, yf: 10 },
  compact: { name: 'compact', h: 17, big: 10.6, small: 8.4, pop: 9, capMin: 21, spec: 13, star: 8, chev: 6, yieldH: 15, yieldIcon: 10, yieldGap: 8, yf: 9 },
};
const POINTER = 4, TAB_H = 11, FLAG_H = 11, PAD = 6, EDGE = 8, GAP_X = 4, GAP_Y = 3, FOCUS_FADE = 0.35, NAME_LS = 0.3;
const TAB_FONT = `700 7.8px ${FONT_NAME}`, FLAG_FONT = `700 8px ${SANS}`;
// banner population floor by on-screen hex radius Rpx: usaciv's falling floor, converted with the addendum's class table
// and halved (the Empire has 2.6× more cities per km² than usaciv's map: the screen budget does most of the culling)
const FLOOR_PTS = [[2, 40000], [3, 20000], [5, 12000], [8, 9000], [14, 6000], [24, 4000], [40, 2000], [70, 1]];
// "Known for" medallion: products recognised in sourced notes / resource sites / signature labels. `g` = glyph.
const PROD = [
  { k: 'purple', label: 'Purple dye', col: '#6c1d62', g: 'shell', rx: /purple|murex/i },
  { k: 'garum', label: 'Garum and salt fish', col: '#1f6470', g: 'fish', rx: /garum|salted ?fish|fish ?sauce|salsament|tunny|\btuna\b|fisher|muria/i },
  { k: 'silver', label: 'Silver', col: '#56677a', g: 'ingot', ink: '#eef3f7', rx: /silver/i },
  { k: 'gold', label: 'Gold', col: '#7d5d0c', g: 'ingot', ink: '#ffe27a', rx: /\bgold/i },
  { k: 'bronze', label: 'Bronze and copper', col: '#87461d', g: 'vessel', rx: /bronze|copper|brass|orichalc/i },
  { k: 'iron', label: 'Iron', col: '#454b52', g: 'ingot', ink: '#c9cdd2', rx: /\biron\b/i },
  { k: 'lead', label: 'Lead and tin', col: '#4f5963', g: 'ingot', ink: '#b8c2cc', rx: /\blead\b|\btin\b/i },
  { k: 'marble', label: 'Marble and fine stone', col: '#6f6b62', g: 'column', rx: /marble|porphyr|granite/i },
  { k: 'grain', label: 'Grain', col: '#8c6a12', g: 'wheat', rx: /grain|\bcorn\b|wheat|alica|famine|annona|spelt/i },
  { k: 'oil', label: 'Olive oil', col: '#55641a', g: 'olive', rx: /olive/i },
  { k: 'wine', label: 'Wine', col: '#6a1a2c', g: 'grapes', rx: /\bwines?\b|\bvines?\b|vintage/i },
  { k: 'glass', label: 'Glass', col: '#22665f', g: 'beaker', rx: /glass/i },
  { k: 'linen', label: 'Linen and flax', col: '#686244', g: 'bolt', rx: /linen|flax|sailcloth|byssus/i },
  { k: 'wool', label: 'Wool', col: '#735a40', g: 'skein', rx: /\bwool|fleece/i },
  { k: 'pottery', label: 'Pottery', col: '#953f1c', g: 'pot', rx: /pottery|sigillata|samian|potter/i },
  { k: 'papyrus', label: 'Papyrus', col: '#5f6e20', g: 'scroll', rx: /papyrus/i },
  { k: 'salt', label: 'Salt', col: '#5d717f', g: 'crystal', rx: /\bsalt\b|saltwork/i },
];
const PROD_BY = Object.fromEntries(PROD.map(p => [p.k, p]));
// hexes.json resources (mines, quarries, workshops: attested presence, exploitation in 117 undated) → product
const RES_PROD = { Gold: 'gold', Silver: 'silver', Copper: 'bronze', Iron: 'iron', Lead: 'lead', Tin: 'lead', Marble: 'marble', Porphyry: 'marble', Granite: 'marble', Salt: 'salt', Wine: 'wine', Olives: 'oil', Garum: 'garum', 'Terra sigillata': 'pottery', Wheat: 'grain', 'Purple dye': 'purple', Linen: 'linen' };
const CONF_W = { high: 1, medium: 0.6, low: 0.25 };
// colour of the type tab, from the personality label
function tabColor(label) {
  if (/LEGION|FORT|CASTRA|FLEET|FRONTIER|VETERAN|TRAJAN/.test(label)) return '#7e1a22';
  if (/PORT|HARBOUR|STRAIT|EMPORIUM|ISLAND|LIGHTHOUSE|PILLARS/.test(label)) return '#1b4a6b';
  if (/MINING|BASALT|ROCK|SCULPTOR/.test(label)) return '#634425';
  if (/GREEK|PHILOSOPH|ORACLE|SANCTUARY|TEMPLE|ARTEMIS|SCHOLAR|THEATRE|SPECTACLE|MAUSOLEUM|COLOSSUS/.test(label)) return '#3c2a5c';
  if (/NILE|PHARAOH|GRAIN|OLIVE|PURPLE|CARAVAN|SPA|SPRINGS/.test(label)) return '#6c5014';
  if (/CAPUT|CAPITAL|ROYAL/.test(label)) return '#6e1f4f';
  return '#2c3743';
}

export function init(RC) {
  ensureCss();
  const map = RC.map, D = RC.data;
  if (!map?.addLayer) { console.warn('[citylayer] map without addLayer'); return; }
  const cities = D.cities.cities;
  const cityIdx = new Map(cities.map((c, i) => [c.id, i]));
  const CW = cities.map(c => map.project(c.lon, c.lat)); // real points (tooltips); drawing anchors come from map.cityPoint
  // world anchor of a city: its owner hex centre / satellite slot (map.cityPoint), else its real point
  const cw = i => map.cityPoint?.(cities[i].id) || CW[i];
  const hexRec = c => { const r = map.hexCity?.(c.id); return r && r.id === c.id ? r : null; };
  const idxOf = new Map(cities.map((c, i) => [c.id, i]));
  const HC = D.hexes.cols, HD = D.hexes.dicts;
  const yieldCols = YIELDS.map(y => HC[y.key]);

  // short names: Latin toponym valid in 117, without disambiguators ("Mediolanum (Gallia Aquitania)" → "Mediolanum")
  const LA_POST117 = /\bAelia\b|Hadrian|Antino|Diocletian|Constantin/i;
  const la117 = c => (c.name_la && !LA_POST117.test(c.name_la) ? c.name_la : null);
  const shortName = c => {
    const n = la117(c) || c.name || c.name_en || c.name_fr || c.id, s = _strip(n);
    if (s === 'Unknown' || s === 'Inconnue') return 'Unknown';
    return s || n;
  };
  // province colour of a city (the map's PROVINCE_PALETTE, by the province of its hex)
  const capCol = new Map();
  const provColor = c => {
    let v = capCol.get(c.id); if (v !== undefined) return v;
    const pi = c.hx !== null && c.hx !== undefined ? HC.province?.[c.hx] : null;
    v = (pi !== null && pi !== undefined ? D.provinceColorByName?.get(HD.province[pi]) : null) || '#8a6a4a';
    if (D.provinceColorByName) capCol.set(c.id, v);
    return v;
  };

  /* ---------- data ---------- */
  let meta = null;
  const rank = new Int32Array(cities.length);
  function computeRanks() {
    const score = cities.map((c, i) => {
      const roles = meta ? (meta.cols.roles[i] || []).map(r => String(r).replace(/\?$/, '')) : [];
      const w = 1 + (roles.includes('caput') ? 9 : 0) + (roles.includes('prov') ? 0.8 : 0) + (roles.includes('conv') || roles.includes('metro') ? 0.3 : 0);
      let s = (c.pop || (c.size ? c.size * 1500 : 0)) * w;
      if (c.active_117 === false || c.empire === false) s *= 0.3;
      return s;
    });
    const order = cities.map((_, i) => i).sort((a, b) => score[b] - score[a] || a - b);
    order.forEach((i, r) => { rank[i] = r; });
  }
  computeRanks();
  RC.load('detail/citymeta').then(j => { meta = j; computeRanks(); map.requestRender(); }).catch(e => console.warn('[citylayer] citymeta unavailable', e));
  const metaOf = id => { if (!meta) return null; const i = cityIdx.get(id); if (i === undefined) return null; const c = meta.cols; return { legal: c.legal[i], roles: c.roles[i] || [], rights: c.rights[i] || [], legions: c.legions[i] || [], fleets: c.fleets[i] || [] }; };

  let M = null; // urban areas
  let townIds = []; // owners of an urban area (= towns drawn by the map)
  let isTown = new Set();
  function initMetro() {
    const mt = map.detail?.metro; if (!mt || M) return M;
    const cc = mt.cities.cols, hh = mt.hexes.cols, byId = new Map();
    for (let ci = 0; ci < mt.cities.n; ci++) byId.set(cc.id[ci], { ci, id: cc.id[ci], hx: cc.hx[ci], radius: cc.radius[ci], in: cc.in[ci], rows: [] });
    for (let r = 0; r < mt.hexes.n; r++) byId.get(cc.id[hh.ci[r]])?.rows.push(r);
    M = { mt, cc, hh, byId, dict: mt.dicts.district };
    townIds = [...byId.values()].filter(m => !m.in && m.rows.length).map(m => m.id);
    isTown = new Set(townIds);
    updateEncart(); return M;
  }
  RC.on('map:detail', () => { initMetro(); map.requestRender(); });

  /** Urban-area info of a city (for the City View and other modules). */
  function areaInfo(id) {
    initMetro(); if (!M) return null;
    const m = M.byId.get(id); if (!m) return null;
    const owner = m.in ? M.byId.get(m.in) : m;
    const rows = owner.rows.map(r => ({
      hx: M.hh.hx[r], d: M.hh.d[r], hyde: M.hh.hyde[r], share: M.hh.share[r], co: M.hh.co[r] || [],
      dist: (M.hh.dist[r] || []).map(([k, pos]) => ({ key: M.dict[k], label: DIST_EN[M.dict[k]] || M.dict[k], pos })),
    }));
    const pos = [0, 0, 0]; rows.forEach(r => r.dist.forEach(d => pos[d.pos]++));
    return { id, owner: owner.id, inOther: !!m.in, n: rows.length, hexes: rows.map(r => r.hx), rows, pos };
  }
  RC.areaInfo = areaInfo;

  /** Yields (modeled) of a city = sum over the hexes of its area (or its single hex). */
  const yCache = new Map();
  function cityYields(c) {
    const key = c.id + (M ? '|m' : '');
    if (yCache.has(key)) return yCache.get(key);
    let hexes = [];
    const a = M && M.byId.get(c.id);
    if (a && !a.in && a.rows.length) hexes = a.rows.map(r => M.hh.hx[r]);
    else if (c.hx !== null && c.hx !== undefined) hexes = [c.hx];
    const v = YIELDS.map((y, k) => hexes.reduce((s, i) => s + (yieldCols[k]?.[i] || 0), 0));
    const res = { v, n: hexes.length, shared: !!(a && a.in) };
    yCache.set(key, res); return res;
  }

  function tagOf(c, mt) {
    if (!mt) return null;
    if (mt.roles.includes('caput')) return 'caput';
    if (mt.roles.includes('prov')) return 'prov';
    if (mt.legions.length) return 'castra';
    if (mt.legal === 'colonia') return 'colonia';
    if (mt.legal === 'municipium') return 'municipium';
    return null;
  }

  /* ---------- text measurement (cached) ---------- */
  const tw = new Map();
  function measure(ctx, font, text, ls = 0) {
    const k = font + '|' + ls + '|' + text; let w = tw.get(k);
    if (w === undefined) { ctx.font = font; if ('letterSpacing' in ctx) ctx.letterSpacing = ls ? ls + 'px' : '0px'; w = ctx.measureText(text).width; if (tw.size > 6000) tw.clear(); tw.set(k, w); }
    return w;
  }
  function setLS(ctx, ls) { if ('letterSpacing' in ctx) ctx.letterSpacing = ls ? ls + 'px' : '0px'; }
  function rr(ctx, x, y, w, hh, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, hh, Math.max(0, Math.min(r, w / 2, hh / 2))) : ctx.rect(x, y, w, hh); }

  /* ---------- per-frame state, caches ---------- */
  let F = { banners: [], unitBanners: [] };
  let selected = null, hoverDistrict = null, hoverId = null, lastView = null;
  const metr = new Map();                 // `${id}|${layout}` → measured banner content
  const sprites = new Map();              // sprite key → {cv, ox, oy, cssW, cssH} (LRU)
  const SPRITE_MAX = 400;
  let fontGen = 0, dataVer = 0;
  const resetCaches = () => { tw.clear(); metr.clear(); for (const o of sprites.values()) o.cv.width = o.cv.height = 0; sprites.clear(); };
  // web fonts arrive after the first frames: measures and sprites painted with a fallback font are redone
  if (document.fonts?.load) {
    const again = () => { resetCaches(); fontGen++; map.requestRender(); };
    Promise.allSettled([document.fonts.load(`600 12px "Cinzel"`), document.fonts.load(`700 8px "Cinzel"`), document.fonts.load(`800 10px "Inter"`)]).then(again);
    document.fonts.addEventListener?.('loadingdone', again);
  }

  /* ---------- "known for" medallion (display rule over sourced data) ---------- */
  // Evidence, per city and product: ancient / modern notes of kind product or resource_site (economy: exports, industry;
  // trade: exports at half weight) weighted by their confidence, resource sites of the urban area (hexes.json resources:
  // 0.5 on the city hex, 0.3 on the ring), the signature personality label (3, e.g. PURPLE DYE). A product needs ≥ 1 point;
  // the city's medallion is the product with the best score × √(Empire total / product total) — the rarity weighting
  // stands in for usaciv's location quotient. No evidence, no medallion.
  let prodBy = null, notesJ = null;
  const areaHexes = c => {
    const a = M && M.byId.get(c.id);
    if (a && !a.in && a.rows.length) return a.rows.map(r => M.hh.hx[r]);
    return c.hx !== null && c.hx !== undefined ? [c.hx] : [];
  };
  function buildProducts() {
    if (!notesJ) return;
    const score = new Map(), ev = new Map();
    const add = (id, k, w, e) => {
      let s = score.get(id); if (!s) { s = {}; score.set(id, s); ev.set(id, {}); }
      s[k] = (s[k] || 0) + w; const E = ev.get(id); (E[k] || (E[k] = [])).push(e);
    };
    for (const [id, arr] of Object.entries(notesJ.notes || {})) {
      if (!Array.isArray(arr) || !cityIdx.has(id)) continue;
      for (const n of arr) {
        if (!n || n.applies_117 === 'no') continue;
        const attr = String(n.attribute || ''), kind = n.kind;
        if (/price|import|cost|tax|wage|salary/i.test(attr)) continue;
        let base = 0;
        if (kind === 'product' || kind === 'resource_site') base = 1;
        else if (kind === 'economy' && /export|industr|manufact|famine|craft|product|famous/i.test(attr)) base = 1;
        else if (kind === 'trade' && /export/i.test(attr)) base = 0.5;
        if (!base) continue;
        const txt = `${attr.replace(/_/g, ' ')} ${n.value ?? ''}`;
        const ks = PROD.filter(p => p.rx.test(txt)); if (!ks.length) continue;
        const w = base * (CONF_W[n.confidence] ?? 0.5) / ks.length;
        for (const p of ks) add(id, p.k, w, { t: String(n.summary_en || n.value || ''), cite: n.cite || '', src: 'note' });
      }
    }
    const RES = HD.resource || [], mask = HC.resources_mask, msc = D.hexes.scales?.resources_mask || 1;
    if (mask) for (const c of cities) {
      if (c.active_117 === false) continue;
      areaHexes(c).forEach((hx, j) => {
        const v = Math.round((mask[hx] || 0) / msc); if (!v) return;
        for (let b = 0; b < RES.length; b++) {
          if (!((v / 2 ** b) & 1)) continue;
          const k = RES_PROD[RES[b]]; if (!k) continue;
          add(c.id, k, j ? 0.3 : 0.5, { t: `${RES[b]}: production / extraction site in ${j ? 'the urban area' : 'the city hex'} (presence attested, exploitation in 117 undated)`, cite: 'hexes.json resources (OxREP, DARMC…)', src: 'res' });
        }
      });
    }
    for (const id of map.townIds?.() || townIds) {
      const r = map.hexCity?.(id); if (!r?.label || !/^(attested|inferred)$/.test(r.label_status || '')) continue;
      const ks = PROD.filter(p => p.rx.test(r.label));
      for (const p of ks) add(id, p.k, 3, { t: r.label_why || r.label, cite: `hexcities label "${r.label}" (${r.label_status})`, src: 'label' });
    }
    const tot = {}; let T = 0;
    for (const s of score.values()) for (const [k, v] of Object.entries(s)) { tot[k] = (tot[k] || 0) + v; T += v; }
    prodBy = new Map();
    for (const [id, s] of score) {
      let best = null;
      for (const [k, v] of Object.entries(s)) { if (v < 1) continue; const q = v * Math.sqrt(T / tot[k]); if (!best || q > best.q) best = { k, v, q }; }
      if (best) prodBy.set(id, { ...PROD_BY[best.k], score: Math.round(best.v * 10) / 10, rarity: Math.round(Math.sqrt(T / tot[best.k]) * 10) / 10, ev: ev.get(id)[best.k] });
    }
    dataVer++; metr.clear(); map.requestRender();
  }
  const loadNotes = () => RC.load('research/city_notes').then(j => { notesJ = j; buildProducts(); }).catch(e => console.warn('[citylayer] city notes unavailable', e));
  RC.on('research:loaded', n => { if (n === 'city_notes') loadNotes(); });
  if (RC.data['research/city_notes']) loadNotes();

  /* ---------- growth / decline chevron (only with attested evidence) ---------- */
  // ▼ (inferred): an attested AD 114–117 event of the research highlights that hit the city (destruction, sack, massacre,
  //   earthquake); ▼▼ when the city itself was sacked or destroyed. ▲ (inferred): a city founded under Trajan
  //   (Hanson start date 98–116; the round "100" only when the Wikidata inception year agrees within 2 years).
  let startYear = null;
  RC.load('explorer').then(j => {
    const ids = j.cols?.city_id || [], sy = j.cols?.start_year || [], inc = j.cols?.wikidata_inception_year || [];
    startYear = new Map(); ids.forEach((id, k) => { if (sy[k] !== null && sy[k] !== undefined) startYear.set(id, { sy: sy[k], inc: inc[k] ?? null }); });
    dataVer++; metr.clear(); map.requestRender();
  }).catch(e => console.warn('[citylayer] explorer.json unavailable (no growth chevrons)', e));
  function trendOf(c) {
    if (!c || c.active_117 === false) return null;
    const fl = RC.stories?.cityFlag?.(c.id);
    if (fl && /destroy|destruction|sack|massacr|earthquake|burnt|burned/i.test(fl.what || '')) {
      return { dir: -1, fast: /sacked|city destroyed|extensive destruction/i.test(fl.what), why: `${fl.what} (AD ${fl.war})`, basis: fl.status || 'attested', cite: fl.cite || 'research highlights' };
    }
    const s = startYear?.get(c.id);
    if (s && s.sy >= 98 && s.sy <= 116 && (s.sy !== 100 || (s.inc !== null && Math.abs(s.inc - 100) <= 2))) {
      return { dir: 1, fast: false, why: `founded c. AD ${s.sy}, under Trajan`, basis: 'attested', cite: `Hanson (2016) start date${s.sy === 100 ? ', Wikidata inception year' : ''}` };
    }
    // a signature city whose sourced label note records a Trajanic foundation (Thamugadi, Colonia Ulpia Traiana…)
    const r = map.hexCity?.(c.id), why = r && r.id === c.id && r.label_status === 'attested' ? String(r.label_why || '') : '';
    if (/founded by Trajan|founded c\.? ?(?:AD )?(?:9[89]|10\d|11[0-6])\b/i.test(why)) {
      return { dir: 1, fast: false, why: why.split(/;|\.\s+(?=[A-Z])/)[0].replace(/\.$/, ''), basis: 'attested', cite: `hexcities label note (${(r.sources || []).filter(x => !/json$/.test(x)).slice(0, 2).join('; ') || 'signature research'})` };
    }
    return null;
  }

  /* ---------- banner content (measured once per city, layout and data version) ---------- */
  const popScore = new Float64Array(cities.length);
  cities.forEach((c, i) => { popScore[i] = (c.pop || (c.size ? c.size * 1500 : 0)) * (c.active_117 === false || c.empire === false ? 0.3 : 1); });
  const popOrder = cities.map((_, i) => i).sort((a, b) => popScore[b] - popScore[a] || (cities[b].size || 0) - (cities[a].size || 0) || (cities[a].id < cities[b].id ? -1 : 1));
  // v7 polish: key cities = provincial capitals + the 2 most populous active cities of each province (by popOrder)
  let keyOrderCache = null;
  const keyOrderOf = () => {
    const ver = `${dataVer}|${meta ? 1 : 0}|${map.townStatus?.()?.settled ? 1 : 0}`;
    if (keyOrderCache && keyOrderCache.ver === ver) return keyOrderCache.list;
    const per = new Map(), out = [];
    for (const i of popOrder) {
      const c = cities[i]; if (c.active_117 === false || c.empire === false || !popScore[i]) continue;
      const own = map.townOwner?.(c.id); if (own && own !== c.id) continue;
      const pk = c.prov ?? c.province, n = per.get(pk) || 0;
      const cap = !!metaOf(c.id)?.roles?.includes('prov');
      if (cap || n < 2) out.push(i);
      per.set(pk, n + 1);
    }
    keyOrderCache = { ver, list: out };
    return out;
  };
  const popFloor = rpx => (rpx >= 70 ? 0 : logInterp(FLOOR_PTS, rpx));
  // name → small-caps runs: capitals, digits and punctuation at full size, lower case drawn as smaller capitals
  const capRuns = name => (String(name).match(/\p{Ll}+|[^\p{Ll}]+/gu) || []).map(t => (/\p{Ll}/u.test(t) ? { t: t.toUpperCase(), big: false } : { t, big: true }));
  function contentOf(ctx, i, L) {
    const c = cities[i], key = c.id + '|' + L.name;
    const ver = `${dataVer}|${fontGen}|${meta ? 1 : 0}|${RC.stories?.cityFlag ? 1 : 0}|${M ? 1 : 0}`;
    let m = metr.get(key); if (m && m.ver === ver) return m;
    const mt = metaOf(c.id), hr = hexRec(c), active = c.active_117 !== false;
    const name = hr?.display_name || shortName(c);
    const runs = capRuns(name); let nameW = 0;
    for (const r of runs) { r.f = `600 ${r.big ? L.big : L.small}px ${FONT_NAME}`; r.w = measure(ctx, r.f, r.t, NAME_LS); nameW += r.w; }
    const caput = !!(mt?.roles.includes('caput')) || c.id === 'roma';
    const prov = !caput && !!(mt?.roles.includes('prov'));
    const mark = caput ? 'laurel' : prov ? 'star' : null;
    // v7 polish: no "·" in an empty cap: a city without a Civ size gets a narrow province-coloured stripe only
    const sizeT = active && c.size ? String(c.size) : '', popF = `800 ${L.pop}px ${SANS}`, sizeW = measure(ctx, popF, sizeT);
    const trend = trendOf(c);
    const capW = sizeT || trend ? Math.ceil(Math.max(L.capMin, sizeW + (trend ? L.chev + 3 : 0) + 13)) : 10;
    const approx = c.coord_approx ? 8 : 0, ruin = (!active || hr?.ruin) ? 10 : 0;
    const nUnits = mt ? mt.legions.length + mt.fleets.length : 0;
    const pip = L === LAY.full && nUnits ? { n: nUnits, leg: mt.legions.length > 0, w: nUnits > 1 ? 24 : 15 } : null;
    const spec = active ? prodBy?.get(c.id) || null : null;
    const plateW = Math.ceil(capW + 6 + (mark ? L.star + 3 : 0) + nameW + 7 + approx + ruin + (pip ? pip.w + 3 : 0) + (spec ? L.spec + 2 : 0));
    const Y = active ? cityYields(c) : null, yf = `700 ${L.yf}px ${SANS}`;
    const items = Y ? Y.v.map((v, k) => [k, v]).filter(([, v]) => v > 0).map(([k, v]) => ({ k, t: String(v), w: measure(ctx, yf, String(v)) })) : [];
    const tierW = items.length ? Math.ceil(items.reduce((s, it) => s + L.yieldIcon + 2 + it.w + L.yieldGap, 0) - L.yieldGap + 18) : 0;
    const label = hr?.label ? String(hr.label).toUpperCase() : null;
    const tabW = label ? Math.ceil(measure(ctx, TAB_FONT, label, 0.5) + 14) : 0;
    const fl = RC.stories?.cityFlag?.(c.id);
    const flag = fl?.label ? { t: `${String(fl.label).toUpperCase()}${fl.war ? ' ' + fl.war : ''}` } : null;
    if (flag) flag.w = Math.ceil(measure(ctx, FLAG_FONT, flag.t, 0.8) + 16);
    m = { ver, c, i, name, runs, nameW, mark, sizeT, popF, sizeW, trend, capW, approx, ruin, pip, spec, plateW, items, yf, tierW, label, tabW, tabCol: label ? tabColor(label) : null, flag, caput, active, sig: hr?.draw === 'signature' || hr?.draw === 'rome', size: c.size || 0 };
    metr.set(key, m); return m;
  }

  /** Banner anchor of city i: the drawing anchor (cell centre / satellite slot / owner's point), dot or tile, Rpx used for
   *  the lift, and whether the drawing is screen-sized (Rome at deep zoom). */
  function anchor(i, view, Rpx) {
    const c = cities[i];
    const own = map.townOwner?.(c.id);
    const t = !own || own === c.id ? view.townDrawn?.(c.id) : null;
    if (t && t.alpha >= 0.5) {
      const W = view.width, H = view.height;
      const huge = t.r > H * 0.3 && t.x > -t.r && t.x < W + t.r && t.y > -t.r && t.y < H + t.r; // on screen and screen-sized
      return { sx: t.x, sy: t.y, dot: false, rp: t.rome ? Math.max(Rpx, t.r) : t.sat ? Rpx * 0.45 : Rpx, huge };
    }
    const p = view.cityPoint?.(c.id) || view.worldToScreen(...cw(i));
    return { sx: p[0], sy: p[1], dot: true, rp: Rpx, huge: false };
  }
  // fixed UI over the map (minimap, lens bar, events chip, lens chip, zoom buttons): banners never hide under it
  function uiBoxes(view) {
    const cv = map.canvas; if (!cv?.getBoundingClientRect) return [];
    const base = cv.getBoundingClientRect(), out = [];
    for (const el of document.querySelectorAll('.mm, .lbar, .st-chip, .cl-area, #map .mbtn, .map-attrib, .topbar__lens')) {
      if (el.hidden || !el.getClientRects().length) continue; // position:fixed (lens chip) has no offsetParent
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
      out.push({ x: r.left - base.left - 4, y: r.top - base.top - 4, w: r.width + 8, h: r.height + 8 });
    }
    out.push({ x: -50, y: view.height - 6, w: view.width + 100, h: 60 });
    return out;
  }
  // horizontal room for plates: the canvas minus open side panels (desktop), like usaciv's bannerBounds
  function bannerBounds(view) {
    let x0 = 0, x1 = view.width;
    const cv = map.canvas; if (!cv?.getBoundingClientRect || innerWidth <= 720) return [x0, x1];
    const base = cv.getBoundingClientRect();
    const Lp = document.getElementById('panel-left'), Rp = document.getElementById('panel-right');
    if (Lp && !Lp.hidden && Lp.offsetWidth) { const r = Lp.getBoundingClientRect(); if (r.left <= base.left + 8 && r.right > base.left) x0 = Math.max(x0, r.right - base.left); }
    if (Rp && !Rp.hidden && Rp.offsetWidth) { const r = Rp.getBoundingClientRect(); if (r.right >= base.right - 8 && r.left < base.right) x1 = Math.min(x1, r.left - base.left); }
    return x1 - x0 > 200 ? [x0, x1] : [0, view.width];
  }
  // top of the free map area (below the top bar when it overlays the canvas)
  function bannerTop() {
    const cv = map.canvas, tb = document.getElementById('topbar'); if (!cv?.getBoundingClientRect || !tb) return 0;
    return Math.max(0, tb.getBoundingClientRect().bottom - cv.getBoundingClientRect().top);
  }
  const isSpill = id => { const r = map.hexCity?.(id); return !!(r && r.id === id && (r.spill || r.variant === 'spill' || r.parent)); };

  /* ---------- 1. layout (z 44: reserves boxes before province names, roads and objects) ---------- */
  let prevBanners = new Set(), prevSlot = new Map(), nextSlot = new Map();
  function layout(ctx, view) {
    initMetro();
    const hp = view.hexPx, W = view.width, H = view.height, Rpx = hp / Math.sqrt(3);
    F = { banners: [], unitBanners: [], hp }; nextSlot = new Map();
    lastView = view;
    areaLayout(view);
    for (const b of uiBoxes(view)) view.reserve(b);
    // drawn towns keep their core free of other cities' banners (the town itself is the city's picture); the most
    // important banners may still cross a neighbour's town; boxes are reserved for later layers after the banners
    const tBoxes = [];
    for (const id of (map.townIds?.().length ? map.townIds() : townIds)) {
      const t = view.townDrawn?.(id);
      if (!t || t.alpha < 0.5) continue;
      const g = t.ground || { rx: t.r, ryTop: t.r, ryBottom: t.r };
      if (g.rx < 6) continue;
      if (t.x < -g.rx || t.x > W + g.rx || t.y < -g.ryBottom || t.y > H + g.ryTop) continue;
      tBoxes.push({ id, town: true, x: t.x - g.rx * 0.9, y: t.y - g.ryTop * 0.9, w: g.rx * 1.8, h: (g.ryTop + g.ryBottom) * 0.9 });
    }
    // a plate may cross a clearly smaller neighbour's town (usaciv lets plates overlap tiles); only towns of at least 60 %
    // of its population keep their core free
    const popOfId = id => { const k = cityIdx.get(id); return k === undefined ? 0 : popScore[k] || 0; };
    const hitTown = (b, id) => { const p0 = popOfId(id) * 0.6; for (const o of tBoxes) if (o.id !== id && b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y && popOfId(o.id) >= p0) return true; return false; };
    const R = ZOOM_RULES, L = hp < R.compactBelow ? LAY.compact : LAY.full, compact = L === LAY.compact;
    const floor = popFloor(Rpx), K = screenAllowance(hp, W, H);
    const tierMax = hp >= R.yields ? clamp(Math.round(W * H / 250000), 3, 7) : 0;
    const focus = selected && RC.isOpen?.('city') ? selected : null; // City View open: other banners fade
    const focusOwner = focus ? (F.areaOwner || map.townOwner?.(focus) || focus) : null;
    const [bx0, bx1] = bannerBounds(view), by0 = bannerTop();
    const hov = !compact ? hoverId : null;
    const hl = RC.state.highlight ? new Set(RC.state.highlight) : null;
    const done = new Set();
    let shown = 0, tiers = 0;
    const keyOrder = keyOrderOf();

    function place(i, force, prio, key = false) {
      const c = cities[i];
      const A = anchor(i, view, Rpx), { sx, sy, dot, rp, huge } = A;
      const lim = force ? 400 : 200;
      if (sx < -lim || sy < -lim * 0.4 || sx > W + lim || sy > H + lim * 0.5) return;
      const m = contentOf(ctx, i, L);
      const isSel = c.id === selected, isHov = c.id === hov;
      const focused = !focus || c.id === focus || c.id === focusOwner;
      let tiered = !compact && m.items.length > 0 && (isSel || isHov || (focus ? focused && hp >= R.yields : tiers < tierMax));
      let withTab = !compact && !!m.label && (!m.flag || !m.flag.t.startsWith(m.label)) && (isSel || isHov || tiered || (m.sig && hp >= R.persSignature) || (m.size >= 14 && hp >= R.persTown));
      const flag = m.flag && (!compact || (force && hp >= 10)) ? m.flag : null;
      let x, y, width, height, above, rect, ptr;
      const geom = () => {
        width = Math.ceil(tiered ? Math.max(m.plateW, m.tierW + 12) : m.plateW);
        height = L.h + (tiered ? L.yieldH - 2 : 0);
        above = (withTab ? TAB_H - 1 : 0) + (flag ? FLAG_H + 1 : 0);
        const cx = huge ? clamp(sx, 160, W - 160) : sx;
        x = Math.round(cx - width / 2); ptr = null;
        // a city near the screen edge (or an open panel) keeps its whole plate in view; the pointer still aims at it
        if (cx >= bx0 - 24 && cx <= bx1 + 24 && bx1 - bx0 > width + 2 * EDGE) {
          const x2 = clamp(x, bx0 + EDGE, bx1 - EDGE - width);
          if (x2 !== x) { x = x2; ptr = 2 * Math.round(clamp(cx - x, 9, width - 9) / 2); } // 2 px steps: fewer sprite repaints
        }
        y = Math.round(sy - Math.max(10, rp * (dot ? 0.55 : 0.75)) - height);
        // a drawing larger than the screen (Rome's model at deep zoom): the plate is pinned near the top edge (QA v6)
        if (huge) y = Math.max(Math.min(y, 132 - height), 76 + above);
        // a city just under the top edge keeps its plate in view (pushed down, the pointer still aims at the city)
        else if (sy >= by0 && sy <= H && y - above < by0 + EDGE) y = Math.round(by0 + EDGE + above);
        const wTop = Math.max(width, withTab ? m.tabW : 0, flag ? flag.w : 0);
        rect = { x: x - (wTop - width) / 2 - GAP_X, y: y - above - GAP_Y, w: wTop + 2 * GAP_X, h: height + POINTER + above + 2 * GAP_Y };
      };
      // a plate shown last frame may touch its neighbours by a few px (positions are rounded: a 1 px step must not
      // evict it); a newcomer needs the full gap
      const inc = prevBanners.has(c.id);
      const free = () => {
        const r = inc ? { x: rect.x + 4, y: rect.y + 3, w: rect.w - 8, h: rect.h - 6 } : rect;
        return !view.collides(r) && (prio || key || (shown < 3 && rank[i] < 40) || !hitTown(r, c.id));
      };
      geom();
      // hysteresis: try last frame's slot first (same tab / tier reductions, same sideways slide), so neighbours do not
      // push each other's plates left and right on alternate frames
      const pv = !force && !huge ? prevSlot.get(c.id) : null; let slotF = 0, kept = false;
      if (pv && !isSel && !isHov) {
        const wt0 = withTab, ti0 = tiered;
        if (!pv.withTab) withTab = false; if (!pv.tiered) tiered = false;
        geom();
        if (pv.f) {
          const dx = Math.round(pv.f * width);
          if (x + dx >= bx0 + EDGE && x + dx + width <= bx1 - EDGE) { x += dx; rect = { ...rect, x: rect.x + dx }; ptr = 2 * Math.round(clamp(sx - x, 9, width - 9) / 2); slotF = pv.f; }
        }
        if (free()) kept = true; else { withTab = wt0; tiered = ti0; slotF = 0; geom(); }
      }
      if (!kept && !free() && withTab && !isSel && !isHov) { withTab = false; geom(); }
      if (!kept && !free() && tiered && !isSel && !isHov) { tiered = false; geom(); }
      // v7 polish: before dropping a city, slide its plate sideways by ±½ and ±¾ of its width (the pointer keeps
      // aiming at the city), as usaciv tries candidate slots
      if (!kept && !free() && !force && !huge) {
        const x0 = x, r0 = { ...rect }, p0 = ptr;
        for (const f of [-0.5, 0.5, -0.75, 0.75]) {
          const dx = Math.round(f * width), cx = sx;
          x = x0 + dx; rect = { ...r0, x: r0.x + dx };
          if (x < bx0 + EDGE || x + width > bx1 - EDGE) continue;
          ptr = 2 * Math.round(clamp(cx - x, 9, width - 9) / 2);
          if (free()) { slotF = f; break; }
        }
        if (!free()) { x = x0; rect = r0; ptr = p0; slotF = 0; }
      }
      if (!free() && !force) return;
      view.reserve(rect); done.add(c.id); nextSlot.set(c.id, { f: slotF, withTab, tiered });
      const onScreen = x + width > 0 && x < W && y + height > 0 && y < H;
      if (!force && onScreen) shown++;
      if (tiered && !isSel && !isHov && onScreen) tiers++;
      // v7 polish: no partial alpha at rest (a half-transparent plate read as a grey "inactive" one)
      let alpha = 1;
      if (!focused && !isHov) alpha *= FOCUS_FADE;
      if (!force && view.isCityDimmed(c.id)) alpha *= 0.5;
      F.banners.push({ m, c, L, x, y, width, height, above, tiered, withTab, flag, ptr, sel: isSel, hov: isHov, alpha });
      view.addHit({ x: x - 1, y: y - above - 1, w: width + 2, h: height + above + POINTER + 2, kind: 'city', id: c.id, obj: c, prio: (c.size || 0) + (force ? 40 : 0), tip: () => bannerTip(c) });
    }

    // 1. pinned: the selected city (and the owner of its lit area), the hovered city: always shown, collisions or not
    const pinned = [selected, F.areaOwner, hov].filter(Boolean);
    for (const id of pinned) { const i = cityIdx.get(id); if (i === undefined || done.has(id)) continue; place(i, true, true); }
    // 2. highlighted cities (Explorer, advisors, tours): before the others, collision-checked, outside the budget
    if (hl) for (const id of hl) {
      const i = cityIdx.get(id); if (i === undefined || done.has(id)) continue;
      const own = map.townOwner?.(id); if (own && own !== id && hl.has(own)) continue;
      place(i, false, true);
    }
    // 3. the others, by population, down to the zoom's population floor, within the screen budget; v7 polish: the
    //    provincial capitals and the 2 largest cities of each province go first (usaciv always shows its top cities)
    const ok = i => {
      const c = cities[i]; if (done.has(c.id)) return false;
      const own = map.townOwner?.(c.id);
      if (own ? own !== c.id : M?.byId.get(c.id)?.in) return false; // co-city: drawn as part of its owner's town
      if (isSpill(c.id)) return false;                               // spill pseudo-cities never get a banner (addendum §5)
      if (view.isCityDimmed(c.id) && hp < 14) return false;
      if (F.areaSet && hp >= 11 && F.areaSet.has(c.hx) && own !== c.id) return false; // absorbed in the lit area
      return true;
    };
    // hysteresis: banners shown last frame are laid out first (same order and rules), so a sub-pixel camera move no
    // longer swaps which of two neighbours keeps its plate (banners blinked while panning / zooming)
    // (and may exceed the screen budget by ~15 %: a newcomer only enters below K, an incumbent leaves above K2)
    const keySet = new Set(keyOrder), K2 = Math.ceil(K * 1.15) + 2;
    for (const i of keyOrder) { if (shown >= K2) break; if (prevBanners.has(cities[i].id) && popScore[i] >= floor && ok(i)) place(i, false, false, true); }
    for (const i of popOrder) { if (shown >= K2 || popScore[i] < floor) break; if (prevBanners.has(cities[i].id) && !keySet.has(i) && ok(i)) place(i, false, false); }
    for (const i of keyOrder) {
      if (shown >= K) break;
      if (popScore[i] < floor) continue;
      if (ok(i)) place(i, false, false, true);
    }
    for (const i of popOrder) {
      if (shown >= K) break;
      if (popScore[i] < floor) break;
      if (ok(i)) place(i, false, false);
    }
    prevBanners = new Set(F.banners.map(b => b.c.id)); prevSlot = nextSlot;
    layoutUnits(ctx, view);
    for (const b of tBoxes) view.reserve(b);
  }

  /* ---------- units ---------- */
  const units = (D.units?.units || []).filter(u => u.placed && u.lon !== null && u.lat !== null);
  const UW = units.map(u => map.project(u.lon, u.lat));
  const uSlot = [], uN = [];
  { const byPos = new Map(); units.forEach((u, k) => { const key = `${u.lon},${u.lat}`; const n = byPos.get(key) || 0; uSlot[k] = n; byPos.set(key, n + 1); });
    units.forEach((u, k) => { uN[k] = byPos.get(`${u.lon},${u.lat}`); }); }
  const unitLabel = (u, short) => {
    if (u.type === 'legion') return short ? (u.numeral || '?') : `LEG. ${u.numeral || ''} ${(u.cognomen || '').toUpperCase()}`.trim();
    const n = u.name.replace(/^Classis\s+/i, '').toUpperCase();
    return short ? `CL. ${n.slice(0, 4)}.` : `CLASSIS ${n}`;
  };
  function layoutUnits(ctx, view) {
    const hp = view.hexPx, W = view.width, H = view.height;
    if (hp < ZOOM_RULES.pennantNumeral) return; // Empire scale: the map's small eagle / anchor symbols only
    const short = hp < ZOOM_RULES.pennantFull;
    const font = `800 ${short ? 8.5 : 9.5}px Inter, system-ui, sans-serif`, ls = 0.6, bh = short ? 13 : 15;
    for (let k = 0; k < units.length; k++) {
      const u = units[k];
      // several units at one camp (e.g. Alexandria): below 48 px a single pennant for the first one + "+N"
      // v7 polish: at every zoom (usaciv: nothing stacked on a city): one pennant per camp, "+N" for the others
      const collapse = uN[k] > 1; if (collapse && uSlot[k] > 0) continue;
      const nU = collapse ? 1 : uN[k], slot = collapse ? 0 : uSlot[k];
      const up2 = view.unitPoint?.(u.id) || view.worldToScreen(UW[k][0], UW[k][1]), [sx, sy] = up2;
      if (sx < -200 || sx > W + 200 || sy < -80 || sy > H + 80) continue;
      const t = unitLabel(u, short) + (collapse ? ` +${uN[k] - 1}` : ''), w = measure(ctx, font, t, ls) + 14;
      let x, y;
      if (hp < 22) {
        const sz = hp < 10 ? 11 : clamp(hp * 0.7, 14, 22), n = uN[k];
        const left = sx - sz * 0.8 - (n - 1) * sz * 0.9 - sz * 0.62 - 4;
        x = left - w; y = sy - sz * 0.7 - bh / 2 + (slot - (nU - 1) / 2) * (bh + 2);
      } else if (up2.onCastra) {
        // on the town's own drawn castra (castrum archetype): the pennant flies just above the camp
        x = sx - w / 2; y = sy - bh - 6 - slot * (bh + 2);
      } else {
        // stack of pennants under the group of camps (the map draws the castra side by side, left of the point)
        const size = clamp(hp * 0.42, 26, 120);
        const cx = sx - size * 0.55;
        x = cx - w / 2; y = sy + size * 0.5 + slot * (bh + 2);
      }
      let box = { x: x - 1, y: y - 1, w: w + 2, h: bh + 2 };
      if (view.collides(box)) {
        if (hp < 30) continue; // never squeezed in at mid zoom
        const y0 = y; let ok = false;
        for (const dy of [1, 2, -1, -2]) { y = y0 + dy * (bh + 2); box = { x: x - 1, y: y - 1, w: w + 2, h: bh + 2 }; if ((ok = !view.collides(box))) break; }
        if (!ok) continue;
      }
      view.reserve(box);
      F.unitBanners.push({ u, t, x, y, w, bh, font, ls, alpha: clamp((hp - ZOOM_RULES.pennantNumeral) / 3, 0, 1) });
      view.addHit({ x, y, w, h: bh, kind: 'unit', id: u.id, obj: u });
    }
    // local zoom: hides the map's own text label under each castra (replaced by the pennants above)
    if (hp >= 48) for (let k = 0; k < units.length; k++) {
      const up3 = view.unitPoint?.(units[k].id) || view.worldToScreen(UW[k][0], UW[k][1]), [sx, sy] = up3;
      if (up3.onCastra || sx < -200 || sx > W + 200 || sy < -80 || sy > H + 80) continue;
      const leg = units[k].type === 'legion', size = leg ? clamp(hp * 0.42, 26, 120) : clamp(hp * 0.34, 22, 90);
      const x = sx - size * 0.55 - (uSlot[k] - (uN[k] - 1) / 2) * size * 0.9;
      view.reserve({ x: x - 70, y: sy + size * 0.57 - 1, w: 140, h: 15 });
    }
  }
  function drawUnitBanner(ctx, b) {
    const leg = b.u.type === 'legion';
    const { x, y, w, bh } = b;
    ctx.save(); ctx.globalAlpha = b.alpha;
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1;
    ctx.beginPath(); // swallow-tailed pennant
    ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - 5, y + bh / 2); ctx.lineTo(x + w, y + bh); ctx.lineTo(x, y + bh); ctx.closePath();
    ctx.fillStyle = leg ? '#8c1c24' : '#1d3f66'; ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 1; ctx.strokeStyle = leg ? '#e0b85a' : '#a9c1d6'; ctx.stroke();
    ctx.fillStyle = leg ? '#f6d77a' : '#e7eef5'; ctx.font = b.font; setLS(ctx, b.ls);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(b.t, x + 5, y + bh / 2 + 0.5); setLS(ctx, 0);
    ctx.restore();
  }

  /* ---------- 2. banners (z 71, above the city dots): painted into sprites, then blitted ---------- */
  function ribbonPath(ctx, x, y, w, hh) { // notched ribbon
    const n = 4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - n, y + hh / 2); ctx.lineTo(x + w, y + hh); ctx.lineTo(x, y + hh); ctx.lineTo(x + n, y + hh / 2); ctx.closePath();
  }
  const vGrad = (ctx, y0, y1, cols) => { const g = ctx.createLinearGradient(0, y0, 0, y1); cols.forEach((c, k) => g.addColorStop(k / (cols.length - 1), c)); return g; };
  /** Metal rim lit from above around a dark well; returns the well rectangle [x, y, w, h, r]. */
  function metalFrame(ctx, x, y, w, hh, r, metal, well) {
    rr(ctx, x, y, w, hh, r); ctx.fillStyle = vGrad(ctx, y, y + hh, metal); ctx.fill();
    rr(ctx, x - 0.5, y - 0.5, w + 1, hh + 1, r + 0.5); ctx.lineWidth = 1; ctx.strokeStyle = INK; ctx.stroke();
    const b = 1.5, wr = [x + b, y + b, w - 2 * b, hh - 2 * b, Math.max(1, r - b)];
    rr(ctx, ...wr); ctx.fillStyle = vGrad(ctx, wr[1], wr[1] + wr[3], well); ctx.fill();
    ctx.lineWidth = 0.8; // inner bevel: shade under the top rim, a faint light line above the bottom one
    ctx.beginPath(); ctx.moveTo(wr[0] + wr[4], wr[1] + 0.4); ctx.lineTo(wr[0] + wr[2] - wr[4], wr[1] + 0.4); ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(wr[0] + wr[4], wr[1] + wr[3] - 0.4); ctx.lineTo(wr[0] + wr[2] - wr[4], wr[1] + wr[3] - 0.4); ctx.strokeStyle = 'rgba(255,232,186,.13)'; ctx.stroke();
    return wr;
  }
  /** Text with a 1 px drop shadow. */
  function shadowText(ctx, t, x, y, col) { ctx.fillStyle = 'rgba(0,0,0,.72)'; ctx.fillText(t, x, y + 1); ctx.fillStyle = col; ctx.fillText(t, x, y); }
  function starPath(ctx, cx, cy, r) {
    ctx.beginPath();
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, q = k & 1 ? r * 0.44 : r; k ? ctx.lineTo(cx + q * Math.cos(a), cy + q * Math.sin(a)) : ctx.moveTo(cx + q * Math.cos(a), cy + q * Math.sin(a)); }
    ctx.closePath();
  }
  /** Laurel (Rome): two curved sprays of leaves open at the top. */
  function laurel(ctx, cx, cy, s) {
    ctx.save(); ctx.translate(cx, cy);
    for (const side of [-1, 1]) for (let k = 0; k < 4; k++) {
      const a = Math.PI / 2 + side * (0.35 + k * 0.42), x = Math.cos(a) * s * 0.42, y = Math.sin(a) * s * 0.42 - s * 0.04;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a + side * Math.PI / 2 - side * 0.5);
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.19, s * 0.085, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#f1c95a'; ctx.fill(); ctx.lineWidth = 0.5; ctx.strokeStyle = 'rgba(60,36,6,.8)'; ctx.stroke(); ctx.restore();
    }
    ctx.restore();
  }
  /** Growth / decline mark centred at (cx, cy), s px wide: ▲ / ▼ chevron, doubled when the change is sharp. */
  function trendMark(ctx, cx, cy, s, tr) {
    const up = tr.dir > 0, n = tr.fast ? 2 : 1, hh = s * (n === 2 ? 0.34 : 0.48), d = up ? 1 : -1;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const oy = n === 2 ? (k - 0.5) * hh * 1.25 : 0, tip = cy + oy - d * hh / 2, back = cy + oy + d * hh / 2;
      ctx.moveTo(cx - s / 2, back); ctx.lineTo(cx, tip); ctx.lineTo(cx + s / 2, back);
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = 3.6; ctx.strokeStyle = 'rgba(12,8,4,.85)'; ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = up ? '#8fe07a' : '#ff8a72'; ctx.stroke();
  }
  /** Product glyph (cream on the medallion), r = disc radius. */
  function glyph(ctx, g, cx, cy, r, ink = '#fff2d2') {
    const s = r * 0.62; ctx.save(); ctx.translate(cx, cy); ctx.fillStyle = ink; ctx.strokeStyle = ink; ctx.lineWidth = Math.max(0.9, r * 0.13); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const P = () => ctx.beginPath();
    switch (g) {
      case 'shell': // murex: spiral cone with spines
        P(); ctx.moveTo(-s * 0.2, -s); ctx.lineTo(s * 0.55, -s * 0.1); ctx.quadraticCurveTo(s * 0.5, s * 0.75, -s * 0.15, s * 0.9); ctx.quadraticCurveTo(-s * 0.7, s * 0.3, -s * 0.2, -s); ctx.fill();
        P(); for (let k = 0; k < 3; k++) { const y = -s * 0.45 + k * s * 0.45; ctx.moveTo(-s * 0.35, y); ctx.lineTo(-s * 0.75, y - s * 0.12); ctx.moveTo(s * 0.4, y + s * 0.05); ctx.lineTo(s * 0.8, y - s * 0.05); } ctx.stroke(); break;
      case 'fish':
        P(); ctx.ellipse(-s * 0.15, 0, s * 0.62, s * 0.36, 0, 0, Math.PI * 2); ctx.fill();
        P(); ctx.moveTo(s * 0.35, 0); ctx.lineTo(s * 0.95, -s * 0.42); ctx.lineTo(s * 0.95, s * 0.42); ctx.closePath(); ctx.fill(); break;
      case 'ingot':
        P(); ctx.moveTo(-s * 0.95, s * 0.5); ctx.lineTo(s * 0.95, s * 0.5); ctx.lineTo(s * 0.6, -s * 0.35); ctx.lineTo(-s * 0.6, -s * 0.35); ctx.closePath(); ctx.fill(); break;
      case 'vessel': // bronze krater
        P(); ctx.moveTo(-s * 0.8, -s * 0.7); ctx.lineTo(s * 0.8, -s * 0.7); ctx.quadraticCurveTo(s * 0.7, s * 0.35, s * 0.15, s * 0.45); ctx.lineTo(s * 0.35, s * 0.85); ctx.lineTo(-s * 0.35, s * 0.85); ctx.lineTo(-s * 0.15, s * 0.45); ctx.quadraticCurveTo(-s * 0.7, s * 0.35, -s * 0.8, -s * 0.7); ctx.fill(); break;
      case 'column':
        ctx.fillRect(-s * 0.75, -s * 0.9, s * 1.5, s * 0.28); ctx.fillRect(-s * 0.75, s * 0.62, s * 1.5, s * 0.28); ctx.fillRect(-s * 0.42, -s * 0.62, s * 0.84, s * 1.24); break;
      case 'wheat':
        P(); ctx.moveTo(0, s); ctx.lineTo(0, -s * 0.95); ctx.stroke();
        for (let k = 0; k < 4; k++) { const y = -s * 0.75 + k * s * 0.38; for (const sd of [-1, 1]) { P(); ctx.ellipse(sd * s * 0.26, y, s * 0.24, s * 0.12, sd * -0.6, 0, Math.PI * 2); ctx.fill(); } } break;
      case 'olive':
        P(); ctx.ellipse(-s * 0.2, s * 0.2, s * 0.42, s * 0.55, 0.5, 0, Math.PI * 2); ctx.fill();
        P(); ctx.ellipse(s * 0.45, -s * 0.5, s * 0.5, s * 0.18, -0.7, 0, Math.PI * 2); ctx.fill(); break;
      case 'grapes':
        for (const [x, y] of [[-0.42, -0.4], [0, -0.4], [0.42, -0.4], [-0.21, 0.02], [0.21, 0.02], [0, 0.44]]) { P(); ctx.arc(x * s, y * s + s * 0.15, s * 0.22, 0, Math.PI * 2); ctx.fill(); }
        P(); ctx.moveTo(0, -s * 0.5); ctx.lineTo(s * 0.2, -s * 0.95); ctx.stroke(); break;
      case 'beaker':
        P(); ctx.moveTo(-s * 0.55, -s * 0.85); ctx.lineTo(s * 0.55, -s * 0.85); ctx.lineTo(s * 0.35, s * 0.85); ctx.lineTo(-s * 0.35, s * 0.85); ctx.closePath(); ctx.stroke();
        ctx.globalAlpha *= 0.7; P(); ctx.moveTo(-s * 0.45, -s * 0.1); ctx.lineTo(s * 0.45, -s * 0.1); ctx.lineTo(s * 0.35, s * 0.85); ctx.lineTo(-s * 0.35, s * 0.85); ctx.closePath(); ctx.fill(); break;
      case 'bolt': // folded cloth
        ctx.fillRect(-s * 0.85, -s * 0.6, s * 1.7, s * 0.5); ctx.fillRect(-s * 0.85, s * 0.1, s * 1.7, s * 0.5); break;
      case 'skein':
        P(); ctx.arc(0, 0, s * 0.72, 0, Math.PI * 2); ctx.stroke(); P(); ctx.moveTo(-s * 0.5, -s * 0.5); ctx.lineTo(s * 0.5, s * 0.5); ctx.moveTo(-s * 0.7, 0); ctx.lineTo(s * 0.7, 0); ctx.stroke(); break;
      case 'pot': // amphora
        P(); ctx.moveTo(-s * 0.18, -s * 0.95); ctx.lineTo(s * 0.18, -s * 0.95); ctx.lineTo(s * 0.2, -s * 0.6); ctx.quadraticCurveTo(s * 0.75, -s * 0.35, s * 0.4, s * 0.45); ctx.lineTo(0, s * 0.98); ctx.lineTo(-s * 0.4, s * 0.45); ctx.quadraticCurveTo(-s * 0.75, -s * 0.35, -s * 0.2, -s * 0.6); ctx.closePath(); ctx.fill(); break;
      case 'scroll':
        ctx.fillRect(-s * 0.6, -s * 0.55, s * 1.2, s * 1.1); P(); ctx.arc(-s * 0.6, 0, s * 0.22, 0, Math.PI * 2); ctx.arc(s * 0.6, 0, s * 0.22, 0, Math.PI * 2); ctx.fill(); break;
      case 'crystal':
        for (const [x, y, z] of [[-0.35, 0.2, 0.5], [0.3, 0.3, 0.42], [0, -0.35, 0.46]]) { ctx.save(); ctx.translate(x * s, y * s); ctx.rotate(Math.PI / 4); ctx.fillRect(-z * s / 2, -z * s / 2, z * s, z * s); ctx.restore(); } break;
      default: P(); ctx.arc(0, 0, s * 0.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function medallion(ctx, cx, cy, d, spec) {
    const r = d / 2;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 2; ctx.shadowOffsetY = 1;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = vGrad(ctx, cy - r, cy + r, BRONZE); ctx.fill(); ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.lineWidth = 0.8; ctx.strokeStyle = INK; ctx.stroke();
    const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(0.55, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.4)');
    ctx.beginPath(); ctx.arc(cx, cy, r - 1.4, 0, Math.PI * 2); ctx.fillStyle = spec.col; ctx.fill(); ctx.fillStyle = g; ctx.fill();
    glyph(ctx, spec.g, cx, cy, r - 1.4, spec.ink);
  }
  /** Type tab: a small bronze-edged ribbon above the plate (its foot tucks under the plate's top rim). */
  function paintTab(ctx, ox, oy, W, m) {
    const tw = m.tabW, x = Math.round(ox + (W - tw) / 2), y = oy - TAB_H + 1;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1;
    rr(ctx, x, y, tw, TAB_H + 4, 3.5); ctx.fillStyle = vGrad(ctx, y, y + TAB_H + 4, BRONZE); ctx.fill(); ctx.restore();
    rr(ctx, x + 1.2, y + 1.2, tw - 2.4, TAB_H + 2, 2.6); ctx.fillStyle = m.tabCol; ctx.fill();
    ctx.fillStyle = vGrad(ctx, y + 1, y + TAB_H * 0.55, ['rgba(255,255,255,.22)', 'rgba(255,255,255,0)']); ctx.fill();
    ctx.font = TAB_FONT; setLS(ctx, 0.5); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    shadowText(ctx, m.label, x + tw / 2 + 0.25, y + 1.2 + (TAB_H - 1.2) / 2 + 0.4, '#fff2d6'); setLS(ctx, 0);
  }
  /** Paint one banner with its plate's top-left corner at (ox, oy). */
  function paintBanner(ctx, ox, oy, b) {
    const m = b.m, L = b.L, W = b.width, NH = L.h, c = m.c, active = m.active, p = paths();
    const metal = !active ? GREY : b.sel || m.caput ? GOLD : BRONZE;
    const tierH = b.tiered ? L.yieldH : 0, bottom = oy + NH + (tierH ? tierH - 2 : 0);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    // AD 114–117 flag ribbon on top, then the type tab (painted first: the plate covers its foot)
    if (b.flag) {
      const fw = b.flag.w, fx = Math.round(ox + (W - fw) / 2), fy = oy - b.above;
      ribbonPath(ctx, fx, fy, fw, FLAG_H); ctx.fillStyle = TAGS.flag.bg; ctx.fill(); ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(240,214,150,.8)'; ctx.stroke();
      ctx.font = FLAG_FONT; setLS(ctx, 0.8); ctx.textAlign = 'center'; ctx.fillStyle = TAGS.flag.fg; ctx.fillText(b.flag.t, fx + fw / 2 + 0.5, fy + FLAG_H / 2 + 0.5); setLS(ctx, 0); ctx.textAlign = 'left';
    }
    if (b.withTab) paintTab(ctx, ox, oy, W, m);
    // soft drop shadow under both tiers
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 2; ctx.fillStyle = 'rgba(0,0,0,.9)';
    rr(ctx, ox, oy, W, NH, 5); ctx.fill();
    const tW = Math.min(W - 10, m.tierW), tX = ox + (W - tW) / 2;
    if (tierH) { rr(ctx, tX, oy + NH - 4, tW, tierH + 2, 4); ctx.fill(); }
    ctx.restore();
    if (b.sel || b.hov) { // glow
      ctx.save(); ctx.shadowColor = b.sel ? 'rgba(255,214,110,.95)' : 'rgba(255,240,200,.7)'; ctx.shadowBlur = 7;
      rr(ctx, ox - 1, oy - 1, W + 2, NH + 2, 6); ctx.lineWidth = b.sel ? 2 : 1.4; ctx.strokeStyle = b.sel ? 'rgba(255,226,140,.95)' : 'rgba(255,240,205,.75)'; ctx.stroke(); ctx.restore();
    }
    // pointer down to the city
    const pcx = ox + (b.ptr == null ? W / 2 : b.ptr);
    ctx.beginPath(); ctx.moveTo(pcx - 4.5, bottom - 1); ctx.lineTo(pcx + 4.5, bottom - 1); ctx.lineTo(pcx, bottom + POINTER); ctx.closePath();
    ctx.fillStyle = vGrad(ctx, bottom - 1, bottom + POINTER, [metal[1], metal[2]]); ctx.fill(); ctx.lineWidth = 0.8; ctx.strokeStyle = INK; ctx.stroke();
    // lower tier: the yield row tucked under the plate
    if (tierH) {
      const [ix, iy, iw, ih] = metalFrame(ctx, tX, oy + NH - 4, tW, tierH + 2, 4, [metal[1], metal[2], metal[2]], ['#0c1118', '#141c26']);
      ctx.save(); rr(ctx, ix, iy, iw, ih, 3); ctx.clip();
      const cy = iy + 2 + (ih - 2) / 2; let xx = tX + (tW - (m.tierW - 18)) / 2;
      ctx.font = m.yf; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      m.items.forEach((it, n) => {
        if (n) { const dx = xx - L.yieldGap / 2; ctx.beginPath(); ctx.moveTo(dx, cy - 1.7); ctx.lineTo(dx + 1.7, cy); ctx.lineTo(dx, cy + 1.7); ctx.lineTo(dx - 1.7, cy); ctx.closePath(); ctx.fillStyle = 'rgba(201,164,92,.55)'; ctx.fill(); }
        const yi = p.yields[it.k], r = L.yieldIcon / 2;
        ctx.beginPath(); ctx.arc(xx + r, cy, r, 0, Math.PI * 2); ctx.fillStyle = yi.color; ctx.fill();
        ctx.save(); ctx.translate(xx + r - r * 0.8, cy - r * 0.8); ctx.scale(r * 1.6 / 16, r * 1.6 / 16); ctx.fillStyle = '#fff'; ctx.fill(yi.path); ctx.restore();
        shadowText(ctx, it.t, xx + L.yieldIcon + 2, cy + 0.5, '#efe4c8');
        xx += L.yieldIcon + 2 + it.w + L.yieldGap;
      });
      ctx.restore();
    }
    // the plate
    const [ix, iy, iw, ih, ir] = metalFrame(ctx, ox, oy, W, NH, 5, metal, active ? ['#2b3849', '#18212d', '#0e141b'] : ['#46433f', '#353330', '#2a2826']);
    ctx.save(); rr(ctx, ix, iy, iw, ih, ir); ctx.clip();
    // province-coloured cap with a chevron edge pointing at the name
    const col = active ? provColor(c) : '#6d6a64', cx1 = ox + m.capW, chev = Math.min(5, NH * 0.24);
    const capPath = () => { ctx.beginPath(); ctx.moveTo(ix - 1, iy - 1); ctx.lineTo(cx1 - chev, iy - 1); ctx.lineTo(cx1, iy + ih / 2); ctx.lineTo(cx1 - chev, iy + ih + 1); ctx.lineTo(ix - 1, iy + ih + 1); ctx.closePath(); };
    capPath(); ctx.fillStyle = col; ctx.fill();
    ctx.fillStyle = vGrad(ctx, iy, iy + ih, ['rgba(255,255,255,.3)', 'rgba(255,255,255,.04)', 'rgba(0,0,0,.28)']); ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.beginPath(); ctx.moveTo(cx1 - chev + 0.8, iy - 1); ctx.lineTo(cx1 + 0.8, iy + ih / 2); ctx.lineTo(cx1 - chev + 0.8, iy + ih + 1); ctx.stroke();
    ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.moveTo(cx1 - chev - 0.9, iy - 1); ctx.lineTo(cx1 - 0.9, iy + ih / 2); ctx.lineTo(cx1 - chev - 0.9, iy + ih + 1); ctx.stroke();
    // Civ size + growth / decline chevron
    const midY = oy + NH / 2;
    ctx.font = m.popF; ctx.textAlign = 'left';
    const grp = m.sizeW + (m.trend ? L.chev + 3 : 0), sx0 = Math.round(ox + (m.capW - chev * 0.5) / 2 + 0.5 - grp / 2);
    ctx.lineWidth = 2.4; ctx.strokeStyle = 'rgba(10,8,6,.55)'; ctx.strokeText(m.sizeT, sx0, midY + 0.5); ctx.fillStyle = '#fffaf0'; ctx.fillText(m.sizeT, sx0, midY + 0.5);
    if (m.trend) trendMark(ctx, sx0 + m.sizeW + 3 + L.chev / 2, midY, L.chev, m.trend);
    // name in small caps, centred between the cap and the medallion
    const nx0 = cx1 + 6, nx1 = ox + W - 5 - (m.spec ? L.spec + 2 : 0) - (m.pip ? m.pip.w + 3 : 0) - m.approx - m.ruin;
    const nameW = m.nameW + (m.mark ? L.star + 3 : 0);
    let x = Math.max(nx0, Math.round((nx0 + nx1) / 2 - nameW / 2));
    if (m.mark === 'star') { const r = L.star / 2; starPath(ctx, x + r, midY + 0.8, r); ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fill(); starPath(ctx, x + r, midY, r); ctx.fillStyle = vGrad(ctx, midY - r, midY + r, ['#fff3b8', '#e6b23c', '#a8761c']); ctx.fill(); x += L.star + 3; }
    else if (m.mark === 'laurel') { laurel(ctx, x + L.star / 2, midY + 0.5, L.star * 1.15); x += L.star + 3; }
    const nameCol = !active ? '#cfcac0' : b.sel ? '#ffeaa6' : m.caput ? '#ffe9a8' : '#f4e8c8';
    const base = Math.round(midY + L.big * 0.36); // small caps share one baseline (≈ 0.7 cap height under the centre)
    ctx.textBaseline = 'alphabetic'; setLS(ctx, NAME_LS);
    for (const r of m.runs) { ctx.font = r.f; shadowText(ctx, r.t, x, base, nameCol); x += r.w; }
    setLS(ctx, 0); ctx.textBaseline = 'middle'; x += 4;
    if (m.ruin) { ctx.fillStyle = '#bdb6aa'; ctx.fillRect(x, oy + NH * 0.35, 2.4, NH * 0.4); ctx.fillRect(x + 4, oy + NH * 0.5, 2.4, NH * 0.25); ctx.fillRect(x - 1, oy + NH * 0.75, 8.5, 1.4); x += m.ruin; }
    if (m.approx) { ctx.font = `800 ${L.big}px ${SANS}`; ctx.fillStyle = '#f3d27a'; ctx.fillText('?', x, midY + 0.5); x += m.approx; }
    if (m.pip) {
      const pw = m.pip.w, ph = NH - 7, yy = oy + 3.5;
      rr(ctx, x, yy, pw, ph, ph / 2); ctx.fillStyle = m.pip.leg ? '#8c1c24' : '#1d3f66'; ctx.fill(); ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(240,214,150,.7)'; ctx.stroke();
      ctx.save(); ctx.translate(x + 1.5, yy + 0.5); ctx.scale((ph - 1) / 24, (ph - 1) / 24); ctx.fillStyle = m.pip.leg ? '#f6d77a' : '#e7eef5'; ctx.fill(m.pip.leg ? p.legion : p.anchor); ctx.restore();
      if (m.pip.n > 1) { ctx.font = `800 9.5px ${SANS}`; ctx.fillStyle = '#fbe7b0'; ctx.fillText(String(m.pip.n), x + ph + 1, yy + ph / 2 + 0.5); }
    }
    ctx.restore();
    // "known for" medallion set into the right end of the plate
    if (m.spec) medallion(ctx, ox + W - 2.5 - L.spec / 2, midY, L.spec, m.spec);
  }

  function spriteOf(b, scale) {
    const m = b.m;
    const key = `${m.c.id}|${b.L.name}|${m.ver}|${b.tiered ? 1 : 0}${b.withTab ? 1 : 0}${b.sel ? 1 : 0}${b.hov ? 1 : 0}|${b.flag ? 1 : 0}|${b.ptr ?? ''}|${b.width}|${scale}|${provColor(m.c)}`;
    let sp = sprites.get(key);
    if (sp) { sprites.delete(key); sprites.set(key, sp); return sp; }
    const wTop = Math.max(b.width, b.withTab ? m.tabW : 0, b.flag ? b.flag.w : 0);
    const ox = PAD + Math.round((wTop - b.width) / 2), oy = PAD + b.above;
    const cssW = wTop + 2 * PAD, cssH = b.above + b.height + POINTER + 2 * PAD;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(cssW * scale); cv.height = Math.ceil(cssH * scale);
    const c = cv.getContext('2d'); if (!c) return null;
    c.scale(scale, scale); paintBanner(c, ox, oy, b);
    sp = { cv, ox, oy, cssW, cssH };
    sprites.set(key, sp); if (sprites.size > SPRITE_MAX) { const k0 = sprites.keys().next().value; const o = sprites.get(k0); sprites.delete(k0); o.cv.width = o.cv.height = 0; }
    return sp;
  }
  function drawBanners(ctx) {
    const t = ctx.getTransform?.(), sa = t ? Math.hypot(t.a, t.b) : 1;
    const scale = Math.max(1, Math.round(sa * 4) / 4);
    for (let k = F.banners.length - 1; k >= 0; k--) {
      const b = F.banners[k]; if (b.alpha < 0.02) continue;
      ctx.globalAlpha = b.alpha;
      const sp = spriteOf(b, scale);
      if (sp) {
        let dx = b.x - sp.ox, dy = b.y - sp.oy;
        if (t && !t.b && !t.c && t.a > 0 && t.d > 0) { dx = (Math.round(t.a * dx + t.e) - t.e) / t.a; dy = (Math.round(t.d * dy + t.f) - t.f) / t.d; } // device-pixel aligned
        ctx.drawImage(sp.cv, dx, dy, sp.cssW, sp.cssH);
      } else { ctx.save(); paintBanner(ctx, b.x, b.y, b); ctx.restore(); }
    }
    ctx.globalAlpha = 1;
  }

  /** "Known for" of a city: {k, label, col, score, rarity, ev:[{t, cite, src}]} or null. */
  const knownFor = id => (prodBy ? prodBy.get(id) || null : null);
  function bannerTip(c) {
    const mt = metaOf(c.id);
    let s = `<div class="tt__title">${esc(c.name_en || c.name)}${c.name_la && c.name_la !== (c.name_en || c.name) ? ` <span class="tt__latin">${esc(_strip(c.name_la))}</span>` : ''}</div>`;
    s += `<div class="tt__sub">${esc(c.province || '')}</div>`;
    // the story first (AD 114–117 flag, rank, what the ancients say), then the figures
    s += RC.stories?.cityHoverHTML?.(c.id) || '';
    if (c.pop) { const st = c.pop >= 10000 ? 1000 : 100; s += `<div class="tt__row"><span class="tt__k">Population</span> <b>c. ${fmtNum(Math.round(c.pop / st) * st)}</b> ${badgeHTML(c.pop_status, { sources: 'cities', full: false, note: `Estimate: ${fmtNum(c.pop)} (rounded here).` })}${c.size ? ` <span class="tt__k">· size</span> <b>${c.size}</b> ${badgeHTML('modeled', { sources: 'cities', full: false, note: 'Size = f(population), published rule ("?").' })}` : ''}</div>`; }
    const tr = trendOf(c);
    if (tr) s += `<div class="tt__row"><span class="tt__k">Trend</span> <b class="cl-trend cl-trend--${tr.dir > 0 ? 'up' : 'down'}">${tr.dir > 0 ? '▲ new foundation' : tr.fast ? '▼▼ hard hit' : '▼ setback'}</b> ${badgeHTML('inferred', { full: false, note: `Chevron inferred from ${tr.basis} evidence: ${tr.why}. Source: ${tr.cite}. No chevron where there is no such evidence.` })} <span class="cl-kf">${esc(tr.why)}</span></div>`;
    const kf = c.active_117 !== false ? knownFor(c.id) : null;
    if (kf) {
      const ev = kf.ev.filter(e => e.src !== 'res').slice(0, 2), nRes = kf.ev.filter(e => e.src === 'res').length;
      const lines = ev.map(e => `${esc(e.t.length > 110 ? e.t.slice(0, 107) + '…' : e.t)}${e.cite ? ` <i>(${esc(e.cite)})</i>` : ''}`);
      if (nRes) lines.push(`${nRes} production site${nRes > 1 ? 's' : ''} in the urban area <i>(hexes.json resources, undated)</i>`);
      s += `<div class="tt__row"><span class="tt__k">Known for</span> <b>${esc(kf.label)}</b> ${badgeHTML('inferred', { full: false, note: `Medallion chosen by a display rule (score ${kf.score}, rarity ×${kf.rarity}): sourced notes, resource sites of the urban area and signature labels, weighted by how rare the product is in the Empire.` })}<div class="cl-kf">${lines.join('<br>')}</div></div>`;
    }
    if (mt) {
      const tag = tagOf(c, mt);
      if (tag) s += `<div class="tt__row"><span class="tt__k">Tag</span> <b>${TAGS[tag].t}</b> ${badgeHTML('attested', { sources: tag === 'castra' ? 'legions_117' : 'cities', full: false, note: TAGS[tag].why })}</div>`;
      if (mt.legal) s += `<div class="tt__row"><span class="tt__k">Status</span> ${esc((LEGAL[mt.legal.replace(/\?$/, '')] || mt.legal) + (mt.legal.endsWith('?') ? ' (uncertain)' : ''))}</div>`;
      const roles = mt.roles.map(r => (ROLE_EN[r.replace(/\?$/, '')] || r) + (r.endsWith('?') ? ' (uncertain)' : ''));
      if (roles.length) s += `<div class="tt__row"><span class="tt__k">Role</span> ${esc(roles.join(' · '))}</div>`;
      const legs = mt.legions.map(id => D.unitById?.get(id)?.name).filter(Boolean), fl = mt.fleets.map(id => D.unitById?.get(id)?.name).filter(Boolean);
      if (legs.length || fl.length) s += `<div class="tt__row"><span class="tt__k">Garrison 117</span> ${esc([...legs, ...fl].join(', '))} ${badgeHTML('attested', { sources: 'legions_117', full: false })}</div>`;
    }
    s += RC.features?.cityHoverHTML?.(c.id, { civic: !mt?.legal }) || ''; // v8 Roman world: walls, aqueducts (civic status if not shown above)
    if (c.active_117 !== false) {
      const Y = cityYields(c);
      if (Y.n) s += `<div class="tt__row"><span class="tt__k">Yields</span> ${YIELDS.map((y, k) => `<span class="cl-ty" style="color:${y.color}">${YSHORT[y.key] || y.label} <b>${Y.v[k]}</b></span>`).join(' ')} ${badgeHTML('modeled', { full: false, sources: 'hyde32;monuments;cult_sites;coin_hoards;oxrep_mines', note: 'Sum of the 0–8 yields of the hexes of the urban area (rules: "?").' })}</div>`;
    }
    if (c.not_117) s += `<div class="tt__note tt__note--warn">${esc(c.not_117_en || c.not_117)}</div>`;
    if (c.coord_approx) s += `<div class="tt__note tt__note--warn">Approximate position.</div>`;
    s += `<div class="tt__foot">Banner drawn above the hex centre (modeled position) · click to open the City View</div>`;
    return s;
  }

  /* ---------- 3. selected urban area (layout z 44, highlight z 62) ---------- */
  // The map lights up the area (gold outline). Districts are NOT drawn on the map (tooltip + City View); only the
  // hexes hovered in the City View (district:hover) are highlighted here.
  function areaLayout(view) {
    F.areaSet = null; F.areaOwner = null; F.area = null;
    if (!selected || !initMetro()) return;
    const info = areaInfo(selected); if (!info) return;
    F.areaSet = new Set(info.hexes); F.areaOwner = info.owner; F.area = info;
  }
  function drawArea(ctx, view) {
    const info = F.area; if (!info || !hoverDistrict) return;
    if (hoverDistrict.city !== selected && hoverDistrict.city !== info.owner) return;
    const hp = view.hexPx;
    const hx = hoverDistrict.district ? info.rows.filter(r => r.dist.some(d => d.key === hoverDistrict.district)).map(r => r.hx) : info.hexes;
    const R = hp / Math.sqrt(3);
    for (const i of hx) {
      const [sx, sy] = view.hexCenter(i);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) { const a = (60 * k - 30) * Math.PI / 180; const x = sx + R * Math.cos(a), y = sy - R * Math.sin(a); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.closePath(); ctx.fillStyle = 'rgba(255,236,170,.3)'; ctx.fill();
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(20,10,4,.6)'; ctx.stroke();
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff6d0'; ctx.stroke();
    }
  }

  /* ---------- layers ---------- */
  map.setLayerVisible('cityLabels', false);
  const perfLog = { layout: [], draw: [] };
  const timed = (fn, log) => (ctx, view) => { const t0 = performance.now(); try { fn(ctx, view); } finally { log.push(performance.now() - t0); if (log.length > 200) log.shift(); } };
  map.addLayer({ id: 'cl-layout', z: 44, draw: timed(layout, perfLog.layout) });
  map.addLayer({ id: 'cl-area', z: 62, draw: drawArea });
  map.addLayer({
    id: 'cl-banners', z: 71, draw: timed(ctx => {
      for (const b of F.unitBanners) drawUnitBanner(ctx, b);
      drawBanners(ctx);
    }, perfLog.draw),
  });

  /* ---------- hover: the banner (or the town tile) under the pointer expands to show its yields ---------- */
  let hxOwner = null, hxN = -1;
  function ownerAtHex(hx) {
    const ids = map.townIds?.() || townIds;
    if (!hxOwner || ids.length !== hxN) {
      hxOwner = new Map(); hxN = ids.length;
      for (const id of ids) { const r = map.hexCity?.(id); const i = r && r.id === id ? (Number.isInteger(r.hx) && r.hx >= 0 ? r.hx : map.hexIndex?.(r.hex)) : cities[cityIdx.get(id)]?.hx; /* v2 records carry hx */ if (i !== null && i !== undefined && i >= 0) hxOwner.set(i, id); }
    }
    return hxOwner.get(hx) || null;
  }
  const setHover = id => { if (id === hoverId) return; hoverId = id; map.requestRender(); };
  let ptrXY = null, ptrRaf = 0;
  function updHover() {
    ptrRaf = 0;
    const v = lastView;
    if (!ptrXY || !v || v.hexPx < ZOOM_RULES.compactBelow) { setHover(null); return; }
    const [px, py] = ptrXY;
    for (const b of F.banners) if (px >= b.x - 1 && px <= b.x + b.width + 1 && py >= b.y - b.above - 1 && py <= b.y + b.height + POINTER + 1) { setHover(b.c.id); return; }
    if (v.hexPx < 20 || !v.toWorld || !v.hexAtWorld) { setHover(null); return; }
    const [wx, wy] = v.toWorld(px, py), hx = v.hexAtWorld(wx, wy);
    setHover(hx >= 0 ? ownerAtHex(hx) : null);
  }
  const cvs = map.canvas;
  if (cvs?.addEventListener) {
    cvs.addEventListener('pointermove', e => {
      if (e.buttons) { ptrXY = null; if (hoverId) setHover(null); return; } // panning: no hover expansion
      const r = cvs.getBoundingClientRect(); ptrXY = [e.clientX - r.left, e.clientY - r.top];
      if (!ptrRaf) ptrRaf = requestAnimationFrame(updHover);
    }, { passive: true });
    cvs.addEventListener('pointerleave', () => { ptrXY = null; setHover(null); });
  }
  // City View open / closed: the other banners fade (FOCUS_FADE) and come back
  RC.on('panel:open', p => { if (p?.name === 'city' || p?.side === 'right' || p?.side === 'left') map.requestRender(); });
  RC.on('panel:close', () => map.requestRender());
  RC.on('map:detail', () => { if (notesJ) buildProducts(); });

  /* ---------- area box + framing ---------- */
  const mapEl = document.getElementById('map');
  const encart = h('div.cl-area', { hidden: true, role: 'status', 'aria-live': 'polite' });
  mapEl.append(encart);
  function updateEncart() {
    const info = selected && areaInfo(selected);
    if (!info) { encart.hidden = true; return; }
    const c = D.cityById.get(info.owner), self = D.cityById.get(selected);
    const [a, b, s] = info.pos, tot = a + b + s;
    const posTxt = !tot ? 'no district' : s === tot ? `schematic (${s})` : a === tot ? `attested (${a})` : `${a} attested${b ? `, ${b} brought into the area` : ''}, ${s} schematic`;
    encart.replaceChildren(...[
      h('div.cl-area__t', shortName(c).toUpperCase(), h('span.cl-area__n', ` · ${info.n} hex${info.n > 1 ? 'es' : ''}`)),
      info.inOther ? h('div.cl-area__s', `${shortName(self)} shares the hex of ${shortName(c)}`) : null,
      h('div.cl-area__s', 'District positions: ', h('b', posTxt)),
      h('div.cl-area__s.cl-area__m', { 'data-tip': 'Area = the city hex + ring 1 if ≥ 30,000 inhabitants + ring 2 if ≥ 100,000 (metro.json, modeled).' }, 'Modeled urban area ', h('span', { html: badgeHTML('modeled', { full: false, sources: 'cities;hyde32' }) })),
    ].filter(Boolean));
    encart.hidden = false;
  }
  function fitArea(id) {
    const info = areaInfo(id); if (!info || !info.hexes.length) return;
    const v = map.viewInfo();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const i of info.hexes) { const [x, y] = map.project(HC.lon[i] / 1000, HC.lat[i] / 1000); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const mobile = innerWidth <= 720, body = document.body;
    const right = !mobile && body.classList.contains('has-right') ? (document.getElementById('panel-right')?.offsetWidth || 0) : 0;
    const left = !mobile && body.classList.contains('has-left') ? (document.getElementById('panel-left')?.offsetWidth || 0) : 0;
    const bottom = body.classList.contains('has-bottom') ? (document.getElementById('panel-bottom')?.offsetHeight || 0) : 0;
    const vw = Math.max(160, v.width - left - right - 40), vh = Math.max(160, v.height - bottom - 150);
    const wHex = (x1 - x0) / 25000 + 1.6, hHex = (y1 - y0) / 25000 + 2.0;
    const target = clamp(Math.min(vw / wHex, vh / hHex) * 0.7, 44, mobile ? 90 : 120);
    const s0 = v.toScreen(x0, y1), s1 = v.toScreen(x1, y0);
    const inside = s0[0] > left + 20 && s1[0] < v.width - right - 20 && s0[1] > 60 && s1[1] < v.height - bottom - 40;
    if (inside && v.hexPx >= target * 0.75) return;
    const [lon, lat] = map.unproject((x0 + x1) / 2, (y0 + y1) / 2);
    map.flyTo(lon, lat, Math.max(target, inside ? v.hexPx : 0), { duration: 750 });
  }
  let fitTimer = 0;
  RC.on('city:select', id => {
    selected = id || null; hoverDistrict = null;
    updateEncart(); map.requestRender();
    clearTimeout(fitTimer);
    if (id) fitTimer = setTimeout(() => { if (selected === id) { if (!initMetro()) RC.once('map:detail', () => selected === id && fitArea(id)); else fitArea(id); } }, 60);
  });
  RC.on('district:hover', p => { hoverDistrict = p || null; map.requestRender(); });
  RC.on('highlight:cities', () => map.requestRender());
  if (RC.state.city) { selected = RC.state.city; updateEncart(); }
  RC.cityLayer = { areaInfo, cityYields, sizeColor, fitArea, rankAllowance, screenAllowance, rankOf: id => rank[cityIdx.get(id)] ?? null, tagOf: id => tagOf(D.cityById.get(id), metaOf(id)), meta: id => metaOf(id), provColor: id => { const c = D.cityById.get(id); return c ? provColor(c) : null; },
    // v7 banners
    knownFor, trendOf: id => trendOf(D.cityById.get(id)), hoverCity: id => setHover(id || null), hovered: () => hoverId,
    bannerOf: id => { const b = F.banners.find(x => x.c.id === id); return b ? { x: b.x, y: b.y - b.above, w: b.width, h: b.height + b.above + POINTER, tiered: b.tiered, tab: b.withTab ? b.m.label : null } : null; },
    perf: () => { const q = a => { const v = [...a].sort((x, y) => x - y); return v.length ? { p50: +v[v.length >> 1].toFixed(2), p90: +v[Math.floor(v.length * 0.9)].toFixed(2), max: +v[v.length - 1].toFixed(2) } : null; }; return { layout: q(perfLog.layout), draw: q(perfLog.draw), sprites: sprites.size, banners: F.banners.length }; },
    banners: () => F.banners.map(b => ({ id: b.c.id, x: b.x, y: b.y - b.above, w: b.width, h: b.height + b.above + POINTER, alpha: b.alpha })) };
}

function ensureCss() {
  if (document.querySelector('link[href$="css/citylayer.css"]')) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/citylayer.css'; document.head.append(l);
}
