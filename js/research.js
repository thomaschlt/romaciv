// ROMACIV — text research ("Ancient Sources") in the UI and on the map.
// Data: web/data/research/{meta, city_notes, hex_notes, province_notes, geo}.json (pipeline/norm_research.py,
// pipeline/norm_research_geo.py). See web/js/API.md § Research.
//
// - RC.research API: notes per city / hex / province, DOM renderers for the City View tab, the Hex tab,
//   the "?" Ancient sources tab and the advisors' province chips.
// - Panels: 'province' {id} (province notes), 'hexnotes' {hex} (all notes of a hex).
// - Map layers (zoom rules of API.md § Zoom levels): neighbour polity names (Empire zoom), peoples outside the
//   Empire, battle / war-event markers (≥ 14 px, in the hex icon slots), new amphitheatres / aqueducts as hex-centred POI icons (≥ 14 px,
//   same slots as poi.json icons), Ostia trade links (toggle).
// - Hex / object tooltips: hex notes, new research objects of the hex, amphitheatre capacities, aqueduct lengths.

import * as SP from './sprites.js';
import { initStories, authorOf, citeKey, ANCIENT, AUTHOR_COLOR } from './stories.js';

const KIND_LABEL = {
  monument: 'Monuments', city_description: 'Descriptions', route: 'Routes and travel', city_status: 'Civic status',
  product: 'Products', military: 'Military', geography: 'Geography', resource_site: 'Resources', politics: 'Politics',
  economy: 'Economy', culture: 'Culture and religion', trade: 'Trade', people_group: 'Peoples',
  agriculture_yield: 'Agriculture', event: 'Events', rule: 'Laws and rules', population: 'Population',
};
const KIND_ORDER = ['city_description', 'city_status', 'monument', 'culture', 'economy', 'trade', 'product',
  'resource_site', 'agriculture_yield', 'route', 'military', 'politics', 'event', 'population', 'people_group', 'geography', 'rule'];
const OVERLAY_KEY = 'romaciv.rs.overlays.v2';
const OVERLAYS = {
  headline: { label: 'Events of AD 114–117', tip: 'Trajan’s Parthian war (red points at the attested places), the Diaspora revolt (ember rings) and the Antioch earthquake. Every zoom.', def: true },
  stories: { label: 'Story seals', tip: 'Wax seals on the places an ancient author wrote about (Strabo bronze, Pliny green, Pausanias blue, Vitruvius grey). Hover to read; click to open the notes.', def: true },
  ostia: { label: 'Ostia grain and trade links', tip: 'Shipping links of Ostia-Portus: corporation offices of the Piazzale delle Corporazioni (mosaics c. AD 190–210) and Pliny’s sailing times (NH 19.1). Ships are animated decor along the recorded links only. Empire and region zoom.', def: true },
  polities: { label: 'Neighbouring states and peoples', tip: 'Names of the polities and peoples beyond the frontier in AD 117 (Cliopatria, Pleiades). Empire and region zoom.', def: true },
  battles: { label: 'Earlier battles, 100 BC – AD 113', tip: 'Muted crossed swords: earlier battles and sieges (Wikidata / Wikipedia) and Trajan’s Dacian wars, as context. Counts per province below region zoom.', def: false },
};
// Latin name of the goods of the Ostia links (translation of the English label, not a source statement)
const GOODS_LA = [[/grain/i, 'frumentum'], [/olive oil/i, 'oleum'], [/marble/i, 'marmor'], [/fish sauce|garum/i, 'garum'], [/salted fish/i, 'salsamenta'],
  [/wine/i, 'vinum'], [/wild animals|exotic animals/i, 'ferae'], [/pozzolana/i, 'pulvis Puteolanus'], [/wood/i, 'lignum']];
const MAP_BBOX = [-10.5, 22.5, 50, 56]; // lon/lat range of the hex grid (labels of distant polities are not drawn)
const TRAJANIC = 98; // battles from Trajan's accession are drawn in red

