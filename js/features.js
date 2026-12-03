// ROMACIV v8 — "Roman world" feature toggles (registry + UI + helper wiring).
// RC.features = { isOn(key), set(key, on), list(), reset(), controls(), quickKeys, citySection(id), cityHoverHTML(id),
//                 provinceSection(id), packages }
// - Collects the FEAT entries exported by every js/feat_<pkg>.js (same module instances app.js inits later).
// - State persists in localStorage ('romaciv.features.v1', wrapped in try/catch; the map works without it).
// - set() emits 'features:change' {key, on} on the bus and re-renders the map.
// - UI: a "Roman world" fieldset in the Lenses panel (lenses.js calls RC.features.controls()) and a group of quick
//   toggles in the bottom lens bar (aqueducts, limes, routes, polities).
// - Wiring: City View overview section, city hover line (map.addTooltipExtra('city')), province panel section,
//   hex tooltip lines (map.addTooltipExtra('hex')) from the packages' cityInfo / provinceInfo / hexInfo helpers.
// Initialised in app.js FIRST (before the other modules), after the map exists.

// aqueducts (v11), limes (v12) and polities (v13) packages removed at the user's request
export const PACKAGES = ['canals', 'milestones', 'routes', 'trade', 'admin', 'culture'];
const PKG_LABEL = {
  aqueducts: 'Water supply', canals: 'Canals', limes: 'Frontiers and army', milestones: 'Roads and walls',
  routes: 'Transport and grain supply', trade: 'Trade', polities: 'Beyond the frontier', admin: 'Government', culture: 'Coins and languages',
};
/* Integrator defaults (readability at Empire zoom): on = aqueducts, limes, Trajanic milestones, polities, canals.
   Package defaults not listed here are overridden to off. */
const DEFAULT_ON = new Set(['milestones', 'canals']);
const STORE = 'romaciv.features.v1';

const ICON = {
  aqueducts: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 7h20v2.6H2z" fill="currentColor"/><path d="M3.5 9.6V19h3v-3.6a2.5 2.5 0 0 1 5 0V19h1v-3.6a2.5 2.5 0 0 1 5 0V19h3V9.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M3 5.4h18" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 1.6"/></svg>',
  limes: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20V9l2-2 2 2v11M17 20V9l2-2 2 2v11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7 13h10M7 17h10M9 11v9M12 11v9M15 11v9" stroke="currentColor" stroke-width="1.4"/></svg>',
  routes: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 17c2.5 2 5.5 2 8 0s5.5-2 8 0 2.5 1.2 3 1.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M6 13.5h11l-2 2.5H8z" fill="currentColor"/><path d="M11.5 4v9.5M11.5 4.5l5 7h-5z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/></svg>',
  polities: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M5.8 4h12.4l-2.6 4 2.6 4H5.8z" fill="currentColor" fill-opacity=".85"/></svg>',
};
const QUICK = [
  { id: 'routes', label: 'Routes', keys: ['routes_rivers', 'routes_annona'], tip: 'Navigable rivers and the grain convoys feeding Rome (Itiner-e, ORBIS; routes modeled)' },
];

