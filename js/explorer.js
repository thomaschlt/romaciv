import { canonicalProvince } from './search.js';
// ROMACIV — Explorer module: any numeric column of the 1,408 cities as a table + scatter plot,
// linked to the map (inspired by the "usaciv" Explorer). Wide right panel "explorer".
// Data: web/data/explorer.json (columnar, column dictionary). Contract: web/js/API.md.
//
// Fonctions :
//  - X / Y column choice (grouped pickers with search; description, source, status shown);
//  - linear / log scales (symlog: sign(v)·log10(1+|v|), keeps zeros);
//  - canvas scatter plot: hover = tooltip, click = City View, drag = rectangle selection;
//  - Spearman ρ (average ranks for ties), optional trend line (least squares in display space);
//  - sortable / filterable table (search, province, active in 117, selection only), virtualized;
//  - selection (rectangle or rows) → RC.emit('highlight:cities', ids);
//  - "Circles on map": circles proportional to the column (local overlay map.addOverlay) + legend;
//  - CSV export of the view (Blob, client side).

const DATA = 'explorer';
const OVERLAY_ID = 'explorer-circles';

/* ------------------------------------------------------------------ */
/* Column display metadata                                             */
/* ------------------------------------------------------------------ */

/** Short English labels (the full description comes from explorer.json → dictionary). */
const LABELS = {
  lon: 'Longitude', lat: 'Latitude',
  active_117: 'Active in 117 (0/1)', in_empire_117: 'In the Empire in 117 (0/1)',
  pop_est: 'Estimated population', civ_size: 'Civ size (1–30)', districts_n: 'Districts',
  citizens_n_mentions: 'Mentions of statuses and trades', great_people_n: 'Great people (≤ 5)',
  people_born_n: 'People born in the city', hanson: 'City in the Hanson database (0/1)',
  coord_approx: 'Approximate position (0/1)', hex_in_grid: 'Hex in the grid (0/1)',
  hex_land_frac: 'Land share of the hex', in_empire_117_dist_km: 'Distance to the Empire of 117',
  pleiades_id: 'Pleiades ID', pleiades_offset_km: 'Hanson–Pleiades offset',
  wikidata_sitelinks: 'Wikidata fame (sitelinks)', unesco_whs: 'UNESCO World Heritage (0/1)',
  province_dare_dist_km: 'Distance to province polygon', start_year: 'Urban site start',
  end_year: 'Urban site end', wikidata_inception_year: 'Founded (Wikidata)',
  wikidata_inception_precision: 'Founding date precision (Wikidata)', area_ha: 'Inhabited area',
  monuments_n: 'Monuments', spectacle_max_capacity: 'Largest entertainment venue',
  inscriptions_n: 'Latin inscriptions', inscriptions_117_n: 'Inscriptions datable around 117',
  inscriptions_christian_n: 'Christian inscriptions', occupations_mentions_n: 'Trade mentions',
  cult_sites_n: 'Cult sites', cult_sites_active_117_n: 'Cult sites active in 117',
  christian_first_year: 'Earliest Christian attestation', christian_earliest_claim_year: 'Earliest Christian claim',
  forts_10km_n: 'Forts within 10 km', port_dist_km: 'Distance to port', ports_5km_n: 'Ports within 5 km',
  mines_30km_n: 'Mines within 30 km', quarries_30km_n: 'Quarries within 30 km', saltworks_30km_n: 'Saltworks within 30 km',
  shipwrecks_30km_n: 'Shipwrecks within 30 km', shipwrecks_30km_117_n: 'Shipwrecks datable around 117 (≤ 30 km)',
  hoards_10km_n: 'Coin hoards within 10 km', hoards_10km_near117_n: 'Hoards closed c. 98–138',
  hoards_10km_coins: 'Coins in these hoards', production_30km_n: 'Workshops within 30 km',
  orbis_days_from_rome: 'Days from Rome (ORBIS)', orbis_dist_km: 'Distance to ORBIS node',
  disasters_50km_n: 'Disasters within 50 km', advisor_quotes_n: 'Advisor quotations',
  hex_food: 'Hex: Food', hex_production: 'Hex: Production', hex_gold: 'Hex: Gold',
  hex_culture: 'Hex: Culture', hex_faith: 'Hex: Faith', hex_science: 'Hex: Science',
  hex_yield_total: 'Hex: total yields', hex_arch_uncertainty: 'Hex: archaeological uncertainty',
};
/** Units (the dictionary gives almost none). */
const UNITS = {
  lon: '°', lat: '°', pop_est: 'inhab.', area_ha: 'ha', spectacle_max_capacity: 'seats', orbis_days_from_rome: 'days',
  in_empire_117_dist_km: 'km', pleiades_offset_km: 'km', province_dare_dist_km: 'km', port_dist_km: 'km', orbis_dist_km: 'km',
  hex_land_frac: 'fraction', hex_arch_uncertainty: '0–100', hex_yield_total: '0–48',
  hex_food: '0–8', hex_production: '0–8', hex_gold: '0–8', hex_culture: '0–8', hex_faith: '0–8', hex_science: '0–8',
};
const YEAR_COLS = new Set(['start_year', 'end_year', 'wikidata_inception_year', 'christian_first_year', 'christian_earliest_claim_year']);
const ID_COLS = new Set(['pleiades_id']); // numeric but identifiers: excluded from the axes

const GROUPS = [
  ['Population and size', ['pop_est', 'civ_size', 'area_ha', 'districts_n', 'citizens_n_mentions', 'great_people_n', 'people_born_n']],
  ['Monuments and fame', ['monuments_n', 'spectacle_max_capacity', 'wikidata_sitelinks', 'unesco_whs', 'advisor_quotes_n']],
  ['Epigraphy', ['inscriptions_n', 'inscriptions_117_n', 'inscriptions_christian_n', 'occupations_mentions_n']],
  ['Religion', ['cult_sites_n', 'cult_sites_active_117_n', 'christian_first_year', 'christian_earliest_claim_year']],
  ['Army', ['forts_10km_n']],
  ['Economy and trade', ['mines_30km_n', 'quarries_30km_n', 'saltworks_30km_n', 'production_30km_n', 'shipwrecks_30km_n', 'shipwrecks_30km_117_n', 'hoards_10km_n', 'hoards_10km_near117_n', 'hoards_10km_coins', 'ports_5km_n', 'port_dist_km']],
  ['Network (ORBIS)', ['orbis_days_from_rome', 'orbis_dist_km']],
  ['Hazards', ['disasters_50km_n']],
  ['Hex yields', ['hex_food', 'hex_production', 'hex_gold', 'hex_culture', 'hex_faith', 'hex_science', 'hex_yield_total', 'hex_arch_uncertainty']],
  ['Chronology', ['start_year', 'end_year', 'wikidata_inception_year', 'wikidata_inception_precision']],
  ['Geography and quality control', ['lon', 'lat', 'hex_land_frac', 'in_empire_117_dist_km', 'province_dare_dist_km', 'pleiades_offset_km', 'active_117', 'in_empire_117', 'hanson', 'coord_approx', 'hex_in_grid']],
];

