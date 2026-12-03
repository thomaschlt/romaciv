// ROMACIV trailer: renders a 30 s, 1920×1080, 30 fps MP4 from the live map, frame by frame.
//
// How it works: the page runs on a virtual clock (performance.now / Date.now / rAF timestamps advance exactly
// 1/30 s per frame), the camera is set directly every frame with RC.map.flyTo(..., {animate:false}), lenses with
// RC.setLens, and the title cards / captions are an HTML overlay injected into the page. A warm-up pass visits the
// whole timeline first so lazily loaded data (city shards, the Rome model, tiles) is ready before the real pass.
//
// Usage:   python3 -m http.server 8117   (from the repo root, in another terminal)
//          npm run render                 (from trailer/)   → out/romaciv-trailer.mp4
// Options: FPS=30 DUR=30 URL=http://localhost:8117/ CHROME=/path/to/chrome FRAMES_ONLY=1

import puppeteer from 'puppeteer-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out');
const FRAMES = join(OUT, 'frames');
const FPS = +(process.env.FPS || 30);
const DUR = +(process.env.DUR || 36);
const URL = process.env.URL || 'http://localhost:8117/';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const W = 1920, H = 1080;

/* ------------------------------------------------------------------ */
/* Storyboard                                                          */
/* ------------------------------------------------------------------ */
// Camera keys: [time s, lon, lat, hexPx]. Between keys: eased lon/lat, log-interpolated zoom.
const ROME = [12.4851, 41.8928];
const MAINZ = [8.2778, 49.9931];
// Structure follows the tweet, one bullet per segment: title → sources → hex grid → Civ language (gold, citizens)
// → lenses → Rome → advisors → end card.
const CAM = [
  [0.0, 16.2, 40.9, 7.0],
  [3.8, 15.0, 41.5, 8.2],          // title banner over the whole empire (visible from frame 0)
  [3.8, -0.12, 51.5, 46],          // cut: Londinium
  [6.2, 2.35, 48.85, 46],          // Lutetia
  [8.6, 4.85, 45.76, 46],          // Lugdunum
  [8.6, 26.2, 38.6, 30],           // cut: Asia Minor (Smyrna, Ephesus, Pergamon)
  [12.6, 28.6, 37.8, 34],
  [12.6, 15.5, 41.0, 7.6],         // cut: empire, gold lens
  [15.2, 15.0, 41.2, 7.9],
  [15.2, MAINZ[0], MAINZ[1], 40],  // cut: Mainz + City View
  [20.0, MAINZ[0] - 0.25, MAINZ[1] + 0.08, 46],
  [20.0, 15.5, 41.0, 7.6],         // cut: empire, lenses
  [24.6, 14.5, 41.4, 8.0],
  [24.6, 13.2, 42.3, 9.5],         // dive into Rome
  [29.4, ROME[0], ROME[1], 760],
  [33.2, ROME[0] + 0.004, ROME[1] + 0.002, 560], // advisor card: slow pull-back over the city
  [34.4, 15.0, 41.5, 8.4],         // end: back out to the empire
  [36.0, 16.0, 41.2, 7.4],
];
// Lens timeline: [from s, lens key or null]
const LENSES = [[0, null], [12.6, 'gold'], [15.2, null], [20.0, 'pop'], [21.5, 'orbis'], [23.0, 'climate'], [24.6, null]];
// City View panel timeline: [from s, city id or null]
const PANELS = [[0, null], [15.2, 'mogontiacum'], [20.0, null]];

