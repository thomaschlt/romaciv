// ROMACIV — Discovery loop: "seals" of the ancient sources the visitor has read, the dice (surprise me),
// the Codex (progress per author / province) and the shared note index.
//
// Contract (for the other modules, see API.md § Discovery):
//   RC.discovery = {isRead(noteId), markRead(noteId), count(), total(), on(fn), ready, seals(), seal(id),
//                   provinceTally(name) → {read, total}, authorTally() → [{author, read, total}], surprise(), locate(noteId)}
//   RC.notes = {ready: Promise, get(noteId) → {note, kind:'city'|'hex'|'prov', key} | null, all()}
// Storage: localStorage 'romaciv.read' (JSON array of note ids). Every access is guarded: the page works without storage
// (private window, blocked site data), the log then lives for the session only.
// Seals come ONLY from web/data/research/highlights.json (WP3, read-only). If it is absent, the counter and the dice
// stay hidden; markRead still records reads (tours, story cards) so the log is complete when highlights arrive.

const KEY = 'romaciv.read';

/** Ancient author of a note, from its citation (same rule as pipeline/build_ranks.py). */
const ANCIENT = {
  Strabo: 'Strabo', Pliny: 'Pliny', Pausanias: 'Pausanias', Vitruvius: 'Vitruvius', Frontinus: 'Frontinus',
  Suetonius: 'Suetonius', Cassius: 'Cassius Dio', Josephus: 'Josephus', Juvenal: 'Juvenal', Tacitus: 'Tacitus',
  Acts: 'Acts of the Apostles', Appian: 'Appian', Seneca: 'Seneca', Itinerarium: 'Itinerarium Antonini',
  Platner: 'Platner & Ashby', Rostovtzeff: 'Rostovtzeff', Ritterling: 'Ritterling', ORBIS: 'ORBIS',
};
export function authorOfCite(cite) {
  const s = String(cite || '').trim();
  const w = s.split(/[ ,]/)[0];
  const a = ANCIENT[w];
  if (a === 'Pliny' && /Letters|Ep\.|Epist|the Younger/.test(s)) return 'Pliny the Younger';
  return a || null;
}
/** Advisor emblem id for an author (advisors.js EMBLEM keys). */
export const AUTHOR_EMBLEM = {
  Strabo: 'geographie', Pliny: 'ressources', 'Pliny the Younger': 'administration', Vitruvius: 'architecture',
  Frontinus: 'eau', Pausanias: 'explorer', 'Itinerarium Antonini': 'commerce', ORBIS: 'commerce', 'Cassius Dio': 'armee',
  Ritterling: 'armee', Tacitus: 'armee', Rostovtzeff: 'agriculture', 'Platner & Ashby': 'architecture',
};