/** Dictionary sources that are not sources.json ids → real ids (or [] = internal pipeline calculation). */
const SOURCE_ALIASES = {
  civ_cities: [], cities_master: [], build: [], export_web: [],
  mines: ['oxrep_mines', 'darmc_mines', 'oxrep_quarries'],
  shipwrecks: ['oxrep_shipwrecks', 'darmc_shipwrecks'],
  production_sites: ['epnet_rod', 'figlinae_hispanae', 'samian_research'],
  hex_economy: [],
};
const HEX_LENS = { hex_food: 'food', hex_production: 'production', hex_gold: 'gold', hex_culture: 'culture', hex_faith: 'faith', hex_science: 'science', hex_arch_uncertainty: 'arch_uncertainty' };

const DEFAULTS = { x: 'pop_est', y: 'monuments_n', lx: 1, ly: 1 };
const DEFAULT_EXTRA = ['civ_size', 'pop_est', 'monuments_n', 'inscriptions_n', 'orbis_days_from_rome'];
const ROW_H = 28;

/* ------------------------------------------------------------------ */
/* Module state (persists across panel openings)                       */
/* ------------------------------------------------------------------ */
const S = {
  x: DEFAULTS.x, y: DEFAULTS.y, lx: true, ly: true, trend: false,
  search: '', province: '', active: 'all', onlySel: false,
  sortKey: 'pop_est', sortDir: -1,
  extra: DEFAULT_EXTRA.slice(),
  selected: new Set(),
  hover: null,            // index of the hovered row
  circles: null,          // {col, log, ids:Set} active map overlay
};

let RC, U, D;            // RC, RC.util, prepared explorer data
let V = null;            // current view (DOM elements + cleanup) or null when the panel is closed
let renderSeq = 0;       // jeton anti-course (rendus async successifs)

/* ------------------------------------------------------------------ */
/* Init                                                                */
/* ------------------------------------------------------------------ */
/** @param {any} rc global object (window.RC) */
export function init(rc) {
  RC = rc; U = rc.util;
  RC.registerPanel('explorer', {
    title: 'Explorer — cities of the Empire',
    side: 'right',
    wide: true,
    bodyClass: 'panel__body--flush ex-body',
    render: (el, payload) => render(el, payload),
    onClose: () => { renderSeq++; teardown(); },
  });
  RC.on('city:select', id => { if (V) { V.drawScatter(); V.renderRows(); if (id) V.scrollToId(id); } });
}

/* ------------------------------------------------------------------ */
/* Data preparation                                                    */
/* ------------------------------------------------------------------ */
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function prepare(json) {
  const cols = json.cols, n = json.n ?? cols[json.key || 'city_id'].length;
  const ids = cols[json.key || 'city_id'];
  const dict = json.dictionary || {};
  const numeric = json.columns.filter(c => !ID_COLS.has(c) && cols[c] && cols[c].some(v => typeof v === 'number') && cols[c].every(v => v === null || typeof v === 'number'));
  const isBool = {};
  for (const c of numeric) isBool[c] = cols[c].every(v => v === null || v === 0 || v === 1);
  const cityById = RC.data.cityById || new Map();
  // one spelling per province (alias map shared with the search), Latin city names first (English kept for search)
  if (cols.province) cols.province = cols.province.map(p => canonicalProvince(p));
  if (cols.name_display) cols.name_display = cols.name_display.map((nm, i) => { const c = cityById.get(ids[i]); return c?.name_la && c.name_la !== nm ? c.name_la : nm; });
  const searchKey = ids.map((id, i) => {
    const c = cityById.get(id);
    return norm([cols.name_display?.[i], id, cols.province?.[i], c?.name_la, c?.name_en, c?.name_fr, c?.name].filter(Boolean).join(' '));
  });
  const provinces = [...new Set((cols.province || []).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en'));
  // groups: known columns, then "Other"
  const known = new Set(GROUPS.flatMap(g => g[1]));
  const groups = GROUPS.map(([g, cs]) => [g, cs.filter(c => numeric.includes(c))]).filter(g => g[1].length);
  const others = numeric.filter(c => !known.has(c));
  if (others.length) groups.push(['Other', others]);
  const idx = new Map(ids.map((id, i) => [id, i]));
  return { json, cols, n, ids, dict, numeric, isBool, searchKey, provinces, groups, idx, proj: null };
}

/** Label, unit, statuses, sources of a column. */
function meta(c) {
  const d = D.dict[c] || {};
  const statuses = String(d.status || '').split('|').map(s => s.trim()).filter(Boolean);
  let srcRaw = U.sourceIds(String(d.source || '').replace(/\|/g, ';'));
  let sources = [...new Set(srcRaw.flatMap(s => SOURCE_ALIASES[s] ?? [s]))].filter(s => U.getSource(s));
  if (!sources.length && HEX_LENS[c]) sources = RC.data.lensByKey?.get(HEX_LENS[c])?.sources || [];
  if (!sources.length && c === 'hex_yield_total') sources = [...new Set(['food', 'production', 'gold', 'culture', 'faith', 'science'].flatMap(k => RC.data.lensByKey?.get(k)?.sources || []))];
  const internal = srcRaw.some(s => SOURCE_ALIASES[s] && !SOURCE_ALIASES[s].length) || (!srcRaw.length && !sources.length);
  return {
    key: c, label: LABELS[c] || c, unit: UNITS[c] || d.unit || '', description: String(d.description || '').replace(/\b([a-z_]+)\.(?:parquet|json|csv)\b/g, '$1'),
    statuses, status: statuses[0] || null, sources, internal, table: d.table || '',
    bool: D.isBool[c], year: YEAR_COLS.has(c),
  };
}

const val = (c, i) => { const v = D.cols[c]?.[i]; return v === null || v === undefined ? null : v; };

function fmtCell(c, v) {
  if (v === null || v === undefined) return '—';
  if (typeof v !== 'number') return String(v);
  if (D.isBool[c]) return v ? 'yes' : 'no';
  if (YEAR_COLS.has(c)) return U.fmtYear(v, true);
  if (c === 'lon' || c === 'lat') return U.fmtNum(v, 3);
  return U.fmtNum(v);
}
function fmtFull(c, v) {
  const m = meta(c);
  if (v === null || v === undefined) return 'no data';
  if (m.bool) return v ? 'yes' : 'no';
  if (m.year) return U.fmtYear(v);
  return U.fmtValue(v, m.unit && m.unit !== 'fraction' ? m.unit : '', c === 'lon' || c === 'lat' ? 3 : undefined);
}

/* ------------------------------------------------------------------ */
/* Scales                                                              */
/* ------------------------------------------------------------------ */
const symlog = v => Math.sign(v) * Math.log10(1 + Math.abs(v));
const symexp = t => Math.sign(t) * (10 ** Math.abs(t) - 1);

function niceStep(span, count) {
  const raw = span / Math.max(1, count);
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const f = raw / p;
  return (f >= 7.07 ? 10 : f >= 3.16 ? 5 : f >= 1.41 ? 2 : 1) * p;
}
/** Axis scale: {tf (value→display space), d0, d1 (display domain), ticks [{v, t}]} */
function makeScale(values, log) {
  const tf = log ? symlog : v => v;
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v === null) continue; const t = tf(v); if (t < lo) lo = t; if (t > hi) hi = t; }
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  if (lo === hi) { lo -= log ? 0.5 : (Math.abs(lo) * 0.1 || 1); hi += log ? 0.5 : (Math.abs(hi) * 0.1 || 1); }
  const pad = (hi - lo) * 0.04; lo -= pad; hi += pad;
  const ticks = [];
  if (log) {
    const vals = new Set([0]);
    for (let e = 0; e <= 9; e++) { vals.add(10 ** e); vals.add(-(10 ** e)); }
    let list = [...vals].filter(v => { const t = tf(v); return t >= lo && t <= hi; });
    if (list.length < 3) for (let e = 0; e <= 9; e++) for (const m of [2, 3, 5]) { const v = m * 10 ** e; for (const s of [v, -v]) { const t = tf(s); if (t >= lo && t <= hi) list.push(s); } }
    list = [...new Set(list)].sort((a, b) => a - b);
    for (const v of list) ticks.push({ v, t: tf(v) });
  } else {
    const st = niceStep(hi - lo, 5);
    for (let v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) ticks.push({ v: Math.abs(v) < st * 1e-6 ? 0 : v, t: v });
  }
  return { tf, d0: lo, d1: hi, ticks, log };
}