const CARDS = {
  title: {
    kicker: 'Imperium Romanum',
    title: 'The Roman Empire in AD 117',
    sub: 'as a strategy game — built from real historical data',
  },
  sources: { kicker: '100+ historical sources', title: 'Archives & ancient texts', sub: 'Pleiades · 182K Latin inscriptions · 20K coin hoards · ORBIS · OxREP · DARMC · NOAA…' },
  map: { kicker: 'One 25 km hex grid', title: '1,408 cities on 11,012 hexes', sub: '289,366 km of Roman roads · 30 legions · 10 fleets' },
  gold: { kicker: 'In Civ language', title: 'Gold yield', sub: 'buried coin hoards + shipwrecks + ports + roads' },
  mainz: { kicker: 'Citizens come from inscriptions', title: 'Mainz: 93% soldiers', sub: 'of the people named on its stones (1 in 4 empire-wide)' },
  lens1: { kicker: '27 lenses', title: 'Population', sub: '≈43 million people, from the HYDE land-use model' },
  lens2: { kicker: '27 lenses', title: 'Days from Rome', sub: 'travel time on Stanford’s ORBIS network model' },
  lens3: { kicker: '27 lenses', title: 'Climate', sub: 'Köppen–Geiger zones · plus faith, roads, legions, mines…' },
  rome: { kicker: 'Rome, AD 117', title: '923,406 people', sub: 'the only size-30 city · the Colosseum wins its wonder on seats' },
  advisor: { kicker: 'Nine advisors', title: '280 verbatim quotes', sub: 'they speak through real Roman authors' },
  quote: {
    text: 'With such an array of indispensable structures carrying so many waters, compare, if you will, the idle Pyramids or the useless, though famous, works of the Greeks!',
    who: 'Frontinus, Curator of the Waters',
    ref: 'De aquaeductu 16 · trans. C. E. Bennett',
  },
  end: {
    title: 'ROMACIV',
    sub: 'The Roman Empire in AD 117, as a strategy game',
    line: '100+ historical sources · every number traceable',
    url: 'thomaschlt.github.io/romaciv',
  },
};
const LOW = ['sources', 'map', 'gold', 'mainz', 'lens1', 'lens2', 'lens3', 'rome', 'advisor'];
// [card, in s, out s]
const SCHEDULE = [
  ['title', -1, 3.6],               // fully on at frame 0
  ['sources', 4.0, 8.5],
  ['map', 8.9, 12.5],
  ['gold', 12.9, 15.1],
  ['mainz', 15.6, 19.9],
  ['lens1', 20.2, 21.5],
  ['lens2', 21.5, 23.0],
  ['lens3', 23.0, 24.4],
  ['rome', 26.0, 29.6],
  ['advisor', 29.8, 33.2],
  ['quote', 30.0, 33.2],
  ['end', 34.2, 36.5],
];
const DIM = [[0, 0.95], [3.2, 0.95], [3.9, 0], [33.8, 0], [34.6, 0.9], [36, 0.9]]; // dark veil behind title cards

/* ------------------------------------------------------------------ */
/* Math                                                                */
/* ------------------------------------------------------------------ */
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function camAt(t) {
  let i = 0;
  while (i < CAM.length - 1 && CAM[i + 1][0] <= t) i++;
  const a = CAM[i], b = CAM[Math.min(i + 1, CAM.length - 1)];
  if (b[0] <= a[0] || t >= b[0]) return { lon: a[1], lat: a[2], z: a[3] };
  const u = (t - a[0]) / (b[0] - a[0]);
  const e = ease(u);
  // zoom in log space; for deep dives, move the centre with the zoom so the target stays put on screen
  const lz = Math.log(a[3]) + (Math.log(b[3]) - Math.log(a[3])) * e;
  const z = Math.exp(lz);
  const big = Math.abs(Math.log(b[3] / a[3])) > 1.5;
  const f = big ? (1 / a[3] - 1 / z) / (1 / a[3] - 1 / b[3]) : e;
  return { lon: a[1] + (b[1] - a[1]) * f, lat: a[2] + (b[2] - a[2]) * f, z };
}
function panelAt(t) { let k = null; for (const [s, id] of PANELS) if (t >= s) k = id; return k; }
function lensAt(t) { let k = null; for (const [s, key] of LENSES) if (t >= s) k = key; return k; }
function fade(t, a, b, d = 0.45) { if (t < a || t > b) return 0; return Math.min(1, (t - a) / d, (b - t) / d); }
function dimAt(t) {
  for (let i = 0; i < DIM.length - 1; i++) {
    const [t0, v0] = DIM[i], [t1, v1] = DIM[i + 1];
    if (t >= t0 && t <= t1) return v0 + (v1 - v0) * ease((t - t0) / Math.max(1e-6, t1 - t0));
  }
  return DIM[DIM.length - 1][1];
}

