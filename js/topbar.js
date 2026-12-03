// ROMACIV — top bar in the usaciv layout (v7 top bar): brand, the Empire's stats as Civ-style yield buttons (each opens
// a report popover: total, definition, status + sources, province / city leaderboards, related lens and advisor),
// a spacer, search (search.js), the "turn" (year shown + data vintage), then the compact panel buttons.
//
// Layout studied from usaciv (ui/topbar.js, ui/yieldReport.js, css #topbar / .yield / .yield-report); the code is
// written for ROMACIV. Every figure comes from the loaded data, with the status and sources of the column it sums:
//   population  Σ HYDE 3.2.1 hex population, Empire hexes (zone 0)            modeled   hyde32
//   6 yields    Σ hex scores 0–8 (hexes.json food … science), zone 0          modeled   lenses.json sources
//   cities      cities active in 117 inside the Empire (cities.json)          attested  cities
//   legions     units.json summary (fleets in the report)                     attested  legions_117 / fleets_117
//   roads       Σ road_km (Itiner-e) over zone 0 hexes (the rim in the report)  inferred  itinere_live
//   provinces   DARE polygons (Italian regiones counted apart)                attested  dare_provinces
//   wonders     wonders.json existing in 117 and inside the Empire            inferred  wonders selection rules
// Leaderboards rank the provinces of RC.province (hexes assigned by the map's province borders; cities, wonders and
// units by the province their own record gives, so province sums can differ slightly from the zone-0 totals), and
// cities by Hanson population.
//
// Fit (polish pass): the bar never clips silently. fit() degrades step by step until everything fits: all button
// labels → labels of Lenses / Tours / Advisors only → short turn ("AD 117") → Roads, Wonders, Provinces move into a
// "+N" button (their reports stay one click away, and every report has a switcher row of all the stats) → no labels
// → no brand name (the emblem stays) → no turn → more stats into "+N" (Population and 3 yields always stay).
// Phones (≤ 720 px) skip this: the whole bar scrolls sideways and the panel buttons fold into the menu button.

import { h, mount, esc, fmtNum, fmtCompact, fmtYear, badge, sourceLinks, tx, YIELDS, YIELD_BY_KEY, clamp } from './util.js';
import { ICONS as I } from './minimap.js';

const TOP = 8;
const CIV_ORDER = ['food', 'production', 'gold', 'science', 'culture', 'faith'];
const MAIN_BTNS = '[data-toggle="lenses"], [data-panel="tours"], [data-panel="advisors"]';
const round2 = v => { if (!v) return 0; const st = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.abs(v))) - 1)); return Math.round(v / st) * st; };
const yc = k => `var(--y-${k})`;
// Advisors (advisors.json ids) that explore each report further.
const ADVISOR_FOR = {
  population: [['administration', 'Governor']], cities: [['administration', 'Governor']],
  food: [['agriculture', 'Agriculture']], production: [['ressources', 'Naturalist']], gold: [['commerce', 'Trade']],
  culture: [['architecture', 'Architect']], faith: [['religion', 'Religion']],
  legions: [['armee', 'Military']], roads: [['geographie', 'Geographer']], provinces: [['geographie', 'Geographer']],
  wonders: [['architecture', 'Architect']],
};

