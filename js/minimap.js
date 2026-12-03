// ROMACIV — Civilization-style game chrome: minimap (bottom left), lens bar (bottom) (Empire totals: topbar.js),
// fidelity note at local zoom. Every number comes from the loaded data (hexes, cities, units, provinces, wonders);
// each total has a tooltip with status and source.

import { YIELD_BY_KEY, esc, h, clamp } from './util.js';

const SVG = (d, extra = '') => `<svg viewBox="0 0 20 20" aria-hidden="true"${extra}><path d="${d}" fill="currentColor"/></svg>`;
export const ICONS = {
  map: SVG('M2 4.5 7 2.5l6 2 5-2v13l-5 2-6-2-5 2zm5-.3v11.5l6 2V6.2z'),
  relief: SVG('M1.5 16.5 7.2 6.5l3.2 5.2 2.3-3.2 5.8 8z'),
  climate: SVG('M10 1.5a1 1 0 0 1 1 1V4a1 1 0 0 1-2 0V2.5a1 1 0 0 1 1-1zm0 4.2a4.3 4.3 0 1 1 0 8.6 4.3 4.3 0 0 1 0-8.6zM3.2 9a1 1 0 0 1 0 2H1.8a1 1 0 0 1 0-2zm15 0a1 1 0 0 1 0 2h-1.4a1 1 0 0 1 0-2zM10 15a1 1 0 0 1 1 1v1.5a1 1 0 0 1-2 0V16a1 1 0 0 1 1-1z'),
  pop: SVG('M7 3.2a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2zm6.8 1.2a2.1 2.1 0 1 1 0 4.2 2.1 2.1 0 0 1 0-4.2zM2 16.5c.3-3.6 2.4-6 5-6s4.7 2.4 5 6zm10.4 0c-.1-2-.7-3.7-1.7-5 .9-.5 1.9-.7 3.1-.7 2.2 0 3.9 2.1 4.2 5.7z'),
  legion: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c1 0 1.6.8 1.6 1.7 0 .5-.2.9-.5 1.2l1.4 1.3 3.6-3.4c.4-.4 1.1-.1 1 .5l-.6 4.3 2.2-1.2c.5-.3 1 .3.7.8l-2.6 4.1c-.6 1-1.7 1.6-2.9 1.6h-1.7l.9 2.6 1.6.6c.4.2.4.8-.1.9l-2.4.4-.7 1.7-.7-1.7-2.4-.4c-.5-.1-.5-.7-.1-.9l1.6-.6.9-2.6H9.3c-1.2 0-2.3-.6-2.9-1.6L3.8 7.6c-.3-.5.2-1.1.7-.8l2.2 1.2-.6-4.3c-.1-.6.6-.9 1-.5l3.6 3.4 1.4-1.3c-.3-.3-.5-.7-.5-1.2C10.4 3.8 11 3 12 3z" fill="currentColor"/></svg>',
  fleet: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.2 4.5a1.8 1.8 0 1 1 1.6 0V7h2.5v1.5h-2.5v8.3a5.2 5.2 0 0 0 4.4-3.8l-1.4-.4 2.7-2.3.8 3.5-1.3-.4A6.7 6.7 0 0 1 12 18.6 6.7 6.7 0 0 1 6 13.4l-1.3.4.8-3.5 2.7 2.3-1.4.4a5.2 5.2 0 0 0 4.4 3.8V8.5H8.7V7h2.5z" fill="currentColor"/></svg>',
  road: SVG('M8.2 2h1.3l-.4 3h1.8l-.4-3h1.3l3.6 16h-4.3l-.4-4H9.3l-.4 4H4.6zm1.3 6.3-.3 3.4h1.6l-.3-3.4z'),
  city: SVG('M3 17V8.5l3-2 3 2V17zm7 0V5.5l3.5-3 3.5 3V17zM5 10v1.6h2V10zm7.5-2.5v1.6h2V7.5zm0 3.5v1.6h2V11z'),
  wonder: SVG('M10 2 2.5 6h15zM3.5 7h13v1.2h-13zm1 2h1.7v5.5H4.5zm3.3 0h1.7v5.5H7.8zm3.4 0h1.7v5.5h-1.7zm3.3 0h1.7v5.5h-1.7zM3 15.5h14v1.3H3zm-1 1.9h16v1.2H2z'),
  prov: SVG('M3 3.5h6v5.5H3zm8 0h6v8h-6zM3 11h6v5.5H3zm8 2h6v3.5h-6z'),
  mine: SVG('M3.5 5 7 2.5l2.6 1.3-.8 1.4 5.6 8.6-1.5 1-5.6-8.6-1.3.8zM11 16.5l2.2-3.7h4.5l-2.2 3.7z'),
  more: SVG('M4 9h12v2H4zM9 4h2v12H9z'),
};
const I = ICONS;
const yIco = k => YIELD_BY_KEY[k]?.icon || '';

