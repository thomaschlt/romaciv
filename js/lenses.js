// ROMACIV — Lenses module: left panel "lenses" (27 grouped layers) + legend on the map (#map-legend).
// Contract: web/js/API.md; data: web/data/lenses.json (README § lenses.json).
// Styles: css/lenses.css (prefix .lens-).
//
// Features:
//  - grouped list (Civ yields, Population, Economy, Army, Religion & culture, Environment, Knowledge),
//    search, "No lens" button;
//  - expandable details: description, status, sources (links), caveat, formula, Empire stats (min, p99, max),
//    legend (gradient / categories / 0–8 scale);
//  - floating legend on the map, with a marker for the hovered hex's value;
//  - keyboard shortcuts 1–9 (press again = clear the lens).

/** Displayed groups (in order). Unknown lenses fall into "Other". */
const GROUPS = [
  { key: 'yields', label: 'Civ yields', lenses: ['food', 'production', 'gold', 'culture', 'faith', 'science'] },
  { key: 'people', label: 'Population', lenses: ['pop', 'popd', 'cropland'] },
  { key: 'economy', label: 'Economy', lenses: ['roads', 'orbis', 'ports', 'wrecks', 'hoards', 'mines', 'aqueducts'] },
  { key: 'army', label: 'Army', lenses: ['legions', 'forts'] },
  { key: 'religion', label: 'Religion & culture', lenses: ['cults', 'christianization', 'inscriptions'] },
  { key: 'environment', label: 'Environment', lenses: ['relief', 'elevation', 'climate', 'disasters'] },
  { key: 'knowledge', label: 'Knowledge', lenses: ['people', 'arch_uncertainty'] },
];

/** Raccourcis clavier 1–9. */
const SHORTCUTS = ['food', 'production', 'gold', 'culture', 'faith', 'science', 'pop', 'orbis', 'christianization'];

const YIELD_KEYS = new Set(['food', 'production', 'gold', 'culture', 'faith', 'science']);