export async function init(RC) {
  const U = RC.util, { h, esc } = U;
  if (!document.querySelector('link[href$="css/features.css"]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/features.css'; document.head.append(l);
  }

  /* ---------------- registry ---------------- */
  const entries = [];   // {key, label, tip, group, def, pkg, pkgDef}
  const byKey = new Map();
  const loaded = await Promise.allSettled(PACKAGES.map(p => import(`./feat_${p}.js`)));
  loaded.forEach((r, k) => {
    if (r.status !== 'fulfilled') { console.error(`[features] feat_${PACKAGES[k]}:`, r.reason); return; }
    for (const f of r.value.FEAT || []) {
      if (!f?.key || byKey.has(f.key)) continue;
      const e = { ...f, pkg: PACKAGES[k], pkgDef: !!f.def, def: DEFAULT_ON.has(f.key) };
      entries.push(e); byKey.set(f.key, e);
    }
  });
  const user = {};
  try { Object.assign(user, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch { /* storage unavailable */ }
  const on = new Map(entries.map(e => [e.key, typeof user[e.key] === 'boolean' ? user[e.key] : e.def]));

  function isOn(key) { return on.has(key) ? on.get(key) : undefined; }
  function persist() { try { localStorage.setItem(STORE, JSON.stringify(user)); } catch { /* ignored */ } }
  function sync() {
    document.querySelectorAll('[data-feat]').forEach(el => { const v = !!on.get(el.dataset.feat); if (el.type === 'checkbox') el.checked = v; });
    document.querySelectorAll('[data-featq]').forEach(el => {
      const q = QUICK.find(x => x.id === el.dataset.featq); if (q) el.setAttribute('aria-pressed', String(q.keys.some(k => on.get(k))));
    });
  }
  let renderQueued = false;
  function changed(keys) {
    sync();
    for (const key of keys) RC.emit('features:change', { key, on: !!on.get(key) });
    if (!renderQueued) { renderQueued = true; requestAnimationFrame(() => { renderQueued = false; RC.map?.render?.(); }); setTimeout(() => RC.map?.render?.(), 120); }
  }
  function setMany(keys, v) {
    const ch = [];
    for (const key of keys) { if (!on.has(key)) { console.warn(`[features] unknown key: ${key}`); continue; } if (on.get(key) !== !!v) ch.push(key); on.set(key, !!v); user[key] = !!v; }
    persist(); if (ch.length) changed(ch);
  }
  /* Province-wide colour fills are mutually exclusive (one thematic fill at a time stays readable). */
  const FILLS = ['admin_gov', 'coinage', 'languages'];
  /* v8 polish (critic 16): the modelled sea lanes and the amphora flows both web the whole Mediterranean; one at a time. */
  const LANES = ['routes_sea', 'trade_flows'];
  const EXCL = [FILLS, LANES];
  function set(key, v) { setMany([key], v); if (v) for (const g of EXCL) if (g.includes(key)) setMany(g.filter(k => k !== key && on.get(k)), false); }
  function reset() { for (const k of Object.keys(user)) delete user[k]; persist(); const ch = entries.map(e => e.key); for (const e of entries) on.set(e.key, e.def); changed(ch); }
  function list() { return entries.map(e => ({ key: e.key, label: e.label, tip: e.tip, group: e.group, pkg: e.pkg, def: e.def, packageDefault: e.pkgDef, on: !!on.get(e.key) })); }

  /* ---------------- Lenses panel group ---------------- */
  function controls() {
    const groups = PACKAGES.map(p => [p, entries.filter(e => e.pkg === p)]).filter(([, l]) => l.length);
    return h('fieldset.rs-ovs.rw-ovs', h('legend.xsmall', 'Roman world in AD 117'),
      h('p.xsmall.muted.rw-help', 'Map layers built from dated sources. Every item carries its status (A / I / M) and source; works later than 117 appear only as grey ghosts.'),
      groups.map(([p, l]) => h('div.rw-grp',
        h('div.rw-grp__t', PKG_LABEL[p] || p),
        l.map(e => h('label.rs-ov.rw-ov', { 'data-tip': e.tip },
          h('input', { type: 'checkbox', checked: on.get(e.key) ? true : null, dataset: { feat: e.key }, onchange: ev => set(e.key, ev.target.checked) }), ' ', e.label)))),
      h('button.btn.btn--small.btn--ghost.rw-reset', { type: 'button', onclick: reset, 'data-tip': 'Back to the default Roman world layers' }, 'Reset Roman world layers'));
  }

  /* ---------------- quick toggles in the bottom lens bar ---------------- */
  function mountQuick() {
    const bar = document.querySelector('.lbar'); if (!bar || bar.querySelector('.rw-dock')) return;
    const wrap = h('span.lens-dock.rw-dock', { role: 'group', 'aria-label': 'Roman world layers' }, h('span.lens-dock__sep', { 'aria-hidden': 'true' }));
    for (const q of QUICK) {
      if (!q.keys.some(k => on.has(k))) continue;
      wrap.append(h('button.lbar__b.lens-dock__b.rw-q', {
        type: 'button', 'data-tip': `${q.label}\n${q.tip}`, 'aria-label': q.label, 'aria-pressed': String(q.keys.some(k => on.get(k))), dataset: { featq: q.id },
        onclick: () => setMany(q.keys.filter(k => on.has(k)), !q.keys.some(k => on.get(k))),
        html: `<span class="lbar__i">${ICON[q.id]}</span><span class="lbar__l">${esc(q.label)}</span>`,
      }));
    }
    bar.append(wrap);
  }
  RC.once('app:ready', () => { mountQuick(); setTimeout(() => { mountQuick(); sync(); }, 400); });

  /* ---------------- wiring: city / province / hex ---------------- */
  const pk = name => RC['feat_' + name];
  const safe = fn => { try { return fn() || null; } catch (e) { console.warn('[features]', e); return null; } };
  const CITY_PARTS = [
    ['Civic status and imperial cult', () => 'admin'],
    ['Walls in 117', () => 'milestones'],
    ['Canals', () => 'canals'],
    ['Grain supply and river transport', () => 'routes'],
    ['Trade', () => 'trade'],
    ['Mint under Trajan', () => 'culture'],
  ];
  /** City View overview section (DOM) or null. */
  function citySection(id) {
    const blocks = [];
    for (const [title, p] of CITY_PARTS) {
      const html = safe(() => pk(p())?.cityInfo?.(id));
      if (html) blocks.push(h('div.rw-block', h('div.rw-block__t', title), h('div.rw-block__b', { html })));
    }
    if (!blocks.length) return null;
    return h('section.section.rw-section', h('h3.section__title', 'Roman world in AD 117'), ...blocks);
  }
  const CIVIC_SHORT = { urbs: 'Urbs', colonia: 'Colonia', municipium: 'Municipium', libera: 'Free city', foederata: 'Allied city', stipendiaria: 'Tributary city', latin: 'Latin rights', polis: 'Greek polis' };
  const WALL_SHORT = { before: 'walled before 117', undated: 'walls (date unknown)', later: 'unwalled in 117 (walls later)' };
  /** One compact line for the city hover card. */
  function cityHoverHTML(id, opts = {}) {
    const bits = [];
    const adm = opts.civic === false ? null : safe(() => pk('admin')?.data?.cities?.find?.(c => c.id === id));
    // v8 polish: a status read from an undated Hanson record is shown with '?' (inferred for 117, may be a later grant)
    if (adm?.s && CIVIC_SHORT[adm.s]) bits.push(`${esc(CIVIC_SHORT[adm.s])}${adm.undated_hanson ? '?' : ''} ${U.badgeHTML(adm.status || 'inferred', { sources: (adm.src || ['cities']).join(';'), full: false, note: adm.note || null })}`);
    const w = safe(() => pk('milestones')?.data?.()?.walls?.find?.(x => x.city === id));
    if (w && WALL_SHORT[w.state]) bits.push(esc(WALL_SHORT[w.state]));
    const nAq = safe(() => pk('aqueducts')?.cityCount?.(id)) || 0;   // named aqueducts in use in 117 (later systems excluded)
    if (nAq) bits.push(`${nAq} aqueduct${nAq > 1 ? 's' : ''}`);
    if (!bits.length) return '';
    return `<div class="tt__row rw-hover"><span class="tt__k">AD 117</span> ${bits.join(' · ')}</div>`;
  }
  /** Province panel section (DOM) or null. */
  function provinceSection(id) {
    const parts = [
      ['Government', safe(() => pk('admin')?.provinceInfo?.(id))],
      ['Auxiliary units (diplomas)', safe(() => pk('limes')?.provinceInfo?.(id, { max: 0 }))],
      ['Coinage and language', safe(() => pk('culture')?.provinceInfo?.(id))],
    ].filter(([, html]) => html);
    if (!parts.length) return null;
    return h('section.section.rw-section', h('h3.section__title', 'Roman world in AD 117'),
      parts.map(([t, html]) => h('div.rw-block', h('div.rw-block__t', t), h('div.rw-block__b', { html }))));
  }
  const map = RC.map;
  /** Hex tooltip lines of the layers that are on (html, '' if none). */
  function hexHTML(i, id) {
    const rows = [];
    if (on.get('aqueducts') || on.get('waterworks')) rows.push(safe(() => pk('aqueducts')?.hexInfo?.(i)));
    if (on.get('milestones')) {
      // the milestone card is a full tooltip card: keep its title and subtitle as one row inside the hex card
      const ms = safe(() => pk('milestones')?.hexInfo?.(i));
      const t = ms && /class="tt__title">(.*?)<\/div>/.exec(ms), st = ms && /class="tt__sub">(.*?)<\/div>/.exec(ms);
      if (t) rows.push(`<div class="tt__row"><b>${t[1]}</b>${st ? ` <span class="tt__muted">· ${st[1]}</span>` : ''}</div>`);
    }
    if (on.get('auxilia')) rows.push(safe(() => pk('limes')?.hexInfo?.(id)));
    if (on.get('trade_wrecks')) rows.push(safe(() => pk('trade')?.hexInfo?.(id)));
    const s = rows.filter(Boolean).join('');
    return s ? `<div class="rw-hex"><div class="tt__lead">Roman world</div>${s}</div>` : '';
  }
  map?.addTooltipExtra?.('hex', hexHTML);
  map?.addTooltipExtra?.('city', (i, id) => cityHoverHTML(id));

  RC.features = { isOn, set, setMany, list, reset, controls, quick: QUICK, citySection, cityHoverHTML, provinceSection, hexHTML, packages: PACKAGES };
}
