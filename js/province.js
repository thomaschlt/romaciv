// ROMACIV — province selection (v7 interaction): dim the rest of the map, a pulsing gold border with travelling
// dashes, and a stats panel ('prov') with ranks among the provinces ("#k of N").
//
// How to select: Shift-click anywhere on a province; a plain click on empty land at Empire zoom (hexPx < 10);
// search results of kind Province; `RC.province.select(idOrName)`; the URL (#panel=prov&id=dare_prov_achaia or the
// tolerant #prov=Achaea). Closing the panel (×, Esc, another right panel) clears the selection.
//
// Figures are aggregated from the 25 km hex grid (hexes.json): a hex belongs to the province that map.js's
// borders give it (DARE polygon majority, Empire land without a province joined to its neighbour). Each figure
// keeps the status and sources of the hex column it sums (lenses.json); DARE area and city counts keep theirs.
// Technique studied from usaciv (render/map.js drawSelectedState, ui/statePanel.js); code written for ROMACIV.

import { h, mount, badge, caveat, fmtNum, fmtCompact, YIELDS, tx, clamp } from './util.js';
import { canonicalProvince, PROVINCE_ALIAS, provinceLabel, PROVINCE_NOTE_117 } from './search.js';

const HEX_KM2 = 541.27; // pointy hex, 25 km centre to centre: (√3 / 2) · 25²
const PULSE_MS = 3900;

