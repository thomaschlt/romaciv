// ROMACIV — shared helpers (no dependencies).
// See web/js/API.md for full documentation.

/* ------------------------------------------------------------------ */
/* Numbers, dates                                                      */
/* ------------------------------------------------------------------ */

const NF = new Map();
function nf(digits) {
  if (!NF.has(digits)) NF.set(digits, new Intl.NumberFormat('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 }));
  return NF.get(digits);
}

/** en-US number: 923,406 ; 12.5. `digits` = max decimals (default: auto). */
export function fmtNum(v, digits) {
  if (v === null || v === undefined || v === '' || Number.isNaN(+v)) return '—';
  v = +v;
  if (digits === undefined) digits = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  return nf(digits).format(v);
}

/** Compact number: 1.2M ; 34k ; 950. */
export function fmtCompact(v) {
  if (v === null || v === undefined || Number.isNaN(+v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e6) return fmtNum(v / 1e6, 1) + 'M';
  if (a >= 1e4) return fmtNum(v / 1e3, 0) + 'k';
  return fmtNum(v);
}

/** Coordinates: "41.89° N, 12.49° E" ; west longitude → "6.33° W". */
export function fmtLatLon(lat, lon, digits = 2) {
  if (lat == null || lon == null) return '—';
  return `${fmtNum(Math.abs(lat), digits)}° ${lat < 0 ? 'S' : 'N'}, ${fmtNum(Math.abs(lon), digits)}° ${lon < 0 ? 'W' : 'E'}`;
}

/** Ancient author display name (the data already uses English names; kept as a hook, name kept for compatibility). */
export const authorName = a => a;
export const authorFr = authorName;

/**
 * Localized text field of a data object: prefers `<base>_en`, then `<base>_fr`, then `<base>`
 * (the pipeline is being converted to English; both field layouts are accepted).
 */
export function tx(o, base) {
  if (!o) return '';
  return o[base + '_en'] ?? o[base + '_fr'] ?? o[base] ?? '';
}

/** Wonder category code → English label (codes are English; a few get friendlier wording). */
const WONDER_CAT = { circus: 'circus / hippodrome', wonder: 'ancient wonder' };
export const wonderCategory = w => w ? (w.category_en || WONDER_CAT[w.category] || String(w.category || w.category_fr || '').replace(/_/g, ' ')) : '';

/** Existence-in-117 basis (data text with codes) → readable English.
 *  "construction 50 (wikidata:P571, au century)" → "built c. 50 (wikidata:P571, dated to the century)".
 *  Accepts both the older French pipeline wording and English wording. */
export function fmtBasis(s) {
  if (!s) return '';
  const PREC = { century: 'century', decade: 'decade', millennium: 'millennium', year: 'year' };
  let t = String(s);
  const m = /,?\s*(?:au|to the|precision:?) (century|decade|millennium)\b/.exec(t);
  if (m) t = t.replace(/^(?:construction|built|construction year) (\d)/, 'built c. $1').replace(m[0], `, dated to the ${PREC[m[1]]}`).replace('(, ', '(');
  t = t.replace(/^construction (-?\d)/, 'built $1');
  t = t.replace(/\b(?:au|to the) year\b/, 'dated to the year');
  t = t.replace(/^mentionn[ée] par ([A-Z][\w-]+(?: the \w+)?)/, (_, a) => `mentioned by ${authorName(a)}`);
  t = t.replace(/\(d[ée]but d'activit[ée] ([^)]*)\)/, '(active from $1)');
  t = t.replace(/\bapr\. J\.-C\./g, 'AD').replace(/(\d+) av\. J\.-C\./g, '$1 BC');
  t = t.replace(/^cult_sites\.active_117 \((.+)\)$/, 'cult site active in 117 ($1)');
  t = t.replace(/^wikidata (P\d+)$/, 'Wikidata $1');
  return t;
}

/** Data caveat (legacy French or English wording) → reader-facing text (drops technical pointers such as "lenses[].caveat_fr"). */
export const userCaveat = t => String(t ?? '')
  .replace(/\s*:\s*voir lenses\[\]\.caveat_(?:fr|en)\.?$/, ': see each lens for its own limits.')
  .replace(/\s*:?\s*see lenses\[\]\.caveat_(?:fr|en)\.?$/, ': see each lens for its own limits.');

export function fmtPct(v, digits = 0) {
  if (v === null || v === undefined) return '—';
  return fmtNum(v, digits) + '%';
}

/** Signed year (no year 0) → "AD 117" / "44 BC". short=true → "117" / "−44". */
export function fmtYear(y, short = false) {
  if (y === null || y === undefined || Number.isNaN(+y)) return '—';
  y = Math.round(+y);
  if (short) return y < 0 ? '−' + (-y) : String(y);
  return y < 0 ? `${-y} BC` : `AD ${y}`;
}

/** Value + unit ("12 inscriptions", "3.4 days"). */
export function fmtValue(v, unit, digits) {
  if (v === null || v === undefined) return '—';
  const m = unit && /^(?:score\s+)?\d+\s*[–-]\s*(\d+)$/.exec(unit); // "0–100", "score 0–8" → "42 / 100"
  if (m) return `${fmtNum(v, digits)} / ${m[1]}`;
  return unit ? `${fmtNum(v, digits)} ${unit}` : fmtNum(v, digits);
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function debounce(fn, ms = 150) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/* ------------------------------------------------------------------ */
/* DOM templating                                                      */
/* ------------------------------------------------------------------ */

/** Escapes a string for HTML insertion. */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const RAW = Symbol('raw');
/** Marks a string as safe HTML (not escaped) in `html```. */
export const raw = s => ({ [RAW]: true, s: String(s ?? '') });

/**
 * HTML template: html`<b>${name}</b>` → HTML string, values escaped.
 * Arrays concatenated; raw(x) or a Node (converted to outerHTML) not escaped.
 */
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += htmlVal(v) + strings[i + 1]; });
  return out;
}
function htmlVal(v) {
  if (v === null || v === undefined || v === false) return '';
  if (Array.isArray(v)) return v.map(htmlVal).join('');
  if (v && v[RAW]) return v.s;
  if (typeof Node !== 'undefined' && v instanceof Node) return v.outerHTML ?? v.textContent;
  return esc(v);
}

/** HTML string → DocumentFragment (or first element if single=true). */
export function frag(str, single = false) {
  const t = document.createElement('template');
  t.innerHTML = str.trim();
  return single ? t.content.firstElementChild : t.content;
}

/**
 * Hyperscript : h('div.card#id', {onclick, dataset:{x:1}, style:{…}, class:'a b'}, enfant…)
 * Children: strings, numbers, Nodes, arrays, null.
 */
export function h(sel, attrs, ...children) {
  if (attrs === null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) { children.unshift(attrs); attrs = {}; }
  const m = sel.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i);
  const el = document.createElement((m && m[1]) || 'div');
  if (m && m[2]) for (const p of m[2].match(/[.#][\w-]+/g)) p[0] === '.' ? el.classList.add(p.slice(1)) : (el.id = p.slice(1));
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class' || k === 'className') String(v).split(/\s+/).filter(Boolean).forEach(c => el.classList.add(c));
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  appendAll(el, children);
  return el;
}
function appendAll(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) appendAll(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** Empties an element, then appends the children. */
export function mount(el, ...children) { el.replaceChildren(); appendAll(el, children); return el; }

/* ------------------------------------------------------------------ */
/* Provenance: statuses, sources                                      */
/* ------------------------------------------------------------------ */

export const STATUS = {
  attested: { label: 'attested', short: 'A', tip: 'Attested: value read as-is from the source.' },
  inferred: { label: 'inferred', short: 'I', tip: 'Inferred: value derived from the sources by a simple rule.' },
  modeled: { label: 'modeled', short: 'M', tip: 'Modeled: value from a model or a score (rules under "?").' },
};

let _sources = new Map();
let _onSource = null;
/** Called by app.js: registers sources.json and the click handler for a source. */
export function setSources(list, onSourceClick) {
  _sources = new Map((list || []).map(s => [s.id, s]));
  _onSource = onSourceClick;
}
export const getSource = id => _sources.get(id) || null;
export const sourceTitle = id => (_sources.get(id)?.title) || id;

/** Normalizes a source list ("a;b" string, array, or null). */
export function sourceIds(src) {
  if (!src) return [];
  if (Array.isArray(src)) return src.flatMap(sourceIds);
  return String(src).split(/[;,]\s*/).map(s => s.trim()).filter(Boolean);
}

/** Tooltip text describing status + sources. */
export function provenanceTip(status, sources, note) {
  const st = STATUS[status];
  const ids = sourceIds(sources);
  let t = st ? st.tip : (status ? `Status: ${status}` : '');
  if (ids.length) t += `\nSources: ` + ids.map(sourceTitle).join('; ');
  if (note) t += `\n${note}`;
  return t.trim();
}

/**
 * Discreet status badge. opts: {sources, note, full (full label), click (true = opens the 1st source)}.
 * → <span class="badge badge--attested" data-tip="…">attested</span>
 */
export function badge(status, opts = {}) {
  const st = STATUS[status];
  const el = h('span', {
    class: `badge badge--${st ? status : 'unknown'}${opts.full === false ? ' badge--dot' : ''}`,
    'data-tip': provenanceTip(status, opts.sources, opts.note),
    tabindex: opts.sources ? 0 : null,
  }, opts.full === false ? (st ? st.short : '?') : (st ? st.label : (status || '?')));
  const ids = sourceIds(opts.sources);
  if (ids.length && _onSource) {
    el.classList.add('badge--link');
    el.addEventListener('click', e => { e.stopPropagation(); _onSource(ids[0]); });
  }
  return el;
}
/** HTML string variant (for html``). */
export const badgeHTML = (status, opts) => badge(status, opts).outerHTML;

/** Link to a source (opens its record in the "?" panel). */
export function sourceLink(id, label) {
  const s = _sources.get(id);
  const a = h('a.source-link', { href: `#panel=help&source=${encodeURIComponent(id)}`, 'data-tip': s ? `${s.title}\nLicense: ${s.license || '—'}` : id }, label || (s ? shortTitle(s.title) : id));
  a.addEventListener('click', e => { if (_onSource) { e.preventDefault(); _onSource(id); } });
  return a;
}
function shortTitle(t) { const s = String(t).split(/ [—(:]/)[0]; return s.length > 48 ? s.slice(0, 46) + '…' : s; }

/** List of source links separated by "·". */
export function sourceLinks(src) {
  const ids = [...new Set(sourceIds(src))];
  const out = h('span.source-links');
  ids.forEach((id, i) => { if (i) out.append(' · '); out.append(sourceLink(id)); });
  return out;
}

/** Numeric value with provenance: "12 inscriptions [attested]". */
export function provValue(v, { unit, status, sources, digits, note } = {}) {
  return h('span.prov-value', h('span.prov-value__num', fmtValue(v, unit, digits)), ' ', badge(status, { sources, note }));
}

/** Caveat box. */
export function caveat(text, kind = 'warn') {
  return text ? h(`div.caveat.caveat--${kind}`, { role: 'note' }, h('span.caveat__icon', { 'aria-hidden': 'true' }, kind === 'info' ? 'i' : '!'), h('span', text)) : null;
}

/* ------------------------------------------------------------------ */
/* Color scales (lenses.json)                                          */
/* ------------------------------------------------------------------ */

function hex2rgb(c) {
  c = c.replace('#', '');
  if (c.length === 3 || c.length === 4) c = [...c].map(x => x + x).join('');
  return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16), c.length === 8 ? parseInt(c.slice(6, 8), 16) / 255 : 1];
}
const rgb2css = ([r, g, b, a = 1]) => a >= 1 ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${a.toFixed(3)})`;
export { hex2rgb, rgb2css };

/** Interpolates evenly spaced color stops; t ∈ [0,1]. */
export function interpolateStops(colors) {
  const rgb = colors.map(hex2rgb);
  return t => {
    t = clamp(t, 0, 1) * (rgb.length - 1);
    const i = Math.min(rgb.length - 2, Math.floor(t)), f = t - i;
    const a = rgb[i], b = rgb[i + 1];
    return rgb2css([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f]);
  };
}

/**
 * Lens scale: returns f(actualValue) → CSS color or null (= do not color).
 * `dicts` = hexes.dicts (required for categorical). `bins` quantizes sequential scales
 * (useful to batch drawing; 0 = continuous).
 */
export function colorScale(lens, dicts, bins = 0) {
  const cs = lens.color_scale || {};
  if (cs.type === 'ordinal') {
    const d0 = cs.domain?.[0] ?? 0;
    return v => {
      if (v === null || v === undefined) return null;
      if (cs.zero_is_empty && v === 0) return null;
      const c = cs.colors[clamp(Math.round(v) - d0, 0, cs.colors.length - 1)];
      return !c || /^#?0{6}00$/i.test(c) || c === 'transparent' ? null : c;
    };
  }
  if (cs.type === 'categorical') {
    const dict = dicts?.[cs.dict] || [];
    return v => {
      if (v === null || v === undefined) return null;
      const e = dict[v]; const code = e && typeof e === 'object' ? e.code : e;
      return cs.colors[code] || null;
    };
  }
  // sequential
  const [d0, d1] = cs.domain || [0, 1];
  const interp = interpolateStops(cs.colors || ['#fff', '#000']);
  const tf = cs.transform === 'quantile' ? x => quantileT(cs.breaks, x) : cs.transform === 'log' ? x => Math.log1p(Math.max(0, x - d0)) / Math.log1p(d1 - d0 || 1) : x => (x - d0) / ((d1 - d0) || 1);
  const cache = bins ? new Array(bins + 1) : null;
  return v => {
    if (v === null || v === undefined) return null;
    if (cs.zero_is_empty && v === 0) return null;
    let t = tf(v); if (cs.clamp !== false) t = clamp(t, 0, 1);
    if (!bins) return interp(t);
    const b = Math.round(t * bins);
    return cache[b] || (cache[b] = interp(b / bins));
  };
}

/** v7 polish: 0–1 position of v on quantile breaks [b0 … bn] (n equal-count classes, linear inside a class). */
function quantileT(B, x) {
  if (!B?.length) return 0; const n = B.length - 1;
  if (x <= B[0]) return 0; if (x >= B[n]) return 1;
  let k = 1; while (k < n && x > B[k]) k++;
  return (k - 1 + (x - B[k - 1]) / ((B[k] - B[k - 1]) || 1)) / n;
}
/** 0–1 position of a value on a sequential scale (for legends / cursors). */
export function scaleT(lens, v) {
  const cs = lens.color_scale; const [d0, d1] = cs.domain;
  if (cs.transform === 'quantile') return quantileT(cs.breaks, v);
  const t = cs.transform === 'log' ? Math.log1p(Math.max(0, v - d0)) / Math.log1p(d1 - d0 || 1) : (v - d0) / ((d1 - d0) || 1);
  return clamp(t, 0, 1);
}

/**
 * Legend description:
 *  sequential → {type, gradient:'linear-gradient(...)', ticks:[{t, value, label}], zeroEmpty}
 *  ordinal / categorical → {type, items:[{color, label, value}]}
 */
export function legendSpec(lens, dicts) {
  const cs = lens.color_scale || {};
  if (cs.type === 'ordinal') {
    const items = [];
    for (let v = cs.domain[0]; v <= cs.domain[1]; v++) {
      const c = cs.colors[v - cs.domain[0]];
      if (cs.labels && !cs.labels[v]) continue;
      if (!c || /^#?0{6}00$/i.test(c)) continue;
      items.push({ value: v, color: c, label: cs.labels?.[v] ?? String(v) });
    }
    return { type: 'ordinal', items };
  }
  if (cs.type === 'categorical') {
    const dict = dicts?.[cs.dict] || [];
    const items = dict.map((e, i) => {
      const code = typeof e === 'object' ? e.code : e;
      return { value: i, code, color: cs.colors[code], label: typeof e === 'object' ? `${code} — ${e.label_en || e.label_fr}` : e };
    }).filter(x => x.color);
    return { type: 'categorical', items };
  }
  const [d0, d1] = cs.domain;
  const stops = cs.colors.map((c, i) => `${c} ${(i / (cs.colors.length - 1) * 100).toFixed(1)}%`).join(', ');
  // small integer domains (counts: legions, forts, ports…): integer ticks, no "0.5 legion"
  const intDomain = Number.isInteger(d0) && Number.isInteger(d1) && d1 - d0 <= 10 && !/jour|day|m$|km|%/.test(lens.unit || '');
  let vals;
  if (intDomain) {
    const step = Math.ceil((d1 - d0) / 5) || 1; vals = [];
    for (let v = d0; v < d1; v += step) vals.push(v);
    vals.push(d1);
  } else vals = cs.transform === 'quantile' ? [0, 2, 5, 8, 10].map(k => cs.breaks[k]) : cs.transform === 'log'
    ? [0, 0.25, 0.5, 0.75, 1].map(t => d0 + Math.expm1(t * Math.log1p(d1 - d0)))
    : [0, 0.25, 0.5, 0.75, 1].map(t => d0 + t * (d1 - d0));
  const ticks = vals.map(v => ({ value: v, t: scaleT(lens, v), label: fmtCompact(v < 10 ? Math.round(v * 10) / 10 : Math.round(v)) }));
  // "≥" only if values really exceed the top bound (otherwise "≥ 100" on a 0–100 scale is wrong)
  const smax = lens.stats_empire?.max;
  if (cs.clamp !== false && (smax === undefined || smax === null || smax > d1 + 1e-9)) ticks[ticks.length - 1].label = '≥ ' + ticks[ticks.length - 1].label;
  return { type: 'sequential', gradient: `linear-gradient(90deg, ${stops})`, ticks, zeroEmpty: !!cs.zero_is_empty, transform: cs.transform };
}

/* ------------------------------------------------------------------ */
/* Rendements Civ                                                      */
/* ------------------------------------------------------------------ */

const ico = (color, path, extra = '') => `<svg class="yicon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.5" fill="${color}"/>${extra}<path d="${path}" fill="#fff" fill-opacity=".95"/></svg>`;
/** The 6 yields, in Civ order. icon = inline SVG (string). */
export const YIELDS = [
  { key: 'food', label: 'Food', color: '#6fae3f', icon: ico('#6fae3f', 'M8 3.2c1.8 1.4 1.8 3.4 0 4.8-1.8-1.4-1.8-3.4 0-4.8zM7.5 8.4v4.6h1V8.4zM4.4 6.4c2 .2 3.2 1.4 3.4 3.4-2-.2-3.2-1.4-3.4-3.4zm7.2 0c-.2 2-1.4 3.2-3.4 3.4.2-2 1.4-3.2 3.4-3.4z') },
  { key: 'production', label: 'Production', color: '#c8743a', icon: ico('#c8743a', 'M4 4.5l3-1.3 2.3 1.2-.6 1.3 4.1 6.1-1.3.9-4.1-6.1-1.1.7z') },
  { key: 'gold', label: 'Gold', color: '#d9a21f', icon: ico('#d9a21f', 'M8 3.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 1.4a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2zM7.3 6h1.4v4H7.3z') },
  { key: 'culture', label: 'Culture', color: '#a0459b', icon: ico('#a0459b', 'M8 3l1.4 3 3.2.4-2.4 2.2.6 3.2L8 10.2 5.2 11.8l.6-3.2-2.4-2.2 3.2-.4z') },
  { key: 'faith', label: 'Faith', color: '#5aa0b8', icon: ico('#5aa0b8', 'M8 2.8c1.6 1.8 2.6 3.4 2.6 5a2.6 2.6 0 0 1-5.2 0c0-1 .5-1.9 1.1-2.6.1 1 .6 1.6 1.2 1.8C7.5 5.8 7.6 4.3 8 2.8zM5.2 12h5.6v1.2H5.2z') },
  { key: 'science', label: 'Science', color: '#3f73c4', icon: ico('#3f73c4', 'M6.3 3h3.4v1H9.2v2.6l2.9 4.9c.3.6-.1 1.3-.8 1.3H4.7c-.7 0-1.1-.7-.8-1.3l2.9-4.9V4h-.5z') },
];
export const YIELD_BY_KEY = Object.fromEntries(YIELDS.map(y => [y.key, y]));

/** Yields row: obj = {food:3, …}. → .yields element */
export function yieldsRow(obj, { status = 'modeled', sources } = {}) {
  const row = h('span.yields');
  for (const y of YIELDS) {
    const v = obj?.[y.key];
    row.append(h('span.yield', { 'data-tip': `${y.label}: ${v ?? '—'} / 8 (modeled score; rules under "?")`, html: y.icon + `<b>${v ?? '—'}</b>` }));
  }
  if (status) row.append(badge(status, { sources, full: false }));
  return row;
}

/* ------------------------------------------------------------------ */
/* Markdown minimal (rules.json → docs_md)                             */
/* ------------------------------------------------------------------ */

function mdInline(s) {
  s = esc(s);
  // code spans are set aside (their "_" and "*" must not trigger emphasis)
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^\w*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(])_([^_]+?)_(?=[\s).,;:]|$)/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  s = s.replace(/\u0000(\d+)\u0000/g, (_, k) => `<code>${codes[+k]}</code>`);
  return s;
}

/** Minimal Markdown → HTML (headings, lists, tables, quotes, code, bold/italic, links, rules). */
export function md(src) {
  const lines = String(src || '').replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const out = []; let i = 0;
  const isTableSep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*$/.test(l)) { i++; continue; }
    if (/^```/.test(l)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`); continue; }
    let m;
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) { const n = m[1].length; out.push(`<h${n}>${mdInline(m[2])}</h${n}>`); i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l); const al = cells(lines[i + 1]).map(c => c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : '');
      i += 2; const rows = [];
      while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      const td = (c, j, tag) => `<${tag}${al[j] ? ` style="text-align:${al[j]}"` : ''}>${mdInline(c)}</${tag}>`;
      out.push(`<div class="table-wrap"><table class="table"><thead><tr>${head.map((c, j) => td(c, j, 'th')).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, j) => td(c, j, 'td')).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*>/.test(l)) { const buf = []; while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, '')); out.push(`<blockquote>${md(buf.join('\n'))}</blockquote>`); continue; }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      // list (nesting by indentation)
      const parse = (indent) => {
        const ordered = /^\s*\d+[.)]/.test(lines[i]); let s = ordered ? '<ol>' : '<ul>';
        while (i < lines.length) {
          const li = lines[i]; const mm = li.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
          if (!mm) { if (/^\s{2,}\S/.test(li) && !/^\s*$/.test(li)) { s = s.replace(/<\/li>$/, ' ' + mdInline(li.trim()) + '</li>'); i++; continue; } break; }
          const ind = mm[1].length;
          if (ind < indent) break;
          if (ind > indent) { s = s.replace(/<\/li>$/, '') + parse(ind) + '</li>'; continue; }
          s += `<li>${mdInline(mm[3])}</li>`; i++;
        }
        return s + (ordered ? '</ol>' : '</ul>');
      };
      out.push(parse(l.match(/^\s*/)[0].length));
      continue;
    }
    const buf = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^(#{1,6}\s|```|\s*>|\s*([-*+]|\d+[.)])\s+)/.test(lines[i]) && !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))) buf.push(lines[i++]);
    out.push(`<p>${mdInline(buf.join(' '))}</p>`);
  }
  return out.join('\n');
}

