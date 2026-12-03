// ROMACIV — Advisors module (right panel "advisors").
// Data: web/data/advisors.json (loaded on demand); quotation → city links resolved via
// explorer.json (pleiades_id → city_id), falling back to the name.
//
// Panel payloads (mirrored in the hash):
//   {}                       → the Council (overview of the 10 advisors)
//   {advisor:'eau'}          → one advisor (random quotation bubble, findings, quotations)
//   {advisor:'eau', theme:'water'} → same, quotations filtered by theme
//   {theme:'water'}          → all quotations for a theme, across advisors
//   {town:'roma'}            → quotations linked to a city ("town", not "city": the hash key city
//                              is reserved for the City View; legacy key "ville" still accepted)
//
// API for other modules (City View): RC.advisors
//   RC.advisors.quotesForCity(id)  → Promise<quote[]> (each quotation carries .advisor = advisor id)
//   RC.advisors.cityQuotes(id, {limit=3}) → Promise<Element|null> (section ready to insert)
//   RC.advisors.open(payload)      → RC.openPanel('advisors', payload)

/* ------------------------------------------------------------------ */
/* Labels                                                               */
/* ------------------------------------------------------------------ */

/** Quotation themes (English codes in the data) → display labels. */
const THEME_LABEL = {
  aqueduct: 'Aqueducts', fountain: 'Fountains', temple: 'Temples', baths: 'Baths', harbour: 'Harbors', gods: 'Gods',
  fire: 'Fires', theatre: 'Theaters', mining: 'Mining', soil: 'Soils', winds: 'Winds', recruits: 'Recruits', walls: 'Walls',
};
const themeLabel = t => THEME_LABEL[t] || (t ? String(t).charAt(0).toUpperCase() + String(t).slice(1).replace(/_/g, ' ') : t);

/** SVG emblems (no faces): drawn in a 0–48 square, color = currentColor. */
const EMBLEM = {
  // sheaf of wheat
  agriculture: '<path d="M24 40V14" stroke-width="2"/><path d="M24 16c-4-2-5-6-4-9 3 1 5 4 4 9zm0 0c4-2 5-6 4-9-3 1-5 4-4 9zM24 23c-5-2-7-6-6-10 4 1 6 5 6 10zm0 0c5-2 7-6 6-10-4 1-6 5-6 10zM24 30c-5-2-7-6-6-10 4 1 6 5 6 10zm0 0c5-2 7-6 6-10-4 1-6 5-6 10z" fill="currentColor" stroke="none"/><path d="M17 36c4-1 10-1 14 0" stroke-width="2"/>',
  // shield and crossed swords
  armee: '<path d="M14 12l20 24M34 12L14 36" stroke-width="2.4"/><path d="M12 10l4 1-1 4M36 10l-4 1 1 4" stroke-width="1.6"/><ellipse cx="24" cy="25" rx="8" ry="10" fill="var(--adv-medal-bg)" stroke-width="2"/><path d="M24 16v18M17 25h14" stroke-width="1.4"/><circle cx="24" cy="25" r="2.2" fill="currentColor" stroke="none"/>',
  // aqueduct arches and drops
  eau: '<path d="M8 15h32M8 19h32" stroke-width="2"/><path d="M10 19v20M18 19v20M26 19v20M34 19v20" stroke-width="2"/><path d="M10 27a4 4 0 0 1 8 0M18 27a4 4 0 0 1 8 0M26 27a4 4 0 0 1 8 0M34 27a3 3 0 0 1 6 0" stroke-width="1.6"/><path d="M40 19v20" stroke-width="2"/><path d="M24 6c2 3 3 4.5 3 6a3 3 0 0 1-6 0c0-1.5 1-3 3-6z" fill="currentColor" stroke="none"/>',
  // architect's compass and capital
  architecture: '<circle cx="24" cy="9" r="2.6" stroke-width="1.8"/><path d="M23 11L13 38M25 11l10 27" stroke-width="2.2"/><path d="M16.5 28.5c5 2.6 10 2.6 15 0" stroke-width="1.6"/><path d="M11 40h26" stroke-width="2"/>',
  // globe (meridians and parallels)
  geographie: '<circle cx="24" cy="24" r="14" stroke-width="2"/><ellipse cx="24" cy="24" rx="6" ry="14" stroke-width="1.5"/><path d="M10 24h28M12.5 17h23M12.5 31h23" stroke-width="1.4"/><path d="M24 4v6M24 38v6" stroke-width="1.8"/>',
  // miner's pick and ingot
  ressources: '<path d="M13 15c7-6 15-6 22 0" stroke-width="2.6"/><path d="M24 11v26" stroke-width="2.4"/><path d="M15 40l3-6h12l3 6z" fill="currentColor" stroke="none"/>',
  // amphore
  commerce: '<path d="M20 8h8M21 8v4c0 2-5 4-5 11 0 8 5 13 8 17 3-4 8-9 8-17 0-7-5-9-5-11V8" stroke-width="2"/><path d="M21 12c-4 0-6 2-6 6M27 12c4 0 6 2 6 6" stroke-width="1.8"/><path d="M18 24h12" stroke-width="1.4"/>',
  // faisceaux (fasces)
  administration: '<path d="M20 12v28M24 10v30M28 12v28" stroke-width="2.2"/><path d="M18 18h12M18 28h12M18 36h12" stroke-width="1.4"/><path d="M28 12l6-5 2 6-6 2z" fill="currentColor" stroke="none"/>',
  // altar and flame
  religion: '<path d="M24 6c3 4 5 6 5 9a5 5 0 0 1-10 0c0-2 1-3 2-5 0 2 1 3 2 3 0-2 0-4 1-7z" fill="currentColor" stroke="none"/><path d="M14 22h20M16 22v16M32 22v16M12 40h24M16 26h16" stroke-width="2"/>',
  // compass rose
  explorer: '<circle cx="24" cy="24" r="15" stroke-width="1.6"/><path d="M24 6l3.5 14.5L42 24l-14.5 3.5L24 42l-3.5-14.5L6 24l14.5-3.5z" fill="currentColor" stroke="none" opacity=".9"/><circle cx="24" cy="24" r="2.4" fill="var(--adv-medal-bg)" stroke="none"/>',
  // conseil : laurier
  _council: '<path d="M24 40c-9-3-14-11-13-22M24 40c9-3 14-11 13-22" stroke-width="1.8"/><path d="M13 22c-3-1-4-3-4-5 3 0 4 2 4 5zM14 28c-3 0-5-2-5-4 3-1 5 1 5 4zM17 33c-3 1-5 0-6-2 3-1 5 0 6 2zM35 22c3-1 4-3 4-5-3 0-4 2-4 5zM34 28c3 0 5-2 5-4-3-1-5 1-5 4zM31 33c3 1 5 0 6-2-3-1-5 0-6 2z" fill="currentColor" stroke="none"/><text x="24" y="27" text-anchor="middle" font-family="Cinzel, serif" font-weight="700" font-size="8" textLength="20" lengthAdjust="spacingAndGlyphs" fill="currentColor" stroke="none">SPQR</text>',
};

