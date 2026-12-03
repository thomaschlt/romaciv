// ROMACIV — the map reacts to the selected city (map.addLayer, z 47: above the tiles and towns, below icons/banners).
//  - everything outside the city's urban area (metro.json, modeled) is dimmed;
//  - district tokens (cities/<id>.json districts, rule-based) on the hex that carries the evidence; ring = placement
//    status (solid: located evidence; dashed: brought into the area / schematic), as in the City View;
//  - the city's seals (highlights.json) ring the centre: gold = unread, hollow = read; they pulse for 2.5 s after the
//    selection; click = open the passage.
//  - v6: the city tile is centred on its hex (map.js); district tokens that would sit on the drawn owner hex move to a rim
//    slot at 0.72 R (6 slots, NB order E, SE, SW, W, NW, NE) so they never cover the tile; Rome's lit area = its 7-hex
//    flower + its metro rows; seals ring the drawing's anchor (hex centre / satellite slot).

import { DISTRICT } from './cityview.js';

const POS_LABEL = ['placed on located evidence', 'brought into the area (nearest area hex)', 'schematic position'];

export function init(RC) {
  const map = RC.map; if (!map) return;
  const D = RC.data;
  let sel = null;          // city id
  let detail = null;       // cities/<id>.json
  let t0 = 0, pulsing = false;
  const paths = new Map();
  const pathOf = id => { if (!paths.has(id)) paths.set(id, new Path2D(DISTRICT[id]?.path || 'M12 4a8 8 0 1 0 0.01 0z')); return paths.get(id); };

  RC.on('city:select', id => {
    sel = id || null; detail = null; t0 = performance.now(); pulsing = !!id;
    if (id) RC.loadCity(id).then(d => { if (sel === id) { detail = d; map.requestRender(); } }).catch(() => null);
    if (id) RC.discovery?.full?.().then(() => map.requestRender());
    map.requestRender();
  });

  function hexPoly(ctx, x, y, r) {
    for (let k = 0; k < 6; k++) { const a = Math.PI / 180 * (60 * k - 30); const px = x + r * Math.cos(a), py = y + r * Math.sin(a); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.closePath();
  }
  function citySeals(id) {
    const Dsc = RC.discovery; if (!Dsc?.total?.()) return [];
    return Dsc.seals().filter(s => s.kind === 'city' && s.key === id).sort((a, b) => b.score - a.score);
  }

  map.addLayer({
    id: 'cityfocus', z: 47,
    draw(ctx, view) {
      if (!sel) return;
      const c = D.cityById.get(sel); if (!c) return;
      const hp = view.hexPx;
      const info = RC.areaInfo?.(sel);
      const owner = map.townOwner?.(sel) || info?.owner || sel;
      let hexes = info?.hexes?.length ? info.hexes : (c.hx != null ? [c.hx] : []);
      const flower = owner === 'roma' ? map.townInfo?.('roma')?.rome?.hexes || [] : [];
      if (flower.length) hexes = [...new Set([...hexes, ...flower])];
      const ownTile = map.hexCity?.(owner) ? (view.townDrawn?.(owner)?.alpha ?? 0) >= 0.5 : false;
      const ownHx = map.hexCity?.(owner)?.hx ?? c.hx;
      const R = hp / Math.sqrt(3);
      // 1) dim outside the area
      const a = Math.max(0, Math.min(1, (hp - 6) / 18)) * 0.42;
      if (a > 0.01 && hexes.length) {
        ctx.save();
        ctx.beginPath(); ctx.rect(-10, -10, view.width + 20, view.height + 20);
        for (const i of hexes) { const [x, y] = view.hexCenter(i); hexPoly(ctx, x, y, R * 1.01); }
        ctx.fillStyle = `rgba(12, 8, 14, ${a})`; ctx.fill('evenodd');
        ctx.lineWidth = Math.max(1.2, Math.min(3, hp / 30)); ctx.strokeStyle = 'rgba(236, 208, 138, .75)';
        ctx.beginPath(); for (const i of hexes) { const [x, y] = view.hexCenter(i); hexPoly(ctx, x, y, R); } ctx.stroke();
        ctx.restore();
      }
      // 2) district tokens (from 14 px)
      if (hp >= 14 && info?.rows) {
        const s = Math.max(14, Math.min(30, hp * 0.16));
        for (const row of info.rows) {
          if (!row.dist.length) continue;
          const [cx, cy] = view.hexCenter(row.hx);
          const n = row.dist.length;
          // tokens on the drawn tile's hex (the owner hex, or any hex of Rome's model): rim slots at 0.72 R in NB order
          // (E, SE, SW, W, NW, NE; screen y points down), so the city drawing stays visible
          const onTile = ownTile && (row.hx === ownHx || flower.includes(row.hx));
          const NBA = [0, 60, 120, 180, 240, 300].map(a => a * Math.PI / 180);
          row.dist.forEach((d, k) => {
            const ang = -Math.PI / 2 + (k / n) * Math.PI * 2;
            const rr = n > 1 ? Math.min(R * 0.62, s * 0.9 + n * 1.5) : R * 0.55;
            const x = onTile ? cx + Math.cos(NBA[k % 6]) * R * 0.72 : cx + Math.cos(ang) * rr, y = onTile ? cy + Math.sin(NBA[k % 6]) * R * 0.72 : cy + R * 0.5 + Math.sin(ang) * rr * 0.6;
            const col = DISTRICT[d.key]?.color || '#888';
            ctx.save();
            ctx.beginPath(); ctx.arc(x, y, s / 2 + 2, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(14, 18, 24, .88)'; ctx.fill();
            ctx.lineWidth = 2; ctx.strokeStyle = col;
            if (d.pos !== 0) ctx.setLineDash([3, 2.5]);
            ctx.stroke(); ctx.setLineDash([]);
            ctx.translate(x - s / 2 * 0.78, y - s / 2 * 0.78); ctx.scale(s * 0.78 / 24, s * 0.78 / 24);
            ctx.fillStyle = col; ctx.fill(pathOf(d.key));
            ctx.restore();
            view.addHit({ x, y, r: s / 2 + 2, kind: 'district', id: `${sel}:${d.key}`,
              tip: () => `<div class="tt__title">${RC.util.esc(d.label)}</div><div class="tt__row">District of ${RC.util.esc(c.name)} — ${POS_LABEL[d.pos] || ''}</div><div class="tt__row">${RC.util.badgeHTML(d.pos === 0 ? 'attested' : 'modeled', { full: false })} rule-based district (rules.json → cities.districts); evidence in the City View</div>`,
              onClick: () => { RC.emit('district:hover', { city: sel, district: d.key }); document.querySelector('#panel-right .cv-tab[data-tab="districts"]')?.click(); } });
          });
        }
      }
      // 3) the city's seals
      const list = citySeals(sel);
      if (list.length && hp >= 8) {
        const [x0, y0] = view.cityPoint?.(sel) || view.lonLatToScreen(c.lon, c.lat);
        const shown = list.slice(0, 16);
        const rad = Math.max(26, Math.min(R * 0.95, 120));
        const el = (performance.now() - t0) / 1000;
        const pulse = pulsing && el < 2.6;
        shown.forEach((s, k) => {
          const ang = shown.length > 1 ? -Math.PI * 0.92 + (k / (shown.length - 1)) * Math.PI * 0.84 : -Math.PI / 2;
          const x = x0 + Math.cos(ang) * rad, y = y0 + Math.sin(ang) * rad;
          const isRead = RC.discovery.isRead(s.id);
          const r = 5.5;
          if (pulse) {
            const ph = (el * 1.6 + k * 0.08) % 1;
            ctx.beginPath(); ctx.arc(x, y, r + ph * 12, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(236, 189, 85, ${0.8 * (1 - ph)})`; ctx.lineWidth = 2; ctx.stroke();
          }
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = isRead ? 'rgba(20, 16, 10, .85)' : '#e6bd55'; ctx.fill();
          ctx.lineWidth = 1.4; ctx.strokeStyle = isRead ? '#e6bd55' : '#4f3a1b'; ctx.stroke();
          view.addHit({ x, y, r: r + 3, kind: 'seal', id: s.id,
            tip: () => { const e = RC.notes?.get(s.id); return `<div class="tt__title">${isRead ? 'Seal read' : 'Unread seal'} · ${RC.util.esc(s.author || '')}</div><div class="tt__row">${RC.util.esc(e?.note?.summary_en || s.cite || '')}</div><div class="tt__row muted">${RC.util.esc(e?.note?.cite || '')} — click to read</div>`; },
            onClick: () => RC.discovery.openSeal(s.id, { hexPx: Math.max(45, hp) }) });
        });
        if (list.length > shown.length) {
          ctx.font = '600 11px Inter, system-ui, sans-serif'; ctx.fillStyle = '#f1e2bd'; ctx.textAlign = 'center';
          ctx.fillText(`+${list.length - shown.length}`, x0, y0 - rad - 10);
        }
        if (pulse) view.requestRender(); else pulsing = false;
      }
    },
  });
}
