// ROMACIV — search everything, Latin first (topbar, "/" to focus).
// Indexes: cities (Latin name first, English / modern names as subtitle), provinces (DARE, with an alias map of the
// other spellings found in the data), wonders, legions & fleets (units.json), named objects of tier 1–2 (poi.json),
// battles and sieges (research geo.json), and ancient passages by citation ("Strabo 17.1", "Pausanias 1.24").
// Picking a result flies to it, selects it and opens its panel.
//
// export PROVINCE_ALIAS / canonicalProvince(name): one alias map shared with the Explorer province filter.

/** Other spellings of the same province in the data (Hanson / DARE / Wikidata) → one canonical (DARE) name. */
export const PROVINCE_ALIAS = {
  'Achaea': 'Achaia',
  'Creta et Cyrene': 'Creta et Cyrenaica',
  'Galatia et Cappadocia': 'Cappadocia et Galatia',
  'Belgica': 'Gallia Belgica',
  'Lugdunensis': 'Gallia Lugdunensis',
  'Aquitania': 'Gallia Aquitania',
  'Narbonensis': 'Gallia Narbonensis',
  'Tarraconensis': 'Hispania Tarraconensis',
  // renamed after the Bar Kokhba war (AD 135): in 117 the province is Iudaea
  'Syria Palestina': 'Iudaea',
  'Syria Palaestina': 'Iudaea',
};
export const canonicalProvince = name => (name && PROVINCE_ALIAS[name]) || name || null;
// v7 polish: display label of a province / Italian regio ("Italia (XI Transpadana)", "Italia, regio XI", "XI" →
// "Regio XI Transpadana"); display only, filters and ids keep the canonical spelling.
export const REGIO_NAMES = { I: 'Latium et Campania', II: 'Apulia et Calabria', III: 'Lucania et Bruttii', IV: 'Samnium', V: 'Picenum',
  VI: 'Umbria', VII: 'Etruria', VIII: 'Aemilia', IX: 'Liguria', X: 'Venetia et Histria', XI: 'Transpadana' };
// AD 117 caveats on DARE polygons that do not match Trajan's administrative map (display; status per note)
export const PROVINCE_NOTE_117 = {
  'Armenia Mesopotamia': { status: 'inferred', text: 'Two provinces in AD 117: Armenia (annexed 114) and Mesopotamia (116), both given up by Hadrian in 117–118. DARE draws them as one polygon; the boundary between them is not drawn.', src: 'Cassius Dio 68.19–68.23; Eutropius 8.3' },
  'Galatia et Cappadocia': { status: 'inferred', text: 'Trajan divided this command into Galatia and Cappadocia (with Pontus and Armenia Minor), c. AD 113. DARE keeps one polygon; the boundary between them is not drawn.', src: 'Rémy, Les carrières sénatoriales dans les provinces romaines d’Anatolie (1989); date debated' },
  Numidia: { status: 'inferred', text: 'In AD 117 Numidia is the district of the legate of Legio III Augusta inside Africa Proconsularis; it becomes a separate province only c. 198 (Septimius Severus).', src: 'Tacitus, Histories 4.48; Cassius Dio 59.20' },
};
const PROVINCE_LABEL_117 = { 'Armenia Mesopotamia': 'Armenia · Mesopotamia', 'Galatia et Cappadocia': 'Galatia · Cappadocia', Numidia: 'Numidia, legate’s district' };
export function provinceLabel(name) {
  if (PROVINCE_LABEL_117[name]) return PROVINCE_LABEL_117[name];
  const n = canonicalProvince(name); if (!n) return n;
  let m = /^Italia\s*\((X|IX|IV|V?I{0,3})\b[^)]*\)$/.exec(n) || /^Italia,\s*regio\s+([IVX]+)$/i.exec(n) || /^([IVX]{1,4})$/.exec(n);
  if (m && REGIO_NAMES[m[1]]) return `Regio ${m[1]} ${REGIO_NAMES[m[1]]}`;
  return n;
}

