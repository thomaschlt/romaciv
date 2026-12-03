// ROMACIV — City View module: right panel "city" (payload {id}) + city search in the top bar.
// Data: web/data/cities/<id>.json (RC.loadCity), cities.json, wonders.json, units.json, rules.json, hexes.json,
// advisors.json (quotation translators, loaded on demand). Contract: web/js/API.md, web/data/README.md.
// CSS: web/css/cityview.css (link injected by init if missing from index.html). Class prefix: .cv-…

import * as SP from './sprites.js';

/* ------------------------------------------------------------------ */
/* Vocabularies (English labels for data codes)                         */
/* ------------------------------------------------------------------ */
const MONUMENT_KIND = {
  amphitheatre: 'amphitheater', aqueduct: 'aqueduct', theatre: 'theater', circus: 'circus', baths: 'baths',
  arch: 'arch', bridge: 'bridge', library: 'library', lighthouse: 'lighthouse', odeon: 'odeon',
};
const MONUMENT_KIND_PL = {
  amphitheatre: 'amphitheaters', aqueduct: 'aqueducts', theatre: 'theaters', circus: 'circuses', baths: 'baths',
  arch: 'arches', bridge: 'bridges', library: 'libraries', lighthouse: 'lighthouses', odeon: 'odeons',
};
const CULT_TYPE = {
  sanctuary: 'sanctuary', temple: 'temple', heroon: 'heroon', mithraeum: 'mithraeum', church: 'church',
  monastery: 'monastery', imperial_cult: 'imperial cult', grove: 'sacred grove', shrine: 'shrine', synagogue: 'synagogue',
};
/** Deity names are already English in the data; this map only fixes a few labels. */
const DEITY = { Christian: 'Christianity', Jewish: 'Judaism' };
const DISASTER_KIND = { tsunami: 'tsunami', earthquake: 'earthquake', volcanic_eruption: 'volcanic eruption', epidemic: 'epidemic' };
const DISASTER_ICON = { tsunami: '≈', earthquake: '⌇', volcanic_eruption: '▲', epidemic: '✚' };
const MINE_KIND = { quarry: 'quarry', mine: 'mine', saltworks: 'saltworks' };
const METAL = { gold: 'gold', silver: 'silver', lead: 'lead', copper: 'copper', iron: 'iron', tin: 'tin', zinc: 'zinc', mercury: 'mercury' };
const STONE = { lapis: 'lapis lazuli' };
const PROD_TYPE = { sigillata_workshop: 'sigillata workshop', amphora_workshop: 'amphora workshop', pottery_workshop: 'pottery workshop' };
const PRODUCT = {
  terra_sigillata: 'terra sigillata', olive_oil: 'olive oil', olives: 'olives', wine: 'wine', fish_sauce: 'garum (fish sauce)',
  defrutum: 'defrutum (boiled must)', fruit_other: 'other fruit',
};
const PORT_KIND = {
  port_ancient_mention: 'port named by an ancient author', port_modern_mention: 'port reported by modern research',
  potential_harbour_shelter: 'potential harbor shelter',
};
const LEGAL = { colonia: 'colonia', municipium: 'municipium' };
const CIVIC = {
  'Capital of the Empire': 'capital of the Empire', 'Provincial capital': 'provincial capital', Colonia: 'colonia',
  Municipium: 'municipium', 'Rights and privileges': 'rights and privileges', libera: 'free city (libera)', immunis: 'tax-exempt city (immunis)',
  foederata: 'allied city (foederata)', 'ius Italicum': 'ius Italicum', 'ius italicum': 'ius Italicum', 'ius Itaicum': 'ius Italicum',
  'Latin rights': 'Latin rights', 'ius Latii': 'Latin rights (ius Latii)', 'ius Romanum': 'Roman rights', Romanum: 'Roman rights',
  'libera et immunis': 'free and tax-exempt city', stipendiaria: 'tributary city (stipendiaria)', decumana: 'tithe-paying city (decumana)',
  Peregrine: 'peregrine city', Failed: 'failed foundation (Hanson: "Failed")',
  'Conventus capital': 'conventus capital', 'Metropolis capital': 'metropolis', 'Metropolis (nome) capital': 'nome metropolis',
  'Civitas capital': 'civitas capital', 'City of the Syrian Decapolis': 'city of the Decapolis', 'City of the Libyan Pentapolis': 'city of the Libyan Pentapolis',
};
/** English label for a Hanson status / right; a trailing "?" → "(uncertain)". */
const civicLabel = s => { const q = /\?$/.test(s); const b = String(s).replace(/\?$/, ''); return (CIVIC[b] || b) + (q ? ' (uncertain)' : ''); };
/** Modern countries (Hanson / Wikidata, already in English in the data). */
const COUNTRY = { Macedonia: 'North Macedonia' };
const GEO_PREC = {
  point: 'point', point_coarse_1deg: 'approximate point (1° grid)',
  point_wikidata_P276: 'Wikidata location (P276)', point_wikidata_P131: 'Wikidata administrative unit (P131)',
};
const CHR_DATE_TYPE = { terminus_ante_quem: 'by', inception: 'founded (Wikidata):' };
const CHR_RELIABILITY = {
  scholarly_atlas: 'scholarly atlas', wikidata_sourced: 'Wikidata (sourced)', wikidata: 'Wikidata',
  wikidata_unsourced_traditional: 'unsourced Wikidata tradition',
};
const BIRTH_PREC = { millennium: 'to the millennium', century: 'to the century', decade: 'to the decade' };
const ADVISOR_LABEL = {
  agriculture: 'Agriculture', armee: 'Army', eau: 'Water and aqueducts', architecture: 'Architecture', geographie: 'Geography',
  ressources: 'Natural resources and mines', commerce: 'Trade', administration: 'Administration', religion: 'Religion',
};
/** Pipeline match codes → English. */
const MATCH = m => { if (!m) return '—'; if (m === 'pleiades_id') return 'same Pleiades ID'; const r = /^(?:name\+dist|nearest)<=(\d+)km$/.exec(m); if (r) return (m.startsWith('name') ? 'same name, ' : 'nearest, ') + `within ${r[1]} km`; return m; };
const LINK_BASIS = { mentioned: 'place named in the text', context: 'place implied by the passage’s context' };
const METRIC_LABEL = {
  n_buildings: 'buildings', n_hanson: 'Hanson entries', n_monuments: 'buildings (monuments layer)', by_kind: 'by type',
  max_capacity: 'max. capacity', mines_30km_n: 'mines within 30 km', quarries_30km_n: 'quarries within 30 km',
  production_30km_n: 'workshops within 30 km', saltworks_30km_n: 'saltworks within 30 km', n_aqueducts: 'aqueducts',
  aqueduct_km_hex: 'km of aqueduct in the hex', n_circus: 'circuses / hippodromes', n_baths: 'baths',
  annona_province: 'grain-supply (annona) province', months_per_year_josephus: 'months of grain per year (Josephus)', passages: 'passages',
  fleets: 'fleets', port_name: 'port', port_kind: 'port type', ports_5km_n: 'ports within 5 km', harbour_hanson: 'harbor in Hanson',
  shipwrecks_30km_n: 'shipwrecks within 30 km', n_cult_sites: 'cult sites', n_cult_layer: 'sites (cults layer)',
  named_sanctuaries: 'named sanctuaries', deities: 'deities', hoards_10km_n: 'hoards within 10 km',
  road_km: 'km of road in the hex', orbis_degree: 'ORBIS links', criteria_met: 'criteria met',
  legions_117: 'legions in 117', forts_10km_n: 'forts within 10 km', libraries: 'libraries',
  savants_born_le_117: 'scholars born by 117', savants_born_all: 'scholars (all periods)', capital_roles: 'roles',
  province: 'province', nearest_fort: 'nearest fort',
};

/** Aliases of source ids used in the city files → sources.json ids. */
const SRC_ALIAS = {
  mines: ['oxrep_mines', 'darmc_mines', 'oxrep_quarries'],
  shipwrecks: ['oxrep_shipwrecks', 'darmc_shipwrecks'],
  production_sites: ['epnet_rod', 'figlinae_hispanae', 'samian_research'],
  civ_cities: ['cities'],
  wikidata: ['wikidata_places'],
  build: [],
};

/** Status / sources / description of numeric fields (taken from explorer.json → dictionary once loaded). */
const FIELD = {
  civ_size: ['modeled', 'cities', 'Civ size 1–30: logarithmic rule on population (rules.json → cities.civ_size).'],
  area_ha: ['attested', 'cities', 'Inhabited area (ha) according to Hanson.'],
  inscriptions_n: ['inferred', 'inscriptions', 'LIRE Latin inscriptions assigned to the city (nearest city within 5 km).'],
  inscriptions_117_n: ['inferred', 'inscriptions', 'Of which the dating range includes 117.'],
  inscriptions_christian_n: ['inferred', 'inscriptions', 'Of which Christian (EDCS).'],
  occupations_mentions_n: ['inferred', 'inscriptions;kase2022_occupations', 'Total mentions of occupations.'],
  citizens_n_mentions: ['attested|inferred', 'inscriptions;kase2022_occupations', 'Mentions of status or trade (excluding women and unclassified).'],
  monuments_n: ['inferred', 'monuments', 'Buildings assigned to the city (nearest city within 5 km).'],
  spectacle_max_capacity: ['attested', 'monuments', 'Largest attested capacity (theater, amphitheater, circus, odeon).'],
  cult_sites_n: ['inferred', 'cult_sites', 'Distinct cult sites assigned to the city (within 5 km).'],
  cult_sites_active_117_n: ['inferred', 'cult_sites', 'Of which active in 117 (churches and monasteries are mostly later).'],
  forts_10km_n: ['inferred', 'forts', 'Forts, fortlets and towers within 10 km (all statuses).'],
  ports_5km_n: ['inferred', 'darmc_ports_degraauw', 'de Graauw entries within 5 km.'],
  port_dist_km: ['inferred', 'darmc_ports_degraauw', 'City–port distance.'],
  mines_30km_n: ['inferred', 'mines', 'Mines within 30 km (OxREP + DARMC); presence ≠ operation in 117.'],
  quarries_30km_n: ['inferred', 'oxrep_quarries', 'Quarries (Russell 2013) within 30 km.'],
  saltworks_30km_n: ['inferred', 'darmc_mines', 'Saltworks (DARMC) within 30 km.'],
  shipwrecks_30km_n: ['inferred', 'shipwrecks', 'Shipwrecks within 30 km (all dates).'],
  shipwrecks_30km_117_n: ['inferred', 'shipwrecks', 'Of which the dating range includes 117.'],
  hoards_10km_n: ['inferred', 'coin_hoards', 'CHRE hoards within 10 km; discovery bias.'],
  hoards_10km_near117_n: ['inferred', 'coin_hoards', 'Of which possibly closed 98–138.'],
  hoards_10km_coins: ['attested', 'coin_hoards', 'Total coins in these hoards.'],
  production_30km_n: ['inferred', 'production_sites', 'Workshops (EPNet, Figlinae Hispanae, Samian Research) within 30 km.'],
  orbis_days_from_rome: ['modeled', 'orbis', 'Days from Rome (ORBIS model, July, conditions c. AD 200).'],
  disasters_50km_n: ['inferred', 'disasters', 'Earthquakes, tsunamis, eruptions, epidemics (500 BC – AD 600) within 50 km.'],
  people_born_n: ['inferred', 'wikidata_people;dprr', 'People born here (Wikidata, DPRR), all periods.'],
  advisor_quotes_n: ['attested', 'advisors_texts', 'Ancient quotations linked to the city.'],
  wikidata_sitelinks: ['attested', 'wikidata_places', 'Number of Wikimedia editions (modern fame).'],
  christian_first_year: ['inferred', 'christian_communities', 'Earliest Christian attestation retained.'],
};

