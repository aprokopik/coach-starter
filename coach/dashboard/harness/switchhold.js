// Switches hold still (the athlete, Dec 2, 2026: "a small jump in screen when toggling between", after the Lifts switch jump of 6.187.2).
// On every tab, taps each switch the page has (measure switches on tiles, zoom switches, Compare with coins, Time for more kinds)
// with the switch mid screen, once as it is and once with the tile's panel open; the tapped control must stay within 3 px of
// where it was through the redraw (checked for 700 ms). Runs with window.__liveData. Exit 1 on a failure.
// A safe_push.py page check (6.190.1).  node switchhold.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
const SW = ['.ft-tile > .ft-tog button', '.ft-zoom label', '.lx-xsw button'];
const TABS = ['today', 'week', 'lifts', 'trends', 'goals', 'races'];
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true }); const bad = []; let n = 0;
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.addInitScript(() => { window.__liveData = true; });
  await p.goto(file); await p.waitForTimeout(1500);
  const visible = (sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].map((e, k) => [e, k]).filter(([e]) => e.getClientRects().length).map(([, k]) => k), sel);
  const center = (sel, k) => p.evaluate(([sel, k]) => { const e = document.querySelectorAll(sel)[k]; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, label: (e.textContent || '').trim().slice(0, 30) }; }, [sel, k]);
  const drift = (sel, k, top) => p.evaluate(async ([sel, k, top]) => { let worst = 0; const end = performance.now() + 700;
    while (performance.now() < end) { const e = document.querySelectorAll(sel)[k]; if (e && e.getClientRects().length) { const d = e.getBoundingClientRect().top - top; if (Math.abs(d) > Math.abs(worst)) worst = d; } await new Promise((r) => requestAnimationFrame(r)); }
    return Math.round(worst); }, [sel, k, top]);
  for (const tab of TABS) {
    if (!(await p.$('#tab-' + tab))) continue; await p.click('#tab-' + tab); await p.waitForTimeout(500);
    for (const opened of [false, true]) {
      for (const sel of SW) {
        const ks = (await visible(sel)).slice(0, 12);
        for (const k of ks) {
          if (opened) {
            const card = await p.evaluate(([sel, k]) => { const e = document.querySelectorAll(sel)[k]; const t = e && e.closest('.ft-tile'); const c = t && t.querySelector(':scope > .nx-card.is-on:not(.is-open)'); if (!c) return null; c.click(); return true; }, [sel, k]);
            if (!card) continue; await p.waitForTimeout(400);
          }
          const at = await center(sel, k); if (!at) continue; await p.waitForTimeout(80);
          const at2 = await center(sel, k); await p.touchscreen.tap(at2.x, at2.y); n++;
          const d = await drift(sel, k, at2.top);
          if (Math.abs(d) > 3) bad.push(`${tab}${opened ? ' (panel open)' : ''}: "${at2.label}" (${sel}) moved ${d} px`);
          if (opened) { await p.evaluate(() => { const o = document.querySelector('.nx-card.is-open'); if (o) o.click(); }); await p.waitForTimeout(300); }
        }
      }
    }
  }
  // the zoom switch inside an opened Fitness panel (Close up, Nearby levels, All levels)
  await p.click('#tab-trends'); await p.waitForTimeout(500);
  const tiles = await p.evaluate(() => [...document.querySelectorAll('.ft-tile')].filter((t) => t.getClientRects().length).map((t) => t.id).filter(Boolean).slice(0, 14));
  for (const id of tiles) {
    const opened = await p.evaluate((id) => { const t = document.getElementById(id); const c = t.querySelector(':scope > .nx-card.is-on') || (t.matches('button') ? t : null); if (!c) return false; c.click(); return true; }, id);
    if (!opened) continue; await p.waitForTimeout(500);
    for (const k of (await visible('.ft-zoom label')).slice(0, 3)) {
      const at = await center('.ft-zoom label', k); if (!at) continue; await p.waitForTimeout(80); const at2 = await center('.ft-zoom label', k);
      await p.touchscreen.tap(at2.x, at2.y); n++; const d = await drift('.ft-zoom label', k, at2.top);
      if (Math.abs(d) > 3) bad.push(`trends ${id} zoom "${at2.label}" moved ${d} px`);
    }
    await p.evaluate((id) => { const t = document.getElementById(id); const c = t && (t.querySelector(':scope > .nx-card.is-open') || (t.matches('button') ? t : null)); if (c) c.click(); }, id); await p.waitForTimeout(300);
  }
  console.log(JSON.stringify({ taps: n, bad }, null, 1)); if (bad.length || !n) process.exitCode = 1;
  await b.close();
})();