export function init(RC) {
  const D = RC.data, HX = D.hexes, C = HX.cols, N = HX.n || C.q.length;
  const bar = document.getElementById('yields'), pop = document.getElementById('yield-report');
  const topbar = document.getElementById('topbar');
  if (!bar || !pop || !topbar) return;
  const col = (name, i) => { const v = C[name]?.[i]; return v === null || v === undefined ? 0 : v / (HX.scales?.[name] || 1); };
  const lens = k => D.lensByKey?.get(k) || null;

  /* ---------- totals (once) ---------- */
  let popHyde = 0, roadKm = 0, roadRim = 0, nEmp = 0;
  const ysum = Object.fromEntries(YIELDS.map(y => [y.key, 0])), yhi = { ...ysum };
  for (let i = 0; i < N; i++) {
    const z = C.zone[i];
    if (z === 1) roadRim += col('road_km', i);
    if (z !== 0) continue;
    nEmp++; popHyde += col('pop', i); roadKm += col('road_km', i);
    for (const y of YIELDS) { const v = col(y.key, i); ysum[y.key] += v; if (v >= 6) yhi[y.key]++; }
  }
  const act = (D.cities?.cities || []).filter(c => c.active_117 !== false && c.empire !== false);
  const urban = act.reduce((s, c) => s + (c.pop || 0), 0);
  const S = D.units?.summary || {};
  const provNames = (D.provinces?.features || []).map(f => f.properties?.name || '');
  const nReg = provNames.filter(n => /^[IVX]+$/.test(n)).length, nProv = provNames.length - nReg;
  const nAllCities = (D.cities?.cities || []).length;
  const W117 = (D.wonders?.wonders || []).filter(w => w.exists_117 !== false), W = W117.filter(w => w.in_empire_117 !== false);
  const provName = c => (Number.isInteger(c.prov) ? RC.province?.nameOf?.(c.prov) : null) || (c.province || '').replace(/\s*\(.*\)$/, '');
  const unassigned = () => RC.province?.unassigned?.() || { units: 0, wonders: 0 };

  /* ---------- stat definitions (display order) ---------- */
  const yieldDef = y => {
    const L = lens(y.key);
    return {
      key: y.key, name: y.label, color: yc(y.key), glyph: y.icon, value: ysum[y.key], text: fmtCompact(Math.round(ysum[y.key])),
      status: L?.status || 'modeled', sources: L?.sources || [],
      definition: `Sum of the modeled ${y.label.toLowerCase()} yield over the ${fmtNum(nEmp)} hexes of the Empire in 117 (zone 0). ${L ? tx(L, 'description') : ''}`,
      caveat: L ? tx(L, 'caveat') : '', lens: L ? y.key : null,
      context: [
        `${fmtNum(ysum[y.key] / Math.max(1, nEmp), 2)} / 8 per Empire hex on average`,
        `${fmtNum(yhi[y.key])} hexes (${fmtNum(100 * yhi[y.key] / Math.max(1, nEmp), 0)}%) score 6 or more`,
        'A Civ-style score, not an ancient quantity (rules under "?")',
      ],
      boards: [
        { id: 'abs', label: 'Total', prov: o => o.y[y.key], fmt: v => fmtCompact(Math.round(v)) },
        { id: 'rel', label: 'Per hex', hint: 'Mean score per hex of the province (provinces of 20+ hexes).', prov: o => o.hexes >= 20 ? o.y[y.key] / o.hexes : null, fmt: v => fmtNum(v, 2) },
      ],
    };
  };
  const defs = [
    {
      key: 'population', name: 'Population', color: 'var(--parchment)', glyph: I.pop, value: popHyde, text: '≈' + fmtCompact(popHyde),
      status: 'modeled', sources: lens('pop')?.sources || ['hyde32'], lens: lens('pop') ? 'pop' : null,
      definition: `Sum of the HYDE 3.2.1 population (AD 100) over the ${fmtNum(nEmp)} hexes of the Empire in 117 (zone 0).`,
      caveat: lens('pop') ? tx(lens('pop'), 'caveat') : '',
      context: [`≈${fmtCompact(round2(urban))} in the ${fmtNum(act.length)} cities (Hanson estimates)`, `${fmtNum(100 * urban / Math.max(1, popHyde), 0)}% urban by that count (two different sources)`],
      boards: [
        { id: 'abs', label: 'Largest', prov: o => o.pop, fmt: v => fmtCompact(v), city: c => c.pop, cfmt: v => 'c. ' + fmtCompact(round2(v)) },
        { id: 'rel', label: 'Densest', hint: 'People per km² of hexes (HYDE); cities ranked by Civ size.', prov: o => o.gridArea ? o.pop / o.gridArea : null, fmt: v => fmtNum(v, 1) + '/km²', city: c => c.size, cfmt: v => 'size ' + v },
      ],
    },
    ...CIV_ORDER.map(k => YIELD_BY_KEY[k]).filter(Boolean).map(yieldDef),
    {
      key: 'cities', name: 'Cities', color: 'var(--bronze-2)', glyph: I.city, value: act.length, text: fmtNum(act.length),
      status: 'attested', sources: ['cities'], panel: 'explorer', panelLabel: 'Explorer (city table)',
      definition: 'Cities active in AD 117 inside the Empire (cities.json; Hanson\'s urban sites + additions, rules under "?").',
      context: [`Urban population ≈${fmtCompact(round2(urban))} (published or modeled estimates)`, `${fmtNum(act.filter(c => (c.size || 0) >= 20).length)} cities of Civ size 20+`,
        `${fmtNum(nAllCities)} sites in the dataset: ${fmtNum(nAllCities - act.length)} are not cities in 117 (City View ranks all ${fmtNum(nAllCities)})`],
      boards: [
        { id: 'abs', label: 'Most cities', prov: o => o.nCities || null, fmt: v => fmtNum(v), city: c => c.pop, cfmt: v => 'c. ' + fmtCompact(round2(v)) },
        { id: 'rel', label: 'Urban people', prov: o => o.urban || null, fmt: v => '≈' + fmtCompact(round2(v)), city: c => c.pop, cfmt: v => 'c. ' + fmtCompact(round2(v)) },
      ],
    },
    {
      key: 'legions', name: 'Legions', color: '#f0b25a', glyph: I.legion, value: S.legions ?? 0, text: fmtNum(S.legions ?? 0),
      status: 'attested', sources: ['legions_117', 'fleets_117'], panel: 'legions', panelLabel: 'Legions and fleets', lens: lens('legions') ? 'legions' : null,
      definition: 'Legions in service in AD 117 and the provincial fleets (classes), from units.json.',
      context: [`${fmtNum(S.fleets ?? 0)} fleets (classes)`, `${fmtNum(S.legions_placed ?? 0)} legions located; not located: ${(S.legions_unplaced || []).join(', ') || 'none'}`],
      boards: [
        { id: 'abs', label: 'Legions', hint: 'Each located unit counts in the province its record gives (DARE polygons, whose borders can postdate 117: Brigetio, counted in Pannonia Inferior, belonged to Pannonia Superior until c. 214).', prov: o => o.legions || null, fmt: v => fmtNum(v) },
        { id: 'rel', label: 'Fleets', hint: 'Fleets by the province of their main base.', prov: o => o.fleets || null, fmt: v => fmtNum(v) },
      ],
    },
    {
      key: 'roads', name: 'Roads', color: '#d8c79e', glyph: I.road, value: roadKm, text: fmtCompact(roadKm), unit: 'km of roads',
      status: 'inferred', sources: ['itinere_live'], lens: lens('roads') ? 'roads' : null,
      definition: `Sum of the road_km column (Itiner-e land roads, all certainty levels) over the ${fmtNum(nEmp)} hexes of the Empire in 117 (zone 0).`,
      caveat: lens('roads') ? tx(lens('roads'), 'caveat') : '',
      context: [`${fmtNum(Math.round(roadKm))} km in the Empire`, `${fmtNum(roadKm / Math.max(1, nEmp), 0)} km per Empire hex on average`, `+ ${fmtNum(Math.round(roadRim))} km on its rim (zone 1, not counted)`],
      boards: [
        { id: 'abs', label: 'Most km', prov: o => o.road_km || null, fmt: v => fmtCompact(v) + ' km' },
        { id: 'rel', label: 'Densest', hint: 'Km of road per 100 km² of hexes.', prov: o => o.gridArea ? 100 * o.road_km / o.gridArea : null, fmt: v => fmtNum(v, 1) },
      ],
    },
    {
      key: 'provinces', name: 'Provinces', color: '#d6a3cf', glyph: I.prov, value: nProv, text: fmtNum(nProv),
      status: 'attested', sources: ['dare_provinces'],
      definition: `${nProv} provinces and the ${nReg} regions of Italy (DARE polygons, provinces.json). Shift-click a province on the map, or pick one below.`,
      context: [`+ ${nReg} regiones of Italy`, `${fmtNum((D.provinces?.features || []).reduce((s, f) => s + (f.properties?.area_km2 || 0), 0))} km² in all (DARE)`],
      boards: [
        { id: 'abs', label: 'Largest', prov: o => o.area, fmt: v => fmtCompact(v) + ' km²' },
        { id: 'rel', label: 'Closest to Rome', hint: 'Mean ORBIS travel days from Rome over the province\'s hexes.', asc: true, prov: o => o.days, fmt: v => fmtNum(v, 1) + ' d' },
      ],
    },
    {
      key: 'wonders', name: 'Wonders', color: '#e6bd55', glyph: I.wonder, value: W.length, text: fmtNum(W.length),
      status: 'inferred', sources: ['wikidata_monuments', 'pleiades', 'darmc_ports_degraauw', 'wikidata_cult_sites'], panel: 'wonders', panelLabel: 'Wonders',
      definition: 'Wonders existing in AD 117 inside the Empire, selected by published rules (W1…, see "?"); the same rule as Cities.',
      context: [`+ ${fmtNum(W117.length - W.length)} beyond the frontier in the dataset (not counted)`, () => { const n = unassigned().wonders; return n ? `${fmtNum(n)} in no province` : 'All of them in a province (each wonder\'s own record)'; }],
      boards: [{ id: 'abs', label: 'Most wonders', hint: 'Each wonder counts in the province its record gives.', prov: o => o.wonders || null, fmt: v => fmtNum(v) }],
    },
  ];
  const byKey = new Map(defs.map(d => [d.key, d]));

  /* ---------- the bar ---------- */
  const sentence = t => String(t || '').split('. ')[0].replace(/[.\s]+$/, '');
  const statBtns = defs.map(d => {
    const tip = `${d.name}: ${d.text}${d.unit ? ' ' + d.unit : ''}. ${sentence(d.definition)}. Click for the report.`;
    return h('button.tb-yield', {
      type: 'button', 'data-report': d.key, 'aria-expanded': 'false', 'aria-haspopup': 'dialog', 'aria-controls': 'yield-report',
      title: tip, 'aria-label': `${d.name}: ${d.text}${d.unit ? ' ' + d.unit : ''}. Open the report`, style: `--yc:${d.color}`,
      html: `<span class="yield__ic">${d.glyph}</span><span class="yield__v">${esc(d.text)}</span><span class="yield__caret" aria-hidden="true"></span>`,
    });
  });
  // "+N": the stats that fit() moved out of the bar; opens the first one's report (whose switcher row lists them all)
  const more = h('button.tb-yield.tb-more', { type: 'button', hidden: true, 'data-more': '1', 'aria-haspopup': 'dialog', 'aria-controls': 'yield-report', 'aria-expanded': 'false' });
  bar.replaceChildren(...statBtns, more);
  const hiddenStats = () => statBtns.filter(b => b.hidden);
  const renderMore = () => {
    const hid = hiddenStats(); more.hidden = !hid.length;
    if (!hid.length) return;
    const names = hid.map(b => byKey.get(b.dataset.report).name);
    more.innerHTML = `<span class="yield__v">+${hid.length}</span><span class="yield__caret" aria-hidden="true"></span>`;
    more.title = `${hid.length} more Empire totals: ${names.join(', ')}. Click for their reports.`;
    more.setAttribute('aria-label', `${hid.length} more Empire totals: ${names.join(', ')}. Open the reports`);
  };
  const checkClip = () => bar.classList.toggle('clipped', bar.scrollWidth > bar.clientWidth + 1);
  watchBarOverflow(topbar);

  /* ---------- fit: degrade the bar step by step instead of clipping it ---------- */
  const nav = topbar.querySelector('.topbar__nav');
  const MIN_STATS = 4;
  const LEVELS = [];
  LEVELS.push({ lbl: 'all', turn: 'long', n: defs.length });
  LEVELS.push({ lbl: 'main', turn: 'long', n: defs.length });
  LEVELS.push({ lbl: 'main', turn: 'short', n: defs.length });
  for (let n = defs.length - 1; n >= defs.length - 3; n--) LEVELS.push({ lbl: 'main', turn: 'short', n }); // Roads, Wonders, Provinces
  const nKeep = defs.length - 3;
  LEVELS.push({ lbl: 'none', turn: 'short', n: nKeep });
  LEVELS.push({ lbl: 'none', turn: 'short', n: nKeep, brand: false });
  LEVELS.push({ lbl: 'none', turn: 'none', n: nKeep, brand: false });
  for (let n = nKeep - 1; n >= MIN_STATS; n--) LEVELS.push({ lbl: 'none', turn: 'none', n, brand: false });
  const isPhone = () => matchMedia('(max-width: 720px)').matches;
  const apply = L => {
    topbar.classList.toggle('tb-lbl-all', L.lbl === 'all');
    topbar.classList.toggle('tb-lbl-main', L.lbl === 'main');
    topbar.classList.toggle('tb-turn-short', L.turn === 'short');
    topbar.classList.toggle('tb-turn-none', L.turn === 'none');
    topbar.classList.toggle('tb-no-brand', L.brand === false);
    statBtns.forEach((b, k) => { b.hidden = k >= L.n; });
    renderMore();
  };
  const fits = () => bar.scrollWidth <= bar.clientWidth + 1 && topbar.scrollWidth <= topbar.clientWidth + 1;
  let fitRaf = 0, fitting = false;
  function fit() {
    fitRaf = 0; if (fitting) return; fitting = true;
    try {
      if (isPhone()) apply({ lbl: 'none', turn: 'none', n: defs.length });
      else {
        let k = 0;
        for (; k < LEVELS.length; k++) { apply(LEVELS[k]); if (fits()) break; }
        if (k >= LEVELS.length) apply(LEVELS[LEVELS.length - 1]);
      }
      checkClip();
      if (current) { if (current.btn.hidden) current.btn = more; position(); syncOpen(); }
    } finally { fitting = false; }
  }
  const queueFit = () => { if (!fitRaf && !fitting) fitRaf = requestAnimationFrame(fit); };
  if (typeof ResizeObserver === 'function') new ResizeObserver(queueFit).observe(topbar);
  addEventListener('resize', queueFit);
  if (nav && typeof MutationObserver === 'function') new MutationObserver(queueFit).observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  document.fonts?.ready?.then(queueFit);

  /* ---------- active lens: the stat whose lens is on gets a ring ---------- */
  const markLens = key => statBtns.forEach(b => b.classList.toggle('is-lens', !!key && byKey.get(b.dataset.report)?.lens === key));
  markLens(RC.state.lens); RC.on('lens:change', markLens);

  /* ---------- phone menu: the panel buttons fold into one button pinned at the right of the scrolling bar ---------- */
  const menuBtn = document.getElementById('tb-menu');
  const setMenu = on => {
    if (!menuBtn || !nav) return;
    topbar.classList.toggle('menu-open', on);
    menuBtn.setAttribute('aria-expanded', String(on));
  };
  if (menuBtn && nav) {
    menuBtn.addEventListener('click', e => { e.stopPropagation(); setMenu(!topbar.classList.contains('menu-open')); if (topbar.classList.contains('menu-open')) nav.querySelector('button:not([hidden])')?.focus(); });
    nav.addEventListener('click', e => { if (e.target.closest('button') && topbar.classList.contains('menu-open')) setMenu(false); });
    document.addEventListener('pointerdown', e => { if (topbar.classList.contains('menu-open') && !nav.contains(e.target) && !menuBtn.contains(e.target)) setMenu(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && topbar.classList.contains('menu-open')) { e.stopPropagation(); setMenu(false); menuBtn.focus(); } }, true);
    addEventListener('resize', () => { if (!isPhone()) setMenu(false); });
  }

  /* ---------- turn ---------- */
  const turn = document.getElementById('turn');
  const vintage = String(HX.generated || '').slice(0, 7);
  const renderTurn = (y = RC.state.year ?? 117) => {
    if (!turn) return;
    // the tail goes first when room runs out (.tb-turn-short), then the whole turn (.tb-turn-none)
    const tail = `${+y === 117 ? ' · Trajan' : ''}${vintage ? ` · data ${esc(vintage)}` : ''}`;
    turn.innerHTML = `<span class="turn__k">Turn </span><b>${esc(fmtYear(y))}</b>${tail ? `<span class="turn__tail">${tail}</span>` : ''}`;
    queueFit();
  };
  renderTurn(); RC.on('timeline:year', y => renderTurn(y));

  /* ---------- report popover ---------- */
  let current = null; // {key, btn}
  let tab = 'prov', mode = 'abs';
  const isMobile = () => matchMedia('(max-width: 720px)').matches;
  const buttons = () => [...bar.querySelectorAll('[data-report], [data-more]')];
  // the open stat's button (or "+N" when that stat is folded) shows as pressed
  function syncOpen() {
    for (const b of buttons()) { const on = !!current && b === current.btn; b.classList.toggle('is-open', on); b.setAttribute('aria-expanded', String(on)); }
  }
  // phones: scroll the bar so the open stat clears the 28 px edge fades
  function reveal(btn) {
    if (!isMobile() || btn.hidden) return;
    const tb = topbar.getBoundingClientRect(), r = btn.getBoundingClientRect(), pad = 32;
    const mb = document.getElementById('tb-menu'), right = mb?.offsetWidth ? mb.getBoundingClientRect().left : tb.right;
    if (r.left < tb.left + pad) topbar.scrollBy({ left: r.left - tb.left - pad });
    else if (r.right > right - pad) topbar.scrollBy({ left: r.right - right + pad });
  }

  function position() {
    if (!current) return;
    const top = topbar.getBoundingClientRect().bottom;
    pop.style.top = Math.round(top) + (isMobile() ? 0 : 6) + 'px';
    if (isMobile()) { pop.style.left = ''; return; }
    const r = current.btn.getBoundingClientRect(), w = pop.offsetWidth || 440;
    pop.style.left = Math.round(clamp(r.left - 14, 8, innerWidth - w - 8)) + 'px';
  }

  function rankProv(d, b) {
    const list = RC.province?.list?.() || [];
    return list.map(o => ({ o, v: b.prov(o) })).filter(x => x.v !== null && x.v !== undefined && Number.isFinite(x.v))
      .sort((a, z) => b.asc ? a.v - z.v : z.v - a.v).slice(0, TOP)
      .map((x, k) => ({ rank: k + 1, kind: 'prov', ref: x.o.id, name: x.o.display || x.o.name, value: x.v, text: b.fmt(x.v) }));
  }
  function rankCity(b) {
    if (!b.city) return [];
    return act.map(c => ({ c, v: b.city(c) })).filter(x => Number.isFinite(x.v)).sort((a, z) => z.v - a.v || (z.c.pop || 0) - (a.c.pop || 0)).slice(0, TOP)
      .map((x, k) => ({ rank: k + 1, kind: 'city', ref: x.c.id, name: x.c.name, sub: provName(x.c), value: x.v, text: b.cfmt(x.v) }));
  }

  function boardEl(rows, asc) {
    if (!rows.length) return h('p.muted.yr-empty', 'No data.');
    const vals = rows.map(r => Math.abs(r.value)), max = Math.max(0, ...vals), min = Math.min(...vals);
    return h('ol.yr-list', ...rows.map(r => {
      const w = max > 0 ? (asc ? (min / Math.abs(r.value || 1)) : Math.abs(r.value) / max) * 100 : 0;
      return h('li', h('button.yr-row', {
        type: 'button', title: `Open ${r.name}`,
        onclick: () => { close(false); if (r.kind === 'city') RC.selectCity(r.ref, { fly: true }); else RC.province?.select(r.ref); },
      }, h('span.yr-rk', String(r.rank)), h('span.yr-nm', r.name, r.sub ? h('span.muted', ' ' + r.sub) : null), h('span.yr-v', r.text),
        h('span.yr-track', h('i', { style: { width: w.toFixed(1) + '%' } }))));
    }));
  }

  function render() {
    const d = byKey.get(current.key);
    const modes = d.boards || [];
    if (!modes.some(m => m.id === mode)) mode = modes[0]?.id || 'abs';
    const m = modes.find(x => x.id === mode);
    const hasCity = modes.some(x => x.city);
    if (!hasCity) tab = 'prov';
    pop.style.setProperty('--yc', d.color);
    const boardBox = h('div.yr-board#yr-board', { role: hasCity ? 'tabpanel' : null });
    const hint = h('p.yr-note.yr-hint');
    const drawBoard = () => {
      const mm = modes.find(x => x.id === mode);
      hint.textContent = [mm?.hint || '', tab === 'prov' ? 'Provinces: hexes by the map\'s province borders (a city\'s hex follows its city); click one to select it.' : 'Cities active in 117; click one to open it.'].filter(Boolean).join(' ');
      boardBox.replaceChildren(boardEl(tab === 'city' ? rankCity(mm) : rankProv(d, mm), mm?.asc));
      pop.querySelectorAll('[data-tab]').forEach(b => { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
      pop.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    };
    const tabBtn = (id, label) => h('button', { type: 'button', role: 'tab', 'data-tab': id, 'aria-controls': 'yr-board', onclick: () => { tab = id; drawBoard(); } }, label);
    const advisors = ADVISOR_FOR[d.key] || [];
    pop.setAttribute('aria-labelledby', 'yr-title');
    mount(pop,
      h('div.yr-head',
        h('span.yr-ic', { html: d.glyph }),
        h('div.yr-titles', h('div.yr-kind', 'Empire report · AD 117'), h('h2#yr-title', d.name)),
        h('button.iconbtn.yr-close', { type: 'button', 'aria-label': 'Close report (Esc)', title: 'Close (Esc)', onclick: () => close() }, '×')),
      h('div.yr-switch', { role: 'group', 'aria-label': 'Other Empire totals' }, ...defs.map(x => h('button', {
        type: 'button', title: `${x.name}: ${x.text}${x.unit ? ' ' + x.unit : ''}`, 'aria-label': `${x.name} report`, 'aria-current': x.key === d.key ? 'true' : null,
        style: `--yc:${x.color}`, html: x.glyph, onclick: () => open(x.key, anchorFor(x.key)),
      }))),
      h('div.yr-total', h('b', d.text, d.unit ? h('small', ' ' + d.unit) : null), d.context?.length ? h('ul.yr-ctx', ...d.context.map(c => h('li', typeof c === 'function' ? c() : c))) : null),
      h('p.yr-def', d.definition),
      h('div.yr-src', badge(d.status, { sources: d.sources }), ' ', d.sources?.length ? sourceLinks(d.sources) : null),
      d.caveat ? h('p.yr-cav', d.caveat) : null,
      modes.length ? h('section.yr-sec', h('h3', 'Leaderboards'),
        h('div.yr-controls',
          hasCity ? h('div.yr-tabs', { role: 'tablist', 'aria-label': 'Areas' }, tabBtn('prov', 'Provinces'), tabBtn('city', 'Cities')) : h('span.yr-dim', 'By province'),
          modes.length > 1 ? h('div.yr-modes', { role: 'group', 'aria-label': 'Ranking' }, ...modes.map(x => h('button', { type: 'button', 'data-mode': x.id, onclick: () => { mode = x.id; drawBoard(); } }, x.label))) : null),
        hint, boardBox) : null,
      (d.lens || d.panel || advisors.length) ? h('div.yr-foot',
        d.lens ? h('button.btn.yr-btn', { type: 'button', onclick: () => { close(false); RC.setLens(d.lens); } }, h('span', { html: I.map }), `Map lens: ${tx(lens(d.lens), 'name') || d.name}`) : null,
        d.panel ? h('button.btn.yr-btn', { type: 'button', onclick: () => { close(false); RC.openPanel(d.panel); } }, h('span', { html: I.more }), `Open ${d.panelLabel}`) : null,
        ...advisors.map(([id, label]) => h('button.btn.yr-btn', { type: 'button', onclick: () => { close(false); RC.openPanel('advisors', { advisor: id }); } }, h('span', { html: I.pop }), `Advisor: ${label}`))) : null,
    );
    if (modes.length) drawBoard();
  }

  const anchorFor = key => { const b = statBtns.find(x => x.dataset.report === key); return b && !b.hidden ? b : more; };
  function open(key, btn = anchorFor(key)) {
    if (!byKey.has(key)) return;
    if (btn.hidden) btn = more;
    if (!current || current.key !== key) { mode = 'abs'; tab = 'prov'; }
    current = { key, btn };
    syncOpen();
    render();
    pop.hidden = false; pop.scrollTop = 0;
    position();
    reveal(btn);
  }
  function close(refocus = true) {
    if (!current) return;
    const b = current.btn; current = null;
    pop.hidden = true;
    syncOpen();
    if (refocus) b.focus?.();
  }
  bar.addEventListener('click', e => {
    const m = e.target.closest('[data-more]');
    if (m) { const first = hiddenStats()[0]; if (current?.btn === more) close(); else if (first) open(first.dataset.report, more); return; }
    const b = e.target.closest('[data-report]'); if (!b) return;
    if (current?.key === b.dataset.report) close(); else open(b.dataset.report, b);
  });
  document.addEventListener('pointerdown', e => { if (current && !pop.contains(e.target) && !bar.contains(e.target)) close(false); });
  // Esc closes the report before anything else (capture: runs before app.js's Esc chain)
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && current) { e.stopPropagation(); e.preventDefault(); close(); } }, true);
  addEventListener('resize', () => { if (current) position(); });
  topbar.addEventListener('scroll', () => { if (current) position(); }, { passive: true });
  RC.on('panel:open', () => { if (current) close(false); });

  RC.topbar = {
    open: key => open(key), fit,
    close, isOpen: () => !!current, stats: () => defs.map(d => ({ key: d.key, name: d.name, value: d.value, text: d.text, status: d.status, sources: d.sources })),
  };
  fit();
}

// The bar scrolls sideways on phones: mark which ends have more to show (.more-l / .more-r) so CSS can fade them.
function watchBarOverflow(bar) {
  if (!bar || bar.dataset.overflowWatch) return;
  bar.dataset.overflowWatch = '1';
  let raf = 0;
  const update = () => {
    raf = 0;
    const max = bar.scrollWidth - bar.clientWidth;
    bar.classList.toggle('more-l', max > 1 && bar.scrollLeft > 1);
    bar.classList.toggle('more-r', max > 1 && bar.scrollLeft < max - 1);
  };
  const queue = () => { if (!raf) raf = requestAnimationFrame(update); };
  bar.addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(queue); ro.observe(bar); for (const c of bar.children) ro.observe(c); }
  if (typeof MutationObserver === 'function') new MutationObserver(queue).observe(bar, { childList: true, subtree: true });
  queue();
}