/** Spearman ρ (average ranks for ties) over complete pairs. */
function spearman(xs, ys) {
  const n = xs.length; if (n < 3) return null;
  const rank = a => {
    const o = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]);
    const r = new Float64Array(n);
    for (let i = 0; i < n;) {
      let j = i; while (j + 1 < n && o[j + 1][0] === o[i][0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[o[k][1]] = avg;
      i = j + 1;
    }
    return r;
  };
  return pearson(rank(xs), rank(ys));
}
function pearson(a, b) {
  const n = a.length; let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { const da = a[i] - ma, db = b[i] - mb; sab += da * db; saa += da * da; sbb += db * db; }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : null;
}
function ols(a, b) {
  const n = a.length; if (n < 3) return null;
  let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n;
  let sab = 0, saa = 0; for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; }
  if (!saa) return null;
  const slope = sab / saa; const r = pearson(a, b);
  return { slope, icpt: mb - slope * ma, r2: r === null ? null : r * r };
}

/* ------------------------------------------------------------------ */
/* Filtrage / tri                                                      */
/* ------------------------------------------------------------------ */
function filteredRows() {
  const out = [];
  const q = norm(S.search.trim());
  const terms = q ? q.split(/\s+/) : [];
  for (let i = 0; i < D.n; i++) {
    if (S.province && D.cols.province?.[i] !== S.province) continue;
    if (S.active !== 'all') { const a = val('active_117', i); if (S.active === 'yes' ? a !== 1 : a !== 0) continue; }
    if (S.onlySel && !S.selected.has(D.ids[i])) continue;
    if (terms.length && !terms.every(t => D.searchKey[i].includes(t))) continue;
    out.push(i);
  }
  return out;
}
function sortRows(rows) {
  const k = S.sortKey, dir = S.sortDir;
  const col = D.cols[k];
  if (!col) return rows;
  const isStr = typeof col.find(v => v !== null) === 'string';
  return rows.sort((a, b) => {
    const va = col[a], vb = col[b];
    if (va === null && vb === null) return 0;
    if (va === null) return 1; if (vb === null) return -1; // valeurs manquantes toujours en bas
    return (isStr ? String(va).localeCompare(String(vb), 'en') : va - vb) * dir;
  });
}

