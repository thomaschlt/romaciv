// ROMACIV — Timeline module: bottom panel "timeline".
// Contract: web/js/API.md; data: web/data/timeline.json (README § timeline). Styles: css/lenses.css (prefix .tl-).
//
// SVG small multiples on a shared −200..400 axis (signed historical years, no year 0):
// emperors (Trajan highlighted), disasters (clickable dots → fly on the map), Büntgen 2011 climate
// (JJA temperature, AMJ precipitation), volcanism (eVolv2k + Sigl 2015), Greenland sulfur, lead (empty, note),
// counts per decade (shipwrecks, closed hoards, dated inscriptions), Christianization per century.
// Draggable vertical cursor (mouse, touch, keyboard) → RC.emit('timeline:year', year).
// The map stays frozen at 117: the timeline gives the context.

const SIZE_KEY = 'romaciv.timelineSize';

/** @param {any} RC global object (window.RC) */
export function init(RC) {
  const U = RC.util;
  const { h, mount, badge, badgeHTML, esc, fmtNum, fmtYear, sourceTitle, getSource, clamp } = U;

  let T = null;                    // timeline.json
  let model = null;                // prepared data
  let root = null;                 // panel root element
  let year = RC.state.year ?? 117; // cursor year
  let size = 'normal';             // 'min' | 'normal' | 'max'
  try { size = localStorage.getItem(SIZE_KEY) || 'normal'; } catch { /* storage unavailable */ }
  let ro = null;
  let plotW = 600;
  let pulseTimer = 0;

  /* ---------------------------------------------------------------- */
  /* Years: signed historical (no 0) ↔ astronomical                     */
  /* ---------------------------------------------------------------- */
  const astro = y => (y < 0 ? y + 1 : y);
  const hist = a => (a <= 0 ? a - 1 : a);
  let Y0 = -200, Y1 = 400;
  const nYears = () => astro(Y1) - astro(Y0) + 1;
  const yw = () => plotW / nYears();                       // width of one year (px)
  const xL = y => (astro(y) - astro(Y0)) * yw();           // left edge of year y
  const xC = y => xL(y) + yw() / 2;                        // center of year y
  const yearAt = px => { const a = Math.floor(px / yw()) + astro(Y0); return clamp(hist(a), Y0, Y1); };
  const signed = (v, d = 2) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmtNum(Math.abs(v), d);
  const yShort = y => (y < 0 ? `${-y} BC` : String(y));

  /* ---------------------------------------------------------------- */
  /* Data preparation                                                  */
  /* ---------------------------------------------------------------- */
  const rows2obj = (cols, data) => (data || []).map(r => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
  /** Source ids known to sources.json (fallback when the file's id is not there). */
  const SOURCE_FALLBACK = { shipwrecks: ['oxrep_shipwrecks', 'darmc_shipwrecks'] };
  function srcIds(src) {
    const ids = U.sourceIds(src);
    const out = [];
    for (const id of ids) {
      if (getSource(id)) out.push(id);
      else if (SOURCE_FALLBACK[id]) out.push(...SOURCE_FALLBACK[id].filter(x => getSource(x)));
      else out.push(id);
    }
    return [...new Set(out)];
  }
  const srcLine = ids => ids.length ? `<div class="tl-tt__src">Source: ${ids.map(id => esc(sourceTitle(id))).join('; ')}</div>` : '';

  function movingAvg(arr, half = 5) {
    const out = new Array(arr.length).fill(null);
    for (let i = 0; i < arr.length; i++) {
      let s = 0, n = 0;
      for (let j = Math.max(0, i - half); j <= Math.min(arr.length - 1, i + half); j++) if (arr[j] !== null && arr[j] !== undefined) { s += arr[j]; n++; }
      out[i] = n ? s / n : null;
    }
    return out;
  }

  function prepare(T) {
    if (Array.isArray(T.window)) [Y0, Y1] = T.window;
    const cs = T.climate_series || {};
    const clim = {};
    for (const [k, s] of Object.entries(cs)) {
      const rows = rows2obj(s.cols || [], s.data).filter(r => r.year >= Y0 && r.year <= Y1);
      const byYear = new Map(rows.map(r => [r.year, r]));
      const ma = movingAvg(rows.map(r => r.value));
      rows.forEach((r, i) => { r.ma = ma[i]; });
      clim[k] = { ...s, rows, byYear, sources: srcIds(s.source) };
    }
    const dec = T.decades || {};
    const decades = {};
    for (const [k, s] of Object.entries(dec.series || {})) {
      const rows = rows2obj(s.cols || [], s.data).map(r => {
        const idx = (dec.decade_start || []).indexOf(r.decade_start);
        const end = hist(astro(r.decade_start) + 9);
        return { ...r, label: idx >= 0 ? `${fmtYear(r.decade_start)}–${fmtYear(end)}` : fmtYear(r.decade_start), end };
      });
      decades[k] = { ...s, rows, sources: srcIds(s.source) };
    }
    const dis = T.disasters || {};
    const disasters = rows2obj(dis.cols || [], dis.data).filter(d => d.year >= Y0 && d.year <= Y1)
      .map((d, i) => ({ ...d, idx: i, sources: srcIds(d.source) }));
    const em = T.emperors || {};
    const emperors = rows2obj(em.cols || [], em.data).filter(e => e.reign_end >= Y0 && e.reign_start <= Y1);
    // greedy lanes for overlapping reigns
    const laneEnd = [];
    const MAX_LANES = 6;
    for (const e of [...emperors].sort((a, b) => a.reign_start - b.reign_start || a.reign_end - b.reign_end)) {
      let l = laneEnd.findIndex(end => end < e.reign_start);
      if (l < 0) { l = laneEnd.length < MAX_LANES ? laneEnd.length : laneEnd.indexOf(Math.min(...laneEnd)); }
      laneEnd[l] = Math.max(laneEnd[l] ?? -Infinity, e.reign_end);
      e.lane = l;
    }
    const emperorSources = srcIds(em.source ? String(em.source).split(' ')[0] : 'wikidata_people');
    return { clim, decades, disasters, emperors, empLanes: Math.max(1, laneEnd.length), emperorSources, chr: T.christianization || null };
  }

  /* ---------------------------------------------------------------- */
  /* Row definitions                                                   */
  /* ---------------------------------------------------------------- */
  const DIS_KINDS = [
    { kind: 'earthquake', label: 'earthquake', color: '#d98b4a' },
    { kind: 'volcanic_eruption', label: 'eruption', color: '#e0503a' },
    { kind: 'tsunami', label: 'tsunami', color: '#4d93c8' },
    { kind: 'epidemic', label: 'epidemic', color: '#a77bd0' },
  ];
  const kindInfo = k => DIS_KINDS.find(d => d.kind === k) || { kind: k, label: k, color: '#999' };

  function cleanPlace(s) {
    if (!s) return null;
    return String(s).replace(/^Unidentife?d/i, 'unidentified').replace(/Taup\?/, 'Taupō');
  }

  function buildRows() {
    const M = model, rows = [];
    // --- Empereurs
    const laneH = 9;
    rows.push({
      id: 'emperors', label: 'Emperors', sub: 'reigns (Wikidata)', status: 'attested', sources: M.emperorSources,
      height: M.empLanes * laneH + 6,
      draw(W, H) {
        let s = '';
        for (const [i, e] of M.emperors.entries()) {
          const x0 = xL(Math.max(e.reign_start, Y0)), x1 = xL(Math.min(e.reign_end, Y1)) + yw();
          const w = Math.max(2, x1 - x0), y = 3 + e.lane * laneH;
          const cls = e.name === 'Trajan' ? 'tl-emp tl-emp--trajan' : e.reigning_in_117 ? 'tl-emp tl-emp--117' : `tl-emp tl-emp--${i % 2 ? 'b' : 'a'}`;
          s += `<rect class="${cls}" data-emp="${i}" x="${x0.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${laneH - 1.5}" rx="1.5"/>`;
          const label = e.name_en || e.name || e.name_fr;
          if (w > label.length * 5.4 + 6) s += `<text class="tl-emp__t${e.name === 'Trajan' ? ' tl-emp__t--trajan' : ''}" x="${(x0 + w / 2).toFixed(1)}" y="${y + laneH - 3.2}" text-anchor="middle">${esc(label)}</text>`;
        }
        return s;
      },
      tip(y) {
        const list = M.emperors.filter(e => e.reign_start <= y && e.reign_end >= y);
        if (!list.length) return `<div class="tl-tt__h">${esc(fmtYear(y))}</div><div class="tl-tt__muted">No Wikidata reign covers this year.</div>`;
        return `<div class="tl-tt__h">${esc(fmtYear(y))} — emperor${list.length > 1 ? 's' : ''}</div>` +
          list.map(e => `<div class="tl-tt__row"><b>${esc(e.name_en || e.name || e.name_fr)}</b> ${esc(fmtYear(e.reign_start, true))}–${esc(fmtYear(e.reign_end, true))}` +
            `${e.birth_place ? ` <span class="tl-tt__muted">· born in ${esc(e.birth_place)}</span>` : ''}${e.reigning_in_117 ? ' <span class="tl-tt__hl">reigning in 117</span>' : ''} ${badgeHTML(e.status || 'attested', { sources: M.emperorSources, full: false })}</div>`).join('') +
          `<div class="tl-tt__muted">Reigns as published by Wikidata (usurpers and co-emperors included). Click: move the cursor to the start of the reign.</div>` + srcLine(M.emperorSources);
      },
    });

    // --- Disasters
    const dlH = 9;
    rows.push({
      id: 'disasters', label: 'Disasters', sub: 'earthquakes, eruptions, tsunamis, epidemics',
      status: 'attested', sources: srcIds([...new Set(M.disasters.map(d => d.source))].join(';')),
      height: DIS_KINDS.length * dlH + 6,
      legend: DIS_KINDS,
      draw() {
        let s = '';
        DIS_KINDS.forEach((k, l) => { s += `<line class="tl-lane" x1="0" x2="${plotW}" y1="${3 + l * dlH + dlH / 2}" y2="${3 + l * dlH + dlH / 2}"/>`; });
        for (const d of M.disasters) {
          const l = Math.max(0, DIS_KINDS.findIndex(k => k.kind === d.kind));
          const cy = 3 + l * dlH + dlH / 2, ki = kindInfo(d.kind);
          const hasPos = d.lon !== null && d.lon !== undefined && d.lat !== null && d.lat !== undefined;
          if (d.end_year && d.end_year > d.year) {
            const x0 = xL(d.year), x1 = xL(Math.min(d.end_year, Y1)) + yw();
            s += `<rect class="tl-dis tl-dis--span${hasPos ? ' is-click' : ''}" data-dis="${d.idx}" x="${x0.toFixed(1)}" y="${cy - 3}" width="${(x1 - x0).toFixed(1)}" height="6" rx="3" fill="${ki.color}"/>`;
          } else {
            const mag = d.magnitude ?? (d.vei !== null && d.vei !== undefined ? d.vei + 2 : null);
            const r = mag ? clamp(2.2 + (mag - 5) * 0.7, 2.2, 4.4) : 2.6;
            s += `<circle class="tl-dis${hasPos ? ' is-click' : ' is-nopos'}" data-dis="${d.idx}" cx="${xC(d.year).toFixed(1)}" cy="${cy}" r="${r.toFixed(1)}" ${hasPos ? `fill="${ki.color}"` : `stroke="${ki.color}"`}/>`;
          }
        }
        return s;
      },
      tip(y, px, py, target) {
        let d = null;
        const di = target?.closest?.('[data-dis]')?.dataset.dis;
        if (di !== undefined) d = M.disasters[+di];
        if (!d) {
          const lane = clamp(Math.floor((py - 3) / dlH), 0, DIS_KINDS.length - 1);
          let best = 7;
          for (const e of M.disasters) {
            if (e.kind !== DIS_KINDS[lane].kind) continue;
            const ex = e.end_year && e.end_year > e.year ? (px >= xL(e.year) && px <= xL(e.end_year) + yw() ? 0 : Infinity) : Math.abs(xC(e.year) - px);
            if (ex < best) { best = ex; d = e; }
          }
        }
        if (!d) return null;
        const ki = kindInfo(d.kind);
        const hasPos = d.lon !== null && d.lon !== undefined;
        const facts = [];
        if (d.magnitude !== null && d.magnitude !== undefined) facts.push(`magnitude ${fmtNum(d.magnitude, 1)}`);
        if (d.vei !== null && d.vei !== undefined) facts.push(`VEI ${d.vei}`);
        if (d.deaths !== null && d.deaths !== undefined) facts.push(`deaths: ${typeof d.deaths === 'number' ? fmtNum(d.deaths, 0) : esc(d.deaths)}`);
        return `<div class="tl-tt__h"><i class="tl-dot" style="background:${ki.color}"></i>${esc(d.name)}</div>` +
          `<div class="tl-tt__row">${esc(d.kind_en || ki.label)} · ${esc(fmtYear(d.year))}${d.end_year && d.end_year !== d.year ? `–${esc(fmtYear(d.end_year))}` : ''} ${badgeHTML(d.status || 'attested', { sources: d.sources, full: false })}</div>` +
          (facts.length ? `<div class="tl-tt__row">${facts.join(' · ')}</div>` : '') +
          `<div class="tl-tt__muted">${hasPos ? 'Click: center the map on the place.' : 'No coordinates: cannot be located on the map.'}</div>` +
          srcLine(d.sources) + (d.source_ref ? `<div class="tl-tt__muted tl-tt__ref">${esc(String(d.source_ref).split(' ; ')[0])}</div>` : '');
      },
    });

    // --- Climate (Büntgen 2011)
    const climRow = (key, label, sub, fmtV, opts = {}) => {
      const S = M.clim[key];
      if (!S) return;
      const H0 = opts.height || 42;
      const lo = Math.min(...S.rows.map(r => r.lower ?? r.value)), hi = Math.max(...S.rows.map(r => r.upper ?? r.value));
      const mean = S.rows.reduce((a, r) => a + r.value, 0) / (S.rows.length || 1);
      const yv = (v, H) => 3 + (1 - (v - lo) / ((hi - lo) || 1)) * (H - 6);
      rows.push({
        id: key, label, sub, status: S.status, sources: S.sources, height: H0, note: S.note,
        draw(W, H) {
          if (!S.rows.length) return '';
          let band = '', top = [], bot = [];
          for (const r of S.rows) { top.push(`${xC(r.year).toFixed(1)},${yv(r.upper ?? r.value, H).toFixed(1)}`); bot.push(`${xC(r.year).toFixed(1)},${yv(r.lower ?? r.value, H).toFixed(1)}`); }
          band = `<polygon class="tl-band tl-band--${opts.tone}" points="${top.join(' ')} ${bot.reverse().join(' ')}"/>`;
          const ref = opts.zero ? 0 : mean;
          const line = S.rows.map((r, i) => `${i ? 'L' : 'M'}${xC(r.year).toFixed(1)},${yv(r.value, H).toFixed(1)}`).join('');
          const ma = S.rows.filter(r => r.ma !== null).map((r, i) => `${i ? 'L' : 'M'}${xC(r.year).toFixed(1)},${yv(r.ma, H).toFixed(1)}`).join('');
          return band + `<line class="tl-ref" x1="0" x2="${W}" y1="${yv(ref, H).toFixed(1)}" y2="${yv(ref, H).toFixed(1)}"/>` +
            `<path class="tl-line tl-line--${opts.tone}" d="${line}"/><path class="tl-ma tl-ma--${opts.tone}" d="${ma}"/>` +
            `<text class="tl-scale" x="${W - 2}" y="9" text-anchor="end">${esc(fmtV(hi))}</text><text class="tl-scale" x="${W - 2}" y="${H - 2}" text-anchor="end">${esc(fmtV(lo))}</text>`;
        },
        tip(y) {
          const r = S.byYear.get(y);
          if (!r) return `<div class="tl-tt__h">${esc(label)} — ${esc(fmtYear(y))}</div><div class="tl-tt__muted">No value.</div>`;
          return `<div class="tl-tt__h">${esc(label)} — ${esc(fmtYear(y))}</div>` +
            `<div class="tl-tt__row"><b>${esc(fmtV(r.value))}</b> ${badgeHTML(S.status, { sources: S.sources, full: false })}` +
            (r.lower !== undefined && r.lower !== null ? ` <span class="tl-tt__muted">(range ${esc(fmtV(r.lower))} to ${esc(fmtV(r.upper))})</span>` : '') + '</div>' +
            (r.ma !== null ? `<div class="tl-tt__row">11-year moving average: ${esc(fmtV(r.ma))}</div>` : '') +
            `<div class="tl-tt__muted">${esc(S.variable || '')} — ${esc(S.unit || '')}${opts.zero ? '' : `; dashes = mean 200 BC – AD 400 (${esc(fmtV(mean))})`}</div>` + srcLine(S.sources);
        },
      });
    };
    climRow('temp_jja_central_europe', 'Summer temperature', '°C, JJA anomaly · Central Europe', v => `${signed(v, 2)} °C`, { tone: 'temp', zero: true, height: 44 });
    climRow('precip_amj_central_europe', 'Spring precipitation', 'mm, AMJ · Central Europe', v => `${fmtNum(v, 0)} mm`, { tone: 'precip', height: 38 });

    // --- Volcanism: eVolv2k (VSSI) + Sigl 2015 (forcing)
    const ev = M.clim.volcanic_ssi_evolv2k, sg = M.clim.volcanic_forcing_sigl2015;
    if (ev || sg) {
      const evRows = ev?.rows || [];
      const sgRows = sg?.rows || [];
      const vmax = Math.max(1, ...evRows.map(r => r.value));
      rows.push({
        id: 'volcanism', label: 'Volcanism', sub: 'sulfur injected (Tg S, √) · eVolv2k / Sigl', status: ev?.status || sg?.status || 'modeled',
        sources: [...new Set([...(ev?.sources || []), ...(sg?.sources || [])])], height: 34,
        draw(W, H) {
          let s = `<line class="tl-ref" x1="0" x2="${W}" y1="${H - 2}" y2="${H - 2}"/>`;
          for (const r of evRows) {
            const x = xC(r.year).toFixed(1), y = (H - 2) - Math.sqrt(r.value / vmax) * (H - 8);
            s += `<line class="tl-spike" x1="${x}" x2="${x}" y1="${H - 2}" y2="${y.toFixed(1)}"/><circle class="tl-spike__c" cx="${x}" cy="${y.toFixed(1)}" r="1.8"/>`;
          }
          if (!evRows.length) for (const r of sgRows) { const x = xC(r.year).toFixed(1); s += `<line class="tl-spike" x1="${x}" x2="${x}" y1="${H - 2}" y2="${H / 2}"/>`; }
          s += `<text class="tl-scale" x="${W - 2}" y="9" text-anchor="end">max ${esc(fmtNum(vmax, 0))} Tg S</text>`;
          return s;
        },
        tip(y, px) {
          let best = null, bd = Math.max(6, yw() * 2);
          for (const r of evRows) { const d = Math.abs(xC(r.year) - px); if (d < bd) { bd = d; best = r; } }
          if (!best) for (const r of sgRows) { const d = Math.abs(xC(r.year) - px); if (d < bd) { bd = d; best = { year: r.year }; } }
          if (!best) return `<div class="tl-tt__h">Volcanism — ${esc(fmtYear(y))}</div><div class="tl-tt__muted">No eruption detected in the ice at this date.</div>${srcLine([...(ev?.sources || []), ...(sg?.sources || [])])}`;
          const s2 = sgRows.find(r => Math.abs(r.year - best.year) <= 1);
          const place = cleanPlace(best.location);
          return `<div class="tl-tt__h">Eruption — ${esc(fmtYear(best.year))}</div>` +
            (best.value !== undefined ? `<div class="tl-tt__row">Sulfur injection: <b>${esc(fmtNum(best.value, 2))} Tg S</b>${best.uncertainty !== null && best.uncertainty !== undefined ? ` ± ${esc(fmtNum(best.uncertainty, 2))}` : ''} ${badgeHTML(ev.status, { sources: ev.sources, full: false })}</div>` : '') +
            (place ? `<div class="tl-tt__row">Volcano: ${esc(place)}</div>` : (best.eruption_lat !== undefined && best.eruption_lat !== null ? `<div class="tl-tt__row tl-tt__muted">Unidentified volcano${best.eruption_lat === 0 ? ' (tropical)' : ` (latitude class ${best.eruption_lat}°)`}</div>` : '')) +
            (s2 ? `<div class="tl-tt__row">Global forcing: <b>${esc(signed(s2.value, 2))} W/m²</b>${s2.uncertainty ? ` ± ${esc(fmtNum(s2.uncertainty, 2))}` : ''} · ${esc(s2.eruption_source || '')} ${badgeHTML(sg.status, { sources: sg.sources, full: false })}</div>` : '') +
            `<div class="tl-tt__muted">Date = start of sulfate deposition in the ice; height ∝ √(sulfur).</div>` + srcLine([...(ev?.sources || []), ...(s2 ? sg.sources : [])]);
        },
      });
    }

    // --- Soufre groenlandais (Sigl 2015)
    const ns = M.clim.nss_sulfur_greenland_sigl2015;
    if (ns && ns.rows.length) {
      const hi = Math.max(...ns.rows.map(r => r.value)), lo = 0;
      const yv = (v, H) => (H - 2) - (v - lo) / (hi - lo) * (H - 6);
      rows.push({
        id: 'nss', label: 'Sulfur (Greenland)', sub: 'nssS, ng/g · NEEM cores', status: ns.status, sources: ns.sources, height: 28, note: ns.note,
        draw(W, H) {
          const d = ns.rows.map((r, i) => `${i ? 'L' : 'M'}${xC(r.year).toFixed(1)},${yv(r.value, H).toFixed(1)}`).join('');
          return `<path class="tl-area" d="${d}L${xC(ns.rows.at(-1).year).toFixed(1)},${H - 2}L${xC(ns.rows[0].year).toFixed(1)},${H - 2}Z"/><path class="tl-line tl-line--sulfur" d="${d}"/>` +
            `<text class="tl-scale" x="${W - 2}" y="9" text-anchor="end">${esc(fmtNum(hi, 0))} ng/g</text>`;
        },
        tip(y) {
          const r = ns.byYear.get(y);
          return `<div class="tl-tt__h">Non-sea-salt sulfur — ${esc(fmtYear(y))}</div>` +
            (r ? `<div class="tl-tt__row"><b>${esc(fmtNum(r.value, 1))} ng/g</b> ${badgeHTML(ns.status, { sources: ns.sources, full: false })} <span class="tl-tt__muted">core ${esc(r.core || '—')}</span></div>` : '<div class="tl-tt__muted">No value.</div>') +
            `<div class="tl-tt__muted">${esc(ns.note || '')}</div>` + srcLine(ns.sources);
        },
      });
    }

    // --- Lead (NGRIP): empty within the window
    const pb = M.clim.lead_ngrip;
    if (pb) {
      const empty = !pb.rows.length;
      rows.push({
        id: 'lead', label: 'Lead (NGRIP)', sub: 'mining pollution · ng/g', status: pb.status, sources: pb.sources, height: empty ? 18 : 28, note: pb.note,
        draw(W, H) {
          if (empty) return `<text class="tl-empty" x="6" y="${H / 2 + 3.5}">No values between ${esc(yShort(Y0))} and AD ${esc(String(Y1))} (NGRIP coverage ${esc((pb.coverage_years || []).join('–'))}) — McConnell 2018 series unavailable.</text>`;
          const hi = Math.max(...pb.rows.map(r => r.value));
          return pb.rows.map(r => `<circle class="tl-spike__c" cx="${xC(r.year).toFixed(1)}" cy="${((H - 2) - r.value / hi * (H - 6)).toFixed(1)}" r="1.5"/>`).join('');
        },
        tip() { return `<div class="tl-tt__h">Lead in the ice (NGRIP)</div><div class="tl-tt__row">${esc(pb.note || 'No value.')}</div>` + srcLine(pb.sources); },
      });
    }

    // --- Counts per decade
    const decRow = (key, label, sub, tone) => {
      const S = M.decades[key];
      if (!S) return;
      const hi = Math.max(1, ...S.rows.map(r => r.aoristic));
      rows.push({
        id: key, label, sub, status: S.status, sources: S.sources, height: 32, note: S.method,
        draw(W, H) {
          let s = '';
          for (const r of S.rows) {
            const x0 = xL(r.decade_start), x1 = xL(r.end) + yw();
            const ha = r.aoristic / hi * (H - 5), hs = (r.n_within_decade || 0) / hi * (H - 5);
            s += `<rect class="tl-bar tl-bar--${tone}" x="${(x0 + 0.5).toFixed(1)}" y="${(H - 1 - ha).toFixed(1)}" width="${Math.max(1, x1 - x0 - 1).toFixed(1)}" height="${ha.toFixed(1)}"/>`;
            if (hs > 0) s += `<rect class="tl-bar tl-bar--strict tl-bar--${tone}s" x="${(x0 + (x1 - x0) * 0.3).toFixed(1)}" y="${(H - 1 - hs).toFixed(1)}" width="${Math.max(1, (x1 - x0) * 0.4).toFixed(1)}" height="${hs.toFixed(1)}"/>`;
          }
          s += `<text class="tl-scale" x="${W - 2}" y="9" text-anchor="end">max ${esc(fmtNum(hi, 0))}</text>`;
          return s;
        },
        tip(y) {
          const r = S.rows.find(r => y >= r.decade_start && y <= r.end);
          if (!r) return null;
          return `<div class="tl-tt__h">${esc(label)} — ${esc(r.label)}</div>` +
            `<div class="tl-tt__row">Aoristic weight: <b>${esc(fmtNum(r.aoristic, 1))}</b> ${badgeHTML('modeled', { sources: S.sources, full: false, note: 'Aoristic distribution of the dating ranges' })}</div>` +
            `<div class="tl-tt__row">Dated within the decade (strict count): <b>${esc(fmtNum(r.n_within_decade, 0))}</b> ${badgeHTML('attested', { sources: S.sources, full: false })}</div>` +
            `<div class="tl-tt__muted">${esc(S.method || '')}</div>` + srcLine(S.sources);
        },
      });
    };
    decRow('shipwrecks', 'Shipwrecks', 'per decade · aoristic / strict', 'sea');
    decRow('hoards_closed', 'Closed hoards', 'per decade (closing date)', 'gold');
    decRow('inscriptions_dated', 'Dated inscriptions', 'Latin (LIRE), per decade', 'ink');

    // --- Christianization per century
    const C = M.chr;
    if (C) {
      const fam = C.by_century_by_family || {};
      const FAM = [
        { key: 'communautes_litteraires', label: 'communities (literary sources, Fousek 2018)', cls: 'lit' },
        { key: 'wikidata', label: 'Wikidata sees', cls: 'wd' },
        { key: 'sieges_vers_600', label: 'bishoprics c. 600 (DARMC)', cls: 'see' },
      ];
      const cents = Object.keys(C.by_century_all || {}).map(Number).sort((a, b) => a - b);
      const centStart = c => (c - 1) * 100 + 1, centEnd = c => c * 100;
      const inWin = cents.filter(c => centStart(c) <= Y1);
      const hi = Math.max(1, ...inWin.map(c => C.by_century_all[c] || 0));
      const roman = c => { const n = Number(c); const v = n % 100; const sfx = (v >= 11 && v <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'; return `${n}${sfx}`; };
      const out = cents.filter(c => centStart(c) > Y1);
      const chrSources = srcIds(C.sources);
      rows.push({
        id: 'christianization', label: 'Christianization', sub: 'places by century of first attestation', status: C.status || 'attested', sources: chrSources, height: 34, note: C.note,
        draw(W, H) {
          let s = '';
          for (const c of inWin) {
            const x0 = xL(centStart(c)), x1 = xL(Math.min(centEnd(c), Y1)) + yw();
            let base = H - 1;
            for (const f of FAM) {
              const n = fam[f.key]?.[c] || 0;
              if (!n) continue;
              const hh = n / hi * (H - 6);
              s += `<rect class="tl-chr tl-chr--${f.cls}" x="${(x0 + 2).toFixed(1)}" y="${(base - hh).toFixed(1)}" width="${Math.max(1, x1 - x0 - 4).toFixed(1)}" height="${hh.toFixed(1)}"/>`;
              base -= hh;
            }
            const tot = C.by_century_all[c] || 0;
            s += `<text class="tl-chr__t" x="${((x0 + x1) / 2).toFixed(1)}" y="${Math.max(9, base - 2).toFixed(1)}" text-anchor="middle">${esc(roman(c))} c. · ${esc(fmtNum(tot, 0))}</text>`;
          }
          return s;
        },
        tip(y) {
          if (y < 1) return `<div class="tl-tt__h">Christianization</div><div class="tl-tt__muted">Series by century AD: no values before AD 1.</div>` + srcLine(chrSources);
          const c = Math.floor((y - 1) / 100) + 1;
          const parts = FAM.map(f => [f, fam[f.key]?.[c] || 0]).filter(([, n]) => n);
          return `<div class="tl-tt__h">${esc(roman(c))} century — Christianization</div>` +
            `<div class="tl-tt__row">Places first attested: <b>${esc(fmtNum(C.by_century_all?.[c] || 0, 0))}</b> ${badgeHTML(C.status || 'attested', { sources: chrSources, full: false })} <span class="tl-tt__muted">(cumulative ${esc(fmtNum(C.cumulative?.[c] || 0, 0))})</span></div>` +
            parts.map(([f, n]) => `<div class="tl-tt__row"><i class="tl-dot tl-chr--${f.cls}"></i>${esc(f.label)}: ${esc(fmtNum(n, 0))}</div>`).join('') +
            (C.first_attested_le_117 !== undefined ? `<div class="tl-tt__row">Attested by 117: <b>${esc(fmtNum(C.first_attested_le_117, 0))}</b></div>` : '') +
            (out.length ? `<div class="tl-tt__muted">Outside the window: ${out.map(c2 => `${roman(c2)} c. ${fmtNum(C.by_century_all[c2], 0)}`).join(' · ')}.</div>` : '') +
            `<div class="tl-tt__muted">${esc(C.note || '')}</div>` + srcLine(chrSources);
        },
      });
    }
    return rows;
  }

  /* ---------------------------------------------------------------- */
  /* Axe                                                               */
  /* ---------------------------------------------------------------- */
  function axisSVG(W, H) {
    let s = '';
    const step = W > 900 ? 50 : W > 440 ? 100 : 200;
    for (let yy = Y0; yy <= Y1; yy += 10) {
      if (yy === 0) continue;
      const major = yy % step === 0;
      const x = xL(yy).toFixed(1);
      s += `<line class="tl-tick${major ? ' tl-tick--major' : ''}" x1="${x}" x2="${x}" y1="${major ? H - 8 : H - 4}" y2="${H}"/>`;
      if (major) s += `<text class="tl-axis__t" x="${x}" y="${H - 11}" text-anchor="${yy === Y0 ? 'start' : yy === Y1 ? 'end' : 'middle'}">${esc(yShort(yy))}</text>`;
    }
    // start of the era
    const x1 = xL(1).toFixed(1);
    s += `<line class="tl-tick tl-tick--era" x1="${x1}" x2="${x1}" y1="2" y2="${H}"/>`;
    return s;
  }

  /* ---------------------------------------------------------------- */
  /* Rendu                                                             */
  /* ---------------------------------------------------------------- */
  let rows = [];
  let els = {};

  function labelEl(r) {
    return h('div.tl-label', { 'data-tip': r.note ? `${r.label} — ${r.sub}\n${r.note}` : `${r.label} — ${r.sub}` },
      h('div.tl-label__name', r.label, ' ', badge(r.status, { sources: r.sources, full: false })),
      h('div.tl-label__sub', r.sub),
      r.legend ? h('div.tl-label__legend', r.legend.map(k => h('span', h('i.tl-dot', { style: { background: k.color } }), k.label))) : null);
  }

  function drawPlots() {
    if (!root) return;
    const axisPlot = els.axisPlot;
    const w = Math.floor(axisPlot.getBoundingClientRect().width);
    if (w < 40) return;
    plotW = w;
    axisPlot.querySelector('svg')?.remove();
    axisPlot.insertAdjacentHTML('afterbegin', `<svg class="tl-svg" width="${w}" height="24" viewBox="0 0 ${w} 24" aria-hidden="true">${axisSVG(w, 24)}</svg>`);
    for (const r of rows) {
      const plot = els.plots.get(r.id);
      if (!plot) continue;
      plot.innerHTML = `<svg class="tl-svg" width="${w}" height="${r.height}" viewBox="0 0 ${w} ${r.height}" role="img" aria-label="${esc(r.label)}">${r.draw(w, r.height)}</svg>`;
    }
    placeCursor();
  }

  function placeCursor() {
    if (!root) return;
    const x = xC(year);
    els.cursor.style.transform = `translateX(${x.toFixed(1)}px)`;
    els.handle.style.transform = `translateX(${x.toFixed(1)}px)`;
    els.handleLabel.textContent = fmtYear(year, true);
    els.handle.setAttribute('aria-valuenow', String(year));
    els.handle.setAttribute('aria-valuetext', fmtYear(year));
    els.pivot.style.transform = `translateX(${xC(T?.pivot_year ?? 117).toFixed(1)}px)`;
    // lecture
    const emps = model.emperors.filter(e => e.reign_start <= year && e.reign_end >= year).map(e => e.name_en || e.name || e.name_fr);
    const t = model.clim.temp_jja_central_europe?.byYear.get(year);
    mount(els.readout,
      h('b.tl-readout__year', fmtYear(year)),
      emps.length ? h('span', ' · ', emps.slice(0, 3).join(', '), emps.length > 3 ? ` +${emps.length - 3}` : '') : null,
      t ? h('span.tl-readout__muted', ` · summer ${signed(t.value, 1)} °C`) : null);
    els.reset.hidden = year === (T?.pivot_year ?? 117);
  }

  let pendingEmit = 0;
  function setYear(y, { emit = true } = {}) {
    y = clamp(Math.round(y), Y0, Y1);
    if (y === 0) y = 1;
    if (y === year) return;
    year = y;
    placeCursor();
    if (emit && !pendingEmit) pendingEmit = requestAnimationFrame(() => { pendingEmit = 0; RC.emit('timeline:year', year); });
  }

  function applySize() {
    document.body.classList.toggle('tl-size-min', size === 'min' && RC.isOpen('timeline'));
    document.body.classList.toggle('tl-size-max', size === 'max' && RC.isOpen('timeline'));
    if (els.sizeBtns) for (const [k, b] of Object.entries(els.sizeBtns)) b.setAttribute('aria-pressed', String(k === size));
    if (root) root.classList.toggle('is-min', size === 'min');
    // app.js recomputes the map insets on "resize" (100 ms debounce)
    dispatchEvent(new Event('resize'));
  }

  function pulseDisaster(d) {
    const map = RC.map;
    if (!map || d.lon === null || d.lon === undefined) return;
    map.flyTo(d.lon, d.lat, Math.max(30, map.viewInfo().hexPx));
    if (d.hex) {
      const i = map.hexIndex(d.hex);
      if (i >= 0) { map.setSelectedHex(i); RC.emit('hex:select', { i, id: d.hex }); }
    }
    const ki = kindInfo(d.kind);
    map.addOverlay('tl-disaster', (ctx, view) => {
      const [sx, sy] = view.lonLatToScreen(d.lon, d.lat);
      ctx.save();
      ctx.lineWidth = 2.5; ctx.strokeStyle = ki.color; ctx.fillStyle = ki.color + '33';
      ctx.beginPath(); ctx.arc(sx, sy, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(sx, sy, 22, 0, Math.PI * 2); ctx.stroke();
      ctx.font = '600 12px Inter, system-ui, sans-serif'; ctx.textAlign = 'center';
      const label = `${d.name}`;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,8,6,.85)'; ctx.strokeText(label, sx, sy - 28);
      ctx.fillStyle = '#f1e2bd'; ctx.fillText(label, sx, sy - 28);
      ctx.restore();
    });
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => RC.map?.removeOverlay('tl-disaster'), 9000);
  }

  async function render(el) {
    mount(el, h('div.placeholder', 'Loading the timeline…'));
    if (!T) {
      T = await RC.load('timeline');
      model = prepare(T);
    }
    year = clamp(RC.state.year ?? T.pivot_year ?? 117, Y0, Y1);
    rows = buildRows();

    const sizeBtns = {
      min: h('button.tl-sbtn', { type: 'button', title: 'Collapse timeline', 'aria-label': 'Collapse timeline', onclick: () => { size = 'min'; saveSize(); applySize(); } }, '▁'),
      normal: h('button.tl-sbtn', { type: 'button', title: 'Normal height', 'aria-label': 'Normal height', onclick: () => { size = 'normal'; saveSize(); applySize(); requestAnimationFrame(drawPlots); } }, '▃'),
      max: h('button.tl-sbtn', { type: 'button', title: 'Expand timeline', 'aria-label': 'Expand timeline', onclick: () => { size = 'max'; saveSize(); applySize(); requestAnimationFrame(drawPlots); } }, '▆'),
    };
    const reset = h('button.btn.btn--small.tl-reset', { type: 'button', title: 'Reset the cursor to 117', onclick: () => setYear(T.pivot_year ?? 117) }, '↺ 117');
    const readout = h('div.tl-readout', { 'aria-live': 'polite' });
    const bar = h('div.tl-bar',
      h('span.tl-frozen', { 'data-tip': 'The map shows the Empire in AD 117. Moving the cursor does not change the map: the timeline gives the context before and after.' },
        h('span.tl-frozen__icon', { 'aria-hidden': 'true' }, '❚❚'), 'Map frozen at 117; the timeline shows the context.'),
      readout, reset,
      h('span.tl-sizes', { role: 'group', 'aria-label': 'Timeline height' }, sizeBtns.min, sizeBtns.normal, sizeBtns.max));

    // grille
    const axisPlot = h('div.tl-plot.tl-plot--axis');
    const handleLabel = h('span.tl-handle__lab');
    const handle = h('div.tl-handle', {
      role: 'slider', tabindex: 0, 'aria-label': 'Cursor year', 'aria-valuemin': String(Y0), 'aria-valuemax': String(Y1),
      onkeydown: e => {
        const step = e.shiftKey ? 10 : 1;
        let a = astro(year);
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') a -= step;
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') a += step;
        else if (e.key === 'Home') a = astro(Y0);
        else if (e.key === 'End') a = astro(Y1);
        else if (e.key === 'PageUp') a += 50;
        else if (e.key === 'PageDown') a -= 50;
        else return;
        e.preventDefault(); e.stopPropagation();
        setYear(hist(clamp(a, astro(Y0), astro(Y1))));
      },
    }, handleLabel);
    axisPlot.append(handle);
    const axisRow = h('div.tl-row.tl-row--axis', h('div.tl-label.tl-label--axis', h('span.xsmall.muted', 'Drag the cursor')), axisPlot);
    const plots = new Map();
    const rowEls = rows.map(r => {
      const plot = h('div.tl-plot', { dataset: { row: r.id }, style: { height: `${r.height}px` } });
      plots.set(r.id, plot);
      return h('div.tl-row', { dataset: { row: r.id } }, labelEl(r), plot);
    });
    const cursor = h('div.tl-cursor');
    const pivot = h('div.tl-pivot', { 'data-tip': 'Map year: AD 117' });
    const hover = h('div.tl-hoverline', { hidden: true });
    const layer = h('div.tl-layer', { 'aria-hidden': 'true' }, pivot, hover, cursor);
    const grid = h('div.tl-rows', axisRow, ...rowEls, layer);
    const scroll = h('div.tl-scroll', grid);
    const foot = h('div.tl-foot.xsmall.muted',
      'Historical years (no year 0). A / I / M badges: attested, inferred, modeled status — hover for the source, click for its record.');
    root = h('div.tl-root', bar, scroll, foot);
    mount(el, root);
    els = { axisPlot, handle, handleLabel, cursor, pivot, hover, layer, grid, plots, readout, reset, sizeBtns };
    applySize();

    /* ---- interactions ---- */
    let dragging = false;
    const plotX = clientX => clientX - axisPlot.getBoundingClientRect().left;
    const inPlot = e => !!e.target.closest('.tl-plot');
    grid.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !inPlot(e)) return;
      if (e.target.closest('[data-dis].is-click, [data-emp]')) return; // dedicated clicks
      dragging = true;
      grid.setPointerCapture(e.pointerId);
      grid.classList.add('is-dragging');
      setYear(yearAt(plotX(e.clientX)));
      e.preventDefault();
    });
    grid.addEventListener('pointermove', e => {
      const px = plotX(e.clientX);
      if (dragging) { setYear(yearAt(px)); U.showTooltipAt(null); return; }
      const plot = e.target.closest?.('.tl-plot');
      if (!plot || px < 0 || px > plotW) { hover.hidden = true; U.showTooltipAt(null); return; }
      const y = yearAt(px);
      hover.hidden = false;
      hover.style.transform = `translateX(${xC(y).toFixed(1)}px)`;
      const r = rows.find(rr => rr.id === plot.dataset.row);
      if (!r) { U.showTooltipAt(`<div class="tl-tt"><div class="tl-tt__h">${esc(fmtYear(y))}</div><div class="tl-tt__muted">Click or drag to move the cursor.</div></div>`, e.clientX, e.clientY); return; }
      const py = e.clientY - plot.getBoundingClientRect().top;
      const html = r.tip(y, px, py, e.target);
      U.showTooltipAt(html ? `<div class="tl-tt">${html}</div>` : null, e.clientX, e.clientY);
    });
    const endDrag = e => {
      if (!dragging) return;
      dragging = false; grid.classList.remove('is-dragging');
      try { grid.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    };
    grid.addEventListener('pointerup', endDrag);
    grid.addEventListener('pointercancel', endDrag);
    grid.addEventListener('pointerleave', () => { if (!dragging) { hover.hidden = true; U.showTooltipAt(null); } });
    grid.addEventListener('click', e => {
      const dis = e.target.closest('[data-dis].is-click');
      if (dis) { const d = model.disasters[+dis.dataset.dis]; if (d) pulseDisaster(d); return; }
      const emp = e.target.closest('[data-emp]');
      if (emp) { const em = model.emperors[+emp.dataset.emp]; if (em) setYear(clamp(em.reign_start, Y0, Y1)); }
    });

    ro?.disconnect();
    let lastW = 0;
    ro = new ResizeObserver(() => {
      const w = Math.floor(axisPlot.getBoundingClientRect().width);
      if (w && w !== lastW) { lastW = w; drawPlots(); }
    });
    ro.observe(axisPlot);
    requestAnimationFrame(drawPlots);
  }

  function saveSize() { try { localStorage.setItem(SIZE_KEY, size); } catch { /* ignored */ } }

  RC.registerPanel('timeline', {
    title: 'Timeline — 200 BC to AD 400',
    side: 'bottom',
    bodyClass: 'tl-body',
    render,
    onClose() {
      ro?.disconnect(); ro = null; root = null;
      U.showTooltipAt(null);
      document.body.classList.remove('tl-size-min', 'tl-size-max');
      setTimeout(() => dispatchEvent(new Event('resize')), 0);
    },
  });

  // sync when another module changes the year
  RC.on('timeline:year', y => {
    if (typeof y !== 'number' || y === year) return;
    year = clamp(Math.round(y), Y0, Y1);
    if (root && model) placeCursor();
  });
}
