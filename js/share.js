// ROMACIV — Share (v7 interaction): a topbar button with a popover to copy a link to the current view (camera,
// lens, selection, panel, tour stop: the URL hash) and to download a 1600×900 PNG of the view with a cartouche
// "IMPERIUM ROMANUM · AD 117", the lens and its legend, the selection, and the data credits.
// Technique studied from usaciv (js/app/share.js, js/render/snapshot.js); code written for ROMACIV.
//
// RC.share = {open(), close(), isOpen(), copyLink() → Promise<bool>, composeImage() → canvas, download() → Promise}

import { h, legendSpec, tx, sourceTitle, sourceIds } from './util.js';

export const IMG_W = 1600, IMG_H = 900, CAPTION_H = 136;
const MAP_H = IMG_H - CAPTION_H;
const CREDIT = 'Data: Itiner-e (CC BY), AWMC, DARE, Hanson, HYDE, ETOPO, ORBIS, Pleiades';
const TITLE_FONT = 'Cinzel, "Cormorant Garamond", "Palatino Linotype", Palatino, Georgia, serif';
const SERIF = '"Cormorant Garamond", "Palatino Linotype", Palatino, Georgia, serif';
const SANS = 'Inter, -apple-system, "Segoe UI", system-ui, sans-serif';

const SHARE_SVG = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="2.3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="15" cy="4.8" r="2.3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="15" cy="15.2" r="2.3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 8.9l6-3M7 11.1l6 3" stroke="currentColor" stroke-width="1.6"/></svg>';
const LINK_SVG = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8.5 11.5a3 3 0 0 0 4.2 0l3-3a3 3 0 0 0-4.2-4.2l-1 1M11.5 8.5a3 3 0 0 0-4.2 0l-3 3a3 3 0 0 0 4.2 4.2l1-1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const IMG_SVG = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="4" width="15" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4.5 14l4-4.5 3 3 2-2 2.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="13.5" cy="7.5" r="1.3" fill="currentColor"/></svg>';