/* ------------------------------------------------------------------ */
/* Panel rendering                                                     */
/* ------------------------------------------------------------------ */
async function render(el, payload) {
  teardown();
  const token = ++renderSeq;
  const { h, mount } = U;
  mount(el, h('div.ex-loading', h('div.placeholder', 'Loading the city table…')));
  const json = await RC.load(DATA);
  if (!D) D = prepare(json);
  if (token !== renderSeq || !el.isConnected || RC.state.panel !== 'explorer') return;
  applyPayload(payload);

  const cleanups = [];
  const root = h('div.ex');
  mount(el, root);

  /* ---------- control bar ---------- */
  const pickX = picker('x', 'X axis', () => S.x, c => { S.x = c; onAxesChange(); });
  const pickY = picker('y', 'Y axis', () => S.y, c => { S.y = c; onAxesChange(); });
  cleanups.push(pickX.destroy, pickY.destroy);
  const logX = toggleBtn('log X', () => S.lx, v => { S.lx = v; onAxesChange(); }, 'Log scale on X (symlog: keeps zeros and negative values)');
  const logY = toggleBtn('log Y', () => S.ly, v => { S.ly = v; onAxesChange(); }, 'Log scale on Y (symlog: keeps zeros and negative values)');
  const swap = h('button.btn.btn--small.btn--ghost', { title: 'Swap X and Y', 'aria-label': 'Swap X and Y', onclick: () => { [S.x, S.y] = [S.y, S.x]; [S.lx, S.ly] = [S.ly, S.lx]; onAxesChange(); } }, '⇄');
  const trend = toggleBtn('Trend', () => S.trend, v => { S.trend = v; computeStats(); drawScatter(); updateStats(); }, 'Least-squares line, computed in display space (log if the axis is log)');

  const infoX = h('div.ex-colinfo'), infoY = h('div.ex-colinfo');
  const controls = h('div.ex-controls',
    h('div.ex-axis', h('div.ex-axis__row', h('span.ex-axis__tag', 'X'), pickX.el, logX), infoX),
    h('div.ex-axis', h('div.ex-axis__row', h('span.ex-axis__tag', 'Y'), pickY.el, logY, swap), infoY),
  );

  /* ---------- scatter plot ---------- */
  const canvas = h('canvas.ex-scatter__canvas', { 'aria-label': 'City scatter plot (click: City View; drag: select)', role: 'img' });
  const statsEl = h('div.ex-stats');
  const scatterWrap = h('div.ex-scatter', canvas);
  const scatterBar = h('div.ex-scatterbar', statsEl, h('div.ex-scatterbar__tools', trend));

  /* ---------- filtres + actions ---------- */
  const search = h('input.input.ex-search', { type: 'search', placeholder: 'Search a city or province…', value: S.search, 'aria-label': 'Search for a city' });
  search.addEventListener('input', U.debounce(() => { S.search = search.value; refreshAll(); }, 120));
  const prov = h('select.select.ex-prov', { 'aria-label': 'Filter by province' },
    h('option', { value: '' }, 'All provinces'),
    D.provinces.map(p => h('option', { value: p, selected: p === S.province }, p)));
  prov.addEventListener('change', () => { S.province = prov.value; refreshAll(); });
  const act = h('select.select.ex-act', { 'aria-label': 'Filter by activity in 117' },
    h('option', { value: 'all', selected: S.active === 'all' }, 'Active in 117 or not'),
    h('option', { value: 'yes', selected: S.active === 'yes' }, 'Active in 117'),
    h('option', { value: 'no', selected: S.active === 'no' }, 'Not active in 117'));
  act.addEventListener('change', () => { S.active = act.value; refreshAll(); });
  const onlySel = h('label.ex-check', { 'data-tip': 'Show only the selected cities (rectangle in the scatter plot or table rows)' },
    h('input', { type: 'checkbox', checked: S.onlySel, onchange: e => { S.onlySel = e.target.checked; refreshAll(); } }), ' Selection only');
  const colsPick = picker('cols', 'Columns', null, null, { multi: true, get: () => S.extra, set: list => { S.extra = list; renderTable(); } });
  cleanups.push(colsPick.destroy);

  const selInfo = h('span.ex-selinfo');
  const clearSel = h('button.btn.btn--small.btn--ghost', { onclick: () => setSelection(new Set()) }, 'Clear selection');
  const circlesBtn = h('button.btn.btn--small', { onclick: () => toggleCircles() });
  const circlesCol = h('select.select.ex-circlescol', { 'aria-label': 'Column for the map circles' });
  const csvBtn = h('button.btn.btn--small', { onclick: exportCSV, 'data-tip': 'Download the current view (filtered, sorted rows; table columns) as CSV' }, 'Export CSV');
  const filters = h('div.ex-filters', search, prov, act, onlySel, colsPick.el);
  const actions = h('div.ex-actions', selInfo, clearSel, h('span.ex-actions__sep'), h('span.ex-actions__lbl', 'Map:'), circlesCol, circlesBtn, csvBtn);

  /* ---------- virtualized table ---------- */
  const thead = h('thead'), tbody = h('tbody');
  const table = h('table.table.ex-table', thead, tbody);
  const tableWrap = h('div.ex-tablewrap', { tabindex: 0 }, table);
  const countEl = h('div.ex-count');

  const caveats = h('div.ex-caveats');

  root.append(
    controls,
    h('div.ex-main',
      h('div.ex-top', scatterWrap, scatterBar),
      h('div.ex-bottom', filters, actions, tableWrap, h('div.ex-foot', countEl, caveats)),
    ),
  );

  /* ---------- logique ---------- */
  let rows = [];          // filtered rows (indices), sorted
  let plotted = [];       // {i, px, py} plotted points
  let scaleX, scaleY, plot = { l: 0, t: 0, w: 0, h: 0 };
  let stat = null;
  let brush = null;

  /** Spearman ρ and trend line over the filtered rows (independent of the canvas size). */
  function computeStats() {
    const ax = [], ay = [];
    for (const i of rows) { const vx = val(S.x, i), vy = val(S.y, i); if (vx !== null && vy !== null) { ax.push(vx); ay.push(vy); } }
    const tfx = S.lx ? symlog : v => v, tfy = S.ly ? symlog : v => v;
    stat = { n: ax.length, rho: spearman(ax, ay), fit: S.trend ? ols(ax.map(tfx), ay.map(tfy)) : null };
  }

  function colInfo(el, c) {
    const m = meta(c);
    U.mount(el,
      h('div.ex-colinfo__desc', m.description || m.label,
        m.unit ? h('span.ex-colinfo__unit', ` (${m.unit})`) : null),
      h('div.ex-colinfo__prov',
        m.statuses.length ? m.statuses.map(s => U.badge(s, { sources: m.sources })) : U.badge(null, { note: 'No status given: technical variable computed by the ROMACIV pipeline.' }),
        m.sources.length ? U.sourceLinks(m.sources) : null,
        m.internal ? h('span.xsmall.muted', { 'data-tip': `Table: ${m.table || '—'}\nValue computed by the ROMACIV pipeline from the sources shown (rules under "?").` }, m.sources.length ? ' · ROMACIV calculation' : 'ROMACIV calculation (pipeline)') : null),
    );
  }

  function onAxesChange() {
    pickX.update(); pickY.update();
    logX.setAttribute('aria-pressed', String(S.lx)); logY.setAttribute('aria-pressed', String(S.ly));
    colInfo(infoX, S.x); colInfo(infoY, S.y);
    fillCirclesCol();
    renderTable();
    computeStats(); drawScatter(); updateStats(); renderCaveats(); updateHash();
  }

  function refreshAll() {
    rows = sortRows(filteredRows());
    computeStats(); drawScatter(); updateStats(); renderRows(true); updateCount();
  }

  /* --- scatter --- */
  function resizeCanvas() {
    const r = scatterWrap.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.max(10, Math.round(r.width * dpr)); canvas.height = Math.max(10, Math.round(r.height * dpr));
    canvas.style.width = r.width + 'px'; canvas.style.height = r.height + 'px';
    drawScatter();
  }
  const ro = new ResizeObserver(() => resizeCanvas());
  ro.observe(scatterWrap);
  cleanups.push(() => ro.disconnect());

  function cssVar(n, f) { return getComputedStyle(root).getPropertyValue(n).trim() || f; }

  function drawScatter() {
    const c = canvas.getContext('2d');
    const dpr = canvas.width / Math.max(1, canvas.clientWidth || 1);
    const W = canvas.width / dpr, H = canvas.height / dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    if (W < 50 || H < 50) return;
    const ink = cssVar('--ink-2', '#cdbd9b'), dim = cssVar('--ink-dim', '#9a8b70'), line = cssVar('--line', 'rgba(201,151,74,.28)');
    const xs = rows.map(i => val(S.x, i)), ys = rows.map(i => val(S.y, i));
    scaleX = makeScale(xs, S.lx); scaleY = makeScale(ys, S.ly);
    plot = { l: 58, t: 10, w: W - 58 - 14, h: H - 10 - 34 };
    const X = t => plot.l + (t - scaleX.d0) / (scaleX.d1 - scaleX.d0) * plot.w;
    const Y = t => plot.t + plot.h - (t - scaleY.d0) / (scaleY.d1 - scaleY.d0) * plot.h;

    // grille + graduations
    c.font = '11px Inter, system-ui, sans-serif'; c.lineWidth = 1;
    c.strokeStyle = line; c.fillStyle = dim;
    c.textAlign = 'center'; c.textBaseline = 'top';
    let lastX = -1e9;
    for (const tk of scaleX.ticks) {
      const x = Math.round(X(tk.t)) + .5;
      c.globalAlpha = .55; c.beginPath(); c.moveTo(x, plot.t); c.lineTo(x, plot.t + plot.h); c.stroke(); c.globalAlpha = 1;
      const lab = tickLabel(S.x, tk.v); const w = c.measureText(lab).width;
      if (x - w / 2 > lastX + 6) { c.fillText(lab, x, plot.t + plot.h + 4); lastX = x + w / 2; }
    }
    c.textAlign = 'right'; c.textBaseline = 'middle';
    let lastY = 1e9;
    for (const tk of scaleY.ticks) {
      const y = Math.round(Y(tk.t)) + .5;
      c.globalAlpha = .55; c.beginPath(); c.moveTo(plot.l, y); c.lineTo(plot.l + plot.w, y); c.stroke(); c.globalAlpha = 1;
      if (y < lastY - 13) { c.fillText(tickLabel(S.y, tk.v), plot.l - 6, y); lastY = y; }
    }
    // titres d'axes
    c.fillStyle = ink; c.font = '600 11.5px Inter, system-ui, sans-serif';
    c.textAlign = 'right'; c.textBaseline = 'bottom';
    c.fillText(axisTitle(S.x, S.lx), plot.l + plot.w, H - 2);
    c.save(); c.translate(12, plot.t); c.rotate(-Math.PI / 2); c.textAlign = 'right'; c.textBaseline = 'top';
    c.fillText(axisTitle(S.y, S.ly), 0, 0); c.restore();

    // points
    plotted = [];
    const selId = RC.state.city;
    const hasSel = S.selected.size > 0;
    const bronze = '#d9ab5c', grey = 'rgba(150,140,125,.55)', purple = '#c0569a';
    c.save(); c.beginPath(); c.rect(plot.l - 4, plot.t - 4, plot.w + 8, plot.h + 8); c.clip();
    const special = [];
    for (let k = 0; k < rows.length; k++) {
      const i = rows[k], vx = xs[k], vy = ys[k];
      if (vx === null || vy === null) continue;
      const px = X(scaleX.tf(vx)), py = Y(scaleY.tf(vy));
      plotted.push({ i, px, py, vx, vy });
      const id = D.ids[i];
      const sel = S.selected.has(id);
      if (sel || id === selId || i === S.hover) { special.push({ i, px, py, sel, id }); continue; }
      const active = val('active_117', i) !== 0;
      c.globalAlpha = hasSel ? 0.28 : (active ? 0.7 : 0.55);
      c.fillStyle = active ? bronze : grey;
      c.beginPath(); c.arc(px, py, 2.6, 0, Math.PI * 2); c.fill();
      if (val('coord_approx', i) === 1) { c.globalAlpha = .9; c.strokeStyle = '#f1e2bd'; c.setLineDash([2, 2]); c.stroke(); c.setLineDash([]); }
    }
    c.globalAlpha = 1;
    for (const p of special) {
      c.beginPath(); c.arc(p.px, p.py, p.sel ? 3.8 : 3.2, 0, Math.PI * 2);
      c.fillStyle = p.sel ? purple : bronze; c.fill();
      c.lineWidth = 1.2; c.strokeStyle = p.sel ? '#f6d9ea' : '#1b0f08'; c.stroke();
      if (p.id === selId || p.i === S.hover) {
        c.beginPath(); c.arc(p.px, p.py, 7, 0, Math.PI * 2); c.lineWidth = 2; c.strokeStyle = p.id === selId ? '#ffffff' : '#f3d27a'; c.stroke();
      }
    }
    // tendance
    if (stat?.fit && plotted.length >= 3) {
      {
        const { slope, icpt } = stat.fit;
        c.strokeStyle = 'rgba(243,210,122,.95)'; c.lineWidth = 1.8; c.setLineDash([6, 4]);
        c.beginPath(); c.moveTo(X(scaleX.d0), Y(icpt + slope * scaleX.d0)); c.lineTo(X(scaleX.d1), Y(icpt + slope * scaleX.d1)); c.stroke(); c.setLineDash([]);
      }
    }
    c.restore();
    // cadre
    c.strokeStyle = cssVar('--line-strong', 'rgba(201,151,74,.6)'); c.lineWidth = 1;
    c.strokeRect(plot.l + .5, plot.t + .5, plot.w, plot.h);
    if (!plotted.length) {
      c.fillStyle = dim; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '13px Inter, system-ui, sans-serif';
      c.fillText('No city has values for both columns with these filters.', plot.l + plot.w / 2, plot.t + plot.h / 2);
    }
    // selection rectangle in progress
    if (brush?.moved) {
      const x0 = Math.min(brush.x0, brush.x1), y0 = Math.min(brush.y0, brush.y1);
      c.fillStyle = 'rgba(192,86,154,.14)'; c.strokeStyle = 'rgba(214,120,180,.9)'; c.lineWidth = 1;
      c.fillRect(x0, y0, Math.abs(brush.x1 - brush.x0), Math.abs(brush.y1 - brush.y0));
      c.strokeRect(x0 + .5, y0 + .5, Math.abs(brush.x1 - brush.x0), Math.abs(brush.y1 - brush.y0));
    }
  }
  function tickLabel(c, v) {
    if (YEAR_COLS.has(c)) return U.fmtYear(v, true);
    if (D.isBool[c]) return v === 0 ? 'no' : v === 1 ? 'yes' : '';
    return Math.abs(v) >= 1e4 ? U.fmtCompact(v) : U.fmtNum(v, Math.abs(v) < 1 && v !== 0 ? 2 : Math.abs(v) < 10 ? 1 : 0);
  }
  function axisTitle(c, log) { const m = meta(c); return `${m.label}${m.unit && !/^0–/.test(m.unit) ? ` (${m.unit})` : ''}${log ? ' — log scale' : ''}`; }

  function updateStats() {
    const missing = rows.length - (stat?.n ?? 0);
    const rho = stat?.rho;
    const strength = rho === null || rho === undefined ? '' : Math.abs(rho) >= .7 ? 'strong' : Math.abs(rho) >= .4 ? 'moderate' : Math.abs(rho) >= .2 ? 'weak' : 'very weak or none';
    U.mount(statsEl,
      h('span.ex-rho', { 'data-tip': 'Spearman rank correlation coefficient (−1 to 1), over the displayed cities that have a value for both X and Y. Ties: average ranks. Unaffected by log scales. Correlation is not causation: both columns often depend on excavation intensity and city size.' },
        'Spearman ρ = ', h('b', rho === null || rho === undefined ? '—' : U.fmtNum(rho, 2)),
        strength ? h('span.muted', ` (${strength}${strength.startsWith('very') ? '' : rho >= 0 ? ' positive' : ' negative'})`) : null),
      h('span.muted', ` · ${U.fmtNum(stat?.n ?? 0)} cities plotted`),
      missing > 0 ? h('span.muted', { 'data-tip': 'Filtered cities with no value for X or Y: missing from the plot, shown in the table (dashes).' }, ` · ${U.fmtNum(missing)} without a value`) : null,
      stat?.fit ? h('span.muted', { 'data-tip': 'Least-squares line in display space; R² = share of variance explained by the line.' }, ` · trend: slope ${U.fmtNum(stat.fit.slope, 2)}, R² = ${U.fmtNum(stat.fit.r2, 2)}`) : null,
    );
  }

  /* --- scatter interactions --- */
  function nearest(sx, sy, maxD = 9) {
    let best = null, bd = maxD * maxD;
    for (const p of plotted) { const d = (p.px - sx) ** 2 + (p.py - sy) ** 2; if (d < bd) { bd = d; best = p; } }
    return best;
  }
  const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const [x, y] = local(e);
    brush = { x0: x, y0: y, x1: x, y1: y, moved: false, add: e.shiftKey || e.metaKey || e.ctrlKey };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    const [x, y] = local(e);
    if (brush) {
      brush.x1 = x; brush.y1 = y;
      if (Math.abs(x - brush.x0) + Math.abs(y - brush.y0) > 5) brush.moved = true;
      if (brush.moved) { U.showTooltipAt(null); drawScatter(); }
      return;
    }
    const p = nearest(x, y);
    const hv = p ? p.i : null;
    canvas.style.cursor = p ? 'pointer' : 'crosshair';
    if (hv !== S.hover) { S.hover = hv; drawScatter(); renderRows(); }
    if (p) U.showTooltipAt(pointTip(p.i), e.clientX, e.clientY); else U.showTooltipAt(null);
  });
  canvas.addEventListener('pointerleave', () => { if (!brush) { U.showTooltipAt(null); if (S.hover !== null) { S.hover = null; drawScatter(); renderRows(); } } });
  canvas.addEventListener('pointerup', e => {
    if (!brush) return;
    const b = brush; brush = null;
    if (b.moved) {
      const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
      const next = b.add ? new Set(S.selected) : new Set();
      for (const p of plotted) if (p.px >= x0 && p.px <= x1 && p.py >= y0 && p.py <= y1) next.add(D.ids[p.i]);
      setSelection(next);
    } else {
      const [x, y] = local(e);
      const p = nearest(x, y);
      if (p) { U.showTooltipAt(null); openCity(D.ids[p.i]); }
      else if (S.selected.size) setSelection(new Set());
      else drawScatter();
    }
  });
  canvas.addEventListener('pointercancel', () => { brush = null; drawScatter(); });

  function pointTip(i) {
    const id = D.ids[i], city = RC.data.cityById?.get(id);
    const flags = [];
    if (val('active_117', i) === 0) flags.push(`<div class="ex-tip__warn">${U.esc(city?.not_117 || 'Not a city in 117.')}</div>`);
    if (val('coord_approx', i) === 1) flags.push('<div class="ex-tip__warn">Approximate position ("?").</div>');
    const line = c => { const m = meta(c); return `<div class="ex-tip__row"><span>${U.esc(m.label)}</span><b>${U.esc(fmtFull(c, val(c, i)))}</b>${m.status ? U.badgeHTML(m.status, { full: false }) : ''}</div>`; };
    return `<div class="ex-tip"><div class="ex-tip__name">${U.esc(D.cols.name_display?.[i] || id)}</div>`
      + `<div class="ex-tip__prov">${U.esc(D.cols.province?.[i] || '')}</div>${line(S.x)}${S.y !== S.x ? line(S.y) : ''}${flags.join('')}`
      + '<div class="ex-tip__hint">Click: City View · drag: select</div></div>';
  }

  /* --- tableau --- */
  function tableCols() {
    const list = ['name_display', 'province', S.x, S.y, ...S.extra].filter(c => D.cols[c]);
    return [...new Set(list)];
  }
  function renderTable() {
    const tc = tableCols();
    U.mount(thead, h('tr', tc.map(c => {
      const isNum = D.numeric.includes(c);
      const m = isNum ? meta(c) : null;
      const th = h(`th.sortable${isNum ? '.num' : ''}`, {
        'aria-sort': S.sortKey === c ? (S.sortDir > 0 ? 'ascending' : 'descending') : 'none',
        'data-tip': m ? `${m.description}${m.unit ? `\nUnit: ${m.unit}` : ''}\nClick to sort` : 'Click to sort',
        class: c === S.x ? 'ex-th--x' : c === S.y ? 'ex-th--y' : '',
        onclick: () => { if (S.sortKey === c) S.sortDir *= -1; else { S.sortKey = c; S.sortDir = isNum ? -1 : 1; } rows = sortRows(rows); renderTable(); },
      },
      c === S.x ? h('span.ex-axtag', 'X') : c === S.y ? h('span.ex-axtag.ex-axtag--y', 'Y') : null,
      c === 'name_display' ? 'City' : c === 'province' ? 'Province (Hanson)' : m.label,
      m && m.status ? U.badge(m.status, { sources: m.sources, full: false }) : null);
      return th;
    })));
    rows = sortRows(rows);
    renderRows(true);
  }
  let lastRange = '';
  function renderRows(force = false) {
    const tc = tableCols();
    const top = tableWrap.scrollTop, vh = tableWrap.clientHeight || 400;
    const headH = thead.offsetHeight || ROW_H;
    const first = Math.max(0, Math.floor((top - headH) / ROW_H) - 8);
    const last = Math.min(rows.length, Math.ceil((top + vh) / ROW_H) + 8);
    const key = `${first}:${last}:${rows.length}`;
    if (!force && key === lastRange && !V?.dirtyRows) { markRows(); return; }
    lastRange = key;
    const frag = document.createDocumentFragment();
    if (first > 0) frag.append(h('tr.ex-spacer', h('td', { colspan: tc.length, style: { height: `${first * ROW_H}px` } })));
    for (let k = first; k < last; k++) frag.append(rowEl(rows[k], tc));
    if (last < rows.length) frag.append(h('tr.ex-spacer', h('td', { colspan: tc.length, style: { height: `${(rows.length - last) * ROW_H}px` } })));
    tbody.replaceChildren(frag);
    if (!rows.length) tbody.append(h('tr', h('td.muted', { colspan: tc.length }, 'No city matches the filters.')));
    markRows();
  }
  function markRows() {
    const selId = RC.state.city;
    for (const tr of tbody.children) {
      const id = tr.dataset.id; if (!id) continue;
      tr.classList.toggle('is-selected', S.selected.has(id));
      tr.classList.toggle('ex-row--city', id === selId);
      tr.classList.toggle('ex-row--hover', D.idx.get(id) === S.hover);
    }
  }
  function rowEl(i, tc) {
    const id = D.ids[i];
    const city = RC.data.cityById?.get(id);
    const inactive = val('active_117', i) === 0, approx = val('coord_approx', i) === 1;
    const tr = h('tr', { dataset: { id }, class: inactive ? 'ex-row--inactive' : '' });
    for (const c of tc) {
      if (c === 'name_display') {
        tr.append(h('td.ex-name', h('button.ex-citybtn', { type: 'button', 'data-tip': 'Open the City View', onclick: e => { e.stopPropagation(); openCity(id); } }, D.cols.name_display[i] || id),
          approx ? h('span.ex-flag', { 'data-tip': 'Approximate position (ambiguous Hanson coordinates)' }, '?') : null,
          inactive ? h('span.ex-flag.ex-flag--na', { 'data-tip': city?.not_117 || 'Not a city in 117' }, '†') : null));
      } else if (c === 'province') {
        tr.append(h('td.ex-provcell', D.cols.province[i] || '—'));
      } else {
        const v = val(c, i);
        const td = h('td.num', fmtCell(c, v));
        if (c === 'pop_est' && v !== null && city?.pop_status) td.append(' ', U.badge(city.pop_status, { sources: ['cities'], full: false, note: city.pop_status === 'modeled' ? 'Modeled population (no published estimate): area → population law calibrated on Hanson.' : 'Published estimate (Hanson, Ortman & Lobo 2017).' }));
        tr.append(td);
      }
    }
    tr.addEventListener('click', e => {
      const next = new Set(S.selected);
      if (e.metaKey || e.ctrlKey) { next.has(id) ? next.delete(id) : next.add(id); }
      else if (e.shiftKey && lastClicked !== null) {
        const a = rows.indexOf(lastClicked), b = rows.indexOf(i);
        if (a >= 0 && b >= 0) for (let k = Math.min(a, b); k <= Math.max(a, b); k++) next.add(D.ids[rows[k]]);
      } else if (next.size === 1 && next.has(id)) next.clear();
      else { next.clear(); next.add(id); }
      lastClicked = i;
      setSelection(next);
    });
    tr.addEventListener('dblclick', () => openCity(id));
    tr.addEventListener('pointerenter', () => { S.hover = i; drawScatter(); markRows(); });
    tr.addEventListener('pointerleave', () => { if (S.hover === i) { S.hover = null; drawScatter(); markRows(); } });
    return tr;
  }
  let lastClicked = null;
  let scrollRaf = 0;
  tableWrap.addEventListener('scroll', () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; renderRows(); }); });
  const roT = new ResizeObserver(() => renderRows(true));
  roT.observe(tableWrap);
  cleanups.push(() => roT.disconnect());

  function scrollToId(id) {
    const k = rows.indexOf(D.idx.get(id));
    if (k < 0) return;
    const headH = thead.offsetHeight || ROW_H;
    const y = headH + k * ROW_H;
    if (y < tableWrap.scrollTop + headH || y > tableWrap.scrollTop + tableWrap.clientHeight - ROW_H) tableWrap.scrollTop = Math.max(0, y - tableWrap.clientHeight / 2);
    renderRows(true);
  }

  function updateCount() {
    U.mount(countEl, `${U.fmtNum(rows.length)} of ${U.fmtNum(D.n)} cities shown`,
      S.selected.size ? h('span', ` · ${U.fmtNum(S.selected.size)} selected`) : null);
    selInfo.textContent = S.selected.size ? `${U.fmtNum(S.selected.size)} cit${S.selected.size > 1 ? 'ies' : 'y'} selected (highlighted on the map)` : 'Drag in the scatter plot or click rows (Ctrl/Shift: multiple) to highlight on the map.';
    clearSel.hidden = !S.selected.size;
  }

  /* --- selection → map --- */
  function setSelection(set) {
    S.selected = set;
    RC.emit('highlight:cities', set.size ? [...set] : null);
    if (S.onlySel) { rows = sortRows(filteredRows()); computeStats(); updateStats(); }
    drawScatter(); renderRows(true); updateCount();
  }

  /* --- proportional circles on the map --- */
  function fillCirclesCol() {
    const cur = circlesCol.value || S.y;
    U.mount(circlesCol,
      [S.y, S.x].filter((c, k, a) => a.indexOf(c) === k).map(c => h('option', { value: c, selected: c === cur }, `${c === S.y ? 'Y' : 'X'}: ${meta(c).label}`)));
    if (![S.x, S.y].includes(circlesCol.value)) circlesCol.value = S.y;
    updateCirclesBtn();
  }
  circlesCol.addEventListener('change', () => updateCirclesBtn());
  function updateCirclesBtn() {
    const on = S.circles && S.circles.col === circlesCol.value;
    circlesBtn.textContent = on ? 'Remove circles' : 'Circles on map';
    circlesBtn.setAttribute('aria-pressed', String(!!on));
    circlesBtn.dataset.tip = on ? 'Remove the proportional circles from the map'
      : 'Draw one circle per city on the map (cities shown, or the selection if any), with area proportional to the chosen column.';
  }
  function toggleCircles() {
    const col = circlesCol.value || S.y;
    if (S.circles && S.circles.col === col) { removeCircles(); updateCirclesBtn(); return; }
    const base = S.selected.size ? rows.filter(i => S.selected.has(D.ids[i])) : rows;
    showCircles(col, col === S.x ? S.lx : S.ly, base);
    updateCirclesBtn();
  }

  /* --- caveats --- */
  function renderCaveats() {
    const cv = RC.data.cities?.caveats_en || RC.data.cities?.caveats_fr || {};
    const cols = [S.x, S.y];
    const items = [];
    if (cols.some(c => /^inscriptions|occupations|citizens/.test(c)) && cv.inscriptions) items.push(cv.inscriptions);
    if (cols.includes('pop_est')) items.push('Population: published estimate (Hanson, Ortman & Lobo 2017; status "inferred") or modeled from area, depending on the city — see each row’s badge.');
    if (cols.some(c => /^hex_/.test(c))) items.push('Hex yields: modeled Civ scores (0–8), rules under "?".');
    items.push('† = not a city in 117 (founded later or gone earlier, Hanson dates); gray dots in the plot. "?" = approximate position.');
    if (cv.licences || cv.licenses) items.push(cv.licences || cv.licenses);
    U.mount(caveats, h('details.ex-cav', h('summary', `Caveats (${items.length})`), items.map(t => U.caveat(t, /licen|NC/i.test(t) ? 'info' : 'warn'))));
  }

  /* --- hash --- */
  function updateHash() {
    if (RC.state.panel !== 'explorer') return;
    RC.state.panelPayload = { x: S.x, y: S.y, lx: S.lx ? 1 : 0, ly: S.ly ? 1 : 0 };
    RC.syncHash();
  }

  /* ---------- premier rendu ---------- */
  rows = sortRows(filteredRows());
  V = { root, drawScatter, renderRows: () => renderRows(true), scrollToId, cleanups };
  onAxesChange();
  updateCount();
  requestAnimationFrame(() => { resizeCanvas(); renderRows(true); if (RC.state.city) scrollToId(RC.state.city); });
}