/* ------------------------------------------------------------------ */
/* Page setup                                                          */
/* ------------------------------------------------------------------ */
const CSS = `
  #topbar, .map-controls, .mm, .lbar-wrap, #map-attrib, .st-chip, .adv-whisper, .sc, .cl-area, #tooltip, #lens-chip, #map-legend, .st-toast { display: none !important; }
  .stage { top: 0 !important; inset: 0 !important; }
  #trailer { position: fixed; inset: 0; pointer-events: none; z-index: 99999; font-family: 'Cormorant Garamond', Georgia, serif; color: #f1e2bd; }
  #trailer .tr-veil { position: absolute; inset: 0; background: radial-gradient(ellipse at center, rgba(16,10,14,.62) 0%, rgba(10,6,10,.9) 100%); }
  #trailer .tr-card { position: absolute; opacity: 0; }
  #trailer .kicker { font-family: 'Cinzel', serif; font-weight: 600; letter-spacing: .32em; text-transform: uppercase; color: #e2bb72; font-size: 22px; }
  #trailer .title { font-family: 'Cinzel', serif; font-weight: 700; letter-spacing: .04em; }
  #trailer .sub { font-style: italic; }
  #trailer .center { left: 0; right: 0; top: 50%; transform: translateY(-50%); text-align: center; }
  #trailer .center .title { font-size: 92px; line-height: 1.05; margin: 18px 0 14px; text-shadow: 0 4px 30px rgba(0,0,0,.6); }
  #trailer .center .sub { font-size: 40px; color: #f1e2bd; }
  #trailer .rule { width: 420px; height: 2px; margin: 26px auto 0; background: linear-gradient(90deg, transparent, #c9974a, transparent); }
  #trailer .low { left: 72px; bottom: 78px; padding: 26px 34px 26px 30px; border-left: 3px solid #c9974a;
    background: linear-gradient(90deg, rgba(20,10,18,.86), rgba(20,10,18,.55) 75%, rgba(20,10,18,0)); max-width: 1100px; }
  #trailer .low .title { font-size: 56px; margin: 8px 0 6px; }
  #trailer .low .sub { font-size: 32px; }
  #trailer .quote { right: 90px; top: 120px; width: 760px; padding: 40px 46px; background: rgba(241,226,189,.95); color: #2a1a12;
    border: 2px solid #c9974a; box-shadow: 0 20px 60px rgba(0,0,0,.45); border-radius: 6px; }
  #trailer .quote .q { font-size: 36px; line-height: 1.32; font-style: italic; }
  #trailer .quote .q::before { content: '“'; font-family: 'Cinzel', serif; color: #6e1f4f; font-size: 64px; line-height: 0; vertical-align: -0.38em; margin-right: 6px; }
  #trailer .quote .who { margin-top: 22px; font-family: 'Cinzel', serif; font-weight: 700; font-size: 24px; color: #6e1f4f; letter-spacing: .06em; }
  #trailer .quote .ref { font-size: 22px; color: #6a5340; margin-top: 4px; }
  #trailer .end .line { font-size: 34px; margin-top: 30px; color: #e6d2a3; }
  #trailer .end .url { font-family: 'Inter', sans-serif; font-weight: 600; font-size: 40px; margin-top: 18px; color: #fff; letter-spacing: .01em; }
  #trailer .end .mark { width: 92px; height: 92px; margin: 0 auto; }
`;