/* ------------------------------------------------------------------ */
/* Infobulles [data-tip]                                               */
/* ------------------------------------------------------------------ */

let tipEl = null, tipOwner = null;
/** Installs delegated tooltips: any [data-tip] element (text, \n = line break) or [data-tip-html]. */
export function initTips(el) {
  tipEl = el;
  document.addEventListener('pointerover', e => {
    const t = e.target.closest?.('[data-tip],[data-tip-html]');
    if (!t || t === tipOwner) return;
    tipOwner = t;
    showTip(t.dataset.tipHtml ?? null, t.dataset.tip ?? null, t.getBoundingClientRect());
  });
  document.addEventListener('pointerout', e => {
    if (tipOwner && !tipOwner.contains(e.relatedTarget)) { tipOwner = null; hideTip(); }
  });
  document.addEventListener('focusin', e => { const t = e.target.closest?.('[data-tip]'); if (t) { tipOwner = t; showTip(null, t.dataset.tip, t.getBoundingClientRect()); } });
  document.addEventListener('focusout', () => { tipOwner = null; hideTip(); });
}
function showTip(htmlStr, text, rect) {
  if (!tipEl) return;
  if (htmlStr !== null) tipEl.innerHTML = htmlStr; else tipEl.innerHTML = esc(text).replace(/\n/g, '<br>');
  tipEl.className = 'tooltip tooltip--small';
  tipEl.hidden = false;
  const w = tipEl.offsetWidth, hh = tipEl.offsetHeight;
  let x = rect.left + rect.width / 2 - w / 2, y = rect.top - hh - 8;
  if (y < 4) y = rect.bottom + 8;
  x = clamp(x, 4, innerWidth - w - 4);
  tipEl.style.transform = `translate(${x}px, ${y}px)`;
}
export function hideTip() { if (tipEl && tipEl.classList.contains('tooltip--small')) tipEl.hidden = true; }

/**
 * Shows the main tooltip (used by the map) at screen position (x, y).
 * content: HTML string or Node; null → hide.
 */
export function showTooltipAt(content, x, y) {
  if (!tipEl) return;
  if (content === null) { if (!tipEl.classList.contains('tooltip--small')) tipEl.hidden = true; return; }
  tipEl.className = 'tooltip tooltip--map';
  if (typeof content === 'string') tipEl.innerHTML = content; else tipEl.replaceChildren(content);
  tipEl.hidden = false;
  const w = tipEl.offsetWidth, hh = tipEl.offsetHeight;
  let px = x + 16, py = y + 16;
  if (px + w > innerWidth - 6) px = x - w - 16;
  if (py + hh > innerHeight - 6) py = y - hh - 16;
  tipEl.style.transform = `translate(${clamp(px, 6, innerWidth - w - 6)}px, ${clamp(py, 6, innerHeight - hh - 6)}px)`;
}