function teardown() {
  if (!V) return;
  for (const f of V.cleanups) { try { f(); } catch (e) { console.error(e); } }
  U.showTooltipAt(null);
  V = null;
}

function applyPayload(p) {
  if (!p || typeof p !== 'object') return;
  const ok = c => c && D.numeric.includes(c);
  if (ok(p.x)) S.x = p.x;
  if (ok(p.y)) S.y = p.y;
  if (p.lx !== undefined) S.lx = String(p.lx) === '1' || p.lx === true;
  if (p.ly !== undefined) S.ly = String(p.ly) === '1' || p.ly === true;
}

function openCity(id) {
  if (!RC.data.cityById?.has(id)) return;
  RC.selectCity(id, { fly: true });
}

/* ------------------------------------------------------------------ */
/* Components: toggle button, column picker                            */
/* ------------------------------------------------------------------ */
function toggleBtn(label, get, set, tip) {
  const b = U.h('button.btn.btn--small', { type: 'button', 'aria-pressed': String(get()), 'data-tip': tip }, label);
  b.addEventListener('click', () => { const v = !get(); set(v); b.setAttribute('aria-pressed', String(get())); });
  return b;
}

/**
 * Grouped picker with search.
 * Mode simple : picker(id, label, get, set) ; mode multiple : picker(id, label, null, null, {multi, get, set}).
 */