export function init(RC) {
  const D = RC.data, map = RC.map;
  const HX = D.hexes, C = HX.cols, dicts = HX.dicts;
  const N = C.q.length;
  const col = (name, i) => { const v = C[name]?.[i]; return v === null || v === undefined ? null : v / (HX.scales?.[name] || 1); };
  const feats = D.provinces?.features || [];
  const lensOf = key => D.lensByKey?.get(key) || null;

  /* ---------- aggregation (once, lazily) ---------- */
  let STATS = null;
  function compute() {
    if (STATS) return STATS;
    const nP = dicts.province.length;
    const P = Array.from({ length: nP }, (_, p) => ({
      p, id: dicts.province_id?.[p] || dicts.province[p], name: dicts.province[p],
      display: provinceLabel(feats[p]?.properties?.display_name || dicts.province[p]), feat: feats[p] || null,
      hexes: 0, pop: 0, road_km: 0, inscr: 0, daysSum: 0, daysN: 0, legions: 0, fleets: 0, cities: [], wonders: 0,
      y: Object.fromEntries(YIELDS.map(y => [y.key, 0])),
    }));
    // A record that names its own province (cities: `prov`, the DARE polygon holding the city point; wonders:
    // `province`; units: `province_dare`) counts there, not in the province the 25 km hex raster gives its hex:
    // Rome's hex is mostly Samnium (regio IV) on the raster, but Rome is in regio VII. The hex that holds a city
    // follows the city's province too (largest city wins), so the city's people and yields stay with it.
    const pIndex = new Map(dicts.province.map((n, p) => [normName(n), p]));
    const provByName = n => (n ? pIndex.get(normName(n)) ?? -1 : -1);
    const provOfHexId = id => { const i = map.hexIndex(id); return i >= 0 ? map.provinceOfHex(i) : -1; };
    const hexPin = new Map();
    for (const c of [...(D.cities?.cities || [])].sort((a, b) => (a.pop || 0) - (b.pop || 0))) {
      if (c.active_117 === false || c.empire === false || !Number.isInteger(c.prov) || c.hx == null || c.hx < 0) continue;
      if (c.prov >= 0 && c.prov < nP) hexPin.set(c.hx, c.prov);
    }
    for (let i = 0; i < N; i++) {
      let p = map.provinceOfHex(i); if (p < 0) continue;
      if (hexPin.has(i)) p = hexPin.get(i);
      const o = P[p]; o.hexes++;
      o.pop += col('pop', i) || 0; o.road_km += col('road_km', i) || 0; o.inscr += col('inscr', i) || 0;
      const d = col('days_rome', i); if (d !== null) { o.daysSum += d; o.daysN++; }
      for (const y of YIELDS) o.y[y.key] += col(y.key, i) || 0;
    }
    let unitsOut = 0, wondersOut = 0;
    for (const u of D.units?.units || []) {
      if (!u.placed) continue;
      let p = provByName(u.province_dare); if (p < 0 && u.hex) p = provOfHexId(u.hex);
      if (p < 0) { unitsOut++; continue; }
      if (u.type === 'legion') P[p].legions++; else if (u.type === 'fleet') P[p].fleets++;
    }
    for (const w of D.wonders?.wonders || []) {
      if (w.exists_117 === false || w.in_empire_117 === false) continue;
      let p = provByName(w.province); if (p < 0 && w.hex) p = provOfHexId(w.hex);
      if (p >= 0) P[p].wonders++; else wondersOut++;
    }
    for (const c of D.cities?.cities || []) {
      if (c.active_117 === false) continue;
      const p = Number.isInteger(c.prov) && c.prov >= 0 && c.prov < nP ? c.prov : (c.hx != null && c.hx >= 0 ? map.provinceOfHex(c.hx) : -1);
      if (p >= 0) P[p].cities.push(c);
    }
    for (const o of P) {
      o.cities.sort((a, b) => (b.pop || 0) - (a.pop || 0));
      o.nCities = o.cities.length;
      o.urban = o.cities.reduce((s, c) => s + (c.pop || 0), 0);
      o.area = o.feat?.properties?.area_km2 ?? null;
      o.gridArea = o.hexes * HEX_KM2;
      o.days = o.daysN ? o.daysSum / o.daysN : null;
    }
    const list = P.filter(o => o.hexes > 0);
    // competition ranking (1 = largest; days: 1 = closest to Rome)
    const rank = (key, asc = false) => {
      const vals = list.map(o => ({ o, v: typeof key === 'function' ? key(o) : o[key] })).filter(x => x.v !== null && x.v !== undefined);
      vals.sort((a, b) => asc ? a.v - b.v : b.v - a.v);
      let prev = null, r = 0;
      vals.forEach((x, k) => { if (x.v !== prev) { r = k + 1; prev = x.v; } (x.o.rank ||= {})[typeof key === 'function' ? key.id : key] = r; });
      return vals.length;
    };
    const n = list.length;
    for (const k of ['area', 'pop', 'nCities', 'urban', 'road_km', 'legions', 'inscr', 'wonders']) rank(k);
    const dk = o => o.days; dk.id = 'days'; rank(dk, true);
    for (const y of YIELDS) { const f = o => o.y[y.key]; f.id = 'y_' + y.key; rank(f); }
    const byId = new Map(list.map(o => [o.id, o]));
    STATS = { list, n, byId, byP: P, unitsOut, wondersOut };
    return STATS;
  }

  /* ---------- id resolution (DARE id, name, display name, alias) ---------- */
  const normName = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function resolve(q) {
    if (q === null || q === undefined || q === '') return null;
    const S = compute();
    if (S.byId.has(q)) return q;
    if (Number.isInteger(q) && S.byP[q]?.hexes) return S.byP[q].id;
    const want = new Set([normName(q), normName(canonicalProvince(q))]);
    for (const [alias, canon] of Object.entries(PROVINCE_ALIAS)) if (want.has(normName(canon))) want.add(normName(alias));
    for (const o of S.list) if (want.has(normName(o.name)) || want.has(normName(o.display)) || want.has(normName(o.id.replace(/^dare_prov_/, '')))) return o.id;
    return null;
  }

  /* ---------- selection + overlay ---------- */
  let sel = null;        // {id, shape}
  let pulse0 = 0;
  const shapeOf = id => map.provinceShapes().find(s => s.id === id) || null;
  function setSelection(id) {
    if ((sel?.id || null) === (id || null)) { if (id) { pulse0 = performance.now(); map.requestRender(); } return; }
    sel = id ? { id, shape: shapeOf(id) } : null;
    RC.state.province = id || null;
    pulse0 = performance.now();
    map.requestRender();
    RC.emit('province:changed', id || null);
  }
  function frame(id, opts = {}) {
    const s = shapeOf(id); if (!s) return;
    const [x0, y0, x1, y1] = s.bb;
    map.fitWorld(x0, y0, x1, y1, { pad: 56, maxHexPx: 34, ...opts });
  }
  /** Selects a province (DARE id, name or alias): highlight + panel + framing. opts: {fly = true, panel = true}. */
  function select(q, opts = {}) {
    const id = resolve(q);
    if (!id) { if (q) console.warn(`[province] unknown province: ${q}`); return null; }
    setSelection(id);
    if (opts.panel !== false && !(RC.state.panel === 'prov' && RC.state.panelPayload?.id === id)) RC.openPanel('prov', { id });
    if (opts.fly !== false) frame(id); // after the panel (insets known) → the province fits the visible area
    return id;
  }
  function clear() { if (RC.state.panel === 'prov') RC.closePanel('right'); else setSelection(null); }

  RC.on('province:select', id => { if (!id) clear(); else select(id, { fly: true }); });

  map.addLayer({
    id: 'province-select', z: 46,
    draw(ctx, v) {
      if (!sel?.shape) return;
      const { k, cx, cy, width: W, height: H } = v;
      const m = new DOMMatrix([k, 0, 0, -k, W / 2 - cx * k, H / 2 + cy * k]);
      const outline = new Path2D(); outline.addPath(sel.shape.path, m);
      // 1. dim the rest of the map: screen rectangle minus the province (even-odd)
      const dim = new Path2D(); dim.rect(-10, -10, W + 20, H + 20); dim.addPath(outline);
      ctx.save();
      ctx.fillStyle = 'rgba(12, 9, 6, .56)'; ctx.fill(dim, 'evenodd');
      // 2. border: dark halo, pulsing gold glow, solid gold line, travelling light dashes
      const now = performance.now(), reduce = map.reducedMotion?.();
      const t = reduce ? PULSE_MS : now - pulse0, live = t < PULSE_MS;
      const amp = live ? 0.5 + 0.5 * Math.sin(t / 1000 * Math.PI * 2 * 0.9) : 0.35;
      const fade = live ? 1 : 0.8;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(20, 12, 4, .55)'; ctx.lineWidth = 6; ctx.stroke(outline);
      ctx.strokeStyle = `rgba(255, 205, 90, ${(0.22 + 0.38 * amp) * fade})`; ctx.lineWidth = 5 + 4 * amp; ctx.stroke(outline);
      ctx.strokeStyle = 'rgba(240, 190, 80, .95)'; ctx.lineWidth = 2.2; ctx.stroke(outline);
      ctx.setLineDash([9, 11]); ctx.lineDashOffset = reduce ? 0 : -(now / 1000) * 22;
      ctx.strokeStyle = 'rgba(255, 246, 214, .85)'; ctx.lineWidth = 1.1; ctx.stroke(outline);
      ctx.restore();
      if (live && !reduce) v.requestRender(); // animate the pulse ~4 s, then hold a still frame (no idle cost)
    },
  });

  /* ---------- panel ---------- */
  const rankChip = (r, n, what, asc = false) => r ? h('span.pv-rank', {
    class: r <= 3 ? 'is-top' : r <= 10 ? 'is-high' : null,
    'data-tip': `Rank ${r} of ${n} provinces and Italian regiones by ${what}${asc ? ' (1 = closest)' : ' (1 = largest)'}`,
  }, `#${r}`, h('span.pv-rank__of', ` of ${n}`)) : h('span.pv-rank.is-none', '—');
  const bar = (v, max) => h('span.pv-bar', h('span', { style: { width: `${clamp(max ? v / max * 100 : 0, 0, 100).toFixed(1)}%` } }));

  RC.registerPanel('prov', {
    title: p => { const o = p?.id && compute().byId.get(p.id); return o ? o.display : 'Province'; },
    side: 'right',
    render(el, payload) {
      const S = compute();
      const id = resolve(payload?.id);
      const o = id && S.byId.get(id);
      if (!o) { mount(el, caveat(`Unknown province: ${payload?.id || '—'}`, 'info')); return; }
      if (RC.state.province !== id) setSelection(id);
      RC.setPanelTitle('right', o.display);
      const color = D.provinceColorByName?.get(o.name) || '#b0a080';
      const max = k => Math.max(...S.list.map(x => (typeof k === 'function' ? k(x) : x[k]) || 0));
      const L = key => lensOf(key) || {};
      const row = (label, value, opts) => h('div.pv-stat',
        h('div.pv-stat__k', label, opts.status ? badge(opts.status, { sources: opts.sources, full: false, note: opts.note }) : null),
        h('div.pv-stat__v', value),
        rankChip(opts.raw === 0 ? null : o.rank?.[opts.rank], S.n, opts.what || label.toLowerCase(), opts.asc), // none of it: no rank
        opts.bar === false ? null : bar(opts.raw ?? 0, opts.max ?? 0));
      const fp = o.feat?.properties || {};
      const stats = [
        row('Area', o.area !== null ? `${fmtNum(Math.round(o.area / 100) * 100)} km²` : `≈ ${fmtNum(Math.round(o.gridArea / 100) * 100)} km²`,
          { status: o.area !== null ? (fp.status || 'attested') : 'inferred', sources: ['dare_provinces'], rank: 'area', raw: o.area ?? o.gridArea, max: max('area'), what: 'area',
            note: `DARE polygon area. Grid: ${fmtNum(o.hexes)} hexes × ${HEX_KM2} km² ≈ ${fmtNum(Math.round(o.gridArea / 1000) * 1000)} km².` }),
        row('Population', `c. ${fmtCompact(o.pop)}`, { status: L('pop').status || 'modeled', sources: L('pop').sources || ['hyde32'], rank: 'pop', raw: o.pop, max: max('pop'), what: 'population (HYDE)',
          note: 'Sum of the HYDE 3.2.1 cells of the province (model around AD 100; big cities are underestimated).' }),
        row('Cities in 117', fmtNum(o.nCities), { status: 'attested', sources: ['cities'], rank: 'nCities', raw: o.nCities, max: max('nCities'), what: 'number of cities',
          note: 'Cities of the gazetteer active in AD 117 whose hex lies in the province.' }),
        row('Urban population', o.urban ? `c. ${fmtCompact(o.urban)}` : '—', { status: 'inferred', sources: ['cities'], rank: 'urban', raw: o.urban, max: max('urban'), what: 'urban population',
          note: 'Sum of the city estimates (Hanson / modeled where no estimate is published; status per city in the City View).' }),
        row('Roads', `${fmtNum(Math.round(o.road_km))} km`, { status: L('roads').status || 'inferred', sources: L('roads').sources || ['itinere_live'], rank: 'road_km', raw: o.road_km, max: max('road_km'), what: 'road length' }),
        row('Legions', o.legions || o.fleets ? `${o.legions}${o.fleets ? ` + ${o.fleets} fleet${o.fleets > 1 ? 's' : ''}` : ''}` : '0',
          { status: 'attested', sources: ['legions_117', 'fleets_117'], rank: 'legions', raw: o.legions, max: max('legions'), what: 'legions stationed',
            note: 'Legionary bases and fleet stations of AD 117 (units.json) whose camp hex lies in the province.' }),
        row('Inscriptions', fmtNum(Math.round(o.inscr)), { status: L('inscriptions').status || 'attested', sources: L('inscriptions').sources || ['inscriptions'], rank: 'inscr', raw: o.inscr, max: max('inscr'), what: 'inscriptions' }),
        row('Wonders', fmtNum(o.wonders), { status: 'inferred', sources: ['wikidata_wonders'], rank: 'wonders', raw: o.wonders, max: max('wonders'), what: 'wonders' }),
        row('Days from Rome', o.days !== null ? `${o.days.toFixed(1)} d` : '—', { status: L('days_from_rome').status || 'modeled', sources: L('days_from_rome').sources || ['orbis'], rank: 'days', asc: true, bar: false, what: 'mean travel time from Rome',
          note: 'Mean over the province hexes of the ORBIS fastest-route days from Rome (model).' }),
      ];
      const ys = YIELDS.map(y => {
        const r = o.rank?.['y_' + y.key];
        return h('div.pv-yield', { 'data-tip': `${y.label}: ${fmtNum(Math.round(o.y[y.key]))} points over ${fmtNum(o.hexes)} hexes (mean ${(o.y[y.key] / o.hexes).toFixed(1)} / 8 per hex)\nRank ${r} of ${S.n} provinces and Italian regiones (1 = largest total)\nModeled score; rules under "?"` },
          h('span.pv-yield__i', { html: y.icon }), h('b', fmtCompact(Math.round(o.y[y.key]))), h('span.pv-yield__r', { class: r <= 3 ? 'is-top' : null }, `#${r} of ${S.n}`));
      });
      const top = o.cities.filter(c => c.size).slice(0, 6);
      const notes = RC.research?.provinceBlock?.(id, { limit: 2 }) || null;
      mount(el,
        h('div.pv-band', { style: { '--pv-c': color } },
          h('div.pv-band__name', o.display),
          h('div.pv-band__sub', /^Regio /.test(o.display) ? 'Augustan regio of Italy · DARE ' : 'Roman province · DARE ', badge(fp.status || 'attested', { sources: [fp.source || 'dare_provinces'], note: fp.date_status ? `Boundary date: ${fp.date_status}` : null })),
          PROVINCE_NOTE_117[o.name] ? h('div.pv-band__note.xsmall', badge(PROVINCE_NOTE_117[o.name].status, { sources: ['dare_provinces'], full: false, note: PROVINCE_NOTE_117[o.name].src }), ' ', PROVINCE_NOTE_117[o.name].text) : null),
        h('section.section',
          h('h3.section__title', 'The province in AD 117'),
          h('div.pv-stats', stats)),
        h('section.section',
          h('h3.section__title', 'Yields (sum of the hexes)', badge('modeled', { sources: [...new Set(YIELDS.flatMap(y => L(y.key).sources || []))], full: false })),
          h('div.pv-yields', ys)),
        top.length ? h('section.section',
          h('h3.section__title', 'Largest cities'),
          h('ol.pv-cities', top.map(c => h('li', h('a', { href: `#city=${c.id}`, onclick: e => { e.preventDefault(); RC.selectCity(c.id, { fly: true }); } }, c.name_la || c.name),
            h('span.muted.xsmall', c.pop ? ` c. ${fmtCompact(c.pop)}` : ''), c.size ? h('span.pv-size', String(c.size)) : null)))) : null,
        RC.features?.provinceSection?.(id) || null,
        notes || h('p.small', h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => RC.openPanel('province', { id }) }, 'Ancient sources on this province')),
        h('div.pv-actions',
          h('button.btn.btn--small', { type: 'button', onclick: () => frame(id) }, 'Frame on the map'),
          h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => RC.share?.open?.() }, 'Share')),
        h('p.xsmall.muted.pv-method', `Ranks among the ${S.n} provinces and Italian regiones with land in the 117 grid (DARE). Totals sum the 25 km hexes the map assigns to the province; each figure carries the status of its source column.`),
      );
    },
    onClose() { setSelection(null); },
  });

  RC.province = {
    select, clear, resolve,
    /** Selected DARE id or null. */
    selected: () => sel?.id || null,
    /** Aggregates of one province: {id, name, display, hexes, area, pop, nCities, urban, road_km, legions, fleets, inscr, wonders, days, y:{food…}, rank:{…}} */
    stats: id => compute().byId.get(resolve(id)) || null,
    /** All provinces with land in the grid (same objects as stats). */
    list: () => compute().list,
    /** Display name of a provinces.json / hexes dict index (cities.json `prov`), or null. */
    nameOf: p => compute().byP[p]?.display || null,
    /** Located units and Empire wonders that fall in no province: {units, wonders}. */
    unassigned: () => ({ units: compute().unitsOut, wonders: compute().wondersOut }),
    get count() { return compute().n; },
  };
}
