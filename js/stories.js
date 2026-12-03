// ROMACIV — stories on the map: the best stored note of each place ("highlights"), story seals, one-voice hover
// cards, the AD 114–117 headline layer and the methodology toast.
// Data: web/data/research/highlights.json (pipeline/build_highlights.py) + geo.json war_events (research.js).
// Imported and initialised by research.js (not app.js). Exposes RC.stories (see API below).
//
// Rule: nothing is generated. Every line shown is a stored note {cite, applies_117, confidence} or a geo.json record;
// computed lines (ranks, distances) say "computed". Scores only order the notes.

import { project } from './map.js';

export const AUTHOR_COLOR = { Strabo: '#c79a4a', Pliny: '#6f9a5a', 'Pliny the Younger': '#6f9a5a', Pausanias: '#5a7fa6', Vitruvius: '#8f8f8a' };
const OTHER_COLOR = '#d9b44a';
const AUTHOR_RX = [
  [/^\s*Strabo\b/, 'Strabo'], [/^\s*Pliny\s+(Ep\b|the Younger)/, 'Pliny the Younger'], [/^\s*Pliny\b/, 'Pliny'],
  [/^\s*Pausanias\b/, 'Pausanias'], [/^\s*Vitruvius\b/, 'Vitruvius'], [/^\s*Josephus\b/, 'Josephus'], [/^\s*Tacitus\b/, 'Tacitus'],
  [/^\s*Suetonius\b/, 'Suetonius'], [/^\s*(Cassius\s+)?Dio\b/, 'Cassius Dio'], [/^\s*Frontinus\b/, 'Frontinus'], [/^\s*Juvenal\b/, 'Juvenal'],
  [/^\s*Acts of the Apostles/, 'Acts'], [/^\s*Platner\b/, 'Platner & Ashby'], [/^\s*Rostovtzeff\b/, 'Rostovtzeff'],
  [/^\s*Itinerarium\b/, 'Itinerarium Antonini'], [/^\s*ORBIS\b/, 'ORBIS'], [/^\s*Ritterling\b/, 'Ritterling'],
  [/^\s*(J\. T\. )?Bakker\b|^\s*Ostia - Harbour City/, 'Bakker (Ostia)'], [/^\s*Wikipedia\b/, 'Wikipedia'], [/^\s*S\. Heath\b/, 'Heath'],
  [/^\s*(W\. )?Scheidel|^\s*B\. Milanovic/, 'Scheidel & Friesen'], [/^\s*Pleiades\b/, 'Pleiades'], [/^\s*Cliopatria\b/, 'Cliopatria'],
];
const SRC_AUTHOR = { pausanias: 'Pausanias', vitruvius: 'Vitruvius', rostovtzeff: 'Rostovtzeff', platner_rome: 'Platner & Ashby' };
/** Author of a note, derived from its citation (one research file can hold several authors). Same rule as build_highlights.py. */
export function authorOf(n) {
  const c = n?.cite || '';
  for (const [rx, a] of AUTHOR_RX) if (rx.test(c)) return a;
  const s = n?.source_id || '';
  return SRC_AUTHOR[s] || (s.startsWith('strabo') ? 'Strabo' : s.startsWith('pliny') ? 'Pliny' : 'Other');
}
export const ANCIENT = new Set(['Strabo', 'Pliny', 'Pliny the Younger', 'Pausanias', 'Vitruvius', 'Josephus', 'Tacitus', 'Suetonius', 'Cassius Dio', 'Frontinus', 'Juvenal', 'Acts']);
/** Short display citation. */
export function shortCite(cite, author) {
  let c = String(cite || '').trim();
  if (author === 'Itinerarium Antonini') { const m = c.match(/p\.\s*(\d+)/); return m ? `Itinerarium Antonini, p. ${m[1]}` : 'Itinerarium Antonini'; }
  if (author === 'ORBIS') return 'ORBIS (Stanford)';
  c = c.replace(/,\s*standard\s+[\d.\-–]+/, '').replace(/,\s*Niese\s+[\d.]+/, '');
  if (author === 'Josephus') c = c.replace(/^Josephus\s+\d+,\s*/, 'Josephus, Jewish War ');
  if (author === 'Rostovtzeff') { const m = c.match(/(Notes to )?Ch\.\s*([IVXL]+)/); c = m ? `Rostovtzeff, SEHRE ${m[1] ? 'notes ' : ''}ch. ${m[2]}` : 'Rostovtzeff, SEHRE'; }
  return c.length > 70 ? c.slice(0, 69) + '…' : c;
}
/** "Strabo|17.1" — same passage (author + book.chapter); null for itineraries and datasets. */
export function citeKey(n) {
  const a = authorOf(n); if (!ANCIENT.has(a) && a !== 'Platner & Ashby') return null;
  const m = String(n.cite || '').match(/(\d+)\.(\d+)/);
  if (a === 'Platner & Ashby') { const s = String(n.cite || '').match(/s\.v\.\s*([^,]+)/); return s ? `${a}|${s[1].trim()}` : null; }
  return m ? `${a}|${m[1]}.${m[2]}` : null;
}

const TOAST_KEY = 'romaciv.toast.modeled.v1';
const IDLE_MS = 120000;
const ANNONA = { 'alexandria-aegyptus': ['epigraphy_ports:45', 'pliny_agri:317'], carthago: ['epigraphy_ports:46', 'pliny_agri:322'] };