function picker(id, label, get, set, opts = {}) {
  const { h } = U;
  const multi = !!opts.multi;
  const btn = h('button.btn.btn--small.ex-pick__btn', { type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' });
  const pop = h('div.ex-pick__pop', { hidden: true, role: 'dialog', 'aria-label': label });
  const input = h('input.input.ex-pick__search', { type: 'search', placeholder: 'Search columns…', 'aria-label': 'Search columns' });
  const list = h('div.ex-pick__list', { role: 'listbox', 'aria-multiselectable': multi ? 'true' : null });
  pop.append(input, list);
  if (multi) pop.append(h('div.ex-pick__foot',
    h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => { opts.set(DEFAULT_EXTRA.slice()); fill(); update(); } }, 'Default'),
    h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => { opts.set([]); fill(); update(); } }, 'None'),
    h('button.btn.btn--small', { type: 'button', onclick: () => close() }, 'Close')));
  const el = h('div.ex-pick', btn, pop);
  let active = -1;

  function update() {
    if (multi) { btn.replaceChildren(`${label} (${opts.get().length}) ▾`); return; }
    const m = meta(get());
    btn.replaceChildren(h('span.ex-pick__label', m.label), m.status ? U.badge(m.status, { full: false }) : null, h('span.ex-pick__caret', '▾'));
    btn.dataset.tip = `${m.description}\nClick to change column`;
  }
  function fill() {
    const q = norm(input.value.trim());
    const cur = multi ? new Set(opts.get()) : new Set([get()]);
    const frag = document.createDocumentFragment();
    let count = 0;
    for (const [g, cols] of D.groups) {
      const items = cols.filter(c => !q || norm(`${LABELS[c] || c} ${c} ${D.dict[c]?.description || ''} ${g}`).includes(q));
      if (!items.length) continue;
      frag.append(h('div.ex-pick__group', g));
      for (const c of items) {
        const m = meta(c);
        const opt = h('div.ex-pick__opt', { role: 'option', 'aria-selected': String(cur.has(c)), dataset: { col: c }, title: m.description },
          multi ? h('span.ex-pick__chk', cur.has(c) ? '✓' : '') : null,
          h('span.ex-pick__optlabel', m.label),
          m.unit ? h('span.ex-pick__unit', m.unit) : null,
          m.status ? h(`span.ex-pick__dot.ex-pick__dot--${m.status}`, { 'aria-label': U.STATUS[m.status]?.label || '' }) : null);
        opt.addEventListener('click', () => choose(c));
        frag.append(opt); count++;
      }
    }
    if (!count) frag.append(h('div.ex-pick__empty', 'No matching column.'));
    list.replaceChildren(frag);
    active = -1;
  }
  function choose(c) {
    if (multi) {
      const cur = opts.get().slice(); const k = cur.indexOf(c);
      k >= 0 ? cur.splice(k, 1) : cur.push(c);
      opts.set(cur); fill(); update(); input.focus();
    } else { set(c); close(); update(); }
  }
  function open() {
    pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
    input.value = ''; fill();
    const sel = list.querySelector('[aria-selected="true"]'); sel?.scrollIntoView({ block: 'center' });
    input.focus();
  }
  function close() { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
  btn.addEventListener('click', () => pop.hidden ? open() : close());
  input.addEventListener('input', fill);
  input.addEventListener('keydown', e => {
    const opts_ = [...list.querySelectorAll('.ex-pick__opt')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = Math.max(0, Math.min(opts_.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
      opts_.forEach((o, k) => o.classList.toggle('is-active', k === active));
      opts_[active]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); const o = opts_[active >= 0 ? active : 0]; if (o) choose(o.dataset.col); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); }
  });
  const outside = e => { if (!pop.hidden && !el.contains(e.target)) close(); };
  document.addEventListener('pointerdown', outside, true);
  update();
  return { el, update, destroy: () => document.removeEventListener('pointerdown', outside, true) };
}

