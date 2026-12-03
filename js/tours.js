// ROMACIV — Story card + guided tours ("Itineraria").
//
// RC.storyCard.show({noteIds, kicker, title, place, step:{n, N}, onPrev, onNext, onClose, onAnother}) / .hide()
//   Bottom card with the passage(s): ≤ 25-word public-domain quotation (the note's own `excerpt`), the paraphrase,
//   the citation with its link, the author's emblem, status badge and the "117 ✓ / uncertain" flag.
// RC.tours = {list(), start(id, stop = 0), stop(), next(), prev(), active() → {id, n, N} | null}
// Data: web/data/tours.json ({tours:[{id,title,intro,author,stops:[{title, city|hex, at?, hexPx, notes:[id], lens?, overlay?}]}]}).
// Every stop's notes are validated against the research notes at load; invalid stops are dropped (console warning).
// Keys (app.js): ← / → step through the tour, Esc closes it.

import { authorOfCite, AUTHOR_EMBLEM } from './discovery.js';

export function init(RC) {
  const U = RC.util;
  const { h, mount, badge } = U;
  const D = RC.data;

  /* ------------------------------------------------------------------ */
  /* Story card                                                          */
  /* ------------------------------------------------------------------ */
  const card = h('section.sc', { hidden: true, role: 'region', 'aria-label': 'Passage from the ancient sources', 'aria-live': 'polite' });
  document.getElementById('map')?.append(card);
  let cardOpts = null;

  const words = (s, n = 25) => { const w = String(s || '').trim().split(/\s+/); return w.length > n ? w.slice(0, n).join(' ') + '…' : w.join(' '); };
  function srcAllowsQuote(id) {
    const S = RC.research?.data?.meta?.sources?.find?.(x => x.id === id);
    return S ? S.public_domain_excerpts !== false : true;
  }
  function noteBlock(e) {
    const n = e.note;
    const quote = n.excerpt && srcAllowsQuote(n.source_id) ? words(n.excerpt, 25) : null;
    return h('div.sc__note',
      quote ? h('blockquote.sc__quote', h('p', '“', quote, '”')) : null,
      h('p.sc__sum', n.summary_en || n.value || ''),
      h('div.sc__cite',
        '— ', n.url ? h('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer', 'data-tip': 'Open the text of the source' }, n.cite) : h('span', n.cite),
        n.date ? h('span.muted', ` · ${n.date}`) : null, ' ',
        badge('attested', { note: `Stated by the source (${n.cite}). Confidence: ${n.confidence || '—'}.` }),
        n.applies_117 === 'uncertain' ? h('span.sc__flag', { 'data-tip': 'The source does not establish that this was still true in AD 117.' }, 'uncertain for 117') : h('span.sc__flag.is-ok', { 'data-tip': 'Applies to AD 117 (checked against the date of the fact).' }, '117 ✓')));
  }
  function placeButton(e) {
    if (!e) return null;
    if (e.kind === 'city') return h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => RC.selectCity(e.key, { fly: false }) }, `Open ${D.cityById.get(e.key)?.name || 'the city'}`);
    if (e.kind === 'hex') return h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => RC.openPanel('hexnotes', { hex: e.key }) }, 'All notes on this place');
    if (e.kind === 'prov') return h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => RC.openPanel('province', { id: e.key }) }, 'The province');
    return null;
  }
  async function show(o) {
    cardOpts = o;
    await RC.notes?.load?.();
    if (cardOpts !== o) return;
    const entries = (o.noteIds || []).map(id => RC.notes.get(id)).filter(Boolean);
    const first = entries[0];
    const author = o.author || (first ? authorOfCite(first.note.cite) : null);
    const embId = o.emblem || AUTHOR_EMBLEM[author] || '_council';
    const emb = RC.advisors?.medal ? h('div.sc__emb', { html: RC.advisors.medal(embId, 40), 'data-tip': author || '' }) : null;
    const placeName = o.place || (first ? (first.kind === 'city' ? D.cityById.get(first.key)?.name : first.kind === 'prov' ? first.name : null) : null);
    const nav = o.step ? h('div.sc__nav',
      h('button.sc__btn', { type: 'button', 'aria-label': 'Previous stop (←)', title: 'Previous stop (←)', disabled: o.step.n <= 1 ? true : null, onclick: () => o.onPrev?.() }, '◀'),
      h('span.sc__pos', `${o.step.n} / ${o.step.N}`),
      h('button.sc__btn', { type: 'button', 'aria-label': 'Next stop (→)', title: 'Next stop (→)', disabled: o.step.n >= o.step.N ? true : null, onclick: () => o.onNext?.() }, '▶')) : null;
    mount(card,
      h('button.sc__x', { type: 'button', 'aria-label': 'Close (Esc)', title: 'Close (Esc)', onclick: () => { o.onClose?.(); hide(); } }, '×'),
      emb,
      h('div.sc__body',
        h('div.sc__kicker', [o.kicker, author, placeName].filter(Boolean).join(' · ')),
        o.title ? h('h3.sc__title', o.title) : null,
        entries.length ? entries.map(noteBlock) : h('p.sc__sum.muted', 'This passage is not available.'),
        h('div.sc__acts', nav, o.onAnother ? h('button.btn.btn--small.btn--primary', { type: 'button', onclick: () => o.onAnother() }, '⚄ Another') : null, o.step ? null : placeButton(first))));
    card.hidden = false;
    card.classList.remove('is-in'); void card.offsetWidth; card.classList.add('is-in');
    for (const e of entries) RC.discovery?.markRead(e.note.id);
  }
  function hide() { card.hidden = true; cardOpts = null; }
  RC.storyCard = { show, hide, isOpen: () => !card.hidden };

  /* ------------------------------------------------------------------ */
  /* Tours                                                               */
  /* ------------------------------------------------------------------ */
  let tours = [];
  let cur = null; // {t, n}
  let toursP = null;
  // loaded on first use (tour panel, welcome, hash): validation needs the 3 MB research notes
  const toursReady = () => toursP || (toursP = Promise.all([RC.load('tours').catch(() => null), RC.notes?.load?.()]).then(([j]) => {
    for (const t of j?.tours || []) {
      const stops = (t.stops || []).filter(s => {
        const bad = (s.notes || []).filter(id => !RC.notes.get(id));
        if (bad.length) console.warn(`[tours] ${t.id} / "${s.title}": unknown note id(s) ${bad.join(', ')} — stop dropped`);
        const placeOk = s.at || (s.city && D.cityById.has(s.city)) || (s.hex && RC.map.hexIndex(s.hex) >= 0);
        if (!placeOk) console.warn(`[tours] ${t.id} / "${s.title}": unknown place — stop dropped`);
        return !bad.length && (s.notes || []).length && placeOk;
      });
      if (stops.length >= 2) tours.push({ ...t, stops });
    }
    return tours;
  }));

  const tourEmblem = t => t.emblem || AUTHOR_EMBLEM[t.author] || '_council';
  function stopPlace(s) {
    if (s.at) return s.at;
    if (s.city) { const c = D.cityById.get(s.city); return c ? [c.lon, c.lat] : null; }
    if (s.hex) return RC.discovery?.placeOf('hex', s.hex) || null;
    return null;
  }
  function go(n) {
    if (!cur) return;
    const t = cur.t; n = Math.max(0, Math.min(t.stops.length - 1, n)); cur.n = n;
    const s = t.stops[n];
    const p = stopPlace(s);
    RC.map.clearTip?.();
    if (p) RC.map.flyTo(p[0], p[1], s.hexPx || 40, { duration: 900, dy: 'card' });
    if (s.hex) { const i = RC.map.hexIndex(s.hex); if (i >= 0) RC.map.setSelectedHex(i); }
    if (s.lens !== undefined) RC.setLens(s.lens);
    if (s.overlay) { try { RC.research?.setOverlay?.(s.overlay, true); } catch (e) { console.warn(e); } RC.emit('overlay:set', { key: s.overlay, on: true }); }
    show({ noteIds: s.notes, kicker: t.title, title: s.title, emblem: tourEmblem(t), step: { n: n + 1, N: t.stops.length },
      onPrev: () => go(cur.n - 1), onNext: () => go(cur.n + 1), onClose: () => { cur = null; RC.emit('tour:stop', null); RC.syncHash?.(); } });
    try { if (s.city) RC.stories?.pulse?.('city', s.city); else if (s.hex) RC.stories?.pulse?.('hex', s.hex); } catch { /* optional */ }
    try { RC.stories?.setTarget?.(s.city ? 'city' : s.hex ? 'hex' : null, s.city || s.hex); } catch { /* optional */ }
    RC.emit('tour:step', { id: t.id, n, N: t.stops.length });
    RC.syncHash?.();
  }
  async function start(id, n = 0) {
    await toursReady();
    const t = tours.find(x => x.id === id); if (!t) { console.warn(`[tours] unknown tour ${id}`); return false; }
    if (RC.state.panel === 'tours' && innerWidth <= 900) RC.closePanel('right');
    cur = { t, n: 0 };
    go(+n || 0);
    return true;
  }
  function stop() { if (!cur) return; cur = null; hide(); RC.emit('tour:stop', null); RC.syncHash?.(); }

  RC.tours = {
    get ready() { return toursReady(); }, list: () => tours, start, stop,
    next: () => cur && go(cur.n + 1), prev: () => cur && go(cur.n - 1),
    active: () => cur ? { id: cur.t.id, n: cur.n, N: cur.t.stops.length } : null,
  };

  RC.registerPanel('tours', {
    title: 'Itineraria — guided tours',
    side: 'right',
    async render(el) {
      mount(el, h('div.placeholder', 'Unrolling the itineraries…'));
      await toursReady();
      if (!el.isConnected) return;
      mount(el,
        h('p.lead', 'Short walks through the Empire of AD 117 in the words of the ancient sources.'),
        h('p.small.muted', 'Each stop flies the map to a place and shows the passages about it. ◀ ▶ or the arrow keys step, Esc closes.'),
        h('ul.ex-tours', tours.map(t => {
          const read = t.stops.flatMap(s => s.notes).filter(id => RC.discovery?.isRead(id)).length, all = t.stops.flatMap(s => s.notes).length;
          return h('li.ex-tour', { role: 'button', tabindex: 0, onclick: () => start(t.id), onkeydown: e => { if (e.key === 'Enter') start(t.id); } },
            RC.advisors?.medal ? h('span.ex-tour__emb', { html: RC.advisors.medal(tourEmblem(t), 36) }) : null,
            h('div.ex-tour__main', h('b.ex-tour__t', t.title), h('p.small', t.intro), h('span.xsmall.muted', `${t.stops.length} stops · ${read}/${all} passages read`)),
            h('span.ex-tour__go', '▶'));
        })),
        h('p.xsmall.muted', 'Stop titles are editorial; every passage, citation and link comes from the research notes (status attested, with the date of the fact). Positions inside a city use located objects of the monuments layer.'));
    },
  });

  // topbar entry
  const nav = document.querySelector('#topbar .topbar__nav');
  if (nav && !nav.querySelector('[data-panel="tours"]')) {
    const b = h('button.tbtn', { type: 'button', 'data-panel': 'tours', 'aria-pressed': 'false', title: 'Guided tours',
      html: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16c2-6 5-2 7-7s3-5 5-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="2.2 2"/><circle cx="4" cy="16" r="1.8" fill="currentColor"/><path d="M16 2.5c1.5 0 2.5 1 2.5 2.4 0 1.8-2.5 4.1-2.5 4.1s-2.5-2.3-2.5-4.1c0-1.4 1-2.4 2.5-2.4z" fill="currentColor"/></svg><span>Tours</span>' });
    nav.querySelector('[data-panel="advisors"]') ? nav.insertBefore(b, nav.querySelector('[data-panel="advisors"]')) : nav.append(b);
  }
}
