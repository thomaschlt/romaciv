// ROMACIV — application: data, global state, event bus, panels, hash routing.
// Exposes window.RC (see web/js/API.md).

import * as util from './util.js';
import { createMap } from './map.js';

const DATA_URL = 'data/';
/** Files loaded at startup (the map needs them). */
const CORE = ['hexes', 'lenses', 'cities', 'roads', 'provinces', 'empire', 'coast', 'wonders', 'units', 'sources', 'rules'];
/** UI modules: each exports init(RC). Loaded dynamically (a failing module does not block the others). */
const MODULES = ['research', 'lenses', 'timeline', 'cityview', 'advisors', 'explorer', 'civilopedia', 'citylayer', 'minimap', 'tours', 'search', 'cityfocus', 'province', 'share', 'topbar',
  // v8 Roman world feature packages (toggles: js/features.js, initialised in FIRST)
  'feat_culture', 'feat_routes', 'feat_admin', 'feat_canals', 'feat_milestones', 'feat_trade'];
/** Initialised first (others use RC.notes / RC.discovery at init). */
const FIRST = ['discovery', 'features'];
/** The two travel-time lenses are one lens now ("Days from Rome (ORBIS)", every hex). */
const LENS_ALIAS = { days_from_rome: 'orbis' };

/** Default titles of known panels (if the module does not provide its own). */
const DEFAULT_PANELS = {
  lenses: { title: 'Lenses', side: 'left' },
  timeline: { title: 'Timeline', side: 'bottom' },
  city: { title: 'City View', side: 'right' },
  advisors: { title: 'Advisors', side: 'right' },
  explorer: { title: 'Explorer', side: 'right', wide: true },
  wonders: { title: 'Wonders', side: 'right' },
  legions: { title: 'Legions and fleets', side: 'right' },
  help: { title: 'Sources and rules', side: 'right' },
};

