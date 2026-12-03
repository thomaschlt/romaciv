import * as SP from './sprites.js';
// ROMACIV — Civilopedia module.
// Right panels: "wonders" (Wonders), "legions" (Legions and fleets), "help" ("?" button: about,
// sources, rules, limits, grid) + welcome screen on first load.
// Data: wonders.json, units.json, sources.json, rules.json (+ hexes/cities/lenses for caveats and the grid).
// Contract: web/js/API.md; schemas: web/data/README.md. CSS: web/css/civilopedia.css (prefix .cp-), loaded here.

const WELCOME_KEY = 'romaciv:welcome-v1';
const LEGIONS_OVERLAY = 'cp-legions';
const FOCUS_OVERLAY = 'cp-focus';

/* ------------------------------------------------------------------ */
/* Aides locales                                                       */
/* ------------------------------------------------------------------ */

/** Cleans leftover wiki markup ("[[Szőny|Brigetio]]*" → "Brigetio"). */
function wikiClean(s) {
  return String(s ?? '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/\{\{\s*(?:circa|c\.|ca)\s*\|\s*([^}|]+)[^}]*\}\}/gi, 'c. $1')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&ndash;/g, '–').replace(/&amp;/g, '&')
    .replace(/\.;/g, ';')
    .replace(/'{2,}/g, '')
    .replace(/\*(?=\s|$|\))/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
const isUrl = s => /^https?:\/\//i.test(String(s || ''));
/** Splits an "a ; b" string into http(s) URLs. */
const splitUrls = s => String(s || '').split(/\s+;\s+|\s+(?=https?:)/).map(x => x.trim()).filter(isUrl);
function truncate(s, n) { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; }
function hostOf(u) { try { return new URL(u).host.replace(/^www\./, ''); } catch { return u; } }
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** License class (free text from sources.json): nc | unclear | open. Matches both legacy French and English wording. */
function licenseClass(lic) {
  const L = String(lic || '');
  if (/\bNC\b|BY-NC|NonCommercial|non[- ]commercia/i.test(L)) return 'nc';
  if (/aucune licence|sans licence|inconnue|non vérifiable|no licen[cs]e|unknown|unverifiable|not verifiable|terms (and conditions )?of use|DPPL|sans objet|not applicable|Copyright ©/i.test(L)) return 'unclear';
  if (/CC0|domaine public|public domain|CC[- ]?BY|ODbL|Creative Commons|unrestricted|sans restriction|no restriction/i.test(L)) return 'open';
  return 'unclear';
}
const LICENSE_CLASS = {
  nc: { label: 'Non-commercial', tip: 'Non-commercial license (CC BY-NC…) or non-commercial use requested: no commercial reuse, attribution required.' },
  unclear: { label: 'Not explicit', tip: 'No explicit (or verifiable) open license: cite the source; reuse to be confirmed.' },
  open: { label: 'Open', tip: 'Open license (CC BY, CC BY-SA, CC0, ODbL, public domain): attribution as required by the license.' },
};
/** Short license label: "CC BY-NC-SA 4.0 · CC0". */
function shortLicense(lic) {
  const L0 = String(lic || '');
  const firstPhrase = () => { const f = L0.split(/ [—:(]| \(|\. /)[0]; return truncate(f.length >= 12 ? f : L0, 48) || '—'; };
  const cls = licenseClass(L0);
  if (cls === 'unclear') return firstPhrase();
  const L = L0
    .replace(/Creative Commons Attribution[- ]NonCommercial[- ]ShareAlike (\d\.\d)/gi, 'CC BY-NC-SA $1')
    .replace(/Creative Commons Attribution[- ]NonCommercial (\d\.\d)/gi, 'CC BY-NC $1')
    .replace(/Creative Commons Attribution[- ]ShareAlike (\d\.\d)/gi, 'CC BY-SA $1')
    .replace(/Creative Commons Attribution (\d\.\d)/gi, 'CC BY $1');
  const re = /CC[- ]?BY(?:[- ](?:NC|SA|ND))*(?:[- ]\d\.\d)?|CC0(?:[- ]1\.0)?|ODbL(?: 1\.0)?|domaine public|public domain|DPPL/gi;
  const seen = new Set(); const out = [];
  for (const m of L.match(re) || []) {
    let t = m.replace(/^CC[- ]?BY/i, 'CC BY').replace(/-(\d\.\d)$/, ' $1').replace(/CC0[- ]1\.0/i, 'CC0').replace(/domaine public/i, 'public domain');
    t = t.replace(/^public domain$/i, 'Public domain');
    const k = t.toUpperCase();
    if (seen.has(k) || [...seen].some(x => x.startsWith(k + ' '))) continue;
    for (let i = out.length - 1; i >= 0; i--) if (k.startsWith(out[i].toUpperCase() + ' ')) { seen.delete(out[i].toUpperCase()); out.splice(i, 1); }
    seen.add(k); out.push(t);
  }
  if (cls === 'nc' && !out.some(t => /NC/.test(t))) out.push('non-commercial use');
  if (out.length) return out.slice(0, 4).join(' · ');
  return firstPhrase();
}
const SOURCE_STATUS = { ok: 'complete', partial: 'partial', unavailable: 'unavailable' };

/* ------------------------------------------------------------------ */
/* Module                                                              */
/* ------------------------------------------------------------------ */

/** @param {any} RC global object (window.RC) */
export function init(RC) {
  const U = RC.util;
  const { h, mount, badge, sourceLinks, sourceLink, caveat, fmtNum, fmtYear } = U;
  const D = RC.data;

  // module CSS (separate file, loaded once)
  if (!document.querySelector('link[data-cp-css]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: new URL('../css/civilopedia.css', import.meta.url).href, 'data-cp-css': '' }));
  }

  const W = D.wonders || { rules: [], wonders: [], excluded: [], checks: [] };
  const UN = D.units || { units: [], summary: {} };
  const SRC = D.sources?.sources || [];
  const RULES = D.rules || {};
  const ruleById = new Map((W.rules || []).map(r => [r.id, r]));
  const cityName = id => { const c = D.cityById?.get(id); return c ? (c.name_en || c.name || c.name_fr) : id; };
  const wName = w => w.name_en || w.name_fr || w.name;
  const cityCav = () => D.cities?.caveats_en || D.cities?.caveats_fr || {};
  const lensName = l => U.tx(l, 'name') || l.key;

  // sources → lenses / wonders citing them (for the source record)
  const usedBy = new Map();
  const addUse = (id, label) => { if (!id) return; if (!usedBy.has(id)) usedBy.set(id, new Set()); usedBy.get(id).add(label); };
  for (const l of D.lenses?.lenses || []) for (const s of l.sources || []) addUse(s, `lens "${lensName(l)}"`);
  for (const w of W.wonders || []) for (const s of w.sources || [w.source]) addUse(s, 'Wonders');
  for (const u of UN.units || []) addUse(u.source, u.type === 'fleet' ? 'Fleets' : 'Legions');

  /* ---------------- map overlays ---------------- */
  let focus = null; // {lon, lat, kind}
  function setFocus(obj) {
    focus = obj && obj.lon != null && obj.lat != null ? obj : null;
    if (!RC.map) return;
    if (focus) RC.map.addOverlay(FOCUS_OVERLAY, drawFocus); else RC.map.removeOverlay(FOCUS_OVERLAY);
  }
  function drawFocus(ctx, view) {
    if (!focus) return;
    const [sx, sy] = view.lonLatToScreen(focus.lon, focus.lat);
    const r = Math.max(12, Math.min(34, view.hexPx * 0.9));
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,8,6,.7)';
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = '#f2cf6b'; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
  }

  let legionsShown = false, lensBefore = null;
  const placedUnits = (UN.units || []).filter(u => u.placed && u.lon != null && u.lat != null);
  function drawLegions(ctx, view) {
    const hp = view.hexPx, r = Math.max(5, Math.min(16, hp * 0.5));
    const boxes = [];
    const hit = b => boxes.some(o => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y);
    ctx.font = `600 ${hp < 4 ? 10 : 11}px Cinzel, Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // fleets first (underneath), then legions
    const list = [...placedUnits].sort((a, b) => (a.type === 'legion') - (b.type === 'legion'));
    for (const u of list) {
      const [sx, sy] = view.lonLatToScreen(u.lon, u.lat);
      if (sx < -40 || sy < -40 || sx > view.width + 40 || sy > view.height + 40) continue;
      const leg = u.type === 'legion';
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = leg ? 'rgba(122,22,30,.42)' : 'rgba(24,52,82,.45)'; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = leg ? '#f2cf6b' : '#9fc4e0'; ctx.stroke();
      ctx.beginPath(); ctx.arc(sx, sy, 2, 0, Math.PI * 2); ctx.fillStyle = leg ? '#f2cf6b' : '#dfe8f0'; ctx.fill();
      if (!leg && hp < 6) continue;
      const t = leg ? (u.numeral || '') : u.name.replace(/^Classis\s+/i, '');
      if (!t) continue;
      const w = ctx.measureText(t).width + 8, bx = { x: sx - w / 2, y: sy + r + 2, w, h: 15 };
      if (hit(bx)) continue; boxes.push(bx);
      ctx.fillStyle = leg ? 'rgba(61,15,44,.92)' : 'rgba(18,36,58,.92)';
      ctx.fillRect(bx.x, bx.y, bx.w, bx.h);
      ctx.lineWidth = 1; ctx.strokeStyle = leg ? 'rgba(242,207,107,.8)' : 'rgba(159,196,224,.8)'; ctx.strokeRect(bx.x + .5, bx.y + .5, bx.w - 1, bx.h - 1);
      ctx.fillStyle = '#f6ead0'; ctx.fillText(t, sx, bx.y + bx.h / 2 + .5);
    }
  }
  function showLegions(on) {
    if (on === legionsShown || !RC.map) return;
    legionsShown = on;
    if (on) {
      lensBefore = RC.state.lens;
      RC.map.addOverlay(LEGIONS_OVERLAY, drawLegions);
      if (D.lensByKey?.has('legions')) RC.setLens('legions');
    } else {
      RC.map.removeOverlay(LEGIONS_OVERLAY);
      if (RC.state.lens === 'legions') RC.setLens(lensBefore && lensBefore !== 'legions' ? lensBefore : null);
    }
    document.querySelectorAll('[data-cp-legions-toggle]').forEach(b => {
      b.setAttribute('aria-pressed', String(on));
      b.querySelector('span').textContent = on ? 'Hide legions on the map' : 'Show legions on the map';
    });
  }

  /* ---------------- shared elements ---------------- */
  const extLink = (url, label) => h('a.cp-ext', { href: url, target: '_blank', rel: 'noopener noreferrer', 'data-tip': url }, label || hostOf(url), h('span.cp-ext__ico', { 'aria-hidden': 'true' }, '↗'));
  const refLink = (ref) => isUrl(ref) ? extLink(ref, hostOf(ref)) : h('code.cp-ref', { 'data-tip': 'Reference in the source' }, truncate(ref, 60));
  const ruleChip = (id, opts = {}) => {
    const r = ruleById.get(id);
    return h('button.chip.chip--bronze.cp-rulechip', {
      type: 'button', 'data-tip': r ? `${r.id} — ${r.label}\n${r.text}` : id,
      onclick: e => { e.stopPropagation(); RC.openPanel('wonders', { rule: id }); },
      ...opts,
    }, id);
  };
  function thumb(img, alt) {
    if (!img?.url || window.ROMACIV_NO_EXT_IMG) return h('div.cp-thumb.cp-thumb--empty', { 'aria-hidden': 'true', html: TEMPLE_SVG });
    const src = img.url + (img.url.includes('?') ? '&' : '?') + 'width=360';
    const el = h('img', { src, alt: alt || '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
    const box = h('div.cp-thumb', el);
    el.addEventListener('error', () => { box.classList.add('cp-thumb--empty'); box.innerHTML = TEMPLE_SVG; });
    if (img.kind === 'ville' || img.kind === 'city') box.append(h('span.cp-thumb__tag', { 'data-tip': img.license_note || 'Image of the city, not of the building' }, 'city'));
    return box;
  }
  function imageCredit(img) {
    if (!img || window.ROMACIV_NO_EXT_IMG) return null;
    return h('div.xsmall.muted.cp-credit',
      'Image: ', img.commons_page ? extLink(img.commons_page, 'Wikimedia Commons') : 'Wikimedia Commons',
      ' — ', img.license_note || 'license specific to the Commons file',
      img.source ? [' · via ', D.sourceById?.has(img.source) ? sourceLink(img.source) : img.source] : null);
  }

  /* ================================================================== */
  /* 1. WONDERS                                                          */
  /* ================================================================== */
  const wondersFor = rid => (W.wonders || [])
    .map(w => ({ w, sel: (w.selected_by || []).find(s => s.rule === rid) }))
    .filter(x => x.sel)
    .sort((a, b) => (a.sel.rank ?? 999) - (b.sel.rank ?? 999) || (a.w.order ?? 0) - (b.w.order ?? 0));

  function goWonder(w) {
    const cid = w.city?.city_id;
    setFocus({ lon: w.lon, lat: w.lat });
    if (cid && D.cityById?.has(cid)) {
      RC.selectCity(cid, { fly: false });
      RC.map?.flyTo(w.lon, w.lat, 48);
    } else {
      RC.openPanel('wonders', { id: w.id });
      RC.map?.flyTo(w.lon, w.lat, 48);
    }
  }

  function selLine(w, sel) {
    if (!sel) return null;
    const r = ruleById.get(sel.rule);
    return h('div.cp-sel',
      sel.rank != null ? h('span.cp-rank', { 'data-tip': `Rank ${sel.rank} for rule ${sel.rule}${r ? ` (${r.label})` : ''}` }, `#${sel.rank}`) : null,
      sel.value_label ? h('span.cp-sel__v', sel.value_label) : h('span.cp-sel__v.muted', r?.metric === 'exists' ? 'existence established in 117' : '—'),
      ' ', badge(sel.value_status || w.status, { sources: w.sources || w.source, note: w.value_query ? `Query: ${w.value_query}` : (w.capacity_source ? `Value: ${w.capacity_source}` : null) }));
  }
  function existsLine(w) {
    const e = w.exists_117; if (!e) return null;
    return h('div.cp-exists.small',
      h('span.cp-exists__k', 'Exists in 117: '),
      h('span', (U.fmtBasis(e.basis) || '—').replace(/\s*\((?:wikidata|wd):[^)]*\)/gi, '').replace(/\bconstruction\b/i, 'built')), ' ', badge(e.status, { sources: w.sources || w.source, note: 'Existence rule E117 (see "?" → Rules)' }));
  }

  function wonderCard(w, sel) {
    const others = (w.selected_by || []).map(s => s.rule).filter(r => r !== sel?.rule);
    const city = w.city?.city_id ? cityName(w.city.city_id) : null;
    const card = h('article.card.card--click.cp-wcard', {
      tabindex: 0, role: 'button', dataset: { id: w.id },
      'aria-label': `${wName(w)} — show on the map${city ? ' and open the City View' : ''}`,
      onclick: () => goWonder(w),
      onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goWonder(w); } },
    },
      thumb(w.image, wName(w)),
      h('div.cp-wcard__body',
        h('h4.card__title', wName(w)),
        h('div.cp-meta.xsmall',
          h('span', U.wonderCategory(w)),
          city ? [' · ', h('b', city)] : null,
          w.city?.dist_km ? h('span.muted', ` (${fmtNum(w.city.dist_km, 1)} km)`) : null,
          w.province ? h('span.muted', ` · ${w.province}`) : null),
        selLine(w, sel),
        existsLine(w),
        h('div.cp-wcard__foot',
          sel ? ruleChip(sel.rule) : null,
          others.length ? h('span.xsmall.muted', ' also ') : null, others.map(r => ruleChip(r)),
          h('span.cp-spacer'),
          h('span.xsmall', 'status ', badge(w.status, { sources: w.sources || w.source, full: false })),
          h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: e => { e.stopPropagation(); RC.openPanel('wonders', { id: w.id }); } }, 'Details'),
        ),
      ),
    );
    return card;
  }

  function wonderDetail(el, w) {
    setFocus({ lon: w.lon, lat: w.lat });
    const cid = w.city?.city_id && D.cityById?.has(w.city.city_id) ? w.city.city_id : null;
    const dims = w.dimensions ? Object.entries(w.dimensions).filter(([, v]) => v != null) : [];
    const DIM_LABEL = { ext_major_m: 'outer major axis', ext_minor_m: 'outer minor axis', length_m: 'length', height_m: 'height', width_m: 'width', cavea_diameter_m: 'cavea diameter', arena_major_m: 'arena major axis', arena_minor_m: 'arena minor axis', diameter_m: 'diameter' };
    mount(el,
      h('button.btn.btn--small.btn--ghost.cp-back', { type: 'button', onclick: () => RC.openPanel('wonders') }, '← All wonders'),
      // in-period picture: the wonder as drawn on the map (the modern photo goes to "Today" below)
      h('div.cp-hero.cp-hero--sprite', (() => { try { const cv = SP.getWonderSprite?.(w, 150, { dpr: devicePixelRatio || 1 }); if (!cv) return null; const out = document.createElement('canvas'); out.width = cv.width; out.height = cv.height; out.getContext('2d').drawImage(cv, 0, 0); out.style.width = `${cv.cssW || 150}px`; out.style.height = `${cv.cssH || 150}px`; return out; } catch (e) { return null; } })()),
      h('h3.cp-h', wName(w)),
      RC.stories?.best && w.city?.city_id ? (() => { const it = RC.stories.best('city', w.city.city_id); return it ? h('div.cp-quote', { html: RC.stories.quoteHTML(it, { lead: `In ${cityName(w.city.city_id)}:` }) }) : null; })() : null,
      h('div.cp-actions',
        h('button.btn.btn--primary.btn--small', { type: 'button', onclick: () => RC.map?.flyTo(w.lon, w.lat, 60) }, 'Show on map'),
        cid ? h('button.btn.btn--purple.btn--small', { type: 'button', onclick: () => goWonder(w) }, `City View: ${cityName(cid)}`) : null,
      ),
      existsLine(w),
      h('details.cp-details',
        h('summary', 'How this wonder was selected'),
        (w.selected_by || []).map(s => h('div.cp-why', ruleChip(s.rule), h('div', h('div.small', ruleById.get(s.rule)?.label || s.rule), selLine(w, s)))),
        w.value_query ? h('div.xsmall.muted', 'Query: ', h('code.cp-ref', w.value_query)) : null,
      ),
      h('section.section',
        h('h4.section__title', 'Details'),
        h('dl.kv',
          w.name && w.name !== wName(w) ? [h('dt', 'Name in the source'), h('dd.small', w.name)] : null,
          h('dt', 'Category'), h('dd', [U.wonderCategory(w), w.category_secondary ? ` (+ ${w.category_secondary})` : '']),
          h('dt', 'City'), h('dd', w.city ? [w.city.city_id ? cityName(w.city.city_id) : (w.city.name_en || w.city.name || w.city.name_fr), w.city.dist_km != null ? h('span.muted', ` ${fmtNum(w.city.dist_km, 1)} km away`) : null] : h('span.muted', 'no city nearby')),
          h('dt', 'Province'), h('dd', w.province || '—'),
          h('dt', 'Position'), h('dd', U.fmtLatLon(w.lat, w.lon, 3), h('span.muted', ` · hex ${w.hex || '—'}`)),
          w.in_empire_117 === false ? [h('dt', 'Empire'), h('dd', 'outside the AWMC extent of 117')] : null,
          w.capacity != null ? [h('dt', 'Capacity'), h('dd', U.provValue(w.capacity, { unit: 'seats', status: 'attested', sources: w.sources || w.source, note: w.capacity_source ? `Value: ${w.capacity_source}` : null }))] : null,
          ...dims.map(([k, v]) => [h('dt', DIM_LABEL[k] || k.replace(/_m$/, '').replace(/_/g, ' ')), h('dd', `${fmtNum(v)} m`)]),
          w.deity ? [h('dt', 'Deity'), h('dd', w.deity)] : null,
          w.cult_type ? [h('dt', 'Cult type'), h('dd', String(w.cult_type).replace(/_/g, ' '))] : null,
          w.n_votive_all_dates != null ? [h('dt', 'Dedications (all dates)'), h('dd', fmtNum(w.n_votive_all_dates))] : null,
          w.structures ? [h('dt', 'Structures'), h('dd', String(w.structures).split(';').map(x => { const q = x.endsWith('?'); const b = x.replace(/\?$/, ''); return (({ shipshed: 'ship sheds' })[b] || b) + (q ? ' (?)' : ''); }).join(', '))] : null,
          w.remains ? [h('dt', 'Remains'), h('dd', ({ submerged_or_silted: 'submerged or silted up' })[w.remains] || String(w.remains).replace(/_/g, ' '))] : null,
          w.earliest_author ? [h('dt', 'First mention'), h('dd', U.authorName(w.earliest_author))] : null,
          w.sitelinks != null ? [h('dt', 'Wikimedia editions'), h('dd', fmtNum(w.sitelinks))] : null,
          h('dt', 'Status'), h('dd', badge(w.status, { sources: w.sources || w.source })),
          h('dt', 'Sources'), h('dd', sourceLinks(w.sources || w.source)),
          w.source_ref ? [h('dt', 'Reference'), h('dd', refLink(w.source_ref))] : null,
          w.wikidata_id ? [h('dt', 'Wikidata'), h('dd', extLink(`https://www.wikidata.org/wiki/${w.wikidata_id}`, w.wikidata_id))] : null,
          w.pleiades_id ? [h('dt', 'Pleiades'), h('dd', extLink(`https://pleiades.stoa.org/places/${w.pleiades_id}`, w.pleiades_id))] : null,
        ),
        w.ancient_authors ? h('details.cp-details', h('summary', 'Ancient authors who mention it'), h('p.small.serif', w.ancient_authors)) : null,
      ),
      w.image?.url ? h('details.cp-details', h('summary', 'Today (modern photograph)'), thumb(w.image, wName(w)), imageCredit(w.image)) : null,
      w.image?.kind === 'ville' || w.image?.kind === 'city' ? caveat('The image shows the city, not the building.', 'info') : null,
    );
  }

  function wondersPanel(el, payload) {
    payload = payload || {};
    if (payload.id) {
      const w = D.wonderById?.get(payload.id);
      if (w) return wonderDetail(el, w);
    }
    setFocus(null);
    const view = payload.view === 'excluded' ? 'excluded' : (payload.rule && ruleById.has(payload.rule) ? payload.rule : 'all');
    const nav = h('div.cp-filter', { role: 'group', 'aria-label': 'Selection rules' },
      h('button.chip.cp-fchip', { type: 'button', 'aria-pressed': String(view === 'all'), onclick: () => RC.openPanel('wonders') }, `All (${W.wonders.length})`),
      (W.rules || []).map(r => h('button.chip.cp-fchip', { type: 'button', 'aria-pressed': String(view === r.id), 'data-tip': r.label, 'aria-label': `${r.id} — ${r.label}`, onclick: () => RC.openPanel('wonders', { rule: r.id }) }, r.id)),
      h('button.chip.cp-fchip', { type: 'button', 'aria-pressed': String(view === 'excluded'), onclick: () => RC.openPanel('wonders', { view: 'excluded' }) }, `Excluded (${(W.excluded || []).length})`),
    );
    const intro = h('div.cp-intro',
      h('p.lead', `${W.n_wonders ?? W.wonders.length} wonders selected mechanically by ${W.rules.length} published rules, not by hand.`),
      h('p.small.muted', 'Every building must exist in 117 (rule E117: built before, not destroyed). Click a card to fly to the site and open the city’s City View. ',
        h('a.source-link', { href: '#panel=help&tab=rules&doc=wonders', onclick: e => { e.preventDefault(); RC.openPanel('help', { tab: 'rules', doc: 'wonders' }); } }, 'Read the full rules')),
    );
    const groups = view === 'excluded' ? [excludedSection()]
      : (W.rules || []).filter(r => view === 'all' || r.id === view).map(r => {
        const items = wondersFor(r.id);
        const nEx = (W.excluded || []).filter(e => e.rule === r.id).length;
        return h('section.section.cp-group', { id: `cp-rule-${r.id}` },
          h('h4.section__title', `${r.id} · ${r.label}`),
          h('p.small.muted.cp-rtext', r.text),
          h('div.xsmall.muted.cp-rmeta',
            r.top_n ? `Top ${r.top_n}` : 'Full list', r.unit ? ` · measure: ${r.unit}` : '', r.min_value != null ? ` · minimum ${r.min_value}` : '',
            ` · ${items.length} selected`,
            nEx ? [' · ', h('a.source-link', { href: '#', onclick: e => { e.preventDefault(); RC.openPanel('wonders', { view: 'excluded' }); } }, `${nEx} excluded`)] : null),
          items.length ? items.map(({ w, sel }) => wonderCard(w, sel)) : h('div.placeholder', 'No building meets this rule.'),
          view !== 'all' && nEx ? excludedTable((W.excluded || []).filter(e => e.rule === r.id), r) : null,
        );
      });
    mount(el, intro, nav, groups,
      h('div.xsmall.muted.cp-foot', 'Images: Wikimedia Commons, each file under its own license (link on the details page). ',
        'Data: ', sourceLinks(['wikidata_monuments', 'wikipedia_monuments', 'pleiades', 'darmc_ports_degraauw'].filter(id => D.sourceById?.has(id)))));
  }

  function excludedTable(rows, rule) {
    return h('div.table-wrap.cp-extable', h('table.table',
      h('thead', h('tr', !rule ? h('th', 'Rule') : null, h('th', 'Building'), h('th.num', 'Value'), h('th', 'Reason for exclusion'), h('th', 'Ref.'))),
      h('tbody', rows.map(e => h('tr',
        !rule ? h('td', ruleChip(e.rule)) : null,
        h('td', e.name),
        h('td.num', e.value != null ? `${fmtNum(e.value)}${ruleById.get(e.rule)?.unit ? ' ' + ruleById.get(e.rule).unit : ''}` : '—'),
        h('td.small', e.reason || '—'),
        h('td', e.source_ref ? refLink(e.source_ref) : '—'),
      )))));
  }
  function excludedSection() {
    const ex = W.excluded || [];
    return h('section.section',
      h('h4.section__title', 'Excluded (transparency)'),
      h('p.small.muted', `${ex.length} candidates rejected by the rules, with the reason (most often: existence in 117 not established). Values are in the rule’s unit.`),
      excludedTable(ex, null),
      (W.checks || []).length ? h('div',
        h('h4.section__title', 'Sanity checks'),
        h('p.small.muted', 'Famous buildings checked by hand after the rules were applied:'),
        h('ul.list', W.checks.map(c => h('li.small',
          h('b', c.label), ' ', h(`span.chip${c.selected ? '.chip--bronze' : ''}`, c.selected ? 'selected' : 'not selected'), ' ',
          h('span.muted', c.comment || ''),
          c.exists_117?.basis ? h('div.xsmall.muted', `Basis: ${U.fmtBasis(c.exists_117.basis)}`) : null)))) : null,
    );
  }

  RC.registerPanel('wonders', {
    title: p => p?.id ? 'Wonder' : 'Wonders',
    side: 'right',
    bodyClass: 'cp-body',
    render: (el, p) => wondersPanel(el, p),
    onClose: () => setFocus(null),
  });

  /* ================================================================== */
  /* 2. LEGIONS & FLEETS                                                 */
  /* ================================================================== */
  const legions = (UN.units || []).filter(u => u.type === 'legion');
  const fleets = (UN.units || []).filter(u => u.type === 'fleet');
  const romanVal = s => { const M = { I: 1, V: 5, X: 10, L: 50, C: 100 }; let t = 0; s = String(s || '').toUpperCase(); for (let i = 0; i < s.length; i++) { const a = M[s[i]] || 0, b = M[s[i + 1]] || 0; t += a < b ? -a : a; } return t; };
  legions.sort((a, b) => romanVal(a.numeral) - romanVal(b.numeral) || a.name.localeCompare(b.name));

  function goUnit(u) {
    if (u.lon == null) return;
    setFocus({ lon: u.lon, lat: u.lat });
    RC.map?.flyTo(u.lon, u.lat, 40);
  }

  function unitDetail(u) {
    const cid = u.city_id && D.cityById?.has(u.city_id) ? u.city_id : null;
    const leg = u.type === 'legion';
    return h('article.card.cp-unit',
      h('div.cp-unit__head',
        h('span.cp-unit__ico', { 'aria-hidden': 'true', html: leg ? EAGLE_SVG : ANCHOR_SVG }),
        h('div', h('h3.cp-h', u.name), h('div.xsmall.muted', leg ? 'Legion' : (u.fleet_type === 'praetorian' ? 'Praetorian fleet' : 'Provincial fleet'), ' · ', badge(u.status, { sources: u.source, note: u.source_ref }))),
      ),
      h('dl.kv',
        leg ? [h('dt', 'Cognomen'), h('dd', u.cognomen || '—')] : null,
        h('dt', leg ? 'Camp (117)' : 'Base'), h('dd', (leg ? u.camp : u.base) || h('span.muted', 'not located')),
        h('dt', 'Province'), h('dd', u.province_dare || u.province || u.province_source || '—', u.province_source && u.province_source !== (u.province_dare || u.province) ? h('span.muted', ` (source: ${u.province_source})`) : null),
        leg && (u.station_start != null || u.station_end != null) ? [h('dt', 'Stationed'), h('dd', `${fmtYear(u.station_start, true)} → ${fmtYear(u.station_end, true)}`)] : null,
        leg && u.founded != null ? [h('dt', 'Raised / disbanded'), h('dd', `${fmtYear(u.founded)} · ${u.disbanded != null ? fmtYear(u.disbanded) : '—'}`)] : null,
        !leg && u.established != null ? [h('dt', 'Established'), h('dd', fmtYear(u.established))] : null,
        leg ? [h('dt', 'Main base'), h('dd', u.main_base ? 'yes' : 'no')] : null,
        (u.alt_stations_117 || []).length ? [h('dt', 'Other stations'), h('dd', u.alt_stations_117.map(wikiClean).join('; '))] : null,
        h('dt', 'Evidence'), h('dd.serif.cp-evidence', `“${wikiClean(u.evidence) || '—'}”`),
        h('dt', 'Sources'), h('dd', sourceLinks(u.source), u.source_ref ? [' · ', refLink(u.source_ref)] : null),
        u.article_url ? [h('dt', 'Article'), h('dd', extLink(u.article_url, 'Wikipedia'))] : null,
      ),
      u.uncertain ? caveat('Uncertain location.') : null,
      u.note ? caveat(u.note, 'info') : null,
      h('div.cp-actions',
        u.placed ? h('button.btn.btn--primary.btn--small', { type: 'button', onclick: () => goUnit(u) }, 'Show on map') : null,
        cid ? h('button.btn.btn--purple.btn--small', { type: 'button', onclick: () => { RC.selectCity(cid, { fly: true }); } }, `City View: ${cityName(cid)}`) : null,
      ),
    );
  }

  function unitsTable(list, sel, kind) {
    const leg = kind === 'legion';
    return h('div.table-wrap.cp-utable', h('table.table',
      h('thead', h('tr',
        h('th', leg ? 'Legion' : 'Fleet'),
        leg ? h('th', 'Cognomen') : h('th', 'Type'),
        h('th', leg ? 'Camp' : 'Base'), h('th', 'Province'), h('th', 'Evidence'), h('th', { 'aria-label': 'Article' }, ''))),
      h('tbody', list.map(u => {
        const ev = wikiClean(u.evidence);
        const tr = h('tr.cp-urow', {
          class: u.id === sel ? 'is-selected' : '', dataset: { id: u.id }, tabindex: 0,
          onclick: () => RC.openPanel('legions', { id: u.id }),
          onkeydown: e => { if (e.key === 'Enter') RC.openPanel('legions', { id: u.id }); },
        },
          h('td', h('b', leg ? (u.numeral || '') : u.name.replace(/^Classis\s+/i, '')), leg ? h('div.xsmall.muted', u.name) : null),
          h('td', leg ? (u.cognomen || '—') : (u.fleet_type === 'praetorian' ? 'praetorian' : 'provincial')),
          h('td', (leg ? u.camp : u.base) || h('span.muted', '—'), u.uncertain ? h('span.cp-q', { 'data-tip': 'Uncertain location' }, ' (?)') : null),
          h('td.small', u.province_dare || u.province || u.province_source || '—'),
          h('td.small', h('span.cp-ev', { 'data-tip': ev }, truncate(ev, 54)), ' ', badge(u.status, { sources: u.source, full: false, note: u.note })),
          h('td', u.article_url ? h('a.cp-ext', { href: u.article_url, target: '_blank', rel: 'noopener noreferrer', 'data-tip': 'Wikipedia article', onclick: e => e.stopPropagation(), 'aria-label': `Wikipedia article: ${u.name}` }, '↗') : ''),
        );
        return tr;
      }))));
  }

  function legionsPanel(el, payload) {
    payload = payload || {};
    const sel = payload.id && D.unitById?.has(payload.id) ? D.unitById.get(payload.id) : null;
    const tab = payload.tab === 'fleets' || (sel && sel.type === 'fleet') ? 'fleets' : 'legions';
    if (sel?.placed) setFocus({ lon: sel.lon, lat: sel.lat }); else setFocus(null);
    const S = UN.summary || {};
    const placed = legions.filter(u => u.placed), unplaced = legions.filter(u => !u.placed);
    const toggle = h('button.btn.btn--primary.cp-toggle', { type: 'button', 'data-cp-legions-toggle': '', 'aria-pressed': String(legionsShown), onclick: () => showLegions(!legionsShown) },
      h('span.cp-unit__ico', { 'aria-hidden': 'true', html: EAGLE_SVG }), h('span', legionsShown ? 'Hide legions on the map' : 'Show legions on the map'));
    mount(el,
      h('p.lead', `In 117: ${S.legions ?? legions.length} legions (${S.legions_placed ?? legions.filter(u => u.placed).length} of them located on the map) and ${S.fleets ?? fleets.length} fleets.`),
      h('div.grid-3.cp-stats',
        h('div.stat', h('span.stat__v', String(S.legions ?? legions.length)), h('span.stat__k', 'legions')),
        h('div.stat', h('span.stat__v', String(S.legions_placed ?? placed.length)), h('span.stat__k', 'located camps')),
        h('div.stat', h('span.stat__v', String(S.fleets ?? fleets.length)), h('span.stat__k', 'fleets')),
      ),
      h('div.small.muted.cp-sline', `${S.legions_attested ?? legions.filter(u => u.status === 'attested').length} legions attested in 117 `, badge('attested', { sources: ['legions_117', 'wikipedia_legions'].filter(id => D.sourceById?.has(id)) }),
        ' · fleet bases ', badge('inferred', { sources: ['wikipedia_roman_navy'].filter(id => D.sourceById?.has(id)), note: 'Bases valid for the Principate, not dated precisely to 117.' })),
      h('div.cp-actions', toggle),
      sel ? unitDetail(sel) : null,
      h('div.tabs', { role: 'tablist' },
        h('button.tab', { type: 'button', role: 'tab', 'aria-selected': String(tab === 'legions'), onclick: () => RC.openPanel('legions', { tab: 'legions' }) }, `Legions (${legions.length})`),
        h('button.tab', { type: 'button', role: 'tab', 'aria-selected': String(tab === 'fleets'), onclick: () => RC.openPanel('legions', { tab: 'fleets' }) }, `Fleets (${fleets.length})`),
      ),
      tab === 'legions' ? [
        unitsTable(placed, sel?.id, 'legion'),
        unplaced.length ? h('section.section',
          h('h4.section__title', `Unplaced legions (${unplaced.length})`),
          h('p.small.muted', 'The source puts these legions in a province in 117, with no locatable camp: they are not drawn on the map.'),
          h('ul.list.list--click', unplaced.map(u => h('li', { onclick: () => RC.openPanel('legions', { id: u.id }), class: u.id === sel?.id ? 'is-selected' : '' },
            h('div', h('b', u.name), u.province_source ? h('span.muted', ` — ${u.province_source}`) : null, ' ', badge(u.status, { sources: u.source, full: false })),
            h('div.xsmall', h('span.cp-why-k', 'Reason: '), u.note || 'camp not located in the source'),
            h('div.xsmall.muted.serif', `“${truncate(wikiClean(u.evidence), 160)}”`),
          )))) : null,
      ] : [
        unitsTable(fleets, sel?.id, 'fleet'),
        caveat('Fleet bases are valid for the Principate (status "inferred"): the source gives no precise dating to 117.', 'info'),
      ],
      h('div.xsmall.muted.cp-foot', 'Sources: ', sourceLinks([...new Set((UN.units || []).map(u => u.source))]),
        UN.sources ? h('div', Object.values(UN.sources).join(' · ')) : null),
    );
    if (sel) requestAnimationFrame(() => el.querySelector(`tr[data-id="${CSS.escape(sel.id)}"]`)?.scrollIntoView({ block: 'nearest' }));
  }

  RC.registerPanel('legions', {
    title: 'Legions and fleets',
    side: 'right',
    bodyClass: 'cp-body',
    render: (el, p) => legionsPanel(el, p),
    onClose: () => setFocus(null),
  });

  /* ================================================================== */
  /* 3. "?" — ABOUT, SOURCES, RULES, LIMITS, GRID                        */
  /* ================================================================== */
  const HELP_TABS = [
    ['about', 'About'], ['made', 'How this map is made'], ['sources', 'Sources'], ['research', 'Ancient sources'], ['rules', 'Rules'], ['limits', 'Limits'], ['grid', 'Grid'],
  ];

  function helpPanel(el, payload) {
    payload = payload || {};
    const tab = payload.source ? 'sources' : (HELP_TABS.some(t => t[0] === payload.tab) ? payload.tab : 'about');
    const tabs = h('div.tabs.cp-tabs', { role: 'tablist' }, HELP_TABS.map(([k, label]) =>
      h('button.tab', { type: 'button', role: 'tab', 'aria-selected': String(tab === k), onclick: () => RC.openPanel('help', k === 'about' ? null : { tab: k }) }, label)));
    const body = h('div.cp-help');
    mount(el, tabs, body);
    if (tab === 'about') aboutTab(body);
    else if (tab === 'sources') sourcesTab(body, payload.source);
    else if (tab === 'rules') rulesTab(body, payload.doc);
    else if (tab === 'limits') limitsTab(body);
    else if (tab === 'grid') gridTab(body);
    else if (tab === 'made') madeTab(body);
    else if (tab === 'research') { if (RC.research) RC.research.helpTab(body); else mount(body, caveat('The research module is not loaded.')); }
  }

  /* ---- Almanac: how this map is made (methodology kept off the map) ---- */
  function madeTab(el) {
    const st = k => badge(k, { full: false });
    const item = (title, status, ...text) => h('li.cp-made__i', h('b', title), ' ', st(status), h('div.small', ...text));
    mount(el,
      h('p.lead', 'What on the map is a record, what is a reconstruction, and what is decor. The map itself carries no methodology text: it is all here.'),
      h('ul.cp-made',
        item('Hexes', 'modeled', 'A 25 km hex grid (Lambert azimuthal equal-area, centred 40°N 15°E). Terrain, relief, rivers and yields of a hex are computed from ETOPO 2022, Köppen, Natural Earth and HYDE with the written rules of the Rules tab.'),
        item('Vegetation, hills and mountains', 'modeled', 'Trees, fields, hillocks and massifs are decor placed by rule from land-cover shares and elevation (seeded per hex). Vines and olives are drawn only where the resource is attested.'),
        item('Towns', 'modeled', 'The street fabric, insulae and houses of a town are ambience: their density follows the city’s size. Monuments, walls and harbours are drawn only for real records (monuments layer, Hanson’s list, wonders).'),
        item('Monument positions — distances magnified', 'inferred', 'Inside a town, monuments keep their real bearing from the centre but their distance is multiplied (×M, shown in each tooltip) so that they fit the drawing; a town’s footprint is therefore larger than the real city. Hanson’s buildings without coordinates are placed schematically and flagged.'),
        item('Hanson’s lists (undated)', 'attested', 'Civic status (colonia, municipium), buildings and walls from Hanson 2016 are undated: some may be later than AD 117. They are shown, with that warning, in tooltips and the City View.'),
        item('Urban areas and districts', 'modeled', 'A city’s area = its hex + one ring above 30,000 inhabitants + a second ring above 100,000. Districts follow explicit rules on the evidence; their hex is the evidence’s hex when located, else schematic.'),
        item('Days from Rome', 'modeled', 'One lens: the ORBIS model of the Roman network (c. AD 200, July, road + river + sea). Hatched where the nearest ORBIS site is more than 50 km away.'),
        item('Seals, tours and the dice', 'attested', 'A seal is one research note (a passage of Strabo, Pliny, Pausanias, Vitruvius…, or of classic scholarship) tied to a place. The card shows the note’s own citation and link; quotations are at most 25 words from public-domain translations.'),
        item('Ranks and “standout” lines', 'modeled', 'City ranks (by population, monuments, ancient authors, inscriptions…) are computed from the city table (data/detail/ranks.json); “×N the median city” divides a value by the median of the cities that have one.'),
        item('Banners and labels', 'modeled', 'Which cities carry a banner at a given zoom is a display rule (rank = population × capital weight), not a historical ranking.'),
      ),
      h('p.small', 'Every value keeps its status: ', st('attested'), ' stated by a source, ', st('inferred'), ' deduced from sources, ', st('modeled'), ' computed by a written rule.'),
    );
  }

  /* ---- About ---- */
  function aboutTab(el) {
    const nC = D.cities?.cities?.length ?? 0, nH = D.hexes?.n ?? 0, nL = D.lenses?.lenses?.length ?? 0, nS = SRC.length;
    const btn = (label, fn, cls = '') => h(`button.btn.btn--small${cls}`, { type: 'button', onclick: fn }, label);
    mount(el,
      h('div.cp-about-hero',
        h('div.cp-about-hero__mark', { 'aria-hidden': 'true', html: LAUREL_SVG }),
        h('div', h('h3.cp-h.cp-h--big', 'ROMACIV'), h('p.lead', 'The Roman Empire in AD 117, at its greatest extent under Trajan, presented as a game of Civilization — except that every tile, every city and every number comes from a real source.'))),
      h('section.section',
        h('h4.section__title', 'The project'),
        h('p', 'ROMACIV is inspired by Andrej Karpathy’s "usaciv", which fills a Civilization-style map of the United States with real data. Here the map is a grid of 25 km hexes over the Empire of 117: terrain, resources, yields, cities, wonders, legions, roads and provinces all come from open scholarly datasets.'),
        h('div.grid-3.cp-stats',
          h('div.stat', h('span.stat__v', fmtNum(nH)), h('span.stat__k', 'hexes')),
          h('div.stat', h('span.stat__v', fmtNum(nC)), h('span.stat__k', 'cities')),
          h('div.stat', h('span.stat__v', fmtNum(nS)), h('span.stat__k', 'sources')),
        ),
        h('p.small.muted', `${nL} lenses (thematic map layers), ${W.wonders.length} wonders, ${legions.length} legions and ${fleets.length} fleets, 9 advisors, an Explorer table / scatter plot linked to the map, and a timeline.`),
      ),
      h('section.section',
        h('h4.section__title', 'Everything is real and sourced'),
        h('p', 'Nothing is made up for decoration. Every value comes from a source listed in the "Sources" tab and carries a status:'),
        h('ul.cp-statuses',
          h('li', badge('attested'), h('span', h('b', 'attested'), ' — read as-is from the source (a published capacity, an inscription, a legionary camp).')),
          h('li', badge('inferred'), h('span', h('b', 'inferred'), ' — derived by a simple, published rule (a fort active "c. 117", a probable road).')),
          h('li', badge('modeled'), h('span', h('b', 'modeled'), ' — from a model or a score: HYDE populations, Civ yields 0–8, archaeological uncertainty.')),
        ),
        h('p.small.muted', 'Hover over a badge to see its sources; click it to open the source record. Caveats (boxes marked "!") flag limits of dating or position.'),
      ),
      h('section.section',
        h('h4.section__title', 'Fog of war = uncertainty'),
        h('p', 'In Civilization, fog hides what you have not explored. Here it marks what we do not know: hexes outside the Empire are veiled (their values are not Roman), and the "Archaeological uncertainty" lens shows where documentation is thin inside the Empire — few inscriptions, few Pleiades places, few recorded sites. An "empty" area is often an under-excavated one, not a deserted one.'),
        D.lensByKey?.has('arch_uncertainty') ? btn('Show the Archaeological uncertainty lens', () => RC.setLens('arch_uncertainty'), '.btn--purple') : null,
      ),
      h('section.section',
        h('h4.section__title', 'How to play'),
        h('ul.small.cp-howto',
          h('li', h('b', 'Lenses'), ' (L key): color the map by a theme — Gold, population, inscriptions, travel time from Rome (ORBIS)…'),
          h('li', h('b', 'Click a city'), ': City View with size, districts, citizens, yields and sources.'),
          h('li', h('b', 'Advisors'), ': 9 advisors, each with quantified findings and ancient quotations.'),
          h('li', h('b', 'Explorer'), ': table and scatter plot of every city, linked to the map.'),
          h('li', h('b', 'Wonders, Legions, Timeline'), '; ', h('b', '? key'), ': this panel. The page link (hash) keeps your view, so you can share it.'),
        ),
        h('div.cp-actions',
          btn('Wonders', () => RC.openPanel('wonders')),
          btn('Legions', () => RC.openPanel('legions')),
          btn('Show the welcome screen', () => showWelcome(true), '.btn--ghost'),
        ),
      ),
      h('section.section',
        h('h4.section__title', 'Credits and licenses'),
        caveat(cityCav().licences || cityCav().licenses || 'Some sources are non-commercial (CC BY-NC): non-commercial use only, attribution required.'),
        h('p.small', 'Required attributions (CC BY, CC BY-SA, ODbL): Itiner-e, AWMC, DARE, Pleiades, HYDE, Wikidata, Wikipedia, Natural Earth, ETOPO… The full list, with licenses and citations, is in the ',
          h('a.source-link', { href: '#panel=help&tab=sources', onclick: e => { e.preventDefault(); RC.openPanel('help', { tab: 'sources' }); } }, 'Sources'), ' tab.'),
        h('p.xsmall.muted', `Data generated ${RULES.generated || D.sources?.generated || '—'} · pivot year ${RULES.pivot_year ?? 117}. Fonts: Cinzel, Cormorant Garamond, Inter (Google Fonts).`),
      ),
    );
  }

  /* ---- Sources ---- */
  function sourcesTab(el, focusId) {
    const rows = SRC.map(s => ({ s, cls: licenseClass(s.license) }));
    const nc = rows.filter(r => r.cls === 'nc'), unclear = rows.filter(r => r.cls === 'unclear');
    const q = h('input.input.cp-search', { type: 'search', placeholder: 'Filter (title, license, id…)', 'aria-label': 'Filter sources' });
    const sel = h('select.select', { 'aria-label': 'License type' },
      h('option', { value: '' }, 'All licenses'),
      h('option', { value: 'nc' }, `Non-commercial (${nc.length})`),
      h('option', { value: 'unclear' }, `Not explicit (${unclear.length})`),
      h('option', { value: 'open' }, `Open (${rows.length - nc.length - unclear.length})`),
      h('option', { value: 'status' }, 'Partial / unavailable collection'));
    const count = h('span.xsmall.muted');
    const tbody = h('tbody');
    for (const { s, cls } of rows) {
      const urls = splitUrls(s.url);
      const uses = [...(usedBy.get(s.id) || [])];
      const tr = h('tr.cp-src', {
        id: `cp-src-${s.id}`, dataset: { id: s.id, cls, status: s.status || '', text: norm([s.id, s.title, s.license, s.citation, s.notes].join(' ')) },
        class: cls === 'nc' ? 'cp-src--nc' : '', tabindex: 0, 'aria-expanded': 'false',
      },
        h('td.cp-src__title', h('b', s.title), h('div.xsmall.muted', h('code', s.id), s.retrieved ? ` · retrieved ${s.retrieved}` : ''),
          uses.length ? h('div.xsmall.cp-src__uses', 'Used by: ', uses.slice(0, 8).join(', '), uses.length > 8 ? '…' : '') : null),
        h('td.cp-src__lic', h(`span.cp-lic.cp-lic--${cls}`, { 'data-tip': LICENSE_CLASS[cls].tip }, LICENSE_CLASS[cls].label), h('div.small', shortLicense(s.license)), h('div.cp-clamp.xsmall.muted', s.license || '—')),
        h('td', h('div.cp-clamp.small.serif', s.citation || '—')),
        h('td.cp-src__url', urls.length ? urls.slice(0, 4).map(u => h('div', extLink(u))) : h('span.muted', s.url || '—'), urls.length > 4 ? h('div.xsmall.muted', `+${urls.length - 4}`) : null),
        h('td.num', s.records != null ? fmtNum(s.records) : '—'),
        h('td', h(`span.cp-sst.cp-sst--${s.status || 'unknown'}`, SOURCE_STATUS[s.status] || s.status || '—')),
        h('td', h('div.cp-clamp.xsmall', s.notes || '—')),
      );
      const toggle = () => { const o = !tr.classList.contains('is-open'); tr.classList.toggle('is-open', o); tr.setAttribute('aria-expanded', String(o)); };
      tr.addEventListener('click', e => { if (!e.target.closest('a')) toggle(); });
      tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
      tbody.append(tr);
    }
    const apply = () => {
      const t = norm(q.value.trim()), f = sel.value; let n = 0;
      for (const tr of tbody.children) {
        const ok = (!t || tr.dataset.text.includes(t)) && (!f || (f === 'status' ? tr.dataset.status !== 'ok' : tr.dataset.cls === f));
        tr.hidden = !ok; if (ok) n++;
      }
      count.textContent = `${n} / ${rows.length} sources`;
    };
    q.addEventListener('input', U.debounce(apply, 80)); sel.addEventListener('change', apply);
    mount(el,
      h('p.lead', `${rows.length} sources, all cited. Click a row to read the full license, citation and notes.`),
      h('div.caveat.cp-nc', { role: 'note' },
        h('span.caveat__icon', { 'aria-hidden': 'true' }, '!'),
        h('div',
          h('b', `Non-commercial licenses (${nc.length}): `), 'no commercial reuse, attribution required — ',
          nc.map((r, i) => [i ? ', ' : '', sourceLink(r.s.id)]), '.',
          unclear.length ? h('div.xsmall', { style: { marginTop: '4px' } }, h('b', `No explicit open license (${unclear.length}): `), unclear.map((r, i) => [i ? ', ' : '', sourceLink(r.s.id)]), '.') : null,
        )),
      h('div.cp-toolbar', q, sel, count),
      h('div.table-wrap.cp-srctable', h('table.table',
        h('thead', h('tr', h('th', 'Title'), h('th', 'License'), h('th', 'Citation'), h('th', 'URL'), h('th.num', 'Records'), h('th', 'Status'), h('th', 'Notes'))),
        tbody)),
      h('p.xsmall.muted', 'Collection status: "complete" = dataset retrieved; "partial" = only part of it; "unavailable" = source cited but not retrieved (no value depends on it).'),
    );
    apply();
    if (focusId) {
      const tr = tbody.querySelector(`#cp-src-${CSS.escape(focusId)}`);
      if (tr) {
        tr.classList.add('is-open', 'is-selected'); tr.setAttribute('aria-expanded', 'true');
        requestAnimationFrame(() => tr.scrollIntoView({ block: 'center' }));
      }
    }
  }

  /* ---- Rules ---- */
  const DOC_TITLES = { terrain_yields: 'Terrain and yields', cities: 'Cities (size, districts, citizens)', wonders: 'Wonders (E117 and W1…W10)', detail: 'Detail data (illustrated map)' };
  function rulesTab(el, docKey) {
    const docs = RULES.docs_md || {};
    const FIXED = ['terrain_yields', 'cities', 'wonders'];
    const order = [...FIXED, ...Object.keys(docs).filter(k => !FIXED.includes(k))];
    const LZ = RULES.lenses || {};
    mount(el,
      h('p.lead', 'The rules are applied mechanically by the pipeline; here are their texts, as exported.'),
      h('nav.cp-toc', order.filter(k => docs[k]).map(k => h('a.chip', { href: `#cp-doc-${k}`, onclick: e => { e.preventDefault(); const d = el.querySelector(`#cp-doc-${k}`); d.open = true; d.scrollIntoView({ block: 'start' }); } }, DOC_TITLES[k] || k)),
        h('a.chip', { href: '#cp-doc-lenses', onclick: e => { e.preventDefault(); const d = el.querySelector('#cp-doc-lenses'); d.open = true; d.scrollIntoView({ block: 'start' }); } }, 'Lens formulas')),
      order.filter(k => docs[k]).map(k => h('details.cp-doc', { id: `cp-doc-${k}`, open: k === docKey || (!docKey && k === order[0]) },
        h('summary', DOC_TITLES[k] || k),
        h('div.md.cp-md', { html: U.md(docs[k]) }))),
      h('details.cp-doc', { id: 'cp-doc-lenses', open: docKey === 'lenses' },
        h('summary', 'Lens formulas'),
        h('div.cp-md',
          LZ.arch_uncertainty ? h('section.section',
            h('h4.section__title', 'Archaeological uncertainty ', badge(LZ.arch_uncertainty.status || 'modeled')),
            h('pre.cp-formula', LZ.arch_uncertainty.formula),
            h('dl.kv',
              h('dt', 'idx_log'), h('dd', LZ.arch_uncertainty.idx_log),
              ...Object.entries(LZ.arch_uncertainty.components || {}).map(([k, v]) => [h('dt', k), h('dd', v, LZ.arch_uncertainty.p99?.[k] != null ? h('span.muted', ` (p99 = ${fmtNum(LZ.arch_uncertainty.p99[k], 1)})`) : null)]),
              h('dt', 'Reading'), h('dd', LZ.arch_uncertainty.reading),
              h('dt', 'Scope'), h('dd', LZ.arch_uncertainty.scope))) : null,
          ['orbis', 'christianization', 'koppen'].filter(k => LZ[k]).map(k => h('div.cp-lensrule', h('b', { orbis: 'ORBIS', christianization: 'Christianization', koppen: 'Climate (Köppen)' }[k]), ' — ', typeof LZ[k] === 'string' ? LZ[k] : JSON.stringify(LZ[k]))),
          RULES.yields?.scale?.method ? h('section.section', h('h4.section__title', 'Yield scale 0–8 ', badge(RULES.yields.status || 'modeled')), h('p.small', RULES.yields.scale.method)) : null,
        )),
      h('section.section',
        h('h4.section__title', 'Wonder selection rules'),
        h('ul.list', (W.rules || []).map(r => h('li.small', ruleChip(r.id), ' ', h('b', r.label), h('div.muted', r.text))))),
    );
  }

  /* ---- Limites (caveats) ---- */
  const CITY_CAVEAT_LABELS = { monuments_hanson: 'Monuments', pop_est: 'Population', legal_status_hanson: 'Civic status', inscriptions: 'Inscriptions', licences: 'Licenses', licenses: 'Licenses', active_117: 'Cities not active in 117', coord_approx: 'Approximate positions', hanson_monuments_used: 'Districts' };
  // The pop_est / active_117 / coord_approx caveats in the data are display instructions ("If … show …"):
  // we show the reader the limit itself, with the same facts.
  const CITY_CAVEAT_TEXT = {
    pop_est: 'Population: the published estimate (Hanson, Ortman & Lobo 2017) where one exists; otherwise population modeled from inhabited area (no published estimate), flagged with the "modeled" badge.',
    active_117: 'Some urban sites are not cities in 117 according to Hanson’s dates: founded later (e.g. Antinoopolis, 130) or gone earlier (e.g. Pompeii, 79). They are grayed out on the map, with no Civ size or districts. Hanson’s dates are coarse (date of urban status).',
    coord_approx: 'A few cities have an approximate position: ambiguous Hanson coordinates (0.25° grid or a position shared with another city) and no precise Pleiades location — e.g. Tacapae (Gabès) placed near Lepcis. They carry a "?" on the map and the City View explains the case.',
  };
  function limitsTab(el) {
    const lensCav = (D.lenses?.lenses || []).filter(l => U.tx(l, 'caveat'));
    const notActive = (D.cities?.cities || []).filter(c => c.active_117 === false);
    const approx = (D.cities?.cities || []).filter(c => c.coord_approx);
    const badSrc = SRC.filter(s => s.status && s.status !== 'ok');
    const cav = cityCav();
    mount(el,
      h('p.lead', 'What the map does not tell you — and why. These caveats also appear next to the values they concern.'),
      h('section.section', h('h4.section__title', 'Map and yields'),
        (D.hexes?.caveats_en || D.hexes?.caveats_fr || []).map(t => caveat(U.userCaveat(t)))),
      h('section.section', h('h4.section__title', 'Cities'),
        Object.entries(cav).map(([k, t]) => h('div.cp-cav', h('div.cp-cav__k', CITY_CAVEAT_LABELS[k] || k), caveat(CITY_CAVEAT_TEXT[k] || t))),
        notActive.length ? h('p.small', h('b', `${notActive.length} sites not active in 117: `), notActive.slice(0, 12).map((c, i) => [i ? ', ' : '', h('a.source-link', { href: `#city=${c.id}`, onclick: e => { e.preventDefault(); RC.selectCity(c.id, { fly: true }); }, 'data-tip': c.not_117 || '' }, cityName(c.id))]), notActive.length > 12 ? '…' : '') : null,
        approx.length ? h('p.small', h('b', `${approx.length} cities with an approximate position`), ' (marked "?" on the map).') : null),
      h('section.section', h('h4.section__title', `Lenses (${lensCav.length})`),
        h('div.table-wrap', h('table.table',
          h('thead', h('tr', h('th', 'Lens'), h('th', 'Limit'))),
          h('tbody', lensCav.map(l => h('tr',
            h('td', h('a.source-link', { href: `#lens=${l.key}`, onclick: e => { e.preventDefault(); RC.setLens(l.key); } }, lensName(l)), ' ', badge(l.status, { sources: l.sources, full: false })),
            h('td.small', U.tx(l, 'caveat')))))))),
      h('section.section', h('h4.section__title', 'Wonders, legions, fleets'),
        caveat('Wonders: a building is selected only if its existence in 117 is established (E117); buildings dated only "to the century" (2nd c.) are excluded to be safe — hence no Hadrian’s Pantheon.'),
        caveat('Wonder images: each Wikimedia Commons file has its own license; some show the city rather than the building ("city" tag).', 'info'),
        caveat('Sanctuaries (W6): Latin epigraphy only, so the Greek East is missing.'),
        (UN.summary?.legions_unplaced || []).length ? caveat(`Legions with no located camp in 117: ${UN.summary.legions_unplaced.join(', ')}.`) : null,
        caveat('Fleets: bases valid for the Principate, not dated precisely to 117 (status "inferred").', 'info')),
      h('section.section', h('h4.section__title', `Incomplete sources (${badSrc.length})`),
        h('ul.list', badSrc.map(s => h('li.small', sourceLink(s.id), ' ', h(`span.cp-sst.cp-sst--${s.status}`, SOURCE_STATUS[s.status] || s.status), h('div.xsmall.muted', truncate(s.notes, 220)))))),
      h('section.section', h('h4.section__title', 'Licenses'),
        caveat(cav.licences || cav.licenses || 'Non-commercial sources: non-commercial use only, attribution required.')),
    );
  }

  /* ---- Grille ---- */
  function gridTab(el) {
    const G = D.hexes?.grid || {};
    const zones = D.hexes?.cols?.zone || [];
    const zc = [0, 0, 0, 0]; for (const z of zones) if (z != null && zc[z] !== undefined) zc[z]++;
    const spacing = (G.spacing_m || 25000) / 1000;
    const area = Math.sqrt(3) / 2 * spacing * spacing;
    const EX = RULES.export || {};
    const ZL = ['Empire 117', 'Edge (touches the 117 extent)', 'Land neighbor outside the Empire', 'Coastal sea outside the Empire'];
    mount(el,
      h('p.lead', 'The map is a regular hex grid, computed once by the pipeline and identical for every lens.'),
      h('section.section', h('h4.section__title', 'Projection and geometry'),
        h('dl.kv',
          h('dt', 'Projection'), h('dd', 'Lambert azimuthal equal-area (LAEA), centered at 40° N 15° E, WGS84 ellipsoid — areas are preserved.', h('div', h('code.cp-ref', G.proj || '—'))),
          h('dt', 'Hexes'), h('dd', `${G.orientation || 'pointy-top'}, ${fmtNum(spacing)} km between centers`),
          h('dt', 'Radius'), h('dd', `R = ${fmtNum((G.R_m || 0) / 1000, 2)} km (center → vertex)`),
          h('dt', 'Area'), h('dd', `≈ ${fmtNum(area)} km² per hex`),
          h('dt', 'Coordinates'), h('dd', 'axial q, r; id "q_r" ', h('div', h('code.cp-ref', G.hex_to_xy || 'x = R·√3·(q + r/2), y = R·1.5·r'))),
          h('dt', 'Rendering'), h('dd', 'the browser map reprojects exactly (Snyder’s formulas): one drawn hex = one pipeline hex.'),
        )),
      h('section.section', h('h4.section__title', `Hexes included (${fmtNum(D.hexes?.n ?? zones.length)})`),
        h('div.table-wrap', h('table.table',
          h('thead', h('tr', h('th', 'Zone'), h('th.num', 'Hexes'), h('th', 'Rule'))),
          h('tbody',
            h('tr', h('td', '0 · ', ZL[0]), h('td.num', fmtNum(zc[0])), h('td.small', EX.hex_selection?.empire || '')),
            h('tr', h('td', '1 · ', ZL[1]), h('td.num', fmtNum(zc[1])), h('td.small', 'counted with the Empire')),
            h('tr', h('td', '2 · ', ZL[2]), h('td.num', fmtNum(zc[2])), h('td.small', EX.hex_selection?.land_neighbours || '')),
            h('tr', h('td', '3 · ', ZL[3]), h('td.num', fmtNum(zc[3])), h('td.small', EX.hex_selection?.coastal_sea || '')),
          ))),
        EX.hex_selection?.anchors ? h('p.small.muted', 'Anchors: ', EX.hex_selection.anchors, '.') : null,
        caveat('Zones 2 and 3 are veiled (fog): shown for context, their values are not Roman.', 'info')),
      h('section.section', h('h4.section__title', 'Values per hex'),
        h('ul.small',
          h('li', 'Civ yields (Food, Production, Gold, Culture, Faith, Science): 0–8 scores ', badge('modeled'), ' — percentile rank among the Empire’s land hexes (rules: Rules tab).'),
          h('li', 'Lenses: counts or measures aggregated per hex (inscriptions, mines, km of road…), each lens with its own status.'),
          h('li', 'Rivers: rebuilt by linking the hexes crossed by a Natural Earth watercourse.'),
          h('li', `A hex’s province: majority DARE polygon; a city’s: the polygon containing its point (they can differ, e.g. Rome).`),
        )),
      h('section.section', h('h4.section__title', 'Line simplification'),
        h('dl.kv',
          EX.roads_simplify_deg != null ? [h('dt', 'Roads'), h('dd', `${fmtNum(EX.roads_simplify_deg, 3)}°`)] : null,
          EX.coast_simplify_deg != null ? [h('dt', 'Coast'), h('dd', `${fmtNum(EX.coast_simplify_deg, 3)}°`)] : null,
          EX.provinces_simplify_deg != null ? [h('dt', 'Provinces'), h('dd', `${fmtNum(EX.provinces_simplify_deg, 3)}°`)] : null,
          EX.empire_simplify_deg != null ? [h('dt', 'Frontier'), h('dd', `${fmtNum(EX.empire_simplify_deg, 3)}°`)] : null,
          EX.coord_decimals != null ? [h('dt', 'Coordinates'), h('dd', `${EX.coord_decimals} decimals`)] : null,
          EX.orbis_reliable_max_km != null ? [h('dt', 'ORBIS reliable if'), h('dd', `ORBIS site within ${EX.orbis_reliable_max_km} km (otherwise hatched)`)] : null,
        )),
    );
  }

  RC.registerPanel('help', {
    title: 'Civilopedia — sources and rules',
    side: 'right',
    wide: true,
    bodyClass: 'cp-body cp-body--help',
    render: (el, p) => helpPanel(el, p),
  });

  /* ================================================================== */
  /* 4. WELCOME SCREEN                                                   */
  /* ================================================================== */
  let welcomeEl = null;
  const storeGet = () => { try { return localStorage.getItem(WELCOME_KEY); } catch { return null; } };
  const storeSet = () => { try { localStorage.setItem(WELCOME_KEY, new Date().toISOString()); } catch { /* storage unavailable */ } };

  function closeWelcome() {
    if (!welcomeEl) return;
    storeSet();
    const el = welcomeEl; welcomeEl = null;
    el.classList.add('is-leaving');
    document.removeEventListener('keydown', welcomeKeys, true);
    setTimeout(() => el.remove(), 220);
  }
  function welcomeKeys(e) {
    if (!welcomeEl) return;
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeWelcome(); return; }
    e.stopPropagation(); // no map shortcuts while the welcome screen is open
    if (e.key === 'Tab') { // focus trap
      const f = [...welcomeEl.querySelectorAll('button')]; if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  }
  function showWelcome(force = false) {
    if (welcomeEl || (!force && storeGet())) return;
    const pick = fn => () => { closeWelcome(); try { fn(); } catch (err) { console.error(err); } };
    const sugg = (icon, title, text, fn) => h('button.cp-sugg', { type: 'button', onclick: pick(fn) },
      h('span.cp-sugg__ico', { 'aria-hidden': 'true', html: icon }), h('span.cp-sugg__t', title), h('span.cp-sugg__d', text));
    const goldLens = D.lensByKey?.get('gold');
    const roma = D.cityById?.get('roma');
    welcomeEl = h('div.cp-welcome', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cp-welcome-title' },
      h('div.cp-welcome__backdrop', { onclick: closeWelcome }),
      h('div.cp-welcome__card.parchment',
        h('div.cp-welcome__mark', { 'aria-hidden': 'true', html: LAUREL_SVG }),
        h('div.cp-welcome__kicker', 'Ave, Governor'),
        h('h2#cp-welcome-title.cp-welcome__title', 'ROMACIV'),
        h('p.cp-welcome__sub', 'The Roman Empire in AD 117, at its greatest extent under Trajan.'),
        h('p.cp-welcome__text', 'A Civilization-style map where everything is real: every 25 km hex, every city and every number comes from a cited source, with its status — ',
          badge('attested'), ', ', badge('inferred'), ' or ', badge('modeled'), '.'),
        h('div.cp-welcome__grid',
          sugg(LAUREL_SVG, 'Take a tour', 'Strabo walks Alexandria: the Pharos, the harbours, the tomb of Alexander.', () => { if (RC.tours) RC.tours.start('strabo-alexandria'); else RC.selectCity('alexandria-aegyptus', { fly: true }); }),
          sugg(GOLD_SVG, 'Show me something', 'Roll the die: fly to a passage of the ancient sources you have not read (R).', () => { if (RC.discovery?.total?.()) RC.discovery.surprise(); else { RC.setLens('gold'); RC.map?.home(); } }),
          sugg(LAUREL_SVG, 'Visit Rome', roma ? `The capital: an estimated ${fmtNum(roma.pop)} inhabitants, size ${roma.size}.` : 'The capital’s City View.', () => RC.selectCity('roma', { fly: true })),
          sugg(ADVISOR_SVG, 'Consult your advisors', 'Nine advisors, quantified findings and ancient quotations.', () => RC.openPanel('advisors')),
        ),
        h('div.cp-welcome__foot',
          h('button.btn.btn--ghost.btn--small', { type: 'button', onclick: pick(() => RC.openPanel('help')) }, 'Sources and rules (?)'),
          h('button.btn.btn--primary', { type: 'button', onclick: closeWelcome }, 'Explore freely'),
        ),
        h('div.cp-welcome__credit', 'Inspired by Andrej Karpathy’s "usaciv".'),
      ),
    );
    document.body.append(welcomeEl);
    document.addEventListener('keydown', welcomeKeys, true);
    requestAnimationFrame(() => welcomeEl?.querySelector('.cp-sugg')?.focus());
  }
  // no welcome screen on a deep link (#city=…, #lens=…): show what was shared directly
  const deepLink = location.hash.replace(/^#/, '').length > 0;
  RC.once('app:ready', () => { if (!deepLink) setTimeout(() => showWelcome(false), 350); });
  RC.showWelcome = () => showWelcome(true);
}

