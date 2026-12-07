// One open panel on Fitness (the athlete, Dec 7, 2026: with Squat open, tapping Run time or Bike time "glitches and does not open").
// For every Fitness tile: open Squat (or the first Strength tile), then tap the tile: exactly one tile may be open and the
// Squat panel must be gone; tap it again and nothing is open. Runs with window.__liveData. Exit 1 on a failure. A safe_push.py
// page check (6.226.1).
// node onepanel.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); const bad = [];
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.addInitScript(() => { window.__liveData = true; });
  await p.goto(file); await p.waitForTimeout(1500);
  await p.click('#tab-trends'); await p.waitForTimeout(600);
  const open = () => p.evaluate(() => [...document.querySelectorAll('#f-tiles .ft-tile')].filter((t) => t.getAttribute('aria-expanded') === 'true' || t.dataset.open === 'true').map((t) => t.dataset.k));
  const tap = async (k) => { const t = await p.$(`#f-tiles .ft-tile[data-k="${k}"]`); if (!t || !(await t.isVisible())) return false; await t.scrollIntoViewIfNeeded(); await t.click(); await p.waitForTimeout(350); return true; };
  const keys = await p.$$eval('#f-tiles .ft-tile', (a) => a.filter((t) => t.getClientRects().length && !t.querySelector(':scope > .ft-tog') && !t.classList.contains('mx-wait')).map((t) => t.dataset.k));
  const first = keys.find((k) => /^lift_/.test(k)); if (!first) bad.push('no Strength tile on Fitness');
  let n = 0;
  for (const k of keys) { if (k === first) continue;
    if (!(await tap(first))) continue; let o = await open(); if (o.join() !== first) { bad.push(`${first} alone: open ${o.join(', ') || 'nothing'}`); await tap(first); continue; }
    await tap(k); o = await open(); n++;
    if (o.join() !== k) bad.push(`${first} open, then ${k}: open ${o.join(', ') || 'nothing'}`);
    await tap(k); o = await open(); if (o.length) { bad.push(`${k} tapped twice: still open ${o.join(', ')}`); for (const x of o) await tap(x); }
  }
  await b.close();
  if (bad.length) { console.log(bad.join('\n')); process.exit(1); }
  console.log(`onepanel ok: ${n} tiles each opened alone after ${first}`);
})();