function norm(s) {
  return String(s ?? '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
}
const KIND = {
  city: { label: 'City', icon: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17V9l4-3 4 3v8M11 17V5l3-2 3 2v12M2 17h16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>' },
  province: { label: 'Province', icon: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5l5-2 4 2 5-2v12l-5 2-4-2-5 2z M8 3v12M12 5v12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>' },
  wonder: { label: 'Wonder', icon: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2 2 6.5h16zM3 7.5h14v1.3H3zM4.3 9.6h1.8v5H4.3zM7.6 9.6h1.8v5H7.6zm3.4 0h1.8v5H11zm3.3 0h1.8v5h-1.8zM2.5 15.4h15v1.3h-15z" fill="currentColor"/></svg>' },
  unit: { label: 'Legion / fleet', icon: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 15.5 4.6v4.5c0 3.4-2.4 5.6-5.5 7.1-3.1-1.5-5.5-3.7-5.5-7.1V4.6z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 6v6M7 9h6" stroke="currentColor" stroke-width="1.5"/></svg>' },
  poi: { label: 'Place', icon: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5c3 0 5 2.2 5 4.9 0 3.5-5 9.6-5 9.6S5 10.9 5 7.4C5 4.7 7 2.5 10 2.5z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="10" cy="7.4" r="1.8" fill="currentColor"/></svg>' },
  battle: { label: 'Battle', icon: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3l9 9M16 3l-9 9M3.5 13.5l3 3M16.5 13.5l-3 3M6 14l-2.5 2.5M14 14l2.5 2.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' },
  passage: { label: 'Ancient passage', icon: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3h9l2 2v12H5z M8 7h6M8 10h6M8 13h4" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>' },
};

export function init(RC) {
  const U = RC.util;
  const { h, esc } = U;
  const D = RC.data;
  const map = RC.map;

  /* ------------------------------------------------------------------ */
  /* Index                                                               */
  /* ------------------------------------------------------------------ */
  const items = [];   // {kind, id, title, sub, keys[], w (weight), go()}
  const add = (o) => { o.keys = [...new Set(o.keys.filter(Boolean).map(norm))].filter(Boolean); items.push(o); };
  const provName = i => D.provinces?.features?.[i]?.properties?.name || '';

  for (const c of D.cities.cities) {
    const la = c.name_la && c.name_la !== c.name ? c.name_la : null;
    const mod = c.name_modern && c.name_modern !== (la || c.name) ? c.name_modern : null;
    add({ kind: 'city', id: c.id, title: la || c.name, sub: [la ? c.name : mod, provinceLabel(provName(c.prov) || c.province)].filter(Boolean).join(' · '),
      keys: [c.name_la, c.name, c.name_fr, c.name_modern, c.name_src], w: (c.size || 0) + 8 + (c.active_117 === false ? -10 : 0), size: c.size, off: c.active_117 === false,
      go: () => RC.selectCity(c.id, { fly: true }) });
  }
  const provAliases = new Map();
  for (const [a, cName] of Object.entries(PROVINCE_ALIAS)) { if (!provAliases.has(cName)) provAliases.set(cName, []); provAliases.get(cName).push(a); }
  for (const f of D.provinces?.features || []) {
    const P = f.properties; const nm = canonicalProvince(P.display_name || P.name);
    add({ kind: 'province', id: P.id, title: provinceLabel(nm), sub: (provAliases.get(nm) || []).length ? `also ${provAliases.get(nm).join(', ')}` : 'Roman province (DARE)',
      keys: [P.name, P.display_name, nm, ...(provAliases.get(nm) || []), ...(provAliases.get(P.name) || [])], w: 12,
      // v7: select the province (highlight + stats panel + fitBounds); research notes are linked from that panel
      go: () => { if (RC.province?.select(P.id)) return; if (P.label) map.flyTo(P.label[0], P.label[1], 7, { duration: 900 }); RC.openPanel('province', { id: P.id }); } });
  }
  for (const w of D.wonders?.wonders || []) {
    const name = w.name_display || w.name;
    add({ kind: 'wonder', id: w.id, title: name, sub: [w.category, w.city?.name].filter(Boolean).join(' · '), keys: [name, w.name, w.name_fr, w.name_la], w: 14,
      go: () => { if (w.lon != null) map.flyTo(w.lon, w.lat, 90, { duration: 900 }); RC.emit('wonder:select', w.id); } });
  }
  for (const u of D.units?.units || []) {
    const num = u.numeral ? `Legio ${u.numeral}` : null;
    add({ kind: 'unit', id: u.id, title: u.name, sub: [u.camp ? `camp: ${u.camp}` : null, u.province].filter(Boolean).join(' · '),
      keys: [u.name, num, u.cognomen, u.camp, u.name?.replace(/^Legio /, 'Leg ')], w: 13,
      go: () => { if (u.lon != null) map.flyTo(u.lon, u.lat, 48, { duration: 900 }); RC.emit('unit:select', u.id); } });
  }
  // objects of poi.json (tier 1–2, named; legions/fleets come from units.json) — added when the detail file is loaded
  let poiDone = false;
  function addPois() {
    const P = map.detail?.poi; if (!P || poiDone) return; poiDone = true;
    const c = P.cols, S = P.scales || {}, K = P.dicts?.kind || [];
    const skip = new Set(['legion', 'fleet', 'settlement']);
    for (let i = 0; i < P.n; i++) {
      const name = c.name[i]; if (!name || c.tier[i] > 2 || (c.later && c.later[i])) continue;
      const kind = K[c.kind[i]] ?? c.kind[i]; if (skip.has(kind)) continue;
      const lon = c.lon[i] / (S.lon || 1), lat = c.lat[i] / (S.lat || 1), hx = c.hx[i];
      add({ kind: 'poi', id: `poi:${i}`, title: name, sub: String(kind).replace(/_/g, ' '), keys: [name], w: c.tier[i] === 1 ? 6 : 3,
        go: () => { map.flyTo(lon, lat, 70, { duration: 900 }); if (hx != null && hx >= 0) { map.setSelectedHex(hx); RC.emit('hex:select', { i: hx, id: `${D.hexes.cols.q[hx]}_${D.hexes.cols.r[hx]}` }); } } });
    }
  }
  RC.on('map:detail', addPois); addPois();
  // battles (research geo.json)
  let battlesDone = false;
  function addBattles() {
    const G = RC.research?.geo?.(); if (!G || battlesDone) return; battlesDone = true;
    for (const b of [...(G.layers?.battles || []), ...(G.layers?.war_events || [])]) {
      const p = b.point; if (!p || !b.name) continue;
      add({ kind: 'battle', id: b.id || b.name, title: b.name, sub: [b.date, b.war].filter(Boolean).join(' · '), keys: [b.name, b.war], w: (b.year >= 98 && b.year <= 117) ? 9 : 4,
        go: () => { try { RC.research?.setOverlay?.('battles', true); } catch { /* optional */ } map.flyTo(p.lon, p.lat, 30, { duration: 900 }); if (b.city_id && D.cityById.has(b.city_id)) RC.selectCity(b.city_id, { fly: false }); else if (p.hex) RC.openPanel('hexnotes', { hex: p.hex }); } });
    }
  }
  RC.on('research:loaded', n => { if (n === 'geo') addBattles(); }); addBattles();
  // passages by citation: "Strabo 17.1", "Pliny NH 5.11", "Pausanias 1.24"
  let cites = null; // [{cite, n (normalised), ids[], first}]
  async function citeIndex() {
    if (cites) return cites;
    await RC.notes?.load?.();
    const m = new Map();
    for (const [id, e] of RC.notes.all()) {
      const c = String(e.note.cite || '').split(',')[0].trim(); if (!/\d/.test(c)) continue;
      if (!m.has(c)) m.set(c, { cite: c, n: norm(c), ids: [], e });
      m.get(c).ids.push(id);
    }
    cites = [...m.values()];
    return cites;
  }
  RC.once('app:ready', () => (window.requestIdleCallback || setTimeout)(() => citeIndex().catch(() => null), { timeout: 12000 }));
  function passageResults(q) {
    if (!cites) return [];
    const nq = norm(q);
    if (!/[a-z]/.test(nq) || !/\d/.test(nq)) return [];
    const out = [];
    for (const c of cites) if (c.n.startsWith(nq) || c.n.replace(/ nh /, ' ').startsWith(nq)) out.push(c);
    out.sort((a, b) => a.n.localeCompare(b.n, 'en', { numeric: true }));
    return out.slice(0, 6).map(c => {
      const e = c.e; const place = e.kind === 'city' ? D.cityById.get(e.key)?.name : e.kind === 'prov' ? e.name : 'a place';
      return { kind: 'passage', id: c.cite, title: c.cite, sub: `${c.ids.length} fact${c.ids.length > 1 ? 's' : ''} · ${place || ''}`, keys: [],
        go: () => RC.discovery?.openSeal(c.ids[0], { hexPx: 60, reason: 'search' }) };
    });
  }

  function search(q) {
    const nq = norm(q); if (!nq) return [];
    const res = [];
    for (const e of items) {
      let best = 9;
      for (const k of e.keys) {
        let s = 9;
        if (k === nq) s = 0; else if (k.startsWith(nq)) s = 1; else if (k.includes(' ' + nq)) s = 2; else if (nq.length >= 3 && k.includes(nq)) s = 3;
        if (s < best) best = s;
      }
      // v7 polish: a city whose name starts with the query ranks with exact matches ("Antioch" → Antiochia, not a quarry)
      if (e.kind === 'city' && best === 1) best = 0;
      if (best < 9) res.push([best * 30 - (e.w || 0), e]);
    }
    res.sort((a, b) => a[0] - b[0]);
    return [...passageResults(q), ...res.slice(0, 12).map(r => r[1])].slice(0, 12);
  }
  function hl(text, q) {
    text = String(text ?? ''); q = String(q ?? '').trim();
    if (!text || !q) return esc(text);
    const fold = ch => ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    let folded = ''; const mp = [];
    for (let i = 0; i < text.length; i++) { const f = fold(text[i]); for (let k = 0; k < f.length; k++) mp.push(i); folded += f; }
    const at = folded.indexOf([...q].map(fold).join(''));
    if (at < 0) return esc(text);
    const a = mp[at], b = (mp[at + q.length - 1] ?? text.length - 1) + 1;
    return esc(text.slice(0, a)) + '<mark>' + esc(text.slice(a, b)) + '</mark>' + esc(text.slice(b));
  }

  /* ------------------------------------------------------------------ */
  /* UI (topbar)                                                          */
  /* ------------------------------------------------------------------ */
  const topbar = document.getElementById('topbar');
  if (!topbar || topbar.querySelector('.cv-search')) return;
  const listId = 'sx-list';
  const input = h('input.cv-search__input', {
    type: 'search', placeholder: 'Search', autocomplete: 'off', spellcheck: 'false',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': listId, 'aria-autocomplete': 'list',
    'aria-label': 'Search cities, provinces, wonders, legions, places, battles and ancient passages', title: 'Search (/)',
  });
  const list = h('ul.cv-search__list', { id: listId, role: 'listbox', hidden: true });
  const toggle = h('button.cv-search__toggle', { type: 'button', 'aria-label': 'Search', title: 'Search (/)',
    html: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m13 13 4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' });
  const wrap = h('div.cv-search', { role: 'search' }, toggle, input, h('kbd.cv-search__kbd', { 'aria-hidden': 'true' }, '/'), list);
  topbar.insertBefore(wrap, topbar.querySelector('#turn') || topbar.querySelector('.topbar__nav') || null);

  let results = [], active = -1;
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; input.removeAttribute('aria-activedescendant'); };
  const choose = e => {
    if (!e) return;
    close(); input.value = ''; input.blur(); wrap.classList.remove('is-open');
    map.clearTip?.();
    e.go();
  };
  const setActive = i => {
    active = i;
    [...list.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    if (i >= 0) { input.setAttribute('aria-activedescendant', `sx-opt-${i}`); list.children[i]?.scrollIntoView({ block: 'nearest' }); }
  };
  const renderList = () => {
    const q = input.value;
    results = search(q);
    list.replaceChildren();
    if (!q.trim()) { close(); return; }
    if (!results.length) list.append(h('li.cv-search__none', cites ? 'Nothing found' : 'Nothing found (ancient passages still loading)'));
    else results.forEach((e, k) => {
      list.append(h('li.cv-search__opt', {
        id: `sx-opt-${k}`, role: 'option', 'aria-selected': 'false',
        onmousedown: ev => ev.preventDefault(), // keep focus; choose on click so the mouseup does not fall through to the map
        onclick: ev => { ev.preventDefault(); ev.stopPropagation(); choose(e); },
        onmousemove: () => { if (active !== k) setActive(k); },
      },
        e.kind === 'city' ? h('span.cv-search__size', { class: e.off ? 'is-off' : null }, e.size ?? '·') : h('span.cv-search__kind', { html: KIND[e.kind].icon, title: KIND[e.kind].label }),
        h('span.cv-search__main', h('span.cv-search__name', { html: hl(e.title, q) }), e.sub ? h('span.cv-search__alt', { html: hl(e.sub, q) }) : null),
        h('span.cv-search__prov', KIND[e.kind].label)));
    });
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
    setActive(results.length ? 0 : -1);
  };
  input.addEventListener('input', renderList);
  input.addEventListener('focus', () => { if (input.value.trim()) renderList(); citeIndex().catch(() => null); });
  input.addEventListener('blur', () => setTimeout(() => { close(); if (!input.value) wrap.classList.remove('is-open'); }, 120));
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) renderList(); else setActive(Math.min(results.length - 1, active + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, active - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(results[active >= 0 ? active : 0]); }
    else if (e.key === 'Escape') { e.stopPropagation(); if (!list.hidden) close(); else { input.value = ''; input.blur(); wrap.classList.remove('is-open'); } }
  });
  toggle.addEventListener('click', () => { wrap.classList.add('is-open'); input.focus(); });

  RC.search = {
    focus() { wrap.classList.add('is-open'); input.focus(); input.select(); },
    query: q => search(q), citeIndex,
  };
}