/* ------------------------------------------------------------------ */
/* Event bus                                                           */
/* ------------------------------------------------------------------ */
const listeners = new Map();
function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => off(evt, fn);
}
function off(evt, fn) { listeners.get(evt)?.delete(fn); }
function once(evt, fn) { const u = on(evt, p => { u(); fn(p); }); return u; }
function emit(evt, payload) {
  for (const set of [listeners.get(evt), listeners.get('*')]) {
    if (!set) continue;
    for (const fn of [...set]) {
      try { set === listeners.get('*') ? fn(evt, payload) : fn(payload); } catch (e) { console.error(`[RC] error in a "${evt}" listener`, e); }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Data loading (cache)                                                */
/* ------------------------------------------------------------------ */
/** Lenient JSON: some exported files contain NaN / Infinity tokens (not JSON) → null. */
async function fetchJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  const text = await r.text();
  try { return JSON.parse(text); }
  catch (e) {
    const fixed = text.replace(/([:\[,]\s*)-?(?:NaN|Infinity)(?=\s*[,\]}])/g, '$1null');
    return JSON.parse(fixed);
  }
}
const cache = new Map();
function load(name) {
  if (!cache.has(name)) {
    const p = fetchJSON(`${DATA_URL}${name}.json`).then(json => { RC.data[name] = json; return json; });
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return cache.get(name);
}
const cityCache = new Map();
// Published build (dist/): city records grouped in shards data/cities/NN.json ({id: record}),
// shard = hash(id) % N (same formula as pipeline/build_dist.py).
const SHARDS = window.ROMACIV_SHARDS || 0;
const shardCache = new Map();
function cityShard(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0;
  return h % SHARDS;
}
function loadCityFile(id) {
  if (!SHARDS) return fetchJSON(`${DATA_URL}cities/${encodeURIComponent(id)}.json`);
  const k = cityShard(id);
  if (!shardCache.has(k)) {
    const p = fetchJSON(`${DATA_URL}cities/${String(k).padStart(2, '0')}.json`);
    p.catch(() => shardCache.delete(k));
    shardCache.set(k, p);
  }
  return shardCache.get(k).then(lot => {
    if (!lot[id]) throw new Error(`unknown city: ${id}`);
    return lot[id];
  });
}
function loadCity(id) {
  if (!id) return Promise.reject(new Error('missing city id'));
  if (!cityCache.has(id)) {
    const p = loadCityFile(id);
    p.catch(() => cityCache.delete(id));
    cityCache.set(id, p);
  }
  return cityCache.get(id);
}

/* ------------------------------------------------------------------ */
/* Global state                                                        */
/* ------------------------------------------------------------------ */
const state = {
  lens: null,          // active lens key (lenses.json) or null
  city: null,          // id of the selected city
  hex: null,           // {i, id} selected hex
  hoverHex: null,      // {i, id} hovered hex
  highlight: null,     // highlighted city ids
  year: 117,           // timeline year
  panel: null,         // panel open on the right
  panelPayload: null,
  left: null,          // panel open on the left (lenses)
  bottom: null,        // panel open at the bottom (timeline)
  view: null,          // {lon, lat, hexPx} camera for the shareable URL
  province: null,      // DARE id of the selected province (js/province.js, panel 'prov')
};

/* ------------------------------------------------------------------ */
/* Panneaux                                                            */
/* ------------------------------------------------------------------ */
const panels = new Map();
const $ = id => document.getElementById(id);
const sides = {
  left: { el: $('panel-left'), title: $('panel-left-title'), body: $('panel-left-body') },
  right: { el: $('panel-right'), title: $('panel-right-title'), body: $('panel-right-body') },
  bottom: { el: $('panel-bottom'), title: $('panel-bottom-title'), body: $('panel-bottom-body') },
};
const openBySide = { left: null, right: null, bottom: null };

/**
 * Registers a panel. spec: {title (string or fn(payload)), side:'left'|'right'|'bottom', wide:bool,
 * render(bodyEl, payload, RC) [may be async], onClose()}.
 */
function registerPanel(name, spec) {
  panels.set(name, { ...(DEFAULT_PANELS[name] || {}), ...spec, name });
  // if this panel is already open (e.g. opened by the hash before the module's init), re-render it
  for (const side of Object.keys(openBySide)) if (openBySide[side]?.name === name) openPanel(name, openBySide[side].payload);
}

function panelSpec(name) {
  return panels.get(name) || { ...(DEFAULT_PANELS[name] || { title: name, side: 'right' }), name, render: (el) => util.mount(el, util.h('div.placeholder', `Module "${name}" is under construction.`)) };
}

let renderToken = 0;
function openPanel(name, payload = null) {
  const spec = panelSpec(name);
  const side = spec.side || 'right';
  const S = sides[side];
  const prev = openBySide[side];
  if (prev && prev.name !== name) {
    try { panelSpec(prev.name).onClose?.(); } catch (e) { console.error(e); }
    // the City View is replaced by another panel: the city is no longer selected (consistent with the hash)
    if (prev.name === 'city' && state.city) { state.city = null; RC.map?.setSelectedCity(null); }
  }
  openBySide[side] = { name, payload };
  S.el.hidden = false;
  S.el.dataset.panel = name;
  S.el.classList.toggle('panel--wide', !!spec.wide);
  S.title.textContent = typeof spec.title === 'function' ? spec.title(payload) : (spec.title || name);
  S.body.replaceChildren();
  S.body.scrollTop = 0;
  S.body.className = 'panel__body' + (spec.bodyClass ? ' ' + spec.bodyClass : '');
  // no ghost text: the body stays invisible until its first content is mounted (or 450 ms at most)
  S.el.classList.add('is-entering');
  const reveal = () => { S.el.classList.remove('is-entering'); };
  const ghostT = setTimeout(reveal, 450);
  requestAnimationFrame(() => requestAnimationFrame(() => { if (S.body.childElementCount) { clearTimeout(ghostT); reveal(); } }));
  hideAllTips();
  const token = ++renderToken;
  try {
    const r = spec.render?.(S.body, payload, RC);
    if (r && r.catch) r.catch(err => { if (token === renderToken) panelError(S.body, err); });
    if (r && r.finally) r.finally(() => { if (token === renderToken) { clearTimeout(ghostT); reveal(); } });
  } catch (err) { panelError(S.body, err); }
  if (side === 'right') { state.panel = name; state.panelPayload = payload; }
  else state[side] = name;
  layoutChanged();
  emit('panel:open', { name, side, payload });
  syncHash();
}
/** Removes every floating tooltip (map card, data-tip bubbles): nothing stale survives a panel change or a jump. */
function hideAllTips() {
  try { RC.map?.clearTip?.(); util.hideTip?.(); util.showTooltipAt?.(null); } catch (e) { /* ignored */ }
  const t = document.getElementById('tooltip'); if (t) t.hidden = true;
}
function panelError(body, err) {
  console.error(err);
  util.mount(body, util.caveat(`Display error: ${err?.message || err}`));
}

/** Closes a panel: by name, by side ('left'|'right'|'bottom'), or the right panel by default. */
function closePanel(which = 'right') {
  let side = sides[which] ? which : Object.keys(openBySide).find(s => openBySide[s]?.name === which);
  if (!side || !openBySide[side]) return;
  const { name } = openBySide[side];
  try { panelSpec(name).onClose?.(); } catch (e) { console.error(e); }
  openBySide[side] = null;
  sides[side].el.hidden = true;
  sides[side].body.replaceChildren();
  if (side === 'right') {
    state.panel = null; state.panelPayload = null;
    if (name === 'city' && state.city) { state.city = null; RC.map?.setSelectedCity(null); emit('city:select', null); }
  } else state[side] = null;
  layoutChanged();
  emit('panel:close', { name, side });
  syncHash();
}
function togglePanel(name, payload) {
  const side = panelSpec(name).side || 'right';
  if (openBySide[side]?.name === name) closePanel(side); else openPanel(name, payload);
}
function isOpen(name) { return Object.values(openBySide).some(o => o?.name === name); }

function layoutChanged() {
  const b = document.body;
  b.classList.toggle('has-left', !!openBySide.left);
  b.classList.toggle('has-right', !!openBySide.right);
  b.classList.toggle('has-bottom', !!openBySide.bottom);
  b.classList.toggle('is-wide', !!(openBySide.right && panelSpec(openBySide.right.name).wide));
  document.querySelectorAll('[data-panel]:not(.panel),[data-toggle]').forEach(btn => {
    const n = btn.dataset.panel || btn.dataset.toggle;
    btn.setAttribute('aria-pressed', String(isOpen(n)));
  });
  if (RC.map) {
    const mobile = innerWidth <= 720;
    const ins = {
      left: !mobile && openBySide.left ? sides.left.el.offsetWidth : 0,
      right: !mobile && openBySide.right ? sides.right.el.offsetWidth : 0,
      bottom: openBySide.bottom ? sides.bottom.el.offsetHeight : 0,
    };
    RC.map.setInsets(ins);
    // visible map area too narrow (several panels open): the minimap steps aside (css/citylayer.css)
    b.classList.toggle('is-cramped', !mobile && (innerWidth - ins.left - ins.right < 560 || innerHeight - ins.bottom < 470));
  }
}

/* ------------------------------------------------------------------ */
/* Hash routing: #city=roma&lens=gold&panel=explorer                   */
/* ------------------------------------------------------------------ */
let applyingHash = false;
/* v7 history: a change of "where am I" (lens, selected city / province / hex, right panel, tour stop) PUSHES a
   history entry, so Back undoes it; camera moves and everything else REPLACE the current entry (usaciv urlstate). */
let entrySig = null, lastHash = location.hash;
function navSig() {
  const pl = state.panelPayload && typeof state.panelPayload === 'object'
    ? Object.entries(state.panelPayload).filter(([, v]) => ['string', 'number'].includes(typeof v)).map(([k, v]) => `${k}:${v}`).join(',') : '';
  const tour = RC.tours?.active?.();
  return [state.lens || '', state.panel === 'city' ? 'c:' + (state.city || '') : (state.panel || '') + '/' + pl,
    !state.city && state.hex?.id ? state.hex.id : '', tour ? `${tour.id}:${tour.n}` : ''].join('|');
}
function parseHash() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  return Object.fromEntries(p.entries());
}
const fmtAt = v => [v.lon, v.lat, v.hexPx].every(Number.isFinite) ? `${v.lon.toFixed(3)},${v.lat.toFixed(3)},${+v.hexPx.toFixed(1)}` : '15.000,41.000,5'; // v8 polish: never write a NaN camera
function syncHash(opts = {}) {
  if (applyingHash) return;
  const sig = navSig();
  const push = appReady && !opts.replace && entrySig !== null && sig !== entrySig;
  if (push && RC.map && !RC.map.isAnimating?.()) {
    // the entry we leave keeps the camera of the moment we leave it (the debounced camera write may lag behind)
    const cur = RC.map.centerLonLat?.();
    if (cur) {
      state.view = cur;
      const old = new URLSearchParams(location.hash.replace(/^#/, '')); old.set('at', fmtAt(cur));
      try { history.replaceState(null, '', location.pathname + location.search + '#' + old.toString().replace(/%2C/g, ',').replace(/%3A/g, ':')); } catch { /* ignored */ }
    }
  }
  const p = new URLSearchParams();
  if (state.city && state.panel === 'city') p.set('city', state.city);
  if (state.lens) p.set('lens', state.lens);
  if (state.panel && state.panel !== 'city') {
    p.set('panel', state.panel);
    const pl = state.panelPayload;
    if (pl && typeof pl === 'object') for (const [k, v] of Object.entries(pl)) if (['string', 'number'].includes(typeof v) && k !== 'panel') p.set(k, v);
  }
  if (state.left) p.set('left', state.left);
  if (state.bottom) p.set('bottom', state.bottom);
  if (state.hex?.id && !state.city) p.set('hex', state.hex.id);
  const tour = RC.tours?.active?.();
  if (tour) { p.set('tour', tour.id); p.set('stop', String(tour.n + 1)); }
  if (state.view) p.set('at', fmtAt(state.view));
  const h = p.toString().replace(/%2C/g, ',').replace(/%3A/g, ':');
  const url = location.pathname + location.search + (h ? '#' + h : '');
  if (url !== location.pathname + location.search + location.hash || push) {
    try { push ? history.pushState(null, '', url) : history.replaceState(null, '', url); }
    catch { /* sandboxed history: the app works, the link just does not update */ }
  }
  entrySig = sig; lastHash = location.hash;
}
/** Back / Forward (popstate) or a hash typed / clicked (hashchange): apply it once. */
function onNav() {
  if (location.hash === lastHash) return;
  lastHash = location.hash;
  applyHash(false);
}
function applyHash(initial = false) {
  const h = parseHash();
  applyingHash = true;
  // camera (at=lon,lat,hexPx) restored without animation; then no fly-to for the city / hex of the same URL
  const at = (h.at || '').split(',').map(Number);
  const hasAt = at.length === 3 && at.every(Number.isFinite);
  try {
    if (hasAt && RC.map) { RC.map.flyTo(at[0], at[1], at[2], { animate: !initial }); state.view = { lon: at[0], lat: at[1], hexPx: at[2] }; }
    if (h.hex && RC.map) {
      const i = RC.map.hexIndex(h.hex);
      if (i >= 0) { RC.map.setSelectedHex(i); state.hex = { i, id: h.hex }; if (!hasAt) RC.map.flyTo(RC.data.hexes.cols.lon[i] / (RC.data.hexes.scales?.lon || 1), RC.data.hexes.cols.lat[i] / (RC.data.hexes.scales?.lat || 1), 60, { animate: false }); }
    }
    const lens = h.lens || null;
    if (lens !== state.lens) setLens(lens);
    if (h.left && !openBySide.left) openPanel(h.left); else if (!h.left && openBySide.left && !initial) closePanel('left');
    if (h.bottom && !openBySide.bottom) openPanel(h.bottom); else if (!h.bottom && openBySide.bottom && !initial) closePanel('bottom');
    if (h.city) { if (h.city !== state.city || state.panel !== 'city') selectCity(h.city, { fly: !hasAt }); }
    else if ((h.prov || (h.panel === 'prov' && h.id)) && RC.province) RC.province.select(h.prov || h.id, { fly: !hasAt }); // tolerant: DARE id, name or alias
    else if (h.panel) {
      const { panel, city, lens: _l, left, bottom, at: _a, hex: _h, tour: _t, stop: _s, prov: _p, ...rest } = h;
      openPanel(panel, Object.keys(rest).length ? rest : null);
    } else if (openBySide.right) closePanel('right');
    if (h.tour && RC.tours) {
      const n = Math.max(0, (parseInt(h.stop, 10) || 1) - 1);
      const cur = RC.tours.active();
      if (!cur || cur.id !== h.tour || cur.n !== n) RC.tours.start(h.tour, n);
    } else if (!h.tour && !initial && RC.tours?.active?.()) RC.tours.stop();
    if (!h.hex && !initial && state.hex && !h.city) { RC.map?.setSelectedHex(-1); state.hex = null; }
  } finally { applyingHash = false; }
  syncHash({ replace: true });
}
/** Camera → hash (debounced, skipped while a fly-to runs). */
let appReady = false; // the camera goes into the URL only after start-up (a fresh visit keeps a clean URL → welcome screen)
const syncView = util.debounce(() => {
  if (!appReady || !RC.map) return;
  // during a flight the DESTINATION is written at once (a link copied mid-flight frames where it is going)
  const c = RC.map.flightTarget?.() || (RC.map.isAnimating?.() ? null : RC.map.centerLonLat?.());
  if (!c) { syncView(); return; }
  state.view = c; syncHash({ replace: true });
}, 350);

/* ------------------------------------------------------------------ */
/* High-level actions                                                 */
/* ------------------------------------------------------------------ */
function setLens(key) {
  if (key && LENS_ALIAS[key] && RC.data.lensByKey.has(LENS_ALIAS[key])) key = LENS_ALIAS[key];
  if (key && !RC.data.lensByKey.has(key)) { console.warn(`[RC] unknown lens: ${key}`); key = null; }
  emit('lens:change', key || null);
}
function selectCity(id, opts = {}) {
  if (id && !RC.data.cityById.has(id)) { console.warn(`[RC] unknown city: ${id}`); return; }
  emit('city:select', id || null);
  if (id && opts.fly) RC.map?.flyToCity(id, opts.zoom); // after the panel opens (insets up to date)
}

/* ------------------------------------------------------------------ */
/* Objet global RC                                                     */
/* ------------------------------------------------------------------ */
const RC = window.RC = {
  version: '0.1',
  data: {},
  state,
  util,
  map: null,
  on, off, once, emit,
  load, loadCity, fetchJSON,
  registerPanel, openPanel, closePanel, togglePanel, isOpen,
  setPanelTitle(side, text) { if (sides[side]) sides[side].title.textContent = text; },
  panelBody: side => sides[side]?.body || null,
  setLens, selectCity,
  syncHash,
  /** Writes the URL now (camera included): Share calls it before copying the link. */
  flushHash() { const c = RC.map?.flightTarget?.() || RC.map?.centerLonLat?.(); if (c && appReady) state.view = c; syncHash({ replace: true }); return location.href; },
};

/* standard listeners */
on('lens:change', key => {
  state.lens = key;
  RC.map?.setLens(key);
  renderLensChip();
  syncHash();
});
on('city:select', id => {
  hideAllTips();
  if (id === state.city && state.panel === 'city') return;
  state.city = id;
  RC.map?.setSelectedCity(id);
  if (id) openPanel('city', { id });
  else if (state.panel === 'city') closePanel('right');
  syncHash();
});
on('highlight:cities', ids => { state.highlight = ids && ids.length ? ids : null; RC.map?.highlightCities(state.highlight); });
on('hex:select', p => { state.hex = p; syncHash(); });
on('map:view', () => syncView());
on('hex:hover', p => { state.hoverHex = p; });
on('timeline:year', y => { state.year = y; });
on('wonder:select', id => openPanel('wonders', { id }));
on('unit:select', id => openPanel('legions', { id }));
on('source:show', id => openPanel('help', { source: id }));

/** l: cycle through the main lenses (none → Civ yields → population → … → none). */
const LENS_CYCLE = ['food', 'production', 'gold', 'culture', 'faith', 'science', 'pop', 'orbis', 'inscriptions', 'christianization', null];
function cycleLens(d) {
  const list = LENS_CYCLE.filter(k => k === null || RC.data.lensByKey.has(k));
  const i = list.indexOf(state.lens ?? null);
  setLens(list[(i + d + list.length) % list.length]);
}
/** n / p: next / previous city by Civ size (active in 117), from the selected one. */
let cityOrder = null;
function stepCity(d) {
  if (!cityOrder) cityOrder = RC.data.cities.cities.filter(c => c.active_117 !== false && c.size).sort((a, b) => b.size - a.size || (b.pop || 0) - (a.pop || 0)).map(c => c.id);
  const i = state.city ? cityOrder.indexOf(state.city) : -1;
  const j = i < 0 ? (d > 0 ? 0 : cityOrder.length - 1) : (i + d + cityOrder.length) % cityOrder.length;
  selectCity(cityOrder[j], { fly: true });
}

function renderLensChip() {
  const chip = $('lens-chip');
  const L = state.lens ? RC.data.lensByKey.get(state.lens) : null;
  if (!L) { chip.hidden = true; chip.replaceChildren(); return; }
  chip.hidden = false;
  util.mount(chip,
    util.h('span.xsmall', { style: { opacity: .8 } }, 'Lens'),
    util.h('b', { 'data-tip': util.tx(L, 'description') }, util.tx(L, 'name')),
    util.badge(L.status, { sources: L.sources, full: false }),
    util.h('button', { 'aria-label': 'Clear lens', title: 'Clear lens', onclick: () => setLens(null) }, '×'),
  );
}

/* ------------------------------------------------------------------ */
/* Startup                                                             */
/* ------------------------------------------------------------------ */
/** Lets the browser paint (loading screen, messages) before heavy synchronous work. */
// (setTimeout fallback: requestAnimationFrame is paused in a background tab)
const nextPaint = () => new Promise(r => { let ok = false; const go = () => { if (!ok) { ok = true; setTimeout(r, 0); } }; requestAnimationFrame(go); setTimeout(go, 80); });

async function boot() {
  util.initTips($('tooltip'));
  const bar = $('loading-bar'), msg = $('loading-msg');
  let done = 0;
  try {
    // yield one frame first: parsing the big JSON files blocks the main thread, the loading screen must be painted before
    await nextPaint();
    await Promise.all(CORE.map(n => load(n).then(() => {
      done++; bar.style.width = `${Math.round(done / CORE.length * 100)}%`; msg.textContent = `Loading data… (${done}/${CORE.length})`;
    })));
  } catch (err) {
    console.error(err);
    $('loading').classList.add('loading--error');
    msg.textContent = `Could not load the data: ${err.message}`;
    return;
  }
  const D = RC.data;
  D.cityById = new Map(D.cities.cities.map(c => [c.id, c]));
  D.lensByKey = new Map(D.lenses.lenses.map(l => [l.key, l]));
  D.sourceById = new Map(D.sources.sources.map(s => [s.id, s]));
  D.wonderById = new Map(D.wonders.wonders.map(w => [w.id, w]));
  D.unitById = new Map(D.units.units.map(u => [u.id, u]));
  util.setSources(D.sources.sources, id => emit('source:show', id));

  msg.textContent = 'Drawing the map…';
  await nextPaint();
  RC.map = createMap($('map'), RC);

  // boutons
  document.addEventListener('click', e => {
    const b = e.target.closest?.('[data-panel]:not(.panel),[data-toggle],[data-action],[data-close]');
    if (!b) return;
    if (b.dataset.panel) togglePanel(b.dataset.panel);
    else if (b.dataset.toggle) togglePanel(b.dataset.toggle);
    else if (b.dataset.close) closePanel(b.dataset.close);
    else if (b.dataset.action === 'zoom-in') RC.map.zoomIn();
    else if (b.dataset.action === 'zoom-out') RC.map.zoomOut();
    else if (b.dataset.action === 'home') { e.preventDefault(); RC.map.home(); }
  });
  document.querySelector('#map-attrib a')?.addEventListener('click', e => { e.preventDefault(); openPanel('help'); });
  /* v7 game controls: arrows / WASD pan continuously while held (diagonals add up, Shift ×2.5), released on keyup,
     window blur or tab hide; + / − zoom with the eased zoom (key repeat accumulates). */
  const PAN_KEYS = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, 1], arrowdown: [0, -1], a: [-1, 0], d: [1, 0], w: [0, 1], s: [0, -1] };
  const held = new Map();
  let panShift = false;
  const updatePan = () => {
    let x = 0, y = 0; for (const [dx, dy] of held.values()) { x += dx; y += dy; }
    const n = Math.hypot(x, y) || 1, v = 750 * (panShift ? 2.5 : 1);
    RC.map?.setPanVelocity?.(x / n * v, y / n * v);
  };
  const releaseAll = () => { if (held.size) { held.clear(); updatePan(); } };
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  document.addEventListener('keyup', e => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
    if (e.key === 'Shift') { panShift = false; if (held.size) updatePan(); }
    if (held.delete(k)) updatePan();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Shift') { panShift = true; if (held.size) updatePan(); }
    if (e.target.closest?.('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) { releaseAll(); return; }
    const tour = RC.tours?.active?.();
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') {
      if (RC.share?.isOpen?.()) RC.share.close();
      else if (tour || RC.storyCard?.isOpen?.()) { RC.tours?.stop(); RC.storyCard?.hide(); }
      else if (openBySide.right) closePanel('right'); else if (openBySide.left) closePanel('left'); else if (openBySide.bottom) closePanel('bottom');
    }
    else if (tour && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); e.key === 'ArrowRight' ? RC.tours.next() : RC.tours.prev(); }
    else if (PAN_KEYS[k] && (k.startsWith('arrow') || e.key.length === 1) && !e.target.closest?.('.panel, .sc, [role="listbox"], .share-pop')) {
      e.preventDefault(); panShift = e.shiftKey;
      if (!held.has(k)) { held.set(k, PAN_KEYS[k]); updatePan(); }
    }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); RC.map.zoomIn(); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); RC.map.zoomOut(); }
    else if (e.key === '0') RC.map.home();
    else if (e.key === 'l') cycleLens(1);
    else if (e.key === 'L') togglePanel('lenses');
    else if (e.key === 't' || e.key === 'T') togglePanel('timeline');
    else if (e.key === '?') togglePanel('help');
    else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); RC.discovery?.surprise(); }
    else if (e.key === 'n' || e.key === 'p') { e.preventDefault(); stepCity(e.key === 'n' ? 1 : -1); }
    else if (e.key === '/') { e.preventDefault(); RC.search?.focus(); }
  });
  addEventListener('hashchange', onNav);
  addEventListener('popstate', onNav);
  addEventListener('resize', util.debounce(layoutChanged, 100));

  // modules
  msg.textContent = 'Starting modules…';
  for (const m of FIRST) { try { const mod = await import(`./${m}.js`); await mod.init?.(RC); } catch (err) { console.error(`[RC] module ${m} :`, err); } }
  const results = await Promise.allSettled(MODULES.map(m => import(`./${m}.js`).then(mod => mod.init?.(RC))));
  results.forEach((r, k) => { if (r.status === 'rejected') console.error(`[RC] module ${MODULES[k]} :`, r.reason); });

  applyHash(true);
  emit('app:ready', RC);
  appReady = true;
  $('loading').classList.add('is-done');
  setTimeout(() => $('loading').remove(), 600);
}

boot();