export function init(RC) {
  const U = RC.util;
  const { h, mount, fmtNum, esc } = U;
  const D = RC.data;

  /* ------------------------------------------------------------------ */
  /* Read log (localStorage, guarded)                                    */
  /* ------------------------------------------------------------------ */
  let read = new Set();
  try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); if (Array.isArray(a)) read = new Set(a.map(String)); } catch { /* storage unavailable */ }
  const subs = new Set();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify([...read])); } catch { /* session only */ } };

  /* ------------------------------------------------------------------ */
  /* Note index (all research notes by id)                               */
  /* ------------------------------------------------------------------ */
  const noteIdx = new Map();
  let notesP = null;
  // the 3 MB city notes are loaded lazily (first need, or when the browser is idle after start-up)
  const ensureNotes = () => notesP || (notesP = Promise.allSettled(['city_notes', 'hex_notes', 'province_notes'].map(n => RC.load(`research/${n}`))).then(rs => {
    const [c, hx, p] = rs.map(r => r.status === 'fulfilled' ? r.value : null);
    for (const [key, arr] of Object.entries(c?.notes || {})) for (const n of arr) if (!noteIdx.has(n.id)) noteIdx.set(n.id, { note: n, kind: 'city', key });
    for (const [key, arr] of Object.entries(hx?.notes || {})) for (const n of arr) if (!noteIdx.has(n.id)) noteIdx.set(n.id, { note: n, kind: 'hex', key });
    for (const [key, P] of Object.entries(p?.provinces || {})) for (const n of P.notes || []) if (!noteIdx.has(n.id)) noteIdx.set(n.id, { note: n, kind: 'prov', key, name: P.name });
    return noteIdx;
  }));
  const ric = window.requestIdleCallback || (fn => setTimeout(fn, 2000));
  RC.once('app:ready', () => ric(() => ensureNotes(), { timeout: 8000 }));
  RC.notes = { get ready() { return ensureNotes(); }, load: ensureNotes, get: id => noteIdx.get(String(id)) || null, all: () => noteIdx };

  /** lon/lat of a note's place: its city, its hex centre, or the province label. */
  function placeOf(kind, key) {
    if (kind === 'city') { const c = D.cityById.get(key); return c ? [c.lon, c.lat] : null; }
    if (kind === 'hex') {
      const i = RC.map?.hexIndex(key); if (i == null || i < 0) return null;
      const S = D.hexes.scales || {};
      return [D.hexes.cols.lon[i] / (S.lon || 1), D.hexes.cols.lat[i] / (S.lat || 1)];
    }
    if (kind === 'prov') { const f = (D.provinces?.features || []).find(f => f.properties.id === key || f.properties.name === key); return f?.properties.label || null; }
    return null;
  }
  const provByIdx = i => D.provinces?.features?.[i]?.properties?.name || null;
  function provinceOf(kind, key) {
    if (kind === 'city') { const c = D.cityById.get(key); return c && c.prov != null ? provByIdx(c.prov) : null; }
    if (kind === 'hex') {
      const i = RC.map?.hexIndex(key); if (i == null || i < 0) return null;
      const v = D.hexes.cols.province?.[i]; return v == null ? null : (D.hexes.dicts?.province?.[v] ?? null);
    }
    if (kind === 'prov') { const f = (D.provinces?.features || []).find(f => f.properties.id === key); return f?.properties.name || noteIdx.get(key)?.name || null; }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Highlights (WP3) → seals                                            */
  /* ------------------------------------------------------------------ */
  let HL = null;
  let seals = [];            // normalised
  const sealById = new Map();
  function normSeal(s, id0) {
    if (!s) return null;
    // highlights.json (WP3): {t:'city'|'hex'|'prov', id: place id, s: score, note: note id, author, ll:[lon, lat]}
    const id = String(s.note ?? s.note_id ?? s.noteId ?? (s.t ? '' : s.id) ?? id0 ?? '');
    if (!id) return null;
    const kind = s.t || (s.city || s.city_id ? 'city' : (s.hex || s.hex_id) ? 'hex' : (s.prov || s.province || s.province_id) ? 'prov' : null);
    const key = s.t ? s.id : (s.city || s.city_id || s.hex || s.hex_id || s.prov || s.province_id || s.province || null);
    return {
      id, kind, key, raw: s,
      score: +(s.score ?? s.story_score ?? s.s ?? 0) || 0,
      author: s.author || authorOfCite(s.cite) || null,
      cite: s.cite || null,
      theme: s.theme || s.kind || null,
      lon: s.lon ?? s.ll?.[0] ?? s.at?.[0] ?? null, lat: s.lat ?? s.ll?.[1] ?? s.at?.[1] ?? null,
    };
  }
  const hlReady = RC.load('research/highlights').then(j => {
    HL = j;
    const arr = Array.isArray(j?.seals) ? j.seals : (j?.seals && typeof j.seals === 'object') ? Object.entries(j.seals).map(([k, v]) => ({ id: k, ...v })) : [];
    seals = arr.map(s => normSeal(s)).filter(Boolean);
    for (const s of seals) sealById.set(s.id, s);
    return seals;
  }).catch(() => { HL = null; seals = []; return null; });
  // seals completed from the note index (place, author, province) — needs the notes
  let fullP = null;
  const sealsFull = () => fullP || (fullP = hlReady.then(() => seals.length ? ensureNotes() : null).then(() => {
      {
      // complete the seals from the note index (place, author, province)
      for (const s of seals) {
        const e = noteIdx.get(s.id);
        if (e) { s.kind = s.kind || e.kind; s.key = s.key || e.key; s.author = s.author || authorOfCite(e.note.cite); s.cite = s.cite || e.note.cite; }
        if (s.lon == null || s.lat == null) { const p = s.kind ? placeOf(s.kind, s.key) : null; if (p) { s.lon = p[0]; s.lat = p[1]; } }
        s.prov = s.raw.prov_name || (s.kind ? provinceOf(s.kind, s.key) : null);
      }
      return seals;
    }
  }));
  RC.once('app:ready', () => ric(() => sealsFull(), { timeout: 9000 }));

  const total = () => +(HL?.counts?.seals ?? seals.length) || 0;
  const count = () => { if (!seals.length) return 0; let n = 0; for (const s of seals) if (read.has(s.id)) n++; return n; };

  function provinceTally(name) {
    if (!name || !seals.length) return null;
    const nn = String(name).toLowerCase();
    let r = 0, t = 0;
    for (const s of seals) if (s.prov && s.prov.toLowerCase() === nn) { t++; if (read.has(s.id)) r++; }
    return t ? { read: r, total: t } : null;
  }
  function authorTally() {
    const m = new Map();
    for (const s of seals) {
      const a = s.author || 'Other sources';
      if (!m.has(a)) m.set(a, { author: a, read: 0, total: 0, seals: [] });
      const e = m.get(a); e.total++; e.seals.push(s); if (read.has(s.id)) e.read++;
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }
  function provinceTallies() {
    const m = new Map();
    for (const s of seals) {
      if (!s.prov) continue;
      if (!m.has(s.prov)) m.set(s.prov, { prov: s.prov, read: 0, total: 0 });
      const e = m.get(s.prov); e.total++; if (read.has(s.id)) e.read++;
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }

  function markRead(id) {
    id = String(id || ''); if (!id || read.has(id)) return false;
    const s = sealById.get(id);
    const before = s ? { prov: s.prov ? provinceTally(s.prov) : null, auth: s.author } : null;
    read.add(id); save();
    for (const fn of subs) { try { fn({ id, count: count(), total: total() }); } catch (e) { console.error(e); } }
    RC.emit('discovery:read', { id, count: count(), total: total() });
    renderChip(true);
    // completion toasts (province, author × province)
    if (s && before) {
      const pt = s.prov ? provinceTally(s.prov) : null;
      if (pt && pt.read === pt.total) toast(`Province complete: ${s.prov} — all ${pt.total} seals read`);
      else if (s.author && s.prov) {
        const ap = seals.filter(x => x.author === s.author && x.prov === s.prov);
        if (ap.length >= 3 && ap.every(x => read.has(x.id))) toast(`${s.author} in ${s.prov}: all ${ap.length} passages read`);
      }
    }
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Toast                                                               */
  /* ------------------------------------------------------------------ */
  let toastEl = null, toastT = 0;
  function toast(text) {
    if (!toastEl) { toastEl = h('div.ex-toast', { role: 'status', 'aria-live': 'polite' }); document.body.append(toastEl); }
    toastEl.textContent = text; toastEl.classList.add('is-on');
    clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('is-on'), 3800);
  }

  /* ------------------------------------------------------------------ */
  /* Topbar: chip "Seals read" + dice                                     */
  /* ------------------------------------------------------------------ */
  const SEAL_SVG = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 5.6 11.3 8.4 14.3 8.7 12 10.7 12.7 13.7 10 12.1 7.3 13.7 8 10.7 5.7 8.7 8.7 8.4z" fill="currentColor"/></svg>';
  const DIE_SVG = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="7" cy="7" r="1.3" fill="currentColor"/><circle cx="13" cy="7" r="1.3" fill="currentColor"/><circle cx="10" cy="10" r="1.3" fill="currentColor"/><circle cx="7" cy="13" r="1.3" fill="currentColor"/><circle cx="13" cy="13" r="1.3" fill="currentColor"/></svg>';
  const chip = h('button.tbtn.ex-seals', { type: 'button', hidden: true, 'data-tip': 'Seals: passages of the ancient sources you have read. Open the Codex.', 'aria-label': 'Seals read — open the Codex', onclick: () => RC.togglePanel('codex') });
  const die = h('button.tbtn.ex-die', { type: 'button', hidden: true, 'data-tip': 'Show me something (R): fly to a passage you have not read yet', 'aria-label': 'Show me something', 'aria-keyshortcuts': 'R', onclick: () => surprise(), html: `${DIE_SVG}<span>Surprise</span>` });
  function renderChip(bump = false) {
    const t = total();
    chip.hidden = die.hidden = !t;
    if (!t) return;
    chip.innerHTML = `${SEAL_SVG}<span class="ex-seals__n"><b>${fmtNum(count(), 0)}</b> / ${fmtNum(t, 0)}</span><span class="ex-seals__l">seals</span>`;
    if (bump) { chip.classList.remove('is-bump'); void chip.offsetWidth; chip.classList.add('is-bump'); }
  }
  function mountTopbar() {
    const nav = document.querySelector('#topbar .topbar__nav');
    if (!nav || nav.querySelector('.ex-seals')) return;
    nav.prepend(die); nav.prepend(chip);
  }
  mountTopbar();
  hlReady.then(() => renderChip());

  /* ------------------------------------------------------------------ */
  /* Surprise me                                                         */
  /* ------------------------------------------------------------------ */
  let lastSurprise = null;
  async function surprise() {
    await hlReady;
    if (!seals.length) return null;
    const pool = seals.filter(s => !read.has(s.id) && s.lon != null && s.id !== lastSurprise);
    let cand = pool.filter(s => s.score >= 6);
    if (!cand.length) cand = pool;
    if (!cand.length) { toast('Every seal is read. Ave!'); return null; }
    let sum = 0; for (const s of cand) sum += Math.max(1, s.score);
    let r = Math.random() * sum, pick = cand[cand.length - 1];
    for (const s of cand) { r -= Math.max(1, s.score); if (r <= 0) { pick = s; break; } }
    lastSurprise = pick.id;
    await openSeal(pick, { reason: 'dice' });
    return pick.id;
  }
  /** Flies to a note and opens its story card (marks it read). */
  async function openSeal(s, { hexPx = 45, reason } = {}) {
    if (typeof s === 'string') s = sealById.get(s) || { id: s };
    RC.map?.clearTip?.();
    if (RC.tours?.active?.()) RC.tours.stop();
    // fly first (seals carry their place), the 3 MB notes may still be loading for the card
    let flown = false;
    const fly = (lon, lat) => { if (!flown && lon != null && lat != null) { flown = true; RC.map.flyTo(lon, lat, reason === "dice" ? hexPx : Math.max(hexPx, RC.map.viewInfo().hexPx), { duration: 900, dy: 'card' }); } };
    fly(s.lon, s.lat);
    if (s.kind === 'hex' && s.key) { const i = RC.map.hexIndex(s.key); if (i >= 0) RC.map.setSelectedHex(i); }
    try { if (s.kind && s.key) RC.stories?.pulse?.(s.kind, s.key); } catch (err) { console.warn(err); }
    markRead(s.id);
    RC.emit('story:open', { id: s.id, reason });
    await ensureNotes();
    const e = noteIdx.get(s.id);
    if (!flown && e) { const p = placeOf(e.kind, e.key); if (p) fly(p[0], p[1]); if (e.kind === 'hex') { const i = RC.map.hexIndex(e.key); if (i >= 0) RC.map.setSelectedHex(i); } try { RC.stories?.pulse?.(e.kind, e.key); } catch { /* optional */ } }
    RC.storyCard?.show({ noteIds: [s.id], kicker: reason === 'dice' ? 'Surprise' : reason === 'advisor' ? 'Your advisor suggests' : 'Seal', place: e ? placeLabel(e) : null, onAnother: reason === 'dice' ? () => surprise() : null });
  }
  function placeLabel(e) {
    if (e.kind === 'city') return D.cityById.get(e.key)?.name || e.key;
    if (e.kind === 'prov') return e.name || e.key;
    const prov = provinceOf('hex', e.key);
    return prov ? `a place in ${prov}` : 'a place';
  }

  /* ------------------------------------------------------------------ */
  /* Codex panel                                                         */
  /* ------------------------------------------------------------------ */
  const bar = (r, t) => h('span.ex-bar', h('span', { style: { width: `${t ? Math.round(r / t * 100) : 0}%` } }));
  RC.registerPanel('codex', {
    title: 'Codex — seals of the ancient sources',
    side: 'right',
    async render(el) {
      mount(el, h('div.placeholder', 'Opening the Codex…'));
      await sealsFull();
      if (!el.isConnected) return;
      if (!seals.length) { mount(el, h('p.lead', 'The seals are not available in this build.'), h('p.small.muted', 'Seals are the most telling passages of the ancient sources, chosen by the research pipeline (highlights.json).')); return; }
      const emblem = a => RC.advisors?.medal ? h('span.ex-emb', { html: RC.advisors.medal(AUTHOR_EMBLEM[a] || '_council', 26) }) : null;
      const authors = authorTally();
      const provs = provinceTallies();
      const unreadOf = list => list.filter(s => !read.has(s.id) && s.lon != null).sort((a, b) => b.score - a.score);
      const authorRow = A => {
        const next = unreadOf(A.seals).slice(0, 3);
        return h('li.ex-codex__row',
          emblem(A.author),
          h('div.ex-codex__main',
            h('div', h('b', A.author), ' ', h('span.muted', `${fmtNum(A.read, 0)} / ${fmtNum(A.total, 0)}`)), bar(A.read, A.total),
            next.length ? h('div.ex-codex__next', 'Next: ', next.map((s, k) => [k ? ' · ' : '', h('a.ex-link', { href: '#', onclick: ev => { ev.preventDefault(); openSeal(s); } }, sealLabel(s))])) : h('div.xsmall.muted', 'All read.')));
      };
      mount(el,
        h('p.lead', h('b', fmtNum(count(), 0)), ` of ${fmtNum(total(), 0)} seals read.`),
        h('p.small.muted', 'A seal is one passage of an ancient (or classic) source tied to a place on the map. Reading it — from a tour, the dice, or a map card — breaks the seal. Your progress stays in this browser only.'),
        h('div.ex-codex__acts', h('button.btn.btn--primary.btn--small', { type: 'button', onclick: () => surprise() }, 'Show me something (R)'), ' ', h('button.btn.btn--small', { type: 'button', onclick: () => RC.openPanel('tours') }, 'Guided tours')),
        h('section.section', h('h3.section__title', 'By author'), h('ul.ex-codex', authors.map(authorRow))),
        provs.length ? h('section.section', h('h3.section__title', 'By province'),
          h('ul.ex-codex.ex-codex--prov', provs.map(P => h('li.ex-codex__row', h('div.ex-codex__main', h('div', h('b', P.prov), ' ', h('span.muted', `${P.read} / ${P.total}`)), bar(P.read, P.total)))))) : null,
        h('p.xsmall.muted', 'Seal selection and scores: highlights.json (research pipeline). Status and source of each passage are on its card.'),
        h('button.btn.btn--ghost.btn--small', { type: 'button', onclick: () => { if (confirm('Forget every seal you have read in this browser?')) { read.clear(); save(); renderChip(); RC.openPanel('codex'); } } }, 'Reset my progress'),
      );
    },
  });
  function sealLabel(s) {
    const e = noteIdx.get(s.id);
    const where = e ? placeLabel(e) : (s.key || '');
    return `${where}${s.cite ? ` (${String(s.cite).split(',')[0]})` : ''}`;
  }

  /* ------------------------------------------------------------------ */
  /* Province tally in the province panel (research.js, read-only: DOM)   */
  /* ------------------------------------------------------------------ */
  RC.on('panel:open', ({ name, payload }) => {
    if (name !== 'province') return;
    sealsFull().then(() => {
      const f = (D.provinces?.features || []).find(f => f.properties.id === payload?.id);
      const T = provinceTally(f?.properties.name || payload?.id);
      if (!T) return;
      const body = RC.panelBody('right');
      setTimeout(() => {
        if (!body || RC.state.panel !== 'province' || body.querySelector('.ex-ptally')) return;
        body.prepend(h('div.ex-ptally', { html: SEAL_SVG }, h('b', `${f.properties.name} ${T.read}/${T.total}`), ' seals read ', bar(T.read, T.total)));
      }, 350);
    });
  });

  // Advisors' council: seals per province (top provinces), each opens the province panel
  RC.on('panel:open', ({ name, payload }) => {
    if (name !== 'advisors' || payload) return;
    sealsFull().then(() => {
      const P = provinceTallies().slice(0, 10); if (!P.length) return;
      setTimeout(() => {
        const body = RC.panelBody('right');
        if (!body || RC.state.panel !== 'advisors' || body.querySelector('.ex-advtally')) return;
        const idOf = nm => (D.provinces?.features || []).find(f => f.properties.name === nm)?.properties.id;
        body.append(h('section.section.ex-advtally', h('h3.section__title', 'Seals read, by province'),
          h('ul.ex-codex.ex-codex--prov', P.map(T => h('li.ex-codex__row', h('div.ex-codex__main',
            h('div', idOf(T.prov) ? h('a.ex-link', { href: '#', onclick: ev => { ev.preventDefault(); RC.openPanel('province', { id: idOf(T.prov) }); } }, T.prov) : h('b', T.prov), ' ', h('span.muted', `${T.read}/${T.total}`)), bar(T.read, T.total))))),
          h('button.btn.btn--small.btn--ghost', { type: 'button', onclick: () => RC.openPanel('codex') }, 'Open the Codex')));
      }, 400);
    });
  });

  RC.discovery = {
    isRead: id => read.has(String(id)), markRead, count, total, on(fn) { subs.add(fn); return () => subs.delete(fn); },
    ready: hlReady, full: sealsFull, seals: () => seals, seal: id => sealById.get(String(id)) || null,
    provinceTally, provinceTallies, authorTally, surprise, openSeal, locate: id => { const e = noteIdx.get(String(id)); return e ? placeOf(e.kind, e.key) : null; },
    placeOf, provinceOf, toast, authorOfCite,
  };
}