/* District icons (white glyph on a colored hex). */
export const DISTRICT = {
  campus: { color: '#3f73c4', path: 'M5 6.5 12 4l7 2.5v1H5zM6 9h1.6v6H6zm3.5 0h1.6v6H9.5zm3.4 0h1.6v6h-1.6zm3.5 0H18v6h-1.6zM4.5 16h15v1.6h-15z' },
  theatre: { color: '#a0459b', path: 'M4 9a8 8 0 0 1 16 0h-2.2a5.8 5.8 0 0 0-11.6 0zm1 2h3v6H5zm11 0h3v6h-3zm-5.5 1h3v5h-3z' },
  lieu_saint: { color: '#5aa0b8', path: 'M12 3.5 20 8H4zM5.5 9.2h2v6.6h-2zm3.7 0h2v6.6h-2zm3.6 0h2v6.6h-2zm3.7 0h2v6.6h-2zM4 16.8h16v1.7H4z' },
  camp: { color: '#b0413e', path: 'M12 3.5l6.5 2.4v5.2c0 4-2.8 6.6-6.5 8.4-3.7-1.8-6.5-4.4-6.5-8.4V5.9zm0 3.2-3.2 1.6 1 4.2L12 16l2.2-3.5 1-4.2z' },
  port: { color: '#2f8f8a', path: 'M11.2 4.5a1.8 1.8 0 1 1 1.6 0V7h2.5v1.5h-2.5v8.3a5.2 5.2 0 0 0 4.4-3.8l-1.4-.4 2.7-2.3.8 3.5-1.3-.4A6.7 6.7 0 0 1 12 18.6 6.7 6.7 0 0 1 6 13.4l-1.3.4.8-3.5 2.7 2.3-1.4.4a5.2 5.2 0 0 0 4.4 3.8V8.5H8.7V7h2.5z' },
  commerce: { color: '#d9a21f', path: 'M9 4h6v1.6l-1 .8v1.4c2.6 1 4 3.3 4 6.2 0 3-2.4 5-6 5s-6-2-6-5c0-2.9 1.4-5.2 4-6.2V6.4l-1-.8z' },
  industrie: { color: '#c8743a', path: 'M5 6.5 9.5 4l3 1.6-.9 1.6 6.8 9.8-1.8 1.2-6.8-9.8-1.6.9z' },
  aqueduc: { color: '#4b8fc9', path: 'M3.5 6h17v2.2h-17zm0 3.4h17V18h-2.6v-4a2.6 2.6 0 0 0-5.2 0v4h-1.4v-4a2.6 2.6 0 0 0-5.2 0v4H3.5z' },
  loisirs: { color: '#5d9a4a', path: 'M12 5c4.4 0 8 2.2 8 5v4c0 2.8-3.6 5-8 5s-8-2.2-8-5v-4c0-2.8 3.6-5 8-5zm0 2.2c-3.3 0-5.6 1.5-5.6 2.8S8.7 12.8 12 12.8s5.6-1.5 5.6-2.8S15.3 7.2 12 7.2z' },
  gouvernement: { color: '#8e2f68', path: 'M10.8 3.5h2.4v2h2.6v2.2h-2.6v11.8h-2.4V7.7H8.2V5.5h2.6zM6.5 8.5l1.7 1.2-1.2 7.8H5.2zm11 0 1.3 9h-1.8l-1.2-7.8z' },
  grenier: { color: '#9bab36', path: 'M11.3 19.5V9.8h1.4v9.7zM12 3.5c1.3 1.2 1.3 3 0 4.4-1.3-1.4-1.3-3.2 0-4.4zm-3.8 3c1.7.2 2.8 1.4 3 3.1-1.7-.2-2.8-1.4-3-3.1zm7.6 0c-.2 1.7-1.3 2.9-3 3.1.2-1.7 1.3-2.9 3-3.1zm-7.6 3.6c1.7.2 2.8 1.4 3 3.1-1.7-.2-2.8-1.4-3-3.1zm7.6 0c-.2 1.7-1.3 2.9-3 3.1.2-1.7 1.3-2.9 3-3.1z' },
};
const ICON_LEGION = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c1 0 1.6.8 1.6 1.7 0 .5-.2.9-.5 1.2l1.4 1.3 3.6-3.4c.4-.4 1.1-.1 1 .5l-.6 4.3 2.2-1.2c.5-.3 1 .3.7.8l-2.6 4.1c-.6 1-1.7 1.6-2.9 1.6h-1.7l.9 2.6 1.6.6c.4.2.4.8-.1.9l-2.4.4-.7 1.7-.7-1.7-2.4-.4c-.5-.1-.5-.7-.1-.9l1.6-.6.9-2.6H9.3c-1.2 0-2.3-.6-2.9-1.6L3.8 7.6c-.3-.5.2-1.1.7-.8l2.2 1.2-.6-4.3c-.1-.6.6-.9 1-.5l3.6 3.4 1.4-1.3c-.3-.3-.5-.7-.5-1.2C10.4 3.8 11 3 12 3z" fill="currentColor"/></svg>';
const ICON_FLEET = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.2 4.5a1.8 1.8 0 1 1 1.6 0V7h2.5v1.5h-2.5v8.3a5.2 5.2 0 0 0 4.4-3.8l-1.4-.4 2.7-2.3.8 3.5-1.3-.4A6.7 6.7 0 0 1 12 18.6 6.7 6.7 0 0 1 6 13.4l-1.3.4.8-3.5 2.7 2.3-1.4.4a5.2 5.2 0 0 0 4.4 3.8V8.5H8.7V7h2.5z" fill="currentColor"/></svg>';
const HEX_PATH = 'M12 1.2 21.4 6.6v10.8L12 22.8 2.6 17.4V6.6z';
function districtIcon(id, size = 26) {
  const d = DISTRICT[id] || { color: '#8a6430', path: 'M8 8h8v8H8z' };
  return `<svg class="cv-dicon" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${HEX_PATH}" fill="${d.color}" stroke="rgba(255,240,210,.55)" stroke-width="1"/><g transform="translate(2.4 2.4) scale(.8)"><path d="${d.path}" fill="#fff" fill-opacity=".95"/></g></svg>`;
}

/* City View tabs: five, sources second. Each composite tab stacks the former sections (renderers kept below). */
const TABS = [
  { id: 'apercu', label: 'Overview' },
  { id: 'ancient_sources', label: 'Ancient Sources' },
  { id: 'districts', label: 'Districts & Monuments' },
  { id: 'people', label: 'Army & People', radius: 10 },
  { id: 'data', label: 'Data & Sources', radius: 30 },
];
const TAB_IDS = new Set(TABS.map(t => t.id));