/* ------------------------------------------------------------------ */
/* Icons (inline SVG)                                                  */
/* ------------------------------------------------------------------ */
const TEMPLE_SVG = '<svg viewBox="0 0 24 24"><path d="M12 2.5 2 8h20L12 2.5zM3 9h18v1.6H3zM4.6 11.6h2.2v6H4.6zM8.6 11.6h2.2v6H8.6zM13.2 11.6h2.2v6h-2.2zM17.2 11.6h2.2v6h-2.2zM3 18.6h18v1.6H3zM2 21h20v1.6H2z" fill="currentColor"/></svg>';
const EAGLE_SVG = '<svg viewBox="0 0 24 24"><path d="M12 3c1 0 1.6.8 1.6 1.7 0 .5-.2.9-.5 1.2l1.4 1.3 3.6-3.4c.4-.4 1.1-.1 1 .5l-.6 4.3 2.2-1.2c.5-.3 1 .3.7.8l-2.6 4.1c-.6 1-1.7 1.6-2.9 1.6h-1.7l.9 2.6 1.6.6c.4.2.4.8-.1.9l-2.4.4-.7 1.7-.7-1.7-2.4-.4c-.5-.1-.5-.7-.1-.9l1.6-.6.9-2.6H9.3c-1.2 0-2.3-.6-2.9-1.6L3.8 7.6c-.3-.5.2-1.1.7-.8l2.2 1.2-.6-4.3c-.1-.6.6-.9 1-.5l3.6 3.4 1.4-1.3c-.3-.3-.5-.7-.5-1.2C10.4 3.8 11 3 12 3z" fill="currentColor"/></svg>';
const ANCHOR_SVG = '<svg viewBox="0 0 24 24"><path d="M12 2.5a2.5 2.5 0 0 1 1 4.8V9h3v2h-3v8.4c2.6-.4 4.6-2.3 5.1-4.9l-1.8.4 2.6-3.6 1.6 4.1-1.4-.6C18.4 18.6 15.5 21.5 12 21.5S5.6 18.6 4.9 14.8l-1.4.6 1.6-4.1 2.6 3.6-1.8-.4c.5 2.6 2.5 4.5 5.1 4.9V11H8V9h3V7.3a2.5 2.5 0 0 1 1-4.8zm0 1.6a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8z" fill="currentColor"/></svg>';
const LAUREL_SVG = '<svg viewBox="0 0 48 48"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M24 42c-9-2-15-9-16-19"/><path d="M24 42c9-2 15-9 16-19"/></g><g fill="currentColor"><ellipse cx="9" cy="20" rx="2" ry="4.2" transform="rotate(-12 9 20)"/><ellipse cx="10.5" cy="28" rx="2" ry="4.2" transform="rotate(-40 10.5 28)"/><ellipse cx="15" cy="34.5" rx="2" ry="4.2" transform="rotate(-60 15 34.5)"/><ellipse cx="39" cy="20" rx="2" ry="4.2" transform="rotate(12 39 20)"/><ellipse cx="37.5" cy="28" rx="2" ry="4.2" transform="rotate(40 37.5 28)"/><ellipse cx="33" cy="34.5" rx="2" ry="4.2" transform="rotate(60 33 34.5)"/></g><text x="24" y="27.5" text-anchor="middle" font-family="Cinzel, serif" font-weight="700" font-size="8.6" textLength="22" lengthAdjust="spacingAndGlyphs" fill="currentColor">SPQR</text></svg>';
const GOLD_SVG = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#d9a21f"/><circle cx="12" cy="12" r="6.3" fill="none" stroke="#fff6d8" stroke-opacity=".8" stroke-width="1.2"/><path d="M11 8.2h2v7.6h-2z" fill="#fff6d8"/></svg>';
const ADVISOR_SVG = '<svg viewBox="0 0 24 24"><circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="16.5" cy="9" r="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M2.5 19c.7-3.4 2.9-5 5.5-5s4.8 1.6 5.5 5M13.5 14.6c.9-.6 1.9-.9 3-.9 2.2 0 4 1.4 4.6 4.3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