const card = (cls, inner) => `<div class="tr-card ${cls}">${inner}</div>`;
const HTML = `
  <div class="tr-veil" id="tr-veil"></div>
  ${card('center', `<div class="kicker">${CARDS.title.kicker}</div><div class="title">${CARDS.title.title}</div><div class="sub">${CARDS.title.sub}</div><div class="rule"></div>`).replace('class="tr-card center"', 'class="tr-card center" id="tr-title"')}
  ${LOW.map(k => card('low', `<div class="kicker">${CARDS[k].kicker}</div><div class="title">${CARDS[k].title}</div><div class="sub">${CARDS[k].sub}</div>`).replace('class="tr-card low"', `class="tr-card low" id="tr-${k}"`)).join('')}
  <div class="tr-card quote" id="tr-quote"><div class="q">${CARDS.quote.text}</div><div class="who">${CARDS.quote.who}</div><div class="ref">${CARDS.quote.ref}</div></div>
  <div class="tr-card center end" id="tr-end">
    <img class="mark" src="favicon.svg" alt="">
    <div class="title">${CARDS.end.title}</div><div class="sub">${CARDS.end.sub}</div>
    <div class="line">${CARDS.end.line}</div><div class="url">${CARDS.end.url}</div>
  </div>`;

function overlayState(t) {
  const s = { veil: dimAt(t) };
  for (const [k, a, b] of SCHEDULE) s[k] = fade(t, a, b);
  // gentle drift on the lower-third cards
  s.drift = t;
  return s;
}

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */
rmSync(FRAMES, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
  args: ['--hide-scrollbars', '--mute-audio', `--window-size=${W},${H}`],
});
const page = await browser.newPage();
page.on('pageerror', e => console.error('[page error]', e.message));

// virtual clock + no welcome screen
await page.evaluateOnNewDocument(() => {
  try { localStorage.setItem('romaciv:welcome-v1', 'trailer'); } catch {}
  const realNow = performance.now.bind(performance), realDate = Date.now;
  let vt = null, base = 0, dateBase = 0, off = 0;
  performance.now = () => (vt === null ? realNow() : base + vt + off);
  Date.now = () => (vt === null ? realDate() : dateBase + vt);
  const realRaf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb => realRaf(t => cb(vt === null ? t : base + vt + off));
  window.__trailerClock = {
    start() { base = realNow(); dateBase = realDate(); vt = 0; },
    set(ms) { vt = ms; },
    stop() { vt = null; },
    off(ms) { off = ms; },
  };
});

console.log(`loading ${URL}`);
await page.goto(URL, { waitUntil: 'networkidle0', timeout: 180000 });
await page.waitForFunction(() => window.RC?.map?.centerLonLat && !document.getElementById('loading')?.offsetParent, { timeout: 180000 });
await page.addStyleTag({ content: CSS });
await page.evaluate(html => { const d = document.createElement('div'); d.id = 'trailer'; d.innerHTML = html; document.body.appendChild(d); window.dispatchEvent(new Event('resize')); }, HTML);
await page.evaluate(() => document.fonts.ready);
await new Promise(r => setTimeout(r, 1500));

