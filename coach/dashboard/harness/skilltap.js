// Skills rows open their chart (the athlete, Dec 16, 2026: "The health ones dont seem to jump to the graph like the fitness ones do"; 6.246.0).
// Taps every Health Skills row on Today (resting HR, sleep regularity), on the seven tab and the three tab page: each must open
// its pillar metric on Health with the detail and its chart drawn, on screen. Fitness rows have their own tap since 6.161.0.
// Build with --variant lvdown so resting HR is among the rows. node skilltap.js [index.html]   exit 1 on a failure
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}); const bad = []; let health = 0, fit = 0;
  for (const q of ['', '?tabs=3']) {
    const p = await b.newPage({ viewport: { width: 390, height: 844 } }); p.on('pageerror', (e) => bad.push(q + ' page error: ' + e.message));
    await p.goto(file + q); await p.waitForTimeout(2000);
    const n = await p.evaluate(() => document.querySelectorAll('#t-progress .td-sk.is-tap').length); fit += await p.evaluate(() => [...document.querySelectorAll('#t-progress .td-sk.is-tap')].filter((x) => !/on Health$/.test(x.getAttribute('aria-label'))).length);
    for (let i = 0; i < n; i++) {
      await p.evaluate(() => { const t = document.getElementById('tab-today'); if (t) t.click(); else window.CX.app && window.CX.app.show && window.CX.app.show('today', true); }); await p.waitForTimeout(250);
      const info = await p.evaluate((i) => { const it = document.querySelectorAll('#t-progress .td-sk.is-tap')[i]; if (!it) return null; const nm = it.querySelector('.td-sk-nm b').textContent; const hl = /on Health$/.test(it.getAttribute('aria-label')); if (hl) it.click(); return { nm, hl }; }, i);
      if (!info) { bad.push(`${q} row ${i} gone after going back`); continue; } if (!info.hl) continue; await p.waitForTimeout(500);
      const r = await p.evaluate(() => { const d = document.querySelector('.hp-detail'); if (!d) return { ok: false, what: 'no open detail' }; const bx = d.getBoundingClientRect();
        return { ok: bx.height > 0 && bx.bottom > 0 && bx.top < innerHeight && !!d.querySelector('svg, canvas, table'), what: d.id + (d.querySelector('svg, canvas, table') ? '' : ' without a chart') + ` at ${Math.round(bx.top)} px` }; });
      health++; if (!r.ok) bad.push(`${q || 'seven tabs'}: ${info.nm} did not open its Health metric (${r.what})`);
    }
    await p.close();
  }
  await b.close();
  if (!health) bad.push('no Health skill row was tappable (build with --variant lvdown)');
  console.log(`${health} Health row taps (${fit} Fitness rows left to their own check); ${bad.length} problems`); bad.slice(0, 10).forEach((x) => console.log('  ' + x));
  process.exit(bad.length ? 1 : 0);
})();