/** Clipboard, then the legacy execCommand path; false if both fail (the caller shows a selectable field). */
async function copyText(text) {
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; } } catch { /* legacy path */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.append(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}

/** Printed address: the page's host + path, or "romaciv" on a local server. */
function siteLabel() {
  try {
    const { hostname, host, pathname, protocol } = location;
    if (!/^https?:$/.test(protocol) || !hostname || /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(hostname) || /\.(localhost|test|local)$/.test(hostname)) return 'ROMACIV';
    return (host.replace(/^www\./, '') + pathname.replace(/\/index\.html?$/, '/').replace(/\/$/, '')).slice(0, 60);
  } catch { return 'ROMACIV'; }
}
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const spaced = (ctx, px) => { if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`; };
function fit(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text; while (t.length > 3 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

export function init(RC) {
  const map = RC.map, D = RC.data;

  /* ---------- what is on screen ---------- */
  function selection() {
    const st = RC.state;
    if (st.city && st.panel === 'city') { const c = D.cityById.get(st.city); if (c) return { kind: 'City', name: c.name_la || c.name, sub: c.name_la && c.name !== c.name_la ? c.name : c.province || '' }; }
    if (st.province) { const o = RC.province?.stats?.(st.province); if (o) return { kind: 'Province', name: o.display, sub: `${o.nCities} cities in 117` }; }
    const t = RC.tours?.active?.(); if (t) return { kind: 'Tour', name: t.title || t.id, sub: `stop ${t.n + 1}` };
    if (st.hex?.id) return { kind: 'Place', name: `Hex ${st.hex.id}`, sub: '' };
    return null;
  }
  /** Map pixels of the visible view, rendered at the current zoom (map.snapshot re-renders synchronously). */
  function renderMap() {
    const v = map.viewInfo(), c = map.centerLonLat();
    const panelW = side => { const el = document.getElementById(`panel-${side}`); return el && !el.hidden && innerWidth > 720 ? el.offsetWidth : 0; };
    const vw = Math.max(200, v.width - panelW('left') - panelW('right'));
    const A = IMG_W / MAP_H;
    // the picture must contain the whole visible area: widen it to the picture's aspect, and if that is wider
    // (or taller) than the canvas, zoom the render out instead of cropping what the user sees
    let w = Math.max(vw, v.height * A), hh = w / A, hexPx = c.hexPx;
    const s = Math.min(1, v.width / w, v.height / hh);
    if (s < 1) { hexPx *= s; w *= s; hh *= s; }
    return map.snapshot(c.lon, c.lat, hexPx, Math.floor(w), Math.floor(hh), 6);
  }

  /* ---------- emblem: laurel wreath around SPQR ---------- */
  function emblem(ctx, x, y, R) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, R + 3, 0, Math.PI * 2); ctx.fillStyle = '#140a10'; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, R + 1.5, 0, Math.PI * 2); ctx.fillStyle = '#c9974a'; ctx.fill();
    const g = ctx.createRadialGradient(x - R * 0.3, y - R * 0.3, R * 0.1, x, y, R);
    g.addColorStop(0, '#8a2c62'); g.addColorStop(1, '#4a1236');
    ctx.beginPath(); ctx.arc(x, y, R - 1, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
    // two laurel branches: leaves along each side of the lower arc
    ctx.fillStyle = '#e2c27a';
    for (const side of [-1, 1]) {
      for (let k = 0; k < 7; k++) {
        const a = Math.PI / 2 + side * (0.35 + k * 0.33), rr = R * 0.74;
        const lx = x + Math.cos(a) * rr, ly = y + Math.sin(a) * rr;
        ctx.save(); ctx.translate(lx, ly); ctx.rotate(a + side * 0.9);
        ctx.beginPath(); ctx.ellipse(0, 0, R * 0.16, R * 0.065, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
    ctx.fillStyle = '#f6e7c1'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(R * 0.42)}px ${TITLE_FONT}`; spaced(ctx, 1);
    ctx.fillText('SPQR', x + 0.5, y + 1); spaced(ctx, 0);
    ctx.restore();
  }

  /** Lens legend: gradient ramp with first / last labels, or up to 6 swatches. */
  function legend(ctx, L, x, y, w) {
    let spec = null; try { spec = legendSpec(L, D.hexes.dicts); } catch { spec = null; }
    ctx.textBaseline = 'alphabetic';
    if (spec?.type === 'sequential') {
      const cols = L.color_scale?.colors || [], rh = 12, g = ctx.createLinearGradient(x, 0, x + w, 0);
      cols.forEach((c, i) => g.addColorStop(i / Math.max(1, cols.length - 1), c));
      ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(x - 1, y - 1, w + 2, rh + 2);
      ctx.fillStyle = g; ctx.fillRect(x, y, w, rh);
      const t0 = spec.ticks[0], t1 = spec.ticks[spec.ticks.length - 1];
      ctx.font = `13px ${SANS}`; ctx.fillStyle = '#dccfae';
      ctx.textAlign = 'left'; ctx.fillText(`${/^[≤≥]/.test(t0.label) ? '' : '≤ '}${t0.label}`, x, y + rh + 17);
      ctx.textAlign = 'right'; ctx.fillText(`≥ ${t1.label.replace(/^[≤≥]\s*/, '')}${L.unit ? ` ${L.unit}` : ''}`, x + w, y + rh + 17);
      ctx.textAlign = 'left';
    } else if (spec?.items?.length) {
      const items = spec.items.slice(0, 6); let cx = x;
      ctx.font = `12.5px ${SANS}`;
      for (const it of items) {
        const label = fit(ctx, String(it.label).replace(/^\S+ — /, ''), 92);
        ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(cx - 1, y - 1, 14, 14);
        ctx.fillStyle = it.color; ctx.fillRect(cx, y, 12, 12);
        ctx.fillStyle = '#dccfae'; ctx.fillText(label, cx + 17, y + 11);
        cx += 17 + ctx.measureText(label).width + 14; if (cx > x + w) break;
      }
    }
  }

  /** The 1600×900 picture: map + caption strip. */
  function composeImage() {
    const cv = document.createElement('canvas'); cv.width = IMG_W; cv.height = IMG_H;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#0e2436'; ctx.fillRect(0, 0, IMG_W, MAP_H);
    let shot = null; try { shot = renderMap(); } catch (e) { console.warn('[share] map render failed', e); }
    if (shot) {
      ctx.imageSmoothingQuality = 'high';
      const s = Math.max(IMG_W / shot.width, MAP_H / shot.height), dw = shot.width * s, dh = shot.height * s;
      ctx.drawImage(shot, (IMG_W - dw) / 2, (MAP_H - dh) / 2, dw, dh);
    }
    // soft vignette so the cartouche and the frame read on any map
    const vg = ctx.createRadialGradient(IMG_W / 2, MAP_H / 2, MAP_H * 0.45, IMG_W / 2, MAP_H / 2, IMG_W * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(8,4,2,.38)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, IMG_W, MAP_H);

    // caption strip
    const y0 = MAP_H, cy = y0 + CAPTION_H / 2 + 4;
    const g = ctx.createLinearGradient(0, y0, 0, IMG_H);
    g.addColorStop(0, '#3a1430'); g.addColorStop(1, '#170910');
    ctx.fillStyle = g; ctx.fillRect(0, y0, IMG_W, CAPTION_H);
    ctx.fillStyle = '#c9974a'; ctx.fillRect(0, y0, IMG_W, 3);
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, y0 + 3, IMG_W, 1);
    ctx.fillStyle = 'rgba(236,200,130,.28)'; ctx.fillRect(0, y0 + 8, IMG_W, 1);
    // meander band along the bottom (Greek key, drawn)
    ctx.strokeStyle = 'rgba(201,151,74,.35)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let x = 8; x < IMG_W - 16; x += 16) { const yb = IMG_H - 7; ctx.moveTo(x, yb); ctx.lineTo(x, yb - 6); ctx.lineTo(x + 10, yb - 6); ctx.lineTo(x + 10, yb - 2); ctx.lineTo(x + 5, yb - 2); ctx.moveTo(x, yb); ctx.lineTo(x + 16, yb); }
    ctx.stroke();

    emblem(ctx, 70, cy - 4, 40);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f0d695'; ctx.font = `700 36px ${TITLE_FONT}`; spaced(ctx, 5);
    ctx.fillText('IMPERIUM ROMANUM · AD 117', 128, cy - 2); spaced(ctx, 0);
    ctx.fillStyle = '#c9b48c'; ctx.font = `italic 500 20px ${SERIF}`;
    ctx.fillText('The Roman Empire at its greatest extent, mapped from sourced data', 130, cy + 26);

    // lens + legend
    const mx = 836, L = RC.state.lens ? D.lensByKey.get(RC.state.lens) : null;
    ctx.fillStyle = '#f0d695'; ctx.font = `600 19px ${TITLE_FONT}`; spaced(ctx, 1.6);
    ctx.fillText(fit(ctx, L ? `${tx(L, 'name').toUpperCase()} LENS` : 'TERRAIN', 300), mx, cy - 22); spaced(ctx, 0);
    if (L) {
      legend(ctx, L, mx, cy - 8, 270);
      ctx.font = `600 11px ${SANS}`; ctx.fillStyle = { attested: '#8fd18a', inferred: '#e7c26a', modeled: '#9fb8e8' }[L.status] || '#ccc';
      spaced(ctx, 1.2); ctx.fillText(`${String(L.status || '').toUpperCase()} DATA`, mx, cy + 42); spaced(ctx, 0);
    } else {
      ctx.font = `14px ${SANS}`; ctx.fillStyle = '#c9b48c';
      ctx.fillText('Terrain, relief, rivers, roads and provinces', mx, cy + 2);
    }

    // selection, credits, site
    const rx = IMG_W - 40; ctx.textAlign = 'right';
    const sel = selection();
    if (sel) {
      ctx.font = `600 12px ${SANS}`; ctx.fillStyle = '#b9a47c'; spaced(ctx, 2);
      ctx.fillText(sel.kind.toUpperCase(), rx, cy - 36); spaced(ctx, 0);
      ctx.font = `600 24px ${TITLE_FONT}`; ctx.fillStyle = '#f6e7c1';
      ctx.fillText(fit(ctx, sel.name, rx - (mx + 300)), rx, cy - 12);
    }
    const lensSrc = L ? sourceIds(L.sources).slice(0, 3).map(id => sourceTitle(id).split(/ [—(:]/)[0]).join(', ') : '';
    const cw = rx - (mx + 300); // right column: never runs into the legend
    ctx.font = `12.5px ${SANS}`; ctx.fillStyle = '#b9a47c';
    ctx.fillText(fit(ctx, lensSrc ? `Lens: ${lensSrc}` : CREDIT, cw), rx, cy + 12);
    if (lensSrc) ctx.fillText(fit(ctx, CREDIT, cw), rx, cy + 30);
    ctx.font = `700 15px ${TITLE_FONT}`; ctx.fillStyle = '#c9974a'; spaced(ctx, 1.5);
    ctx.fillText(siteLabel(), rx, cy + (lensSrc ? 50 : 34)); spaced(ctx, 0);
    ctx.textAlign = 'left';

    // gold frame
    ctx.strokeStyle = 'rgba(201,151,74,.9)'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, IMG_W - 2, IMG_H - 2);
    ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1; ctx.strokeRect(4.5, 4.5, IMG_W - 9, IMG_H - 9);
    return cv;
  }
  function fileName() {
    const sel = selection();
    return ['imperium-117', RC.state.lens, sel && slug(sel.name)].filter(Boolean).join('-') + '.png';
  }
  async function download() {
    try { await document.fonts?.load?.(`700 36px ${TITLE_FONT}`); await document.fonts?.load?.(`italic 500 20px ${SERIF}`); } catch { /* fallback fonts */ }
    const cv = composeImage();
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    if (!blob) throw new Error('PNG encoding failed');
    const url = URL.createObjectURL(blob), a = h('a', { href: url, download: fileName() });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return fileName();
  }
  async function copyLink() {
    const link = RC.flushHash ? RC.flushHash() : location.href;
    const ok = await copyText(link);
    if (ok) { status.textContent = 'Link copied to the clipboard.'; RC.discovery?.toast?.('Link copied'); urlBox.hidden = true; }
    else { status.textContent = 'Copy this link:'; urlBox.value = link; urlBox.hidden = false; urlBox.focus(); urlBox.select(); }
    if (!pop.hidden) position();
    return ok;
  }

  /* ---------- UI: topbar button + popover ---------- */
  // v7 top bar (usaciv layout): the button sits in the top bar, before help, like usaciv's Share button
  const btn = h('button.tbtn.share-btn', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'share-pop', 'aria-label': 'Share this view', title: 'Share this view: link or picture', html: SHARE_SVG + '<span>Share</span>' });
  const nav = document.querySelector('#topbar .topbar__nav');
  if (nav) nav.insertBefore(btn, nav.querySelector('.tbtn--help')); else document.querySelector('.map-controls')?.append(btn);
  const status = h('div.share-pop__status', { role: 'status', 'aria-live': 'polite' });
  const urlBox = h('input.input.share-pop__url', { type: 'text', readonly: '', hidden: true, 'aria-label': 'Link to this view' });
  const pop = h('div.share-pop#share-pop', { role: 'dialog', 'aria-label': 'Share this view', hidden: true },
    h('div.share-pop__title', 'Share this view'),
    h('button.share-pop__item', { type: 'button', 'data-act': 'copy', html: `${LINK_SVG}<span>Copy link<small>camera, lens and selection</small></span>` }),
    h('button.share-pop__item', { type: 'button', 'data-act': 'image', html: `${IMG_SVG}<span>Download image<small>1600 × 900 PNG with cartouche</small></span>` }),
    status, urlBox);
  document.body.append(pop);
  let restoreFocus = null;
  const position = () => {
    const r = btn.getBoundingClientRect(), w = pop.offsetWidth || 276, ph = pop.offsetHeight || 150;
    if (r.top > innerHeight / 2) { // map controls (bottom right): open to the left, bottom-aligned with the button
      pop.style.left = `${Math.max(8, r.left - w - 10)}px`;
      pop.style.top = `${Math.max(8, Math.min(innerHeight - ph - 8, r.bottom - ph))}px`;
    } else {
      pop.style.top = `${r.bottom + 8}px`;
      pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w))}px`;
    }
  };
  function open() {
    restoreFocus = document.activeElement;
    status.textContent = ''; urlBox.hidden = true;
    pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); btn.setAttribute('aria-pressed', 'true');
    position(); pop.querySelector('.share-pop__item')?.focus();
  }
  function close(refocus = true) {
    if (pop.hidden) return;
    pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-pressed', 'false');
    if (refocus && restoreFocus && document.contains(restoreFocus)) restoreFocus.focus?.();
  }
  btn.addEventListener('click', () => (pop.hidden ? open() : close()));
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) close(false); });
  addEventListener('resize', () => { if (!pop.hidden) position(); });
  pop.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'copy') copyLink();
    else {
      b.disabled = true; status.textContent = 'Rendering the picture…';
      await new Promise(r => setTimeout(r, 30)); // let the status paint before the synchronous render
      try { const name = await download(); status.textContent = `Saved ${name}`; }
      catch (err) { console.error(err); status.textContent = `Could not create the image: ${err.message || err}`; }
      finally { b.disabled = false; position(); }
    }
  });

  RC.share = { open, close, isOpen: () => !pop.hidden, copyLink, composeImage, download, fileName };
}