async function applyFrame(t, opts = {}) {
  const c = camAt(t);
  await page.evaluate(async ({ c, lens, city, ov, LOW, ms }) => {
    if (ms !== null) window.__trailerClock.set(ms);
    const lensChanged = (RC.state.lens ?? null) !== lens;
    if (lensChanged) RC.setLens(lens);
    const panelChanged = (window.__panel ?? null) !== city;
    if (panelChanged) {
      window.__panel = city;
      if (city) { localStorage.setItem('romaciv.cv.tab', 'apercu'); await RC.loadCity(city); RC.selectCity(city, { fly: false }); }
      else RC.closePanel('right');
    }
    RC.map.flyTo(c.lon, c.lat, c.z, { animate: false });
    window.__lensChanged = lensChanged || panelChanged;
    // Monotonic virtual clock, one 200 ms slot per frame. The map skips new tiles while "zooming" (scale changed
    // < 140 ms ago): render once at the slot start (registers the scale change), then at +150 ms as if the camera had
    // been still, twice so lazily built town tiles / labels converge. Time never goes backwards between renders.
    if (ms !== null) { window.__trailerClock.off(0); RC.map.renderNow(); window.__trailerClock.off(150); RC.map.renderNow(); RC.map.renderNow(); }
    const $ = id => document.getElementById(id);
    $('tr-veil').style.opacity = ov.veil;
    $('tr-title').style.opacity = ov.title;
    for (const k of LOW) {
      const el = $('tr-' + k); el.style.opacity = ov[k];
      el.style.transform = `translateX(${(1 - ov[k]) * -24}px)`;
    }
    $('tr-quote').style.opacity = ov.quote; $('tr-quote').style.transform = `translateY(${(1 - ov.quote) * 18}px)`;
    $('tr-end').style.opacity = ov.end;
    return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, { c, lens: lensAt(t), city: panelAt(t), ov: overlayState(t), LOW, ms: opts.frame !== undefined ? opts.frame * SLOT : null });
  // let idle-time work (lens recolouring, tile prefetch, town tiles) finish, then repaint at the same instant
  const changed = await page.evaluate(() => window.__lensChanged);
  await new Promise(r => setTimeout(r, changed ? 1500 : 40));
  if (changed && panelAt(t)) await page.waitForSelector('#panel-right:not([hidden]):not(.is-entering) .cv-tabpanel', { timeout: 20000 }).catch(() => console.warn('city view not ready'));
  // the panel changes the map insets: set the camera again so this frame is framed with them
  await page.evaluate(c => RC.map.flyTo(c.lon, c.lat, c.z, { animate: false }), c);
  await page.evaluate(() => new Promise(r => requestIdleCallback(() => { RC.map.renderNow(); RC.map.renderNow(); requestAnimationFrame(() => requestAnimationFrame(r)); }, { timeout: 200 })));
}

// warm-up: visit the timeline so lazy data and tiles load (real clock)
const N = Math.round(FPS * DUR);
const SLOT = 200;  // virtual ms per frame (animations run ~6x, only the moored ships' bob is affected)
if (process.env.ONLY_T) {           // debug: render only these times (seconds, comma-separated) → out/t<sec>.jpg
  for (const t of process.env.ONLY_T.split(',').map(Number)) {
    await applyFrame(t); await new Promise(r => setTimeout(r, 1500)); await applyFrame(t);
    await page.screenshot({ path: join(OUT, `t${t}.jpg`), type: 'jpeg', quality: 80 });
    console.log('t', t, await page.evaluate(() => [RC.state.lens, RC.map.getLens()]));
  }
  await browser.close(); process.exit(0);
}
console.log('warm-up pass…');
const PROBE = process.env.PROBE ? process.env.PROBE.split(',').map(Number) : null;
for (let f = 0; f < N; f += 6) {
  await applyFrame(f / FPS);
  await new Promise(r => setTimeout(r, 120));
}
for (const t of [16, 19, 25, 27.5, 29.4, 31]) { await applyFrame(t); await new Promise(r => setTimeout(r, 1500)); }
await page.evaluate(() => window.__trailerClock.start());

console.log(`recording ${N} frames…`);
const t0 = Date.now();
for (const f of PROBE ?? Array.from({ length: N }, (_, i) => i)) {
  const t = f / FPS;
  await applyFrame(t, { frame: f });
  if (PROBE) console.log('B', f, JSON.stringify(await page.evaluate(() => ({ b: (RC.cityLayer?.banners?.() || []).map(b => b.id).sort() }))));
  await page.screenshot({ path: join(FRAMES, `f${String(f).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
  if (f % 60 === 0) console.log(`  ${f}/${N} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
await browser.close();

if (process.env.FRAMES_ONLY) process.exit(0);
const mp4 = join(OUT, 'romaciv-trailer.mp4');
console.log('encoding…');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(FRAMES, 'f%05d.jpg'),
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { stdio: 'inherit' });
writeFileSync(join(OUT, 'storyboard.json'), JSON.stringify({ CAM, LENSES, SCHEDULE, CARDS }, null, 1));
console.log(`done → ${mp4}`);