/** Display name of an advisor's author (English in the data; the anonymous Periplus author gets its work's name). */
function authorOf(a) {
  if (!a) return '';
  if (a.author_en) return a.author_en;
  if (a.author === 'Anonymous') return 'Anonymous (Periplus of the Erythraean Sea)';
  return a.author || a.author_fr || '';
}

/** Latin initials of the main author (medal monogram). */
const MONOGRAM = {
  agriculture: 'COL', armee: 'VEG', eau: 'FRON', architecture: 'VITR', geographie: 'STR',
  ressources: 'PLIN', commerce: 'PERI', administration: 'PLIN·IVN', religion: 'CIC', explorer: 'EXPL',
};

function medalSVG(id, size = 48) {
  return `<svg class="adv-medal__svg" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${EMBLEM[id] || EMBLEM._council}</svg>`;
}

/* ------------------------------------------------------------------ */
/* "Show on map": lens and/or cities to highlight per finding          */
/* ------------------------------------------------------------------ */

/**
 * For each finding: relevant lens (lenses.json key) and/or a function returning the city ids
 * to highlight (with a sentence describing the selection). Findings missing from the table use the
 * lens whose sources overlap the finding's (if any).
 */
const CONSTAT_MAP = {
  agri_presses: { lens: 'production' },
  agri_workshops: { lens: 'production' },
  agri_crop: { lens: 'cropland' },
  arm_legions: { lens: 'legions', cities: ctx => ctx.legionCities() },
  arm_forts: { lens: 'forts' },
  arm_border: { home: true },
  arm_soldiers: { lens: 'inscriptions' },
  eau_km: { lens: 'aqueducts' },
  eau_rome: { lens: 'aqueducts', cities: () => ({ ids: ['roma'], label: 'Rome' }) },
  eau_longest: { lens: 'aqueducts' },
  arch_counts: { lens: 'culture' },
  arch_dated: { lens: 'culture' },
  arch_biggest: { cities: () => ({ ids: ['roma'], label: 'Rome (Colosseum)' }) },
  geo_area: { home: true },
  geo_prov: { home: true },
  geo_roads: { lens: 'roads' },
  geo_orbis: { lens: 'orbis', cities: ctx => ctx.orbisFarthest() },
  res_mines: { lens: 'mines' },
  res_quarries: { lens: 'production' },
  res_salt: { lens: 'mines' },
  com_wrecks: { lens: 'wrecks' },
  com_amph: { lens: 'wrecks' },
  com_ports: { lens: 'ports' },
  com_hoards: { lens: 'hoards' },
  adm_cities: { lens: 'pop' },
  adm_pop: { lens: 'pop' },
  adm_prov: { home: true },
  adm_decurions: { lens: 'inscriptions' },
  rel_cults: { lens: 'cults' },
  rel_votive: { lens: 'inscriptions' },
  rel_christ: { lens: 'christianization', cities: ctx => ctx.christianBy117() },
  exp_places: { lens: 'arch_uncertainty' },
  exp_grid: { home: true },
  exp_quotes: { cities: ctx => ctx.quotedCities() },
};

