// ROMACIV — feature package "milestones": dated milestones (LIRE v3.0, not_after <= 117) snapped to the Itiner-e roads,
// Trajan's road works (Via Traiana 109, Via Nova Traiana 111–114, Iron Gates road 100) and walled cities in 117
// (wall rings in three states + city gates). Data: data/feat/milestones.json (pipeline/build_feat_milestones.py).
// Layers (RC.map.addLayer): fm-roadworks z 49 (above the tiles' roads, below POIs 50), fm-walls z 46.5 (above towns 45,
// below cityfocus 47), fm-milestones z 52 (above POIs 50 / rs-pois 51, below wonders 55). See data/feat/milestones.API.md.

import { project } from './map.js';

export const FEAT = [
  { key: 'milestones', label: 'Milestones to AD 117', group: 'Roman world', def: true,
    tip: 'Latin milestones dated no later than AD 117 (LIRE v3.0), placed on the nearest road. Gold: Trajanic (98–117). Grouped by hex when zoomed out.' },
  { key: 'milestones_trajanic_roads', label: 'Trajanic road works', group: 'Roman world', def: false,
    tip: 'Roads built or finished under Trajan: Via Traiana (109), Via Nova Traiana (111–114), the Iron Gates road (100), and other Itiner-e segments dated to his reign.' },
  { key: 'city_walls', label: 'Walled cities in 117', group: 'Roman world', def: false,
    tip: 'Wall rings around cities: solid = walls standing before 117, dashed = walls known but undated, dotted ghost = walls known only later. City gates from close zoom.' },
];

const GOLD = '#f2c14e', GOLD_D = '#7a5410', STONE = '#e6d8b8', STONE_D = '#4a3e2c', INK = 'rgba(20,12,6,.85)';
const WALL = { before: '#e2bb72', undated: '#f1e2bd', later: 'rgba(196,196,210,.75)' };
const STATE_LABEL = { before: 'Walled before 117', undated: 'Walls known, date unknown', later: 'Walls known only after 117' };
const GATE_LABEL = { before: 'Standing before 117', undated: 'Date unknown', later: 'Built after 117' };
const TAU = Math.PI * 2;