/** @param {any} RC global object (window.RC) */
export function init(RC) {
  const U = RC.util;
  const { h, mount, badge, caveat, sourceLinks, fmtNum, fmtValue, legendSpec, scaleT, esc } = U;
  const D = RC.data;
  const lenses = D.lenses?.lenses || [];
  const byKey = D.lensByKey || new Map(lenses.map(l => [l.key, l]));
  const dicts = D.hexes?.dicts || {};

  // effective groups (filtered to the lenses present) + "Other"
  // 'days_from_rome' (city hexes only) is merged into 'orbis' (every hex): one "Days from Rome (ORBIS)" lens
  const placed = new Set(byKey.has('orbis') ? ['days_from_rome'] : []);
  const groups = GROUPS.map(g => {
    const ls = g.lenses.map(k => byKey.get(k)).filter(Boolean);
    ls.forEach(l => placed.add(l.key));
    return { ...g, items: ls };
  }).filter(g => g.items.length);
  const others = lenses.filter(l => !placed.has(l.key));
  if (others.length) groups.push({ key: 'other', label: 'Other', items: others });

  const NAME_OVERRIDE = { orbis: 'Days from Rome (ORBIS)' };
  const lname = L => NAME_OVERRIDE[L.key] || U.tx(L, 'name') || L.key;
  const ldesc = L => U.tx(L, 'description');
  const lcav = L => U.tx(L, 'caveat');
  const shortcutOf = new Map(SHORTCUTS.filter(k => byKey.has(k)).map((k, i) => [k, i + 1]));

  /* ---------------------------------------------------------------- */
  /* Utilitaires                                                       */
  /* ---------------------------------------------------------------- */
  const isOrdinal = L => L.color_scale?.type === 'ordinal';
  const isCategorical = L => L.color_scale?.type === 'categorical';

  /** Actual value of a hex for a lens (null = no data). */
  function hexValue(L, i) {
    const col = D.hexes?.cols?.[L.column];
    if (!col || i < 0 || i >= col.length) return null;
    const raw = col[i];
    if (raw === null || raw === undefined) return null;
    return raw / (L.scale_divisor || D.hexes.scales?.[L.column] || 1);
  }

  /** Label for a value (category, ordinal label, or number + unit). */
  function valueLabel(L, v) {
    if (v === null || v === undefined) return U.tx(L, 'null_label') || 'no data';
    const cs = L.color_scale || {};
    if (cs.type === 'categorical') {
      const e = dicts[cs.dict]?.[v];
      return e ? (typeof e === 'object' ? `${e.code} — ${e.label_en || e.label_fr}` : String(e)) : String(v);
    }
    if (cs.labels?.[v]) return cs.labels[v];
    if (YIELD_KEYS.has(L.key) || L.unit === 'score 0–8') return `${fmtNum(v, 0)} / 8`;
    return fmtValue(v, L.unit);
  }

  /** Mini preview of the scale (small bar). */
  function swatch(L) {
    const cs = L.color_scale || {};
    let bg;
    if (cs.type === 'categorical') {
      const cols = Object.values(cs.colors || {}).slice(0, 8);
      bg = `linear-gradient(90deg, ${cols.map((c, i) => `${c} ${(i / cols.length * 100).toFixed(0)}% ${((i + 1) / cols.length * 100).toFixed(0)}%`).join(', ')})`;
    } else {
      const cols = (cs.colors || []).filter(c => !/^#?0{6}00$/i.test(c));
      bg = cols.length > 1 ? `linear-gradient(90deg, ${cols.join(', ')})` : (cols[0] || 'transparent');
    }
    return h('span.lens-swatch', { style: { background: bg }, 'aria-hidden': 'true' });
  }

  /**
   * Legend of a lens (element). opts.compact = short version for the map.
   * Value marker: .lens-marker element (sequential) or .is-current (categories), updated by setMarker.
   */
  function legendEl(L, { compact = false } = {}) {
    const spec = legendSpec(L, dicts);
    const st = L.stats_empire || {};
    const wrap = h('div.lens-legend', { dataset: { lens: L.key, type: spec.type } });
    if (spec.type === 'sequential') {
      const bar = h('div.lens-grad', { style: { background: spec.gradient } }, h('span.lens-marker', { hidden: true }));
      const ticks = h('div.lens-ticks');
      for (const t of spec.ticks) ticks.append(h('span.lens-tick', { style: { left: `${(t.t * 100).toFixed(2)}%` } }, t.label));
      wrap.append(bar, ticks);
      const notes = [];
      if (spec.transform === 'log') notes.push('log scale');
      if (spec.transform === 'quantile') notes.push('deciles: each colour step holds 10 % of the Empire’s hexes');
      const top = L.color_scale.domain?.[1];
      if (st.p99 !== undefined && st.p99 !== null && top !== undefined && Math.abs(st.p99 - top) < 1e-9 && !(st.max !== undefined && st.max <= top)) notes.push(`saturates at p99 (${fmtValue(top, L.unit)})`);
      else if (top !== undefined && st.max !== undefined && st.max > top) notes.push(`capped at ${fmtValue(top, L.unit)} (max ${fmtValue(st.max, L.unit)})`);
      else if (top !== undefined) notes.push(`up to ${fmtValue(top, L.unit)}`);
      if (spec.zeroEmpty) notes.push('0 = gray background');
      else if (st.n_nonnull && st.n_nonnull - (st.n_nonzero || 0) > 0.2 * st.n_nonnull) notes.push('0 = faded pale tint');
      wrap.append(h('div.lens-legend__note', notes.join(' · ')));
    } else {
      const grid = h(`div.lens-cats${isCategorical(L) ? '.lens-cats--cat' : ''}${YIELD_KEYS.has(L.key) ? '.lens-cats--yield' : ''}`);
      for (const it of spec.items) {
        const lab = isCategorical(L) ? it.code : it.label;
        const tip = isCategorical(L) ? it.label : (YIELD_KEYS.has(L.key) ? `${it.label} / 8` : it.label);
        grid.append(h('span.lens-cat', { dataset: { v: String(it.value) }, 'data-tip': tip },
          h('i', { style: { background: it.color } }), h('span', lab)));
      }
      wrap.append(grid);
      if (YIELD_KEYS.has(L.key)) wrap.append(h('div.lens-legend__note', 'Score 0–8 (0 = gray background) · rules under "?"'));
      else if (L.key === 'christianization') wrap.append(h('div.lens-legend__note', 'First Christian attestation (terminus ante quem, AD)'));
      else if (isCategorical(L) && L.color_scale.color_source) wrap.append(h('div.lens-legend__note', `Colors: ${L.color_scale.color_source}`));
    }
    if (L.reliability_column) {
      wrap.append(h('div.lens-legend__hatch', h('span.lens-hatch', { 'aria-hidden': 'true' }),
        `Hatching: nearest ORBIS site more than ${fmtNum(L.reliable_if_lte, 0)} km away (unreliable value)`));
    }
    if (!compact) wrap.append(h('div.lens-legend__null', h('span.lens-nullsw', { 'aria-hidden': 'true' }), `Uncolored: ${U.tx(L, 'null_label') || 'no data'}`));
    return wrap;
  }

  /** Statistiques Empire (zones 0–1). */
  function statsEl(L) {
    const st = L.stats_empire;
    if (!st) return null;
    const fmt = v => isCategorical(L) ? null : valueLabel(L, v);
    const dl = h('dl.kv.lens-stats');
    const add = (k, v, tip) => { if (v !== null && v !== undefined) dl.append(h('dt', { 'data-tip': tip || null }, k), h('dd', v)); };
    if (!isCategorical(L)) {
      add('Min', fmt(st.min));
      add('p99', fmt(st.p99), '99% of the Empire’s hexes have a value at or below this (top of the color scale).');
      add('Max', fmt(st.max));
    }
    add('Hexes', `${fmtNum(st.n_nonnull, 0)} with data · ${fmtNum(st.n_nonzero, 0)} non-zero`);
    return h('div.lens-statsbox',
      dl,
      h('div.lens-stats__foot.xsmall.muted', 'Empire statistics (zones 0–1) ', badge(L.status, { sources: L.sources, full: false })));
  }

  /** Detailed lens card. */
  function detailEl(L) {
    const R = D.rules?.lenses || {};
    const ruleDoc = R[L.key] ?? (L.color_scale?.dict && R[L.color_scale.dict]) ?? null;
    const ruleEls = [];
    if (typeof ruleDoc === 'string') ruleEls.push(h('p.lens-rule', h('b', 'Rule: '), ruleDoc));
    else if (ruleDoc && typeof ruleDoc === 'object') {
      if (ruleDoc.reading) ruleEls.push(h('p.lens-rule', h('b', 'Reading: '), ruleDoc.reading));
      if (ruleDoc.idx_log) ruleEls.push(h('p.lens-rule', h('b', 'idx_log: '), ruleDoc.idx_log));
      if (ruleDoc.scope) ruleEls.push(h('p.lens-rule', h('b', 'Scope: '), ruleDoc.scope));
      if (ruleDoc.formula && !L.formula) ruleEls.push(h('div.lens-formula', h('span.xsmall.muted', 'Formula: '), h('code', ruleDoc.formula)));
    }
    return h('div.lens-detail',
      h('p.lens-desc', ldesc(L)),
      h('div.lens-meta',
        badge(L.status, { sources: L.sources }),
        h('span.chip', { 'data-tip': 'Unit of the displayed value' }, L.unit || '—'),
        shortcutOf.has(L.key) ? h('span.chip', { 'data-tip': 'Keyboard shortcut' }, `Key ${shortcutOf.get(L.key)}`) : null),
      lcav(L) ? caveat(lcav(L)) : null,
      L.formula ? h('div.lens-formula', h('span.xsmall.muted', 'Formula: '), h('code', L.formula)) : null,
      ruleEls,
      legendEl(L),
      statsEl(L),
      h('div.lens-sources', h('span.xsmall.muted', 'Sources: '), sourceLinks(L.sources)),
    );
  }

  /* ---------------------------------------------------------------- */
  /* Panneau gauche                                                    */
  /* ---------------------------------------------------------------- */
  let bodyEl = null;
  let query = '';
  const expanded = new Set();

  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const matches = L => !query || norm(`${lname(L)} ${ldesc(L)} ${L.key} ${L.unit}`).includes(norm(query));

  function renderList(listEl) {
    const active = RC.state.lens;
    const frag = document.createDocumentFragment();
    let shown = 0;
    for (const g of groups) {
      const items = g.items.filter(matches);
      if (!items.length) continue;
      const sec = h('section.lens-group', h('h3.section__title.lens-group__title', g.label));
      const ul = h('ul.lens-list');
      for (const L of items) {
        shown++;
        const isActive = active === L.key;
        const open = isActive || expanded.has(L.key);
        const sc = shortcutOf.get(L.key);
        const row = h('li.lens-item', { class: [isActive ? 'is-active' : '', open ? 'is-open' : ''].join(' '), dataset: { key: L.key } },
          h('div.lens-row',
            h('button.lens-pick', {
              type: 'button', 'aria-pressed': String(isActive),
              title: isActive ? 'Clear this lens' : 'Show this lens on the map',
              onclick: () => RC.setLens(isActive ? null : L.key),
            },
              sc ? h('kbd.lens-kbd', String(sc)) : h('span.lens-kbd.lens-kbd--none', { 'aria-hidden': 'true' }),
              h('span.lens-name', lname(L)),
              swatch(L)),
            badge(L.status, { sources: L.sources, full: false }),
            h('button.lens-more', {
              type: 'button', 'aria-expanded': String(open), 'aria-label': open ? 'Hide details' : 'Show details',
              title: open ? 'Hide details' : 'Description, sources, legend',
              onclick: () => {
                if (isActive) return; // the active lens's details stay open
                expanded.has(L.key) ? expanded.delete(L.key) : expanded.add(L.key);
                update();
              },
            }, open ? '−' : 'i')),
          open ? detailEl(L) : null);
        ul.append(row);
      }
      sec.append(ul);
      frag.append(sec);
    }
    if (!shown) frag.append(h('p.placeholder', 'No lens matches your search.'));
    listEl.replaceChildren(frag);
  }

  function render(el) {
    bodyEl = el;
    const active = RC.state.lens;
    const search = h('input.input.lens-search', {
      type: 'search', placeholder: 'Search lenses…', 'aria-label': 'Search lenses', value: query,
      oninput: e => { query = e.target.value; renderList(listEl); },
    });
    const none = h('button.btn.btn--small.lens-none', {
      type: 'button', 'aria-pressed': String(!active),
      title: 'Terrain view, no lens',
      onclick: () => RC.setLens(null),
    }, 'No lens');
    const listEl = h('div.lens-groups');
    const hexCaveats = (D.hexes?.caveats_fr || []).map(t => h('li', U.userCaveat(t)));
    mount(el,
      h('div.lens-top', search, none),
      h('p.xsmall.muted.lens-help', 'Click a lens to color the map, or press ',
        h('kbd.lens-kbd', '1'), '–', h('kbd.lens-kbd', '9'), '. The A / I / M badges show the status (attested, inferred, modeled); click one to open its source.'),
      listEl,
      RC.research?.overlayControls() || null,
      RC.features?.controls?.() || null,
      hexCaveats.length ? h('details.lens-caveats',
        h('summary.xsmall', 'General map caveats'),
        h('ul.xsmall.muted', hexCaveats)) : null,
    );
    renderList(listEl);
    // scroll to the active lens
    if (active) requestAnimationFrame(() => el.querySelector('.lens-item.is-active')?.scrollIntoView({ block: 'nearest' }));
  }

  /** In-place update (keeps scroll position and search). */
  function update() {
    if (!bodyEl || !bodyEl.isConnected || !RC.isOpen('lenses')) return;
    const st = bodyEl.scrollTop;
    const listEl = bodyEl.querySelector('.lens-groups');
    const none = bodyEl.querySelector('.lens-none');
    if (!listEl) return render(bodyEl);
    renderList(listEl);
    none?.setAttribute('aria-pressed', String(!RC.state.lens));
    bodyEl.scrollTop = st;
  }

  RC.registerPanel('lenses', {
    title: 'Lenses',
    side: 'left',
    render,
    onClose() { bodyEl = null; },
  });

  /* ---------------------------------------------------------------- */
  /* Floating legend (#map-legend)                                     */
  /* ---------------------------------------------------------------- */
  const legendHost = document.getElementById('map-legend');
  const HINT = matchMedia('(hover: none)').matches ? 'Tap a hex to read its value.' : 'Hover over a hex to read its value.';
  let legendCollapsed = false;
  try { legendCollapsed = localStorage.getItem('romaciv.legendCollapsed') === '1'; } catch { /* storage unavailable */ }

  function renderLegend() {
    if (!legendHost) return;
    const L = RC.state.lens ? byKey.get(RC.state.lens) : null;
    if (!L) { legendHost.hidden = true; legendHost.replaceChildren(); legendHost.classList.remove('lens-maplegend'); return; }
    legendHost.hidden = false;
    legendHost.classList.add('lens-maplegend');
    legendHost.classList.toggle('is-collapsed', legendCollapsed);
    const toggle = h('button.lens-ml__btn', {
      type: 'button', 'aria-expanded': String(!legendCollapsed),
      title: legendCollapsed ? 'Expand legend' : 'Collapse legend',
      onclick: () => {
        legendCollapsed = !legendCollapsed;
        try { localStorage.setItem('romaciv.legendCollapsed', legendCollapsed ? '1' : '0'); } catch { /* ignored */ }
        renderLegend();
      },
    }, legendCollapsed ? '▴' : '▾');
    const close = h('button.lens-ml__btn', { type: 'button', title: 'Clear lens', 'aria-label': 'Clear lens', onclick: () => RC.setLens(null) }, '×');
    const head = h('div.lens-ml__head',
      h('span.lens-ml__title', { 'data-tip': ldesc(L) }, lname(L)),
      badge(L.status, { sources: L.sources, full: false }),
      h('span.lens-ml__unit', L.unit ? `(${L.unit})` : ''),
      toggle, close);
    if (legendCollapsed) { mount(legendHost, head); return; }
    const readout = h('div.lens-ml__readout', { 'aria-live': 'polite' }, h('span.muted', HINT));
    mount(legendHost,
      head,
      legendEl(L, { compact: true }),
      readout,
      lcav(L) ? h('div.lens-ml__caveat', { 'data-tip': lcav(L) }, '! ', lcav(L)) : null,
      h('div.lens-ml__foot',
        h('span.xsmall.muted', 'Sources: '), sourceLinks(L.sources),
        ' · ',
        h('a.xsmall', { href: '#', onclick: e => { e.preventDefault(); RC.openPanel('lenses'); } }, 'all lenses')),
    );
    setMarker(RC.state.hoverHex?.i ?? -1);
  }

  /** Marker for the hovered hex's value in the legend. */
  function setMarker(i) {
    if (!legendHost || legendHost.hidden || legendCollapsed) return;
    const L = RC.state.lens ? byKey.get(RC.state.lens) : null;
    if (!L) return;
    const v = i >= 0 ? hexValue(L, i) : null;
    const marker = legendHost.querySelector('.lens-marker');
    const readout = legendHost.querySelector('.lens-ml__readout');
    legendHost.querySelectorAll('.lens-cat.is-current').forEach(e => e.classList.remove('is-current'));
    if (marker) {
      const ok = v !== null && !(L.color_scale.zero_is_empty && v === 0);
      marker.hidden = !ok;
      if (ok) marker.style.left = `${(scaleT(L, v) * 100).toFixed(2)}%`;
    } else if (v !== null) {
      const vv = isCategorical(L) ? v : Math.round(v);
      legendHost.querySelector(`.lens-cat[data-v="${vv}"]`)?.classList.add('is-current');
    }
    if (readout) {
      if (i < 0) readout.innerHTML = `<span class="muted">${HINT}</span>`;
      else {
        const zone = D.hexes?.cols?.zone?.[i];
        readout.innerHTML = `<span class="muted">Hex:</span> <b>${esc(valueLabel(L, v))}</b>` +
          (zone >= 2 ? ' <span class="lens-ml__out" title="Hex outside the Empire: not a Roman value">outside the Empire</span>' : '');
      }
    }
  }

  RC.on('lens:change', () => { renderLegend(); update(); });
  RC.on('hex:hover', p => setMarker(p ? p.i : -1));
  // touch screens: no hover, the value shows when a hex is tapped
  RC.on('hex:select', p => { if (p) setMarker(p.i); });
  renderLegend();

  /* ---------------------------------------------------------------- */
  /* Raccourcis 1–9                                                    */
  /* ---------------------------------------------------------------- */
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (!/^[1-9]$/.test(e.key)) return;
    const key = SHORTCUTS[+e.key - 1];
    if (!key || !byKey.has(key)) return;
    e.preventDefault();
    RC.setLens(RC.state.lens === key ? null : key);
  });

  /* ---------------------------------------------------------------- */
  /* Lens dock: story overlays next to the lens shortcuts (bottom bar) */
  /* ---------------------------------------------------------------- */
  // Toggles of the research overlays (research.js setOverlay / 'overlay:set'); keys shared with WP3.
  const DOCK = [
    { key: 'stories', label: 'Stories', tip: 'Places the ancient sources talk about (seals)', icon: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 5.6 11.3 8.4 14.3 8.7 12 10.7 12.7 13.7 10 12.1 7.3 13.7 8 10.7 5.7 8.7 8.7 8.4z" fill="currentColor"/></svg>' },
    { key: 'headline', label: 'AD 117', tip: 'Events of AD 114–117: Trajan’s Parthian war, the Jewish revolt, the year of Hadrian’s accession', icon: '<svg viewBox="0 0 20 20"><rect x="3" y="4" width="14" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 8h14M7 2.5v3M13 2.5v3" stroke="currentColor" stroke-width="1.5"/><text x="10" y="15" text-anchor="middle" font-size="6" font-weight="700" fill="currentColor">117</text></svg>' },
    { key: 'battles', label: 'Battles', tip: 'Battles and sieges, 100 BC – AD 117 (Wikidata / Wikipedia)', icon: '<svg viewBox="0 0 20 20"><path d="M4 3l9 9M16 3l-9 9M3.5 13.5l3 3M16.5 13.5l-3 3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' },
    { key: 'polities', label: 'Peoples', tip: 'Neighbouring states and peoples beyond the frontier (Cliopatria, Pleiades)', icon: '<svg viewBox="0 0 20 20"><circle cx="7" cy="7" r="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="14" cy="8" r="2.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M2.5 16c.6-3 2.4-4.3 4.5-4.3s3.9 1.3 4.5 4.3M12 12.4c.6-.4 1.3-.6 2-.6 1.9 0 3.3 1.2 3.8 3.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>' },
    { key: 'ostia', label: 'Ostia', tip: 'Ostia–Portus trade links (Piazzale delle Corporazioni; Pliny NH 19.1)', icon: '<svg viewBox="0 0 24 24"><path d="M3 15c3 2.5 7 2.5 9 0s6-2.5 9 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M5 12V9.5h4V7l4 2.5v2.5M13 12V5.5l5 4V12" fill="currentColor" fill-opacity=".85"/><path d="M4 12h16" stroke="currentColor" stroke-width="1.7"/></svg>' },
  ];
  const ovState = () => { try { return RC.research?.overlays?.() || {}; } catch { return {}; } };
  function setOv(k, on) {
    try { RC.research?.setOverlay?.(k, on); } catch (e) { console.warn('[lenses] overlay', k, e); }
    RC.emit('overlay:set', { key: k, on });
    syncDock();
  }
  const dockBtns = [];
  function syncDock() {
    const st = ovState();
    for (const b of dockBtns) b.setAttribute('aria-pressed', String(!!st[b.dataset.ov]));
  }
  function mountDock() {
    const bar = document.querySelector('.lbar'); if (!bar || bar.querySelector('.lens-dock')) return;
    bar.querySelectorAll('.rs-trade').forEach(b => b.remove()); // the Ostia toggle lives in the dock now
    const st = ovState();
    const wrap = h('span.lens-dock', { role: 'group', 'aria-label': 'Story overlays' }, h('span.lens-dock__sep', { 'aria-hidden': 'true' }));
    for (const d of DOCK) {
      const b = h('button.lbar__b.lens-dock__b', { type: 'button', 'data-tip': `${d.label}\n${d.tip}`, 'aria-label': d.label, 'aria-pressed': String(!!st[d.key]), dataset: { ov: d.key, rsOv: d.key },
        onclick: () => setOv(d.key, !ovState()[d.key]), html: `<span class="lbar__i">${d.icon}</span><span class="lbar__l">${esc(d.label)}</span>` });
      dockBtns.push(b); wrap.append(b);
    }
    bar.append(wrap);
  }
  RC.once('app:ready', () => { mountDock(); setTimeout(() => { mountDock(); document.querySelectorAll('.lbar .rs-trade').forEach(b => b.remove()); syncDock(); }, 300); });
  RC.on('overlay:changed', syncDock);
  RC.on('research:loaded', syncDock);
}