/* ------------------------------------------------------------------ */
/* Proportional circles on the map (local overlay)                     */
/* ------------------------------------------------------------------ */
const CIRCLE_STOPS = ['#fbe6b0', '#e8b965', '#d07a3c', '#a83a5f', '#6e1f4f'];

function showCircles(col, log, rowIdx) {
  const map = RC.map; if (!map) return;
  const m = meta(col);
  const pts = [];
  let min = Infinity, max = -Infinity;
  for (const i of rowIdx) {
    const v = val(col, i), lon = val('lon', i), lat = val('lat', i);
    if (v === null || lon === null || lat === null) continue;
    const [x, y] = map.project(lon, lat);
    pts.push({ id: D.ids[i], v, x, y, name: D.cols.name_display?.[i] });
    if (v < min) min = v; if (v > max) max = v;
  }
  if (!pts.length) { removeCircles(); return; }
  const signed = min < 0;
  // area ∝ value (values ≥ 0); otherwise area ∝ (v − min) / (max − min)
  const area = v => signed ? (v - min) / ((max - min) || 1) : (max > 0 ? v / max : 0);
  const tf = log ? symlog : v => v;
  const t0 = tf(signed ? min : 0), t1 = tf(max);
  const color = U.interpolateStops(CIRCLE_STOPS);
  const colorOf = v => color((tf(v) - t0) / ((t1 - t0) || 1));
  for (const p of pts) { p.a = area(p.v); p.c = colorOf(p.v); }
  pts.sort((a, b) => b.a - a.a); // grands dessous, petits dessus
  const zeros = pts.filter(p => p.a <= 0).length;

  map.addOverlay(OVERLAY_ID, (ctx, view) => {
    const rMax = Math.max(7, Math.min(36, view.hexPx * 1.1));
    ctx.lineWidth = 0.8;
    for (const p of pts) {
      if (p.a <= 0) continue;
      const [sx, sy] = view.toScreen(p.x, p.y);
      const r = Math.max(1.4, rMax * Math.sqrt(p.a));
      if (sx < -r || sy < -r || sx > view.width + r || sy > view.height + r) continue;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.globalAlpha = 0.62; ctx.fillStyle = p.c; ctx.fill();
      ctx.globalAlpha = 0.9; ctx.strokeStyle = 'rgba(25,12,8,.85)'; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
  S.circles = { col, log, n: pts.length };
  mapLegend(m, { min, max, signed, log, n: pts.length, zeros, colorOf, sel: S.selected.size > 0 });
}

function removeCircles() {
  RC.map?.removeOverlay(OVERLAY_ID);
  S.circles = null;
  document.getElementById('ex-maplegend')?.remove();
}

function mapLegend(m, o) {
  const { h } = U;
  document.getElementById('ex-maplegend')?.remove();
  const host = document.getElementById('map'); if (!host) return;
  const samples = o.signed ? [o.max, (o.min + o.max) / 2, o.min] : [o.max, o.max / 4, o.max / 16].filter(v => v > 0);
  const rLeg = 22;
  const area = v => o.signed ? (v - o.min) / ((o.max - o.min) || 1) : v / (o.max || 1);
  const svgR = samples.map(v => Math.max(1.5, rLeg * Math.sqrt(Math.max(0, area(v)))));
  const W = 2 * rLeg + 4, H = 2 * rLeg + 4;
  const svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${samples.map((v, k) =>
    `<circle cx="${W / 2}" cy="${H - 2 - svgR[k]}" r="${svgR[k]}" fill="${o.colorOf(v)}" fill-opacity=".62" stroke="rgba(25,12,8,.85)" stroke-width=".8"/>`).join('')}</svg>`;
  const fmt = v => YEAR_COLS.has(m.key) ? U.fmtYear(v, true) : U.fmtCompact(v);
  const close = h('button.iconbtn.ex-maplegend__close', { type: 'button', 'aria-label': 'Remove circles', title: 'Remove circles', onclick: () => { removeCircles(); V?.root && V.root.querySelector('.ex-circlescol')?.dispatchEvent(new Event('change')); } }, '×');
  const el = h('div.ex-maplegend#ex-maplegend', { role: 'region', 'aria-label': 'Explorer circles legend' },
    h('div.ex-maplegend__head', h('span.ex-maplegend__title', 'Explorer'), close),
    h('div.ex-maplegend__col', m.label, m.unit && !/^0–/.test(m.unit) ? h('span.muted', ` (${m.unit})`) : null, ' ',
      m.status ? U.badge(m.status, { sources: m.sources, full: false }) : null),
    h('div.ex-maplegend__body',
      h('span', { html: svg }),
      h('div.ex-maplegend__vals', samples.map(v => h('div', fmt(v))))),
    h('div.ex-maplegend__note.xsmall.muted',
      `${U.fmtNum(o.n)} cities${o.sel ? ' (selection)' : ''} · area ∝ ${o.signed ? 'value − minimum' : 'value'}`,
      o.zeros ? ` · ${U.fmtNum(o.zeros)} at ${o.signed ? 'the minimum' : '0'} not drawn` : '',
      o.log ? ' · color on log scale' : ''),
  );
  host.append(el);
}

/* ------------------------------------------------------------------ */
/* Export CSV                                                          */
/* ------------------------------------------------------------------ */
function exportCSV() {
  if (!D || !V) return;
  const rows = sortRows(filteredRows());
  const tc = [...new Set(['city_id', 'name_display', 'province', S.x, S.y, ...S.extra])].filter(c => D.cols[c]);
  const q = v => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [tc.join(',')];
  for (const i of rows) lines.push(tc.map(c => q(D.cols[c][i])).join(','));
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = U.h('a', { href: url, download: `romaciv-explorer_${S.x}_vs_${S.y}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