/* ------------------------------------------------------------------ */
/* Module                                                               */
/* ------------------------------------------------------------------ */

/** @param {any} RC global object (window.RC) */
export function init(RC) {
  const U = RC.util;
  const { h, mount, badge, caveat, fmtNum } = U;

  let A = null;                 // advisors.json
  let byId = new Map();         // advisor id → object
  let quoteById = new Map();    // quote id → {…quote, advisor}
  let authorDisp = new Map();   // author (data) → display name
  let hansonToCity = new Map(); // "cities:Hanson2016_992" → "roma"
  let ready = null;
  let ourHighlight = null;      // array of ids this module highlighted (to clear it on close)
  let keepHighlight = false;

  /* ---------- data ---------- */
  function prepare() {
    if (ready) return ready;
    ready = (async () => {
      A = await RC.load('advisors');
      byId = new Map(A.advisors.map(a => [a.id, a]));
      for (const a of A.advisors) {
        authorDisp.set(a.author, authorOf(a));
        for (const o of a.other_authors || []) authorDisp.set(o.author, authorOf(o));
        for (const q of a.quotes) quoteById.set(q.id, { ...q, advisor: a.id });
      }
      // resolve city links: explorer.json (pleiades_id → city_id), otherwise by name
      try {
        const E = await RC.load('explorer');
        const ids = E.cols.city_id, pl = E.cols.pleiades_id;
        const byPl = new Map();
        pl.forEach((p, i) => { if (p != null && !byPl.has(p)) byPl.set(p, ids[i]); });
        for (const q of quoteById.values()) for (const l of q.city_links || []) {
          const id = byPl.get(l.pleiades_id);
          if (id && RC.data.cityById.has(id)) hansonToCity.set(l.city_id, id);
        }
      } catch (e) { console.warn('[advisors] explorer.json unavailable, linking cities by name', e); }
      const byName = new Map();
      for (const c of RC.data.cities.cities) for (const n of [c.name, c.name_en, c.name_la, c.name_fr]) if (n && !byName.has(n)) byName.set(n, c.id);
      for (const q of quoteById.values()) for (const l of q.city_links || []) {
        if (!hansonToCity.has(l.city_id) && byName.has(l.place)) hansonToCity.set(l.city_id, byName.get(l.place));
      }
      return A;
    })();
    ready.catch(() => { ready = null; });
    return ready;
  }

  const linkCityId = l => hansonToCity.get(l.city_id) || null;
  const quoteCities = q => [...new Set((q.city_links || []).map(linkCityId).filter(Boolean))];

  /** City selection context (computed from the real data). */
  const ctx = {
    legionCities() {
      const ids = [...new Set(RC.data.units.units.filter(u => u.type === 'legion' && u.city_id && RC.data.cityById.has(u.city_id)).map(u => u.city_id))];
      return { ids, label: `${ids.length} legionary garrison cities (units.json → city_id)` };
    },
    async orbisFarthest() {
      const E = await RC.load('explorer');
      const d = E.cols.orbis_days_from_rome, emp = E.cols.in_empire_117;
      let best = -1, bi = -1;
      d.forEach((v, i) => { if (v != null && emp[i] && v > best) { best = v; bi = i; } });
      if (bi < 0) return null;
      const id = E.cols.city_id[bi];
      return { ids: [id], label: `${RC.data.cityById.get(id)?.name || id}: ${fmtNum(best, 1)} days (the city farthest from Rome in ORBIS)` };
    },
    async christianBy117() {
      const E = await RC.load('explorer');
      const y = E.cols.christian_first_year;
      const ids = E.cols.city_id.filter((id, i) => y[i] != null && y[i] <= 117 && RC.data.cityById.has(id));
      return { ids, label: `${ids.length} cities on the map with a Christian community attested by 117 (christian_first_year)` };
    },
    async quotedCities() {
      const E = await RC.load('explorer');
      const n = E.cols.advisor_quotes_n;
      const ids = E.cols.city_id.filter((id, i) => n[i] > 0 && RC.data.cityById.has(id));
      return { ids, label: `${ids.length} cities quoted by at least one advisor` };
    },
  };

  function constatAction(c) {
    const m = CONSTAT_MAP[c.id];
    if (m) return m;
    const srcs = new Set(c.sources || []);
    const lens = RC.data.lenses.lenses.find(l => (l.sources || []).some(s => srcs.has(s)));
    return lens ? { lens: lens.key } : null;
  }

  /* ---------- map ---------- */
  function highlight(ids) {
    ourHighlight = ids && ids.length ? ids : null;
    RC.emit('highlight:cities', ourHighlight);
  }
  function clearHighlight() {
    if (ourHighlight && RC.state.highlight === ourHighlight) RC.emit('highlight:cities', null);
    ourHighlight = null;
  }
  const isMobile = () => innerWidth <= 720;

  /** Frames the map on a set of cities (flyTo over their extent). */
  function fitCities(ids) {
    const map = RC.map; if (!map) return;
    const cs = ids.map(id => RC.data.cityById.get(id)).filter(Boolean);
    if (!cs.length) return;
    if (cs.length === 1) { map.flyToCity(cs[0].id, 30); return; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const c of cs) { const [x, y] = map.project(c.lon, c.lat); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const v = map.viewInfo();
    const right = !isMobile() && RC.isOpen('advisors') ? (document.getElementById('panel-right')?.offsetWidth || 0) : 0;
    const W = Math.max(200, v.width - right - 120), H = Math.max(200, v.height - 120);
    const k = Math.min(W / Math.max(1, x1 - x0), H / Math.max(1, y1 - y0));
    const hexPx = Math.max(2.5, Math.min(30, 25000 * k));
    const [lon, lat] = map.unproject((x0 + x1) / 2, (y0 + y1) / 2);
    map.flyTo(lon, lat, hexPx);
  }

  async function showOnMap(action, note) {
    if (!action) return;
    if (action.lens) RC.setLens(action.lens);
    let sel = null;
    if (action.cities) {
      try { sel = await action.cities(ctx); } catch (e) { console.error('[advisors]', e); }
    }
    if (sel?.ids?.length) {
      highlight(sel.ids);
      // every finding leads somewhere: fly to the first (best-ranked) city; the others stay highlighted
      if (sel.ids.length > 1 && !action.fit) RC.map?.flyToCity(sel.ids[0], 30); else fitCities(sel.ids);
    }
    else { clearHighlight(); if (action.home) RC.map?.home(); }
    if (note) {
      const parts = [];
      if (action.lens) parts.push(`Lens "${U.tx(RC.data.lensByKey.get(action.lens), 'name') || action.lens}" on.`);
      if (sel?.ids?.length) parts.push(`Highlighted: ${sel.label}.`);
      if (!parts.length) parts.push('Empire view.');
      mount(note, h('span', parts.join(' ')), ' ',
        sel?.ids?.length ? h('button.adv-linkbtn', { type: 'button', onclick: () => { clearHighlight(); note.replaceChildren(); } }, 'Clear highlight') : null);
      note.hidden = false;
    }
    if (isMobile()) { keepHighlight = true; RC.closePanel('right'); keepHighlight = false; }
  }

  /* ---------- composants ---------- */
  function medalEl(id, { size = 48, active = false, label } = {}) {
    return h('span', { class: `adv-medal${active ? ' is-active' : ''}`, style: `--adv-size:${size}px`, html: medalSVG(id, size) + (label ? `<span class="adv-medal__mono">${U.esc(label)}</span>` : '') });
  }

  function knownSources(ids) { return (ids || []).filter(s => RC.data.sourceById.has(s)); }
  function internalTables(ids) { return (ids || []).filter(s => !RC.data.sourceById.has(s)); }

  function quoteCite(q) {
    const tr = q.translator ? `trans. ${q.translator}${q.translation_year ? ` (${q.translation_year})` : ''}` : null;
    return h('cite.adv-cite',
      h('span.adv-cite__author', authorDisp.get(q.author) || q.author), ', ',
      h('i', q.work), q.ref ? ` ${String(q.ref).replace(/^[A-Z][a-z]{1,6}\.\s+(?=[\dIVXLp])/, '')}` : '',
      tr ? h('span.adv-cite__tr', ' — ', tr) : null,
      q.edition ? h('span.muted', ', ', q.edition) : null, ' ',
      q.url ? h('a.adv-cite__link', { href: q.url, target: '_blank', rel: 'noopener', 'data-tip': `Online text (LacusCurtius or equivalent)\n${q.rights || ''}` }, 'text ↗') : null, ' ',
      badge(q.status, { sources: q.source, note: q.rights ? `Rights: ${q.rights}` : null, full: false }),
    );
  }

  function cityChips(q, { interactive = true } = {}) {
    const links = q.city_links || [];
    if (!links.length && !(q.places_mentioned || []).length) return null;
    const wrap = h('div.adv-places');
    const seen = new Set();
    for (const l of links) {
      const id = linkCityId(l);
      const key = id || l.place;
      if (seen.has(key)) continue; seen.add(key);
      const c = id ? RC.data.cityById.get(id) : null;
      const tip = `${l.basis === 'context' ? 'Place inferred from the passage’s context' : 'Place named in the passage'} (${U.STATUS[l.status]?.label || l.status})`;
      if (c && interactive) wrap.append(h('button.chip.chip--bronze.adv-place', { type: 'button', 'data-tip': tip + '\nClick: open the City View', onclick: () => RC.selectCity(id, { fly: true }) }, c.name, l.basis === 'context' ? ' ·' : ''));
      else wrap.append(h('span.chip', { 'data-tip': tip }, c?.name || l.place));
    }
    for (const p of q.places_mentioned || []) if (!seen.has(p) && !links.some(l => l.place === p)) { seen.add(p); wrap.append(h('span.chip.adv-place--region', { 'data-tip': 'Named place or region (no matching city on the map)' }, p)); }
    return wrap;
  }

  function quoteBlock(q, { showAdvisor = false } = {}) {
    const ids = quoteCities(q);
    return h('figure.adv-quote', { lang: q.lang || 'en' },
      showAdvisor ? h('div.adv-quote__who', medalEl(q.advisor, { size: 22 }), h('span', byId.get(q.advisor)?.label || q.advisor)) : null,
      h('blockquote.adv-quote__text', `“${q.text}”`),
      h('figcaption', { lang: 'en' },
        quoteCite(q),
        h('div.adv-quote__meta',
          (q.themes || []).map(t => h('span.adv-theme', { 'data-tip': 'Theme' }, themeLabel(t))),
          cityChips(q),
          ids.length ? h('button.adv-linkbtn', { type: 'button', 'data-tip': 'Highlight the cities linked to this passage', onclick: () => showOnMap({ cities: () => ({ ids, label: ids.map(i => RC.data.cityById.get(i)?.name || i).join(', ') }) }) }, 'show on map') : null,
        ),
      ),
    );
  }

  /** "The advisor speaks" bubble: random quotation. */
  function speech(a) {
    const box = h('div.adv-speech');
    let last = null;
    const draw = () => {
      const pool = a.quotes.length > 1 ? a.quotes.filter(q => q.id !== last) : a.quotes;
      const q = pool[Math.floor(Math.random() * pool.length)];
      if (!q) { box.replaceChildren(); return; }
      last = q.id;
      mount(box,
        h('div.adv-speech__bubble', { lang: q.lang || 'en' },
          h('p.adv-speech__text', `“${q.text}”`),
          h('div.adv-speech__foot', { lang: 'en' },
            quoteCite(q),
            h('button.adv-linkbtn', { type: 'button', onclick: draw, 'data-tip': 'Draw another random quotation' }, '↻ another'),
          ),
        ),
      );
    };
    draw();
    return box;
  }

  function strip(activeId) {
    const nav = h('nav.adv-strip', { 'aria-label': 'Advisors' });
    const item = (id, label, sub, payload) => h('button.adv-strip__item', {
      type: 'button', 'aria-current': activeId === id ? 'true' : null, 'data-tip': sub ? `${label}\n${sub}` : label,
      onclick: () => RC.openPanel('advisors', payload),
    }, medalEl(id, { size: 34, active: activeId === id }), h('span.adv-strip__label', hyph(label)));
    nav.append(item('_council', 'Council', 'Overview', null));
    for (const a of A.advisors) nav.append(item(a.id, shortLabel(a.label), `${authorOf(a)} — ${a.role}`, { advisor: a.id }));
    requestAnimationFrame(() => nav.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' }));
    return nav;
  }
  const shortLabel = l => ({
    'Water and aqueducts': 'Water', 'Water & aqueducts': 'Water', 'Natural resources and mines': 'Resources', 'Natural resources & mines': 'Resources',
    'Eau et aqueducs': 'Water', 'Ressources naturelles et mines': 'Resources',
  }[l] || l);
  // soft hyphens: long labels wrap onto two lines instead of being truncated ("AGRICUL…")
  const HYPH = { Agriculture: 'Agri\u00ADculture', Architecture: 'Archi\u00ADtecture', Geography: 'Geo\u00ADgraphy', Resources: 'Re\u00ADsources', Administration: 'Adminis\u00ADtration', Explorer: 'Explo\u00ADrer', Religion: 'Reli\u00ADgion' };
  const hyph = l => HYPH[l] || l;

  function constatCard(c) {
    const action = constatAction(c);
    const note = h('div.adv-constat__note', { role: 'status', hidden: true });
    const known = knownSources(c.sources), internal = internalTables(c.sources);
    const tip = `Query: ${c.query}` + (internal.length ? `\nIntermediate pipeline tables: ${internal.join(', ')}` : '');
    return h('div.adv-constat',
      h('div.adv-constat__head',
        h('span.adv-constat__v', { 'data-tip': tip }, fmtNum(c.value), c.unit ? h('small', ' ', c.unit) : null),
        badge(c.status, { sources: known, note: `Query: ${c.query}` }),
      ),
      h('p.adv-constat__text', c.text),
      h('div.adv-constat__foot',
        known.length ? U.sourceLinks(known) : null,
        internal.length ? h('span.xsmall.muted', { 'data-tip': tip }, known.length ? ' · ROMACIV calculation' : 'ROMACIV calculation') : null,
        action ? h('button.btn.btn--small.btn--ghost.adv-constat__map', { type: 'button', onclick: () => showOnMap(action, note) }, mapIcon(), 'show on map') : null,
      ),
      note,
    );
  }
  const mapIcon = () => h('span', { 'aria-hidden': 'true', html: '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M8 1.5 14 5v6l-6 3.5L2 11V5z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>' });

  function themeCounts(quotes) {
    const m = new Map();
    for (const q of quotes) for (const t of q.themes || []) m.set(t, (m.get(t) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || themeLabel(a[0]).localeCompare(themeLabel(b[0]), 'en'));
  }

  /** Quotation list filterable by theme (chips); optional initial theme. */
  function quoteList(quotes, { theme = null, showAdvisor = false, onTheme } = {}) {
    const wrap = h('div.adv-quotes');
    const chipsEl = h('div.adv-chips', { role: 'group', 'aria-label': 'Filter by theme' });
    const listEl = h('div.adv-quotes__list');
    const counts = themeCounts(quotes);
    let cur = theme && counts.some(([t]) => t === theme) ? theme : null;
    const draw = () => {
      mount(chipsEl,
        h('button.adv-chip', { type: 'button', 'aria-pressed': String(!cur), onclick: () => { cur = null; draw(); onTheme?.(null); } }, `All (${quotes.length})`),
        counts.map(([t, n]) => h('button.adv-chip', { type: 'button', 'aria-pressed': String(cur === t), onclick: () => { cur = cur === t ? null : t; draw(); onTheme?.(cur); } }, `${themeLabel(t)} (${n})`)),
      );
      const shown = cur ? quotes.filter(q => (q.themes || []).includes(cur)) : quotes;
      mount(listEl, shown.map(q => quoteBlock(q, { showAdvisor })));
    };
    draw();
    wrap.append(counts.length > 1 ? chipsEl : null, listEl);
    return wrap;
  }

  function langNote() { return caveat(U.tx(A, 'quotes_lang_note') || 'Quotations in English (public-domain translations).', 'info'); }

  /* ---------- vues ---------- */
  function viewCouncil(el) {
    const allQ = [...quoteById.values()];
    const themes = themeCounts(allQ);
    mount(el,
      strip('_council'),
      h('p.lead', 'The Imperial Council, AD 117. Each advisor speaks in the words of an ancient author and reports on the Empire with figures drawn from the data.'),
      h('div.adv-council', A.advisors.map(a => {
        const c0 = a.constats[0];
        return h('button.adv-council__card', { type: 'button', onclick: () => RC.openPanel('advisors', { advisor: a.id }) },
          medalEl(a.id, { size: 46, label: MONOGRAM[a.id] }),
          h('span.adv-council__body',
            h('span.adv-council__name', a.label),
            h('span.adv-council__author', authorOf(a), h('span.muted', ` · ${a.n_quotes ?? a.quotes.length} quotations`)),
            c0 ? h('span.adv-council__constat', c0.text) : null,
          ),
        );
      })),
      h('section.section',
        h('h3.section__title', 'Browse by theme'),
        h('div.adv-chips', themes.map(([t, n]) => h('button.adv-chip', { type: 'button', onclick: () => RC.openPanel('advisors', { theme: t }) }, `${themeLabel(t)} (${n})`))),
      ),
      RC.research ? h('section.section',
        h('h3.section__title', 'The provinces in the ancient sources'),
        h('p.small.muted', 'What Strabo, Pliny, Rostovtzeff and others say about each province as a whole (soil, products, peoples, garrisons).'),
        RC.research.provinceChips(),
      ) : null,
      h('p.xsmall.muted', `Quotations: ${U.tx(A, 'quotes_source')}. Findings: ROMACIV calculations on the map data (hover a figure to see its query).`),
    );
  }

  function viewAdvisor(el, a, theme) {
    const others = (a.other_authors || []).map(o => `${authorOf(o)} (${o.n_quotes})`).join(', ');
    mount(el,
      strip(a.id),
      h('header.adv-hero',
        medalEl(a.id, { size: 72, active: true, label: MONOGRAM[a.id] }),
        h('div.adv-hero__txt',
          h('h3.adv-hero__name', a.label),
          h('div.adv-hero__role', a.role),
          h('div.adv-hero__author', 'Speaks in the voice of ', h('b', authorOf(a)), others ? h('span.muted', `; also ${others}`) : null),
        ),
      ),
      speech(a),
      h('section.section',
        h('h3.section__title', 'Findings'),
        a.constats.map(constatCard),
      ),
      h('section.section',
        h('h3.section__title', `Quotations (${a.quotes.length})`),
        langNote(),
        quoteList(a.quotes.map(q => quoteById.get(q.id)), { theme }),
      ),
    );
  }

  function viewTheme(el, theme) {
    const qs = [...quoteById.values()].filter(q => (q.themes || []).includes(theme));
    const groups = new Map();
    for (const q of qs) { if (!groups.has(q.advisor)) groups.set(q.advisor, []); groups.get(q.advisor).push(q); }
    const all = themeCounts([...quoteById.values()]);
    mount(el,
      strip(null),
      h('p.lead', 'Theme: ', h('b', themeLabel(theme)), h('span.muted', ` — ${qs.length} quotation${qs.length > 1 ? 's' : ''}, ${groups.size} advisor${groups.size > 1 ? 's' : ''}`)),
      h('label.adv-select', 'Other theme ',
        h('select.select', { onchange: e => RC.openPanel('advisors', { theme: e.target.value }) },
          all.map(([t, n]) => h('option', { value: t, selected: t === theme ? true : null }, `${themeLabel(t)} (${n})`)))),
      langNote(),
      qs.length ? [...groups.entries()].map(([aid, list]) => h('section.section',
        h('h3.section__title', h('button.adv-linkbtn', { type: 'button', onclick: () => RC.openPanel('advisors', { advisor: aid, theme }) }, byId.get(aid)?.label || aid)),
        list.map(q => quoteBlock(q)),
      )) : h('div.placeholder', 'No quotation for this theme.'),
    );
  }

  async function viewCity(el, cityId) {
    const c = RC.data.cityById.get(cityId);
    mount(el, strip(null), h('div.placeholder', 'Loading…'));
    const qs = await quotesForCity(cityId);
    mount(el,
      strip(null),
      h('p.lead', 'What ancient authors say about ',
        c ? h('button.adv-linkbtn.adv-linkbtn--lead', { type: 'button', onclick: () => RC.selectCity(cityId, { fly: true }) }, c.name) : h('b', cityId)),
      c?.not_117 ? caveat(c.not_117) : null,
      langNote(),
      qs.length
        ? quoteList(qs, { showAdvisor: true })
        : h('div.placeholder', 'No advisor quotation is linked to this city.'),
    );
  }

  /* ---------- API for other modules ---------- */
  async function quotesForCity(cityId) {
    await prepare();
    let ids = null;
    try {
      const d = await RC.loadCity(cityId);
      if (Array.isArray(d?.master?.advisor_quote_ids)) ids = d.master.advisor_quote_ids;
    } catch (e) { /* city file unavailable: fall back to the links */ }
    if (!ids) ids = [...quoteById.values()].filter(q => quoteCities(q).includes(cityId)).map(q => q.id);
    return ids.map(id => quoteById.get(id)).filter(Boolean);
  }

  async function cityQuotes(cityId, { limit = 3 } = {}) {
    const qs = await quotesForCity(cityId);
    if (!qs.length) return null;
    return h('section.section.adv-cityquotes',
      h('h3.section__title', 'The advisors on this city'),
      qs.slice(0, limit).map(q => quoteBlock(q, { showAdvisor: true })),
      h('button.btn.btn--small', { type: 'button', onclick: () => RC.openPanel('advisors', { town: cityId }) },
        qs.length > limit ? `All quotations (${qs.length})` : 'Open in Advisors'),
    );
  }

  RC.advisors = { quotesForCity, cityQuotes, open: p => RC.openPanel('advisors', p || null), themeLabel, medal: medalSVG, EMBLEM };

  /* ---------- whispers: an advisor points at an unread passage in view ---------- */
  // Advisor by author first, then by the kind of the note (research notes `kind`).
  const WHISPER_BY_AUTHOR = { Strabo: 'geographie', Pliny: 'ressources', Vitruvius: 'architecture', 'Pliny the Younger': 'administration', Frontinus: 'eau' };
  const WHISPER_BY_KIND = {
    monument: 'architecture', city_description: 'geographie', geography: 'geographie', route: 'geographie',
    product: 'ressources', resource_site: 'ressources', agriculture_yield: 'agriculture', economy: 'commerce', trade: 'commerce',
    politics: 'administration', rule: 'administration', city_status: 'administration', population: 'administration',
    military: 'armee', culture: 'religion', event: 'administration', people_group: 'geographie',
  };
  const whisperEl = h('aside.adv-whisper', { hidden: true, role: 'status', 'aria-live': 'polite' });
  document.getElementById('map')?.append(whisperEl);
  let lastWhisper = 0, mutedUntil = 0;
  const shown = new Set(); let ignored = 0;
  const words = (s, n) => { const w = String(s || '').trim().split(/\s+/); return w.length > n ? w.slice(0, n).join(' ') + '…' : w.join(' '); };
  async function maybeWhisper() {
    const now = Date.now();
    // a whisper is a nudge, not a nag: 45 s apart, none on small screens (it would hide the map), and it stops after
    // three ignored whispers in a session
    if (now < mutedUntil || now - lastWhisper < 45000 || ignored >= 3) return;
    const v = RC.map?.viewInfo(); if (!v || v.hexPx < 10 || v.width < 1000 || v.height < 640) return;
    if (RC.storyCard?.isOpen?.() || RC.tours?.active?.() || RC.state.panel === 'advisors') return;
    const Dsc = RC.discovery; if (!Dsc?.total?.()) return;
    await Dsc.full?.();
    let best = null;
    for (const s of Dsc.seals()) {
      if (s.lon == null || Dsc.isRead(s.id) || shown.has(s.id)) continue;
      const [x, y] = v.lonLatToScreen(s.lon, s.lat);
      if (x < 40 || y < 60 || x > v.width - 40 || y > v.height - 80) continue;
      if (!best || s.score > best.score) best = s;
    }
    if (!best) return;
    const e = RC.notes?.get(best.id); if (!e) return;
    await prepare().catch(() => null);
    const advId = WHISPER_BY_AUTHOR[best.author] || WHISPER_BY_KIND[e.note.kind] || 'explorer';
    const adv = byId.get(advId);
    lastWhisper = Date.now(); shown.add(best.id);
    const q = e.note.excerpt ? h('q.adv-whisper__q', words(e.note.excerpt, 12)) : h('span.adv-whisper__q', words(e.note.summary_en, 12));
    mount(whisperEl,
      h('span.adv-whisper__medal', { html: medalSVG(advId, 34) }),
      h('div.adv-whisper__body',
        h('div.adv-whisper__who', adv ? `${adv.label} advisor` : 'Your advisor', h('span.muted', ` · ${e.note.cite}`)),
        h('div', q),
        h('div.adv-whisper__acts',
          h('button.btn.btn--small.btn--primary', { type: 'button', onclick: () => { whisperEl.hidden = true; ignored = 0; Dsc.openSeal(best.id, { reason: 'advisor' }); } }, 'Show'),
          h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => { whisperEl.hidden = true; mutedUntil = Date.now() + 120000; } }, 'Not now'))),
      h('button.adv-whisper__x', { type: 'button', 'aria-label': 'Dismiss', onclick: () => { whisperEl.hidden = true; mutedUntil = Date.now() + 120000; } }, '×'));
    whisperEl.hidden = false;
    clearTimeout(maybeWhisper.t); maybeWhisper.t = setTimeout(() => { if (!whisperEl.hidden) ignored++; whisperEl.hidden = true; }, 14000);
  }
  RC.on('map:view', U.debounce(() => { maybeWhisper().catch(err => console.warn('[advisors] whisper', err)); }, 800));
  RC.on('story:open', () => { whisperEl.hidden = true; });

  /* ---------- panel ---------- */
  RC.registerPanel('advisors', {
    side: 'right',
    bodyClass: 'adv-body',
    title: p => {
      const a = p?.advisor && byId.get(p.advisor);
      if (a) return `Advisor — ${a.label}`;
      if (p?.theme) return `Advisors — ${themeLabel(p.theme)}`;
      if ((p?.town || p?.ville)) return `Advisors — ${RC.data.cityById.get((p.town || p.ville))?.name || (p.town || p.ville)}`;
      return 'Advisors';
    },
    async render(el, p) {
      if (!A) mount(el, h('div.placeholder', 'The Council is assembling…'));
      await prepare();
      if (!el.isConnected) return;
      // title recomputed once the data is loaded (the first render does not know the labels yet)
      const a = p?.advisor && byId.get(p.advisor);
      if (a) RC.setPanelTitle('right', `Advisor — ${a.label}`);
      else if ((p?.town || p?.ville)) RC.setPanelTitle('right', `Advisors — ${RC.data.cityById.get((p.town || p.ville))?.name || (p.town || p.ville)}`);
      if (a) viewAdvisor(el, a, p.theme || null);
      else if ((p?.town || p?.ville)) await viewCity(el, (p.town || p.ville));
      else if (p?.theme) viewTheme(el, p.theme);
      else viewCouncil(el);
    },
    onClose() { if (!keepHighlight) clearHighlight(); },
  });

  // If someone else (Explorer…) replaces the highlight, forget ours.
  RC.on('highlight:cities', ids => { if (ids !== ourHighlight) ourHighlight = null; });
}