/** Lens shortcuts (all keys exist in lenses.json; null = map without lens). */
const LENS_BAR = [
  { key: null, label: 'Map', icon: I.map },
  { key: 'relief', label: 'Relief', icon: I.relief },
  { key: 'climate', label: 'Climate', icon: I.climate },
  { key: 'pop', label: 'Population', icon: I.pop },
  { key: 'food', label: 'Food', icon: yIco('food') },
  { key: 'production', label: 'Production', icon: yIco('production') },
  { key: 'gold', label: 'Gold', icon: yIco('gold') },
  { key: 'culture', label: 'Culture', icon: yIco('culture') },
  { key: 'faith', label: 'Faith', icon: yIco('faith') },
  { key: 'science', label: 'Science', icon: yIco('science') },
  { key: 'mines', label: 'Resources', icon: I.mine, tip: 'Mineral resources ("Mines" lens)' },
  { key: 'legions', label: 'Legions', icon: I.legion },
  { key: 'roads', label: 'Roads', icon: I.road },
];

export function init(RC) {
  ensureCss();
  const map = RC.map, D = RC.data;
  const mapEl = document.getElementById('map');
  const HC = D.hexes.cols, N = D.hexes.n;
  map.setLayerVisible('note', false); // fidelity note moved above the bottom bar (DOM)

  /* ================= minimap ================= */
  const MMW = () => innerWidth <= 720 ? 116 : 208, MMH = () => innerWidth <= 720 ? 70 : 124;
  const wrap = h('div.mm', { 'aria-label': 'Minimap: click or drag to move', role: 'img' });
  const base = document.createElement('canvas'), top = document.createElement('canvas');
  base.className = 'mm__base'; top.className = 'mm__view';
  wrap.append(base, top, h('div.mm__t', 'Imperium Romanum · 117'));
  mapEl.append(wrap);
  // extent: hexes of the Empire and its rim
  const WX = new Float64Array(N), WY = new Float64Array(N);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < N; i++) {
    const [x, y] = map.project(HC.lon[i] / 1000, HC.lat[i] / 1000); WX[i] = x; WY[i] = y;
    if (HC.zone[i] <= 1) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  const pad = 60000; x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  let sc = 1, ox = 0, oy = 0, dprMM = 1, cw = 0, chh = 0;
  // terrain names may be French or English in hexes.json
  const nrm = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const tk = D.hexes.dicts.terrain.map(nrm);
  const WATER_T = new Set(['ocean', 'cote', 'coast', 'lac', 'lake']);
  const isWater = i => WATER_T.has(tk[HC.terrain[i]]);
  function drawBase() {
    cw = MMW(); chh = MMH(); dprMM = Math.min(2, devicePixelRatio || 1);
    for (const c of [base, top]) { c.width = Math.round(cw * dprMM); c.height = Math.round(chh * dprMM); c.style.width = cw + 'px'; c.style.height = chh + 'px'; }
    sc = Math.min(cw / (x1 - x0), chh / (y1 - y0)); ox = (cw - (x1 - x0) * sc) / 2; oy = (chh - (y1 - y0) * sc) / 2;
    const g = base.getContext('2d'); g.setTransform(dprMM, 0, 0, dprMM, 0, 0);
    g.fillStyle = '#132836'; g.fillRect(0, 0, cw, chh);
    const s = Math.max(1, 25000 * sc * 1.15);
    for (let i = 0; i < N; i++) {
      const [px, py] = mm(WX[i], WY[i]); if (px < -2 || px > cw + 2 || py < -2 || py > chh + 2) continue;
      const z = HC.zone[i], w = isWater(i);
      if (w) g.fillStyle = z <= 1 ? '#1c4157' : '#173445';
      else if (z <= 1) g.fillStyle = tk[HC.terrain[i]] === 'desert' ? '#b79c62' : (HC.elev_m?.[i] ?? 0) >= 1200 ? '#8a7f68' : '#7e8c55';
      else g.fillStyle = '#4c4a42';
      g.fillRect(px - s / 2, py - s / 2, s, s);
    }
    // cities of size ≥ 20
    g.fillStyle = '#f1e2bd';
    for (const c of D.cities.cities) {
      if ((c.size || 0) < 20) continue;
      const [x, y] = map.project(c.lon, c.lat), [px, py] = mm(x, y);
      g.beginPath(); g.arc(px, py, c.id === 'roma' ? 2.2 : 1.3, 0, Math.PI * 2); g.fill();
    }
    drawView();
  }
  const mm = (x, y) => [ox + (x - x0) * sc, oy + (y1 - y) * sc];
  const unmm = (px, py) => [x0 + (px - ox) / sc, y1 - (py - oy) / sc];
  let vq = false;
  function drawView() {
    vq = false;
    const v = map.viewInfo(), g = top.getContext('2d');
    g.setTransform(dprMM, 0, 0, dprMM, 0, 0); g.clearRect(0, 0, cw, chh);
    const hw = v.width / 2 / v.k, hh = v.height / 2 / v.k;
    let [ax, ay] = mm(v.cx - hw, v.cy + hh), [bx, by] = mm(v.cx + hw, v.cy - hh);
    const w = Math.max(4, bx - ax), hgt = Math.max(3, by - ay);
    const cx = (ax + bx) / 2, cy = (ay + by) / 2; ax = cx - w / 2; ay = cy - hgt / 2;
    g.fillStyle = 'rgba(255,230,160,.12)'; g.fillRect(ax, ay, w, hgt);
    g.lineWidth = 1.5; g.strokeStyle = '#ffd35c'; g.strokeRect(ax + 0.5, ay + 0.5, w - 1, hgt - 1);
    if (RC.state.city) { const c = D.cityById.get(RC.state.city); if (c) { const [x, y] = map.project(c.lon, c.lat), [px, py] = mm(x, y); g.beginPath(); g.arc(px, py, 3, 0, Math.PI * 2); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke(); } }
  }
  RC.on('map:view', () => { if (!vq) { vq = true; requestAnimationFrame(drawView); } });
  RC.on('city:select', () => requestAnimationFrame(drawView));
  let mmDrag = false;
  const moveTo = e => {
    const r = top.getBoundingClientRect();
    const [x, y] = unmm(clamp(e.clientX - r.left, 0, cw), clamp(e.clientY - r.top, 0, chh));
    const [lon, lat] = map.unproject(x, y);
    map.flyTo(lon, lat, undefined, { animate: !mmDrag ? true : false, duration: 350 });
  };
  top.addEventListener('pointerdown', e => { e.preventDefault(); top.setPointerCapture(e.pointerId); mmDrag = false; moveTo(e); mmDrag = true; });
  top.addEventListener('pointermove', e => { if (mmDrag && e.buttons) moveTo(e); });
  top.addEventListener('pointerup', () => { mmDrag = false; });
  let lastW = innerWidth;
  addEventListener('resize', () => { if ((innerWidth <= 720) !== (lastW <= 720)) drawBase(); lastW = innerWidth; requestAnimationFrame(drawView); });
  drawBase();

  /* ================= bottom bar: lenses ================= */
  const bar = h('nav.lbar', { 'aria-label': 'Lens shortcuts' });
  const note = h('div.lbar-note', { hidden: true }, 'Vegetation modeled · towns: modeled fabric, monuments at real relative positions (distances magnified)');
  const btns = [];
  for (const L of LENS_BAR) {
    if (L.key && !D.lensByKey.has(L.key)) continue;
    const lens = L.key ? D.lensByKey.get(L.key) : null;
    const tip = L.key ? `${L.tip || lens.name_en || lens.name || lens.name_fr}\n${lens.unit ? 'Unit: ' + lens.unit + ' · ' : ''}status: ${lens.status}` : 'Illustrated map (no lens)';
    const b = h('button.lbar__b', { type: 'button', 'data-tip': tip, 'aria-label': L.label, 'aria-pressed': 'false', dataset: { lens: L.key || '' }, onclick: () => RC.setLens(L.key && RC.state.lens === L.key ? null : L.key), html: `<span class="lbar__i">${L.icon}</span><span class="lbar__l">${esc(L.label)}</span>` });
    btns.push(b); bar.append(b);
  }
  bar.append(h('button.lbar__b.lbar__more', { type: 'button', 'data-toggle': 'lenses', 'data-tip': 'All lenses (L)', 'aria-label': 'All lenses', html: `<span class="lbar__i">${I.more}</span><span class="lbar__l">All</span>` }));
  const syncBar = () => btns.forEach(b => b.setAttribute('aria-pressed', String((b.dataset.lens || null) === (RC.state.lens || null))));
  RC.on('lens:change', syncBar); syncBar();
  const bottomWrap = h('div.lbar-wrap', note, bar);
  mapEl.append(bottomWrap);
  let noteOn = null;
  const syncNote = () => { const on = map.viewInfo().hexPx >= 22; if (on !== noteOn) { noteOn = on; note.hidden = !on; } };
  RC.on('map:view', syncNote); syncNote();

  // The Empire totals moved into the top bar (topbar.js, v7 top bar in the usaciv layout).
}

function ensureCss() {
  if (document.querySelector('link[href$="css/citylayer.css"]')) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/citylayer.css'; document.head.append(l);
}
