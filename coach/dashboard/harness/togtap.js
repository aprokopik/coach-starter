// Two-measure Fitness tiles (the athlete, Dec 2, 2026: "Did not show any horizontal when selected. Not even no data"). On Fitness, for
// every tile with a measure switch: each switch button must show its own reading with visible words or a figure (a row with
// nothing logged says so), the switch stays inside its tile with no word cut, and with the tile's panel open, the switch must move the panel to that reading (the panel read
// "Pull · Vertical" on Horizontal). Runs with window.__liveData. Exit 1 on a failure. A safe_push.py page check (6.189.1).
// node togtap.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true }); const bad = [];
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.addInitScript(() => { window.__liveData = true; });
  await p.goto(file); await p.waitForTimeout(1500);
  await p.click('#tab-trends'); await p.waitForTimeout(600);
  const tap = async (sel) => { const e = await p.$(sel); if (!e) return false; await e.scrollIntoViewIfNeeded(); const r = await e.boundingBox(); await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); await p.waitForTimeout(700); return true; }; // 700 ms: past the switch hold (hold.js, 600 ms)
  const ids = await p.$$eval('.ft-tile.nx', (a) => a.filter((t) => t.querySelector(':scope > .ft-tog')).map((t) => t.id));
  let n = 0;
  for (const id of ids) { const o = await p.evaluate((id) => { const t = document.getElementById(id), g = t.querySelector(':scope > .ft-tog'); const tr = t.getBoundingClientRect(), gr = g.getBoundingClientRect();
    return { past: Math.round(gr.right - tr.right + 1), cut: [...g.children].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent) }; }, id);
    if (o.past > 0) bad.push(`${id}: the switch runs ${o.past} px past the tile`); if (o.cut.length) bad.push(`${id}: switch text cut: ${o.cut.join(', ')}`); }
  for (const id of ids) {
    const labels = await p.$$eval(`#${id} > .ft-tog button`, (a) => a.map((x) => x.textContent.trim()));
    for (let i = 0; i < labels.length; i++) {
      await tap(`#${id} > .ft-tog button:nth-child(${i + 1})`); n++;
      const s = await p.evaluate((id) => { const t = document.getElementById(id); const cs = [...t.querySelectorAll(':scope > .nx-card')]; const on = cs.filter((c) => c.classList.contains('is-on'));
        const vis = (e) => e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
        const words = on[0] ? [...on[0].querySelectorAll('*')].filter((e) => !e.children.length && vis(e) && !e.closest('.ck-vh')).map((e) => e.textContent.trim()).filter(Boolean) : [];
        return { on: cs.map((c) => c.classList.contains('is-on')), words, h: on[0] ? on[0].getBoundingClientRect().height : 0 }; }, id);
      if (s.on.filter(Boolean).length !== 1 || !s.on[i]) bad.push(`${id} "${labels[i]}": shows reading ${s.on.indexOf(true) + 1}`);
      else if (!s.words.length || s.h < 10) bad.push(`${id} "${labels[i]}": the reading shows nothing`);
    }
    // the open panel follows the switch
    await tap(`#${id} > .ft-tog button:nth-child(1)`); await tap(`#${id} > .nx-card.is-on`);
    for (let i = 1; i < labels.length; i++) {
      await tap(`#${id} > .ft-tog button:nth-child(${i + 1})`);
      const s = await p.evaluate((id) => { const t = document.getElementById(id); const cs = [...t.querySelectorAll(':scope > .nx-card')];
        const h = document.querySelector('#mx-ladder h3, #f-expand h3'); return { open: cs.map((c) => c.classList.contains('is-open')), on: cs.map((c) => c.classList.contains('is-on')), h: h ? h.textContent : '' }; }, id);
      if (!s.open[i]) bad.push(`${id} "${labels[i]}" with the panel open: the panel stayed on reading ${s.open.indexOf(true) + 1}`);
      else if (!s.on[i]) bad.push(`${id} "${labels[i]}" with the panel open: the switch jumped back`);
      else if (id.startsWith('f-lift_') && !s.h.includes(labels[i])) bad.push(`${id} "${labels[i]}": panel title "${s.h}"`);
    }
    await tap(`#${id} > .nx-card.is-on`); // close
  }
  console.log(JSON.stringify({ tiles: ids, taps: n, bad }, null, 1)); if (bad.length || !ids.length) process.exitCode = 1;
  await b.close();
})();