export function init(RC) {
  const U = RC.util;
  const { h, mount, esc, badge, badgeHTML, fmtNum, caveat, sourceLink } = U;
  const D = RC.data;
  const map = RC.map;

  if (!document.querySelector('link[href$="css/research.css"]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/research.css'; document.head.append(l);
  }

  /* ------------------------------------------------------------------ */
  /* Data                                                               */
  /* ------------------------------------------------------------------ */
  const R = { meta: null, city: null, hex: null, prov: null, geo: null };
  const srcMeta = new Map();
  const loaders = {};
  function get(name) {
    if (!loaders[name]) {
      loaders[name] = RC.load(`research/${name}`).then(j => { onLoaded(name, j); return j; });
      loaders[name].catch(err => { console.warn(`[research] ${name}:`, err.message); delete loaders[name]; });
    }
    return loaders[name];
  }
  function onLoaded(name, j) {
    if (name === 'meta') { R.meta = j; for (const s of j.sources || []) srcMeta.set(s.id, s); }
    else if (name === 'city_notes') {
      R.city = j.notes || {};
      // City View already open: show the count on the Ancient Sources tab
      const t = document.querySelector('.cv-tab[data-tab="ancient_sources"]'), n = R.city[RC.state.city]?.length || 0;
      if (t && !t.querySelector('.cv-tab__n')) { if (n) t.append(h('span.cv-tab__n', fmtNum(n, 0))); else t.classList.add('is-empty'); }
    }
    else if (name === 'hex_notes') R.hex = j.notes || {};
    else if (name === 'province_notes') R.prov = j.provinces || {};
    else if (name === 'geo') prepareGeo(j);
    map?.render();
    RC.emit('research:loaded', name);
  }
  // small files first (map layers, tooltips), the 3 MB city notes on demand or when idle
  const ric = window.requestIdleCallback || (fn => setTimeout(fn, 1500));
  RC.once('app:ready', () => {
    get('meta'); get('geo'); get('hex_notes'); get('province_notes');
    ric(() => get('city_notes'), { timeout: 6000 });
  });
  RC.on('city:select', id => { if (id) get('city_notes'); });

  /* ------------------------------------------------------------------ */
  /* Fact rendering                                                     */
  /* ------------------------------------------------------------------ */
  const srcTitle = id => srcMeta.get(id)?.title || D.sourceById?.get(id)?.title || id;
  const SRC_SHORT = {
    ancient_travel: 'Itineraries & ORBIS', aqueducts_amphitheaters: 'Amphitheatres & aqueducts (Heath, Wikipedia)',
    daily_life_politics: 'Pliny the Younger, Frontinus, Suetonius, Juvenal', epigraphy_ports: 'Ostia & ports (Bakker et al.)',
    military_legions: 'Ritterling, Cassius Dio, Tacitus', pausanias: 'Pausanias', platner_rome: 'Platner & Ashby',
    pliny_agri: 'Pliny NH 14–19, 31', pliny_geo_east: 'Pliny NH 5–6', pliny_geo_west: 'Pliny NH 3–4', pliny_mines_stones: 'Pliny NH 33–37',
    polities_battles: 'Polities & battles (Cliopatria, Wikidata)', rostovtzeff: 'Rostovtzeff', scheidel_friesen: 'Scheidel & Friesen 2009',
    strabo_asia_minor: 'Strabo 11–14', strabo_east_africa: 'Strabo 15–17', strabo_greece_balkans: 'Strabo 7–10', strabo_italy: 'Strabo 5–6',
    strabo_west: 'Strabo 3–4', vitruvius: 'Vitruvius',
  };
  const srcShort = id => {
    if (SRC_SHORT[id]) return SRC_SHORT[id];
    const s = srcMeta.get(id); if (!s) return id;
    const a = String(s.author || '').split(/[;(]/)[0].trim();
    return a.length > 2 && a.length < 48 ? a : String(s.title || id).split(/[;:(]/)[0].trim();
  };
  const ext = (href, label, tip) => href ? h('a.rs-ext', { href, target: '_blank', rel: 'noopener noreferrer', 'data-tip': tip || href }, label) : h('span', label);
  function applies(a, reason) {
    return a === 'uncertain'
      ? h('span.rs-chip.rs-chip--unc', { 'data-tip': reason || 'The source does not establish that this was true in AD 117 (date range straddles 117, or later evidence).' }, 'uncertain for 117')
      : h('span.rs-chip.rs-chip--yes', { 'data-tip': reason || 'Applies to AD 117 (checked against the date of the fact).' }, '117 ✓');
  }
  const CONF_TIP = { high: 'High confidence: explicit statement in the source, location certain.', medium: 'Medium confidence: statement or place identification needs some interpretation.', low: 'Low confidence: vague statement, uncertain identification or position.' };
  const conf = c => c ? h(`span.rs-chip.rs-chip--c-${c}`, { 'data-tip': CONF_TIP[c] || '' }, `${c} confidence`) : null;
  function valueLine(n) {
    if (n.value === null || n.value === undefined || typeof n.value !== 'number') return null;
    return h('span.rs-val', fmtNum(n.value), n.unit ? ` ${n.unit}` : '');
  }
  // The site is in English: quotations are shown only when they are English translations. Not shown: the raw
  // Latin OCR station lines of the Itinerarium (ancient_travel) and the German of Ritterling's RE article.
  const NOT_EN = /\b(und|seit|bis|der|die|das|im|von|zu|nach|ein|eine|wurde|unter|Standlager)\b/;
  const showExcerpt = n => (RC.stories?.quotable ? RC.stories.quotable(n) : !!n.excerpt && n.source_id !== 'ancient_travel' && !NOT_EN.test(n.excerpt));
  /* "Same passage also mentions…": index citeKey (author + book.chapter) → places */
  let passIdx = null, passVer = '';
  function passageIndex() {
    const ver = `${R.city ? 1 : 0}${R.hex ? 1 : 0}`;
    if (passIdx && passVer === ver) return passIdx;
    passIdx = new Map(); passVer = ver;
    const add = (t, id, n) => { const k = citeKey(n); if (!k) return; let l = passIdx.get(k); if (!l) passIdx.set(k, (l = [])); if (!l.some(x => x.t === t && x.id === id)) l.push({ t, id, name: t === 'city' ? (D.cityById?.get(id)?.name_la || D.cityById?.get(id)?.name || id) : (n.subject || id) }); };
    for (const [id, l] of Object.entries(R.city || {})) for (const n of l) add('city', id, n);
    for (const [id, l] of Object.entries(R.hex || {})) for (const n of l) add('hex', id, n);
    return passIdx;
  }
  function goPlace(p) {
    if (p.t === 'city') RC.selectCity(p.id, { fly: true });
    else { RC.openPanel('hexnotes', { hex: p.id }); const i = map.hexIndex(p.id); if (i >= 0) map.flyTo(D.hexes.cols.lon[i] / (D.hexes.scales?.lon || 1), D.hexes.cols.lat[i] / (D.hexes.scales?.lat || 1), Math.max(40, map.viewInfo().hexPx)); }
  }
  function sameChips(n, ctx) {
    const k = citeKey(n); if (!k) return null;
    const l = (passageIndex().get(k) || []).filter(p => !(ctx && p.t === ctx.t && p.id === ctx.id));
    if (!l.length) return null;
    const pre = k.split('|');
    return h('div.rs-same', h('span.rs-same__k', `${pre[0]} ${pre[1]} also mentions`),
      l.slice(0, 6).map(p => h('button.rs-same__c', { type: 'button', onclick: () => goPlace(p), 'data-tip': p.t === 'city' ? 'Open the city' : 'Open the place' }, p.name)),
      l.length > 6 ? h('span.xsmall.muted', ` +${l.length - 6}`) : null);
  }
  function factEl(n, { showSubject = true, ctx = null } = {}) {
    const author = authorOf(n);
    return h('article.rs-fact', { dataset: { id: n.id }, style: `--qc:${AUTHOR_COLOR[author] || '#c9974a'}` },
      h('p.rs-fact__sum', showSubject && n.subject ? h('b.rs-fact__subj', n.subject, ' — ') : null, n.summary_en || String(n.value ?? ''), valueLine(n) ? [' ', valueLine(n)] : null),
      showExcerpt(n) ? h('blockquote.rs-fact__ex', h('i', `“${n.excerpt}”`)) : null,
      h('div.rs-fact__meta',
        h('button.rs-fly', { type: 'button', 'aria-label': 'Show on the map', 'data-tip': 'Show this place on the map', onclick: () => RC.stories?.flyToNote(n.id, ctx) }, '⌖'),
        ext(n.url, n.cite || srcShort(n.source_id), n.url ? `${n.cite || ''}\n${n.url}` : null),
        n.date ? h('span.rs-fact__date', n.date) : null,
        applies(n.applies_117), conf(n.confidence),
        h('span.rs-fact__src', badge('attested', { sources: n.source_id, full: false, note: `Read in: ${srcTitle(n.source_id)}` }), ' ', sourceLink(n.source_id, author === 'Other' ? srcShort(n.source_id) : author))),
      sameChips(n, ctx));
  }
  const authorRank = a => (ANCIENT.has(a) ? 0 : a === 'Platner & Ashby' || a === 'Rostovtzeff' ? 1 : 2);
  /** Notes grouped by author (default) or theme, with a text filter, an author filter and "show all" per group. */
  function factList(notes, { open = 3, per = 10, filter = true, showSubject = true, emptyText = 'No note.', groupBy = 'author', ctx = null } = {}) {
    if (!notes?.length) return h('p.rs-empty', emptyText);
    const wrap = h('div.rs-facts');
    const groupsEl = h('div.rs-groups');
    let q = '', src = '', unc = true, gb = groupBy;
    const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const auth = new Map(notes.map(n => [n, authorOf(n)]));
    const text = new Map(notes.map(n => [n, norm([n.subject, n.summary_en, n.excerpt, n.cite, n.value, auth.get(n), srcTitle(n.source_id)].join(' '))]));
    function draw() {
      const nq = norm(q.trim());
      const list = notes.filter(n => (!nq || text.get(n).includes(nq)) && (!src || auth.get(n) === src) && (unc || n.applies_117 !== 'uncertain'));
      const by = new Map();
      const keyOf = n => gb === 'author' ? auth.get(n) : n.kind;
      for (const n of list) { const k = keyOf(n); if (!by.has(k)) by.set(k, []); by.get(k).push(n); }
      const kinds = [...by.keys()].sort(gb === 'author'
        ? (a, b) => authorRank(a) - authorRank(b) || by.get(b).length - by.get(a).length
        : (a, b) => (KIND_ORDER.indexOf(a) + 1 || 99) - (KIND_ORDER.indexOf(b) + 1 || 99));
      if (gb === 'author') for (const l of by.values()) l.sort((a, b) => (showExcerpt(b) - showExcerpt(a)) || ((KIND_ORDER.indexOf(a.kind) + 1 || 99) - (KIND_ORDER.indexOf(b.kind) + 1 || 99)));
      groupsEl.replaceChildren(...kinds.map((k, gi) => {
        const items = by.get(k);
        const body = h('div.rs-group__body');
        const fill = all => {
          body.replaceChildren(...items.slice(0, all ? items.length : per).map(n => factEl(n, { showSubject, ctx })));
          if (!all && items.length > per) body.append(h('button.btn.btn--small.btn--ghost.rs-more', { type: 'button', onclick: () => fill(true) }, `Show all ${items.length}`));
        };
        fill(false);
        const label = gb === 'author' ? (k === 'Other' ? 'Other sources' : k) : (KIND_LABEL[k] || k.replace(/_/g, ' '));
        return h('details.rs-group', { open: gi < open || !!nq, style: gb === 'author' ? `--qc:${AUTHOR_COLOR[k] || '#c9974a'}` : null, class: gb === 'author' ? 'rs-group--author' : null },
          h('summary.rs-group__t', label, h('span.rs-group__n', String(items.length))), body);
      }));
      if (!kinds.length) groupsEl.replaceChildren(h('p.rs-empty', 'No note matches the filter.'));
      count.textContent = list.length === notes.length ? `${notes.length} notes` : `${list.length} / ${notes.length} notes`;
    }
    const count = h('span.xsmall.muted.rs-count');
    if (filter && notes.length > 6) {
      const authors = [...new Set(notes.map(n => auth.get(n)))].sort((a, b) => authorRank(a) - authorRank(b) || a.localeCompare(b));
      const nUnc = notes.filter(n => n.applies_117 === 'uncertain').length;
      const gbBtn = h('button.btn.btn--small.btn--ghost.rs-gb', { type: 'button', onclick: () => { gb = gb === 'author' ? 'kind' : 'author'; gbBtn.textContent = gb === 'author' ? 'Group by theme' : 'Group by author'; draw(); } }, gb === 'author' ? 'Group by theme' : 'Group by author');
      wrap.append(h('div.rs-toolbar',
        h('input.input.rs-q', { type: 'search', placeholder: 'Filter notes…', 'aria-label': 'Filter notes', oninput: U.debounce(e => { q = e.target.value; draw(); }, 120) }),
        authors.length > 1 ? h('select.select.rs-sel', { 'aria-label': 'Author', onchange: e => { src = e.target.value; draw(); } },
          h('option', { value: '' }, `All authors (${authors.length})`),
          authors.map(a => h('option', { value: a }, `${a === 'Other' ? 'Other sources' : a} (${notes.filter(n => auth.get(n) === a).length})`))) : null,
        gbBtn,
        nUnc ? h('label.rs-unc.xsmall', h('input', { type: 'checkbox', checked: true, onchange: e => { unc = e.target.checked; draw(); } }), ` uncertain for 117 (${nUnc})`) : null,
        count));
    } else wrap.append(count);
    wrap.append(groupsEl);
    draw();
    return wrap;
  }
  /** "What the ancients say": the best stored quotes of a place (highlights order). */
  function heroQuotes(kind, id, ctx) {
    const items = RC.stories?.all(kind, id) || [];
    const qs = items.filter(it => it.ex).slice(0, 3);
    if (!qs.length) return null;
    return h('section.rs-hero', h('h3.rs-hero__t', 'What the ancients say'),
      qs.map(it => h('figure.rs-hero__q', { style: `--qc:${AUTHOR_COLOR[it.author] || '#c9974a'}` },
        h('blockquote', `“${/^[a-z]/.test(it.ex) ? '…' + it.ex : it.ex}”`),
        h('figcaption', '— ', h('a', { href: '#', onclick: e => { e.preventDefault(); RC.stories.openNote(it.id, ctx); } }, it.cite), ' ',
          h('button.rs-fly', { type: 'button', 'aria-label': 'Show on the map', 'data-tip': 'Show on the map', onclick: () => RC.stories.flyToNote(it.id, ctx) }, '⌖')))));
  }
  const rulesNote = () => h('p.xsmall.muted.rs-rules',
    'Facts read in ancient texts and scholarly datasets, paraphrased in English. Quotations (in italics) only from public-domain translations, 25 words at most. ',
    'Only facts that apply to AD 117 are shown; "uncertain for 117" marks facts whose date straddles 117. ',
    h('a', { href: '#panel=help&tab=research', onclick: e => { e.preventDefault(); RC.openPanel('help', { tab: 'research' }); } }, 'About these sources'), '.');

  /* ------------------------------------------------------------------ */
  /* Provinces                                                          */
  /* ------------------------------------------------------------------ */
  const provName = key => R.prov?.[key]?.name || (D.provinces?.features || []).find(f => f.properties.id === key)?.properties.display_name || key.replace(/^(dare_prov_|other:)/, '').replace(/_/g, ' ');
  function cityProvinceKey(c, d) {
    return d?.master?.province_dare_id || (c?.hx != null && D.hexes?.dicts?.province_id ? D.hexes.dicts.province_id[D.hexes.cols.province[c.hx]] : null) || null;
  }
  function hexProvinceKey(i) {
    const p = D.hexes?.cols?.province?.[i];
    return p === null || p === undefined ? null : D.hexes.dicts.province_id?.[p] || null;
  }
  function provinceBlock(key, { limit = 4 } = {}) {
    const P = R.prov?.[key]; if (!P?.notes?.length) return null;
    const notes = P.notes;
    return h('section.section.rs-prov',
      h('h3.section__title', `The province: ${P.name}`),
      h('p.small.muted', `${notes.length} note${notes.length > 1 ? 's' : ''} on ${P.name} as a whole (region-level facts not tied to one city).`),
      notes.slice(0, limit).map(n => factEl(n, { ctx: { t: 'prov', id: key } })),
      h('button.btn.btn--small', { type: 'button', onclick: () => RC.openPanel('province', { id: key }) }, notes.length > limit ? `All ${notes.length} notes on ${P.name}` : `Open ${P.name}`));
  }
  RC.registerPanel('province', {
    title: p => `Province — ${provName(p?.id || '')}`,
    side: 'right',
    async render(el, p) {
      mount(el, h('div.placeholder', 'Loading…'));
      await Promise.all([get('province_notes'), get('meta')]).catch(() => null);
      if (!el.isConnected) return;
      const key = p?.id; const P = R.prov?.[key];
      RC.setPanelTitle('right', `Province — ${provName(key || '')}`);
      if (!P) { mount(el, caveat(`No research notes for this province (${key || '—'}).`, 'info'), provinceChips()); return; }
      const feat = (D.provinces?.features || []).find(f => f.properties.id === key);
      const cities = feat ? (D.cities?.cities || []).filter(c => c.prov === feat.properties.i && c.size).sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 8) : [];
      mount(el,
        h('p.lead', h('b', P.name), key.startsWith('other:') ? h('span.muted', ' — region outside the DARE provinces') : null),
        feat?.properties.label ? h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => map.flyTo(feat.properties.label[0], feat.properties.label[1], 6) }, 'Show on the map') : null,
        cities.length ? h('p.small', 'Largest cities: ', cities.map((c, k) => [k ? ', ' : '', h('a.rs-link', { href: `#city=${c.id}`, onclick: e => { e.preventDefault(); RC.selectCity(c.id, { fly: true }); } }, c.name)])) : null,
        heroQuotes('prov', key, { t: 'prov', id: key }),
        factList(P.notes, { open: 4, ctx: { t: 'prov', id: key } }),
        rulesNote(),
        h('details.rs-other', h('summary.small', 'Other provinces'), provinceChips()));
    },
  });
  /** Chips of every province / region with notes → 'province' panel (Advisors, province panel). */
  function provinceChips() {
    if (!R.prov) { const el = h('div.rs-chips', h('span.xsmall.muted', 'Loading…')); get('province_notes').then(() => el.replaceWith(provinceChips())).catch(() => null); return el; }
    const keys = Object.keys(R.prov).sort((a, b) => (a.startsWith('other:') - b.startsWith('other:')) || R.prov[a].name.localeCompare(R.prov[b].name));
    return h('div.rs-chips', keys.map(k => h('button.rs-pchip', { type: 'button', class: k.startsWith('other:') ? 'is-other' : null, onclick: () => RC.openPanel('province', { id: k }), 'data-tip': k.startsWith('other:') ? 'Region outside the DARE provinces' : 'Roman province (DARE)' },
      R.prov[k].name, h('span.rs-pchip__n', String(R.prov[k].notes.length)))));
  }

  /* ------------------------------------------------------------------ */
  /* Hex notes panel                                                    */
  /* ------------------------------------------------------------------ */
  /** Panel title of a hex: best subject (or settlement) + province, never the hex id. */
  function hexTitle(id) {
    const i = map.hexIndex(id);
    const it = RC.stories?.best('hex', id);
    const notes = R.hex?.[id] || [];
    const subj = it?.subj || notes.find(n => n.subject)?.subject || null;
    const key = i >= 0 ? hexProvinceKey(i) : null;
    return [subj || 'A place in the sources', key ? provName(key) : null].filter(Boolean).join(' · ');
  }
  /** The 3 nearest cities of a point, in Roman miles (computed, great-circle). */
  function nearby(lon, lat, n = 3) {
    const RM = 1.4785, rad = Math.PI / 180;
    const d = c => 6371 * Math.acos(Math.min(1, Math.sin(lat * rad) * Math.sin(c.lat * rad) + Math.cos(lat * rad) * Math.cos(c.lat * rad) * Math.cos((c.lon - lon) * rad))) / RM;
    return (D.cities?.cities || []).filter(c => c.lon != null && c.empire !== false && !c.not_117 && Math.abs(c.lat - lat) < 2 && Math.abs(c.lon - lon) < 3)
      .map(c => ({ c, d: d(c) })).sort((a, b) => a.d - b.d).slice(0, n);
  }
  function nearbyEl(lon, lat) {
    const l = nearby(lon, lat); if (!l.length) return null;
    return h('p.small.rs-nearby', h('span.muted', 'Nearby: '), l.map((x, k) => [k ? ' · ' : '', h('a.rs-link', { href: `#city=${x.c.id}`, onclick: e => { e.preventDefault(); RC.selectCity(x.c.id, { fly: true }); } }, x.c.name_la || x.c.name), h('span.muted', ` ${fmtNum(Math.round(x.d), 0)} mi`)]),
      ' ', h('span.rs-chip', { 'data-tip': 'Straight-line distance in Roman miles (1 mile = 1.48 km), computed.' }, 'computed'));
  }
  RC.registerPanel('hexnotes', {
    title: p => (R.hex && p?.hex ? hexTitle(p.hex) : 'Ancient sources'),
    side: 'right',
    async render(el, p) {
      mount(el, h('div.placeholder', 'Loading…'));
      await Promise.all([get('hex_notes'), get('meta'), get('geo'), get('province_notes'), RC.stories?.ready].filter(Boolean)).catch(() => null);
      if (!el.isConnected) return;
      const id = p?.hex; const i = id ? map.hexIndex(id) : -1;
      const notes = (R.hex?.[id] || []);
      const pois = i >= 0 ? (geoPoisByHex.get(i) || []) : [];
      const key = i >= 0 ? hexProvinceKey(i) : null;
      const ctx = { t: 'hex', id };
      RC.setPanelTitle('right', id ? hexTitle(id) : 'Ancient sources');
      const lon = i >= 0 ? D.hexes.cols.lon[i] / (D.hexes.scales?.lon || 1) : null, lat = i >= 0 ? D.hexes.cols.lat[i] / (D.hexes.scales?.lat || 1) : null;
      mount(el,
        i >= 0 ? h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => { map.flyTo(lon, lat, 60); RC.stories?.pulse('hex', id); } }, '⌖ Show on the map') : null,
        i >= 0 ? nearbyEl(lon, lat) : null,
        heroQuotes('hex', id, ctx),
        pois.length ? h('section.section', h('h3.section__title', 'New objects from the research'), pois.map(o => h('div.rs-poi', { html: geoPoiHTML(o) }))) : null,
        h('section.section', h('h3.section__title', `Notes (${notes.length})`), factList(notes, { open: 5, emptyText: 'No note on this hex.', ctx })),
        key ? provinceBlock(key, { limit: 2 }) : null,
        rulesNote());
      if (!R.city) get('city_notes').then(() => { /* same-passage chips can now include cities on the next render */ }).catch(() => null);
    },
  });
  // open the hex notes when a hex with notes is clicked (desktop; only if no other right panel is in the way)
  RC.on('hex:select', p => {
    if (!p || innerWidth <= 720 || !R.hex?.[p.id]?.length) return;
    const cur = RC.state.panel;
    if (cur && cur !== 'hexnotes' && cur !== 'province') return;
    RC.openPanel('hexnotes', { hex: p.id });
  });

  /* ------------------------------------------------------------------ */
  /* City View helpers                                                  */
  /* ------------------------------------------------------------------ */
  async function cityTab(c, d) {
    await Promise.all([get('city_notes'), get('meta'), get('province_notes')]);
    const notes = R.city?.[c.id] || [];
    const key = cityProvinceKey(c, d);
    await RC.stories?.ready?.catch(() => null);
    const nSrc = new Set(notes.map(n => authorOf(n))).size;
    return [
      heroQuotes('city', c.id, { t: 'city', id: c.id }),
      notes.length ? h('p.small.muted', `${notes.length} fact${notes.length > 1 ? 's' : ''} about ${d?.name_display || c.name} from ${nSrc} author${nSrc > 1 ? 's' : ''} and datasets, grouped by author.`) : null,
      factList(notes, { open: notes.length > 60 ? 2 : 3, showSubject: true, ctx: { t: 'city', id: c.id }, emptyText: `No fact about ${d?.name_display || c.name} in the text research (Strabo, Pliny, Pausanias, Vitruvius, itineraries…).` }),
      key ? provinceBlock(key) : null,
      rulesNote(),
    ];
  }
  function hexSection(hexId) {
    if (!hexId) return null;
    if (!R.hex) {
      const el = h('div.rs-hexsec-wait');
      Promise.all([get('hex_notes'), get('meta')]).then(() => { const s2 = hexSection(hexId); if (s2) el.replaceWith(s2); else el.remove(); }).catch(() => el.remove());
      return el;
    }
    const notes = R.hex[hexId] || [];
    if (!notes.length) return null;
    return h('section.section.rs-hexsec', h('h3.section__title', `${hexTitle(hexId)} — ancient sources (${notes.length})`), factList(notes, { open: 3, filter: notes.length > 8, ctx: { t: 'hex', id: hexId } }));
  }
  const cityCount = id => (R.city ? (R.city[id]?.length || 0) : null);

  /* ------------------------------------------------------------------ */
  /* "?" — Ancient sources tab                                          */
  /* ------------------------------------------------------------------ */
  async function helpTab(el) {
    mount(el, h('div.placeholder', 'Loading…'));
    await Promise.all([get('meta'), get('geo')]).catch(() => null);
    if (!el.isConnected) return;
    const M = R.meta; if (!M) { mount(el, caveat('Research metadata not available.')); return; }
    const S = M.sources || [];
    const tot = k => S.reduce((a, s) => a + (s.counts?.[k] || 0), 0);
    const totV = k => S.reduce((a, s) => a + (s.verification?.[k] || 0), 0);
    const cell = v => h('td.num', v ? fmtNum(v) : '—');
    const rows = S.map(s => {
      const c = s.counts || {}, v = s.verification || {};
      return h('tr.rs-srow', { id: `rs-src-${s.id}` },
        h('td.rs-srow__t',
          h('b', s.title), h('div.xsmall.muted', h('code', s.id), s.edition_year ? ` · ed. ${s.edition_year}` : ''),
          s.author ? h('div.small', h('span.muted', 'Author: '), s.author) : null,
          s.translator_or_editor ? h('div.small', h('span.muted', 'Translator / editor: '), s.translator_or_editor) : null,
          h('div.xsmall', h('span.muted', 'Licence: '), s.license || '—', ' ',
            s.public_domain_excerpts ? h('span.rs-chip.rs-chip--yes', { 'data-tip': 'Short quotations (≤ 25 words) from this public-domain text are shown.' }, 'quotations') : h('span.rs-chip', { 'data-tip': 'Copyrighted or mixed: numbers and paraphrase only, no quotation.' }, 'paraphrase only')),
          (s.urls || []).length ? h('div.xsmall.rs-urls', (s.urls || []).slice(0, 3).map(u => h('div', ext(u, u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70)))), s.urls.length > 3 ? h('span.muted', `+${s.urls.length - 3} more`) : null) : null,
          s.coverage_note ? h('details.rs-det', h('summary.xsmall', 'Coverage'), h('p.xsmall', s.coverage_note)) : null,
          v.notes ? h('details.rs-det', h('summary.xsmall', 'Verification notes'), h('p.xsmall', v.notes)) : null),
        cell(s.n_facts ?? c.total), cell(c.used_city), cell(c.used_hex), cell(c.used_province), cell(c.not_117_exclusion_only), cell(c.discarded_unresolved),
        h('td.num.rs-verif', v.checked ? h('span', { 'data-tip': `Adversarial check: ${fmtNum(v.checked)} facts re-read against the saved source text; ${fmtNum(v.removed || 0)} removed, ${fmtNum(v.corrected || 0)} corrected.` },
          fmtNum(v.checked), h('span.muted', ` / −${fmtNum(v.removed || 0)} / ✎${fmtNum(v.corrected || 0)}`)) : '—'));
    });
    const G = R.geo;
    const geoCounts = G?.counts || {};
    const GEO_LABEL = { polities: 'neighbouring polities', peoples: 'peoples', battles: 'battles and sieges', war_events: 'events of Trajan’s wars', amphitheatres: 'new amphitheatres', amphitheatre_enrichments: 'amphitheatre capacities added', aqueducts: 'new aqueducts', aqueduct_enrichments: 'aqueduct values added', ostia_links: 'Ostia trade links' };
    mount(el,
      h('p.lead', `${S.length} research sources: ancient texts in public-domain translations (Strabo, Pliny, Pausanias, Vitruvius, Suetonius…), old public-domain scholarship (Platner & Ashby, Rostovtzeff, Ritterling) and scholarly datasets. ${fmtNum(tot('total'))} facts were extracted (${fmtNum(totV('checked'))} re-checked by a second pass); those that apply to AD 117 are shown in the City View (Ancient Sources tab), in hex tooltips and on the map.`),
      h('div.grid-3.rs-stats',
        h('div.stat', h('span.stat__v', fmtNum(tot('used_city'))), h('span.stat__k', 'facts on cities')),
        h('div.stat', h('span.stat__v', fmtNum(tot('used_hex'))), h('span.stat__k', 'facts on hexes')),
        h('div.stat', h('span.stat__v', fmtNum(tot('used_province'))), h('span.stat__k', 'facts on provinces'))),
      h('dl.kv.small',
        h('dt', 'Display'), h('dd', 'Only facts with applies_117 = yes or uncertain are shown; facts true only after 117 (e.g. Hadrian’s Wall, 122+) only remove anachronisms from the map.'),
        h('dt', 'Placement'), h('dd', M.rules?.resolution || '—'),
        h('dt', 'Quotations'), h('dd', M.rules?.excerpts || '—'),
        h('dt', 'Verification'), h('dd', `${fmtNum(totV('checked'))} facts re-checked against the saved texts by a second, adversarial pass: ${fmtNum(totV('removed'))} removed, ${fmtNum(totV('corrected'))} corrected.`)),
      h('div.table-wrap.rs-srctable', h('table.table',
        h('thead', h('tr', h('th', 'Source'), h('th.num', 'Facts'), h('th.num', 'Cities'), h('th.num', 'Hexes'), h('th.num', 'Provinces'),
          h('th.num', { 'data-tip': 'Facts true only outside AD 117: used only to exclude anachronisms' }, 'Not 117'),
          h('th.num', { 'data-tip': 'No city, hex or province could be matched: not shown' }, 'Unplaced'),
          h('th.num', { 'data-tip': 'Facts checked / removed / corrected by the verification pass' }, 'Checked'))),
        h('tbody', rows),
        h('tfoot', h('tr', h('td', h('b', 'Total')), cell(tot('total')), cell(tot('used_city')), cell(tot('used_hex')), cell(tot('used_province')), cell(tot('not_117_exclusion_only')), cell(tot('discarded_unresolved')),
          h('td.num', `${fmtNum(totV('checked'))} / −${fmtNum(totV('removed'))} / ✎${fmtNum(totV('corrected'))}`))))),
      G ? h('section.section', h('h4.section__title', 'Map layers from the research'),
        h('ul.small', Object.entries(geoCounts).map(([k, n]) => h('li', h('b', fmtNum(n)), ' ', GEO_LABEL[k] || k))),
        Object.entries(G.sources || {}).map(([id, s]) => h('div.xsmall.rs-geosrc', h('b', s.title), ' — ', s.author, h('div.muted', 'Licence: ', s.license), s.polygons ? h('div.muted', s.polygons) : null)),
        h('div.rs-toggles', overlayControls())) : null,
      h('p.xsmall.muted', `Generated ${M.generated || '—'} by ${M.script || 'pipeline'} · pivot year ${M.pivot_year ?? 117}.`),
    );
  }

  /* ------------------------------------------------------------------ */
  /* Overlay toggles                                                    */
  /* ------------------------------------------------------------------ */
  const ov = {};
  for (const [k, o] of Object.entries(OVERLAYS)) ov[k] = o.def;
  try { Object.assign(ov, JSON.parse(localStorage.getItem(OVERLAY_KEY) || '{}')); } catch { /* storage unavailable */ }
  function setOverlay(k, on) {
    ov[k] = !!on;
    try { localStorage.setItem(OVERLAY_KEY, JSON.stringify(ov)); } catch { /* ignored */ }
    document.querySelectorAll(`[data-rs-ov="${k}"]`).forEach(e => { if (e.type === 'checkbox') e.checked = ov[k]; else e.setAttribute('aria-pressed', String(ov[k])); });
    if (k === 'ostia' && on) get('geo');
    map.render();
  }
  function overlayControls() {
    return h('fieldset.rs-ovs', h('legend.xsmall', 'Map overlays from the ancient sources'),
      Object.entries(OVERLAYS).map(([k, o]) => h('label.rs-ov', { 'data-tip': o.tip },
        h('input', { type: 'checkbox', checked: ov[k] ? true : null, dataset: { rsOv: k }, onchange: e => setOverlay(k, e.target.checked) }), ' ', o.label)));
  }
  // Trade button in the lens bar (bottom), next to "All"
  const TRADE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 15c3 2.5 7 2.5 9 0s6-2.5 9 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M5 12V9.5h4V7l4 2.5v2.5M13 12V5.5l5 4V12" fill="currentColor" fill-opacity=".85"/><path d="M4 12h16" stroke="currentColor" stroke-width="1.7"/></svg>';
  function addTradeButton() {
    const bar = document.querySelector('.lbar'); if (!bar || bar.querySelector('.rs-trade')) return;
    const b = h('button.lbar__b.rs-trade', { type: 'button', 'data-tip': `${OVERLAYS.ostia.label}\n${OVERLAYS.ostia.tip}`, 'aria-label': OVERLAYS.ostia.label, 'aria-pressed': String(!!ov.ostia), dataset: { rsOv: 'ostia' }, onclick: () => setOverlay('ostia', !ov.ostia), html: `<span class="lbar__i">${TRADE_ICON}</span><span class="lbar__l">Ostia</span>` });
    bar.insertBefore(b, bar.querySelector('.lbar__more'));
  }
  RC.once('app:ready', addTradeButton);

  /* ------------------------------------------------------------------ */
  /* Geo layers: preparation                                            */
  /* ------------------------------------------------------------------ */
  let G = null;
  const geoPoisByHex = new Map();   // hex index → [amphitheatre / aqueduct items]
  const enrichByPoi = new Map();    // poi index → [enrichment]
  const factInGeo = new Set();      // fact ids already shown as geo objects (not repeated in hex tooltips)
  const proj = (lon, lat) => map.project(lon, lat);
  function prepareGeo(j) {
    const L = j.layers || {};
    const inBox = ([lon, lat]) => lon >= MAP_BBOX[0] && lon <= MAP_BBOX[2] && lat >= MAP_BBOX[1] && lat <= MAP_BBOX[3];
    const polities = [];
    for (const p of L.polities || []) {
      if (p.applies_117 === 'no') continue;
      let pt = LABEL_FIX[p.id] || null;
      if (!pt && p.polygon) {
        const vs = [];
        for (const poly of p.polygon.type === 'Polygon' ? [p.polygon.coordinates] : p.polygon.coordinates) for (const v of poly[0]) if (inBox(v)) vs.push(v);
        if (vs.length >= 6) pt = [vs.reduce((a, v) => a + v[0], 0) / vs.length, vs.reduce((a, v) => a + v[1], 0) / vs.length];
      }
      if (!pt && inBox([p.label.lon, p.label.lat])) pt = [p.label.lon, p.label.lat];
      if (!pt) continue;
      polities.push({ ...p, pt, w: proj(pt[0], pt[1]), kind: 'polity' });
    }
    const pnames = polities.map(p => p.name.toLowerCase());
    const peoples = (L.peoples || []).filter(p => p.applies_117 !== 'no' && !p.inside_empire && inBox([p.point.lon, p.point.lat]))
      .filter(p => !DUP_PEOPLE.some(w => p.name.toLowerCase().includes(w) && pnames.some(n => n.includes(w))))
      .map(p => ({ ...p, w: proj(p.point.lon, p.point.lat), kind: 'people' }));
    const battles = [...(L.battles || []).map(b => ({ ...b, ev: false })), ...(L.war_events || []).map(b => ({ ...b, ev: true }))]
      .filter(b => b.applies_117 !== 'no' && b.point)
      .map(b => ({ ...b, w: proj(b.point.lon, b.point.lat) }))
      .sort((a, b) => (b.ev - a.ev) || ((b.year ?? -999) - (a.year ?? -999)));
    geoPoisByHex.clear();
    for (const [k, glyph] of [['amphitheatres', 'amphitheatre'], ['aqueducts', 'aqueduct']]) for (const o of L[k] || []) {
      if (o.applies_117 === 'no' || !o.point?.hex) continue;
      const i = map.hexIndex(o.point.hex); if (i < 0) continue;
      const it = { ...o, glyph, layer: k, i };
      if (!geoPoisByHex.has(i)) geoPoisByHex.set(i, []);
      geoPoisByHex.get(i).push(it);
      for (const f of o.fact_ids || []) factInGeo.add(f);
    }
    for (const l of geoPoisByHex.values()) l.sort((a, b) => (a.applies_117 === 'yes' ? 0 : 1) - (b.applies_117 === 'yes' ? 0 : 1));
    enrichByPoi.clear();
    for (const e of [...(L.amphitheatre_enrichments || []), ...(L.aqueduct_enrichments || [])]) {
      if (e.applies_117 === 'no' || e.poi_index == null) continue;
      if (!enrichByPoi.has(e.poi_index)) enrichByPoi.set(e.poi_index, []);
      enrichByPoi.get(e.poi_index).push(e);
    }
    // Ostia links grouped by destination
    const dest = new Map();
    for (const l of L.ostia_links || []) {
      if (l.applies_117 === 'no' || !l.to?.point) continue;
      const k = l.to.city_id || l.to.name;
      if (!dest.has(k)) dest.set(k, { to: l.to, w: proj(l.to.point.lon, l.to.point.lat), links: [] });
      dest.get(k).links.push(l);
    }
    const first = (L.ostia_links || [])[0];
    if (first) for (const d of dest.values()) d.route = seaRoute([first.from.point.lon, first.from.point.lat], [d.to.point.lon, d.to.point.lat]);
    G = { j, polities, peoples, battles, dest: [...dest.values()], ostia: first ? proj(first.from.point.lon, first.from.point.lat) : null, fromName: first?.from?.name || 'Ostia' };
    R.geo = j;
  }
  // hand-placed label anchors (the polygon part inside the map frame gives a poor centroid): inferred positions
  const LABEL_FIX = { 'polity:parthian-empire': [46.6, 34.4], 'polity:cimmerian-bosporus': [37.2, 45.6] };
  const DUP_PEOPLE = ['kush', 'himyar', 'homerit', 'albania', 'lazica', 'colchis'];

  /* ------------------------------------------------------------------ */
  /* Geo layers: drawing                                                */
  /* ------------------------------------------------------------------ */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function inView(view, x, y, m = 40) { return x > -m && y > -m && x < view.width + m && y < view.height + m; }
  function textBox(c, s, x, y, size) { const w = c.measureText(s).width; return { x: x - w / 2 - 2, y: y - size * 0.7, w: w + 4, h: size * 1.4 }; }

  function polityTip(p) {
    let s = `<div class="tt__title">${esc(p.name)}</div>`;
    s += `<div class="tt__sub">${p.kind === 'polity' ? (p.relation_117 ? esc(p.relation_117) : 'Neighbouring state, AD 117') : (p.name_latin && p.name_latin !== p.name ? `<i>${esc(p.name_latin)}</i> · ` : '') + 'People beyond the frontier'}</div>`;
    if (p.summary) s += `<div class="tt__row">${esc(p.summary)}</div>`;
    if (p.note) s += `<div class="tt__row">${esc(p.note)}</div>`;
    if (p.area_km2) s += `<div class="tt__row"><span class="tt__k">Area</span> ≈ ${fmtNum(Math.round(p.area_km2 / 1000) * 1000)} km² <span class="tt__muted">(Cliopatria polygon)</span></div>`;
    s += `<div class="tt__row">${badgeHTML(p.status || 'attested', { full: false, sources: p.source_id || 'polities_battles' })} <span class="tt__muted">${esc(p.confidence || '')} confidence</span></div>`;
    if (p.confidence === 'low') s += `<div class="tt__note tt__note--warn">Uncertain identification for AD 117.</div>`;
    if (p.pos === 'modeled') s += `<div class="tt__note tt__note--warn">Approximate position (modelled from the ancient description).</div>`;
    if (p.cite?.text) s += `<div class="tt__foot">${esc(p.cite.text)}</div>`;
    return s;
  }
  function drawPolities(c, view) {
    if (!G || !ov.polities) return;
    const hp = view.hexPx;
    const covered = RC.feat_polities?.coveredResearchIds?.(); // v8: labels already drawn by the polity territories
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    const aP = clamp((16 - hp) / 5, 0, 1);
    if (aP > 0) for (const p of G.polities) {
      if (covered?.has(p.id)) continue;
      let [sx, sy] = view.toScreen(p.w[0], p.w[1]); if (!inView(view, sx, sy, 200)) continue;
      const size = clamp(6 + (Math.log10(p.area_km2 || 3e4) - 4) * 4 + hp * 0.2, 10, 17);
      c.font = `600 ${size.toFixed(1)}px Cinzel, Georgia, serif`;
      try { c.letterSpacing = `${(size * 0.22).toFixed(1)}px`; } catch { /* old browsers */ }
      const s = p.name.toUpperCase() + (p.confidence === 'low' ? ' ?' : '');
      const hw = c.measureText(s).width / 2 + 6; // keep a label whose anchor is near the edge fully on screen
      if (sx + hw > view.width) sx = view.width - hw; else if (sx - hw < 0) sx = hw;
      if (sx < -100 || sx > view.width + 100) continue;
      const b = textBox(c, s, sx, sy, size); if (view.collides(b)) continue; view.reserve(b);
      c.globalAlpha = aP * (p.confidence === 'low' ? 0.5 : 0.72);
      c.lineWidth = 3; c.strokeStyle = 'rgba(20,14,10,.55)'; c.strokeText(s, sx, sy);
      c.fillStyle = p.relation_117 ? '#e8cf96' : '#efe2c4'; c.fillText(s, sx, sy);
      view.addHit({ x: b.x, y: b.y, w: b.w, h: b.h, kind: 'polity', id: p.id, obj: p, tip: () => polityTip(p) });
    }
    // peoples / tribes: hidden in the uncluttered Empire view, fade in from 6 to 7.5 px
    const aE = clamp((hp - 6) / 1.5, 0, 1) * clamp((30 - hp) / 8, 0, 1);
    if (aE > 0) for (const p of G.peoples) {
      if (covered?.has(p.id)) continue;
      const [sx, sy] = view.toScreen(p.w[0], p.w[1]); if (!inView(view, sx, sy, 80)) continue;
      const size = hp < 8 ? 9.5 : 11;
      c.font = `500 italic ${size}px Cinzel, Georgia, serif`;
      try { c.letterSpacing = `${(size * 0.16).toFixed(1)}px`; } catch { /* ignored */ }
      const s = p.name.replace(/\s*\(.*?\)\s*/g, '').split(' / ')[0].toUpperCase();
      const b = textBox(c, s, sx, sy, size); if (view.collides(b)) continue; view.reserve(b);
      c.globalAlpha = aE * (p.pos === 'modeled' ? 0.45 : 0.6);
      c.lineWidth = 2.5; c.strokeStyle = 'rgba(20,14,10,.5)'; c.strokeText(s, sx, sy);
      c.fillStyle = '#e9dcc0'; c.fillText(s, sx, sy);
      view.addHit({ x: b.x, y: b.y, w: b.w, h: b.h, kind: 'people', id: p.id, obj: p, tip: () => polityTip(p) });
    }
    try { c.letterSpacing = '0px'; } catch { /* ignored */ }
    c.globalAlpha = 1;
  }

  function battleTip(b) {
    let s = `<div class="tt__title">${esc(b.name)}</div>`;
    s += `<div class="tt__sub">${b.ev ? 'Event of Trajan’s wars' : b.kind === 'siege' ? 'Siege' : 'Battle'} · ${esc(b.date || U.fmtYear(b.year))}</div>`;
    if (b.war) s += `<div class="tt__row"><span class="tt__k">War</span> ${esc(b.war)}</div>`;
    if (b.what) s += `<div class="tt__row">${esc(b.what)}</div>`;
    if (b.belligerents?.length === 2) s += `<div class="tt__row"><span class="tt__k">Sides</span> ${esc(b.belligerents[0].join(', '))} <span class="tt__muted">vs</span> ${esc(b.belligerents[1].join(', '))}</div>`;
    if (b.outcome) s += `<div class="tt__row"><span class="tt__k">Outcome</span> ${esc(b.outcome)}</div>`;
    if (b.ev || !b.belligerents) s += `<div class="tt__row">${esc(b.summary || '')}</div>`;
    s += `<div class="tt__row">${badgeHTML(b.status || 'attested', { full: false, sources: b.source_id })} <span class="tt__muted">${esc(b.confidence || '')} confidence</span></div>`;
    if (b.pos === 'place') s += `<div class="tt__note">Placed at the nearby town (the battlefield itself is not located).</div>`;
    if (b.year != null && b.year < TRAJANIC) s += `<div class="tt__note">Earlier history: shown for context, not an event of AD 117.</div>`;
    if (b.cite?.text) s += `<div class="tt__foot">${esc(b.cite.text)}</div>`;
    return s;
  }
  const swordCache = new Map();
  function swordsSprite(size, red, dpr) {
    const key = `${size}|${red}|${dpr}`; if (swordCache.has(key)) return swordCache.get(key);
    const cv = document.createElement('canvas'), W = size + 4;
    cv.width = Math.ceil(W * dpr); cv.height = Math.ceil(W * dpr);
    const g = cv.getContext('2d'); g.scale(dpr, dpr); g.translate(W / 2, W / 2);
    g.beginPath(); g.arc(0, 0, size / 2, 0, Math.PI * 2);
    g.fillStyle = red ? 'rgba(120,22,22,.88)' : 'rgba(40,30,22,.78)'; g.fill();
    g.lineWidth = 1.2; g.strokeStyle = red ? '#f0c36a' : 'rgba(220,200,160,.8)'; g.stroke();
    const L = size * 0.36;
    for (const s of [1, -1]) {
      g.save(); g.rotate(s * Math.PI / 4);
      g.strokeStyle = '#f4ead2'; g.lineCap = 'round';
      g.lineWidth = Math.max(1.3, size * 0.1); g.beginPath(); g.moveTo(0, -L); g.lineTo(0, L * 0.55); g.stroke();      // blade
      g.lineWidth = Math.max(1.2, size * 0.09); g.beginPath(); g.moveTo(-L * 0.38, L * 0.5); g.lineTo(L * 0.38, L * 0.5); g.stroke(); // guard
      g.strokeStyle = '#c99a4a'; g.beginPath(); g.moveTo(0, L * 0.55); g.lineTo(0, L * 0.92); g.stroke();             // grip
      g.restore();
    }
    cv.cssW = W; swordCache.set(key, cv); return cv;
  }
  const NUDGE = [[0, 0], [0.9, -0.9], [-0.9, -0.9], [0.9, 0.9], [-0.9, 0.9], [0, -1.3], [1.3, 0], [-1.3, 0]];
  // events of AD 114–117 belong to the headline layer (stories.js); this layer = earlier context, muted
  const isHeadline = b => b.ev && b.year >= 114 && b.year <= 117;
  let provBadges = null;
  function battleBadges() {
    if (provBadges) return provBadges;
    const by = new Map();
    for (const b of G.battles) {
      if (isHeadline(b)) continue;
      const i = b.point?.hex ? map.hexIndex(b.point.hex) : -1;
      const key = i >= 0 ? hexProvinceKey(i) : null; if (!key) continue;
      if (!by.has(key)) by.set(key, []); by.get(key).push(b);
    }
    provBadges = [];
    for (const [key, l] of by) {
      const f = (D.provinces?.features || []).find(x => x.properties.id === key);
      const ll = f?.properties.label || [l.reduce((a, b) => a + b.point.lon, 0) / l.length, l.reduce((a, b) => a + b.point.lat, 0) / l.length];
      provBadges.push({ key, list: l.sort((a, b) => (b.year ?? -999) - (a.year ?? -999)), w: proj(ll[0], ll[1] - 0.45) });
    }
    return provBadges;
  }
  function badgeTip(pb) {
    let s = `<div class="tt__title">${fmtNum(pb.list.length, 0)} earlier battle${pb.list.length > 1 ? 's' : ''} in ${esc(provName(pb.key))}</div><div class="tt__sub">100 BC – AD 113 · context, not events of 117</div>`;
    for (const b of pb.list.slice(0, 5)) s += `<div class="tt__row"><b>${esc(b.name)}</b> <span class="tt__muted">${esc(b.date || U.fmtYear(b.year))}</span></div>`;
    if (pb.list.length > 5) s += `<div class="tt__muted">+ ${pb.list.length - 5} more</div>`;
    return s + `<div class="tt__foot">Zoom in to see them · Wikidata / Wikipedia</div>`;
  }
  function drawBattles(c, view) {
    if (!G || !ov.battles) return;
    const hp = view.hexPx;
    if (hp < 14) {
      if (hp < 4) return;
      c.font = '600 10px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const pb of battleBadges()) {
        const [x, y] = view.toScreen(pb.w[0], pb.w[1]); if (!inView(view, x, y, 20)) continue;
        const t = `⚔ ${pb.list.length}`, w = c.measureText(t).width + 10, b = { x: x - w / 2, y: y - 8, w, h: 16 };
        if (view.collides(b)) continue; view.reserve(b);
        c.globalAlpha = 0.85;
        c.beginPath(); c.roundRect ? c.roundRect(b.x, b.y, w, 16, 8) : c.rect(b.x, b.y, w, 16);
        c.fillStyle = 'rgba(38,34,30,.85)'; c.fill(); c.lineWidth = 1; c.strokeStyle = 'rgba(190,180,165,.55)'; c.stroke();
        c.fillStyle = '#cfc6b6'; c.fillText(t, x, y + 0.5);
        view.addHit({ ...b, kind: 'battle-count', id: pb.key, obj: pb, tip: () => badgeTip(pb) });
      }
      c.globalAlpha = 1;
      return;
    }
    const lensA = (view.lens ? 0.7 : 1) * 0.78;
    for (const b of G.battles) {
      if (isHeadline(b)) continue;
      const [px, py] = view.toScreen(b.w[0], b.w[1]); if (!inView(view, px, py, hp + 20)) continue;
      // same hex-centre rule as the other small icons: next free slot of the battle's hex (none in urban-area hexes);
      // a battle outside the hex grid (at sea) stays at its point, nudged off other labels
      const i = view.hexAtWorld ? view.hexAtWorld(b.w[0], b.w[1]) : -1;
      let sx, sy, size, a;
      if (i >= 0 && view.poiSlot) {
        if (view.inUrbanArea?.(i)) continue;
        const sl = view.poiSlot(i); if (!sl) continue;
        sx = sl.x; sy = sl.y; size = Math.round(sl.r * 2); a = sl.alpha;
      } else {
        size = hp >= 60 ? 16 : hp >= 30 ? 14 : 12; a = clamp((hp - 14) / 4, 0, 1) * lensA;
        let box = null;
        for (const [ox, oy] of NUDGE) {
          const bx = { x: px + ox * size - size / 2, y: py + oy * size - size / 2, w: size, h: size };
          if (!view.collides(bx)) { box = bx; sx = px + ox * size; sy = py + oy * size; break; }
        }
        if (!box) continue; view.reserve(box);
      }
      c.globalAlpha = a;
      c.globalAlpha = a * lensA;
      if (b.ev) {
        const r = size * 0.42;
        c.beginPath(); c.moveTo(sx, sy - r); c.lineTo(sx + r, sy); c.lineTo(sx, sy + r); c.lineTo(sx - r, sy); c.closePath();
        c.fillStyle = '#6e3a34'; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#cdb89a'; c.stroke();
      } else {
        const cv = swordsSprite(size, false, view.dpr || 1);
        c.drawImage(cv, sx - cv.cssW / 2, sy - cv.cssW / 2, cv.cssW, cv.cssW);
      }
      view.addHit({ x: sx, y: sy, r: size / 2 + 2, kind: 'battle', id: b.id, obj: b, tip: () => battleTip(b) });
    }
    c.globalAlpha = 1;
  }

  function geoPoiHTML(o) {
    const what = o.layer === 'amphitheatres' ? 'Amphitheatre' : (o.subtype && o.subtype !== 'aqueduct' ? o.subtype : 'Aqueduct');
    const cc = o.city_id ? D.cityById?.get(o.city_id) : null;
    let s = `<div class="tt__title">${esc(o.name)}</div><div class="tt__sub">${esc(what)}${cc ? ' · ' + esc(cc.name) : o.name_latin ? ' · ' + esc(o.name_latin) : ''} · <span class="tt__muted">new from the research</span></div>`;
    if (o.summary) s += `<div class="tt__row">${esc(o.summary)}</div>`;
    if (o.capacity) s += `<div class="tt__row"><span class="tt__k">Capacity</span> ≈ ${fmtNum(o.capacity)} spectators</div>`;
    if (o.exterior_m?.[0]) s += `<div class="tt__row"><span class="tt__k">Exterior</span> ${o.exterior_m.filter(Boolean).join(' × ')} m</div>`;
    if (o.length_km) s += `<div class="tt__row"><span class="tt__k">Length</span> ${fmtNum(o.length_km, 1)} km</div>`;
    if (o.capacity_m3_day) s += `<div class="tt__row"><span class="tt__k">Flow</span> ${fmtNum(o.capacity_m3_day)} m³/day</div>`;
    s += `<div class="tt__row"><span class="tt__k">Date</span> ${esc(o.date || 'not dated')}</div>`;
    s += `<div class="tt__row">${badgeHTML(o.status || 'attested', { full: false, sources: o.source_id })} <span class="tt__muted">${esc(o.confidence || '')} confidence</span></div>`;
    if (o.applies_117 === 'uncertain') s += `<div class="tt__note tt__note--warn">Uncertain for 117: ${esc(o.applies_117_reason || 'date not established')}</div>`;
    if (o.cite?.text) s += `<div class="tt__foot">${esc(o.cite.text)}</div>`;
    return s;
  }
  function drawGeoPois(c, view) {
    if (!G || !view.poiSlot || view.hexPx < 14) return;
    for (const i of view.visibleHexes()) {
      const list = geoPoisByHex.get(i); if (!list) continue;
      for (const o of list) {
        const sl = view.poiSlot(i); if (!sl) break;
        const alpha = sl.alpha * (o.applies_117 === 'uncertain' ? 0.75 : 1);
        SP.drawIcon(c, o.glyph, sl.x, sl.y, sl.r, { approx: o.pos && o.pos !== 'exact' && o.layer === 'aqueducts', alpha: alpha < 1 ? alpha : undefined, dpr: view.dpr });
        view.addHit({ x: sl.x, y: sl.y, r: sl.r + 2, kind: 'research-poi', id: o.id, obj: o, tip: () => geoPoiHTML(o) });
        if (sl.named && view.hexPx >= 90 && o.name) {
          c.font = '600 10.5px Inter, system-ui, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'left';
          const s = o.name.length > 30 ? o.name.slice(0, 28) + '…' : o.name, w = c.measureText(s).width;
          const b = { x: sl.x + sl.r + 2, y: sl.y - 7, w: w + 4, h: 14 };
          if (!view.collides(b)) { view.reserve(b); c.lineWidth = 3; c.strokeStyle = 'rgba(12,9,7,.8)'; c.strokeText(s, sl.x + sl.r + 4, sl.y); c.fillStyle = '#f2e6c8'; c.fillText(s, sl.x + sl.r + 4, sl.y); }
        }
      }
    }
  }

  const destName = d => { const cc = d.to.city_id ? D.cityById?.get(d.to.city_id) : null; return cc ? String(cc.name_la || cc.name).replace(/\s*\(.*?\)\s*$/, '') : d.to.name; };
  const goodsLa = g => { for (const [rx, la] of GOODS_LA) if (rx.test(g)) return la; return null; };
  const isAnnona = d => !!RC.stories?.annona(d.to.city_id);
  function ostiaTip(d) {
    const ann = RC.stories?.annona(d.to.city_id);
    let s = `<div class="tt__title">${esc(destName(d))} → ${esc(G.fromName.split(' / ')[1] || 'Portus')}</div><div class="tt__sub">${ann ? 'Grain for Rome (annona)' : 'Trade link of Ostia-Portus'} · ${d.links.length} record${d.links.length > 1 ? 's' : ''}</div>`;
    if (ann && R.city) {
      for (const id of ann) {
        const n = (R.city[d.to.city_id] || []).find(x => x.id === id);
        if (n && RC.stories?.noteItem) s += RC.stories.quoteHTML(RC.stories.noteItem(n));
      }
    }
    for (const l of d.links.slice(0, ann ? 2 : 4)) {
      const la = l.goods ? goodsLa(l.goods) : null;
      s += `<div class="tt__row"><b>${esc(l.label)}</b>${l.goods ? ` — ${la ? `<i>${esc(la)}</i> · ` : ''}${esc(l.goods)}` : ''}${l.days ? ` <span class="tt__muted">(${fmtNum(l.days)} day${l.days > 1 ? 's' : ''})</span>` : ''} <span class="tt__muted">${esc(l.date || '')}${l.applies_117 === 'uncertain' ? ' · uncertain for 117' : ''}</span></div>`;
    }
    s += `<div class="tt__row">${badgeHTML('attested', { full: false, sources: 'epigraphy_ports' })} <span class="tt__muted">${d.to.pos === 'city' ? 'drawn to the city' : 'region, position inferred'}; ships are decor on the recorded link</span></div>`;
    const c0 = d.links[0]?.cite?.text; if (c0) s += `<div class="tt__foot">${esc(c0.slice(0, 110))}</div>`;
    return s;
  }
  function shipGlyph(c, x, y, ang, sz, gold) {
    c.save(); c.translate(x, y); c.rotate(ang);
    c.beginPath(); c.moveTo(sz * 0.6, 0); c.quadraticCurveTo(sz * 0.2, sz * 0.32, -sz * 0.5, sz * 0.2); c.lineTo(-sz * 0.55, -sz * 0.05); c.quadraticCurveTo(sz * 0.1, -sz * 0.02, sz * 0.6, 0); c.closePath();
    c.fillStyle = gold ? '#6b4220' : '#4a3424'; c.fill(); c.lineWidth = 0.8; c.strokeStyle = 'rgba(10,8,6,.9)'; c.stroke();
    c.rotate(-ang); // sail stays upright
    c.beginPath(); c.moveTo(-sz * 0.05, -sz * 0.95); c.lineTo(sz * 0.38, -sz * 0.18); c.lineTo(-sz * 0.4, -sz * 0.18); c.closePath();
    c.fillStyle = gold ? '#f3d98e' : '#efe6d2'; c.fill(); c.lineWidth = 0.7; c.strokeStyle = 'rgba(40,28,18,.8)'; c.stroke();
    c.restore();
  }
  /** v7 polish: sea lane from Ostia/Portus to a destination through sea waypoints (MODELED, schematic): the Strait of
   *  Messina and Cape Malea for the East, the channel between Sardinia and Sicily for Africa, the Strait of Bonifacio /
   *  south of Sardinia for the West, so the arcs never cross Italy. Catmull-Rom through the waypoints, in world coords. */
  function seaRoute(from, to) {
    const [lon, lat] = to, wp = [from, [12.05, 41.55]];  // off the Tiber mouth, south-west
    const MESSINA = [15.61, 38.1], MALEA = [23.4, 36.25], SARD_SIC = [11.2, 38.6], BONIF = [9.2, 41.31], SSARD = [8.6, 38.6], GIB = [-5.5, 36.0], TYRRH = [12.6, 39.6];
    if (lon > 15.4 && !(lon < 17 && lat > 39.5)) {               // East (and the Ionian): through the Strait of Messina
      // v8 polish: dense waypoints through the strait so the spline never cuts across Calabria or NE Sicily
      wp.push([14.2, 40.2], [15.25, 38.9], [15.58, 38.33], MESSINA, [15.58, 37.9]);
      if (lon > 21.6 && lat > 36.4) wp.push(MALEA);              // Aegean, Asia, Black Sea: round Cape Malea
      else if (lon > 24 && lat < 35) wp.push([20.5, 35.6], [24.6, 34.25]); // Egypt, Levant: south of Crete
      if (lat > 40.3 && lon > 25.5) wp.push([25.9, 39.9], [26.4, 40.15]);  // into the Hellespont
      if (lat > 41.2 && lon > 28) wp.push([29.0, 41.05]);       // Bosporus
    } else if (lat < 38.6 && lon > 7.5) {                         // Africa (Carthage, Utica…): between Sardinia and Sicily
      wp.push(TYRRH, SARD_SIC);
    } else if (lon < 9.4) {                                        // West
      if (lat >= 40) wp.push([10.2, 41.3], [9.6, 41.33], BONIF, [8.9, 41.22]);   // v8 polish: through the strait, not over Corsica / Sardinia
      else { wp.push(TYRRH, [9.7, 38.8], SSARD, [8.0, 38.65]); if (lon < -5) wp.push(GIB); }
    }
    wp.push(to);
    const P = wp.map(([a, b]) => proj(a, b)), out = [];
    for (let k = 0; k < P.length - 1; k++) {
      const p0 = P[Math.max(0, k - 1)], p1 = P[k], p2 = P[k + 1], p3 = P[Math.min(P.length - 1, k + 2)];
      for (let t = 0; t < 1; t += 1 / 16) {
        const t2 = t * t, t3 = t2 * t;
        out.push([0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
      }
    }
    out.push(P[P.length - 1]);
    return out;
  }
  function drawOstia(c, view) {
    if (!G?.ostia || !ov.ostia) return;
    const hp = view.hexPx, fade = clamp((15 - hp) / 4, 0, 1); if (fade <= 0) return; // v8 polish: schematic lanes, Empire zoom only (they ignore the coastline at region zoom)
    const [ox, oy] = view.toScreen(G.ostia[0], G.ostia[1]);
    const now = performance.now(), hidden = document.hidden;
    let anim = false;
    c.lineCap = 'round';
    // annona arcs last (on top)
    // v8: with the 'routes_annona' layer on, the grain convoys are drawn by feat_routes (no double arcs)
    const annonaElsewhere = !!RC.features?.isOn?.('routes_annona');
    const order = [...G.dest].filter(d => !(annonaElsewhere && isAnnona(d))).sort((a, b) => isAnnona(a) - isAnnona(b));
    for (const d of order) {
      const [tx, ty] = view.toScreen(d.w[0], d.w[1]);
      const sail = d.links.some(l => l.type === 'sailing_time'), ann = isAnnona(d);
      const dx = tx - ox, dy = ty - oy, len = Math.hypot(dx, dy); if (len < 2) continue;
      const S = (d.route || [G.ostia, d.w]).map(q => view.toScreen(q[0], q[1]));
      const cum = [0]; for (let k = 1; k < S.length; k++) cum.push(cum[k - 1] + Math.hypot(S[k][0] - S[k - 1][0], S[k][1] - S[k - 1][1]));
      const tot = cum[cum.length - 1] || 1;
      const at = t => { const L0 = t * tot; let k = 1; while (k < S.length - 1 && cum[k] < L0) k++; const f = (L0 - cum[k - 1]) / Math.max(1e-6, cum[k] - cum[k - 1]); return [S[k - 1][0] + (S[k][0] - S[k - 1][0]) * f, S[k - 1][1] + (S[k][1] - S[k - 1][1]) * f, S[k][0] - S[k - 1][0], S[k][1] - S[k - 1][1]]; };
      const [mx, my] = at(0.5);
      const col = ann ? '#f0c36a' : sail ? '#e7cf8f' : '#5fd0c4';
      const fa = ann ? fade : fade * 0.55; c.globalAlpha = fa;
      c.beginPath(); c.moveTo(S[0][0], S[0][1]); for (let k = 1; k < S.length; k++) c.lineTo(S[k][0], S[k][1]);
      c.lineWidth = ann ? 6.5 : 3.2; c.strokeStyle = 'rgba(10,20,26,.55)'; c.setLineDash([]); c.stroke();
      c.lineWidth = ann ? 3.6 : 1.3; c.strokeStyle = col; c.setLineDash(sail && !ann ? [7, 5] : []); c.stroke();
      c.setLineDash([]);
      c.beginPath(); c.arc(tx, ty, ann ? 5 : 3.6, 0, Math.PI * 2); c.fillStyle = col; c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#0e1418'; c.stroke();
      // ships: decor moving along the recorded link only, towards Portus
      const onScreen = Math.max(ox, tx, mx) > -20 && Math.min(ox, tx, mx) < view.width + 20 && Math.max(oy, ty, my) > -20 && Math.min(oy, ty, my) < view.height + 20;
      if (onScreen && len > 40) {
        const n = clamp(Math.round(len / 140), 1, ann ? 4 : 3), period = clamp(len * 70, 7000, 45000);
        for (let k = 0; k < n; k++) {
          const t = 1 - ((now / period + k / n + (d.w[0] % 1000) / 1000) % 1); // destination → Portus
          const [x, y, gx, gy] = at(t);
          c.globalAlpha = fa * clamp(Math.min(t, 1 - t) * 8, 0, 1);
          shipGlyph(c, x, y, Math.atan2(-gy, -gx), ann ? 9 : 7, ann);
        }
        if (!hidden) anim = true;
      }
      c.globalAlpha = fa;
      const la = d.links.map(l => l.goods && goodsLa(l.goods)).find(Boolean);
      const en = d.links.map(l => l.goods).find(Boolean);
      const days = d.links.filter(l => l.days).map(l => `${fmtNum(l.days)} d`).join(', ');
      const label = `${destName(d)}${la ? ` · ${la} · ${String(en).split(/[,(]| and /)[0].trim()}` : days ? ` · ${days}` : ''}`;
      c.font = `${ann ? 700 : 600} ${ann ? 11.5 : 10.5}px Inter, system-ui, sans-serif`; c.textAlign = 'left'; c.textBaseline = 'middle';
      const w = c.measureText(label).width, b = { x: tx + 6, y: ty - 8, w: w + 6, h: 16 };
      if ((ann ? hp >= 4 : hp >= 9) && !view.collides(b)) { view.reserve(b); c.lineWidth = 3; c.strokeStyle = 'rgba(8,12,14,.85)'; c.strokeText(label, tx + 8, ty); c.fillStyle = ann ? '#ffe3a0' : '#e9f6f3'; c.fillText(label, tx + 8, ty); }
      view.addHit({ x: tx, y: ty, r: 9, kind: 'trade', id: d.to.name, obj: d, tip: () => ostiaTip(d) });
      view.addHit({ x: mx, y: my, r: ann ? 10 : 8, kind: 'trade', id: d.to.name, obj: d, tip: () => ostiaTip(d) });
    }
    c.globalAlpha = fade;
    c.beginPath(); c.arc(ox, oy, 6, 0, Math.PI * 2); c.fillStyle = '#f0c36a'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#0e1418'; c.stroke();
    c.globalAlpha = 1;
    if (anim) RC.stories?.wantFrame();
  }

  // pinned tooltip on click (touch and mouse) for research hits
  const pin = hit => { const r = map.canvas.getBoundingClientRect(); const t = hit.tip(hit); U.showTooltipAt(typeof t === 'string' && !t.startsWith('<div class="tt__card">') ? `<div class="tt__card">${t}</div>` : t, r.left + (hit.x + (hit.w || 0) / 2), r.top + (hit.y + (hit.h || 0) / 2)); };
  const withClick = fn => (c, view) => fn(c, { ...view, addHit: hh => view.addHit({ ...hh, onClick: hh.onClick || pin }) });
  if (map?.addLayer) {
    map.addLayer({ id: 'rs-pois', z: 51, draw: withClick(drawGeoPois) });
    map.addLayer({ id: 'rs-battles', z: 60, draw: withClick(drawBattles) });
    map.addLayer({ id: 'rs-ostia', z: 64, draw: withClick(drawOstia) });
    map.addLayer({ id: 'rs-polities', z: 66, draw: withClick(drawPolities) });
  }

  /* ------------------------------------------------------------------ */
  /* Tooltip extras                                                     */
  /* ------------------------------------------------------------------ */
  const trunc = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  map?.addTooltipExtra?.('hex', (i, id) => {
    let s = '';
    const pois = geoPoisByHex.get(i) || [];
    if (pois.length) s += `<div class="tt__row"><span class="tt__k">Research</span> ${pois.map(o => esc(o.name)).join(', ')}</div>`;
    // the hex card already shows the best note (stories.js); one more line only when a 2nd strong note exists (scored order)
    const story = RC.stories?.hexStory?.(i, id), hl = RC.stories?.all('hex', id) || [];
    const second = story?.src?.t === 'hex' ? hl.find(x => x.id !== story.it.id && x.s >= 4 && !factInGeo.has(x.id)) : null;
    if (second) s += `<div class="tt__row"><span class="tt__k">Also</span> ${esc(trunc(second.sum, 110))} <span class="tt__muted">— ${esc(second.cite)}</span></div>`;
    return s;
  });
  map?.addTooltipExtra?.('poi', (i) => {
    const list = enrichByPoi.get(i); if (!list) return '';
    let s = '';
    for (const e of list) {
      const bits = [];
      if (e.capacity) bits.push(`capacity ≈ ${fmtNum(e.capacity)} spectators`);
      if (e.length_km) bits.push(`length ${fmtNum(e.length_km, 1)} km`);
      if (e.structure_length_km) bits.push(`structure ${fmtNum(e.structure_length_km, e.structure_length_km < 10 ? 2 : 1)} km`);
      if (e.capacity_m3_day) bits.push(`${fmtNum(e.capacity_m3_day)} m³/day`);
      if (e.year_built != null) bits.push(`built ${U.fmtYear(e.year_built)}`);
      if (!bits.length) continue;
      s += `<div class="tt__row"><span class="tt__k">Research</span> ${esc(bits.join(' · '))} ${badgeHTML('attested', { full: false, sources: e.source_id, note: e.cite?.text })}${e.applies_117 === 'uncertain' ? ' <span class="tt__muted">(date uncertain for 117)</span>' : ''}</div>`;
    }
    return s;
  });

  /* ------------------------------------------------------------------ */
  /* API                                                                */
  /* ------------------------------------------------------------------ */
  RC.research = {
    load: get, data: R,
    cityNotes: id => R.city?.[id] || [], hexNotes: id => R.hex?.[id] || [], provinceNotes: key => R.prov?.[key]?.notes || [],
    cityCount, cityTab, hexSection, provinceBlock, provinceChips, helpTab, overlayControls, factList,
    overlays: () => ({ ...ov }), setOverlay, geo: () => G, hexTitle, nearby, heroQuotes,
  };
  initStories(RC, { R, get, srcMeta, provName, hexProvinceKey, cityProvinceKey, overlays: () => ov, setOverlay, geo: () => G });
}