export function initStories(RC, X) {
  const U = RC.util, D = RC.data, map = RC.map;
  const { esc, fmtNum, badgeHTML } = U;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  if (!document.querySelector('link[href$="css/stories.css"]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/stories.css'; document.head.append(l);
  }

  /* ------------------------------------------------------------------ */
  /* Data                                                               */
  /* ------------------------------------------------------------------ */
  let H = null;
  const noteLoc = new Map();     // note id → {t:'city'|'hex'|'prov', id, it}
  let seals = [];                // [{t,id,s,note,author,ll,w:[x,y],it}]
  const ready = RC.load('research/highlights').then(j => { prepare(j); return j; });
  ready.catch(e => console.warn('[stories] highlights:', e.message));
  function prepare(j) {
    H = j;
    for (const [t, coll] of [['city', j.city], ['hex', j.hex], ['prov', j.prov]]) for (const [id, l] of Object.entries(coll || {})) for (const it of l) if (!noteLoc.has(it.id)) noteLoc.set(it.id, { t, id, it });
    seals = (j.seals || []).map(s => ({ ...s, w: project(s.ll[0], s.ll[1]), it: (j[s.t]?.[s.id] || [])[0] })).filter(s => s.it);
    map?.render();
    RC.emit('stories:ready', j);
  }

  /* read state: WP4 discovery module if present, else in-memory */
  const readSet = new Set();
  const isRead = id => (RC.discovery?.isRead ? !!RC.discovery.isRead(id) : readSet.has(id));
  function markRead(id) {
    if (!id || isRead(id)) return;
    readSet.add(id);
    try { RC.discovery?.markRead?.(id); } catch { /* optional module */ }
    setTimeout(() => map?.render(), 0);
  }

  /* ------------------------------------------------------------------ */
  /* Cards                                                              */
  /* ------------------------------------------------------------------ */
  const cityName = id => { const c = D.cityById?.get(id); return c ? String(c.name_la || c.name).replace(/\s*\(.*?\)\s*$/, '') : id; };
  const trunc = (s, n) => { s = String(s ?? ''); if (s.length <= n) return s; const k = s.lastIndexOf(' ', n - 1); return s.slice(0, k > n * 0.6 ? k : n - 1) + '…'; };
  const words = (s, n) => { const w = String(s).split(/\s+/); return w.length <= n ? s : w.slice(0, n).join(' ') + '…'; };
  const openQ = s => (/^[a-z]/.test(s) ? '…' + s : s);
  const chip117 = a => a === 'uncertain' ? '<span class="tt__chip tt__chip--unc" title="The source does not establish that this was still true in AD 117">117?</span>' : '<span class="tt__chip" title="Applies to AD 117">117 ✓</span>';
  /** Quote card of one highlight item; lead = small line above ("Nearby, at Tibur:"). */
  function quoteHTML(it, { lead = null, words: maxW = 0 } = {}) {
    if (!it) return '';
    const col = AUTHOR_COLOR[it.author] || OTHER_COLOR;
    const body = it.ex
      ? `<div class="tt__q">“${esc(openQ(maxW ? words(it.ex, maxW) : it.ex))}”</div>`
      : `<div class="tt__qs">${esc(trunc(it.sum, 110))}</div>`;
    return `<div class="tt__quote" style="--qc:${col}">${lead ? `<div class="tt__lead">${esc(lead)}</div>` : ''}${body}` +
      `<div class="tt__cite">— ${esc(it.cite || it.author)} ${chip117(it.a117)}${it.ex ? '' : ' <span class="tt__muted">paraphrase</span>'}</div></div>`;
  }
  const best = (kind, id) => (H?.[kind]?.[id] || [])[0] || null;
  const all = (kind, id) => H?.[kind]?.[id] || [];

  // hex → cities (for the "nearby" fallback)
  let cityByHex = null;
  function cityIndex() {
    if (cityByHex || !D.cities?.cities) return cityByHex;
    cityByHex = new Map();
    for (const c of D.cities.cities) { if (!c.hex) continue; if (!cityByHex.has(c.hex)) cityByHex.set(c.hex, []); cityByHex.get(c.hex).push(c); }
    for (const l of cityByHex.values()) l.sort((a, b) => (b.pop || 0) - (a.pop || 0));
    return cityByHex;
  }
  const NB = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
  function nearCity(hexId) {
    const idx = cityIndex(); if (!idx || !H) return null;
    const [q, r] = String(hexId).split('_').map(Number);
    let bestC = null, bestS = -1e9, same = false;
    for (const [dq, dr] of NB) for (const c of idx.get(`${q + dq}_${r + dr}`) || []) {
      const it = best('city', c.id); if (!it || it.s < 3) continue;
      const sc = it.s * 10 + Math.log10((c.pop || 100) + 1) + (dq === 0 && dr === 0 ? 30 : 0);
      if (sc > bestS) { bestS = sc; bestC = c; same = dq === 0 && dr === 0; }
    }
    return bestC ? { c: bestC, it: best('city', bestC.id), same } : null;
  }
  const provName = key => X.provName?.(key) || key;
  /** The one-voice quote of a hex: its own best note, else the nearest city's, else a rotating province fact. */
  function hexStory(i, hexId) {
    if (!H) return null;
    const own = best('hex', hexId);
    if (own && own.s >= 2) return { it: own, lead: null, subj: own.subj, src: { t: 'hex', id: hexId } };
    const nc = nearCity(hexId);
    if (nc) return { it: nc.it, lead: `${nc.same ? 'At' : 'Nearby, at'} ${cityName(nc.c.id)}:`, src: { t: 'city', id: nc.c.id } };
    const key = X.hexProvinceKey?.(i);
    const pl = key ? all('prov', key) : [];
    if (pl.length) {
      const it = pl[Math.abs(i) % pl.length];
      const verb = it.ex ? (ANCIENT.has(it.author) ? 'writes' : 'notes') : 'notes';
      return { it, lead: `Of ${provName(key)}, ${it.author === 'Other' ? 'a source' : it.author} ${verb}:`, src: { t: 'prov', id: key } };
    }
    return own ? { it: own, lead: null, subj: own.subj, src: { t: 'hex', id: hexId } } : null;
  }
  function hexCardHTML(i, hexId) { const st = hexStory(i, hexId); return st ? quoteHTML(st.it, { lead: st.lead }) : ''; }

  /* ---- city hover: rank (computed), standout, native, best quote, AD 114–117 flag ---- */
  let ranks = null;
  function computeRanks() {
    if (ranks || !D.cities?.cities) return ranks;
    const list = D.cities.cities.filter(c => c.pop && c.empire !== false && !c.not_117).sort((a, b) => b.pop - a.pop);
    ranks = { n: list.length, all: new Map(), prov: new Map() };
    const perProv = new Map();
    list.forEach((c, k) => {
      ranks.all.set(c.id, k + 1);
      const p = c.prov ?? c.province; const m = (perProv.get(p) || 0) + 1; perProv.set(p, m); ranks.prov.set(c.id, m);
    });
    return ranks;
  }
  const provLabel = c => {
    const f = (D.provinces?.features || []).find(x => x.properties.i === c.prov);
    return f?.properties.display_name || f?.properties.name || c.province || '';
  };
  const ord = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  function cityHoverHTML(cid) {
    if (!H) return '';
    const c = D.cityById?.get(cid); if (!c) return '';
    let s = '';
    const flag = H.city_flags?.[cid];
    if (flag) s += `<div class="tt__flag">${esc(flag.label)} · AD ${esc(flag.war)} <span class="tt__muted">— ${esc(flag.what || '')}</span></div>`;
    const R = computeRanks(), r = R?.all.get(cid);
    if (r) {
      const rp = R.prov.get(cid), pl = provLabel(c);
      s += `<div class="tt__rank"><b>#${fmtNum(r, 0)}</b> of ${fmtNum(R.n, 0)} by population${pl ? ` · ${rp === 1 ? 'largest' : ord(rp) + ' largest'} in ${esc(pl)}` : ''} <span class="tt__muted">computed</span></div>`;
    }
    const m = H.city_meta?.[cid];
    if (m?.standout) s += `<div class="tt__row tt__standout">${esc(m.standout)} ${badgeHTML('attested', { full: false, sources: 'inscriptions;kase2022_occupations', note: 'Share of occupations and statuses in the inscriptions of the city, against the Empire (published rule).' })}</div>`;
    if (m?.native) s += `<div class="tt__row"><span class="tt__k">Birthplace of</span> <b>${esc(m.native.name)}</b> <span class="tt__muted">(born ${esc(U.fmtYear ? U.fmtYear(m.native.by) : m.native.by)})</span> ${badgeHTML(m.native.status || 'attested', { full: false, sources: m.native.source || 'wikidata_people', note: 'Wikidata place of birth (often traditional).' })}</div>`;
    const it = best('city', cid);
    if (it) s += quoteHTML(it);
    return s;
  }

  /* ---- any stored note → display item (same quotation rule as build_highlights.py) ---- */
  const NOT_EN = /\b(und|seit|bis|der|die|das|im|von|zu|nach|ein|eine|wurde|unter|Standlager)\b/;
  const QUOTE_OK = new Set([...ANCIENT, 'Platner & Ashby', 'Rostovtzeff']);
  function quotable(n, author = authorOf(n)) {
    const ex = n?.excerpt; if (!ex) return false;
    if (n.source_id === 'ancient_travel' || NOT_EN.test(ex) || ex.split(/\s+/).length > 25) return false;
    if (!QUOTE_OK.has(author)) return false;
    const m = X.srcMeta?.get(n.source_id);
    return m ? !!m.public_domain_excerpts : false;
  }
  function noteItem(n) {
    const author = authorOf(n), q = quotable(n, author);
    return { id: n.id, s: 0, sum: n.summary_en || String(n.value ?? ''), ex: q ? n.excerpt : null, cite: shortCite(n.cite, author), date: n.date, a117: n.applies_117, conf: n.confidence, kind: n.kind, author, subj: n.subject, src: n.source_id };
  }
  /** One military note of a unit's city (City notes, kind military; the one naming the unit first). */
  function militaryNote(u) {
    const notes = u?.city_id ? (X.R.city?.[u.city_id] || []) : []; if (!notes.length) return null;
    const mil = notes.filter(n => n.kind === 'military'); if (!mil.length) return null;
    const key = String(u.cognomen || '').toLowerCase();
    const pick = (key && mil.find(n => String(n.summary_en || '').toLowerCase().includes(key))) || mil.find(n => quotable(n)) || mil[0];
    return { it: noteItem(pick), lead: `At ${cityName(u.city_id)}:` };
  }

  /* ------------------------------------------------------------------ */
  /* Navigation                                                          */
  /* ------------------------------------------------------------------ */
  function locOf(noteId, ctx) {
    if (ctx?.t && ctx.id) return ctx;
    const l = noteLoc.get(noteId); if (l) return l;
    const R = X.R;
    for (const [t, coll] of [['city', R.city], ['hex', R.hex]]) if (coll) for (const [id, l2] of Object.entries(coll)) if (l2.some(n => n.id === noteId)) { noteLoc.set(noteId, { t, id }); return { t, id }; }
    return null;
  }
  function lonLatOf(loc) {
    if (!loc) return null;
    if (loc.t === 'city') { const c = D.cityById?.get(loc.id); return c ? [c.lon, c.lat, 40] : null; }
    if (loc.t === 'hex') { const i = map.hexIndex(loc.id); if (i < 0) return null; const C = D.hexes.cols, sc = D.hexes.scales || {}; return [C.lon[i] / (sc.lon || 1), C.lat[i] / (sc.lat || 1), 60]; }
    if (loc.t === 'prov') { const f = (D.provinces?.features || []).find(x => x.properties.id === loc.id); return f?.properties.label ? [f.properties.label[0], f.properties.label[1], 8] : null; }
    return null;
  }
  /** Flies the map to the place a note is about and pulses it. ctx = {t:'city'|'hex'|'prov', id} when known. */
  function flyToNote(noteId, ctx) {
    const loc = locOf(noteId, ctx); const ll = lonLatOf(loc); if (!ll) return false;
    map.flyTo(ll[0], ll[1], Math.max(ll[2], map.viewInfo().hexPx));
    pulse(loc.t, loc.id);
    return true;
  }
  /** Opens the panel of a note's place (City View → Ancient Sources, or the hex notes) scrolled to the note. */
  function openNote(noteId, ctx) {
    const loc = locOf(noteId, ctx); if (!loc) return;
    if (loc.t === 'city') {
      RC.selectCity(loc.id);
      waitFor(() => document.querySelector('.cv-tab[data-tab="ancient_sources"]'), tab => {
        if (tab.getAttribute('aria-selected') !== 'true') tab.click();
        scrollToNote(noteId);
      });
    } else if (loc.t === 'hex') { RC.openPanel('hexnotes', { hex: loc.id, note: noteId }); scrollToNote(noteId); }
    else if (loc.t === 'prov') { RC.openPanel('province', { id: loc.id }); scrollToNote(noteId); }
  }
  function waitFor(test, fn, tries = 40) { const el = test(); if (el) fn(el); else if (tries > 0) setTimeout(() => waitFor(test, fn, tries - 1), 120); }
  function scrollToNote(id) {
    waitFor(() => document.querySelector(`.rs-fact[data-id="${CSS.escape(id)}"]`), el => {
      el.closest('details')?.setAttribute('open', '');
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('is-flash'); setTimeout(() => el.classList.remove('is-flash'), 2200);
    }, 30);
  }

  /* ------------------------------------------------------------------ */
  /* Animation clock (shared with research.js ships)                     */
  /* ------------------------------------------------------------------ */
  let want = false, animTimer = 0;
  const wantFrame = () => { want = true; };
  // ~16 fps, slower when frames are expensive; paused when the tab is hidden or after 2 min without any activity
  let lastAct = performance.now();
  const wake = () => { const idle = performance.now() - lastAct > IDLE_MS; lastAct = performance.now(); if (idle) map.render(); };
  function scheduleAnim() {
    if (!want || animTimer || document.hidden || performance.now() - lastAct > IDLE_MS) { want = false; return; }
    want = false;
    const p = map.perf?.().frames?.p50 || 8;
    animTimer = setTimeout(() => { animTimer = 0; map.render(); }, p > 28 ? 160 : p > 12 ? 100 : 62);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  for (const ev of ['pointermove', 'pointerdown', 'wheel', 'keydown']) addEventListener(ev, wake, { passive: true });

  /* ------------------------------------------------------------------ */
  /* Seals                                                               */
  /* ------------------------------------------------------------------ */
  const sealCache = new Map();
  // A wax seal (red wax, scalloped rim, the author's initial pressed in it, a ring in the author's colour): it must read
  // at a glance as "an ancient source talks about this place", distinct from the map's round POI dots.
  const INITIAL = { Strabo: 'S', Pliny: 'P', 'Pliny the Younger': 'P', Pausanias: 'Pa', Vitruvius: 'V', Josephus: 'J', Tacitus: 'T' };
  function sealSprite(col, size, read, dpr, author) {
    const key = `${col}|${size}|${read}|${dpr}|${author}`; let cv = sealCache.get(key); if (cv) return cv;
    cv = document.createElement('canvas'); const W = size + 6;
    cv.width = cv.height = Math.ceil(W * dpr); cv.cssW = W;
    const g = cv.getContext('2d'); g.scale(dpr, dpr); g.translate(W / 2, W / 2);
    const r = size / 2, n = 9;
    const rim = () => { g.beginPath(); for (let k = 0; k <= 72; k++) { const a = k / 72 * Math.PI * 2, rr = r * (0.93 + 0.07 * Math.cos(a * n)); g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.closePath(); };
    const ini = INITIAL[author] || (author ? author[0] : '•');
    if (read) {
      rim(); g.fillStyle = 'rgba(30,14,10,.55)'; g.fill();
      g.lineWidth = 1.3; g.strokeStyle = 'rgba(196,72,60,.9)'; g.stroke();
      g.fillStyle = 'rgba(240,200,180,.75)';
    } else {
      g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 3; g.shadowOffsetY = 1.2;
      rim(); const gr = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
      gr.addColorStop(0, '#e0584a'); gr.addColorStop(0.55, '#a8261f'); gr.addColorStop(1, '#5e100c');
      g.fillStyle = gr; g.fill(); g.restore();
      g.lineWidth = 1.1; g.strokeStyle = col; rim(); g.stroke();
      g.beginPath(); g.arc(0, 0, r * 0.62, 0, Math.PI * 2); g.lineWidth = 0.8; g.strokeStyle = 'rgba(60,8,6,.75)'; g.stroke();
      g.fillStyle = '#ffe9c8';
    }
    g.font = `700 ${Math.round(size * (ini.length > 1 ? 0.48 : 0.62))}px "Cormorant Garamond", Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ini, 0, size * 0.04);
    sealCache.set(key, cv); return cv;
  }
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    return `rgb(${c.map(v => Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))).join(',')})`;
  }
  const OFFS = [[0, 0], [13, -11], [-13, -11], [14, 8], [-14, 8], [0, -17], [0, 16], [20, 0], [-20, 0]];
  let lastSeals = [];
  function sealTip(sl) {
    markRead(sl.note);
    const it = sl.it;
    const title = sl.t === 'city' ? cityName(sl.id) : (it.subj || 'A place in the sources');
    const sub = sl.t === 'city' ? (D.cityById?.get(sl.id)?.province || '') : (provName(X.hexProvinceKey?.(map.hexIndex(sl.id)) || '') || '');
    const n = sl.t === 'city' ? (X.R.city?.[sl.id]?.length || 0) : (X.R.hex?.[sl.id]?.length || 0);
    return `<div class="tt__card"><div class="tt__title">${esc(title)}</div>${sub ? `<div class="tt__sub">${esc(sub)} · <span class="tt__muted">${esc(it.author)}</span></div>` : ''}` +
      quoteHTML(it) + `<div class="tt__foot">Click: ${n > 1 ? `${n} ancient notes` : 'read the note'}</div></div>`;
  }
  function drawSeals(c, view) {
    lastSeals = [];
    if (!H || !seals.length || !(X.overlays?.().stories ?? true)) return;
    const hp = view.hexPx; if (hp < 4) return;
    const W = view.width, Hh = view.height;
    const K = Math.round(Math.max(14, W * Hh / 36000));
    const vis = [];
    for (const s of seals) {
      const [x, y] = view.toScreen(s.w[0], s.w[1]);
      if (x < -10 || y < -10 || x > W + 10 || y > Hh + 10) continue;
      vis.push({ s, x, y });
    }
    vis.sort((a, b) => b.s.s - a.s.s || (a.s.id < b.s.id ? -1 : 1));
    const size = hp < 8 ? 12 : hp < 20 ? 14 : 16;
    const a = clamp((hp - 4) / 0.8, 0, 1) * (view.lens ? 0.6 : 1);
    let shown = 0;
    for (const v of vis) {
      if (shown >= K) break;
      let pos = null;
      for (const [ox, oy] of OFFS) {
        const b = { x: v.x + ox - size / 2 - 1, y: v.y + oy - size / 2 - 1, w: size + 2, h: size + 2 };
        if (!view.collides(b)) { pos = [v.x + ox, v.y + oy, b]; break; }
      }
      if (!pos) continue;
      view.reserve(pos[2]);
      const read = isRead(v.s.note);
      const cv = sealSprite(AUTHOR_COLOR[v.s.author] || OTHER_COLOR, size, read, view.dpr || 1, v.s.author);
      c.globalAlpha = a;
      c.drawImage(cv, pos[0] - cv.cssW / 2, pos[1] - cv.cssW / 2, cv.cssW, cv.cssW);
      const sl = { ...v.s, x: pos[0], y: pos[1], read };
      lastSeals.push(sl); shown++;
      view.addHit({ x: pos[0], y: pos[1], r: size / 2 + 3, kind: 'seal', id: v.s.note, obj: sl, tip: () => sealTip(sl), onClick: () => { markRead(sl.note); openNote(sl.note, { t: sl.t, id: sl.id }); } });
    }
    c.globalAlpha = 1;
    if (hp >= 40) drawPullQuotes(c, view);
  }
  function wrap(c, s, maxW) {
    const ws = s.split(' '), lines = []; let cur = '';
    for (const w of ws) { const t = cur ? cur + ' ' + w : w; if (c.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur); return lines.slice(0, 4);
  }
  // v7 polish: at most ONE pull-quote card, only once the map has been still for 2 s, never during a tour, a flight or
  // the City View (the cards covered cities and banners at every zoom)
  let pqKey = '', pqStill = 0, pqTimer = 0;
  function drawPullQuotes(c, view) {
    if (RC.tours?.active?.() || RC.isOpen?.('city') || map.isAnimating?.()) { pqKey = ''; return; }
    const key = `${Math.round(view.width)}|${(view.hexPx || 0).toFixed(3)}|${Math.round(view.toScreen?.(0, 0)?.[0] || 0)}|${Math.round(view.toScreen?.(0, 0)?.[1] || 0)}`;
    const now = performance.now();
    if (key !== pqKey) { pqKey = key; pqStill = now; clearTimeout(pqTimer); pqTimer = setTimeout(() => map.requestRender?.() || map.render?.(), 2100); return; }
    if (now - pqStill < 2000) return;
    // only whole, short sayings (a capitalised sentence of ≤ 16 words): a clipped fragment reads as a glitch on the map
    const nW = t => String(t).trim().split(/\s+/).length;
    const cand = lastSeals.filter(s => s.it?.ex && nW(s.it.ex) <= 16 && nW(s.it.ex) >= 4 && /^[A-Z“"‘']/.test(s.it.ex.trim())).slice(0, 8);
    let n = 0;
    for (const s of cand) {
      if (n >= 1) break;
      c.font = 'italic 500 14px "Cormorant Garamond", Georgia, serif';
      const txt = `“${s.it.ex.trim().replace(/^[“"]|[”"]$/g, '')}”`;
      const lines = wrap(c, txt, 220);
      const lw = Math.max(...lines.map(l => c.measureText(l).width));
      c.font = '600 9.5px Inter, system-ui, sans-serif';
      const cite = `— ${s.it.cite}`; const cw = c.measureText(cite).width;
      const bw = Math.max(lw, cw) + 16, bh = lines.length * 16 + 22;
      let box = null;
      for (const [dx, dy] of [[12, -bh / 2], [-bw - 12, -bh / 2], [-bw / 2, 12], [-bw / 2, -bh - 12], [12, 8], [-bw - 12, 8]]) {
        const b = { x: s.x + dx, y: s.y + dy, w: bw, h: bh };
        if (b.x < 4 || b.y < 4 || b.x + bw > view.width - 4 || b.y + bh > view.height - 4) continue;
        if (!view.collides(b)) { box = b; break; }
      }
      if (!box) continue;
      view.reserve(box); n++;
      const col = AUTHOR_COLOR[s.author] || OTHER_COLOR;
      c.save();
      c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 8; c.shadowOffsetY = 2;
      roundRect(c, box.x, box.y, bw, bh, 6); c.fillStyle = 'rgba(24,18,13,.9)'; c.fill();
      c.restore();
      c.fillStyle = col; c.fillRect(box.x, box.y + 5, 2.5, bh - 10);
      c.lineWidth = 1; c.strokeStyle = 'rgba(201,151,74,.45)'; roundRect(c, box.x + 0.5, box.y + 0.5, bw - 1, bh - 1, 6); c.stroke();
      c.font = 'italic 500 14px "Cormorant Garamond", Georgia, serif'; c.textAlign = 'left'; c.textBaseline = 'top'; c.fillStyle = '#f3e6c6';
      lines.forEach((l, k) => c.fillText(l, box.x + 9, box.y + 6 + k * 16));
      c.font = '600 9.5px Inter, system-ui, sans-serif'; c.fillStyle = col; c.fillText(cite, box.x + 9, box.y + 8 + lines.length * 16);
      view.addHit({ x: box.x, y: box.y, w: bw, h: bh, kind: 'seal', id: s.note, obj: s, tip: () => sealTip(s), onClick: () => openNote(s.note, { t: s.t, id: s.id }) });
    }
  }
  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

  /* ------------------------------------------------------------------ */
  /* Pulses                                                              */
  /* ------------------------------------------------------------------ */
  const pulses = [];
  function pulse(kind, id) {
    const ll = lonLatOf({ t: kind, id }); if (!ll) return;
    pulses.push({ w: project(ll[0], ll[1]), t0: performance.now() });
    map.render();
  }
  // v7 polish: the active tour stop keeps a gold ring (slow pulse) on its target while the stop is shown
  let target = null;
  function setTarget(kind, id) {
    const ll = kind ? lonLatOf({ t: kind, id }) : null;
    target = ll ? { w: project(ll[0], ll[1]) } : null; map.render();
  }
  function drawPulses(c, view) {
    const now = performance.now();
    if (target && RC.tours?.active?.()) {
      const [x, y] = view.toScreen(target.w[0], target.w[1]), u = (now % 1800) / 1800;
      c.beginPath(); c.arc(x, y, 14, 0, Math.PI * 2); c.lineWidth = 3; c.strokeStyle = 'rgba(20,12,6,.6)'; c.stroke();
      c.lineWidth = 2; c.strokeStyle = 'rgba(255,214,120,.95)'; c.stroke();
      c.beginPath(); c.arc(x, y, 14 + u * 22, 0, Math.PI * 2); c.lineWidth = 2; c.strokeStyle = `rgba(255,226,150,${(1 - u) * 0.85})`; c.stroke();
      wantFrame();
    } else if (target && !RC.tours?.active?.()) target = null;
    for (let k = pulses.length - 1; k >= 0; k--) {
      const p = pulses[k], t = (now - p.t0) / 2400; if (t >= 1) { pulses.splice(k, 1); continue; }
      const [x, y] = view.toScreen(p.w[0], p.w[1]);
      for (const d of [0, 0.33]) {
        const u = (t * 2 + d) % 1;
        c.beginPath(); c.arc(x, y, 6 + u * 34, 0, Math.PI * 2);
        c.lineWidth = 2.2; c.strokeStyle = `rgba(255,226,150,${(1 - u) * 0.9})`; c.stroke();
      }
      wantFrame();
    }
  }

  /* ------------------------------------------------------------------ */
  /* AD 114–117 headline                                                 */
  /* ------------------------------------------------------------------ */
  // order of the campaign arrow: the attested war events, chained in the order of the campaign narrative (schematic line)
  const SPINE = ['Armenia', 'Edessa', 'Nisibis', 'Adiabene', 'Ctesiphon', 'Seleucia on the Tigris', 'Babylon', 'Charax Spasinou'];
  let HL = null;
  function prepHeadline() {
    const G = X.geo?.(); if (!G?.j || HL?.src === G.j) return HL;
    const ev = (G.j.layers?.war_events || []).filter(e => e.point && e.applies_117 !== 'no' && e.year >= 114 && e.year <= 117);
    const parth = ev.filter(e => /Parthian/.test(e.war || ''));
    const spine = [];
    // the campaign arrow was removed at the user's request: every Parthian-war event is drawn as a plain point
    const side = parth.filter(e => !spine.includes(e) && !/earthquake/i.test(e.what || ''));
    const quake = ev.filter(e => /earthquake/i.test(e.what || ''));
    const revolt = ev.filter(e => /Diaspora|Kitos/.test(e.war || ''));
    const W = e => project(e.point.lon, e.point.lat);
    HL = { src: G.j, spine: spine.map(e => ({ e, w: W(e) })), side: side.map(e => ({ e, w: W(e) })), quake: quake.map(e => ({ e, w: W(e) })), revolt: revolt.map(e => ({ e, w: W(e) })) };
    return HL;
  }
  function eventTip(e, what) {
    let s = `<div class="tt__card"><div class="tt__title">${esc(e.name)}</div><div class="tt__sub">${esc(what)} · ${esc(e.date || String(e.year))}</div>`;
    if (e.what) s += `<div class="tt__row"><b>${esc(e.what)}</b></div>`;
    if (e.summary) s += `<div class="tt__row">${esc(e.summary)}</div>`;
    s += `<div class="tt__row">${badgeHTML(e.status || 'attested', { full: false, sources: e.source_id || 'polities_battles' })} <span class="tt__muted">${esc(e.confidence || '')} confidence</span></div>`;
    if (e.cite?.text) s += `<div class="tt__foot">${esc(e.cite.text)}</div>`;
    return s + '</div>';
  }
  const RED = '#b3232f';
  function drawHeadline(c, view) {
    if (!(X.overlays?.().headline ?? true)) return;
    const hl = prepHeadline(); if (!hl) return;
    const hp = view.hexPx, now = performance.now();
    const sc = clamp(hp / 8, 0.8, 1.6);
    let animate = false;
    // campaign arrow (Catmull-Rom through the attested points)
    const P = hl.spine.map(o => view.toScreen(o.w[0], o.w[1]));
    if (P.length >= 2) {
      const path = new Path2D(); path.moveTo(P[0][0], P[0][1]);
      for (let k = 0; k < P.length - 1; k++) {
        const p0 = P[k - 1] || P[k], p1 = P[k], p2 = P[k + 1], p3 = P[k + 2] || p2;
        path.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
      }
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.lineWidth = 6 * sc; c.strokeStyle = 'rgba(25,8,8,.55)'; c.stroke(path);
      c.lineWidth = 3.2 * sc; c.strokeStyle = RED; c.stroke(path);
      c.setLineDash([2 * sc, 7 * sc]); c.lineWidth = 1.2 * sc; c.strokeStyle = 'rgba(255,214,160,.75)'; c.stroke(path); c.setLineDash([]);
      // arrow head at the last point
      const a = P[P.length - 1], b = P[P.length - 2], ang = Math.atan2(a[1] - b[1], a[0] - b[0]), L = 11 * sc;
      c.beginPath(); c.moveTo(a[0] + Math.cos(ang) * 4, a[1] + Math.sin(ang) * 4);
      c.lineTo(a[0] - Math.cos(ang - 0.45) * L, a[1] - Math.sin(ang - 0.45) * L); c.lineTo(a[0] - Math.cos(ang + 0.45) * L, a[1] - Math.sin(ang + 0.45) * L); c.closePath();
      c.fillStyle = RED; c.fill(); c.lineWidth = 1.2; c.strokeStyle = 'rgba(25,8,8,.8)'; c.stroke();
      // points + year ticks
      let lastY = null;
      hl.spine.forEach((o, k) => {
        const [x, y] = P[k];
        c.beginPath(); c.arc(x, y, 3.2 * sc, 0, Math.PI * 2); c.fillStyle = '#f4d9a8'; c.fill(); c.lineWidth = 1.4; c.strokeStyle = RED; c.stroke();
        if (o.e.year !== lastY) {
          lastY = o.e.year;
          const t = String(o.e.year); c.font = `700 ${Math.round(10 * sc)}px Cinzel, Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'bottom';
          const w = c.measureText(t).width, bx = { x: x - w / 2 - 2, y: y - 18 * sc, w: w + 4, h: 12 * sc };
          if (!view.collides(bx)) { view.reserve(bx); c.lineWidth = 3; c.strokeStyle = 'rgba(25,8,8,.8)'; c.strokeText(t, x, y - 5 * sc); c.fillStyle = '#ffd9a0'; c.fillText(t, x, y - 5 * sc); }
        }
        view.addHit({ x, y, r: 7 * sc, kind: 'event', id: o.e.id, obj: o.e, tip: () => eventTip(o.e, 'Trajan’s Parthian war') });
      });
      const mid = P[Math.floor(P.length / 2)];
      view.addHit({ x: mid[0], y: mid[1], r: 10 * sc, kind: 'event', id: 'parthian-war', obj: null, tip: () => campaignTip(hl) });
    }
    for (const o of hl.side) {
      const [x, y] = view.toScreen(o.w[0], o.w[1]); if (x < -20 || y < -20 || x > view.width + 20 || y > view.height + 20) continue;
      c.beginPath(); c.arc(x, y, 2.8 * sc, 0, Math.PI * 2); c.fillStyle = RED; c.fill(); c.lineWidth = 1; c.strokeStyle = '#f4d9a8'; c.stroke();
      view.addHit({ x, y, r: 6 * sc, kind: 'event', id: o.e.id, obj: o.e, tip: () => eventTip(o.e, 'Trajan’s Parthian war') });
    }
    // Diaspora revolt: pulsing ember rings
    const ph = (now % 2200) / 2200;
    for (const o of hl.revolt) {
      const [x, y] = view.toScreen(o.w[0], o.w[1]); if (x < -30 || y < -30 || x > view.width + 30 || y > view.height + 30) continue;
      animate = true;
      const r0 = 3.5 * sc, u = (ph + (o.w[0] % 997) / 997) % 1;
      c.beginPath(); c.arc(x, y, r0 + u * 10 * sc, 0, Math.PI * 2); c.lineWidth = 1.8; c.strokeStyle = `rgba(255,122,42,${0.85 * (1 - u)})`; c.stroke();
      c.beginPath(); c.arc(x, y, r0, 0, Math.PI * 2);
      const g = c.createRadialGradient(x, y, 0, x, y, r0); g.addColorStop(0, '#ffd37a'); g.addColorStop(1, '#d2471c');
      c.fillStyle = g; c.fill(); c.lineWidth = 1; c.strokeStyle = 'rgba(40,10,4,.8)'; c.stroke();
      view.addHit({ x, y, r: 7 * sc, kind: 'event', id: o.e.id, obj: o.e, tip: () => eventTip(o.e, 'Diaspora revolt (Kitos War)') });
    }
    for (const o of hl.quake) {
      const [x, y] = view.toScreen(o.w[0], o.w[1]);
      const r = 6 * sc;
      c.beginPath();
      for (let k = 0; k <= 8; k++) c.lineTo(x - r + (2 * r * k) / 8, y + (k % 2 ? -r * 0.6 : r * 0.6));
      c.lineWidth = 3.4; c.strokeStyle = 'rgba(25,8,8,.75)'; c.stroke(); c.lineWidth = 1.8; c.strokeStyle = '#ffb347'; c.stroke();
      view.addHit({ x, y, r: 8 * sc, kind: 'event', id: o.e.id, obj: o.e, tip: () => eventTip(o.e, 'Earthquake') });
    }
    if (animate) wantFrame();
  }
  function campaignTip(hl) {
    const ys = hl.spine.map(o => o.e.year);
    let s = `<div class="tt__card"><div class="tt__title">Trajan’s Parthian war</div><div class="tt__sub">AD ${Math.min(...ys)}–${Math.max(...ys)} · the Empire at its greatest extent</div>`;
    s += `<div class="tt__row">${hl.spine.map(o => `<b>${esc(o.e.name)}</b> ${o.e.year}`).join(' → ')}</div>`;
    s += `<div class="tt__note">Line drawn through the attested places in the order of the campaign narrative (route schematic).</div>`;
    const c0 = hl.spine[0]?.e.cite; if (c0?.text) s += `<div class="tt__foot">${esc(c0.text)}</div>`;
    return s + '</div>';
  }

  /* legend chip (on by default; click toggles the layer) */
  function legendChip() {
    const host = map?.canvas?.parentElement; if (!host || host.querySelector('.st-chip')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'st-chip';
    b.innerHTML = '<span class="st-chip__dot"></span><span class="st-chip__ring"></span><span class="st-chip__t">Events of AD 114–117</span>';
    b.title = 'Red points: Trajan’s Parthian war (114–116). Ember rings: the Diaspora revolt (115–117). Zig-zag: Antioch earthquake (115). Click to hide or show.';
    const sync = () => b.setAttribute('aria-pressed', String(X.overlays?.().headline ?? true));
    b.onclick = () => { X.setOverlay?.('headline', !(X.overlays?.().headline ?? true)); sync(); };
    sync(); host.append(b);
  }

  /* methodology toast (once, on the first local zoom) */
  function toast() {
    let shown = false; try { shown = !!localStorage.getItem(TOAST_KEY); } catch { /* private mode */ }
    if (shown) return;
    const off = RC.on?.('map:view', info => {
      if (shown || !info || info.hexPx < 40) return;
      shown = true; try { localStorage.setItem(TOAST_KEY, '1'); } catch { /* ignored */ }
      const host = map?.canvas?.parentElement; if (!host) return;
      const el = document.createElement('div'); el.className = 'st-toast'; el.setAttribute('role', 'status');
      el.innerHTML = '<span>Towns and decor are modeled; facts carry their status. See <a href="#panel=help">Almanac</a>.</span><button type="button" aria-label="Dismiss">×</button>';
      el.querySelector('button').onclick = () => el.remove();
      el.querySelector('a').onclick = e => { e.preventDefault(); RC.openPanel('help'); el.remove(); };
      host.append(el); setTimeout(() => el.classList.add('is-out'), 9000); setTimeout(() => el.remove(), 9600);
      if (typeof off === 'function') off();
    });
  }

  if (map?.addLayer) {
    map.addLayer({ id: 'rs-seals', z: 58, draw: drawSeals });
    map.addLayer({ id: 'rs-headline', z: 61, draw: drawHeadline });
    map.addLayer({ id: 'rs-pulse', z: 96, draw: drawPulses });
    map.addLayer({ id: 'rs-anim', z: 999, draw: () => scheduleAnim() });
  }
  RC.once?.('app:ready', () => { legendChip(); toast(); });
  if (document.readyState === 'complete' && RC.map) setTimeout(legendChip, 0);

  const api = {
    ready, best, all, quoteHTML, hexStory, hexCardHTML, cityHoverHTML,
    sealsInView: () => lastSeals.map(s => ({ t: s.t, id: s.id, note: s.note, author: s.author, s: s.s, x: s.x, y: s.y, read: s.read })),
    flyToNote, openNote, pulse, setTarget, isRead, markRead, wantFrame, authorOf, shortCite, citeKey, quotable, noteItem, militaryNote,
    cityFlag: cid => H?.city_flags?.[cid] || null,
    annona: cid => ANNONA[cid] || null,
    data: () => H,
  };
  RC.stories = api;
  return api;
}
