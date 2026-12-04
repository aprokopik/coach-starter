// One panel standard on Fitness (the athlete, Dec 4, 2026: "bike speed at heart rate does not share the same styling as the other
// graphs and detailed info. this should be a standard, audit the rest"). Opens every reading of every Fitness tile (each
// switch position too) and fails a panel that places you on a level but draws no level chart (bands with level names on the
// rail), or still draws the old list of levels (.mx-rungs) beside one. A reading with nothing logged may show the list.
// Runs with window.__liveData. Exit 1 on a failure. A safe_push.py page check (6.196.0).
// node panelstd.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); const bad = []; const seen = [];
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.addInitScript(() => { window.__liveData = true; });
  await p.goto(file); await p.waitForTimeout(1500);
  await p.click('#tab-trends'); await p.waitForTimeout(600);
  const targets = await p.evaluate(() => { const o = []; for (const t of document.querySelectorAll('#f-tiles .ft-tile:not([hidden]):not(.mx-wait)')) { const cs = t.querySelectorAll(':scope > .nx-card'); if (cs.length) cs.forEach((c) => o.push('#' + c.id)); else o.push('#' + t.id); } return o; });
  for (const sel of targets) {
    const ok = await p.evaluate((sel) => { const c = document.querySelector(sel); if (!c) return false; const t = c.closest('.ft-tile'), g = t && t.querySelector(':scope > .ft-tog');
      if (g && c.classList.contains('nx-card')) g.children[[...t.querySelectorAll(':scope > .nx-card')].indexOf(c)].click(); document.querySelector(sel).click(); return true; }, sel);
    if (!ok) { bad.push(`${sel}: not found`); continue; }
    await p.waitForTimeout(900);
    const r = await p.evaluate(() => { const pn = [...document.querySelectorAll('#f-expand, #mx-ladder')].find((x) => !x.hidden && x.getBoundingClientRect().height > 40); if (!pn) return null;
      const svg = pn.querySelector('.chart svg'); const rail = svg ? svg.querySelectorAll('.ck-c-thlabel').length : 0;
      const kv = [...pn.querySelectorAll('.ft-kv dt')].map((d) => d.textContent.trim()); const list = !!pn.querySelector('.mx-rungs');
      const placed = !!pn.querySelector('.mx-rung--me') || kv.includes('Now') || rail > 0;
      const none = /Log any|Not logged|No .* yet/i.test(pn.textContent) && !pn.querySelector('.mx-rung--me');
      return { id: pn.id, rail, list, placed, none, title: ((pn.querySelector('h3') || {}).textContent || '').trim() }; });
    if (!r) { bad.push(`${sel}: opens no panel`); continue; }
    seen.push(`${sel} ${r.rail ? 'chart' : r.list ? 'list' : 'none'}`);
    if (!r.none && r.placed && !r.rail) bad.push(`${sel}${r.title ? ' (' + r.title + ')' : ''}: places you on a level but draws no level chart${r.list ? ' (the old list of levels)' : ''}`);
    else if (r.rail && r.list) bad.push(`${sel}: draws the level chart and the old list of levels`);
    await p.evaluate((sel) => { const c = document.querySelector(sel); if (c) c.click(); }, sel); await p.waitForTimeout(500);
  }
  console.log(JSON.stringify({ panels: seen.length, seen, bad }, null, 1)); if (bad.length || !seen.length) process.exitCode = 1;
  await b.close();
})();