/* ------------------------------------------------------------------ */
/* Search: name normalization                                          */
/* ------------------------------------------------------------------ */
const validName = s => !!s && !/^(unknown|unlocated|inconnue?|\?+)$/i.test(String(s).trim()); // also rejects legacy French "inconnu(e)"
function norm(s) {
  return String(s ?? '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/* ------------------------------------------------------------------ */
/* Module                                                              */
/* ------------------------------------------------------------------ */
/** @param {any} RC global object (window.RC) */
export function init(RC) {
  const U = RC.util;
  const { h, mount, caveat, fmtNum, fmtYear, badge, sourceLinks, sourceLink, esc } = U;
  const D = RC.data;

  ensureStylesheet();

  let currentTab = 'apercu';
  try { const t = localStorage.getItem('romaciv.cv.tab'); if (TAB_IDS.has(t)) currentTab = t; } catch (e) { /* storage unavailable */ }
  // computed ranks (pipeline/build_ranks.py → data/detail/ranks.json), loaded once
  let RANKS = null;
  const ranksReady = RC.load('detail/ranks').then(j => (RANKS = j)).catch(() => null);
  let renderTok = 0;
  let current = null;           // {id, c (cities.json entry), d (detail file)}
  let advisorQuotes = null;     // Map id → full quotation (advisors.json)

  // Population rank (1 = most populous) and size order (cities.json order).
  // v7 polish: one rank basis everywhere in the City View (navigation, population stat): population, then Civ size
  const ORDER = D.cities.cities.slice().sort((a, b) => (b.pop ?? -1) - (a.pop ?? -1) || (b.size || 0) - (a.size || 0) || (a.id < b.id ? -1 : 1)).map(c => c.id);
  const ORDER_POS = new Map(ORDER.map((id, i) => [id, i]));
  const popRank = new Map();
  { const byId = new Map(D.cities.cities.map(c => [c.id, c])); ORDER.forEach((id, i) => { if (byId.get(id)?.pop != null) popRank.set(id, i + 1); }); }
  const nWithPop = popRank.size;
  const wondersByCity = new Map();
  for (const w of D.wonders?.wonders || []) {
    const cid = w.city?.city_id; if (!cid) continue;
    if (!wondersByCity.has(cid)) wondersByCity.set(cid, []);
    wondersByCity.get(cid).push(w);
  }
  const unitsByCity = new Map();
  for (const u of D.units?.units || []) {
    if (!u.city_id) continue;
    if (!unitsByCity.has(u.city_id)) unitsByCity.set(u.city_id, []);
    unitsByCity.get(u.city_id).push(u);
  }
  // Load the Explorer dictionary (column descriptions) in the background — optional.
  RC.load('explorer').catch(() => null);

  /* ---------------- provenance ---------------- */
  const RANK = { attested: 0, inferred: 1, modeled: 2 };
  /** Normalized status: 'attested+inferred' / 'inferred|modeled' → the least certain, with a note. */
  function normStatus(s, fallback = 'inferred') {
    if (!s) return { status: fallback, note: null };
    const parts = [...new Set(String(s).split(/[+|]/).map(x => x.trim()).filter(x => x in RANK))];
    if (!parts.length) return { status: fallback, note: null };
    if (parts.length === 1) return { status: parts[0], note: null };
    const worst = parts.sort((a, b) => RANK[b] - RANK[a])[0];
    return { status: worst, note: 'Mixed status: ' + parts.map(p => U.STATUS[p]?.label || p).join(' + ') + '.' };
  }
  /** Source ids known to sources.json (aliases resolved, duplicates removed). */
  function srcIds(src) {
    const out = [];
    for (const raw of U.sourceIds(Array.isArray(src) ? src.map(x => (x && typeof x === 'object') ? x.id : x) : src)) {
      for (const id of String(raw).split('|')) {
        const ids = SRC_ALIAS[id] || [id];
        for (const x of ids) if (D.sourceById.has(x) && !out.includes(x)) out.push(x);
      }
    }
    return out;
  }
  function B(status, sources, note, fallback) {
    const st = normStatus(status, fallback);
    return badge(st.status, { sources: srcIds(sources), note: [st.note, note].filter(Boolean).join('\n') || undefined });
  }
  function fieldInfo(key) {
    const f = FIELD[key] || [];
    const dict = D.explorer?.dictionary?.[key];
    return { status: f[0] || dict?.status, sources: f[1] || dict?.source, desc: dict?.description || f[2] };
  }
  /** Value of a cities_master / civ_cities field with its badge (status + sources + description). */
  function F(key, v, unit, opts = {}) {
    const fi = fieldInfo(key);
    const txt = v === null || v === undefined ? '—' : (opts.fmt ? opts.fmt(v) : fmtNum(v, opts.digits)) + (unit ? ' ' + unit : '');
    return h('span.cv-val', h('b', txt), ' ', B(opts.status || fi.status, opts.sources || fi.sources, opts.note || fi.desc));
  }
  /** Stat block (value + label) with badge. */
  function stat(key, v, label, unit, opts = {}) {
    const fi = fieldInfo(key);
    return h('div.stat.cv-stat',
      h('span.stat__v', v === null || v === undefined ? '—' : (opts.fmt ? opts.fmt(v) : fmtNum(v, opts.digits)), unit ? h('small', ' ' + unit) : null),
      h('span.stat__k', label, ' ', B(opts.status || fi.status, opts.sources || fi.sources, opts.note || fi.desc)));
  }
  const km = v => v === null || v === undefined ? '' : `${fmtNum(v, v < 10 ? 1 : 0)} km`;
  const ext = (href, label, tip) => href ? h('a.cv-ext', { href, target: '_blank', rel: 'noopener', 'data-tip': tip || href }, label) : null;
  const section = (title, ...kids) => h('section.section.cv-section', h('h3.section__title', title), ...kids);
  const empty = text => h('p.cv-empty', text);
  const pct = v => v === null || v === undefined ? '—' : fmtNum(v * 100, v * 100 < 10 ? 1 : 0) + '%';
  function srcFromRef(ref) {
    // "enwiki:Circus Maximus@1380672790" / "wikidata:P1083" → readable text
    if (!ref) return null;
    const m = String(ref).match(/^enwiki:(.+?)@(\d+)$/);
    if (m) return { label: `Wikipedia: ${m[1]}`, href: `https://en.wikipedia.org/w/index.php?oldid=${m[2]}` };
    const w = String(ref).match(/^wikidata:(P\d+)$/);
    if (w) return { label: `Wikidata ${w[1]}`, href: null };
    if (/^https?:/.test(ref)) return { label: ref, href: ref };
    return { label: ref, href: null };
  }
  function splitList(arr, dict) {
    return [...new Set((arr || []).flatMap(x => String(x).split(';')).map(x => x.trim()).filter(Boolean))].map(x => dict[x] || x);
  }
  function wdLink(qid, label = 'Wikidata') { return qid ? ext(`https://www.wikidata.org/wiki/${qid}`, label, `Wikidata ${qid}`) : null; }
  function wpLink(qid) { return qid ? ext(`https://www.wikidata.org/wiki/Special:GoToLinkedPage/enwiki/${qid}`, 'Wikipedia', 'English Wikipedia article (via Wikidata; missing if no article exists)') : null; }

  /* ---------------- panel ---------------- */
  RC.registerPanel('city', {
    title: p => D.cityById.get(p?.id)?.name || 'City View',
    side: 'right',
    bodyClass: 'cv-body',
    async render(el, p) {
      const tok = ++renderTok;
      const c = D.cityById.get(p?.id);
      if (!c) { mount(el, caveat(`Unknown city: ${p?.id ?? '—'}`)); return; }
      queueMicrotask(() => ensureVisible(c));
      mount(el, navBar(c), heroSkeleton(c));
      let d;
      try { d = await RC.loadCity(c.id); }
      catch (err) { if (tok === renderTok) mount(el, navBar(c), caveat(`City details not found: ${err.message}`)); return; }
      if (tok !== renderTok) return;
      current = { id: c.id, c, d };
      learnNames(c.id, d);
      RC.setPanelTitle('right', d.name_display || c.name);
      const tabsEl = h('div.tabs.cv-tabs', { role: 'tablist', 'aria-label': 'City sections' });
      const panelEl = h('div.cv-tabpanel', { role: 'tabpanel' });
      const counts = tabCounts(c, d);
      for (const t of TABS) {
        const n = counts[t.id];
        tabsEl.append(h('button.tab.cv-tab', {
          role: 'tab', 'aria-selected': String(t.id === currentTab), dataset: { tab: t.id },
          class: n === 0 ? 'is-empty' : null,
          onclick: () => selectTab(t.id, tabsEl, panelEl),
        }, t.label, n ? h('span.cv-tab__n', fmtCompactInt(n)) : null));
      }
      mount(el, navBar(c), hero(c, d), caveatsBlock(c, d), tabsEl, panelEl);
      renderTab(panelEl);
      updateOverlay();
      // bring the selected tab into view horizontally only (scrollIntoView would also scroll the panel body down)
      { const sel = tabsEl.querySelector('[aria-selected="true"]'); if (sel && sel.offsetLeft + sel.offsetWidth > tabsEl.clientWidth) tabsEl.scrollLeft = sel.offsetLeft - 12; }
      const body0 = RC.panelBody('right'); if (body0) body0.scrollTop = 0;
    },
    onClose() { current = null; renderTok++; RC.map?.removeOverlay('cityview-radius'); RC.emit('district:hover', null); },
  });

  function fmtCompactInt(n) { return n >= 10000 ? U.fmtCompact(n) : fmtNum(n, 0); }
  /** 1 → "1st", 22 → "22nd", 1,013 → "1,013th". */
  const ordinal = n => { const sfx = ['th', 'st', 'nd', 'rd'], v = n % 100; return fmtNum(n, 0) + (sfx[(v - 20) % 10] || sfx[v] || sfx[0]); };
  const cityCaveats = () => D.cities.caveats_en || D.cities.caveats_fr || {};

  function selectTab(id, tabsEl, panelEl) {
    currentTab = id;
    try { localStorage.setItem('romaciv.cv.tab', id); } catch (e) { /* ignored */ }
    tabsEl.querySelectorAll('.cv-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
    renderTab(panelEl);
    updateOverlay();
    const body = RC.panelBody('right');
    if (body && tabsEl.offsetTop < body.scrollTop) body.scrollTop = Math.max(0, tabsEl.offsetTop - 4);
  }
  function renderTab(panelEl) {
    if (!current) return;
    const { c, d } = current;
    const fn = TAB_VIEW[currentTab] || TAB_VIEW.apercu;
    try {
      const r = fn(c, d, panelEl);
      if (r && typeof r.then === 'function') {
        mount(panelEl, h('div.placeholder', 'Loading…'));
        const id = c.id, tab = currentTab;
        r.then(nodes => { if (current?.id === id && currentTab === tab) mount(panelEl, nodes); })
          .catch(err => mount(panelEl, caveat(`Error: ${err.message}`)));
      } else mount(panelEl, r);
    } catch (err) {
      console.error('[cityview]', err);
      mount(panelEl, caveat(`Could not display this tab: ${err.message}`));
    }
  }

  function tabCounts(c, d) {
    const m = d.master || {};
    const rs = RC.research?.cityCount(c.id);
    return {
      apercu: null,
      ancient_sources: rs == null ? null : rs + (m.advisor_quotes_n || 0),
      districts: (d.districts_json || []).length + (m.monuments_n || 0) + (wondersByCity.get(c.id)?.length || 0),
      people: (m.legions_117_json?.length || 0) + (m.fleets_json?.length || 0) + (m.people_top10_json || []).length,
      data: (d.sources_cited || []).length,
    };
  }

  /* ---------------- map: visibility, radius overlay ---------------- */
  function ensureVisible(c) {
    const map = RC.map; if (!map || !c) return;
    const v = map.viewInfo();
    const [sx, sy] = v.lonLatToScreen(c.lon, c.lat);
    const mobile = innerWidth <= 720;
    const right = !mobile && document.body.classList.contains('has-right') ? (document.getElementById('panel-right')?.offsetWidth || 0) : 0;
    const left = !mobile && document.body.classList.contains('has-left') ? (document.getElementById('panel-left')?.offsetWidth || 0) : 0;
    const bottom = document.body.classList.contains('has-bottom') ? (document.getElementById('panel-bottom')?.offsetHeight || 0) : 0;
    const m = 48;
    if (v.hexPx < 12 || sx < left + m || sx > v.width - right - m || sy < m || sy > v.height - bottom - m) map.flyToCity(c.id);
  }
  function updateOverlay() {
    const map = RC.map; if (!map) return;
    const tab = TABS.find(t => t.id === currentTab);
    if (!current || !tab?.radius) { map.removeOverlay('cityview-radius'); return; }
    const { lon, lat } = current.c, r = tab.radius;
    map.addOverlay('cityview-radius', (ctx, view) => {
      const [x, y] = view.lonLatToScreen(lon, lat);
      const rad = r * 1000 * view.k;   // LAEA: local scale ≈ 1 (approximate circle)
      if (rad < 4 || rad > 6000) return;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(226, 187, 114, .08)'; ctx.fill();
      ctx.setLineDash([6, 5]); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(226, 187, 114, .85)'; ctx.stroke();
      ctx.setLineDash([]);
      if (rad > 28) {
        ctx.font = '600 11px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        const label = `${r} km`;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(15, 10, 6, .8)'; ctx.strokeText(label, x, y - rad - 3);
        ctx.fillStyle = '#f1e2bd'; ctx.fillText(label, x, y - rad - 3);
      }
    });
  }

  /* ---------------- previous / next navigation ---------------- */
  function navList(id) {
    const hl = RC.state.highlight;
    if (hl && hl.length > 1 && hl.includes(id)) return { list: hl, label: 'selection' };
    return { list: ORDER, label: 'by population' };
  }
  function step(id, delta) {
    const { list } = navList(id);
    const i = list === ORDER ? ORDER_POS.get(id) : list.indexOf(id);
    if (i === undefined || i < 0) return;
    const j = (i + delta + list.length) % list.length;
    RC.selectCity(list[j], { fly: true });
  }
  function navBar(c) {
    const { list, label } = navList(c.id);
    const i = list === ORDER ? ORDER_POS.get(c.id) : list.indexOf(c.id);
    return h('div.cv-nav',
      h('button.btn.btn--ghost.btn--small', { onclick: () => step(c.id, -1), title: 'Previous city ([)', 'aria-label': 'Previous city' }, '‹ Prev'),
      h('span.cv-nav__pos', { 'data-tip': label === 'by population' ? 'Rank in the city list sorted by population (cities.json; same basis as the population rank)' : 'Position in the highlighted selection (Explorer, Advisors…)' },
        `${fmtNum(i + 1, 0)} / ${fmtNum(list.length, 0)} `, h('span.muted', label)),
      h('button.btn.btn--ghost.btn--small', { onclick: () => step(c.id, +1), title: 'Next city (])', 'aria-label': 'Next city' }, 'Next ›'),
    );
  }

  /* ---------------- (a) header ---------------- */
  function heroSkeleton(c) {
    return h('div.cv-hero.cv-hero--noimg',
      h('div.cv-hero__text', h('div.cv-hero__name', c.name), c.name_la && c.name_la !== c.name ? h('div.cv-hero__la', c.name_la) : null),
      h('div.placeholder', 'Loading city details…'));
  }
  function sizeRange(size) {
    const table = D.rules?.cities?.civ_size?.table || [];
    const i = table.findIndex(r => r.size === size);
    if (i < 0) return null;
    const lo = table[i].pop_min, hi = table[i + 1] ? table[i + 1].pop_min - 1 : null;
    return hi ? `${fmtNum(lo, 0)} – ${fmtNum(hi, 0)} inhabitants` : `≥ ${fmtNum(lo, 0)} inhabitants`;
  }
  function legalLabel(s) {
    if (!s) return null;
    const q = s.endsWith('?'); const base = s.replace(/\?$/, '');
    return (LEGAL[base] || base) + (q ? ' (uncertain)' : '');
  }
  /** "c. 410,000": rounded population (2 significant digits above 10,000). */
  function roundPop(v) {
    if (v == null) return null;
    // v7 polish: 2 significant figures (c. 58,000, c. 4,100): the estimates are not precise to the unit
    if (v < 100) return Math.round(v / 10) * 10;
    const step = Math.pow(10, Math.floor(Math.log10(v)) - 1);
    return Math.round(v / step) * step;
  }
  const POP_STATUS_LABEL = { attested: 'published estimate', inferred: 'estimate (inferred)', modeled: 'modeled (see note)' };
  /** Gold rank medallions (ranks.json, computed). */
  function medals(c) {
    const R = RANKS?.cities?.[c.id]; if (!R) return null;
    const M = RANKS.metrics || {};
    const out = [];
    const medal = (key, label, extraTip) => {
      const v = R[key]; if (!v) return null;
      const [val, rk] = v; const n = M[key]?.n;
      return h('div.cv-medal', { class: rk <= 3 ? 'is-top' : rk <= 20 ? 'is-high' : null,
        'data-tip': `${M[key]?.label || label}: ${fmtNum(val, 0)} — rank ${fmtNum(rk, 0)} of ${fmtNum(n, 0)} cities.\nComputed from ${M[key]?.source || 'the city table'} (ranks.json).${extraTip ? '\n' + extraTip : ''}` },
        h('span.cv-medal__disc', h('small', '#'), fmtNum(rk, 0)), h('span.cv-medal__l', label));
    };
    if (R.pop) out.push(medal('pop', 'by population'));
    const rest = ['monuments', 'authors', 'inscr', 'notes', 'wrecks'].filter(k => R[k] && R[k][0] > 0 && M[k]?.n)
      .sort((a, b) => R[a][1] / M[a].n - R[b][1] / M[b].n).slice(0, 2);
    const LBL = { monuments: 'monuments', authors: 'ancient authors', inscr: 'inscriptions', notes: 'in the sources', wrecks: 'shipwrecks nearby' };
    for (const k of rest) out.push(medal(k, LBL[k], k === 'authors' && R.author_list ? `Authors: ${R.author_list.join(', ')}` : null));
    if (R.prov_rank_pop && R.prov) out.push(h('div.cv-medal.cv-medal--prov', { 'data-tip': `Rank by population among the ${R.prov_rank_pop[1]} cities of ${R.prov} with a population (computed, ranks.json).` },
      h('span.cv-medal__disc', h('small', '#'), fmtNum(R.prov_rank_pop[0], 0)), h('span.cv-medal__l', `in ${R.prov}`)));
    return out.filter(Boolean).length ? h('div.cv-medals', out.filter(Boolean)) : null;
  }
  /** One STANDOUT sentence: the citizens' highlight if any, else the metric furthest above the median city (computed). */
  function standout(c, d) {
    const hl = U.tx(d, 'citizens_highlight') || RC.stories?.data?.()?.city_meta?.[c.id]?.standout;
    if (hl) return h('p.cv-standout', h('span.cv-standout__k', 'Standout'), hl, ' ', B(d.citizens_status === 'ok' ? 'attested' : 'inferred', 'inscriptions;kase2022_occupations'));
    const R = RANKS?.cities?.[c.id]; if (!R) return null;
    const M = RANKS.metrics || {};
    const PHRASE = { notes: v => `${fmtNum(v, 0)} facts about it in the ancient sources research`, monuments: v => `${fmtNum(v, 0)} recorded monuments`, inscr: v => `${fmtNum(v, 0)} Latin inscriptions`, wrecks: v => `${fmtNum(v, 0)} shipwrecks within 30 km`, hoards: v => `${fmtNum(v, 0)} coin hoards within 10 km`, authors: v => `${fmtNum(v, 0)} ancient authors mention it` };
    let best = null;
    for (const k of Object.keys(PHRASE)) {
      const v = R[k]?.[0], med = M[k]?.median; if (!v || !med) continue;
      const ratio = v / med; if (ratio < 2.5) continue;
      if (!best || ratio > best.ratio) best = { k, v, ratio };
    }
    if (!best) return null;
    return h('p.cv-standout', h('span.cv-standout__k', 'Standout'), `${PHRASE[best.k](best.v)} — ×${fmtNum(best.ratio, best.ratio < 10 ? 1 : 0)} the median city.`, ' ',
      h('span.cv-computed', { 'data-tip': `Computed: value ÷ median of the cities with a value > 0 (${fmtNum(M[best.k].median, 1)}). Source: ${M[best.k].source}.` }, 'computed'));
  }
  /** In-period picture: the map itself at the city (hexPx ≈ 120), cached per city. */
  const snapCache = new Map();
  function renderFigure(c) {
    const fig = h('figure.cv-hero__render', h('div.cv-hero__snap'), h('figcaption', 'The city as drawn on this map, AD 117 ', badge('modeled', { note: 'Map render: terrain, town fabric and decor are modeled; monuments, walls and harbours only where attested (see "?").' })));
    const put = src => { const cv = document.createElement('canvas'); cv.width = src.width; cv.height = src.height; cv.getContext('2d').drawImage(src, 0, 0); cv.className = 'cv-hero__cv'; fig.firstChild.replaceChildren(cv); };
    if (snapCache.has(c.id)) put(snapCache.get(c.id));
    else setTimeout(() => {
      if (!fig.isConnected || !RC.map?.snapshot) return;
      // wait for the fly-to to land: the snapshot renders the map synchronously
      const go = () => { if (!fig.isConnected) return; if (RC.map.isAnimating?.()) { setTimeout(go, 120); return; }
        const snap = RC.map.snapshot(c.lon, c.lat, 120, 420, 220); if (!snap) return; snapCache.set(c.id, snap); if (snapCache.size > 24) snapCache.delete(snapCache.keys().next().value); put(snap); };
      go();
    }, 60);
    return fig;
  }
  function hero(c, d) {
    const m = d.master || {};
    // v7 polish: the period Latin short name (unique, no source disambiguators) as title, the modern name as subtitle
    const modern = d.name_modern || c.name_modern || null;
    const latin = null;
    const size = d.civ_size;
    const sizeHex = h('div.cv-size', {
      'data-tip': size ? `Civ size ${size} (modeled): ${D.rules?.cities?.civ_size?.formula || ''}\nBracket: ${sizeRange(size) || '—'}` : 'No Civ size (no population, or city not active in 117)',
    }, h('span', size ?? '—'));

    const head = h('div.cv-hero__text',
      h('div.cv-hero__row', sizeHex,
        h('div.cv-hero__names',
          h('div.cv-hero__name', d.name_display || c.name),
          modern && modern !== (d.name_display || c.name) ? h('div.cv-hero__sub', h('span', { 'data-tip': `Modern / English name${d.name_latin && d.name_latin !== d.name_display ? `\nSource toponym (Hanson): ${d.name_latin}` : ''}` }, modern)) : null)),
      U.tx(d, 'nickname') ? h('div.cv-nick',
        d.nickname_district ? h('span', { html: districtIcon(d.nickname_district, 20) }) : null,
        h('span.cv-nick__t', '“', U.tx(d, 'nickname'), '”'), ' ', B(d.nickname_status, srcIds((d.districts_json || []).find(x => x.id === d.nickname_district)?.sources || 'cities'), 'Nickname chosen by the rule rules.json → cities.nickname'),
        U.tx(d, 'nickname_evidence') ? h('div.cv-nick__ev', 'Evidence: ', U.tx(d, 'nickname_evidence')) : null) : null,
    );

    const civic = [];
    const legal = legalLabel(m.legal_status_hanson);
    if (legal) civic.push(h('span.chip.chip--purple', { 'data-tip': 'Civic status according to Hanson — undated (may be later than 117).' }, legal, ' ', B('attested', 'cities', 'Undated status')));
    for (const r of m.capital_roles || []) civic.push(h('span.chip.chip--bronze', { 'data-tip': `Role according to Hanson (undated): "${r}".` }, civicLabel(r)));
    for (const r of m.rights || []) civic.push(h('span.chip', { 'data-tip': `Rights and privileges according to Hanson (undated): "${r}".` }, civicLabel(r)));
    if (d.in_empire_117 === false) civic.push(h('span.chip', 'outside the Empire in 117'));

    const popNote = d.pop_status === 'modeled' ? (m.pop_note || 'modeled population (no published estimate)') : (m.pop_note || 'published estimate');
    const rank = popRank.get(c.id);
    const rp = roundPop(d.pop_est);
    const stats = h('div.cv-hero__stats',
      h('div.stat.cv-stat',
        h('span.stat__v', rp != null ? [h('small', 'c. '), fmtNum(rp, 0)] : '—'),
        h('span.stat__k', 'Population ', d.pop_est != null ? B(d.pop_status, 'cities', `${popNote}\nUnrounded value: ${fmtNum(d.pop_est, 0)}`) : null),
        d.pop_est != null ? h('span.cv-stat__sub', POP_STATUS_LABEL[d.pop_status] || d.pop_status, rank ? ` · ${ordinal(rank)} of ${fmtNum(nWithPop, 0)}` : '') : h('span.cv-stat__sub', 'no data')),
      h('div.stat.cv-stat',
        h('span.stat__v', size ?? '—'),
        h('span.stat__k', 'Civ size ', size ? B(d.civ_size_status || 'modeled', 'cities', D.rules?.cities?.civ_size?.formula) : null),
        h('span.cv-stat__sub', size ? `range ${sizeRange(size)}` : 'not assigned')),
      daysStat(d, m),
    );
    const prov = h('div.cv-hero__prov',
      h('span', { 'data-tip': 'Province according to Hanson (source label)' }, d.province || m.province_hanson || '—'),
      h('button.cv-lenslink', { type: 'button', 'data-tip': 'Province notes (ancient sources)', onclick: () => { const id = m.province_dare_id || (D.provinces?.features || []).find(f => f.properties.name === m.province_dare)?.properties.id; if (id) RC.openPanel('province', { id }); } }, 'province'));
    const medalEl = h('div.cv-medals-slot', medals(c));
    if (!RANKS) ranksReady.then(() => { const m2 = medals(c); if (m2 && medalEl.isConnected) medalEl.replaceChildren(m2); const s2 = standout(c, d); if (s2 && standEl.isConnected && !standEl.firstChild) standEl.replaceChildren(s2); });
    const standEl = h('div.cv-standout-slot', standout(c, d));
    return h('div.cv-hero', renderFigure(c), head, medalEl, standEl, areaLine(c), civic.length ? h('div.cv-chips', civic) : null, prov, stats);
  }
  /** Collapsed "Today" block: modern photo, modern name and country, web links (kept out of the AD 117 hero). */
  function todayBlock(c, d) {
    const m = d.master || {};
    const img = m.image_url && !window.ROMACIV_NO_EXT_IMG ? m.image_url.replace(/^http:/, 'https:') + '?width=400' : null;
    const commonsPage = m.image_file ? 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(m.image_file.replace(/ /g, '_')) : null;
    const modern = validName(m.name_modern_hanson) && ![d.name_display, d.name_latin].includes(m.name_modern_hanson) ? m.name_modern_hanson : null;
    const country = m.country ? (COUNTRY[m.country] || m.country) : null;
    const det = h('details.cv-today', h('summary', 'Today', modern || country ? h('span.muted', ` — ${[modern, country].filter(Boolean).join(', ')}`) : null));
    let filled = false;
    det.addEventListener('toggle', () => {
      if (!det.open || filled) return; filled = true;
      det.append(
        img ? h('figure.cv-today__fig', h('img', { src: img, alt: `${d.name_display} today — Wikimedia Commons`, loading: 'lazy', decoding: 'async', onerror: e => e.target.closest('figure')?.remove() }),
          h('figcaption', ext(commonsPage, 'Photo: Wikimedia Commons', `${m.image_file}\nLicense specific to the file (see the Commons page)`))) : null,
        modern || country ? h('p.small', 'Modern place: ', h('b', modern || '—'), country ? ` (${country})` : '', ' ', B('attested', 'cities', 'Modern name (Hanson) and country (Hanson / Wikidata)')) : null,
        m.unesco_whs ? h('p.small', 'Part of a UNESCO World Heritage Site ', B('attested', 'wikidata_places')) : null,
        U.tx(m, 'wikidata_desc') ? h('p.small.muted', 'Wikidata: ', U.tx(m, 'wikidata_desc')) : null,
        h('div.cv-links',
          ext(m.enwiki, 'Wikipedia', 'Wikipedia article (English)'),
          !m.enwiki ? ext(m.frwiki, 'Wikipedia (fr)', 'Wikipedia article (French; no English article linked)') : null,
          m.pleiades_id ? ext(`https://pleiades.stoa.org/places/${m.pleiades_id}`, 'Pleiades', `Pleiades ${m.pleiades_id} (match: ${MATCH(m.pleiades_match)})`) : null,
          wdLink(m.wikidata_id),
          m.barrington_ref ? h('span.chip', { 'data-tip': 'Barrington Atlas reference (map, grid square)' }, 'Barrington ', m.barrington_ref) : null));
    });
    return det;
  }
  /** Wonder card thumbnail: the in-period sprite of the map, not a modern photo. */
  function wonderThumb(w) {
    try { const cv = SP.getWonderSprite?.(w, 72); if (!cv) return null; const out = document.createElement('canvas'); out.width = cv.width; out.height = cv.height; out.getContext('2d').drawImage(cv, 0, 0); out.className = 'cv-wonder__img'; out.style.width = `${cv.cssW || 72}px`; out.style.height = `${cv.cssH || 72}px`; return out; }
    catch { return null; }
  }

  /** Header: number of hexes in the urban area (metro.json, via citylayer → RC.areaInfo); hover = highlighted area. */
  function areaLine(c) {
    const el = h('div.cv-area');
    const fill = () => {
      const info = RC.areaInfo?.(c.id);
      if (!info) {
        // metro.json loaded (RC.map.detail) but no entry: inactive city or no area — say so instead of "loading…" forever
        if (RC.map?.detail?.metro || c.active_117 === false) { el.replaceChildren(h('span.muted', c.active_117 === false ? 'No urban area (not a city in 117).' : 'No modeled urban area.')); return true; }
        el.replaceChildren(h('span.muted', 'Urban area: loading…')); return false;
      }
      const [a, b, s] = info.pos;
      const owner = info.inOther ? D.cityById.get(info.owner) : null;
      el.replaceChildren(
        h('span.cv-area__hex', { html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.2 21.4 6.6v10.8L12 22.8 2.6 17.4V6.6z" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>' }),
        h('b.cv-area__n', {
          tabindex: 0, 'data-tip': 'Hover to highlight the area on the map.\nArea = the city’s hex + ring 1 if ≥ 30,000 inhabitants + ring 2 if ≥ 100,000 (published rule; details under "?").',
          onmouseenter: () => RC.emit('district:hover', { city: c.id, district: null }), onmouseleave: () => RC.emit('district:hover', null),
          onfocus: () => RC.emit('district:hover', { city: c.id, district: null }), onblur: () => RC.emit('district:hover', null),
        }, `${info.n} hex${info.n > 1 ? 'es' : ''}`),
        owner ? ` within ${owner.name}’s area` : ' of urban area', ' ', B('modeled', 'cities;hyde32', 'Modeled urban area (metro.json)'),
        a + b + s ? h('span.cv-area__pos', ` · districts: ${a ? `${a} on located evidence` : ''}${a && (b || s) ? ', ' : ''}${b ? `${b} moved in` : ''}${b && s ? ', ' : ''}${s ? `${s} schematic` : ''}`) : null);
      return true;
    };
    if (!fill()) RC.once('map:detail', fill);
    return el;
  }
  const dHover = (cid, did) => ({ onmouseenter: () => RC.emit('district:hover', { city: cid, district: did }), onmouseleave: () => RC.emit('district:hover', null) });

  function caveatsBlock(c, d) {
    const m = d.master || {}; const CF = cityCaveats();
    const out = [];
    const not117 = U.tx(d, 'not_117') || c.not_117;
    if (not117) out.push(caveat(not117));
    if (m.coord_approx || c.coord_approx) out.push(caveat(`Approximate position: ${String(m.coord_note || 'ambiguous Hanson coordinates').replace(/^(?:position approximative|approximate position)\s*:\s*/i, '')}. The "?" marker on the map flags it.`));
    if (d.pop_est != null && d.pop_status === 'modeled') out.push(caveat('Modeled population (no published estimate): area → population law calibrated on Hanson.', 'info'));
    if (d.in_empire_117 === false) out.push(caveat('City outside the AWMC extent of the Empire in 117: shown for context.', 'info'));
    if (!out.length) return null;
    return h('div.cv-caveats', out, CF.active_117 && not117 ? h('p.xsmall.muted', 'Hanson dates are coarse (date of urban status).') : null);
  }

  /** Days from Rome (cities.json → days_from_rome: ORBIS / Itinerarium research, with its status and reference). */
  function daysStat(d, m) {
    const v = d.days_from_rome ?? m.orbis_days_from_rome;
    const lens = D.lensByKey.has('orbis');
    const note = [d.days_from_rome_ref ? `Reference: ${d.days_from_rome_ref}` : null, 'Fastest journey from Rome in the ORBIS network (July, conditions c. AD 200; road, river and sea).'].filter(Boolean).join('\n');
    return h('div.stat.cv-stat',
      h('span.stat__v', v == null ? '—' : fmtNum(v, v < 10 ? 1 : 0), v != null ? h('small', ' days') : null),
      h('span.stat__k', 'From Rome ', B(d.days_from_rome_status || 'modeled', d.days_from_rome_source || 'orbis', note),
        lens ? h('button.cv-lenslink', { type: 'button', title: 'Show the Days from Rome (ORBIS) lens', onclick: () => RC.setLens('orbis') }, 'lens') : null));
  }

  /* ---------------- onglets ---------------- */
  const TAB_RENDER = {
    /* Overview */
    apercu(c, d) {
      const m = d.master || {};
      const yields = d.hex ? U.yieldsRow(d.hex, { status: 'modeled', sources: srcIds(['hyde32', 'naturalearth10m', 'monuments', 'cult_sites', 'coin_hoards', 'oxrep_mines']) }) : null;
      return [
        U.tx(d, 'description') ? h('p.lead.cv-desc', U.tx(d, 'description'), ' ', B(d.status, d.sources, 'Template sentence filled from sourced columns (rules.json → cities.description).')) : null,
        (d.districts_json || []).length ? section('Districts',
          h('div.cv-dchips', (d.districts_json || []).map(x => h('button.cv-dchip', {
            onclick: () => clickTab('districts'), 'data-tip': (U.tx(x, 'evidence') || U.tx(x, 'label')) + '\nHover: the district’s hex on the map.', ...dHover(c.id, x.id),
          }, h('span', { html: districtIcon(x.id, 20) }), U.tx(x, 'label'))))) : null,
        section('By the numbers', h('div.cv-grid',
          stat('inscriptions_n', m.inscriptions_n, 'Latin inscriptions'),
          stat('monuments_n', m.monuments_n, 'Buildings'),
          stat('cult_sites_n', m.cult_sites_n, 'Cult sites'),
          daysStat(d, m),
          stat('people_born_n', d.people_born_n, 'People born here'),
          stat('advisor_quotes_n', m.advisor_quotes_n, 'Ancient quotations'),
        )),
        U.tx(d, 'citizens_highlight') ? section('Citizens', h('p.cv-highlight', U.tx(d, 'citizens_highlight'), ' ', B(d.citizens_status === 'ok' ? 'attested' : 'inferred', 'inscriptions;kase2022_occupations'))) : null,
        yields ? section('Hex yields', yields, h('p.xsmall.muted', 'Modeled 0–8 scores (rules under "?"). Details in the Hex tab.')) : null,
        RC.features?.citySection?.(c.id) || null,
        U.tx(m, 'wikidata_desc') ? h('p.small.muted', 'Wikidata: ', U.tx(m, 'wikidata_desc'), m.wikidata_sitelinks ? [' · ', F('wikidata_sitelinks', m.wikidata_sitelinks, 'Wikimedia editions')] : null) : null,
        (m.start_year != null || m.end_year != null) ? h('p.small.muted', 'Urban site (Hanson): ', fmtYear(m.start_year), ' → ', m.end_year != null ? fmtYear(m.end_year) : 'after 300', ' ', B('attested', 'cities', 'Coarse dates (date of urban status).')) : null,
      ];
    },

    /* (b) Districts */
    districts(c, d) {
      const list = d.districts_json || [];
      const rules = D.rules?.cities?.districts || {};
      const CF = cityCaveats();
      if (!list.length) return [empty(U.tx(d, 'not_117') || c.not_117 ? 'City not active in 117: no districts.' : 'No districts: none of the rule criteria is met.'), rulesDetails(rules)];
      return [
        h('p.small.muted', `${list.length} district${list.length > 1 ? 's' : ''} — each rests on an explicit rule and quantified evidence.`),
        ...list.map(x => {
          const rule = rules[x.id];
          return h('article.card.cv-district', { class: x.id === d.nickname_district ? 'is-nick' : null, ...dHover(c.id, x.id) },
            h('header.cv-district__head', h('span', { html: districtIcon(x.id, 30) }),
              h('div', h('h4.card__title', U.tx(x, 'label'), x.id === d.nickname_district ? h('span.chip.chip--bronze.cv-district__nick', 'nickname') : null),
                h('div.xsmall.muted', x.strength_pctl != null ? h('span', { 'data-tip': 'Percentile rank of the district’s indicator among cities active in 117 (100 = strongest).' }, `Percentile ${fmtNum(x.strength_pctl * 100, 0)} / 100 among cities active in 117`) : '')),
              B(x.status, x.sources)),
            U.tx(x, 'evidence') ? h('p.cv-district__ev', U.tx(x, 'evidence')) : null,
            x.metrics && Object.keys(x.metrics).length ? h('dl.kv.cv-metrics', Object.entries(x.metrics).flatMap(([k, v]) => [h('dt', METRIC_LABEL[k] || k.replace(/_/g, ' ')), h('dd', fmtMetric(v))])) : null,
            rule ? h('details.cv-rule', h('summary', 'Rule'), h('p', rule.rule), rule.note ? h('p.muted', rule.note) : null) : null,
            h('div.cv-district__src', 'Sources: ', sourceLinks(srcIds(x.sources))));
        }),
        caveat(CF.hanson_monuments_used || CF.monuments_hanson, 'info'),
      ];
    },

    /* (c) Citizens */
    citoyens(c, d) {
      const m = d.master || {};
      const R = D.rules?.cities?.citizens || {};
      const CF = cityCaveats();
      const out = [];
      if (d.citizens_status !== 'ok' || !(d.citizens_json || []).length) {
        out.push(h('div.cv-insufficient',
          h('div.cv-insufficient__t', 'Insufficient data'),
          h('p', U.tx(d, 'citizens_highlight') || `${fmtNum(d.citizens_n_mentions || 0, 0)} mention(s) of status or trade (threshold ${R.min_mentions ?? 20}).`),
          h('p.small', 'n = ', F('citizens_n_mentions', d.citizens_n_mentions || 0, plural(d.citizens_n_mentions, 'mention')), ` (threshold: ${R.min_mentions ?? 20})`)));
      } else {
        const rows = d.citizens_json;
        const max = Math.max(...rows.flatMap(r => [r.share || 0, r.empire_share || 0]), 0.01);
        out.push(U.tx(d, 'citizens_highlight') ? h('p.cv-highlight', U.tx(d, 'citizens_highlight')) : null);
        out.push(h('p.small.muted', 'Share of each group in the city’s epigraphic mentions, compared with the Empire. n = ', F('citizens_n_mentions', d.citizens_n_mentions, plural(d.citizens_n_mentions, 'mention'))));
        out.push(h('div.cv-legend', h('span.cv-sw.cv-sw--city'), d.name_display, h('span.cv-sw.cv-sw--emp'), 'Empire'));
        out.push(h('div.cv-bars', rows.map(r => {
          const ratio = r.ratio_vs_empire;
          return h('div.cv-bar', { 'data-tip': `${U.tx(r, 'label')}\n${U.tx(r, 'phrase')}\nStatuses: ${(r.basis?.statuts || r.basis?.statuses || []).join(', ') || '—'}; trades (Harris): ${(r.basis?.harris || []).join(', ') || '—'}` },
            h('div.cv-bar__head', h('span.cv-bar__label', U.tx(r, 'label')), h('span.cv-bar__n', `${fmtNum(r.n, 0)} · ${pct(r.share)}`),
              ratio != null ? h('span.cv-ratio', { class: ratio >= 1.5 ? 'is-up' : ratio <= 0.67 ? 'is-down' : null }, '×', fmtNum(ratio, 1)) : null,
              B(r.status, 'inscriptions;kase2022_occupations')),
            h('div.cv-bar__track', h('span.cv-bar__fill.cv-bar__fill--city', { style: { width: `${(r.share || 0) / max * 100}%` } })),
            h('div.cv-bar__track', h('span.cv-bar__fill.cv-bar__fill--emp', { style: { width: `${(r.empire_share || 0) / max * 100}%` } })),
            U.tx(r, 'phrase') ? h('div.cv-bar__phrase', U.tx(r, 'phrase')) : null);
        })));
      }
      // extras: inscription types, trades
      const types = Object.entries(m.inscriptions_by_type_json || {}).sort((a, b) => b[1] - a[1]).slice(0, 8);
      const occ = Object.entries(m.occupations_json || {}).sort((a, b) => b[1] - a[1]).slice(0, 14);
      out.push(section('Inscriptions',
        h('div.cv-grid',
          stat('inscriptions_n', m.inscriptions_n, 'Latin inscriptions'),
          stat('inscriptions_117_n', m.inscriptions_117_n, 'Datable around 117'),
          stat('inscriptions_christian_n', m.inscriptions_christian_n, 'Christian')),
        types.length ? h('div.cv-chips', types.map(([k, v]) => h('span.chip', `${k} `, h('b', fmtNum(v, 0))))) : null));
      if (occ.length) out.push(section('Trades mentioned (Latin)',
        h('p.small.muted', F('occupations_mentions_n', m.occupations_mentions_n, plural(m.occupations_mentions_n, 'mention')), ' — method of Kaše et al. 2022'),
        h('div.cv-chips', occ.map(([k, v]) => h('span.chip.cv-latin', h('i', k), ' ', h('b', fmtNum(v, 0)))))));
      out.push(caveat(CF.inscriptions, 'info'));
      if (R.unit) out.push(h('p.xsmall.muted', 'Unit: ', R.unit, '.'));
      return out;
    },

    /* (d) Monuments & wonders */
    monuments(c, d) {
      const m = d.master || {};
      const CF = cityCaveats();
      const wonders = wondersByCity.get(c.id) || [];
      const mons = (m.monuments_json || []).slice().sort((a, b) => (b.capacity || 0) - (a.capacity || 0) || String(a.name).localeCompare(b.name, 'en'));
      const out = [];
      if (wonders.length) out.push(section('Wonders', wonders.map(w => h('article.card.card--click.cv-wonder', {
        onclick: () => RC.emit('wonder:select', w.id), tabindex: 0, onkeydown: e => { if (e.key === 'Enter') RC.emit('wonder:select', w.id); },
      },
        wonderThumb(w),
        h('div',
          h('h4.card__title', w.name_en || w.name_fr || w.name, ' ', B(w.status, w.sources || w.source)),
          h('div.small.muted', U.wonderCategory(w), w.rule ? ` · rule ${w.rule}` : ''),
          h('div.small',
            w.capacity ? [h('b', fmtNum(w.capacity, 0)), ' seats ', B('attested', w.sources || w.source, w.capacity_source ? `Capacity: ${w.capacity_source}` : undefined), ' · '] : null,
            w.exists_117 ? ['exists in 117: ', U.fmtBasis(w.exists_117.basis), ' ', B(w.exists_117.status, w.sources || w.source, 'Existence rule E117 ("?" → Rules)')] : null))))));
      out.push(h('div.cv-grid',
        stat('monuments_n', m.monuments_n, 'Buildings assigned'),
        stat('spectacle_max_capacity', m.spectacle_max_capacity, 'Max. entertainment capacity', m.spectacle_max_capacity == null ? null : 'seats', { note: m.spectacle_max_capacity_name ? `Building: ${m.spectacle_max_capacity_name}` : undefined })));
      const kinds = Object.entries(m.monuments_by_kind_json || {});
      if (kinds.length) out.push(h('div.cv-chips', kinds.map(([k, v]) => h('span.chip', `${v} ${v > 1 ? (MONUMENT_KIND_PL[k] || k) : (MONUMENT_KIND[k] || k)}`))));
      if (mons.length) out.push(section('Buildings (monuments layer)', h('div.table-wrap.cv-table', h('table.table',
        h('thead', h('tr', h('th', 'Building'), h('th', 'Type'), h('th.num', 'Seats'), h('th.num', 'Date'), h('th.num', 'Dist.'))),
        h('tbody', mons.map(x => {
          const after = x.start_year != null && x.start_year > 117;
          const cs = srcFromRef(x.capacity_source);
          return h('tr', { class: after ? 'cv-after117' : null },
            h('td', x.id?.startsWith('wikidata:') ? ext(`https://www.wikidata.org/wiki/${x.id.slice(9)}`, x.name, `Wikidata ${x.id.slice(9)}`) : x.name, ' ', B(x.status, 'monuments')),
            h('td', MONUMENT_KIND[x.kind] || x.kind),
            h('td.num', x.capacity ? h('span', { 'data-tip': cs ? `Capacity source: ${cs.label}` : 'Capacity' }, fmtNum(x.capacity, 0)) : '—'),
            h('td.num', x.start_year != null ? h('span', { 'data-tip': after ? 'Later than 117: excluded from districts' : 'Construction date (Wikidata)' }, fmtYear(x.start_year, true), after ? ' ⚠' : '') : h('span.muted', { 'data-tip': 'Undated' }, 'n.d.')),
            h('td.num', km(x.dist_km)));
        }))))));
      if ((m.monuments_hanson || []).length) out.push(section('Hanson list',
        h('details.cv-rule', h('summary', `${m.monuments_hanson.length} Hanson entries (undated) `, B('attested', 'cities')),
          h('p.small', m.monuments_hanson.join(' · '))),
        caveat(CF.monuments_hanson)));
      if (!mons.length && !wonders.length && !(m.monuments_hanson || []).length) out.unshift(empty('No building is linked to this city in the sources.'));
      return out;
    },

    /* (e) Economy */
    economie(c, d) {
      const m = d.master || {};
      const hx = c.hx;
      const out = [];
      out.push(h('p.xsmall.muted', '30 km radius drawn on the map (approximate circle).'));
      // mines
      const metals = splitList(m.metals_30km, METAL);
      out.push(section('Mines and quarries (≤ 30 km)',
        h('div.cv-grid',
          stat('mines_30km_n', m.mines_30km_n, 'Mines'),
          stat('quarries_30km_n', m.quarries_30km_n, 'Quarries'),
          stat('saltworks_30km_n', m.saltworks_30km_n, 'Saltworks')),
        metals.length ? h('p.small', 'Metals: ', metals.join(', ')) : null,
        listOf(m.mines_30km_json, x => h('li',
          h('span', x.name || '—'), ' ', h('span.muted', MINE_KIND[x.kind] || x.kind),
          (x.metals || []).length ? h('span.small', ' · ', splitList(x.metals, METAL).join(', ')) : null,
          (x.stone_types || []).length ? h('span.small', ' · ', splitList(x.stone_types, STONE).join(', ')) : null,
          h('span.cv-dist', km(x.dist_km)), ' ', B('attested', x.source)), 10),
        caveat('A site’s presence ≠ operation dated to 117.', 'info')));
      // shipwrecks
      out.push(section('Shipwrecks (≤ 30 km)',
        h('div.cv-grid', stat('shipwrecks_30km_n', m.shipwrecks_30km_n, 'Shipwrecks'), stat('shipwrecks_30km_117_n', m.shipwrecks_30km_117_n, 'Datable around 117')),
        listOf(m.shipwrecks_30km_json, x => h('li', h('span', x.name || '—'),
          h('span.small.muted', ' · ', x.start_year != null && !(x.start_year === 0 && x.end_year === 0) ? `${fmtYear(x.start_year, true)} – ${fmtYear(x.end_year, true)}` : 'n.d.', x.cargo === 'amphoras' ? ' · amphorae' : null),
          x.cargo && x.cargo !== 'amphoras' ? h('span.small.muted', { 'data-tip': 'Cargo: text from the source' }, ' · ', x.cargo) : null,
          h('span.cv-dist', km(x.dist_km)), ' ', B('attested', String(x.id || '').split(':')[0] || 'shipwrecks')), 8)));
      // hoards
      out.push(section('Coin hoards (≤ 10 km)', h('div.cv-grid',
        stat('hoards_10km_n', m.hoards_10km_n, 'Hoards'),
        stat('hoards_10km_near117_n', m.hoards_10km_near117_n, 'Closed 98–138'),
        stat('hoards_10km_coins', m.hoards_10km_coins, 'Coins'))));
      // production
      const products = splitList(m.production_products_30km, PRODUCT);
      out.push(section('Production (≤ 30 km)',
        h('div.cv-grid', stat('production_30km_n', m.production_30km_n, 'Workshops')),
        products.length ? h('p.small', 'Products: ', products.join(', ')) : null,
        listOf(m.production_30km_json, x => h('li', h('span', x.name || '—'),
          h('span.small.muted', ' · ', PROD_TYPE[x.production_type] || x.production_type, (x.products || []).length ? ` (${splitList(x.products, PRODUCT).join(', ')})` : ''),
          h('span.cv-dist', km(x.dist_km)), ' ', B('attested', x.source)), 8)));
      // port
      out.push(section('Port',
        m.port_name ? h('dl.kv',
          h('dt', 'Port'), h('dd', h('b', m.port_name), ' ', B(m.port_status, 'darmc_ports_degraauw', PORT_KIND[m.port_kind])),
          h('dt', 'Type'), h('dd', PORT_KIND[m.port_kind] || m.port_kind || '—'),
          h('dt', 'Distance'), h('dd', F('port_dist_km', m.port_dist_km, 'km', { digits: 1 })),
          m.port_earliest_author ? [h('dt', 'First author'), h('dd', U.authorName(m.port_earliest_author))] : null,
          m.port_remains ? [h('dt', 'Remains'), h('dd', m.port_remains)] : null,
          m.port_structures ? [h('dt', 'Structures'), h('dd', m.port_structures)] : null,
          h('dt', 'Ports within 5 km'), h('dd', F('ports_5km_n', m.ports_5km_n)))
          : empty('No de Graauw port nearby.')));
      // ORBIS
      out.push(section('ORBIS — travel time from Rome',
        m.orbis_days_from_rome != null ? h('dl.kv',
          h('dt', 'Duration'), h('dd', F('orbis_days_from_rome', m.orbis_days_from_rome, 'days', { digits: 1 })),
          h('dt', 'ORBIS node'), h('dd', m.orbis_name || '—', m.orbis_dist_km != null ? h('span.muted', ` (${km(m.orbis_dist_km)} away, match: ${MATCH(m.orbis_match)})`) : null))
          : empty('No matched ORBIS node.'),
        m.orbis_dist_km > 50 ? caveat('ORBIS node more than 50 km away: travel time unreliable.') : null,
        h('p.xsmall.muted', 'ORBIS model (Stanford): July, no transshipment, conditions c. AD 200.')));
      // roads and aqueducts (hex)
      const roadsL = D.lensByKey.get('roads'), aqL = D.lensByKey.get('aqueducts');
      const rk = hexVal(roadsL?.column, hx), ak = hexVal(aqL?.column, hx);
      out.push(section('Roads and aqueducts (city hex)',
        h('dl.kv',
          h('dt', 'Itiner-e roads'), h('dd', rk != null ? [h('b', `${fmtNum(rk, 0)} km`), ' ', B(roadsL.status, roadsL.sources, U.tx(roadsL, 'description'))] : '—',
            ' ', roadsL ? h('button.btn.btn--small.btn--ghost', { onclick: () => RC.setLens('roads') }, 'Lens') : null),
          h('dt', 'DARMC aqueducts'), h('dd', ak != null ? [h('b', `${fmtNum(ak, 1)} km`), ' ', B(aqL.status, aqL.sources, U.tx(aqL, 'description'))] : '—')),
        U.tx(roadsL, 'caveat') ? caveat(U.tx(roadsL, 'caveat'), 'info') : null));
      return out;
    },

    /* (f) Army */
    armee(c, d) {
      const m = d.master || {};
      const units = unitsByCity.get(c.id) || [];
      const legions = m.legions_117_json || [];
      const fleets = m.fleets_json || [];
      const unitFor = name => units.find(u => u.name === name);
      const out = [];
      const unitCard = (x, kind) => {
        const u = unitFor(x.name);
        return h('article.card.cv-unit', { class: u ? 'card--click' : null, onclick: u ? () => RC.emit('unit:select', u.id) : null, tabindex: u ? 0 : null },
          h('div.cv-unit__icon', { html: kind === 'fleet' ? ICON_FLEET : ICON_LEGION }),
          h('div',
            h('h4.card__title', x.name, ' ', B(x.status, kind === 'fleet' ? 'fleets_117;wikipedia_roman_navy' : 'legions_117;wikipedia_legions')),
            h('div.small.muted', 'Base: ', x.base || '—', x.dist_km != null ? ` · ${km(x.dist_km)}` : '', x.match ? ` · match: ${MATCH(x.match)}` : ''),
            u ? h('div.small', u.station_start != null ? `Stationed: ${fmtYear(u.station_start, true)} – ${u.station_end != null ? fmtYear(u.station_end, true) : '?'}` : '', u.evidence ? h('span.muted', { 'data-tip': wikiClean(u.evidence) }, ' · evidence') : null) : null,
            h('div.small', ext(u?.article_url || x.source_ref, 'Wikipedia', x.source_ref))));
      };
      out.push(section('Legions in 117', legions.length ? legions.map(x => unitCard(x, 'legion')) : empty('No legion stationed here in 117.')));
      out.push(section('Fleets', fleets.length ? fleets.map(x => unitCard(x, 'fleet')) : empty('No fleet base.')));
      const forts = (m.forts_10km_json || []).slice().sort((a, b) => (a.dist_km ?? 99) - (b.dist_km ?? 99));
      out.push(section('Forts (≤ 10 km)',
        h('div.cv-grid', stat('forts_10km_n', m.forts_10km_n, 'Forts, fortlets, towers'),
          h('div.stat.cv-stat', h('span.stat__v', forts.filter(f => f.active_117).length), h('span.stat__k', 'Active c. 117 ', B('inferred', 'forts', 'Period spanning 117 (Pleiades / Wikidata)')))),
        listOf(forts, x => h('li', { class: x.active_117 ? null : 'cv-dim' },
          x.id?.startsWith('pleiades:') ? ext(`https://pleiades.stoa.org/places/${x.id.slice(9)}`, x.name, `Pleiades ${x.id.slice(9)}`) : h('span', x.name),
          h('span.small.muted', ' · ', x.kind === 'tower' ? 'tower' : x.kind === 'fortlet' ? 'fortlet' : 'fort', x.active_117 ? ' · period spans 117' : ' · period outside 117'),
          h('span.cv-dist', km(x.dist_km)), ' ', B(x.status, 'forts')), 12),
        U.tx(D.lensByKey.get('forts'), 'caveat') ? caveat(U.tx(D.lensByKey.get('forts'), 'caveat'), 'info') : null));
      return out;
    },

    /* (g) Religion */
    religion(c, d) {
      const m = d.master || {};
      const out = [];
      out.push(h('div.cv-grid',
        stat('cult_sites_n', m.cult_sites_n, 'Cult sites'),
        stat('cult_sites_active_117_n', m.cult_sites_active_117_n, 'Active in 117')));
      const types = Object.entries(m.cult_types_json || {}).sort((a, b) => b[1] - a[1]);
      if (types.length) out.push(h('div.cv-chips', types.map(([k, v]) => h('span.chip', `${CULT_TYPE[k] || k} `, h('b', v)))));
      const deities = Object.entries(m.deities_json || {}).sort((a, b) => b[1] - a[1]).slice(0, 12);
      if (deities.length) {
        const mx = deities[0][1];
        out.push(section('Deities', h('div.cv-hbars', deities.map(([k, v]) => h('div.cv-hbar',
          h('span.cv-hbar__l', DEITY[k] || k), h('span.cv-hbar__t', h('span', { style: { width: `${v / mx * 100}%` } })), h('span.cv-hbar__v', v))))));
      }
      // christianisation
      if (m.christian_first_year != null) {
        const typ = CHR_DATE_TYPE[m.christian_first_date_type] || m.christian_first_date_type || '';
        const rel = CHR_RELIABILITY[m.christian_first_reliability] || m.christian_first_reliability;
        const refLink = m.christian_first_source_ref && /^https?:/.test(m.christian_first_source_ref) ? ext(m.christian_first_source_ref, 'reference') : null;
        out.push(section('Christianity',
          h('p', 'Earliest Christian attestation: ', h('b', typ, ' ', fmtYear(m.christian_first_year)), ' ',
            B(m.christian_first_reliability === 'scholarly_atlas' ? 'attested' : 'inferred', m.christian_first_source || 'christian_communities', `Reliability: ${rel}`)),
          h('p.small.muted', 'Reliability: ', rel || '—', ' · ', m.christian_first_source ? sourceLink(m.christian_first_source) : null, refLink ? [' · ', refLink] : null),
          m.christian_earliest_claim_year != null && m.christian_earliest_claim_year < m.christian_first_year ? caveat(`Older claim: ${fmtYear(m.christian_earliest_claim_year)} (${CHR_RELIABILITY[m.christian_earliest_claim_reliability] || m.christian_earliest_claim_reliability || '—'}) — often legendary before c. 250.`, 'info') : null,
          m.inscriptions_christian_n ? h('p.small', 'Christian inscriptions: ', F('inscriptions_christian_n', m.inscriptions_christian_n)) : null,
          U.tx(D.lensByKey.get('christianization'), 'caveat') ? caveat(U.tx(D.lensByKey.get('christianization'), 'caveat'), 'info') : null));
      } else out.push(section('Christianity', empty('No Christian community linked in the sources (Fousek 2018, DARMC 600).')));
      const sites = (m.cult_sites_json || []).slice().sort((a, b) => (b.active_117 === true) - (a.active_117 === true) || (a.dist_km ?? 99) - (b.dist_km ?? 99));
      if (sites.length) out.push(section('Cult sites', listOf(sites, x => h('li', { class: x.active_117 === false ? 'cv-dim' : null },
        h('span', x.name), h('span.small.muted', ' · ', CULT_TYPE[x.cult_type] || x.cult_type, x.deity ? ` · ${DEITY[x.deity] || x.deity}` : '',
          x.active_117 === true ? ' · active in 117' : x.active_117 === false ? ' · not active in 117' : ''),
        h('span.cv-dist', km(x.dist_km)), ' ', B(x.status, x.source)), 15)));
      return out;
    },

    /* (h) Grands personnages */
    personnages(c, d) {
      const m = d.master || {};
      const people = m.people_top10_json || [];
      const R = D.rules?.cities?.great_people;
      const out = [h('p.small', F('people_born_n', d.people_born_n, 'people born here'), ' — the most famous of them (by number of Wikimedia editions).')];
      if (!people.length) { out.push(empty('Nobody born here in Wikidata or DPRR.')); return out; }
      const person = p => {
        const dprr = String(p.id || '').startsWith('dprr:') ? p.id.slice(5) : null;
        const prec = BIRTH_PREC[p.birth_precision];
        return h('li.cv-person', { class: p.birth_year != null && p.birth_year > 117 ? 'is-after' : null },
          h('div.cv-person__name', h('b', p.name_la && p.name_la !== p.name ? p.name_la : p.name), p.name_la && p.name_la !== p.name ? h('span.muted.cv-latin', ' — ', p.name) : null, ' ', B(p.status, p.source, `Birthplace match: ${MATCH(p.match)}`)),
          h('div.small.muted',
            p.birth_year != null ? h('span', { 'data-tip': prec ? `Date accurate ${prec}` : 'Date of birth (Wikidata)' }, `born ${prec ? 'c. ' : 'in '}${fmtYear(p.birth_year)}`) : 'date of birth unknown',
            (p.occupations_en || p.occupations || p.occupations_fr || []).length ? ` · ${(p.occupations_en || p.occupations || p.occupations_fr).slice(0, 3).join(', ')}` : '',
            p.sitelinks ? ` · ${fmtNum(p.sitelinks, 0)} Wikimedia editions` : ''),
          h('div.cv-links.small', wdLink(p.wikidata_id), wpLink(p.wikidata_id), dprr ? ext(`http://romanrepublic.ac.uk/person/${dprr}/`, 'DPRR', `Digital Prosopography of the Roman Republic ${dprr}`) : null));
      };
      const before = people.filter(p => p.birth_year == null || p.birth_year <= 117);
      const after = people.filter(p => p.birth_year != null && p.birth_year > 117);
      if (before.length) out.push(h('ol.cv-people', before.map(person)));
      else out.push(empty('None of the most famous natives was born by AD 117.'));
      if (after.length) out.push(h('details.cv-later', h('summary.small', `Born after AD 117 (${after.length})`), h('ol.cv-people', after.map(person))));
      out.push(caveat('Wikidata birthplaces are often traditional; all periods (300 BC – AD 500).' + (R?.rule ? ` Rule: ${R.rule}` : ''), 'info'));
      return out;
    },

    /* (i) Disasters */
    catastrophes(c, d) {
      const m = d.master || {};
      const list = (m.disasters_50km_json || []).slice().sort((a, b) => (a.year ?? 0) - (b.year ?? 0));
      const out = [h('p.small', F('disasters_50km_n', m.disasters_50km_n, plural(m.disasters_50km_n, 'event')), ' between 500 BC and AD 600, within 50 km (circle on the map).')];
      if (!list.length) { out.push(empty('No recorded disaster within 50 km.')); return out; }
      out.push(h('ol.cv-timeline', list.map(x => h('li.cv-event', { class: x.year != null && Math.abs(x.year - 117) <= 20 ? 'is-near' : null },
        h('span.cv-event__y', fmtYear(x.year)),
        h('span.cv-event__i', { 'aria-hidden': 'true', class: `k-${x.kind}` }, DISASTER_ICON[x.kind] || '•'),
        h('div',
          h('div', h('b', DISASTER_KIND[x.kind] || x.kind), ' — ', x.name, ' ', B('attested', x.source, x.geo_precision ? `Location precision: ${GEO_PREC[x.geo_precision] || x.geo_precision}` : undefined)),
          h('div.small.muted', km(x.dist_km), x.deaths != null ? ` · ${fmtNum(x.deaths, 0)} deaths` : '', x.same_event_as ? ` · same event as ${x.same_event_as}` : ''))))));
      out.push(h('p.xsmall.muted', 'Sources: ', sourceLinks(srcIds(list.map(x => x.source)))));
      return out;
    },

    /* (j) What the Ancients say */
    async anciens(c, d) {
      const m = d.master || {};
      const quotes = m.advisor_quotes_json || [];
      if (!quotes.length) return [empty('No ancient quotation is linked to this city in the advisors’ corpus.')];
      if (!advisorQuotes) {
        try {
          const A = await RC.load('advisors');
          advisorQuotes = new Map();
          for (const ad of A.advisors || []) for (const q of ad.quotes || []) advisorQuotes.set(q.id, { ...q, advisorLabel: ad.label });
          advisorQuotes.note = U.tx(A, 'quotes_lang_note');
        } catch (e) { advisorQuotes = new Map(); }
      }
      return [
        h('p.small.muted', advisorQuotes.note || 'Quotations in English (old public-domain translations), shown as-is with their reference.'),
        ...quotes.map(q => {
          const full = advisorQuotes.get(q.id) || {};
          const adv = q.advisor ? (full.advisorLabel || ADVISOR_LABEL[q.advisor] || q.advisor) : null;
          return h('blockquote.quote.cv-quote', { lang: 'en' },
            h('p', q.text || full.text),
            h('cite',
              h('b', q.author || full.author), ', ', h('i', q.work || full.work), q.ref ? ` ${String(q.ref).replace(/^[A-Z][a-z]{1,6}\.\s+(?=[\dIVXLp])/, '')}` : '',
              full.translator ? ` — trans. ${full.translator}${full.translation_year ? ` (${full.translation_year})` : ''}` : '',
              full.url ? [' · ', ext(full.url, 'text')] : null,
              h('br'),
              adv ? h('span.chip.cv-quote__adv', 'Advisor: ', adv) : null, ' ',
              h('span', { 'data-tip': `Link to the city: ${LINK_BASIS[q.link_basis] || q.link_basis || '—'}${q.place ? ` ("${q.place}")` : ''}` }, LINK_BASIS[q.link_basis] || q.link_basis || ''), ' ',
              B(q.link_status, 'advisors_texts', full.rights)));
        }),
      ];
    },

    /* (j2) Ancient Sources: verified facts from the text research (research.js) */
    ancient_sources(c, d) {
      if (!RC.research) return [empty('The research module is not loaded.')];
      return RC.research.cityTab(c, d);
    },

    /* (k) Hex */
    hexagone(c, d) {
      const x = d.hex || {};
      const rulesY = D.rules?.yields?.yields || {};
      const out = [];
      out.push(h('dl.kv.cv-hexkv',
        h('dt', 'Hex'), h('dd', h('code', x.hex_id || d.hex_id || '—'), ' ', h('span.muted.small', '25 km')),
        h('dt', 'Terrain'), h('dd', x.terrain || '—', ' ', B('modeled', 'koppen_beck;etopo2022;naturalearth10m', D.rules?.yields?.terrain?.order)),
        h('dt', 'Relief'), h('dd', x.relief || '—', ' ', B('inferred', 'etopo2022', 'Class derived from ETOPO 2022 using relief, slope and elevation thresholds ("?" → Rules).')),
        // v7 rivers: the course is a present-day (Natural Earth) line or a Barrington Atlas course → modeled; only the
        // ancient NAME (first, modern one in brackets) is attested (Barrington via AWMC); '(modern name)' otherwise
        h('dt', 'River'), h('dd', x.river ? `yes${x.river_names ? ` (${x.river_names})` : ''}` : 'no', ' ', B('modeled', 'naturalearth10m', 'Drawn course: modern course (Natural Earth 10m) or Barrington Atlas course; river presence in AD 117 inferred. Ancient names from the Barrington Atlas (AWMC) are attested; others are marked "(modern name)".')),
        x.floodplain ? [h('dt', 'Feature'), h('dd', 'Floodplains')] : null,
        h('dt', 'Resources'), h('dd', (x.resources || []).length ? x.resources.join(', ') : '—', ' ', (x.resources || []).length ? B(resourceStatus(x.resources), resourceSources(x.resources), 'At least one site in the hex (resource rules, "?" → Rules).') : null),
        h('dt', 'Province (hex)'), h('dd', x.province || '—', x.province && x.province !== (d.master?.province_dare) ? h('span.xsmall.muted', ' — majority DARE polygon, may differ from the city’s') : null)));
      out.push(section('Yields', h('div.cv-yields', U.YIELDS.map(y => {
        const v = x[y.key]; const r = rulesY[y.key];
        return h('div.cv-yield', { 'data-tip': r?.formula || y.label },
          h('span', { html: y.icon }), h('b', v ?? '—'), h('span.cv-yield__l', y.label),
          h('span.cv-yield__bar', h('span', { style: { width: `${(v || 0) / 8 * 100}%`, background: y.color } })),
          D.lensByKey.has(y.key) ? h('button.btn.btn--small.btn--ghost', { onclick: () => RC.setLens(y.key), title: `Show the ${y.label} lens` }, 'Lens') : null);
      })), h('p.small', 'Total: ', h('b', x.yield_total ?? '—'), ' / 48 ', B('modeled', 'hyde32;naturalearth10m', D.rules?.yields?.scale?.method))));
      // lens values for this hex
      const keys = ['popd', 'cropland', 'elevation', 'relief', 'climate', 'inscriptions', 'cults', 'arch_uncertainty'];
      const rows = keys.map(k => D.lensByKey.get(k)).filter(Boolean).map(L => {
        const v = hexVal(L.column, c.hx);
        let txt = v == null ? (U.tx(L, 'null_label') || '—') : /^\d/.test(L.unit || '') ? `${fmtNum(v)} (scale ${L.unit})` : `${fmtNum(v)} ${L.unit || ''}`;
        if (L.color_scale?.type === 'categorical' && v != null) {
          const e = D.hexes.dicts?.[L.color_scale.dict]?.[v];
          txt = e && typeof e === 'object' ? `${e.code} — ${e.label_en || e.label_fr}` : String(e ?? v);
        }
        return h('tr',
          h('td', h('button.cv-lensbtn', { onclick: () => RC.setLens(L.key), 'data-tip': `${U.tx(L, 'description')}\nClick to show the lens` }, U.tx(L, 'name'))),
          h('td.num', txt), h('td', B(L.status, L.sources, U.tx(L, 'caveat'))));
      });
      if (c.hx != null) out.push(section('Lenses for this hex', h('div.table-wrap.cv-table', h('table.table', h('tbody', rows)))));
      for (const cv of D.hexes?.caveats_en || D.hexes?.caveats_fr || []) if (/C[ôo]te|Coast/.test(cv) && /C[ôo]te|Coast/.test(x.terrain || '')) out.push(caveat(cv, 'info'));
      if (x.in_empire_117 === false) out.push(caveat('Hex outside the Empire: values shown for context, not Roman.', 'info'));
      out.push(RC.research?.hexSection(x.hex_id || d.hex_id) || null);
      return out;
    },

    /* (l) Sources */
    sources(c, d) {
      const CF = cityCaveats();
      const list = d.sources_cited || [];
      return [
        h('p.small.muted', 'Sources used for this city. Click to open the source record (license, citation, URL).'),
        h('ul.list.cv-sources', list.map(s => {
          const S = D.sourceById.get(s.id);
          return h('li',
            h('div', S ? sourceLink(s.id, s.title || S.title) : h('span', s.title || s.id)),
            S ? h('div.xsmall.muted', S.license ? `License: ${shorten(S.license, 160)}` : '', S.url ? [' · ', ext(S.url.split(' ; ')[0], 'website')] : null) : null);
        })),
        h('p.xsmall.muted', 'Record: ', d.master?.source_ref || d.source_ref || '—', ' · status ', B(d.master?.record_status || d.status, 'cities')),
        caveat(CF.licences),
        caveat(CF.legal_status_hanson, 'info'),
      ];
    },
  };

  /** Stacks several section renderers under sub-titles (sync, or a Promise if one of them is async). */
  function stack(c, d, el, parts) {
    const wrap = (title, nodes) => title ? h('section.cv-part', h('h3.cv-part__title', title), nodes) : nodes;
    const rs = parts.map(([, fn]) => { try { return fn(c, d, el); } catch (e) { console.error('[cityview]', e); return caveat(`Could not display: ${e.message}`); } });
    if (rs.some(r => r && typeof r.then === 'function')) return Promise.all(rs.map(r => Promise.resolve(r).catch(e => caveat(`Error: ${e.message}`)))).then(arr => arr.map((n, i) => wrap(parts[i][0], n)));
    return rs.map((n, i) => wrap(parts[i][0], n));
  }
  const T = TAB_RENDER;
  const TAB_VIEW = {
    apercu: (c, d, el) => [T.apercu(c, d, el), todayBlock(c, d)],
    ancient_sources: (c, d, el) => stack(c, d, el, [[null, T.ancient_sources], ['Quoted by the advisors', T.anciens]]),
    districts: (c, d, el) => stack(c, d, el, [['Districts', T.districts], ['Monuments & wonders', T.monuments]]),
    people: (c, d, el) => stack(c, d, el, [['Army', T.armee], ['Famous natives', T.personnages], ['Citizens', T.citoyens], ['Religion', T.religion]]),
    data: (c, d, el) => stack(c, d, el, [['Economy (30 km)', T.economie], ['Disasters (50 km)', T.catastrophes], ['Hex', T.hexagone], ['Sources', T.sources]]),
  };

  function wikiClean(s) { return String(s ?? '').replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/'{2,}/g, '').replace(/\*(?=\s|$|\))/g, '').replace(/\s+/g, ' ').trim(); }
  function plural(n, word) { return n === 1 ? word : word + 's'; }
  function shorten(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function clickTab(id) {
    const body = RC.panelBody('right');
    body?.querySelector(`.cv-tab[data-tab="${id}"]`)?.click();
  }
  const DISTRICT_NAME = { campus: 'Campus', theatre: 'Theatre Square', lieu_saint: 'Holy Site', camp: 'Encampment', port: 'Harbour', commerce: 'Commercial Hub', industrie: 'Industrial Zone', aqueduc: 'Aqueduct', loisirs: 'Entertainment Complex', gouvernement: 'Government Plaza', grenier: 'Granary' };
  function rulesDetails(rules) {
    return h('details.cv-rule', h('summary', 'District rules'),
      h('ul.small', Object.entries(rules).map(([k, r]) => h('li', h('span', { html: districtIcon(k, 16) }), ' ', h('b', DISTRICT_NAME[k] || k.replace(/_/g, ' ')), ': ', r.rule))));
  }
  function fmtMetric(v) {
    if (v === null || v === undefined) return '—';
    if (typeof v === 'number') return fmtNum(v);
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    if (Array.isArray(v)) return v.length ? v.map(x => (x && typeof x === 'object') ? (x.name || x.label || JSON.stringify(x)) : (METRIC_LABEL[x] || civicLabel(x))).join(', ') : '—';
    if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${MONUMENT_KIND[k] || k}: ${typeof x === 'number' ? fmtNum(x) : x}`).join(' · ');
    return CIVIC[v] || PORT_KIND[v] || String(v);
  }
  function listOf(arr, fn, max = 10) {
    arr = arr || [];
    if (!arr.length) return null;
    const ul = h('ul.list.cv-list', arr.slice(0, max).map(fn));
    if (arr.length <= max) return ul;
    const more = h('button.btn.btn--small.btn--ghost.cv-more', {
      onclick: () => { arr.slice(max).forEach(x => ul.append(fn(x))); more.remove(); },
    }, `Show ${arr.length - max} more`);
    return h('div', ul, more);
  }
  function hexVal(col, hx) {
    if (!col || hx === null || hx === undefined) return null;
    const a = D.hexes?.cols?.[col]; if (!a) return null;
    const v = a[hx]; if (v === null || v === undefined) return null;
    return v / (D.hexes.scales?.[col] || 1);
  }
  function resourceSources(labels) {
    const res = D.rules?.yields?.resources || [];
    // "oxrep_mines, darmc_mines" / "production_sites (EPNet, …)" → ids
    return labels.flatMap(l => String(res.find(r => r.label === l)?.source || '').replace(/\s*\(.*\)/, '').split(/[,;]\s*/)).filter(Boolean).join(';') || 'oxrep_mines';
  }
  function resourceStatus(labels) {
    const res = D.rules?.yields?.resources || [];
    return [...new Set(labels.map(l => res.find(r => r.label === l)?.status).filter(s => s in RANK))].join('|') || 'attested';
  }

  /* ---------------- (search) top bar ---------------- */
  const index = D.cities.cities.map((c, i) => ({
    id: c.id, c, i,
    keys: [...new Set([c.name, c.name_en, c.name_fr, c.name_la, c.id.replace(/-/g, ' ')].filter(Boolean).map(norm))],
    extra: [],
  }));
  const indexById = new Map(index.map(e => [e.id, e]));
  function learnNames(id, d) {
    const e = indexById.get(id); if (!e || e.learned) return;
    e.learned = true;
    const m = d.master || {};
    e.modern = validName(m.name_modern_hanson) ? m.name_modern_hanson : null;
    for (const n of [m.name_modern_hanson, m.name_en].filter(validName)) { const k = norm(n); if (k && !e.keys.includes(k)) e.keys.push(k); }
  }
  function search(q) {
    const nq = norm(q); if (!nq) return [];
    const res = [];
    for (const e of index) {
      let best = 9;
      for (const k of e.keys) {
        let s = 9;
        if (k === nq) s = 0; else if (k.startsWith(nq)) s = 1; else if (k.includes(' ' + nq)) s = 2; else if (nq.length >= 3 && k.includes(nq)) s = 3;
        if (s < best) best = s;
      }
      if (best < 9) res.push([best, e]);
    }
    res.sort((a, b) => a[0] - b[0] || a[1].i - b[1].i);
    return res.slice(0, 9).map(r => r[1]);
  }
  /** Highlights the first occurrence of q in text (case- and accent-insensitive) → escaped HTML. */
  function hl(text, q) {
    text = String(text ?? ''); q = String(q ?? '').trim();
    if (!text || !q) return esc(text);
    const fold = ch => ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    let folded = ''; const map = [];
    for (let i = 0; i < text.length; i++) { const f = fold(text[i]); for (let k = 0; k < f.length; k++) map.push(i); folded += f; }
    const fq = [...q].map(fold).join('');
    const at = folded.indexOf(fq);
    if (at < 0) return esc(text);
    const a = map[at], b = (map[at + fq.length - 1] ?? text.length - 1) + 1;
    return esc(text.slice(0, a)) + '<mark>' + esc(text.slice(a, b)) + '</mark>' + esc(text.slice(b));
  }

  function buildSearch() {
    const topbar = document.getElementById('topbar');
    if (!topbar || topbar.querySelector('.cv-search')) return;
    const listId = 'cv-search-list';
    const input = h('input.cv-search__input', {
      type: 'search', placeholder: 'Search for a city…', autocomplete: 'off', spellcheck: 'false',
      role: 'combobox', 'aria-expanded': 'false', 'aria-controls': listId, 'aria-autocomplete': 'list',
      'aria-label': 'Search for a city (English, Latin or modern name)', title: 'Search for a city (/)',
    });
    const list = h('ul.cv-search__list', { id: listId, role: 'listbox', hidden: true });
    const toggle = h('button.cv-search__toggle', { type: 'button', 'aria-label': 'Search for a city', title: 'Search for a city (/)',
      html: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m13 13 4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' });
    const wrap = h('div.cv-search', { role: 'search' }, toggle, input, list);
    const nav = topbar.querySelector('.topbar__nav');
    topbar.insertBefore(wrap, topbar.querySelector('#turn') || nav || null);

    let results = [], active = -1;
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; input.removeAttribute('aria-activedescendant'); };
    const choose = e => {
      if (!e) return;
      close(); input.value = ''; input.blur(); wrap.classList.remove('is-open');
      RC.selectCity(e.id, { fly: true });
    };
    const setActive = i => {
      active = i;
      [...list.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
      if (i >= 0) { input.setAttribute('aria-activedescendant', `cv-opt-${i}`); list.children[i]?.scrollIntoView({ block: 'nearest' }); }
    };
    const renderList = () => {
      const q = input.value;
      results = search(q);
      list.replaceChildren();
      if (!q.trim()) { close(); return; }
      if (!results.length) {
        list.append(h('li.cv-search__none', 'No city found'));
      } else results.forEach((e, k) => {
        const c = e.c;
        const alt = [c.name_la && c.name_la !== c.name ? c.name_la : null, e.modern && e.modern !== c.name ? `today ${e.modern}` : null].filter(Boolean);
        list.append(h('li.cv-search__opt', {
          id: `cv-opt-${k}`, role: 'option', 'aria-selected': 'false',
          onmousedown: ev => { ev.preventDefault(); choose(e); },
          onmousemove: () => { if (active !== k) setActive(k); },
        },
          h('span.cv-search__size', { class: c.active_117 ? null : 'is-off' }, c.size ?? '·'),
          h('span.cv-search__main', h('span.cv-search__name', { html: hl(c.name, q) }),
            alt.length ? h('span.cv-search__alt', { html: alt.map(a => hl(a, q)).join(' · ') }) : null),
          h('span.cv-search__prov', c.province || '')));
      });
      list.hidden = false; input.setAttribute('aria-expanded', 'true');
      setActive(results.length ? 0 : -1);
    };
    input.addEventListener('input', renderList);
    input.addEventListener('focus', () => { if (input.value.trim()) renderList(); });
    input.addEventListener('blur', () => setTimeout(() => { close(); if (!input.value) wrap.classList.remove('is-open'); }, 120));
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) renderList(); else setActive(Math.min(results.length - 1, active + 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, active - 1)); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(results[active >= 0 ? active : 0]); }
      else if (e.key === 'Escape') { e.stopPropagation(); if (!list.hidden) close(); else { input.value = ''; input.blur(); wrap.classList.remove('is-open'); } }
    });
    toggle.addEventListener('click', () => { wrap.classList.add('is-open'); input.focus(); });

    document.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      if (e.key === '/') { e.preventDefault(); wrap.classList.add('is-open'); input.focus(); input.select(); }
      else if ((e.key === '[' || e.key === ']') && RC.state.panel === 'city' && RC.state.city) { e.preventDefault(); step(RC.state.city, e.key === ']' ? 1 : -1); }
    });
  }
  // city search moved to search.js (search everything); keep [ / ] to step through cities
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if ((e.key === '[' || e.key === ']') && RC.state.panel === 'city' && RC.state.city) { e.preventDefault(); step(RC.state.city, e.key === ']' ? 1 : -1); }
  });

  // Keep the previous/next bar consistent when the highlighted selection changes.
  RC.on('highlight:cities', () => {
    if (!current) return;
    const body = RC.panelBody('right');
    const old = body?.querySelector('.cv-nav');
    if (old) old.replaceWith(navBar(current.c));
  });
}

/** Adds css/cityview.css if index.html does not already load it. */
function ensureStylesheet() {
  if (document.querySelector('link[href$="css/cityview.css"]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = 'css/cityview.css';
  document.head.append(l);
}