export function init(RC) {
  const U = RC.util || {};
  const esc = U.esc || (s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  const badge = (st, src) => (U.badgeHTML ? U.badgeHTML(st, { full: true, sources: src }) : `<span class="badge badge--${st}">${st}</span>`);
  const isOn = key => RC.features?.isOn?.(key) ?? FEAT.find(f => f.key === key).def;
  const yr = y => (y === null || y === undefined ? '?' : y < 0 ? `${-y} BC` : `AD ${y}`);
  const range = (a, b) => (a === b ? yr(a) : a < 0 && b < 0 ? `${-a}–${-b} BC` : a >= 0 ? `AD ${a}–${b}` : `${yr(a)} – ${yr(b)}`);
  injectCSS();

  const S = { j: null, ms: [], hexAgg: null, works: [], walls: [], wallById: new Map(), gates: [], gatesByCity: new Map() };
  RC.feat_milestones = {
    data: () => S.j,
    cityInfo, hexInfo,
    /** milestones near a city (≤ km) → array of milestone records */
    milestonesNear(cityId, km = 15) {
      const c = RC.data.cities?.cities?.find(x => x.id === cityId); if (!c) return [];
      const w = project(c.lon, c.lat), r2 = (km * 1000) ** 2;
      return S.ms.filter(m => (m.fw[0] - w[0]) ** 2 + (m.fw[1] - w[1]) ** 2 <= r2);
    },
  };

  const url = 'data/feat/milestones.json';
  (RC.fetchJSON ? RC.fetchJSON(url) : fetch(url).then(r => r.json())).then(j => { prep(j); RC.map?.render?.(); })
    .catch(e => console.warn('[feat_milestones] data not loaded', e));

  const rerender = () => RC.map?.render?.();
  RC.on?.('features:change', rerender);
  RC.on?.('feature:toggle', rerender);

  function prep(j) {
    S.j = j;
    const M = j.milestones, st = j.status_dict;
    for (let i = 0; i < M.id.length; i++) {
      const snapped = M.slon[i] !== null;
      S.ms.push({ i, id: M.id[i], w: project(snapped ? M.slon[i] : M.lon[i], snapped ? M.slat[i] : M.lat[i]), fw: project(M.lon[i], M.lat[i]),
        snapped, dkm: M.dkm[i], road: M.road[i], nb: M.nb[i], na: M.na[i], traj: !!M.traj[i], status: st[M.st[i]],
        place: M.place[i], prov: M.prov[i], text: M.text[i], ref: M.ref[i] });
    }
    // Trajanic first so they draw on top
    S.ms.sort((a, b) => a.traj - b.traj);
    for (const wk of j.roadworks) {
      const P = new Path2D(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const samples = [];
      for (const co of wk.lines) {
        let lx = null, ly = null, acc = 0;
        for (let k = 0; k < co.length; k += 2) {
          const [x, y] = project(co[k], co[k + 1]);
          if (k === 0) P.moveTo(x, y); else P.lineTo(x, y);
          x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
          if (lx !== null) acc += Math.hypot(x - lx, y - ly);
          if (k === 0 || acc > 12000) { samples.push([x, y]); acc = 0; }
          lx = x; ly = y;
        }
      }
      S.works.push({ wk, P, bb: [x0, y0, x1, y1], samples, named: wk.kind === 'via' });
    }
    S.works.sort((a, b) => a.named - b.named);
    for (const w of j.walls) { const o = { ...w, w: project(w.lon, w.lat) }; S.walls.push(o); S.wallById.set(w.city, o); }
    for (const g of j.gates) {
      const o = { ...g, w: project(g.lon, g.lat) }; S.gates.push(o);
      if (!S.gatesByCity.has(g.city)) S.gatesByCity.set(g.city, []);
      S.gatesByCity.get(g.city).push(o);
    }
  }

  /* ---------------------------------------------------------------- tooltips */
  function srcLabel(id) { return S.j?.sources?.[id]?.label || id; }
  function lic(id) { return S.j?.sources?.[id]?.licence || ''; }
  function msTip(m) {
    let s = `<div class="tt__card fm-tt"><div class="tt__title">${m.traj ? 'Trajanic milestone' : 'Milestone'}${m.place ? ` · ${esc(m.place)}` : ''}</div>`;
    s += `<div class="tt__sub">${esc(range(m.nb, m.na))}${m.prov ? ` · ${esc(m.prov)}` : ''}</div>`;
    if (m.text) s += `<div class="tt__row fm-tt__la">“${esc(m.text)}”</div>`;
    s += `<div class="tt__row">${badge(m.status, 'inscriptions')} <span class="tt__muted">dated ${esc(range(m.nb, m.na))}${m.traj ? ', overlaps Trajan’s reign (98–117)' : ''}</span></div>`;
    s += `<div class="tt__note">${m.snapped ? `Drawn on the nearest Itiner-e road (${m.dkm} km from the findspot; placement inferred).` : 'No Itiner-e road within 5 km: drawn at the findspot.'}</div>`;
    s += `<div class="tt__foot">${esc(srcLabel('inscriptions'))} · ${esc(m.ref || m.id)} · ${esc(lic('inscriptions'))}${m.snapped ? ` · road: ${esc(srcLabel('itinere_live'))}` : ''}</div>`;
    return s + '</div>';
  }
  function aggTip(g) {
    let s = `<div class="tt__card fm-tt"><div class="tt__title">${g.n} milestone${g.n > 1 ? 's' : ''} to AD 117</div>`;
    s += `<div class="tt__sub">${g.t ? `${g.t} Trajanic (98–117)` : 'none Trajanic'} · zoom in for each stone</div>`;
    const L = g.list.slice().sort((a, b) => b.traj - a.traj || a.nb - b.nb).slice(0, 5);
    for (const m of L) s += `<div class="tt__row">${m.traj ? '<b class="fm-gold">●</b>' : '○'} ${esc(m.place || '—')} <span class="tt__muted">${esc(range(m.nb, m.na))}</span></div>`;
    if (g.n > L.length) s += `<div class="tt__muted">+ ${g.n - L.length} more</div>`;
    s += `<div class="tt__row">${badge('attested', 'inscriptions')}</div><div class="tt__foot">${esc(srcLabel('inscriptions'))} · ${esc(lic('inscriptions'))}</div>`;
    return s + '</div>';
  }
  function workTip(o) {
    const w = o.wk;
    let s = `<div class="tt__card fm-tt"><div class="tt__title">${esc(w.name)}</div><div class="tt__sub">${esc(w.dates)} · ${w.km} km</div>`;
    if (w.names?.length) s += `<div class="tt__row tt__muted">${esc(w.names.slice(0, 4).join(' · '))}</div>`;
    s += `<div class="tt__row">${badge(w.status, w.src_date ? `${w.src_date};${w.src}` : w.src)} <span class="tt__muted">route geometry ${esc(w.status_geom)}</span></div>`;
    if (w.note) s += `<div class="tt__note">${esc(w.note)}</div>`;
    const cert = Object.entries(w.certainty || {}).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ');
    s += `<div class="tt__foot">${esc(srcLabel(w.src))} (${w.n_seg} segments${cert ? `: ${esc(cert)}` : ''}) · ${esc(lic(w.src))}</div>`;
    return s + '</div>';
  }
  function evLine(e) {
    return `<div class="tt__row">${badge(e.status, e.src, e.ex ? 'Status for AD 117; the circuit itself is attested (date unknown).' : null)} ${e.st === 'later' ? '<span class="tt__chip tt__chip--unc">later</span> ' : ''}<b>${esc(e.name)}</b> <span class="tt__muted">${esc(e.note || '')}</span></div>`;
  }
  function wallTip(w) {
    let s = `<div class="tt__card fm-tt"><div class="tt__title">Walls of ${esc(w.name)}</div><div class="tt__sub">${esc(STATE_LABEL[w.state])}${w.y !== null && w.y !== undefined && w.state !== 'undated' ? ` · earliest dated evidence ${esc(yr(w.y))}` : ''}</div>`;
    for (const e of w.ev.slice(0, 4)) s += evLine(e);
    if (w.n_ev > 4) s += `<div class="tt__muted">+ ${w.n_ev - 4} more records</div>`;
    if (w.state === 'undated') s += `<div class="tt__note">Many circuits were built after 260; an undated wall may not have stood in 117.</div>`;
    const srcs = [...new Set(w.ev.map(e => e.src))];
    s += `<div class="tt__foot">${srcs.map(id => `${esc(srcLabel(id))} (${esc(lic(id))})`).join(' · ')}</div>`;
    return s + '</div>';
  }
  function gateTip(g) {
    let s = `<div class="tt__card fm-tt"><div class="tt__title">${esc(g.name)}</div><div class="tt__sub">City gate · ${esc(GATE_LABEL[g.st])}${g.y !== null && g.y !== undefined ? ` · ${esc(yr(g.y))}` : ''}</div>`;
    s += `<div class="tt__row">${badge(g.status, g.src)} <span class="tt__muted">${esc(g.note || '')}</span></div>`;
    s += `<div class="tt__foot">${esc(srcLabel(g.src))} · ${esc(lic(g.src))}</div>`;
    return s + '</div>';
  }

  /** HTML block for City View (null when no wall or gate record). */
  function cityInfo(cityId) {
    const w = S.wallById.get(cityId), G = S.gatesByCity.get(cityId) || [];
    if (!w && !G.length) return null;
    let s = `<div class="fm-city"><div class="fm-city__h">Walls in 117</div>`;
    if (w) {
      s += `<div class="fm-city__state fm-city__state--${w.state}">${esc(STATE_LABEL[w.state])}${w.y !== null && w.y !== undefined && w.state !== 'undated' ? ` (${esc(yr(w.y))})` : ''}</div>`;
      for (const e of w.ev.slice(0, 6)) s += evLine(e);
    }
    if (G.length) s += `<div class="fm-city__g">Gates: ${G.map(g => `${esc(g.name)} <span class="tt__muted">(${esc(g.st === 'before' ? yr(g.y) : g.st === 'later' ? `later, ${yr(g.y)}` : 'date unknown')})</span>`).join(' · ')}</div>`;
    return s + '</div>';
  }
  /** HTML summary of milestones in a hex (index in hexes.json), or null. */
  function hexInfo(hx) {
    const g = S.hexAgg?.get(hx); return g ? aggTip(g) : null;
  }

  /* ---------------------------------------------------------------- drawing */
  function stone(c, x, y, s, traj) {
    // a small cylinder: body + rounded top
    const w = s, h = s * 1.7;
    c.beginPath(); c.moveTo(x - w / 2, y); c.lineTo(x - w / 2, y - h + w / 2); c.arc(x, y - h + w / 2, w / 2, Math.PI, 0); c.lineTo(x + w / 2, y); c.closePath();
    c.fillStyle = traj ? GOLD : STONE; c.fill();
    c.lineWidth = Math.max(1, s * 0.22); c.strokeStyle = traj ? GOLD_D : STONE_D; c.stroke();
    if (s >= 6) { c.beginPath(); c.moveTo(x - w * 0.3, y - h * 0.45); c.lineTo(x + w * 0.3, y - h * 0.45); c.lineWidth = 1; c.stroke(); }
  }
  const inView = (v, x, y, m = 24) => x > -m && y > -m && x < v.width + m && y < v.height + m;

  function drawMilestones(c, v) {
    if (!S.j || !isOn('milestones')) return;
    const hp = v.hexPx;
    if (hp < 12) {
      if (!S.hexAgg && v.hexAtWorld) {
        S.hexAgg = new Map();
        for (const m of S.ms) {
          const hx = v.hexAtWorld(m.w[0], m.w[1]); if (hx < 0) continue;
          let g = S.hexAgg.get(hx); if (!g) S.hexAgg.set(hx, g = { hx, n: 0, t: 0, list: [], x: 0, y: 0 });
          g.n++; g.t += m.traj; g.list.push(m);
        }
        for (const g of S.hexAgg.values()) { const w = v.hexWorld(g.hx); g.wx = w[0]; g.wy = w[1]; }
      }
      if (!S.hexAgg) return;
      const s = Math.max(2.6, Math.min(5, hp * 0.55));
      // v8 polish (perf): one path per colour (Trajanic gold / stone) instead of one fill + stroke per hex
      const P = [new Path2D(), new Path2D()];
      for (const g of S.hexAgg.values()) {
        const [x, y] = v.toScreen(g.wx, g.wy); if (!inView(v, x, y)) continue;
        const sz = s * (g.n >= 6 ? 1.35 : g.n >= 2 ? 1.15 : 1), yy = y + sz * 0.8, h = sz * 1.7, p = P[g.t > 0 ? 1 : 0];
        p.moveTo(x - sz / 2, yy); p.lineTo(x - sz / 2, yy - h + sz / 2); p.arc(x, yy - h + sz / 2, sz / 2, Math.PI, 0); p.lineTo(x + sz / 2, yy); p.closePath();
        v.addHit({ x, y, r: Math.max(6, sz * 1.6), kind: 'milestone', id: `ms-hex-${g.hx}`, obj: g, tip: () => aggTip(g) });
      }
      c.lineWidth = Math.max(1, s * 0.22);
      for (const t of [0, 1]) { c.fillStyle = t ? GOLD : STONE; c.fill(P[t]); c.strokeStyle = t ? GOLD_D : STONE_D; c.stroke(P[t]); }
      return;
    }
    const s = Math.max(4, Math.min(9, hp * 0.16));
    for (const m of S.ms) {
      const [x, y] = v.toScreen(m.w[0], m.w[1]); if (!inView(v, x, y)) continue;
      if (hp >= 30 && m.snapped && m.dkm > 0.3) {
        const [fx, fy] = v.toScreen(m.fw[0], m.fw[1]);
        c.setLineDash([2, 3]); c.beginPath(); c.moveTo(fx, fy); c.lineTo(x, y); c.lineWidth = 1; c.strokeStyle = 'rgba(241,226,189,.55)'; c.stroke(); c.setLineDash([]);
        c.beginPath(); c.arc(fx, fy, 1.6, 0, TAU); c.fillStyle = 'rgba(241,226,189,.7)'; c.fill();
      }
      if (m.traj) { c.beginPath(); c.arc(x, y - s * 0.6, s * 1.25, 0, TAU); c.fillStyle = 'rgba(242,193,78,.22)'; c.fill(); }
      stone(c, x, y + s * 0.2, s, m.traj);
      v.addHit({ x, y: y - s * 0.5, r: Math.max(7, s * 1.3), kind: 'milestone', id: m.id, obj: m, tip: () => msTip(m) });
    }
  }

  function drawRoadworks(c, v) {
    if (!S.j || !isOn('milestones_trajanic_roads')) return;
    const k = v.k, dpr = v.dpr || 1, hp = v.hexPx;
    const hw = v.width / 2 / k, hh = v.height / 2 / k;
    const vx0 = v.cx - hw, vx1 = v.cx + hw, vy0 = v.cy - hh, vy1 = v.cy + hh;
    const lw = Math.max(1.6, Math.min(5, hp * 0.35));
    c.save();
    c.setTransform(dpr * k, 0, 0, -dpr * k, dpr * (v.width / 2 - v.cx * k), dpr * (v.height / 2 + v.cy * k));
    c.lineCap = 'round'; c.lineJoin = 'round';
    const vis = [];
    for (const o of S.works) {
      const b = o.bb; if (b[2] < vx0 || b[0] > vx1 || b[3] < vy0 || b[1] > vy1) continue;
      vis.push(o);
      const L = o.named ? lw : lw * 0.7;
      c.lineWidth = (L + 2.4) / k; c.strokeStyle = 'rgba(30,14,4,.7)'; c.stroke(o.P);
      c.lineWidth = L / k; c.strokeStyle = o.named ? GOLD : 'rgba(226,187,114,.85)';
      if (!o.named) c.setLineDash([6 / k, 4 / k]);
      c.stroke(o.P); c.setLineDash([]);
    }
    c.restore();
    for (const o of vis) for (const p of o.samples) {
      const [x, y] = v.toScreen(p[0], p[1]); if (!inView(v, x, y, 0)) continue;
      v.addHit({ x, y, r: Math.max(6, lw * 2), kind: 'roadwork', id: o.wk.id, obj: o.wk, tip: () => workTip(o) });
    }
    // labels of the three named works from region zoom
    if (hp >= 6) {
      c.font = `700 ${hp >= 30 ? 12 : 10.5}px Cinzel, Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const o of vis) {
        if (!o.named) continue;
        const p = o.samples[Math.floor(o.samples.length / 2)]; if (!p) continue;
        const [x, y] = v.toScreen(p[0], p[1]); const t = `${o.wk.name.replace(/ \(.*\)/, '')} · ${o.wk.y}`;
        const w = c.measureText(t).width, bx = { x: x - w / 2 - 3, y: y - 18, w: w + 6, h: 14 };
        if (!inView(v, x, y, 0) || v.collides?.(bx)) continue; v.reserve?.(bx);
        c.lineWidth = 3; c.strokeStyle = INK; c.strokeText(t, x, y - 11); c.fillStyle = GOLD; c.fillText(t, x, y - 11);
      }
    }
  }

  function drawWalls(c, v) {
    if (!S.j || !isOn('city_walls')) return;
    const hp = v.hexPx;
    if (hp < 4.5) return;
    for (const w of S.walls) {
      if (w.state === 'later' && hp < 10) continue;
      if (w.state === 'undated' && hp < 10) continue;
      c.globalAlpha = w.state === 'undated' ? 0.6 : 1;
      let p = v.cityPoint?.(w.city) || v.toScreen(w.w[0], w.w[1]);
      const [x, y] = p; if (!inView(v, x, y, 60)) continue;
      const td = hp >= 20 ? v.townDrawn?.(w.city) : null;
      const r = td ? Math.max(td.r * 1.05, 8) : Math.max(4, Math.min(16, hp * 0.32));
      const ry = td?.ground ? Math.max(r * 0.55, (td.ground.ryTop + td.ground.ryBottom) / 2 * 1.08) : r;
      const rx = td?.ground ? Math.max(r, td.ground.rx * 1.08) : r;
      c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU);
      c.lineWidth = w.state === 'before' ? 4 : 3; c.strokeStyle = w.state === 'later' ? 'rgba(20,20,30,.35)' : INK; c.stroke();
      if (w.state === 'undated') c.setLineDash([4, 3]);
      else if (w.state === 'later') c.setLineDash([1.5, 3]);
      c.lineWidth = w.state === 'before' ? 2.2 : 1.4; c.strokeStyle = WALL[w.state]; c.stroke(); c.setLineDash([]);
      c.globalAlpha = 1;
      if (w.state === 'before' && hp >= 14) { // towers on the circuit
        const n = Math.max(6, Math.min(14, Math.round(rx / 4)));
        c.fillStyle = WALL.before;
        for (let k = 0; k < n; k++) { const a = (k / n) * TAU; const tx = x + Math.cos(a) * rx, ty = y + Math.sin(a) * ry; c.fillRect(tx - 1.6, ty - 1.6, 3.2, 3.2); c.strokeStyle = INK; c.lineWidth = 0.8; c.strokeRect(tx - 1.6, ty - 1.6, 3.2, 3.2); }
      }
      if (w.state === 'later' && hp >= 30) {
        c.font = 'italic 600 10px "Cormorant Garamond", Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'top';
        c.fillStyle = 'rgba(210,210,222,.85)'; c.fillText('walls later', x, y + ry + 2);
      }
      // hit on the ring's south edge (the town itself keeps the centre)
      v.addHit({ x, y: y + ry, r: Math.max(6, Math.min(12, rx * 0.4)), kind: 'wall', id: `wall-${w.city}`, obj: w, tip: () => wallTip(w) });
    }
    if (hp < 30) return;
    for (const g of S.gates) {
      const [x, y] = v.toScreen(g.w[0], g.w[1]); if (!inView(v, x, y)) continue;
      const s = Math.min(9, hp * 0.12);
      c.globalAlpha = g.st === 'later' ? 0.55 : 1;
      c.fillStyle = g.st === 'later' ? '#b9b9c6' : g.st === 'before' ? WALL.before : WALL.undated;
      c.strokeStyle = INK; c.lineWidth = 1;
      // two towers and an arch
      c.fillRect(x - s, y - s * 1.3, s * 0.6, s * 1.3); c.strokeRect(x - s, y - s * 1.3, s * 0.6, s * 1.3);
      c.fillRect(x + s * 0.4, y - s * 1.3, s * 0.6, s * 1.3); c.strokeRect(x + s * 0.4, y - s * 1.3, s * 0.6, s * 1.3);
      c.beginPath(); c.moveTo(x - s * 0.4, y); c.lineTo(x - s * 0.4, y - s * 0.7); c.arc(x, y - s * 0.7, s * 0.4, Math.PI, 0); c.lineTo(x + s * 0.4, y);
      c.stroke();
      c.globalAlpha = 1;
      v.addHit({ x, y: y - s * 0.6, r: Math.max(7, s * 1.2), kind: 'gate', id: `gate-${g.ref}`, obj: g, tip: () => gateTip(g) });
    }
  }

  const map = RC.map;
  if (!map?.addLayer) { console.warn('[feat_milestones] map without addLayer'); return; }
  // per-layer draw time (ms), last 120 frames: RC.feat_milestones.perf()
  const PT = { walls: [], roadworks: [], milestones: [] };
  const timed = (k, fn) => (c, v) => { const t0 = performance.now(); try { fn(c, v); } finally { const a = PT[k]; a.push(performance.now() - t0); if (a.length > 120) a.shift(); } };
  RC.feat_milestones.perf = () => Object.fromEntries(Object.entries(PT).map(([k, a]) => { const s = a.slice().sort((x, y) => x - y); return [k, { n: s.length, p50: +(s[s.length >> 1] || 0).toFixed(3), p90: +(s[Math.floor(s.length * 0.9)] || 0).toFixed(3) }]; }));
  map.addLayer({ id: 'fm-walls', z: 46.5, draw: timed('walls', drawWalls) });
  map.addLayer({ id: 'fm-roadworks', z: 49, draw: timed('roadworks', drawRoadworks) });
  map.addLayer({ id: 'fm-milestones', z: 52, draw: timed('milestones', drawMilestones) });

  function injectCSS() {
    if (document.getElementById('feat-milestones-css')) return;
    const st = document.createElement('style'); st.id = 'feat-milestones-css';
    st.textContent = `
.fm-tt__la { font-style: italic; font-family: "Cormorant Garamond", Georgia, serif; font-size: 13px; color: var(--parchment, #f1e2bd); }
.fm-gold { color: ${GOLD}; }
.fm-city { margin: 6px 0; }
.fm-city__h { font: 700 12px/1.2 Cinzel, Georgia, serif; letter-spacing: .08em; color: var(--bronze-2, #e2bb72); text-transform: uppercase; margin-bottom: 3px; }
.fm-city__state { font-weight: 600; margin-bottom: 2px; }
.fm-city__state--before { color: ${WALL.before}; }
.fm-city__state--later { color: #b9b9c6; font-style: italic; }
.fm-city__g { margin-top: 3px; font-size: 12px; }`;
    document.head.append(st);
  }
}
